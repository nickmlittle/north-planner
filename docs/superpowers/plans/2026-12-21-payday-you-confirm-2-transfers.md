# Payday you confirm: project 2, Do my transfers

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Run this in the `payday-transfers` worktree.

**Goal:** A full-screen funnel, opened from Home's dark card, that takes a person through their payday moves one at a time, then the joint pot moves as a list, and ends with the month funded.

**Architecture:** A pure model (`src/domain/transfersRun.ts`) built on the existing `paydayMonth` steps, so amounts, tick keys and saved ticks are the ones Payday and Plan already use. One new page, `TransfersFlow`, on its own route `?flow=transfers`, shown in an app shell without navigation. Home's payday card stops listing moves and opens the funnel.

**Tech Stack:** TypeScript, React, Vitest. No new stored fields, no version bump.

**Spec:** [2026-12-21-payday-you-confirm-design.md](../specs/2026-12-21-payday-you-confirm-design.md), section 2 and "Calls made after review". **Mockups:** [transfers.html](../../design/examples/payday-flow/transfers.html) `?step=1|2|3|done|joint|funded` is the source of truth for the funnel; [home.html](../../design/examples/payday-flow/home.html) `?state=confirmed|waiting|ready|funded` for the way in and out.

## Questions for the owner

**Answered 21 December 2026: the default for all eight.** The tasks below are written to those defaults.

1. **When do the joint pot moves open?** The spec disagrees with itself. Its Goals say once both have confirmed *and made theirs*; section 2 and the mockup say once both have *confirmed*. In the mockup Ada can make them while Ben's share hasn't been sent. Today's code opens them on confirmation, and only *says* what they wait for. **Default:** open on confirmation and can be ticked, but the line under the heading tells the truth, "Ready once Ben's £1,552.27 is sent", until it is. The alternative is to hold them until every share is ticked. *(Tasks 6, 8)*
2. **How do you undo one of your own moves?** The mockup has no Undo in the one-at-a-time screens, and **Back** onto a sent move offers **Sent it** again. On 21 December you decided that Home's last **Sent it** shows "£N sent" with **Undo**, but that list leaves Home in this project. **Default:** every **Sent it** in the funnel shows that toast, and Back onto a sent move shows "Sent 09:41" with **Next** and a quiet **Undo** in place of **Sent it** and **Skip**. *(Tasks 2, 4)*
3. **What does "What it's for" say?** The mockup has a sentence for each move ("Set aside for the tax bill"). North stores no such text. **Default:** "Your share of the household's January" for a send to a joint account; otherwise the plan items it pays for, largest first, "Charity, Road tax and 2 more"; no line when that would only repeat the pot's name. The alternative is a new note field on accounts and pots. *(Task 3)*
4. **Copy on the joint list?** Neither the spec nor the mockup has it. The design system gives every step still to make a **Copy**, and today's joint moves, on the Payday page, have it. **Default:** keep Copy by using the shared `MoveStep` row. *(Tasks 2, 6)*
5. **What does the second person see after their last move?** The mockup only draws "waiting for Ben's pay". Ben, who confirms last, finishes with the joint moves already open. **Default:** the same "Your moves are done" screen, "The joint pot moves are ready", with **Do the joint pot moves** as the main button and **Back to Home** quiet. *(Tasks 2, 5)*
6. **What if the joint moves are finished but someone's own aren't?** The mockup always ends "January is funded", but the spec and the code both need *every* step ticked. **Default:** "Joint pot moves are made", with "January is funded once Ben's moves are sent" (or "once your last 2 moves are sent"). *(Tasks 2, 7)*
7. **Your own move that needs the other person's money.** In the synthetic household Ada's £1,135.42 into Spending includes £436.70 that Ben sends, so on her payday she can't really make it. The mockup draws no such move. **Default:** it comes last, as a normal screen with one more fact, "Waiting for: Ben's £436.70"; she can skip it, and Home keeps "1 move left". *(Tasks 2, 3, 4)*
8. **Which figure ends the month?** The mockup says "Your £3,100 … in Joint", which is Ada's whole pay; it shows her sending £1,400 to Joint. Home, since project 1, adds up what you sent into every joint account (Joint and Joint Savings) and calls it "in Joint". You haven't confirmed that yet. **Default:** the funnel says exactly what Home says, from one shared function. *(Tasks 3, 7)*

### Calls I've made (say if you disagree)

