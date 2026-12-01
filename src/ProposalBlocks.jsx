import { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { IconX, IconSparkles } from "./icons";
import { SINGLEOPS_ITEMS, SINGLEOPS_TEMPLATES } from "./singleOpsCatalog";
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
const newId = () => `li_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const blankRow = (it) => !(it.target || "").trim() && !(it.location || "").trim() && !(it.notes || "").trim();
/** "2 Silver Maple · Back" — how a row reads. */
const rowText = (it) => [[it.qty > 1 ? it.qty : null, it.target].filter(Boolean).join(" "), it.location].filter(Boolean).join(" · ");

const chip = (on, color = "#38bdf8") => ({
  minHeight: 36, padding: "6px 12px", borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap",
  background: on ? `${color}2e` : "#121829", border: `1.5px solid ${on ? color : "#2a3550"}`, color: on ? "#f0f8ff" : "#c8d4e4", fontFamily: B,
});
const input = { width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: 10, background: "#0a0c14", border: "1px solid #253049", color: "#e8eef6", fontSize: 16, fontFamily: B, outline: "none" };
const label = { fontSize: 11, fontWeight: 800, color: "#8fa3bb", letterSpacing: 1, textTransform: "uppercase", fontFamily: F, margin: "14px 0 6px" };

/* The bottom sheet for adding / editing one line item. */
function LineItemSheet({ item, blocks, usual, onSave, onDelete, onClose }) {
  const [it, setIt] = useState(item);
  const [q, setQ] = useState("");
  const [picking, setPicking] = useState(!item.item);
  const recent = useMemo(readRecent, []);
  const set = (p) => setIt((x) => ({ ...x, ...p }));
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    const words = t.split(/\s+/);
    return SINGLEOPS_ITEMS.filter((i) => { const l = i.toLowerCase(); return words.every((w) => l.includes(w)); }).slice(0, 40);
  }, [q]);
  const pick = (name) => { set({ item: name }); setPicking(false); setQ(""); };
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const quick = [...new Set([...(usual || []), ...recent.items])].slice(0, 14);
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
          <button onClick={() => set({ qty: Math.max(1, (Number(it.qty) || 1) - 1) })} aria-label="One less" style={{ width: 52, height: 48, borderRadius: 12, background: "#121829", border: "1px solid #2a3550", color: "#fff", fontSize: 24, cursor: "pointer" }}>−</button>
          <span style={{ minWidth: 40, textAlign: "center", fontSize: 24, fontWeight: 700, color: "#fff", fontFamily: F }}>{Number(it.qty) || 1}</span>
          <button onClick={() => set({ qty: (Number(it.qty) || 1) + 1 })} aria-label="One more" style={{ width: 52, height: 48, borderRadius: 12, background: "#121829", border: "1px solid #2a3550", color: "#fff", fontSize: 24, cursor: "pointer" }}>+</button>
        </div>

        {/* NOTE */}
        <div style={label}>Note for the proposal</div>
        <textarea value={it.notes || ""} onChange={(e) => set({ notes: e.target.value })} rows={2} placeholder="e.g. over the roof, remove deadwood only, client to move cars" style={{ ...input, resize: "vertical", lineHeight: 1.5 }} />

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
          <button onClick={() => onSave({ ...it, qty: Number(it.qty) || 1, target: (it.target || "").trim(), location: (it.location || "").trim(), notes: (it.notes || "").trim() })}
                  disabled={!it.item && !(it.target || "").trim()}
                  style={{ flex: 1, padding: "13px 0", borderRadius: 12, background: "#10B981", border: "none", color: "#04140d", fontSize: 15, fontWeight: 800, cursor: "pointer", fontFamily: F, letterSpacing: 1, opacity: !it.item && !(it.target || "").trim() ? 0.4 : 1 }}>SAVE</button>
        </div>
      </div>
    </div>
  );
}

function Row({ it, onOpen, flagged }) {
  const empty = blankRow(it);
  return (
    <button onClick={onOpen} data-li-row={it.id}
            style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", padding: "9px 10px", borderRadius: 9, cursor: "pointer",
                     background: "#0e1120", border: `1px solid ${!it.item ? "rgba(246,191,38,.45)" : empty ? "rgba(246,191,38,.3)" : "#1f2a44"}` }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 13.5, fontWeight: 700, color: it.item ? "#e6edf6" : "#F6BF26", fontFamily: B }}>{it.item || "⚠ Pick the SingleOps item"}</span>
        <span style={{ display: "block", fontSize: 12.5, color: empty ? "#d9b54a" : "#a8b8cc", marginTop: 1 }}>{empty ? "Tap to fill in the tree, where and how many" : rowText(it)}</span>
        {it.notes && <span style={{ display: "block", fontSize: 11.5, color: "#7d8ca3", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.notes}</span>}
        {flagged && <span style={{ display: "block", fontSize: 10.5, color: "#7ec4ff", marginTop: 2 }}>suggested from your notes</span>}
      </span>
      <span style={{ color: "#5d6f8a", fontSize: 18, flexShrink: 0 }}>›</span>
    </button>
  );
}

export default function ProposalBlocks({ templates, setTemplates, lineItems, setLineItems, token,
                                         suggestions = [], onAccept, onAcceptAll, onDismiss, onFromNotes, fromNotesBusy, fromNotesError }) {
  const recipes = useTemplateRecipes(token);
  const [sheet, setSheet] = useState(null);           // { item, isNew }
  const [confirmRemove, setConfirmRemove] = useState(null);
  const [note, setNote] = useState("");
  const blocks = useMemo(() => Object.keys(SINGLEOPS_TEMPLATES).flatMap((cat) => (templates[cat] || []).filter(Boolean).map((n) => tplKey(cat, n))), [templates]);
  const byTpl = useMemo(() => {
    const out = {};
    lineItems.forEach((it) => { const k = it.tpl && blocks.includes(it.tpl) ? it.tpl : NONE; (out[k] = out[k] || []).push(it); });
    return out;
  }, [lineItems, blocks]);
  const flash = (t) => { setNote(t); setTimeout(() => setNote(""), 2400); };

  const addTemplate = (cat, name) => {
    const chosen = (templates[cat] || []).filter(Boolean);
    if (!name || chosen.includes(name)) return;
    setTemplates((prev) => ({ ...prev, [cat]: [...(prev[cat] || []).filter(Boolean), name] }));
    const usual = recipes[name]?.items || [];
    if (usual.length) {
      const key = tplKey(cat, name);
      setLineItems((prev) => [...prev, ...usual.map((item) => ({ id: newId(), tpl: key, item, target: "", location: "", qty: 1, notes: "" }))]);
      flash(`Added ${usual.length} usual item${usual.length === 1 ? "" : "s"} for ${name} — fill in the trees.`);
    }
  };
  // Removing a template never loses work: rows you filled in move to "Not on a template yet";
  // only untouched usual-item rows go.
  const removeTemplate = (key) => {
    const cat = tplCat(key), name = tplName(key);
    setTemplates((prev) => ({ ...prev, [cat]: (prev[cat] || []).filter((x) => x && x !== name) }));
    setLineItems((prev) => prev.filter((it) => !(it.tpl === key && blankRow(it))).map((it) => (it.tpl === key ? { ...it, tpl: undefined } : it)));
    setConfirmRemove(null);
  };
  const saveUsual = (key) => {
    const items = (byTpl[key] || []).map((it) => it.item).filter(Boolean);
    setTemplateRecipe(token, tplName(key), items);
    flash(items.length ? `Saved: picking ${tplName(key)} will add these ${items.length} items.` : `Cleared the usual items for ${tplName(key)}.`);
  };
  const save = (it) => {
    pushRecent(it);
    setLineItems((prev) => (prev.some((x) => x.id === it.id) ? prev.map((x) => (x.id === it.id ? it : x)) : [...prev, it]));
    setSheet(null);
  };
  const remove = (id) => { setLineItems((prev) => prev.filter((x) => x.id !== id)); setSheet(null); };

  const block = (key) => {
    const rows = byTpl[key] || [];
    const sugg = suggestions.filter((sItem) => (sItem.tpl || NONE) === key);
    const name = tplName(key), usual = recipes[name]?.items || [];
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
          {rows.map((it) => <Row key={it.id} it={it} onOpen={() => setSheet({ item: it, isNew: false })} />)}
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
      <div style={{ fontSize: 11, fontWeight: 700, color: "#38bdf8", letterSpacing: 1.5, textTransform: "uppercase", fontFamily: F, marginBottom: 6 }}>Proposals — template & line items</div>
      <div style={{ display: "flex", gap: 6 }}>
        {Object.entries(SINGLEOPS_TEMPLATES).map(([cat, options]) => {
          const chosen = (templates[cat] || []).filter(Boolean);
          return (
            <select key={cat} value="" aria-label={`Add a ${cat} template`} onChange={(e) => addTemplate(cat, e.target.value)}
                    style={{ flex: 1, minWidth: 0, height: 40, padding: "0 10px", borderRadius: 8, background: "#0e1120", border: "1px solid rgba(56,189,248,.35)", color: "#e6f6ff", fontSize: 16, fontWeight: 700, fontFamily: B, letterSpacing: 0.3, outline: "none" }}>
              <option value="" disabled hidden>+ {cat}</option>
              {options.map((o) => <option key={o} value={o} disabled={chosen.includes(o)}>{o}{recipes[o]?.items?.length ? ` (${recipes[o].items.length} usual)` : ""}</option>)}
            </select>
          );
        })}
      </div>
      {note && <div style={{ marginTop: 8, fontSize: 12.5, color: "#10B981" }}>{note}</div>}
      {blocks.map(block)}
      {(byTpl[NONE] || []).length > 0 && block(NONE)}
      {/* portal: the card's scroll body is transformed (swipe), which would trap a fixed sheet inside it, under the bars */}
      {sheet && createPortal(
        <LineItemSheet item={sheet.item} blocks={blocks} usual={recipes[tplName(sheet.item.tpl)]?.items || []}
                       onSave={save} onDelete={sheet.isNew ? null : () => remove(sheet.item.id)} onClose={() => setSheet(null)} />, document.body
      )}
    </div>
  );
}
