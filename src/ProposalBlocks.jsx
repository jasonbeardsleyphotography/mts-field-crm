import { useState, useMemo, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { IconX, IconSparkles } from "./icons";
import { SINGLEOPS_ITEMS, SINGLEOPS_TEMPLATES, itemsForCat, jobTagColor } from "./singleOpsCatalog";
import { useTemplateRecipes, setTemplateRecipe } from "./templateRecipes";

/* ═══════════════════════════════════════════════════════════════════════════
   MTS — Proposal blocks (owner, Dec 1)
   ───────────────────────────────────────────────────────────────────────────
   Every template picked on a card becomes its own block holding the line
   items that go on THAT proposal, so the proposal skill can read exactly what
   to build. A line item = { id, tpl: "<CAT>|<template>", item (SingleOps
   catalog name), target (tree / plant), location, qty, notes }. Line items
   saved before this (no `tpl`) are kept and listed under "Not on a template
   yet", where they can be moved into a block — nothing is ever dropped.
   Picking a template adds its usual items (templateRecipes.js) as rows waiting
   to be filled in. Rows open a bottom sheet with finger-sized pickers.
   Phase two (owner): assign photos to each line item.
   ═══════════════════════════════════════════════════════════════════════════ */

/* LINE ITEMS SWITCHED OFF (owner, Dec 2: "not working well — I'll rebuild it in the future"). Only the template picker
   shows; every line item, recipe and photo link already saved stays on the card untouched. Set true to bring it back. */
const SHOW_LINE_ITEMS = false;
const F = "'Oswald',sans-serif";
const B = "'DM Sans',system-ui,sans-serif";
const NONE = "";                                   // tpl key for "not on a template yet"
const WHERE = ["Front", "Back", "Left side", "Right side", "Side", "Driveway", "Whole property"];
const RECENT = "mts-li-recent";                    // per device; NOT under the mts-field- prefix
const readRecent = () => { try { const r = JSON.parse(localStorage.getItem(RECENT) || "{}"); return { items: r.items || [], targets: r.targets || [] }; } catch { return { items: [], targets: [] }; } };
const pushRecent = (it) => {
  const r = readRecent();
  const up = (list, v) => (v ? [v, ...list.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 14) : list);
  try { localStorage.setItem(RECENT, JSON.stringify({ items: up(r.items, it.item), targets: up(r.targets, (it.target || "").trim()) })); } catch {}
};
const tplKey = (cat, name) => `${cat}|${name}`;
const tplName = (key) => String(key || "").split("|").slice(1).join("|");
const tplCat = (key) => String(key || "").split("|")[0];
/* The SAME template can be on a card more than once (owner, Dec 7: "I need to generate multiples of 1 type of template").
   Each copy is its own entry in templates[cat] with its own line items: the first is the plain name, later ones read
   "02GTC:Risk #2", "#3"… — a plain name, so the keys, sync and stamps all work unchanged. baseTpl() = the real SingleOps
   template name, for everything that looks a template up (its items, its saved recipe). */
/* JOB TAGS ON A PROPOSAL (owner, Dec 7): the card keeps ONE list of job tags for the whole visit, and for now EVERY tag goes
   on EVERY GTC proposal — however many there are and whichever templates they use. This is the one place that says so: the
   future Build List hand-off must call tagsForProposal() for each proposal instead of working tags out itself.
   (PHC / LC proposals: no rule given yet, so none — change here when the owner decides.) */
export const tagsForProposal = (tplKeyStr, jobTags = []) => (tplCat(tplKeyStr) === "GTC" ? [...(jobTags || [])] : []);
/* NUMBERING PER PROPOSAL (owner, Dec 7: "when I create a second proposal, I need a new line item 1"). Every proposal numbers its
   own lines 1, 2, 3… A photo's "#" is then (proposal, number): saved as `lineNo` + `lineTpl` (the proposal's block key). With
   two or more proposals on the card they get letters in order (A, B, C…) so a photo reads "B2" and the builder says
   "PROPOSAL B". Photos numbered before this change have only `lineNo`, which was CARD-WIDE (line 7 = the 7th line counting
   across proposals): photoLine() converts those on the fly, so nothing is lost. */
export const proposalKeys = (templates = {}) => Object.keys(SINGLEOPS_TEMPLATES).flatMap((cat) => (templates[cat] || []).filter(Boolean).map((n) => tplKey(cat, n)));
export const tplLabel = (key) => shortTpl(tplName(key));
export const proposalLetter = (i) => String.fromCharCode(65 + (i % 26));
/** props: [{ key, count }] in card order. → { tpl, n } or null (a photo with no number). */
export function photoLine(p, props) {
  if (!p || !p.lineNo) return null;
  if (p.lineTpl) return { tpl: p.lineTpl, n: p.lineNo };
  if ((props || []).length === 1) return { tpl: props[0].key, n: p.lineNo };
  let left = p.lineNo;
  for (const x of props || []) { if (left <= x.count) return { tpl: x.key, n: left }; left -= x.count; }
  return { tpl: "", n: p.lineNo };
}
/** The small label on a photo: "3", or "B3" when the card has more than one proposal. */
export const lineLabel = (p, props) => { const l = photoLine(p, props); if (!l) return ""; const i = (props || []).findIndex((x) => x.key === l.tpl); return (props || []).length > 1 && i >= 0 ? `${proposalLetter(i)}${l.n}` : String(l.n); };
export const baseTpl = (name) => String(name || "").replace(/ #\d+$/, "");
const nextCopy = (chosen, name) => { if (!chosen.includes(name)) return name; for (let k = 2; ; k++) { const n = `${name} #${k}`; if (!chosen.includes(n)) return n; } };
const newId = () => `li_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const blankRow = (it) => !(it.target || "").trim() && !(it.location || "").trim() && !(it.notes || "").trim();
/** "2 Silver Maple · Back" — how a row reads. */
// Quantity: new line items start at 0, coupons at 1 (owner, Dec 3). Items saved before then with no qty still read as 1.
export const defaultQty = (item) => (/coupon/i.test(String(item || "")) ? 1 : 0);
const qtyOf = (it) => (it.qty === 0 || it.qty === "0" ? 0 : Number(it.qty) || 1);
const arrowBtn = { width: 30, height: 24, borderRadius: 7, background: "#161c2c", border: "1px solid #2a3550", color: "#9fb3c8", fontSize: 10, lineHeight: 1, padding: 0, cursor: "pointer" };
const rowText = (it) => [[it.qty > 1 ? it.qty : null, it.target].filter(Boolean).join(" "), it.location].filter(Boolean).join(" · ");

const chip = (on, color = "#38bdf8") => ({
  minHeight: 36, padding: "6px 12px", borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap",
  background: on ? `${color}2e` : "#121829", border: `1.5px solid ${on ? color : "#2a3550"}`, color: on ? "#f0f8ff" : "#c8d4e4", fontFamily: B,
});
const input = { width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: 10, background: "#0a0c14", border: "1px solid #253049", color: "#e8eef6", fontSize: 16, fontFamily: B, outline: "none" };
const label = { fontSize: 11, fontWeight: 800, color: "#8fa3bb", letterSpacing: 1, textTransform: "uppercase", fontFamily: F, margin: "14px 0 6px" };

/* The bottom sheet for adding / editing one line item. */
function LineItemSheet({ item, blocks, usual, onSave, onDelete, onClose, photos = [], elsewhere = {} }) {
  const [it, setIt] = useState(item);
  const [q, setQ] = useState("");
  const [picking, setPicking] = useState(!item.item);
  const recent = useMemo(readRecent, []);
  // a row on a template only offers that template's operation's item groups (PHC template → PHC groups…)
  const catItems = useMemo(() => (it.tpl ? itemsForCat(tplCat(it.tpl)) : SINGLEOPS_ITEMS), [it.tpl]);
  const set = (p) => setIt((x) => ({ ...x, ...p }));
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    const words = t.split(/\s+/);
    return catItems.filter((i) => { const l = i.toLowerCase(); return words.every((w) => l.includes(w)); }).slice(0, 40);
  }, [q, catItems]);
  const pick = (name) => { set({ item: name }); setPicking(false); setQ(""); };
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const quick = [...new Set([...(usual || []), ...recent.items.filter((r) => catItems.includes(r))])].slice(0, 14);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 400, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} data-li-sheet
           style={{ width: "100%", maxWidth: 560, maxHeight: "90vh", overflowY: "auto", background: "#0f1320", borderTop: "1px solid #2a3550", borderRadius: "16px 16px 0 0",
                    padding: "12px 16px", paddingBottom: "max(16px, env(safe-area-inset-bottom))", boxShadow: "0 -10px 40px rgba(0,0,0,.6)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: "#fff", fontFamily: F, letterSpacing: 1, textTransform: "uppercase" }}>{item.item || item.target ? "Line item" : "New line item"}</div>
            <div style={{ fontSize: 12, color: "#8fa3bb", fontFamily: B, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.tpl ? `${tplCat(it.tpl)} · ${tplName(it.tpl)}` : "Not on a template yet"}</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ width: 40, height: 40, borderRadius: 10, background: "transparent", border: "1px solid #2a3550", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><IconX size={16} color="#c8d4e4" /></button>
        </div>

        {/* WHAT */}
        <div style={label}>What (SingleOps item)</div>
        {!picking && it.item ? (
          <button onClick={() => setPicking(true)} style={{ ...input, textAlign: "left", display: "flex", alignItems: "center", gap: 8, cursor: "pointer", border: "1px solid rgba(56,189,248,.5)" }}>
            <span style={{ flex: 1, fontWeight: 700 }}>{it.item}</span><span style={{ fontSize: 12, color: "#7ec4ff" }}>change</span>
          </button>
        ) : (
          <>
            <input autoFocus={!item.item} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the catalog — e.g. take down, stump, cable" style={input} />
            {matches.length > 0 && (
              <div style={{ marginTop: 6, border: "1px solid #253049", borderRadius: 10, maxHeight: 240, overflowY: "auto" }}>
                {matches.map((m) => (
                  <button key={m} onClick={() => pick(m)} style={{ display: "block", width: "100%", textAlign: "left", padding: "11px 12px", background: m === it.item ? "#1a2540" : "transparent", border: "none", borderBottom: "1px solid #1a2035", color: "#dde6f0", fontSize: 14, cursor: "pointer", fontFamily: B }}>{m}</button>
                ))}
              </div>
            )}
            {q.trim().length >= 2 && !matches.length && <div style={{ fontSize: 12, color: "#F6BF26", marginTop: 6 }}>Nothing in the catalog matches “{q}”.</div>}
            {q.trim().length < 2 && quick.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                {quick.map((m) => <button key={m} onClick={() => pick(m)} style={chip(m === it.item)}>{(usual || []).includes(m) ? "★ " : ""}{m}</button>)}
              </div>
            )}
          </>
        )}

        {/* TREE / TARGET */}
        <div style={label}>Tree / target</div>
        <input value={it.target || ""} onChange={(e) => set({ target: e.target.value })} placeholder="e.g. Silver Maple, Arborvitae hedge" style={input} />
        {recent.targets.length > 0 && (
          <div style={{ display: "flex", gap: 6, overflowX: "auto", marginTop: 8, paddingBottom: 2 }}>
            {recent.targets.map((t) => <button key={t} onClick={() => set({ target: t })} style={{ ...chip((it.target || "").toLowerCase() === t.toLowerCase(), "#10B981"), flexShrink: 0 }}>{t}</button>)}
          </div>
        )}

        {/* WHERE */}
        <div style={label}>Where</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
          {WHERE.map((w) => <button key={w} onClick={() => set({ location: it.location === w ? "" : w })} style={chip(it.location === w, "#8B5CF6")}>{w}</button>)}
        </div>
        <input value={it.location || ""} onChange={(e) => set({ location: e.target.value })} placeholder="or type it — e.g. left of the driveway" style={input} />

        {/* HOW MANY */}
        <div style={label}>How many</div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button onClick={() => set({ qty: Math.max(0, qtyOf(it) - 1) })} aria-label="One less" style={{ width: 52, height: 48, borderRadius: 12, background: "#121829", border: "1px solid #2a3550", color: "#fff", fontSize: 24, cursor: "pointer" }}>−</button>
          <span style={{ minWidth: 40, textAlign: "center", fontSize: 24, fontWeight: 700, color: "#fff", fontFamily: F }}>{qtyOf(it)}</span>
          <button onClick={() => set({ qty: qtyOf(it) + 1 })} aria-label="One more" style={{ width: 52, height: 48, borderRadius: 12, background: "#121829", border: "1px solid #2a3550", color: "#fff", fontSize: 24, cursor: "pointer" }}>+</button>
        </div>

        {/* NOTE */}
        <div style={label}>Note for the proposal</div>
        <textarea value={it.notes || ""} onChange={(e) => set({ notes: e.target.value })} rows={2} placeholder="e.g. over the roof, remove deadwood only, client to move cars" style={{ ...input, resize: "vertical", lineHeight: 1.5 }} />

        {/* PHOTOS */}
        <div style={label}>Photos for this line {(it.photos || []).length ? `· ${(it.photos || []).filter((k) => photos.some((p) => p.key === k)).length}` : ""}</div>
        <PhotoGrid photos={photos} selected={(it.photos || []).filter((k) => photos.some((p) => p.key === k))} elsewhere={elsewhere}
                   onToggle={(k) => set({ photos: toggleIn(it.photos || [], k) })} />

        {/* WHICH TEMPLATE */}
        {blocks.length > 0 && <>
          <div style={label}>On which proposal</div>
          <select value={it.tpl || NONE} onChange={(e) => set({ tpl: e.target.value || undefined })} style={{ ...input, appearance: "auto" }}>
            {blocks.map((k) => <option key={k} value={k}>{tplCat(k)} · {tplName(k)}</option>)}
            <option value={NONE}>Not on a template yet</option>
          </select>
        </>}

        <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
          {onDelete && <button onClick={onDelete} style={{ padding: "13px 16px", borderRadius: 12, background: "transparent", border: "1px solid rgba(200,80,80,.5)", color: "#ff8a8a", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: F, letterSpacing: 0.5 }}>DELETE</button>}
          <button onClick={() => onSave({ ...it, qty: qtyOf(it), target: (it.target || "").trim(), location: (it.location || "").trim(), notes: (it.notes || "").trim() })}
                  disabled={!it.item && !(it.target || "").trim()}
                  style={{ flex: 1, padding: "13px 0", borderRadius: 12, background: "#10B981", border: "none", color: "#04140d", fontSize: 15, fontWeight: 800, cursor: "pointer", fontFamily: F, letterSpacing: 1, opacity: !it.item && !(it.target || "").trim() ? 0.4 : 1 }}>SAVE</button>
        </div>
      </div>
    </div>
  );
}

/* PHOTOS PER LINE ITEM (owner's phase two): a line item keeps the keys of the card's photos that go with it
   (`photos: [key]`, key = photo id / ts / url). Tap a photo to add it, tap again to take it off; the number shows
   the order. A small dot marks photos already on another line. Deleted photos simply stop showing. */
export const pkey = (p) => { const k = p && (p.id || p.ts || p.url); return k ? String(k) : null; };
function PhotoGrid({ photos, selected, onToggle, elsewhere = {}, big }) {
  if (!photos.length) return <div style={{ fontSize: 12.5, color: "#7d8ca3" }}>No photos on this card yet — take some with Camera (or Video's snapshot button), then attach them here.</div>;
  const size = big ? "calc((100% - 18px) / 3)" : "calc((100% - 18px) / 4)";
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {photos.map((ph) => {
        const n = selected.indexOf(ph.key);
        return (
          <button key={ph.key} data-photo={ph.key} onClick={() => onToggle(ph.key)} aria-pressed={n >= 0}
                  style={{ position: "relative", width: size, aspectRatio: "1", padding: 0, borderRadius: 9, overflow: "hidden", cursor: "pointer",
                           border: n >= 0 ? "3px solid #38bdf8" : "1px solid #2a3550", background: "#0a0c14" }}>
            <img src={ph.src} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", opacity: n >= 0 ? 1 : 0.8 }} />
            {n >= 0 && <span style={{ position: "absolute", top: 4, right: 4, minWidth: 24, height: 24, borderRadius: 12, background: "#38bdf8", color: "#04121c", fontSize: 13, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{n + 1}</span>}
            {n < 0 && elsewhere[ph.key] && <span title="Already on another line" style={{ position: "absolute", top: 5, right: 5, width: 10, height: 10, borderRadius: 5, background: "#F6BF26", boxShadow: "0 0 0 2px rgba(0,0,0,.5)" }} />}
            {ph.zone && <span style={{ position: "absolute", left: 4, bottom: 4, fontSize: 9.5, fontWeight: 800, color: "#fff", background: "rgba(0,0,0,.6)", borderRadius: 4, padding: "1px 4px", fontFamily: F, letterSpacing: 0.4 }}>{ph.zone.toUpperCase()}</span>}
          </button>
        );
      })}
    </div>
  );
}
const toggleIn = (list, k) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);

/* Quick photo picker for one line (the 📷 on a row): big tiles, every tap saved at once. */
function PhotoPicker({ it, photos, elsewhere, onToggle, onClose }) {
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const sel = (it.photos || []).filter((k) => photos.some((p) => p.key === k));
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 400, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} data-photo-picker
           style={{ width: "100%", maxWidth: 560, maxHeight: "90vh", overflowY: "auto", background: "#0f1320", borderTop: "1px solid #2a3550", borderRadius: "16px 16px 0 0",
                    padding: "12px 16px", paddingBottom: "max(16px, env(safe-area-inset-bottom))" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: "#fff", fontFamily: F, letterSpacing: 1, textTransform: "uppercase" }}>Photos for this line</div>
            <div style={{ fontSize: 12.5, color: "#a8b8cc", fontFamily: B, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{[it.item, rowText(it)].filter(Boolean).join(" — ")}</div>
          </div>
          <button onClick={onClose} style={{ padding: "10px 16px", borderRadius: 10, background: "#10B981", border: "none", color: "#04140d", fontSize: 14, fontWeight: 800, cursor: "pointer", fontFamily: F, letterSpacing: 1 }}>DONE{sel.length ? ` · ${sel.length}` : ""}</button>
        </div>
        <div style={{ fontSize: 12, color: "#8fa3bb", marginBottom: 8, fontFamily: B }}>Tap the photos that go with this line. Tap again to take one off.</div>
        <PhotoGrid photos={photos} selected={sel} elsewhere={elsewhere} onToggle={onToggle} big />
      </div>
    </div>
  );
}

function Row({ it, onOpen, flagged, photos = [], onPhotos }) {
  const attached = (it.photos || []).map((k) => photos.find((p) => p.key === k)).filter(Boolean);
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "stretch" }}>
      <RowMain it={it} onOpen={onOpen} flagged={flagged} attached={attached} />
      {onPhotos && (
        <button onClick={onPhotos} aria-label="Photos for this line" data-li-photos={it.id}
                style={{ width: 52, flexShrink: 0, borderRadius: 9, cursor: "pointer", background: attached.length ? "rgba(56,189,248,.12)" : "#0e1120",
                         border: `1px solid ${attached.length ? "rgba(56,189,248,.5)" : "#1f2a44"}`, color: attached.length ? "#9ad8ff" : "#7d8ca3",
                         display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, fontFamily: F }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></svg>
          <span style={{ fontSize: 12, fontWeight: 800 }}>{attached.length || "+"}</span>
        </button>
      )}
    </div>
  );
}
function RowMain({ it, onOpen, flagged, attached = [] }) {
  const empty = blankRow(it);
  return (
    <button onClick={onOpen} data-li-row={it.id}
            style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 0, textAlign: "left", padding: "9px 10px", borderRadius: 9, cursor: "pointer",
                     background: "#0e1120", border: `1px solid ${!it.item ? "rgba(246,191,38,.45)" : empty ? "rgba(246,191,38,.3)" : "#1f2a44"}` }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 13.5, fontWeight: 700, color: it.item ? "#e6edf6" : "#F6BF26", fontFamily: B }}>{it.item || "⚠ Pick the SingleOps item"}</span>
        <span style={{ display: "block", fontSize: 12.5, color: empty ? "#d9b54a" : "#a8b8cc", marginTop: 1 }}>{empty ? "Tap to fill in the tree, where and how many" : rowText(it)}</span>
        {it.notes && <span style={{ display: "block", fontSize: 11.5, color: "#7d8ca3", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.notes}</span>}
        {flagged && <span style={{ display: "block", fontSize: 10.5, color: "#7ec4ff", marginTop: 2 }}>suggested from your notes</span>}
        {attached.length > 0 && (
          <span style={{ display: "flex", gap: 4, marginTop: 5 }}>
            {attached.slice(0, 5).map((ph) => <img key={ph.key} src={ph.src} alt="" loading="lazy" style={{ width: 34, height: 34, borderRadius: 5, objectFit: "cover", border: "1px solid #2a3550" }} />)}
            {attached.length > 5 && <span style={{ alignSelf: "center", fontSize: 12, color: "#9ad8ff" }}>+{attached.length - 5}</span>}
          </span>
        )}
      </span>
      <span style={{ color: "#5d6f8a", fontSize: 18, flexShrink: 0 }}>›</span>
    </button>
  );
}

/* Template's own line items — the item NAMES SingleOps puts on a proposal made from each template (read from SingleOps,
   + → Proposal → Use Template, Dec 3; names only, no prices). Picking a template on a card adds these as rows straight
   away (qty 0, coupons 1). A template not listed here falls back to the items saved with ★ Save as standard items. */
export const templateItems = {
  "PHC - Blank": [],
  "02GTC:Shape": ["Size and Shape Hand Pruning", "$300 Coupon Group"],
  "02GTC:Clearance": ["Clearance Pruning", "$300 Coupon Group"],
  "01GTC:Stump50": ["Stump Grinding", "$50 Coupon Group"],
  "02GTC:Risk": ["Risk Reduction Pruning", "$300 Coupon Group"],
  "LC 6 + A&C": ["LAWN CARE - April - Plus Pre-Emergent", "LAWN CARE - May - Plus Pre-Emergent", "LAWN CARE - June - Plus Grub Control", "LAWN CARE - July - Plus Carbon", "LAWN CARE - September", "LAWN CARE - October", "NYSDEC", "LAWN CARE -  August - Aeration", "LAWN CARE - August - Compost"],
  "PHC - BTM4": ["APRIL - FOLIAR - Dormant Insects/Mites", "MAY - FOLIAR - Caterpillar", "JULY - FOLIAR - Caterpillar", "SEPTEMBER - FOLIAR - Caterpillar", "NYSDEC"],
  "PHC - Needlecast3": ["MAY - FOLIAR - Needlecast Treatment 1", "MAY - FOLIAR - Needlecast Treatment 2", "JUNE - FOLIAR - Needlecast Treatment 3", "NYSDEC"],
  "01GTC:RMVL": ["Tree Take Down (With wood removal)", "$300 Coupon Group"],
  "01GTC:RMVL Existing Debris": ["Existing Brush/Wood Removal", "$300 Coupon Group"],
  "01GTC:RMVL Without Wood": ["Tree Take Down (Without wood removal)", "$300 Coupon Group"],
  "01GTC:RMVL/GRND": ["Tree Take Down (With wood removal)", "$300 Coupon Group", "Stump Grinding"],
  "01GTC:RMVL/GRND/DEBRIS": ["Tree Take Down (With wood removal)", "$300 Coupon Group", "Stump Grinding", "Stump Debris Removal"],
  "01GTC:RMVL/GRND/DEBRIS/SEED": ["Tree Take Down (With wood removal)", "$300 Coupon Group", "Stump Grinding", "Stump Debris Removal", "Soil and Seed Installation"],
  "01GTC:Stump300": ["Stump Grinding", "$300 Coupon Group"],
  "02GTC:Rejuvination": ["Rejuvenation Pruning", "$300 Coupon Group"],
  "02GTC:Restoration": ["Restoration Pruning", "$300 Coupon Group"],
  "02GTC:Shear": ["Size and Shape Shearing", "$300 Coupon Group"],
  "02GTC:Structural": ["Structural Improvement Pruning", "$300 Coupon Group"],
  "03GTC:Emergency Service": ["*EMERGENCY TREE SERVICES*", "$300 Coupon Group"],
  "03GTC:HMI": ["*EMERGENCY TREE SERVICES*", "$300 Coupon Group"],
  "03GTC:Priority Service": ["*PRIORITY TREE SERVICES*", "$300 Coupon Group"],
  "LC Pesticide Free": ["PESTICIDE FREE LAWN CARE - April", "PESTICIDE FREE LAWN CARE - May", "PESTICIDE FREE LAWN CARE - June", "PESTICIDE FREE LAWN CARE - July Plus Carbon", "PESTICIDE FREE LAWN CARE - August Plus Carbon", "PESTICIDE FREE LAWN CARE - September", "PESTICIDE FREE LAWN CARE - October"],
  "PHC - Boxwood4": ["APRIL - SOIL SYSTEMIC - Insects/Mites", "MAY - FOLIAR - Mites", "JUNE - FOLIAR - Insects", "SEPTEMBER - FOLIAR - Dormant Insects/Mites", "NYSDEC"],
  "PHC - Canker": ["JULY - BARK DRENCH - Disease Treatment", "AUGUST - BARK DRENCH - Disease Treatment", "NYSDEC"],
  "PHC - Disease3": ["MARCH - FOLIAR - Deciduous Disease 1", "APRIL - FOLIAR - Deciduous Disease 2", "APRIL - FOLIAR - Deciduous Disease 3", "NYSDEC"],
  "TICK + MOSQUITO - MARCH - NOV": ["MARCH - Tick and Mosquito", "APRIL - Tick and Mosquito", "MAY - Tick and Mosquito", "JUNE - Tick and Mosquito", "JULY - Tick and Mosquito", "AUGUST - Tick and Mosquito", "SEPTEMBER - Tick and Mosquito", "OCTOBER - Tick and Mosquito", "NOVEMBER - Tick and Mosquito", "NYSDEC"],
  "TICK + MOSQUITO - MAY - SEPTEMBER": ["MAY - Tick and Mosquito", "JUNE - Tick and Mosquito", "JULY - Tick and Mosquito", "AUGUST - Tick and Mosquito", "SEPTEMBER - Tick and Mosquito", "NYSDEC"]
};
// SingleOps sometimes stores a template name with a trailing space ("TICK + MOSQUITO - MARCH - NOV ").
const tplItemsFor = (name) => templateItems[baseTpl(String(name || "").trim())];
/** "01GTC:Risk" → "Risk", "PHC - Boxwood4" → "Boxwood4", "LC 6 + A&C" → "6 + A&C". */
export const shortTpl = (name) => String(name || "").replace(/^\d*\s*(GTC|PHC|LC)\s*[:\-–]\s*/i, "").replace(/^(LC)\s+/i, "").trim() || name;

/* PROPOSAL BUILDER (owner, Dec 3): tap a template bar → a full-screen page with that proposal's line items, numbered
   (the numbers match the photos' # numbers), each with − / + quantity and ✕; tap a row for tree / where / note. Below:
   add line items straight from here — the template's standard items and recent items as one-tap chips, or search the
   whole SingleOps catalog. Everything is saved on the card as it happens (the same lineItems array as before). */
// TARGET on each builder row (owner, Dec 10: the 🎤 button is replaced by the I / R / O switch — the keyboard's own mic still works).
// Keeps its own text while typing and saves after a short pause / on leaving the box, so the card isn't
// re-rendered on every letter.
/* INCLUDED / RECOMMENDED / OPTIONAL (owner, Dec 10 — for mapping the proposal into SingleOps): `opt` on each line item,
   "I" (default — also what a missing value means), "R" or "O". One compact button, each tap moves to the next. */
export const OPT_CYCLE = ["I", "R", "O"];
export const optOf = (it) => (it && (it.opt === "R" || it.opt === "O") ? it.opt : "I");
const OPT_LOOK = {
  I: { name: "Included",    bg: "#161c2c",               bd: "#2a3550", fg: "#c8d4e4" },
  R: { name: "Recommended", bg: "rgba(16,185,129,.18)",  bd: "#10B981", fg: "#7fe0a8" },
  O: { name: "Optional",    bg: "rgba(246,191,38,.16)",  bd: "#F6BF26", fg: "#F6BF26" },
};
function OptButton({ value, onChange }) {
  const v = OPT_CYCLE.includes(value) ? value : "I";
  const look = OPT_LOOK[v];
  const next = OPT_CYCLE[(OPT_CYCLE.indexOf(v) + 1) % OPT_CYCLE.length];
  return (
    <button onClick={() => onChange(next)} data-opt={v} aria-label={`${look.name} — tap for ${OPT_LOOK[next].name}`} title={look.name}
            style={{ width: 38, height: 34, flexShrink: 0, borderRadius: 8, cursor: "pointer", padding: 0, touchAction: "manipulation",
                     background: look.bg, border: `1.5px solid ${look.bd}`, color: look.fg, fontSize: 17, fontWeight: 800, fontFamily: F }}>
      {v}
    </button>
  );
}
function TargetField({ value, onCommit, opt, onOpt }) {
  const [text, setText] = useState(value);
  const focused = useRef(false);
  const timer = useRef(null);
  useEffect(() => { if (!focused.current) setText(value); }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const commit = (v) => { clearTimeout(timer.current); onCommit(v.trim()); };
  const change = (v) => { setText(v); clearTimeout(timer.current); timer.current = setTimeout(() => onCommit(v.trim()), 700); };
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 5 }}>
      <input value={text} data-target-input placeholder="Target — e.g. Silver Maple"
             onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; commit(text); }}
             onChange={(e) => change(e.target.value)} enterKeyHint="done"
             onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
             style={{ ...input, flex: 1, minWidth: 0, padding: "6px 10px" }} />
      <OptButton value={opt} onChange={onOpt} />
    </div>
  );
}

// QUANTITY PAD (owner, Dec 3: "I need to go from 3 up to 72 quite frequently"): tap the number → big keypad.
// The first key REPLACES the old number (3 → tap 7, 2 → 72); quick buttons set a common amount at once.
/* QUANTITY PAD (owner, Dec 7): a decimal point — he often sells .25, .5 or .75 — and quick buttons 3, 6, 7.5, 9, 12, 15, 24.
   The first key REPLACES the old number; "." starts "0."; at most 2 digits after the point. */
const QUICK_QTY = [3, 6, 7.5, 9, 12, 15, 24];
const padNum = (t) => { const n = parseFloat(t); return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0; };
function QtyPad({ item, value, onSet, onClose }) {
  const [txt, setTxt] = useState(String(value));
  const [fresh, setFresh] = useState(true);
  const press = (d) => {
    setTxt((t) => {
      const base = fresh || t === "0" ? "" : t;
      if (d === ".") return base.includes(".") ? base : (base || "0") + ".";
      const dot = base.indexOf(".");
      if (dot >= 0 && base.length - dot > 2) return base;          // two decimal places is plenty (.25, .75)
      return (base + d).slice(0, 7);
    });
    setFresh(false);
  };
  const back = () => { setFresh(false); setTxt((t) => (t.length > 1 ? t.slice(0, -1) : "0")); };
  const n = padNum(txt);
  useEffect(() => {
    const k = (e) => { if (/^\d$/.test(e.key) || e.key === "." || e.key === ",") press(e.key === "," ? "." : e.key); else if (e.key === "Backspace") back(); else if (e.key === "Enter") onSet(n); else if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  });
  const key = { height: 62, borderRadius: 14, background: "#161c2c", border: "1px solid #2a3550", color: "#fff", fontSize: 26, fontWeight: 700, fontFamily: F, cursor: "pointer" };
  return (
    <div data-qty-pad onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 420, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 480, background: "#0d1220", borderTop: "1px solid #253049", borderRadius: "18px 18px 0 0", padding: "14px 14px", paddingBottom: "max(16px, env(safe-area-inset-bottom))" }}>
        <div style={{ fontSize: 12.5, color: "#93a3b8", fontFamily: B, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Quantity · {item}</div>
        <div data-pad-value style={{ fontSize: 44, fontWeight: 800, color: fresh ? "#7d8ca3" : "#fff", fontFamily: F, textAlign: "center", margin: "4px 0 10px" }}>{fresh ? n : txt}</div>
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${QUICK_QTY.length}, 1fr)`, gap: 6, marginBottom: 10 }}>
          {QUICK_QTY.map((q) => (
            <button key={q} data-pad-quick={q} onClick={() => onSet(q)} style={{ height: 40, borderRadius: 10, background: "rgba(56,189,248,.12)", border: "1px solid #2a4a66", color: "#bfe6ff", fontSize: 14, fontWeight: 700, fontFamily: F, cursor: "pointer", padding: 0 }}>{q}</button>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => <button key={d} data-pad-key={d} onClick={() => press(d)} style={key}>{d}</button>)}
          <button data-pad-key="." onClick={() => press(".")} aria-label="Decimal point" style={{ ...key, fontSize: 34 }}>.</button>
          <button data-pad-key="0" onClick={() => press("0")} style={key}>0</button>
          <button onClick={back} aria-label="Delete a digit" style={{ ...key, fontSize: 22 }}>⌫</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 2fr", gap: 8, marginTop: 10 }}>
          <button onClick={onClose} style={{ height: 54, borderRadius: 14, background: "transparent", border: "1px solid #2a3550", color: "#c8d4e4", fontSize: 15, fontWeight: 700, fontFamily: B, cursor: "pointer" }}>Cancel</button>
          <button onClick={() => { setTxt("0"); setFresh(false); }} style={{ height: 54, borderRadius: 14, background: "transparent", border: "1px solid #2a3550", color: "#c8d4e4", fontSize: 15, fontWeight: 700, fontFamily: B, cursor: "pointer" }}>Clear</button>
          <button data-pad-set onClick={() => onSet(n)} style={{ height: 54, borderRadius: 14, background: "#10B981", border: "none", color: "#04140d", fontSize: 17, fontWeight: 800, fontFamily: F, letterSpacing: 1, cursor: "pointer" }}>SET {n}</button>
        </div>
      </div>
    </div>
  );
}

