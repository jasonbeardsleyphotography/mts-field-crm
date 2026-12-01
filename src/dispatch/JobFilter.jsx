import { useMemo, useState } from "react";
import TagPill from "./TagPill.jsx";
import { STATUS, normTag } from "./backlogModel";
import { fmtH, inUnit, toOsh, useHoursUnit } from "./hours";
import { C } from "./theme";
import { useSharedViews, saveView as saveShared, dropView as dropShared } from "./sharedViews";

/* ═══════════════════════════════════════════════════════════════════════════
   JOB FILTER (owner, Nov 30: "make the tag and filtering EXCELLENT … super easy
   to find the oldest jobs"). Built on the usual patterns of faceted search:
   • SEARCH matches every word typed, anywhere (name, job #, street, town,
     zone, tag, rep, Purgatory reason): "pitts lift" = Pittsford jobs with LIFT.
   • QUICK VIEWS: one tap — Urgent, Past promise, Waiting 90+ days, Small, Big —
     plus SAVED VIEWS you name yourself (shared by everyone in Dispatch since Dec 1).
   • FILTERS panel: every choice shows how many jobs it would leave (counted
     against all the OTHER filters), choices that would leave none are hidden;
     Promise · Waiting · Size · Town · Zone · Tags (include / exclude, ANY/ALL).
   • ACTIVE FILTERS stay on screen as chips with ×, plus "X of Y jobs" and
     Clear all, so a short list is never a mystery.
   Filters only choose WHICH jobs show; the sort only orders them.
   ═══════════════════════════════════════════════════════════════════════════ */

