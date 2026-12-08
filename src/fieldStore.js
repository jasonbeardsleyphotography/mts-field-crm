/* ═══════════════════════════════════════════════════════════════════════════
   MTS — Field Data Store (IndexedDB)

   Stores per-stop field data: scopeNotes, addonNotes, scopePhotos (base64
   dataURL), addonPhotos, audioClips, videoUrls, AI results. Photo data
   URLs and audio dataURLs quickly exceed localStorage's 5–10 MB cap, so
   this moves them to IndexedDB (hundreds of MB available).

   Migration: first read for any ID, if IndexedDB has no entry but
   localStorage has mts-field-${id}, we copy the localStorage value into
   IndexedDB and return it. The localStorage copy stays put for now —
   that means a rollback to the previous version is still safe. A future
   pass can drop the localStorage fallback once we're confident.

   API is *async* — this is the one place the app has to deal with that.
   OnsiteWindow and Pipeline need to await loads on mount and only update
   state when data arrives.
   ═══════════════════════════════════════════════════════════════════════════ */

import { flog } from "./freezeLog";

const DB_NAME  = "mts-field";
const DB_VER   = 1;
const STORE    = "fields";
const LS_PREFIX = "mts-field-";
// localStorage keys under the prefix above that are NOT visit records.
// "dirty" = the old home of the not-on-Drive list ("mts-field-dirty", moved to "mts-dirty-fields" in v168): the daily photo sweep
// took it for a visit and wrote a slim record over it, wiping the list of cards still waiting to upload.
const NOT_FIELDS = new Set(["remote-seen", "dirty"]);

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // iOS closes IDB connections when the PWA is backgrounded (worst right
      // after big writes). A dead cached connection makes every transaction
      // throw forever — drop the cache on close so the next call reopens.
      db.onclose = () => { dbPromise = null; };
      db.onversionchange = () => { try { db.close(); } catch {} dbPromise = null; };
      resolve(db);
    };
    req.onerror   = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB blocked"));
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

async function tx(mode) {
  const db = await openDB();
  try {
    return db.transaction(STORE, mode).objectStore(STORE);
  } catch (e) {
    // Closed connection throws synchronously — reopen once and retry.
    dbPromise = null;
    const fresh = await openDB();
    return fresh.transaction(STORE, mode).objectStore(STORE);
  }
}

// Delete the entire field database + its localStorage slim mirrors. Used when a
// DIFFERENT Google account signs in on this device, so one account's field data
// (photos, notes, videos) can't bleed into another's. Resolves even if the DB
// was already gone or the delete is blocked.
export async function deleteFieldDB() {
  try { (await dbPromise)?.close?.(); } catch {}
  dbPromise = null;
  await new Promise((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    } catch { resolve(); }
  });
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(LS_PREFIX)) keys.push(k);
    }
    keys.forEach(k => { try { localStorage.removeItem(k); } catch {} });
  } catch {}
}

// The photo sweep may have saved the old dirty list as a "visit" called "dirty" — remove that record.
function _dropBogusDirtyRecord() {
  tx("readwrite").then(st => { try { st.delete("dirty"); } catch {} }).catch(() => {});
}

