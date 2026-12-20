# Home, Household and Yours: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Home shows shared and personal money apart, uses a wide screen, and lets a household pin pots.

**Architecture:** Three pure domain modules (`ownership`, `homeSections`, `comingUp`) read the existing `HouseholdState`; `homeFocus` still picks the lead. Home renders Coming up (with the lead card) and one `HomeSection` per side. Pins are an optional top-level document field.

**Tech Stack:** React, TypeScript, Vite, Vitest + Testing Library.

**Spec:** [design](../specs/2026-12-20-home-household-yours-design.md) · **Look:** [split.html](../../design/examples/home/split.html) and `split.css`.

## Global Constraints

- Money calculations live in `src/domain`. No new library, no database migration, no document version bump.
- Saved budgets, tick keys and deep links keep working.
- Section titles: "Household", "Yours", or the adult's name on a shared computer. Never "Joint" as a section title.
- Status is icon plus word; both sections amber when both need attention; figures stay Ink; no card shadows.
- Public repo: synthetic names Ada and Ben only.
- Check 1440×900 and 375×812, plus 2000 and 1200 for this change. Stage named paths; `npm run check` before pushing; squash auto-merge.
- Tasks 1–5 are the first PR, 6–9 the second.

## Review Focus

1. A one-adult household: everything is Yours and no empty Household appears (Task 2).
2. An account with no owner: its pot shows under Household with **Set owner**, never vanishes (Tasks 1, 2).
3. No pay dates: Coming up lists the rest of the month with no Payday row (Task 3).
4. Card spending missing: no daily rate, no pace words, figures say "Up to" (Task 2).
5. A pin on a deleted pot, or on the other person's: your section still shows all its pots (Task 6).

---

### Task 1: Whose it is

**Files:** Create `src/domain/ownership.ts`, `src/domain/ownership.test.ts`.

**Interfaces — Produces:**
- `type Side = string` (`'household'` or a person id)
- `accountSide(document: Pick<BudgetDocument,'budget'|'household'>, accountId: string | undefined): Side`
- `potSide(document, potId: string): Side`
- `taskSide(document: BudgetDocument, task: HouseholdTask, person: string): Side` (`person` is a person id or `'both'`)

- [ ] **Step 1: Failing tests**, on a two-adult document with accounts `joint` (both), `ada`, `ben`, `loose` (no owner):
  - `accountSide` gives `household`, `ada`, `ben`, `household`, and `household` for a missing id.
  - a `card-loop` task with the card paid from `joint` is `household` for `person='ada'`; paid from `ada` it is `ada`.
  - a `questions` task owned by `ada` is `ada` for `'ada'` and `'both'`, `household` for `'ben'`.
  - a `renewal` of a bill whose destination is in `ada` is `ada`; `make-fit` is `household`.
- [ ] **Step 2:** `npx vitest run src/domain/ownership.test.ts` fails: module missing.
- [ ] **Step 3: Implement.** Card tasks are kinds `card-loop | upload | refunds | pay-bill | amex-gap`, using `loopCard(cardTracker(document))?.payFromAccountId`. A personal side the viewer can't see (another adult) becomes `household`.
- [ ] **Step 4:** tests pass. **Step 5:** commit `feat: say whose each pot and task is`.

### Task 2: Sections, status and reasons

