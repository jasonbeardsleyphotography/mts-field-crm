import { useEffect, useState } from "react";
import { C } from "./theme";
import { STATUS, jobColor, singleOpsJobUrl, money } from "./backlogModel";
import { useBacklog } from "./useBacklog";
import { useJobNotes, saveJobNote, noteBadges } from "./jobNotes";
import { LandLine, PurgatoryModal, DeleteConfirm, promiseText } from "./Backlog.jsx";
import JobHours from "./JobHours.jsx";
import TagPill from "./TagPill.jsx";

/* ═══════════════════════════════════════════════════════════════════════════
   THE JOB CARD (owner, Dec 1): everything about one job in one place.
   • From SingleOps (each upload): who / where / phone, tags, hours, the promise
     and where it lands, the SingleOps calendar date, Internal Notes and Crew
     Notes (fold-away sections).
   • Kept by the app (never touched by an upload): date limits — not before,
     done by, which weekdays — how to let the client know, and a running list
     of notes with who wrote them and when. The limits feed the Schedule.
   Opened from anywhere with openJobCard(ref) (jobNotes.js).
   ═══════════════════════════════════════════════════════════════════════════ */

const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"]];
const nice = (d) => (d ? new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "");
const when = (t) => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const digits = (p) => String(p || "").replace(/[^\d+]/g, "");

function Fold({ title, text, open: start }) {
  const [open, setOpen] = useState(!!start);
  if (!text) return null;
  return (
    <div className="card" style={{ background: "#182025" }}>
      <button className="card-h st" style={{ width: "100%", color: C.ink, fontSize: 12 }} onClick={() => setOpen((o) => !o)}>
        {title}<span className="hint" style={{ padding: 0, textTransform: "none", letterSpacing: 0 }}>{open ? "" : `${text.length > 90 ? text.slice(0, 90) + "…" : text}`}</span>
        <span style={{ flex: 1 }} />{open ? "▴" : "▾"}
      </button>
      {open && <div style={{ padding: "8px 12px", whiteSpace: "pre-wrap", fontSize: 13, lineHeight: 1.45, color: "#d8d2c4" }}>{text}</div>}
    </div>
  );
}

