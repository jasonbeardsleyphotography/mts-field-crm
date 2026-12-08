/* ═══════════════════════════════════════════════════════════════════════════
   MTS — Google Drive Sync
   Unified app state: pipeline + dismissed in one file for cross-device sync.
   ═══════════════════════════════════════════════════════════════════════════ */

import { loadField, markFieldDirty, clearFieldDirty } from "./fieldStore";
import { logError, logWarn, logInfo } from "./debugLog";
import { waitForAccount, isAccountGateOpen } from "./accountGate";
import { flog } from "./freezeLog";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_NAME = "MTS Field";
const STATE_FILE = "app-state.json";
const FIELD_FOLDER = "field-data";

// Abort any Drive fetch that hasn't responded in 30 seconds. Without this,
// a fetch started just before iOS suspends the PWA can hang forever when the
// app returns to foreground — keeping the sync indicator permanently yellow.
const FETCH_TIMEOUT_MS = 30_000;
// Resumable PUT (uploading the actual body) needs more time for large payloads.
const UPLOAD_TIMEOUT_MS = 90_000;

let folderCache = {};
let syncStatus = "idle";
let statusListeners = [];
let authErrorCallback = null;
let _statusDebounceTimer = null;

export function onSyncStatus(fn) { statusListeners.push(fn); return () => { statusListeners = statusListeners.filter(f => f !== fn); }; }

// "syncing" and "auth-error" propagate immediately — the user should see
// activity start / auth failures right away. All other states (success, error,
// idle) are debounced 2 seconds so rapid per-stop error→syncing→error cycles
// during a multi-stop batch upload don't flicker the indicator between yellow
// and red. After the batch settles, the final state propagates cleanly.
function setSyncStatus(s) {
  syncStatus = s;
  if (s === "syncing" || s === "auth-error") {
    if (_statusDebounceTimer) { clearTimeout(_statusDebounceTimer); _statusDebounceTimer = null; }
    statusListeners.forEach(fn => fn(s));
    return;
  }
  if (_statusDebounceTimer) clearTimeout(_statusDebounceTimer);
  _statusDebounceTimer = setTimeout(() => {
    _statusDebounceTimer = null;
    // Use the live syncStatus value at fire time — may have changed since
    // the debounce started (e.g. another run already queued "syncing" again).
    statusListeners.forEach(fn => fn(syncStatus));
  }, 2000);
}

export function getSyncStatus() { return syncStatus; }

/** Register a callback to be invoked when Drive rejects the TOKEN.
 *  App.jsx wires this to silentReauth() so the token is refreshed. */
export function onAuthError(fn) { authErrorCallback = fn; }

/* ── Is this really an auth failure? ────────────────────────────────────────
   A 401 always is. A 403 usually is NOT: Drive answers 403 for rate limiting
   as well as for permission problems, and they are completely different
   situations. Treating every 403 as "the token is bad" is what turned a burst
   of throttled uploads into a burst of silent re-auths — and each of those can
   surface a Google sign-in popup, which is why they arrived several a minute
   on a desktop while photos were syncing.

   Google puts the distinction in the body, as error.errors[].reason. Read it,
   and only call the token bad when Drive actually says so. */
const AUTH_REASONS = new Set([
  "authError", "invalidCredentials", "insufficientPermissions",
  "insufficientFilePermissions", "unauthorized",
]);

/* Read Drive's own explanation off the response.
   Returns { reason, message, kind } where kind is one of:
     "auth"      — the token or the grant is the problem
     "full"      — the Drive account is OUT OF SPACE (storageQuotaExceeded).
                   NOT a throttle: it will never clear by waiting, and calling
                   it rate limiting — which an earlier version of this did,
                   because "storageQuotaExceeded" contains "quotaExceeded" —
                   tells the user to sit and wait for something that cannot
                   happen.
     "daily"     — a per-day API quota; clears at midnight Pacific
     "rate"      — a genuine throttle; retrying later works
     "unknown"   — treated as auth, since a dead grant must stay recoverable */