- Home's **Payday details** link goes with the list it sat under; the mockup has neither. Plan still opens the Payday page.
- With none sent, the button reads **Sent all 6**, then **Sent the other 5** and **Sent the last one**, as Moves does. The mockup says "the other 6" from the start.
- Counts stay in digits ("3 moves"), as in project 1; the mockup spells them out.
- Two items are named before "and N more"; three or fewer are all named.
- **From** names the real account. It says "Your pay account" only when North doesn't know where the pay lands.
- Someone else's ticked move keeps its **Undo** (spec, mockup and code agree). The design system's "it isn't yours to untick" line changes to match.
- `?flow=transfers` opened before that person has confirmed goes to Home, which asks. A local-only device set to "Both of us" keeps using the Payday page for each person's moves, because it can't say whose screen this is.
- "As soon as he confirms it" becomes "as soon as it's confirmed", because North doesn't know anyone's pronouns.
- A progress segment fills for the move it stands for, so a skipped one stays empty.

## Global Constraints

- Money maths stays in `src/domain`. Preserve saved budgets, tick keys (`<person>:fund:<account>`, `<person>:move:<pot>`, `household:move:<pot>`) and deep links; `?flow=payday` keeps working and the Payday page is unchanged.
- The funnel is not a modal and never traps: **Close** always returns to Home with ticks kept. It has no navigation and no dark card (the One Joinery Rule).
- No new element to answer a critique finding: match the mockup, compare side by side. If a state needs something undrawn, the mockup changes first. A fix to a component lands in every example, state and the design system's rule for it.
- One column, 640px wide on desktop. Actions stack on the phone and sit in a row from 768px. Dates in full ("23 December"). Tap targets at least 44px.
- On-screen words pass `src/copy.vocabulary.test.ts`. "Send" is for transfers; a move inside your own account is "Move … to your Spending".
- Check layout at 1440×900, 2000 wide and 375×812 in the isolated browser setup (README, "For browser checks") with synthetic Ada and Ben data. Never open the production tab or real figures.
- Stage named paths and inspect the diff. Run `npm run check` before pushing. After adding or splitting slow tests run `node scripts/record-test-durations.mjs`. Squash auto-merge after opening the PR; confirm the merge.

## Out of scope: project 3

What you owe, usual covers and the clear-down are not built. When comparing with `home.html`, ignore:
- the line under **Yours**, "£212.40 to send to Joint for your Amex spending" or "Nothing needed from you" (`.owes`), which shows in **every** state;
- `?state=cover`, "Usual cover for …" and **Change the usual cover** in the Find sheet;
- the done card folding away (`.next--done.is-clearing`).

`transfers.html` draws nothing from project 3.

## Follow-ups from project 1

**Folded in:** pages still reading `devicePerson`, the overstated `transferPerson.ts` header and the PaydayFlow test that passes without its fix (Task 1); the joint card's `meta.replace` and the missing funded-wording tests (Task 3); the unbounded `while` in the payday test and `text-wrap: pretty` on the card's line (Task 8).

**Left out, because this project doesn't touch them:** raw labels in conflict review; the server validator; `focusBehindDone` for pay and funded leads; `unlockedBy` for someone confirmed only by an old tick; the "both" device's pay row opening Payday with no confirm control; Undo of **Not yet** across devices; impossible dates in `setPayDate`; the duplicated ordinals in `comingUp`; the weak ready-state cover test; and the spec's stale "It's a different amount" line, which is yours to confirm.

## Review Focus

- **Both people tick the same joint move.** The first record stands: a second tick neither changes who made it nor when, and undoing "Sent the other N" removes only what that press ticked. Task 3.
- **The plan changes after a move was sent.** The screen asks for the difference, not the whole amount again. Tasks 3, 4.
- **Reload, or the phone drops the app while you're in the bank.** It opens on the first move not sent, in the same month, even after the month turns. Tasks 3, 4.
- **The other device ticks or undoes the move on screen.** The screen stays on that move and shows its new state; it never jumps or ticks a different one. Task 4.
- **A save fails or conflicts while the navigation is hidden.** The save notice still shows above the funnel. Task 4.

## File Structure

