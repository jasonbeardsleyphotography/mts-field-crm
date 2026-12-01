import { useMemo, useRef, useState, useEffect } from "react";
import { C } from "./theme";
import { fmtH, dayOsh } from "./hours";
import { jobColor, singleOpsJobUrl } from "./backlogModel";
import { openJobCard } from "./jobNotes";

/* ═══════════════════════════════════════════════════════════════════════════
   WEEK BOARD (owner, Nov 30: "a week long (M–F) calendar view that also shows
   all the crews"). Crews down the side, days across — the shape of a dispatch
   board (ServiceTitan's weekly board, SingleOps' calendar):
   • a job that runs several days is ONE bar across them; drag its right edge
     to make it longer (went long) or shorter (finished short);
   • drag a job from the list onto any crew's day — or tap the job, then tap the
     day (no dragging needed); drag a bar to move the whole job;
   • every crew-day shows its load (tree hours vs. a normal day for the people
     working it); a red outline = the job doesn't suit that crew that day;
   • tap a day's name to open that day (route order, map, call list).
   ═══════════════════════════════════════════════════════════════════════════ */

const DN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LABEL_W = 176;
const loadCol = (r, any) => (!any ? "#3a454d" : r < 0.8 ? C.amber : r <= 1.1 ? C.green : C.red);