async function classifyDriveError(res) {
  const out = { reason: null, message: "", kind: "unknown" };
  if (res.status === 401) { out.kind = "auth"; return out; }
  if (res.status === 429) { out.kind = "rate"; return out; }
  if (res.status !== 403) { out.kind = "other"; return out; }
  try {
    // clone(): the caller may still want the body, and a response can only be
    // read once.
    const body = await res.clone().json();
    const errs = body?.error?.errors || [];
    out.reason = errs.map(e => e?.reason).filter(Boolean)[0] || null;
    out.message = body?.error?.message || "";
    const reasons = errs.map(e => String(e?.reason || ""));
    const has = (re) => reasons.some(r => re.test(r));

    if (reasons.some(r => AUTH_REASONS.has(r))) { out.kind = "auth"; return out; }
    // Order matters: storageQuotaExceeded must be tested BEFORE the generic
    // quota patterns it would otherwise be swallowed by.
    if (has(/^storageQuotaExceeded$/i) || /storage quota|out of space|not enough (free )?space/i.test(out.message)) {
      out.kind = "full"; return out;
    }
    if (has(/^dailyLimitExceeded/i)) { out.kind = "daily"; return out; }
    if (has(/rateLimitExceeded|userRateLimitExceeded|sharingRateLimitExceeded|backendError/i) ||
        /rate limit|too many requests/i.test(out.message)) {
      out.kind = "rate"; return out;
    }
    out.kind = "auth";     // unrecognised 403 — assume the grant
    return out;
  } catch {
    out.kind = "auth";     // body unreadable — old behaviour for a 403
    return out;
  }
}

function applyDriveError(err, info) {
  err.driveReason = info.reason;
  err.driveMessage = info.message;
  err.driveKind = info.kind;
  if (info.kind === "auth") err.isAuthError = true;
  if (info.kind === "rate" || info.kind === "daily") err.isRateLimited = true;
  if (info.kind === "full") err.isDriveFull = true;
  return err;
}

/** Fire the already-registered auth-error callback without overwriting it.
 *  Lets other modules (e.g. videoQueue.js) trigger the app's one silent-reauth
 *  hook on a 401/403 of their own, instead of each needing their own
 *  registration slot (onAuthError only ever holds one callback). */
export function triggerAuthError() { if (authErrorCallback) authErrorCallback(); }

async function driveReq(token, url, opts = {}) {
  await waitForAccount();
  const { timeoutMs = FETCH_TIMEOUT_MS, ...fetchOpts } = opts;
  opts = fetchOpts;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, { ...opts, signal: ac.signal, headers: { Authorization: `Bearer ${token}`, ...opts.headers } });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const err = new Error(`Drive ${res.status}`);
    err.status = res.status;
    applyDriveError(err, await classifyDriveError(res));
    if (err.isAuthError && authErrorCallback) authErrorCallback();
    throw err;
  }
  return res;
}

// In-flight lookups, shared: on a new account many sync routines ask for the
// same folder at once (they're all released together by the account gate),
// and separate find-then-create calls each made their own "MTS Field" folder.
const folderInflight = {};