- Create `src/domain/jointGate.ts` (+ test): whose pay the joint moves wait for, moved out of `householdState.ts`.
- Create `src/domain/transfersRun.ts` (+ test): the funnel's model. Pure; reads `paydayMonth`.
- Create `src/pages/TransfersFlow.tsx`, `src/pages/TransfersFlow.css` (+ `TransfersFlow.test.tsx`): the page and its four screens.
- Create `src/components/ui/Seal.tsx`, `Seal.css`: the drawn tick, moved out of `HomeNext.tsx` and `Home.css` because pages load their own CSS.
- Modify `src/state/transferPerson.ts`, `navigation.ts`, `targets.ts`, `documentTitle.ts`; `src/App.tsx`, `src/components/AppLayout.tsx`, `src/styles.css`.
- Modify `src/domain/householdState.ts`, `homeFocus.ts`, `sectionsModel.ts`; `src/pages/Home.tsx`, `HomeNext.tsx`, `Home.css`. Delete `src/pages/HomeMoves.tsx`.
- Modify `transfers.js`, `README.md`, `docs/design/design-system.md`, `docs/design/examples/README.md`.

Tests use `docs/fixtures/plan-transfers-baseline.json` with `payDates: { '2027-01': { ada: '2026-12-23', ben: '2026-12-24' } }`. For January 2027 its steps are:

| Whose | Steps, in plan order (pence) |
| --- | --- |
| Ada | `ada:fund:joint` 221545, `ada:fund:saving` 70475, `ada:fund:ada` 69872, `ada:move:ada-spend` 113542 (waits for `ben:fund:ada` 43670), `ada:fund:ben` 81074 |
| Ben, into joint accounts | `ben:fund:joint` 155227, `ben:fund:saving` 78448 |
| Joint | `household:move:bills` 96558, `:groceries` 32547, `:holidays` 158636 (Monzo Joint), `:emergency` 148923 (Monzo Joint Savings) |

---

### Task 1: Every page follows the signed-in account

**Files:** modify `src/state/transferPerson.ts`; `CheckPots.tsx:64`, `MovesPage.tsx:57`, `PayPage.tsx:81`, `PlanPage.tsx:35`, `QuestionsPage.tsx:33`, `SortPage.tsx:59`, `SortSheet.tsx:156`, `SpendingRecordView.tsx:66`, `SpendingTrend.tsx:67`, `TopUpPicker.tsx:59`, `Home.tsx:137`, `PaydayFlow.tsx:64` (all in `src/pages`); `src/state/navCounts.ts:24`. Test `PaydayFlow.test.tsx:297`, `CheckPots.test.tsx`, `MovesPage.test.tsx`.

**Interfaces:**
- Produces `useViewerPerson(adultIds: readonly string[]): string` in `transferPerson.ts`: `viewerPerson(useSharedEditing()?.adultId, useStoredTransferPerson(), adultIds)`.
- `settings/OnThisDevice.tsx` and `settings/signedIn.ts` keep `devicePerson`: they are about the device's own choice.

- [ ] **Step 1: Failing tests.** `CheckPots`: signed in as Ben with `north.transferPerson` set to `ada`, the page shows Ben's own accounts first and Ada's as one line. `MovesPage`: in the same setup, the Pots panel puts pots in Ben's accounts under "Yours" and a tick is stored with `by: 'ben'`. Strengthen `PaydayFlow` "follows the signed-in adult over a different device choice" by asserting **Your pay** lists `Send £1,796.27 to Monzo Joint`; confirm it fails when line 64 is put back to `devicePerson`.
- [ ] **Step 2: Run** `npx vitest run src/pages/CheckPots.test.tsx src/pages/MovesPage.test.tsx src/pages/PaydayFlow.test.tsx`. Expected: the two new tests FAIL.
- [ ] **Step 3: Implement** the hook and use it at every site above. Correct the file's header comment to say that every page follows the signed-in adult, and the device choice is the local-only fallback.
- [ ] **Step 4: Run** `npx vitest run src/pages src/state`. Expected: PASS. `git grep -n "devicePerson(" -- src/pages` lists only the two settings files.
- [ ] **Step 5: Commit** `fix: every page follows the signed-in account`.

### Task 2: Draw the states the mockup lacks

**Files:** modify `docs/design/examples/payday-flow/transfers.js`, `transfers.html` (its comment), `index.html`, and `flow.css` only if a drawn state needs it.

