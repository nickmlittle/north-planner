# Payday you confirm: project 3, What you owe, and usual covers

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Run this in the `payday-owes` worktree.

**Goal:** Each adult's section on Home says what they still have to send for the Amex, a short pot's usual cover is one tap in Find, and the covered card clears itself away when nothing is left to do.

**Architecture:** A pure `owes` model reads the open rows of `movesModel` and adds nothing of its own. The usual cover is one optional field on the pot's existing tracking record, read through a tolerant getter. Find keeps `TopUpPicker` for everything it does now and gains a one-tap layout beside it. The clear-down is a timer in `HomeNext` over the covered card Home already has.

**Tech Stack:** TypeScript, React, Vitest, plain CSS. One new optional stored field, no version bump, no database change.

**Spec:** [2026-12-21-payday-you-confirm-design.md](../specs/2026-12-21-payday-you-confirm-design.md), section 3 and "Calls made after review". Where they disagree, the calls win. **Mockup:** [home.html](../../design/examples/payday-flow/home.html), every state for the owes line and `?state=cover` for Find and the clear-down.

## Contradictions and open questions

Each has a default, and the tasks are written to the defaults.

1. **What does the owes line say when nothing is owed?** The mockup says "Nothing needed from you for December's spending", but the call is that it covers everything outstanding, not one month. **Default:** "**Nothing needed from you** for Amex spending". *(Tasks 1, 3)*
2. **Do covers you've recorded count?** The call says the line includes "any covers they've recorded, as Moves counts it". In the app, recording a cover means the money has already moved, and Moves lists no covers. **Default:** Moves' own figures and nothing else, so a recorded cover adds nothing. *(Task 3)*
3. **What if you owe something and Amex rows are still unsorted?** The call covers only the "nothing" case. **Default:** the amount alone, since Home already lists the sorting as a to-do. *(Task 3)*
4. **What makes it "so far"?** The call says unsorted rows. Rows in Waiting are unsorted too, and with card spending not uploaded yet North can't say nothing is needed. **Default:** "Nothing needed so far" in all three cases. The second line counts unsorted rows, waiting ones included; with only an upload missing there is no second line, because the section already says so. *(Task 3)*
5. **What if money is due back to you?** Not in the spec. Moves lists it under "Back to". **Default:** with nothing to send, "**£12.50 to come back** to you from Monzo Joint", opening Moves. With both, the line gives what you send and Moves shows the rest. *(Tasks 1, 3)*
6. **Where is a usual cover set, and for which pots?** **Default:** the pot's edit form in Settings › Accounts & pots, for Bills and savings pots only. Tracked pots go "over", not "short", and have no Find, so the setting would do nothing there. *(Task 6)*
7. **What does "Change the usual cover" do?** The mockup's button does nothing. **Default:** it turns the sheet to one select, "Usual cover for Subscriptions", with **Save** and **Cancel**, then returns to Find. *(Tasks 1, 5)*
8. **What if the usual cover holds too little, or you want to split it?** One tap can't do either. **Default:** when North knows it holds less than the amount, Find is today's picker with the usual cover first, tagged and chosen, so the amount can be lowered and the rest found elsewhere. *(Task 5)*
9. **Is there a Copy in the one-tap Find?** The mockup has none, but your rule about holding a copied amount needs one, and every other move has one. **Default:** add **Copy £37.55** under the instruction, in the mockup first. *(Tasks 1, 5)*
10. **Where does Undo go when the card clears after two seconds?** The app's covered card has Undo; the mockup's has none. **Default:** a card that will clear shows no Undo, and a toast carries it for 8 seconds. A card that stays keeps its Undo. *(Task 7)*
11. **What counts as "nothing left to do"?** **Default:** what would lead Home behind the card is "Nothing needs you today". If anything else would lead, the covered card stays until you leave Home, as now. *(Task 7)*
12. **Should the covered pot's row say "Bills covered it with £37.55"?** Only the mockup does. **Default:** no; the row keeps the words it works out from the balance. *(Task 1 changes the mockup)*

### Calls I've made

- The line names the account as Moves does ("Monzo Joint"). The mockup's "Joint" is only its shorter example name.
- No line without a second adult, or when the card isn't paid from a household pot: nothing is owed to the household. A section that would be empty isn't created just to say nothing is needed, but is when something is owed.
- On a device set to both of you, each adult's section has its own line: "**Nothing needed from Ben** for Amex spending", "**£212.40 to send** to Monzo Joint for Ben's Amex spending".
- The owes line doesn't change a section's status.
- A pot with no usual cover keeps today's Find, with nothing added.
- A usual cover pointing at a pot that's gone, at itself or at the Amex pot is ignored, never an error. Deleting a pot clears it from pots that used it, and the confirmation says so; it doesn't block the delete.
- Sources say the same facts in both Finds ("£214.00 now, £176.45 after", and whose money when it's the other side's), so the mockup drops its "Household ·".