export async function findOrCreateFolder(token, name, parentId = null) {
  const ck = parentId ? `${parentId}/${name}` : name;
  if (folderCache[ck]) return folderCache[ck];
  if (folderInflight[ck]) return folderInflight[ck];
  const p = (async () => {
    let q = `name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    if (parentId) q += ` and '${parentId}' in parents`;
    // Oldest first, so if duplicates already exist every device settles on the same one.
    const r = await driveReq(token, `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)&orderBy=createdTime&spaces=drive`);
    const d = await r.json();
    if (d.files?.length > 0) { folderCache[ck] = d.files[0].id; return d.files[0].id; }
    const meta = { name, mimeType: "application/vnd.google-apps.folder" };
    if (parentId) meta.parents = [parentId];
    const c = await driveReq(token, `${DRIVE_API}/files`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(meta) });
    const cr = await c.json();
    if (!cr?.id) throw new Error("folder-create-failed");
    folderCache[ck] = cr.id;
    return cr.id;
  })();
  folderInflight[ck] = p;
  try { return await p; } finally { delete folderInflight[ck]; }
}

async function findFile(token, name, folderId) {
  const q = `name='${name}' and '${folderId}' in parents and trashed=false`;
  // orderBy modifiedTime desc → if past races created duplicate files with the
  // same name, both reads and writes consistently target the NEWEST copy. Without
  // this, Drive's default ordering is non-deterministic and reads/writes could
  // land on different copies, permanently splitting a stop's data.
  const r = await driveReq(token, `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)&orderBy=modifiedTime desc&spaces=drive`);
  const d = await r.json();
  return d.files?.[0]?.id || null;
}

// Drive's simple media/multipart upload caps at 5 MB. Field JSON with several
// base64 photos can exceed that easily. Use resumable upload for anything over
// 4 MB so large payloads always land regardless of size.
const RESUMABLE_THRESHOLD = 4 * 1024 * 1024; // 4 MB

async function saveJson(token, fileName, folderId, data) {
  const body = JSON.stringify(data);
  try { return await _saveJsonBody(token, fileName, folderId, body); }
  catch (e) { try { e.bodyKB = Math.round(body.length / 1024); } catch {} throw e; }
}
async function _saveJsonBody(token, fileName, folderId, body) {
  const existingId = await findFile(token, fileName, folderId);
  if (body.length > RESUMABLE_THRESHOLD) {
    await _saveJsonResumable(token, body, fileName, folderId, existingId);
    return;
  }
  if (existingId) {
    await driveReq(token, `${UPLOAD_API}/files/${existingId}?uploadType=media`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body, timeoutMs: body.length > 300 * 1024 ? UPLOAD_TIMEOUT_MS : FETCH_TIMEOUT_MS });
  } else {
    const metadata = { name: fileName, parents: [folderId] };
    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
    form.append("file", new Blob([body], { type: "application/json" }));
    await driveReq(token, `${UPLOAD_API}/files?uploadType=multipart`, { method: "POST", body: form, timeoutMs: body.length > 300 * 1024 ? UPLOAD_TIMEOUT_MS : FETCH_TIMEOUT_MS });
  }
}

// Initiate a Drive resumable upload session, then PUT the full body.
// Handles both create (new file) and update (patch existing file).
async function _saveJsonResumable(token, body, fileName, folderId, existingId) {
  const initUrl = existingId
    ? `${UPLOAD_API}/files/${existingId}?uploadType=resumable`
    : `${UPLOAD_API}/files?uploadType=resumable`;
  const initMethod = existingId ? "PATCH" : "POST";
  const initBody = existingId ? undefined : JSON.stringify({ name: fileName, parents: [folderId] });

  let sessionRes;
  {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS);
    try {
      sessionRes = await fetch(initUrl, {
        method: initMethod,
        signal: ac.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "X-Upload-Content-Type": "application/json",
          "X-Upload-Content-Length": String(body.length),
        },
        ...(initBody ? { body: initBody } : {}),
      });
    } finally {
      clearTimeout(timer);
    }
  }
  if (!sessionRes.ok) {
    const err = new Error(`Drive resumable init ${sessionRes.status}`);
    err.status = sessionRes.status;
    applyDriveError(err, await classifyDriveError(sessionRes));
    if (err.isAuthError && authErrorCallback) authErrorCallback();
    throw err;
  }
  const sessionUrl = sessionRes.headers.get("Location");
  if (!sessionUrl) throw new Error("Drive resumable: missing Location header");

  let uploadRes;
  {
    const ac = new AbortController();
    // Give the body upload more time — a large payload over slow cellular
    // needs longer than the default 30s. 90s covers ~1MB at 10KB/s.
    const timer = setTimeout(() => ac.abort(), UPLOAD_TIMEOUT_MS);
    try {
      uploadRes = await fetch(sessionUrl, {
        method: "PUT",
        signal: ac.signal,
        headers: { "Content-Type": "application/json", "Content-Length": String(body.length) },
        body,
      });
    } finally {
      clearTimeout(timer);
    }
  }
  if (!uploadRes.ok) {
    const err = new Error(`Drive resumable upload ${uploadRes.status}`);
    err.status = uploadRes.status;
    applyDriveError(err, await classifyDriveError(uploadRes));
    if (err.isAuthError && authErrorCallback) authErrorCallback();
    throw err;
  }
}

async function loadJson(token, fileName, folderId) {
  const fileId = await findFile(token, fileName, folderId);
  if (!fileId) return null;
  const r = await driveReq(token, `${DRIVE_API}/files/${fileId}?alt=media`);
  return await r.json();
}

// ── APP STATE: pipeline + dismissed ──────────────────────────────────────────

// Newest per day wins: { [dayKey]: { ids, at } }.
export function mergeRouteOrder(a = {}, b = {}) {
  const out = { ...(a || {}) };
  for (const [day, v] of Object.entries(b || {})) {
    if (v && Array.isArray(v.ids) && (!out[day] || (v.at || 0) > (out[day].at || 0))) out[day] = v;
  }
  return out;
}

export async function saveAppState(token, pipeline, dismissed, lastContact, routeOrder) {
  setSyncStatus("syncing");
  try {
    const rootId = await findOrCreateFolder(token, FOLDER_NAME);
    // The day's visit order is the one part of this file that two devices
    // edit independently, so it's merged with what's already on Drive rather
    // than overwritten — otherwise a save from the laptop would wipe out an
    // order just set on the phone before the laptop had pulled it.
    let mergedOrder = routeOrder || {};
    try {
      const remote = await loadAppState(token);
      mergedOrder = mergeRouteOrder(remote?.routeOrder, mergedOrder);
    } catch {}
    const cutoff = Date.now() - 21 * 86400e3;   // keep three weeks
    for (const [day, v] of Object.entries(mergedOrder)) {
      const t = Date.parse(day);
      if (!isNaN(t) && t < cutoff) delete mergedOrder[day];
      else if (!v?.ids) delete mergedOrder[day];
    }
    await saveJson(token, STATE_FILE, rootId, { pipeline, dismissed, lastContact: lastContact || {}, routeOrder: mergedOrder, savedAt: Date.now() });
    setSyncStatus("success");
    setTimeout(() => setSyncStatus("idle"), 3000);
  } catch(e) {
    console.warn("Drive save failed:", e);
    logError("driveSync", `saveAppState failed: ${e.message}`, { status: e.status });
    // auth errors trigger re-auth via the registered callback; show distinct state
    setSyncStatus(e.isAuthError ? "auth-error" : "error");
  }
}

// ── PHONE SETTINGS BACKUP (see devicePrefs.js) ──────────────────────────────
const PREFS_FILE = "phone-settings.json";
export async function savePhoneSettings(token, prefs) {
  const rootId = await findOrCreateFolder(token, FOLDER_NAME);
  await saveJson(token, PREFS_FILE, rootId, { prefs, savedAt: Date.now() });
}
export async function loadPhoneSettings(token) {
  const rootId = await findOrCreateFolder(token, FOLDER_NAME);
  return (await loadJson(token, PREFS_FILE, rootId))?.prefs || null;
}

// ── TEMPLATE RECIPES (see templateRecipes.js): each proposal template's usual line items ──
const RECIPES_FILE = "template-recipes.json";
export async function loadTemplateRecipes(token) {
  const rootId = await findOrCreateFolder(token, FOLDER_NAME);
  return (await loadJson(token, RECIPES_FILE, rootId))?.recipes || null;
}
export async function saveTemplateRecipes(token, recipes) {
  const rootId = await findOrCreateFolder(token, FOLDER_NAME);
  await saveJson(token, RECIPES_FILE, rootId, { recipes, savedAt: Date.now() });
}

export async function loadAppState(token) {
  try {
    // Newest app-state file across every "MTS Field" folder (see
    // allFieldFolderIds): a duplicate root mustn't hide the current pipeline.
    const roots = await listAll(token, `name='${FOLDER_NAME}' and mimeType='${FOLDER_MIME}' and trashed=false`, "id");
    let data = null;
    if (roots.length) {
      const parents = roots.map(r => `'${r.id}' in parents`).join(" or ");
      const r = await driveReq(token, `${DRIVE_API}/files?q=${encodeURIComponent(`name='${STATE_FILE}' and trashed=false and (${parents})`)}&fields=files(id)&orderBy=modifiedTime desc&spaces=drive&pageSize=5`);
      const id = (await r.json()).files?.[0]?.id;
      if (id) data = await (await driveReq(token, `${DRIVE_API}/files/${id}?alt=media`)).json();
    }
    logInfo("driveSync", "App state pull ok");
    return data;
  } catch(e) {
    console.warn("Drive load failed:", e);
    logError("driveSync", `loadAppState failed: ${e.message}`, { status: e.status });
    return null;
  }
}

// ── PHOTO FILE UPLOAD ────────────────────────────────────────────────────────

/**
 * Upload a single photo (base64 dataUrl) to Drive as a real file inside the
 * "field-data/photos" folder.  Returns the webContentLink (direct HTTPS URL)
 * on success, or null on failure.
 *
 * Uploading photos as Drive files rather than embedding them as base64 JSON
 * dramatically reduces app-state.json size, speeds up cross-device sync, and
 * lets the IMG tag load over CDN instead of parsing a huge data: string.
 */
export async function uploadPhotoToDrive(token, dataUrl, filename) {
  try {
    // Convert base64 dataUrl → binary Blob
    const [header, b64] = String(dataUrl || "").split(",");
    if (!header || !b64) {
      const err = new Error("The saved image data is incomplete");
      err.badData = true;
      throw err;
    }
    const mimeMatch = header.match(/data:([^;]+)/);
    const mime = mimeMatch?.[1] || "image/jpeg";
    let binary;
    try {
      binary = atob(b64);
    } catch {
      // A truncated or corrupted base64 payload — typically a photo that was
      // half-written when the device ran out of storage. Retrying can never
      // fix it, so it must be reported as permanent rather than looped on.
      const err = new Error("The saved image data is corrupted");
      err.badData = true;
      throw err;
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: mime });

    // Ensure folder structure exists
    const rootId  = await findOrCreateFolder(token, FOLDER_NAME);
    const fieldId = await findOrCreateFolder(token, FIELD_FOLDER, rootId);
    const photoId = await findOrCreateFolder(token, "photos", fieldId);

    // Multipart upload
    const metadata = { name: filename, parents: [photoId] };
    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
    form.append("file", blob);

    const res = await driveReq(
      token,
      `${UPLOAD_API}/files?uploadType=multipart&fields=id,webContentLink`,
      // A 2–3 MB photo on weak LTE can't finish in the default 30s, and every
      // timeout re-sends the whole photo — so it never got through. Allow time
      // in proportion to size (~20 KB/s floor), between 45s and 3 minutes.
      { method: "POST", body: form,
        timeoutMs: Math.min(180_000, Math.max(45_000, Math.round((blob.size || 0) / 20))) }
    );
    const data = await res.json();
    if (!data.id) return null;

    // ── The file is now IN DRIVE. Nothing below may throw away that fact. ──
    //
    // Making it publicly readable used to sit inside the same try/catch as the
    // upload, so a failure there — a 403 from rate limiting being the common
    // one — returned null. The caller reads null as "upload failed" and
    // retries, which uploads the WHOLE PHOTO AGAIN, fails on sharing again,
    // and repeats every 60 seconds forever: a stop wedged on "pending photo
    // upload" for days, a pile of duplicate files in Drive, and enough request
    // volume to keep Drive throttling everything else.
    //
    // So: retry the share a few times, and if it still won't take, hand back
    // the URL anyway. The photo is safe, the queue drains, and the only thing
    // lost is that the crew link can't display it until sharing succeeds —
    // which a later pass can fix.
    const url = `https://drive.google.com/thumbnail?id=${data.id}&sz=w1200`;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await driveReq(
          token,
          `${DRIVE_API}/files/${data.id}/permissions`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ role: "reader", type: "anyone" }),
          }
        );
        return url;
      } catch (e) {
        if (attempt === 2) {
          logWarn("driveSync",
            `Photo uploaded but could not be shared publicly: ${e.message}`,
            { filename, fileId: data.id, status: e.status });
          break;
        }
        await new Promise(r => setTimeout(r, 600 * (attempt + 1)));
      }
    }
    return url;
  } catch(e) {
    console.warn("Photo Drive upload failed:", e);
    logError("driveSync", `uploadPhotoToDrive failed: ${e.message}`, { filename, status: e.status });
    // RETHROW. This used to `return null`, which the caller could only read as
    // "didn't work" — so a stop could show three failed attempts with no
    // reason beside it, because the reason had been swallowed here and written
    // only to a log nobody opens. The caller needs the cause to decide whether
    // to retry, to back off, or to stop.
    throw e;
  }
}

