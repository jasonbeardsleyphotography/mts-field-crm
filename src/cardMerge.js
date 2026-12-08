/* ITEM-LEVEL MERGE FOR THE CARD'S PROPOSAL DATA (owner, Dec 7: "the template section does not seem to be syncing well").

   Before: a card's `templates` and `lineItems` travelled as WHOLE values — the background Drive pull took the whole list
   from whichever copy was saved last, an open card never took anything in, and opening a card used the other device's
   templates only if this one had none. Two devices that both touched a card lost one side's work.

   Now every line item carries `at` (when it was last changed, set by stampLineItems), removed items leave a tombstone in
   `lineItemsDel` { id: when removed }, and every template pick / removal is stamped in `templatesAt`
   { "GTC|02GTC:Risk": { on: true|false, at } }. Two copies are merged item by item: the newer change of each item wins,
   a removal wins over anything older than it, and nothing is lost because the other side saved later.

   Items and templates with NO stamp (saved by an app that had not updated yet, or before this change) are KEPT when only one
   copy has them: a missing stamp never counts as a removal; only a tombstone / an "off" stamp removes. (Dec 8: the first
   version treated "unstamped and missing from the newer copy" as removed, which wiped such items and pushed the loss to Drive.) */

const KEEP_DEL_MS = 180 * 86400e3;   // tombstones older than this are dropped (both devices have long since seen them)

const bare = (it) => { if (!it) return ""; const { at, ...rest } = it; return JSON.stringify(rest); };   // eslint-disable-line no-unused-vars

/** After a user edit: stamp new / changed items with `at`, and add a tombstone for every removed id. */
export function stampLineItems(prev = [], next = [], del = {}, now = Date.now()) {
  const before = new Map(prev.map((x) => [x.id, x]));
  const items = next.map((x) => {
    const p = before.get(x.id);
    if (p === x || (p && bare(p) === bare(x))) return x.at || !p?.at ? x : { ...x, at: p.at };
    return { ...x, at: now };
  });
  const ids = new Set(next.map((x) => x.id));
  let d = del || {};
  for (const p of prev) if (!ids.has(p.id)) d = { ...d, [p.id]: now };
  return { items, del: d };
}

const tKey = (cat, name) => `${cat}|${name}`;
const tList = (t = {}) => { const out = []; for (const [cat, arr] of Object.entries(t || {})) for (const n of arr || []) if (n) out.push(tKey(cat, n)); return out; };

/** After a user edit: stamp every template that was added (on) or removed (off). */
export function stampTemplates(prev = {}, next = {}, tAt = {}, now = Date.now()) {
  const a = new Set(tList(prev)), b = new Set(tList(next));
  let m = tAt || {};
  for (const k of b) if (!a.has(k)) m = { ...m, [k]: { on: true, at: now } };
  for (const k of a) if (!b.has(k)) m = { ...m, [k]: { on: false, at: now } };
  return m;
}

const newestOf = (a = {}, b = {}) => {      // merge two stamp maps / tombstone maps, newest wins
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) {
    const av = out[k]; const at = (x) => (typeof x === "number" ? x : x?.at || 0);
    if (av == null || at(v) > at(av)) out[k] = v;
  }
  return out;
};

/** Merge two copies of a card's proposal data. `x` and `y` each have
 *  { lineItems, lineItemsDel, templates, templatesAt, savedAt }. Returns the merged four fields. */
export function mergeProposal(x = {}, y = {}) {
  const yNewer = (y.savedAt || 0) >= (x.savedAt || 0);
  const [older, newer] = yNewer ? [x, y] : [y, x];
  const now = Date.now();

  // tombstones: union, newest time per id, old ones dropped
  const delAll = newestOf(x.lineItemsDel, y.lineItemsDel);
  const del = {}; for (const [id, t] of Object.entries(delAll)) if (now - t < KEEP_DEL_MS) del[id] = t;

  // line items, item by item
  const nItems = new Map((newer.lineItems || []).map((it) => [it.id, it]));
  const oItems = new Map((older.lineItems || []).map((it) => [it.id, it]));
  const out = [];
  const take = (it) => { const gone = delAll[it.id]; if (gone != null && gone >= (it.at || 0)) return; out.push(it); };
  for (const [id, n] of nItems) { const o = oItems.get(id); take(o && (o.at || 0) > (n.at || 0) ? o : n); }
  for (const [id, o] of oItems) {
    if (nItems.has(id)) continue;
    // only on the copy saved earlier: KEEP it — the newer copy may simply never have seen it (e.g. entered on a device that
    // had not updated yet, so it carries no stamp). Only a recorded removal (a tombstone) takes an item out.
    // (Dec 8: the old "unstamped + missing from the newer copy = removed" rule wiped an item entered on a phone still
    // running the older app whenever the other device had saved later, and then pushed that loss back to Drive.)
    take(o);
  }

  // templates: the newer copy's list, then every stamped pick / removal decides
  const tAt = newestOf(x.templatesAt, y.templatesAt);
  const templates = {};
  for (const [cat, arr] of Object.entries(newer.templates || {})) templates[cat] = (arr || []).filter(Boolean);
  for (const [cat, arr] of Object.entries(older.templates || {})) for (const n of arr || []) {
    if (!n) continue; const st = tAt[tKey(cat, n)];
    if (st && !st.on) continue;                                   // removed (stamped) — stays removed
    if (!(templates[cat] || []).includes(n)) templates[cat] = [...(templates[cat] || []), n];   // otherwise keep it
  }
  for (const [k, st] of Object.entries(tAt)) {
    const i = k.indexOf("|"); const cat = k.slice(0, i), n = k.slice(i + 1);
    const has = (templates[cat] || []).includes(n);
    if (st.on && !has) templates[cat] = [...(templates[cat] || []), n];
    if (!st.on && has) templates[cat] = templates[cat].filter((t) => t !== n);
  }
  return { lineItems: out, lineItemsDel: del, templates, templatesAt: tAt };
}

/** Order-free signature, to tell whether a merge changed anything (avoids saves / pushes that change nothing). */
export function proposalSig(p = {}) {
  const items = [...(p.lineItems || [])].sort((a, b) => String(a.id).localeCompare(String(b.id))).map(bare);
  const tpl = Object.keys(p.templates || {}).sort().map((c) => [c, [...(p.templates[c] || [])].filter(Boolean).sort()]);
  return JSON.stringify([items, tpl]);
}
