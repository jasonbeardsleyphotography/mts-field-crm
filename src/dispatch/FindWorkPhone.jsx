import { useState, useEffect, useMemo, useRef } from "react";
import { C } from "./theme";
import { STATUS, jobColor, singleOpsJobUrl } from "./backlogModel";
import { loadMaps } from "./BacklogMap.jsx";
import JobHours from "./JobHours.jsx";
import TagPill from "./TagPill.jsx";
import JobFilter, { passFilter, filterActive } from "./JobFilter.jsx";
import { promiseText } from "./Backlog.jsx";
import { checkJob } from "./crewCheck";
import { starIcon } from "./shopLocation";
import { fmtH, useHoursUnit, dayOsh } from "./hours";
import { dateIssues, openJobCard } from "./jobNotes";
import { useTagRules } from "./tagRules";
import { urgencyOf, holdUp, singleOpsText } from "./FindWork.jsx";

/* ═══════════════════════════════════════════════════════════════════════════
   FIND WORK — PHONE (owner, Dec 1: "same-day fill-ins", map first; replaces Quick pick).
   A crew finished early or a job fell through: pick the crew (today by default), and the
   map + the pull-up list show the jobs it can do (same tag rules / filter / date limits as
   the computer), Emergency & Priority first, then jobs that fit the hours it has left,
   NEAREST first — to its stops that day (else the shop), or to where you stand ("Near me",
   one GPS reading on this phone, never sent or stored). "+ Add" = the Schedule's own add
   (multi-day split, undoable, shows on the week board). The day's stops are numbered.
   ═══════════════════════════════════════════════════════════════════════════ */

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const directions = (addr) => (isIOS() ? `https://maps.apple.com/?daddr=${encodeURIComponent(addr)}` : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}`);
const kmTo = (a, b) => {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};
const mi = (k) => `${(k * 0.621).toFixed(k < 16 ? 1 : 0)} mi`;
const NONE = [];
const DN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayLabel = (d, today) => {
  const t = new Date(today + "T12:00:00"); t.setDate(t.getDate() + 1);
  const tom = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  if (d === today) return "Today";
  if (d === tom) return "Tomorrow";
  const x = new Date(d + "T12:00:00"); return `${DN[x.getDay()]} ${x.getDate()}`;
};

function PhoneMap({ jobs, points, stops, origin, selected, onPick, crewColor, shop }) {
  const el = useRef(null), map = useRef(null), marks = useRef(new Map()), extra = useRef([]), lastFit = useRef("");
  const pickRef = useRef(onPick); pickRef.current = onPick;
  const [ready, setReady] = useState(false), [err, setErr] = useState("");
  useEffect(() => {
    loadMaps().then(() => {
      if (!el.current) return;
      map.current = new window.google.maps.Map(el.current, {
        center: { lat: 43.12, lng: -77.55 }, zoom: 10, mapTypeControl: false, streetViewControl: false, fullscreenControl: false, clickableIcons: false,
        gestureHandling: "greedy",
        styles: [{ elementType: "geometry", stylers: [{ color: "#1d2329" }] }, { elementType: "labels.text.fill", stylers: [{ color: "#8a959d" }] },
          { elementType: "labels.text.stroke", stylers: [{ color: "#14181c" }] }, { featureType: "road", elementType: "geometry", stylers: [{ color: "#2c353c" }] },
          { featureType: "water", stylers: [{ color: "#0f2433" }] }, { featureType: "poi", stylers: [{ visibility: "off" }] }],
      });
      setReady(true);
    }).catch(() => setErr("The map couldn't load."));
  }, []);
  useEffect(() => {
    const g = window.google?.maps; if (!ready || !g) return;
    const want = new Set();
    jobs.forEach((j, i) => {
      const p = points[j.ref]; if (!p) return;
      want.add(j.ref);
      const sel = selected === j.ref, top = i < 5;
      const icon = { path: g.SymbolPath.CIRCLE, scale: sel ? 12 : top ? 9 : 7, fillColor: jobColor(j), fillOpacity: 0.95, strokeColor: sel ? "#fff" : "#0b0e11", strokeWeight: sel ? 3 : 1.4 };
      let m = marks.current.get(j.ref);
      if (!m) {
        m = new g.Marker({ map: map.current, position: p, icon, title: j.name });
        m.addListener("click", () => pickRef.current?.(j.ref));
        marks.current.set(j.ref, m);
      } else { m.setIcon(icon); m.setPosition(p); }
      m.setZIndex(sel ? 999 : 500 - i);
    });
    for (const [ref, m] of marks.current) if (!want.has(ref)) { m.setMap(null); marks.current.delete(ref); }
    // the day's stops (numbered, crew colour), the shop, and "you are here"
    extra.current.forEach((m) => m.setMap(null)); extra.current = [];
    stops.forEach((s, i) => extra.current.push(new g.Marker({ map: map.current, position: s.p, zIndex: 950, clickable: false, title: s.name,
      icon: { path: g.SymbolPath.CIRCLE, scale: 11, fillColor: crewColor || "#E7E2D6", fillOpacity: 1, strokeColor: "#0b0e11", strokeWeight: 1.5 },
      label: { text: String(i + 1), color: "#0b0e11", fontSize: "11px", fontWeight: "700" } })));
    if (shop) extra.current.push(new g.Marker({ map: map.current, position: shop, zIndex: 900, clickable: false, title: `Shop — ${shop.addr}`, icon: starIcon(g) }));
    if (origin?.me) extra.current.push(new g.Marker({ map: map.current, position: origin.p, zIndex: 1000, clickable: false, title: "You are here",
      icon: { path: g.SymbolPath.CIRCLE, scale: 8, fillColor: "#4FC3F7", fillOpacity: 1, strokeColor: "#fff", strokeWeight: 3 } }));
    const key = `${origin?.p?.lat},${origin?.p?.lng}|${jobs.slice(0, 8).map((j) => j.ref).join(",")}`;
    if (key !== lastFit.current) {
      lastFit.current = key;
      const b = new g.LatLngBounds(); let n = 0;
      if (origin?.p) { b.extend(origin.p); n++; }
      jobs.slice(0, 8).forEach((j) => { if (points[j.ref]) { b.extend(points[j.ref]); n++; } });
      if (n > 1) map.current.fitBounds(b, 60); else if (n === 1 && origin?.p) map.current.panTo(origin.p);
    }
  }, [ready, jobs, points, stops, origin, selected, crewColor, shop]);
  useEffect(() => { const p = selected && points[selected]; if (p && map.current) map.current.panTo(p); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <div ref={el} style={{ position: "absolute", inset: 0, background: "#1d2329" }} />
      {err && <div className="err" style={{ position: "absolute", top: 8, left: 8 }}>{err}</div>}
    </div>
  );
}

export default function FindWorkPhone({ iso, setIso, today, nextDays, board, assign, byCrew, candidates, filt, setFilt, jobBy, points, jnotes,
                                        entryHrs, crewColor, peopleOn, addToDay, removeFrom, undo, undoLabel, shop, onFullSchedule }) {
  useHoursUnit();
  const { version: rulesV } = useTagRules();
  const crews = board?.crews || [];
  const [crewId, setCrewIdS] = useState(() => { try { return localStorage.getItem("mts-find-crew") || ""; } catch { return ""; } });
  const setCrewId = (id) => { setCrewIdS(id); try { localStorage.setItem("mts-find-crew", id); } catch {} };
  const [near, setNear] = useState("crew");             // crew | me
  const [me_, setMe] = useState(null);                  // this phone's position — never sent or stored
  const [selected, setSelected] = useState(null);
  const [sheet, setSheet] = useState("peek");           // peek | full
  const [panel, setPanel] = useState("list");           // list | day | almost
  const [nearOpen, setNearOpen] = useState(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [folded, setFolded] = useState(false);
  const [msg, setMsg] = useState(null);                 // { text, undo }
  const [top, setTop] = useState(110);
  useEffect(() => {
    const h = document.querySelector(".hd");
    const set = () => setTop(h ? h.getBoundingClientRect().bottom : 110);
    set(); window.addEventListener("resize", set);
    return () => window.removeEventListener("resize", set);
  }, []);
  useEffect(() => { setSelected(null); }, [iso, crewId]);
  // the ☰ menu button moves up the right side so it never covers the bottom list
  useEffect(() => { document.body.classList.add("fw-phone-on"); return () => document.body.classList.remove("fw-phone-on"); }, []);

  const crew = crews.find((c) => c.id === crewId) || crews[0] || null;
  const on = crew ? peopleOn(crew) : 0;
  const cap = dayOsh(on);
  const planned = (crew && byCrew[crew.id]) || NONE;
  const used = planned.reduce((t, x) => t + entryHrs(x), 0);
  const left = Math.max(0, cap - used);
  const stops = useMemo(() => planned.map((x) => ({ p: points[x.ref], name: jobBy[x.ref]?.name || x.label, ref: x.ref })).filter((s) => s.p), [planned, points, jobBy]);

  const origin = useMemo(() => {
    if (near === "me" && me_) return { p: me_, me: true, label: "where you are" };
    if (stops.length) return { many: stops, label: `${crew?.name}'s stops` };
    if (shop) return { p: { lat: shop.lat, lng: shop.lng }, label: "the shop (no stops yet)" };
    return null;
  }, [near, me_, stops, shop, crew]);
  const locate = () => {
    setMsg({ text: "Finding you…" });
    navigator.geolocation?.getCurrentPosition(
      (pos) => { setMe({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setNear("me"); setMsg(null); },
      () => setMsg({ text: "Couldn't get your location — allow location for this site, or use the crew's stops." }),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 });
  };

  const { fits, near: almost, nAlmost } = useMemo(() => {
    const fits = [], near = {};
    if (!crew || !board) return { fits, near, nAlmost: 0 };
    const distOf = (j) => {
      const p = points[j.ref]; if (!p || !origin) return null;
      if (origin.many) return Math.min(...origin.many.map((s) => kmTo(p, s.p)));
      return kmTo(p, origin.p);
    };
    candidates.forEach((j) => {
      if (!passFilter(j, filt)) return;
      const r = checkJob(j.tags, crew, board.core.assets, on);
      const dates = dateIssues(jnotes[j.ref], iso).filter((t) => !t.startsWith("was due"));
      const h = holdUp(r, dates, j);
      const it = { j, u: urgencyOf(j, jnotes[j.ref], iso), d: distOf(j), r };
      if (!h) fits.push(it);
      else if (h !== "many") (near[h.key] = near[h.key] || { ...h, items: [] }).items.push(it);
    });
    const hrs = (it) => it.j.treeHrs ?? it.j.hrs ?? 0;
    fits.sort((a, b) => (a.u.tier <= 1 ? a.u.tier : 9) - (b.u.tier <= 1 ? b.u.tier : 9)
      || (hrs(a) <= left + 0.25 ? 0 : 1) - (hrs(b) <= left + 0.25 ? 0 : 1)
      || (a.d ?? 1e9) - (b.d ?? 1e9) || a.u.tier - b.u.tier || a.u.key - b.u.key);
    Object.values(near).forEach((g) => g.items.sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9)));
    return { fits, near, nAlmost: Object.values(near).reduce((t, g) => t + g.items.length, 0) };
  }, [candidates, filt, crew, board, on, jnotes, iso, points, origin, left, rulesV]); // eslint-disable-line react-hooks/exhaustive-deps

  const mapJobs = useMemo(() => fits.slice(0, 40).map((it) => it.j), [fits]);
  const selIt = selected && (fits.find((it) => it.j.ref === selected) || Object.values(almost).flatMap((g) => g.items).find((it) => it.j.ref === selected));
  const sel = selIt?.j || (selected && jobBy[selected]);
  const isFit = !!(selected && fits.some((it) => it.j.ref === selected));

  const add = async (j) => {
    if (!crew) return;
    setSelected(null);
    await addToDay(iso, j.ref, crew.id, board);
    setMsg({ text: `${j.name} added to ${crew.name} · ${dayLabel(iso, today)}`, undo: true });
  };
  const why = (it) => {
    const h = it.j.treeHrs ?? it.j.hrs ?? 0;
    return [it.u.why, it.d != null ? `${mi(it.d)}${origin?.me ? " from you" : ""}` : null,
      cap > 0 ? (h <= left + 0.25 ? (left > 0 ? `fits the ${fmtH(left)} left` : null) : h > cap ? `about ${Math.ceil(h / cap)} days` : "runs into the next day") : null].filter(Boolean).join(" · ");
  };

  const pill = { position: "absolute", left: 8, right: 8, zIndex: 6, background: "rgba(27,33,38,.96)", border: `1px solid ${C.edge}`, borderRadius: 6, boxShadow: "0 6px 20px rgba(0,0,0,.45)" };
  const big = { flexShrink: 0, padding: "8px 11px" };
  if (!board) return <div className="wrap hint">Loading the crews…</div>;
  return (
    <div className="fw-phone" style={{ position: "fixed", left: 0, right: 0, bottom: 0, top, overflow: "hidden", zIndex: 20, background: C.bg }}>
      <style>{`body.fw-phone-on [data-appmenu] { left: auto !important; right: 12px !important; bottom: calc(42% + 18px) !important; width: 42px !important; height: 42px !important; }`}</style>
      <PhoneMap jobs={mapJobs} points={points} stops={stops} origin={origin} selected={selected} shop={shop}
                onPick={(r) => { setSelected((s) => (s === r ? null : r)); setSheet("peek"); }} crewColor={crew ? crewColor(crew.id) : null} />

      {/* controls */}
      <div style={{ ...pill, top: 8, padding: 8, display: "grid", gap: 7, maxHeight: "58%", overflow: "auto" }}>
        {folded ? (
          <button onClick={() => setFolded(false)} style={{ display: "flex", gap: 8, alignItems: "center", textAlign: "left", color: C.ink }}>
            {crew && <i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 5, background: crewColor(crew.id) }} />}
            <b className="st" style={{ fontSize: 12.5 }}>{crew ? crew.name : "No crew"} · {dayLabel(iso, today)}</b>
            <span className="hint" style={{ padding: 0 }}>{fmtH(left)} left{filterActive(filt) ? " · filtered" : ""} · near {near === "me" ? "me" : "crew"}</span>
            <span className="spacer" /><span className="hint" style={{ padding: 0 }}>▾</span>
          </button>
        ) : <>
          <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
            {crews.map((c) => {
              const t = (byCrew[c.id] || []).reduce((s, x) => s + entryHrs(x), 0), tg = dayOsh(peopleOn(c));
              return (
                <button key={c.id} className="chip st" data-crew={c.id} data-on={crew?.id === c.id ? 1 : 0} onClick={() => setCrewId(c.id)}
                        style={{ ...big, borderColor: crew?.id === c.id ? crewColor(c.id) : undefined }}>
                  <i style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: crewColor(c.id), marginRight: 5 }} />{c.name}
                  <span className="mono" style={{ marginLeft: 5, color: tg - t > 0.05 ? C.amber : C.inkDim, textTransform: "none" }}>{Math.round(Math.max(0, tg - t) * 10) / 10}</span>
                </button>
              );
            })}
            {!crews.length && <span className="hint">No crew has anyone working {dayLabel(iso, today).toLowerCase()}.</span>}
          </div>
          <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
            {nextDays.map((d) => <button key={d} className="chip st" data-day={d} data-on={d === iso ? 1 : 0} style={big} onClick={() => setIso(d)}>{dayLabel(d, today)}</button>)}
          </div>
          <div style={{ display: "flex", gap: 6, overflowX: "auto", alignItems: "center", paddingBottom: 2 }}>
            <button className="chip st" data-on={near === "crew" ? 1 : 0} style={big} onClick={() => setNear("crew")}>Near crew</button>
            <button className="chip st" data-on={near === "me" ? 1 : 0} style={big} onClick={locate}>Near me</button>
            <button className="chip st" data-on={filtersOpen || filterActive(filt) ? 1 : 0} style={big} onClick={() => setFiltersOpen((v) => !v)}>Tags & filters{filterActive(filt) ? " ●" : ""}</button>
            {undoLabel && <button className="chip st" style={big} onClick={() => { undo(); setMsg(null); }} title={`Undo: ${undoLabel}`}>↶ Undo</button>}
            <button className="chip st" style={big} onClick={onFullSchedule}>Week ▸</button>
          </div>
          {filtersOpen && <JobFilter jobs={candidates} value={filt} onChange={setFilt} shown={fits.length} />}
          {crew && (
            <div className="hint" style={{ padding: 0 }}>
              {crew.name}: {on} working · {fmtH(used)} of {fmtH(cap, 1)} planned · <b style={{ color: left > 0.05 ? C.amber : C.inkDim }}>{fmtH(left)} left</b>{origin ? ` · nearest to ${origin.label}` : ""}
            </div>
          )}
          <button className="chip st" style={{ justifySelf: "start" }} onClick={() => { setFolded(true); setFiltersOpen(false); }}>▴ Fold</button>
        </>}
        {msg && (
          <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, color: "#f0c050" }}>
            <span style={{ flex: 1 }}>{msg.text}</span>
            {msg.undo && undoLabel && <button className="chip st" onClick={() => { undo(); setMsg(null); }}>↶ Undo</button>}
            <button className="chip" onClick={() => setMsg(null)} aria-label="Dismiss">✕</button>
          </div>
        )}
      </div>

      {/* bottom sheet */}
      <div style={{ ...pill, bottom: 8, maxHeight: sel ? "64%" : sheet === "full" ? "72%" : "42%", display: "flex", flexDirection: "column" }}>
        {sel ? (
          <div style={{ padding: 10, overflow: "auto", display: "grid", gap: 6 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{sel.name}</b> <span className="mono hint">#{sel.ref}</span>
                <div className="hint" style={{ padding: 0 }}>{sel.addr}{selIt?.d != null ? ` · ${mi(selIt.d)}` : ""}</div>
                <div style={{ fontSize: 12.5 }}><span style={{ color: jobColor(sel) }}>{Math.round(sel.days || 0)} days waiting</span> · <span style={{ color: STATUS[sel.status].color }}>{promiseText(sel)}</span></div>
              </div>
              <JobHours j={sel} />
              <button className="btn" onClick={() => setSelected(null)} aria-label="Close">✕</button>
            </div>
            {sel.tags?.length > 0 && <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{sel.tags.map((t) => <TagPill key={t} tag={t} small />)}</div>}
            {selIt?.r && (selIt.r.missing.length > 0 || selIt.r.short || selIt.r.calls.length > 0) && (
              <div style={{ fontSize: 12 }}>
                {selIt.r.missing.map((m, i) => <div key={i} style={{ color: "#ff9a8f" }}>Needs {m.label} — {m.why}</div>)}
                {selIt.r.short && <div style={{ color: "#ff9a8f" }}>{selIt.r.short.need}-person job · {crew?.name} has {selIt.r.short.have}</div>}
                {selIt.r.calls.map((t, i) => <div key={i} style={{ color: "#f0c050" }}>📞 {t}</div>)}
              </div>
            )}
            {dateIssues(jnotes[sel.ref], iso).map((t) => <div key={t} style={{ fontSize: 12, color: "#ff9a8f" }}>📅 {t}</div>)}
            {sel.note && <div style={{ fontSize: 12.5, color: "#c8ced2", lineHeight: 1.4, maxHeight: 90, overflow: "auto" }}>{sel.note}</div>}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {crew && isFit && <button className="btn st" data-primary="1" style={{ borderColor: crewColor(crew.id), padding: "10px 13px" }} onClick={() => add(sel)}>+ Add to {crew.name} · {dayLabel(iso, today)}</button>}
              <a className="btn st" style={{ textDecoration: "none", padding: "10px 13px" }} href={directions(sel.addr || sel.town)} target="_blank" rel="noopener noreferrer">Directions</a>
              <button className="btn st" style={{ padding: "10px 13px" }} onClick={() => openJobCard(sel.ref)}>ⓘ Job card</button>
              <a className="btn st" style={{ textDecoration: "none", padding: "10px 13px" }} href={singleOpsJobUrl(sel.ref)} target="_blank" rel="noopener noreferrer">SingleOps</a>
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: "flex", gap: 4, alignItems: "center", padding: "6px 8px", borderBottom: `1px solid ${C.edgeSoft}` }}>
              {[["list", `${fits.length} fit`], ["day", `Day (${planned.length})`], ["almost", `Almost ${nAlmost}`]].map(([k, l]) => (
                <button key={k} className="chip st" data-panel={k} data-on={panel === k ? 1 : 0} style={{ padding: "6px 10px" }} onClick={() => { setPanel(k); if (sheet === "peek" && panel === k) setSheet("full"); }}>{l}</button>
              ))}
              <span className="spacer" />
              <button className="hint" style={{ padding: "4px 6px" }} onClick={() => setSheet((s) => (s === "full" ? "peek" : "full"))}>{sheet === "full" ? "▾ less" : "▴ more"}</button>
            </div>
            <div style={{ overflow: "auto", padding: 6, display: "grid", gap: 4 }}>
              {panel === "list" && <>
                {fits.slice(0, 50).map((it) => (
                  <div key={it.j.ref} onClick={() => setSelected(it.j.ref)}
                       style={{ display: "flex", gap: 8, alignItems: "center", padding: "8px 8px", background: C.tile, borderRadius: 3, borderLeft: `4px solid ${jobColor(it.j)}`, cursor: "pointer" }}>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {it.j.status === "emergency" && <b style={{ color: "#fff", background: "#C4122F", borderRadius: 2, padding: "0 4px", marginRight: 4, fontSize: 10 }}>EMERG</b>}
                        {it.j.status === "priority" && <b style={{ color: "#fff", background: "#A3168A", borderRadius: 2, padding: "0 4px", marginRight: 4, fontSize: 10 }}>PRIORITY</b>}
                        <b>{it.j.name}</b> <span className="hint" style={{ padding: 0 }}>{it.j.town}</span>
                      </div>
                      <div className="fw-why" style={{ fontSize: 11.5, color: it.u.tier <= 2 ? "#ff9a8f" : it.u.tier === 3 ? "#f0c050" : "#9fd3b4" }}>{why(it)}</div>
                    </span>
                    <JobHours j={it.j} size={14} />
                    <button className="btn st" data-primary="1" style={{ padding: "8px 10px" }} onClick={(e) => { e.stopPropagation(); add(it.j); }}>+ Add</button>
                  </div>
                ))}
                {!fits.length && <div className="hint">No job fits {crew?.name || "this crew"} {dayLabel(iso, today).toLowerCase()}. Look at “Almost”, or loosen the filters.</div>}
              </>}
              {panel === "day" && <>
                {planned.map((x, i) => (
                  <div key={x.ref} style={{ display: "flex", gap: 8, alignItems: "center", padding: "7px 8px", background: C.tile, borderRadius: 3 }}>
                    <span className="mono" style={{ width: 20, height: 20, borderRadius: 10, background: crewColor(crew.id), color: "#0b0e11", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{i + 1}</span>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 13 }}>
                      <b>{jobBy[x.ref]?.name || x.label}</b> <span className="hint" style={{ padding: 0 }}>{jobBy[x.ref]?.town || x.town}</span>
                      {x.parts > 1 && <div style={{ fontSize: 11, color: "#9cc4e4" }}>Day {x.part} of {x.parts}</div>}
                    </span>
                    <span className="mono hint" style={{ padding: 0 }}>{fmtH(entryHrs(x))}</span>
                    <button className="btn" style={{ padding: "6px 9px" }} onClick={() => removeFrom(iso, x.ref)} aria-label="Take off">✕</button>
                  </div>
                ))}
                {!planned.length && <div className="hint">Nothing planned for {crew?.name} {dayLabel(iso, today).toLowerCase()}.</div>}
                {crew && planned.length > 0 && (
                  <button className="btn st" style={{ justifySelf: "start", padding: "8px 12px" }}
                          onClick={async () => { try { await navigator.clipboard.writeText(singleOpsText(iso, [crew], byCrew, jobBy, board, entryHrs)); setMsg({ text: "Copied for SingleOps" }); } catch { setMsg({ text: "Couldn't copy" }); } }}>
                    ⧉ Copy {crew.name} for SingleOps
                  </button>
                )}
              </>}
              {panel === "almost" && <>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {Object.values(almost).sort((a, b) => b.items.length - a.items.length).map((g) => (
                    <button key={g.key} className="chip st" data-on={nearOpen === g.key ? 1 : 0} onClick={() => setNearOpen((o) => (o === g.key ? null : g.key))}>{g.label} <b>{g.items.length}</b></button>
                  ))}
                </div>
                {nearOpen && almost[nearOpen]?.items.slice(0, 30).map((it) => (
                  <button key={it.j.ref} onClick={() => setSelected(it.j.ref)}
                          style={{ display: "flex", gap: 8, alignItems: "center", textAlign: "left", padding: "8px", background: C.tile, borderRadius: 3, borderLeft: `4px solid ${jobColor(it.j)}`, opacity: 0.85, color: C.ink }}>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 13 }}><b>{it.j.name}</b> <span className="hint" style={{ padding: 0 }}>{it.j.town}{it.d != null ? ` · ${mi(it.d)}` : ""}</span></span>
                    <JobHours j={it.j} size={13} />
                  </button>
                ))}
                {!nAlmost && <div className="hint">Nothing held back by just one thing.</div>}
              </>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