// ── FIELD DATA ───────────────────────────────────────────────────────────────

// Strip `dataUrl` from photos that already have a Drive `url` before pushing
// the field JSON. Photos without `url` (not yet uploaded as separate Drive
// files) keep their dataUrl so the other device can see them. This keeps the
// JSON under 1 MB for stops with uploaded photos, avoiding Drive's 5 MB
// multipart limit and making every push fast regardless of photo count.
// Photos with only a local `dataUrl` are small enough (one at a time, freshly
// captured) that the resumable-upload fallback in saveJson covers any edge case.
function _slimForDrive(data) {
  if (!data) return data;
  // `originalDataUrl` (the full-size picture from before markup) is a LOCAL-ONLY space saver — photoSync drops it together with
  // `dataUrl` after upload — so it never goes to Drive: it made a card with a marked-up photo several MB bigger and its save could
  // fail on a phone connection (owner, Dec 8: one card stuck on "save didn't go through").
  const stripUploaded = (arr) => (arr || []).map(p => {
    if (!p) return p;
    const { originalDataUrl, ...q } = p;                                  // eslint-disable-line no-unused-vars
    if (q.url && q.dataUrl) { const { dataUrl, ...rest } = q; return rest; }
    return q;
  });
  return {
    ...data,
    scopePhotos: stripUploaded(data.scopePhotos || data.photos),
    addonPhotos: stripUploaded(data.addonPhotos),
    photos: undefined, // drop legacy field alias — scopePhotos is canonical on Drive
  };
}

