import { useEffect, useState } from "react";
import { api } from "./api";
import { setTagRules } from "./crewCheck";

/* The owner's Tag → equipment rules (phase 3), one shared copy for every screen.
   loadTagRules() runs once when Dispatch opens; useTagRules() gives a version number that
   changes whenever the rules do, so lists that check jobs against crews can recompute. */
let rules = {}, version = 0, loaded = false, loading = null;
const subs = new Set();
const emit = () => { version++; setTagRules(rules); subs.forEach((f) => f(version)); };
export function loadTagRules() {
  if (loading) return loading;
  loading = api("tagrules").then((r) => { rules = r.rules || {}; loaded = true; emit(); }).catch(() => { loaded = true; }).finally(() => { loading = null; });
  return loading;
}
export const tagRulesLoaded = () => loaded;
/** rule = { mode: "none" } | { mode: "units", units, names, label } | null (back to the built-in rule). */
export async function saveTagRule(tag, rule) {
  const r = await api("tagrules", { method: "POST", body: { tag, rule } });
  rules = r.rules || {}; emit();
  return rules;
}
export function useTagRules() {
  const [v, setV] = useState(version);
  useEffect(() => { subs.add(setV); if (!loaded) loadTagRules(); return () => subs.delete(setV); }, []);
  return { rules, version: v };
}
