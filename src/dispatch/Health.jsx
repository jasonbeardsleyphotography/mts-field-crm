import { useEffect, useMemo, useState } from "react";
import { C } from "./theme";
import { api } from "./api";
import { useBacklog } from "./useBacklog";
import { enrich, jobColor } from "./backlogModel";
import { fmtH, useHoursUnit } from "./hours";
import { checkJob } from "./crewCheck";
import { useTagRules } from "./tagRules";
import { openJobCard } from "./jobNotes";
import { crewsForDay } from "./Schedule.jsx";
import TagPill from "./TagPill.jsx";

/* ═══════════════════════════════════════════════════════════════════════════
   HEALTH (owner, Dec 1 — phase 3): is the backlog getting better or worse, and
   where is the late work stuck?
   • Now: open tree jobs, past promise, due within 2 weeks, urgent, Purgatory.
   • Trend: one row per upload day (stored on the server, mts-dispatch
     backlog/trend), numbers worked out AS OF the upload day.
   • Stuck: late jobs grouped by what they need (equipment, crew size, zone, town,
     rep) and checked against the crews set up on the Shop Board for the next work
     day — "no crew can do these" points at the equipment / people to change.
   • Since the last upload: new, gone, changed tags, changed hours (import).
   ═══════════════════════════════════════════════════════════════════════════ */

const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const nice = (iso) => (iso ? new Date(iso + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "—");
const workday = () => { const d = new Date(); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); return isoOf(d); };
const hrsOf = (j) => j.treeHrs ?? j.hrs ?? 0;

/** The numbers for one day (tree jobs only — stump-only visits live on the Stumps tab). */
export function healthStats(jobs) {
  const n = (f) => jobs.filter(f).length;
  const h = (f) => jobs.filter(f).reduce((t, j) => t + hrsOf(j), 0);
  const late = (j) => j.status === "over";
  const promised = (j) => ["over", "soon", "ok"].includes(j.status);
  const ages = jobs.filter((j) => !["paused", "hold", "season"].includes(j.status)).map((j) => j.days || 0).sort((a, b) => a - b);
  return {
    open: jobs.length, hrs: Math.round(h(() => true)),
    late: n(late), lateHrs: Math.round(h(late)), promised: n(promised),
    soon: n((j) => j.status === "soon"), urgent: n((j) => j.status === "emergency" || j.status === "priority"),
    purg: n((j) => j.status === "paused" || j.status === "hold"), season: n((j) => j.status === "season"), flex: n((j) => j.status === "flex"),
    medianAge: ages.length ? Math.round(ages[Math.floor(ages.length / 2)]) : 0, oldest: ages.length ? Math.round(ages[ages.length - 1]) : 0,
    lateWeeks: Math.round(jobs.filter(late).reduce((t, j) => t + (j.lateWeeks || 0), 0)),
  };
}

const GROUPS = [
  ["equip", "What it needs", (j) => (j.needs?.length ? j.needs : ["No special equipment"])],
  ["size", "Crew size", (j) => [j.crew || "No #-PERSON tag"]],
  ["zone", "Zone", (j) => [j.zone ? `Zone ${j.zone}` : "No zone"]],
  ["town", "Town", (j) => [j.town || "—"]],
  ["rep", "Sales rep", (j) => [j.rep || "—"]],
];

function Stat({ label, value, sub, color }) {
  return (
    <div className="card" style={{ padding: "10px 12px", minWidth: 130, flex: "1 1 130px" }}>
      <div className="st hint" style={{ padding: 0, fontSize: 11 }}>{label}</div>
      <div className="mono" style={{ fontSize: 24, fontWeight: 700, color: color || C.ink }}>{value}</div>
      {sub && <div className="hint" style={{ padding: 0, fontSize: 11.5 }}>{sub}</div>}
    </div>
  );
}

