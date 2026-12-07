/* ═══════════════════════════════════════════════════════════════════════════
   MTS — SingleOps Catalog Reference
   ───────────────────────────────────────────────────────────────────────────
   Exported from SingleOps (item groups export). Used by OnsiteWindow's Line
   Items feature to match extracted field notes against Jason's REAL SingleOps
   catalog instead of made-up categories, and by the Job Tags picker to apply
   the same per-job tags Jason uses in SingleOps. Re-export and hand this file
   to Claude to regenerate whenever the catalog changes meaningfully.
   ═══════════════════════════════════════════════════════════════════════════ */

// The item groups, by operation (GTC / PHC / LC) — see singleOpsGroups.js (owner, Dec 7). SINGLEOPS_ITEMS is every
// group of every operation (used where the operation isn't known: old rows not on a template, name matching);
// itemsForCat(cat) is what a template of that operation offers.
import { SINGLEOPS_GROUPS } from "./singleOpsGroups";
export { SINGLEOPS_GROUPS };
export const SINGLEOPS_ITEMS = [...new Set(Object.values(SINGLEOPS_GROUPS).flat())];
export const itemsForCat = (cat) => SINGLEOPS_GROUPS[cat] || SINGLEOPS_ITEMS;

// Per-JOB tags (not per-line-item) — equipment, crew size, access/site conditions,
// scheduling flags, season, and staff markers applied once to the whole job in
// SingleOps. Same names and colour groups as SingleOps' own tag list, in its
// order, so the tap-to-select picker reads like the screen it mirrors.
export const SINGLEOPS_JOB_TAG_GROUPS = {
  "crew": "Crew size",
  "02": "Access",
  "02r": "Required",
  "03": "Equipment",
  "04": "Utility lines",
  "05": "Site conditions",
  "06": "Gear",
  "07u": "Urgent",
  "07": "Scheduling",
  "07s": "Stumps",
  "08": "Season",
  "09": "On site",
  "10c": "Call back",
  "10b": "Billing",
  "phc": "PHC",
  "adj": "Adjust",
  "staff": "Staff"
};
// Dot colour per group (SingleOps' tag colours).
export const SINGLEOPS_JOB_TAG_COLORS = {
  "crew": "#ff1f8f",
  "02": "#33cc33",
  "02r": "#10e0a0",
  "03": "#a0522d",
  "04": "#ffe600",
  "05": "#ff4a12",
  "06": "#1f9e1f",
  "07u": "#ff38e0",
  "07": "#9a00d6",
  "07s": "#880088",
  "08": "#9c9c1c",
  "09": "#1f3dff",
  "10c": "#f07070",
  "10b": "#b0605a",
  "phc": "#7090b0",
  "adj": "#ffffff",
  "staff": "#0a8a8a"
};
export const SINGLEOPS_JOB_TAGS = [
  {
    "tag": "#2 PERSON",
    "group": "crew"
  },
  {
    "tag": "#3 PERSON",
    "group": "crew"
  },
  {
    "tag": "#4 PERSON",
    "group": "crew"
  },
  {
    "tag": "02 BUCKET",
    "group": "02"
  },
  {
    "tag": "02 CLIMBABLE",
    "group": "02"
  },
  {
    "tag": "02 CLIMBING",
    "group": "02"
  },
  {
    "tag": "02 GROUND",
    "group": "02"
  },
  {
    "tag": "02 LIFT REGULAR",
    "group": "02"
  },
  {
    "tag": "02 LIFT TALL!",
    "group": "02"
  },
  {
    "tag": "02 REQUIRED",
    "group": "02r"
  },
  {
    "tag": "03 AVANT",
    "group": "03"
  },
  {
    "tag": "03 AVANT_BIG",
    "group": "03"
  },
  {
    "tag": "03 BIG CHIP",
    "group": "03"
  },
  {
    "tag": "03 CRANE",
    "group": "03"
  },
  {
    "tag": "03 WOOD TRUCK",
    "group": "03"
  },
  {
    "tag": "04 LINE DROP",
    "group": "04"
  },
  {
    "tag": "04 PRIMARY",
    "group": "04"
  },
  {
    "tag": "04 SECONDARY",
    "group": "04"
  },
  {
    "tag": "04 SERVICE",
    "group": "04"
  },
  {
    "tag": "05 HELICOPTER",
    "group": "05"
  },
  {
    "tag": "05 IRRIGATION",
    "group": "05"
  },
  {
    "tag": "05 LIGHTING",
    "group": "05"
  },
  {
    "tag": "05 PARKING",
    "group": "05"
  },
  {
    "tag": "05 POISON IVY",
    "group": "05"
  },
  {
    "tag": "05 SEPTIC",
    "group": "05"
  },
  {
    "tag": "05 TRAFFIC",
    "group": "05"
  },
  {
    "tag": "06 BIG SAW (880)",
    "group": "06"
  },
  {
    "tag": "06 CABLE",
    "group": "06"
  },
  {
    "tag": "06 EXTRA LADDER",
    "group": "06"
  },
  {
    "tag": "06 EXTRA MATS",
    "group": "06"
  },
  {
    "tag": "06 GRCS",
    "group": "06"
  },
  {
    "tag": "06 SANITIZE",
    "group": "06"
  },
  {
    "tag": "06 SHEARS",
    "group": "06"
  },
  {
    "tag": "06 WRAPTOR",
    "group": "06"
  },
  {
    "tag": "07 **EMERGENCY**",
    "group": "07u"
  },
  {
    "tag": "07 **PRIORITY**",
    "group": "07u"
  },
  {
    "tag": "07 *PARTIAL*",
    "group": "07u"
  },
  {
    "tag": "07 *STORM*",
    "group": "07u"
  },
  {
    "tag": "07 ADJACENT",
    "group": "07"
  },
  {
    "tag": "07 CHECK NOTES",
    "group": "07"
  },
  {
    "tag": "07 DRY/FROZEN",
    "group": "07"
  },
  {
    "tag": "07 EOD",
    "group": "07"
  },
  {
    "tag": "07 Extra Notice",
    "group": "07"
  },
  {
    "tag": "07 MIDDAY DUMP",
    "group": "07"
  },
  {
    "tag": "07 PREVIEW",
    "group": "07"
  },
  {
    "tag": "07 SCHEDULE (Date)",
    "group": "07"
  },
  {
    "tag": "07 SCHEDULE (Day)",
    "group": "07"
  },
  {
    "tag": "07 STUMP CLEANUP",
    "group": "07s"
  },
  {
    "tag": "07 STUMPS",
    "group": "07s"
  },
  {
    "tag": "08 FALL",
    "group": "08"
  },
  {
    "tag": "08 OAK",
    "group": "08"
  },
  {
    "tag": "08 OAK 2027",
    "group": "08"
  },
  {
    "tag": "08 SPRING",
    "group": "08"
  },
  {
    "tag": "08 SUMMER",
    "group": "08"
  },
  {
    "tag": "08 WINTER",
    "group": "08"
  },
  {
    "tag": "09 APPT. SCHEDULED",
    "group": "09"
  },
  {
    "tag": "09 MUST BE HOME",
    "group": "09"
  },
  {
    "tag": "09 NEIGHBOR PERMISSION",
    "group": "09"
  },
  {
    "tag": "09 OBSTACLE",
    "group": "09"
  },
  {
    "tag": "09 PAPER INVOICE",
    "group": "09"
  },
  {
    "tag": "09 PET WASTE",
    "group": "09"
  },
  {
    "tag": "09 SHORT",
    "group": "09"
  },
  {
    "tag": "10 *CALL BACK*",
    "group": "10c"
  },
  {
    "tag": "10 OLD RATE",
    "group": "10b"
  },
  {
    "tag": "99 PHC 2027",
    "group": "phc"
  },
  {
    "tag": "99 PHC 2028",
    "group": "phc"
  },
  {
    "tag": "ADJUST",
    "group": "adj"
  },
  {
    "tag": "Liz",
    "group": "staff"
  },
  {
    "tag": "Max",
    "group": "staff"
  },
  {
    "tag": "Sarah - Off",
    "group": "staff"
  },
  {
    "tag": "Sarah - On",
    "group": "staff"
  }
];
/** Colour for a tag name (falls back to a neutral grey for tags no longer in the list). */
export function jobTagColor(tag) {
  const t = SINGLEOPS_JOB_TAGS.find(x => x.tag === tag);
  return (t && SINGLEOPS_JOB_TAG_COLORS[t.group]) || "#8e9bb7";
}


