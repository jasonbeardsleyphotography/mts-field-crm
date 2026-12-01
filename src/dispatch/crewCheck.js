/* ═══════════════════════════════════════════════════════════════════════════
   Does a crew suit a job? — shared by the Schedule and the Shop Board.
   A job's SingleOps tags are checked against the crew it's scheduled on:
     • equipment tags → the crew must have that kind of unit, and it must not
       be in the shop / tagged out
     • #2 / #3 / #4 PERSON → enough people on the crew that day
     • scheduling tags → things the office should cover when calling the client
     • gear tags → reminders of what to load
   Tags that don't matter here (PAPER INVOICE, OLD RATE…) are ignored.
   ═══════════════════════════════════════════════════════════════════════════ */

const norm = (t) => String(t || "").trim().toUpperCase().replace(/\s+/g, " ");

/** Equipment a tag needs: label + how to recognise a unit that provides it. */
// `what` = plain words for the "Tag → equipment" list the owner checks.
// `aerial` = one of the ways up the tree. A job tagged with several aerial
//   options can be done with ANY of them — unless it is also tagged
//   02 REQUIRED, then every aerial machine tagged is needed (owner, Nov 23).
//   Climbing / climbable / ground need no machine: every foreman can do them.
// `later` = a later stage of the job (stump grinding): grouped and shown, but a
//   tree crew is NOT expected to carry it, so it doesn't count against a crew.
/* A unit can also COUNT AS another kind (owner, Nov 30: Bridgette is a chip truck that can serve as a wood truck).
   Set per unit on the Equipment tab (asset.kinds); until it is edited, DEFAULT_ALSO applies. */
export const ALSO_KINDS = [
  { key: "WOOD", label: "Wood truck", checks: true },
  { key: "CHIP", label: "Chip truck", checks: false },      // SingleOps has no chip-truck tag: a label for now
  { key: "BUCKET", label: "Bucket truck", checks: true },
  { key: "LIFT", label: "Lift", checks: true },
  { key: "AVANT", label: "Avant", checks: true },
];
const DEFAULT_ALSO = { a15: ["WOOD", "CHIP"] };               // Bridgette (F550 chip truck)
export const alsoOf = (a) => (Array.isArray(a?.kinds) ? a.kinds : DEFAULT_ALSO[a?.id] || []);
const alsoIs = (a, k) => alsoOf(a).includes(k);

const NEEDS = [
  { tags: ["02 BUCKET"], label: "Bucket truck", what: "the bucket truck (F750 BUCKET)", aerial: true, ok: (a) => a.shape === "BUCKET" || /bucket/i.test(a.tag || "") || alsoIs(a, "BUCKET") },
  { tags: ["02 LIFT", "02 LIFT REGULAR"], label: "Lift", what: "any spider lift (CMC 83HD, 83HD+, 100HD)", aerial: true, ok: (a) => a.shape === "SPIDER" || alsoIs(a, "LIFT") },
  { tags: ["02 LIFT TALL!"], label: "Tall lift (CMC 100HD)", what: "the CMC 100HD — needed when tagged alone; with LIFT too it's preferred but an 83 ft lift can do it", ok: (a) => a.code === "100" || /100HD/i.test(a.name || "") },
  { tags: ["03 AVANT"], label: "Avant", what: "any Avant", ok: (a) => a.shape === "LOADER" || alsoIs(a, "AVANT") },
  { tags: ["03 AVANT_BIG"], label: "Big Avant (755i)", what: "the Avant 755i", ok: (a) => /755/.test(`${a.name} ${a.spec}`) },
  { tags: ["03 BIG CHIP"], label: "Big chipper (19XPC)", what: "a Bandit 19XPC", ok: (a) => /19XPC/i.test(a.name || "") },
  { tags: ["03 WOOD TRUCK"], label: "Wood truck", what: "a dump truck (WOOD TRUCK, RATTLIN LOG, the 2027 F750) — or any unit set to “also counts as: Wood truck” (Bridgette)", ok: (a) => a.cat === "DUMP TRUCK" || alsoIs(a, "WOOD") },
  { tags: ["03 CRANE"], label: "Crane", what: "not in the fleet — book one", ok: () => false, note: "not in the fleet — book one" },
  { tags: ["07 STUMPS", "07 STUMP CLEANUP"], label: "Stump grinder", what: "the Rayco grinder — a later stage, not needed on the tree crew", ok: (a) => a.shape === "GRINDER", later: true },
];
/* EDITABLE RULES (owner, Dec 1 — phase 3): the owner can change what any tag needs, per tag, on the
   "Tag → equipment" sheet. Stored on the server (mts-dispatch rules/tags, loaded by tagRules.js):
     { "<TAG>": { mode: "none" } }                      → no machine needed (any crew)
     { "<TAG>": { mode: "units", units: [ids], names: [..], label } } → any one of these units
   A tag with no entry follows the built-in rule above. Every check reads the EFFECTIVE list. */