/* Stump work lines (grinding, debris removal, soil & seed) usually cover the same trees as the removal: they get a
   "Same as #n" button that copies the first TREE TAKE-DOWN line's target on that proposal (owner, Dec 7). */
const STUMP_LINE = /stump|soil and seed|soil & seed/i;
const TREE_REMOVAL = /take ?down|tree removal/i;
function ProposalBuilder({ tkey, jobTags = [], letter = "", start = 0, items, standard, onAdd, onQty, onMove, onTarget, onOpt, onRemove, onEdit, onSaveStandard, onClose, photoCounts }) {
  const [q, setQ] = useState("");
  const [added, setAdded] = useState("");
  const [confirmDel, setConfirmDel] = useState(null);
  const [padFor, setPadFor] = useState(null);   // line item whose quantity pad is open
  const recent = useMemo(readRecent, []);
  const catItems = useMemo(() => itemsForCat(tplCat(tkey)), [tkey]);   // only this operation's item groups (owner, Dec 7)
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase(); if (t.length < 2) return [];
    const w = t.split(/\s+/);
    return catItems.filter((i) => { const l = i.toLowerCase(); return w.every((x) => l.includes(x)); }).slice(0, 40);
  }, [q, catItems]);
  const inCount = (name) => items.filter((it) => it.item === name).length;
  const [flash, setFlash] = useState(null);
  const searchRef = useRef(null);
  const add = (name, fromSearch = false) => {
    const id = onAdd(name);
    setAdded(name); setTimeout(() => setAdded((a) => (a === name ? "" : a)), 1600);
    if (fromSearch) {   // one tap = on the proposal: clear the search, drop the keyboard, show the new line (owner, Dec 10)
      setQ(""); try { searchRef.current?.blur(); } catch { /* ignore */ }
    }
    if (id) {
      setFlash(id); setTimeout(() => setFlash((f) => (f === id ? null : f)), 1500);
      if (fromSearch) setTimeout(() => { try { document.querySelector(`[data-builder-row="${id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { /* ignore */ } }, 60);
    }
  };
  const name = tplName(tkey);
  const srcIdx = items.findIndex((x) => TREE_REMOVAL.test(x.item || "") && !STUMP_LINE.test(x.item || "") && (x.target || "").trim());
  const recentOnly = recent.items.filter((r) => !standard.includes(r) && catItems.includes(r)).slice(0, 10);
  const chipRow = (list, star) => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      {list.map((m) => {
        const n = inCount(m);
        return (
          <button key={m} onClick={() => add(m)} data-add-item={m}
                  style={{ ...chip(n > 0, star ? "#F6BF26" : "#38bdf8"), minHeight: 42, fontSize: 13.5, display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 16, lineHeight: 1 }}>+</span>{m}{n > 0 && <b style={{ fontSize: 11, color: "#7fe0a8" }}>✓{n > 1 ? n : ""}</b>}
          </button>
        );
      })}
    </div>
  );
  return (
    <div data-proposal-builder style={{ position: "fixed", inset: 0, zIndex: 350, background: "#0b0f1a", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", paddingTop: "max(10px, var(--safe-top, 0px), env(safe-area-inset-top))", background: "#0d1220", borderBottom: "1px solid #1f2a44" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: "#38bdf8", letterSpacing: 1, fontFamily: F }}>{tplCat(tkey)} PROPOSAL{letter ? ` ${letter}` : ""}</div>
          <div style={{ fontSize: 20, fontWeight: 700, color: "#fff", fontFamily: F, letterSpacing: 0.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{shortTpl(name)}</div>
        </div>
        <button onClick={onClose} style={{ padding: "12px 18px", borderRadius: 12, background: "#10B981", border: "none", color: "#04140d", fontSize: 15, fontWeight: 800, fontFamily: F, letterSpacing: 1, cursor: "pointer" }}>DONE</button>
      </div>
      <div style={{ flex: 1, overflowY: "auto", WebkitOverflowScrolling: "touch", padding: "12px 14px", paddingBottom: "max(24px, env(safe-area-inset-bottom))" }}>
        {tagsForProposal(tkey, jobTags).length > 0 && (
          <div data-proposal-tags style={{ marginBottom: 4 }}>
            <div style={{ ...label, marginTop: 2 }}>Job tags · on every GTC proposal on this card</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {tagsForProposal(tkey, jobTags).map((t) => <span key={t} style={{ padding: "4px 9px", borderRadius: 7, background: `color-mix(in srgb, ${jobTagColor(t)} 22%, #0b0f1a)`, border: `1px solid ${jobTagColor(t)}`, color: "#eef3f9", fontSize: 11.5, fontWeight: 700, fontFamily: B }}>{t}</span>)}
            </div>
          </div>
        )}
        <div style={label}>Line items on this proposal · {items.length}</div>
        {!items.length && <div style={{ fontSize: 13, color: "#7d8ca3", padding: "6px 2px 10px", fontFamily: B }}>Nothing yet — add line items below.</div>}
        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          {items.map((it, i) => {
            const sub = [it.location, it.notes].filter(Boolean).join(" · ") + (photoCounts[i + 1] ? `${it.location || it.notes ? " · " : ""}📷 ${photoCounts[i + 1]}` : "");
            return (
            <div key={it.id} data-builder-row={it.id} style={{ padding: "6px 7px", borderRadius: 10, background: flash === it.id ? "#173327" : "#111727", border: `1px solid ${flash === it.id ? "#10B981" : "#1f2a44"}`, transition: "background .4s, border-color .4s" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 3, flexShrink: 0 }}>
                <span style={{ width: 24, height: 24, borderRadius: 12, background: "#F6BF26", color: "#1a1400", fontSize: 13, fontWeight: 800, fontFamily: F, display: "flex", alignItems: "center", justifyContent: "center" }} title="Photos with this # go with this line">{start + i + 1}</span>
                <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <button onClick={() => onMove(it, -1)} disabled={i === 0} aria-label="Move up" data-move-up
                          style={{ ...arrowBtn, width: 24, height: 15, fontSize: 8, opacity: i === 0 ? 0.25 : 1 }}>▲</button>
                  <button onClick={() => onMove(it, 1)} disabled={i === items.length - 1} aria-label="Move down" data-move-down
                          style={{ ...arrowBtn, width: 24, height: 15, fontSize: 8, opacity: i === items.length - 1 ? 0.25 : 1 }}>▼</button>
                </span>
              </span>
              <button onClick={() => onEdit(it)} style={{ flex: 1, minWidth: 0, textAlign: "left", background: "none", border: "none", padding: 0, cursor: "pointer" }}>
                <span style={{ display: "block", fontSize: 13.5, fontWeight: 700, lineHeight: 1.25, color: it.item ? "#eef3f9" : "#F6BF26", fontFamily: B }}>{it.item || "⚠ Pick the SingleOps item"}</span>
                {sub && <span style={{ display: "block", fontSize: 11.5, color: "#93a3b8", marginTop: 1, fontFamily: B }}>{sub}</span>}
              </button>
              <span style={{ display: "flex", alignItems: "center", gap: 3, flexShrink: 0 }}>
                <button onClick={() => onQty(it, Math.max(0, qtyOf(it) - 1))} aria-label="One less" style={{ width: 30, height: 32, borderRadius: 8, background: "#161c2c", border: "1px solid #2a3550", color: "#fff", fontSize: 18, padding: 0, cursor: "pointer" }}>−</button>
                <button onClick={() => setPadFor(it)} data-qty aria-label="Type the quantity"
                        style={{ minWidth: 40, height: 32, padding: "0 5px", borderRadius: 8, background: "#0a0c14", border: "1.5px solid #38bdf8", color: "#fff", fontSize: 15, fontWeight: 800, fontFamily: F, cursor: "pointer", opacity: qtyOf(it) ? 1 : 0.6 }}>{qtyOf(it)}</button>
                <button onClick={() => onQty(it, qtyOf(it) + 1)} aria-label="One more" style={{ width: 30, height: 32, borderRadius: 8, background: "#161c2c", border: "1px solid #2a3550", color: "#fff", fontSize: 18, padding: 0, cursor: "pointer" }}>+</button>
              </span>
              {confirmDel === it.id ? (
                <button onClick={() => { onRemove(it.id); setConfirmDel(null); }} style={{ padding: "8px 7px", borderRadius: 8, background: "rgba(200,60,60,.2)", border: "1px solid rgba(200,60,60,.5)", color: "#ff7070", fontSize: 10.5, fontWeight: 800, cursor: "pointer", fontFamily: F }}>REMOVE?</button>
              ) : (
                <button onClick={() => { setConfirmDel(it.id); setTimeout(() => setConfirmDel((c) => (c === it.id ? null : c)), 3500); }} aria-label="Remove" style={{ width: 30, height: 32, borderRadius: 8, background: "transparent", border: "1px solid #2a3550", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, padding: 0 }}><IconX size={13} color="#c08a8a" /></button>
              )}
            </div>
            <TargetField value={it.target || ""} onCommit={(v) => onTarget(it, v)} opt={optOf(it)} onOpt={(v) => onOpt(it, v)} />
            {(() => {   // stump lines: one tap copies the target of the tree removal on this proposal (owner, Dec 7)
              if (!STUMP_LINE.test(it.item || "") || srcIdx < 0 || srcIdx === i) return null;
              const src = items[srcIdx].target.trim();
              if (src === (it.target || "").trim()) return <div data-copy-target-done style={{ marginTop: 6, fontSize: 12, color: "#7fe0a8", fontFamily: B }}>✓ Same target as #{start + srcIdx + 1}</div>;
              return (
                <button data-copy-target onClick={() => onTarget(it, src)}
                        style={{ marginTop: 5, width: "100%", minHeight: 34, display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: 10, background: "rgba(56,189,248,.10)", border: "1px dashed #2a4a66", color: "#bfe6ff", fontSize: 13, fontWeight: 600, fontFamily: B, cursor: "pointer", textAlign: "left" }}>
                  <span style={{ fontSize: 15 }}>⧉</span>
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Same as #{start + srcIdx + 1}: “{src}”</span>
                </button>
              );
            })()}
            </div>
            );
          })}
        </div>

        {items.length > 1 && <div style={{ fontSize: 11.5, color: "#7d8ca3", marginTop: 8, fontFamily: B }}>▲ ▼ = the order on the proposal · tap the blue number to type a quantity</div>}
        <div style={{ ...label, marginTop: 22 }}>Add line items</div>
        <input ref={searchRef} data-item-search value={q} onChange={(e) => setQ(e.target.value)} placeholder={`🔎 Search ${tplCat(tkey)} item groups — e.g. ${tplCat(tkey) === "PHC" ? "foliar, bark drench" : tplCat(tkey) === "LC" ? "lawn care, aeration" : "take down, stump, cable"}`} style={input} />
        {matches.length > 0 && (
          <div style={{ marginTop: 8, border: "1px solid #253049", borderRadius: 12, overflow: "hidden" }}>
            {matches.map((m) => {
              const n = inCount(m);
              return (
                <button key={m} onMouseDown={(e) => e.preventDefault()} onClick={() => add(m, true)} data-add-item={m} data-search-hit style={{ touchAction: "manipulation", display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "13px 12px", background: "transparent", border: "none", borderBottom: "1px solid #1a2035", color: "#e2e9f2", fontSize: 14.5, cursor: "pointer", fontFamily: B }}>
                  <span style={{ width: 28, height: 28, borderRadius: 14, background: "rgba(56,189,248,.15)", color: "#7fd3ff", fontSize: 18, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>+</span>
                  <span style={{ flex: 1 }}>{m}</span>
                  {n > 0 && <b style={{ fontSize: 12, color: "#7fe0a8" }}>✓ on it{n > 1 ? ` ×${n}` : ""}</b>}
                </button>
              );
            })}
          </div>
        )}
        {q.trim().length >= 2 && !matches.length && <div style={{ fontSize: 13, color: "#F6BF26", marginTop: 8 }}>Nothing in the catalog matches “{q}”.</div>}
        {added && <div style={{ fontSize: 13, color: "#7fe0a8", marginTop: 8, fontFamily: B }}>✓ Added {added}</div>}
        {q.trim().length < 2 && <>
          <div style={{ ...label, color: "#d9b54a" }}>Standard for {shortTpl(name)}</div>
          {standard.length ? chipRow(standard, true) : (
            <div style={{ fontSize: 12.5, color: "#7d8ca3", fontFamily: B }}>None set yet. Add this template's usual line items, then tap “★ Save as standard items” — next time they're one tap here.</div>
          )}
          {recentOnly.length > 0 && <>
            <div style={label}>Recent</div>
            {chipRow(recentOnly, false)}
          </>}
        </>}
        {items.some((it) => it.item) && (
          <button onClick={onSaveStandard} style={{ marginTop: 20, width: "100%", minHeight: 44, borderRadius: 12, background: "transparent", border: "1px solid #3a3a24", color: "#d9c06a", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: B }}>
            ★ Save as standard items for {shortTpl(name)}
          </button>
        )}
      </div>
      {padFor && <QtyPad item={padFor.item || "Line item"} value={qtyOf(padFor)} onClose={() => setPadFor(null)}
                         onSet={(n) => { onQty(padFor, n); setPadFor(null); }} />}
    </div>
  );
}

export default function ProposalBlocks({ templates, setTemplates, lineItems, setLineItems, jobTags = [], token, photos = [],
                                         suggestions = [], onAccept, onAcceptAll, onDismiss, onFromNotes, fromNotesBusy, fromNotesError }) {
  const recipes = useTemplateRecipes(token);
  const [sheet, setSheet] = useState(null);           // { item, isNew }
  const [confirmRemove, setConfirmRemove] = useState(null);
  const [picker, setPicker] = useState(null);         // line id whose photos are being picked
  const [building, setBuilding] = useState(null);     // template key whose proposal builder is open
  const blocks = useMemo(() => proposalKeys(templates), [templates]);
  // photos per # number (the photo's lineNo), for "📷 n" on each numbered line
  // (per proposal: { [proposalKey]: { [n]: how many photos } })
  const photoNoCounts = useMemo(() => { const props = blocks.map((k) => ({ key: k, count: lineItems.filter((x) => x.tpl === k).length })); const c = {}; photos.forEach((p) => { const l = photoLine(p, props); if (l) { c[l.tpl] = c[l.tpl] || {}; c[l.tpl][l.n] = (c[l.tpl][l.n] || 0) + 1; } }); return c; }, [photos, lineItems, blocks]);
  // photo key → how many lines use it (for the "already on another line" dot)
  const usedBy = useMemo(() => { const m = {}; lineItems.forEach((li) => (li.photos || []).forEach((k) => { (m[k] = m[k] || new Set()).add(li.id); })); return m; }, [lineItems]);
  const elsewhereFor = (id) => Object.fromEntries(Object.entries(usedBy).filter(([, ids]) => [...ids].some((x) => x !== id)).map(([k]) => [k, true]));
  const togglePhoto = (id, k) => setLineItems((prev) => prev.map((x) => (x.id === id ? { ...x, photos: toggleIn(x.photos || [], k) } : x)));
  const [note, setNote] = useState("");
  const byTpl = useMemo(() => {
    const out = {};
    lineItems.forEach((it, i) => { const k = it.tpl && blocks.includes(it.tpl) ? it.tpl : NONE; (out[k] = out[k] || []).push([it, i]); });
    // ORDER on the proposal (owner, Dec 3): `ord` on each item (set by ▲ ▼ and when added), else its place in the list.
    // Kept on the item itself because the sync merge does not keep array order.
    const rank = ([it, i]) => (typeof it.ord === "number" ? it.ord : i);
    Object.keys(out).forEach((k) => { out[k] = out[k].sort((a, b) => rank(a) - rank(b) || a[1] - b[1]).map(([it]) => it); });
    return out;
  }, [lineItems, blocks]);
  const flash = (t) => { setNote(t); setTimeout(() => setNote(""), 2400); };

  const addTemplate = (cat, name) => {
    const chosen = (templates[cat] || []).filter(Boolean);
    if (!name) return;
    const entry = nextCopy(chosen, name);          // a second pick of the same template becomes "… #2" (its own proposal)
    setTemplates((prev) => ({ ...prev, [cat]: [...(prev[cat] || []).filter(Boolean), entry] }));
    // the template's own SingleOps items always load (owner, Dec 3); saved recipes only while the old blocks are on
    const usual = tplItemsFor(name) || (SHOW_LINE_ITEMS ? recipes[name]?.items || [] : []);
    if (usual.length) {
      const key = tplKey(cat, entry);
      const at = Date.now();
      setLineItems((prev) => [...prev, ...usual.map((item, i) => ({ id: newId(), tpl: key, item, target: "", location: "", qty: defaultQty(item), notes: "", ord: at + i }))]);
      flash(`Added ${usual.length} line item${usual.length === 1 ? "" : "s"} from ${shortTpl(entry)}.`);
    }
  };
  // Removing a template never loses work: rows you filled in move to "Not on a template yet";
  // only untouched usual-item rows go.
  const removeTemplate = (key) => {
    const cat = tplCat(key), name = tplName(key);
    setTemplates((prev) => ({ ...prev, [cat]: (prev[cat] || []).filter((x) => x && x !== name) }));
    // with line items switched off, taking a template off leaves every saved line item exactly as it is
    if (SHOW_LINE_ITEMS) setLineItems((prev) => prev.filter((it) => !(it.tpl === key && blankRow(it))).map((it) => (it.tpl === key ? { ...it, tpl: undefined } : it)));
    // with blocks off: only the template's own rows that were never touched go (no target/where/note, qty unchanged, no photos)
    else setLineItems((prev) => prev.filter((it) => !(it.tpl === key && blankRow(it) && !(it.photos || []).length && (it.qty ?? 0) === defaultQty(it.item))));
    setConfirmRemove(null);
  };
  const saveUsual = (key) => {
    const items = (byTpl[key] || []).map((it) => it.item).filter(Boolean);
    setTemplateRecipe(token, baseTpl(tplName(key)), items);
    flash(items.length ? `Saved: picking ${tplName(key)} will add these ${items.length} items.` : `Cleared the usual items for ${tplName(key)}.`);
  };
  const save = (it) => {
    pushRecent(it);
    setLineItems((prev) => (prev.some((x) => x.id === it.id) ? prev.map((x) => (x.id === it.id ? it : x)) : [...prev, it]));
    setSheet(null);
  };
  const remove = (id) => { setLineItems((prev) => prev.filter((x) => x.id !== id)); setSheet(null); };

  const block = (key) => {
    if (!SHOW_LINE_ITEMS) {
      // one full-width bar per template (owner, Dec 3): short name, its line-item count; tap = the proposal builder
      if (!key) return null;
      const n = (byTpl[key] || []).length;
      return (
        <div key={key} data-block={key} style={{ display: "flex", alignItems: "stretch", width: "100%", marginTop: 8, borderRadius: 10, background: "rgba(56,189,248,.10)", border: "1px solid rgba(56,189,248,.5)", overflow: "hidden" }}>
          <button onClick={() => setBuilding(key)} data-open-builder={key} style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 10, padding: "11px 12px", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}>
            <span style={{ fontSize: 10.5, fontWeight: 800, color: "#38bdf8", fontFamily: F, letterSpacing: 0.6, flexShrink: 0 }}>{tplCat(key)}</span>
            <span style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 700, color: "#f0f8ff", fontFamily: B, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{shortTpl(tplName(key))}</span>
            <span style={{ fontSize: 12, color: n ? "#9ad8ff" : "#7d8ca3", fontFamily: B, whiteSpace: "nowrap" }}>{n ? `${n} item${n === 1 ? "" : "s"}` : "Add items"} ›</span>
          </button>
          {confirmRemove === key ? (
            <button onClick={() => removeTemplate(key)} style={{ padding: "0 12px", background: "rgba(200,60,60,.2)", border: "none", borderLeft: "1px solid rgba(200,60,60,.4)", color: "#ff7070", fontSize: 11, fontWeight: 800, cursor: "pointer", fontFamily: F }}>REMOVE?</button>
          ) : (
            <button onClick={() => { setConfirmRemove(key); setTimeout(() => setConfirmRemove((c) => (c === key ? null : c)), 4000); }} aria-label={`Remove ${tplName(key)}`}
                    style={{ width: 46, background: "transparent", border: "none", borderLeft: "1px solid rgba(56,189,248,.25)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}><IconX size={14} color="#9fc3dd" /></button>
          )}
        </div>
      );
    }
    const rows = byTpl[key] || [];
    const sugg = suggestions.filter((sItem) => (sItem.tpl || NONE) === key);
    const name = tplName(key), usual = recipes[baseTpl(name)]?.items || [];
    const sameAsUsual = usual.length && rows.length === usual.length && rows.every((r, i) => r.item === usual[i]);
    return (
      <div key={key || "none"} data-block={key || "none"} style={{ marginTop: 10, borderRadius: 12, border: `1px solid ${key ? "rgba(56,189,248,.35)" : "rgba(246,191,38,.35)"}`, background: "#0b0f1a", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 8px 8px 12px", background: key ? "rgba(56,189,248,.08)" : "rgba(246,191,38,.06)" }}>
          {key && <span style={{ fontSize: 10, fontWeight: 800, color: "#38bdf8", fontFamily: F, letterSpacing: 0.6 }}>{tplCat(key)}</span>}
          <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 700, color: "#f0f8ff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{key ? name : "Not on a template yet"}</span>
          <span style={{ fontSize: 11, color: "#8fa3bb" }}>{rows.length} item{rows.length === 1 ? "" : "s"}</span>
          {key && (confirmRemove === key ? (
            <button onClick={() => removeTemplate(key)} style={{ padding: "6px 10px", borderRadius: 8, background: "rgba(200,60,60,.2)", border: "1px solid rgba(200,60,60,.5)", color: "#ff7070", fontSize: 11, fontWeight: 800, cursor: "pointer", fontFamily: F }}>REMOVE?</button>
          ) : (
            <button onClick={() => { setConfirmRemove(key); setTimeout(() => setConfirmRemove((c) => (c === key ? null : c)), 4000); }} aria-label={`Remove ${name}`}
                    style={{ width: 34, height: 34, borderRadius: 8, background: "transparent", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}><IconX size={14} color="#9fc3dd" /></button>
          ))}
        </div>
        <div style={{ padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
          {!key && <div style={{ fontSize: 12, color: "#c9a94a", padding: "0 2px" }}>Saved on this card before templates had their own items. Tap one and choose which proposal it goes on.</div>}
          {rows.map((it) => <Row key={it.id} it={it} photos={photos} onPhotos={() => setPicker(it.id)} onOpen={() => setSheet({ item: it, isNew: false })} />)}
          {key && !rows.length && !sugg.length && (
            <div style={{ fontSize: 12, color: "#7d8ca3", padding: "2px" }}>{usual.length ? "No items." : "No items yet. Add this template's line items — then tap ★ Save as usual items so next time they're added for you."}</div>
          )}
          {sugg.length > 0 && (
            <div style={{ padding: 8, borderRadius: 10, border: "1px dashed rgba(59,130,246,.35)", background: "rgba(59,130,246,.05)", display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ flex: 1, fontSize: 11, fontWeight: 800, color: "#7ab0e0", fontFamily: F, letterSpacing: 0.5 }}>FROM YOUR NOTES — TAP ✓ TO ADD</span>
                <button onClick={() => onAcceptAll(key)} style={{ padding: "6px 10px", borderRadius: 8, background: "rgba(16,185,129,.15)", border: "1px solid rgba(16,185,129,.4)", color: "#10B981", fontSize: 11, fontWeight: 800, cursor: "pointer", fontFamily: F }}>ADD ALL</button>
              </div>
              {sugg.map((sItem) => (
                <div key={sItem.id} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <div style={{ flex: 1, minWidth: 0 }}><Row it={sItem} flagged onOpen={() => {}} /></div>
                  <button onClick={() => onAccept(sItem.id)} aria-label="Add" style={{ width: 44, height: 44, borderRadius: 10, background: "rgba(16,185,129,.15)", border: "1px solid rgba(16,185,129,.4)", color: "#10B981", fontSize: 18, cursor: "pointer" }}>✓</button>
                  <button onClick={() => onDismiss(sItem.id)} aria-label="Skip" style={{ width: 44, height: 44, borderRadius: 10, background: "transparent", border: "1px solid #2a3550", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}><IconX size={14} color="#af7979" /></button>
                </div>
              ))}
            </div>
          )}
          {key && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button onClick={() => setSheet({ item: { id: newId(), tpl: key, item: "", target: "", location: "", qty: 1, notes: "" }, isNew: true })}
                      style={{ flex: "1 1 140px", minHeight: 44, borderRadius: 10, background: "rgba(56,189,248,.1)", border: "1px dashed rgba(56,189,248,.5)", color: "#9ad8ff", fontSize: 13, fontWeight: 800, cursor: "pointer", fontFamily: F, letterSpacing: 0.5 }}>+ ADD LINE ITEM</button>
              <button onClick={() => onFromNotes(key)} disabled={!!fromNotesBusy}
                      style={{ flex: "1 1 120px", minHeight: 44, borderRadius: 10, background: "rgba(59,130,246,.08)", border: "1px solid rgba(59,130,246,.3)", color: "#7ab0ff", fontSize: 12, fontWeight: 800, cursor: "pointer", fontFamily: F, letterSpacing: 0.5, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, opacity: fromNotesBusy && fromNotesBusy !== key ? 0.5 : 1 }}>
                <IconSparkles size={13} color="#7ab0ff" />{fromNotesBusy === key ? "READING NOTES…" : "FROM MY NOTES"}
              </button>
              {rows.some((r) => r.item) && !sameAsUsual && (
                <button onClick={() => saveUsual(key)} style={{ flex: "1 1 100%", minHeight: 36, borderRadius: 10, background: "transparent", border: "1px solid #2a3550", color: "#c9b56a", fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: B }}>
                  ★ Save these as {name}'s usual items{usual.length ? ` (now ${usual.length})` : ""}
                </button>
              )}
            </div>
          )}
          {fromNotesError && fromNotesError.key === key && <div style={{ fontSize: 12, color: "#F6BF26" }}>{fromNotesError.text}</div>}
        </div>
      </div>
    );
  };

  return (
    <div style={{ padding: "10px 16px", borderBottom: "1px solid #1a1f2e" }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: "#38bdf8", letterSpacing: 1.5, textTransform: "uppercase", fontFamily: F, marginBottom: 6 }}>{SHOW_LINE_ITEMS ? "Proposals — template & line items" : "Template"}</div>
      <div style={{ display: "flex", gap: 6 }}>
        {Object.entries(SINGLEOPS_TEMPLATES).map(([cat, options]) => {
          const chosen = (templates[cat] || []).filter(Boolean);
          return (
            <select key={cat} value="" aria-label={`Add a ${cat} template`} onChange={(e) => addTemplate(cat, e.target.value)}
                    style={{ flex: 1, minWidth: 0, height: 40, padding: "0 10px", borderRadius: 8, background: "#0e1120", border: "1px solid rgba(56,189,248,.35)", color: "#e6f6ff", fontSize: 16, fontWeight: 700, fontFamily: B, letterSpacing: 0.3, outline: "none" }}>
              <option value="" disabled hidden>+ {cat}</option>
              {options.map((o) => { const n = chosen.filter((x) => baseTpl(x) === o).length; return <option key={o} value={o}>{n ? `✓${n > 1 ? ` ×${n}` : ""} ` : ""}{o}{recipes[o]?.items?.length ? ` (${recipes[o].items.length} usual)` : ""}</option>; })}
            </select>
          );
        })}
      </div>
      {note && <div style={{ marginTop: 8, fontSize: 12.5, color: "#10B981" }}>{note}</div>}
      {blocks.map(block)}
      {SHOW_LINE_ITEMS && (byTpl[NONE] || []).length > 0 && block(NONE)}
      {building && blocks.includes(building) && createPortal(
        <ProposalBuilder tkey={building} jobTags={jobTags} items={byTpl[building] || []}
                         letter={blocks.length > 1 ? proposalLetter(blocks.indexOf(building)) : ""}
                         standard={[...new Set(tplItemsFor(tplName(building)) || [])].length ? [...new Set(tplItemsFor(tplName(building)))] : recipes[baseTpl(tplName(building))]?.items || []}
                         photoCounts={photoNoCounts[building] || {}}
                         onAdd={(item) => { const it = { id: newId(), tpl: building, item, target: "", location: "", qty: defaultQty(item), notes: "", ord: Date.now() }; pushRecent(it); setLineItems((prev) => [...prev, it]); return it.id; }}
                         onQty={(it, qty) => setLineItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, qty } : x)))}
                         onMove={(it, dir) => {
                           const list = byTpl[building] || []; const i = list.findIndex((x) => x.id === it.id); const j = i + dir;
                           if (i < 0 || j < 0 || j >= list.length) return;
                           const order = list.map((x) => x.id); [order[i], order[j]] = [order[j], order[i]];
                           const ordOf = Object.fromEntries(order.map((id, k) => [id, k]));
                           setLineItems((prev) => prev.map((x) => (x.id in ordOf && x.ord !== ordOf[x.id] ? { ...x, ord: ordOf[x.id] } : x)));
                         }}
                         onTarget={(it, target) => setLineItems((prev) => prev.map((x) => (x.id === it.id && (x.target || "") !== target ? { ...x, target } : x)))}
                         onOpt={(it, opt) => setLineItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, opt } : x)))}
                         onRemove={(id) => setLineItems((prev) => prev.filter((x) => x.id !== id))}
                         onEdit={(it) => setSheet({ item: it, isNew: false })}
                         onSaveStandard={() => saveUsual(building)}
                         onClose={() => setBuilding(null)} />, document.body
      )}
      {/* portal: the card's scroll body is transformed (swipe), which would trap a fixed sheet inside it, under the bars */}
      {sheet && createPortal(
        <LineItemSheet item={sheet.item} blocks={blocks} usual={recipes[baseTpl(tplName(sheet.item.tpl))]?.items || []}
                       photos={photos} elsewhere={elsewhereFor(sheet.item.id)}
                       onSave={save} onDelete={sheet.isNew ? null : () => remove(sheet.item.id)} onClose={() => setSheet(null)} />, document.body
      )}
      {picker && lineItems.some((x) => x.id === picker) && createPortal(
        <PhotoPicker it={lineItems.find((x) => x.id === picker)} photos={photos} elsewhere={elsewhereFor(picker)}
                     onToggle={(k) => togglePhoto(picker, k)} onClose={() => setPicker(null)} />, document.body
      )}
    </div>
  );
}
