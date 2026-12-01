import { useEffect, useState } from "react";
import { api } from "./api";

/* SAVED FILTER VIEWS, SHARED (owner's list, Dec 1): one list on the server (mts-dispatch views/shared) for everyone
   using Dispatch, instead of one per device. Views saved on a device before this are moved up once
   (`mts-sched-views` → server; `mts-sched-views-moved` marks it done). */
let views = [], loaded = false, loading = null;
const subs = new Set();
const emit = () => subs.forEach((f) => f(views));
const OLD_KEY = "mts-sched-views";
const MOVED_KEY = "mts-sched-views-moved";
async function load() {
  if (loading) return loading;
  loading = (async () => {
    try {
      views = (await api("views")).views || [];
      let old = [];
      try { if (!localStorage.getItem(MOVED_KEY)) old = JSON.parse(localStorage.getItem(OLD_KEY) || "[]"); } catch {}
      for (const v of old) {
        if (v?.name && !views.some((x) => x.name === v.name)) views = (await api("views", { method: "POST", body: { save: { name: v.name, f: v.f, sort: v.sort } } })).views || views;
      }
      try { localStorage.setItem(MOVED_KEY, "1"); } catch {}
      loaded = true; emit();
    } catch { /* offline: keep what we had */ }
  })().finally(() => { loading = null; });
  return loading;
}
export function useSharedViews() {
  const [v, setV] = useState(views);
  useEffect(() => { subs.add(setV); if (!loaded) load(); return () => subs.delete(setV); }, []);
  return v;
}
export async function saveView(name, f, sort) {
  views = (await api("views", { method: "POST", body: { save: { name, f, sort } } })).views || views; emit();
}
export async function dropView(id) {
  views = (await api("views", { method: "POST", body: { remove: id } })).views || views; emit();
}