let RULES = {};
let EFF = null;
export function setTagRules(r) { RULES = r && typeof r === "object" ? r : {}; EFF = null; }
export const tagRulesNow = () => RULES;
const shortTag = (t) => t.replace(/^\d\d\s+/, "");
const isAerialTag = (t) => /^02 /.test(t) && t !== "02 REQUIRED" && t !== "02 LIFT TALL!";
function needs() {
  if (EFF) return EFF;
  const out = [];
  NEEDS.forEach((n) => {
    const keep = n.tags.filter((t) => !RULES[t]);
    if (keep.length) out.push(keep.length === n.tags.length ? n : { ...n, tags: keep });
  });
  Object.entries(RULES).forEach(([t, r]) => {
    if (r?.mode !== "units") return;
    const base = NEEDS.find((n) => n.tags.includes(t));
    const ids = new Set(r.units || []);
    out.push({ tags: [t], label: r.label || base?.label || shortTag(t), custom: true, units: [...ids],
      what: (r.names || []).length ? `any of: ${r.names.join(", ")}` : "no unit picked yet — no crew fits",
      aerial: base ? !!base.aerial : isAerialTag(t), later: !!base?.later, ok: (a) => ids.has(a.id) });
  });
  return (EFF = out);
}
/** Aerial tags any crew can do: climbing / climbable / ground + any tag the owner set to "no machine". */
const freeAerial = () => [
  ...Object.keys(CREW_AERIAL).filter((t) => RULES[t]?.mode !== "units"),
  ...Object.entries(RULES).filter(([t, r]) => r?.mode === "none" && (isAerialTag(t) || NEEDS.some((n) => n.aerial && n.tags.includes(t)))).map(([t]) => t),
];
/** Aerial options that need no machine (every foreman can climb / work from the ground). */
const CREW_AERIAL = { "02 CLIMBING": "climbing", "02 CLIMBABLE": "climbable — a lift or bucket job a climber CAN do", "02 GROUND": "ground work" };
/** Tags with no machine of their own (shown on the "Tag → equipment" list). */
export const UNMAPPED_TAGS = {
  ...Object.fromEntries(Object.entries(CREW_AERIAL).map(([t, w]) => [t, `${w} — any crew (no machine)`])),
  "02 REQUIRED": "with several aerial tags: ALL of them are needed (e.g. LIFT + BUCKET + REQUIRED = both). Without it, any one will do.",
};
/** For the "Tag → equipment" list. */
export const TAG_RULES = NEEDS.map((n) => ({ tags: n.tags, label: n.label, what: n.what + (n.aerial ? " (or another aerial option tagged, unless REQUIRED)" : ""), later: !!n.later }));
/** The built-in rule for one tag (null = none), for the rules sheet. */
export function builtInRule(tag) {
  const n = NEEDS.find((x) => x.tags.includes(tag));
  if (n) return { label: n.label, what: n.what, aerial: !!n.aerial, later: !!n.later };
  if (CREW_AERIAL[tag]) return { label: "No machine", what: `${CREW_AERIAL[tag]} — any crew`, aerial: true, none: true };
  return null;
}
/** Every tag that has a rule (built in or the owner's). */
export const ruledTags = () => [...new Set([...NEEDS.flatMap((n) => n.tags), ...Object.keys(CREW_AERIAL), ...Object.keys(RULES)])];

/** Things to confirm with the client when the office calls to schedule (owner, Nov 25: only these). */
const CALLS = {
  "09 MUST BE HOME": "Client must be home — confirm they'll be there",
  "09 NEIGHBOR PERMISSION": "Neighbour's permission needed — confirm it's been given",
  "09 OBSTACLE": "Obstacle on site — ask the client to move it",
  "09 APPT. SCHEDULED": "Appointment already promised — keep to it",
  "09 PET WASTE": "Ask the client to clear pet waste",
  "09 SHORT": "Short job — can be paired with another nearby",
  "07 EXTRA NOTICE": "Client wants extra notice before the crew comes",
  "07 SCHEDULE (DATE)": "Client asked for a specific date",
  "07 SCHEDULE (DAY)": "Client asked for a specific day of the week",
};

/** Reminders of what to load. */
const GEAR = {
  "06 CABLE": "cabling kit", "06 EXTRA LADDER": "extra ladder", "06 EXTRA MATS": "extra ground mats", "06 GRCS": "GRCS rigging",
  "06 SANITIZE": "sanitizer for tools", "06 SHEARS": "shears", "06 WRAPTOR": "Wraptor",
};