export default function WeekBoard({ days, boards, week, jobBy, entryHrs, crewColor, checksFor, today,
                                    selected, onSelect, placing, onPlace, onDropJob, onMoveJob, onSetLength, onRemove, onOpenDay }) {
  const N = days.length;
  const [over, setOver] = useState(null);            // "crew|dayIndex" under a drag / pointer
  const [resize, setResize] = useState(null);        // { ref, crew, delta }

  /* crews: everyone on any day of the week, in the yard's order of the first day that has them;
     a crew with nobody on it that still has jobs that week is shown too (hatched days) */
  const crews = useMemo(() => {
    const out = [], seen = new Set();
    days.forEach((d) => (boards[d]?.crews || []).forEach((c) => { if (!seen.has(c.id)) { seen.add(c.id); out.push(c); } }));
    days.forEach((d) => (boards[d]?.unstaffed || []).forEach((c) => {
      if (seen.has(c.id)) return;
      if (days.some((d2) => Object.values(week[d2]?.assign || {}).some((a) => a?.crew === c.id))) { seen.add(c.id); out.push(c); }
    }));
    return out;
  }, [days, boards, week]);

  /* each crew's jobs as bars: a job's days that sit next to each other become one bar */
  const rows = useMemo(() => crews.map((c) => {
    const byRef = {};
    days.forEach((d, i) => Object.entries(week[d]?.assign || {}).forEach(([ref, a]) => {
      if (!a?.crew || a.crew !== c.id || ref.startsWith("_")) return;
      (byRef[ref] = byRef[ref] || []).push({ i, d, a });
    }));
    const segs = [];
    Object.entries(byRef).forEach(([ref, list]) => {
      list.sort((x, y) => x.i - y.i);
      let run = [list[0]];
      for (let k = 1; k <= list.length; k++) {
        if (k < list.length && list[k].i === run[run.length - 1].i + 1) { run.push(list[k]); continue; }
        segs.push({ ref, start: run[0].i, len: run.length, ents: run, a: run[0].a });
        if (k < list.length) run = [list[k]];
      }
    });
    segs.sort((x, y) => x.start - y.start || y.len - x.len || (x.a.order ?? 0) - (y.a.order ?? 0));
    const lanes = [];
    segs.forEach((s) => {
      let l = 0;
      while ((lanes[l] || []).some((o) => !(s.start >= o.start + o.len || s.start + s.len <= o.start))) l++;
      (lanes[l] = lanes[l] || []).push(s); s.lane = l;
    });
    const load = days.map((d) => Object.entries(week[d]?.assign || {}).filter(([r, a]) => a?.crew === c.id && !r.startsWith("_")).reduce((t, [ref, a]) => t + entryHrs({ ref, ...a }), 0));
    const ppl = days.map((d) => { const b = boards[d]; const cc = (b?.crews || []).find((x) => x.id === c.id);
      return cc ? (cc.people || []).filter((id) => b.core.people[id] && !b.core.people[id].del && !b.off.has(id)).length : 0; });
    const state = days.map((d) => ((boards[d]?.crews || []).some((x) => x.id === c.id) ? "on" : (boards[d]?.unstaffed || []).some((x) => x.id === c.id) ? "empty" : "off"));
    return { c, segs, lanes: Math.max(1, lanes.length), load, ppl, state };
  }), [crews, days, week, boards, entryHrs]);

  const dayTotals = days.map((d) => {
    const all = Object.entries(week[d]?.assign || {}).filter(([r, a]) => a?.crew && !r.startsWith("_"));
    const cap = (boards[d]?.crews || []).reduce((t, c) => t + dayOsh((c.people || []).filter((id) => boards[d].core.people[id] && !boards[d].core.people[id].del && !boards[d].off.has(id)).length), 0);
    return { n: all.length, h: all.reduce((t, [ref, a]) => t + entryHrs({ ref, ...a }), 0), cap };
  });

  /* which day is under the pointer, from its x position inside a crew row */
  const dayAt = (rowEl, clientX) => {
    const r = rowEl.getBoundingClientRect();
    const w = (r.width - LABEL_W) / N;
    const i = Math.floor((clientX - r.left - LABEL_W) / w);
    return i >= 0 && i < N ? i : -1;
  };
  const onDragOver = (e, row) => {
    const i = dayAt(e.currentTarget, e.clientX);
    if (i < 0 || row.state[i] !== "on") return;
    e.preventDefault();
    const k = `${row.c.id}|${i}`; if (over !== k) setOver(k);
  };
  const onDrop = (e, row) => {
    e.preventDefault(); setOver(null);
    const i = dayAt(e.currentTarget, e.clientX);
    if (i < 0 || row.state[i] !== "on") return;
    const mv = e.dataTransfer.getData("text/x-wk");
    if (mv) { const [ref, from] = mv.split("|"); onMoveJob(from, ref, days[i], row.c.id); return; }
    const ref = e.dataTransfer.getData("text/x-job");
    if (ref) onDropJob(days[i], ref, row.c.id);
  };

  /* drag the right edge of a bar: one day per column width */
  const startResize = (e, row, s) => {
    e.preventDefault(); e.stopPropagation();
    const rowEl = e.currentTarget.closest("[data-row]");
    const w = (rowEl.getBoundingClientRect().width - LABEL_W) / N;
    const x0 = e.clientX;
    const total = s.a.days?.length || 1;
    const first = s.a.days?.[0] || s.ents[0].d;
    let delta = 0;
    setResize({ ref: s.ref, crew: row.c.id, delta: 0 });
    const move = (ev) => {
      const d = Math.round((ev.clientX - x0) / w);
      const clamped = Math.max(1 - total, Math.min(N - (s.start + s.len), d));
      if (clamped !== delta) { delta = clamped; setResize({ ref: s.ref, crew: row.c.id, delta }); }
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      setResize(null);
      if (delta) onSetLength(first, s.ref, total + delta);
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  useEffect(() => { if (!placing) setOver(null); }, [placing]);

  const selSeg = selected && rows.flatMap((r) => r.segs.map((s) => ({ ...s, row: r }))).find((s) => s.ref === selected);
  const placingJob = placing && jobBy[placing];
  const col = `${LABEL_W}px repeat(${N}, minmax(140px, 1fr))`;

  if (!crews.length) return <div className="hint" style={{ padding: 16 }}>Loading the week's crews…</div>;
  return (
    <div className="card" style={{ position: "relative" }}>
      {placingJob && (
        <div style={{ padding: "7px 12px", background: "#24364a", borderBottom: "1px solid #4a6a8a", fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}>
          <b>Placing {placingJob.name}</b> <span className="hint" style={{ padding: 0 }}>— tap a crew's day (or drag it there)</span>
          <span className="spacer" style={{ flex: 1 }} /><button className="chip st" onClick={() => onSelect(null)}>Cancel</button>
        </div>
      )}
      {/* day headers */}
      <div style={{ display: "grid", gridTemplateColumns: col, position: "sticky", top: 0, zIndex: 6, background: C.panel, borderBottom: `1px solid ${C.edge}` }}>
        <div style={{ padding: "8px 10px" }} className="hint">Crew</div>
        {days.map((d, i) => {
          const dt = new Date(d + "T12:00:00"), t = dayTotals[i];
          const r = t.cap ? t.h / t.cap : 0;
          return (
            <button key={d} onClick={() => onOpenDay(d)} title="Open this day — route order, map, call list"
                    style={{ padding: "7px 10px", textAlign: "left", borderLeft: `1px solid ${C.edgeSoft}`, background: d === today ? "#252e35" : "transparent" }}>
              <b className="st" style={{ fontSize: 15 }}>{DN[dt.getDay()]} {dt.getDate()}</b>
              <span className="hint" style={{ padding: 0, marginLeft: 6 }}>{t.n} job{t.n === 1 ? "" : "s"}</span>
              <div className="mono" style={{ fontSize: 11, color: t.n ? loadCol(r, true) : C.inkFaint }}>{fmtH(t.h, 0)} of {fmtH(t.cap, 0)}</div>
            </button>
          );
        })}
      </div>

      {rows.map((row) => {
        const { c } = row;
        const firstOn = days.findIndex((d, i) => row.state[i] === "on");
        const b0 = boards[days[Math.max(0, firstOn)]];
        const ppl = (c.people || []).map((id) => b0?.core.people[id]).filter((p) => p && !p.del);
        const fore = ppl.find((p) => p.foreman) || ppl[0];
        const bad = row.segs.filter((s) => s.ents.some((e) => (checksFor(e.d, c, { ref: s.ref, ...e.a })?.problems || 0) > 0)).length;
        return (
          <div key={c.id} data-row="1" onDragOver={(e) => onDragOver(e, row)} onDragLeave={() => setOver(null)} onDrop={(e) => onDrop(e, row)}
               style={{ display: "grid", gridTemplateColumns: col, gridTemplateRows: `auto repeat(${row.lanes}, auto) 10px`, borderBottom: `1px solid ${C.edge}`, position: "relative" }}>
            {/* crew label */}
            <div style={{ gridRow: "1 / -1", gridColumn: 1, padding: "8px 10px", borderLeft: `5px solid ${crewColor(c.id)}`, background: C.panel, zIndex: 3 }}>
              <b className="st" style={{ fontSize: 14.5 }}>{c.name}</b>
              <div style={{ fontSize: 12, marginTop: 1, lineHeight: 1.3 }}>
                {fore && <b>{fore.name.split(" ")[0]}★ </b>}
                <span style={{ color: C.inkDim }}>{ppl.filter((p) => p !== fore).map((p) => p.name.split(" ")[0]).join(" · ")}</span>
              </div>
              <div style={{ marginTop: 4 }}>{bad ? <span style={{ fontSize: 11, color: "#fff", background: C.red, borderRadius: 2, padding: "0 5px" }}>⚠ {bad} won't fit</span> : row.segs.length ? <span style={{ fontSize: 11.5, color: "#7fe0a8" }}>✓ fits</span> : null}</div>
            </div>
            {/* day cells (background, click-to-place) */}
            {days.map((d, i) => {
              const st = row.state[i], hot = over === `${c.id}|${i}`;
              return (
                <div key={d} onClick={() => { if (placing && st === "on") onPlace(d, c.id); else onSelect(null); }}
                     style={{ gridRow: "1 / -1", gridColumn: i + 2, borderLeft: `1px solid ${C.edgeSoft}`, cursor: placing && st === "on" ? "copy" : "default",
                              background: st !== "on" ? "repeating-linear-gradient(135deg, #1a1f23 0 6px, #161a1e 6px 12px)" : hot ? "#2b353d" : placing ? "rgba(58,141,216,.06)" : d === today ? "rgba(255,255,255,.025)" : "transparent",
                              outline: hot ? `2px solid ${crewColor(c.id)}` : "none", outlineOffset: -2 }}>
                  {st === "empty" && <div className="hint" style={{ padding: "26px 8px 0", fontSize: 11 }}>nobody on this crew</div>}
                  {st === "off" && <div className="hint" style={{ padding: "26px 8px 0", fontSize: 11 }}>not on the board</div>}
                </div>
              );
            })}
            {/* load bars */}
            {days.map((d, i) => {
              if (row.state[i] !== "on") return null;
              const cap = dayOsh(row.ppl[i]), h = row.load[i], r = cap ? h / cap : 0;
              return (
                <div key={"l" + d} style={{ gridRow: 1, gridColumn: i + 2, zIndex: 2, padding: "6px 8px 3px", display: "flex", alignItems: "center", gap: 6, pointerEvents: "none" }}
                     title={`${fmtH(h)} of a normal ${fmtH(cap, 2)} day for ${row.ppl[i]} people`}>
                  <div style={{ flex: 1, height: 6, borderRadius: 3, background: "#2a333a", overflow: "hidden" }}><div style={{ width: `${Math.min(100, r * 100)}%`, height: "100%", background: loadCol(r, h > 0) }} /></div>
                  <span className="mono" style={{ fontSize: 10.5, color: h ? loadCol(r, true) : C.inkFaint }}>{Math.round(h)}/{Math.round(cap)}</span>
                </div>
              );
            })}
            {/* job bars */}
            {row.segs.map((s) => {
              const j = jobBy[s.ref];
              const total = s.a.days?.length || 1;
              const rz = resize && resize.ref === s.ref && resize.crew === c.id ? resize.delta : 0;
              const span = Math.max(1, Math.min(N - s.start, s.len + rz));
              const probs = s.ents.some((e) => (checksFor(e.d, c, { ref: s.ref, ...e.a })?.problems || 0) > 0);
              const calls = s.ents.some((e) => (checksFor(e.d, c, { ref: s.ref, ...e.a })?.calls || []).length > 0);
              const hrs = s.ents.reduce((t, e) => t + entryHrs({ ref: s.ref, ...e.a }), 0);
              const sel = selected === s.ref;
              const band = j ? jobColor(j) : C.edge;
              const urgent = j?.status === "emergency" ? "#FF1744" : j?.status === "priority" ? "#FF4FD8" : null;
              return (
                <div key={s.ref + s.start} onClick={(e) => { e.stopPropagation(); onSelect(sel ? null : s.ref); }}
                     title={`${j?.name || s.a.label}${j?.town ? " — " + j.town : ""}\n${fmtH(hrs)} this week${total > 1 ? ` · ${total} days in all` : ""}${probs ? "\n⚠ doesn't suit this crew — open the day for why" : ""}`}
                     style={{ gridRow: s.lane + 2, gridColumn: `${s.start + 2} / span ${span}`, zIndex: 4, margin: "2px 4px", display: "flex", minWidth: 0,
                              background: sel ? "#36434c" : "#2c363d", borderRadius: 3, borderLeft: `5px solid ${urgent || band}`, cursor: "pointer",
                              boxShadow: sel ? `0 0 0 2px ${C.ink}` : probs ? "inset 0 0 0 1px #D93B2B" : "none", opacity: rz ? 0.85 : 1 }}>
                  <div draggable onDragStart={(e) => { e.dataTransfer.setData("text/x-wk", `${s.ref}|${s.a.days?.[0] || s.ents[0].d}`); e.dataTransfer.effectAllowed = "move"; }}
                       style={{ flex: 1, minWidth: 0, padding: "4px 7px", cursor: "grab" }}>
                    <div style={{ display: "flex", gap: 6, alignItems: "baseline", minWidth: 0 }}>
                      <b style={{ fontWeight: 600, fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{j?.name || (s.a.label || "").replace(/ #.*$/, "")}</b>
                      <span style={{ flex: 1 }} />
                      <span className="mono" style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>{total > 1 ? `${Math.round(s.a.total ?? hrs)} · ${total}d` : (hrs).toFixed(1)}</span>
                    </div>
                    <div style={{ fontSize: 10.5, color: C.inkFaint, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {j?.town || s.a.town}{probs ? <span style={{ color: "#ff8a7a" }}> · ⚠{(() => { const d = s.ents.map((e) => checksFor(e.d, c, { ref: s.ref, ...e.a })?.dates || []).flat(); return d.length ? ` ${d[0]}` : ""; })()}</span> : null}{calls ? <span style={{ color: "#f0c050" }}> · ☎</span> : null}
                      {rz ? <b style={{ color: "#9cc4e4" }}> → {total + rz} day{total + rz === 1 ? "" : "s"}</b> : null}
                    </div>
                  </div>
                  <div onPointerDown={(e) => startResize(e, row, s)} title="Drag to make the job longer or shorter"
                       style={{ width: 10, flexShrink: 0, cursor: "ew-resize", touchAction: "none", borderRadius: "0 3px 3px 0",
                                background: "repeating-linear-gradient(#5b6a74 0 2px, transparent 2px 5px)", opacity: sel || rz ? 1 : 0.55 }} />
                </div>
              );
            })}
          </div>
        );
      })}

      {/* the picked job's actions */}
      {selSeg && (() => {
        const s = selSeg, j = jobBy[s.ref], total = s.a.days?.length || 1, first = s.a.days?.[0] || s.ents[0].d;
        const span = (s.a.days || [first]).map((d) => { const x = new Date(d + "T12:00:00"); return `${DN[x.getDay()]} ${x.getDate()}`; });
        return (
          <div style={{ position: "sticky", bottom: 0, zIndex: 7, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "8px 12px", background: "#1f2930", borderTop: `1px solid ${C.edge}`, boxShadow: "0 -6px 16px rgba(0,0,0,.4)" }}>
            <b>{j?.name || s.a.label}</b>
            <span className="hint" style={{ padding: 0 }}>#{s.ref} · {s.row.c.name} · {span.length > 1 ? `${span[0]} – ${span[span.length - 1]} (${total} days)` : span[0]} · {fmtH(s.a.total ?? entryHrs({ ref: s.ref, ...s.a }))}</span>
            <span style={{ flex: 1 }} />
            <button className="btn st" disabled={total < 2} onClick={() => onSetLength(first, s.ref, total - 1)} title="Finished short: drop its last day">−1 day</button>
            <button className="btn st" onClick={() => onSetLength(first, s.ref, total + 1)} title="Went long: add the crew's next work day">+1 day</button>
            <button className="btn st" data-primary="1" onClick={() => openJobCard(s.ref)}>Job card</button>
            <button className="btn st" onClick={() => onOpenDay(first)}>Open day</button>
            <a className="btn st" href={singleOpsJobUrl(s.ref)} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>SingleOps</a>
            <button className="btn st" data-danger="1" onClick={() => { onRemove(first, s.ref); onSelect(null); }}>Take off</button>
            <button className="btn" onClick={() => onSelect(null)} aria-label="Close">✕</button>
          </div>
        );
      })()}
    </div>
  );
}
