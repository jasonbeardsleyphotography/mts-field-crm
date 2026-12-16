/* ═══════════════════════════════════════════════════════════════════════════
   MTS Dispatch · SCHEDULE — the Backlog planner (owner, Dec 4: "all of GTC Backlog lives inside the Schedule tab").
   Built from the sandbox the owner designed (Find work · Purgatory · Wait List · Stumps · Planning). Its own page
   (/dispatch/schedule) because the site forbids framing. Shares the Dispatch sign-in.
   STORAGE: the parsed reports ("model") and everyone's changes ("edits") live on the server
   (/api/dispatch/planner…). A change is sent as (section, key) pairs and merged onto a strong read there, so two people
   working on different jobs never overwrite each other. Filters, OSH/SH and the Stumps switch stay per device.
   ═══════════════════════════════════════════════════════════════════════════ */
import * as XLSX from "xlsx";
import GEO from "./geo.json";
/* The owner's zip → town / rep / zone list (sent Dec 6, 192 zips; zone "Give Extra Time" = outlying, rep "… - Check before
   Booking"). Built in, so zones never depend on the workbook: it wins over an uploaded Zones sheet, and hand edits in
   Planning → Zones (edits.zones) win over it. zones.json = { zip: [town, rep, zone] }. */
import ZIP_LIST from "./zones.json";
import ALL_TAGS from "./alltags.json";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
const builtinZones = Object.fromEntries(Object.entries(ZIP_LIST).map(([z, [town, rep, zone]]) => [z, { town, rep, zone }]));

const API = (p, opt = {}) => fetch(`/api/dispatch/${p}`, { credentials: "same-origin", ...opt, headers: { "Content-Type": "application/json", ...(opt.headers || {}) } })
  .then(async (r) => { const t = await r.text(); let j = {}; try { j = t ? JSON.parse(t) : {}; } catch {} if (!r.ok) { const e = new Error(j.error || `HTTP ${r.status}`); e.status = r.status; throw e; } return j; });
let ME = null;                       // who is signed in (for "by" on history lines)
let SERVER = {};                     // the last copy of the edits the server confirmed
let MODEL_AT = null;
const clone = (o) => JSON.parse(JSON.stringify(o ?? null));
const isMap = (v) => v && typeof v === "object" && !Array.isArray(v);
function diffOps(from, to) {
  const ops = [];
  for (const s of new Set([...Object.keys(from || {}), ...Object.keys(to || {})])) {
    const a = (from || {})[s], b = (to || {})[s];
    if (isMap(a) || isMap(b)) {
      for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
        const x = (a || {})[k], y = (b || {})[k];
        if (JSON.stringify(x ?? null) !== JSON.stringify(y ?? null)) ops.push({ s, k, v: y ?? null });
      }
    } else if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) ops.push({ s, k: null, v: b ?? null });
  }
  return ops;
}
let saveChain = Promise.resolve(), saveFailed = false;
function queueSave() {
  const ops = diffOps(SERVER, edits); if (!ops.length) return;
  SERVER = clone(edits);
  saveChain = saveChain.then(() => API("planner/edit", { method: "POST", body: JSON.stringify({ ops }) }))
    .then(() => { if (saveFailed) { saveFailed = false; showSave(""); } })
    .catch((e) => { saveFailed = true; SERVER = {}; showSave(`Not saved (${e.message}) — your change is kept on this screen; it will be sent again with the next change.`); });
}
const showSave = (t) => { const el = document.getElementById("saveMsg"); if (el) { el.textContent = t; el.hidden = !t; } };
/* model on the server holds only the raw report data — never the screen's working fields */
const RAWJOB = ["ref", "last", "first", "onHold", "loc", "zip", "tags", "sold", "price", "rep", "hrs", "stage", "wk", "phone"];
const rawModel = (m) => { const out = {}; for (const k of ["zones", "stumps", "items", "internal", "crew", "sched", "notes", "so", "prio", "share", "cap", "lost", "asOf", "checks", "crews", "rate", "file", "src", "planFrom"]) if (m[k] !== undefined) out[k] = m[k];
  out.file = String(m.file || "").split(" · uploaded")[0];
  out.jobs = m.jobs.map((j) => Object.fromEntries(RAWJOB.filter((k) => j[k] !== undefined).map((k) => [k, j[k]]))); return out; };
const reviveDate = (v) => (v ? new Date(v) : null);
function reviveModel(m) {
  m.jobs.forEach((j) => { j.sold = reviveDate(j.sold); });
  Object.values(m.sched || {}).forEach((s) => { s.on = reviveDate(s.on); });
  m.asOf = reviveDate(m.asOf) || today;
  for (const k of ["zones", "stumps", "items", "internal", "crew", "sched", "notes", "so", "prio", "share"]) m[k] = m[k] || {};
  m.cap = m.cap || { factor: {}, hol: {}, wea: {}, people: [] }; m.lost = m.lost || []; m.checks = m.checks || []; m.crews = m.crews ?? 3; m.rate = m.rate ?? 160;
  return m;
}
/* one-time move of the OLD Dispatch data (owner, Dec 4: "bring them over"): paused jobs → Purgatory, job notes → history / when to come */
async function migrateOld() {
  if (edits._migrated) return;
  let paused = {}, notes = {};
  try { paused = (await API("paused")).paused || {}; } catch {}
  try { notes = (await API("jobnotes")).notes || {}; } catch {}
  const isoOf = (t) => new Date(t || Date.now()).toISOString();
  for (const [ref, p] of Object.entries(paused)) {
    if (!p || p.removed || (edits.purg || {})[ref]) continue;
    edits.purg = { ...(edits.purg || {}), [ref]: { reason: p.reason || "", until: p.until || "", at: isoOf(p.since || p.at) } };
  }
  for (const [ref, n] of Object.entries(notes)) {
    if (!n) continue;
    const t = { ...((edits.timing || {})[ref] || {}) }; t.come = [...(t.come || [])]; t.days = t.days || [];
    if (n.notBefore) t.come.push({ from: n.notBefore, to: "", note: "" });
    if (n.doneBy) t.come.push({ from: "", to: n.doneBy, note: "" });
    if (Array.isArray(n.days) && n.days.length) t.days = n.days;
    if (n.notify) t.text = [t.text, `Let the client know: ${n.notify}`].filter(Boolean).join("\n");
    if (t.come.length || t.days.length || t.text) edits.timing = { ...(edits.timing || {}), [ref]: t };
    const ent = (n.entries || []).map((e) => ({ at: isoOf(e.at), kind: "Note", text: e.text || "", by: e.by || "" }));
    if (ent.length) { const have = new Set(((edits.log || {})[ref] || []).map((e) => e.at)); edits.log = { ...(edits.log || {}), [ref]: [...((edits.log || {})[ref] || []), ...ent.filter((e) => !have.has(e.at))] }; }
  }
  edits._migrated = true;
  queueSave();
}

/* HOURS (same rule as Dispatch, src/dispatch/hours.js): every number in the data is ON-SITE HOURS (OSH).
   1 SH = 0.78 OSH. A full day is 8 SH = 6.24 OSH per person. The OSH | SH switch only changes how hours are shown. */
/* ICONS (owner, Dec 4: clean office look, month-grid date button) */
const CAL_ICON = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/><rect x="7" y="13" width="3" height="3" rx=".6" fill="currentColor" stroke="none"/><rect x="14" y="13" width="3" height="3" rx=".6" fill="#d93b2b" stroke="none"/></svg>`;
const PAUSE_ICON = `<svg class="ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.5"/><rect x="14" y="5" width="4" height="14" rx="1.5"/></svg>`;
const OSH_PER_SH = 0.78;
const OSH_DAY = 6.24;
let UNIT = (() => { try { return localStorage.getItem("mts-dispatch-hours-unit") === "SH" ? "SH" : "OSH"; } catch { return "OSH"; } })();
const inU = (osh) => (UNIT === "SH" ? (osh || 0) / OSH_PER_SH : (osh || 0));
const HN = (osh, d = 1) => Number(inU(osh)).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const H = (osh, d = 1) => `${HN(osh, d)} ${UNIT}`;
/* STUMP SWITCH (owner, Dec 3 — "the most important part"): on = tree hours + stump hours; off = tree hours only,
   and stump-only jobs leave every list. The split is shown either way. */
let STUMPS = (() => { try { return localStorage.getItem("gtc-stumps-on") !== "0"; } catch { return true; } })();
const hoursOf = (j) => j.treeH + (STUMPS ? j.stumpH : 0);
const shown = (j) => STUMPS || !j.stumpOnly;
function splitLine(j, small) {
  if (!j.hasStump) return "";
  const bits = [`<span class="sp tree">Tree ${H(j.treeH)}</span>`];
  if (j.grindH) bits.push(`<span class="sp grind">Grind ${H(j.grindH)}</span>`);
  if (j.debrisH) bits.push(`<span class="sp debris">Debris ${H(j.debrisH)}</span>`);
  if (j.seedH) bits.push(`<span class="sp seed">Soil &amp; seed ${H(j.seedH)}</span>`);
  if (j.otherH) bits.push(`<span class="sp grind" title="Stump labor lines that match no Stump Grinding / Debris / Soil & seed line in the report">Other stump labor ${H(j.otherH)}</span>`);
  if (!j.st) bits.push(`<span class="sp grind">07 STUMP tag · no stump line items</span>`);
  return `<div class="split${small ? " small" : ""}${STUMPS ? "" : " off"}">${bits.join("")}</div>`;
}
/* LINE ITEMS — a small fold-out (owner: "brief and minor") */
function lineItemsFold(j) {
  if (!j.items || !j.items.length) return "";
  return `<details class="lif"><summary>Line items (${j.items.length})</summary><ul>${j.items.map((it) => `<li><span>${esc(it.name)}</span><span class="mute">${fmt(it.qty, 2)}${it.unit ? " " + esc(it.unit) : ""}${/labor/i.test(it.cat) ? " · labor" : ""}${it.$ ? " · " + money(it.$) : ""}</span></li>`).join("")}</ul></details>`;
}
const sumBy = (js, k) => js.reduce((t, j) => t + (j[k] || 0), 0);
function hoursTotals(js) {
  const tree = sumBy(js, "treeH"), g = sumBy(js, "grindH"), d = sumBy(js, "debrisH"), se = sumBy(js, "seedH"), ot = sumBy(js, "otherH"), st = g + d + se + ot;
  return `<span><b>${HN(tree)}</b> ${UNIT} tree work</span>` + (STUMPS
    ? `<span class="stumpsum">+ <b>${HN(st)}</b> ${UNIT} stump work <span class="mute">(grind ${HN(g)} · debris ${HN(d)} · soil &amp; seed ${HN(se)}${ot ? ` · other ${HN(ot)}` : ""})</span></span><span>= <b>${HN(tree + st)}</b> ${UNIT}</span>`
    : `<span class="mute">stump work off — ${HN(st)} ${UNIT} not counted</span>`);
}
/* TAG COLOURS = SingleOps' own, copied from the app (src/singleOpsCatalog.js → SINGLEOPS_JOB_TAG_COLORS / groups). */
const TAG_COLORS = {"crew":"#ff1f8f","02":"#33cc33","02r":"#10e0a0","03":"#a0522d","04":"#ffe600","05":"#ff4a12","06":"#1f9e1f","07u":"#ff38e0","07":"#9a00d6","07s":"#880088","08":"#9c9c1c","09":"#1f3dff","10c":"#f07070","10b":"#b0605a","phc":"#7090b0","adj":"#ffffff","staff":"#0a8a8a"};
const TAG_GROUP = {"#2 PERSON":"crew","#3 PERSON":"crew","#4 PERSON":"crew","02 BUCKET":"02","02 CLIMBABLE":"02","02 CLIMBING":"02","02 GROUND":"02","02 LIFT REGULAR":"02","02 LIFT TALL!":"02","02 REQUIRED":"02r","03 AVANT":"03","03 AVANT_BIG":"03","03 BIG CHIP":"03","03 CRANE":"03","03 WOOD TRUCK":"03","04 LINE DROP":"04","04 PRIMARY":"04","04 SECONDARY":"04","04 SERVICE":"04","05 HELICOPTER":"05","05 IRRIGATION":"05","05 LIGHTING":"05","05 PARKING":"05","05 POISON IVY":"05","05 SEPTIC":"05","05 TRAFFIC":"05","06 BIG SAW (880)":"06","06 CABLE":"06","06 EXTRA LADDER":"06","06 EXTRA MATS":"06","06 GRCS":"06","06 SANITIZE":"06","06 SHEARS":"06","06 WRAPTOR":"06","07 **EMERGENCY**":"07u","07 **PRIORITY**":"07u","07 *PARTIAL*":"07u","07 *STORM*":"07u","07 ADJACENT":"07","07 CHECK NOTES":"07","07 DRY/FROZEN":"07","07 EOD":"07","07 EXTRA NOTICE":"07","07 MIDDAY DUMP":"07","07 PREVIEW":"07","07 SCHEDULE (DATE)":"07","07 SCHEDULE (DAY)":"07","07 STUMP CLEANUP":"07s","07 STUMPS":"07s","08 FALL":"08","08 OAK":"08","08 OAK 2027":"08","08 SPRING":"08","08 SUMMER":"08","08 WINTER":"08","09 APPT. SCHEDULED":"09","09 MUST BE HOME":"09","09 NEIGHBOR PERMISSION":"09","09 OBSTACLE":"09","09 PAPER INVOICE":"09","09 PET WASTE":"09","09 SHORT":"09","10 *CALL BACK*":"10c","10 OLD RATE":"10b","99 PHC 2027":"phc","99 PHC 2028":"phc","ADJUST":"adj","LIZ":"staff","MAX":"staff","SARAH - OFF":"staff","SARAH - ON":"staff"};
const tagGrp = (t) => TAG_GROUP[t] || (t.startsWith("#") ? "crew" : /^07 /.test(t) && /\*|EMERGENCY|STORM|PRIORITY/.test(t) ? "07u" : /^07 /.test(t) && /STUMP/.test(t) ? "07s" : /^02 /.test(t) && /REQUIRED/.test(t) ? "02r" : /^10 /.test(t) ? (/CALL BACK/.test(t) ? "10c" : "10b") : t.slice(0, 2));
const tagCol = (t) => TAG_COLORS[tagGrp(t)] || "#8e9bb7";
const dot = (t) => `<i class="dot" style="background:${tagCol(t)}"></i>`;
/* TAGS ARE FILLED with their SingleOps colour (owner, Dec 4 — saves width); dark or white text by brightness */
const tagInk = (c) => { const h = String(c).replace("#", ""); if (h.length < 6) return "#111"; const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#111" : "#fff"; };
/* owner, Dec 4: BLACK text on every tag — the fill is the SingleOps colour lightened so black reads well, with a full-colour edge */
const tagStyle = (t) => { const c = tagCol(t); return `background:color-mix(in srgb,${c} 52%,#fff);color:#111;box-shadow:inset 0 0 0 1.5px ${c.toLowerCase() === "#ffffff" ? "#bbb" : c}`; };
const tagPill = (t) => `<span class="tag" style="${tagStyle(t)}">${esc(t)}</span>`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n, d = 0) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const money = (n) => "$" + fmt(n, 0);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayOnly = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const mdy = (d) => d ? `${MON[d.getMonth()]} ${d.getDate()}, ${String(d.getFullYear()).slice(2)}` : "";
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const eom = (y, m) => new Date(y, m + 1, 0);
function nwd(a, b) { let n = 0; for (let d = dayOnly(a); d <= b; d = addDays(d, 1)) { const w = d.getDay(); if (w && w < 6) n++; } return n; }
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const EDIT_KEY = "gtc-planner-edits-v1";
let edits = {};          // shared changes (notes, timing, history, Purgatory, delays, capacity…) — loaded from the server
const saveEdits = () => queueSave();
let M = null;            // the loaded model
let isSample = true;
const today = dayOnly(new Date());

/* ---------- tag groups = the workbook's filter columns I–N, plus the other SingleOps groups ---------- */
const GROUPS = [
  ["#", "People (#2 / #3 / #4)"], ["02", "Aerial (lift, bucket, climb)"], ["03", "Equipment"], ["08", "Season"],
  ["07", "Notes & scheduling"], ["09", "Client things"], ["04", "Utility lines"], ["05", "Site"], ["06", "Gear"], ["10", "Other"]];
const normTag = (t) => String(t || "").trim().replace(/\s+/g, " ").toUpperCase();
const groupOf = (t) => (t.startsWith("#") ? "#" : (t.match(/^(\d\d) /) || [])[1] || "10");

/* ---------- reading the workbook ---------- */
function cell(ws, a) { return ws && ws[a] ? ws[a] : null; }
function val(ws, a) { const c = cell(ws, a); return c ? c.v : null; }
function rows(ws, from) { if (!ws) return []; return XLSX.utils.sheet_to_json(ws, { header: 1, range: from, raw: true, defval: null }); }
const asDate = (v) => (v instanceof Date ? v : typeof v === "number" ? new Date(Math.round((v - 25569) * 864e5) + new Date().getTimezoneOffset() * 6e4) : v ? new Date(v) : null);
const col = (c) => XLSX.utils.decode_col(c);
const addr = (c, r) => XLSX.utils.encode_cell({ c, r: r - 1 });

function parseWorkbook(wb) {
  const S = (n) => wb.Sheets[n];
  const ve = S("Visit Export"); if (!ve) throw new Error("This file has no “Visit Export” sheet — is it the GTC Backlog workbook?");
  const jobs = [];
  for (const r of rows(ve, 4)) {
    const ref = r[16]; if (ref == null || ref === "") continue;
    jobs.push({ ref: String(ref).trim(), last: r[17] || "", first: r[18] || "", onHold: r[19] === true || /true/i.test(String(r[19])), loc: r[20] || "", zip: String(r[21] || "").slice(0, 5),
      tags: String(r[22] || "").split(",").map(normTag).filter(Boolean), sold: asDate(r[23]), price: +r[24] || 0, rep: r[25] || "", hrs: +r[26] || 0, stage: r[27] || "", wk: r[28] });
  }
  const zones = {}; for (const r of rows(S("Zones"), 1)) if (r[0] != null) zones[String(r[0]).trim()] = { town: r[1] || "", rep: r[2] || "", zone: r[3] == null ? "" : String(r[3]) };
  let stumps = {}; const sl = readStumpLines(rows(S("Stump Labor Line Items"), 0));
  let items = {}; if (sl && Object.keys(sl.st).length) { stumps = sl.st; items = sl.items; }
  else for (const r of rows(S("Stump Pivot"), 5)) { if (r[0] == null || /total|row labels/i.test(String(r[0]))) continue; stumps[String(r[0]).trim()] = finishStump({ ...blankStump(), laborH: +r[1] || 0, grindQty: +r[2] || 0, debrisQty: +r[3] || 0, grindRev: +r[5] || 0, debrisRev: +r[6] || 0 }); }
  const sched = {}; for (const r of rows(S("Scheduled Jobs"), 1)) { if (r[0] == null) continue; const k = String(r[0]).trim(); if (!sched[k]) sched[k] = { on: asDate(r[1]), who: r[2] || "", stage: r[4] || "" }; }
  const notes = {}; for (const r of rows(S("Job Notes"), 1)) if (r[0] != null && r[1]) notes[String(r[0]).trim()] = String(r[1]);
  const so = {}; for (const r of rows(S("SO Priority Export"), 1)) if (r[0] != null) so[String(r[0]).trim()] = { hrs: +r[2] || 0, stage: r[3] || "" };
  // Priority Work: month headers B1:M1, job numbers B2:M31, share of crew-days B126:M126
  const pw = S("Priority Work"), prio = {}, share = {};
  for (let c = col("B"); c <= col("M"); c++) {
    const m = asDate(val(pw, addr(c, 1))); if (!m) continue; const mi = m.getMonth();
    prio[mi] = []; for (let r = 2; r <= 31; r++) { const v = val(pw, addr(c, r)); if (v != null && v !== "") prio[mi].push(String(v).trim()); }
    share[mi] = +val(pw, addr(c, 126)) || 0;
  }
  // High Level Backlog View: inputs per month column E..P, people rows 22–34
  const hl = S("High Level Backlog View"), cap = { factor: {}, hol: {}, wea: {}, people: [] };
  const monthCols = [];
  for (let c = col("E"); c <= col("P"); c++) { const mo = +val(hl, addr(c, 2)); if (!mo) continue; const mi = mo - 1; monthCols.push([c, mi]);
    cap.factor[mi] = +val(hl, addr(c, 3)) || 1; cap.hol[mi] = +val(hl, addr(c, 6)) || 0; cap.wea[mi] = +val(hl, addr(c, 7)) || 0; }
  for (let r = 22; r <= 34; r++) {
    const name = val(hl, addr(col("D"), r)); if (!name) continue;
    const p = { name: String(name), pto: +val(hl, addr(col("B"), r)) || 0, upto: +val(hl, addr(col("C"), r)) || 0, cells: {}, off: {}, note: val(hl, addr(col("AE"), r)) || "" };
    for (const [c, mi] of monthCols) {
      const k = cell(hl, addr(c, r)); const f = k && k.f ? String(k.f) : "";
      const frac = (f.match(/\)\s*\*\s*([\d.]+)/) || [])[1];
      p.cells[mi] = !k ? { kind: "fixed", v: 0 } : f ? { kind: "std", frac: frac ? +frac : 1 } : { kind: "fixed", v: +k.v || 0 };
      const off = val(hl, addr(c + (col("S") - col("E")), r)); if (off) p.off[mi] = +off;
    }
    cap.people.push(p);
  }
  const lost = []; for (let c = col("E"); c <= col("P"); c++) { const v = val(hl, addr(c, 39)); if (v) lost.push([c - col("E"), +v]); }
  const asOf = asDate(val(ve, "B1"));
  const checks = workbookChecks(wb, jobs, zones);
  return { jobs, zones, stumps, items, sched, notes, so, prio, share, cap, lost, asOf, checks, crews: 3, rate: 160, file: "" };
}

