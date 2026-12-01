import { useEffect, useState } from "react";
import { loadTemplateRecipes, saveTemplateRecipes } from "./driveSync";

/* ═══════════════════════════════════════════════════════════════════════════
   MTS — Template recipes (owner, Dec 1)
   ───────────────────────────────────────────────────────────────────────────
   Each SingleOps proposal template's USUAL line items, set once by the owner
   ("★ Save as usual items" on a template block). Picking that template on a
   card then adds those line items straight away, waiting for the tree /
   location / qty. { "<template name>": { items: [catalog names], at } }.
   Kept on this device (localStorage, NOT under the mts-field- prefix) and in
   the owner's Drive ("template-recipes.json"), merged newest-per-template so
   the phone and the laptop share them.
   ═══════════════════════════════════════════════════════════════════════════ */

const LS = "mts-tpl-recipes";
const read = () => { try { return JSON.parse(localStorage.getItem(LS) || "{}") || {}; } catch { return {}; } };
let recipes = read();
let pulled = false, pulling = null;
const subs = new Set();
const emit = () => { try { localStorage.setItem(LS, JSON.stringify(recipes)); } catch {} subs.forEach((f) => f(recipes)); };
const merge = (a = {}, b = {}) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) if (v && (!out[k] || (v.at || 0) > (out[k].at || 0))) out[k] = v;
  return out;
};

function pull(token) {
  if (pulled || pulling || !token) return pulling;
  pulling = loadTemplateRecipes(token)
    .then((remote) => { pulled = true; if (remote) { recipes = merge(recipes, remote); emit(); } })
    .catch(() => {})
    .finally(() => { pulling = null; });
  return pulling;
}

/** The recipes, kept current; pulls the Drive copy once per session. */
export function useTemplateRecipes(token) {
  const [r, setR] = useState(recipes);
  useEffect(() => { subs.add(setR); pull(token); return () => subs.delete(setR); }, [token]);
  return r;
}

/** Set (or clear, with []) a template's usual items, here and in Drive. */
export async function setTemplateRecipe(token, name, items) {
  recipes = { ...recipes, [name]: { items: [...new Set(items.filter(Boolean))], at: Date.now() } };
  emit();
  if (!token) return;
  try {
    const remote = await loadTemplateRecipes(token).catch(() => null);
    recipes = merge(remote || {}, recipes);
    emit();
    await saveTemplateRecipes(token, recipes);
  } catch {}
}
