import { useState, useMemo, useEffect } from "react";
import { C } from "./theme";
import { jobColor, singleOpsJobUrl } from "./backlogModel";
import JobHours from "./JobHours.jsx";
import { TagRow, TagStrip } from "./TagPill.jsx";
import { fmtH, dayOsh, useHoursUnit } from "./hours";
import JobFilter, { passFilter } from "./JobFilter.jsx";
import { dateIssues, noteBadges, openJobCard } from "./jobNotes";
import { checkJob, crewTags } from "./crewCheck";
import { useTagRules } from "./tagRules";

/* ═══════════════════════════════════════════════════════════════════════════
   FIND WORK (owner, Dec 1 — phase 2 of the rebuild): pick a crew and a day, and
   the app lists the jobs THAT crew can do (its working machines + people, the
   same tag rules as everywhere — checkJob), most urgent first:
     Emergency → Priority → past promise (most late) → window / season / "done by"
     closing within 2 weeks → on time (oldest first) → flexible 99s.
   Once the crew has a job that day ("the anchor"), the list FILLS THE DAY:
   jobs that fit the hours left come first, then by distance from its stops
   (≤ 3 mi, ≤ 8 mi, further), then urgency. Every row says why it is there.
   "Almost fits" = jobs held back by ONE thing (a machine, crew size, a date
   limit), grouped by what's missing. Picks go on the same schedule as the week
   board (sched.<day>, undoable). "Copy for SingleOps" = text to type it in.
   ═══════════════════════════════════════════════════════════════════════════ */

