/* ═══════════════════════════════════════════════════════════════════════════
   Shared site plan — create (authenticated) and read (public).
   ───────────────────────────────────────────────────────────────────────────
   POST /api/plan   → stores a plan, returns { id }. Requires a valid Google
                      access token, so this isn't an open write endpoint.
   GET  /api/plan?id=…  → returns the stored plan. NO auth: the whole point is
                      that a crew member can open the link with no login and no
                      app install.

   Plans are stored in Netlify Blobs (same mechanism as the OAuth sessions in
   oauth-callback.mjs / token.mjs). A link expires 2 years after it was made
   (long enough for any job it was sent for); after that it reads as expired
   and the stored plan is deleted. Plans saved before expiry existed carry no
   date, so they get one the first time they're opened.
   ═══════════════════════════════════════════════════════════════════════════ */

import { getStore as rawGetStore } from "@netlify/blobs";
import { authorizeRequest } from "../lib/accounts.mjs";

const STORE = "mts-plans";
const MAX_BODY = 256 * 1024;              // plans are small: coords + labels + URLs
const ID_RE = /^[a-zA-Z0-9_-]{1,40}$/;
const LIFETIME_MS = 2 * 365 * 24 * 60 * 60 * 1000;   // 2 years

// STRONG reads (CLAUDE.md rule): the app copies the link the instant the button is tapped and the plan is saved a moment
// later; Blobs' default (eventual) read can lag ~60 s, so a crew member who opened the link straight away got "not found".
const getStore = (name) => rawGetStore({ name, consistency: "strong" });
const idOfUrl = (u) => (String(u || "").match(/[?&]id=([a-zA-Z0-9_-]+)/) || String(u || "").match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || [])[1] || null;

const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", ...extra },
  });

// Only an approved, signed-in user may create a plan. (Reading one stays
// public — that is what a crew link is for.) The old check accepted ANY valid
// Google token, from any account and any app.
async function callerIsAuthed(req) {
  return (await authorizeRequest(req, getStore)).ok;
}

export default async (req) => {
  const url = new URL(req.url);

  // GET /api/plan?refs=1 (signed-in only): every Drive photo id that a live crew link shows. The app's "clean up Drive
  // duplicates" tool keeps these: a link keeps pointing at the photo file it was made with, even after the card's photo
  // was re-uploaded (marked up) under the same name — which made the old file look like a deletable duplicate.
  if (req.method === "GET" && url.searchParams.get("refs") === "1") {
    if (!(await callerIsAuthed(req))) return json({ error: "unauthorized" }, 401);
    try {
      const store = getStore(STORE);
      const ids = new Set(); let plans = 0;
      const { blobs } = await store.list();
      for (const b of blobs || []) {
        let plan = null; try { plan = JSON.parse(await store.get(b.key) || "null"); } catch {}
        if (!plan) continue;
        plans++;
        for (const p of plan.pins || []) { const id = idOfUrl(p.photo); if (id) ids.add(id); }
      }
      return json({ plans, ids: [...ids] }, 200, { "Cache-Control": "no-store" });
    } catch {
      return json({ error: "store_error" }, 500);
    }
  }

  if (req.method === "GET") {
    const id = url.searchParams.get("id") || "";
    if (!ID_RE.test(id)) return json({ error: "bad_id" }, 400);
    try {
      const store = getStore(STORE);
      let raw = await store.get(id);
      if (!raw) return json({ error: "not_found" }, 404);
      let plan = null;
      try { plan = JSON.parse(raw); } catch {}
      if (plan && !plan.createdAt) {
        // Made before links expired: start its 2 years now.
        plan.createdAt = Date.now();
        raw = JSON.stringify(plan);
        try { await store.set(id, raw); } catch {}
      }
      if (plan && Date.now() - plan.createdAt > LIFETIME_MS) {
        try { await store.delete(id); } catch {}
        return json({ error: "expired" }, 410, { "Cache-Control": "no-store" });
      }
      return new Response(raw, {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          // Safe to cache: a plan is immutable once created.
          "Cache-Control": "public, max-age=300",
        },
      });
    } catch {
      return json({ error: "store_error" }, 500);
    }
  }

  if (req.method === "POST") {
    if (!(await callerIsAuthed(req))) return json({ error: "unauthorized" }, 401);

    let body;
    try {
      const text = await req.text();
      if (text.length > MAX_BODY) return json({ error: "too_large" }, 413);
      body = JSON.parse(text);
    } catch {
      return json({ error: "bad_json" }, 400);
    }
    if (!body || !Array.isArray(body.pins) || body.pins.length === 0) {
      return json({ error: "no_pins" }, 400);
    }

    // The app now picks the id itself, so it can copy the finished link the
    // instant the button is tapped — iOS only allows a copy during the tap, and
    // waiting for this server round trip was why the link often wasn't copied.
    // A client-chosen id must be long enough to be unguessable (16+ characters
    // of the same charset the /plan/:id route accepts) and must not already
    // exist: an existing plan is never overwritten.
    const { id: wanted, ...plan } = body;
    const CLIENT_ID_RE = /^[a-zA-Z0-9_-]{16,40}$/;
    let id;
    const store = getStore(STORE);
    if (wanted !== undefined) {
      if (typeof wanted !== "string" || !CLIENT_ID_RE.test(wanted)) return json({ error: "bad_id" }, 400);
      try {
        if (await store.get(wanted)) return json({ error: "id_taken" }, 409);
      } catch {
        return json({ error: "store_error" }, 500);
      }
      id = wanted;
    } else {
      // Older app versions don't send one. 20 hex characters = 80 bits.
      id = crypto.randomUUID().replace(/-/g, "").slice(0, 20);
    }
    try {
      await store.set(id, JSON.stringify({ ...plan, createdAt: Date.now() }));
    } catch {
      return json({ error: "store_failed" }, 500);
    }
    return json({ id }, 200, { "Cache-Control": "no-store" });
  }

  return json({ error: "method_not_allowed" }, 405);
};
