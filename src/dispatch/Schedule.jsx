import { useState, useEffect, useMemo, useRef, useCallback, Fragment } from "react";
import { C } from "./theme";
import { STATUS, money, jobColor, singleOpsJobUrl, tagShort, seasonWindowNow, seasonKeysOf, gradientColor, EMERGENCY_COLOR, PRIORITY_COLOR, PAUSED_COLOR, SEASON_COLOR } from "./backlogModel";
import JobHours from "./JobHours.jsx";
import TagPill, { TagRow, TagStrip, TagStripKey } from "./TagPill.jsx";
import { useBacklog } from "./useBacklog";
import { fmtH, useHoursUnit, dayOsh } from "./hours";
import JobFilter, { emptyFilter, passFilter, cleanFilter } from "./JobFilter.jsx";
import WeekBoard from "./WeekBoard.jsx";
import SoCheck from "./SoCheck.jsx";
import FindWork from "./FindWork.jsx";
import FindWorkPhone from "./FindWorkPhone.jsx";
import { useJobNotes, dateIssues, noteBadges, openJobCard } from "./jobNotes";
import { PauseForm, promiseText, PurgatoryModal, CheckBackBanner } from "./Backlog.jsx";
import { useJobPoints, loadMaps } from "./BacklogMap.jsx";
import { shopGet, shopDays, shopPatch, shopSchedRange, stampNow, shopSettings, saveYard } from "./shop/shopApi";
import { freshCore, mergeCore, live, isoOf, addDays, weekStartOf, assetsOn } from "./shop/ShopBoard.jsx";
import { sharedDay, setSharedDay } from "./sharedDay";
import { checkJob, crewTags } from "./crewCheck";
import TagRulesSheet from "./TagRulesSheet.jsx";
import { useTagRules } from "./tagRules";
import { useShop, starIcon, SHOP_ADDR } from "./shopLocation";
import { weekendsOn, useWeekends } from "./weekends";
import { SO_BY } from "./soConst";

/* ═══════════════════════════════════════════════════════════════════════════
   Schedule — put backlog jobs on the Shop Board's crews for a day.
   • Crews come from that day on the Shop Board (or the day it inherits from).
   • Drag a job onto a crew, or tap a job then "Add here" (phones).
   • The map shows each crew's stops in order and what's left in the backlog;
     "Nearest to <crew>" sorts the backlog by distance to that crew's stops.
   Saved per day on the server (sched.<date>), merged per job, so two people
   can plan at once. Nothing is written to SingleOps or the workbook.
   ═══════════════════════════════════════════════════════════════════════════ */