// incMode: "group" = either tag of the same kind (02 LIFT or 02 BUCKET), AND every kind picked (… and 03 AVANT) — the default;
//          "all" = every tag picked; "any" = at least one. missing = jobs without a crew-size or an aerial tag.
export const emptyFilter = () => ({ q: "", inc: [], exc: [], incMode: "group", excAll: false, status: [], ageMin: 0, hrsMin: null, hrsMax: null, towns: [], zones: [], missing: false });
/** A saved / older filter in today's shape (tags in one spelling; the old any/all switch). */
export const cleanFilter = (f) => {
  const x = { ...emptyFilter(), ...(f || {}) };
  if (!f?.incMode && f?.any) x.incMode = "any";
  delete x.any;
  x.inc = [...new Set(x.inc.map(normTag))]; x.exc = [...new Set(x.exc.map(normTag))];
  return x;
};
/** The kind a tag belongs to: "#" (crew size), "02" aerial, "03" equipment … "other" for tags without a number. */
export const tagGroup = (t) => (t.startsWith("#") ? "#" : /^\d\d /.test(t) ? t.slice(0, 2) : "other");
/** Jobs the system can't fully judge: no crew-size tag, or no aerial / climbing tag. */
export const missingTags = (j) => { const T = j.tags || []; return !T.some((t) => /^#\d PERSON$/.test(t)) || !T.some((t) => t.startsWith("02 ")); };
const DAY3 = 18.72;                                  // a normal 3-person day in OSH
export const SIZES = [
  { k: "half", label: "½ day or less", min: null, max: DAY3 / 2 },
  { k: "day", label: "1 day or less", min: null, max: DAY3 },
  { k: "multi", label: "1–3 days", min: DAY3, max: DAY3 * 3 },
  { k: "big", label: "3+ days", min: DAY3 * 3, max: null },
];
const AGES = [30, 60, 90, 180];
const STATUS_KEYS = ["emergency", "priority", "over", "soon", "ok", "season", "flex"];
const TAG_ORDER = ["#", "02", "03", "08", "09", "07", "05", "04", "06"];
const tagRank = (t) => { const k = t.startsWith("#") ? "#" : t.slice(0, 2); const i = TAG_ORDER.indexOf(k); return i < 0 ? 99 : i; };
export const townOf = (j) => String(j.town || "").trim().replace(/\s+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\B\w+/g, (w) => w.toLowerCase());

export const QUICK = [
  { k: "urgent", label: "🚨 Urgent", f: { status: ["emergency", "priority"] } },
  { k: "late", label: "Past promise", f: { status: ["over"] } },
  { k: "old90", label: "Waiting 90+ days", f: { ageMin: 90 } },
  { k: "small", label: "Small (≤ ½ day)", f: { hrsMax: DAY3 / 2 } },
  { k: "big", label: "Big (3+ days)", f: { hrsMin: DAY3 * 3 } },
  { k: "missing", label: "⚠ Missing tags", f: { missing: true } },
];

function hay(j) {
  return `${j.name} ${j.ref} ${j.addr || ""} ${j.town || ""} z${j.zone || ""} zone ${j.zone || ""} ${(j.tags || []).join(" ")} ${j.rep || ""} ${j.paused?.reason || ""} ${j.note || ""}`.toLowerCase();
}
/** Does a job pass the filter? `skip` leaves one group out (for counting that group's choices). */
export function passFilter(j, f, skip) {
  if (f.q && skip !== "q") {
    const h = hay(j);
    if (!f.q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => h.includes(w))) return false;
  }
  if (skip !== "tags") {
    const T = j.tags || [];
    if (f.exc.length && (f.excAll ? f.exc.every((t) => T.includes(t)) : f.exc.some((t) => T.includes(t)))) return false;
    if (f.inc.length) {
      const mode = f.incMode || "group";
      if (mode === "any" && !f.inc.some((t) => T.includes(t))) return false;
      if (mode === "all" && !f.inc.every((t) => T.includes(t))) return false;
      if (mode === "group") {
        const groups = {};
        f.inc.forEach((t) => { (groups[tagGroup(t)] = groups[tagGroup(t)] || []).push(t); });
        if (!Object.values(groups).every((g) => g.some((t) => T.includes(t)))) return false;
      }
    }
  }
  if (skip !== "missing" && f.missing && !missingTags(j)) return false;
  if (skip !== "status" && f.status.length && !f.status.includes(j.status)) return false;
  if (skip !== "age" && f.ageMin && (j.days || 0) < f.ageMin) return false;
  if (skip !== "hrs") {
    const h = j.treeHrs ?? j.hrs ?? 0;
    if (f.hrsMin != null && h < f.hrsMin) return false;
    if (f.hrsMax != null && h > f.hrsMax) return false;
  }
  if (skip !== "towns" && f.towns.length && !f.towns.includes(townOf(j))) return false;
  if (skip !== "zones" && f.zones.length && !f.zones.includes(String(j.zone || "—"))) return false;
  return true;
}
export const filterActive = (f) => !!(f.missing || f.q || f.inc.length || f.exc.length || f.status.length || f.ageMin || f.hrsMin != null || f.hrsMax != null || f.towns.length || f.zones.length);

function counts(jobs, f) {
  const pool = (k) => jobs.filter((j) => passFilter(j, f, k));
  const tags = {}; pool("tags").forEach((j) => (j.tags || []).forEach((t) => { tags[t] = (tags[t] || 0) + 1; }));
  const status = {}; pool("status").forEach((j) => { status[j.status] = (status[j.status] || 0) + 1; });
  const ageP = pool("age"); const age = Object.fromEntries(AGES.map((a) => [a, ageP.filter((j) => (j.days || 0) >= a).length]));
  const hrsP = pool("hrs"); const hrs = Object.fromEntries(SIZES.map((s) => [s.k, hrsP.filter((j) => { const h = j.treeHrs ?? j.hrs ?? 0; return (s.min == null || h >= s.min) && (s.max == null || h <= s.max); }).length]));
  const towns = {}; pool("towns").forEach((j) => { const t = townOf(j); if (t) towns[t] = (towns[t] || 0) + 1; });
  const zones = {}; pool("zones").forEach((j) => { const z = String(j.zone || "—"); zones[z] = (zones[z] || 0) + 1; });
  return { tags, status, age, hrs, towns, zones };
}


function Opt({ on, label, n, onClick, color }) {
  return (
    <button className="chip st" data-on={on ? 1 : 0} onClick={onClick}
            style={{ padding: "5px 9px", fontSize: 11.5, borderColor: on ? color || "#58666f" : undefined, boxShadow: on && color ? `inset 3px 0 0 ${color}` : undefined }}>
      {label}{n != null && <b>{n}</b>}
    </button>
  );
}
function Section({ title, onReset, children }) {
  return (
    <div style={{ display: "grid", gap: 5 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <span className="st" style={{ fontSize: 11.5, color: C.inkDim }}>{title}</span>
        {onReset && <button onClick={onReset} style={{ fontSize: 11, color: "#9cc4e4" }}>reset</button>}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>{children}</div>
    </div>
  );
}
const mode = (on, set, a, b) => (
  <span style={{ display: "inline-flex", border: "1px solid #3a454d", borderRadius: 3, overflow: "hidden" }}>
    {[[false, a], [true, b]].map(([v, l]) => (
      <button key={l} className="st" onClick={() => set(v)} style={{ fontSize: 10.5, padding: "2px 7px", background: on === v ? "#3a454d" : "transparent", color: on === v ? "#fff" : "#9aa5ad" }}>{l}</button>
    ))}
  </span>
);

/**
 * The filter bar for a list of jobs.
 * jobs = the candidates (before this filter); value/onChange = the filter; shown = how many pass.
 */
export default function JobFilter({ jobs, value: f, onChange, sort, onSort, sortOptions, shown, statuses = STATUS_KEYS }) {
  const unit = useHoursUnit();
  const [open, setOpen] = useState(false);
  const views = useSharedViews();
  const [viewErr, setViewErr] = useState("");
  const set = (patch) => onChange({ ...f, ...patch });
  const c = useMemo(() => counts(jobs, f), [jobs, f]);
  const toggle = (k, v) => set({ [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] });
  const tagState = (t) => (f.inc.includes(t) ? "inc" : f.exc.includes(t) ? "exc" : "");
  const cycleTag = (t) => {
    const s = tagState(t);
    const inc = f.inc.filter((x) => x !== t), exc = f.exc.filter((x) => x !== t);
    if (s === "") inc.push(t); else if (s === "inc") exc.push(t);
    set({ inc, exc });
  };
  const quickOn = (qv) => Object.entries(qv.f).every(([k, v]) => JSON.stringify(f[k]) === JSON.stringify(v));
  const applyQuick = (qv) => onChange(quickOn(qv) ? { ...f, ...Object.fromEntries(Object.keys(qv.f).map((k) => [k, emptyFilter()[k]])) } : { ...f, ...qv.f });
  const saveView = () => {
    const name = window.prompt("Name this view (e.g. “Pittsford lift jobs”):");
    if (!name || !name.trim()) return;
    if (views.some((v) => v.name === name.trim()) && !window.confirm(`Replace the saved view “${name.trim()}” for everyone?`)) return;
    saveShared(name.trim(), f, sort).then(() => setViewErr("")).catch((e) => setViewErr(`Couldn't save the view (${e.message}).`));
  };
  const dropView = (v) => {
    if (!window.confirm(`Remove the saved view “${v.name}” for everyone?`)) return;
    dropShared(v.id).then(() => setViewErr("")).catch((e) => setViewErr(`Couldn't remove it (${e.message}).`));
  };
  const sizeOn = (s) => (s.min ?? null) === f.hrsMin && (s.max ?? null) === f.hrsMax;

  // the applied filters as removable chips
  const chips = [];
  if (f.q) chips.push({ k: "q", label: `“${f.q}”`, clear: () => set({ q: "" }) });
  if (f.missing) chips.push({ k: "missing", label: "Missing tags", color: C.amber, clear: () => set({ missing: false }) });
  f.status.forEach((s) => chips.push({ k: "s" + s, label: STATUS[s]?.label || s, color: STATUS[s]?.color, clear: () => toggle("status", s) }));
  if (f.ageMin) chips.push({ k: "age", label: `Waiting ${f.ageMin}+ days`, clear: () => set({ ageMin: 0 }) });
  if (f.hrsMin != null || f.hrsMax != null) chips.push({ k: "hrs", label: f.hrsMin != null && f.hrsMax != null ? `${fmtH(f.hrsMin, 0)} – ${fmtH(f.hrsMax, 0)}` : f.hrsMin != null ? `${fmtH(f.hrsMin, 0)}+` : `≤ ${fmtH(f.hrsMax, 0)}`, clear: () => set({ hrsMin: null, hrsMax: null }) });
  f.towns.forEach((t) => chips.push({ k: "t" + t, label: t, clear: () => toggle("towns", t) }));
  f.zones.forEach((z) => chips.push({ k: "z" + z, label: `Zone ${z}`, clear: () => toggle("zones", z) }));
  f.inc.forEach((t) => chips.push({ k: "i" + t, label: `+ ${t}`, color: "#17A05B", clear: () => set({ inc: f.inc.filter((x) => x !== t) }) }));
  f.exc.forEach((t) => chips.push({ k: "e" + t, label: `− ${t}`, color: "#D93B2B", clear: () => set({ exc: f.exc.filter((x) => x !== t) }) }));
  const nActive = chips.length;
  const tagList = Object.keys(c.tags).concat([...f.inc, ...f.exc].filter((t) => !c.tags[t]))
    .sort((a, b) => tagRank(a) - tagRank(b) || a.localeCompare(b));
  const townList = Object.entries(c.towns).sort((a, b) => b[1] - a[1]);
  const zoneList = Object.entries(c.zones).sort((a, b) => (parseFloat(a[0]) || 999) - (parseFloat(b[0]) || 999));

  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div style={{ display: "flex", gap: 6 }}>
        <div style={{ position: "relative", flex: 1 }}>
          <input className="inp" placeholder="Search — name, job #, street, town, zone, tag…" value={f.q} onChange={(e) => set({ q: e.target.value })} style={{ paddingRight: 26 }} />
          {f.q && <button onClick={() => set({ q: "" })} aria-label="Clear search" style={{ position: "absolute", right: 6, top: 6, color: C.inkDim }}>✕</button>}
        </div>
        {sortOptions && (
          <select className="inp" value={sort} onChange={(e) => onSort(e.target.value)} style={{ width: 150 }}>
            {sortOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        )}
      </div>
      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
        {QUICK.map((qv) => <Opt key={qv.k} on={quickOn(qv)} label={qv.label} onClick={() => applyQuick(qv)} />)}
        {views.map((v) => (
          <span key={v.id || v.name} style={{ display: "inline-flex" }} title={v.by ? `Saved by ${v.by}` : undefined}>
            <Opt on={false} label={`★ ${v.name}`} onClick={() => { onChange(cleanFilter(v.f)); if (v.sort && onSort && sortOptions?.some(([k]) => k === v.sort)) onSort(v.sort); }} />
            <button onClick={() => dropView(v)} title="Remove this saved view (for everyone)" style={{ fontSize: 11, color: C.inkFaint, padding: "0 4px" }}>✕</button>
          </span>
        ))}
        {viewErr && <span className="err" style={{ padding: "2px 6px" }}>{viewErr}</span>}
        {nActive > 0 && <button className="chip st" onClick={saveView} style={{ padding: "5px 9px", fontSize: 11.5, color: "#9cc4e4" }}>☆ Save view</button>}
      </div>
      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
        <button className="btn st" data-primary={open ? 1 : 0} onClick={() => setOpen((o) => !o)} style={{ padding: "5px 10px", fontSize: 11.5 }}>
          Filters{nActive ? ` · ${nActive}` : ""} {open ? "▴" : "▾"}
        </button>
        {chips.map((x) => (
          <span key={x.k} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5, padding: "2px 4px 2px 8px", borderRadius: 12, background: "#28323a", border: `1px solid ${x.color || "#3a454d"}` }}>
            {x.label}<button onClick={x.clear} aria-label={`Remove ${x.label}`} style={{ color: C.inkDim, padding: "0 4px" }}>✕</button>
          </span>
        ))}
        {nActive > 0 && <button onClick={() => onChange(emptyFilter())} style={{ fontSize: 11.5, color: "#9cc4e4" }}>Clear all</button>}
        <span style={{ flex: 1 }} />
        <span className="mono" style={{ fontSize: 11.5, color: nActive ? "#f0c050" : C.inkDim }}>{nActive ? `${shown} of ${jobs.length} jobs` : `${jobs.length} jobs`}</span>
      </div>

      {open && (
        <div className="card" style={{ padding: 10, display: "grid", gap: 10, maxHeight: "34vh", overflow: "auto", background: "#182025" }}>
          <Section title="Promise" onReset={f.status.length ? () => set({ status: [] }) : null}>
            {statuses.filter((s) => c.status[s] || f.status.includes(s)).map((s) => (
              <Opt key={s} on={f.status.includes(s)} label={STATUS[s].label} n={c.status[s] || 0} color={STATUS[s].color} onClick={() => toggle("status", s)} />
            ))}
          </Section>
          <Section title="Waiting" onReset={f.ageMin ? () => set({ ageMin: 0 }) : null}>
            {AGES.filter((a) => c.age[a] || f.ageMin === a).map((a) => <Opt key={a} on={f.ageMin === a} label={`${a}+ days`} n={c.age[a]} onClick={() => set({ ageMin: f.ageMin === a ? 0 : a })} />)}
          </Section>
          <Section title={`Size (tree work, ${unit})`} onReset={f.hrsMin != null || f.hrsMax != null ? () => set({ hrsMin: null, hrsMax: null }) : null}>
            {SIZES.filter((s) => c.hrs[s.k] || sizeOn(s)).map((s) => (
              <Opt key={s.k} on={sizeOn(s)} label={s.label} n={c.hrs[s.k]} onClick={() => set(sizeOn(s) ? { hrsMin: null, hrsMax: null } : { hrsMin: s.min ?? null, hrsMax: s.max ?? null })} />
            ))}
            <span style={{ display: "inline-flex", gap: 4, alignItems: "center", fontSize: 11.5, color: C.inkDim }}>
              or
              <input className="inp" type="number" min="0" placeholder="min" value={f.hrsMin != null ? Math.round(inUnit(f.hrsMin) * 10) / 10 : ""}
                     onChange={(e) => set({ hrsMin: e.target.value === "" ? null : toOsh(+e.target.value) })} style={{ width: 64, padding: "3px 6px" }} />
              –
              <input className="inp" type="number" min="0" placeholder="max" value={f.hrsMax != null ? Math.round(inUnit(f.hrsMax) * 10) / 10 : ""}
                     onChange={(e) => set({ hrsMax: e.target.value === "" ? null : toOsh(+e.target.value) })} style={{ width: 64, padding: "3px 6px" }} />
              {unit}
            </span>
          </Section>
          <Section title="Town" onReset={f.towns.length ? () => set({ towns: [] }) : null}>
            {townList.map(([t, n]) => <Opt key={t} on={f.towns.includes(t)} label={t} n={n} onClick={() => toggle("towns", t)} />)}
          </Section>
          {zoneList.length > 1 && (
            <Section title="Zone" onReset={f.zones.length ? () => set({ zones: [] }) : null}>
              {zoneList.map(([z, n]) => <Opt key={z} on={f.zones.includes(z)} label={z === "—" ? "No zone" : `Zone ${z}`} n={n} onClick={() => toggle("zones", z)} />)}
            </Section>
          )}
          <div style={{ display: "grid", gap: 5 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span className="st" style={{ fontSize: 11.5, color: C.inkDim }}>Tags</span>
              <span style={{ fontSize: 11, color: C.inkFaint }}>tap once = include · twice = exclude · again = clear</span>
              {(f.inc.length + f.exc.length > 0) && <button onClick={() => set({ inc: [], exc: [] })} style={{ fontSize: 11, color: "#9cc4e4" }}>reset</button>}
            </div>
            {(f.inc.length > 0 || f.exc.length > 0) && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 11.5 }}>
                {f.inc.length > 0 && (
                  <span style={{ display: "inline-flex", gap: 5, alignItems: "center", color: "#7fe0a8", flexWrap: "wrap" }}>INCLUDE
                    <span style={{ display: "inline-flex", border: "1px solid #3a454d", borderRadius: 3, overflow: "hidden" }}>
                      {[["group", "BY GROUP"], ["all", "ALL"], ["any", "ANY"]].map(([v, l]) => (
                        <button key={v} className="st" onClick={() => set({ incMode: v })} style={{ fontSize: 10.5, padding: "2px 7px", background: (f.incMode || "group") === v ? "#3a454d" : "transparent", color: (f.incMode || "group") === v ? "#fff" : "#9aa5ad" }}>{l}</button>
                      ))}
                    </span>
                    <span style={{ color: C.inkFaint, fontSize: 11 }}>{(f.incMode || "group") === "group" ? "either tag of the same kind (LIFT or BUCKET) — and every kind you picked" : (f.incMode === "all" ? "jobs with every tag picked" : "jobs with at least one tag picked")}</span>
                  </span>
                )}
                {f.exc.length > 0 && <span style={{ display: "inline-flex", gap: 5, alignItems: "center", color: "#ff9a8f" }}>EXCLUDE {mode(!!f.excAll, (v) => set({ excAll: v }), "ANY", "ALL")}</span>}
              </div>
            )}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {tagList.map((t) => <TagPill key={t} tag={t} state={tagState(t)} count={c.tags[t] || 0} filled small onClick={() => cycleTag(t)} />)}
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn st" data-primary="1" onClick={() => setOpen(false)}>Done</button>
            {nActive > 0 && <button className="btn st" onClick={() => onChange(emptyFilter())}>Clear all</button>}
          </div>
        </div>
      )}
    </div>
  );
}