// ── LOAD: IDB first, fall back to localStorage (with migration) ─────────────
// If the IndexedDB READ fails (iOS "connection to Indexed Database server lost"), it is retried once on a fresh connection
// and then THROWS (err.readFailed). It used to return the slim localStorage copy (notes only — no photos, line items or
// templates); writers merged into that and saved/pushed it, which could empty the card on this device and on Drive.
export async function loadField(id) {
  if (!id) return {};
  try { return await _loadField(id); }
  catch (e) {
    console.warn("fieldStore load failed, retrying on a fresh connection:", e);
    dbPromise = null;
    try { return await _loadField(id); }
    catch (e2) {
      const err = new Error("Could not read this card from the phone's storage" + (e2?.message ? ` (${e2.message})` : ""));
      err.readFailed = true;
      throw err;
    }
  }
}
async function _loadField(id) {
  {
    const store = await tx("readonly");
    const data = await new Promise((ok, err) => {
      const r = store.get(id);
      r.onsuccess = () => ok(r.result);
      r.onerror   = () => err(r.error);
    });
    if (data) return data;

    // No IDB entry — fall back to the localStorage entry if present.
    const lsRaw = localStorage.getItem(LS_PREFIX + id);
    if (!lsRaw) return {};
    let lsData; try { lsData = JSON.parse(lsRaw) || {}; } catch { return {}; }
    // CRITICAL GUARD: the localStorage entry is the SLIM MIRROR that saveField
    // writes — it strips base64 photo/audio data and keeps only counts
    // (_scopePhotoCount etc.). If IDB was evicted (iOS's ~7-day privacy clear,
    // which this app explicitly designs around) but the mirror says media
    // existed, the real photos live ONLY on Drive right now. Returning this
    // photo-less record as if it were the complete field would let the next
    // Drive push overwrite the cloud file with empty photo arrays — permanently
    // destroying every photo. So when the mirror claims media it doesn't carry,
    // return {} (forcing a Drive recovery pull) and do NOT write it through to
    // IDB (which would corrupt IDB with the photo-less copy too).
    const claimsMedia = ((lsData._scopePhotoCount || 0) + (lsData._addonPhotoCount || 0) + (lsData._audioCount || 0)) > 0;
    const hasArrays = !!((lsData.scopePhotos && lsData.scopePhotos.length) ||
      (lsData.photos && lsData.photos.length) ||
      (lsData.addonPhotos && lsData.addonPhotos.length) ||
      (lsData.audioClips && lsData.audioClips.length));
    if (claimsMedia && !hasArrays) return {};
    // Genuine legacy full record (or a mirror with no media to lose) — adopt it
    // and write through so the next read hits IDB.
    saveField(id, lsData).catch(() => {});
    return lsData || {};
  }
}

// ── SAVE: writes to IDB + mirror to localStorage for legacy readers ─────────
// The localStorage mirror keeps backwards compatibility with Drive sync
// (which iterates localStorage keys) and the Pipeline cardsByStage memo
// (which still has some sync paths during transition). Once all callers
// are async-safe, the mirror can be dropped.
export async function saveField(id, data, { keepSavedAt = false } = {}) {
  if (!id) return false;
  const enriched = { ...data, savedAt: keepSavedAt && data.savedAt ? data.savedAt : Date.now() };
  // Retry the IndexedDB write on failure. iOS closes/aborts IDB transactions
  // when the app is backgrounded under memory pressure — most likely right
  // after a big photo write. Previously a single failed put was caught and
  // SWALLOWED with just a console.warn, and because the localStorage mirror
  // below strips the base64 photo data (only counts survive), that transient
  // hiccup permanently destroyed the photos: gone from IDB (write failed) and
  // never in the mirror. Retrying on a fresh connection (mirrors videoQueue's
  // hardening) turns that silent data loss back into a recoverable blip. We
  // also listen for async transaction abort, not just the request onerror,
  // since iOS surfaces eviction as an abort after the put "succeeds".
  let idbOk = false;
  const _st = Date.now();
  for (let attempt = 0; attempt < 4 && !idbOk; attempt++) {
    try {
      const store = await tx("readwrite");
      await new Promise((ok, err) => {
        const r = store.put(enriched, id);
        r.onsuccess = () => ok();
        r.onerror   = () => err(r.error || new Error("put error"));
        if (r.transaction) r.transaction.onabort = () => err(r.transaction.error || new Error("tx abort"));
      });
      idbOk = true;
    } catch (e) {
      dbPromise = null; // force a fresh connection on the next attempt
      if (attempt < 3) await new Promise(res => setTimeout(res, 200 * (attempt + 1)));
      else console.warn("fieldStore save failed after retries:", e);
    }
  }
  // Only the unusual cases — the freeze report needs signal, not noise.
  if (!idbOk) flog("storage: save FAILED", id);
  else if (Date.now() - _st > 700) flog("storage: slow save", `${id} ${Date.now() - _st}ms`);
  // Mirror a *lightweight slice* to localStorage so legacy code (Drive sync
  // key-iteration, App.jsx pullFromDrive) still sees entries exist. Strips
  // base64 photo/audio dataURLs to stay under the 5 MB cap. Full data is
  // always available via IDB / Drive.
  try {
    const slim = {
      scopeNotes: enriched.scopeNotes,
      addonNotes: enriched.addonNotes,
      videoUrls:  enriched.videoUrls,
      aiScopeSummary: enriched.aiScopeSummary,
      aiAddonEmail:   enriched.aiAddonEmail,
      savedAt: enriched.savedAt,
      // Counts only — legacy readers that just check "has anything?" are happy.
      _scopePhotoCount: (enriched.scopePhotos || enriched.photos || []).length,
      _addonPhotoCount: (enriched.addonPhotos || []).length,
      _audioCount:      (enriched.audioClips  || []).length,
    };
    localStorage.setItem(LS_PREFIX + id, JSON.stringify(slim));
  } catch {
    // Even the slim payload was too big or storage is full — drop the mirror.
    try { localStorage.removeItem(LS_PREFIX + id); } catch {}
  }
  return idbOk;
}