/* What the workbook itself gets wrong or leaves to hand work (found by reading its formulas). */
function workbookChecks(wb, jobs, zones) {
  const out = [], pw = wb.Sheets["Priority Work"], hl = wb.Sheets["High Level Backlog View"];
  const refErr = []; if (pw) for (let c = col("B"); c <= col("M"); c++) { const k = pw[addr(c, 64)]; if (k && k.f && /#REF!/.test(k.f)) refErr.push(MON[(asDate(val(pw, addr(c, 1))) || new Date(0, c - 1)).getMonth()]); }
  if (refErr.length) out.push(["bug", `Priority Work: the “status” look-ups for ${refErr.join(" and ")} are broken (#REF!)`, `Rows 64–93 can't read SingleOps' stage for those months, so priority jobs finished in ${refErr.join("/")} are never counted as done and their hours stay “left to do”. This page looks every month up the same way.`]);
  out.push(["bug", "Priority reserve uses ABS(): an oversold month gets held back twice", "Row 134 = ABS(budget − sold). When more priority work is sold than budgeted, the overage (already in the backlog as real jobs) is ALSO subtracted from crew hours. This page holds back only the unused budget: max(0, budget − sold). No month is oversold right now, so today's numbers match."]);
  const o9 = hl && hl["O9"] && hl["O9"].f; if (o9 && /-1\s*$/.test(o9)) out.push(["warn", "November's “workable days remaining” has an extra −1 typed into the formula", "Cell O9 ends in “−1” while every other month doesn't. Probably a one-off adjustment that was never removed."]);
  const fixedPeople = []; if (hl) for (let r = 22; r <= 34; r++) { const n = val(hl, "D" + r); if (!n) continue; let fx = 0; for (let c = col("E"); c <= col("P"); c++) { const k = hl[addr(c, r)]; if (k && !k.f) fx++; } if (fx) fixedPeople.push(`${n} (${fx})`); }
  if (fixedPeople.length) out.push(["warn", "Some people's days are typed-in numbers, not formulas", `${fixedPeople.join(", ")}. Typed months don't change when holidays, weather days or time off change. Shown in amber on the Capacity tab.`]);
  const noZone = jobs.filter((j) => !zones[j.zip]); if (noZone.length) out.push(["warn", `${noZone.length} job${noZone.length === 1 ? "" : "s"} have a zip that isn't in the Zones list`, `Excel shows #N/A for these (zips ${[...new Set(noZone.map((j) => j.zip || "blank"))].slice(0, 12).join(", ")}). Add them on the Zones tab.`]);
  out.push(["info", "Weeks are calendar weeks counted from the day the job was sold", "“Weeks” = days since Converted to Active ÷ 7, and the workbook's due window runs to sold + (promise+3)×7 − 1 (three weeks). This page uses your 2-week window instead (a 10–12 promise is due at week 12). Dispatch counts Mon–Fri work weeks (your correction, Nov 25) — we can switch."]);
  out.push(["info", "A full day is 8 SH = 6.24 OSH per person here (the workbook uses 6.25)", "Every “× 6.25” in the workbook (crew hours, priority days, revenue) uses 6.24 on this page, the same as Dispatch. The forecast comes out about 0.2% lower than Excel's."]);
  out.push(["info", "Stump hours: the workbook mixes them in", "The workbook's Total Hours includes stump grinding, and it only splits off grinding (Net Hrs). Here every visit is split four ways (tree work, stump grinding, stump debris removal, soil & seed) and the Stump hours switch at the top counts them in or out everywhere."]);
  out.push(["info", "Hand steps this page does for you", "Pasting the exports row-for-row, dragging formulas to the last row, refreshing the stump pivot, running the sort macro, and keeping the 12 month columns rolling. Here: drop the file and everything is recalculated."]);
  return out;
}

/* ---------- sample data (made up) so the page opens working ---------- */
function sampleModel() {
  let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647; const pick = (a) => a[Math.floor(rnd() * a.length)];
  const zips = [["14618", "Brighton", "3"], ["14534", "Pittsford", "4"], ["14450", "Fairport", "5"], ["14526", "Penfield", "6"], ["14580", "Webster", "7"], ["14625", "Rochester", "8"], ["14624", "Gates", "11"], ["14559", "Spencerport", "12"], ["14468", "Hilton", "13"], ["14564", "Victor", "1"], ["14472", "Honeoye Falls", "2"], ["14424", "Canandaigua", "Give Extra Time"]];
  const zones = {}; zips.forEach(([z, t, n]) => zones[z] = { town: t, rep: "Sample rep", zone: n });
  const tagPool = ["#2 PERSON", "#3 PERSON", "#4 PERSON", "02 BUCKET", "02 LIFT REGULAR", "02 LIFT TALL!", "02 CLIMBING", "03 AVANT", "03 WOOD TRUCK", "03 BIG CHIP", "07 CHECK NOTES", "07 STUMPS", "07 EXTRA NOTICE", "08 WINTER", "08 OAK", "09 MUST BE HOME", "09 NEIGHBOR PERMISSION", "06 CABLE", "04 SERVICE"];
  const names = ["Sample", "Example", "Testa", "Demo", "Placeholder", "Fakename", "Mockley", "Pretend"];
  const jobs = []; const stumps = {}; const sched = {}; const notes = {}; const so = {};
  for (let i = 0; i < 64; i++) {
    const [zip, town] = pick(zips); const ref = String(30000 + i * 37); const days = Math.floor(rnd() * 330) + 3; const hrs = Math.round((2 + rnd() * rnd() * 40) * 100) / 100;
    const tags = [...new Set([pick(tagPool.slice(0, 3)), pick(tagPool.slice(3, 7)), ...(rnd() < .6 ? [pick(tagPool.slice(7))] : []), ...(rnd() < .4 ? [pick(tagPool.slice(7))] : [])])];
    jobs.push({ ref, last: pick(names), first: "Client " + (i + 1), onHold: rnd() < .04, loc: `${10 + i} Example St, ${town}, NY ${zip}`, zip, tags, sold: addDays(today, -days), price: Math.round(hrs * 160), rep: pick(["Rep A", "Rep B"]), hrs, stage: "Active", wk: rnd() < .55 ? 99 : rnd() < .1 ? "" : Math.floor(2 + rnd() * 14) });
    if (tags.includes("07 STUMPS")) { const l = Math.round(rnd() * 4 * 100) / 100; stumps[ref] = finishStump({ ...blankStump(), grindQty: l, grindRev: Math.round(l * 140), debrisQty: rnd() < .4 ? 2 : 0, debrisRev: 250, seedQty: rnd() < .3 ? 1.5 : 0, seedRev: 210 }); }
    if (rnd() < .12) sched[ref] = { on: addDays(today, Math.floor(rnd() * 20)), who: "Foreman " + (1 + Math.floor(rnd() * 4)), stage: "Scheduled" };
    if (rnd() < .1) notes[ref] = pick(["Waiting on neighbor permission.", "Client away until spring.", "Call before — dog in yard."]);
    so[ref] = { hrs, stage: "Active" };
  }
  const people = ["Crew lead 1", "Crew lead 2", "Crew lead 3", "Climber 1", "Climber 2", "Groundie 1", "Groundie 2", "Groundie 3", "Groundie 4", "Operator 1"].map((n, i) => ({ name: n, pto: 80, upto: 0, cells: {}, off: i === 2 ? { 11: 3 } : {}, note: "" }));
  people.forEach((p) => { for (let m = 0; m < 12; m++) p.cells[m] = { kind: "std", frac: 1 }; });
  const cap = { factor: { 0: .9, 1: .9, 2: .9, 11: .9 }, hol: { 0: 1, 4: 1, 6: 1, 8: 1, 10: 2, 11: 3 }, wea: { 0: 2, 1: 2, 2: 2, 3: 2 }, people };
  for (let m = 0; m < 12; m++) { cap.factor[m] ??= 1; cap.hol[m] ??= 0; cap.wea[m] ??= 1; }
  const prio = { [today.getMonth()]: [jobs[3].ref, jobs[9].ref] }; const share = { 0: .125, 1: .125, 2: .125, 3: .4, 4: .4, 5: 1, 6: 1, 7: .6, 8: .6, 9: .2, 10: .2, 11: .2 };
  return { jobs, zones, stumps, sched, notes, so, prio, share, cap, lost: [], asOf: today, checks: [["info", "This is made-up sample data", "Drop your GTC Backlog workbook at the top of the page to see your real backlog and the checks on your workbook."]], crews: 3, rate: 160, file: "" };
}

/* ---------- the maths (same as the workbook, one place) ---------- */
function enrich(m) {
  const notes = { ...m.notes, ...(edits.notes || {}) };
  const zones = { ...m.zones, ...builtinZones, ...(edits.zones || {}) };
  for (const j of m.jobs) {
    const z = zones[j.zip]; j.zone = z ? z.zone : ""; j.town = z ? z.town : (j.loc.split(",")[1] || "").trim();
    const days = j.sold ? Math.floor((addDays(today, 1) - dayOnly(j.sold)) / 864e5) : 0; j.days = days; j.weeks = days / 7;
    const st = m.stumps[j.ref] || null; j.st = st;
    j.grindH = st ? st.grindH : 0; j.debrisH = st ? st.debrisH : 0; j.seedH = st ? st.seedH : 0; j.otherH = st ? st.otherH || 0 : 0;
    j.stumpH = j.grindH + j.debrisH + j.seedH + j.otherH; j.items = (m.items || {})[j.ref] || []; j.treeH = Math.max(0, j.hrs - j.stumpH);
    j.hasStump = !!(st && j.stumpH) || j.tags.some((t) => /^07 STUMP/.test(t));
    j.stumpOnly = j.hasStump && j.treeH <= 0.25;
    j.stumpHrs = j.stumpH; j.net = j.treeH;
    j.sch = m.sched[j.ref] || null; j.note = notes[j.ref] || ""; j.soInternal = (m.internal || {})[j.ref] || ""; j.soCrew = (m.crew || {})[j.ref] || "";
    const wk = j.wk; j.promise = wk === "" || wk == null ? null : /winter/i.test(String(wk)) ? "Winter" : +wk;
    if (j.promise == null) { j.pstate = "none"; j.plabel = "No promise"; }
    else if (j.promise === "Winter") { j.pstate = "flex"; j.plabel = "Winter"; }
    else if (j.promise >= 99) {
      /* 99 = "no week promise — do it in its season" (85 of the 90 99-jobs carry an 08 season tag). Its promise becomes the
         first season window that ends at least 4 weeks after the sale; done in that window = on time. No season tag = no date. */
      const w = j.sold ? seasonPromise(j) : null;
      if (w) { j.seasonWin = w; j.from = w.start; j.to = w.end; j.plabel = `${w.label}: by ${md(w.end)}`; j.pstate = "ok"; }
      else { j.pstate = "flex"; j.plabel = "99 · no set date"; j.noSeason = true; }
    }
    else {
      j.diff = j.promise - j.weeks; j.from = j.sold ? addDays(dayOnly(j.sold), (j.promise - 1) * 7) : null; j.to = j.sold ? addDays(dayOnly(j.sold), (j.promise + 2) * 7) : null;   // "10–12 wk" = done in week 10, 11 or 12 (owner): start of week 10 … end of week 12
      j.pstate = j.diff > 2 ? "ok" : j.diff > -2 ? "due" : "late";
      j.plabel = `${j.promise}–${j.promise + 2} wk`;
    }
    if (j.onHold && !(edits.holdSeen || {})[j.ref]) { edits.holdSeen = { ...(edits.holdSeen || {}), [j.ref]: iso(today) }; saveEdits(); }
    applyAdjust(j);
  }
  m.zonesAll = zones;
}

function forecast(m) {
  const ce = edits.cap || {}; const out = []; const y0 = today.getFullYear(), m0 = today.getMonth();
  const countStumps = STUMPS;
  const total = m.jobs.reduce((t, j) => t + hoursOf(j), 0), treeTotal = sumBy(m.jobs, "treeH"), stumpTotal = sumBy(m.jobs, "stumpH");
  const crews = edits.crews ?? m.crews, rate = edits.rate ?? m.rate;
  let bom = total, bom2 = total;
  for (let k = 0; k < 12; k++) {
    const y = y0 + Math.floor((m0 + k) / 12), mi = (m0 + k) % 12, first = new Date(y, mi, 1), last = eom(y, mi);
    const factor = ce["f" + mi] ?? m.cap.factor[mi] ?? 1, hol = ce["h" + mi] ?? m.cap.hol[mi] ?? 0, wea = ce["w" + mi] ?? m.cap.wea[mi] ?? 0;
    const biz = nwd(first, last), workable = biz - hol - wea, remaining = (k === 0 ? nwd(today, last) : biz) - hol - wea;
    const people = m.cap.people.map((p, i) => {
      const off = (edits.off || {})[i + ":" + mi] ?? p.off[mi] ?? 0; const fix = (edits.fix || {})[i + ":" + mi];
      const c = p.cells[mi] || { kind: "std", frac: 1 };
      if (fix != null && fix !== "") return { days: +fix, fixed: true, off };
      if (fix === "" || c.kind === "std") return { days: Math.max(0, (remaining - off) * (c.frac ?? 1)), fixed: false, off, frac: c.frac };
      return { days: c.v, fixed: true, off };
    });
    const empDays = people.reduce((t, p) => t + p.days, 0);
    const shr = (edits.share || {})[mi] ?? m.share[mi] ?? 0;
    const refs = (edits.prio || {})[mi] ?? m.prio[mi] ?? [];
    const budget = crews * workable * shr;
    const pj = refs.map((r) => { const s = m.so[r] || {}; const done = /approved|completed|invoiced|paid/i.test(s.stage || ""); const sj = m.stumps[r]; const sh = sj ? sj.grindH + sj.debrisH + sj.seedH : 0; return { ref: r, hrs: Math.max(0, (s.hrs || 0) - (STUMPS ? 0 : sh)), stage: s.stage || "not in the export", done }; });
    const sold = pj.reduce((t, p) => t + p.hrs, 0) / OSH_DAY, left = pj.filter((p) => !p.done).reduce((t, p) => t + p.hrs, 0) / OSH_DAY;
    const reserve = Math.max(0, budget - sold);
    const afterPrio = (empDays - reserve) * OSH_DAY * factor, held = reserve * OSH_DAY;
    const eomH = bom - afterPrio, eom2 = bom2 - afterPrio - held;
    out.push({ y, mi, label: `${MON[mi]} ${String(y).slice(2)}`, factor, hol, wea, biz, workable, remaining, people, empDays, shr, budget, sold, left, reserve, pj, afterPrio, held, all: afterPrio + held, bom, eom: eomH, bom2, eom2, months: afterPrio > 0 ? bom / afterPrio : null, revenue: empDays * rate * OSH_DAY });
    bom = eomH; bom2 = eom2;
  }
  let clears = null; for (const r of out) if (r.bom > 0 && r.eom <= 0) { const frac = r.bom / r.afterPrio; const last = eom(r.y, r.mi); clears = { row: r, date: new Date(r.y, r.mi, Math.max(1, Math.round(frac * last.getDate()))) }; break; }
  return { rows: out, total, treeTotal, stumpTotal, clears, crews, rate, countStumps };
}

/* ---------- headline + burn-down ---------- */
function renderHero(F) {
  const jobs = M.jobs, n = jobs.length, late = jobs.filter((j) => j.pstate === "late").length, due = jobs.filter((j) => j.pstate === "due").length;
  const rev = jobs.reduce((t, j) => t + j.price, 0), monthsTxt = F.rows[0].months;
  document.getElementById("headline").textContent = `${HN(F.treeTotal, 0)} ${UNIT === "SH" ? "sales hours" : "on-site hours"} of tree work sold and waiting`;
  document.getElementById("subline").textContent = F.clears
    ? `At the crew time planned, the backlog runs out around ${MON[F.clears.date.getMonth()]} ${F.clears.date.getDate()}, ${F.clears.date.getFullYear()} — ${fmt((F.clears.date - today) / 864e5 / 30.44, 1)} months from today. (At this month's pace alone it would be ${fmt(monthsTxt, 1)} months.)`
    : `More than 12 months of work at the crew time planned.`;
  document.getElementById("kpis").innerHTML = [
    [fmt(n), "jobs in the backlog"], [STUMPS ? "+ " + HN(F.stumpTotal, 0) : HN(F.stumpTotal, 0), STUMPS ? `${UNIT} stump work, counted in the forecast` : `${UNIT} stump work — OFF, not in the forecast`], [fmt(F.total / OSH_DAY), "person-days (8 SH = 6.24 OSH each)"], [money(rev), "sold, not done"], [fmt(late), `past their promise${due ? ` · ${due} due now` : ""}`]
  ].map(([b, s]) => `<div class="kpi"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("");
  drawChart(F);
}
let ro = null;
function drawChart(F) {
  const box = document.getElementById("fig");
  const draw = () => {
    const W = box.clientWidth, HH = box.clientHeight; if (!W || !HH) return;
    const L = 46, R = 8, T = 14, B = 26, rows = F.rows, n = rows.length, gw = (W - L - R) / n;
    const max = Math.max(...rows.map((r) => Math.max(inU(r.bom), inU(r.all))), 1), step = max > 4000 ? 2000 : max > 1500 ? 500 : 250, top = Math.ceil(max / step) * step;
    const y = (v) => T + (HH - T - B) * (1 - Math.max(0, inU(v)) / top), yr = (v) => T + (HH - T - B) * (1 - v / top);
    let s = "";
    for (let v = 0; v <= top; v += step) s += `<line x1="${L}" x2="${W - R}" y1="${yr(v)}" y2="${yr(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${yr(v) + 4}" text-anchor="end">${v >= 1000 ? v / 1000 + "k" : v}</text>`;
    rows.forEach((r, i) => {
      const x = L + i * gw, bw = Math.max(4, gw * .52);
      if (r.bom > 0) s += `<rect x="${x + gw * .08}" y="${y(r.bom)}" width="${bw}" height="${y(0) - y(r.bom)}" fill="var(--ink)" rx="2"><title>${r.label}: ${H(r.bom, 0)} of backlog at the start</title></rect>`;
      const ax = x + gw * .08 + bw + 2, aw = Math.max(3, gw * .26);
      s += `<rect x="${ax}" y="${y(r.afterPrio)}" width="${aw}" height="${y(0) - y(r.afterPrio)}" fill="var(--accent)" rx="2"><title>${r.label}: ${H(r.afterPrio, 0)} of crew time</title></rect>`;
      if (r.held > 0) s += `<rect x="${ax}" y="${y(r.afterPrio + r.held)}" width="${aw}" height="${y(r.afterPrio) - y(r.afterPrio + r.held)}" fill="var(--red)" opacity=".5"><title>${r.label}: ${H(r.held, 0)} held for priority work</title></rect>`;
      if (W >= 520 || i % 2 === 0) s += `<text x="${x + gw / 2}" y="${HH - 8}" text-anchor="middle">${r.label}</text>`;
    });
    if (F.clears) { const i = rows.indexOf(F.clears.row), x = L + i * gw + gw / 2; s += `<line x1="${x}" x2="${x}" y1="${T}" y2="${y(0)}" stroke="var(--red)" stroke-dasharray="4 3"/><text x="${Math.min(x + 6, W - 120)}" y="${T + 12}" style="fill:var(--red);font-weight:600">runs out ~${mdy(F.clears.date)}</text>`; }
    box.innerHTML = `<svg role="img" aria-label="Backlog hours at the start of each month against crew hours">${s}</svg>`;
  };
  if (ro) ro.disconnect(); ro = new ResizeObserver(draw); ro.observe(box); draw();
}

/* Rochester-area map data: county outlines (US Census, via the us-atlas package) and zip-code centre points (zipcodes package). Public data. */
/* ================= SEASONS — same rules and switches as the app's Backlog / Schedule (+ OAK 2027, owner Dec 4) ================= */
const SEASONS = { WINTER: { m: [0, 1, 2] }, SPRING: { m: [3, 4, 5] }, SUMMER: { m: [6, 7, 8] }, FALL: { m: [9, 10, 11] }, OAK: { m: [10, 11, 0, 1, 2] }, OAK2027: { m: [10, 11, 0, 1, 2], from: new Date(2027, 10, 1), to: new Date(2028, 2, 31) } };
const seasonKeyList = ["WINTER", "SPRING", "SUMMER", "FALL", "OAK", "OAK2027"];
const SEASON_LABEL = { WINTER: "Winter", SPRING: "Spring", SUMMER: "Summer", FALL: "Fall", OAK: "Oak", OAK2027: "Oak 2027" };
const seasonKeys = (j) => [...new Set(j.tags.map((t) => { const m = t.match(/^08 ([A-Z]+)(?:\s+(\d{4}))?/); if (!m) return null; const k = m[1] === "AUTUMN" ? "FALL" : m[1]; return m[2] && k === "OAK" ? "OAK" + m[2] : k; }).filter((k) => k && SEASONS[k]))];
function seasonWins(k, y0, y1) {          // every window of a season between two years: [{start, end}]
  const s = SEASONS[k], m = s.m, out = [];
  let first = m.findIndex((x, i) => !m.includes((x + 11) % 12)); if (first < 0) first = 0;
  const startM = m[first], len = m.length;
  for (let y = y0; y <= y1; y++) {
    const start = new Date(y, startM, 1), end = new Date(y, startM + len, 0);
    if (s.from && (end < s.from || start > s.to)) continue;
    out.push({ start: s.from && start < s.from ? s.from : start, end: s.to && end > s.to ? dayOnly(s.to) : end });
  }
  return out;
}
function seasonPromise(j) {
  const ks = seasonKeys(j); if (!ks.length) return null;
  const sold = dayOnly(j.sold), lead = addDays(sold, 28); let best = null;
  for (const k of ks) for (const w of seasonWins(k, sold.getFullYear() - 1, sold.getFullYear() + 3)) if (w.end >= lead && (!best || w.end < best.end)) best = { ...w, label: SEASON_LABEL[k] };
  if (best) { const others = ks.filter((k) => SEASON_LABEL[k] !== best.label && seasonWins(k, best.end.getFullYear() - 1, best.end.getFullYear()).some((w) => +w.end === +best.end)); if (others.length) best.label += "/" + others.map((k) => SEASON_LABEL[k]).join("/"); }
  return best;
}
const inWin = (k, d) => { const s = SEASONS[k]; if (s.from && (d < s.from || d > s.to)) return false; return s.m.includes(d.getMonth()); };
const nextOpen = (ks) => { for (let i = 1; i <= 40; i++) { const d = new Date(today.getFullYear(), today.getMonth() + i, 1); if (ks.some((k) => inWin(k, d))) return d; } return null; };
function seasonOf(j) {
  const known = seasonKeys(j); if (!known.length) return null;
  if (known.some((k) => inWin(k, today))) return { open: true, names: known };
  return { open: false, names: known, opens: nextOpen(known) || addDays(today, 365) };
}
function seasonNow(key) {
  if (inWin(key, today)) { let i = 0; while (i < 24 && inWin(key, new Date(today.getFullYear(), today.getMonth() + i + 1, 1))) i++; const end = eom(today.getFullYear(), today.getMonth() + i); return { inNow: true, end, wd: nwd(today, end) }; }
  const start = nextOpen([key]); return { inNow: false, start, wd: start ? nwd(today, start) : null };
}

/* ================= PURGATORY + COME / DON'T-COME (kept per job) ================= */
const purgOf = (j) => (edits.purg || {})[j.ref] || null;
const purgUntil = (j) => { const p = purgOf(j); return p && p.until ? dayOnly(dIso(p.until)) : null; };
/* in Purgatory = on hold in SingleOps, or sent here — until its "back on" date comes (then it's back in the backlog by itself) */
const inPurg = (j) => { const u = purgUntil(j); if (u && u <= today) return false; return !!(j.onHold || purgOf(j)); };
/* CONTRACT vs ADJUSTED PROMISE (owner, Dec 4)
   Contract = SingleOps' promise: sold + (Backlog + 2) weeks = end of the promise window. Never changed here.
   CLIENT DELAY: the client asks us to wait → "Client delay" sets a new 2-week window; lateness is measured against it.
   It remembers what SingleOps said when it was set (Backlog weeks + sold date). If an upload shows SingleOps' promise
   changed since, the job asks: keep the client delay, or use SingleOps — and uses SingleOps until answered.
   PURGATORY STOPS THE CLOCK: days spent in Purgatory (after the sale, or after the client delay was set) push the
   window back by the same number of days. */
const delayOf = (ref) => (edits.delay || {})[ref] || null;
function purgDays(j, after) {
  const spans = [...((edits.purgSpans || {})[j.ref] || [])], p = purgOf(j);
  if (p && p.at) spans.push({ from: p.at.slice(0, 10), to: p.until && dIso(p.until) <= today ? p.until : iso(today) });
  else if (j.onHold && (edits.holdSeen || {})[j.ref]) spans.push({ from: edits.holdSeen[j.ref], to: iso(today) });
  let days = 0; for (const sp of spans) { const a = Math.max(dIso(sp.from), after), b = +dIso(sp.to); if (b > a) days += (b - a) / 864e5; }
  return Math.round(days);
}
function applyAdjust(j) {
  j.delay = null; j.delayConflict = null; j.paused = 0; j.adjusted = false; j.aPast = null; j.cPast = null;
  const d = delayOf(j.ref);
  if (!j.sold || (typeof j.promise !== "number" && !d)) return;
  const sold = dayOnly(j.sold);
  if (typeof j.promise === "number" && (j.promise < 99 || j.seasonWin)) { j.cEnd = j.seasonWin ? dayOnly(j.seasonWin.end) : addDays(sold, (j.promise + 2) * 7); j.cPast = (today - j.cEnd) / 6048e5; }
  let end = j.cEnd, after = sold;
  if (d) {
    if (String(d.so.wk) === String(j.wk ?? "") && d.so.sold === iso(sold)) { j.delay = d; end = dayOnly(dIso(d.to)); after = dayOnly(new Date(d.at)); }
    else j.delayConflict = d;
  }
  if (!end) return;
  j.paused = purgDays(j, after);
  end = addDays(end, j.paused);
  j.aEnd = end; j.aPast = (today - end) / 6048e5; j.adjusted = !!(j.delay || j.paused >= 1);
  if (j.delay || j.seasonWin || (typeof j.promise === "number" && j.promise < 99)) {
    j.pstate = j.aPast > 0 ? "late" : j.aPast >= -4 ? "due" : "ok"; j.diff = -j.aPast - 2;
    if (j.delay) { j.from = addDays(dayOnly(dIso(d.from)), j.paused); j.to = j.aEnd; }
    else if (j.paused) { j.from = addDays(j.from, j.paused); j.to = addDays(j.to, j.paused); }
  }
}
const pastTxt = (w, end) => (w > 0 ? `${fmt(w, 1)} wk past` : w >= -4 ? `due ${mdy(end)}` : `by ${mdy(end)}`);
const returnedLately = (j) => { const u = purgUntil(j); return !!(u && u <= today && today - u <= 14 * 864e5); };
/* WHEN TO COME / DON'T COME (owner, Dec 4): several dates or ranges of each.
   come  = [{from, to, note}]  — a date (from = to), a range, "after" (from only) or "by" (to only)
   avoid = [{from, to, why}]
   A bounded "come" window that includes today — or that has passed without the job being done — is a COMMITMENT:
   the job floats to the top of Find work (under Emergency / Priority), green while it's on, red once missed. */
function timingOf(ref) {
  const t = { ...((edits.timing || {})[ref] || {}) };
  t.come = [...(t.come || [])];
  if (t.after && !t.come.some((c) => c.from === t.after && !c.to)) t.come.push({ from: t.after, to: "", note: "" });   // older single fields
  if (t.by && !t.come.some((c) => c.to === t.by && !c.from)) t.come.push({ from: "", to: t.by, note: "" });
  t.avoid = t.avoid || []; t.days = t.days || [];
  return t;
}
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dIso = (s) => (s ? new Date(s + "T12:00") : null);
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const md = (d) => `${MON[d.getMonth()]} ${d.getDate()}${d.getFullYear() !== today.getFullYear() ? " ’" + String(d.getFullYear()).slice(2) : ""}`;
function rangeTxt(from, to) {
  const a = from ? dIso(from) : null, b = to ? dIso(to) : null;
  if (a && b) return +dayOnly(a) === +dayOnly(b) ? md(a) : `${md(a)} – ${md(b)}`;
  if (a) return `after ${md(a)}`;
  if (b) return `by ${md(b)}`;
  return "";
}
function commitOf(j) {      // the most pressing "come" window
  const t = timingOf(j.ref); let best = null;
  for (const c of t.come) {
    const a = c.from ? dayOnly(dIso(c.from)) : null, b = c.to ? dayOnly(dIso(c.to)) : null;
    let k = null;
    if (b && b < today) k = "missed";
    else if (b && (!a || a <= today)) k = "now";
    else if (a && a > today) k = (a - today) / 864e5 <= 14 ? "soon" : "later";
    else if (a && !b) k = "open";            // "after X" and X has come — no longer holds the job back
    const rank = { missed: 0, now: 1, soon: 2, later: 3, open: 4 }[k];
    if (!best || rank < best.rank) best = { k, rank, c };
  }
  return best;
}
const committed = (j) => { const c = commitOf(j); return !!c && (c.k === "now" || c.k === "missed"); };
const notReady = (j) => { const t = timingOf(j.ref); if (!t.come.length) return false; return t.come.every((c) => c.from && dayOnly(dIso(c.from)) > today); };
function reqChips(j) {
  const t = timingOf(j.ref), out = [];
  for (const c of t.come) {
    const k = (() => { const a = c.from ? dayOnly(dIso(c.from)) : null, b = c.to ? dayOnly(dIso(c.to)) : null; return b && b < today ? "missed" : b && (!a || a <= today) ? "now" : a && a > today ? "later" : "open"; })();
    const lbl = k === "missed" ? "! MISSED " : k === "now" ? "✓ COME " : "Come ";
    out.push(`<span class="req ${k}" title="${esc(c.note || "")}">${lbl}${esc(rangeTxt(c.from, c.to))}${c.note ? ` · ${esc(c.note)}` : ""}</span>`);
  }
  for (const a of t.avoid) if (!a.to || dayOnly(dIso(a.to)) >= today) out.push(`<span class="req avoid" title="${esc(a.why || "")}">✕ Not ${esc(rangeTxt(a.from, a.to || a.from).replace(/^after |^by /, ""))}${a.why ? ` · ${esc(a.why)}` : ""}</span>`);
  if (t.days.length && t.days.length < 6) out.push(`<span class="req days">${t.days.map((d) => DOW[d]).join("/")} only</span>`);
  return out.join("");
}
const badgeHtml = (j) => reqChips(j);
/* the editor used in BOTH the Scheduling update pop-up and the client card */
function timingEditor(j) {
  const t = timingOf(j.ref), r = esc(j.ref);
  const row = (c, i, kind) => `<div class="tline ${kind}"><span>${kind === "come" ? "✓" : "✕"} <b>${esc(rangeTxt(c.from, c.to || (kind === "avoid" ? c.from : "")).replace(/^after |^by /, kind === "avoid" ? "" : "$&"))}</b>${(c.note || c.why) ? ` · ${esc(c.note || c.why)}` : ""}</span><button type="button" class="x" data-untm="${kind}:${r}:${i}" title="Remove">×</button></div>`;
  return `<div class="te">
    <div class="rh">When to come</div>
    ${t.come.map((c, i) => row(c, i, "come")).join("")}
    <form class="row" data-come="${r}"><label class="small">From <input type="date" name="from"></label><label class="small">To <input type="date" name="to"></label><input name="note" placeholder="e.g. told client" style="flex:1 1 110px"><button class="btn sm" title="Add a date (fill From only, or both the same), a range, “after” (From only) or “by” (To only)">Add</button></form>
    <div class="rh">Don't come</div>
    ${t.avoid.map((c, i) => row(c, i, "avoid")).join("")}
    <form class="row" data-avoid="${r}"><label class="small">From <input type="date" name="from"></label><label class="small">To <input type="date" name="to"></label><input name="why" placeholder="Why" style="flex:1 1 110px"><button class="btn sm" title="Add a day or a range the crew must NOT come">Add</button></form>
    <div class="rh">Days that work</div>
    <div class="seg sm days">${[1, 2, 3, 4, 5, 6].map((d) => `<button type="button" data-tday="${d}" data-ref="${r}" aria-pressed="${t.days.includes(d)}" title="Only on ${DOW[d]}">${DOW[d]}</button>`).join("")}</div>
    <div class="rh">General job notes</div>
    <textarea class="note2 gnote" rows="3" data-tm="text" data-ref="${r}" placeholder="Anything the scheduler should know">${esc(t.text || "")}</textarea>
  </div>`;
}


/* ================= colours: the app's age gradient (by rank) + its special colours ================= */
const AGE_STOPS = ["#17A05B", "#5DB94A", "#A5CC3A", "#E3D23A", "#F2B134", "#EE8530", "#DE5A2C", "#C8352A", "#8C141E"];
const hx = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function gradientColor(t) { const x = Math.min(1, Math.max(0, t || 0)) * (AGE_STOPS.length - 1), i = Math.min(AGE_STOPS.length - 2, Math.floor(x)), f = x - i, a = hx(AGE_STOPS[i]), b = hx(AGE_STOPS[i + 1]); return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(",")})`; }
const SPECIAL = { emergency: ["#FF4FD8", "Emergency"], priority: ["#FF4FD8", "Priority"], paused: ["#9aa0a6", "Purgatory"], season: ["#3FC1C9", "Waiting for season"] };
const jobColor = (j) => (SPECIAL[j.status] ? SPECIAL[j.status][0] : gradientColor(j.ageT));
function rankAges(jobs) {
  for (const j of jobs) j.status = j.tags.includes("07 **EMERGENCY**") ? "emergency" : j.tags.includes("07 **PRIORITY**") ? "priority" : inPurg(j) ? "paused" : seasonOf(j) && !seasonOf(j).open ? "season" : "age";
  const r = jobs.filter((j) => j.status === "age").sort((a, b) => a.days - b.days), n = r.length;
  for (let i = 0; i < n;) { let k = i; while (k + 1 < n && r[k + 1].days === r[i].days) k++; const t = n > 1 ? (i + k) / 2 / (n - 1) : 0; for (let x = i; x <= k; x++) r[x].ageT = t; i = k + 1; }
  jobs.filter((j) => j.status !== "age").forEach((j) => (j.ageT = null));
}
const ageLabel = (d) => (d < 60 ? `${Math.round(d)} d` : d < 365 ? `${Math.round(d / 30.4)} mo` : `${(d / 365).toFixed(1)} yr`);

/* ================= MAP (owner, Dec 16: "fix my map") =================
   Was a hand-drawn outline map: county lines, no streets, every job at its ZIP CODE's centre plus a random nudge — so jobs
   sat up to a few km from where they really are and most of a town's jobs piled onto one spot. Now: a real street map
   (Leaflet + Esri World Street Map tiles, no key) with every job at its ACTUAL ADDRESS. Addresses are looked up by the
   server (POST /api/dispatch/geocode = US Census geocoder, cached on the server by address, shared with everyone) in small
   batches in the background, and remembered on this device (`gtc-geo-v1`). A job whose address can't be found yet is drawn
   at its zip code's centre, faded with a dashed edge ("approx." in the legend). The map element is made ONCE and moved into
   each new render (the page re-draws its HTML often), so the view, tiles and zoom survive re-draws. MV = null means
   "fit the map to the listed jobs on the next draw" (filters set it); panning / zooming by hand keeps the view. */
const GEOC_KEY = "gtc-geo-v1";
const SHOP_ADDR = "400 Western Dr, Rochester, NY 14623";
const SHOP_FALLBACK = [43.1149, -77.6468];
let GEOC = (() => { try { return JSON.parse(localStorage.getItem(GEOC_KEY) || "{}") || {}; } catch { return {}; } })();
const addrKey = (a) => String(a || "").replace(/,\s*USA$/i, "").trim().toLowerCase();
const saveGeoc = () => { try { localStorage.setItem(GEOC_KEY, JSON.stringify(GEOC)); } catch { /* full: it is only a cache */ } };
const NOT_FOUND_RETRY = 30 * 864e5;                 // an address the geocoder could not place is asked again after 30 days
const geocKnown = (a) => { const v = GEOC[addrKey(a)]; return v !== undefined && !(v && v.miss && Date.now() - v.miss > NOT_FOUND_RETRY); };
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967295; };
function pointOf(j) {
  const g = GEOC[addrKey(j.loc)];
  if (g && isFinite(g.lat)) return { lat: g.lat, lng: g.lng, approx: false };
  const z = GEO.zips[j.zip]; if (!z) return null;
  const a = hash(j.ref) * Math.PI * 2, r = 0.004 + hash(j.ref + "r") * 0.01;        // small nudge so a zip's jobs don't stack exactly
  return { lat: z[1] + Math.sin(a) * r, lng: z[0] + Math.cos(a) * r * 1.4, approx: true };
}
let geocBusy = false, geocStop = false;
async function geocodeMissing(list) {
  if (geocBusy || geocStop || isSample) return;
  const want = [];
  if (!geocKnown(SHOP_ADDR)) want.push({ id: "__shop", addr: SHOP_ADDR });
  const seen = new Set();
  for (const j of list) { const k = addrKey(j.loc); if (!k || seen.has(k) || geocKnown(j.loc)) continue; seen.add(k); want.push({ id: j.ref, addr: j.loc }); }
  if (!want.length) return;
  geocBusy = true;
  try {
    for (let i = 0; i < want.length; i += 40) {                 // small batches: one server call stays well inside its time limit
      const chunk = want.slice(i, i + 40);
      let r;
      try { r = await API("geocode", { method: "POST", body: JSON.stringify({ items: chunk }) }); }
      catch { geocStop = true; break; }                          // not allowed / offline: keep the zip-code points this session
      const pts = r.points || {};
      chunk.forEach((it) => { const v = pts[it.id]; if (v && isFinite(v.lat)) GEOC[addrKey(it.addr)] = { lat: +v.lat, lng: +v.lng }; else if (!r.failed) GEOC[addrKey(it.addr)] = { miss: Date.now() }; });
      saveGeoc();
      drawMarkers();                                             // move the found jobs to their real spot at once
      if (r.failed) { geocStop = true; break; }                  // the Census service is down: try again next visit
    }
  } finally { geocBusy = false; }
  if (scr === "find") render(true);                              // refresh the legend's "approx." count
}
let LM = null;              // { map, el, layer, shop }
let MV = null;              // null = fit to the jobs on the next draw
let MAPLIST = [], MAPSEL = "";
function ensureMap() {
  if (LM) return LM;
  const el = document.createElement("div"); el.id = "map";
  const map = L.map(el, { zoomControl: false, preferCanvas: true, minZoom: 7, maxZoom: 19, worldCopyJump: false });
  L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
    maxZoom: 19, attribution: "Map &copy; Esri, HERE, Garmin, OpenStreetMap contributors",
  }).addTo(map);
  map.setView([43.13, -77.55], 10);
  const layer = L.layerGroup().addTo(map);
  const shop = L.marker(SHOP_FALLBACK, { icon: L.divIcon({ className: "shopstar", html: "★", iconSize: [26, 26], iconAnchor: [13, 13] }), keyboard: false, zIndexOffset: 1000 })
    .bindTooltip("Shop · 400 Western Dr", { direction: "top" }).addTo(map);
  LM = { map, el, layer, shop };
  return LM;
}
function drawMarkers() {
  if (!LM) return;
  const { layer, shop } = LM; layer.clearLayers();
  const sp = GEOC[addrKey(SHOP_ADDR)]; if (sp && isFinite(sp.lat)) shop.setLatLng([sp.lat, sp.lng]);
  const rows = MAPLIST.map((j) => [j, pointOf(j)]).filter(([, p]) => p).sort((a, b) => (a[0].ref === MAPSEL) - (b[0].ref === MAPSEL));
  for (const [j, p] of rows) {
    const sel = j.ref === MAPSEL;
    L.circleMarker([p.lat, p.lng], {
      radius: 5 + Math.min(7, Math.sqrt(hoursOf(j)) * 1.1), fillColor: jobColor(j), fillOpacity: p.approx ? 0.55 : 0.92,
      color: sel ? "#000" : j.delay ? "#2979FF" : "#fff", weight: sel ? 3 : j.delay ? 2.5 : 1.5, dashArray: p.approx && !sel ? "3 3" : null,
    }).bindTooltip(mapTip(j) + (p.approx ? `<div class="mute">Placed by zip code — address not found yet</div>` : ""), { direction: "top", offset: [0, -6], className: "ltip" })
      .on("click", () => openDot(j.ref)).addTo(layer);
  }
  return rows;
}
function fitMap() {
  if (!LM) return;
  const pts = MAPLIST.map(pointOf).filter(Boolean).map((p) => [p.lat, p.lng]);
  if (!pts.length) { LM.map.setView([43.13, -77.55], 10); return; }
  LM.map.fitBounds(L.latLngBounds([...pts, LM.shop.getLatLng()]).pad(0.06), { maxZoom: 15, animate: false });
}
function mapHtml(list, sel) {
  MAPLIST = list; MAPSEL = sel || "";
  const approx = list.filter((j) => { const p = pointOf(j); return p && p.approx; }).length;
  const miss = list.filter((j) => !pointOf(j)).length;
  const ages = list.filter((j) => j.ageT != null).map((j) => j.days).sort((a, b) => a - b);
  const legend = `<div class="lg">${ages.length ? `<span>${ageLabel(ages[0])}</span><i class="grad"></i><span>${ageLabel(ages[ages.length - 1])}</span>` : ""}${Object.entries(SPECIAL).filter(([k]) => list.some((j) => j.status === k)).map(([, [c, l]]) => `<span class="lk"><i style="background:${c}"></i>${l}</span>`).join("")}${approx ? `<span class="mute" title="Their address hasn't been found yet — drawn at the middle of their zip code (faded, dashed edge)">${approx} approx.${geocBusy ? " · finding addresses…" : ""}</span>` : ""}${miss ? `<span class="mute">${miss} not on map</span>` : ""}</div>`;
  return `<div class="mapbox"><div id="mapSlot"></div><div class="mapbtn"><button data-zoom="1" aria-label="Zoom in" title="Zoom in (or scroll / double-click the map)">+</button><button data-zoom="-1" aria-label="Zoom out" title="Zoom out">−</button><button data-zoom="0" aria-label="Fit" title="Fit all the listed jobs">⤢</button></div>${legend}</div>`;
}
function bindMap() {
  const slot = document.getElementById("mapSlot"); if (!slot) return;
  const { map, el } = ensureMap();
  slot.replaceWith(el);
  map.invalidateSize(false);
  drawMarkers();
  if (MV === null) { fitMap(); MV = "fit"; }
  geocodeMissing(MAPLIST);
}
function zoomMap(dir) {
  if (!LM) return;
  if (dir === 0) { MV = null; fitMap(); MV = "fit"; return; }
  if (dir > 0) LM.map.zoomIn(); else LM.map.zoomOut();
}
function openDot(ref) {
  FW.open = FW.open === ref ? "" : ref; render(true);
  const row = document.querySelector(`[data-row="${CSS.escape(FW.open)}"]`); if (row) row.scrollIntoView({ block: "center", behavior: "smooth" });
}