export async function saveFieldToDrive(token, eventId, fieldData) {
  // NOTE: this intentionally lets errors propagate. queueFieldDriveSync relies
  // on a thrown error to know the push failed (so it keeps the id dirty for
  // retry and surfaces an error in the sync indicator). Callers that don't
  // care about the result wrap this in `.catch(() => {})`.
  const rootId = await findOrCreateFolder(token, FOLDER_NAME);
  const fid = await findOrCreateFolder(token, FIELD_FOLDER, rootId);
  await saveJson(token, `${eventId}.json`, fid, _slimForDrive(fieldData));
}

// ── SERIALIZED + COALESCED FIELD SYNC ────────────────────────────────────────
// All field-JSON pushes for a stop MUST go through here. Previously every photo
// capture, the auto-save timer, and the pagehide/unmount flushes each fired
// their own saveFieldToDrive independently. On slow networks these overlap and
// a push started earlier (fewer photos, no text yet) can LAND AFTER a later push
// that had everything — so the stale snapshot wins and the other device sees
// partial data. This queue guarantees: (1) at most one push per stop in flight,
// (2) it reads the FRESHEST data from IDB at execution time, and (3) bursts of
// requests collapse into a single trailing run that captures all changes.
// Why a card's last push to Drive failed (owner, Dec 8: a card sat on "SAVING" for good and nobody could see why). Memory only.
const _pushErr = new Map();    // id -> { at, kind, status, message }
export const getFieldPushError = (id) => _pushErr.get(id) || null;
/** Plain-words reason that some cards are not on Drive yet (for the banner and the card's pop-up). ids = the unsaved cards. */
export function syncProblem(ids = []) {
  if (!isAccountGateOpen()) return { kind: "gate", text: "The app is still confirming which Google account is signed in, and holds every save until it knows. Check your signal; if it stays like this, sign in again from ☰ Settings." };
  const errs = ids.map(getFieldPushError).filter(Boolean).sort((a, b) => b.at - a.at);
  const e = errs[0];
  if (!e) return { kind: "none", text: "No error yet — it may still be on its way, or waiting for a connection. Nothing is lost: it's saved on this phone." };
  const text = e.kind === "auth" ? "Google has signed this phone out of Drive. Open ☰ Settings and tap Reconnect (or sign in again), then try again."
    : e.kind === "full" ? "Your Google Drive is full, so nothing new can be saved to it. Free up space in Drive."
    : e.kind === "daily" || e.kind === "rate" ? "Google is limiting how fast this phone can save right now. It will keep trying; try again in a few minutes."
    : e.kind === "timeout" ? "The connection was too slow and the save timed out. Move to better signal and try again."
    : "The save didn't go through" + (e.status ? ` (Drive error ${e.status})` : e.message ? ` (${String(e.message).slice(0, 60)}${e.kb ? `, ${e.kb >= 1024 ? (e.kb / 1024).toFixed(1) + " MB" : e.kb + " KB"}` : ""})` : "") + ".";
  return { kind: e.kind, text, detail: (e.message || "") + (e.kb ? ` · save size ${e.kb} KB` : "") };
}
const _fieldChain    = new Map();   // id -> tail promise
const _fieldTrailing = new Set();   // ids with a not-yet-started run already queued