// ── SYNC MIRROR: caches latest loaded values so sync code can peek ──────────
// A lightweight in-memory Map of id → data. Filled as loadField resolves;
// consulted by sync-only code paths (e.g. Pipeline's cardsByStage field
// summary). Not a cache in the TTL sense — it's just a view of what async
// loads have already pulled this session.
// Capped: full records keep their photos' picture data (MBs each for a week after upload) and the app can stay open for days.
// Only the last few records that still carry picture data are kept; older ones are dropped (peekField then reads the slim
// localStorage copy, and the card reloads the full record from IndexedDB as it always does).
const _mirror = new Map();
const MIRROR_HEAVY = 4;
const _heavy = (d) => {
  if (!d) return false;
  for (const k of ["scopePhotos", "photos", "addonPhotos"]) {
    const a = d[k]; if (Array.isArray(a)) for (const p of a) if (p && (p.dataUrl || p.originalDataUrl)) return true;
  }
  return false;
};
const mirror = {
  has: (id) => _mirror.has(id),
  get: (id) => _mirror.get(id),
  delete: (id) => _mirror.delete(id),
  set(id, d) {
    _mirror.delete(id); _mirror.set(id, d);   // newest last
    if (!_heavy(d)) return;
    const heavy = [];
    for (const [k, v] of _mirror) if (_heavy(v)) heavy.push(k);
    for (let i = 0; i < heavy.length - MIRROR_HEAVY; i++) _mirror.delete(heavy[i]);
  },
};
export function peekField(id) {
  if (!id) return {};
  if (mirror.has(id)) return mirror.get(id);
  // Last-ditch: try localStorage synchronously. This is the "before the
  // async load completes" case. Safe because IDB is eventually authoritative.
  try {
    const raw = localStorage.getItem(LS_PREFIX + id);
    if (raw) {
      const parsed = JSON.parse(raw) || {};
      mirror.set(id, parsed);
      return parsed;
    }
  } catch {}
  return {};
}
export function primeField(id, data) {
  if (!id) return;
  mirror.set(id, data || {});
}