function JobLine({ j, extra }) {
  return (
    <button onClick={() => openJobCard(j.ref)} style={{ display: "flex", gap: 8, width: "100%", textAlign: "left", padding: "4px 8px", borderLeft: `4px solid ${jobColor(j)}`, background: C.tile, borderRadius: 2, fontSize: 12.5, color: C.ink }}>
      <b style={{ flex: "0 1 auto", minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{j.name}</b>
      <span className="hint" style={{ padding: 0, whiteSpace: "nowrap" }}>#{j.ref} · {j.town}</span>
      <span style={{ flex: 1 }} />
      {extra && <span style={{ color: "#ff9a8f", fontSize: 11.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{extra}</span>}
      <span className="mono hint" style={{ padding: 0, whiteSpace: "nowrap" }}>{Math.round(j.lateWeeks || 0)} wk late · {fmtH(hrsOf(j))}</span>
    </button>
  );
}

function Fold({ title, count, children, open: open0 = false }) {
  const [open, setOpen] = useState(open0);
  return (
    <div>
      <button className="chip st" data-on={open ? 1 : 0} onClick={() => setOpen((o) => !o)} disabled={!count}>{open ? "▾" : "▸"} {title} <b>{count}</b></button>
      {open && count > 0 && <div style={{ display: "grid", gap: 3, marginTop: 6 }}>{children}</div>}
    </div>
  );
}

export default function Health() {
  useHoursUnit();
  const { version: rulesV } = useTagRules();
  const { data, jobs, paused } = useBacklog();
  const [trend, setTrend] = useState(null);
  const [board, setBoard] = useState(null);
  const [groupBy, setGroupBy] = useState(() => { try { return localStorage.getItem("mts-health-group") || "equip"; } catch { return "equip"; } });
  const [openGroup, setOpenGroup] = useState(null);
  const day = workday();
  useEffect(() => { try { localStorage.setItem("mts-health-group", groupBy); } catch {} }, [groupBy]);
  useEffect(() => { api("trend").then((r) => setTrend(r.trend || {})).catch(() => setTrend({})); }, []);
  useEffect(() => { let dead = false; crewsForDay(day).then((b) => { if (!dead) setBoard(b); }).catch(() => {}); return () => { dead = true; }; }, [day]);

  const now = useMemo(() => healthStats(jobs), [jobs]);
  // the trend row for the current upload, worked out as of the upload day (saved once per upload)
  useEffect(() => {
    if (!data?.asOf || !trend || !data.uploadedAt) return;
    if (trend[data.asOf]?.uploadedAt === data.uploadedAt) return;
    const asOfJobs = enrich(data, paused || {}, new Date(data.asOf + "T12:00:00")).filter((j) => !j.stumpOnly);
    api("trend", { method: "POST", body: { date: data.asOf, stats: { ...healthStats(asOfJobs), uploadedAt: data.uploadedAt } } })
      .then((r) => setTrend(r.trend || {})).catch(() => {});
  }, [data, trend, paused]);

  const late = useMemo(() => jobs.filter((j) => j.status === "over").sort((a, b) => (b.lateWeeks || 0) - (a.lateWeeks || 0)), [jobs]);
  // can any crew set up for the next work day do it?
  const fit = useMemo(() => {
    const out = {};
    if (!board) return out;
    const on = (c) => (c.people || []).filter((id) => board.core.people[id] && !board.core.people[id].del && !board.off.has(id)).length;
    late.forEach((j) => {
      const rs = board.crews.map((c) => ({ c, r: checkJob(j.tags, c, board.core.assets, on(c)) }));
      const ok = rs.filter((x) => x.r.problems === 0).map((x) => x.c.name);
      const best = rs.sort((a, b) => a.r.problems - b.r.problems)[0];
      const miss = best ? [...best.r.missing.map((m) => m.label), ...(best.r.short ? [`${best.r.short.need} people`] : [])] : ["no crews"];
      out[j.ref] = { ok, miss };
    });
    return out;
  }, [late, board, rulesV]); // eslint-disable-line react-hooks/exhaustive-deps
  const nobody = late.filter((j) => fit[j.ref] && !fit[j.ref].ok.length);
  const nobodyBy = useMemo(() => {
    const g = {};
    nobody.forEach((j) => { const k = fit[j.ref].miss.join(" + ") || "?"; (g[k] = g[k] || []).push(j); });
    return Object.entries(g).sort((a, b) => b[1].length - a[1].length);
  }, [nobody, fit]);

  const groups = useMemo(() => {
    const of = GROUPS.find((g) => g[0] === groupBy)[2];
    const g = {};
    late.forEach((j) => of(j).forEach((k) => { (g[k] = g[k] || []).push(j); }));
    return Object.entries(g).map(([k, list]) => ({ k, list, hrs: list.reduce((t, j) => t + hrsOf(j), 0), worst: Math.max(...list.map((j) => j.lateWeeks || 0)) }))
      .sort((a, b) => b.list.length - a.list.length);
  }, [late, groupBy]);
  const maxG = Math.max(1, ...groups.map((g) => g.list.length));

  const ageBuckets = useMemo(() => {
    const B = [[0, 30, "under 30 days"], [30, 60, "30–60 days"], [60, 90, "60–90 days"], [90, 180, "90–180 days"], [180, 365, "6–12 months"], [365, 1e9, "over a year"]];
    const live = jobs.filter((j) => !["paused", "hold", "season"].includes(j.status));
    return B.map(([a, b, l]) => ({ l, n: live.filter((j) => (j.days || 0) >= a && (j.days || 0) < b).length }));
  }, [jobs]);
  const maxA = Math.max(1, ...ageBuckets.map((b) => b.n));

  const rows = useMemo(() => Object.entries(trend || {}).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 26), [trend]);
  const ch = data?.changes;
  const jobBy = useMemo(() => Object.fromEntries(jobs.map((j) => [j.ref, j])), [jobs]);

  if (data === undefined) return <div className="wrap hint">Loading…</div>;
  if (!data) return <div className="wrap hint">Upload the SingleOps Visit export on the Backlog tab first.</div>;
  const pctLate = now.promised ? Math.round((100 * now.late) / now.promised) : 0;

  return (
    <div className="wrap" style={{ maxWidth: 1400, display: "grid", gap: 12, paddingBottom: 60 }}>
      <div className="hint" style={{ padding: 0 }}>Backlog as of the upload on {nice(data.asOf)} · tree work only (stump-only visits are on the Stumps tab).</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Stat label="Open jobs" value={now.open} sub={`${fmtH(now.hrs, 0)} of tree work`} />
        <Stat label="Past promise" value={now.late} color={now.late ? "#ff7a6b" : undefined} sub={`${pctLate}% of jobs with a promise · ${fmtH(now.lateHrs, 0)}`} />
        <Stat label="Due within 2 weeks" value={now.soon} color={now.soon ? "#f0c050" : undefined} />
        <Stat label="Emergency / Priority" value={now.urgent} color={now.urgent ? "#ff7ad9" : undefined} />
        <Stat label="Purgatory / on hold" value={now.purg} />
        <Stat label="Waiting for season" value={now.season} />
        <Stat label="Waiting (median)" value={`${now.medianAge}d`} sub={`oldest ${now.oldest} days`} />
      </div>

      {/* trend */}
      <div className="card" style={{ padding: 12, display: "grid", gap: 6 }}>
        <b className="st" style={{ fontSize: 13 }}>Trend — one line per upload</b>
        {!rows.length && <div className="hint" style={{ padding: 0 }}>The trend starts with this upload: every new upload adds a line, so you can see if the late list is shrinking.</div>}
        {rows.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table style={{ borderCollapse: "collapse", fontSize: 12.5, minWidth: 620 }}>
              <thead><tr className="st" style={{ color: C.inkDim, fontSize: 11 }}>
                {["Upload", "Open", "Past promise", "", "Late hours", "Due ≤2 wk", "Urgent", "Median wait"].map((h, i) => <th key={i} style={{ textAlign: i ? "right" : "left", padding: "3px 8px" }}>{h}</th>)}
              </tr></thead>
              <tbody>
                {rows.map(([d, s], i) => {
                  const prev = rows[i + 1]?.[1];
                  const dl = prev ? s.late - prev.late : null;
                  return (
                    <tr key={d} style={{ borderTop: `1px solid ${C.edgeSoft}` }}>
                      <td style={{ padding: "3px 8px" }}>{nice(d)}</td>
                      <td className="mono" style={{ textAlign: "right", padding: "3px 8px" }}>{s.open}</td>
                      <td className="mono" style={{ textAlign: "right", padding: "3px 8px", color: "#ff9a8f" }}>{s.late}{dl ? <span style={{ color: dl > 0 ? "#ff7a6b" : "#7fe0a8", marginLeft: 6 }}>{dl > 0 ? `▲${dl}` : `▼${-dl}`}</span> : null}</td>
                      <td style={{ padding: "3px 8px", width: 160 }}><div style={{ height: 8, borderRadius: 2, background: "#D93B2B", width: `${Math.min(100, (100 * s.late) / Math.max(1, ...rows.map((r) => r[1].late)))}%` }} /></td>
                      <td className="mono" style={{ textAlign: "right", padding: "3px 8px" }}>{fmtH(s.lateHrs, 0)}</td>
                      <td className="mono" style={{ textAlign: "right", padding: "3px 8px" }}>{s.soon}</td>
                      <td className="mono" style={{ textAlign: "right", padding: "3px 8px" }}>{s.urgent}</td>
                      <td className="mono" style={{ textAlign: "right", padding: "3px 8px" }}>{s.medianAge}d</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* where late work is stuck */}
      <div className="card" style={{ padding: 12, display: "grid", gap: 8 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <b className="st" style={{ fontSize: 13 }}>Where the {late.length} late jobs are stuck</b>
          <span className="spacer" />
          {GROUPS.map(([k, l]) => <button key={k} className="chip st" data-on={groupBy === k ? 1 : 0} onClick={() => { setGroupBy(k); setOpenGroup(null); }}>{l}</button>)}
        </div>
        {groups.map((g) => (
          <div key={g.k}>
            <button onClick={() => setOpenGroup((o) => (o === g.k ? null : g.k))}
                    style={{ display: "grid", gridTemplateColumns: "minmax(160px, 260px) 1fr auto", gap: 10, alignItems: "center", width: "100%", textAlign: "left", padding: "4px 0", color: C.ink }}>
              <span style={{ fontSize: 13 }}>{openGroup === g.k ? "▾" : "▸"} {g.k}</span>
              <span style={{ height: 10, borderRadius: 2, background: "#2a333a" }}><span style={{ display: "block", height: "100%", borderRadius: 2, background: "#D93B2B", width: `${(100 * g.list.length) / maxG}%` }} /></span>
              <span className="mono" style={{ fontSize: 12.5 }}>{g.list.length} jobs · {fmtH(g.hrs, 0)} · worst {Math.round(g.worst)} wk</span>
            </button>
            {openGroup === g.k && <div style={{ display: "grid", gap: 3, margin: "4px 0 8px 18px" }}>{g.list.map((j) => <JobLine key={j.ref} j={j} extra={fit[j.ref] && !fit[j.ref].ok.length ? `no crew can do it (${fit[j.ref].miss.join(", ")})` : fit[j.ref] ? `fits ${fit[j.ref].ok.join(", ")}` : ""} />)}</div>}
          </div>
        ))}
        {!late.length && <div className="hint" style={{ padding: 0 }}>Nothing past its promise. 🎉</div>}
      </div>

      {/* no crew can do them */}
      <div className="card" style={{ padding: 12, display: "grid", gap: 8 }}>
        <b className="st" style={{ fontSize: 13 }}>Late jobs no crew can do — as the Shop Board is set up for {nice(day)}</b>
        {!board && <div className="hint" style={{ padding: 0 }}>Checking the crews…</div>}
        {board && !nobody.length && <div className="hint" style={{ padding: 0 }}>Every late job fits at least one crew ({board.crews.length} crews with people that day).</div>}
        {board && nobodyBy.map(([k, list]) => (
          <Fold key={k} title={`Missing ${k}`} count={list.length}>
            {list.map((j) => <JobLine key={j.ref} j={j} />)}
          </Fold>
        ))}
        {board && nobody.length > 0 && <div className="hint" style={{ padding: 0 }}>Put that equipment (or more people) on a crew on the Shop Board, or change a tag's rule under Schedule → “Tag → equipment”.</div>}
      </div>

      {/* age */}
      <div className="card" style={{ padding: 12, display: "grid", gap: 4 }}>
        <b className="st" style={{ fontSize: 13 }}>How long jobs have been waiting</b>
        {ageBuckets.map((b) => (
          <div key={b.l} style={{ display: "grid", gridTemplateColumns: "130px 1fr 50px", gap: 10, alignItems: "center", fontSize: 12.5 }}>
            <span>{b.l}</span>
            <span style={{ height: 10, borderRadius: 2, background: "#2a333a" }}><span style={{ display: "block", height: "100%", borderRadius: 2, background: "#6d8796", width: `${(100 * b.n) / maxA}%` }} /></span>
            <span className="mono" style={{ textAlign: "right" }}>{b.n}</span>
          </div>
        ))}
        <div className="hint" style={{ padding: 0 }}>Not counting Purgatory, on hold and jobs waiting for their season.</div>
      </div>

      {/* since the last upload */}
      <div className="card" style={{ padding: 12, display: "grid", gap: 8 }}>
        <b className="st" style={{ fontSize: 13 }}>Since the last upload{ch?.from ? ` (${nice(ch.from)} → ${nice(ch.at)})` : ""}</b>
        {!ch && <div className="hint" style={{ padding: 0 }}>Shows after the next Visit-export upload: new jobs, jobs that left (done / approved), tag and hour changes.</div>}
        {ch && <>
          <Fold title="New jobs" count={ch.added.length}>
            {ch.added.map((x) => <div key={x.ref} style={{ fontSize: 12.5 }}><button className="chip" onClick={() => openJobCard(x.ref)}>ⓘ</button> <b>{x.name}</b> <span className="hint">#{x.ref} · {x.town} · {fmtH(x.hrs)}</span></div>)}
          </Fold>
          <Fold title="Gone from the export (done, approved or removed)" count={ch.gone.length}>
            {ch.gone.map((x) => <div key={x.ref} style={{ fontSize: 12.5 }}><b>{x.name}</b> <span className="hint">#{x.ref} · {x.town} · {fmtH(x.hrs)}{x.done ? " · completed" : ""}</span></div>)}
          </Fold>
          <Fold title="Tags changed" count={ch.tags.length}>
            {ch.tags.map((x) => (
              <div key={x.ref} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", fontSize: 12.5 }}>
                <button className="chip" onClick={() => openJobCard(x.ref)}>ⓘ</button> <b>{jobBy[x.ref]?.name || x.name}</b> <span className="hint">#{x.ref}</span>
                {x.plus.map((t) => <span key={`+${t}`} style={{ display: "inline-flex", gap: 3, alignItems: "center" }}><b style={{ color: "#7fe0a8" }}>+</b><TagPill tag={t} small /></span>)}
                {x.minus.map((t) => <span key={`-${t}`} style={{ display: "inline-flex", gap: 3, alignItems: "center", opacity: 0.6, textDecoration: "line-through" }}><b style={{ color: "#ff9a8f" }}>−</b><TagPill tag={t} small /></span>)}
              </div>
            ))}
          </Fold>
          <Fold title="Hours changed" count={ch.hrs.length}>
            {ch.hrs.map((x) => <div key={x.ref} style={{ fontSize: 12.5 }}><button className="chip" onClick={() => openJobCard(x.ref)}>ⓘ</button> <b>{x.name}</b> <span className="hint">#{x.ref}</span> {fmtH(x.from)} → <b>{fmtH(x.to)}</b></div>)}
          </Fold>
        </>}
      </div>
    </div>
  );
}
