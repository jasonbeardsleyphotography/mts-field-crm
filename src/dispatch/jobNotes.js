import { useEffect, useState } from "react";
import { api } from "./api";

/* Job notes the app keeps (owner, Dec 1): date limits, how to let the client know, and a running list
   of notes. One shared copy for every screen; refreshed every 30 s so another person's notes show up.
   Server: /api/dispatch/jobnotes (mts-dispatch jobs/notes). */
let notes = {}, loaded = false, loading = null, timer = null;
const subs = new Set();
const emit = () => subs.forEach((f) => f(notes));
async function load() {
  if (loading) return loading;
  loading = api("jobnotes").then((r) => { notes = r.notes || {}; loaded = true; emit(); }).catch(() => {}).finally(() => { loading = null; });
  return loading;
}
export function useJobNotes() {
  const [n, setN] = useState(notes);
  useEffect(() => {
    subs.add(setN);
    if (!loaded) load();
    if (!timer) timer = setInterval(() => { if (!document.hidden && subs.size) load(); }, 30000);
    return () => { subs.delete(setN); if (!subs.size && timer) { clearInterval(timer); timer = null; } };
  }, []);
  return n;
}
/** Change date limits / notify (set), add a note (add), or remove one (removeAt). */
export async function saveJobNote(ref, { set, add, removeAt } = {}) {
  const r = await api("jobnotes", { method: "POST", body: { ref, set, add, removeAt } });
  notes = r.notes || notes; emit();
  return notes[ref];
}

const DN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const nice = (d) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
/** Short badges for a job row: "not before Dec 10", "done by Dec 20", "Tue/Thu only". */
export function noteBadges(n) {
  if (!n) return [];
  const out = [];
  if (n.notBefore) out.push(`not before ${nice(n.notBefore)}`);
  if (n.doneBy) out.push(`done by ${nice(n.doneBy)}`);
  if (n.days?.length && n.days.length < 5) out.push(`${n.days.map((d) => DN[d]).join("/")} only`);
  return out;
}
/** Problems with doing the job on this day, from its date limits (empty = fine). */
export function dateIssues(n, iso) {
  if (!n || !iso) return [];
  const out = [];
  if (n.notBefore && iso < n.notBefore) out.push(`not before ${nice(n.notBefore)}`);
  if (n.doneBy && iso > n.doneBy) out.push(`was due by ${nice(n.doneBy)}`);
  const wd = new Date(iso + "T12:00:00").getDay();
  if (n.days?.length && !n.days.includes(wd)) out.push(`${n.days.map((d) => DN[d]).join("/")} only`);
  return out;
}

/* Open the job card from anywhere: openJobCard(ref). DispatchApp shows it. */
const cardSubs = new Set();
export const openJobCard = (ref) => cardSubs.forEach((f) => f(ref));
export function useJobCardRequests() {
  const [ref, setRef] = useState(null);
  useEffect(() => { cardSubs.add(setRef); return () => cardSubs.delete(setRef); }, []);
  return [ref, setRef];
}