// ── SHARED WRITE QUEUE ──────────────────────────────────────────────────────
// Per-stop serialization for read-modify-write operations. Both the auto-
// save (text/AI changes) and photo modifications (add/remove/edit/upload)
// must go through this queue. Without it, two concurrent writes to the
// same stop would read the same "before" state and clobber each other's
// changes — exactly the bug that wiped photos when auto-save raced with
// _processPhoto.
const writeQueues = new Map();
function _enqueueWrite(id, fn) {
  const prev = writeQueues.get(id) || Promise.resolve();
  const next = prev.then(fn, fn); // chain even if prev rejected
  writeQueues.set(id, next);
  // Drop the entry when the chain settles so the map doesn't leak.
  next.finally(() => {
    if (writeQueues.get(id) === next) writeQueues.delete(id);
  }).catch(() => {});   // the caller handles a rejection; this branch mustn't be "unhandled"
  return next;
}

// ── MERGE / UPDATE: surgical writes that don't clobber other fields ────────
// mergeField(id, partial)         — shallow merge of `partial` into existing
// updateField(id, fn)             — fn(existing) returns the partial to merge
// Both are queued per-id so concurrent calls don't race. Both update the
// in-memory mirror so peekField sees the latest. Use these for any write
// that touches a SUBSET of the field record (text without photos, photos
// without text, etc.). Use saveField only when you have the entire record.
export function mergeField(id, partial) {
  if (!id) return Promise.resolve();
  return _enqueueWrite(id, async () => {
    const existing = await loadField(id);   // a failed read aborts the write — merging into {} would save a partial card
    const merged = { ...existing, ...partial, savedAt: Date.now() };
    mirror.set(id, merged);
    await saveField(id, merged).catch((e) => console.warn("mergeField save failed:", e));
  });
}
// opts.throwOnFail: reject when the record couldn't be written to this
// device's storage (e.g. storage full), so a photo capture can tell the user
// instead of showing a photo that won't survive a restart.
export function updateField(id, transformer, opts = {}) {
  if (!id || typeof transformer !== "function") return Promise.resolve();
  return _enqueueWrite(id, async () => {
    const existing = await loadField(id);   // a failed read aborts the write (see loadField)
    const updates = transformer(existing) || {};
    // A caller may pass its own savedAt — the Drive merge does, so pulling
    // data down doesn't make this device's copy look freshly edited (which
    // let it win the next "newer side" comparison over real edits elsewhere).
    const keepSavedAt = updates.savedAt != null;
    const merged = { ...existing, ...updates, savedAt: updates.savedAt ?? Date.now() };
    mirror.set(id, merged);
    const ok = await saveField(id, merged, { keepSavedAt }).catch((e) => { console.warn("updateField save failed:", e); return false; });
    if (!ok && opts.throwOnFail) {
      const err = new Error("Could not save to this device's storage");
      err.name = "QuotaExceededError";
      throw err;
    }
  });
}

// ── SYNCHRONOUS SLIM FLUSH ──────────────────────────────────────────────────
// For pagehide/visibilitychange handlers where async writes can be cut off
// before they commit. localStorage writes are synchronous, so the slim
// mirror always lands before iOS suspends the page. On next open, peekField
// reads this slim mirror and state initializes from the latest text — even
// if the matching IDB write was interrupted mid-flight.
export function saveFieldSync(id, data) {
  if (!id || !data) return;
  try {
    const slim = {
      scopeNotes: data.scopeNotes,
      addonNotes: data.addonNotes,
      videoUrls:  data.videoUrls,
      aiScopeSummary: data.aiScopeSummary,
      aiAddonEmail:   data.aiAddonEmail,
      savedAt: Date.now(),
      _scopePhotoCount: (data.scopePhotos || data.photos || []).length,
      _addonPhotoCount: (data.addonPhotos || []).length,
      _audioCount:      (data.audioClips  || []).length,
    };
    localStorage.setItem(LS_PREFIX + id, JSON.stringify(slim));
  } catch {
    try { localStorage.removeItem(LS_PREFIX + id); } catch {}
  }
}

