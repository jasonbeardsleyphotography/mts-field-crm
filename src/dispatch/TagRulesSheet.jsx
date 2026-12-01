import { useMemo, useState, useEffect } from "react";
import { C } from "./theme";
import TagPill from "./TagPill.jsx";
import { builtInRule, ruledTags, UNMAPPED_TAGS } from "./crewCheck";
import { useTagRules, saveTagRule } from "./tagRules";

/* TAG → EQUIPMENT, EDITABLE (owner, Dec 1 — phase 3: "tags are how we schedule all the work").
   One row per tag: what it needs now (built in, or the owner's change), how many backlog jobs carry it,
   and "Change…": built-in rule / no machine needed (any crew) / any one of the units picked from the fleet.
   Tags on jobs that have no rule yet are listed underneath so a rule can be added. Changes are shared
   (server) and every list re-checks at once. */

const isEquipTag = (t) => /^0[23] /.test(t);

function Editor({ tag, current, assets, onDone }) {
  const built = builtInRule(tag);
  const [mode, setMode] = useState(current?.mode || "built");
  const [units, setUnits] = useState(() => new Set(current?.units || []));
  const [label, setLabel] = useState(current?.label || built?.label || tag.replace(/^\d\d\s+/, ""));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const fleet = useMemo(() => Object.values(assets || {}).filter((a) => a && !a.del && !a.offBoard).sort((a, b) => String(a.cat || "").localeCompare(String(b.cat || "")) || String(a.name).localeCompare(String(b.name))), [assets]);
  const save = async () => {
    setBusy(true); setErr("");
    try {
      if (mode === "built") await saveTagRule(tag, null);
      else if (mode === "none") await saveTagRule(tag, { mode: "none" });
      else {
        const ids = fleet.filter((a) => units.has(a.id));
        await saveTagRule(tag, { mode: "units", units: ids.map((a) => a.id), names: ids.map((a) => a.name), label: label.trim() || tag });
      }
      onDone();
    } catch (e) { setErr(`Couldn't save (${e.message}).`); }
    setBusy(false);
  };
  const opt = (k, text) => (
    <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, cursor: "pointer" }}>
      <input type="radio" name={`m-${tag}`} checked={mode === k} onChange={() => setMode(k)} style={{ marginTop: 3 }} /> <span>{text}</span>
    </label>
  );
  return (
    <div style={{ margin: "4px 0 10px 0", padding: 10, borderRadius: 4, border: `1px solid ${C.edge}`, background: "#161b1f", display: "grid", gap: 8 }}>
      {opt("built", built ? <>Built-in rule: <b>{built.label}</b> — <span className="hint" style={{ padding: 0 }}>{built.what}</span></> : <>No rule (the tag is ignored when checking crews)</>)}
      {opt("none", <><b>No machine needed</b> — any crew can do it{/^02 /.test(tag) ? " (counts as a way up the tree, like CLIMBING)" : ""}</>)}
      {opt("units", <><b>Any one of these units</b> on the crew (and not broken that day):</>)}
      {mode === "units" && (
        <div style={{ display: "grid", gap: 6, paddingLeft: 24 }}>
          <label style={{ fontSize: 12.5, display: "flex", gap: 6, alignItems: "center" }}>Name for it: <input className="inp" value={label} onChange={(e) => setLabel(e.target.value)} style={{ width: 220, padding: "3px 8px" }} /></label>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {fleet.map((a) => (
              <button key={a.id} className="chip" data-on={units.has(a.id) ? 1 : 0} title={a.cat || ""}
                      onClick={() => setUnits((s) => { const n = new Set(s); n.has(a.id) ? n.delete(a.id) : n.add(a.id); return n; })}>
                {units.has(a.id) ? "✓ " : ""}{a.name}
              </button>
            ))}
            {!fleet.length && <span className="hint">The fleet hasn't loaded yet.</span>}
          </div>
        </div>
      )}
      {err && <div className="err">{err}</div>}
      <div style={{ display: "flex", gap: 6 }}>
        <button className="btn st" data-primary="1" disabled={busy || (mode === "units" && !units.size)} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        <button className="btn st" onClick={onDone}>Cancel</button>
        {mode === "units" && !units.size && <span className="hint">Pick at least one unit.</span>}
      </div>
    </div>
  );
}

