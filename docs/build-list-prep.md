# "Add to Build List" — prep notes (Dec 1)

Owner's plan (Option A): finish a visit → tap **Add to Build List** on the job card → later, at the computer,
tell Claude in the browser "build proposals for everything on the Build List". The proposal skill works
through the list in SingleOps, one job at a time, using the owner's own login. No AI logs into SingleOps
on its own (the owner won't get approval for that), so nothing runs unattended.

**Status: waiting on the owner.** He is refining his proposal skill first, so the card captures everything a
proposal needs. Build the button only after he shares the final skill (SKILL.md + folder).

---

## 1. What a job card holds today (what the skill can read)

**From the calendar event (the stop)**
- Client name (`cn`), job # (`jn`), address (`addr`), phone, email — editable on the card header
- Event title/description text (`desc`, `notes`), time window, calendar colour

**Typed / spoken on the card**
- **Scope notes** — free text (the main description of the work)
- **Add-on notes** — free text (upsell / extra work)
- **Audio clips** (voice notes)
- **AI Scope Summary** and **AI Add-on email** (made on demand from the notes)

**Structured (meant for proposals)**
- **Proposal blocks (v150)** — each template picked has its own line items (`tpl` on each line item), so the skill
  knows which items go on which proposal. Template "recipes" pre-fill a template's usual items. Each line item can carry its own photos (v151, `photos` = keys of the card's photos). Lines are numbered per proposal from 1 (v166); a photo's # is `lineNo` + `lineTpl` (the proposal), and older photos have a card-wide `lineNo` (see `photoLine()` in `ProposalBlocks.jsx`).
- **Line items** — one row per piece of work: `item` (matched to the real SingleOps catalog, ~450 items),
  `target` (species / plant / area, e.g. "Sugar Maple"), `location` ("Front yard"), `qty`, `notes`.
  Filled by "extract from notes" (AI) or by hand.
- **Job tags** — SingleOps' own 71 tags (crew size, aerial, equipment, access, scheduling, season…). One list per visit. **Owner's rule (Dec 7): every tag goes on EVERY GTC proposal** on the card, however many and whichever templates — use `tagsForProposal(tplKey, jobTags)` in `ProposalBlocks.jsx`. (No rule yet for PHC / LC proposals.)
- **Proposal templates** — chosen per category: GTC / PHC / LC (one or more each; the SAME template can be added more than once — extra copies are named "<template> #2", "#3" and each is its own proposal; use `baseTpl()` for the real SingleOps template name)

**Pictures, video, map**
- **Scope photos** and **Add-on photos** — each with a zone (Front / Back / Tree / Other), GPS position,
  markup, "on the site plan" yes/no; stored in the owner's Google Drive
- **Videos** (in-app recordings + uploads) and their **AI video summaries**
- **Map pins** — tree / location pins on the parcel map (from photos, taps or GPS) → the Site Plan

## 2. What's NOT on the card today (likely gaps to decide while refining the skill)

- **Price or hours per line item** — line items have no $ or hours. Does the skill set prices from
  SingleOps' item defaults, or should the card capture hours / price / "per tree" amounts?
- **Which line items go on which template** (GTC vs PHC vs LC) when a visit has several
- **Options / alternates** (e.g. "Option A: prune, Option B: remove") — today only free text
- **Client decisions** made on site (approved on the spot? wants a call? financing?)
- **Access & scheduling facts** beyond tags (gate code, dog, park where…) — free text only
- **Stump details** (count, diameters, grind depth, cleanup / soil & seed) — free text or line items only
- **Permit / utility / neighbour** notes — tags exist, details are free text
- A **"ready" check** — nothing today says the card is complete

For each gap: either the skill can work it out from what's there, or the card needs a new field.

## 3. How the Build List will work (proposed — confirm when building)

- **Button:** "Add to Build List" on the job card (Route and Pipeline). Before adding, it checks the card has
  what the skill needs (the list in section 1 the skill depends on) and says what's missing.
- **Where the list lives:** on the visit record itself (e.g. `buildList: { addedAt, status, builtAt, note }`),
  so it syncs through Drive like notes do — no new server, keeps working when the server sign-in lapses.
  Statuses: Waiting → Built (with the SingleOps proposal # / link) → or Problem (with the reason).
- **Build List page:** in the field app's ☰ menu, for the computer: one block per waiting job with EVERYTHING
  the skill needs written out plainly (so Claude in the browser can read it straight off the page), photo
  links, and "Mark built" / "Problem" / "Remove" buttons. Claude marks each job when done.
- **Packet format:** whatever shape the final skill expects (copy its section names exactly).
- Never stored under the `mts-field-` localStorage prefix (that prefix = visit records).

## 4. Owner to-do
1. Refine the proposal skill. Use section 1 as the list of what the card can give it; decide on section 2.
2. Share the final SKILL.md (+ folder). Then the card fields, the button and the Build List page get built
   to match it.