/* ================= SCREEN 1 · FIND WORK ================= */
/* MOST URGENT (owner, Dec 4): 1 Emergency / HMI / Priority · 2 weeks past the promise (promised 10–12, waiting 14 = 2 past)
   · 3 total weeks waiting · 4 sold date · 5 zone. */
/* EMERGENCY / PRIORITY (owner, Dec 4): ALWAYS at the top of the list, whatever the filters, pink on the map. */
const tierOf = (j) => (j.tags.includes("07 **EMERGENCY**") ? 0 : j.tags.includes("07 **PRIORITY**") ? 1 : committed(j) ? 2 : 3);   // 2 = a "come" window that is on now, or missed
const pinned = (j) => tierOf(j) < 2;
const pastBy = (j) => (j.aPast != null ? j.aPast : -1e9);
const urgent = (a, b) => tierOf(a) - tierOf(b) || Math.floor(pastBy(b) + 1e-6) - Math.floor(pastBy(a) + 1e-6) || (b.delay ? 1 : 0) - (a.delay ? 1 : 0) || pastBy(b) - pastBy(a) || b.weeks - a.weeks || (a.sold || 0) - (b.sold || 0) || String(a.zone).localeCompare(String(b.zone), undefined, { numeric: true });
/* TAG FILTERS (owner, Dec 4): crew size 2 / 3 / 4 (any picked), INCLUDE tags (any / all) and EXCLUDE tags (any / all). */
const AERIAL = [["02 BUCKET", "Bucket"], ["02 CLIMBABLE", "Climbable"], ["02 CLIMBING", "Climbing"], ["02 GROUND", "Ground"], ["02 LIFT REGULAR", "Lift"], ["02 LIFT TALL!", "Tall lift"], ["02 REQUIRED", "Required"]];
const EQUIP = [["03 AVANT", "Avant"], ["03 AVANT_BIG", "Big Avant"]];
const tnorm = (t) => String(t).toUpperCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
const hasTag = (j, t) => j.tags.some((x) => tnorm(x) === tnorm(t));
let FW = { sizes: [], inc: { tags: [], all: false }, exc: { tags: [], all: false }, seasons: {}, zones: [], ready: true, sched: true, hop: ">=", hv: "", warn: "", q: "", sort: "urgent", short: [], open: "" };
try { FW = { ...FW, ...store.get("gtc-find-v3", {}), open: "" }; } catch {}
let _fwKey = "";
const saveFW = () => { const k = JSON.stringify({ ...FW, open: "", short: [], railOpen: 0, moreOpen: 0 }); if (k !== _fwKey) { _fwKey = k; SHOWN = 60; } store.set("gtc-find-v3", { ...FW, open: "" }); };
const sizeOf = (j) => j.tags.map((t) => +(t.match(/^#(\d) PERSON/) || [])[1]).filter(Boolean);
function passTagsFW(j) {
  if (FW.sizes.length && !sizeOf(j).some((n) => FW.sizes.includes(n))) return false;
  const I = FW.inc.tags, X = FW.exc.tags;
  if (I.length && !(FW.inc.all ? I.every((t) => hasTag(j, t)) : I.some((t) => hasTag(j, t)))) return false;
  if (X.length && (FW.exc.all ? X.every((t) => hasTag(j, t)) : X.some((t) => hasTag(j, t)))) return false;
  return true;
}
function passHours(j) {
  const v = parseFloat(FW.hv); if (!isFinite(v)) return true;
  const h = inU(hoursOf(j));
  return FW.hop === ">=" ? h >= v - 1e-9 : FW.hop === "<=" ? h <= v + 1e-9 : Math.abs(h - v) < 0.5;
}
const seasonPass = (j) => { const ks = seasonKeys(j); return !ks.length || ks.some((k) => FW.seasons[k] !== false); };
const crewDayH = () => 3 * OSH_DAY;
/* TAG FILTER — ALL TAGS (owner, Dec 16: "I need all the possible tags … in includes and excludes"). Before, only tags found on
   the jobs of the current upload showed (the rest hid under "More tags", and #N PERSON / 08 season tags were never offered).
   Now every SingleOps job tag (alltags.json = the 71 tags of the field app's SingleOps list, in SingleOps' groups — copied,
   Dispatch never imports field-app code) is offered in both boxes, grouped; any tag on a job that isn't on that list shows
   under "Other". Tags no listed job carries are dimmed (count 0) but can still be picked. */
function tagBox(kind, base) {
  const box = FW[kind];
  const short = new Map([...AERIAL, ...EQUIP]);
  const known = new Set(ALL_TAGS.flatMap(([, ts]) => ts.map(tnorm)));
  const extra = {}; base.forEach((j) => j.tags.forEach((t) => { if (!known.has(tnorm(t))) extra[t] = 1; }));
  const counts = {}; base.forEach((j) => j.tags.forEach((t) => { const k = tnorm(t); counts[k] = (counts[k] || 0) + 1; }));
  const n = (t) => counts[tnorm(t)] || 0;
  const label = (t) => { for (const [k, l] of short) if (tnorm(k) === tnorm(t)) return l; return t.replace(/^\d\d /, ""); };
  const chip = (t) => { const on = box.tags.some((x) => tnorm(x) === tnorm(t)), c = n(t);
    return `<button class="chip sm tc${c || on ? "" : " zero"}" style="${tagStyle(t)}" title="${kind === "inc" ? "Include" : "Exclude"} jobs tagged ${esc(t)}${c ? "" : " (none in this list)"}" data-${kind}="${esc(t)}" data-s="${on ? (kind === "inc" ? "in" : "out") : ""}">${on ? (kind === "inc" ? "✓ " : "✕ ") : ""}${esc(label(t))}<span class="c">${c}</span></button>`; };
  const groups = [...ALL_TAGS, ...(Object.keys(extra).length ? [["Other", Object.keys(extra).sort()]] : [])];
  const top = groups.filter(([g]) => /^(Access|Required|Equipment)$/.test(g));
  const rest = groups.filter(([g]) => !/^(Access|Required|Equipment)$/.test(g));
  const picked = rest.reduce((a, [, ts]) => a + ts.filter((t) => box.tags.some((x) => tnorm(x) === tnorm(t))).length, 0);
  const open = FW.moreOpen ? FW.moreOpen[kind] !== false : true;
  const row = ([g, ts]) => `<div class="tgl">${esc(g)}</div><div class="chips">${ts.map(chip).join("")}</div>`;
  return `<div class="tbox ${kind}"><div class="tbh"><b>${kind === "inc" ? "Include" : "Exclude"}</b><div class="seg xs"><button data-${kind}mode="any" aria-pressed="${!box.all}" title="${kind === "inc" ? "Show jobs with at least one of the picked tags" : "Hide jobs with any of the picked tags"}">Any</button><button data-${kind}mode="all" aria-pressed="${box.all}" title="${kind === "inc" ? "Show only jobs with every picked tag" : "Hide only jobs with every picked tag"}">All</button></div>${box.tags.length ? `<button class="lnk" data-${kind}clear="1">clear</button>` : ""}</div>
    ${top.map(row).join("")}
    <details data-more="${kind}"${open ? " open" : ""}><summary class="small mute">All other tags (${rest.reduce((a, [, ts]) => a + ts.length, 0)})${picked ? ` · ${picked} picked` : ""}</summary>${rest.map(row).join("")}</details></div>`;
}
function findScreen() {
  const cd = crewDayH(), words = FW.q.toLowerCase().split(/\s+/).filter(Boolean);
  const base = M.jobs.filter((j) => shown(j) && !inPurg(j) && (FW.sched || !j.sch));
  const pass = (j) => (!FW.zones.length || FW.zones.includes(j.zone || "?")) && passHours(j) && seasonPass(j) && (!FW.ready || !notReady(j)) && passTagsFW(j)
    && (!words.length || words.every((w) => `${j.ref} ${j.last} ${j.first} ${j.loc} ${j.town} ${j.tags.join(" ")} ${j.note} ${j.soInternal} ${timingOf(j.ref).text || ""}`.toLowerCase().includes(w)));
  const fits = base.filter(pass);
  const cnt = (k) => fits.filter((j) => j.pstate === k || (k === "flex" && j.pstate === "none")).length;
  const sorter = FW.sort === "urgent" ? urgent : FW.sort === "zone" ? (a, b) => String(a.zone || "zz").localeCompare(String(b.zone || "zz"), undefined, { numeric: true }) || urgent(a, b) : FW.sort === "old" ? (a, b) => b.weeks - a.weeks : FW.sort === "big" ? (a, b) => hoursOf(b) - hoursOf(a) : (a, b) => hoursOf(a) - hoursOf(b);
  const pins = M.jobs.filter(pinned).sort(urgent);                 // never filtered out
  const list = [...pins, ...fits.filter((j) => !pinned(j) && (!FW.warn || j.pstate === FW.warn || (FW.warn === "flex" && j.pstate === "none"))).sort(sorter)];
  const zonesList = [...new Set(base.map((j) => j.zone || "?"))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  const short = FW.short.map((r) => M.jobs.find((j) => j.ref === r)).filter(Boolean), shortH = short.reduce((t, j) => t + hoursOf(j), 0);
  const W = [["", "All", "", new Set([...fits, ...M.jobs.filter(pinned)]).size], ["late", "Late", "red", cnt("late")], ["due", "Due ≤2 wk", "amber", cnt("due")], ["ok", "On track", "green", cnt("ok")], ["flex", "Flexible", "grey", cnt("flex")]];
  const sum = list.reduce((t, j) => t + hoursOf(j), 0), back = base.filter(returnedLately).length;
  return `<div class="fw">
  <aside class="rail"><details class="railx"${window.innerWidth > 700 || FW.railOpen ? " open" : ""}><summary class="railsum">Filters</summary>
    <div class="rh">Crew size</div>
    <div class="seg sm">${[2, 3, 4].map((n) => `<button data-csize="${n}" aria-pressed="${FW.sizes.includes(n)}" title="Show #${n} PERSON jobs (pick several to combine)">${n}</button>`).join("")}</div>
    ${tagBox("inc", base)}
    ${tagBox("exc", base)}
    <div class="rh">${UNIT}</div>
    <div class="row hrsf"><select id="hOp" title="Hours: at least, at most, or about equal to">${[[">=", "≥"], ["<=", "≤"], ["=", "="]].map(([k, l]) => `<option value="${k}"${FW.hop === k ? " selected" : ""}>${l}</option>`).join("")}</select><input id="hV" type="number" inputmode="decimal" step="0.5" min="0" value="${esc(FW.hv)}" placeholder="any">${FW.hv !== "" ? `<button class="lnk" id="hClear">clear</button>` : ""}</div>
    <div class="rh">Seasons</div>
    <div class="seas">${seasonKeyList.map((k) => { const w = seasonNow(k), sj = base.filter((j) => seasonKeys(j).includes(k)), n = sj.length, hrs = sj.reduce((t, j) => t + hoursOf(j), 0), on = FW.seasons[k] !== false;
      return `<label class="sea${w.inNow ? " lit" : ""}${on ? "" : " offs"}"><input type="checkbox" title="Untick to hide jobs tagged only for this season" data-season="${k}"${on ? " checked" : ""}><b>${SEASON_LABEL[k]}${w.inNow ? " ●" : ""}</b><span title="${n} job${n === 1 ? "" : "s"}">${n}</span><small>${w.inNow ? `${w.wd} d left` : w.wd != null ? `in ${w.wd} d` : ""}${n ? `${w.wd != null ? " · " : ""}<em title="Hours of work on these jobs">${H(hrs, 0)}</em>` : ""}</small></label>`; }).join("")}</div>
    <div class="rh">Zones ${FW.zones.length ? `<button class="lnk" id="zAll">all</button>` : ""}</div>
    <div class="zgrid">${zonesList.map((z) => `<button class="zc${FW.zones.includes(z) ? " on" : ""}" data-zpick="${esc(z)}" style="--zc:${zoneColor(z)}" title="${esc(/^\d+$/.test(z) ? "Zone " + z : z === "?" ? "No zone" : z)}">${esc(/^\d+$/.test(z) ? z : z === "?" ? "?" : "X")}</button>`).join("")}</div>
    <label class="tick"><input type="checkbox" title="Hide jobs whose “come after” date hasn't arrived yet" id="ready"${FW.ready ? " checked" : ""}> Hide “come after” jobs</label>
    <label class="tick"><input type="checkbox" title="Show jobs that already have a date in SingleOps" id="schedOk"${FW.sched ? " checked" : ""}> Include scheduled</label>
  </details></aside>
  <section class="fwlist">
    <div class="tools">
      <div class="seg wseg">${W.map(([k, l, c, n]) => `<button data-warn="${k}" class="${c}" aria-pressed="${FW.warn === k}" title="${{ "": "All jobs", late: "Past the promise window", due: "Promise window ends within 2 weeks", ok: "Promise window still ahead", flex: "99 / no promise / winter" }[k]}">${l} <b>${n}</b></button>`).join("")}</div>
      <input type="search" id="fwq" placeholder="Search" value="${esc(FW.q)}">
      <select id="fwSort" title="Sort the list">${[["urgent", "Most urgent"], ["zone", "By zone"], ["old", "Longest waiting"], ["big", "Biggest"], ["small", "Smallest"]].map(([k, l]) => `<option value="${k}"${FW.sort === k ? " selected" : ""}>${l}</option>`).join("")}</select>
    </div>
    <div class="sumline"><b>${list.length}</b> jobs · ${hoursTotals(list)} · <b>${fmt(sum / OSH_DAY, 1)}</b> person-days${back ? ` · <span class="pill purg">${back} back from Purgatory</span>` : ""}</div>
    ${list.length ? findTable(list) : `<div class="empty">No jobs match.</div>`}
  </section>
  <section class="fwmap">${mapHtml(list.filter((j) => !inPurg(j)), FW.open)}</section></div>
  ${short.length ? `<div class="shortbar"><span><b>${short.length}</b> picked · <b>${H(shortH)}</b> · <b>${fmt(shortH / OSH_DAY, 2)}</b> person-days</span><span class="mute">${short.map((j) => esc(j.last)).join(", ")}</span><span><button class="btn sm" id="copyShort" title="Copy the picked jobs as a list">Copy</button> <button class="btn sm" id="clearShort" title="Un-pick all">Clear</button></span></div>` : ""}`;
}
function promiseCell(j) {
  const t = tierOf(j);
  if (t < 2) return `<span class="pill" style="background:#FF4FD8;color:#fff" title="Always pinned to the top">${t === 0 ? "Emergency" : "Priority"}</span>`;
  const conflict = j.delayConflict ? `<div class="cdflag" title="SingleOps' promise changed after you set the client delay">SingleOps changed the promise <button class="lnk" data-cdkeep="${esc(j.ref)}" title="Keep my client delay dates">Keep client delay</button><button class="lnk" data-cduse="${esc(j.ref)}" title="Drop the client delay and use SingleOps' new promise">Use SingleOps</button></div>` : "";
  if (inPurg(j)) return `<span class="pill flex">${j.cPast != null ? "Contract: " + pastTxt(j.cPast, j.cEnd) : esc(j.plabel)}</span>${conflict}`;
  if (j.adjusted) { const cls = j.pstate === "late" ? "late" : j.pstate === "due" ? "due" : "ok";
    return `${j.cPast != null ? `<div><span class="pill flex">Contract: ${pastTxt(j.cPast, j.cEnd)}</span></div>` : ""}<div><span class="pill ${cls}${j.delay ? " cdp" : ""}" title="${j.delay ? `Client delay set ${mdy(new Date(j.delay.at))}${j.delay.reason ? " — " + esc(j.delay.reason) : ""}` : ""}${j.paused ? ` · ${j.paused} days in Purgatory don't count` : ""}">${j.delay ? "Client delay" : "Paused"}: ${pastTxt(j.aPast, j.aEnd)}</span></div>${conflict}`; }
  if (j.pstate === "late") return `<span class="pill late">${j.seasonWin ? `missed ${esc(j.seasonWin.label)} · ` : "promised "}${md(j.from)} – ${md(j.to)}</span>${conflict}`;
  if (j.pstate === "due") return `<span class="pill due">${j.seasonWin ? esc(j.seasonWin.label) + ": " : ""}due ${md(j.to)}</span>${conflict}`;
  if (j.pstate === "ok") return `<span class="pill ok">${j.seasonWin ? `${esc(j.seasonWin.label)}: ${md(j.from)} – ${md(j.to)}` : `${md(j.from)} – ${md(j.to)}`}</span>`;
  return `<span class="pill flex">${esc(j.plabel)}</span>`;
}
/* ================= SCREEN · PURGATORY (own tab) ================= */
function purgScreen() {
  const now = M.jobs.filter((j) => shown(j) && inPurg(j)).sort(urgent);
  const back = M.jobs.filter((j) => shown(j) && returnedLately(j)).sort((a, b) => purgUntil(b) - purgUntil(a));
  const row = (j, isBack) => { const p = purgOf(j) || {}, r = esc(j.ref);
    return `<tr><td data-l="Client" class="wide"><b>${esc(j.last)}</b>${j.first ? `, ${esc(j.first)}` : ""} <span class="mute">#${r} · ${esc(j.town)}</span>${j.onHold ? ` <span class="pill purg">On hold in SingleOps</span>` : ""}${j.tags.length ? "" : ` <span class="notag">NO TAGS</span>`}<div class="tl2">${j.tags.map(tagMini).join("")}</div>
      ${timingOf(j.ref).text ? `<div class="snote">${esc(timingOf(j.ref).text)}</div>` : ""}${j.soInternal ? `<div class="jn pre">📝 <b>Internal notes:</b> ${esc(j.soInternal)}</div>` : ""}${j.soCrew ? `<div class="jn pre">👷 ${esc(j.soCrew)}</div>` : ""}${j.note ? `<div class="jn pre">🗒 ${esc(j.note)}</div>` : ""}</td>
      <td data-l="Why">${esc(p.reason || (j.onHold ? "On hold in SingleOps" : "—"))}${p.at ? `<div class="small mute">since ${mdy(new Date(p.at))}</div>` : ""}</td>
      <td data-l="Waiting" class="r">${fmt(j.weeks, 1)} wk<div class="small">${promiseCell(j)}</div></td><td data-l="${UNIT}" class="r">${HN(hoursOf(j))}</td>
      <td data-l="Back on">${isBack ? `<b>${mdy(purgUntil(j))}</b>` : `<input type="date" data-purgdate="${r}" value="${esc(p.until || "")}" title="On this date the job goes back in the backlog by itself">`}</td>
      <td data-l="">${isBack ? `<button class="btn sm" data-purgask="${r}" title="Send this job back to Purgatory and pick a new return date">${PAUSE_ICON} Again</button>` : `<button class="btn sm" data-unpurg="${r}" title="Take this job out of Purgatory and put it back in the backlog today">Backlog now</button>`}</td></tr>`; };
  const head = `<thead><tr><th>Client</th><th>Why</th><th class="r">Waiting</th><th class="r">${UNIT}</th><th>Back on</th><th></th></tr></thead>`;
  const noDate = now.filter((j) => !purgUntil(j)).length;
  return `<div class="sumline"><b>${now.length}</b> in Purgatory · ${H(now.reduce((t, j) => t + hoursOf(j), 0), 0)}${noDate ? ` · <span class="neg">${noDate} with no return date</span>` : ""}</div>
    ${now.length ? `<div class="scroll"><table class="pt stack">${head}<tbody>${now.map((j) => row(j, false)).join("")}</tbody></table></div>` : `<div class="empty">Nobody in Purgatory.</div>`}
    ${back.length ? `<div class="rh" style="margin-top:16px">Back in the backlog (last 14 days)</div><div class="scroll"><table class="pt stack">${head}<tbody>${back.map((j) => row(j, true)).join("")}</tbody></table></div>` : ""}`;
}
/* CLIENT DELAY pop-up — the client's new 2-week window */
let CQ = null;
function delayModal() {
  if (!CQ) return ""; const j = M.jobs.find((x) => x.ref === CQ); if (!j) return "";
  const d = delayOf(j.ref) || {}, start = d.from || iso(addDays(today, 7));
  const xmas = new Date(today.getFullYear(), 11, 26), q = [["1–3 wk", 0], ["2–4 wk", 7], ["3–5 wk", 14], ["4–6 wk", 21], ["6–8 wk", 35]];
  return `<div class="modal" id="cdmodal"><form class="mbox" id="cdForm">
    <h3>Client delay · ${esc(j.last)}${j.first ? ", " + esc(j.first) : ""}</h3>
    <div class="small mute">Contract: ${j.cPast != null ? pastTxt(j.cPast, j.cEnd) : esc(j.plabel)}</div>
    <label class="rh">New window starts</label>
    <input type="date" name="from" id="cdFrom" value="${esc(start)}" required>
    <div class="chips">${q.map(([l, n]) => `<button type="button" class="chip sm" data-cdq="${iso(addDays(today, n))}" title="Window ${mdy(addDays(today, n))} – ${mdy(addDays(today, n + 21))}">${l}</button>`).join("")}${xmas > today ? `<button type="button" class="chip sm" data-cdq="${iso(xmas)}" title="After Christmas">After Christmas</button>` : ""}</div>
    <div class="small" id="cdWin">Window ${mdy(dIso(start))} – ${mdy(addDays(dIso(start), 21))}</div>
    <label class="rh">Why</label>
    <input name="reason" value="${esc(d.reason || "")}" placeholder="e.g. client asked to come after Christmas">
    <div class="row" style="justify-content:flex-end;margin-top:12px">${d.from ? `<button type="button" class="btn" data-cdremove="${esc(j.ref)}" title="Remove the client delay — back to the contract promise">Remove delay</button>` : ""}<button type="button" class="btn" id="cdCancel">Cancel</button><button class="btn primary" title="Save the client's new window">Save</button></div>
  </form></div>`;
}
/* NO TAG ALERT — pick a rep, copy their untagged jobs as a message */
let NT = null;     // null = closed, "" = choosing, "<rep>" = chosen
function noTagModal() {
  if (NT == null) return "";
  const none = M.jobs.filter((j) => !j.tags.length), reps = {}; none.forEach((j) => (reps[j.rep || "No rep"] = (reps[j.rep || "No rep"] || 0) + 1));
  const js = none.filter((j) => (j.rep || "No rep") === NT);
  const first = String(NT).split(/[ ,]/)[0];
  const txt = NT ? `Hi ${first}, these jobs of yours have no tags in SingleOps. Could you add their tags (crew size, aerial, equipment, season, scheduling) so we can schedule them?\n\n` + js.map((j) => `#${j.ref} — ${[j.first, j.last].filter(Boolean).join(" ")} — ${j.loc.replace(/, USA$/, "")}`).join("\n") + `\n\nThanks!` : "";
  return `<div class="modal" id="ntmodal"><div class="mbox">
    <h3>No tag alert</h3>
    ${none.length ? `<label class="rh">Which rep?</label><div class="chips">${Object.entries(reps).sort().map(([r, n]) => `<button type="button" class="chip" data-ntrep="${esc(r)}" data-s="${NT === r ? "in" : ""}" title="Make the message for ${esc(r)}">${esc(r)} <span class="c">${n}</span></button>`).join("")}</div>` : `<p>Every job has tags.</p>`}
    ${NT ? `<textarea id="ntText" class="note2" rows="10">${esc(txt)}</textarea><div class="row" style="justify-content:flex-end"><span class="small mute" id="ntDone"></span><button type="button" class="btn primary" id="ntCopy" title="Copy the message, then paste it into a text or email to the rep">Copy</button></div>` : ""}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" id="ntClose">Close</button></div>
  </div></div>`;
}
/* the pop-up that sends a job to Purgatory — asks when it comes back */
let PQ = null;   // ref being sent
function purgModal() {
  if (!PQ) return "";
  const j = M.jobs.find((x) => x.ref === PQ); if (!j) return "";
  const p = purgOf(j) || {}, q = [["2 wk", 14], ["1 mo", 30], ["2 mo", 61], ["3 mo", 91], ["6 mo", 182]];
  const spring = new Date(today.getFullYear() + (today.getMonth() >= 3 ? 1 : 0), 3, 1);
  return `<div class="modal" id="pmodal"><form class="mbox" id="purgForm">
    <h3>${PAUSE_ICON} Purgatory · ${esc(j.last)}${j.first ? ", " + esc(j.first) : ""}</h3>
    <label class="rh">Back in the backlog on</label>
    <input type="date" name="until" id="pmUntil" value="${esc(p.until || iso(addDays(today, 30)))}" required>
    <div class="chips">${q.map(([l, d]) => `<button type="button" class="chip sm" data-qd="${iso(addDays(today, d))}" title="Back on ${mdy(addDays(today, d))}">${l}</button>`).join("")}<button type="button" class="chip sm" data-qd="${iso(spring)}">Apr 1</button></div>
    <label class="rh">Why</label>
    <input name="reason" value="${esc(p.reason || "")}" placeholder="e.g. waiting on neighbor permission">
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button type="button" class="btn" id="pmCancel">Cancel</button><button class="btn primary" title="Move the job to Purgatory until the date above">Send to Purgatory</button></div>
  </form></div>`;
}

/* ================= SCREEN 2 · CLIENT WAITS ================= */
function estimates(Fc) {
  const rows = Fc.rows, perDay = (d) => { const k = (d.getFullYear() - today.getFullYear()) * 12 + d.getMonth() - today.getMonth(); const r = rows[Math.min(Math.max(k, 0), rows.length - 1)]; const days = k <= 0 ? r.remaining : r.workable; return days > 0 ? r.afterPrio / days : 0; };
  const nextWD = (d) => { let n = addDays(d, 1); while (n.getDay() === 0 || n.getDay() === 6) n = addDays(n, 1); return n; };
  let day = today; while (day.getDay() === 0 || day.getDay() === 6) day = addDays(day, 1);
  let cap = perDay(day);
  const take = (h) => { let guard = 0; while (h > 1e-6 && guard++ < 2000) { const t = Math.min(h, cap); h -= t; cap -= t; if (cap <= 1e-6) { day = nextWD(day); cap = perDay(day); } } };
  const keyOf = (j) => { let k = j.promise === "Winter" ? new Date(today.getFullYear() + (today.getMonth() > 2 ? 1 : 0), 0, 1) : (typeof j.promise === "number" && j.promise < 99) || j.seasonWin ? j.from : addDays(dayOnly(j.sold || today), 182); const s = seasonOf(j); if (s && !s.open && s.opens > k) k = s.opens; const cs = timingOf(j.ref).come.filter((c) => c.from).map((c) => dIso(c.from)); const a = cs.length ? new Date(Math.min(...cs)) : null; if (a && a > k) k = a; return k; };
  M.jobs.forEach((j) => (j.est = null));
  const live = M.jobs.filter((j) => shown(j) && !inPurg(j));
  live.filter((j) => j.sch).forEach((j) => { j.est = { start: dayOnly(j.sch.on), end: dayOnly(j.sch.on), sched: true }; take(hoursOf(j)); });
  for (const j of live.filter((j) => !j.sch).sort((a, b) => keyOf(a) - keyOf(b) || b.weeks - a.weeks)) { const start = day; take(hoursOf(j)); j.est = { start, end: day }; }
  for (const j of M.jobs) { j.projLate = !!(j.est && j.to && j.pstate !== "late" && j.est.start > j.to); j.projBy = j.projLate ? (j.est.start - j.to) / 6048e5 : 0; }
}
const tagHtml = (j) => (j._tagKey === j.tags.join("|") ? j._tagHtml : ((j._tagKey = j.tags.join("|")), (j._tagHtml = j.tags.map(tagMini).join(""))));
const tagMini = (t) => `<span class="tm" style="${tagStyle(t)}" title="${esc(t)}">${esc(t.replace(/^\d\d /, "").replace(/^#(\d) PERSON$/, "$1P"))}</span>`;
const isWinter = (j) => j.tags.includes("08 WINTER") || j.promise === "Winter";
/* the big number on each row = where the job stands against its PROMISE (owner, Dec 4) */
function promiseBadge(j) {
  const t = tierOf(j);
  if (t < 2) return `<span class="pb pin" title="Always pinned to the top"><b>${t === 0 ? "EMG" : "PRI"}</b><i>${t === 0 ? "emergency" : "priority"}</i></span>`;
  if (inPurg(j)) return `<span class="pb grey" title="In Purgatory — the promise clock is stopped"><b>${PAUSE_ICON}</b><i>Purgatory</i></span>`;
  if (j.aPast == null) return `<span class="pb grey" title="${esc(j.plabel)}"><b>99</b><i>no date</i></span>`;
  const w = j.aPast, cls = j.pstate === "late" ? "red" : j.pstate === "due" ? "amber" : "green";
  return `<span class="pb ${cls}${j.delay ? " cd" : ""}" title="${j.delay ? "Client delay window" : j.seasonWin ? j.seasonWin.label + " window" : "Promise window"} ${md(j.from)} – ${md(j.to)}"><b>${fmt(Math.abs(w), 1)}</b><i>${w > 0 ? "wk past" : "wk left"}</i></span>`;
}
/* the SingleOps job number opens SingleOps' search for that job, like MTS Field's on-site screen */
const soUrl = (ref) => `https://app.singleops.com/search/full_global_search?search_string=${encodeURIComponent(String(ref).split("-")[0])}`;
const soLink = (j) => `<a class="refn solink" href="${soUrl(j.ref)}" target="_blank" rel="noopener" title="Open job ${esc(String(j.ref).split("-")[0])} in SingleOps">#${esc(j.ref)} ↗</a>`;
/* a rough outline of the job's line items: labor hours by kind + what else was sold */
function liSummary(j) {
  if (!j.items || !j.items.length) return `<div class="small mute">Line items: upload the SingleOps Line item export to see them.</div>`;
  const lab = {}, svc = {};
  for (const it of j.items) { const k = it.name.replace(/\s*labor\s*/i, " ").trim().toUpperCase() || it.name.toUpperCase();
    if (/labor/i.test(it.cat) || /labor/i.test(it.name)) lab[k] = (lab[k] || 0) + it.qty; else svc[it.name] = (svc[it.name] || 0) + it.qty; }
  const L = Object.entries(lab).sort((a, b) => b[1] - a[1]), S = Object.entries(svc);
  return `<div class="lisum">${L.map(([k, h]) => `<span class="lis"><b>${esc(k)}</b> ${H(h, 1)}</span>`).join("")}${S.length ? `<span class="small mute">also: ${S.map(([n, q]) => `${esc(n)} ×${fmt(q, q % 1 ? 1 : 0)}`).join(" · ")}</span>` : ""}</div>`;
}
function notesLine(j) {
  const gn = timingOf(j.ref).text, inn = j.soInternal || j.note;
  return (gn ? `<div class="snote">${esc(gn)}</div>` : "") + (inn ? `<div class="inote" title="${esc(inn)}">📝 ${esc(inn)}</div>` : "");
}
/* SPEED (Dec 4): draw the first rows now and the rest as you scroll. Totals, map and sorting always use the whole list. */
let SHOWN = 60;
function findTable(list) {
  const rows = list.slice(0, Math.max(SHOWN, list.findIndex((x) => x.ref === FW.open) + 1)).map((j) => {
    const open = FW.open === j.ref, on = FW.short.includes(j.ref), cm = commitOf(j), r = esc(j.ref);
    const cls = `jrow s-${j.pstate}${open ? " open" : ""}${cm && cm.k === "now" ? " commit" : ""}${cm && cm.k === "missed" ? " missed" : ""}${isWinter(j) ? " winter" : ""}${pinned(j) ? " pin" : ""}`;
    const h = hoursOf(j);
    return `<div class="${cls}" data-row="${r}">
      <div class="c1"><input type="checkbox" data-pick="${r}"${on ? " checked" : ""} aria-label="Pick" title="Pick this job — picked jobs are totalled at the bottom">${promiseBadge(j)}</div>
      <div class="c2">
        <div class="l1">${j.zone ? `<span class="zone" style="background:${zoneColor(j.zone)}" title="Zone ${esc(j.zone)}">${esc(/^\d+$/.test(j.zone) ? j.zone : "X")}</span>` : ""}<b class="nm">${esc(j.last)}${j.first ? `, ${esc(j.first)}` : ""}</b><span class="town">${esc(j.town)}</span>${soLink(j)}${j.noSeason ? `<span class="notag nsea" title="Promise 99 with no 08 season tag — it has no date at all">99 · NO SEASON</span>` : ""}${j.tags.length ? "" : `<span class="notag" title="This job has no tags in SingleOps — use No tag alert to ask the rep">NO TAGS</span>`}${inPurg(j) ? `<span class="pill purg">Purgatory</span>` : ""}${j.sch ? `<span class="tb info" title="Scheduled in SingleOps">📌 ${md(j.sch.on)}</span>` : ""}${returnedLately(j) ? `<span class="tb wait">back from Purgatory</span>` : ""}</div>
        <div class="ww"><span class="wdot" style="background:${jobColor(j)}"></span>Weeks waiting <b>${fmt(j.weeks, 1)}</b><span class="mute">· sold ${md(j.sold)}</span></div>
        <div class="l2">${pinned(j) ? "" : promiseCell(j)}${reqChips(j)}</div>
        <div class="l3">${tagHtml(j)}</div>
        ${notesLine(j)}
      </div>
      <div class="c3"><b class="hrs ${h > 24 ? "hrsL" : h >= 12 ? "hrsM" : "hrsS"}">${HN(h)}</b><small>${UNIT}</small>${j.stumpH ? `<div class="hsplit">${HN(j.treeH)} tree${STUMPS ? ` <span class="stx">+ ${HN(j.stumpH)} stump</span>` : ""}</div>` : ""}
        <div class="acts"><button class="ib" data-suask="${r}" title="Scheduling update: when to come, don't come, general job notes, client called in">${CAL_ICON}</button><button class="ib" data-purgask="${r}" title="Send to Purgatory">${PAUSE_ICON}</button></div></div>
    </div>${open ? `<div class="jdet">${jobDetail(j)}</div>` : ""}`;
  }).join("");
  return `<div class="jlist">${rows}</div>${list.length > SHOWN ? `<button class="btn more" id="moreRows" title="Show more jobs (they also load as you scroll)">Show more · ${list.length - SHOWN} left</button>` : ""}`;
}
function jobDetail(j) {
  const r = esc(j.ref), s = seasonOf(j);
  return `<div class="jd2"><div>${esc(j.loc.replace(/, USA$/, ""))} · ${esc(j.rep)} · ${money(j.price)} · sold ${md(j.sold)}${s && !s.open ? ` · ${esc(s.names.map((k) => SEASON_LABEL[k]).join("/"))} opens ${md(s.opens)}` : ""}</div>
    <div class="dn"><div class="rh">Line items</div>${liSummary(j)}</div>
    ${splitLine(j, true)}
    ${j.soInternal ? `<div class="dn"><div class="rh">SingleOps internal notes</div><div class="jn pre">${esc(j.soInternal)}</div></div>` : ""}
    ${j.soCrew ? `<div class="dn"><div class="rh">SingleOps crew notes</div><div class="jn pre">${esc(j.soCrew)}</div></div>` : ""}
    ${j.note ? `<div class="dn"><div class="rh">Job notes (workbook)</div><div class="jn pre">${esc(j.note)}</div></div>` : ""}
    ${lineItemsFold(j)}
    <div class="row"><button class="btn sm primary" data-suask="${r}" title="When to come, don't come, general job notes, client called in — without leaving Find work">${CAL_ICON} Scheduling update</button><button class="btn sm" data-cdask="${r}" title="The client asked us to wait — set their new window">Client delay</button><button class="btn sm" data-purgask="${r}" title="Put this job on hold and pick the date it comes back">${PAUSE_ICON} Purgatory</button><button class="btn sm" data-goclient="${r}" title="Open this job in the Wait List (whole history)">Wait List ›</button></div></div>`;
}

/* SCHEDULING UPDATE pop-up — quick edits from Find work, the page stays where it is */
let SUQ = null;
function suModal() {
  if (!SUQ) return ""; const j = M.jobs.find((x) => x.ref === SUQ); if (!j) return "";
  const log = logOf(j.ref).slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4), r = esc(j.ref);
  return `<div class="modal" id="sumodal"><div class="mbox wide">
    <div class="row" style="margin:0;justify-content:space-between"><h3>${CAL_ICON} ${esc(j.last)}${j.first ? ", " + esc(j.first) : ""} <span class="mute small">#${r} · ${esc(j.town)}</span></h3><button type="button" class="btn sm" id="suClose" title="Close">Done</button></div>
    <div class="l2">${promiseCell(j)}</div>
    ${timingEditor(j)}
    <div class="rh">Client called in</div>
    <form class="row" data-log="${r}"><input type="hidden" name="kind" value="Client called in"><input type="hidden" name="date" value=""><input name="text" placeholder="What did they say?" style="flex:1 1 200px"><button class="btn sm primary" title="Log “Client called in” with today's date">Log call</button></form>
    ${log.length ? `<ul class="log">${log.map((e) => `<li><b>${esc(e.kind)}</b> <span class="mute small">${md(new Date(e.at))}</span>${e.text ? `<div>${esc(e.text)}</div>` : ""}</li>`).join("")}</ul>` : ""}
    <div class="row" style="justify-content:flex-end"><button type="button" class="lnk" data-goclient="${r}" title="Open this job in the Wait List with the whole history">Open in Wait List ›</button></div>
  </div></div>`;
}

/* ================= SCREEN · WAIT LIST — for the phone: "when are you coming?" ================= */
const KINDS = ["Client called in", "Called client", "Left a message", "Texted / emailed", "Gave the client a date", "Note"];
const logOf = (ref) => (edits.log || {})[ref] || [];
const lastContact = (ref) => logOf(ref).filter((e) => e.kind !== "Note").sort((a, b) => b.at.localeCompare(a.at))[0] || null;
const ago = (s) => { const d = Math.round((today - dayOnly(new Date(s))) / 864e5); return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} d ago`; };
const sunday = (d) => addDays(dayOnly(d), -dayOnly(d).getDay());
const sunRange = (a, b) => { const x = sunday(a), y = sunday(b); return `${md(x)} – ${md(+y === +x ? addDays(x, 7) : y)}`; };
let WV = { q: "", open: "" };
try { WV = { ...WV, q: (store.get("gtc-wait-v2", {}).q || "") }; } catch {}
const saveWV = () => store.set("gtc-wait-v2", { q: WV.q });
const promiseKey = (j) => (j.aEnd ? +j.aEnd : 9e15);
function waitScreen(Fc) {
  estimates(Fc);
  const words = WV.q.toLowerCase().split(/\s+/).filter(Boolean);
  const all = M.jobs.filter((j) => shown(j));
  const list = all.filter((j) => j.ref === WV.open || !words.length || words.every((w) => `${j.ref} ${j.last} ${j.first} ${j.loc} ${j.town} ${(j.phone || "").replace(/\D/g, "")} ${j.phone || ""} ${j.tags.join(" ")} ${timingOf(j.ref).text || ""}`.toLowerCase().includes(w.replace(/[()-]/g, ""))))
    .sort((a, b) => promiseKey(a) - promiseKey(b) || b.weeks - a.weeks);
  return `<div class="wtop"><input type="search" id="wq" class="bigsearch" placeholder="Search a client — name, street, town, phone or job #" value="${esc(WV.q)}" autocomplete="off"><span class="mute small">${list.length} of ${all.length} · sorted by promise date, then longest waiting</span></div>
  ${list.length ? `<div class="wl"><div class="wh"><span>Client</span><span>Waiting</span><span>Promise</span><span>Expected</span><span>Status</span></div>${list.slice(0, 500).map(waitRow).join("")}</div>` : `<div class="empty">Nobody matches.</div>`}`;
}
function expectTxt(j) {
  if (inPurg(j)) return `<span class="mute">on hold</span>`;
  if (!j.est) return "–";
  if (j.est.sched) return `<b>📌 ${md(j.est.start)}</b>`;
  const wk = Math.max(0, Math.round((sunday(j.est.start) - sunday(today)) / 6048e5));
  return `<b>${sunRange(j.est.start, j.est.end)}</b><div class="small mute">${wk === 0 ? "this week" : wk === 1 ? "next week" : `in about ${wk} weeks`}</div>`;
}
function promiseTxt(j) {
  if (j.from && j.to) return `${sunRange(j.from, j.to)}${j.delay ? `<div class="small cdtx">client delay</div>` : j.seasonWin ? `<div class="small mute">${esc(j.seasonWin.label)} (99)</div>` : ""}`;
  return `<span class="mute">${esc(j.promise === 99 ? "99 · no set date" : j.plabel)}</span>`;
}
function waitRow(j) {
  const lc = lastContact(j.ref), open = WV.open === j.ref;
  const status = inPurg(j) ? `<span class="pill purg">${j.onHold ? "On hold (SO)" : "Purgatory"}${purgUntil(j) ? " · back " + md(purgUntil(j)) : ""}</span>` : j.pstate === "late" ? `<span class="pill late${j.delay ? " cdp" : ""}">${fmt(j.aPast, 1)} wk past</span>` : j.pstate === "due" ? `<span class="pill due">Due soon</span>` : j.pstate === "ok" ? `<span class="pill ok">On track</span>` : `<span class="pill flex">${esc(j.plabel)}</span>`;
  return `<article class="wr${open ? " open" : ""}${isWinter(j) ? " winter" : ""}">
    <button class="wsum" data-open="${esc(j.ref)}" aria-expanded="${open}">
      <span class="wn"><b>${esc(j.last)}${j.first ? ", " + esc(j.first) : ""}</b> <span class="mute small">${esc(j.town)}</span> ${soLink(j)}${j.tags.length ? "" : `<span class="notag">NO TAGS</span>`}<span class="l3">${tagHtml(j)}</span>${reqChips(j) ? `<span class="l2">${reqChips(j)}</span>` : ""}${timingOf(j.ref).text ? `<span class="snote">${esc(timingOf(j.ref).text)}</span>` : ""}</span>
      <span class="num">${fmt(j.weeks, 1)} wk</span>
      <span class="small">${promiseTxt(j)}</span>
      <span class="small">${expectTxt(j)}</span>
      <span>${status}${lc ? `<div class="small mute">${esc(lc.kind)} · ${md(new Date(lc.at))}</div>` : ""}</span>
    </button>
    ${open ? waitDetail(j) : ""}
  </article>`;
}
function waitDetail(j) {
  const log = logOf(j.ref).slice().sort((a, b) => b.at.localeCompare(a.at)), r = esc(j.ref);
  const first = j.first || "there", wk = j.est && !j.est.sched ? sunRange(j.est.start, j.est.end) : j.est ? md(j.est.start) : "";
  const msg = j.est ? `Hi ${first}, this is Monster Tree Service checking in on your tree work (job #${j.ref}). ${j.est.sched ? `You're on our schedule for ${wk}.` : `We expect to reach your job in the weeks of ${wk}. We'll call to confirm the day.`} Thank you for your patience!` : "";
  return `<div class="wd"><div class="wd3">
      <section>
        <div class="rh">Job</div>
        <div class="small">${esc(j.loc.replace(/, USA$/, ""))}${j.phone ? ` · ${esc(j.phone)}` : ""}</div>
        <div class="small">${H(hoursOf(j), 2)} · ${money(j.price)} · ${esc(j.rep)} · sold ${md(j.sold)}</div>
        <div class="l2">${promiseCell(j)}</div>
        ${splitLine(j, true)}<div class="l3">${j.tags.map(tagMini).join("")}</div>${lineItemsFold(j)}
        ${j.soInternal ? `<div class="rh">SingleOps internal notes</div><div class="jn pre">${esc(j.soInternal)}</div>` : ""}
        ${j.soCrew ? `<div class="rh">SingleOps crew notes</div><div class="jn pre">${esc(j.soCrew)}</div>` : ""}
        <div class="rh">Job notes (workbook)</div>
        <textarea class="note2" rows="2" data-note="${r}">${esc(j.note)}</textarea>
        <div class="row"><button class="btn sm" data-cdask="${r}" title="The client asked us to wait — set their new window">Client delay</button><button class="btn sm" data-purgask="${r}" title="Put this job on hold and pick the date it comes back">${PAUSE_ICON} Purgatory</button></div>
      </section>
      <section>${timingEditor(j)}
        ${msg ? `<div class="rh">Message to the client</div><textarea id="msg-${r}" rows="3" class="note2">${esc(msg)}</textarea><button class="btn sm" data-copy="${r}" title="Copy this message to text or email the client">Copy</button> <span class="small mute" id="copied-${r}"></span>` : ""}
      </section>
      <section>
        <div class="rh">History</div>
        <form class="row" data-log="${r}"><select name="kind">${KINDS.map((k) => `<option>${k}</option>`).join("")}</select><input name="date" type="date" title="Date given to the client (for “Gave the client a date”)"><input name="text" placeholder="What was said" style="flex:1 1 140px"><button class="btn sm primary" title="Add this to the history">Save</button></form>
        ${log.length ? `<ul class="log">${log.map((e) => `<li><b>${esc(e.kind)}</b> <span class="mute small">${md(new Date(e.at))}${e.by ? ` · ${esc(e.by)}` : ""}${e.date ? ` · told ${md(dIso(e.date))}` : ""}</span>${e.text ? `<div>${esc(e.text)}</div>` : ""}<button class="x" data-unlog="${r}:${esc(e.at)}" aria-label="Remove" title="Remove this entry">×</button></li>`).join("")}</ul>` : `<p class="small mute">Nothing yet.</p>`}
      </section>
    </div></div>`;
}

/* ================= SCREEN · STUMP GRINDING — holds the grinding visits until they're done ================= */
/* A grinding visit = a visit whose stump line items are (almost) all of its hours (tree work ≤ 0.25 h). Usually a "-2"
   visit split off after the tree work, but not always (32431 has no dash), so the line items decide, not the number.
   When a grinding visit leaves the upload (completed / approved in SingleOps) it moves to "Done". */
function stumpScreen() {
  const grind = M.jobs.filter((j) => j.stumpOnly), onTree = M.jobs.filter((j) => j.hasStump && !j.stumpOnly);
  if (!isSample) {     // remember every grinding visit seen, so the done ones can be listed
    let ch = false; const seen = { ...(edits.stumpSeen || {}) };
    for (const j of grind) { const s = seen[j.ref]; if (!s || s.last !== iso(today)) { seen[j.ref] = { name: [j.first, j.last].filter(Boolean).join(" "), town: j.town, first: s ? s.first : iso(today), last: iso(today), grind: j.grindH, debris: j.debrisH, seed: j.seedH }; ch = true; } }
    if (ch) { edits.stumpSeen = seen; saveEdits(); }
  }
  const now = new Set(M.jobs.map((j) => j.ref));
  const done = Object.entries(edits.stumpSeen || {}).filter(([r]) => !now.has(r)).sort((a, b) => b[1].last.localeCompare(a[1].last));
  const base = (r) => String(r).split("-")[0];
  const treeOpen = (j) => M.jobs.find((x) => x.ref !== j.ref && base(x.ref) === base(j.ref) && x.treeH > 0.25);
  const hrs = (js, k) => js.reduce((t, j) => t + (j[k] || 0), 0);
  const row = (j) => { const t = treeOpen(j);
    return `<tr${isWinter(j) ? ` class="winter"` : ""}><td class="wide" data-l="Client"><b>${esc(j.last)}</b>${j.first ? `, ${esc(j.first)}` : ""} <span class="mute">${esc(j.town)} · #${esc(j.ref)}</span>${inPurg(j) ? ` <span class="pill purg">Purgatory</span>` : ""}<div class="l3">${tagHtml(j)}</div>${notesLine(j)}</td>
      <td data-l="Tree visit">${t ? `<span class="pill due" title="The tree work on #${esc(t.ref)} isn't done yet">tree work open · #${esc(t.ref)}</span>` : `<span class="pill ok">ready</span>`}</td>
      <td class="r" data-l="Waiting">${fmt(j.weeks, 1)} wk<div class="small mute">sold ${md(j.sold)}</div></td>
      <td class="r" data-l="Grinding">${j.grindH ? H(j.grindH, 2) : "–"}</td><td class="r" data-l="Debris">${j.debrisH ? H(j.debrisH, 2) : "–"}</td><td class="r" data-l="Soil & seed">${j.seedH ? H(j.seedH, 2) : "–"}${j.otherH ? `<div class="small mute">+ other ${H(j.otherH, 2)}</div>` : ""}</td>
      <td class="r" data-l="$">${money(j.st ? j.st.grindRev + j.st.debrisRev + j.st.seedRev : 0)}</td></tr>`; };
  const head = `<thead><tr><th>Client</th><th>Tree work</th><th class="r">Waiting</th><th class="r">Grind</th><th class="r">Debris</th><th class="r">Soil &amp; seed</th><th class="r">Sold $</th></tr></thead>`;
  return `<div class="sumline"><b>${grind.length}</b> grinding visits waiting · ${H(hrs(grind, "stumpH"), 1)} (grind ${HN(hrs(grind, "grindH"))} · debris ${HN(hrs(grind, "debrisH"))} · soil &amp; seed ${HN(hrs(grind, "seedH"))})${done.length ? ` · <b>${done.length}</b> done` : ""}</div>
    ${grind.length ? `<div class="scroll"><table class="pt stack">${head}<tbody>${grind.sort((a, b) => b.weeks - a.weeks).map(row).join("")}</tbody></table></div>` : `<div class="empty">No grinding visits waiting.</div>`}
    <details class="almost"><summary title="Visits where the tree work and the stump work are still on the same visit — they usually split into a grinding visit once the trees are done">Grinding still on a tree-work visit · ${onTree.length} · ${H(hrs(onTree, "stumpH"), 0)}</summary>
      <div class="scroll"><table class="pt stack">${head}<tbody>${onTree.sort((a, b) => b.weeks - a.weeks).map(row).join("")}</tbody></table></div></details>
    ${done.length ? `<details class="almost"><summary>Done · ${done.length} (left the backlog — completed or approved in SingleOps)</summary><div class="scroll"><table class="pt stack"><thead><tr><th>Client</th><th>First seen</th><th>Last seen</th><th class="r">Grind</th></tr></thead><tbody>${done.map(([r, s]) => `<tr><td data-l="Client"><b>${esc(s.name)}</b> <span class="mute">${esc(s.town)} · #${esc(r)}</span></td><td data-l="First seen">${md(dIso(s.first))}</td><td data-l="Last seen">${md(dIso(s.last))}</td><td class="r" data-l="Grind">${H(s.grind || 0, 2)}</td></tr>`).join("")}</tbody></table></div></details>` : ""}`;
}

/* MAP hover — instant, with hours (stump hours called out when they're on), client and tags */
function mapTip(j) {
  const h = STUMPS && j.stumpH ? `<b>${H(j.treeH)}</b> tree <span class="stx">+ ${H(j.stumpH)} stump</span>` : `<b>${H(hoursOf(j))}</b>`;
  return `<div class="tt-n">${esc(j.last)}${j.first ? ", " + esc(j.first) : ""} <span class="mute">#${esc(j.ref)}</span></div><div>${h} · ${fmt(j.weeks, 1)} wk</div><div class="l3">${tagHtml(j) || `<span class="notag">NO TAGS</span>`}</div>`;
}

/* ================= SCREEN · PERFORMANCE (owner, Dec 16: "how we performed vs our backlog range") =================
   Rebuilt from the old Dispatch Performance tab. For every visit in the Visit exports uploaded so far (open AND completed,
   kept on the server in planner/history): the day it was sold (Converted to Active), the promise (Backlog weeks) and the day
   the work STARTED (Start; if none, the completion day). Same rule as Find work: a "10–12" promise = the work starts in
   week 10, 11 or 12 after the sale (calendar weeks) — before week 10 = early, after week 12 = late. Left out: no promise,
   99 / winter (seasonal), and visits measured on their own below — emergencies (≤ 5 days), priority (≤ 2 weeks) and
   stump-only visits. The promise used is SingleOps' (the contract), not a client delay set here. */
let VISIT_HIST = null;
let PERF = null;
let PERF_RANGE = (() => { try { return localStorage.getItem("gtc-perf-range") || "12"; } catch { return "12"; } })();
const PRANGES = [["3", "Last 3 months"], ["6", "Last 6 months"], ["12", "Last 12 months"], ["all", "Everything on file"]];
const pd = (s) => (s ? new Date(s + "T12:00:00") : null);
const kindOfVisit = (ref, h) => {
  const t = h.tags || [];
  if (t.some((x) => /EMERGENCY/i.test(x))) return "emergency";
  if (t.some((x) => /\*\*PRIORITY\*\*|^07 PRIORITY/i.test(x))) return "priority";
  const tree = t.some((x) => /^0[23] /.test(x) && !/STUMP|GRIND/i.test(x));
  if ((h.stumps || t.some((x) => /STUMP|SEED|SOIL/i.test(x))) && !tree && (h.tags ? true : /-\d+$/.test(ref) && !/-1$/.test(ref))) return "stump";
  return "main";
};
function perfRows(visits) {
  const out = [], left = { none: 0, flex: 0 };
  for (const [ref, h] of Object.entries(visits || {})) {
    const sold = pd(h.activeAt); if (!sold) continue;
    const kind = kindOfVisit(ref, h);
    let st = pd(h.start && h.start <= iso(today) ? h.start : ""); const dn = pd(h.done); if (!st && dn) st = dn;
    if (st && st < sold) st = sold;
    const r = { ref, ...h, kind, sold, st, dn, wks: ((st || today) - sold) / 6048e5 };
    if (kind === "main") {
      const p = h.promised;
      if (p == null || !(p >= 1)) { left.none++; continue; }
      if (p >= 99 || h.seasonal) { left.flex++; continue; }
      r.p = p; r.over = r.wks - (p + 2);
      r.res = !st ? (r.over > 0 ? "waitLate" : "wait") : r.wks < p - 1 ? "early" : r.over <= 0 ? "on" : "late";
    }
    out.push(r);
  }
  return { rows: out, left };
}
const pctx = (n, d) => (d ? Math.round((100 * n) / d) + "%" : "—");
const avgx = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const f1x = (n) => (n == null || !isFinite(n) ? "—" : n.toFixed(1));
const lateBand = (o) => (o <= 1 ? 0 : o <= 2 ? 1 : o <= 4 ? 2 : 3);
function perfTable(title, keyLabel, groups) {
  const rows = groups.map(([label, l]) => { const late = l.filter((r) => r.res === "late"); return `<tr><td>${esc(label)}</td><td class="r">${l.length}</td><td class="r" style="color:#14864a">${pctx(l.filter((r) => r.res === "on").length, l.length)}</td><td class="r">${pctx(l.filter((r) => r.res === "early").length, l.length)}</td><td class="r" style="color:${late.length ? "#c62828" : "inherit"}">${pctx(late.length, l.length)}</td><td class="r">${f1x(avgx(l.map((r) => r.p)))}–${f1x(avgx(l.map((r) => r.p + 2)))} wk</td><td class="r">${f1x(avgx(l.map((r) => r.wks)))} wk</td><td class="r">${late.length ? "+" + f1x(avgx(late.map((r) => r.over))) + " wk" : "—"}</td></tr>`; }).join("");
  return `<h3>${esc(title)}</h3><div class="scroll"><table><thead><tr><th>${esc(keyLabel)}</th><th class="r">Started</th><th class="r">In the range</th><th class="r">Early</th><th class="r">Late</th><th class="r">Promised (avg)</th><th class="r">Sold → start (avg)</th><th class="r">Avg late by</th></tr></thead><tbody>${rows || `<tr><td colspan="8" class="mute">Nothing yet.</td></tr>`}</tbody></table></div>`;
}
function perfScreen() {
  if (PERF === null) {
    PERF = "loading";
    API("planner/history").then((r) => { PERF = r || { visits: {} }; render(true); }).catch((e) => { PERF = { error: e.message, visits: {} }; render(true); });
  }
  if (PERF === "loading") return `<div class="empty">Loading the performance history…</div>`;
  const visits = PERF.visits || {};
  const { rows, left } = perfRows(visits);
  const from = PERF_RANGE === "all" ? null : (() => { const d = new Date(today); d.setMonth(d.getMonth() - +PERF_RANGE); return d; })();
  const inR = (d) => d && (!from || d >= from);
  const main = rows.filter((r) => r.kind === "main"), started = main.filter((r) => r.st && inR(r.st)), waiting = main.filter((r) => !r.st);
  const on = started.filter((r) => r.res === "on"), early = started.filter((r) => r.res === "early"), late = started.filter((r) => r.res === "late");
  const pastNow = waiting.filter((r) => r.res === "waitLate").sort((a, b) => b.over - a.over);
  const completed = Object.values(visits).filter((h) => h.done).length;
  // the spread against the range: early · in the range · up to 1 / 2 / 4 / more weeks late
  const bands = [early.length, on.length, ...[0, 1, 2, 3].map((b) => late.filter((r) => lateBand(r.over) === b).length)];
  const bandC = ["#7fb3e6", "#2e9e5b", "#f2c14e", "#ee8530", "#de5a2c", "#8c141e"], bandL = ["Early", "In the range", "≤ 1 wk late", "1–2 wk late", "2–4 wk late", "4+ wk late"];
  const tot = bands.reduce((a, b) => a + b, 0);
  const grp = (f, sort) => Object.entries(started.reduce((m, r) => { const k = f(r); (m[k] = m[k] || []).push(r); return m; }, {})).sort(sort);
  const byMonth = grp((r) => r.activeAt.slice(0, 7), (a, b) => b[0].localeCompare(a[0])).map(([k, l]) => [new Date(k + "-15T12:00:00").toLocaleDateString(undefined, { month: "short", year: "numeric" }), l]);
  const byStart = grp((r) => iso(r.st).slice(0, 7), (a, b) => b[0].localeCompare(a[0])).map(([k, l]) => [new Date(k + "-15T12:00:00").toLocaleDateString(undefined, { month: "short", year: "numeric" }), l]);
  const byProm = grp((r) => r.p, (a, b) => +a[0] - +b[0]).map(([k, l]) => [`${k}–${+k + 2} weeks`, l]);
  const byRep = grp((r) => r.rep || "—", (a, b) => b[1].length - a[1].length);
  const worst = late.sort((a, b) => b.over - a.over).slice(0, 30);
  const sep = (kind, title, target, limitDays, unit) => {
    const l = rows.filter((r) => r.kind === kind), dn = l.filter((r) => (kind === "stump" ? r.st : r.dn) && inR(kind === "stump" ? r.st : r.dn));
    const days = (r) => ((kind === "stump" ? r.st : r.dn) - r.sold) / 864e5;
    const ok = dn.filter((r) => days(r) <= limitDays).length, open = l.filter((r) => !(kind === "stump" ? r.st : r.dn)).length;
    const a = avgx(dn.map(days));
    return `<div class="kpi"><b>${dn.length ? pctx(ok, dn.length) : "—"}</b><span><b style="display:inline;font-size:12.5px">${title}</b> · ${target}<br>${dn.length} ${kind === "stump" ? "started" : "done"} · avg ${a == null ? "—" : unit === "d" ? Math.round(a) + " days" : f1x(a / 7) + " wk"}${open ? ` · ${open} still open` : ""}</span></div>`;
  };
  const md2 = (d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" });
  return `<div class="perf">
  <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center"><div class="seg sm">${PRANGES.map(([k, l]) => `<button data-prange="${k}" aria-pressed="${PERF_RANGE === k}">${l}</button>`).join("")}</div>
    <span class="mute small">${Object.keys(visits).length} visits on file · ${completed} completed${PERF.at ? ` · last added ${mdy(new Date(PERF.at))}${PERF.by ? " by " + esc(PERF.by) : ""}` : ""}</span></div>
  ${PERF.error ? `<div class="warnbox">Couldn't load the history (${esc(PERF.error)}).</div>` : ""}
  ${completed < 20 ? `<div class="warnbox">Only ${completed} completed visits are on file. For real numbers, upload the SingleOps <b>Visit export with ALL stages</b> (Active <b>and</b> Completed) covering the months you want to measure — ⬆ Upload reports, top right. Each upload adds to the history; nothing is lost.</div>` : ""}
  <p class="note">Measured against SingleOps' promise: a <b>10–12</b> week promise means the work <b>starts</b> in week 10, 11 or 12 after the sale (sold = Converted to Active; started = the visit's Start, or its completion day). Before that = early, after = late. Left out: ${left.none} with no Backlog weeks, ${left.flex} flexible / seasonal (99, winter, 08 tags); emergencies, priority and stump-only visits are measured on their own at the bottom. Months = when the work started.</p>
  <div class="kpis">
    <div class="kpi"><b>${started.length}</b><span>jobs started ${PERF_RANGE === "all" ? "(everything)" : "in the " + PRANGES.find((x) => x[0] === PERF_RANGE)[1].toLowerCase()}</span></div>
    <div class="kpi g"><b>${pctx(on.length + early.length, started.length)}</b><span>started inside the range or early<br>${on.length} in range · ${early.length} early</span></div>
    <div class="kpi r"><b>${pctx(late.length, started.length)}</b><span>started late${late.length ? `<br>by ${f1x(avgx(late.map((r) => r.over)))} wk on average` : ""}</span></div>
    <div class="kpi"><b>${f1x(avgx(started.map((r) => r.wks)))} wk</b><span>sold → started, average<br>promised ${f1x(avgx(started.map((r) => r.p)))}–${f1x(avgx(started.map((r) => r.p + 2)))} wk on average</span></div>
    <div class="kpi y"><b>${pastNow.length}</b><span>not started yet, already past their range<br>${waiting.length} not started in all</span></div>
  </div>
  ${tot ? `<h3>Where the starts landed against the promised range</h3><div class="pbar">${bands.map((n, i) => n ? `<i style="width:${(100 * n) / tot}%;background:${bandC[i]}" title="${bandL[i]}: ${n}"></i>` : "").join("")}</div>
  <div class="pkey">${bands.map((n, i) => `<span><i style="background:${bandC[i]}"></i>${bandL[i]} <b>${n}</b> (${pctx(n, tot)})</span>`).join("")}</div>` : ""}
  ${perfTable("By month the work started", "Started in", byStart)}
  ${perfTable("By month sold", "Sold in", byMonth)}
  ${perfTable("By promise", "Promised", byProm)}
  ${perfTable("By sales rep", "Rep", byRep)}
  <h3>Started late — worst first</h3>${worst.length ? `<div class="scroll"><table><thead><tr><th>Job</th><th>Client</th><th>Sold</th><th class="r">Promised</th><th class="r">Started after</th><th class="r">Late by</th></tr></thead><tbody>${worst.map((r) => `<tr><td>#${esc(r.ref)}</td><td><b>${esc(r.name)}</b> <span class="mute">${esc(r.town || "")}</span></td><td>${md2(r.sold)}</td><td class="r">${r.p}–${r.p + 2} wk</td><td class="r">${f1x(r.wks)} wk</td><td class="r" style="color:#c62828"><b>+${f1x(r.over)} wk</b></td></tr>`).join("")}</tbody></table></div>` : `<div class="mute small">None in this period.</div>`}
  ${pastNow.length ? `<h3>Not started and already past the range (${pastNow.length})</h3><div class="scroll"><table><thead><tr><th>Job</th><th>Client</th><th>Sold</th><th class="r">Promised</th><th class="r">Waiting</th><th class="r">Past by</th></tr></thead><tbody>${pastNow.slice(0, 40).map((r) => `<tr><td>#${esc(r.ref)}</td><td><b>${esc(r.name)}</b> <span class="mute">${esc(r.town || "")}</span></td><td>${md2(r.sold)}</td><td class="r">${r.p}–${r.p + 2} wk</td><td class="r">${f1x(r.wks)} wk</td><td class="r" style="color:#a36a00"><b>+${f1x(r.over)} wk</b></td></tr>`).join("")}</tbody></table></div><p class="note">From the last upload: a visit started or finished since then shows here until the next upload.</p>` : ""}
  <h3>Measured on their own</h3>
  <div class="kpis">${sep("emergency", "🚨 Emergencies", "done within 5 days", 5, "d")}${sep("priority", "⭐ Priority", "done within 2 weeks", 14, "w")}${sep("stump", "🪵 Stump-only visits", "started within 4 weeks", 28, "w")}</div>
</div>`;
}

/* ================= SCREEN · PRIORITY HOURS (owner, Dec 16) =================
   Every visit tagged 07 **EMERGENCY** or 07 **PRIORITY** in the performance history (planner/history — every Visit export
   uploaded, open AND completed): a monthly chart of their hours for the last 12 months (by the month the job was SOLD, or the
   month the work was DONE — switch), and the average job by LEAD SOURCE. Hours = the visit's Estimated Hours (OSH, shown in
   the OSH / SH unit). Lead source = the Visit export's "Lead Source" column (also read: Source / Referral Source / Job Source /
   Client Source / Marketing Source) — only visits uploaded after Dec 16 carry it; the rest show as "Not in the export". */
let URG_BY = (() => { try { return localStorage.getItem("gtc-urg-by") || "sold"; } catch { return "sold"; } })();
const urgKind = (h) => { const t = (h.tags || []).join(" "); return /EMERGENCY/i.test(t) ? "emergency" : /PRIORITY/i.test(t) ? "priority" : null; };
function urgentScreen() {
  if (PERF === null) {
    PERF = "loading";
    API("planner/history").then((r) => { PERF = r || { visits: {} }; render(true); }).catch((e) => { PERF = { error: e.message, visits: {} }; render(true); });
  }
  if (PERF === "loading") return `<div class="empty">Loading…</div>`;
  const visits = PERF.visits || {};
  const all = Object.entries(visits).map(([ref, h]) => ({ ref, ...h, kind: urgKind(h) })).filter((r) => r.kind);
  const monthOf = (r) => (URG_BY === "done" ? r.done || "" : r.activeAt || "").slice(0, 7);
  const months = []; for (let i = 11; i >= 0; i--) { const d = new Date(today.getFullYear(), today.getMonth() - i, 1); months.push(iso(d).slice(0, 7)); }
  const inYear = all.filter((r) => months.includes(monthOf(r)));
  const per = months.map((m) => { const l = inYear.filter((r) => monthOf(r) === m); const e = l.filter((r) => r.kind === "emergency"), p = l.filter((r) => r.kind === "priority");
    return { m, n: l.length, eH: e.reduce((t, r) => t + (r.hrs || 0), 0), pH: p.reduce((t, r) => t + (r.hrs || 0), 0), eN: e.length, pN: p.length }; });
  const totH = per.reduce((t, x) => t + x.eH + x.pH, 0), totN = inYear.length;
  const mLabel = (m) => new Date(m + "-15T12:00:00").toLocaleDateString(undefined, { month: "short", year: "2-digit" });
  // chart: stacked bars, emergency (red) under priority (pink)
  const W = 760, Hh = 240, L = 44, B = 26, T = 12, gw = (W - L - 6) / 12, max = Math.max(1, ...per.map((x) => inU(x.eH + x.pH)));
  const step = max > 400 ? 100 : max > 160 ? 50 : max > 60 ? 20 : max > 25 ? 10 : 5, top = Math.ceil(max / step) * step;
  const y = (v) => T + (Hh - T - B) * (1 - v / top);
  let svg = ""; for (let v = 0; v <= top; v += step) svg += `<line x1="${L}" x2="${W - 4}" y1="${y(v)}" y2="${y(v)}" stroke="#e3e7ec"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#6b7480">${v}</text>`;
  per.forEach((x, i) => { const bx = L + i * gw + gw * 0.18, bw = gw * 0.64, e = inU(x.eH), p = inU(x.pH);
    if (e > 0) svg += `<rect x="${bx}" y="${y(e)}" width="${bw}" height="${y(0) - y(e)}" fill="#E53935" rx="2"><title>${mLabel(x.m)} · Emergency: ${x.eN} job${x.eN === 1 ? "" : "s"}, ${H(x.eH)}</title></rect>`;
    if (p > 0) svg += `<rect x="${bx}" y="${y(e + p)}" width="${bw}" height="${y(e) - y(e + p)}" fill="#E040C8" rx="2"><title>${mLabel(x.m)} · Priority: ${x.pN} job${x.pN === 1 ? "" : "s"}, ${H(x.pH)}</title></rect>`;
    if (e + p > 0) svg += `<text x="${bx + bw / 2}" y="${y(e + p) - 4}" text-anchor="middle" font-size="10.5" fill="#333">${Math.round(e + p)}</text>`;
    svg += `<text x="${L + i * gw + gw / 2}" y="${Hh - 8}" text-anchor="middle" font-size="11" fill="#6b7480">${mLabel(x.m)}</text>`; });
  // lead source (over the same 12 months)
  const bySrc = Object.entries(inYear.reduce((m, r) => { const k = srcOf(r.ref, r) || "No lead source"; (m[k] = m[k] || []).push(r); return m; }, {}))
    .map(([k, l]) => ({ k, n: l.length, h: l.reduce((t, r) => t + (r.hrs || 0), 0), $: l.reduce((t, r) => t + (r.price || 0), 0), $n: l.filter((r) => r.price).length, e: l.filter((r) => r.kind === "emergency").length }))
    .sort((a, b) => (a.k === "No lead source") - (b.k === "No lead source") || b.h - a.h);
  const noSrc = inYear.filter((r) => !srcOf(r.ref, r)).length;
  const jobs = inYear.slice().sort((a, b) => monthOf(b).localeCompare(monthOf(a)) || (b.hrs || 0) - (a.hrs || 0));
  const md2 = (s) => (s ? new Date(s + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" }) : "—");
  return `<div class="perf">
  <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><span class="small mute">Month by</span><div class="seg sm"><button data-urgby="sold" aria-pressed="${URG_BY === "sold"}" title="The month the job was sold (Converted to Active)">Sold</button><button data-urgby="done" aria-pressed="${URG_BY === "done"}" title="The month the work was completed">Done</button></div>
    <span class="mute small">Jobs tagged 07 **EMERGENCY** or 07 **PRIORITY**, last 12 months · ${Object.keys(visits).length} visits on file</span></div>
  ${PERF.error ? `<div class="warnbox">Couldn't load the history (${esc(PERF.error)}).</div>` : ""}
  ${Object.values(visits).filter((h) => h.done).length < 20 ? `<div class="warnbox">Only a few completed visits are on file. Upload the SingleOps <b>Visit export with ALL stages</b> (Active and Completed) for the last 12 months — ⬆ Upload reports — so this covers the whole year.</div>` : ""}
  <div class="kpis">
    <div class="kpi"><b>${H(totH, 0)}</b><span>emergency + priority hours, last 12 months</span></div>
    <div class="kpi"><b>${totN}</b><span>jobs · ${inYear.filter((r) => r.kind === "emergency").length} emergency · ${inYear.filter((r) => r.kind === "priority").length} priority</span></div>
    <div class="kpi"><b>${totN ? H(totH / totN, 1) : "—"}</b><span>average job</span></div>
    <div class="kpi"><b>${H(totH / 12, 0)}</b><span>average per month</span></div>
  </div>
  <h3>Hours by month <span class="pkey" style="display:inline-flex;margin-left:10px"><span><i style="background:#E53935"></i>Emergency</span><span><i style="background:#E040C8"></i>Priority</span></span></h3>
  <div class="scroll"><svg viewBox="0 0 ${W} ${Hh}" style="width:100%;max-width:${W}px;height:auto;font-family:Inter,sans-serif" role="img" aria-label="Emergency and priority hours by month">${svg}</svg></div>
  <div class="scroll"><table><thead><tr><th>Month</th><th class="r">Emergency</th><th class="r">Priority</th><th class="r">Jobs</th><th class="r">Hours</th></tr></thead><tbody>${per.slice().reverse().map((x) => `<tr><td>${mLabel(x.m)}</td><td class="r">${x.eN} · ${H(x.eH, 1)}</td><td class="r">${x.pN} · ${H(x.pH, 1)}</td><td class="r">${x.n}</td><td class="r"><b>${H(x.eH + x.pH, 1)}</b></td></tr>`).join("")}</tbody></table></div>
  <h3>Average job by lead source</h3>
  ${noSrc ? `<p class="note">${noSrc} of these jobs have no lead source yet. Lead sources come from the SingleOps <b>Job export</b> — upload it (⬆ Upload reports, with or without the other reports); each upload adds to what's saved. A job with no source in SingleOps stays under "No lead source".</p>` : ""}
  <div class="scroll"><table><thead><tr><th>Lead source</th><th class="r">Jobs</th><th class="r">Emergency</th><th class="r">Avg hours</th><th class="r">Avg price</th><th class="r">Total hours</th></tr></thead><tbody>${bySrc.map((x) => `<tr><td>${esc(x.k)}</td><td class="r">${x.n}</td><td class="r">${x.e}</td><td class="r"><b>${H(x.h / x.n, 1)}</b></td><td class="r">${x.$n ? money(x.$ / x.$n) : "—"}</td><td class="r">${H(x.h, 1)}</td></tr>`).join("") || `<tr><td colspan="6" class="mute">No emergency or priority jobs in the last 12 months on file.</td></tr>`}</tbody></table></div>
  <details class="almost"><summary>The ${jobs.length} jobs</summary><div class="scroll"><table><thead><tr><th>Job</th><th>Client</th><th>Kind</th><th>Sold</th><th>Done</th><th>Lead source</th><th class="r">Hours</th></tr></thead><tbody>${jobs.map((r) => `<tr><td>#${esc(r.ref)}</td><td><b>${esc(r.name || "")}</b> <span class="mute">${esc(r.town || "")}</span></td><td>${r.kind === "emergency" ? "🚨 Emergency" : "⭐ Priority"}</td><td>${md2(r.activeAt)}</td><td>${md2(r.done)}</td><td>${esc(srcOf(r.ref, r) || "—")}</td><td class="r">${H(r.hrs || 0, 1)}</td></tr>`).join("")}</tbody></table></div></details>
</div>`;
}

/* ---------- ALL JOBS (Planning): the Visit Export sheet, without the hand work ---------- */
const ZC = ["#9fd8ff", "#b8f5d0", "#ffe08a", "#ffc0a8", "#d8c4ff", "#a8f0e8", "#ffd1e8", "#d6f29a", "#ffcf87", "#c5d4ff", "#e8e1c8", "#bde3c9", "#f4c2c2", "#c9e7f7", "#efd5a5", "#d9d9f2", "#cdeec0"];
const zoneColor = (z) => (/^\d+$/.test(z) ? ZC[(+z - 1) % ZC.length] : "#e2e2e2");
let F = { q: "", tags: {}, sched: "all", hold: "hide", zone: "", rep: "", promise: "", sort: "excel", group: "none" };
try { F = { ...F, ...store.get("gtc-planner-filter-v1", {}) }; } catch {}
const saveF = () => store.set("gtc-planner-filter-v1", F);
function passTags(j) {
  const inc = {}, exc = [];
  for (const [t, s] of Object.entries(F.tags)) { if (s === "in") (inc[groupOf(t)] = inc[groupOf(t)] || []).push(t); else if (s === "out") exc.push(t); }
  for (const g in inc) if (!inc[g].some((t) => j.tags.includes(t))) return false;   // any one within a group, every group must match
  return !exc.some((t) => j.tags.includes(t));
}
function filtered() {
  const words = F.q.toLowerCase().split(/\s+/).filter(Boolean);
  return M.jobs.filter((j) => {
    if (!shown(j)) return false;
    if (F.hold === "hide" && j.onHold) return false; if (F.hold === "only" && !j.onHold) return false;
    if (F.sched === "un" && j.sch) return false; if (F.sched === "sch" && !j.sch) return false;
    if (F.zone && j.zone !== F.zone) return false; if (F.rep && j.rep !== F.rep) return false;
    if (F.promise && j.pstate !== F.promise) return false;
    if (!passTags(j)) return false;
    if (words.length) { const hay = `${j.ref} ${j.last} ${j.first} ${j.loc} ${j.town} ${j.zip} ${j.zone} ${j.tags.join(" ")} ${j.note} ${j.rep}`.toLowerCase(); if (!words.every((w) => hay.includes(w))) return false; }
    return true;
  });
}
const SORTS = {
  excel: ["Weeks waiting → zone → zip (the workbook's Sort button)", (a, b) => b.weeks - a.weeks || String(b.zone).localeCompare(String(a.zone), undefined, { numeric: true }) || String(b.zip).localeCompare(String(a.zip))],
  late: ["Most past its promise", (a, b) => (a.diff ?? 999) - (b.diff ?? 999)],
  big: ["Biggest first", (a, b) => hoursOf(b) - hoursOf(a)], small: ["Smallest first", (a, b) => hoursOf(a) - hoursOf(b)],
  zone: ["Zone, then oldest", (a, b) => String(a.zone).localeCompare(String(b.zone), undefined, { numeric: true }) || b.weeks - a.weeks],
  price: ["Biggest $ first", (a, b) => b.price - a.price]
};
function jobsPane() {
  const list = filtered().sort(SORTS[F.sort][1]);
  const all = M.jobs.filter((j) => F.hold !== "hide" || !j.onHold);
  const counts = {}; for (const j of all) for (const t of j.tags) counts[t] = (counts[t] || 0) + 1;
  const tagsBy = {}; Object.keys(counts).sort().forEach((t) => (tagsBy[groupOf(t)] = tagsBy[groupOf(t)] || []).push(t));
  const zonesList = [...new Set(M.jobs.map((j) => j.zone).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  const reps = [...new Set(M.jobs.map((j) => j.rep).filter(Boolean))].sort();
  const sum = (k) => list.reduce((t, j) => t + (j[k] || 0), 0);
  const nOn = Object.values(F.tags).filter(Boolean).length;
  const sel = (id, opts, v) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${esc(k)}"${k === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  let h = `<div class="bar">
    <input type="search" id="q" placeholder="Search name, job #, street, town, tag, note" value="${esc(F.q)}">
    ${sel("fSched", [["all", "Scheduled + not"], ["un", "Not scheduled"], ["sch", "Scheduled only"]], F.sched)}
    ${sel("fHold", [["hide", "Hide on hold"], ["show", "Include on hold"], ["only", "On hold only"]], F.hold)}
    ${sel("fPromise", [["", "Any promise"], ["late", "Past promise"], ["due", "Due now (±2 wk)"], ["ok", "On track"], ["flex", "Flexible / 99 / winter"], ["none", "No promise"]], F.promise)}
    ${sel("fZone", [["", "All zones"], ...zonesList.map((z) => [z, /^\d+$/.test(z) ? "Zone " + z : z])], F.zone)}
    ${sel("fRep", [["", "All reps"], ...reps.map((r) => [r, r])], F.rep)}
    ${sel("fSort", Object.entries(SORTS).map(([k, v]) => [k, v[0]]), F.sort)}
    ${sel("fGroup", [["none", "No grouping"], ["zone", "Group by zone"], ["pstate", "Group by promise"], ["rep", "Group by rep"]], F.group)}
  </div>
  <details class="filters"${nOn ? " open" : ""}><summary>Tags ${nOn ? `· ${nOn} on` : ""}</summary>
    <div class="groups">${GROUPS.filter(([g]) => tagsBy[g]).map(([g, name]) => `<div class="grp"><h4>${esc(name)}</h4><div class="chips">${tagsBy[g].map((t) => `<button class="chip" data-tag="${esc(t)}" data-s="${F.tags[t] || ""}">${dot(t)}${esc(t.replace(/^\d\d /, ""))}<span class="c">${counts[t]}</span></button>`).join("")}</div></div>`).join("")}</div>
    ${nOn ? `<p><button class="btn" id="clearTags">Clear tags</button></p>` : ""}
  </details>
  <div class="totals"><span><b>${fmt(list.length)}</b> of ${fmt(M.jobs.length)} jobs</span>${hoursTotals(list)}<span><b>${fmt(list.reduce((t, j) => t + hoursOf(j), 0) / OSH_DAY, 1)}</b> person-days</span><span><b>${money(sum("price"))}</b></span></div>`;
  if (!list.length) return h + `<div class="empty">No jobs match. <button class="btn" id="clearAll">Clear filters</button></div>`;
  const PS = { late: "Past promise", due: "Due now", ok: "On track", flex: "Flexible / 99 / winter", none: "No promise" };
  const groupKey = (j) => F.group === "zone" ? (j.zone ? (/^\d+$/.test(j.zone) ? "Zone " + j.zone : j.zone) : "No zone") : F.group === "pstate" ? PS[j.pstate] : F.group === "rep" ? j.rep || "No rep" : "";
  const groups = new Map(); for (const j of list) { const k = groupKey(j); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(j); }
  let body = "";
  for (const [k, js] of groups) {
    if (F.group !== "none") body += `<tr class="grouphead"><td colspan="10">${esc(k)} — ${js.length} jobs · ${H(js.reduce((t, j) => t + hoursOf(j), 0))} · ${money(js.reduce((t, j) => t + j.price, 0))}</td></tr>`;
    body += js.map((j) => `<tr>
      <td class="r" data-l="Waiting"><b>${fmt(j.weeks, 1)}</b> wk</td>
      <td data-l="Zone">${j.zone ? `<span class="zone" style="background:${zoneColor(j.zone)}">${esc(/^\d+$/.test(j.zone) ? j.zone : "Extra")}</span>` : `<span class="pill late">no zone</span>`}</td>
      <td data-l="Promise"><span class="pill ${j.pstate === "none" ? "flex" : j.pstate}" title="${j.from ? "Due " + mdy(j.from) + " – " + mdy(j.to) : ""}">${esc(j.plabel)}</span>${j.pstate === "late" ? `<div class="mute" style="font-size:12px">${fmt(-j.diff, 1)} wk late</div>` : j.from ? `<div class="mute" style="font-size:12px">${mdy(j.from)}–${mdy(j.to)}</div>` : ""}</td>
      <td class="wide" data-l="Job"><b>${esc(j.last)}${j.first ? ", " + esc(j.first) : ""}</b> <span class="mute">#${esc(j.ref)}</span>${j.onHold ? ` <span class="pill due">on hold</span>` : ""}<div class="mute" style="font-size:12.5px">${esc(j.loc.replace(/, USA$/, ""))}</div></td>
      <td class="r" data-l="Hours"><b class="${hoursOf(j) > 24 ? "hrsL" : hoursOf(j) >= 12 ? "hrsM" : "hrsS"}">${HN(hoursOf(j), 2)}</b>${splitLine(j, true)}</td>
      <td class="r" data-l="Price">${money(j.price)}</td>
      <td data-l="Rep">${esc(j.rep)}</td>
      <td class="wide" data-l="Tags">${j.tags.map(tagPill).join("")}${lineItemsFold(j)}</td>
      <td data-l="Scheduled">${j.sch ? `${mdy(j.sch.on)}<div class="mute" style="font-size:12px">${esc(j.sch.who)}</div>` : `<span class="mute">—</span>`}</td>
      <td class="wide" data-l="Job notes"><input class="note" data-note="${esc(j.ref)}" value="${esc(j.note)}" placeholder="Add a note" aria-label="Note for job ${esc(j.ref)}"></td></tr>`).join("");
  }
  return h + `<div class="scroll"><table class="stack"><thead><tr><th class="r">Waiting</th><th>Zone</th><th>Promise</th><th>Job</th><th class="r">${UNIT}</th><th class="r">Price</th><th>Rep</th><th>Tags</th><th>Scheduled</th><th>Job notes</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

/* ---------- CAPACITY tab: High Level Backlog View ---------- */
function capPane(Fc) {
  const R = Fc.rows; const inp = (k, v, step = 1) => `<input type="number" step="${step}" data-cap="${k}" value="${+(+v).toFixed(3)}">`;
  const row = (lbl, f, cls = "") => `<tr class="${cls}"><td class="lbl">${lbl}</td>${R.map((r) => `<td class="r">${f(r)}</td>`).join("")}</tr>`;
  let h = `<div class="bar" style="margin-bottom:10px">
    <label>Crews for priority budget <input type="number" id="crews" value="${Fc.crews}" style="width:70px"></label>
    <label>$ per OSH <input type="number" id="rate" value="${Fc.rate}" style="width:90px"></label>
    <button class="btn sm" id="resetCap">Reset</button></div>
  <div class="scroll"><table class="cap"><thead><tr><th class="lbl"></th>${R.map((r) => `<th class="r">${r.label}</th>`).join("")}</tr></thead><tbody>
  ${row("Productivity factor", (r) => inp("f" + r.mi, r.factor, .05))}
  ${row("Business days (Mon–Fri)", (r) => r.biz)}
  ${row("Holidays left", (r) => inp("h" + r.mi, r.hol))}
  ${row("Weather days left", (r) => inp("w" + r.mi, r.wea))}
  ${row("Workable days", (r) => r.workable)}
  ${row("Workable days remaining", (r) => r.remaining, "key")}
  </tbody></table></div>
  <h3 style="margin:18px 0 6px">Crew days each month <span class="mute" style="font-weight:400;font-size:14px">— blank = days remaining − time off; type a number to fix it (amber)</span></h3>
  <div class="scroll"><table class="cap"><thead><tr><th class="lbl">Person</th>${R.map((r) => `<th class="r">${r.label}</th>`).join("")}</tr></thead><tbody>
  ${M.cap.people.map((p, i) => `<tr><td class="lbl">${esc(p.name)}${p.note ? `<div class="mute" style="font-size:11.5px;max-width:220px;white-space:normal">${esc(p.note)}</div>` : ""}</td>${R.map((r) => { const c = r.people[i]; return `<td class="r"><input type="number" step=".5" class="${c.fixed ? "fixed" : ""}" data-fix="${i}:${r.mi}" value="${c.fixed ? +c.days.toFixed(2) : ""}" placeholder="${+c.days.toFixed(2)}" title="${c.frac && c.frac !== 1 ? "works " + c.frac * 100 + "% · " : ""}time off ${c.off} d">${c.frac && c.frac !== 1 && !c.fixed ? `<div class="mute" style="font-size:11px">×${c.frac}</div>` : ""}</td>`; }).join("")}</tr>`).join("")}
  ${row("Priority reserve (days)", (r) => r.reserve ? `−${fmt(r.reserve, 2)}` : "0")}
  ${row("Crew days available", (r) => fmt(r.empDays - r.reserve, 1), "key")}
  </tbody></table></div>
  <h3 style="margin:18px 0 6px">Time off planned (days)</h3>
  <div class="scroll"><table class="cap"><thead><tr><th class="lbl">Person</th>${R.map((r) => `<th class="r">${r.label}</th>`).join("")}</tr></thead><tbody>
  ${M.cap.people.map((p, i) => `<tr><td class="lbl">${esc(p.name)} <span class="mute" style="font-size:12px">${p.pto ? `PTO ${p.pto} h left` : ""}</span></td>${R.map((r) => `<td class="r"><input type="number" step=".5" data-off="${i}:${r.mi}" value="${r.people[i].off || ""}" placeholder="0"></td>`).join("")}</tr>`).join("")}
  </tbody></table></div>
  <h3 style="margin:18px 0 6px">Backlog burn-down</h3>
  <div class="scroll"><table class="cap"><thead><tr><th class="lbl"></th>${R.map((r) => `<th class="r">${r.label}</th>`).join("")}</tr></thead><tbody>
  ${row(`Crew ${UNIT} available (after priority)`, (r) => HN(r.afterPrio, 0))}
  ${row(`${UNIT} held for priority`, (r) => HN(r.held, 0))}
  ${row(`Backlog at start of month (${UNIT})`, (r) => `<span class="${r.bom < 0 ? "neg" : ""}">${HN(r.bom, 0)}</span>`, "key")}
  ${row(`Backlog at end of month (${UNIT})`, (r) => `<span class="${r.eom < 0 ? "neg" : ""}">${HN(r.eom, 0)}</span>`)}
  ${row("Months of backlog", (r) => r.months == null ? "–" : `<span class="${r.months < 0 ? "neg" : ""}">${fmt(r.months, 2)}</span>`)}
  ${row("…if nothing held for priority (end)", (r) => `<span class="${r.eom2 < 0 ? "neg" : ""}">${HN(r.eom2, 0)}</span>`)}
  ${row(`Crew revenue ($${Fc.rate}/OSH)`, (r) => money(r.revenue))}
  </tbody></table></div>`;
  if (M.lost.length) h += `<p class="mute">Weather days lost this year (from the workbook): ${M.lost.map(([c, v]) => `${MON[c]} ${v}`).join(" · ")} = <b>${fmt(M.lost.reduce((t, x) => t + x[1], 0), 2)}</b> days.</p>`;
  return h;
}

/* ---------- PRIORITY tab ---------- */
function prioPane(Fc) {
  return `<div class="grid2">${Fc.rows.map((r) => `<div class="card"><h3>${MON[r.mi]} ${r.y}</h3>
    <div class="bar" style="font-size:14px;gap:4px 16px">
      <label>Share of crew-days <input type="number" step=".05" data-share="${r.mi}" value="${r.shr}" style="width:80px"></label>
      <span>Budget <b>${fmt(r.budget, 2)}</b> person-days (${H(r.budget * OSH_DAY, 0)})</span><span>Sold <b>${fmt(r.sold, 2)}</b> person-days</span><span>Left <b>${fmt(r.left, 2)}</b></span>
      <span class="${r.budget - r.sold < 0 ? "neg" : ""}">${r.budget - r.sold < 0 ? "Oversold" : "Unsold"} <b>${fmt(Math.abs(r.budget - r.sold), 2)}</b></span></div>
    <div class="mbar" style="margin:8px 0;background:var(--line)"><div class="mbar" style="width:${Math.min(100, r.budget ? r.sold / r.budget * 100 : 0)}%;background:${r.sold > r.budget ? "var(--red)" : "var(--accent)"}"></div></div>
    ${r.pj.length ? `<table><tbody>${r.pj.map((p) => { const j = M.jobs.find((x) => x.ref === p.ref); return `<tr><td>#${esc(p.ref)} ${j ? esc(j.last) : ""}</td><td class="r">${H(p.hrs, 2)}</td><td><span class="pill ${p.done ? "ok" : p.stage === "not in the export" ? "late" : "due"}">${esc(p.done ? "done" : p.stage)}</span></td><td class="r"><button class="chip" data-rmprio="${r.mi}:${esc(p.ref)}" aria-label="Take off">✕</button></td></tr>`; }).join("")}</tbody></table>` : `<p class="mute" style="margin:4px 0">No priority jobs this month.</p>`}
    <form class="bar" data-addprio="${r.mi}" style="margin-top:6px"><input name="ref" placeholder="Job #" style="width:120px"><button class="btn">Add</button></form></div>`).join("")}</div>`;
}

/* ---------- STUMPS tab: the three stump categories, each on its own ---------- */
function stumpsPane() {
  const js = M.jobs.filter((j) => j.hasStump), st = (j) => j.st || blankStump(), tot = (k) => js.reduce((t, j) => t + (st(j)[k] || 0), 0);
  const only = js.filter((j) => j.stumpOnly).length, noLines = js.filter((j) => !j.st).length, other = js.reduce((t, j) => t + j.otherH, 0);
  const card = (k, l, unit) => `<div class="card"><h3>${l}</h3><div class="kpis">
      <div class="kpi"><b>${H(tot(k + "H"), 1)}</b><span>crew hours</span></div><div class="kpi"><b>${fmt(tot(k + "Qty"), 1)} SH</b><span>sold</span></div>
      <div class="kpi"><b>${money(tot(k + "Rev"))}</b><span>sold</span></div><div class="kpi"><b>${js.filter((j) => st(j)[k + "H"] || st(j)[k + "Qty"]).length}</b><span>jobs</span></div></div>
</div>`;
  return `<div class="totals"><span><b>${only}</b> stump-only jobs</span>${noLines ? `<span><b>${noLines}</b> 07 STUMP tag, no line items</span>` : ""}${other ? `<span><b>${H(other)}</b> other stump labor</span>` : ""}</div>
  <div class="grid2" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))">${card("grind", "Stump grinding", "stumps")}${card("debris", "Stump debris removal", "stumps")}${card("seed", "Soil &amp; seed installation", "")}</div>
  <div class="scroll" style="margin-top:14px"><table class="stack"><thead><tr><th>Job</th><th class="r">Tree work</th><th class="r">Grinding</th><th class="r">Debris</th><th class="r">Soil &amp; seed</th><th class="r">Stump $</th><th>Waiting</th></tr></thead><tbody>
  ${js.sort((a, b) => b.stumpH - a.stumpH).map((j) => { const s2 = st(j); return `<tr><td class="wide" data-l="Job"><b>${esc(j.last)}</b> <span class="mute">#${esc(j.ref)} · ${esc(j.town)}</span>${j.stumpOnly ? ` <span class="pill flex">stump-only</span>` : ""}</td>
    <td class="r" data-l="Tree work">${H(j.treeH, 2)}</td>
    <td class="r" data-l="Grinding">${s2.grindH ? H(s2.grindH, 2) : "–"}</td>
    <td class="r" data-l="Debris">${s2.debrisH ? H(s2.debrisH, 2) : "–"}</td>
    <td class="r" data-l="Soil & seed">${s2.seedH ? H(s2.seedH, 2) : "–"}${s2.otherH ? `<div class="mute small">+ other ${H(s2.otherH, 2)}</div>` : ""}</td>
    <td class="r" data-l="Stump $">${money(s2.grindRev + s2.debrisRev + s2.seedRev)}</td><td data-l="Waiting">${fmt(j.weeks, 1)} wk</td></tr>`; }).join("")}</tbody></table></div>`;
}

/* ---------- ZONES tab ---------- */
let zq = "";
function zonesPane() {
  const by = new Map(); for (const j of M.jobs) { const k = j.zone || "No zone"; const g = by.get(k) || { n: 0, h: 0, $: 0 }; g.n++; g.h += hoursOf(j); g.$ += j.price; by.set(k, g); }
  const arr = [...by].sort((a, b) => String(a[0]).localeCompare(String(b[0]), undefined, { numeric: true })), max = Math.max(...arr.map(([, g]) => g.h), 1);
  const zz = Object.entries(M.zonesAll).filter(([z, v]) => !zq || `${z} ${v.town} ${v.zone} ${v.rep}`.toLowerCase().includes(zq.toLowerCase())).sort();
  const missing = [...new Set(M.jobs.filter((j) => !M.zonesAll[j.zip]).map((j) => j.zip))];
  return `<div class="grid2"><div class="card"><h3>Backlog by zone</h3>
    <table><tbody>${arr.map(([z, g]) => `<tr><td style="width:90px">${z === "No zone" ? `<span class="pill late">No zone</span>` : `<span class="zone" style="background:${zoneColor(z)}">${esc(/^\d+$/.test(z) ? z : "Extra time")}</span>`}</td><td><div class="mbar" style="width:${g.h / max * 100}%"></div></td><td class="r">${g.n} jobs</td><td class="r"><b>${H(g.h, 0)}</b></td><td class="r">${money(g.$)}</td></tr>`).join("")}</tbody></table></div>
    <div class="card"><h3>Zip → zone</h3>
    ${missing.length ? `<p><span class="pill late">${missing.length} zips in the backlog aren't listed</span> ${missing.map((z) => `<button class="chip" data-addzip="${esc(z)}">+ ${esc(z || "blank")}</button>`).join(" ")}</p>` : ""}
    <input type="search" id="zq" placeholder="Find a zip, town or zone" value="${esc(zq)}">
    <div class="scroll" style="max-height:420px;margin-top:8px"><table><thead><tr><th>Zip</th><th>Town</th><th>Zone</th><th>Rep note</th></tr></thead><tbody>
    ${zz.map(([z, v]) => `<tr><td>${esc(z)}</td><td>${esc(v.town)}</td><td><input data-zone="${esc(z)}" value="${esc(v.zone)}" style="width:110px;padding:3px 6px;font-size:14px"></td><td class="mute" style="font-size:12.5px">${esc(v.rep)}</td></tr>`).join("")}</tbody></table></div></div></div>`;
}

/* ---------- WORKBOOK CHECK tab ---------- */
function checkPane() {
  return `<ul class="find">${M.checks.map(([k, t, d]) => `<li class="${k}"><b>${esc(t)}</b>${esc(d)}</li>`).join("")}</ul>`;
}

/* ---------- wiring ---------- */
const SCR = ["find", "purg", "wait", "stump", "plan", "perf", "urgent"], SUB = ["cap", "prio", "stumps", "zones", "jobs", "check"];
let scr = "find", tab = "cap";
function readHash() { const h = (location.hash || "").slice(1); const [a, b] = h.split("-"); if (SCR.includes(a)) scr = a; if (a === "plan" && SUB.includes(b)) tab = b; }
readHash();
function go(a, b) { scr = a; if (b) tab = b; history.replaceState(null, "", "#" + (scr === "plan" ? "plan-" + tab : scr)); render(); window.scrollTo(0, 0); }
function planScreen(Fc) {
  return `<section class="hero" aria-label="Backlog at a glance">
    <div class="field"><h2 id="headline"></h2><p id="subline"></p><div class="kpis" id="kpis"></div></div>
    <div class="chart"><h3>Backlog by month (${UNIT})</h3>
      <div class="legend"><span><i style="background:var(--ink)"></i>Backlog at month start</span><span><i style="background:var(--accent)"></i>Crew hours</span><span><i style="background:var(--red);opacity:.5"></i>Held for priority</span></div>
      <div class="fig" id="fig"></div></div></section>
  <nav class="tabs" role="tablist" id="tabs">${[["cap", "Capacity"], ["prio", "Priority work"], ["stumps", "Stumps"], ["zones", "Zones"], ["jobs", "All jobs"], ["check", "Workbook check"]].map(([k, l]) => `<button role="tab" data-t="${k}" aria-selected="${tab === k}">${l}${k === "check" && M.checks.filter((c) => c[0] !== "info").length ? `<span class="n">${M.checks.filter((c) => c[0] !== "info").length}</span>` : ""}</button>`).join("")}</nav>
  <div class="pane" id="pane">${tab === "jobs" ? jobsPane() : tab === "cap" ? capPane(Fc) : tab === "prio" ? prioPane(Fc) : tab === "stumps" ? stumpsPane() : tab === "zones" ? zonesPane() : checkPane()}</div>`;
}
function render(keepFocus) {
  if (!M) {
    document.getElementById("screen").innerHTML = `<div class="empty first"><h2>No backlog yet</h2><p>Upload the SingleOps <b>Visit export</b> and <b>Line item export</b> (.csv), and/or the <b>GTC Backlog workbook</b> (.xlsm) — several at once is fine. Everyone using Dispatch will see the same backlog.</p><label class="btn primary" for="file">⬆ Upload reports</label></div>`;
    document.getElementById("src").textContent = ""; return;
  }
  enrich(M); rankAges(M.jobs); const Fc = forecast(M);
  document.querySelectorAll("#screens button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.scr === scr));
  const a = document.activeElement, id = a && a.id, pos = a && a.selectionStart, y = window.scrollY;
  const el = document.getElementById("screen");
  el.innerHTML = (scr === "find" ? findScreen() : scr === "purg" ? purgScreen() : scr === "wait" ? waitScreen(Fc) : scr === "stump" ? stumpScreen() : scr === "perf" ? perfScreen() : scr === "urgent" ? urgentScreen() : planScreen(Fc)) + suModal() + purgModal() + noTagModal() + delayModal();
  document.getElementById("nPurg").textContent = M.jobs.filter((j) => shown(j) && inPurg(j)).length;
  if (scr === "plan") renderHero(Fc);
  if (scr === "find") { bindMap(); const mb = document.getElementById("moreRows"); if (mb && "IntersectionObserver" in window) { const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); SHOWN += 80; render(true); } }, { rootMargin: "600px" }); io.observe(mb); } }
  if (PQ) { const u = document.getElementById("pmUntil"); if (u && !keepFocus) u.focus(); }
  if (keepFocus) { if (id) { const e2 = document.getElementById(id); if (e2) { e2.focus(); try { e2.setSelectionRange(pos, pos); } catch {} } } window.scrollTo(0, y); }
  document.getElementById("src").innerHTML = isSample ? `<span class="sample">Sample data</span>` : `${esc(M.file)} · ${mdy(M.asOf)}`;
}
document.getElementById("ntBtn").addEventListener("click", () => { NT = ""; render(true); });
document.getElementById("screens").addEventListener("click", (e) => { const b = e.target.closest("button[data-scr]"); if (b) go(b.dataset.scr); });
window.addEventListener("hashchange", () => { readHash(); render(); });
const pane = document.getElementById("screen");
let qTimer = null;
const later = (fn) => { clearTimeout(qTimer); qTimer = setTimeout(fn, 180); };
const setTiming = (ref, patch) => { const cur = timingOf(ref); const nx = { ...cur, ...patch }; delete nx.after; delete nx.by; edits.timing = { ...(edits.timing || {}), [ref]: nx }; saveEdits(); };
pane.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "q") { F.q = t.value; saveF(); later(() => render(true)); }
  else if (t.id === "fwq") { FW.q = t.value; saveFW(); MV = null; later(() => render(true)); }
  else if (t.id === "wq") { WV.q = t.value; saveWV(); later(() => render(true)); }
  else if (t.id === "zq") { zq = t.value; render(true); }
  else if (t.id === "hV") { FW.hv = t.value; saveFW(); MV = null; later(() => render(true)); }
});
pane.addEventListener("change", (e) => {
  const t = e.target, d = t.dataset;
  const map = { fSched: "sched", fHold: "hold", fPromise: "promise", fZone: "zone", fRep: "rep", fSort: "sort", fGroup: "group" };
  if (map[t.id]) { F[map[t.id]] = t.value; saveF(); return render(true); }
  if (t.id === "fwSort") { FW.sort = t.value; saveFW(); return render(true); }
  if (t.id === "hOp") { FW.hop = t.value; saveFW(); MV = null; return render(true); }
  if (d.purgdate) { const cur = (edits.purg || {})[d.purgdate] || { reason: "", at: new Date().toISOString() }; edits.purg = { ...(edits.purg || {}), [d.purgdate]: { ...cur, until: t.value } }; saveEdits(); return render(true); }
  const fchk = { ready: "ready", schedOk: "sched" }; if (fchk[t.id]) { FW[fchk[t.id]] = t.checked; saveFW(); MV = null; return render(true); }
  if (d.season) { FW.seasons = { ...FW.seasons, [d.season]: t.checked }; saveFW(); MV = null; return render(true); }
  if (d.pick) { FW.short = t.checked ? [...new Set([...FW.short, d.pick])] : FW.short.filter((r) => r !== d.pick); saveFW(); return render(true); }
  if (t.id === "wSort") { WV.sort = t.value; saveWV(); return render(true); }
  if (d.tm) { setTiming(d.ref, { [d.tm]: t.value }); return d.tm === "text" ? null : render(true); }
  if (d.note != null) { edits.notes = { ...(edits.notes || {}), [d.note]: t.value }; saveEdits(); return; }
  if (d.cap) { edits.cap = { ...(edits.cap || {}), [d.cap]: t.value === "" ? undefined : +t.value }; saveEdits(); return render(true); }
  if (d.fix) { edits.fix = { ...(edits.fix || {}), [d.fix]: t.value }; saveEdits(); return render(true); }
  if (d.off) { edits.off = { ...(edits.off || {}), [d.off]: t.value === "" ? 0 : +t.value }; saveEdits(); return render(true); }
  if (d.share) { edits.share = { ...(edits.share || {}), [d.share]: +t.value || 0 }; saveEdits(); return render(true); }
  if (d.zone) { const z = M.zonesAll[d.zone] || { town: "", rep: "" }; edits.zones = { ...(edits.zones || {}), [d.zone]: { ...z, zone: t.value.trim() } }; saveEdits(); return render(true); }
  if (t.id === "crews") { edits.crews = +t.value || 0; saveEdits(); return render(true); }
  if (t.id === "rate") { edits.rate = +t.value || 0; saveEdits(); return render(true); }
});
pane.addEventListener("toggle", (e) => {   // remember whether "All other tags" is open in each box (the page re-draws often)
  const d = e.target; if (!d || !d.dataset || !d.dataset.more) return;
  FW.moreOpen = { ...(FW.moreOpen || {}), [d.dataset.more]: d.open }; saveFW();
}, true);
pane.addEventListener("click", (e) => {
  const rowEl = e.target.closest("[data-row]"); if (rowEl && !e.target.closest("input,button,a,textarea,select,form")) { FW.open = FW.open === rowEl.dataset.row ? "" : rowEl.dataset.row; return render(true); }
  const t = e.target.closest("button"); if (!t) return; const d = t.dataset;
  if (d.urgby) { URG_BY = d.urgby; try { localStorage.setItem("gtc-urg-by", URG_BY); } catch {} return render(true); }
  if (d.prange) { PERF_RANGE = d.prange; try { localStorage.setItem("gtc-perf-range", PERF_RANGE); } catch {} return render(true); }
  if (d.t) { go("plan", d.t); return; }
  if (t.id === "moreRows") { SHOWN += 80; return render(true); }
  if (d.zoom != null) return zoomMap(+d.zoom);
  if (d.purgask) { PQ = d.purgask; return render(true); }
  if (t.id === "pmCancel") { PQ = null; return render(true); }
  if (d.cdask) { CQ = d.cdask; return render(true); }
  if (t.id === "cdCancel") { CQ = null; return render(true); }
  if (d.cdq) { const f = document.getElementById("cdFrom"); f.value = d.cdq; document.getElementById("cdWin").textContent = `Window ${mdy(dIso(d.cdq))} – ${mdy(addDays(dIso(d.cdq), 21))}`; return; }
  if (d.cdremove) { const x = { ...(edits.delay || {}) }; delete x[d.cdremove]; edits.delay = x; edits.log = { ...(edits.log || {}), [d.cdremove]: [...logOf(d.cdremove), { at: new Date().toISOString(), kind: "Client delay", text: "Removed — back to the contract promise" }] }; saveEdits(); CQ = null; return render(true); }
  if (d.cduse) { const x = { ...(edits.delay || {}) }; delete x[d.cduse]; edits.delay = x; saveEdits(); return render(true); }
  if (d.cdkeep) { const j = M.jobs.find((y) => y.ref === d.cdkeep), x = { ...(edits.delay || {}) }; if (j && x[d.cdkeep]) x[d.cdkeep] = { ...x[d.cdkeep], so: { wk: String(j.wk ?? ""), sold: iso(dayOnly(j.sold)) } }; edits.delay = x; saveEdits(); return render(true); }
  if (d.ntrep != null) { NT = d.ntrep; return render(true); }
  if (t.id === "ntClose") { NT = null; return render(true); }
  if (t.id === "ntCopy") { const ta = document.getElementById("ntText"), out = document.getElementById("ntDone"); navigator.clipboard?.writeText(ta.value).then(() => (out.textContent = "Copied ✓"), () => { ta.select(); out.textContent = "Selected — press Ctrl/⌘+C"; }); return; }
  if (d.qd) { const u = document.getElementById("pmUntil"); if (u) u.value = d.qd; return; }
  if (d.csize) { const n = +d.csize; FW.sizes = FW.sizes.includes(n) ? FW.sizes.filter((x) => x !== n) : [...FW.sizes, n]; saveFW(); MV = null; return render(true); }
  for (const k of ["inc", "exc"]) {
    if (d[k] != null) { const tg = d[k], box = FW[k]; box.tags = box.tags.some((x) => tnorm(x) === tnorm(tg)) ? box.tags.filter((x) => tnorm(x) !== tnorm(tg)) : [...box.tags, tg]; saveFW(); MV = null; return render(true); }
    if (d[k + "mode"]) { FW[k].all = d[k + "mode"] === "all"; saveFW(); MV = null; return render(true); }
    if (d[k + "clear"]) { FW[k].tags = []; saveFW(); MV = null; return render(true); }
  }
  if (t.id === "hClear") { FW.hv = ""; saveFW(); MV = null; return render(true); }
  // Find work
  if (d.warn != null) { FW.warn = d.warn; saveFW(); MV = null; return render(true); }
  if (d.zpick) { FW.zones = FW.zones.includes(d.zpick) ? FW.zones.filter((z) => z !== d.zpick) : [...FW.zones, d.zpick]; saveFW(); MV = null; return render(true); }
  if (t.id === "zAll") { FW.zones = []; saveFW(); MV = null; return render(true); }
  if (t.id === "clearShort") { FW.short = []; saveFW(); return render(true); }
  if (t.id === "copyShort") { const js = FW.short.map((r) => M.jobs.find((j) => j.ref === r)).filter(Boolean); const txt = js.map((j, i) => `${i + 1}. #${j.ref} ${j.last}${j.first ? ", " + j.first : ""} · ${j.loc.replace(/, USA$/, "")} · ${H(hoursOf(j), 2)}`).join("\n"); navigator.clipboard?.writeText(txt).then(() => (t.textContent = "Copied ✓"), () => (t.textContent = "Couldn't copy")); return; }
  if (d.goclient) { SUQ = null; WV.q = d.goclient; WV.open = d.goclient; saveWV(); return go("wait"); }
  if (d.suask) { SUQ = d.suask; return render(true); }
  if (t.id === "suClose") { SUQ = null; return render(true); }
  // Wait List
  if (d.open) { WV.open = WV.open === d.open ? "" : d.open; return render(true); }
  if (d.unpurg) { const j = M.jobs.find((x) => x.ref === d.unpurg); const p2 = { ...(edits.purg || {}) };
    const old = p2[d.unpurg];
    if (j && j.onHold) p2[d.unpurg] = { ...(old || {}), at: (old && old.at) || new Date(edits.holdSeen?.[d.unpurg] ? edits.holdSeen[d.unpurg] + "T12:00" : Date.now()).toISOString(), until: iso(today) };
    else { if (old && old.at) edits.purgSpans = { ...(edits.purgSpans || {}), [d.unpurg]: [...((edits.purgSpans || {})[d.unpurg] || []), { from: old.at.slice(0, 10), to: iso(today) }] }; delete p2[d.unpurg]; }   // on hold in SingleOps: "back now" = back on today
    edits.purg = p2; saveEdits(); return render(true); }
  if (d.tday) { const cur = timingOf(d.ref).days || []; const n = +d.tday; setTiming(d.ref, { days: cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n].sort() }); return render(true); }
  if (d.untm) { const [kind, ...rest] = d.untm.split(":"); const i = +rest.pop(), ref = rest.join(":"); setTiming(ref, { [kind]: timingOf(ref)[kind].filter((_, x) => x !== i) }); return render(true); }
  if (d.copy) { const ta = document.getElementById("msg-" + d.copy); const out = document.getElementById("copied-" + d.copy); navigator.clipboard?.writeText(ta.value).then(() => (out.textContent = "Copied ✓"), () => { ta.select(); out.textContent = "Selected — Ctrl/⌘+C"; }); return; }
  if (t.dataset.unlog) { const k = t.dataset.unlog.indexOf(":"); const ref = t.dataset.unlog.slice(0, k), at = t.dataset.unlog.slice(k + 1); edits.log = { ...(edits.log || {}), [ref]: logOf(ref).filter((x) => x.at !== at) }; saveEdits(); return render(true); }
  // Planning
  if (d.tag) { const cur = F.tags[d.tag]; F.tags = { ...F.tags, [d.tag]: cur === "in" ? "out" : cur === "out" ? undefined : "in" }; if (!F.tags[d.tag]) delete F.tags[d.tag]; saveF(); return render(true); }
  if (t.id === "clearTags") { F.tags = {}; saveF(); return render(true); }
  if (t.id === "clearAll") { F = { ...F, q: "", tags: {}, sched: "all", hold: "hide", zone: "", rep: "", promise: "" }; saveF(); return render(); }
  if (t.id === "resetCap") { if (t.dataset.sure) { delete edits.cap; delete edits.fix; delete edits.off; delete edits.share; delete edits.prio; delete edits.crews; delete edits.rate; saveEdits(); return render(true); } t.dataset.sure = 1; t.textContent = "Tap again to reset"; return; }
  if (d.rmprio) { const [mi, ref] = d.rmprio.split(":"); const cur = (edits.prio || {})[mi] ?? M.prio[mi] ?? []; edits.prio = { ...(edits.prio || {}), [mi]: cur.filter((r) => r !== ref) }; saveEdits(); return render(true); }
  if (d.addzip != null) { zq = d.addzip; edits.zones = { ...(edits.zones || {}), [d.addzip]: { town: "", rep: "", zone: "" } }; saveEdits(); return render(true); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && (PQ || CQ || SUQ || NT != null)) { PQ = null; CQ = null; SUQ = null; NT = null; render(true); } });
pane.addEventListener("toggle", (e) => { if (e.target.classList && e.target.classList.contains("railx") && window.innerWidth <= 700) FW.railOpen = e.target.open; }, true);
pane.addEventListener("submit", (e) => {
  const f = e.target; e.preventDefault();
  if (f.id === "cdForm") { const j = M.jobs.find((y) => y.ref === CQ); if (!j || !f.from.value) return; const to = iso(addDays(dIso(f.from.value), 21)), why = f.reason.value.trim();
    edits.delay = { ...(edits.delay || {}), [CQ]: { from: f.from.value, to, reason: why, at: new Date().toISOString(), so: { wk: String(j.wk ?? ""), sold: iso(dayOnly(j.sold)) } } };
    edits.log = { ...(edits.log || {}), [CQ]: [...logOf(CQ), { at: new Date().toISOString(), kind: "Client delay", text: `New window ${mdy(dIso(f.from.value))} – ${mdy(dIso(to))}${why ? " · " + why : ""}` }] };
    saveEdits(); CQ = null; return render(true); }
  if (f.id === "purgForm") { const old = (edits.purg || {})[PQ]; if (old && old.at && old.until && dIso(old.until) <= today) edits.purgSpans = { ...(edits.purgSpans || {}), [PQ]: [...((edits.purgSpans || {})[PQ] || []), { from: old.at.slice(0, 10), to: old.until }] }; edits.purg = { ...(edits.purg || {}), [PQ]: { reason: f.reason.value.trim(), until: f.until.value, at: new Date().toISOString() } }; saveEdits(); if (FW.open === PQ) FW.open = ""; PQ = null; return render(true); }
  if (f.dataset.purg) { edits.purg = { ...(edits.purg || {}), [f.dataset.purg]: { reason: f.reason.value.trim(), until: f.until.value, at: new Date().toISOString() } }; saveEdits(); return render(true); }
  if (f.dataset.come) { const ref = f.dataset.come; if (!f.from.value && !f.to.value) return; setTiming(ref, { come: [...timingOf(ref).come, { from: f.from.value, to: f.to.value, note: f.note.value.trim() }] }); return render(true); }
  if (f.dataset.avoid) { if (!f.from.value) return; const ref = f.dataset.avoid; setTiming(ref, { avoid: [...(timingOf(ref).avoid || []), { from: f.from.value, to: f.to.value || f.from.value, why: f.why.value.trim() }] }); return render(true); }
  if (f.dataset.log) { const ref = f.dataset.log, kind = f.kind.value, text = f.text.value.trim(), date = f.date.value; if (!text && !date && kind === "Note") return;
    edits.log = { ...(edits.log || {}), [ref]: [...logOf(ref), { at: new Date().toISOString(), kind, text, date, by: ME ? (ME.name || ME.email) : "" }] }; saveEdits(); return render(true); }
  if (f.dataset.addprio) { const mi = f.dataset.addprio, ref = f.ref.value.trim(); if (!ref) return;
    const cur = (edits.prio || {})[mi] ?? M.prio[mi] ?? []; if (!cur.includes(ref)) edits.prio = { ...(edits.prio || {}), [mi]: [...cur, ref] }; saveEdits(); render(true); }
});

/* ================= REPORT UPLOAD — the same files the app takes (Dispatch → Backlog → "Update from SingleOps") =================
   • GTC Backlog workbook (.xlsm/.xlsx) — everything, incl. capacity, priority work, zones.
   • SingleOps VISIT export (.csv) — the job list: Ref #, Client, Job Location / Zip, Tags, Converted to Active, Total Price,
     Sales Rep(s), Remaining (or Estimated) Hours, Current Stage, Backlog, On Hold, Start / Stop / Assignee(s).
     Export it with ALL stages — completed rows tell which priority jobs are done; only open, sold visits become the backlog.
   • SingleOps LINE-ITEM export (.csv) — stump grind labour hours, stump counts, debris, and Internal / Crew notes.
   What a CSV doesn't carry (zones, capacity, priority jobs, notes) is kept from the last upload in this browser. */
const nrm = (x) => String(x ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const strv = (v) => (v == null ? "" : String(v).trim());
const numv = (v) => { const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[$,]/g, "")); return isFinite(n) ? n : null; };
const refv = (v) => strv(v).replace(/\.0$/, "");
function headerMap(rows, must, scan = 15) {
  for (let i = 0; i < Math.min(rows.length, scan); i++) {
    const cells = (rows[i] || []).map(nrm);
    if (must.every((m) => cells.includes(nrm(m)))) { const map = {}; cells.forEach((c, k) => { if (c && !(c in map)) map[c] = k; }); return { at: i, col: (l) => map[nrm(l)] }; }
  }
  return null;
}
const MONI = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function soDate(v) {
  if (v instanceof Date) return dayOnly(v); const t = strv(v); if (!t) return null;
  let m = t.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})/); if (m && MONI[m[1].toLowerCase()] != null) return new Date(+m[3], MONI[m[1].toLowerCase()], +m[2]);
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (m) return new Date(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2]);
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  return null;
}
const BASE_KEY = "gtc-planner-base-v1";      // zones, capacity, priority job numbers — no client details
function saveBase(m) { store.set(BASE_KEY, { zones: m.zones, cap: m.cap, prio: m.prio, share: m.share, lost: m.lost, at: new Date().toISOString() }); }
function fromVisitCsv(rows, h, base, name) {
  const g = (r, l) => { const c = h.col(l); return c == null ? null : r[c]; };
  const jobs = [], so = {};
  for (let i = h.at + 1; i < rows.length; i++) {
    const r = rows[i] || []; const id = refv(g(r, "Ref #")); if (!id || !/^\d/.test(id)) continue;
    const stage = strv(g(r, "Current Stage")), est = numv(g(r, "Estimated Hours")) ?? numv(g(r, "Total Estimated Hours")), left = numv(g(r, "Remaining Hours"));
    so[id] = { hrs: est ?? left ?? 0, stage };
    if (soDate(g(r, "Completion Date")) || /complet|approv|invoic|paid|closed|cancel|lost|declin/i.test(stage)) continue;   // done (owner: Completed OR Approved)
    if (/^(lead|proposal|draft|estimate|quote)/i.test(stage)) continue;                                                     // not sold yet
    const start = soDate(g(r, "Start")), stop = soDate(g(r, "Stop")) || start, who = strv(g(r, "Assignee(s)")) || strv(g(r, "Assignees"));
    const bk = g(r, "Backlog");
    jobs.push({ ref: id, last: strv(g(r, "Client Last")) || strv(g(r, "Client Company")), first: strv(g(r, "Client First")),
      onHold: g(r, "On Hold") === true || nrm(g(r, "On Hold")) === "true", loc: strv(g(r, "Job Location")), zip: refv(g(r, "Job Zip")).slice(0, 5),
      tags: [...new Set(strv(g(r, "Tags")).split(",").map(normTag).filter(Boolean))], sold: soDate(g(r, "Converted to Active")), price: numv(g(r, "Total Price")) || 0,
      rep: strv(g(r, "Sales Rep(s)")) || strv(g(r, "Sales Rep")), hrs: left ?? est ?? 0, stage, wk: bk == null || bk === "" ? "" : /winter/i.test(String(bk)) ? "Winter" : numv(bk) ?? "",
      _sch: start && stop && stop >= today ? { on: start >= today ? start : today, who, stage: "Scheduled" } : null, phone: [strv(g(r, "Client Mobile")), strv(g(r, "Client Phone"))].filter(Boolean).join(" / ") });
  }
  if (!jobs.length) throw new Error(`${name}: no open visits found.`);
  const sched = {}; jobs.forEach((j) => { if (j._sch) sched[j.ref] = j._sch; delete j._sch; });
  const now = new Set(jobs.map((j) => j.ref));
  const keepBy = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => now.has(k)));
  return { ...base, jobs, so: { ...(base.so || {}), ...so }, sched, stumps: keepBy(base.stumps), notes: base.notes || {}, asOf: today, file: name, checks: [], src: "csv" };
}
/* PERFORMANCE HISTORY — every row of a Visit export (open AND completed), in the same shape the old Backlog tab kept
   (so its Nov 25 – Dec 4 history carries straight over): sold day, promise, start, completion. Sent to the server on upload. */
function historyFromVisitCsv(rows, h) {
  const g = (r, l) => { const c = h.col(l); return c == null ? null : r[c]; };
  const out = {};
  for (let i = h.at + 1; i < rows.length; i++) {
    const r = rows[i] || []; const id = refv(g(r, "Ref #")); if (!id || !/^\d/.test(id)) continue;
    const sold = soDate(g(r, "Converted to Active")); if (!sold) continue;
    const stage = strv(g(r, "Current Stage")), start = soDate(g(r, "Start")), stop = soDate(g(r, "Stop"));
    const done = soDate(g(r, "Completion Date")) || (/complet|approv|invoic|paid/i.test(stage) ? (stop || start) : null);
    const tags = [...new Set(strv(g(r, "Tags")).split(",").map(normTag).filter(Boolean))];
    const bk = g(r, "Backlog");
    out[id] = {
      name: [strv(g(r, "Client First")), strv(g(r, "Client Last")) || strv(g(r, "Client Company"))].filter(Boolean).join(" "),
      town: strv(g(r, "Job City")) || (strv(g(r, "Job Location")).split(",")[1] || "").trim(),
      activeAt: iso(sold), start: start ? iso(start) : "", done: done ? iso(done) : "",
      promised: bk == null || bk === "" ? null : /winter/i.test(String(bk)) ? 99 : numv(bk),
      rep: strv(g(r, "Sales Rep(s)")) || strv(g(r, "Sales Rep")), hrs: numv(g(r, "Estimated Hours")) ?? numv(g(r, "Remaining Hours")) ?? 0,
      stumps: tags.some((t) => /^07 STUMP/.test(t)), seasonal: tags.some((t) => /^08 /.test(t)),
      tags: tags.filter((t) => /^0[237] |SEED|SOIL/.test(t)).slice(0, 12), stage: stage.slice(0, 30),
      price: numv(g(r, "Total Price")) || 0,
      src: (strv(g(r, "Lead Source")) || strv(g(r, "Source")) || strv(g(r, "Referral Source")) || strv(g(r, "Job Source")) || strv(g(r, "Client Source")) || strv(g(r, "Marketing Source"))).slice(0, 60),
    };
  }
  return out;
}
/* JOB EXPORT → LEAD SOURCE (owner, Dec 16: "it's in the Job export"). The Job export is one row per JOB (job number, e.g.
   27722) with a lead-source column; visits are "27722-1", "27722-2"… So it is read only for { job#: source } and applied to
   every visit of that job (visit ref before the "-"). Any header with "source" in it counts (Lead Source, Source, Referral
   Source…). It is not a backlog file: it never changes the job list. */
function jobSourcesCsv(rows) {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const cells = (rows[i] || []).map(nrm);
    const rc = ["job #", "job number", "ref #", "job no", "job"].map((k) => cells.indexOf(k)).find((x) => x >= 0);
    if (rc == null) continue;
    if (cells.includes("remaining hours") || cells.includes("estimated hours") || cells.includes("item name")) return null;   // a Visit / line-item export
    let sc = cells.indexOf("lead source"); if (sc < 0) sc = cells.findIndex((c) => /source/.test(c)); if (sc < 0) return null;
    const out = {};
    for (let k = i + 1; k < rows.length; k++) { const r = rows[k] || []; const id = refv(r[rc]).split("-")[0]; const src = strv(r[sc]); if (id && /^\d/.test(id) && src) out[id] = src.slice(0, 60); }
    return { map: out, col: rows[i][sc] };
  }
  return null;
}
const jobOf = (ref) => String(ref || "").split("-")[0];
const srcOf = (ref, h) => h.src || (PERF && PERF.jobSrc ? PERF.jobSrc[jobOf(ref)] : "") || "";
const stripHtml = (x) => strv(x).replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\n{2,}/g, "\n").trim();
/* STUMP WORK = three categories, always kept apart from the tree work and from each other (owner, Dec 3):
   STUMP GRINDING · STUMP DEBRIS REMOVAL · SOIL & SEED INSTALLATION. Labor lines carry HOURS; service lines carry
   the quantity sold (stumps, sq ft) and the $. Tree work = the visit's hours − the three stump categories' hours. */
const STUMP_KINDS = [["grind", "Stump grinding"], ["debris", "Stump debris removal"], ["seed", "Soil & seed"]];
const stumpKind = (item) => /stump/i.test(item) && /grind/i.test(item) ? "grind" : /stump/i.test(item) && /(debris|clean)/i.test(item) ? "debris" : /soil\s*(and|&)\s*seed|seed.*install|hydroseed(?!ing mulch)/i.test(item) && !/mulch/i.test(item) ? "seed" : null;
const blankStump = () => ({ grindH: 0, grindQty: 0, grindRev: 0, debrisH: 0, debrisQty: 0, debrisRev: 0, seedH: 0, seedQty: 0, seedRev: 0, otherH: 0, laborH: 0 });
/* OWNER'S RULE (Dec 3): Stump Grinding, Stump Debris Removal and Soil & Seed Installation are all sold in HOURS (sales
   hours), and each one has its own labor line in the same visit (they're all called "Stump Grind Labor") worth that
   amount × 0.78 on-site hours. Checked on the workbook: Grinding 1.75 → labor 1.365, Debris 2 → labor 1.56.
   So each category's OSH = its sold hours × 0.78; any stump labor left over that matches no item is kept as
   "other stump labor" so the visit's stump total still equals all of its stump labor lines. */
function finishStump(o) {
  const ks = ["grind", "debris", "seed"], sold = ks.some((k) => o[k + "Qty"]);
  ks.forEach((k) => { o[k + "H"] = o[k + "Qty"] ? o[k + "Qty"] * OSH_PER_SH : (o["_" + k] || 0); });
  if (!sold && o.laborH && !o._debris && !o._seed) o.grindH = o.laborH;           // labor only, no service lines → grinding
  const matched = o.grindH + o.debrisH + o.seedH; o.otherH = o.laborH - matched > 0.01 ? o.laborH - matched : 0;
  delete o._grind; delete o._debris; delete o._seed; return o;
}
function readStumpLines(rows) {
  const h = rows && headerMap(rows, ["Item Name", "Quantity"]); if (!h) return null;
  const rc = h.col("Visit Ref #") ?? h.col("Ref #") ?? h.col("Job #"); if (rc == null) return null;
  const tc = h.col("Line Total") ?? h.col("Total") ?? h.col("Total Price"), uc = h.col("Unit of Measure"), cc = h.col("Item Category");
  const st = {}, notes = {}, items = {}, internal = {}, crew = {}; let n = 0;
  for (let i = h.at + 1; i < rows.length; i++) {
    const r = rows[i] || [], id = refv(r[rc]), item = strv(r[h.col("Item Name")]), qty = numv(r[h.col("Quantity")]) || 0; if (!id || !item || !qty) continue;
    const acc = h.col("Accepted") != null ? r[h.col("Accepted")] : null; if (acc === false || nrm(acc) === "false") continue;
    const parts = ["Internal Notes", "Crew Notes"].map((k) => (h.col(k) != null ? stripHtml(r[h.col(k)]) : "")).filter(Boolean);
    const add = (k, o) => { const v = h.col(k) != null ? stripHtml(r[h.col(k)]) : ""; if (v && !(o[id] || "").includes(v)) o[id] = o[id] ? o[id] + "\n" + v : v; };
    add("Internal Notes", internal); add("Crew Notes", crew);
    const cat = strv(cc != null ? r[cc] : ""), labor = /labor/i.test(cat) || /labor/i.test(item), $ = tc != null ? numv(r[tc]) || 0 : 0;
    (items[id] = items[id] || []).push({ name: item, cat, qty, unit: uc != null ? strv(r[uc]) : "", $ });
    n++;
    const k = stumpKind(item); if (!k) continue;
    const o = (st[id] = st[id] || blankStump());
    if (labor) { o.laborH += qty; if (k !== "grind" || !/grind labor/i.test(item)) o["_" + k] = (o["_" + k] || 0) + qty; }
    else { o[k + "Qty"] += qty; o[k + "Rev"] += $; }
  }
  Object.values(st).forEach(finishStump);
  return { st, notes: {}, items, internal, crew, n };
}
function lineItemsCsv(rows, m) {
  const r = readStumpLines(rows); if (!r) return null;
  m.stumps = { ...(m.stumps || {}), ...r.st }; m.notes = { ...(m.notes || {}), ...r.notes }; m.items = { ...(m.items || {}), ...r.items }; m.internal = { ...(m.internal || {}), ...r.internal }; m.crew = { ...(m.crew || {}), ...r.crew };
  return { n: r.n, visits: Object.keys(r.st).length, notes: Object.keys(r.internal).length };
}
const drop = document.getElementById("drop"), file = document.getElementById("file"), msg = document.getElementById("importMsg");
const showMsg = (lines, err) => { msg.hidden = false; msg.className = "importmsg" + (err ? " err" : ""); msg.innerHTML = `<b>${err ? "Couldn't update: " : "✓ "}</b><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`; };
async function load(list) {
  const files = [...list]; if (!files.length) return;
  drop.textContent = "Reading…";
  const out = [];
  try {
    const before = M;
    let m = null;
    for (const f of files.filter((x) => /\.xls[xm]?$/i.test(x.name))) {
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellFormula: true, cellDates: true });
      const wbm = parseWorkbook(wb); saveBase(wbm);
      // the workbook is the fresh source for planning: earlier hand changes to capacity / priority work / time off would
      // otherwise hide its new numbers (and time-off changes are stored by row number, which a new people list can shift)
      const handKeys = ["cap", "fix", "off", "share", "prio"].filter((k) => edits[k] && Object.keys(edits[k]).length);
      if (handKeys.length) { handKeys.forEach((k) => { delete edits[k]; }); saveEdits(); out.push("Hand changes made in Planning (capacity, priority work, time off) were replaced by the workbook's numbers."); }
      const hasVisit = files.some((x) => /\.csv$/i.test(x.name));
      /* NOT DEPENDENT ON THE WORKBOOK (owner, Dec 6): SingleOps exports keep the job list current; the workbook is
         uploaded less often, only for planning. So when the jobs on the server came from SingleOps exports and no Visit
         export comes with this upload, the workbook updates ONLY capacity, priority work, time off and zones — its
         (older) job list, hours and stump lines are ignored. */
      if (before && before.src === "csv" && !hasVisit) {
        m = { ...before, zones: wbm.zones, cap: wbm.cap, prio: wbm.prio, share: wbm.share, lost: wbm.lost, notes: { ...(wbm.notes || {}), ...(before.notes || {}) }, planFrom: `${f.name} · ${md(new Date())}` };
        out.push(`${f.name}: planning updated — capacity, priority work, time off and zones. The job list stays the one from your last SingleOps export (${String(before.file).split(" · uploaded")[0]}).`);
      } else { m = wbm; m.file = f.name; m.src = "workbook"; m.planFrom = `${f.name} · ${md(new Date())}`; out.push(`${f.name}: GTC Backlog workbook — ${m.jobs.length} jobs, capacity, priority work and zones.`); }
    }
    const csvs = [];
    for (const f of files.filter((x) => /\.csv$/i.test(x.name))) {
      const wb = XLSX.read(new TextDecoder("utf-8").decode(await f.arrayBuffer()).replace(/^\uFEFF/, ""), { type: "string", raw: true });
      csvs.push({ f, rows: XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null, blankrows: false }) });
    }
    const isVisit = (c) => { const h = headerMap(c.rows, ["Ref #", "Job Location"]); return h && (h.col("Remaining Hours") != null || h.col("Estimated Hours") != null) ? h : null; };
    const visit = csvs.find(isVisit);
    if (visit) {
      const saved = store.get(BASE_KEY, null);
      const base = m || before || (saved ? { ...saved, so: {}, stumps: {}, notes: {}, crews: 3, rate: 160 } : { zones: { ...builtinZones }, prio: {}, share: {}, cap: { factor: {}, hol: {}, wea: {}, people: [] }, lost: [], so: {}, stumps: {}, notes: {}, crews: 3, rate: 160 });
      const prevRefs = new Set((m || before || { jobs: [] }).jobs.map((j) => j.ref));
      m = fromVisitCsv(visit.rows, isVisit(visit), { ...base, crews: base.crews ?? 3, rate: base.rate ?? 160, cap: base.cap, share: base.share || {}, prio: base.prio || {}, lost: base.lost || [] }, visit.f.name);
      const added = m.jobs.filter((j) => !prevRefs.has(j.ref)).length, gone = prevRefs.size ? [...prevRefs].filter((r) => !m.jobs.some((j) => j.ref === r)).length : 0;
      out.push(`${visit.f.name}: SingleOps visit export — ${m.jobs.length} open visits${prevRefs.size ? ` (${added} new, ${gone} gone since the last upload)` : ""}.`);
      if (!m.jobs.some((j) => /\d/.test(String(j.wk)))) out.push("This export has no Backlog (promise) column — promise warnings need it.");
      if (!saved && !before && !files.some((x) => /\.xls/i.test(x.name))) out.push("Capacity, priority work and the zip → zone list come from the GTC Backlog workbook — drop it once and they're remembered here.");
      const noZone = m.jobs.filter((j) => !(m.zones || {})[j.zip] && !builtinZones[j.zip]).length; if (noZone) out.push(`${noZone} visits have a zip that isn't on the zone list (Planning → Zones).`);
      VISIT_HIST = historyFromVisitCsv(visit.rows, isVisit(visit));
      m.checks = [["info", "Loaded from SingleOps exports", `Capacity, priority work and time off are the ones saved from the last workbook upload${m.planFrom ? ` (${m.planFrom})` : ""}. Upload the workbook again whenever you want to refresh them — it won't touch the job list.`]];
    }
    let jobSrc = null;
    for (const c of csvs) {
      if (c === visit) continue;
      const js = jobSourcesCsv(c.rows);
      if (js) { jobSrc = { ...(jobSrc || {}), ...js.map }; c.done = true; out.push(`${c.f.name}: Job export — lead source ("${js.col}") for ${Object.keys(js.map).length} jobs.`); }
    }
    if (jobSrc) {
      try { await API("planner/history", { method: "POST", body: JSON.stringify({ jobSrc }) }); PERF = null; out.push("Lead sources saved for the Priority Hours tab."); }
      catch (e) { out.push(`Lead sources NOT saved (${e.message}).`); }
      if (!m && !csvs.some((c) => c !== visit && !c.done)) { showMsg(out); drop.textContent = "⬆ Upload reports"; render(true); return; }
    }
    for (const c of csvs) {
      if (c === visit || c.done) continue;
      const target = m || before; if (!target) throw new Error("Upload the Visit export (or the workbook) first, then the line items.");
      const r = lineItemsCsv(c.rows, target);
      if (!r) { out.push(`${c.f.name}: not recognised (expected a Visit export or a line-item report).`); continue; }
      m = target; out.push(`${c.f.name}: line items — stump work (grinding / debris removal / soil & seed) for ${r.visits} visits${r.notes ? `, SingleOps notes for ${r.notes}` : ""}.`);
    }
    if (!m) throw new Error("Nothing to import — choose the SingleOps Visit export (.csv), a line-item report, or the GTC Backlog workbook.");
    if (VISIT_HIST) {   // Performance tab: merge this export's visits (open AND completed) into the shared history
      const vh = VISIT_HIST; VISIT_HIST = null; const nDone = Object.values(vh).filter((x) => x.done).length;
      try { const r = await API("planner/history", { method: "POST", body: JSON.stringify({ visits: vh }) }); PERF = null; out.push(`Performance: ${Object.keys(vh).length} visits read (${nDone} completed) — ${r.count} on file in all.${nDone < 10 ? " For performance numbers, export the Visit report with ALL stages (Active AND Completed)." : ""}`); }
      catch (e) { out.push(`Performance history NOT saved (${e.message}).`); }
    }
    M = m; isSample = false; render(); showMsg([...out, "Saving for everyone…"]);
    try { const r = await API("planner/model", { method: "PUT", body: JSON.stringify(rawModel(M)) }); MODEL_AT = r.at; M.file = `${String(M.file).split(" · uploaded")[0]} · uploaded ${md(new Date(r.at))} by ${r.by}`; showMsg([...out, "Saved — everyone using the Schedule now sees this backlog."]); render(true); }
    catch (e) { showMsg([...out, `NOT saved to the server (${e.message}) — only this screen has it. Try the upload again.`], true); }
    drop.textContent = "⬆ Upload reports";
  } catch (err) { showMsg([...out, err.message || String(err)], true); drop.textContent = "⬆ Upload reports"; }
}
file.addEventListener("change", () => { load(file.files); file.value = ""; });
["dragenter", "dragover"].forEach((k) => drop.addEventListener(k, (e) => { e.preventDefault(); drop.classList.add("on"); }));
["dragleave", "drop"].forEach((k) => drop.addEventListener(k, (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.remove("on"); if (k === "drop") load(e.dataTransfer.files); }));
document.addEventListener("dragover", (e) => e.preventDefault()); document.addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer?.files?.length) load(e.dataTransfer.files); });
/* OSH | SH — same switch and same saved choice name as the Dispatch header */
const hu = document.getElementById("hu");
const paintHu = () => hu.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.hu === UNIT));
hu.addEventListener("click", (e) => { const b = e.target.closest("button[data-hu]"); if (!b) return; UNIT = b.dataset.hu; try { localStorage.setItem("mts-dispatch-hours-unit", UNIT); } catch {} paintHu(); render(true); });
paintHu();
const sw = document.getElementById("sw");
const paintSw = () => sw.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", (b.dataset.sw === "1") === STUMPS));
sw.addEventListener("click", (e) => { const b = e.target.closest("button[data-sw]"); if (!b) return; STUMPS = b.dataset.sw === "1"; try { localStorage.setItem("gtc-stumps-on", STUMPS ? "1" : "0"); } catch {} paintSw(); render(true); });
paintSw();

