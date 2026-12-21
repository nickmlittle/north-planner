# Payday you confirm: project 1, confirm your pay

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Run this in its own worktree: `wt north-planner payday-confirm`, after the design PR has merged.

**Goal:** Home follows the signed-in account, shows no payday moves until a person confirms their pay on their expected date, lets a pay date change for one month, and holds the joint pot moves until both people have confirmed.

**Architecture:** Two new optional document fields (`payConfirmations`, `payDates`) with a small domain module, `payState` as the single rule for "what does this person's payday show today", and Home reading it through `householdState` and `homeFocus`. Home's UI states are built one at a time against the mockups, each ending in an impeccable critique and a fresh reviewer.

**Tech Stack:** TypeScript, React, Vitest. Optional document fields like `pins` and `ticks`: no version bump, no migration (the server's v3 validator ignores unknown top-level keys, as it does for `pins`).

**Spec:** [docs/superpowers/specs/2026-12-21-payday-you-confirm-design.md](../specs/2026-12-21-payday-you-confirm-design.md) (read "Calls made after review" first). **Mockups:** [docs/design/examples/payday-flow/](../../design/examples/payday-flow/index.html); `home.html?state=` is the source of truth for every Home state here.

## Global Constraints

- Money maths stays in `src/domain`. Preserve saved budgets, tick keys (`<person>:fund:<account>`, `<person>:move:<pot>`) and deep links.
- No new element to answer a critique finding: match the mockup, compare side by side. A fix to a component lands in every example and state, and in the design system's rule for it.
- Dates in full ("23 December"). Tap targets at least 44px. Colour only for an assessment of a whole picture. Hedgerow only in the nav and the page's one next-thing card.
- Check layout at 1440×900, 2000 wide and 375×812 in the isolated browser setup (README, "For browser checks") with synthetic Ada and Ben data. Never open the production tab or real figures.
- Stage named paths and inspect the diff. Run `npm run check` before pushing. After adding or splitting slow tests run `node scripts/record-test-durations.mjs`. Squash auto-merge after opening the PR; confirm the merge.
- Not in this project: the Do my transfers funnel, what you owe, usual covers, varying-pay amounts, the clear-down animation. The Home card's moves stay as `HomeMoves` today.

## Review Focus

- **A tick made on the Payday page before this ships.** Existing months have ticks and no confirmation: the person counts as confirmed and Home must not ask. Test in Task 2.
- **A late pay.** Yesterday's date and no confirmation: the card still asks today, and "Not yet" hides it only until tomorrow. Test in Task 2.
- **Pay date overridden to a later or earlier day than usual,** including into the previous month. The month of the override stays the month being funded. Test in Task 3.
- **Two people due the same day.** Both are asked; confirming one doesn't clear the other. Test in Task 4.
- **A household with one adult.** No joint wait: their moves appear when they confirm. Test in Task 4.
- **A signed-in adult who is no longer in the household,** or local-only mode with no account: fall back to the device choice, never a blank Home. Test in Task 1.

## File Structure

- Create `src/domain/payConfirmation.ts` (+ `.test.ts`): types, `payState`, `arrivalDate`, the confirm, undo, snooze and one-off date functions, validators.
- Modify `src/domain/budgetDocument.ts`: two optional fields and their decode checks.
- Modify `src/domain/paydayCard.ts`, `monthStages.ts`, `recurringBills.ts`: take arrival dates from `arrivalDate`.
- Modify `src/domain/householdState.ts`: remove `PAYDAY_LEAD_DAYS`, gate payday tasks by `payState`, add the `confirm-pay` task and the waiting joint row.
- Modify `src/domain/homeFocus.ts`: lead kind `pay`.
- Modify `src/domain/comingUp.ts`: one row per person's pay.
- Modify `src/state/transferPerson.ts` (+ test): `viewerPerson`. Modify `src/pages/Home.tsx`, `src/state/navCounts.ts`, `src/pages/SettingsPage.tsx`.
- Modify `src/pages/HomeNext.tsx`, `src/pages/ComingUp.tsx`, `src/pages/HomeTasks.tsx`; create `src/pages/PayDateSheet.tsx`.
- Modify `README.md` (Home paragraph) and `docs/design/design-system.md` (payday card) to describe what ships.

---

### Task 1: Home follows the signed-in account

**Files:** modify `src/state/transferPerson.ts`, `src/state/navCounts.ts:23`, `src/pages/Home.tsx:104,121`, `src/pages/SettingsPage.tsx`; test `src/state/transferPerson.test.ts`, `src/pages/Home.test.tsx`.

**Interfaces:**
- Produces: `viewerPerson(signedInAdultId: string | undefined, stored: string | null, adultIds: readonly string[]): string` in `transferPerson.ts`. Returns the signed-in adult when they are in `adultIds`; otherwise `devicePerson(stored, adultIds)`.

- [ ] **Step 1: Failing tests** in `transferPerson.test.ts`: `viewerPerson('ben', null, ['ada','ben'])` is `'ben'`; `viewerPerson('ben', 'ada', …)` is `'ben'` (a stale device choice never overrides the account); `viewerPerson('gone', 'ada', ['ada','ben'])` is `'ada'`; `viewerPerson(undefined, null, ['ada','ben'])` is `'both'` (local-only mode). In `Home.test.tsx`: signed in as Ben, Home shows "Household" and "Yours" sections and no section named "Ada".
- [ ] **Step 2: Run** `npx vitest run src/state/transferPerson.test.ts src/pages/Home.test.tsx`. Expected: FAIL (`viewerPerson` undefined).
- [ ] **Step 3: Implement `viewerPerson`;** call it in `Home.tsx` where `devicePerson(useStoredTransferPerson(), …)` is now, passing `useSharedEditing()?.adultId`, and in `navCounts.ts`. In `SettingsPage.tsx` hide the "On this device" person choice when a signed-in adult exists (keep it for local-only mode).
- [ ] **Step 4: Run** the same command plus `npx vitest run src/pages/SettingsPage`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: Home follows the signed-in account`.

### Task 2: Pay confirmation and the pay state

**Files:** create `src/domain/payConfirmation.ts`, `src/domain/payConfirmation.test.ts`; modify `src/domain/budgetDocument.ts` (add `payConfirmations?` and `payDates?` beside `ticks?`, decode with the validators, dropping an invalid section as `pins` is dropped rather than rejecting the document).

**Interfaces:**
- Produces, all in `payConfirmation.ts`:
  - `type PayConfirmation = { at: string; by?: string; amountPence?: number; notYetOn?: string }`
  - `type PayConfirmations = Record<string, Record<string, PayConfirmation>>` (month, then person)
  - `type PayDates = Record<string, Record<string, string>>` (month, then person, `YYYY-MM-DD`)
  - `type PayState = 'not-due' | 'ask' | 'snoozed' | 'confirmed'`
  - `arrivalDate(document, month, personId): string | undefined`: the one-off date if set, else the latest `moneyArrives(month, source.payday)` of the person's employment sources.
  - `payState(document, month, personId, today): PayState`.
  - `confirmPay(document, month, personId, now: Date, by?: string, amountPence?: number): BudgetDocument`; `undoConfirmPay(document, month, personId)`; `snoozePay(document, month, personId, today: string)`; `setPayDate(document, month, personId, date: string | null)`.
  - `validPayConfirmations(value: unknown)`, `validPayDates(value: unknown)`.
- `payState` rules, in order: no arrival date → `'not-due'`; a confirmation with `at`, or any tick in `document.ticks?.[month]` whose key starts `${personId}:` → `'confirmed'`; date after `today` → `'not-due'`; `notYetOn === today` → `'snoozed'`; else `'ask'`.

- [ ] **Step 1: Failing tests** (one per rule above, plus both Review Focus lines for this task): a month with a tick and no confirmation is `'confirmed'`; yesterday's date with no record is `'ask'`; `snoozePay` then `payState` the same day is `'snoozed'` and the next day `'ask'`; `confirmPay` then `undoConfirmPay` returns the document to its original value; `setPayDate(…, null)` removes the override and removes empty month objects; validators reject a bad month key, a date not matching `^\d{4}-\d{2}-\d{2}$`, and a non-string `by`.
- [ ] **Step 2: Run** `npx vitest run src/domain/payConfirmation.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the module and the two document fields; `foldMainBalance` and decode order stay as they are. Use `setStepTick` in `transferTicks.ts` as the model for copy-on-write.
- [ ] **Step 4: Run** the new tests and `npx vitest run src/domain/budgetDocument`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: pay confirmations and one-off pay dates`.

### Task 3: Arrival dates honour the one-off date

**Files:** modify `src/domain/paydayCard.ts:18`, `src/domain/monthStages.ts:22`, `src/domain/recurringBills.ts:82-86` (`nextPayLands`); test beside each.

**Interfaces:** Consumes `arrivalDate`. `paydayArrivals`, `moneyArrivesDates` and `nextPayLands` keep their signatures and return the overridden date when there is one. `nextPayLands` considers each adult's date for the next three months.

- [ ] **Step 1: Failing tests:** with `payDates: { '2027-01': { ada: '2026-12-23' } }`, `paydayArrivals(…, '2027-01', today)` gives Ada `2026-12-23` and Ben his usual date; `nextPayLands(document, '2026-12-21')` is `'2026-12-23'`; an override in the previous calendar month still belongs to the month named in `payDates`; no override changes nothing.
- [ ] **Step 2: Run** the three test files. Expected: FAIL.
- [ ] **Step 3: Replace the three inline `moneyArrives` calls with `arrivalDate`.**
- [ ] **Step 4: Run** `npx vitest run src/domain`. Expected: PASS, including every existing payday test.
- [ ] **Step 5: Commit** `feat: arrival dates honour a one-off pay date`.

### Task 4: Payday tasks wait for confirmation

**Files:** modify `src/domain/householdState.ts` (`paydayTasks` at ~512, `PAYDAY_LEAD_DAYS` at 153, `TaskKind` at 49 and `TABLE` at 413, `HouseholdTask` at 55), `src/domain/homeFocus.ts`; test `src/domain/householdState.test.ts`, `src/domain/homeFocus.test.ts`.

**Interfaces:**
- Add `'confirm-pay'` to `TaskKind` and to `TABLE` after `'set-pay-dates'`. Add `waitingFor?: string` to `HouseholdTask` (a row shown greyed, never counted in the badge or `rest`).
- `paydayTasks`: a person's `send` task exists only when `payState(…) === 'confirmed'`; a `confirm-pay` task (owner that person, `due` their arrival date, title `Is ${name}'s pay in?`) exists only when `'ask'`. The `joint-moves` task exists only when every adult is `'confirmed'`; otherwise a task with `waitingFor: "Ben's pay"` naming each adult still to confirm. No `availableFrom` lead: delete `PAYDAY_LEAD_DAYS` and `window`.
- `HomeLead` gains `{ kind: 'pay'; month: string; personId: string; name: string; date: string }`, ranked first after `funded` and `moves` in `homeFocus`.

- [ ] **Step 1: Failing tests,** using the mockup's calendar (Ada 23 December, Ben 24 December, `today` 21, 23 and 24 December):
  - 21 December: no `send`, `joint-moves` or `confirm-pay` task, and `homeBadge` is unchanged.
  - 23 December: Ada has a `confirm-pay` task; Ben has none; `homeFocus` for Ada leads with kind `pay`.
  - After `confirmPay` for Ada: her `send` task exists, the joint row has `waitingFor` "Ben's pay", and the lead is `moves`.
  - 24 December after Ben confirms: the real `joint-moves` task exists and no waiting row.
  - Both due the same day: both have `confirm-pay`, confirming one keeps the other's.
  - A one-adult household: the joint task appears when that adult confirms.
- [ ] **Step 2: Run** `npx vitest run src/domain/householdState.test.ts src/domain/homeFocus.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as above; `monthFunded` and `nowMonth` are unchanged.
- [ ] **Step 4: Run** `npx vitest run src/domain src/state`. Expected: PASS. Fix any existing test that assumed the 3-day lead by moving its `today`, not by weakening the rule.
- [ ] **Step 5: Commit** `feat: payday moves wait until pay is confirmed`.

### Task 5: Coming up shows each person's pay and a pay date you can change

**Mockup states:** `home.html?state=before`, `?state=date`, `?state=ben`.

**Files:** modify `src/domain/comingUp.ts` (replace the single `payday` row with one `kind: 'pay'` row per adult carrying `personId`, `date`, `editable` true only for `person`), `src/pages/ComingUp.tsx`; create `src/pages/PayDateSheet.tsx`; modify `src/pages/Home.tsx` to hold the sheet; test `src/domain/comingUp.test.ts`, `src/pages/Home.test.tsx`.

**Interfaces:** `ComingUpRow` gains `personId?: string; editable?: boolean` and `kind` gains `'pay'`. `PayDateSheet({ person, month, current, usual, onSave, onClose })` saves through `setPayDate` and says "Only for December. January goes back to the 28th." using the `usual` description from the income source's `payday.day`.

- [ ] **Step 1: Failing tests:** two pay rows, yours editable and the other's not; the row date follows an override; saving the sheet writes `payDates` and Coming up re-sorts; clearing the date restores the usual one; on Ben's Home (signed in as Ben) the pencil is on his row.
- [ ] **Step 2: Run** the two test files. Expected: FAIL.
- [ ] **Step 3: Implement** the rows, the quiet date button with the pencil icon (name it by its action: "Change your pay date for December, now Wednesday 23 December"), and the sheet using the shared `Sheet` and field components. Not a modal beyond the existing `Sheet` behaviour.
- [ ] **Step 4: Run** `npx vitest run src/domain/comingUp.test.ts src/pages/Home.test.tsx`. Expected: PASS.
- [ ] **Step 5: Critique loop, per [Visual loop](#visual-loop).** Compare `before`, `date` and `ben` at the three widths.
- [ ] **Step 6: Commit** `feat: change a pay date for one month from Coming up`.

### Task 6: The "Is your pay in?" card

**Mockup states:** `home.html?state=expected`.

**Files:** modify `src/pages/HomeNext.tsx` for `lead.kind === 'pay'`; `src/pages/Home.tsx` wires **Yes, it's in** to `confirmPay(current, month, personId, new Date(), signedIn)` and **Not yet** to `snoozePay`, each with an Undo toast; test `src/pages/Home.test.tsx`.

**Interfaces:** consumes `HomeLead` kind `pay` (Task 4) and `confirmPay`, `snoozePay` (Task 2).

- [ ] **Step 1: Failing tests:** on 23 December the card reads "Is your pay in?" with "Yes, it's in" and "Not yet"; "Yes, it's in" stores a confirmation attributed to the signed-in adult and the card is replaced by the moves card; "Not yet" removes the card and it returns on 24 December; Undo restores the card.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement.** The card is Home's one dark card; reuse the markup and classes of the existing lead cards, and add no new component.
- [ ] **Step 4: Run** `npx vitest run src/pages`. Expected: PASS.
- [ ] **Step 5: Critique loop** on `expected`.
- [ ] **Step 6: Commit** `feat: Is your pay in? card on Home`.

### Task 7: After confirming: moves, the waiting joint row, ready and funded

**Mockup states:** `home.html?state=confirmed`, `?state=waiting`, `?state=ready`, `?state=funded`. Build each in turn, with its own critique, in that order.

**Files:** modify `src/pages/HomeTasks.tsx` (render a task with `waitingFor` greyed, no chevron, no link, "Household · waiting for Ben's pay"), `src/pages/HomeNext.tsx` (the `moves` card today, "Your moves are done / Joint pot moves wait for Ben's pay on Thursday 24 December", "Joint pot moves are ready", "January is funded"); test `src/pages/Home.test.tsx`.

**Interfaces:** consumes `HouseholdTask.waitingFor` and the `moves` lead from Task 4. The "Do my transfers" button is not built here: until project 2 the moves card is today's `HomeMoves`.

- [ ] **Step 1 (for each of the four states): Failing test** with the mockup's wording and calendar, then **Run**, **implement**, **Run**, **Critique loop**, **Commit** `feat: Home <state>`.
- [ ] **Step 2: Whole-flow test** in `Home.test.tsx`: Ada confirms on the 23rd and ticks her moves, Ben sees the waiting row on the 23rd, Ben confirms on the 24th and the joint task appears for both, and the month shows funded once ticked.

### Task 8: Describe what shipped

**Files:** modify `README.md` (Home paragraph: no moves before pay is confirmed; the pay card; pay date for one month; Home follows the signed-in account), `docs/design/design-system.md` (payday card, Coming up, owner follows account), `docs/design/examples/README.md` (move the payday-flow rows from "proposal" to describing the app).

- [ ] **Step 1:** Edit the three documents to current behaviour only (no history, no plan). **Step 2:** `npm run check`; `node scripts/record-test-durations.mjs` if timings changed. **Step 3:** Commit `docs: describe payday you confirm`.

### Finish

- [ ] Whole-branch review by a fresh Opus reviewer at high effort, against the spec and this plan. Fix the real findings.
- [ ] `git push`, open the PR, `gh pr merge --auto --squash`, confirm it merged, then `wt-done north-planner payday-confirm`.
- [ ] Write the plan for project 2 against the code as it now is.

## Visual loop

Each UI step ends with the same loop. It is the point of building states one at a time.

1. Serve the app with the isolated browser setup and synthetic data, and put it in the state. Take screenshots at 1440×900, 2000 wide and 375×812 with Impeccable's `shot`.
2. Put each beside the mockup state (`docs/design/examples/payday-flow/home.html?state=…`, served on `localhost:5180`) at the same widths. Differences are bugs in the app unless the design doc says otherwise.
3. Run `/impeccable critique` on the state, with two Sonnet sub-agents for the review as in earlier design work. Take only findings that make the app match the mockup or break the design system's rules; a finding that would add an element is raised with the owner instead, and the mockup changes first.
4. Fix, re-shoot, repeat until the critique has nothing material. Then a fresh reviewer (Opus, high) reads the diff for the step before the next one starts.
5. Do not move to the next state with an open finding.