export function queueFieldDriveSync(token, id) {
  if (!token || !id) return Promise.resolve();
  // Record that this stop has an unconfirmed Drive push. Cleared on success;
  // left set on failure so App.jsx's periodic dirty-flush retries it.
  markFieldDirty(id);
  try { window.dispatchEvent(new CustomEvent("mts-field-synced")); } catch {}      // the card's cloud light turns to SAVING right away
  // A queued run hasn't started yet — it will read fresh IDB when it does, so
  // collapse this request into it rather than stacking another.
  if (_fieldTrailing.has(id)) return _fieldChain.get(id) || Promise.resolve();
  _fieldTrailing.add(id);
  const run = async () => {
    _fieldTrailing.delete(id); // starting now; further calls queue a fresh trailing run
    setSyncStatus("syncing");
    try {
      const fresh = await loadField(id);
      if (fresh && Object.keys(fresh).length) {
        await saveFieldToDrive(token, id, fresh);
      }
      // Only clear dirty if no newer edit got queued while this push was in
      // flight. If a trailing run exists, it pushes the newer data and clears
      // dirty when it succeeds — clearing here would drop the retry guarantee.
      if (!_fieldTrailing.has(id)) clearFieldDirty(id);
      _pushErr.delete(id);
      try { window.dispatchEvent(new CustomEvent("mts-field-synced")); } catch {}      // cards re-read their "saved" light
      logInfo("driveSync", `Field push ok: ${id}`);
      setSyncStatus("success");
      setTimeout(() => setSyncStatus("idle"), 3000);
    } catch (e) {
      flog("bg: visit upload failed", `${id} ${e?.message || ""}`);
      _pushErr.set(id, { at: Date.now(), kind: e?.driveKind || (e?.name === "AbortError" ? "timeout" : "other"), status: e?.status || 0, message: e?.driveMessage || e?.message || "", kb: e?.bodyKB || 0 });
      try { window.dispatchEvent(new CustomEvent("mts-field-synced")); } catch {}
      // Leave the id dirty so the periodic flush retries it.
      logError("driveSync", `queueFieldDriveSync failed for ${id}: ${e.message}`, { status: e?.status });
      setSyncStatus(e?.isAuthError ? "auth-error" : "error");
    }
  };
  const prev = _fieldChain.get(id) || Promise.resolve();
  const next = prev.then(run, run); // run even if the prior link rejected
  _fieldChain.set(id, next);
  next.finally(() => { if (_fieldChain.get(id) === next) _fieldChain.delete(id); });
  return next;
}