// ── SLIM MIRROR DIRECT READ ─────────────────────────────────────────────────
// Reads localStorage directly, bypassing the in-memory mirror. Needed for
// the recovery check on hydration: we compare the slim mirror's photo count
// (what we last claimed to have) against IDB's actual photo count (what we
// actually have). A mismatch signals possible data loss and we can pull
// from Drive to recover.
export function getFieldSlim(id) {
  if (!id) return null;
  try {
    const raw = localStorage.getItem(LS_PREFIX + id);
    return raw ? (JSON.parse(raw) || null) : null;
  } catch { return null; }
}

// ── DIRTY-FIELD TRACKING ─────────────────────────────────────────────────────
// A persisted set of stop IDs whose local field data has a Drive push that
// hasn't been confirmed yet. queueFieldDriveSync (driveSync.js) marks an id
// dirty when a push is requested and clears it only after the push succeeds.
// App.jsx periodically re-pushes whatever is still dirty, so an edit made
// offline (or a push that 401'd) is retried automatically instead of being
// lost. This replaces the old "re-upload every field record on every action"
// brute-force sync, which saturated the connection and slowed real syncs.
const DIRTY_KEY = "mts-dirty-fields";
const OLD_DIRTY_KEY = "mts-field-dirty";   // under the visit prefix — see NOT_FIELDS
function _readDirty() {
  try {
    const old = localStorage.getItem(OLD_DIRTY_KEY);
    if (old != null) {   // one-time move; keep anything already in the new list
      let a = []; try { a = JSON.parse(old); } catch {}
      let b = []; try { b = JSON.parse(localStorage.getItem(DIRTY_KEY) || "[]"); } catch {}
      const ids = [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].filter(x => typeof x === "string" && x !== "dirty");
      localStorage.setItem(DIRTY_KEY, JSON.stringify([...new Set(ids)]));
      localStorage.removeItem(OLD_DIRTY_KEY);
      _dropBogusDirtyRecord();
    }
  } catch {}
  try { const v = JSON.parse(localStorage.getItem(DIRTY_KEY) || "[]"); return new Set(Array.isArray(v) ? v : []); }
  catch { return new Set(); }
}
function _writeDirty(set) {
  try { localStorage.setItem(DIRTY_KEY, JSON.stringify([...set])); } catch {}
}
export function markFieldDirty(id) {
  if (!id) return;
  const s = _readDirty();
  if (!s.has(id)) { s.add(id); _writeDirty(s); }
}
export function clearFieldDirty(id) {
  if (!id) return;
  const s = _readDirty();
  if (s.delete(id)) _writeDirty(s);
}
export function getDirtyFieldIds() {
  return [..._readDirty()];
}

// ── LIST IDS ────────────────────────────────────────────────────────────────
export async function listFieldIds() {
  try {
    const store = await tx("readonly");
    const keys = await new Promise((ok, err) => {
      const r = store.getAllKeys();
      r.onsuccess = () => ok(r.result || []);
      r.onerror   = () => err(r.error);
    });
    // Also include localStorage-only entries that haven't been migrated yet.
    const lsKeys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(LS_PREFIX)) lsKeys.push(k.slice(LS_PREFIX.length));
    }
    // "remote-seen" is not a visit: the Drive pull's bookkeeping used to live
    // at "mts-field-remote-seen", which this prefix scan mistook for one.
    return [...new Set([...keys, ...lsKeys])].filter(id => !NOT_FIELDS.has(id));
  } catch {
    return [];
  }
}

// ── DELETE ──────────────────────────────────────────────────────────────────
export async function deleteField(id) {
  if (!id) return;
  try {
    const store = await tx("readwrite");
    await new Promise((ok) => {
      const r = store.delete(id);
      r.onsuccess = () => ok();
      r.onerror   = () => ok();
    });
  } catch {}
  try { localStorage.removeItem(LS_PREFIX + id); } catch {}
  mirror.delete(id);
}