// Proposal templates, picked per visit in the onsite card's TEMPLATE section.
// Grouped GTC (general tree care) / PHC (plant health care) / LC (lawn care).
export const SINGLEOPS_TEMPLATES = {
  GTC: [
    "01GTC:RMVL",
    "01GTC:RMVL Existing Debris",
    "01GTC:RMVL Without Wood",
    "01GTC:RMVL/GRND",
    "01GTC:RMVL/GRND/DEBRIS",
    "01GTC:RMVL/GRND/DEBRIS/SEED",
    "01GTC:Stump300",
    "01GTC:Stump50",
    "02GTC:Clearance",
    "02GTC:Rejuvination",
    "02GTC:Restoration",
    "02GTC:Risk",
    "02GTC:Shape",
    "02GTC:Shear",
    "02GTC:Structural",
    "03GTC:Emergency Service",
    "03GTC:HMI",
    "03GTC:Priority Service",
  ],
  PHC: [
    "PHC - Blank",
    "PHC - Boxwood4",
    "PHC - BTM4",
    "PHC - Canker",
    "PHC - Disease3",
    "PHC - Needlecast3",
    "TICK + MOSQUITO - MARCH - NOV",
    "TICK + MOSQUITO - MAY - SEPTEMBER",
  ],
  LC: [
    "LC 6 + A&C",
    "LC Pesticide Free",
  ],
};

/** SingleOps' global search for a job number — opens straight onto the job. */
export const singleOpsJobUrl = (jn) =>
  `https://app.singleops.com/search/full_global_search?search_string=${encodeURIComponent(String(jn || "").trim())}`;