const CREW_COLORS = ["#4FC3F7", "#FFB74D", "#BA68C8", "#81C784", "#F06292", "#FFF176", "#4DB6AC", "#E57373"];
const DN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const km = (a, b) => {
  const R = 6371, d = Math.PI / 180;
  const x = Math.sin((b.lat - a.lat) * d / 2) ** 2 + Math.cos(a.lat * d) * Math.cos(b.lat * d) * Math.sin((b.lng - a.lng) * d / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
export const miles = (k) => `${(k * 0.621).toFixed(k < 16 ? 1 : 0)} mi`;
const firstName = (p) => (p?.name || "").split(" ")[0];
const byCrewRaw = (assign) => {
  const out = {};
  Object.entries(assign || {}).forEach(([ref, a]) => { if (a?.crew && !ref.startsWith("_")) (out[a.crew] = out[a.crew] || []).push({ ref, ...a }); });
  return out;
};

/** Round-trip length (km) yard → stops in order → yard. */
const tripKm = (yard, pts) => {
  if (!pts.length) return 0;
  let t = 0, prev = yard || pts[0];
  pts.forEach((p) => { t += km(prev, p); prev = p; });
  return t + (yard ? km(prev, yard) : 0);
};
/** Shortest order (straight-line) for a crew's stops, starting and ending at the yard.
    Up to 8 stops: every order is tried. More: nearest-next, then 2-opt clean-up. */
function bestOrder(yard, stops) {
  const n = stops.length;
  if (n < 2) return stops.map((_, i) => i);
  const P = stops.map((s) => s.p);
  const cost = (ord) => tripKm(yard, ord.map((i) => P[i]));
  if (n <= 8) {
    let best = null, bestC = Infinity;
    const perm = (arr, k) => {
      if (k === arr.length) { const c = cost(arr); if (c < bestC) { bestC = c; best = arr.slice(); } return; }
      for (let i = k; i < arr.length; i++) { [arr[k], arr[i]] = [arr[i], arr[k]]; perm(arr, k + 1); [arr[k], arr[i]] = [arr[i], arr[k]]; }
    };
    perm(stops.map((_, i) => i), 0);
    return best;
  }
  const left = new Set(stops.map((_, i) => i)), ord = [];
  let cur = yard || P[0];
  while (left.size) {
    let bi = null, bd = Infinity;
    left.forEach((i) => { const d = km(cur, P[i]); if (d < bd) { bd = d; bi = i; } });
    ord.push(bi); left.delete(bi); cur = P[bi];
  }
  for (let improved = true, guard = 0; improved && guard < 50; guard++) {
    improved = false;
    for (let i = 0; i < n - 1; i++) for (let k = i + 1; k < n; k++) {
      const cand = [...ord.slice(0, i), ...ord.slice(i, k + 1).reverse(), ...ord.slice(k + 1)];
      if (cost(cand) + 1e-9 < cost(ord)) { ord.splice(0, n, ...cand); improved = true; }
    }
  }
  return ord;
}

/** The crews on the Shop Board for a day: its own record, else the latest earlier one, else the standing setup. */
export async function crewsForDay(iso, allOps = false) {
  const raw = mergeCore(await shopGet("core"), freshCore());
  const core = { ...raw, assets: assetsOn(raw.assets, iso) };    // broken on THIS day
  let day = await shopGet(`day.${iso}`), from = iso;
  if (!day?.crews) {
    const before = (await shopDays()).filter((d) => d < iso).sort();
    for (let i = before.length - 1; i >= 0 && !day?.crews; i--) { day = await shopGet(`day.${before[i]}`); from = before[i]; }
  }
  const crews = day?.crews ? day.crews : core.crews;
  // who is off that day (Shop Board week record: vacation / sick / training)
  const sun = isoOf(weekStartOf(new Date(iso + "T12:00:00")));
  const di = Math.round((new Date(iso + "T12:00:00") - new Date(sun + "T12:00:00")) / 86400000);
  const wk = await shopGet(`week.${sun}`);
  const off = new Set(Object.entries(wk?.cells || {}).filter(([k, v]) => k.endsWith(`:${di}`) && v && !["on", "light"].includes(v.code)).map(([k]) => k.split(":")[0]));
  // the same order as the Shop Board's yard (crews sort by where they sit there; see packBoxes)
  const pos = (day?.crews && day.pos) || {};
  const ordered = live(crews).map((c, i) => ({ c, h: pos[c.id] || { x: i * 10, y: 0 } }))
    .sort((a, b) => (a.h.y - b.h.y) || (a.h.x - b.h.x)).map((x) => x.c);
  // the Schedule only lists crews with someone WORKING on them that day (owner, Nov 25): a crew emptied of people
  // stays on the Shop Board with its equipment, but isn't offered here until people are put on it again
  const staffed = (c) => (c.people || []).some((id) => core.people[id] && !core.people[id].del && !off.has(id));
  const opsOk = (c) => allOps || ["GTC", "PHC", "LC"].includes(c.ops || "GTC");
  return { core, off, offCode: Object.fromEntries(Object.entries(wk?.cells || {}).filter(([k, v]) => k.endsWith(`:${di}`) && v && !["on", "light"].includes(v.code)).map(([k, v]) => [k.split(":")[0], v.code])),
           crews: ordered.filter((c) => opsOk(c) && (allOps || staffed(c))), unstaffed: ordered.filter((c) => opsOk(c) && !staffed(c)),
           from: day?.crews ? from : "standing" };
}

function ScheduleMap({ jobs, points, assign, crewColor, selected, onPick, yardOf, shop, children }) {
  const el = useRef(null), map = useRef(null), layers = useRef([]), fitted = useRef(false);
  const pickRef = useRef(onPick); pickRef.current = onPick;
  const [err, setErr] = useState("");
  useEffect(() => {
    loadMaps().then(() => {
      if (!el.current) return;
      map.current = new window.google.maps.Map(el.current, {
        center: { lat: 43.12, lng: -77.55 }, zoom: 10, mapTypeControl: false, streetViewControl: false, clickableIcons: false,
        styles: [{ elementType: "geometry", stylers: [{ color: "#1d2329" }] }, { elementType: "labels.text.fill", stylers: [{ color: "#8a959d" }] },
          { elementType: "labels.text.stroke", stylers: [{ color: "#14181c" }] }, { featureType: "road", elementType: "geometry", stylers: [{ color: "#2c353c" }] },
          { featureType: "water", stylers: [{ color: "#0f2433" }] }, { featureType: "poi", stylers: [{ visibility: "off" }] }],
      });
      setErr("");
    }).catch(() => setErr("The map couldn't load."));
  }, []);
  useEffect(() => {
    const g = window.google?.maps; if (!map.current || !g) return;
    layers.current.forEach((x) => x.setMap(null)); layers.current = [];
    const bounds = new g.LatLngBounds(); let any = false;
    const byCrew = {};
    jobs.forEach((j) => {
      const p = points[j.ref]; if (!p) return;
      const a = assign[j.ref];
      const on = a && a.crew;
      const sel = selected === j.ref;
      if (on) (byCrew[a.crew] = byCrew[a.crew] || []).push({ ...a, p, ref: j.ref });
      const m = new g.Marker({
        map: map.current, position: p, zIndex: on ? 100 + (sel ? 50 : 0) : sel ? 90 : 10,
        title: `${j.name} · ${fmtH(j.treeHrs ?? j.hrs)}`,
        icon: on
          ? { path: g.SymbolPath.CIRCLE, scale: sel ? 13 : 11, fillColor: crewColor(a.crew), fillOpacity: 1, strokeColor: sel ? "#fff" : "#0b0e11", strokeWeight: sel ? 3 : 1.5 }
          : { path: g.SymbolPath.CIRCLE, scale: sel ? 9 : 5, fillColor: jobColor(j), fillOpacity: 0.8, strokeColor: sel ? "#fff" : "#0b0e11", strokeWeight: sel ? 2.5 : 1 },
        label: on ? { text: String((a.order ?? 0) + 1), color: "#0b0e11", fontSize: "11px", fontWeight: "700" } : undefined,
      });
      m.addListener("click", () => pickRef.current?.(j.ref));
      layers.current.push(m);
      if (on || !fitted.current) { bounds.extend(p); any = true; }
    });
    const yardsDrawn = new Set();
    Object.entries(byCrew).forEach(([crew, list]) => {
      list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const y = yardOf?.(crew);
      const path = list.map((x) => x.p);
      if (y) {
        layers.current.push(new g.Polyline({ map: map.current, path: [y, ...path, y], strokeColor: crewColor(crew), strokeOpacity: 0.35, strokeWeight: 2, clickable: false }));
        if (!yardsDrawn.has(`${y.lat},${y.lng}`)) { yardsDrawn.add(`${y.lat},${y.lng}`); bounds.extend(y); }
      }
      if (path.length > 1) layers.current.push(new g.Polyline({ map: map.current, path, strokeColor: crewColor(crew), strokeOpacity: 0.9, strokeWeight: 3, clickable: false }));
    });
    if (shop) layers.current.push(new g.Marker({ map: map.current, position: shop, zIndex: 5, clickable: false, title: `Shop — ${shop.addr}`, icon: starIcon(g) }));
    if (any && !fitted.current) { map.current.fitBounds(bounds, 30); fitted.current = true; }
  }, [jobs, points, assign, selected, crewColor, yardOf, shop]);
  useEffect(() => { const p = selected && points[selected]; if (p && map.current) map.current.panTo(p); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div style={{ position: "relative", height: "100%", minHeight: 320 }}>
      <div ref={el} style={{ position: "absolute", inset: 0, background: "#1d2329" }} />
      {err && <div className="err" style={{ position: "absolute", top: 8, left: 8 }}>{err}</div>}
      {children}
    </div>
  );
}

/* Red: the crew can't do it as set up. Amber: call about it. Grey: what to load. */
/* date limits from the job card (not before / done by / weekdays) count as problems on that day */
const withDates = (r, n, iso) => { const dates = dateIssues(n, iso); return dates.length ? { ...r, dates, problems: r.problems + dates.length } : r; };

function JobChecks({ r }) {
  if (!r || (!r.problems && !r.calls.length && !r.gear.length && !(r.prefer || []).length)) return null;
  const chip = (bg, fg) => ({ display: "inline-block", fontSize: 10.5, padding: "1px 6px", borderRadius: 2, background: bg, color: fg, marginRight: 4, marginTop: 3 });
  return (
    <div>
      {r.missing.map((m, i) => <span key={i} style={chip("rgba(217,59,43,.18)", "#ff9a8f")} title={m.why}>needs {m.label}{m.why !== "not on this crew" ? ` · ${m.why}` : ""}</span>)}
      {r.short && <span style={chip("rgba(217,59,43,.18)", "#ff9a8f")}>{r.short.need}-person job · crew has {r.short.have}</span>}
      {(r.dates || []).map((t, i) => <span key={`d${i}`} style={chip("rgba(217,59,43,.18)", "#ff9a8f")} title="Date limit on the job card">📅 {t}</span>)}
      {(r.prefer || []).map((t, i) => <span key={`p${i}`} style={chip("rgba(229,161,0,.16)", "#f0c050")}>{t}</span>)}
      {r.calls.length > 0 && <span style={chip("rgba(229,161,0,.16)", "#f0c050")} title={r.calls.join("\n")}>📞 Confirm with client: {r.calls.map((t) => t.split(" — ")[0]).join(" · ")}</span>}
      {r.gear.length > 0 && <span style={chip("#2a333a", "#98A3AB")}>load: {r.gear.join(", ")}</span>}
    </div>
  );
}

/* Everything the office should raise when calling to schedule this day's jobs. */
/* SLACK CHECKLIST (owner, Nov 25): every job on this day's crews as one checklist line —
   FOREMAN: client · phone · job # (link to SingleOps) · what to confirm · morning / afternoon —
   in Markdown ("- [ ]"), which a Slack canvas turns into check boxes when pasted. */
function slackChecklist({ iso, crews, board, byCrew, jobBy, checks, entryHrs }) {
  const day = new Date(iso + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  const lines = [`**Client calls — ${day}**`, ""];
  for (const c of crews) {
    const items = byCrew[c.id] || [];
    if (!items.length) continue;
    const ppl = (c.people || []).map((id) => board?.core.people[id]).filter((p) => p && !p.del && !board.off.has(p.id));
    const fore = (ppl.find((p) => p.foreman) || ppl[0] || { name: c.name }).name.toUpperCase();
    const target = dayOsh(ppl.length || 1);
    let before = 0;
    for (const x of items) {
      const j = jobBy[x.ref] || {};
      const hrs = entryHrs(x);
      const when = x.parts > 1 && x.part > 1 ? "all day (continuing)" : hrs >= target * 0.9 ? "all day" : before < target / 2 ? "morning" : "afternoon";
      before += hrs;
      const confirm = (checks[x.ref]?.calls || []).map((t) => t.split(" — ")[0]);
      const parts = [
        j.name || (x.label || "").replace(/ #.*$/, ""),
        j.phone || "no phone on file",
        `[#${x.ref}](${singleOpsJobUrl(x.ref)})`,
        confirm.length ? `Confirm: ${confirm.join("; ")}` : "",
        x.parts > 1 ? `${when} · day ${x.part} of ${x.parts}` : when,
      ].filter(Boolean);
      lines.push(`- [ ] ${fore}: ${parts.join(" · ")}`);
    }
  }
  return lines.length > 2 ? lines.join("\n") : "";
}

function CopySlack(props) {
  const [done, setDone] = useState("");
  const copy = async (e) => {
    e.stopPropagation();
    const text = slackChecklist(props);
    if (!text) { setDone("No jobs on this day"); return; }
    try { await navigator.clipboard.writeText(text); setDone("Copied ✓ — paste into the Slack canvas"); }
    catch { setDone("Couldn't copy — try again"); }
    setTimeout(() => setDone(""), 2500);
  };
  return (
    <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }} onClick={(e) => e.stopPropagation()}>
      <button className="btn st" data-primary="1" style={{ padding: "4px 10px", fontSize: 11 }} onClick={copy}
              title="Copies every job on this day as a checklist for a Slack canvas: FOREMAN: client · phone · job # link · what to confirm · morning/afternoon">☑ Copy for Slack</button>
      {done && <span style={{ fontSize: 11.5, color: "#7fe0a8", textTransform: "none", letterSpacing: 0 }}>{done}</span>}
    </span>
  );
}

function CallList({ assign, checks, jobBy, crews, crewColor, board, byCrew, entryHrs, iso }) {
  const [open, setOpen] = useState(true);
  const rows = Object.entries(assign).filter(([ref, a]) => a?.crew && !ref.startsWith("_") && checks[ref]?.calls?.length)
    .map(([ref, a]) => ({ ref, a, j: jobBy[ref], calls: checks[ref].calls }));
  const anyJobs = Object.entries(assign).some(([ref, a]) => a?.crew && !ref.startsWith("_"));
  if (!anyJobs) return null;
  return (
    <div className="card" style={{ borderLeft: `4px solid ${C.amber}` }}>
      <div role="button" tabIndex={0} className="card-h st" style={{ width: "100%", color: C.ink, fontSize: 12, cursor: "pointer" }} onClick={() => setOpen((o) => !o)}>
        📞 Office call list · {rows.length} job{rows.length === 1 ? "" : "s"} to confirm<span className="spacer" />
        <CopySlack iso={iso} crews={crews} board={board} byCrew={byCrew} jobBy={jobBy} checks={checks} entryHrs={entryHrs} />
        {open ? "▴" : "▾"}
      </div>
      {open && rows.length > 0 && (
        <div style={{ padding: "6px 10px", display: "grid", gap: 6 }}>
          {rows.map(({ ref, a, j, calls }) => (
            <div key={ref} style={{ fontSize: 12.5 }}>
              <b>{j?.name || a.label}</b> <span className="hint">#{ref} · {j?.town || a.town} · <span style={{ color: crewColor(a.crew) }}>{(crews.find((c) => c.id === a.crew) || {}).name}</span></span>
              <ul style={{ margin: "2px 0 0 16px", color: "#d8d2c4", fontSize: 12 }}>{calls.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* Which tags need which machine — the rules the "fits this crew" check uses. */
/** Next weekday (Mon–Fri) after an ISO date. */
/* WEEKENDS (owner, Nov 24): off by default for all scheduling; the "Weekends" switch on
   the Schedule turns them on (per device). Off = Sat/Sun dimmed, the week view is Mon–Fri
   and multi-day jobs carry over Mon–Fri only. */
const nextWorkday = (d) => { const x = new Date(d + "T12:00:00"); do { x.setDate(x.getDate() + 1); } while (!weekendsOn() && (x.getDay() === 0 || x.getDay() === 6)); return isoOf(x); };
/* SEASON SWITCHES (owner, Nov 24): permanent check boxes for the seasonal work.
   Unticked = jobs tagged only for that season are left out of the job list (jobs with
   no season tag always show). A box GLOWS while today is inside its window, with the
   work days left; outside, it counts down to the window opening. Per device. */
const SEASON_KEYS = ["WINTER", "SPRING", "SUMMER", "FALL", "OAK"];
function SeasonBar({ on, setOn, jobs, compact, children }) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "stretch", marginBottom: compact ? 0 : 10 }}>
      {children}
      <span className="st" style={{ fontSize: 11.5, color: C.inkDim, alignSelf: "center" }}>{compact ? "Seasons" : "Seasonal work"}</span>
      {SEASON_KEYS.map((k) => {
        const w = seasonWindowNow(k);
        const n = jobs.filter((j) => seasonKeysOf(j.tags).includes(k)).length;
        const lit = w?.inNow;
        const checked = on[k] !== false;
        return (
          <label key={k} title={lit ? `In season now — ${w.workdays} work days left` : `Opens ${w?.nextStart ? w.nextStart.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "—"}`}
                 style={{ display: "flex", gap: 7, alignItems: "center", padding: compact ? "3px 8px" : "5px 10px", borderRadius: 5, cursor: "pointer", userSelect: "none",
                          background: lit ? "rgba(255,213,79,.14)" : C.panel, border: `1.5px solid ${lit ? "#FFD54F" : C.edge}`,
                          boxShadow: lit ? "0 0 10px rgba(255,213,79,.55), inset 0 0 6px rgba(255,213,79,.25)" : "none", opacity: checked ? 1 : 0.55 }}>
            <input type="checkbox" checked={checked} onChange={() => setOn({ ...on, [k]: !checked })} style={{ width: 16, height: 16, accentColor: "#E5A100" }} />
            <span style={{ display: "grid", lineHeight: 1.15 }}>
              <b className="st" style={{ fontSize: 12.5, color: lit ? "#FFE082" : C.ink }}>{k === "OAK" ? "Oak pruning" : w?.label}{lit ? " ●" : ""} <span className="mono" style={{ fontWeight: 400, color: C.inkDim }}>{n}</span></b>
              {(!compact || lit) && <span style={{ fontSize: 10.5, color: lit ? "#ffe9a8" : C.inkFaint }}>{lit ? `${compact ? "" : "in season · "}${w.workdays} work days left` : w?.workdays != null ? `opens in ${w.workdays} work days` : ""}</span>}
            </span>
          </label>
        );
      })}
    </div>
  );
}

const urgency = (j) => (j.status === "emergency" ? 0 : j.status === "priority" ? 1 : 2);

/* Emergency / Priority jobs not on any crew this week — impossible to miss. */
/* The SingleOps → crews import (v132) was switched off again by the owner the same day.
   Anything it placed and nobody has touched since is offered for removal, once. */
function SoLeftovers({ me, onDone }) {
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const kept = (() => { try { return localStorage.getItem("mts-so-leftovers") === "kept"; } catch { return false; } })();
  useEffect(() => {
    if (kept) return;
    let dead = false;
    (async () => {
      const t = isoOf(new Date());
      const a = await shopSchedRange(addDays(new Date(t + "T12:00:00"), -14).toISOString().slice(0, 10), 31);
      const b = await shopSchedRange(isoOf(addDays(new Date(t + "T12:00:00"), 17)), 31);
      const out = [];
      for (const [iso, rec] of Object.entries({ ...a, ...b })) for (const [ref, e] of Object.entries(rec?.assign || {})) if (e && e.crew && e.by === SO_BY) out.push({ iso, ref, label: e.label });
      if (!dead) setFound(out);
    })();
    return () => { dead = true; };
  }, [kept]);
  if (kept || !found || !found.length) return null;
  const takeOff = async () => {
    setBusy(true);
    const at = stampNow(), by = me?.name || me?.email || "?";
    const byDay = {};
    found.forEach((x) => { (byDay[x.iso] = byDay[x.iso] || {})[x.ref] = { crew: null, days: null, parts: null, part: null, at, by }; });
    for (const [iso, assign] of Object.entries(byDay)) await shopPatch(`sched.${iso}`, { assign });
    setBusy(false); setFound([]); onDone && onDone();
  };
  const jobsN = new Set(found.map((x) => x.ref)).size;
  return (
    <div className="card" style={{ borderLeft: "4px solid #9cc4e4", marginBottom: 8 }}>
      <div className="card-b" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}>
        <span>The SingleOps import (now switched off) put <b>{jobsN} job{jobsN === 1 ? "" : "s"}</b> on crews ({found.length} day{found.length === 1 ? "" : "s"}) that nobody has changed since. Take them off?</span>
        <button className="btn st" data-primary="1" disabled={busy} onClick={takeOff}>{busy ? "Taking off…" : "Take them off"}</button>
        <button className="btn st" disabled={busy} onClick={() => { try { localStorage.setItem("mts-so-leftovers", "kept"); } catch {} setFound([]); }}>Keep them</button>
      </div>
    </div>
  );
}

function UrgentBanner({ jobs, assign, plannedOn, onPick }) {
  const open = jobs.filter((j) => (j.status === "emergency" || j.status === "priority") && !j.nextVisit && !assign[j.ref]?.crew && !plannedOn[j.ref]);
  if (!open.length) return null;
  const em = open.filter((j) => j.status === "emergency"), pr = open.filter((j) => j.status === "priority");
  const row = (list, color, title, sub) => list.length > 0 && (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "8px 12px", borderRadius: 4, background: color, color: "#fff", marginBottom: 6, boxShadow: `0 0 0 2px ${color}55, 0 4px 14px rgba(0,0,0,.4)` }}>
      <b className="st" style={{ fontSize: 14, letterSpacing: ".08em" }}>{title} · {list.length} not scheduled</b>
      <span style={{ fontSize: 12, opacity: 0.9 }}>{sub}</span>
      {list.map((j) => (
        <button key={j.ref} onClick={() => onPick(j.ref)} style={{ background: "rgba(0,0,0,.25)", color: "#fff", borderRadius: 3, padding: "4px 8px", fontSize: 12.5, border: "1px solid rgba(255,255,255,.35)" }}>
          {j.name} · {j.town} · {fmtH(j.treeHrs)}
        </button>
      ))}
    </div>
  );
  return (
    <div style={{ marginBottom: 6 }}>
      {row(em, "#C4122F", "🚨 EMERGENCY", "Highest priority — tap one to place it.")}
      {row(pr, "#A3168A", "⚑ PRIORITY", "Next in line after emergencies.")}
    </div>
  );
}

/* ═══ WEEK VIEW ═══════════════════════════════════════════════════════════════
   Crews down the side, Mon–Sat across. Each cell = that crew's day: a load bar
   (tree-work hours vs a normal day for the people working), the jobs in order
   (multi-day jobs show "2/3"), and warnings. Drag a job from the list on the
   right into any cell, or drag a job between cells to move it (all its days
   move together). Tap a day's header to open that day. */
function WeekGrid({ days, boards, week, jobBy, entryHrs, crewColor, selected, onSelect, onDropJob, onMoveJob, onRemove, onChangeDays, onOpenDay, checksFor, today }) {
  const [over, setOver] = useState(null);
  // crews: every crew on any day of the week, in the order of the first day that has them
  const crews = [];
  const seen = new Set();
  days.forEach((d) => (boards[d]?.crews || []).forEach((c) => { if (!seen.has(c.id)) { seen.add(c.id); crews.push(c); } }));
  const peopleOnDay = (d, c) => { const b = boards[d]; return b ? (c.people || []).filter((id) => b.core.people[id] && !b.core.people[id].del && !b.off.has(id)).length : 0; };
  const cellJobs = (d, crewId) => Object.entries(week[d]?.assign || {}).filter(([r, a]) => a?.crew === crewId && !r.startsWith("_"))
    .map(([ref, a]) => ({ ref, ...a })).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const dayTotals = (d) => { const all = Object.entries(week[d]?.assign || {}).filter(([r, a]) => a?.crew && !r.startsWith("_")).map(([ref, a]) => ({ ref, ...a })); return { n: all.length, h: all.reduce((t, x) => t + entryHrs(x), 0) }; };
  const drop = (e, d, crewId) => {
    e.preventDefault(); setOver(null);
    const mv = e.dataTransfer.getData("text/x-wk");
    if (mv) { const [ref, from] = mv.split("|"); onMoveJob(from, ref, d, crewId); return; }
    const ref = e.dataTransfer.getData("text/x-job");
    if (ref) onDropJob(d, ref, crewId);
  };
  if (!crews.length) return <div className="hint">Loading the week's crews…</div>;
  const col = `150px repeat(${days.length}, minmax(150px, 1fr))`;
  return (
    <div className="card" style={{ overflow: "auto" }}>
      <div style={{ display: "grid", gridTemplateColumns: col, minWidth: 150 + days.length * 150 }}>
        <div style={{ padding: 8, borderBottom: `1px solid ${C.edge}` }} className="hint">Crew</div>
        {days.map((d) => {
          const dt = new Date(d + "T12:00:00"), t = dayTotals(d);
          return (
            <button key={d} onClick={() => onOpenDay(d)} title="Open this day"
                    style={{ padding: "6px 8px", textAlign: "left", borderBottom: `1px solid ${C.edge}`, borderLeft: `1px solid ${C.edgeSoft}`, background: d === today ? "#252e35" : "transparent" }}>
              <b className="st" style={{ fontSize: 12.5 }}>{DN[dt.getDay()]} {dt.getDate()}</b>
              <div className="hint" style={{ padding: 0 }}>{t.n} job{t.n === 1 ? "" : "s"} · {fmtH(t.h, 0)}</div>
              {(() => { const shown = new Set((boards[d]?.crews || []).map((c) => c.id)); const lost = Object.entries(week[d]?.assign || {}).filter(([r, x]) => x?.crew && !r.startsWith("_") && boards[d] && !shown.has(x.crew)).length;
                return lost ? <div style={{ fontSize: 11, color: C.amber }} title="Jobs on a crew with nobody on it this day — open the day to see them">⚠ {lost} on a crew with no people</div> : null; })()}
            </button>
          );
        })}
        {crews.map((c) => (
          <Fragment key={c.id}>
            <div style={{ padding: 8, borderBottom: `1px solid ${C.edgeSoft}`, borderLeft: `4px solid ${crewColor(c.id)}` }}>
              <b className="st" style={{ fontSize: 12.5 }}>{c.name}</b>
              <div className="hint" style={{ padding: 0 }}>{c.ops || "GTC"}</div>
            </div>
            {days.map((d) => {
              const onBoard = (boards[d]?.crews || []).some((x) => x.id === c.id);
              const list = cellJobs(d, c.id);
              const ppl = peopleOnDay(d, c), target = dayOsh(ppl);
              const load = list.reduce((t, x) => t + entryHrs(x), 0);
              const pct = target ? load / target : 0;
              const barCol = !list.length ? C.edge : pct < 0.8 ? C.amber : pct <= 1.1 ? C.green : C.red;
              const key = `${d}|${c.id}`;
              return (
                <div key={key} onDragOver={(e) => { if (onBoard) { e.preventDefault(); if (over !== key) setOver(key); } }} onDragLeave={() => setOver((o) => (o === key ? null : o))}
                     onDrop={(e) => onBoard && drop(e, d, c.id)}
                     style={{ padding: 6, borderBottom: `1px solid ${C.edgeSoft}`, borderLeft: `1px solid ${C.edgeSoft}`, minHeight: 74, minWidth: 0, overflow: "hidden",
                              background: !onBoard ? "repeating-linear-gradient(135deg, #1a1f23 0 6px, #171b1f 6px 12px)" : over === key ? "#2b353d" : d === today ? "#1f262c" : "transparent",
                              outline: over === key ? `2px solid ${crewColor(c.id)}` : "none", outlineOffset: -2 }}>
                  {!onBoard ? <div className="hint" style={{ padding: 0 }}>not on the board</div> : (
                    <>
                      <div title={`${fmtH(load)} of a normal ${fmtH(target, 2)} day for ${ppl} people`} style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                        <div style={{ flex: 1, height: 6, borderRadius: 3, background: "#2a333a", overflow: "hidden" }}>
                          <div style={{ width: `${Math.min(100, pct * 100)}%`, height: "100%", background: barCol }} />
                        </div>
                        <span className="mono" style={{ fontSize: 10.5, color: barCol === C.edge ? C.inkFaint : barCol }}>{fmtH(load, 0)}/{fmtH(target, 0)}</span>
                      </div>
                      <div style={{ display: "grid", gap: 3 }}>
                        {list.map((x) => {
                          const j = jobBy[x.ref], r = checksFor(d, c, x);
                          const urgent = j?.status === "emergency" ? "#FF1744" : j?.status === "priority" ? "#FF4FD8" : null;
                          return (
                            <div key={x.ref} draggable onDragStart={(e) => { e.dataTransfer.setData("text/x-wk", `${x.ref}|${d}`); e.dataTransfer.effectAllowed = "move"; }}
                                 onClick={() => onSelect(x.ref)} title={`${j?.name || x.label} — ${j?.town || x.town}`}
                                 style={{ display: "flex", gap: 4, alignItems: "center", padding: "3px 5px", borderRadius: 3, cursor: "grab", fontSize: 11.5, minWidth: 0,
                                          background: selected === x.ref ? C.tileHi : C.tile, borderLeft: `3px solid ${urgent || (j ? jobColor(j) : C.edge)}`,
                                          boxShadow: r?.problems ? "inset 0 0 0 1px #D93B2B" : "none" }}>
                              <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                {x.parts > 1 && <b style={{ color: "#9cc4e4", marginRight: 3 }}>{x.part}/{x.parts}</b>}{j ? j.name : x.label}
                                <span className="hint" style={{ padding: 0 }}> {j?.town || x.town}</span>
                              </span>
                              {r?.problems > 0 && <span title="Doesn't suit this crew — open the day" style={{ color: "#ff9a8f" }}>⚠</span>}
                              <span className="mono" style={{ fontSize: 10.5, color: C.inkDim }}>{fmtH(entryHrs(x), 1).replace(/ .*/, "")}</span>
                              {selected === x.ref && onChangeDays && <>
                                <button className="btn" style={{ padding: "0 4px", fontSize: 10 }} title="Went long: add the crew's next work day" onClick={(e) => { e.stopPropagation(); onChangeDays(d, x.ref, 1); }}>+1d</button>
                                {x.parts > 1 && <button className="btn" style={{ padding: "0 4px", fontSize: 10 }} title="Finished short: drop the last day" onClick={(e) => { e.stopPropagation(); onChangeDays(d, x.ref, -1); }}>−1d</button>}
                              </>}
                              <button className="btn" style={{ padding: "0 4px", fontSize: 10 }} title={x.parts > 1 && x.part > 1 ? "Finished — take it off from this day on (earlier days stay)" : "Take off the schedule"} onClick={(e) => { e.stopPropagation(); onRemove(d, x.ref); }}>✕</button>
                            </div>
                          );
                        })}
                        {!list.length && <div className="hint" style={{ padding: 0 }}>{ppl ? "drop jobs here" : "nobody working"}</div>}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </Fragment>
        ))}
      </div>
      <div className="hint" style={{ padding: "6px 10px" }}>Bar = tree work vs a normal day ({fmtH(dayOsh(1), 2)} per person working): amber light · green about right · red heavy. Drag jobs from the list into a day, or between days. Jobs bigger than a day carry on to the crew's next weekdays (shown 1/2, 2/2).</div>
    </div>
  );
}

export default function Schedule({ me }) {
  useHoursUnit();
  const [iso, setIso] = useState(() => sharedDay(isoOf(new Date())));
  useEffect(() => { setSharedDay(iso); }, [iso]);
  const { data, jobs, allJobs, pause, resume, remove: deleteJob } = useBacklog();
  const [rowAct, setRowAct] = useState(null);        // { ref, kind: "del" } on a backlog row
  const [purgJob, setPurgJob] = useState(null);      // the Purgatory pop-up
  const [seasonsOn, setSeasonsOn] = useState(() => { try { return JSON.parse(localStorage.getItem("mts-sched-seasons") || "{}"); } catch { return {}; } });
  useEffect(() => { try { localStorage.setItem("mts-sched-seasons", JSON.stringify(seasonsOn)); } catch {} }, [seasonsOn]);
  const [filt, setFiltS] = useState(() => { try { return cleanFilter(JSON.parse(localStorage.getItem("mts-sched-filter") || "{}")); } catch { return emptyFilter(); } });
  const setFilt = (f) => { setFiltS(f); try { localStorage.setItem("mts-sched-filter", JSON.stringify(f)); } catch {} };
  const [trayOpen, setTrayOpen] = useState(true);
  const [pending, setPending] = useState(() => new Set());
  const jnotes = useJobNotes();
  const [undos, setUndos] = useState([]);
  const [undoBusy, setUndoBusy] = useState(false);
  const undoGroup = useRef(null);
  const [fitCrew, setFitCrew] = useState(null);      // crew id: list only jobs that crew can do
  const [rulesOpen, setRulesOpen] = useState(false);
  // PHONES (owner, Dec 1): Find work becomes the map-first same-day screen (FindWorkPhone; replaced Quick pick)
  const [phone, setPhone] = useState(() => { try { return window.matchMedia("(max-width: 700px)").matches; } catch { return false; } });
  useEffect(() => {
    let mq; try { mq = window.matchMedia("(max-width: 700px)"); } catch { return; }
    const f = () => setPhone(mq.matches); mq.addEventListener?.("change", f);
    return () => mq.removeEventListener?.("change", f);
  }, []);
  const { version: rulesV } = useTagRules();          // re-check jobs vs crews when the rules change
  const [pausing, setPausing] = useState(false);
  const [board, setBoard] = useState(null);          // { core, crews, from }
  const [weekends, setWeekends] = useWeekends();
  const [mode, setMode] = useState(() => { try { return localStorage.getItem("mts-sched-mode2") || "find"; } catch { return "week"; } });
  const [mapOpen, setMapOpenS] = useState(() => { try { return localStorage.getItem("mts-sched-map") !== "0"; } catch { return true; } });
  const setMapOpen = (v) => { setMapOpenS(v); try { localStorage.setItem("mts-sched-map", v ? "1" : "0"); } catch {} };
  const [dropOver, setDropOver] = useState(null);
  useEffect(() => { try { localStorage.setItem("mts-sched-mode2", mode); } catch {} }, [mode]);
  const [boards, setBoards] = useState({});          // iso -> crews for that day (week view)
  const [assign, setAssign] = useState({});          // this day: ref -> { crew, order, label, hrs, at, by }
  const [week, setWeek] = useState({});              // iso -> assign (planned on other days)
  const [selected, setSelected] = useState(null);
  // list switches (owner, Nov 25: check boxes by the seasons instead of the "Hiding scheduled / Purgatory" button)
  const [showSched, setShowSchedS] = useState(() => { try { return localStorage.getItem("mts-sched-show-sched") === "1"; } catch { return false; } });
  const [showPurg, setShowPurgS] = useState(() => { try { return localStorage.getItem("mts-sched-show-purg") === "1"; } catch { return false; } });
  const setShowSched = (v) => { setShowSchedS(v); try { localStorage.setItem("mts-sched-show-sched", v ? "1" : "0"); } catch {} };
  const setShowPurg = (v) => { setShowPurgS(v); try { localStorage.setItem("mts-sched-show-purg", v ? "1" : "0"); } catch {} };
  const [sort, setSort] = useState(() => { try { return localStorage.getItem("mts-sched-sort") || "old"; } catch { return "old"; } });
  useEffect(() => { try { localStorage.setItem("mts-sched-sort", sort); } catch {} }, [sort]);
  const [saving, setSaving] = useState(0);
  const [err, setErr] = useState("");
  const shop = useShop();
  const gen = useRef(0);

  const { points, state: geoState } = useJobPoints(jobs);
  const jobBy = useMemo(() => Object.fromEntries(jobs.map((j) => [j.ref, j])), [jobs]);
  /** The hours an entry puts on its day: a multi-day part's share, else the job's tree work. */
  const entryHrs = useCallback((x) => (x.parts ? (x.hrs || 0) : jobBy[x.ref] ? jobBy[x.ref].treeHrs : (x.hrs ?? 0)), [jobBy]);

  // load the day: crews from the Shop Board + this week's schedules
  useEffect(() => {
    const g = ++gen.current;
    setBoard(null); setSelected(null); setFitCrew(null);
    (async () => {
      const [b, wk] = await Promise.all([crewsForDay(iso), shopSchedRange(isoOf(weekStartOf(new Date(iso + "T12:00:00"))), 7)]);
      if (g !== gen.current) return;
      setBoard(b); setWeek(wk); setAssign(wk[iso]?.assign || {});
    })();
  }, [iso]);

  // week view: the crews for every day of the week (each day can differ on the Shop Board)
  const weekStartIso = isoOf(weekStartOf(new Date(iso + "T12:00:00")));
  const weekDays = useMemo(() => (weekends ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]).map((i) => isoOf(addDays(new Date(weekStartIso + "T12:00:00"), i))), [weekStartIso, weekends]);
  useEffect(() => {
    if (mode === "day") return;                                    // week board + Find work's week strip
    let dead = false;
    Promise.all(weekDays.map((d) => crewsForDay(d).then((b) => [d, b]))).then((list) => { if (!dead) setBoards(Object.fromEntries(list)); });
    const t = setInterval(async () => { if (document.hidden || savingRef.current) return; const wk = await shopSchedRange(weekStartIso, 7); if (!dead && !savingRef.current) setWeek(wk); }, 10000);
    return () => { dead = true; clearInterval(t); };
  }, [mode, weekStartIso, weekends]); // eslint-disable-line react-hooks/exhaustive-deps

  // pick up other people's changes to this day
  const savingRef = useRef(0); savingRef.current = saving;
  useEffect(() => {
    const t = setInterval(async () => {
      if (document.hidden || savingRef.current) return;
      const g = gen.current;
      const r = await shopGet(`sched.${iso}`);
      if (g === gen.current && r?.assign && !savingRef.current) setAssign(r.assign);
    }, 8000);
    return () => clearInterval(t);
  }, [iso]);

  // Does each scheduled job suit its crew? (equipment, crew size, things to call about)
  const checks = useMemo(() => {
    const out = {};
    if (!board) return out;
    Object.entries(byCrewRaw(assign)).forEach(([crewId, list]) => {
      const c = board.crews.find((x) => x.id === crewId); if (!c) return;
      const on = (c.people || []).filter((id) => board.core.people[id] && !board.core.people[id].del && !board.off.has(id)).length;
      list.forEach((x) => { out[x.ref] = withDates(checkJob(jobBy[x.ref]?.tags || x.tags, c, board.core.assets, on), jnotes[x.ref], iso); });
    });
    return out;
  }, [board, assign, jobBy, jnotes, iso, rulesV]); // eslint-disable-line react-hooks/exhaustive-deps
  // Older entries saved before tags were stored: add them once, so the Shop Board can check them too.
  useEffect(() => {
    if (!board || !jobs.length) return;
    const fix = {};
    Object.entries(assign).forEach(([ref, a]) => { if (a?.crew && !ref.startsWith("_") && !a.tags && jobBy[ref]) fix[ref] = { ...a, tags: jobBy[ref].tags || [] }; });
    if (Object.keys(fix).length) save(fix);
  }, [board, assign, jobs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const peopleOn = useCallback((c) => (c.people || []).filter((id) => board?.core.people[id] && !board.core.people[id].del && !board.off.has(id)).length, [board]);
  const crewIdx = useMemo(() => Object.fromEntries((board?.crews || []).map((c, i) => [c.id, i])), [board]);
  const crewColor = useCallback((id) => CREW_COLORS[(crewIdx[id] ?? 0) % CREW_COLORS.length], [crewIdx]);
  const byCrew = useMemo(() => {
    const out = {};
    Object.entries(assign).forEach(([ref, a]) => { if (a?.crew && !ref.startsWith("_")) (out[a.crew] = out[a.crew] || []).push({ ref, ...a }); });
    Object.values(out).forEach((l) => l.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)));
    return out;
  }, [assign]);
  const plannedOn = useMemo(() => {
    const out = {};
    Object.entries(week).forEach(([d, s]) => { if (d !== iso || mode === "week") Object.entries(s.assign || {}).forEach(([ref, a]) => { if (a?.crew && !ref.startsWith("_")) out[ref] = out[ref] && out[ref] < d ? out[ref] : d; }); });
    return out;
  }, [week, iso, mode]);
  const checksFor = useCallback((d, c, x) => {
    const b = boards[d]; if (!b) return null;
    const on = (c.people || []).filter((id) => b.core.people[id] && !b.core.people[id].del && !b.off.has(id)).length;
    return withDates(checkJob(jobBy[x.ref]?.tags || x.tags, c, b.core.assets, on), jnotes[x.ref], d);
  }, [boards, jobBy, jnotes, rulesV]); // eslint-disable-line react-hooks/exhaustive-deps

  const isoRef = useRef(iso); isoRef.current = iso;
  const assignRef = useRef(assign); assignRef.current = assign;
  const weekRef = useRef(week); weekRef.current = week;
  /* UNDO (owner, Nov 25): every change made here (add, take off, move, +/− day, reorder, best order)
     remembers what each day's entry was before; Undo writes those back (newest change first). */
  const undoable = (labelOf, fn) => async (...args) => {
    if (undoGroup.current) return fn(...args);                 // already inside an action (e.g. move → add)
    const g = { label: labelOf(...args), items: [] };
    undoGroup.current = g;
    try { return await fn(...args); }
    finally { undoGroup.current = null; if (g.items.length) setUndos((u) => [...u.slice(-24), g]); }
  };
  const nameOf = (ref) => jobBy[ref]?.name || ref;
  const undo = async () => {
    const g = undos[undos.length - 1]; if (!g || undoBusy) return;
    setUndoBusy(true);
    setUndos((u) => u.slice(0, -1));
    for (const it of [...g.items].reverse()) {
      const { at, by, ...prev } = it.prev || {};                 // eslint-disable-line no-unused-vars
      await saveDay(it.iso, { [it.ref]: it.prev ? prev : { crew: null, days: null, parts: null, part: null } });
    }
    setUndoBusy(false);
  };
  const undoFn = useRef(undo); undoFn.current = undo;
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) { e.preventDefault(); undoFn.current(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  /** Save job entries on any day (the day shown, or another day of the week). */
  const saveDay = async (dayIso, entries) => {
    const g = undoGroup.current;
    if (g) {
      for (const ref of Object.keys(entries)) {
        if (g.items.some((x) => x.iso === dayIso && x.ref === ref)) continue;     // keep the value from BEFORE the action
        const known = dayIso === isoRef.current ? assignRef.current : weekRef.current[dayIso]?.assign;
        let prev = known ? known[ref] : undefined;
        if (!known) { try { prev = (await shopGet(`sched.${dayIso}`))?.assign?.[ref]; } catch {} }
        g.items.push({ iso: dayIso, ref, prev: prev || null });
      }
    }
    const at = stampNow(), by = me?.name || me?.email || "?";
    const patch = {};
    Object.entries(entries).forEach(([ref, v]) => { patch[ref] = { ...v, at, by }; });
    if (dayIso === isoRef.current) setAssign((cur) => ({ ...cur, ...patch }));
    setWeek((w) => ({ ...w, [dayIso]: { ...(w[dayIso] || {}), assign: { ...((w[dayIso] || {}).assign || {}), ...patch } } }));
    setSaving((n) => n + 1);
    const merged = await shopPatch(`sched.${dayIso}`, { assign: patch });
    setSaving((n) => n - 1);
    if (!merged) setErr("Couldn't save the last change — check your connection. It will show again once saved.");
    else { setErr(""); setWeek((w) => ({ ...w, [dayIso]: merged })); }
  };
  const save = (entries) => saveDay(iso, entries);
  const label = (j) => ({ label: `${j.name} #${j.ref}`, town: j.town, hrs: j.treeHrs ?? j.hrs ?? 0, tags: j.tags || [] });
  // every crew runs out of the one shop (owner, Nov 24)
  const yardOf = useCallback(() => shop, [shop]);
  const autoOrder = undoable((crewId) => `Best order`, (crewId) => {
    const items = byCrew[crewId] || [];
    const yard = yardOf(crewId);
    if (!yard) { setErr(`Still finding the shop (${SHOP_ADDR}) on the map — try again in a moment.`); return; }
    const placed = items.filter((x) => points[x.ref]), unplaced = items.filter((x) => !points[x.ref]);
    const ord = bestOrder(yard, placed.map((x) => ({ p: points[x.ref] })));
    const finalList = [...ord.map((i) => placed[i]), ...unplaced];
    const entries = {};
    finalList.forEach((x, i) => { if ((x.order ?? -1) !== i) entries[x.ref] = { ...assign[x.ref], order: i }; });
    if (Object.keys(entries).length) return save(entries);
  });
  /* Put a job on a crew on a day. A job bigger than what the crew has left that
     day is split: today's share, then the same crew on the next weekdays (Sat/Sun
     skipped), a full day each, until it's done — "Day 1 of 3", "Day 2 of 3"…
     Each day counts only its own share. All its days are stored on each part,
     so taking it off (or moving it) takes every day with it. */
  const addToDay = undoable((d, ref) => `Add ${nameOf(ref)}`, async (dayIso, ref, crew, dayBoard, dayAssign) => {
    const j = jobBy[ref]; if (!j) return;
    setPending((p) => new Set(p).add(ref));                    // off the job list right away
    try { await addToDayNow(dayIso, ref, crew, dayBoard, dayAssign, j); }
    finally { setPending((p) => { const n = new Set(p); n.delete(ref); return n; }); }
  });
  const addToDayNow = async (dayIso, ref, crew, dayBoard, dayAssign, j) => {
    const b = dayBoard || boards[dayIso] || board;
    const c = (b?.crews || []).find((x) => x.id === crew);
    const ppl = c ? (c.people || []).filter((id) => b.core.people[id] && !b.core.people[id].del && !b.off.has(id)).length : 2;
    const cap = Math.max(dayOsh(ppl || 1), 1);
    const A = dayAssign || (dayIso === iso ? assign : week[dayIso]?.assign) || {};
    const list = Object.entries(A).filter(([r, a]) => a?.crew === crew && r !== ref && !r.startsWith("_")).map(([r, a]) => ({ ref: r, ...a }));
    const used = list.reduce((t, x) => t + entryHrs(x), 0);
    const total = j.treeHrs ?? j.hrs ?? 0;
    const left = cap - used;
    const parts = [], days = [];
    const first = total <= Math.max(left, 0) + 0.25 ? total : left >= 1 ? left : Math.min(total, cap);
    parts.push(first); days.push(dayIso);
    let rest = total - first, d = dayIso, guard = 0;
    // following weekdays: only what the crew still has free that day (other jobs already
    // there count), so 24 free then 16 free rolls the rest into a third day
    while (rest > 0.25 && guard++ < 40) {
      d = nextWorkday(d);
      let A2 = week[d]?.assign;
      if (!A2) { try { A2 = (await shopGet(`sched.${d}`))?.assign || {}; } catch { A2 = {}; } }
      const b2 = boards[d];
      const c2 = b2 ? (b2.crews || []).find((x) => x.id === crew) : c;
      if (b2 && !c2) continue;                                       // crew not on the board that day
      const ppl2 = b2 && c2 ? (c2.people || []).filter((id) => b2.core.people[id] && !b2.core.people[id].del && !b2.off.has(id)).length : ppl;
      const cap2 = dayOsh(ppl2 || 0);
      const used2 = Object.entries(A2).filter(([r, a]) => a?.crew === crew && r !== ref && !r.startsWith("_")).reduce((t, [r, a]) => t + entryHrs({ ref: r, ...a }), 0);
      const free = cap2 - used2;
      if (free < 1) continue;                                        // full that day: try the next one
      const p = Math.min(rest, free);
      parts.push(p); days.push(d); rest -= p;
    }
    if (rest > 0.25) { parts[parts.length - 1] += rest; }
    const base = { crew, ...label(j), total };
    const multi = parts.length > 1 ? { parts: parts.length, days } : { parts: null, days: null };
    for (let k = 0; k < parts.length; k++) {
      const order = k === 0 ? (list.length ? Math.max(...list.map((x) => x.order ?? 0)) + 1 : 0) : -1;   // later days: first thing in the morning
      await saveDay(days[k], { [ref]: { ...base, ...multi, part: parts.length > 1 ? k + 1 : null, hrs: parts[k], order } });
    }
    setSelected(null);
  };
  const addTo = (ref, crew) => addToDay(iso, ref, crew);
  /** Take a job off (every day of it, if it spans several). */
  /* ✕ = off the schedule FROM THIS DAY ON (owner, Nov 25): on day 2 of a 3-day job it finished on day 1 —
     day 1 stays, days 2 and 3 go. On the first day (or a one-day job) it comes off completely. */
  const OFF = { crew: null, days: null, parts: null, part: null };
  const removeFrom = undoable((d, ref) => `Take off ${nameOf(ref)}`, async (dayIso, ref, given) => {
    const e = given || (dayIso === iso ? assign : week[dayIso]?.assign || {})[ref] || {};
    const days = (e.days && e.days.length ? [...e.days] : [dayIso]).sort();
    const keep = days.filter((d) => d < dayIso), drop = days.filter((d) => d >= dayIso);
    await Promise.all(drop.map((d) => saveDay(d, { [ref]: OFF })));
    if (!keep.length) return;
    const olds = await Promise.all(keep.map(async (d) => (d === iso ? assign[ref] : week[d]?.assign?.[ref]) || (await shopGet(`sched.${d}`))?.assign?.[ref] || e));
    const n = keep.length, total = olds.reduce((t, x) => t + (x.parts ? (x.hrs || 0) : (x.hrs ?? 0)), 0);
    for (let k = 0; k < n; k++) {
      const { at, by, ...o } = olds[k];                          // eslint-disable-line no-unused-vars
      await saveDay(keep[k], { [ref]: { ...o, total, parts: n > 1 ? n : null, days: n > 1 ? keep : null, part: n > 1 ? k + 1 : null } });
    }
  });
  const remove = (ref) => removeFrom(iso, ref);
  /** Move a job (all its days) to another crew / day: it's re-planned from there. */
  const moveTo = undoable((f, ref) => `Move ${nameOf(ref)}`, async (fromIso, ref, toIso, crew, given) => {
    const e = given || (fromIso === iso ? assign : week[fromIso]?.assign || {})[ref] || {};
    if (fromIso === toIso && e.crew === crew) return;
    const gone = new Set(e.days && e.days.length ? e.days : [fromIso]);
    await Promise.all([...gone].map((d) => saveDay(d, { [ref]: { crew: null, days: null, parts: null, part: null } })));
    const A = { ...((toIso === iso ? assign : week[toIso]?.assign) || {}) }; delete A[ref];
    await addToDay(toIso, ref, crew, null, A);
  });
  /* WENT LONG / FINISHED SHORT (owner, Nov 25; week board edge drag, Nov 30): set how many days a job
     runs. Longer = the crew's next work days, each with the same share as its last day (the total grows);
     shorter = its last days come off. The other days keep their hours. */
  const setLength = undoable((f, ref, n) => `${nameOf(ref)} → ${n} day${n === 1 ? "" : "s"}`, async (fromIso, ref, newLen) => {
    const e = (fromIso === iso ? assign : week[fromIso]?.assign || {})[ref] || (await shopGet(`sched.${fromIso}`))?.assign?.[ref];
    if (!e?.crew) return;
    const days = (e.days && e.days.length ? [...e.days] : [fromIso]).sort();
    const n = Math.max(1, Math.min(30, Math.round(newLen)));
    if (n === days.length) return;
    const getE = async (d) => (d === iso ? assign[ref] : week[d]?.assign?.[ref]) || (await shopGet(`sched.${d}`))?.assign?.[ref] || e;
    const olds = await Promise.all(days.map(getE));
    const shares = olds.map((x) => (x.parts ? (x.hrs || 0) : (x.hrs ?? e.total ?? 0)));
    const newDays = days.slice(0, n), newShares = shares.slice(0, n), gone = days.slice(n);
    while (newDays.length < n) { newDays.push(nextWorkday(newDays[newDays.length - 1])); newShares.push(shares[shares.length - 1]); }
    const total = newShares.reduce((t, h) => t + h, 0);
    const base = { crew: e.crew, label: e.label, town: e.town, tags: e.tags, total };
    for (let k = 0; k < n; k++) {
      const order = k < olds.length ? (olds[k].order ?? 0) : -1;     // a new last day: first thing in the morning
      await saveDay(newDays[k], { [ref]: { ...base, hrs: newShares[k], order, parts: n > 1 ? n : null, days: n > 1 ? newDays : null, part: n > 1 ? k + 1 : null } });
    }
    for (const d of gone) await saveDay(d, { [ref]: { crew: null, days: null, parts: null, part: null } });
  });
  const changeDays = (fromIso, ref, delta) => {
    const e = (fromIso === iso ? assign : week[fromIso]?.assign || {})[ref];
    if (!e?.crew) return;
    return setLength(e.days?.[0] || fromIso, ref, (e.days?.length || 1) + delta);
  };
  const move = undoable(() => "Reorder", (crew, idx, dir) => {
    const list = byCrew[crew] || []; const k = idx + dir;
    if (k < 0 || k >= list.length) return;
    const ord = list.map((x, i) => i); [ord[idx], ord[k]] = [ord[k], ord[idx]];
    const entries = {};
    list.forEach((x, i) => { const o = ord.indexOf(i); if ((x.order ?? i) !== o) entries[x.ref] = { ...assign[x.ref], order: o }; });
    return save(entries);
  });

  // backlog list
  const nearCrew = sort.startsWith("near:") ? sort.slice(5) : null;
  const distTo = useMemo(() => {
    if (!nearCrew) return {};
    const stops = (byCrew[nearCrew] || []).map((x) => points[x.ref]).filter(Boolean);
    if (!stops.length) return {};
    const out = {};
    jobs.forEach((j) => { const p = points[j.ref]; if (p) out[j.ref] = Math.min(...stops.map((s) => km(p, s))); });
    return out;
  }, [nearCrew, byCrew, points, jobs]);
  const fitC = fitCrew && board?.crews.find((c) => c.id === fitCrew);
  const fitLeft = fitC ? Math.max(0, dayOsh(peopleOn(fitC)) - (byCrew[fitC.id] || []).reduce((t, x) => t + entryHrs(x), 0)) : 0;
  // the jobs that can go on the list at all (placed / scheduled / Purgatory / season / crew fit rules) …
  const candidates = useMemo(() => {
    const on = fitC ? peopleOn(fitC) : 0;
    // placed on a crew (this day, or planned on another day) = off the list at once (pending = on its way to the server)
    return jobs.filter((j) => !assign[j.ref]?.crew && !pending.has(j.ref))
      // EMERGENCY / PRIORITY always show (even scheduled in SingleOps / in Purgatory) until placed here (owner, Nov 25)
      .filter((j) => {
        if (plannedOn[j.ref] && !showSched) return false;                 // planned here on another day
        if (urgency(j) < 2) return true;
        // Purgatory: back in the list by itself once its check-back date comes (and the ⏰ banner says so)
        if ((j.status === "paused" || j.status === "hold") && !j.checkBack && !showPurg) return false;
        if ((j.status === "sched" || j.nextVisit) && !showSched) return false;
        return true;
      })
      .filter((j) => { const ks = seasonKeysOf(j.tags); return !ks.length || ks.some((k) => seasonsOn[k] !== false); })
      .filter((j) => !fitC || checkJob(j.tags, fitC, board.core.assets, on).problems === 0);
  }, [jobs, assign, pending, showSched, showPurg, plannedOn, fitC, peopleOn, board, seasonsOn, rulesV]); // eslint-disable-line react-hooks/exhaustive-deps
  // … then the filter chooses which of them show, and the sort orders them (Emergency, then Priority, always first)
  const list = useMemo(() => candidates.filter((j) => passFilter(j, filt))
    .sort((a, b) => urgency(a) - urgency(b) || (nearCrew ? (distTo[a.ref] ?? 1e9) - (distTo[b.ref] ?? 1e9)
      : sort === "zone" ? (parseFloat(a.zone) || 99) - (parseFloat(b.zone) || 99) || (b.days || 0) - (a.days || 0)
      : sort === "old" ? (b.days || 0) - (a.days || 0)
      : sort === "big" ? (b.treeHrs || 0) - (a.treeHrs || 0)
      : sort === "small" ? (a.treeHrs || 0) - (b.treeHrs || 0)
      : sort === "town" ? String(a.town || "").localeCompare(String(b.town || "")) || (b.days || 0) - (a.days || 0)
      : STATUS[a.status].rank - STATUS[b.status].rank || b.lateWeeks - a.lateWeeks)),
  [candidates, filt, sort, nearCrew, distTo]);
  const [limit, setLimit] = useState(80);
  useEffect(() => setLimit(80), [filt, showSched, showPurg, sort]);
  // Stable list for the map (a new array every render made it rebuild every
  // marker on each re-render, which could swallow a tap mid-rebuild).
  const mapJobs = useMemo(() => jobs.filter((j) => assign[j.ref]?.crew || list.includes(j)), [jobs, assign, list]);
  const onMapPick = useCallback((r) => { setPausing(false); setSelected((s) => (s === r ? null : r)); }, []);

  if (data === undefined) return <div className="wrap hint">Loading…</div>;
  if (!data) return <div className="wrap hint">Upload the backlog workbook on Schedule → Backlog first — the Schedule plans its jobs.</div>;

  const wkStart = weekStartOf(new Date(iso + "T12:00:00"));
  const sel = selected && jobBy[selected];
  const today = isoOf(new Date());
  const nextDays = [today];                                   // phone Find work: today + the next work days
  while (nextDays.length < 6) nextDays.push(nextWorkday(nextDays[nextDays.length - 1]));
  if (!nextDays.includes(iso)) { nextDays.push(iso); nextDays.sort(); }

  return (
    <div className="wrap" style={{ maxWidth: 2000, paddingBottom: 12 }}>
      {/* day / week picker */}
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        {/* FIND WORK · WEEK · DAY (owner, Dec 1): Find work = the jobs one crew can do, most urgent / nearest first */}
        <span className="seg" style={{ display: "inline-flex" }}>
          {[["find", "🔎 Find work", "Pick a crew and a day: the jobs it can do, most urgent first, then fill the day nearby"],
            ["week", "Week", "Crews × the whole week (drag jobs into any day)"], ["day", "Day", "One day: crews, map, route order, call list"]].map(([k, l, t], i) => (
            <button key={k} className="btn st" data-mode={k} data-primary={mode === k ? 1 : 0} title={t} onClick={() => { setFitCrew(null); setMode(k); }}
                    style={{ borderRadius: i === 0 ? "3px 0 0 3px" : i === 2 ? "0 3px 3px 0" : 0, marginLeft: i ? -1 : 0 }}>{l}</button>
          ))}
        </span>
        <button className="btn st" onClick={() => setIso(isoOf(addDays(new Date(iso + "T12:00:00"), -7)))}>‹</button>
        {mode === "week" && <b className="st" style={{ fontSize: 16, padding: "0 6px" }}>{new Date(weekDays[0] + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })} – {new Date(weekDays[weekDays.length - 1] + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })}</b>}
        {mode !== "week" && (weekends ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]).map((i) => {
          const d = addDays(wkStart, i), di = isoOf(d);
          const n = Object.entries((di === iso ? { assign } : week[di])?.assign || {}).filter(([k, a]) => a?.crew && !k.startsWith("_")).length;
          return (
            <button key={di} className="chip st" data-on={di === iso ? 1 : 0} onClick={() => setIso(di)}
                    title={!weekends && (d.getDay() === 0 || d.getDay() === 6) ? "Weekend — off (turn on with the Weekends switch)" : undefined}
                    style={{ borderColor: di === today ? "#6b7880" : undefined, opacity: !weekends && (d.getDay() === 0 || d.getDay() === 6) ? 0.4 : 1 }}>
              {DN[d.getDay()]} {d.getDate()}{n ? <b>{n}</b> : null}
            </button>
          );
        })}
        <button className="btn st" onClick={() => setIso(isoOf(addDays(new Date(iso + "T12:00:00"), 7)))}>›</button>
        <button className="btn st" onClick={() => setIso(today)}>Today</button>
        <SoCheck data={data} allJobs={allJobs} today={today}
                 crewName={(id) => ((board?.crews || []).find((c) => c.id === id) || Object.values(boards).flatMap((b) => [...(b?.crews || []), ...(b?.unstaffed || [])]).find((c) => c.id === id) || {}).name || "a crew"}
                 onTakeOff={(ref, from, e) => removeFrom(from, ref, e)}
                 onBackToList={(ref, first, e) => removeFrom(first, ref, e)}
                 onCarry={(ref, from, to, crew, e) => moveTo(from, ref, to, crew, e)} />
        <button className="btn st" data-danger={undos.length ? 1 : 0} disabled={!undos.length || undoBusy} onClick={undo}
                title={undos.length ? `Undo: ${undos[undos.length - 1].label} (Ctrl+Z)` : "Nothing to undo"}>
          ↶ Undo{undos.length ? ` · ${undos[undos.length - 1].label}` : ""}
        </button>
        <span className="spacer" />
        <button className="chip st" data-on={weekends ? 1 : 0} onClick={() => setWeekends(!weekends)} title="Weekends are off unless this is on">{weekends ? "Weekends: ON" : "Weekends: off"}</button>
        {mode === "day" && <button className="chip st" data-on={mapOpen ? 1 : 0} onClick={() => setMapOpen(!mapOpen)} title="Show or hide the map">{mapOpen ? "Map: on" : "Map: off"}</button>}
        <button className="btn st" onClick={() => setRulesOpen((o) => !o)}>Tag → equipment</button>
        <span className="hint">{saving ? "Saving…" : mode === "week" ? "" : board ? (board.from === iso ? "Crews from this day's Shop Board." : board.from === "standing" ? "Crews from the standing Shop Board setup." : `Crews from the Shop Board (same as ${board.from}).`) : ""}</span>
      </div>
      {err && <div className="err" style={{ marginBottom: 8 }}>{err}</div>}
      <SoLeftovers me={me} onDone={() => location.reload()} />
      {purgJob && <PurgatoryModal j={jobBy[purgJob.ref] || purgJob} onPause={pause} onResume={resume} onClose={() => setPurgJob(null)} />}
      {rulesOpen && <TagRulesSheet assets={board?.core.assets || Object.values(boards)[0]?.core.assets} jobs={jobs} onClose={() => setRulesOpen(false)} />}

      {/* ═══ WORKBENCH (owner, Nov 25): the jobs on the left and the crews on the right, side by side,
          each scrolling on its own inside the screen — the page itself doesn't grow, so the list and every
          crew stay reachable while dragging. The crew chips across the top of the right side are always
          there as drop targets (and tap targets for a picked job). ═══ */}
      {mode === "find" && phone ? (
        <FindWorkPhone iso={iso} setIso={setIso} today={today} nextDays={nextDays} board={board} assign={assign} byCrew={byCrew}
                       candidates={candidates} filt={filt} setFilt={setFilt} jobBy={jobBy} points={points} jnotes={jnotes} entryHrs={entryHrs} crewColor={crewColor}
                       peopleOn={peopleOn} addToDay={addToDay} removeFrom={removeFrom} undo={undo} undoLabel={undos.length ? undos[undos.length - 1].label : null}
                       shop={shop} onFullSchedule={() => setMode("week")} />
      ) : mode === "find" ? (
        <FindWork iso={iso} weekDays={weekDays} setIso={setIso} today={today} board={board} boards={boards} week={week} assign={assign} byCrew={byCrew}
                  candidates={candidates} filt={filt} setFilt={setFilt} jobBy={jobBy} points={points} jnotes={jnotes} entryHrs={entryHrs} crewColor={crewColor}
                  peopleOn={peopleOn} checks={checks} addToDay={addToDay} removeFrom={removeFrom} shop={shop} MapView={ScheduleMap} JobChecks={JobChecks} />
      ) : (
      <div className={`sched-bench${mode === "week" ? " wk" : ""}${trayOpen ? "" : " notray"}`}>
        {/* ── LEFT: jobs to place ── */}
        <div className="bench-col card">
          <div className="bench-head" style={{ display: "grid", gap: 6 }}>
            {fitC && (
              <div style={{ padding: "6px 8px", borderRadius: 3, border: `1px solid ${crewColor(fitC.id)}`, display: "grid", gap: 5 }}>
                <div style={{ fontSize: 12.5 }}>Showing jobs <b style={{ color: crewColor(fitC.id) }}>{fitC.name}</b> can do (its machines, {peopleOn(fitC)} people). It has <b>{fmtH(fitLeft)}</b> left to fill today.</div>
                <TagRow tags={crewTags(fitC, board.core.assets, peopleOn(fitC))} />
                <div><button className="chip st" onClick={() => setFitCrew(null)}>Show every job</button></div>
              </div>
            )}
            <JobFilter jobs={candidates} value={filt} onChange={setFilt} sort={sort} onSort={setSort} shown={list.length}
                       sortOptions={[["old", "Oldest first"], ["late", "Most past promise"], ["big", "Biggest first"], ["small", "Smallest first"], ["town", "By town"], ["zone", "By zone"],
                                     ...(board?.crews || []).filter((c) => (byCrew[c.id] || []).length).map((c) => [`near:${c.id}`, `Nearest to ${c.name}`])]} />
          </div>
          <div className="bench-scroll" style={{ display: "grid", gap: 4, alignContent: "start" }}>
            <CheckBackBanner jobs={jobs} onResume={resume} onEdit={(j) => setPurgJob(j)} />
            <UrgentBanner jobs={jobs} assign={assign} plannedOn={plannedOn} onPick={(r) => setSelected(r)} />
            {list.slice(0, limit).map((j) => (
              <div key={j.ref}>
              <div draggable onDragStart={(e) => { e.dataTransfer.setData("text/x-job", j.ref); e.dataTransfer.effectAllowed = "move"; }}
                   onClick={() => setSelected((s) => (s === j.ref ? null : j.ref))}
                   style={{ display: "flex", gap: 8, padding: "6px 8px", borderRadius: 3, cursor: "grab", background: selected === j.ref ? C.tileHi : C.tile, borderLeft: `7px solid ${jobColor(j)}`,
                            boxShadow: j.status === "emergency" ? "inset 0 0 0 2px #FF1744" : j.status === "priority" ? "inset 0 0 0 1px #FF4FD8" : "none" }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {j.status === "emergency" && <b style={{ color: "#fff", background: "#C4122F", borderRadius: 2, padding: "0 5px", marginRight: 5, fontSize: 10.5 }}>EMERGENCY</b>}
                    {j.status === "priority" && <b style={{ color: "#fff", background: "#A3168A", borderRadius: 2, padding: "0 5px", marginRight: 5, fontSize: 10.5 }}>PRIORITY</b>}
                    {j.checkBack && <b title={`Check-back date ${j.paused?.until} reached — back in the list`} style={{ color: "#0b0e11", background: "#FFD54F", borderRadius: 2, padding: "0 5px", marginRight: 5, fontSize: 10.5 }}>⏰ BACK FROM PURGATORY</b>}
                    <b>{j.name}{j.paused ? ":" : ""}</b> {j.paused && <span style={{ color: "#d7c4ff" }}>{j.paused.reason}</span>} <span className="hint">#{j.ref}</span></div>
                  <div className="hint" style={{ fontSize: 11 }}>
                    <b className="mono" style={{ color: jobColor(j), fontWeight: 700 }} title="Days since it was sold">{Math.round(j.days || 0)}d</b> · {j.town}{j.zone ? ` · Z${j.zone}` : ""} · {j.crew || "?"} · {j.status === "over" ? (j.seasonal ? j.dueText : `${Math.round(j.lateWeeks)} wk late`) : j.seasonal ? j.dueText : STATUS[j.status].label}
                    {plannedOn[j.ref] ? ` · planned ${plannedOn[j.ref]}` : ""}{distTo[j.ref] != null ? ` · ${miles(distTo[j.ref])}` : ""}
                  </div>
                  <TagStrip tags={j.tags} />
                  {(noteBadges(jnotes[j.ref]).length > 0 || jnotes[j.ref]?.entries?.length > 0 || jnotes[j.ref]?.notify) && (
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 3 }}>
                      {noteBadges(jnotes[j.ref]).map((b) => <span key={b} style={{ fontSize: 10.5, padding: "0 6px", borderRadius: 2, background: "rgba(229,161,0,.16)", color: "#f0c050" }}>📅 {b}</span>)}
                      {jnotes[j.ref]?.notify && <span title={jnotes[j.ref].notify} style={{ fontSize: 10.5, padding: "0 6px", borderRadius: 2, background: "rgba(58,141,216,.16)", color: "#9cc4e4" }}>🔔 notify</span>}
                      {jnotes[j.ref]?.entries?.length > 0 && <span title={jnotes[j.ref].entries[jnotes[j.ref].entries.length - 1].text} style={{ fontSize: 10.5, padding: "0 6px", borderRadius: 2, background: "#2b343a", color: "#cfd6db" }}>📝 {jnotes[j.ref].entries.length}</span>}
                    </div>
                  )}
                </span>
                <JobHours j={j} size={13} />
                {selected === j.ref && <span style={{ display: "flex", flexDirection: "column", gap: 3 }} onClick={(e) => e.stopPropagation()}>
                  <button className="btn" style={{ padding: "1px 6px" }} title="Open the job card" onClick={() => openJobCard(j.ref)}>ⓘ</button>
                  <button className="btn" style={{ padding: "1px 6px", borderColor: "#B388FF" }} title={j.paused ? "In Purgatory — edit" : "Purgatory — can't be scheduled yet"}
                          onClick={() => setPurgJob(j)}>⏸</button>
                  <button className="btn" style={{ padding: "1px 6px" }} data-danger="1" title="Delete from the backlog"
                          onClick={() => setRowAct((r) => (r?.ref === j.ref && r.kind === "del" ? null : { ref: j.ref, kind: "del" }))}>🗑</button>
                </span>}
              </div>
              {rowAct?.ref === j.ref && rowAct.kind === "del" && (
                <div style={{ margin: "3px 0 6px", padding: 8, border: "1px solid #D93B2B", borderRadius: 3, background: "rgba(217,59,43,.08)", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12.5 }}>Delete <b>{j.name}</b> (#{j.ref}) from the Dispatch backlog? It won't come back on the next import. You can restore it on Schedule → Backlog.</span>
                  <button className="btn st" data-danger="1" onClick={async () => { try { await deleteJob(j.ref, j.name); setRowAct(null); setSelected(null); } catch (e) { setErr(`Couldn't delete (${e.message}).`); } }}>Yes, delete</button>
                  <button className="btn st" onClick={() => setRowAct(null)}>Cancel</button>
                </div>
              )}
              </div>
            ))}
            {list.length > limit && <button className="btn st" onClick={() => setLimit((l) => l + 100)}>Show more</button>}
          </div>
          {/* under the job list (owner, Nov 25): count, key, and the switches */}
          <div className="bench-foot" style={{ display: "grid", gap: 6 }}>
            <div className="hint" style={{ padding: 0 }}>{list.length} jobs · {fmtH(list.reduce((t, j) => t + (j.treeHrs || 0), 0), 0)} tree work · {fmtH(list.reduce((t, j) => t + (j.grindHrs || 0), 0), 0)} stump</div>
            <SeasonBar on={seasonsOn} setOn={setSeasonsOn} jobs={jobs} compact>
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12.5 }}><input type="checkbox" checked={showSched} onChange={(e) => setShowSched(e.target.checked)} /> Scheduled</label>
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12.5, marginRight: 6 }}><input type="checkbox" checked={showPurg} onChange={(e) => setShowPurg(e.target.checked)} /> Purgatory</label>
            </SeasonBar>
            <details>
              <summary className="hint" style={{ padding: 0, cursor: "pointer" }}>Key — colour band and tag columns</summary>
              <div style={{ display: "grid", gap: 4, marginTop: 4 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 11, color: C.inkDim }}>
                  <span>Band:</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>newest <i style={{ width: 70, height: 7, borderRadius: 4, background: `linear-gradient(90deg, ${[0, .25, .5, .75, 1].map(gradientColor).join(",")})` }} /> oldest</span>
                  {[[EMERGENCY_COLOR, "emergency"], [PRIORITY_COLOR, "priority"], [SEASON_COLOR, "waiting for season"], [PAUSED_COLOR, "purgatory"]].map(([c, l]) => (
                    <span key={l} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}><i style={{ width: 9, height: 9, borderRadius: 2, background: c }} />{l}</span>
                  ))}
                </div>
                <TagStripKey />
              </div>
            </details>
          </div>
        </div>

        {/* ── RIGHT: the crews ── */}
        <div className="bench-col card">
          <div className="bench-head" style={{ display: "grid", gap: 6 }}>
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <button className="chip st" onClick={() => setTrayOpen((o) => !o)} title="Fold the job list away for more room">{trayOpen ? "◂ Hide jobs" : "▸ Show jobs"}</button>
              <b className="st" style={{ fontSize: 12 }}>{mode === "week" ? `Week of ${new Date(weekDays[0] + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : new Date(iso + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</b>
              <span className="hint" style={{ padding: 0 }}>{sel && !assign[sel.ref]?.crew && !(mode === "week" && plannedOn[sel.ref]) ? <>Picked <b style={{ color: C.ink }}>{sel.name}</b> — tap a crew{mode === "week" ? "'s day" : ""} to add it</> : mode === "week" ? "Drag a job onto a crew's day — or tap the job, then the day. Drag a bar's striped edge to change its days." : "Drop a job on a crew (here, or its box below)"}</span>
              {sel && <button className="chip st" onClick={() => setSelected(null)}>Clear pick</button>}
            </div>
            {/* always-there drop chips, one per crew, with its load for the day */}
            {mode !== "week" && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {(board?.crews || []).map((c) => {
                  const items = byCrew[c.id] || [];
                  const total = items.reduce((t, x) => t + entryHrs(x), 0), target = dayOsh(peopleOn(c));
                  const hot = dropOver === c.id;
                  return (
                    <button key={c.id} className="st"
                            onDragOver={(e) => { e.preventDefault(); if (dropOver !== c.id) setDropOver(c.id); }} onDragLeave={() => setDropOver((o) => (o === c.id ? null : o))}
                            onDrop={(e) => { e.preventDefault(); setDropOver(null); const ref = e.dataTransfer.getData("text/x-job"); if (ref) addTo(ref, c.id); }}
                            onClick={() => { if (sel && !assign[sel.ref]?.crew) addTo(sel.ref, c.id); else document.getElementById(`crew-${c.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
                            style={{ padding: "7px 10px", borderRadius: 3, fontSize: 12, border: `2px solid ${hot ? crewColor(c.id) : C.edge}`, borderLeft: `6px solid ${crewColor(c.id)}`,
                                     background: hot ? "#2b353d" : sel && !assign[sel.ref]?.crew ? "#232c33" : C.tile, color: C.ink, textAlign: "left" }}>
                      {c.name} <span className="mono" style={{ color: total > target + 1 || (target && target - total > 0.05) ? C.amber : C.inkDim, textTransform: "none" }}>{fmtH(total, 0)}/{fmtH(target, 0)}</span>
                      {/* equipment / people fit for the day's jobs (owner, Nov 25: "how do I know it fits?") */}
                      {items.length > 0 && (() => {
                        const bad = items.filter((x) => (checks[x.ref]?.problems || 0) > 0);
                        return bad.length
                          ? <span title={bad.map((x) => `${jobBy[x.ref]?.name || x.label}: ${(checks[x.ref].missing || []).map((m) => `needs ${m.label}`).concat(checks[x.ref].short ? ["not enough people"] : []).join(", ")}`).join("\n")}
                                  style={{ marginLeft: 6, color: "#fff", background: C.red, borderRadius: 2, padding: "0 5px", fontSize: 11 }}>⚠ {bad.length} won't fit</span>
                          : <span title="Every job's equipment and crew-size tags are covered by this crew" style={{ marginLeft: 6, color: "#7fe0a8", fontSize: 11.5 }}>✓ fits</span>;
                      })()}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="bench-scroll" style={{ display: "grid", gap: 10, alignContent: "start" }}>
            {mapOpen && mode !== "week" && (
              <div className="card" style={{ overflow: "hidden" }}>
                <div style={{ height: 300 }}>
                  <ScheduleMap jobs={mapJobs} points={points} assign={assign}
                               crewColor={crewColor} selected={selected} onPick={onMapPick} yardOf={yardOf} shop={shop}>
              {sel && (
                <div className="card" style={{ position: "absolute", left: 10, right: 10, bottom: 10, zIndex: 5, padding: "10px 12px", background: "rgba(27,33,38,.97)", boxShadow: "0 6px 20px rgba(0,0,0,.5)", maxHeight: "60%", overflow: "auto" }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <b>{sel.name}{sel.paused ? ":" : ""}</b> {sel.paused && <span style={{ color: "#d7c4ff" }}>{sel.paused.reason}</span>} <span className="mono hint">#{sel.ref}</span>
                      <div className="hint">{sel.addr || sel.town}{sel.zone ? ` · Zone ${sel.zone}` : ""}{sel.crew ? ` · ${sel.crew}` : ""} · {money(sel.price)}</div>
                      <div style={{ fontSize: 12.5, marginTop: 3 }}>
                        {sel.days != null && <span style={{ color: jobColor(sel) }}>{Math.round(sel.days)} days waiting · </span>}
                        <span style={{ color: STATUS[sel.status].color }}>{promiseText(sel)}</span>
                        {plannedOn[sel.ref] ? <span className="hint"> · planned {plannedOn[sel.ref]}</span> : null}
                        {assign[sel.ref]?.crew ? <span className="hint"> · on {(board?.crews || []).find((c) => c.id === assign[sel.ref].crew)?.name || "a crew"} today</span> : null}
                      </div>
                      {sel.tags?.length > 0 && <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 5 }}>{sel.tags.map((t) => <TagPill key={t} tag={t} small />)}</div>}
                      {sel.note && <div style={{ marginTop: 4, fontSize: 12, color: "#c8ced2", lineHeight: 1.4 }}>{sel.note}</div>}
                      <JobChecks r={checks[sel.ref]} />
                    </div>
                    <JobHours j={sel} />
                    <button className="btn" onClick={() => setSelected(null)} aria-label="Close">✕</button>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                    {!assign[sel.ref]?.crew && (board?.crews || []).map((c) => (
                      <button key={c.id} className="btn st" style={{ borderColor: crewColor(c.id) }} onClick={() => addTo(sel.ref, c.id)}>+ {c.name}</button>
                    ))}
                    {assign[sel.ref]?.crew && <button className="btn st" data-danger="1" onClick={() => { remove(sel.ref); setSelected(null); }}>Take off the schedule</button>}
                    <a className="btn st" href={singleOpsJobUrl(sel.ref)} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Open in SingleOps</a>
                    <button className="btn st" style={{ borderColor: "#B388FF" }} onClick={() => setPurgJob(sel)}>{sel.paused ? "Purgatory…" : "⏸ Purgatory…"}</button>
                  </div>

                </div>
              )}
                  </ScheduleMap>
                </div>
                <div className="hint" style={{ padding: "4px 10px" }}>{geoState || "Numbered dots = this day's stops, in order. Small dots = backlog jobs. ★ = the shop."}</div>
              </div>
            )}
            {mode !== "week" && (board?.unstaffed || []).filter((c) => (byCrew[c.id] || []).length).map((c) => (
              <div key={c.id} className="card" style={{ borderLeft: `4px solid ${C.amber}`, padding: "8px 12px", fontSize: 12.5 }}>
                <b>{c.name}</b> has nobody on it this day, so it's hidden here — but it still has {byCrew[c.id].length} job{byCrew[c.id].length === 1 ? "" : "s"}:{" "}
                {byCrew[c.id].map((x) => (jobBy[x.ref]?.name || x.label)).join(", ")}. Put people on it on the Shop Board, or take {byCrew[c.id].length === 1 ? "it" : "them"} off:{" "}
                {byCrew[c.id].map((x) => <button key={x.ref} className="chip st" style={{ marginLeft: 4 }} onClick={() => remove(x.ref)}>✕ {jobBy[x.ref]?.name || x.label}</button>)}
              </div>
            ))}
            {mode === "week" ? (
              <WeekBoard days={weekDays} boards={boards} week={week} jobBy={jobBy} entryHrs={entryHrs} crewColor={crewColor} checksFor={checksFor} today={today}
                         selected={selected} onSelect={setSelected}
                         placing={sel && !assign[sel.ref]?.crew && !plannedOn[sel.ref] ? sel.ref : null}
                         onPlace={(d, crew) => { const r = selected; setSelected(null); addToDay(d, r, crew, boards[d]); }}
                         onDropJob={(d, ref, crew) => addToDay(d, ref, crew, boards[d])} onMoveJob={moveTo} onRemove={removeFrom}
                         onSetLength={setLength} onOpenDay={(d) => { setIso(d); setMode("day"); }} />
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 8, alignItems: "start" }}>
                {!board && <div className="hint">Loading crews…</div>}
                {(board?.crews || []).map((c) => {
            const items = byCrew[c.id] || [];
            const total = items.reduce((t, x) => t + entryHrs(x), 0);
            const stumpTotal = items.reduce((t, x) => t + (jobBy[x.ref]?.grindHrs || 0) + (jobBy[x.ref]?.cleanupHrs || 0), 0);
            const target = dayOsh(peopleOn(c)), gap = target - total;
            const fitting = fitCrew === c.id;
            const yard = yardOf(c.id);
            const trip = tripKm(yard, items.map((x) => points[x.ref]).filter(Boolean));
            const ppl = (c.people || []).map((id) => board.core.people[id]).filter((p) => p && !p.del);
            const offHere = ppl.filter((p) => board.off.has(p.id));
            const probs = items.reduce((n, x) => n + (checks[x.ref]?.problems || 0), 0);
            return (
              <div key={c.id} id={`crew-${c.id}`} className="card" onDragOver={(e) => e.preventDefault()}
                   onDrop={(e) => { e.preventDefault(); const ref = e.dataTransfer.getData("text/x-job"); if (ref) addTo(ref, c.id); }}
                   style={{ minWidth: 0, borderTop: `4px solid ${crewColor(c.id)}`, boxShadow: fitting ? `0 0 0 2px ${crewColor(c.id)}` : "none" }}>
                <div className="card-h st" style={{ color: C.ink, fontSize: 12.5 }}>
                  {c.name}<span className="hint" style={{ textTransform: "none", letterSpacing: 0 }}>{ppl.filter((p) => !board.off.has(p.id)).map(firstName).join(", ") || "nobody on it"}{offHere.length ? ` (${offHere.map(firstName).join(", ")} off)` : ""}</span>
                  {probs > 0 && <span className="st" style={{ color: "#fff", background: C.red, borderRadius: 2, padding: "1px 6px", fontSize: 10.5 }} title="See the red notes on the jobs below">⚠ {probs}</span>}
                  <span className="spacer" />
                  <button className="chip st" data-on={fitting ? 1 : 0} style={{ borderColor: fitting ? crewColor(c.id) : undefined }}
                          onClick={() => setFitCrew((f) => (f === c.id ? null : c.id))} title="List only the jobs this crew can do">{fitting ? "✓ Finding work" : "Find work"}</button>
                  <span className="mono" style={{ color: target && gap > 0.05 ? C.amber : total > target + 1 ? C.amber : C.inkDim, textTransform: "none" }}
                        title={`Tree work on this crew vs a normal day: ${peopleOn(c)} people × ${fmtH(dayOsh(1), 2)}`}>
                    {fmtH(total)} / {fmtH(target, 2)}
                  </span>
                  {stumpTotal > 0 && <span className="mono" style={{ color: "#c9a0dc", fontSize: 11, textTransform: "none" }} title="Stump grinding + cleanup — not counted in the day's load">+{fmtH(stumpTotal)} stump</span>}
                </div>
                {target > 0 && gap > 0.05 && (
                  <div style={{ margin: "6px 8px 0", padding: "4px 8px", borderRadius: 2, background: "rgba(229,161,0,.14)", color: "#f0c050", fontSize: 12 }}>
                    {items.length ? "Light day" : "No work yet"}: {fmtH(gap)} short of a full day for {peopleOn(c)} {peopleOn(c) === 1 ? "person" : "people"} ({fmtH(target, 2)}).
                  </div>
                )}
                {target > 0 && total > target + 1 && (
                  <div style={{ margin: "6px 8px 0", padding: "4px 8px", borderRadius: 2, background: "rgba(229,161,0,.14)", color: "#f0c050", fontSize: 12 }}>
                    Heavy day: {fmtH(total - target)} more than a normal day for {peopleOn(c)} people.
                  </div>
                )}
                {items.length > 0 && (
                  <div style={{ display: "flex", gap: 6, alignItems: "center", padding: "6px 8px 0", flexWrap: "wrap" }}>
                    <span className="hint">{trip ? `★ From the shop · ≈ ${miles(trip)} round trip, straight-line` : "★ From the shop"}</span>
                    <span className="spacer" />
                    {items.length > 1 && <button className="btn st" onClick={() => autoOrder(c.id)} title="Shortest order from the shop and back">Best order</button>}
                  </div>
                )}
                <div style={{ padding: 6, display: "grid", gap: 4, minHeight: 40 }}>
                  {items.map((x, i) => {
                    const j = jobBy[x.ref];
                    const prev = i > 0 ? points[items[i - 1].ref] : yard, here = points[x.ref];
                    return (
                      <Fragment key={x.ref}>
                      <div onClick={() => setSelected(x.ref)}
                           style={{ display: "flex", gap: 6, alignItems: "center", padding: "5px 6px", background: selected === x.ref ? C.tileHi : C.tile, borderRadius: 3, cursor: "pointer" }}>
                        <span className="mono" style={{ width: 18, height: 18, borderRadius: 9, background: crewColor(c.id), color: "#0b0e11", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{i + 1}</span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{x.src === "singleops" && x.by === SO_BY && <span className="mono" title={`Put here from SingleOps (assigned: ${x.soWho || "?"}). Move or take it off and it becomes yours — later imports leave it alone.`} style={{ fontSize: 9.5, padding: "0 4px", marginRight: 5, borderRadius: 2, background: "#2a3a4a", color: "#9cc4e4", letterSpacing: ".04em" }}>SingleOps</span>}{j ? j.name : x.label}</div>
                          {x.parts > 1 && <div style={{ fontSize: 11, color: "#9cc4e4" }}>Day {x.part} of {x.parts} · {fmtH(x.hrs)} today of {fmtH(x.total)}</div>}
                          <div className="hint" style={{ fontSize: 11 }}>{j?.town || x.town}{j ? "" : ` · ${fmtH(x.hrs)}`}{prev && here ? ` · ${miles(km(prev, here))} from ${i === 0 ? "the shop" : "last"}` : ""}{!j ? " · no longer in the backlog" : ""}</div>
                          <JobChecks r={checks[x.ref]} />
                        </span>
                        {j && <JobHours j={j} size={13} />}
                        <button className="btn" style={{ padding: "2px 7px" }} title="Earlier" onClick={(e) => { e.stopPropagation(); move(c.id, i, -1); }}>↑</button>
                        <button className="btn" style={{ padding: "2px 7px" }} title="Later" onClick={(e) => { e.stopPropagation(); move(c.id, i, 1); }}>↓</button>
                        <button className="btn" style={{ padding: "2px 7px" }} title={x.parts > 1 && x.part > 1 ? "Finished — take it off from this day on (earlier days stay)" : "Take off the schedule"} onClick={(e) => { e.stopPropagation(); remove(x.ref); }}>✕</button>
                      </div>
                      {selected === x.ref && (
                        <div style={{ display: "flex", gap: 6, alignItems: "center", padding: "2px 6px 6px 30px", fontSize: 11.5, color: C.inkDim }}>
                          <span>{x.parts > 1 ? `Day ${x.part} of ${x.parts}` : "One day"} —</span>
                          <button className="btn st" style={{ padding: "2px 8px" }} title="Went long: add the crew's next work day" onClick={(e) => { e.stopPropagation(); changeDays(iso, x.ref, 1); }}>+1 day</button>
                          {x.parts > 1 && <button className="btn st" style={{ padding: "2px 8px" }} title="Finished short: drop the last day" onClick={(e) => { e.stopPropagation(); changeDays(iso, x.ref, -1); }}>−1 day</button>}
                        </div>
                      )}
                      </Fragment>
                    );
                  })}
                  {!items.length && <div className="hint" style={{ padding: "6px 4px" }}>Drag jobs here{sel ? "" : ", or tap a job and then “Add here”"}.</div>}
                  {sel && !assign[sel.ref]?.crew && (
                    <button className="btn st" data-primary="1" onClick={() => addTo(sel.ref, c.id)}>+ Add {sel.name} here</button>
                  )}
                </div>
              </div>
            );
                })}
              </div>
            )}
            <CallList assign={assign} checks={checks} jobBy={jobBy} crews={board?.crews || []} crewColor={crewColor}
                      board={board} byCrew={byCrew} entryHrs={entryHrs} iso={iso} />
          </div>
        </div>
      </div>
      )}
      <style>{`
        .sched-bench { display:grid; grid-template-columns: minmax(380px, 40%) minmax(0, 1fr); gap:10px; height: calc(100vh - 150px); min-height: 520px; }
        .sched-bench.wk { grid-template-columns: minmax(360px, 30%) minmax(0, 1fr); }
        .sched-bench.fw { grid-template-columns: minmax(380px, 48%) minmax(0, 1fr); }
        .sched-bench.notray { grid-template-columns: minmax(0, 1fr); }
        .sched-bench.notray > .bench-col:first-child { display:none; }
        .bench-col { display:flex; flex-direction:column; min-height:0; overflow:hidden; }
        .bench-head { padding:8px 10px; border-bottom:1px solid ${C.edgeSoft}; flex:0 0 auto; }
        .bench-scroll { flex:1 1 auto; min-height:0; overflow:auto; padding:8px; }
        .bench-foot { flex:0 0 auto; padding:8px 10px 8px 64px; border-top:1px solid ${C.edgeSoft}; max-height:40%; overflow:auto; }   /* room for the ☰ button */
        @media (max-width: 1000px) {
          .sched-bench { grid-template-columns: 1fr; height:auto; }
          .bench-col { overflow:visible; }
          .bench-scroll { max-height: 70vh; }
        }
      `}</style>
    </div>
  );
}