// ── READING ACROSS DUPLICATE FOLDERS ─────────────────────────────────────────
// More than one "MTS Field" (or "field-data") folder can exist in a Drive:
// earlier versions could create a second one when several syncs started at
// once, and which copy a lookup returned was never guaranteed. Writes go to
// one folder, but reads must see ALL of them — otherwise visits saved into
// the other copy look empty on a device that settles on a different one
// (which is how photos and videos "disappeared" after a reinstall).
async function listAll(token, q, fields) {
  const out = [];
  let pageToken = "";
  do {
    const r = await driveReq(token, `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=nextPageToken,files(${fields})&spaces=drive&pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`);
    const d = await r.json();
    out.push(...(d.files || []));
    pageToken = d.nextPageToken || "";
  } while (pageToken);
  return out;
}

const FOLDER_MIME = "application/vnd.google-apps.folder";
let _fieldFolderIds = null, _fieldFolderAt = 0;
async function allFieldFolderIds(token) {
  if (_fieldFolderIds && Date.now() - _fieldFolderAt < 10 * 60 * 1000) return _fieldFolderIds;
  const roots = await listAll(token, `name='${FOLDER_NAME}' and mimeType='${FOLDER_MIME}' and trashed=false`, "id");
  const ids = [];
  for (const r of roots) {
    const subs = await listAll(token, `name='${FIELD_FOLDER}' and mimeType='${FOLDER_MIME}' and '${r.id}' in parents and trashed=false`, "id");
    ids.push(...subs.map(x => x.id));
  }
  if (!ids.length) {   // brand-new account: make the one folder
    const rootId = await findOrCreateFolder(token, FOLDER_NAME);
    ids.push(await findOrCreateFolder(token, FIELD_FOLDER, rootId));
  }
  _fieldFolderIds = ids; _fieldFolderAt = Date.now();
  return ids;
}

// Every visit's sync file, across every field-data folder and all pages; where
// a visit has a file in more than one folder, the most recently modified wins.
// Throws on failure (rather than returning an empty list) so the caller
// doesn't record a failed pull as a successful one.
export async function listFieldFiles(token) {
  const byName = new Map();
  for (const fid of await allFieldFolderIds(token)) {
    for (const f of await listAll(token, `'${fid}' in parents and trashed=false`, "id,name,modifiedTime")) {
      const prev = byName.get(f.name);
      if (!prev || (f.modifiedTime || "") > (prev.modifiedTime || "")) byName.set(f.name, f);
    }
  }
  return [...byName.values()];
}

