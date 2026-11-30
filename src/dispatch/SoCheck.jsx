import { useEffect, useMemo, useState, useCallback } from "react";
import { C } from "./theme";
import { shopSchedRange } from "./shop/shopApi";
import { isoOf, addDays } from "./shop/ShopBoard.jsx";

/* ═══════════════════════════════════════════════════════════════════════════
   SINGLEOPS CHECK (owner, Nov 30) — a double check, not a planner.
   The app owns the future plan; SingleOps is the record of what got done. Each
   Visit export upload is compared with the plan (crews / foremen don't matter):
     A  Done in SingleOps, still on the plan for later days  → take those days off
     B  Planned days are over, SingleOps says not done        → carry to the next work
                                                                day / back to the list
     C  On the plan, but SingleOps has no matching date       → enter / fix it in SingleOps
                                                                (copyable list)
     D  Scheduled in SingleOps, not on the plan               → for your information
   Nothing changes without a tap; every change goes through the Schedule's Undo.
   "Fine as is" hides an item on this device until something about it changes.
   TO SWITCH THE WHOLE THING OFF: set ENABLED to false.
   ═══════════════════════════════════════════════════════════════════════════ */
const ENABLED = true;

const DISMISS_KEY = "mts-socheck-dismissed";
const DN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const nice = (d) => { if (!d) return ""; const x = new Date(d + "T12:00:00"); return `${DN[x.getDay()]} ${x.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`; };
const nextWork = (d) => { const x = new Date(d + "T12:00:00"); while (x.getDay() === 0 || x.getDay() === 6) x.setDate(x.getDate() + 1); return isoOf(x); };
const loadDismissed = () => { try { return JSON.parse(localStorage.getItem(DISMISS_KEY) || "{}"); } catch { return {}; } };

/** The plan for the last 2 weeks and the next 4: ref → { days, crew, e } */
async function loadPlan(today) {
  const from = isoOf(addDays(new Date(today + "T12:00:00"), -14));
  const mid = isoOf(addDays(new Date(today + "T12:00:00"), 17));
  const recs = { ...(await shopSchedRange(from, 31)), ...(await shopSchedRange(mid, 14)) };
  const plan = {};
  Object.keys(recs).sort().forEach((d) => Object.entries(recs[d]?.assign || {}).forEach(([ref, a]) => {
    if (!a?.crew || ref.startsWith("_")) return;
    const p = (plan[ref] = plan[ref] || { days: [], crew: a.crew, e: { ...a } });
    p.days.push(d);
  }));
  Object.values(plan).forEach((p) => { p.days.sort(); p.e = { ...p.e, days: p.e.days && p.e.days.length ? p.e.days : p.days }; });
  return plan;
}

