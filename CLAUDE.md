# MTS Field CRM — notes for Claude sessions

Field-sales app for Monster Tree Service of Rochester. React 18 + Vite PWA, hosted on Netlify
(Functions in `netlify/functions`, an Edge Function for video streaming, helpers in `netlify/lib`).
The owner (Jason) is not a developer: explain plainly, say what you could not test, and never
tell him something is "safe" unless you checked.

## How changes go live
1. Work on the branch the session names (currently `claude/update-icons-fix-route-QdApK`), commit, push it.
2. Merge that branch into `main` and push `main` — Netlify deploys from `main`; that is what makes a change live.
3. Bump the cache name in `public/sw.js` (`mts-field-vNN`) and add a one-line comment at the top, every release.
4. Do not open a pull request unless asked. Do not put model names in commits or code comments.
5. Before shipping: `npm run build` (it runs `scripts/check-undef.mjs`, which fails on a SCREAMING_CASE name that is used but never declared).
6. **NETLIFY CREDITS (owner's Personal plan, checked Dec 4 2026): 1,000 credits a month, and EVERY production deploy
   (= every push to `main`) costs 15 credits** — 7 deploys = 105 of the 109 credits used so far that month. Web requests,
   compute and bandwidth together cost under 5 credits a month (3,975 requests = 0.8 credits), so polling/sync is cheap.
   So: BATCH releases. Commit and push the working branch as often as needed (no deploy), but merge to `main` only when a
   batch is ready and the owner wants it live — aim for at most ~1 release a day. The owner's spare 500-credit bucket is
   almost used up (12.6 left), so running out of credits is a real risk. Check Billing → Usage if unsure.

## Who uses it
- Phone: iPhone, installed to the Home Screen (iOS 26+). Also a Chromebook/laptop.
- Accounts: sign-in is Google. Server-side approved list is `netlify/lib/accounts.mjs` (SHA-256 of lowercase
  emails + optional `ALLOWED_GOOGLE_EMAILS` env var). The Google Cloud OAuth consent screen is in
  **Testing** mode: every new user must also be added under Test users, and refresh tokens expire after 7 days.
- The route comes from the calendar(s) chosen in Settings → Route calendar (`src/calendarSource.js`, per device,
  localStorage `mts-route-calendars`; default = the account's primary calendar). Writes to an event (colour, move)
  go to the calendar it was loaded from (`fetchCalendarEvent`); new stops go on the first chosen calendar.
  Account identity still uses `calendars/primary` (its id is the email). Photos/notes live in that user's Drive
  (`drive.file` scope, folder "MTS Field"). Contacts go to that user's Google Contacts.

## Hard-won rules (each one came from a real bug)
- **iOS web limits:** clipboard writes, share sheets and `shortcuts://` navigation need a live tap. A camera
  app cannot lock rotation. `apple-mobile-web-app-status-bar-style` is read only when the app is added to
  the Home Screen. Since iOS 26.1 a `black-translucent` status bar gets a system blur over the top ~40pt that
  no CSS removes; the owner rejected padding the whole app down to dodge it (screen space matters).
- **Rotating back to portrait leaves the whole page scrolled up 59pt (the status bar height)** on the owner's
  iPhone (confirmed in freeze reports: `scroll 0,59`). Drawn UI and tap targets then disagree and every tap
  misses — it looks like a freeze. `src/pinViewport.js` resets any page scroll app-wide (skipping while a text
  field is focused); the camera also rebuilds its controls after rotation. The app must never page-scroll.
- **NEVER tell the user to remove/re-add the Home Screen app** without first confirming nothing is waiting to
  upload (Settings → Photo uploads / Video uploads). It wipes the phone's local storage; unsent photos, videos and
  per-phone settings are lost. Per-phone Shortcut settings are now backed up to Drive (`src/devicePrefs.js`).
- **localStorage keys under `mts-field-` are treated as visit records by `fieldStore.listFieldIds`.** Never store
  other data under that prefix. (A download-tracking key stored there was overwritten as a "visit" and made the
  Drive pull re-download all ~1,400 visits repeatedly, freezing the app and camera. It is now `mts-remote-seen`.)
- **No Drive/Contacts write before the account is confirmed** (`src/accountGate.js`). Switching accounts on a phone
  with unsent work must not wipe or leak it (the app stops and asks).
- **Contacts:** match against the full contact list (`loadContactIndex` / `saveClientContact` in `googleContacts.js`),
  never Google's lagging `searchContacts`, or duplicates are created.
- **Camera:** keep per-shot work minimal (one async encode at final size, photos stored one at a time, uploads and
  Drive pulls paused while `window.__mtsCameraOpen`). Anything that runs repeatedly while the camera is open
  or walks every visit record will freeze an iPhone — there are ~1,400 visit records.
- **The App component re-renders often** (syncs, contact pushes, timers) and the camera sits inside it. Never do
  heavy work during App render (e.g. parsing the 1,400-card pipeline from localStorage), and never setState once
  per item in a background loop — batch it. Background jobs should wait while `window.__mtsCameraOpen`.
- Test the camera path end to end before shipping (open camera, take photos, close): `check-undef.mjs` only
  catches missing SCREAMING_CASE names, so a deleted camelCase helper crashes at runtime unnoticed by the build.
  The "morning" Playwright simulation (4x CPU throttle, 1,400 visits, 3,000 contacts) is the realistic load test.
- React: never define components inside render, keep hooks above early returns, guard async results with a
  generation counter, and don't run inline callback refs that re-fire every render.
- Service worker: network-first navigation; opaque responses are never cached; `/api/` bypasses the cache.
- The sandbox cannot reach `projectvideoreview.app` or the owner's phone. Measure with Playwright
  (a 1,400-visit simulation of the camera/idle load was the way the freeze was finally found) and say clearly
  what only the owner's phone can confirm.

- **NEVER LOSE THE OWNER'S WORK (Dispatch/Soil, Nov 24).** Netlify Blobs' default reads are *eventual* (up to ~60 s
  stale). The shop server merged patches onto a stale read and wrote it back — a person the owner had just added
  vanished and deleted people came back after a deploy. Now: every server function wraps `getStore` to
  `{ consistency: "strong" }` (dispatch.mjs, soil.mjs — and the helpers they pass it to); a daily safety copy of the
  board is kept at `mts-shop` `bak/core.<date>`; each device keeps its own copy (`mts-shop-core-backup`) and on opening
  sends back anything NEWER than the server's (time stamps decide; Reset sets `core.resetAt`, which is honoured); Reset
  needs the word RESET typed. Any new read-modify-write on Blobs must use a strong read.

## Freeze report
`src/freezeLog.js` records camera steps, background jobs, stalls (heartbeat gaps) and errors to localStorage
(`mts-freeze-log`, last 4 sessions) as they happen. The owner sends it via Settings → Copy freeze report.
Read the last lines of the session that froze: the step with no matching "done"/"finished" is the one that hung.
Keep logging out of tight loops; log slow/failed cases, not every success.

## Field app ☰ menu
The Settings sheet (and the app switcher in it) renders for both the Route and Pipeline views; Pipeline has its own
slim bottom bar with the ☰ button. (The old "pipeline bottom bar" inside the route-view fragment is dead code.)
**The Field · Dispatch · Soil row (`src/AppSwitcher.jsx`) depends on the SERVER sign-in (`mts_sess`), not the Google token
the app runs on.** The field app deliberately keeps working on its Google token when the server sign-in lapses (Testing
mode ends refresh tokens after ~7 days), so the row can vanish while everything else looks fine (Nov 30 report; it used to
also remember one failed check until a full reload). Now: it re-asks every time the menu opens, keeps the last good answer
on the phone (`mts-app-perms`), and if the server says signed out it shows "Dispatch & Soil are hidden — your sign-in has
lapsed. Tap to sign in again." (→ `/api/oauth/start`, same as the Reconnect bar). A phone known to be Field-only shows nothing.

## Video snapshot (owner, Dec 1 — built v148)
The in-app recorder (`VideoRecorder.jsx`, the card's "Video" button — NOT "iPhone Video", which hands off to the Camera app
where we can add nothing) has a camera button (right of the shutter) that works before, during and paused: one frame drawn at
PHOTO_MAX_DIM, `encodeFrame` (exported from CameraView) → `onSnapshot` → OnsiteWindow saves it through the SAME one-at-a-time
`photoChainRef` + `storeCameraPhoto(…, "scope")` as camera photos (GPS stamp + site-map pin in one queued write; Drive push once
the recorder closes). Video is capped at 720p, so snapshots are 720p. Badge = snapshots this session; "Photo saved to Scope" note.

## "Add to Build List" (owner, Dec 1 — NOT BUILT YET, waiting on the owner)
Proposal hand-off for his own Claude-in-the-browser skill (it builds SingleOps proposals from a job card; no AI may log into
SingleOps unattended). Plan + what the card holds + gaps: `docs/build-list-prep.md`. The owner is refining the skill first;
build the button, the card fields and the Build List page only once he shares the final SKILL.md.

## Card bottom bar (owner, Dec 1 — v152)
DONE (left, 70%) + SKIP RW (right, 30%); Call / Text / Directions were REMOVED from the bar (owner's choice; the header phone
is tap-to-call). SKIP RW shows only where Done leads to RealWork (`sendToRealWorkOnDone` = route task on a phone):
`handleDone({ skipRW: true })` skips the clipboard copy and calls `onDone({ skipRW: true })`; App's markDone then skips the
RealWork hand-off and shows the next-stop card. Pipeline / laptop: DONE fills the bar. Performance check (morning simulation,
4x CPU, 1,400 visits, 3,000 contacts) before vs after v150–v152: card open 817 → 754 ms, shutter ~160 ms both, long tasks
44 / 6.6 s vs 43 / 6.6 s — no change. The scope box re-measures only when its text changes (stable callback ref).

## Phone vs computer
`src/device.js` `isPhoneLike()` = primary pointer is coarse. Phone-only steps (RealWork hand-off after Done, its
clipboard copies and iPhone Shortcuts) are skipped on a laptop/Chromebook, even one with a touchscreen.

## Onsite card data for proposals
- LAYOUT (owner, Dec 1, v150 — OnsiteWindow is shared by Route and Pipeline): header LEFT = name + ✎ edit beside it, job #
  under it; RIGHT = address, phone, email. Scope box starts ~half its old height (rows 2, min 62 px) and grows with the text
  (`scopeBoxRef` effect, runs every render on purpose — a stale height would hide text). VIDEO section only when the card has
  a video / upload in progress / iPhone Video entry. Order: scope + capture buttons → video → PROPOSALS → Job tags → Site plan.
- DEC 2 (v155): capture buttons = a "7fr 3fr" grid (Library / Camera wide, iPhone Video / Video narrow); the photo TAG ZONE
  drop-down is REMOVED (zones already saved on photos are kept; `PhotoZoneTag` is unused); LINE ITEMS SWITCHED OFF in the
  Proposals area (`SHOW_LINE_ITEMS = false` at the top of ProposalBlocks.jsx — owner: "not working well, I'll rebuild it"):
  only the template picker + chips show, recipes don't auto-add, removing a template never touches saved line items; all
  line-item / recipe / photo data stays on the cards. Flip the flag to bring the blocks back.
- DEC 3 (v156): PHOTO LINE NUMBER — the ✎ button on each scope photo tile is GONE (tap the photo itself to mark it up); in its
  place a "#" button opens `LineNoPicker` (bottom sheet via portal: 1–20 big number buttons, a small count = photos already on
  that number, Clear). Saved on the photo as `lineNo` (setPhotoLineNo → updateField by photoKey + state + photo sync); the tile
  then shows the number (yellow) instead of "#". Numbers say, LATER, which line item a photo belongs to (owner's plan for the
  line-item rebuild). A SITE MAP added to the card ("add to card" → addImageToCard) now starts with `planOff: true`.
- DEC 3 (v157): PROPOSAL BUILDER — with SHOW_LINE_ITEMS off, each picked template is a FULL-WIDTH BAR under the GTC/PHC/LC
  drop-downs showing only the short name (`shortTpl`: "02GTC:Risk" → "Risk") + "n items ›" + ✕ (two-step REMOVE?). Tapping it opens
  `ProposalBuilder` (portal, full screen, z 350): numbered rows (PER PROPOSAL since v166 — each proposal starts at 1; photo "#" = proposal + number,
  see DEC 7 v166; 📷 n = photos with that number on THIS proposal), − / + qty, ✕ with confirm, tap a row → LineItemSheet; "Add line items"
  = catalog search + "Standard for <name>" chips (`templateItems[fullName]` in ProposalBlocks.jsx — EMPTY until the owner sends each
  template's items — else the saved recipe) + Recent chips; "★ Save as standard items" = saveUsual. Same `lineItems` data as before.
- DEC 3 (v158): builder rows: QTY starts at 0, COUPONS at 1 (`defaultQty`: /coupon/i); − goes down to 0; old items with no qty still
  read as 1 (`qtyOf`). Each row has a TARGET box (`TargetField`: own text while typing, saved after 0.7 s / on leaving the box) + 🎤
  = browser speech-to-text (webkitSpeechRecognition, appended to the text); if the browser has none or refuses (iOS Home Screen
  apps may), it focuses the box and says "Tap the 🎤 on your keyboard". Untested on a real iPhone at ship time.
- DEC 3 (v159): QTY PAD — the quantity in each builder row is a blue button → `QtyPad` (bottom sheet, z 420): big 0–9 keys, the
  FIRST key REPLACES the old number (3 → 7, 2 → 72), ⌫, Clear, quick 5/10/15/20/25/50/100 (set at once), SET n. − / + stay.
  ORDER — ▲ / ▼ beside each line number move it within its proposal. Stored as `ord` on each line item (the sync merge
  does NOT keep array order, so array position can't be trusted): byTpl sorts by `ord`, else array index; a move renumbers the
  block 0..n-1; new items get ord = Date.now() (= last). Photo "#" numbers are NOT moved with a line (they stay on the number).
- DEC 3 (v160): TEMPLATE LINE ITEMS LOADED — `templateItems` in ProposalBlocks.jsx = every SingleOps template's item names, read
  from SingleOps (+ → Proposal → Use Template; the item GROUP names, e.g. "Tree Take Down (With wood removal)", "$300 Coupon Group";
  names only, no prices — the repo is public). Picking a template now ADDS those rows at once even with SHOW_LINE_ITEMS off (qty 0,
  coupons 1); removing it drops only its untouched rows. 4 new templates added to SINGLEOPS_TEMPLATES (01GTC:RMVL, 02GTC:Rejuvination,
  Restoration, Shear); 4 item names added to SINGLEOPS_ITEMS. PHC - Blank has no items. Re-read SingleOps when templates change.
- DEC 7 (v166, BUILT NOT RELEASED — owner: "you don't need to make this live"): (1) MULTIPLES OF ONE TEMPLATE — the template drop-downs
  are never greyed out; a template already on the card is marked "✓" / "✓ ×2". Each extra copy is its OWN entry in `templates[cat]`
  named "02GTC:Risk #2", "#3"… (`nextCopy`, `baseTpl()` strips the " #n"), so block keys, line items, sync stamps and tombstones all
  work unchanged and each copy has its own rows / numbering. Anything that looks a template up by name (`templateItems`, saved
  recipes, the AI "From my notes" prompt) must use `baseTpl(name)`. Removing a copy leaves the others as they are; a later add
  takes the first free number. Why it was blocked before: only because a block's key was `cat|name` (one block per name) — no
  other reason. (2) JOB TAGS ON PROPOSALS — `tagsForProposal(tplKey, jobTags)` (ProposalBlocks.jsx) is the ONE rule: every job tag
  of the card goes on EVERY GTC proposal (any number, any templates); PHC / LC = none until the owner says. The GTC builder shows
  them read-only ("Job tags · on every GTC proposal on this card"). The Build List hand-off (not built) must call it per proposal.
- DEC 7 (v166, BUILT NOT RELEASED): NUMBERING PER PROPOSAL (owner: "when I create a second proposal, I need a new line item 1"). Before,
  numbering was card-wide (proposal B continued after proposal A, to match the photo "#" numbers). Now every proposal numbers its lines
  1, 2, 3…; a scope photo's # is (proposal, number): saved as `lineNo` + `lineTpl` (the proposal's block key). With 2+ proposals on the
  card they get letters in order (A, B, C…): the tile reads "B2", the builder header says "GTC PROPOSAL B", and the photo number
  picker (OnsiteWindow `LineNoPicker`) first picks the proposal (chips), then the number; the small corner counts are per proposal.
  Photos numbered BEFORE this change have only `lineNo` (card-wide): `photoLine()` converts them on the fly (line 3 with A=2 lines →
  B1; past the last line → unattached, shown as the plain number). Helpers exported from ProposalBlocks.jsx: `proposalKeys`,
  `proposalLetter`, `photoLine`, `lineLabel`, `tplLabel`. Removing a proposal leaves its photos' `lineTpl` (harmless).
- DEC 7 (v165): ITEM GROUPS BY OPERATION (owner: "only find PHC line items inside the PHC template section"). `src/singleOpsGroups.js`
  (GENERATED, names only — no prices) = { GTC, PHC, LC } lists of ACTIVE SingleOps item groups from the Dec 7 item-groups export;
  a group's operation = its lead item's "Default Operation" in the item export (blank → majority of its items), names starting
  "LAWN CARE" / "ORGANIC LAWN CARE" / "PESTICIDE FREE LAWN CARE" → LC, coupon groups (no operation in SingleOps) → GTC, the
  "GTC TEST GROUP" dropped. Kept although absent from the export (templates use them): Soil and Seed Installation, Stump Debris
  Removal, *PRIORITY TREE SERVICES* (GTC), APRIL - SOIL SYSTEMIC - Insects/Mites (PHC). `singleOpsCatalog.js`: SINGLEOPS_ITEMS is now
  the union of the three lists; `itemsForCat(cat)` gives one operation's list. Used by: the builder's search + Recent chips
  (ProposalBuilder, by the template's category), the row editor (LineItemSheet, by the row's tpl; rows with no template see
  everything), and the AI "From my notes" prompt + its answer check (OnsiteWindow `catalogFor`). Template rows (`templateItems`)
  are unchanged, so e.g. "LC 6 + A&C" still adds its NYSDEC row. The export was partly out of date (≈38 older PHC group names
  such as "Juniper Blight 1" are no longer in SingleOps' export and are NOT in the lists; old rows that carry them still display).
  TO DO: owner will send an updated export — regenerate the file from it (same rules).
- DEC 7 (v164): QTY PAD DECIMALS — a "." key (bottom-left; Clear moved to the Cancel | Clear | SET row), "0." when pressed first,
  one point, max 2 decimals (.25 / .5 / .75), keyboard "." / "," too; quick buttons `QUICK_QTY` = 3, 6, 7.5, 9, 12, 15, 24 (owner).
  Quantities were already plain Numbers everywhere (qtyOf, − / +, OnsiteWindow), so 7.5 saves and syncs as is; − / + still step 1.
- DEC 7 (v164): COPY TARGET TO STUMP LINES — in the builder, every stump-work row (`STUMP_LINE`: Stump Grinding / Stump Debris
  Removal / Soil and Seed Installation) gets a "⧉ Same as #n: “…”" button under its Target box that copies the target of the
  FIRST tree take-down row on that proposal that has one (`TREE_REMOVAL` = /take ?down|tree removal/, `srcIdx`); once equal it
  reads "✓ Same target as #n"; editing the removal later shows the button again (nothing is changed without a tap).
- DEC 10 (v168): BUILDER ROWS (owner): the 🎤 beside each Target box is GONE (TargetField has no speech code now; the keyboard's own mic
  still works) — in its place `OptButton`: I (Included, default) → R (Recommended) → O (Optional) → I, saved as `opt` on the line item
  ("I" is also what a missing value means; `optOf(it)`, `OPT_CYCLE` exported) — for mapping each line into SingleOps (the Build List
  hand-off must carry it). "Tap for where + a note" placeholder removed (the sub-line shows only when there is a where / note / 📷).
  Compact rows: number + ▲▼ side by side, smaller buttons and fonts (row 117 → 87 px; the Target input stays 16 px so iOS doesn't zoom).
  SEARCH: one tap on a hit adds it (onMouseDown preventDefault keeps focus from jumping; touch-action manipulation), then clears the
  search, drops the keyboard, scrolls to the new row and flashes it green (`onAdd` returns the new id). Test: `$SP/iro.cjs`.
- PROPOSALS (`src/ProposalBlocks.jsx`, v150): every template picked is a BLOCK of the line items for that proposal. Line item
  = { id, tpl: "<CAT>|<template>", item (SingleOps catalog), target, location, qty, notes } in the SAME `lineItems` array
  (synced/merged by id as before). Items without `tpl` (saved by the old hidden whole-card panel, now removed) show under "Not on
  a template yet" — never dropped. Removing a template moves filled rows there and drops only untouched usual-item rows. Rows open
  a bottom sheet (portal to body — the card's scroll body is transformed for swipe, which traps position:fixed) with catalog
  search, ★ usual + recent items, tree chips (recent, `mts-li-recent`), Where chips, − / + qty, note, "On which proposal".
  "✨ From my notes" per block = extractLineItems(tpl) (Gemini via /api/ai), suggestions carry `tpl`, ✓ / ✕ / Add all.
  TEMPLATE RECIPES (`src/templateRecipes.js`): a template's usual items, saved with "★ Save these as …'s usual items", auto-added
  as blank rows when that template is picked; localStorage `mts-tpl-recipes` + Drive "template-recipes.json" (merged newest per
  template; Drive writes wait for the account gate via driveReq).
  PHOTOS PER LINE ITEM (phase two, v151): `lineItem.photos = [key]` (key = `pkey(photo)` = id || ts || url, as a string) —
  the card's scope + add-on photos (`proposalPhotos` in OnsiteWindow). Attach from the 📷 button beside each row (quick picker,
  big tiles, every tap saved) or the Photos grid in the edit sheet; numbers = order, a yellow dot = already on another line;
  rows show up to 5 thumbnails. Deleted photos just stop showing (dangling keys are harmless).
- `jobTags` (SingleOps' 71 tags, colours in `singleOpsCatalog.js`) and `templates` ({ GTC, PHC, LC } → arrays of
  template names; older records may contain "" entries, which are ignored) are saved on each visit record and sync like notes. Template lists live
  in `SINGLEOPS_TEMPLATES`; the two TICK + MOSQUITO templates were filed under PHC (owner may move them to LC).

## Sync notes
- PROPOSAL DATA SYNCS ITEM BY ITEM (owner, Dec 7: "the template section does not seem to be syncing"; `src/cardMerge.js`).
  Was: the background pull took the WHOLE `templates` / `lineItems` from the copy with the newer savedAt; an open card never took
  anything in (and its next save wrote its old list back over the newer one); opening a card used another device's templates only
  if this one had none. Proven with a two-device Playwright test sharing a fake Drive ($SP/twodev.cjs pattern): the phone's new
  template vanished, the laptop's never reached the phone, a removal never arrived. Now: OnsiteWindow's `setLineItems` /
  `setTemplates` are STAMPING wrappers (raw setters `setLineItemsRaw` / `setTemplatesRaw`): changed items get `at`, removed items a
  tombstone in `lineItemsDel` {id: ms}, template picks/removals `templatesAt` {"GTC|name": {on, at}} (kept in refs, saved with the
  record). `mergeProposal(x, y)` merges item by item (newest `at` wins, a tombstone beats anything older, tombstones kept 180 days;
  UNSTAMPED data is KEPT when only one copy has it — see DEC 8). Used by: IDB hydration
  + Drive-on-open (`takeProposal`), the App background pull (which also queues a push back when its merge differs from Drive's
  copy, so the other device gets the merged card), and an open card (App's "mts-field-synced" event now carries
  `detail.ids` of the visits it pulled; the card re-reads and merges itself). ALWAYS change line items / templates through
  setLineItems / setTemplates in the card, never the raw setters, or the change isn't stamped and can lose a merge.
  Morning simulation before / after (same machine, 3 runs each): card open 760–961 ms vs 820–953 ms, long tasks 41–43 vs 44 —
  no difference beyond run-to-run noise.
- DEC 8 (v166, BUILT NOT RELEASED) — SYNC STILL LOSING A TEMPLATE (owner: Fernando's template + line items were on the phone but not on
  the desktop, both "in sync"). Reproduced with the two-device test (`$SP/oldphone.cjs`: the phone's copy has NO stamps and an older
  savedAt — i.e. entered by an app that had not updated — and the desktop saved later). CAUSE: `mergeProposal` treated "unstamped and
  missing from the newer copy" as REMOVED, so the desktop dropped the phone's template + items, and the App pull then PUSHED that
  emptied card back to Drive (Drive lost them; the phone still had its own copy). FIXES: (1) `mergeProposal` KEEPS anything only one
  copy has — only a tombstone (`lineItemsDel`) or a stamped "off" in `templatesAt` removes (a missing stamp is never a removal;
  the price: an item removed on a not-yet-updated device can come back once). (2) OnsiteWindow: EVERY time a card opens it loads
  THAT visit's Drive copy, merges it into the screen (`takeProposal`) and the device's record, and pushes the merged card up if it
  differs from Drive's (before, an open of a card with local data never asked Drive — only the background pull did). (3) App: the
  service-worker update check also runs whenever the app is shown again (≤ once a minute) — a phone app resting in the background runs
  no timers and could keep an old version for days. The card's "in sync" light only means THIS device's push finished, not that
  another device received it.
- DEC 8 (v166, BUILT NOT RELEASED) — "NOT ON GOOGLE DRIVE YET" POP-UP. The card's cloud light (green / yellow "SAVING") only says whether THIS
  device's last push to Drive finished (`getDirtyFieldIds`). It used to stay yellow with no way to see why, and nothing told the light
  when a push finally succeeded. Now: `driveSync.queueFieldDriveSync` records each card's last failure (`getFieldPushError(id)`:
  kind auth / full / rate / daily / timeout / other + status + message; memory only), clears it on success, and fires
  "mts-field-synced" on success AND failure so the light updates; a yellow "SAVING" is tappable → OnsiteWindow pop-up that says
  what it means ("saved on this phone, other devices can't see it"), the reason in plain words, and TRY AGAIN NOW (re-queues the push).
  A card that is dirty (an earlier push never finished) also retries when it is opened. Test: `$SP/failpush.cjs` (fake Drive that
  rejects uploads, then recovers). Photos travel the same way as everything else on the card, so a card stuck on SAVING holds back its
  photos, template and line items together.
- DEC 8 (v166, BUILT NOT RELEASED) — THE "unsaved changes pending sync" BANNER NOW SAYS WHY. Owner (phone): 2 stops stuck for 5+ hours, retries
  (every 60 s, `flushDirtyFields`) silently failing. `driveSync.syncProblem(ids)` turns the situation into plain words: ACCOUNT GATE
  still shut (the account check can't finish → EVERY Drive write waits with no error at all — the likeliest silent cause), or the last
  recorded push error (auth / Drive full / rate / timeout / HTTP status). Used by the App banner ("N stops not on Google Drive yet —
  <reason>" + RETRY NOW, which stays up for this type) and the card's SAVING pop-up. Also: `flushDirtyFields` no longer blocks forever
  behind one hung flush (3-minute guard); saves over 300 KB get the 90 s upload timeout instead of 30 s; queueFieldDriveSync fires
  "mts-field-synced" when a card turns dirty so the card's light flips to SAVING at once. Test: `$SP/failpush2.cjs`.
- DEC 8 (v166) — RELEASE AUDIT: NO NEW DATA-LOSS PATHS (owner asked before "make it live"). Found and fixed three things with the two-device
  tests: (1) my own on-open Drive check could push this device's WHOLE record over a NEWER Drive copy (older notes overwrote newer ones):
  it now pushes only when this device's copy is the newest (`localIsNewest`) or the card is dirty; otherwise it fires
  "mts-repull-card" and the App forgets that card's `mts-remote-seen` entry so the normal full pull merges notes / photos / proposals
  and pushes the result (listener lives AFTER `pullFromDrive` in App.jsx — placing it above crashed the whole app with "Cannot access
  'Fo' before initialization": ALWAYS load-test the app after touching App.jsx). (2) PRE-EXISTING (in v165 too): the panic flush on
  pagehide / hidden re-sent `pendingDataRef` (the last text typed this visit) even when already saved, overwriting NEWER notes that had
  arrived from another device — it now runs only while the 0.5 s save timer or the 3 s Drive push timer is still pending. Tests:
  `$SP/notesafe.cjs`, `notesafe2.cjs` (background pull forced to skip the card), `hide.cjs` (typed text still saved when hidden at once).
  KNOWN, NOT CHANGED: an already-open card does not take newer NOTES from another device live (only line items / templates / photos); the
  dirty-card retry still pushes this device's whole record (as the 60 s retry always did).
- DEC 8 (v167, BUILT NOT RELEASED) — "SAVE DIDN'T GO THROUGH" WITH NO ERROR NUMBER (owner, live v166: Fernando's card still stuck, banner "1 stop not on
  Google Drive yet — The save didn't go through", signed in). No HTTP status = it never got a Drive answer (iOS "Load failed" /
  "Failed to fetch": dropped connection or a save too big to send). Suspect: a MARKED-UP photo keeps `originalDataUrl` (full-size pre-markup
  picture, local-only by photoSync's own comment) and `_slimForDrive` sent it to Drive inside the card record (+ MBs). Now `_slimForDrive`
  never sends `originalDataUrl` (still sends a not-yet-uploaded photo's `dataUrl`); `saveJson` records the save size (`e.bodyKB`) and
  `syncProblem` shows "(<message>, <size>)" in the banner and the card pop-up. Tests: `$SP/slim.mjs` (unit), `failpush3.cjs` (aborted fetch).
- DEC 8 (v168, RELEASED Dec 10) — WHOLE-APP AUDIT (owner: "debug the whole app … especially performance"). Fixed:
  (1) the not-on-Drive list lived at `mts-field-dirty` (visit prefix!) — the daily photo sweep took it for a visit and wrote a slim record over
  it, WIPING the list of cards waiting to upload. Now `mts-dirty-fields` (moved once by `_readDirty`, bogus "dirty" IDB record deleted,
  "dirty" in NOT_FIELDS). (2) `loadField` on an IndexedDB READ error used to return the slim localStorage copy (notes only); writers merged
  into it and saved/pushed it (could empty photos / proposals on the phone and on Drive). Now: retry once on a fresh connection, then THROW
  (`err.readFailed`); mergeField / updateField abort on a failed read; the card's hydrate retries 3× then opens the save gate (writes stay
  refused while reads fail). (3) Closing a card re-saved `pendingDataRef` even when already saved (same bug as the Dec 8 pagehide one) —
  now only when the 1.2 s save timer or the 3 s push timer is pending. (4) videoQueue `_finalize`: card write with throwOnFail + 3 tries;
  on failure the queue record is KEPT (status error, link on it) instead of deleted. (5) Background pull marks a card downloaded
  (`mts-remote-seen`) only when its local write succeeded. PERFORMANCE: text save 0.5 s → 1.2 s (each save rewrites the whole record,
  photos included); fieldStore `mirror` keeps at most 4 records that still carry picture data (it held every card ever opened, for days);
  health banner set only when its text changes (sync + video progress events re-rendered the whole App); freeze log: tap/touch entries
  written ≤ once per 0.4 s, heartbeat save every 15 s (each write is the whole ~200 KB log); Pipeline's first full read of ~1,400 records
  waits for the camera and pauses every 20; pull-on-return at most every 30 s (`window.__mtsPullAlways` = test hook). Morning simulation
  before → after: card open 870 → 732–802 ms, card scroll 159 → 83–94 ms, long tasks 6.7 → 5.9 s. Test: `$SP/audit.cjs`.
  NOT DONE (told the owner): app-state.json (pipeline / dismissed) is still saved whole from this device's copy (a stale device can undo
  another's stage moves); localStorage-full drops small bookkeeping keys silently; a card is marked not-on-Drive only when its push is
  queued (3 s after the edit); photos keep full picture data 7 days after upload (records of 20–50 MB); Pipeline list not virtualized;
  one 770 KB JS bundle (no code splitting).
- DEC 10 (v168, RELEASED Dec 10) — CREW SITE-PLAN LINKS (owner: how much space, how long, make them last ≥ 18 months). A link = one small JSON
  in Netlify Blobs store `mts-plans` (pins, labels, parcel outline, Drive photo URLs — ~1–15 KB; the photos themselves are the card's
  photos already in the owner's Drive, nothing is copied). Lifetime = 2 years from creation (`LIFETIME_MS`; plans older than expiry
  get a start date on first open), then 410 + the plan is deleted. A link is a SNAPSHOT: later pins / photos / markup don't reach it.
  Fixed: (1) plan.mjs read with Blobs' default eventual consistency while the app copies the link the instant it's tapped → a link
  opened straight away could say "Site plan not found" — now `{consistency:"strong"}` + PlanView asks again twice (3 s apart) on 404.
  (2) Settings → Drive duplicate cleanup could delete a photo a crew link still shows (a marked-up photo re-uploads under the SAME file
  name; the card then points at the new file and the old one looked like a duplicate). New `GET /api/plan?refs=1` (signed-in) lists
  every photo id used by live links; DriveCleanup keeps them and refuses to scan if that list can't be read. Tests: `$SP/plant/t.mjs`
  (server, fake Blobs), `$SP/planview.cjs` (404-then-200, 410).
- Visit order per day: `mts-route-order` (ids) + `mts-route-order-at` (when set BY HAND). Only hand-set orders
  sync, inside app-state.json as `routeOrder`, newest per day wins; saveAppState merges with Drive's copy first.
- AI video summary: edge function `netlify/edge-functions/video-summary.js` (Drive → Gemini file upload → streamed
  NDJSON progress + result). An edge function, not a background function: the Netlify plan may not include
  background functions, and an unsupported one could break deploys. Results are saved on the card as
  `videoSummaries[driveFileId]`.

## Known open items
- **TO DO (owner): rotate the Gemini API key.** The old key shipped in early public builds. Make a new key in
  Google AI Studio, delete the old one, set `GEMINI_API_KEY` in Netlify, redeploy. Until then, watch its usage.
- No saved copy of the route: opening the app offline with an expired sign-in shows only the sign-in screen.
- Deleted photos can come back after a cross-device union merge (no deletion markers).
- Uploaded photos/videos are "anyone with the link" (needed for crew/client links and in-app Drive thumbnails).
  Making them private means routing every view through our server with stored Google credentials — a big change
  the owner hasn't asked for. Done instead: plan links expire after 2 years (plan.mjs, 410 → "expired" page);
  video-stream only serves video files owned by an approved account (else 404; allows on a Drive outage).
- In-app recordings from newer iOS may be WebM, which iPhones often cannot play; the recorder now asks for MP4
  first and the players fall back to Drive's own player.

## Dispatch (/dispatch) — a separate tool on the same site (owner asked for it, Nov 2026)
- **DEC 4 (v162) — THE BIG CHANGE. Read this first; much of the older text below describes tabs that are now gone.**
  - TOP BAR = only **Shop Board** and **Schedule**, on the RIGHT of the bar (`DispatchApp.jsx` TABS). Backlog / Performance /
    Health / Stumps / Comms / the old React Schedule, ClientSearch, JobSheet and the OSH/SH header switch are no longer shown
    (their files are still in `src/dispatch/` — dead code; the Stumps tab's server data `stumps/state` and `backlog/*` are kept).
    The Shop Board's own controls (Yard / People / Equipment, Live, Reset) are PORTALLED into `#hd-slot` in the Dispatch bar
    (`createPortal`, wrapped in `.mb.mb-slot` so the scoped CSS applies); no second bar. Phones: one sliding line, the current app
    tab, presence names, Live and Reset hidden. A dispatch-only user (no Shop Board) is sent to `/dispatch/schedule`.
  - **SCHEDULE = its own page** `/dispatch/schedule` → `dispatch-schedule.html` (netlify.toml redirect BEFORE `/dispatch/*`; third
    input in `vite.dispatch.config.js`). The site sends X-Frame-Options DENY, so no iframes. Code: `src/dispatch/schedule/planner.js`
    (vanilla JS, the owner's GTC Backlog workbook rebuilt: Find work · Purgatory · Wait List · Stumps · Planning; it began as the
    sandbox artifact and is the source of truth now), `geo.json` (13 county outlines + NY zip centroids, public data).
    Storage `mts-dispatch`: `planner/model` (the parsed reports — PUT on upload, max 5.5 MB, daily copy `planner/bak/model.<date>`)
    and `planner/edits` = {section:{key:value}} changed by ops `{s,k,v}` (POST `planner/edit`; strong read, re-checked twice like
    the Shop Board). The page diffs its edits against the last server copy and sends only changed keys; polls every 30 s (not while
    typing / a pop-up is open). One-time migration (`edits._migrated`): old `backlog/paused` → Purgatory, old `jobs/notes` →
    timing + history. Promise maths / client delay / 99 seasons / stump rules: see the comments at the top of planner.js.
  - SHOP BOARD LOOK = "Clean office" (white / navy #0F2340 / Inter): `C` in ShopBoard.jsx and theme.js is a light palette and a
    CLEAN OFFICE override block sits at the END of the board's CSS. Owner's rule: never change the crew/equipment LAYOUT, the
    equipment drawings or their colours, or people's colours; name plates keep Barlow Condensed (their width is canvas-measured).
  - DEC 6 (v163): ONE TAB BAR on both pages — no "Dispatch" title; **Shop Board | Schedule** at the FAR LEFT, then the page's own
    tabs, all drawn alike (light group #F3F5F8 / edge #C9D2DD, picked = navy #0F2340 fill, Inter 600 12.5 px): theme.js `.hd .tabs`
    + the Shop Board's `.mb-slot .tab`, copied as values into dispatch-schedule.html (`.top .apptabs` / `.top .segtabs`). The
    Schedule page is light-only now (`:root{color-scheme:light}`) and uses the same 12 px side gutter. WEEKENDS: the Shop Board
    opens on today, and the Schedule is a separate page, so coming back from it on a Sunday showed Sunday with weekends off —
    `workdayOf` now moves a Sat/Sun to the next Monday when weekends are off (on open, "Today", and when the switch goes off).
  - DEC 6: ZIP → ZONE LIST BUILT IN (`src/dispatch/schedule/zones.json`, { zip: [town, rep, zone] }, 192 zips the owner sent;
    zone "Give Extra Time" = outlying, rep "Jason/James - Check before Booking"). Order: uploaded Zones sheet < built-in list <
    Planning → Zones hand edits (`edits.zones`). Owner is moving to SingleOps exports only (Visit + Line item); the workbook is
    then needed only for the Capacity PEOPLE list (names / PTO — no in-app "add person" yet); capacity numbers, priority work and
    time off are already editable in Planning and saved on the server.
  - DEC 6: UPLOADS ARE INDEPENDENT. Visit (+ Line item) exports = the job list, as often as wanted; they keep capacity / priority /
    people / zones from the server's model. The workbook = planning only, less often: when the server's jobs came from SingleOps
    (`model.src === "csv"`) and no Visit export comes with it, a workbook upload replaces ONLY zones, cap, prio, share, lost (+ adds
    its Job Notes) and keeps the job list, stump lines and SingleOps notes (`model.planFrom` = which workbook, when). Any workbook
    upload clears the hand edits edits.cap / fix / off / share / prio (they'd hide the new numbers; `off`/`fix` are keyed by people
    ROW, which a new people list can shift) and says so. TIME OFF FROM SINGLEOPS: NOT BUILT — no sample yet (the Visit / Line item
    exports and the workbook have no time-off data); asked the owner for the SingleOps export that lists it.
  - DEC 16 (v169): SCHEDULE MAP REBUILT (owner: "fix my map — still running into issues"). The Find work map was a hand-drawn SVG (county
    outlines, no streets, every job at its ZIP CENTRE + a random nudge — jobs sat km off and a town's jobs piled together). Now Leaflet +
    Esri World Street Map tiles (no key) with each job at its REAL ADDRESS: POST /api/dispatch/geocode (Census, server cache "geo") in
    batches of 40 in the background, remembered per device (`gtc-geo-v1`; misses retried after 30 days); not found = drawn at the zip
    centre, faded + dashed ("n approx." in the legend). The map element is created ONCE (`ensureMap`) and moved into each re-render
    (`#mapSlot` → bindMap), so view/tiles survive the page's frequent re-draws; MV = null → fit to the listed jobs on the next draw
    (filters set it), hand pan/zoom is kept. Canvas markers (preferCanvas), hover tooltip = mapTip, click = openDot. Shop ★ geocoded
    from "400 Western Dr, Rochester, NY 14623". Test: `$SP/smap.cjs` (fake API + geocoder). NOTE: check-undef.mjs mis-reads a bare
    `import "x.css";` placed BEFORE another import (it reported ZIP_LIST undeclared) — keep side-effect imports after the named ones.
  - DEC 16 (v169): PERFORMANCE TAB REBUILT on the Schedule page (owner: "how we performed vs our backlog range"; the old React
    Performance.jsx is dead code since v162 and its data stopped growing). Schedule → Performance (`perfScreen` in planner.js, hash
    #perf). DATA: `mts-dispatch` `planner/history` = { visits: { ref: { name, town, activeAt, start, done, promised, rep, hrs, tags,
    seasonal, stumps, stage } }, at, by } — every row of each uploaded Visit export (open AND completed, `historyFromVisitCsv`), POSTed
    on upload and merged per visit on a strong read (newest upload wins; visits never seen again are kept). The first GET takes over
    the old Backlog tab's `backlog/current.history` (Nov 25 – Dec 4). RULE = the Schedule's own (calendar weeks from Converted to
    Active): a p–(p+2) promise = work STARTS in week p…p+2 (start = Start, else completion day); before week p = early, after = late
    (late by = weeks − (p+2)). Left out: no Backlog weeks, 99 / winter / 08 seasonal. Measured on their own: emergencies (done ≤ 5 days),
    priority (done ≤ 2 weeks), stump-only visits (started ≤ 4 weeks). Range chips 3 / 6 / 12 months / all (by START date,
    `gtc-perf-range`). Shows: tiles, a bar of where starts landed (early / in range / ≤1 / 1–2 / 2–4 / 4+ wk late), tables by month
    started / month sold / promise / rep, worst late starts, not-started-and-past-range. Needs the Visit export with ALL stages.
    Tests: `$SP/perf.cjs` (page + upload), `$SP/dt/t.mjs` (server route with fake Blobs).
  - DEC 16 (v170, RELEASED Dec 16): FIND WORK TAG FILTER = ALL TAGS (owner: "all the possible tags … in includes and excludes"). Before,
    only tags on the current upload's jobs showed (#N PERSON / 08 never). Now `tagBox` offers all 71 SingleOps job tags in both boxes
    (`src/dispatch/schedule/alltags.json` = [groupLabel, tags[]] generated from singleOpsCatalog.js — COPIED, not imported; regenerate
    if that list changes), Access / Required / Equipment always shown, the rest under "All other tags (n)" (open by default, open/closed
    remembered per box in FW.moreOpen), plus "Other" for tags on jobs that aren't on the list. Tags no listed job has are dimmed
    (.chip.zero) but pickable. Test: `$SP/tags.cjs`.
  - DEC 16 (v170, RELEASED Dec 16): SEASON BUTTONS show HOURS too (owner): each Find work season box = label, job count, then
    "<days> · <hours>" with the hours in light grey (`.sea em`, H() in the OSH/SH unit; sum of hoursOf for jobs carrying that season tag
    in the current list, only when n > 0). Test: `$SP/seas.cjs`.
  - DEC 16 (v170, RELEASED Dec 16): PRIORITY HOURS TAB (owner: "jobs with either priority tag and emergency … by month over the last
    year … monthly chart of hours … average job by lead source"). Schedule → Priority Hours (`urgentScreen`, hash #urgent). Reads the SAME
    planner/history as Performance: visits whose tags contain EMERGENCY (red) or PRIORITY (pink); 12 months ending this month, by month
    SOLD (activeAt) or DONE (switch `gtc-urg-by`); stacked SVG bars + month table; tiles (total hours, jobs, average job, per month).
    Hours = the visit's Estimated Hours (treated as OSH, shown in the OSH/SH unit). LEAD SOURCE: historyFromVisitCsv now also stores
    `price` (Total Price) and `src` (first of: Lead Source / Source / Referral Source / Job Source / Client Source / Marketing Source) —
    column name NOT confirmed against a real SingleOps export (no sample had one); visits without it show "Not in the export" + a
    note to add the column. Table: jobs, emergencies, avg hours, avg price, total hours per source; fold-away list of the jobs.
    Test: `$SP/urg.cjs`.
    LEAD SOURCE COMES FROM THE JOB EXPORT (owner, Dec 16). `jobSourcesCsv` recognises a CSV with a job-number header (Job # / Ref # …),
    a header containing "source" and NO Remaining/Estimated Hours / Item Name → { job#: source } POSTed as `jobSrc` to planner/history
    (merged server-side, stored beside `visits`); `srcOf(ref, h)` = the visit's own src, else jobSrc[ref before "-"]. A Job-export-only
    upload changes nothing else (no model save). Test: `$SP/urg2.cjs`, `$SP/dt/t2.mjs`.
  - 💬 COMMS is a button beside ✎ MAKE NOTE (desktop + phone) → `Comms` in a Sheet. WEEKENDS switch moved to the bottom bar
    (`.ybar`). DAY SHEET button REMOVED. The yard no longer reads `sched.<day>` (old Schedule) — `crewJobs` is empty, so MAKE NOTE
    = people + equipment only (owner's choice) and crews show no job warnings.
- Must never change the field app. Built SEPARATELY: `vite.dispatch.config.js` (second `vite build` in `npm run build`)
  writes `dist/dispatch.html` + `dist/dispatch-assets/`, sharing no code files with the field app. Code lives in
  `src/dispatch/`; do not import field-app modules from there (copy what's needed) or the field bundle changes.
- Server: `netlify/functions/dispatch.mjs` (`/api/dispatch/*`), Blobs stores `mts-dispatch` (sessions `sess/…`,
  sign-in links `link/…`, `backlog/current`, geocode cache `geo`) and `mts-admin` (`users`).
- Sign-in: one-time sign-in links the owner makes on Admin (any email, Google or not; 14-day expiry; session cookie
  `mts_dsess`, 400 days), or the field app's Google session cookie `mts_sess` on the same browser. The owner refused to
  ask corporate for Microsoft-account permission, so no Microsoft sign-in.
- Permissions (`appPermissions` in `netlify/lib/accounts.mjs`): field / dispatch / shop / admin per email, set on the
  Admin tab. The owner's two accounts (personal + main business account, `OWNER_HASHES`) always have everything. An email in the list is decided by the list (a
  "removed" entry blocks even a built-in account); otherwise the field app falls back to the built-in list + env var.
  Node functions pass `getStore`. Edge functions can't read Blobs: video-summary falls back to `GET /api/dispatch/allowed-field`
  (Bearer token → field permission); video-stream still uses the built-in list only.
- IMPORT (owner, Nov 24): Backlog → "Update from SingleOps" takes several files at once (`importBacklogFiles`):
  the SingleOps **Visit export** CSV (the job list: same refs as the workbook e.g. 27722-2, Remaining Hours, Backlog,
  Converted to Active → weeks/promise/due range worked out here, Start/Stop/Assignees → scheduled, On Hold, tags) +
  the **Line item export** CSV (Labor lines = crew hours: Pruning / Removal / Stump Grind Labor; Stump Debris Removal is a
  count, Soil and Seed Installation is sq ft — no hours; Internal + Crew Notes → job notes). Zones (zip table), forecast
  and anything a CSV lacks are kept from the last upload. The Job export is refused (different refs, rolled-up hours).
  The owner's line-item report was filtered to Unscheduled visits; told to run it unfiltered.
- Backlog: the GTC Backlog .xlsm is parsed in the browser (`parseWorkbook.js`, SheetJS `xlsx`, columns found by header
  text; forecast/priority tabs are a rolling 12 months — months before the sheet date mean next year). Stored on the
  server; nothing is written back to Excel. Later the same parser can take the live SharePoint file.
- Map pins: US Census batch geocoder (server, free), then Google's browser geocoder for misses; cached by address.
- Shop Board (Dispatch tab, `src/dispatch/shop/ShopBoard.jsx` = the owner's ShopBoard.jsx, ported): storage is
  `/api/dispatch/shop/*` (Blobs store `mts-shop`: core, day.<iso>, week.<sunday iso>, presence). Clients send PATCHES
  (only what changed); the server merges per item (`at` stamps from the server clock via `shopApi.stampNow`), and
  because Blobs has no conditional write it re-checks a moment later and re-applies a patch a simultaneous save wiped
  (`landed()`, per-key times in day.keyAt — never over a newer edit). The board polls core, week AND the current day.
  Kept rule: a unit's spec comes from SEED_ASSETS in code and is re-applied on every read (reSpec). Fixes vs original:
  bins pull people/units off crews directly (`pullOut`; the proximity `materialize` emptied crews), Undo reverts only
  the items its own action touched (`undoRef.own`), copy-to-week asks before replacing planned days, Reset is admin
  only, identity = sign-in. Its CSS is scoped under `.mb` by `scopeCss`. check-undef can't see `const A = 1, B = 2`:
  declare SCREAMING_CASE constants one per line.
  Drag & drop (rebuilt Nov 2026 after "jumpy" reports): drags start only after real movement (clicks stay clicks; the
  click after a drag is swallowed), the ghost moves via its own element (no re-render per mouse move), items carry
  `from` and dropping back there is a no-op, Escape cancels, the canvas auto-scrolls. Open asphalt accepts only crew
  re-ordering; new crews come from the "＋ New crew" tile. Absolutely-positioned drop targets (crew boxes, new-crew tile)
  must BE the Zone element (className/style on the Zone) — a wrapper div has zero size and never receives drops (that
  bug made drops on crews create new crews in the original). Crew boxes pack to the visible width (ResizeObserver).
  Polls don't merge day changes while dragging or for 2 s after. In-crew load cards have no caption (they overlapped).
  Bins: Crew room / Off Duty (left), At the yard (big) / Broken (right). (No "In for repair" since Nov 23.)
  Owner, Nov 23: trailers and sales cars are OFF the board (`offBoard` in reSpec drops them); lifts / Avants / spray
  rigs hook straight to a truck (`direct`: carried → towed, tt = rides[0]); the grinder can go behind any truck.
  Dropping something without a truck on a crew hooks it to the crew's best free truck (pickTow). Grabbing the
  lower part of a load card (`grabbed`) drags only what is towed = unhook. Linked combos ("rigs") no longer drag
  anything along (they pulled units in from other crews). New units from the Fleetio export: a39 AVANT 755i (the big
  Avant, tag 03 AVANT_BIG), a40 F750 WOOD '27.
  BROKEN IS DATED: asset.broken = [{from, to|null}] (`brokenOn`, `brokenAfter`, `assetsOn(assets, iso)`); breaking or
  un-breaking on a future day never changes earlier days. Old status "tagged"/"shop" = broken on every day until
  first edited. Everything shown for a day uses `dayCore` (assets resolved for that day); Schedule's crewsForDay too.
  The Shop Board and Schedule share the day being planned while the page is open (`src/dispatch/sharedDay.js`).
  CREW COLUMNS (owner, Nov 24): `crew.cols = [[ids]]` beside `crew.iron` (= cols.flat()); `colsOf()` reads them (crews
  saved earlier fall back to `legacyCols`: a truck takes the next towed unit). Every column is a drop slot
  (`slot:<crew>:<k>`) plus one empty slot (`newcol:<crew>`); drop ON a column hooks only if `hookOnto` allows (towed unit
  behind a free truck / truck in front of a lone unit), anywhere else = its own column. NEVER auto-hook (a chipper once
  took a crew's Avant). Empty columns vanish. The drag ghost shows the held load in grey (`.ghost-shape`).
  Name plates are as wide as the name (canvas-measured, `plateW`) and flow; foremen (`person.foreman`) first, bold,
  outlined, ★. People: colour picker (PERSON_COLORS, #008299 first — the colour sent for Alexander), Off duty only
  (older sick/training marks still count as off), `person.home` yard|office — Office bin under Off Duty (Liz D p09 and
  Mike T p13 default to the office, OFFICE_DEFAULT). Yard bin groups loads in rough rows by kind (EQUIP_GROUPS).
  HORIZONTAL YARD (owner, Nov 24): each crew is a full-width band (people left, equipment flowing right; layoutBox takes
  the visible width). Loads are drawn by `HLoad` (hLayout/hDims): truck at the right facing right, towed units to its
  left; top views are turned on their side (names read left→right), units in `SIDE` (the Avant) use a side view.
  Standard drawings: every 83 ft CMC = `spider`, the 100HD = `spider100`, all F650/F750 chip trucks = `chipbody`,
  Bridgette (F550) = `chipbody550`, all wood trucks = `rolloff`. `grabbed` = the part LEFT of the hitch is towed.
  Nov 24 later: EVERY unit is a SIDE view now (`SIDE` keyed by `top`, facing right, shared ground line) with its name in
  a light tag BELOW it (HLoad); the Avant is green (FAMILY.AVANT). Crew people ride in the crew's TITLE BAR (layoutBox
  `headH`, plates after the name/✎/op), equipment starts at the left edge. NOTE: a too-wide string slice once deleted
  ~1,300 lines of this file (rebuilt from HEAD) — when replacing a range, check the end marker is the nearest one.
  People tab (owner, Nov 24 later): narrow 210 px list; a plain click picks ONE person, Ctrl/⌘ adds/removes, Shift picks a
  range, "select all"; each row has ✎ Edit (pop-up with name, works-in, colour, foreman, yard/office, remove). COPY /
  PASTE a day: "⧉ Copy this day" (localStorage `mts-shop-clip`) → any other day → "⎘ Paste <day> here" (asks before
  replacing a saved day). At the yard / Broken bins draw loads at full size (right column 400 px).
  Nov 25: People rows place name / ops / ✎ explicitly in the grid (long ops lists hid the name — Max, Mike T); foreman is
  a check box; Shift-tap on the month calendar marks every day between (`markRange`); crew room capped at 34vh so Office
  and Off Duty show; "Compared with <previous work day>" fold-away panel above the crews (`YesterdayPanel`, + / − people
  and equipment per crew; `mts-yard-yesterday`).
  Formerly: tap names to pick several (`picked` Set), tap/drag days to mark all;
  "🎉 Holiday (everyone)" marks every person off that day (code `hol`, tap again to undo). `setMany` = one week patch.
  YARD LOOK: the owner picked A (light tag, sans-serif, units at 86%, 28 px between setups); the A/B/C switch was
  removed (`yardLook` is fixed to "A"; B/C stay in `YARD_LOOKS` for reference). Hooked units TOUCH the truck (no gap); lifts / Avants / spray rig behind a
  truck sit on a drawn trailer (`TRAILERED`) whose tongue meets it. Name tags never wider than their own unit.
  Room and yard are decided by crew MEMBERSHIP (`crewHas`), not screen positions (that left dropped people/trucks in
  both places). ✎ Edit on each crew opens CrewSheet: rename, operation, add/remove people and equipment via pickers
  (reuses yardMove). People tab (`PeopleView`): month calendar; pick a person + reason (vac/sick/train/light/on), tap or
  drag across days → writes the same week.<sunday> cells the yard reads. Off-duty people are hidden from crew boxes
  (data kept, they return when back on duty), sit locked in Off Duty (not draggable; their sheet has "Back on duty
  today"). Person `ops` (GTC/PHC/LC/SHOP/SALES; none = anywhere) → amber plate + "to check" line when on another op's crew.
  Bins are built by `yardGroups(day, assets)` = units on NO crew right now, grouped by day.stacks only when the whole
  stored group is free (the crews' own hitching comes from iron order — deriveHitch — and day.stacks used to drift
  from it, so loads dragged to the yard vanished). Every stack drag carries `members` (exactly what was grabbed) and
  yardMove uses them; loads sent to a bin are re-recorded as one group (`regroup`). Equipment tab = the owner's parked
  FleetView (condition columns) + "+ Add equipment" (AddAssetSheet copies drawing/towing keys from a SEED unit of the
  same kind) + name / drawing label / plate edits stored as `asset.custom` (LABEL_KEYS win in reSpec; drawing/towing
  keys never do).
- YARD EDITS (owner, Dec 1–2, v153): DAY BAR = 3-part grid (left: week picker + Today · CENTRE: ◀ WEEK, big day buttons
  (weekday over a large date; picked = light fill; today = green underline; dot = saved), WEEK ▶ · right: Weekends, ✎ MAKE NOTE,
  Undo). ◀/▶ move ±7 days on the SAME weekday (`step`; before, they jumped to Sunday = the week start, which is why Sunday
  kept showing with weekends off); with weekends off they never land on Sat/Sun. CREW TITLE: name (bigger) + people, then at the
  FAR RIGHT warnings · counts · operation · ✎ Edit (`.cbox-right`; layoutBox HP no longer reserves room for them, pRight = w−250).
  STANDARD LINE-UP — DISPLAY ONLY: layoutBox sorts a crew's columns by `lineupRank` (aerial 0, chip/chipper 1, other 2, wood 3,
  stable); saved `crew.cols` are never reordered and each drop slot keeps the REAL column index (`l.ci` → `slot:<crew>:<ci>`);
  tested: a lift dropped into Crew 4 shows first, saved cols keep it last, slots map 1,0. RIGHT COLUMN: BROKEN on top (as tall
  as its contents, max 42%), At the yard below (min 220 px, scrolls). Bin titles 14 px bold on a header strip with a count badge
  (left bins 13 px, nowrap). Zones carry `data-zone` (tests). Avant '18 / Morbark 15R look grey because their condition is
  PARKED (Equipment tab) — not a bug.
  PHONES (≤700 px, `useIsPhone`, v155): the Yard renders `PhoneYard` instead of the canvas — crew CARDS (name, op, counts,
  big ✎ Edit → CrewSheet, people plates, equipment LoadCards at 0.62 in a sideways row; tap = open), "＋ New crew", then
  fold-away BROKEN (open when any) / AT THE YARD / CREW ROOM / OFFICE / OFF DUTY. No drag-and-drop on phones (edit via the
  crew sheet). Day bar on phones: one row of equal day buttons between ◀ / ▶. The PEOPLE tab on a phone = `PhoneTimeOff`
  (who, first day, last day, Off duty / Back on duty, Save → setMany over the range; "Coming up" list from the loaded
  month; "Show the full calendar instead" → the normal page).
  MAKE NOTE (`makeMorningNote` + `NoteSheet`): "NO <who's off>" then each GTC crew (yard order): first names (foremen first)
  "(equipment)" + that day's Schedule jobs by last name (one → " Larosa", several → " : A, B"); crews joined by " ----------- ",
  crews whose only listed equipment is a grinder go last as "Names - Stump Grinding" after "  ...... ". Equipment by KIND
  (`noteName`): Bridgette by name, 100HD = "Tall Lift", other spiders = "Lift", bucket = "Bucket Truck", Chip Truck, Chipper,
  Wood Truck, Avant, Stump Grinder; pickups / lift trucks (F250, F350, Darth), PHC rigs, lawn trucks and trailers left
  out (owner, Dec 2); ORDER = the yard line-up (aerial → chip → other → wood), truck first within each setup.
  PHC / Lawn / Shop / Sales crews are left out. Editable in the pop-up, ⧉ Copy. Job names come from `crewJobs.names`.
- Equipment tab (owner, Nov 23): columns are KINDS of machine (`EQUIP_GROUPS`: Aerial lifts (incl. the bucket truck),
  Pickups, Trucks (not pickups), Material handlers, Chippers, Stump grinders, Sprayers & UTVs, Other), not conditions.
  Condition = the compact card's outline + a short badge; Broken (status `tagged`, red) sinks to the bottom. The Type filter and column switcher are gone;
  conditions are a filter row. Status keys are unchanged (only labels), so stored data is untouched.
- TITLE BARS (owner picked look B, Nov 25): compact Dispatch bar (`.hd.compact`, no subtitle/stripes) + slim second bars
  (`.hd.slim`: the Shop Board's tabs/Live/Day sheet; Schedule's CREW · BACKLOG · PERFORMANCE). Phones (≤640 px): every bar is
  one line that slides sideways.
- TABS (owner, Dec 1 — the rebuild plan): Shop Board · Schedule · Backlog · Performance · Health · Stumps · Comms (Quick pick REMOVED v149 — Find work on phones replaces it; a stored "quick" tab opens Schedule). (The
  Schedule's CREW / BACKLOG / PERFORMANCE sub-tabs are gone; ScheduleArea removed.) PLAN AGREED Dec 1: SingleOps stays the
  calendar (no API; owner uploads exports); the app = people/equipment/crews (Shop Board) + finding the right jobs for each
  crew (tags first) + planning ahead on the week board, which the owner then types into SingleOps; uploads drop done jobs.
  Phase 1 (done): job card, client search, notes. Phase 2 (done, v145): "Find work" (see FIND WORK). Phase 3 (done, v146): editable TAG RULES, HEALTH tab, import CHANGES.
- FIND WORK (owner, Dec 1 — phase 2; `src/dispatch/FindWork.jsx`): Schedule's third mode [🔎 Find work | Week | Day], now the
  DEFAULT (`mts-sched-mode2` = "find"). Pick a crew (staffed crews of the day, `mts-find-crew`) and a day (the crew's own Mon–Fri
  strip with its load). Left = every Schedule candidate that passes the SAME JobFilter (tags first) and `checkJob` for that crew
  (+ job-card date limits; "was due by" still fits — it's urgent). Order (`urgencyOf`): Emergency → Priority → past promise /
  past "done by" (most late) → promise window end / season end / "done by" within 14 days → on time oldest → flex 99 → waiting
  for season → Purgatory / scheduled. Once the crew has a stop that day ("anchor") it FILLS THE DAY: Emergency/Priority, then
  jobs that fit the hours left, then ≤3 mi / ≤8 mi / further from its stops, then urgency (sort menu: Fill / Most urgent /
  Nearest / Oldest). Each row has a why line + "+ Add" (= addToDay, undoable, lands on the week board). Right = crew card (people,
  load, crewTags, the day's jobs with ✕), "Almost fits — one thing missing" chips grouped by the missing machine / crew size /
  date limit (`holdUp`; 2+ problems are only counted), map (stops + top 40), "⧉ Copy <crew> for SingleOps" / "Copy the whole
  day" (`singleOpsText`: day, crew (foreman) — people, "n. #ref Name · address · hours (day k of n)").
- FIND WORK ON PHONES (owner, Dec 1: "same-day fill-ins", picked MAP FIRST; v149; `src/dispatch/FindWorkPhone.jsx`): Schedule in
  find mode at ≤700 px wide renders this fixed full-screen view under the Dispatch bar instead of the bench (Schedule's toolbar is
  covered; "Week ▸" switches mode). Top panel (foldable): crew chips (hours left), day chips (Today, Tomorrow, next work days —
  `nextDays` in Schedule), Near crew / Near me (one GPS reading, never sent), Tags & filters (JobFilter), ↶ Undo. Map = top 40
  fits + the crew's numbered stops + shop ★ + you. Bottom sheet tabs: "N fit" (Emergency/Priority first, then fits the hours
  left, then NEAREST — to its stops that day, else the shop, or to you; "+ Add" = Schedule's addToDay, undoable) · "Day (n)"
  (its jobs, ✕, Copy for SingleOps) · "Almost n" (holdUp groups). The ☰ button moves up the right side while it shows
  (body class `fw-phone-on` + `[data-appmenu]`). Jobs WAITING FOR THEIR SEASON are never offered (holdUp → "Waiting for its
  season" group) on phone or computer. Untested on a real iPhone at ship time.
- TAG RULES, EDITABLE (phase 3, v146): Schedule → "Tag → equipment" opens `TagRulesSheet.jsx`: every ruled tag (built-in NEEDS +
  CREW_AERIAL + the owner's) with its backlog count and "Change…": Built-in rule / No machine needed (any crew; an 02 aerial tag
  then counts as a way up like CLIMBING) / Any one of these units (picked from the fleet, own name). Equipment tags (02/03) on
  jobs with no rule are listed to add one. Stored `mts-dispatch` `rules/tags` { TAG: {mode:"none"} | {mode:"units", units, names,
  label, at, by} } via `/api/dispatch/tagrules` (one tag per POST, strong read). Client: `tagRules.js` (loadTagRules on sign-in in
  DispatchApp, `useTagRules()` version → memo deps in useBacklog, Schedule checks/candidates, FindWork) → `setTagRules` in
  crewCheck, whose checkJob / crewTags / equipmentNeeds / equipmentOrder() read the EFFECTIVE list (`needs()`, `freeAerial()`).
- HEALTH tab (phase 3, v146; `Health.jsx`): stat cards (open, past promise + % of promised, due ≤2 wk, urgent, Purgatory, season,
  median/oldest wait); TREND table = one row per upload day from `mts-dispatch` `backlog/trend` (`/api/dispatch/trend`; the page
  saves the row for data.asOf once per upload, worked out AS OF the upload day with `enrich(…, asOf)`; kept 730 days); "Where the
  late jobs are stuck" grouped by need / crew size / zone / town / rep (tap → jobs → job card, each saying which crews fit); "Late
  jobs no crew can do" vs the Shop Board crews for the next work day (grouped by what's missing); waiting-time buckets; "Since
  the last upload" = `data.changes` from the import (added / gone (+completed) / tag +/− / hours ±0.5) — the upload summary
  mentions it.
- PERFORMANCE (`Performance.jsx`): promise (Backlog weeks) vs start, in Mon–Fri work weeks from Converted to Active; on time =
  started within promise → promise + 2; 99, seasonal (08 tags) and NO Backlog entry (blank, 0 or under 1) left out; stump visits optional. Data = `backlog.history`
  { ref: { name, town, activeAt, start, done, promised, rep, hrs, stumps, seasonal } } built by `visitHistory` from EVERY row
  of a Visit export and merged across uploads (newest wins). Needs the Visit export with ALL stages (Active + Completed);
  the import now skips completed / invoiced / paid / lead / proposal rows for the backlog itself.
- STUMPS tab (`Stumps.jsx`, owner confirmed the stages Nov 25): Waiting on tree work → Needs stake-out → Ready to grind →
  Ready for cleanup → Ready for soil & seed → Done. Stump visit = tag 07 STUMP… or stump line items (`stumpVisit` in enrich);
  `stumpOnly` (tree hrs ≤ 0.25, or a later "-N" visit with no tree-equipment tags) are LEFT OUT of Backlog / Schedule /
  Quick pick (useBacklog `jobs`; `allJobs` has them). Waiting = tree work left on this visit or another visit of the same job.
  Stake-out: date called + CLEARANCE from / until (week calendar `ClearanceWeek`); on the clear-from day it shows as Ready to
  grind; grind cards show "clear to dig until" (late = red). Stored: `mts-dispatch` `stumps/state` { ref: { stage, called,
  clearFrom, clearTo, doneOn, note, snap, at, by } } via `/api/dispatch/stumps` (one job per POST, strong read). Visits that
  leave the export are kept in `backlog.goneStumps` (import) and move on by themselves (cleanup / seed / done by what was sold).
  "📄 Cleanup + soil & seed report" = printable page (new tab) or text, for the outsourced contractor; phones optional.
- YARD — copy from the previous work day (owner, Nov 25): the "Compared with …" panel has "Copy all of <day>'s crews" and a
  ⤵ Copy per crew (people + equipment; they come off other crews first). The ⧉ Copy this day / ⎘ Paste buttons are GONE.
  Anything copied that is BROKEN that day → pop-up (`brokenAlert`) and a big red strike (`BrokenStrike`) over it on the crew
  until tapped (tap = off the crew → Broken bin). Any broken unit on a crew shows the strike. Schedule/crewCheck never count
  broken units (`isDown`).
- PERFORMANCE kinds (owner, Nov 25; `kindOf` in Performance.jsx, from `history.tags`): only "main" visits count toward the
  backlog promise. Kept separate: EMERGENCY (sold → done within 1–5 days), PRIORITY (within 2 work weeks), stump-only jobs
  with no main visit (`stumpJob`, 2–4 week backlog), follow-up grinding (`followGrind`: work days from the main visit's
  completion to the grinding visit's completion — no promise), cleanup / soil & seed after grinding (SingleOps cleanup
  visits + the Stumps tab's stage log `stumps/state[ref].log[stage] = day reached`). Histories uploaded before Nov 25 lack
  tags until the next upload.
- SINGLEOPS SCHEDULE → CREWS was built (v132) and SWITCHED OFF by the owner the same day ("need to think through how the
  import interacts"; he disliked multi-day spreading on the calendar). The import is back to: backlog only; visits whose
  Current Stage is Completed OR Approved (or that have a Completion Date) are done and leave the backlog. `SoLeftovers` on
  the Schedule offers once to take off entries still `by: SO_BY` ("SingleOps import", `soConst.js`) — keep or remove.
  Don't rebuild the sync without the owner.
- Schedule job list (Nov 25): EMERGENCY / PRIORITY always listed (top), even when scheduled in SingleOps / in Purgatory /
  "Hiding scheduled", until placed here; a job dropped on a crew leaves the list at once (`pending`). Tags (TagFilter):
  INCLUDE and EXCLUDE rows, each with ANY / ALL (`any`, `excAll`); tags filter, the sort only orders.
- WEEK BOARD (owner, Nov 30; `src/dispatch/WeekBoard.jsx`) — the Schedule's "Week" mode (`mts-sched-mode2`; since v145 the default
  is "find"; "Day" for one day with map / route order / call list). Crews (staffed that week, yard order) down the side,
  Mon–Fri (Sun–Sat with weekends on) across, like ServiceTitan's weekly dispatch board: a multi-day job is ONE bar across its
  consecutive days (lanes packed per crew); drag its striped right edge = change its number of days (`setLength`, undoable;
  ±1 day / changeDays go through it too); drag a bar = move the whole job (moveTo); drag from the job list, or tap a job then
  tap a crew's day (`placing` / `onPlace`); per crew-day load bar (vs dayOsh of that day's people); red outline = checkJob
  problems; day header (jobs, hours of capacity) opens that day; picked bar → sticky action strip (−1/+1 day, Open day,
  SingleOps, Take off). "◂ Hide jobs" folds the job list away (`trayOpen`). No map in week mode. The old WeekGrid is unused.
- JOB FILTER (owner, Nov 30: "make the tag and filtering EXCELLENT"; `src/dispatch/JobFilter.jsx`) — since v147 used by the
  Schedule list, Find work, the BACKLOG tab (`mts-backlog-filter`, `statuses={STATUS_ORDER}` so Purgatory/scheduled/on hold can be
  picked; replaced its search + status chips + FACETS) and QUICK PICK ("Tags & filters", `mts-qp-filter`; TagFilter.jsx is now
  unused). Search also matches the job's notes. SAVED VIEWS ARE SHARED (v147, `sharedViews.js`): `mts-dispatch` `views/shared`
  [{id, name, f, sort, by, at}] via `/api/dispatch/views` (strong read; replace/remove ask first, "for everyone"); views saved on a
  device before are moved up once (`mts-sched-views` → server, `mts-sched-views-moved`). A view's sort is applied only where that
  sort exists. Original notes: search = every word must match (name, job #, street, town, zone,
  tags, rep, Purgatory reason); quick views (Urgent, Past promise, Waiting 90+ days, Small ≤ ½ day, Big 3+ days) + SAVED
  VIEWS (per device, `mts-sched-views`, ☆ Save view); Filters panel with counts counted against the other filters, zero
  options hidden: Promise, Waiting, Size (presets + min/max in OSH/SH), Town (`townOf`), Zone, Tags (include/exclude,
  ANY/ALL); active filters as × chips + Clear all + "X of Y jobs"; filter kept per device (`mts-sched-filter`).
  Schedule: `candidates` (placed/scheduled/Purgatory/season/fit rules) → `passFilter` → sort (oldest, past promise,
  biggest, smallest, town, zone, nearest to a crew); Emergency/Priority always first. Job rows lead with the age ("329d").
- JOB CARD (owner, Dec 1; `src/dispatch/JobSheet.jsx`, opened from anywhere with `openJobCard(ref)` in `jobNotes.js`;
  DispatchApp hosts it): SingleOps facts (address → Maps, phones → tel:, email, rep, price, tags, hours, promise / LandLine,
  SingleOps calendar date soStart–soStop + assignee, Purgatory) + app-kept fields: WHEN IT CAN BE DONE (not before / done by /
  only on weekdays), HOW TO LET THE CLIENT KNOW, NOTES (running list, who + when, removable) — server `mts-dispatch`
  `jobs/notes` via `/api/dispatch/jobnotes` (strong read; uploads never touch it); `useJobNotes()` shared + 30 s refresh.
  SingleOps Internal Notes and Crew Notes are fold-away sections (import keeps them apart: `soInternal` / `soCrew` from the
  line-item export, carried over on visit-only uploads; older uploads fall back to the combined `notes`). Date limits are
  scheduling problems: `withDates` in Schedule adds `dates` (dateIssues) to checks → red outline / "won't fit" / "📅 not
  before Dec 10" on the bar; job rows show 📅 / 🔔 notify / 📝 n badges and an ⓘ card button. Open it from the Schedule
  list (ⓘ), week-board action strip ("Job card"), Backlog cards and "Someone calling?".
- CLIENT SEARCH (`src/dispatch/ClientSearch.jsx`) in the Dispatch bar on every tab (dispatch/admin users; Ctrl+K): name,
  phone in any format (digits), street, town, job # → job card. Loads the backlog only once typing starts.
- TAGS ARE THE BASIS OF SCHEDULING (owner, Dec 1: "that filtering process for tags is critical … MUST be perfect").
  One spelling per tag: `normTag` / `normTags` in backlogModel (trim, single spaces, CAPITALS, deduped) applied in `enrich`
  — SingleOps mixes case ("07 Extra Notice", "07 SCHEDULE (Date)"), which split filters and made the TagStrip ☎ miss 23
  jobs. crewCheck already compared in capitals. Filters loaded from storage / saved views go through `cleanFilter`.
  Include matching `incMode`: "group" (DEFAULT — OR within a tag's kind, `tagGroup` = "#", "02", "03" … "other"; AND across
  kinds: (LIFT or BUCKET) and AVANT), "all", "any"; exclude stays any/all (`excAll`). Quick view "⚠ Missing tags"
  (`missingTags`: no #N PERSON tag or no 02 aerial tag — 22 jobs in the Nov export) to find jobs to fix in SingleOps.
  Tested against the export: every mode equals a hand count.
- SINGLEOPS CHECK (owner, Nov 30; `src/dispatch/SoCheck.jsx`, button in the Schedule toolbar; OFF SWITCH: `ENABLED` at the
  top of that file). A double check, not a planner: the app owns the future plan; crews/foremen are ignored. Compares the
  plan (last 2 weeks + next 4, `loadPlan`) with the last Visit-export upload (`data.asOf` = the upload day; `history.done`,
  active `allJobs` with soStart/soStop): A done in SingleOps but still planned on/after the upload day → "Take those days
  off" (removeFrom from that day); B planned days all over (last day before the upload, within 2 weeks) and not done →
  "Carry to <next work day>" (moveTo, same crew) / "Back to the job list"; C planned but SingleOps has no overlapping date
  → "Copy list" to enter/fix in SingleOps (owner copies the plan into SingleOps by hand); D scheduled in SingleOps (not
  stump crews), not on the plan → info. "Fine as is" hides an item per device (`mts-socheck-dismissed`, keyed so it
  returns if the item changes). All changes go through the Schedule's undoable actions (removeFrom/moveTo take an
  optional entry for days outside the loaded week). No API: the owner uploads the export when he wants a check.
- SCHEDULE → CREW LAYOUT = WORKBENCH (owner, Nov 25; replaced crews-across-the-top, which pushed the job list off screen
  and made dragging impossible): `.sched-bench` fills the screen (height calc(100vh − 150px)); LEFT = jobs (search / tags /
  sort on top; check-back + urgent banners and the list scroll; footer = count, Scheduled / Purgatory check boxes
  (`mts-sched-show-sched`, `mts-sched-show-purg`) beside the compact SeasonBar, "Key" fold-away; padded left for the ☰).
  RIGHT = crew DROP CHIPS (always visible; drop a job, or tap one after picking a job), then map (Map: on/off,
  `mts-sched-map`, 300 px), then the crew boxes in a grid — or the WeekGrid when Week view is on — then the Office call
  list. Under 1000 px wide the two columns stack. Purgatory jobs whose check-back date has come are back in the list
  ("⏰ BACK FROM PURGATORY") while the ⏰ banner stays until handled.
- CREWS WITH NOBODY ON THEM (owner, Nov 25): stay on the Shop Board with their equipment, but crewsForDay (allOps=false:
  Schedule, Week view, Quick pick) lists only crews with someone WORKING that day (`staffed`; returns `unstaffed` too).
  Jobs left on such a crew → amber card on the Schedule day (✕ to take each off) and "⚠ n on a crew with no people" in the
  week header. Crew chips show "✓ fits" or "⚠ n won't fit" (hover = what's missing) from checkJob.
- WENT LONG / FINISHED SHORT: pick a job on a crew (day or week view) → "+1 day" adds the crew's next work day (same share
  as its last day, total grows) / "−1 day" drops its last day (`changeDays`). Owner kept the automatic multi-day split.
- CALL REMINDERS (owner, Nov 25): only 09 MUST BE HOME / NEIGHBOR PERMISSION / OBSTACLE / APPT. SCHEDULED / PET WASTE /
  SHORT and 07 EXTRA NOTICE / SCHEDULE (DATE) / SCHEDULE (DAY) (`CALLS` in crewCheck; TagStrip ☎ uses the same list).
  Shown as "📞 Confirm with client: …" (no counts).
- SCHEDULE UNDO + ✕ (owner, Nov 25, after ✕ on day 2 wiped day 1 too): ✕ / take off = OFF FROM THAT DAY ON — earlier
  days of a multi-day job stay (parts/total re-counted); on the first day it comes off completely (`removeFrom`). Every
  Schedule action (add, take off, move, ±1 day, reorder, Best order) is wrapped in `undoable`: saveDay records each
  entry's value from BEFORE the action (`undoGroup`), "↶ Undo · <what>" in the day toolbar (or Ctrl/⌘+Z) writes them
  back, newest first (25 kept, this page session only).
- SLACK CHECKLIST (owner, Nov 25): "☑ Copy for Slack" in the Office call list header (shown whenever the day has jobs)
  copies Markdown for a Slack canvas: a bold day title, then one "- [ ] FOREMAN: client · phone(s) · [#job](SingleOps
  link) · Confirm: … · morning / afternoon / all day (· day n of m)" line per job, crews in yard order, jobs in route order.
  Morning/afternoon = whether the hours before it on that crew are under half the crew's day (`slackChecklist`).
- WEEKENDS: one per-device switch for the Shop Board AND the Schedule (`src/dispatch/weekends.js`, `mts-sched-weekends`);
  off = Sat/Sun leave both day strips. Shop star: 400 Western Dr, Rochester NY 14623 (`inArea` check — the first look-up
  of "400 Western Blvd" landed in New York City; a stored point outside the Rochester area is ignored and looked up again).
- Equipment tab (Nov 25): no operation / yard / condition filters and no tallies; search only; "+ Add equipment" under the
  columns. Yard right column: At the yard is only as tall as its contents; Broken always on screen (min 190 px).
- EQUIPMENT "ALSO COUNTS AS" (owner, Nov 30): a unit can count as another kind — `asset.kinds` (Wood truck / Chip truck /
  Bucket truck / Lift / Avant; `ALSO_KINDS`, `alsoOf` in crewCheck, edited in the unit's sheet). `checkJob` honours it
  (03 WOOD TRUCK is met by a dump truck OR any unit set to Wood truck; BUCKET / LIFT / AVANT likewise). "Chip truck" is only a
  label (SingleOps has no chip-truck tag). Until edited, Bridgette (a15) defaults to Wood + Chip (`DEFAULT_ALSO`); once
  `kinds` exists, it wins. The YARD (Brighton / Rush Scottsville / Off-site) choice is GONE from the unit sheet, the Add
  sheet and the tiles (data field `yard` left in storage, unused).
- Tab order (owner, Nov 23): Shop Board · Schedule · Backlog · Quick pick · Comms; Shop Board is the default tab.
- COMMS tab (owner, Nov 25; `src/dispatch/Comms.jsx`, open to dispatch OR shop users): phone-first group texts. Big
  buttons: Active today (everyone not off that day: office + yard + crews), All company (everyone), then one per crew
  (its people working that day), Office, In the yard. Each is an `sms:` link that opens the phone's Messages with the
  numbers filled in (iPhone `sms://open?addresses=a,b&body=`, others `sms:a,b?body=`) + "Copy numbers"; nothing is sent
  by the app. Day picker (today / tomorrow / date), optional message. Numbers = `person.phone` on the Shop Board core
  (People → ✎ Edit, or Comms' "📇 Phone numbers" list; saving needs Shop Board rights); `cleanPhone` → +1XXXXXXXXXX.
  crewsForDay(iso, true) returns every crew (incl. SHOP/SALES) + `off` set. Nov 25: no Office button, no message box,
  All company at the BOTTOM, no OSH/SH switch on this tab.
- Hours (`src/dispatch/hours.js`): the workbook's hours are ON-SITE HOURS (OSH). Sales hours: 1 SH = 0.78 OSH. The OSH | SH
  switch in the Dispatch header is per device (localStorage `mts-dispatch-hours-unit`); always format with `fmtH()` so the
  unit is printed. A normal day = 6.24 OSH (8 SH) per person working (`dayOsh`); Schedule warns when a crew is light/heavy.
  Stump grinding / cleanup / soil & seed never count toward the day (a later stage; a stump screen is planned).
- EMERGENCY / PRIORITY (tags 07 **EMERGENCY** / 07 **PRIORITY**): statuses above everything but Purgatory (even when
  scheduled), own colours, top groups on the Backlog, pinned first + red/magenta banner on the Schedule (unscheduled only).
- Schedule job rows: ⏸ Purgatory and 🗑 Delete (two-step confirm). Deleted jobs: `mts-dispatch` `backlog/deleted`
  (`/api/dispatch/deleted`), hidden everywhere by useBacklog, restorable from the Backlog ("N deleted").
- Tags look like SingleOps' pills (`TagPill.jsx`, full tag name + colour dot; picked = outlined + ✓).
- PURGATORY (owner's name) = jobs paused here + jobs ON HOLD in SingleOps (shown as "On hold in SingleOps").
- Jobs in Purgatory (paused here): `mts-dispatch` key `backlog/paused` = { ref: { reason, until, by, at } }
  (`/api/dispatch/paused`, GET / POST {ref, reason, until} | {ref, remove}); kept apart from the workbook so uploads keep
  them. Status `paused` beats everything, never late, own colour; card reads "Name: reason". Pause from a Backlog card,
  the Schedule map card or Quick pick. Shared loader `useBacklog.js` (backlog + paused, enriched).
- Seasons (`seasonStatus` in backlogModel): 08 WINTER Jan–Mar, SPRING Apr–Jun, SUMMER Jul–Sep, FALL Oct–Dec, OAK Nov–Mar
  (confirmed), "OAK 2027" = the oak window starting Nov 1, 2027 (confirmed). In season → due by its end; out of season → status `season`
  ("Waiting for season", not late); late only if a whole window ended ≥ the promised lead (4 wk if 99) after the sale.
- Age colours are by RANK (`ageT`, 9-stop gradient) among jobs that aren't paused / waiting for season.
- Tag filters (`TagFilter.jsx`: tap = must have, again = must not, again = clear; all/any). Schedule: each crew's
  "Find work" lists only jobs it can do (`checkJob` with crew machines + people; stump tags are `later` and ignored).
  NO "fits the hours left" filter — the owner removed it (many jobs take several days).
  Aerial tags are ALTERNATIVES (BUCKET, LIFT, and CLIMBING / CLIMBABLE / GROUND, which need no machine — every foreman
  climbs) unless the job also has 02 REQUIRED: then every aerial machine tagged is needed. LIFT TALL! always needs the
  100HD. 03 AVANT_BIG = the Avant 755i. "Tag → equipment" button shows the rules (TAG_RULES / UNMAPPED_TAGS in crewCheck).
- (REMOVED v149, replaced by Find work on phones) Quick pick (`QuickPick.jsx`, phone-first): full-screen map; pick crew (today's Shop Board), hour range in the viewer's
  unit, fits crew, tags; nearest first from the crew's last stop today (else its yard) or "near me" (one-shot GPS, never
  sent); "+ Add to <crew> today" writes sched.<today> like the Schedule.
- Backlog "📞 Someone calling?" lookup (name / street / phone / job #) → big card: WHERE IT LANDS (`landing` in
  backlogModel: Mon–Fri weeks; week 1 = the Monday after the sale; a "13–15" promise lands the week of
  week1+13 or week1+14, e.g. sold Wed Jul 1 → Oct 5 or Oct 12), or a season COUNTDOWN (work days until the season window
  ends = overdue), plus Purgatory / Delete (two-step). CORRECTED by the owner: weeks count from the ACCEPTED day in
  Mon–Fri work weeks — 13 weeks after Wed Jul 1 = 65 work days = Wed Sep 30; a 13–15 promise lands Sep 30 – Oct 14. Every card shows the same line (`LandLine`). Group "Oldest" = one
  flat list, oldest first. Schedule multi-day: later days use only what the crew has FREE that day (other jobs count),
  skipping full days (24 free then 16 free → a third day).
- Backlog tab = a job manager, not a dashboard: one totals line, Group by Priority (status categories) / Equipment
  (`equipmentNeeds` from crewCheck, "No special equipment") / Zone, OLDEST FIRST inside each group; map coloured by age
  by default (`ageColor`, green → dark red over a year). Hours split (`enrich` → treeHrs / grindHrs / cleanupHrs / seedHrs,
  shown by `JobHours.jsx`): tree work is the big number. Splits come from the workbook's line-item sheet (`lineItems` in
  parseWorkbook: any sheet with Item Name + Quantity + job number; labor items = hours, others = quantities), else the
  sheet's Stump Hrs. The current export has only Stump Grind Labor / Stump Grinding / Stump Debris Removal (a quantity);
  soil & seed and cleanup labor appear automatically once SingleOps' export includes them.
- Schedule (Dispatch tab, `src/dispatch/Schedule.jsx`): crews for a day come from the Shop Board (that day's record,
  else the latest earlier saved day, else the standing setup). Jobs are assigned per day in `mts-shop` key
  `sched.<iso>` = { assign: { jobRef: { crew|null, order, label, town, hrs, at, by } } }, merged per job like the board
  (crew null = taken off). Dispatch users may read the board and edit only sched.*; board edits need Shop Board.
  Drag (desktop HTML5 DnD) or tap a job then "Add here" (phones); tapping a map dot opens a job card ON the map
  (with "+ <crew>" buttons); route lines and yard markers are not clickable and the map's job list is memoised (a new array
  each render rebuilt every marker and could swallow taps); ↑↓ reorder; map shows numbered stops + route line per
  crew; "Nearest to <crew>" sorts the backlog by distance to that crew's stops; jobs planned on other days of the week
  are marked/hidden. The Shop Board Day sheet appends each crew's scheduled jobs ("Jobs from the Schedule" toggle).
  Nothing is written to SingleOps or the workbook.
  Job tags vs crew (`src/dispatch/crewCheck.js`, used by Schedule AND Shop Board): equipment tags (02 BUCKET, 02 LIFT,
  02 LIFT TALL!, 03 AVANT, 03 BIG CHIP, 03 WOOD TRUCK, 03 CRANE, 07 STUMPS…) must match a unit on the crew that isn't in
  the shop/tagged out; #N PERSON vs people working that day (week cells); scheduling tags (09 MUST BE HOME, NEIGHBOR
  PERMISSION, OBSTACLE, 07 SCHEDULE…, 05 …, 04 lines) → the Schedule's "Office call list"; 06 gear → "load:" reminders.
  sched entries store the job's `tags` (backfilled once by the Schedule) so the Shop Board can check without the backlog.
  ONE SHOP (owner, Nov 24): every crew runs out of 400 Western Blvd (`src/dispatch/shopLocation.js`, `useShop`):
  looked up once with Google's geocoder (biased to the Rochester area; the sandbox can't reach the Census geocoder) and
  saved as settings.yards.Shop; a ★ on every map (Schedule, Backlog, Quick pick). The Yards editor and per-crew yard
  choice are gone. "Best order" = shortest straight-line loop shop → stops → shop.
  Schedule list: oldest first by default (`mts-sched-sort`), tags as one tidy uniform row (`TagRow` in TagPill.jsx:
  sorted, same size, short names), 7px colour band with a legend above the list, ⏸/🗑 only on the tapped row.
  Crews are listed in the YARD's order (crewsForDay sorts by day.pos like packBoxes). "Find work" shows the crew's tags
  (`crewTags`). #2 PERSON + #3 PERSON on one job = either (the smallest counts).
  Emergency / Priority beat Purgatory and on hold. LIFT + LIFT TALL! = tall preferred (soft `prefer` note), 83 ok.
  MULTI-DAY JOBS: `addToDay` splits a job bigger than what the crew has left that day into today's share + full days on
  the same crew's next weekdays (Sat/Sun skipped); entries carry {hrs (this day's share), total, part, parts, days}.
  `entryHrs` counts a part's share. Moving (moveTo) takes every day of it and re-plans from the target; ✕ = off from that day on.
  LAYOUT (owner, Nov 24 later): [▾ Week view] opens the WeekGrid ABOVE the day (pushes the page down; mode "week" =
  open, `mts-sched-mode`); then the day's crews as smaller 290 px boxes ACROSS THE TOP (sideways scroll); then the map
  and the job list underneath. Job rows use `TagStrip` (TagPill.jsx): five fixed columns CREW | AERIAL | EQUIPMENT |
  SEASON | ☎, short codes in fixed places (key: `TagStripKey`). SEASON SWITCHES (`SeasonBar`, `mts-sched-seasons`):
  Winter / Spring / Summer / Fall / Oak check boxes — unticked hides jobs tagged only for those seasons; a box glows
  while today is in its window (`seasonWindowNow`) with work days left / until it opens. PURGATORY is a pop-up
  (`PurgatoryModal` in Backlog.jsx). CHECK-BACK: from the check-back date on, the job sits in a big ⏰ banner
  (`CheckBackBanner`, Schedule + Backlog) until "Back to the backlog" or "New date…" — it never leaves Purgatory by itself.
  WEEKENDS OFF by default (`weekendsOn`, "Weekends" switch, `mts-sched-weekends`): Sat/Sun dimmed, week view Mon–Fri,
  multi-day jobs skip weekends; on = Sun–Sat. Weekends off also REMOVES Sat/Sun from the day strip. Season switches sit
  UNDER the map. Tag picker (TagFilter): no category titles, one left-aligned run of big FILLED pills (TagPill `filled`:
  tag colour fill, white text/border; dark text on light colours like the yellow 04 tags).
  WEEK VIEW (`WeekGrid`): `WeekGrid` = crews × Mon–Sat, each cell a load bar (vs dayOsh of the
  people working that day), the jobs (1/3 parts), ⚠ when a job doesn't suit the crew; HTML5 drag from the list into a
  cell or between cells; tap a day header to open it. Boards for each day come from crewsForDay.

## Soil (/soil) — property soil maps (owner asked for it, Nov 2026)
- Same separate build as Dispatch (`vite.dispatch.config.js` has inputs dispatch.html + soil.html; output
  `dist/dispatch-assets/`). Code in `src/soil/`. Server `netlify/functions/soil.mjs` (`/api/soil/*`), Blobs store
  `mts-soil`: `index`, `site/<id>`, `pdf/<site>/<file>.pdf`, `link/<token>`. Shared sign-in check: `netlify/lib/session.mjs`.
- Access: staff need the **Soil** permission (Admin tab); editing (import, cut-outs, client links) is admin-only. Clients
  get a private read-only link `/soil/c/<token>` made with "Make a client link" (revocable). `clientView()` strips every
  `internal` field and the link list ON THE SERVER — never rely on hiding them in the page. `/soil/*` is noindex.
- Map spec = the owner's prototype `BH-soil-gradient-map.html`: Esri imagery + reference labels, IDW power 2 in local
  metres, fade 45→130 m, colour stops in `src/soil/soilData.js`, NYS tax parcel clip (empty for Monroe County), stored
  shapes `{type: boundary|area|line, name, coords:[[lat,lon]], width}` (BH-cutouts.json format).
- "You are here": watchPosition on the device only — position is never sent or stored; stopped when the page is hidden.
- Client data (addresses, lab PDFs, $ history) is imported through the page (site package .zip), never committed to git.
- Each lab is judged by its own reference ranges (labs use different methods); never mix labs on one colour scale.
- Trees (later): separate layer; inspections stored as separate dated records, not on the tree.
- OneDrive archive (12 properties, 27 reports) imports from `MTS-soil-archive.zip` (soil-archive.json + pdf/<site>/…),
  built outside the repo; 18 UMass reports parsed by script, 9 others typed in by hand (`transcribed: true`, owner to
  check). Tests may carry their own `fields`, per-sample lab `ratings` words, `recs`/`recText`/`comment`; leaf tests are
  `type: "F"` (no map colours). Non-Morgan methods only colour pH and organic matter. Staff-only notes live under
  `site.internal` (stripped for clients). Admins place sample pins by tapping the map ("Place samples").
- Adding tests: property Admin tab → "Add a soil test" (`src/soil/AddTest.jsx`): PDFs → edge function
  `netlify/edge-functions/soil-extract.js` (`/api/soil-extract`, Gemini reads the PDF, streamed NDJSON; admin checked by
  calling `/api/soil/me` with the caller's cookies) → editable review table → PDFs + test saved (`transcribed: "ai"`).
  UMass Modified Morgan → standard keys (full map colours); other labs → `fields`. "+ New property" on the Soil home.
- Most new reports arrive as single PDFs named "Client, street zip, date, S|F, area.pdf" (only Boughton Hill had a full
  package). Soil home → "Add soil reports (PDFs)" (`src/soil/BulkAdd.jsx`): `parseReportName` reads the name, files are
  grouped by street number + street + zip and matched to existing properties (or new ones), then each group runs the
  embedded AddTest (AI read → review → save). The file name's area labels one-sample reports; its date is a fallback.
- App switcher (Field · Dispatch · Soil) sits at the top of every app's ☰ menu. Field app: `src/AppSwitcher.jsx`
  (asks `/api/dispatch/me`; shows nothing if that fails, so the field app is never affected; warns before leaving
  with photos uploading). Dispatch/Soil: `src/dispatch/AppMenu.jsx` (fixed bottom-left ☰; on a Soil property page it
  sits in the map's bottom-left corner; never on client links). Admin is a menu item (opens `/dispatch/#admin`), not a
  tab. Shop Board and Schedule live inside Dispatch.

## Future expansion — ON HOLD (owner's decision; don't start without being asked)
- **Client history:** one large CSV of every line item for every job the company has ever completed. Must show
  per client: jobs with their line items, targets and prices, plus soil samples. Stored separately from visit
  records, but tied to the client: tapping a name (e.g. "Ed Short") shows his history AND his app visits/pipeline
  status together. Both salespeople must see exactly the same history (so it needs a shared home, not one Drive).
- (Soil reports moved out of ON HOLD — built as /soil, see above.) Soil development PAUSED by the owner (Nov 23) to focus on Dispatch.
- **CREW CHECK** (owner, Dec 2 — "a later project, but we will do it"): from a sold job's line items (the field card's proposal
  blocks + their photos; later cross-checked with the SingleOps line-item export by job #) make a private no-login link for the
  crew: one big row per line item with its photos and a ✓ to check off (shared live, who + when), site plan + directions on top;
  Dispatch job card shows "3 of 5 done". Open questions for the owner: who makes the link (field card / Dispatch / both), crew
  notes or "after" photos per line, how the link is sent. Link expiry tied to the job being done.