export default function TagRulesSheet({ assets, jobs, onClose }) {
  const { rules, version } = useTagRules();
  const [editing, setEditing] = useState(null);
  useEffect(() => { const k = (e) => { if (e.key === "Escape" && !editing) onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [editing, onClose]);
  const counts = useMemo(() => { const c = {}; (jobs || []).forEach((j) => (j.tags || []).forEach((t) => { c[t] = (c[t] || 0) + 1; })); return c; }, [jobs]);
  const ruled = useMemo(() => ruledTags(), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const others = useMemo(() => Object.keys(counts).filter((t) => isEquipTag(t) && !ruled.includes(t)).sort(), [counts, ruled]);
  const nowText = (t) => {
    const r = rules[t];
    if (r?.mode === "none") return <><b style={{ color: "#7fe0a8" }}>No machine needed</b> <span className="hint" style={{ padding: 0 }}>— any crew (your change)</span></>;
    if (r?.mode === "units") return <><b style={{ color: "#9cc4e4" }}>{r.label || t}</b>: any of {(r.names || []).join(", ") || "—"} <span className="hint" style={{ padding: 0 }}>(your change)</span></>;
    const b = builtInRule(t);
    if (!b) return <span className="hint" style={{ padding: 0 }}>no rule — ignored when checking crews</span>;
    return <><b>{b.label}</b> <span className="hint" style={{ padding: 0 }}>— {b.what}{b.later ? " (later stage — not checked on tree crews)" : ""}</span></>;
  };
  const row = (t) => (
    <div key={t}>
      <div style={{ display: "grid", gridTemplateColumns: "230px 1fr auto", gap: 8, alignItems: "center", padding: "5px 0", borderBottom: `1px solid ${C.edgeSoft}` }}>
        <span style={{ display: "flex", gap: 6, alignItems: "center" }}><TagPill tag={t} small /> <span className="mono hint" style={{ padding: 0 }}>{counts[t] || 0}</span></span>
        <span style={{ fontSize: 12.5 }}>{nowText(t)}</span>
        <button className="btn st" style={{ padding: "2px 10px" }} onClick={() => setEditing((e) => (e === t ? null : t))}>{editing === t ? "Close" : "Change…"}</button>
      </div>
      {editing === t && <Editor tag={t} current={rules[t]} assets={assets} onDone={() => setEditing(null)} />}
    </div>
  );
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 1100, background: "rgba(0,0,0,.55)", display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "4vh 12px", overflow: "auto" }} onClick={onClose}>
      <div className="card" style={{ width: "min(980px, 100%)", padding: 14, display: "grid", gap: 8 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <b className="st" style={{ fontSize: 15 }}>Tag → equipment</b>
          <span className="spacer" />
          <button className="btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="hint" style={{ padding: 0 }}>
          What each tag needs on a crew. A job fits a crew when the crew has a working unit for every equipment tag, and enough people for its #-PERSON tag.
          Aerial tags are alternatives (any one will do) unless the job is also tagged 02 REQUIRED. Changes apply for everyone at once; “Built-in rule” puts a tag back.
          The number beside a tag = jobs in the backlog with it.
        </div>
        <div className="st" style={{ fontSize: 12, marginTop: 4 }}>Tags with a rule</div>
        <div>{ruled.slice().sort().map(row)}</div>
        <div style={{ display: "flex", gap: 8, fontSize: 12.5, padding: "5px 0" }}><span className="mono" style={{ width: 230, color: "#c8ced2" }}>#2 / #3 / #4 PERSON</span><span>→ that many people working on the crew that day (#2 + #3 on one job = either)</span></div>
        <div style={{ display: "flex", gap: 8, fontSize: 12.5, padding: "5px 0" }}><span className="mono" style={{ width: 230, color: "#c8ced2" }}>02 REQUIRED</span><span className="hint" style={{ padding: 0 }}>{UNMAPPED_TAGS["02 REQUIRED"]}</span></div>
        {others.length > 0 && <>
          <div className="st" style={{ fontSize: 12, marginTop: 6 }}>Equipment tags on jobs with no rule yet</div>
          <div className="hint" style={{ padding: 0 }}>These are ignored when checking crews. Give one a rule if it needs a machine.</div>
          <div>{others.map(row)}</div>
        </>}
        <div><button className="btn st" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