export function compare({ plan, data, allJobs, today }) {
  if (!data) return { A: [], B: [], C: [], D: [] };
  const asOf = data.asOf || today;                  // the day of the upload: before it = the past
  const active = new Map((allJobs || []).map((j) => [j.ref, j]));
  const doneOn = {}; Object.entries(data.history || {}).forEach(([r, h]) => { if (h.done) doneOn[r] = h.done; });
  const name = (r) => active.get(r)?.name || data.history?.[r]?.name || (plan[r]?.e.label || r).replace(/ #.*$/, "");
  const A = [], B = [], C = [], D = [];
  const twoWeeksAgo = isoOf(addDays(new Date(today + "T12:00:00"), -14));
  for (const [ref, p] of Object.entries(plan)) {
    const later = p.days.filter((d) => d >= asOf);
    const last = p.days[p.days.length - 1];
    if (doneOn[ref] && !active.has(ref)) {
      if (later.length) A.push({ key: `A|${ref}|${doneOn[ref]}`, ref, name: name(ref), p, from: later[0], text: `Done in SingleOps ${nice(doneOn[ref])} — still on your plan ${later.map(nice).join(", ")}` });
      continue;
    }
    const j = active.get(ref);
    if (!j) continue;                                 // not in the export (deleted here, or not a backlog visit)
    if (last < asOf && last >= twoWeeksAgo) {
      B.push({ key: `B|${ref}|${last}`, ref, name: name(ref), p, text: `Planned ${p.days.length > 1 ? `${nice(p.days[0])} – ${nice(last)}` : nice(last)} — not marked done in SingleOps${j.hrs != null ? ` (${Math.round(j.hrs * 10) / 10} hrs left)` : ""}` });
      continue;
    }
    if (later.length) {
      const s = j.soStart, e = j.soStop || j.soStart;
      const overlap = s && p.days.some((d) => d >= s && d <= e);
      if (!overlap) C.push({ key: `C|${ref}|${p.days[0]}|${s || "-"}`, ref, name: name(ref), p, town: j.town,
        text: `Your plan: ${p.days.length > 1 ? `${nice(p.days[0])} – ${nice(last)}` : nice(p.days[0])} · SingleOps: ${s ? (e && e !== s ? `${nice(s)} – ${nice(e)}` : nice(s)) : "not scheduled"}` });
    }
  }
  for (const j of allJobs || []) {
    if (plan[j.ref] || j.stumpOnly || !j.soStart) continue;
    if ((j.soStop || j.soStart) < asOf) continue;
    if (/stump|grind|clean/i.test(j.soWho || "")) continue;
    D.push({ key: `D|${j.ref}|${j.soStart}`, ref: j.ref, name: j.name, text: `Scheduled in SingleOps ${j.soStop && j.soStop !== j.soStart ? `${nice(j.soStart)} – ${nice(j.soStop)}` : nice(j.soStart)}${j.soWho ? ` (${j.soWho})` : ""} — not on your plan` });
  }
  return { A, B, C, D, asOf };
}

function Row({ x, crewName, busy, onDismiss, children }) {
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "6px 8px", background: C.tile, borderRadius: 3 }}>
      <div style={{ flex: 1, minWidth: 220 }}>
        <b>{x.name}</b> <span className="hint" style={{ padding: 0 }}>#{x.ref}{x.p ? ` · ${crewName(x.p.crew)}` : ""}</span>
        <div style={{ fontSize: 12, color: C.inkDim }}>{x.text}</div>
      </div>
      {children}
      <button className="chip st" disabled={busy} onClick={() => onDismiss([x.key])} title="Hide this until something about it changes">Fine as is</button>
    </div>
  );
}
function Group({ title, sub, list, bulk, crewName, busy, onDismiss, actions }) {
  if (!list.length) return null;
  return (
    <div style={{ display: "grid", gap: 5 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <b className="st" style={{ fontSize: 13 }}>{title} · {list.length}</b>
        <span className="hint" style={{ padding: 0 }}>{sub}</span>
        <span style={{ flex: 1 }} />{bulk}
      </div>
      {list.map((x) => <Row key={x.key} x={x} crewName={crewName} busy={busy} onDismiss={onDismiss}>{actions ? actions(x) : null}</Row>)}
    </div>
  );
}

export default function SoCheck({ data, allJobs, today, onTakeOff, onCarry, onBackToList, crewName }) {
  const [plan, setPlan] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(loadDismissed);
  const [copied, setCopied] = useState(false);
  const reload = useCallback(async () => { try { setPlan(await loadPlan(today)); } catch { /* try again on next open */ } }, [today]);
  useEffect(() => { if (ENABLED && data) reload(); }, [data, reload]);
  const res = useMemo(() => (plan && data ? compare({ plan, data, allJobs, today }) : null), [plan, data, allJobs, today]);
  if (!ENABLED || !data || !res) return null;

  const live = (list) => list.filter((x) => !dismissed[x.key]);
  const A = live(res.A), B = live(res.B), Cc = live(res.C), D = live(res.D);
  const n = A.length + B.length + Cc.length + D.length;
  const dismiss = (keys) => { const nx = { ...dismissed }; keys.forEach((k) => { nx[k] = Date.now(); }); setDismissed(nx); try { localStorage.setItem(DISMISS_KEY, JSON.stringify(nx)); } catch {} };
  const run = async (fn) => { setBusy(true); try { await fn(); } finally { await reload(); setBusy(false); } };
  const carryDay = nextWork(today >= (res.asOf || today) ? today : res.asOf);
  const uploaded = data.asOf ? nice(data.asOf) : "the last upload";

  const copyC = async () => {
    const lines = Cc.map((x) => `${x.name} (#${x.ref})${x.town ? `, ${x.town}` : ""}: ${x.text}`);
    try { await navigator.clipboard.writeText(`To enter / fix in SingleOps:\n${lines.join("\n")}`); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch {}
  };

  return (
    <>
      <button className="btn st" onClick={() => { setOpen(true); reload(); }} data-primary={n ? 1 : 0}
              title={`Your plan compared with the SingleOps upload of ${uploaded}`}
              style={n ? { borderColor: C.amber, color: "#f0c050" } : undefined}>
        {n ? `⚑ SingleOps check · ${n}` : "✓ Matches SingleOps"}
      </button>
      {open && (
        <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(0,0,0,.6)", display: "grid", placeItems: "center", padding: 14 }}>
          <div className="card" onClick={(e) => e.stopPropagation()} style={{ width: "min(900px, 100%)", maxHeight: "88vh", overflow: "auto" }}>
            <div className="card-h st" style={{ position: "sticky", top: 0, background: C.panel, zIndex: 1 }}>
              SingleOps check<span className="hint" style={{ padding: 0, textTransform: "none", letterSpacing: 0 }}>your plan vs. the SingleOps upload of {uploaded}</span>
              <span className="spacer" style={{ flex: 1 }} /><button className="chip st" onClick={() => setOpen(false)}>✕</button>
            </div>
            <div className="card-b" style={{ display: "grid", gap: 14 }}>
              {n === 0 && <div className="hint" style={{ padding: 0 }}>Everything on your plan matches SingleOps. (Upload a fresh Visit export on Schedule → Backlog to check again.)</div>}
              <Group title="Done — still planned later" sub="finished in SingleOps; the later days can come off" list={A} crewName={crewName} busy={busy} onDismiss={dismiss}
                     actions={(x) => <button className="btn st" disabled={busy} onClick={() => run(() => onTakeOff(x.ref, x.from, x.p.e))}>Take {x.p.days.filter((d) => d >= x.from).length > 1 ? "those days" : "it"} off</button>}
                     bulk={A.length > 1 && <button className="btn st" disabled={busy} onClick={() => run(async () => { for (const x of A) await onTakeOff(x.ref, x.from, x.p.e); })}>Take all off</button>} />
              <Group title="Planned, not done" sub="the planned days are over but SingleOps doesn't show it finished" list={B} crewName={crewName} busy={busy} onDismiss={dismiss}
                     actions={(x) => <>
                       <button className="btn st" data-primary="1" disabled={busy} onClick={() => run(() => onCarry(x.ref, x.p.days[0], carryDay, x.p.crew, x.p.e))}>Carry to {nice(carryDay)}</button>
                       <button className="btn st" disabled={busy} onClick={() => run(() => onBackToList(x.ref, x.p.days[0], x.p.e))}>Back to the job list</button>
                     </>}
                     bulk={B.length > 1 && <button className="btn st" disabled={busy} onClick={() => run(async () => { for (const x of B) await onCarry(x.ref, x.p.days[0], carryDay, x.p.crew, x.p.e); })}>Carry all to {nice(carryDay)}</button>} />
              <Group title="Not in SingleOps on that date" sub="enter or fix these in SingleOps" list={Cc} crewName={crewName} busy={busy} onDismiss={dismiss}
                     bulk={<button className="btn st" onClick={copyC}>{copied ? "Copied ✓" : "Copy list"}</button>} />
              <Group title="In SingleOps, not on your plan" sub="for your information" list={D} crewName={crewName} busy={busy} onDismiss={dismiss} />
              <div className="hint" style={{ padding: 0 }}>Crews don't matter here — only whether the job was done when your plan said. Changes go through Undo. “Fine as is” hides an item on this device until it changes.</div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
