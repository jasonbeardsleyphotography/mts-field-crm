import { useMemo, useState, useRef, useEffect } from "react";
import { C } from "./theme";
import { useBacklog } from "./useBacklog";
import { jobColor } from "./backlogModel";
import { openJobCard } from "./jobNotes";

/* "Client on the phone?" (owner, Dec 1) — one search box in the Dispatch bar, on every tab:
   name, phone (any format), street, town or job number → the job card. The backlog is
   only loaded once someone starts typing. */
function Results({ q, onPick }) {
  const { allJobs, data } = useBacklog();
  const hits = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const dq = q.replace(/\D/g, "");
    const score = (j) => {
      const hay = `${j.name} ${j.ref} ${j.addr || ""} ${j.town || ""}`.toLowerCase();
      const phoneHit = dq.length >= 4 && String(j.phone || "").replace(/\D/g, "").includes(dq);
      if (phoneHit) return 3;
      if (!words.every((w) => hay.includes(w))) return 0;
      return j.ref === q.trim() ? 4 : j.name.toLowerCase().startsWith(words[0]) ? 2 : 1;
    };
    return allJobs.map((j) => [j, score(j)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || (b[0].days || 0) - (a[0].days || 0)).slice(0, 10).map(([j]) => j);
  }, [allJobs, q]);
  if (data === undefined) return <div className="hint" style={{ padding: 10 }}>Loading the backlog…</div>;
  if (!hits.length) return <div className="hint" style={{ padding: 10 }}>No job matches “{q}”. (Finished jobs leave the backlog.)</div>;
  return hits.map((j) => (
    <button key={j.ref} onMouseDown={(e) => { e.preventDefault(); onPick(j.ref); }}
            style={{ display: "flex", gap: 8, alignItems: "baseline", width: "100%", textAlign: "left", padding: "7px 10px", borderLeft: `4px solid ${jobColor(j)}`, borderBottom: `1px solid ${C.edgeSoft}` }}>
      <b style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{j.name}</b>
      <span className="mono hint" style={{ padding: 0 }}>#{j.ref}</span>
      <span className="hint" style={{ padding: 0, whiteSpace: "nowrap" }}>{j.town} · {Math.round(j.days || 0)}d</span>
    </button>
  ));
}

export default function ClientSearch() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    const k = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); box.current?.focus(); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, []);
  return (
    <div style={{ position: "relative", flex: "0 1 300px", minWidth: 180 }}>
      <input ref={box} className="inp" value={q} placeholder="🔎 Find a client — name, phone, street, job #" title="Ctrl+K"
             onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
             onKeyDown={(e) => { if (e.key === "Escape") { setQ(""); e.currentTarget.blur(); } }}
             style={{ padding: "5px 10px", fontSize: 12.5 }} />
      {open && q.trim().length >= 2 && (
        <div className="card" style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, width: "min(460px, 92vw)", zIndex: 60, maxHeight: "60vh", overflow: "auto", boxShadow: "0 10px 30px rgba(0,0,0,.5)" }}>
          <Results q={q.trim()} onPick={(ref) => { openJobCard(ref); setOpen(false); }} />
        </div>
      )}
    </div>
  );
}