const DAY = 86400000;
const daysUntil = (iso, from) => Math.round((new Date(iso + "T12:00:00") - new Date(from + "T12:00:00")) / DAY);
const nice = (iso) => new Date(iso + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
const kmTo = (a, b) => {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};
const mi = (k) => `${(k * 0.621).toFixed(k < 16 ? 1 : 0)} mi`;
const firstName = (p) => (p?.name || "").split(" ")[0];

/** Urgency tier for a job on a given day (lower = sooner) + the words that explain it. */
export function urgencyOf(j, note, iso) {
  const age = Math.round(j.days || 0);
  if (j.status === "emergency") return { tier: 0, key: -age, why: "EMERGENCY" };
  if (j.status === "priority") return { tier: 1, key: -age, why: "PRIORITY" };
  if (note?.doneBy && note.doneBy < iso) return { tier: 2, key: -999, why: `was due by ${nice(note.doneBy)} (job card)` };
  if (j.status === "over") return { tier: 2, key: -(j.lateWeeks || 0), why: j.seasonal ? (j.dueText || "missed its season") : `${Math.round(j.lateWeeks || 0)} wk past promise` };
  // deadlines coming up: the promise window's end, the season's end, a "done by" on the job card
  const dl = [];
  if (j.land?.b) dl.push([daysUntil(j.land.b, iso), `promise window ends ${nice(j.land.b)}`]);
  if (j.seasonal && j.status !== "season" && j.countdown != null) dl.push([Math.round(j.countdown * 7 / 5), `season ends in ${j.countdown} work days`]);
  if (note?.doneBy) dl.push([daysUntil(note.doneBy, iso), `done by ${nice(note.doneBy)} (job card)`]);
  const soonest = dl.sort((a, b) => a[0] - b[0])[0];
  if (soonest && soonest[0] <= 14) return { tier: 3, key: soonest[0], why: soonest[1] };
  if (j.status === "flex") return { tier: 5, key: -age, why: `flexible (99) · waiting ${age} days` };
  if (j.status === "season") return { tier: 6, key: j.countdown ?? 999, why: j.dueText || "waiting for its season" };
  if (j.status === "paused" || j.status === "hold") return { tier: 7, key: -age, why: j.paused?.reason || "in Purgatory" };
  if (j.status === "sched") return { tier: 7, key: -age, why: "scheduled in SingleOps" };
  return { tier: 4, key: -age, why: `waiting ${age} days` };
}

/** The one thing holding a job back from this crew on this day (null = fits; "many" = more than one). */
export function holdUp(r, dates, j) {
  // out of its season window = can't be done now, however well it fits (it would otherwise rank high when it's close by)
  if (j?.status === "season") return { key: "s:season", label: "Waiting for its season", why: j.dueText || "its season hasn't opened" };
  const n = r.missing.length + (r.short ? 1 : 0) + dates.length;
  if (!n) return null;
  if (n > 1) return "many";
  if (r.missing.length) return { key: `m:${r.missing[0].label}`, label: `Needs ${r.missing[0].label}`, why: r.missing[0].why };
  if (r.short) return { key: `p:${r.short.need}`, label: `Needs ${r.short.need} people`, why: `the crew has ${r.short.have} working` };
  return { key: "d:dates", label: "Date limit (job card)", why: dates[0] };
}

/** Text to type into SingleOps' calendar: one block per crew, jobs in route order. */
export function singleOpsText(iso, crews, byCrew, jobBy, board, entryHrs) {
  const head = new Date(iso + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  const out = [head];
  crews.forEach((c) => {
    const items = byCrew[c.id] || [];
    if (!items.length) return;
    const ppl = (c.people || []).map((id) => board.core.people[id]).filter((p) => p && !p.del && !board.off.has(p.id));
    const fore = ppl.find((p) => p.foreman) || ppl[0];
    out.push("", `${c.name}${fore ? ` (${fore.name})` : ""}${ppl.length ? ` — ${ppl.map(firstName).join(", ")}` : ""}`);
    items.forEach((x, i) => {
      const j = jobBy[x.ref];
      const where = j ? [j.addr || "", j.addr && j.town && j.addr.includes(j.town) ? "" : j.town].filter(Boolean).join(", ") : x.town;
      out.push(`${i + 1}. #${x.ref} ${j ? j.name : x.label}${where ? ` · ${where}` : ""} · ${fmtH(entryHrs(x))}${x.parts > 1 ? ` (day ${x.part} of ${x.parts})` : ""}`);
    });
  });
  return out.length > 1 ? out.join("\n") : "";
}

function CopyBtn({ text, label, title }) {
  const [done, setDone] = useState("");
  return (
    <button className="btn st" disabled={!text} title={title}
            onClick={async () => { try { await navigator.clipboard.writeText(text); setDone("Copied ✓"); } catch { setDone("Couldn't copy"); } setTimeout(() => setDone(""), 2200); }}>
      {done || label}
    </button>
  );
}

function Row({ j, u, fit, extra, crewName, onAdd, picked, onPick, note }) {
  return (
    <div onClick={onPick}
         style={{ display: "flex", gap: 8, padding: "6px 8px", borderRadius: 3, cursor: "pointer", background: picked ? C.tileHi : C.tile, borderLeft: `7px solid ${jobColor(j)}`,
                  boxShadow: j.status === "emergency" ? "inset 0 0 0 2px #FF1744" : j.status === "priority" ? "inset 0 0 0 1px #FF4FD8" : "none", opacity: fit ? 1 : 0.85 }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {j.status === "emergency" && <b style={{ color: "#fff", background: "#C4122F", borderRadius: 2, padding: "0 5px", marginRight: 5, fontSize: 10.5 }}>EMERGENCY</b>}
          {j.status === "priority" && <b style={{ color: "#fff", background: "#A3168A", borderRadius: 2, padding: "0 5px", marginRight: 5, fontSize: 10.5 }}>PRIORITY</b>}
          <b>{j.name}</b> <span className="hint">#{j.ref}</span>
        </div>
        <div className="hint" style={{ fontSize: 11 }}>
          <b className="mono" style={{ color: jobColor(j) }}>{Math.round(j.days || 0)}d</b> · {j.town}{j.zone ? ` · Z${j.zone}` : ""}
        </div>
        <div className="fw-why" style={{ fontSize: 11.5, color: u.tier <= 2 ? "#ff9a8f" : u.tier === 3 ? "#f0c050" : "#9fd3b4" }}>
          {[u.why, ...extra].join(" · ")}
        </div>
        <TagStrip tags={j.tags} />
        {noteBadges(note).length > 0 && <div style={{ fontSize: 10.5, color: "#f0c050", marginTop: 2 }}>📅 {noteBadges(note).join(" · ")}</div>}
      </span>
      <JobHours j={j} size={13} />
      <span style={{ display: "flex", flexDirection: "column", gap: 3 }} onClick={(e) => e.stopPropagation()}>
        {fit && <button className="btn st" data-primary="1" style={{ padding: "2px 8px", whiteSpace: "nowrap" }} title={`Put it on ${crewName} this day`} onClick={onAdd}>+ Add</button>}
        <button className="btn" style={{ padding: "1px 6px" }} title="Open the job card" onClick={() => openJobCard(j.ref)}>ⓘ</button>
      </span>
    </div>
  );
}

export default function FindWork({ iso, weekDays, setIso, today, board, boards, week, assign, byCrew, candidates, filt, setFilt, jobBy, points, jnotes,
                                   entryHrs, crewColor, peopleOn, checks, addToDay, removeFrom, shop, MapView, JobChecks }) {
  useHoursUnit();
  const { version: rulesV } = useTagRules();
  const crews = board?.crews || [];
  const [crewId, setCrewIdS] = useState(() => { try { return localStorage.getItem("mts-find-crew") || ""; } catch { return ""; } });
  const setCrewId = (id) => { setCrewIdS(id); try { localStorage.setItem("mts-find-crew", id); } catch {} };
  const [rank, setRank] = useState("auto");        // auto = fill near its stops once it has one, else most urgent
  const [picked, setPicked] = useState(null);
  const [limit, setLimit] = useState(60);
  const [nearOpen, setNearOpen] = useState(null);
  const crew = crews.find((c) => c.id === crewId) || crews[0] || null;
  useEffect(() => setLimit(60), [crew?.id, iso, filt, rank]);

  const on = crew ? peopleOn(crew) : 0;
  const cap = dayOsh(on);
  const planned = (crew && byCrew[crew.id]) || [];
  const used = planned.reduce((t, x) => t + entryHrs(x), 0);
  const left = Math.max(0, cap - used);
  const stops = planned.map((x) => ({ x, p: points[x.ref] })).filter((s) => s.p);
  const fillMode = rank === "near" || (rank === "auto" && stops.length > 0);

  // every candidate the tag filter lets through, checked against this crew on this day
  const { fits, near, blocked } = useMemo(() => {
    const fits = [], near = {}, blocked = [];
    if (!crew || !board) return { fits, near, blocked };
    candidates.forEach((j) => {
      if (!passFilter(j, filt)) return;
      const r = checkJob(j.tags, crew, board.core.assets, on);
      const dates = dateIssues(jnotes[j.ref], iso).filter((t) => !t.startsWith("was due"));   // overdue ones still fit — they're urgent
      const u = urgencyOf(j, jnotes[j.ref], iso);
      const h = holdUp(r, dates, j);
      let dist = null, from = null;
      stops.forEach((s) => { const p = points[j.ref]; if (!p) return; const d = kmTo(p, s.p); if (dist == null || d < dist) { dist = d; from = s.x; } });
      const item = { j, u, r, dist, from, shopKm: shop && points[j.ref] ? kmTo(points[j.ref], shop) : null };
      if (!h) fits.push(item);
      else if (h === "many") blocked.push(item);
      else (near[h.key] = near[h.key] || { ...h, items: [] }).items.push(item);
    });
    const hrs = (it) => it.j.treeHrs ?? it.j.hrs ?? 0;
    const band = (d) => (d == null ? 3 : d <= 4.8 ? 0 : d <= 12.9 ? 1 : 2);        // ≤ 3 mi, ≤ 8 mi, further, not on the map
    const byUrg = (a, b) => a.u.tier - b.u.tier || a.u.key - b.u.key;
    if (fillMode) {
      fits.sort((a, b) => (a.u.tier <= 1 ? 0 : 1) - (b.u.tier <= 1 ? 0 : 1)                       // Emergency / Priority still first
        || (hrs(a) <= left + 0.25 ? 0 : 1) - (hrs(b) <= left + 0.25 ? 0 : 1)
        || band(a.dist) - band(b.dist) || byUrg(a, b) || (a.dist ?? 1e9) - (b.dist ?? 1e9));
    } else if (rank === "old") fits.sort((a, b) => (a.u.tier <= 1 ? a.u.tier : 9) - (b.u.tier <= 1 ? b.u.tier : 9) || (b.j.days || 0) - (a.j.days || 0));
    else fits.sort(byUrg);
    Object.values(near).forEach((g) => g.items.sort(byUrg));
    return { fits, near, blocked };
  }, [candidates, filt, crew, board, on, jnotes, iso, points, stops.length, planned.length, fillMode, rank, left, shop, rulesV]); // eslint-disable-line react-hooks/exhaustive-deps

  const nearGroups = Object.values(near).sort((a, b) => b.items.length - a.items.length);
  const extraFor = (it) => {
    const hrs = it.j.treeHrs ?? it.j.hrs ?? 0, out = [];
    if (it.dist != null) out.push(`${mi(it.dist)} from ${jobBy[it.from.ref]?.name || it.from.label}`);
    else if (!stops.length && it.shopKm != null) out.push(`${mi(it.shopKm)} from the shop`);
    if (crew && cap > 0) {
      if (hrs <= left + 0.25) out.push(left > 0 ? `fits the ${fmtH(left)} left` : "");
      else if (hrs > cap) out.push(`about ${Math.ceil(hrs / cap)} days for this crew`);
      else out.push(`more than the ${fmtH(left)} left — carries to the next day`);
    }
    return out.filter(Boolean);
  };
  const add = (ref) => { if (crew) { setPicked(null); addToDay(iso, ref, crew.id, board); } };
  const mapJobs = useMemo(() => {
    const placed = Object.keys(assign).filter((r) => assign[r]?.crew && jobBy[r]).map((r) => jobBy[r]);
    return [...placed, ...fits.slice(0, 40).map((it) => it.j)];
  }, [assign, jobBy, fits]);
  const MapAny = MapView;

  if (!board) return <div className="card hint" style={{ padding: 14 }}>Loading the crews for this day…</div>;
  if (!crews.length) return <div className="card hint" style={{ padding: 14 }}>No crew has anyone working this day. Put people on a crew on the Shop Board first.</div>;

  const pct = cap ? Math.min(1, used / cap) : 0;
  const ppl = (crew.people || []).map((id) => board.core.people[id]).filter((p) => p && !p.del);
  return (
    <div className="sched-bench fw">
      {/* ── LEFT: the jobs this crew can do ── */}
      <div className="bench-col card">
        <div className="bench-head" style={{ display: "grid", gap: 6 }}>
          <div style={{ fontSize: 12.5 }}>
            Jobs <b style={{ color: crewColor(crew.id) }}>{crew.name}</b> can do on <b>{new Date(iso + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</b>
            {fillMode ? <> — <b>filling the day</b>: fits the {fmtH(left)} left, then nearest to its stops, then most urgent.</> : <> — most urgent first.</>}
          </div>
          <JobFilter jobs={candidates} value={filt} onChange={setFilt} sort={rank} onSort={(v) => setRank(["auto", "urgent", "near", "old"].includes(v) ? v : "auto")} shown={fits.length}
                     sortOptions={[["auto", stops.length ? "Fill the day (near its stops)" : "Most urgent first"], ["urgent", "Most urgent first"], ["near", "Nearest to its stops"], ["old", "Oldest first"]]} />
        </div>
        <div className="bench-scroll" style={{ display: "grid", gap: 4, alignContent: "start" }}>
          {!fits.length && <div className="hint" style={{ padding: 8 }}>No job in the list fits {crew.name} as set up this day. Look at “Almost fits” on the right, change the crew on the Shop Board, or loosen the filters.</div>}
          {fits.slice(0, limit).map((it) => (
            <Row key={it.j.ref} j={it.j} u={it.u} fit extra={extraFor(it)} crewName={crew.name} note={jnotes[it.j.ref]}
                 picked={picked === it.j.ref} onPick={() => setPicked((p) => (p === it.j.ref ? null : it.j.ref))} onAdd={() => add(it.j.ref)} />
          ))}
          {fits.length > limit && <button className="btn st" onClick={() => setLimit((l) => l + 100)}>Show more ({fits.length - limit})</button>}
        </div>
        <div className="bench-foot hint" style={{ padding: "8px 10px 8px 64px" }}>
          {fits.length} job{fits.length === 1 ? "" : "s"} fit · {nearGroups.reduce((t, g) => t + g.items.length, 0)} almost fit · {blocked.length} need more than one thing
        </div>
      </div>

      {/* ── RIGHT: the crew, its day, almost-fits, map ── */}
      <div className="bench-col card">
        <div className="bench-head" style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {crews.map((c) => {
              const t = (byCrew[c.id] || []).reduce((s, x) => s + entryHrs(x), 0), target = dayOsh(peopleOn(c));
              return (
                <button key={c.id} className="st" data-crew={c.id} onClick={() => setCrewId(c.id)}
                        style={{ padding: "6px 10px", borderRadius: 3, fontSize: 12, border: `2px solid ${c.id === crew.id ? crewColor(c.id) : C.edge}`, borderLeft: `6px solid ${crewColor(c.id)}`,
                                 background: c.id === crew.id ? "#2b353d" : C.tile, color: C.ink, textAlign: "left" }}>
                  {c.name} <span className="mono" style={{ color: target - t > 0.05 ? C.amber : C.inkDim, textTransform: "none" }}>{fmtH(t, 0)}/{fmtH(target, 0)}</span>
                </button>
              );
            })}
          </div>
          {/* the crew's week: tap a day to fill it */}
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {weekDays.map((d) => {
              const b = boards[d], c = b?.crews.find((x) => x.id === crew.id);
              const A = d === iso ? assign : week[d]?.assign || {};
              const h = Object.entries(A).filter(([r, a]) => a?.crew === crew.id && !r.startsWith("_")).reduce((t, [r, a]) => t + entryHrs({ ref: r, ...a }), 0);
              const n = c ? (c.people || []).filter((id) => b.core.people[id] && !b.core.people[id].del && !b.off.has(id)).length : null;
              const tg = n != null ? dayOsh(n) : null;
              return (
                <button key={d} className="chip st" data-on={d === iso ? 1 : 0} onClick={() => setIso(d)} title={b && !c ? `${crew.name} has nobody working this day` : undefined}
                        style={{ opacity: b && !c ? 0.45 : 1, borderColor: d === today ? "#6b7880" : undefined }}>
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(d + "T12:00:00").getDay()]} {new Date(d + "T12:00:00").getDate()}{" "}
                  <span className="mono" style={{ color: tg != null && tg - h > 0.05 ? C.amber : C.inkDim }}>{b && !c ? "—" : `${fmtH(h, 0).replace(/ .*/, "")}${tg != null ? `/${fmtH(tg, 0)}` : ""}`}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="bench-scroll" style={{ display: "grid", gap: 10, alignContent: "start" }}>
          {/* the crew this day */}
          <div className="card" style={{ borderTop: `4px solid ${crewColor(crew.id)}`, padding: "8px 10px", display: "grid", gap: 6 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
              <b className="st" style={{ fontSize: 13 }}>{crew.name}</b>
              <span className="hint" style={{ padding: 0 }}>{ppl.filter((p) => !board.off.has(p.id)).map((p) => `${p.foreman ? "★ " : ""}${firstName(p)}`).join(", ") || "nobody on it"}{ppl.some((p) => board.off.has(p.id)) ? ` (${ppl.filter((p) => board.off.has(p.id)).map(firstName).join(", ")} off)` : ""}</span>
              <span className="spacer" />
              <span className="mono" style={{ color: left > 0.05 ? C.amber : C.inkDim }} title={`${on} people × ${fmtH(dayOsh(1), 2)}`}>{fmtH(used)} / {fmtH(cap, 2)} · {fmtH(left)} left</span>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: "#2a333a", overflow: "hidden" }}><div style={{ width: `${pct * 100}%`, height: "100%", background: used > cap + 1 ? C.red : pct > 0.85 ? "#17A05B" : C.amber }} /></div>
            <TagRow tags={crewTags(crew, board.core.assets, on)} />
            {planned.map((x, i) => {
              const j = jobBy[x.ref];
              return (
                <div key={x.ref} style={{ display: "flex", gap: 6, alignItems: "center", padding: "4px 6px", background: C.tile, borderRadius: 3 }}>
                  <span className="mono" style={{ width: 18, height: 18, borderRadius: 9, background: crewColor(crew.id), color: "#0b0e11", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{i + 1}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{j ? j.name : x.label} <span className="hint">{j?.town || x.town}</span></div>
                    {x.parts > 1 && <div style={{ fontSize: 11, color: "#9cc4e4" }}>Day {x.part} of {x.parts} · {fmtH(x.hrs)} this day of {fmtH(x.total)}</div>}
                    <JobChecks r={checks[x.ref]} />
                  </span>
                  <span className="mono hint" style={{ padding: 0 }}>{fmtH(entryHrs(x))}</span>
                  <button className="btn" style={{ padding: "1px 6px" }} title="Open the job card" onClick={() => openJobCard(x.ref)}>ⓘ</button>
                  <button className="btn" style={{ padding: "2px 7px" }} title={x.parts > 1 && x.part > 1 ? "Take it off from this day on (earlier days stay)" : "Take off the schedule"} onClick={() => removeFrom(iso, x.ref)}>✕</button>
                </div>
              );
            })}
            {!planned.length && <div className="hint" style={{ padding: 0 }}>Nothing planned yet. Add the job that matters most — the list then fills the rest of the day around it.</div>}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <CopyBtn text={singleOpsText(iso, [crew], byCrew, jobBy, board, entryHrs)} label={`⧉ Copy ${crew.name} for SingleOps`} title="Text to type into the SingleOps calendar" />
              <CopyBtn text={singleOpsText(iso, crews, byCrew, jobBy, board, entryHrs)} label="⧉ Copy the whole day" title="Every crew this day, for SingleOps" />
            </div>
          </div>

          {/* almost fits: held back by ONE thing */}
          {nearGroups.length > 0 && (
            <div className="card" style={{ padding: "8px 10px", display: "grid", gap: 6 }}>
              <b className="st" style={{ fontSize: 12 }}>Almost fits {crew.name} — one thing missing</b>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {nearGroups.map((g) => (
                  <button key={g.key} className="chip st" data-on={nearOpen === g.key ? 1 : 0} title={g.why} onClick={() => setNearOpen((o) => (o === g.key ? null : g.key))}>
                    {g.label} <b>{g.items.length}</b>
                  </button>
                ))}
              </div>
              {nearOpen && near[nearOpen] && (
                <div style={{ display: "grid", gap: 4 }}>
                  <div className="hint" style={{ padding: 0 }}>{near[nearOpen].label}: {near[nearOpen].why}. Change the crew on the Shop Board (or the date on the job card) and these move up into the list.</div>
                  {near[nearOpen].items.slice(0, 30).map((it) => (
                    <Row key={it.j.ref} j={it.j} u={it.u} fit={false} extra={extraFor(it)} crewName={crew.name} note={jnotes[it.j.ref]}
                         picked={picked === it.j.ref} onPick={() => setPicked((p) => (p === it.j.ref ? null : it.j.ref))} />
                  ))}
                  {near[nearOpen].items.length > 30 && <div className="hint">…and {near[nearOpen].items.length - 30} more.</div>}
                </div>
              )}
            </div>
          )}

          {MapAny && (
            <div className="card" style={{ overflow: "hidden" }}>
              <div style={{ height: 320 }}>
                <MapAny jobs={mapJobs} points={points} assign={assign} crewColor={crewColor} selected={picked}
                        onPick={(r) => setPicked((p) => (p === r ? null : r))} yardOf={() => shop} shop={shop}>
                  {picked && jobBy[picked] && !assign[picked]?.crew && (
                    <div className="card" style={{ position: "absolute", left: 10, right: 10, bottom: 10, zIndex: 5, padding: "8px 10px", background: "rgba(27,33,38,.97)", display: "flex", gap: 8, alignItems: "center" }}>
                      <span style={{ flex: 1, minWidth: 0 }}><b>{jobBy[picked].name}</b> <span className="hint">{jobBy[picked].town} · {fmtH(jobBy[picked].treeHrs)}</span></span>
                      {fits.some((it) => it.j.ref === picked) && <button className="btn st" data-primary="1" onClick={() => add(picked)}>+ {crew.name}</button>}
                      <button className="btn" onClick={() => openJobCard(picked)}>ⓘ</button>
                      <a className="btn st" href={singleOpsJobUrl(picked)} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>SingleOps</a>
                      <button className="btn" onClick={() => setPicked(null)} aria-label="Close">✕</button>
                    </div>
                  )}
                </MapAny>
              </div>
              <div className="hint" style={{ padding: "4px 10px" }}>Numbered dots = this day's stops. Small dots = the top 40 jobs in the list. ★ = the shop.</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