## Global Constraints

- Money maths stays in `src/domain`. The owes line reads the same figures as Moves and never recalculates them.
- Covering always takes a tap. North never records a cover by itself.
- While Find is open, if the other person tops up the pot, show the amount still needed. Once an amount is copied or a move started, keep the amount shown and record that.
- Existing saved budgets stay valid. The new field is optional and passes both the app's and the server's validators. No database change.
- New forms submit from the budget they opened on (`useFormEdit`), Undo removes only its own record, and a press records the amount shown.
- Preserve saved budgets, tick keys and deep links. Reuse shared UI controls, vocabulary and CSS tokens.
- Match the mockup; no new element to answer a critique finding. A state the mockup lacks is drawn there first.
- Tap targets at least 44px. On-screen words pass `src/copy.vocabulary.test.ts`. Never assume pronouns.
- Check layout at 375×812, 1440×900 and 2000 wide with synthetic Ada and Ben data. Never open the production tab or real figures.
- Stage named paths and inspect the diff. `npm run check` before pushing.

## Out of scope

The spec's "Later" list; the held-as-draft tick and the `removeCard` bug, which get their own PRs; the other follow-ups from projects 1 and 2.

## Review Focus

- **The other person covers the pot while Find is open and nothing is copied.** Find gives way to the pot's own answer, "Covered", rather than offering £0. Task 4.
- **The amount changes just as "I've moved" is tapped, or the card's Find is double-tapped.** The press is ignored for half a second after what it says changes or appears. Task 5.
- **The usual cover's pot is deleted, or its account gains a main pot.** Find falls back to the plain picker, or shows that main pot. Tasks 2, 5.
- **Something new needs doing during the two seconds.** The card stays, with its Undo. Task 7.
- **Undo after the card has cleared.** The pot is short again and leads Home. Task 7.

## File Structure

- `src/domain/usualCover.ts` (+ test): read and save a pot's usual cover.
- `src/domain/owes.ts` (+ test): what a person still has to send for the Amex, from `movesModel`.
- `src/pages/OwesLine.tsx` (+ test): that, in words. Styles in `Home.css`.
- `src/pages/SourceOption.tsx`: one source as a radio, moved out of `TopUpPicker` so both Finds share it.
- `src/pages/UsualCoverFind.tsx` (+ test): the one-tap Find, and `UsualCoverForm` for changing it.
- Changed: `cardTracker.ts` (the field), `potRemoval.ts`, `homeSections.ts`, `HomeSection.tsx`, `PotSheet.tsx`, `TopUpPicker.tsx`, `AccountsAndPots.tsx`, `Home.tsx`, `HomeNext.tsx`, `Home.css`, the validation corpus, the mockup and docs.

---

### Task 1: Draw the states the mockup lacks

**Files:** Modify `docs/design/examples/payday-flow/home.js`, `home.html`, `flow.css`. No app code.

- [ ] **Step 1: Owes line.** Nothing owed reads `<strong>Nothing needed from you</strong> for Amex spending`. Add `?state=sofar` ("Amex rows to sort"): on Monday 21 December, CLOCK icon, `<strong>Nothing needed so far</strong>`, and under it in `.supporting`, aligned with the text, "4 Amex rows are still to be sorted". Add `?state=back` ("Money coming back"): a link to Moves, CLOCK icon, `<strong>£12.50 to come back</strong> to you from Joint`.
- [ ] **Step 2: Find.** Under "Move it in your banking app, then record it here." add a quiet **Copy £37.55**, with ✓ "Copied" beside it once pressed. Source facts lose "Household ·" and "Yours ·". A source holding less than the amount shows "North has only £12.00 there." when chosen. **Change the usual cover** turns the sheet to the title "Usual cover for Subscriptions", one labelled select (options the pots, and "No usual cover"), **Save** and **Cancel**; both return to Find.
- [ ] **Step 3: Cover state.** Giving isn't short in `cover`, so nothing else is left. The covered row reads "Covered" with "£0 spare · £12 still due", not who covered it. The clearing card has no Undo; a toast, using the shared toast style in `components.css` if there is one, says "£37.55 moved to Subscriptions" with **Undo**, which restores the short card. Reload-free: Undo works before and after the fold.
- [ ] **Step 4: Check** every `?state=` at 375, 1440 and 2000 wide for overflow and wrapping, then commit: `docs: draw what payday's owes line and usual cover were missing`.