- [ ] **Step 1: Add, with the wording from the questions as answered:** `?step=sent` (Back onto a sent move: "Sent 09:41", **Next**, **Undo**); `?step=needs` (a move with the "Waiting for" fact); `?step=doneready` (your moves done, joint ready); `?step=made` (joint made, January not funded). On `?step=joint`: Copy on each row to make, "Made by Ben" with **Undo** on one, and the **Sent all 6** wording. Use existing classes and tokens.
- [ ] **Step 2: Check** all ten steps at the three widths, and that `1|2|3|done|funded` look as they did.
- [ ] **Step 3: Commit** `docs: draw the transfers states the build needs`, then **show the owner the new states and wait for a yes** before Task 4. Task 3 can go ahead meanwhile.

### Task 3: The funnel's model

**Files:** create `src/domain/jointGate.ts`, `src/domain/transfersRun.ts` and tests; modify `src/domain/householdState.ts` (`paydayTasks`, `HouseholdTask`), `src/domain/homeFocus.ts` (`fundedFact`, joint lead).

**Interfaces:**
- `jointGate.ts`: `jointWaitingOn(document, month, today, behind?: ReadonlySet<string>): string[]`, the adults still to confirm. It is the `states` rule now inside `paydayTasks` (only people with a pay date and steps of their own that aren't behind), and `paydayTasks` calls it. `behind` defaults to the keys from `paydayMonths(document, today).older`.
- `HouseholdTask` gains `moves?: { count: number; pence: number }`, set on `joint-moves`. The joint lead's fact reads it: "4 moves, £4,366.64", without `.00` on whole pounds. No `meta.replace`.
- `transfersRun.ts`:
  - `transfersRun(document, month, personId, today): { yours: PaydayStepLine[]; joint: PaydayStepLine[] }`: steps from `paydayMonth`, without those behind us; `yours` has steps with `waitingOn` last.
  - `resumeAt(steps): string | undefined`: `nextStepOf(steps)?.id`, else the first `stepOpen`, else undefined.
  - `leftOf(steps): { count: number; pence: number }`: open steps, and the sum of `max(amount - (changedFrom ?? 0), 0)`.
  - `purposeOf(document, month, step): { kind: 'share' } | { kind: 'items'; names: string[] } | undefined`: `share` for a send into an account with more than one owner; otherwise the item names in the matching `buildTransferInstructions` breakdown (same person and destination), largest first; undefined when the only name is the destination's.
  - `transfersEnd(document, month, personId, today): { funded: boolean; yoursLeft: number; joint: 'none' | 'waiting' | 'ready' | 'made'; waitingOn: string[]; othersLeft: string[] }`. `othersLeft` is the other adults with open steps.
  - `tickSteps(document, month, steps: readonly { id: string; amount: number }[], now: Date, by?: string): { document: BudgetDocument; ticked: string[] }`: skips a step already ticked at that amount; stores through `setStepTick`.
  - `undoSteps(document, month, ticked: readonly string[], at: string, before: Readonly<Record<string, StepTick>>): BudgetDocument`: restores each step whose tick still has that `at`, through `restoreStepTick`.
  - `fundedWords(document, month, personId, today): { shares: string; nextPay?: string }`: moved from `homeFocus`, which joins them with " · next payday …" exactly as now.

- [ ] **Step 1: Failing tests.**
  - `transfersRun` for Ada: ids in order `ada:fund:joint, ada:fund:saving, ada:fund:ada, ada:fund:ben, ada:move:ada-spend`.
  - `resumeAt` with `ada:fund:joint` ticked is `ada:fund:saving`; with only the waiting move open it is `ada:move:ada-spend`; with all ticked, undefined.
  - `leftOf` for Ada is `{ count: 5, pence: 556508 }`; with `ada:fund:joint` ticked at 200000 it is `{ count: 5, pence: 356508 }`.
  - `purposeOf`: `ada:fund:joint` is `share`; `ada:move:ada-spend` is `['Charity', 'Road tax', 'Parking', 'Subscriptions']`.
  - `jointWaitingOn`: `['ben']` with only Ada confirmed, `[]` with both; `[]` in a one-adult household once they confirm.
  - `transfersEnd`: joint and Ada's steps ticked, Ben's not, gives `{ funded: false, joint: 'made', othersLeft: ['ben'] }`; every step ticked gives `funded: true`.
  - `tickSteps` by Ada over a move Ben ticked at the same amount leaves `by: 'ben'` and his `at`, and leaves it out of `ticked`; `undoSteps` then keeps Ben's tick; undoing a re-sent changed step puts back its earlier tick.
  - `fundedWords`: no sends of your own gives "Ben's share is in Joint"; no known next pay gives no `nextPay`.
- [ ] **Step 2: Run** `npx vitest run src/domain/transfersRun.test.ts src/domain/jointGate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** No figure is worked out that `paydayMonth` or the instructions don't already give.
- [ ] **Step 4: Run** `npx vitest run src/domain`. Expected: PASS, with every existing funded and joint wording test unchanged.
- [ ] **Step 5: Commit** `feat: the model behind Do my transfers`.

### Task 4: The route, the frame and one move at a time

**Mockup states:** `transfers.html?step=1`, `2`, `3`, `sent`, `needs`.

**Files:** create `src/pages/TransfersFlow.tsx`, `.css`, `.test.tsx`; modify `navigation.ts` (`Flow`, `flows`), `targets.ts`, `documentTitle.ts`, `SectionTarget` in `sectionsModel.ts:428`, `App.tsx`, `AppLayout.tsx`, `styles.css`; test `navigation.test.ts`, `targets.test.ts`, `App.routes.test.tsx`.

**Interfaces:**
- `SectionTarget` gains `{ flow: 'transfers'; month: string; joint?: true }`. `targetLocation` turns `joint` into `person: 'household'` (the existing `HOUSEHOLD` key), so the link is `?view=flow&flow=transfers&month=2027-01[&person=household]` with no new parameter. With no month, App uses `paydayMonths(document, today).live.month`.
- `AppLayout` gains `bare?: boolean`: no `PlannerHeader`, no space kept for a sidebar or tab bar; the skip link and `<main>` stay. The save notice still renders above the page. No `HomeBack` on this flow: Close replaces it.
- `TransfersFlow({ document, setDocument, month, joint, today, onClose, onPayday, onJoint })`. `onClose` is `history.back()` when Home opened it, else Home, replacing the entry. `onPayday` replaces with `?flow=payday`. `onJoint` replaces with the joint link, keeping history state, so Close still returns to Home.
- On opening, once: no single viewer calls `onPayday`; `payState` not `'confirmed'` calls `onClose`. It isn't checked again, so an Undo elsewhere doesn't throw anyone out mid-move.

**Behaviour:** the position is a step id, starting at `resumeAt`. The order is fixed on opening. **Sent it** ticks (`by` the signed-in adult, else the viewer), goes to the next move and shows the toast "£2,215.45 sent" with **Undo**. **Skip for now** (**Skip to the end** on the last) and **Back** only move. After the last, the done screen. The three lines "Send / £2,215.45 / to Monzo Joint" are one `h1`, focused on each change, so a screen reader hears them together; the count is announced. Copy uses `useStepCopy` with its own line, "£2,215.45 copied" or "Couldn't copy". Facts are From, What it's for and, when they apply, Waiting for ("Ben's £436.70") and Changed ("£2,000.00 already sent"), where the amount shown and copied is `copyPenceOf`. A netted send keeps Payday's sentence as its What it's for.

- [ ] **Step 1: Failing tests** in `TransfersFlow.test.tsx`: opens on "Send £2,215.45 to Monzo Joint", "Your moves · 1 of 5"; **Sent it** stores `ada:fund:joint` at 221545 with `by: 'ada'` and shows £704.75; the toast's **Undo** removes that tick; **Skip for now** and **Back** store nothing; Back onto a sent move shows **Next** and **Undo**, not **Sent it**; unmounting and rendering again with the saved document opens on the first open move; ticked at 200000, the first screen asks for £215.45 and says £2,000.00 is already sent; the last screen names Ben's £436.70; a new `document` in which the current move is ticked keeps the same move on screen, as sent.
  In the route tests: the link parses and round-trips with its month and `person=household`; there is no `navigation` landmark; **Close** goes to `view=home` with ticks kept, both from Home and opened cold; unconfirmed pay goes to Home; a "both" device goes to `flow=payday`; a failed save shows its notice; the title is "Do my transfers · North" ("Joint pot moves · North" for joint).
- [ ] **Step 2: Run** `npx vitest run src/pages/TransfersFlow.test.tsx src/state src/App.routes.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Port the `.funnel-*` rules from `flow.css` to `TransfersFlow.css` on the app's tokens, scoped under `.north-foundation`. From 768px the shell clips its height, so the page must scroll itself. Buttons, card and toast are the shared ones.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Critique loop, per [Visual loop](#visual-loop),** on `1`, `2`, `3`, `sent` and `needs`.
- [ ] **Step 6: Commit** `feat: Do my transfers, one move at a time`.

### Task 5: Your moves are done

**Mockup states:** `transfers.html?step=done`, `doneready`.

**Files:** create `src/components/ui/Seal.tsx`, `Seal.css` and export it; modify `HomeNext.tsx`, `Home.css` (use it, same look), `TransfersFlow.tsx`, `.css`; test `TransfersFlow.test.tsx`.

**Interfaces:** consumes `transfersEnd`. Produces `Seal({ className?: string })`, which draws itself and stays still under reduced motion.

- [ ] **Step 1: Failing tests:**
  - All sent, Ben unconfirmed: heading "Your moves are done"; the line "Joint pot moves wait for Ben's pay on Thursday 24 December. They'll be on Home as soon as it's confirmed."; five rows say "Sent"; the last row is "Joint pot moves", "Waiting for Ben's pay"; the button is **Back to Home**. Once his date has passed, the date is dropped, as on Home.
  - Two skipped: "2 of your moves are still to send", "Skipped ones stay on Home.", those rows say "To send". One skipped: "1 of your moves is still to send".
  - Both confirmed: "The joint pot moves are ready.", and **Do the joint pot moves** calls `onJoint`.
  - No joint moves in the plan: no joint row and no line about them. Your last move funding the month goes to the funded screen instead.
  - Focus lands on the heading.
- [ ] **Step 2: Run** `npx vitest run src/pages/TransfersFlow.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Correct the mockup's "as soon as he confirms it" in the same commit.
- [ ] **Step 4: Run** it with `src/pages/Home.test.tsx`. Expected: PASS.
- [ ] **Step 5: Critique loop** on `done` and `doneready`, and re-shoot Home's done cards to show the seal didn't change.
- [ ] **Step 6: Commit** `feat: Your moves are done`.

### Task 6: The joint pot moves

**Mockup state:** `transfers.html?step=joint`.

**Files:** modify `TransfersFlow.tsx`, `.css`; export `sendAll` from `MovesPage.tsx` into `src/pages/spendingFormat.ts` as `sentAllLabel(left: number, total: number)`; test `TransfersFlow.test.tsx`.

**Interfaces:** consumes `transfersRun().joint`, `tickSteps`, `undoSteps`, `jointWaitingOn`, `MoveStep`. When `jointWaitingOn` isn't empty on opening, it calls `onClose`.

**Behaviour:** heading "Joint pot moves", count "Joint pot moves · 0 of 4". The line under it: "Ready once Ben's £1,552.27 is sent" while a share is unsent (amounts from the steps' `waitingOn`, "your" for the viewer's own); otherwise "Out of Joint, into each pot. Ben's pay and yours are both in, so either of you can make these." Each row is a `MoveStep` reading "£965.58 to Bills". With more than one joint account, each account's rows sit under its name in the shared `pot-group` label, and the line says "Out of your joint accounts". One adult: "Out of Joint, into each pot."

- [ ] **Step 1: Failing tests:** four rows in two groups; **Sent it** on Bills stores `household:move:bills` with `by: 'ada'`, and the row shows **Undo**; a move ticked by Ben says "Made by Ben" and its **Undo** clears it; **Sent all 4**, then after one **Sent the other 3**, then **Sent the last one**; it leaves Ben's tick as it was; its toast "3 moves sent" has an **Undo** that restores only those three; with Ben's sends unticked the line names his £1,552.27 and £784.48 and the rows can still be ticked; reopening shows the ticks as saved.
- [ ] **Step 2: Run** `npx vitest run src/pages/TransfersFlow.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Compute the open steps inside the `setDocument` update, from the latest document, so a tick that has just arrived from Ben isn't overwritten.
- [ ] **Step 4: Run** it with `src/pages/MovesPage.test.tsx`. Expected: PASS.
- [ ] **Step 5: Critique loop** on `joint`, including four rows at 375 wide with "Copied" showing.
- [ ] **Step 6: Commit** `feat: the joint pot moves in Do my transfers`.

### Task 7: January is funded, or nearly

**Mockup states:** `transfers.html?step=funded`, `made`.

**Files:** modify `TransfersFlow.tsx`; test `TransfersFlow.test.tsx`.

**Interfaces:** consumes `transfersEnd` and `fundedWords`.

- [ ] **Step 1: Failing tests:** ticking the last joint move with every other step ticked shows "January is funded" and "Your £2,920.20 and Ben's share are both in Joint, and the joint pot moves are made. Next payday is Thursday 28 January."; the figure equals the one on Home's funded card for the same document; with Ben's own moves open it shows "Joint pot moves are made" and "January is funded once Ben's moves are sent."; with two of yours open, "once your last 2 moves are sent."; **Undo** in the toast returns to the list; **Back to Home** calls `onClose`; opening the link for a month already funded shows this screen, not an empty list; no next pay known leaves the last sentence out.
- [ ] **Step 2: Run** `npx vitest run src/pages/TransfersFlow.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Leave out "and the joint pot moves are made" when the plan has none.
- [ ] **Step 4: Run** it. Expected: PASS.
- [ ] **Step 5: Critique loop** on `funded` and `made`.
- [ ] **Step 6: Commit** `feat: January is funded ends Do my transfers`.

### Task 7b: Coming back to the app loads the latest shared budget

The owner asked for this on 21 December 2026. It is part of the same PR as Do my transfers.

**Why:** in a shared household, one person's ticks reach the other's open app only on a reload or **Refresh budget** in Settings. With the joint pot moves list open, Ada can be asked to send £965.58 that Ben has already sent.

**Files:** modify `src/state/useSharedHouseholdBudget.ts` (`resume`); test `src/state/useSharedHouseholdBudget.test.ts(x)` and one test through the app in `src/App.shared.test.tsx`; README where it describes shared budgets, if it says when changes arrive.

**Behaviour**
- On `focus`, `visibilitychange` to visible, and `online`, after `verify()` passes: when nothing is unsaved or unresolved (not dirty, held, rejected, in flight, and no attempt), read the latest budget and adopt it, through the existing `establishLatest` / `see` / `reconcile` / `adopt` path. No second way to replace the document.
- With unsaved work, an attempt, a hold or a rejection, behaviour is exactly as today. An unsaved edit is never replaced.
- An edit made while the read is in flight is kept. It goes through `reconcile` as it does today.
- An older or equal revision changes nothing: no `editVersion` bump, no re-render of open forms, no lost focus.
- `focus` and `visibilitychange` usually fire together: one read, not two. A later return reads again.
- A failed read keeps the budget on screen, and reports only what `verify` failing already reports today.
- Nothing is written to the server or to local storage by a clean return.
- The local and per-account cloud stores don't change. No polling, no live channel, no new UI, no new stored field.

**Tests, failing first**
- A clean editor adopts a newer revision on focus, on becoming visible and on reconnect; hidden does nothing.
- Focus and visibilitychange together make one read; a second return makes another.
- Unsaved, uncertain, held and rejected work each stay on screen and in storage, and no read replaces them.
- An edit made during the read survives, and the outcome is the one a conflict gives today.
- Equal revision: same document object, same `editVersion` (an open form's `applyFromBase` still applies).
- A failed read keeps the document; access lost on return behaves as today.
- Through the app: Ada has the joint pot moves open, Ben's tick on Bills is saved on the server, the window regains focus, and the row says "Made by Ben" with no **Copy** or **Sent it**.
- Every existing store test passes unchanged. "checks access on reconnect before retrying, without replacing the open budget" covers an unresolved save, so it still holds.

**Commit:** `feat: coming back to the app shows the latest shared budget`.

**Added during the build:** once a return adopts a newer budget, a form or Undo made against the older one no longer conflicts, so it could silently replace the other person's change. Every form therefore submits from the base it opened on, every Undo restores only its own record while that record is still what its press wrote, and a tap on a row that has just moved waits half a second.

### Task 8: Home hands over to the funnel

**Mockup states:** `home.html?state=confirmed`, `waiting`, `ready`, `funded` (without the project 3 parts listed above).

**Files:** modify `src/domain/homeFocus.ts`, `src/domain/sectionsModel.ts:460`, `src/pages/HomeNext.tsx`, `Home.tsx`, `Home.css`; delete `src/pages/HomeMoves.tsx` and its styles; test `homeFocus.test.ts`, `sectionsModel.test.ts:296`, `Home.test.tsx`, `App.links.test.tsx`.

**Interfaces:**
- The `moves` lead becomes `{ kind: 'moves'; month: string; left: { count: number; pence: number }; started: boolean; joint?: string; settled?: string }`. `joint` is "joint pot moves wait for Ben's pay". `settled` is the done card's line: today's `settled` text, else "Waiting for Ben's moves." `moves`, `waiting` and `closes` go, and `HomeMove` stays internal.
- `sectionTarget` for `joint-moves` returns `{ flow: 'transfers', month, joint: true }`. `send` still returns the Payday page: only a "both" device shows it as a task.
- `HomeNext` loses `onSent` and `onUndo` and gains `onTransfers: (month: string) => void`, which Home sends to `{ flow: 'transfers', month }`.

- [ ] **Step 1: Failing tests.**
  - Confirmed: heading "Your pay is in", line "5 moves, £5,565.08 · joint pot moves wait for Ben's pay", and **Do my transfers** opens `{ flow: 'transfers', month: '2027-01' }`. No list, no **Sent it**, no **Payday details**.
  - Part-way: "1 move left, £1,135.42 · joint pot moves wait for Ben's pay". With Ben confirmed, no joint clause.
  - Done, Ben confirmed but not finished, joint moves made: "Your moves are done", "Waiting for Ben's moves."
  - Ready: **Do the joint pot moves** opens `{ flow: 'transfers', month: '2027-01', joint: true }`.
  - The other to-dos still fold behind one line while moves are left.
  - A "both" device's "Bea's moves" still opens `flow=payday&person=b`.
- [ ] **Step 2: Run** `npx vitest run src/domain/homeFocus.test.ts src/domain/sectionsModel.test.ts src/pages/Home.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Delete the last-tick toast from `Home.tsx` with its test; Task 4 tests its replacement. Add `text-wrap: pretty` to `.home-next__meta`.
- [ ] **Step 4: Rewrite the two-sided payday test** as one run through `App` in `App.links.test.tsx`: Ada confirms, sends her moves in the funnel and closes; Ben confirms, sends his, takes **Do the joint pot moves** and presses **Sent all 4**; both Homes say "January is funded"; the Payday page shows the same ticks. Loop over the known steps, never `while`.
- [ ] **Step 5: Run** `npx vitest run src`. Expected: PASS.
- [ ] **Step 6: Critique loop** on the four Home states, then walk the whole flow once at 375×812: Home, funnel, Close part-way, back in, done, Home.
- [ ] **Step 7: Commit** `feat: Home opens Do my transfers`.

### Task 9: Describe what shipped

**Files:** `README.md` (Home paragraph: the card opens Do my transfers; one line on the funnel), `docs/design/design-system.md` (Payday steps: the Home list, the toast's new place, Undo on someone else's move; "Payday on Home" current behaviour; the Home states table; a short "Do my transfers" section after "Payday page"), `docs/design/examples/README.md` and `payday-flow/index.html` (the funnel is built; the new steps; what remains a proposal).

- [ ] **Step 1:** Edit to current behaviour only, no history and no plan. **Step 2:** `npm run check`; `node scripts/record-test-durations.mjs` if timings changed. **Step 3:** Commit `docs: describe Do my transfers`.

### Finish

- [ ] Whole-branch review by a fresh Opus reviewer at high effort, against the spec, the answers above and this plan. Fix the real findings.
- [ ] `git push`, open the PR, `gh pr merge --auto --squash`, confirm it merged, then `wt-done north-planner payday-transfers`.
- [ ] Update the project 1 follow-ups memory note with what this closed, and write the plan for project 3 against the code as it then is.

## Visual loop

Each UI task ends with the same loop, one state at a time.

1. Serve the app with the isolated browser setup. Load `/scripts/baseline-seed.html`, set the day with `?today=2026-12-23` (or `-24`), and put the state in `north.budget.v3` in that origin's local storage: `payDates`, `payConfirmations` and `ticks` for `2027-01`. Set `north.transferPerson` to `ada` or `ben`. Take screenshots at 1440×900, 2000 wide and 375×812 with Impeccable's `shot`.
2. Put each beside its mockup state (served on `localhost:5180`, see `docs/design/examples/README.md`) at the same widths. Differences are bugs in the app unless this plan or the design system says otherwise. Names, amounts and the number of moves differ because the households do; the project 3 parts are ignored.
3. Run `/impeccable critique` on the state, with two Sonnet sub-agents. Take only findings that make the app match the mockup or break the design system's rules; one that would add an element goes to the owner, and the mockup changes first.
4. Fix, re-shoot, and repeat until nothing material is left. Then a fresh reviewer (Opus, high) reads the task's diff before the next task starts.
5. Do not move to the next state with an open finding.