const isDown = (a) => a.status === "shop" || a.status === "tagged";

/**
 * Check one job against one crew.
 * tags: the job's SingleOps tags; crew: { iron:[assetId], people:[personId] };
 * assets: id → asset (with spec); peopleOn: how many of the crew are working that day.
 */
export function checkJob(tags, crew, assets, peopleOn) {
  const T = (tags || []).map(norm);
  const units = (crew?.iron || []).map((id) => assets?.[id]).filter((a) => a && !a.del);
  const missing = [];
  const usable = (n) => units.filter(n.ok).some((u) => !isDown(u));
  const why = (n) => { const have = units.filter(n.ok); return !have.length ? (n.note || "not on this crew") : `${have[0].name} is broken`; };
  const NE = needs();
  const tagged = NE.filter((n) => !n.later && n.tags.some((t) => T.includes(t)));
  // LIFT + LIFT TALL! together = the tall lift is best, but a regular lift CAN do it (owner, Nov 24):
  // the tall lift becomes one more aerial option, and its absence only a soft note.
  const tallToo = T.includes("02 LIFT TALL!") && (T.includes("02 LIFT REGULAR") || T.includes("02 LIFT"));
  const isAerial = (n) => n.aerial || (tallToo && n.tags.includes("02 LIFT TALL!"));
  const prefer = [];
  if (tallToo) { const tall = NE.find((n) => n.tags.includes("02 LIFT TALL!")); if (tall && !usable(tall)) prefer.push("best with the tall lift (CMC 100HD) — an 83 ft lift can do it"); }
  // machines that are always needed when tagged
  tagged.filter((n) => !isAerial(n)).forEach((n) => { if (!usable(n)) missing.push({ label: n.label, why: why(n) }); });
  // aerial: any one option will do, unless 02 REQUIRED (then every machine tagged)
  const aer = tagged.filter(isAerial);
  if (aer.length) {
    if (T.includes("02 REQUIRED")) aer.forEach((n) => { if (!usable(n)) missing.push({ label: n.label, why: why(n) + " · REQUIRED" }); });
    else if (!freeAerial().some((t) => T.includes(t)) && !aer.some(usable))
      missing.push({ label: aer.map((n) => n.label).join(" or "), why: aer.length > 1 ? "none on this crew" : why(aer[0]) });
  }
  const size = T.map((t) => (t.match(/^#(\d) PERSON$/) || [])[1]).filter(Boolean).map(Number);
  // "#2 PERSON" + "#3 PERSON" on one job = either size will do (owner, Nov 24): the smallest counts
  const need = size.length ? Math.min(...size) : 0;
  const short = need && peopleOn != null && peopleOn < need ? { need, have: peopleOn } : null;
  const calls = T.filter((t) => CALLS[t]).map((t) => CALLS[t]);
  const gear = T.filter((t) => GEAR[t]).map((t) => GEAR[t]);
  return { missing, short, calls, gear, prefer, problems: missing.length + (short ? 1 : 0) };
}

/** One line per problem, for lists and tooltips. */
export function problemLines(name, r) {
  const out = r.missing.map((m) => `${name}: needs ${m.label} — ${m.why}`);
  if (r.short) out.push(`${name}: ${r.short.need}-person job, crew has ${r.short.have}`);
  return out;
}

/** The special equipment a job's tags call for (labels), in a fixed order. */
export const EQUIPMENT_ORDER = NEEDS.map((n) => n.label);
export const equipmentOrder = () => [...new Set(needs().map((n) => n.label))];
export function equipmentNeeds(tags) {
  const T = (tags || []).map(norm);
  return needs().filter((n) => n.tags.some((t) => T.includes(t))).map((n) => n.label);
}

/** Can this crew do this job today (equipment that works + enough people)? */
export function fitsCrew(tags, crew, assets, peopleOn) {
  return checkJob(tags, crew, assets, peopleOn).problems === 0;
}

/** The tags a crew can take on today: its working machines' tags, the no-machine aerial
    tags (every foreman climbs), and #N PERSON up to the people working. For "Find work". */
export function crewTags(crew, assets, peopleOn) {
  const units = (crew?.iron || []).map((id) => assets?.[id]).filter((a) => a && !a.del && !isDown(a));
  const out = [];
  needs().forEach((n) => { if (!n.later && units.some(n.ok)) n.tags.forEach((t) => out.push(t)); });
  freeAerial().forEach((t) => out.push(t));
  for (let k = 2; k <= Math.min(4, peopleOn || 0); k++) out.push(`#${k} PERSON`);
  return [...new Set(out)].sort((a, b) => a.localeCompare(b));
}