### Task 2: A pot's usual cover

**Files:** Create `src/domain/usualCover.ts`, `usualCover.test.ts`. Modify `cardTracker.ts` (`PotTracking`), `potRemoval.ts`, `src/pages/settings/AccountsAndPots.tsx` (delete confirmation only), `scripts/household-validation-corpus.mjs`. Test `potRemoval.test.ts`, `storedData.test.ts`, `src/components/draftChanges.test.ts`.

**Interfaces, produces:**
```ts
// PotTracking gains: /** Where Find takes money from first when the pot is short. Read through `usualCover`. */ usualCover?: BudgetDestination
export function usualCover(document: Pick<BudgetDocument, 'budget' | 'card'>, potId: string): BudgetDestination | undefined
export function saveUsualCover<T extends Pick<BudgetDocument, 'card'>>(document: T, potId: string, cover: BudgetDestination | undefined): T
/** Pots whose usual cover is this pot. */
export function coveredBy(document: Pick<BudgetDocument, 'budget' | 'card'>, potId: string): string[]
```

- [ ] **Step 1: Failing tests.** `usualCover`: returns the saved destination; an account with a main pot comes back as that pot; undefined for none, a missing pot or account, the pot itself (directly or through its account's main pot), the card's set-aside pot, and stored junk (`'x'`, `null`, `{ kind: 'pot' }`). `saveUsualCover`: keeps the pot's kind and check; `undefined` removes the key; works with no `card` yet. `savePotGroup` and `checkPotBalance` keep it. `removePot`: succeeds when another pot's usual cover names the removed one, and clears that field only; `potReferences` doesn't count it. `decodeBudgetDocument` accepts a document with a good, dangling or junk `usualCover` and keeps the rest unchanged. `draftChanges` labels the change "Usual cover" with the pot's name.
- [ ] **Step 2:** Run them; expect failures for the missing module.
- [ ] **Step 3: Implement.** `validCardTracker` is unchanged: the server accepts any value here, so the app must too, and the getter is what's strict.
- [ ] **Step 4: Corpus.** Add `usualCover: pot('main')` to `richDocument`'s `groceries` tracking and named cases "usual cover for a deleted pot" and "unreadable usual cover", both `true`. If the local validation database can be used without resetting one you didn't start, run `npm run test:db:validation`; otherwise report it as not run.
- [ ] **Step 5: Delete confirmation.** When `coveredBy` isn't empty, "Nothing else uses it." becomes "It's the usual cover for Subscriptions, which will have none." (names joined with `list`; "which will have none" for one or several). Test in `AccountsAndPots.test.tsx`.
- [ ] **Step 6:** Tests pass, then commit `feat: a pot can have a usual cover`.

### Task 3: What you owe

**Files:** Create `src/domain/owes.ts`, `owes.test.ts`, `src/pages/OwesLine.tsx`, `OwesLine.test.tsx`. Modify `homeSections.ts`, `HomeSection.tsx`, `Home.tsx`, `Home.css`. Test `homeSections.test.ts`, `Home.test.tsx`.

**Interfaces, produces:**
```ts
export type Owes = {
  /** Open Moves rows from this person's own pots and accounts. */ sendPence: number
  /** Open Back to rows into them. */ backPence: number
  /** The Amex pot's own account. */ accountId: string
  /** Amex rows not sorted yet, waiting ones included. */ unsorted: number
  /** What's missing could still change it: unsorted rows, or spending not uploaded. */ soFar: boolean
  card: string
}
export function owes(document: BudgetDocument, personId: string, today: string, stale: boolean): Owes | undefined
// HomeSection gains: owes?: Owes  (person sides only)
```

- [ ] **Step 1: Failing domain tests**, on a two-adult household with Joint, Ada's and Ben's pots: `sendPence` equals the sum of `movesModel(document, today)`'s open rows on that side, from two different bills at once; a row ticked today adds nothing; a recorded pot move (`potMoves`) adds nothing; payday sends not made add nothing; the other adult's and household rows add nothing; a refund gives `backPence`; unsorted and waiting rows give `soFar` and the count, and a refund that cancels its purchase isn't counted; `stale` alone gives `soFar` with `unsorted: 0`. Undefined with one adult, no card, no set-aside pot, or a set-aside pot on one person's account.
- [ ] **Step 2: Failing section tests.** The person's section carries `owes`; the household's never does; `'both'` gives each adult's. A section with nothing else in it appears when `sendPence` or `backPence` is over 0, and not otherwise. Status and reasons are the same with and without it.
- [ ] **Step 3: Failing copy tests** for `OwesLine({ owes, name, account, onMoves })`, where `name` is undefined for you:

| State | Text | Is |
| --- | --- | --- |
| `sendPence` 21240 | "£212.40 to send to Monzo Joint for your Amex spending" ("for Ben's") | button, chevron |
| only `backPence` 1250 | "£12.50 to come back to you from Monzo Joint" ("to Ben") | button, chevron |
| neither, `soFar`, 4 unsorted | "Nothing needed so far", then "4 Amex rows are still to be sorted" ("1 Amex row is") | text, clock |
| neither, `soFar`, 0 unsorted | "Nothing needed so far" | text, clock |
| neither | "Nothing needed from you for Amex spending" ("from Ben") | text, check |

"Amex" is the card's name. Whole pounds drop ".00", as on the card.
- [ ] **Step 4: Implement.** It sits between the section head and the pots. The button opens `{ view: 'move' }` through Home's `onOpen`. Styles follow `.owes` in `flow.css` with the app's tokens.
- [ ] **Step 5:** Tests pass; run the visual loop on `before`, `confirmed`, `sofar`, `back` and `ben`; commit `feat: Home says what you owe for the Amex`.

### Task 4: Find follows the pot until you've used its amount

**Files:** Modify `PotSheet.tsx`, `TopUpPicker.tsx`. Test `PotSheet.test.tsx`, `newerChange.test.tsx`.

**Interfaces, produces:** `TopUpPicker` gains `onStart?: () => void`, called when a source is taken. In `PotSheet`, `finding` becomes `null | { held?: number }`, and the amount is `held ?? detail.pence`.

- [ ] **Step 1: Failing tests** through `renderShared`: Bills is £45 short, Ada has Find open. Ben moves £20 in: the question asks for £25. Ben moves £45 in: Find gives way to the pot's answer "Covered", with focus on it. Ada has taken £45 from House, then Ben moves £20 in: her step still says £45, and **Sent it** records £45. After **Sent it** for part, the rest still to find doesn't shrink twice (her own saved move lowers `detail.pence`, so the hold must start before it).
- [ ] **Step 2: Implement**, hold on `onStart`. The toast says the held amount. **Undo** in the toast and on the card goes through `madeUndo`, and says `CHANGED_SINCE` when its moves have already gone.
- [ ] **Step 3:** Existing `TopUpPicker`, `HomeFind`, `CheckPots` and `PayPage` tests pass unchanged. Commit `fix: Find asks for what the pot still needs`.

### Task 5: The usual cover, one tap

**Files:** Create `SourceOption.tsx`, `UsualCoverFind.tsx`, `UsualCoverFind.test.tsx`. Modify `TopUpPicker.tsx`, `PotSheet.tsx`, `PotSheet.css` or `foundation-components.css`. Test `PotSheet.test.tsx`, `HomeFind.test.tsx`, `newerChange.test.tsx`.

**Interfaces:** Consumes `usualCover`, `saveUsualCover`, `topUpSources`, `recordPotMove`, Task 4's hold. Produces:
```ts
UsualCoverFind({ document, potId, potName, sources, cover, pence, today, onCopied, onMoved, onChangeCover }) // onMoved(source: BudgetDestination, pence: number)
UsualCoverForm({ id, document, potId, onSave }) // onSave(cover: BudgetDestination | undefined)
usualCoverOptions(document, potId): DestinationGroup[] // destinationGroups less the pot itself, the Amex pot, and accounts that are a main pot
// TopUpPicker gains: usual?: BudgetDestination  (listed first, tagged, chosen)
```

- [ ] **Step 1: Failing tests.** With House as the usual cover for Bills: Find is titled "Find £45 for Bills", lists House first, chosen, tagged "Usual cover for Bills", and **I've moved £45** saves one `potMoves` record from House for 4500 and nothing before the tap. Choosing Car records from Car and leaves the usual cover as House. The card then says "Bills is covered", "£45 moved from House"; opened from the pot row instead, the toast says "£45.00 moved to Bills" with **Undo**, which removes only that record. House holding £20 gives the picker with House first, tagged and chosen. No usual cover, or a deleted one, gives today's picker with nothing chosen. Copy holds the amount: Ben then moves £20 in, the button still says and records £45; without Copy it says and records £25. A press within 500 ms of opening, or of the amount changing, records nothing (`useSettled`). A second press records nothing more.
- [ ] **Step 2: Failing tests for changing it.** **Change the usual cover** shows the select on House; **Save** with Car returns to Find with Car first and chosen; "No usual cover" returns to the picker; **Cancel** changes nothing. When Ben has saved since it opened, it stays open with `heldMessage`.
- [ ] **Step 3: Implement** to the mockup: actions in the sheet's body order **I've moved**, **Change the usual cover**, **Cancel**. Cancel returns to the pot's panel, or closes the sheet when the card opened it, as now.
- [ ] **Step 4:** Tests pass; visual loop on `cover`'s Find, its Copied, too-little and change states; commit `feat: a short pot's usual cover is one tap`.

### Task 6: Set it in Settings

**Files:** Modify `AccountsAndPots.tsx`. Test `AccountsAndPots.test.tsx`.

- [ ] **Step 1: Failing tests.** A Bills and savings pot's form has a **Usual cover** select, "No usual cover" when unset, with the note "Find offers this first when Bills is short." It uses `usualCoverOptions`. Saving stores it and keeps the kind, pace and check; saving only the name leaves a legacy pot's tracking untouched. The select goes when Kind is changed to Tracked, and a saved cover survives that. The Amex pot has none. A save held by someone else's change keeps the form and its choice.
- [ ] **Step 2: Implement**, passing `usualCover` to `onSave` only when it changed. Draw nothing new: it is the select the Parent account field already uses.
- [ ] **Step 3:** Tests pass; check the form at the three widths; commit `feat: choose a pot's usual cover in Settings`.

### Task 7: The card clears itself away

**Files:** Modify `Home.tsx`, `HomeNext.tsx`, `Home.css`. Test `HomeFind.test.tsx`, `src/pages/Home.motion.test.tsx` (new, if fake timers need their own file).

**Interfaces, produces:** `HomeNext`'s `done` becomes `{ name; fact; onUndo?: () => void; onCleared?: () => void }`, where `onCleared` means it clears; and it gains `doneNote?: string`, the line under "Nothing needs you today".

- [ ] **Step 1: Failing tests** with fake timers. Nothing else to do: the card shows no Undo and a toast has it; at 1,999 ms the card is there; at 2,000 it has `is-clearing`; after the fold (its `transitionend`, or 600 ms if none comes) it reads "Nothing needs you today" and "Bills is covered". Reduced motion: at 2,000 ms it goes straight there, never `is-clearing`. Undo in the toast, before or after the fold, brings back "Bills is £45 short" and removes only that move. With a to-do that would lead, the card stays past 10 s with its Undo and no toast. A to-do arriving at 1 s keeps the card and gives it its Undo. "Your moves are done" and "January is funded" never clear. Leaving and returning shows the calm line without "Bills is covered".
- [ ] **Step 2: Implement.** It clears when `homeFocus(...).lead.kind === 'quiet'`. The note replaces the "Next" line. Motion follows `flow.css`: max-height, opacity, padding and transform, 0.5 s, off under reduced motion. Focus stays on the card's region.
- [ ] **Step 3:** Tests pass; visual loop on `cover` before, during and after, and again with reduced motion; commit `feat: the covered card clears when nothing is left`.

### Task 8: Describe what shipped

**Files:** `README.md`, `docs/design/design-system.md`, `docs/design/examples/README.md`, `payday-flow/index.html`, `home.html`, `home.js`, `flow.css` comments.

- [ ] README's Home paragraph and "Deleting a pot"; the design system's Pot panel, Toast, Home content and quiet-day rules. The payday-flow pages stop calling these three parts proposals and list `sofar` and `back`. Current behaviour only. Commit `docs: what you owe and usual covers`.

### Finish

- [ ] Compare every state with the mockup once more on the finished branch, run the whole-branch review (Opus, high), refresh test timings if slow tests were added, `npm run check`, push, open the PR, arm squash auto-merge, confirm the merge and the Pages deploy. Save follow-ups to memory. Stop only the servers this work started. Don't run `wt-done`.

## Visual loop

1. Serve the app isolated on a free port (5174 may be another checkout's): `VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run dev -- --port 5184 --strictPort --mode localonly`. Load `/scripts/baseline-seed.html`, set the day with `?today=2026-12-21`, and put the state in `north.budget.v3`; set `north.transferPerson` to `ada` or `ben`.
2. Serve the mockups: `python3 -m http.server 5180 --directory docs/design/examples`.
3. Screenshot both at 375×812, 1440×900 and 2000×1100 and compare side by side. Differences are bugs in the app unless this plan or the design system says otherwise. Names and amounts differ because the households do.
4. Fix, re-shoot, repeat. Screenshots stay out of the repo.