// The newest copy of one visit's file, from whichever folder holds it.
export async function loadFieldFromDrive(token, eventId) {
  try {
    const fids = await allFieldFolderIds(token);
    const parents = fids.map(f => `'${f}' in parents`).join(" or ");
    const name = `${eventId}.json`.replace(/'/g, "\\'");
    const r = await driveReq(token, `${DRIVE_API}/files?q=${encodeURIComponent(`name='${name}' and trashed=false and (${parents})`)}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc&spaces=drive&pageSize=10`);
    const d = await r.json();
    const fileId = d.files?.[0]?.id;
    if (!fileId) return null;
    const res = await driveReq(token, `${DRIVE_API}/files/${fileId}?alt=media`);
    return await res.json();
  } catch(e) { return null; }
}


/* ── Drive storage ──────────────────────────────────────────────────────────
   One cheap call that turns "uploads keep failing" into a number. Worth having
   because a full Drive and a throttled Drive both surface as a 403 and only
   one of them ever clears by waiting. */
export async function getDriveStorage(token) {
  const res = await driveReq(token, `${DRIVE_API}/about?fields=storageQuota`);
  const d = await res.json();
  const q = d?.storageQuota || {};
  const used = Number(q.usage || 0);
  const limit = q.limit != null ? Number(q.limit) : null;   // null = unlimited
  return {
    used, limit,
    usedPct: limit ? Math.min(100, (used / limit) * 100) : null,
    full: limit != null && used >= limit * 0.999,
  };
}

/* ── Drive cleanup ──────────────────────────────────────────────────────────
   Find and remove duplicate photo files this app created.

   These exist because of a real bug: uploadPhotoToDrive put the file in Drive
   and then made it publicly readable, with both steps inside one try/catch. A
   failure on the sharing step returned null, which the caller read as "the
   upload failed" — so it uploaded the whole photo again, every sixty seconds,
   for as long as the app was open. Every one of those attempts left a file
   behind. That is fixed, but the files it already made are still occupying the
   Drive quota that is now blocking all uploads.

   Nothing here deletes a file that a card still points at. The referenced set
   is built from the app's own records first, and only unreferenced copies of a
   name that has a surviving file are ever offered up. */

async function listAllInFolder(token, folderId) {
  const out = [];
  let pageToken = null;
  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed=false`,
      fields: "nextPageToken,files(id,name,size,createdTime)",
      pageSize: "1000",
      spaces: "drive",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const res = await driveReq(token, `${DRIVE_API}/files?${params}`);
    const d = await res.json();
    for (const f of d.files || []) out.push(f);
    pageToken = d.nextPageToken || null;
  } while (pageToken);
  return out;
}

/** Every photo file this app has in Drive. */
export async function listAppPhotoFiles(token) {
  const rootId = await findOrCreateFolder(token, FOLDER_NAME);
  const fieldId = await findOrCreateFolder(token, FIELD_FOLDER, rootId);
  const photoId = await findOrCreateFolder(token, "photos", fieldId);
  return listAllInFolder(token, photoId);
}

/**
 * Group the file list into duplicates.
 *
 * `referencedIds` is the set of Drive ids some card still points at — those are
 * never offered for deletion. Within each name group one file is always KEPT:
 * a referenced one if there is one, otherwise the newest.
 *
 * Returns { groups, deletable, bytes } where deletable is a flat list of files
 * that are safe to remove.
 */
export function findDuplicatePhotos(files, referencedIds = new Set()) {
  const byName = new Map();
  for (const f of files) {
    if (!byName.has(f.name)) byName.set(f.name, []);
    byName.get(f.name).push(f);
  }
  const groups = [];
  const deletable = [];
  let bytes = 0;
  for (const [name, list] of byName) {
    if (list.length < 2) continue;
    const sorted = [...list].sort(
      (a, b) => new Date(b.createdTime || 0) - new Date(a.createdTime || 0)
    );
    const keep = sorted.find(f => referencedIds.has(f.id)) || sorted[0];
    const drop = sorted.filter(f => f.id !== keep.id && !referencedIds.has(f.id));
    if (!drop.length) continue;
    for (const f of drop) bytes += Number(f.size || 0);
    deletable.push(...drop);
    groups.push({ name, keep, drop });
  }
  return { groups, deletable, bytes };
}

/** Delete files one at a time, reporting progress. Never parallel: a burst of
 *  deletes is the same rate-limit trap as a burst of uploads. */
export async function deleteDriveFiles(token, ids, onProgress) {
  let done = 0, failed = 0;
  for (const id of ids) {
    try {
      await driveReq(token, `${DRIVE_API}/files/${id}`, { method: "DELETE" });
      done++;
    } catch (e) {
      failed++;
      logWarn("driveSync", `Could not delete ${id}: ${e.message}`);
    }
    onProgress?.({ done, failed, total: ids.length });
  }
  return { done, failed };
}