**Files:** Create `src/domain/homeSections.ts`, `src/domain/homeSections.test.ts`. Modify `src/domain/homeFocus.ts` (export the pot collection it already builds; keep `homeFocus`'s return for now).

**Interfaces — Consumes:** Task 1; `homePots(state, document, person)`; `homeFocus(...)`.
**Produces:**
```ts
type SectionStatus = 'attention' | 'stale' | 'unchecked' | 'on-track'
type SectionPot = { potId: string; name: string; attention: boolean }
  & ({ kind: 'tracked'; pot: SpendingPot; pace?: string } | { kind: 'bills'; line: PotLine })
type HomeSection = { side: Side; title: string; status?: SectionStatus; reasons: string[]
  note?: string; pots: SectionPot[]; tasks: HouseholdTask[]; unowned: boolean; planLink?: string }
homeSections(state, document, focus: HomeFocus, today: string, person: string): HomeSection[]
paceWords(pot: SpendingPot, month: string, today: string): string | undefined
```

- [ ] **Step 1: Failing tests.**
  - order is Household then the viewer (`title: 'Yours'`); `'both'` gives Household, Ada, Ben.
  - a short joint bills pot: Household `status 'attention'`, reasons contain `'Bills is £45 short.'`; Yours `'on-track'`.
  - stale upload: `status 'stale'`, `pace` undefined on every pot.
  - unchecked bills pot only: `'unchecked'`.
  - `paceWords` on 8 December with £236 left of £300 on track: `'about £9 a day'`; ahead with £180 left of £300 and `markerShare` 8/31: `'£42 faster than an even pace'` (`round(planned × (1 − markerShare)) − left`, floored to whole pounds).
  - tasks: `focus.rest` split by `taskSide`, order kept; the lead task is in neither.
  - one adult, no joint account: one section, `'Yours'`.
  - an unowned pot: in Household with `unowned: true`.
  - `planLink` is `focus.plan`, on Household.
- [ ] **Step 2:** fails: module missing.
- [ ] **Step 3: Implement** the spec's status table in that order. Daily rate: left ÷ days from today to month end inclusive, floored to whole pounds. A section with no pots, tasks or `planLink` is left out.
- [ ] **Step 4:** pass. **Step 5:** commit `feat: split Home into household and yours`.

### Task 3: Coming up

**Files:** Create `src/domain/comingUp.ts`, `src/domain/comingUp.test.ts`. Modify `src/domain/householdState.ts` (export `unpaidClosedBills`).

**Interfaces — Produces:**
```ts
type ComingUpRow = { key: string; date: string; kind: 'bill' | 'card' | 'payday'; name: string
  pence?: number; side: Side; short: boolean }
comingUp(document: BudgetDocument, today: string, person: string): ComingUpRow[]
```

- [ ] **Step 1: Failing tests.**
  - 8 December with pay on the 24th: council tax 11th, broadband 18th, then `{ kind: 'payday', date: '2026-12-24' }`; a bill on the 28th is absent.
  - `short` is true from `potDetail(...).deadline` onwards for that pot's bills, false before and for other pots.
  - an unpaid closed card bill appears on its due date as `kind: 'card'`.
  - the other person's own bills are absent for `'ada'`, present for `'both'`.
  - no pay dates: rows to the month's end, none of kind `payday`.
- [ ] **Step 2:** fails.
- [ ] **Step 3: Implement** from `monthBills` (`state === 'due' && !tracked`, across months up to the payday, as `billsBeforePayday` does), `unpaidClosedBills` and `nextPayLands`. No new balance maths.
- [ ] **Step 4:** pass. **Step 5:** commit `feat: list what's coming up to payday`.

### Task 4: The page

**Files:** Create `src/pages/HomeSection.tsx`, `src/pages/ComingUp.tsx`, `src/pages/StatusWhy.tsx`. Modify `Home.tsx`, `HomeNext.tsx` (card only), `HomePots.tsx` (`BillEntry` and titling move to `HomeSection`; delete the file), `PotEntry.tsx` (optional `meta` override), `src/domain/homeFocus.ts` + test (drop `headline` and `support`; their tests move to section reasons), `Home.test.tsx`.

**Interfaces — Consumes:** Tasks 1–3.

- [ ] **Step 1: Rewrite the failing tests** in `Home.test.tsx`:
  - regions "Coming up", "Household", "Yours"; no `.home-headline`.
  - the card for a short pot has heading `Bills is £45 short`, text starting `Household ·`, button `Find £45`, which opens the pot on finding.
  - pressing `Needs attention` shows the reason; Escape hides it and keeps focus on the button.
  - on phones (the jsdom default) one list "To do", each row's meta starting with its side; with `desktop()`, a list in each section and no "To do".
  - keep every behaviour test: Sent it and Undo, renewal Same price, go-through, opening a pot, Check pots, upload.
- [ ] **Step 2:** `npx vitest run src/pages/Home.test.tsx` fails.
- [ ] **Step 3: Implement.** DOM order: card, To do (phones, via `useMobilePresentation`), sections, Coming up events. CSS places the card at the top of column one. Card copy per the spec; other lead kinds keep their wording plus the side. Waiting-for-others and funded facts stay on the card.
- [ ] **Step 4:** tests and `npm run typecheck` pass. **Step 5:** commit `feat: rebuild Home around household and yours`.

### Task 5: Width, docs, ship the first change

**Files:** Modify `src/pages/Home.css`, `src/foundation-components.css` (remove the old `.home-grid` rules), `src/styles.tokens.test.ts`, `docs/design/design-system.md`, `DESIGN.md`, `docs/design/examples/README.md`, `README.md` (Home section). Add `split.html`, `split.css`, `split.js`.

- [ ] **Step 1:** in `styles.tokens.test.ts` allow `min-1380`; drop `min-1180` if nothing else uses it. Run it.
- [ ] **Step 2: Implement** the spec's Layout section, taking the line and columns from `split.css` with existing tokens.
- [ ] **Step 3:** with the README's isolated setup and synthetic data, screenshot 2000, 1440, 1200 and 375. Expected: no sideways scroll; column headings level; side by side with the example.
- [ ] **Step 4:** move the design doc's "Proposed: Home split by owner" into the Home section as current behaviour, without the pinning lines.
- [ ] **Step 5:** `node scripts/record-test-durations.mjs`, `npm run check`, commit, PR, squash auto-merge, confirm merged.

### Task 6: Pins in the budget

**Files:** Create `src/domain/pins.ts`, `pins.test.ts`. Modify `budgetDocument.ts` + its test.

**Interfaces — Produces:**
- `BudgetDocument.pins?: string[]`
- `isPinned(document, potId): boolean`
- `setPinned<T extends Pick<BudgetDocument,'pins'>>(document: T, potId: string, pinned: boolean): T` (removes the key when empty)
- `shownPots(document, pots: SectionPot[]): { shown: SectionPot[]; hidden: SectionPot[] }`

- [ ] **Step 1: Failing tests.** Round trip through `decodeBudgetDocument` keeps `pins`; `pins: 'x'` and `pins: [1]` decode to `null`; pin twice stores once; unpinning the last deletes the key; `shownPots` with a pin shows pinned plus `attention` or unchecked; with none, or only a deleted or foreign id, shows all.
- [ ] **Step 2–4:** fail, implement, pass.
- [ ] **Step 5:** `npm run test:db:validation` passes (the server accepts `pins`); commit `feat: save pinned pots with the budget`.

### Task 7: Pin from a pot, and show pinned

**Files:** Modify `PotSheet.tsx`, `PotSheet.css`, `Home.tsx`, `HomeSection.tsx`, tests.

**Interfaces — Produces:** `PotSheet` prop `pin?: { pinned: boolean; note: string; onToggle: () => void }`; absent elsewhere, so Spending is unchanged.

- [ ] **Step 1: Failing tests.** "Pin to Home" hides the unpinned pots behind `All household pots · 3 more`, which expands and collapses; the note matches the pot's side; unpinning the only pin warns "unpinning shows all 5 pots"; the toast's Undo restores; focus returns to the pot row, or to the "All … pots" button when the row is hidden.
- [ ] **Step 2–4:** fail, implement, pass. **Step 5:** commit `feat: pin pots to Home`.

### Task 8: Where the money comes from, and done

**Files:** Modify `src/domain/topUp.ts` + test, `TopUpPicker.tsx` + test, `PotSheet.tsx`, `Home.tsx`, `HomeNext.tsx`, tests.

**Interfaces — Produces:**
- `TopUpSource` gains `side: Side` and `fasterAfterPence?: (takePence: number) => number` (tracked pots, current spending only)
- `topUpSources` returns same-side sources first, otherwise in today's order
- `PotSheet` prop `onFound?: (moveIds: string[], from: string[]) => void`

- [ ] **Step 1: Failing tests.** For a household target the joint main balance stays first; for Ada's target hers come first; a cross-side row reads "household money"; a known balance reads "£180.00 now, £135.00 after"; nothing is preselected; Check pots and Pay tests still pass. On Home, finishing the card's Find shows `Bills is covered`, "from House" and `Undo`, which restores the short card.
- [ ] **Step 2–4:** fail, implement, pass. **Step 5:** commit `feat: show where top-up money comes from`.

### Task 9: Ship the second change

- [ ] **Step 1:** update the design doc and README for pins, the picker and the done card; record durations.
- [ ] **Step 2:** with two accounts on the isolated household setup, pin a household pot as one and see it as the other; check a personal pin stays off the other's Home.
- [ ] **Step 3:** screenshots at the four widths, `npm run check`, PR, squash auto-merge, confirm merged.