/* ---------- boot ---------- */
M = null; isSample = false;
async function boot() {
  try { ME = await API("me"); } catch (e) {
    document.getElementById("screen").innerHTML = `<div class="empty"><b>${e.status === 401 ? "You're signed out." : "Couldn't reach the server."}</b><p><a href="/dispatch/">Open Dispatch</a> to sign in, then come back.</p></div>`; return; }
  if (!ME.perms.dispatch && !ME.perms.admin) { document.getElementById("screen").innerHTML = `<div class="empty">This account doesn't have the Schedule switched on. Ask the owner (Admin → Dispatch).</div>`; return; }
  document.getElementById("who").textContent = ME.name || ME.email;
  try {
    const r = await API("planner");
    edits = r.edits || {}; SERVER = clone(edits); MODEL_AT = r.modelAt;
    if (r.model && Array.isArray(r.model.jobs)) { M = reviveModel(r.model); M.file = `${r.model.file || "Reports"} · uploaded ${r.modelAt ? md(new Date(r.modelAt)) : ""}${r.modelBy ? " by " + r.modelBy : ""}`; }
  } catch (e) { showSave(`Couldn't load the Schedule (${e.message}). Reload the page.`); }
  await migrateOld();
  render();
  setInterval(poll, 30000);
}
/* other people's changes: every 30 s, unless you're typing or a pop-up is open */
async function poll() {
  if (document.hidden || PQ || CQ || SUQ || NT != null) return;
  const a = document.activeElement; if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== "checkbox") return;
  try {
    if (diffOps(SERVER, edits).length) return;          // our own change is still on its way
    const r = await API("planner/edits");
    if (r.modelAt && r.modelAt !== MODEL_AT) { const f = await API("planner"); MODEL_AT = f.modelAt; if (f.model) { M = reviveModel(f.model); M.file = `${f.model.file || "Reports"} · uploaded ${md(new Date(f.modelAt))}${f.modelBy ? " by " + f.modelBy : ""}`; } }
    if (JSON.stringify(r.edits) !== JSON.stringify(SERVER)) { edits = r.edits || {}; SERVER = clone(edits); render(true); }
    else if (r.modelAt !== MODEL_AT) render(true);
  } catch {}
}
boot();
window.__planner = { load, get M() { return M; }, get map() { return LM && LM.map; }, forecast: () => forecast(M), get edits() { return edits; } };