export default function JobSheet({ jobRef, onClose }) {
  const { allJobs, data, pause, resume, remove } = useBacklog();
  const notes = useJobNotes();
  const n = notes[jobRef] || {};
  const j = allJobs.find((x) => x.ref === jobRef);
  const hist = data?.history?.[jobRef];
  const [notify, setNotify] = useState(n.notify || "");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [purg, setPurg] = useState(false);
  const [del, setDel] = useState(false);
  useEffect(() => { setNotify(n.notify || ""); }, [jobRef, n.notify]);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const save = async (patch) => {
    setBusy(true); setErr("");
    try { await saveJobNote(jobRef, patch); } catch (e) { setErr(`Couldn't save (${e.message}) — check your connection and try again.`); }
    setBusy(false);
  };
  const toggleDay = (d) => {
    const cur = n.days?.length ? n.days : [];
    const next = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d];
    save({ set: { days: next.length === 5 ? [] : next } });
  };

  const name = j?.name || hist?.name || jobRef;
  const st = j ? STATUS[j.status] : null;
  const phones = String(j?.phone || "").split("/").map((p) => p.trim()).filter(Boolean);
  const entries = [...(n.entries || [])].reverse();

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 1200, background: "rgba(0,0,0,.6)", display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "4vh 12px", overflow: "auto" }}>
      <div className="card" onClick={(e) => e.stopPropagation()} style={{ width: "min(820px, 100%)", borderTop: `5px solid ${j ? jobColor(j) : C.edge}`, boxShadow: "0 18px 50px rgba(0,0,0,.6)" }}>
        {/* header */}
        <div style={{ padding: "12px 14px 8px", display: "flex", gap: 10, alignItems: "flex-start" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
              <b style={{ fontSize: 19 }}>{name}</b>
              <a className="mono" href={singleOpsJobUrl(jobRef)} target="_blank" rel="noopener noreferrer" style={{ color: "#9cc4e4" }}>#{jobRef} ↗</a>
              {st && <span className="st" style={{ fontSize: 11, padding: "1px 7px", borderRadius: 2, border: `1px solid ${st.color}`, color: st.color }}>{st.label}</span>}
              {j && <b className="mono" style={{ color: jobColor(j) }} title="Days since it was sold">{Math.round(j.days || 0)} days waiting</b>}
            </div>
            {j?.addr && <div style={{ marginTop: 3 }}><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(j.addr)}`} target="_blank" rel="noopener noreferrer" style={{ color: C.ink }}>{j.addr}</a>{j.zone ? <span className="hint" style={{ padding: 0 }}> · Zone {j.zone}</span> : null}</div>}
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 3, fontSize: 13 }}>
              {phones.map((p) => <a key={p} href={`tel:${digits(p)}`} style={{ color: "#9cc4e4" }}>📞 {p}</a>)}
              {j?.email && <a href={`mailto:${j.email}`} style={{ color: "#9cc4e4" }}>✉ {j.email}</a>}
              {j?.rep && <span className="hint" style={{ padding: 0 }}>sold by {j.rep}</span>}
              {j?.price != null && <span className="hint" style={{ padding: 0 }}>{money(j.price)}</span>}
            </div>
          </div>
          {j && <JobHours j={j} />}
          <button className="btn" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div style={{ padding: "0 14px 14px", display: "grid", gap: 12 }}>
          {!j && <div className="hint" style={{ padding: 0 }}>{hist?.done ? `Done in SingleOps ${nice(hist.done)} — no longer in the backlog.` : "Not in the current backlog (it may be finished, deleted, or not in the last upload)."}</div>}
          {j && (
            <div style={{ display: "grid", gap: 4, fontSize: 13 }}>
              <LandLine j={j} size={13.5} />
              <div className="hint" style={{ padding: 0 }}>{promiseText(j)}{j.activeAt ? ` · sold ${nice(j.activeAt)}` : ""}{j.promisedLabel ? ` · promised ${j.promisedLabel} weeks` : ""}</div>
              {j.soStart && <div style={{ color: "#9cc4e4" }}>📅 On the SingleOps calendar: {j.soStop && j.soStop !== j.soStart ? `${nice(j.soStart)} – ${nice(j.soStop)}` : nice(j.soStart)}{j.soWho ? ` · ${j.soWho}` : ""}</div>}
              {j.paused && <div style={{ color: "#d7c4ff" }}>⏸ Purgatory: {j.paused.reason}{j.paused.until ? ` · check back ${nice(j.paused.until)}` : ""}</div>}
            </div>
          )}
          {j?.tags?.length > 0 && <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>{j.tags.map((t) => <TagPill key={t} tag={t} small />)}</div>}

          {/* date limits */}
          <div className="card" style={{ padding: 10, display: "grid", gap: 8 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}><b className="st" style={{ fontSize: 12.5 }}>When it can be done</b>
              <span className="hint" style={{ padding: 0 }}>{noteBadges(n).join(" · ") || "any day"} — the Schedule warns if it's planned outside this</span></div>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
              <label style={{ fontSize: 11.5, color: C.inkDim }}>Not before<input className="inp" type="date" value={n.notBefore || ""} disabled={busy} onChange={(e) => save({ set: { notBefore: e.target.value } })} style={{ display: "block", width: 160 }} /></label>
              <label style={{ fontSize: 11.5, color: C.inkDim }}>Done by<input className="inp" type="date" value={n.doneBy || ""} disabled={busy} onChange={(e) => save({ set: { doneBy: e.target.value } })} style={{ display: "block", width: 160 }} /></label>
              <div style={{ fontSize: 11.5, color: C.inkDim }}>Only on
                <div style={{ display: "flex", gap: 3, marginTop: 2 }}>
                  {DAYS.map(([d, l]) => { const on = !n.days?.length || n.days.includes(d); return <button key={d} className="chip st" data-on={n.days?.length && on ? 1 : 0} disabled={busy} onClick={() => toggleDay(d)} style={{ opacity: on ? 1 : 0.45 }}>{l}</button>; })}
                </div>
              </div>
              {(n.notBefore || n.doneBy || n.days?.length > 0) && <button className="chip st" disabled={busy} onClick={() => save({ set: { notBefore: "", doneBy: "", days: [] } })}>Clear</button>}
            </div>
          </div>

          {/* how to let the client know */}
          <div className="card" style={{ padding: 10, display: "grid", gap: 6 }}>
            <b className="st" style={{ fontSize: 12.5 }}>How to let the client know</b>
            <input className="inp" value={notify} placeholder="e.g. Text the day before · call 2 days ahead · gate code 1234 · wife Mary handles scheduling"
                   onChange={(e) => setNotify(e.target.value)} onBlur={() => { if (notify !== (n.notify || "")) save({ set: { notify } }); }} />
          </div>

          {/* our notes */}
          <div className="card" style={{ padding: 10, display: "grid", gap: 6 }}>
            <b className="st" style={{ fontSize: 12.5 }}>Notes <span className="hint" style={{ padding: 0, textTransform: "none", letterSpacing: 0 }}>kept by the app — uploads never change them</span></b>
            <div style={{ display: "flex", gap: 6 }}>
              <textarea className="inp" rows={2} value={draft} placeholder="Add a note — e.g. Client called Dec 1: wants it done before the 20th" onChange={(e) => setDraft(e.target.value)} style={{ flex: 1, resize: "vertical" }} />
              <button className="btn st" data-primary="1" disabled={busy || !draft.trim()} onClick={async () => { await save({ add: draft }); setDraft(""); }}>Add</button>
            </div>
            {entries.map((e) => (
              <div key={e.at} style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "6px 8px", background: C.tile, borderRadius: 3 }}>
                <div style={{ flex: 1, whiteSpace: "pre-wrap", fontSize: 13 }}>{e.text}<div className="hint" style={{ padding: 0, fontSize: 11 }}>{e.by} · {when(e.at)}</div></div>
                <button className="btn" style={{ padding: "1px 6px" }} disabled={busy} title="Remove this note" onClick={() => { if (window.confirm("Remove this note?")) save({ removeAt: e.at }); }}>✕</button>
              </div>
            ))}
          </div>

          {/* SingleOps notes, folded */}
          <Fold title="SingleOps · Internal notes" text={j?.soInternal} />
          <Fold title="SingleOps · Crew notes" text={j?.soCrew} />
          {!j?.soInternal && !j?.soCrew && <Fold title="SingleOps notes" text={j?.notes || j?.note} />}

          {err && <div className="err">{err}</div>}
          {j && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <a className="btn st" href={singleOpsJobUrl(jobRef)} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Open in SingleOps ↗</a>
              <button className="btn st" style={{ borderColor: "#B388FF" }} onClick={() => setPurg(true)}>{j.paused ? "Purgatory…" : "⏸ Purgatory…"}</button>
              <button className="btn st" data-danger="1" onClick={() => setDel(true)}>🗑 Delete…</button>
            </div>
          )}
          {del && j && <DeleteConfirm j={j} onDelete={remove} onDone={() => { setDel(false); onClose(); }} />}
        </div>
      </div>
      {purg && j && <div onClick={(e) => e.stopPropagation()}><PurgatoryModal j={j} onPause={pause} onResume={resume} onClose={() => setPurg(false)} /></div>}
    </div>
  );
}
