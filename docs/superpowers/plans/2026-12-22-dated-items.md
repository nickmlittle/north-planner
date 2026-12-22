# Dated items Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hold each budget item once with its own dated changes, so an edit runs until that same detail of that item next changes.

**Architecture:** Pure modules for dated items, edits and conversion come first, unwired. Tests then move onto helpers that hide the storage format, so the switch to `version: 4` is one contained change behind `resolveBudget` and `updateBudgetAtMonth`. Storage, the database and the way back follow.

**Tech Stack:** TypeScript, React, Vitest, Supabase Postgres (plpgsql, pgTAP), Node scripts.

**Spec:** [docs/superpowers/specs/2026-12-22-dated-items-design.md](../specs/2026-12-22-dated-items-design.md)

## Global Constraints

- Money calculations stay in the domain layer, in integer pence. Item ids, tick keys, payment records and deep links are unchanged.
- The budget stays one JSON document. v4 has `budget.items` and no `snapshots` or `importedBaseline`.
- Opening a v3 budget converts in memory only. The first edit saves v4.
- No visible change except: edits hold, edit wording is true for the edit shown, "Go back to the … budget" is gone, and months with no real change lose their mark.
- Synthetic data only (Ada, Ben). No real names or figures in the repo, logs or outside services.
- Never apply a migration to production, fetch the real budget or merge without asking. **Auto-merge stays off** until the production migration is confirmed.
- No subagents without asking. No parallel lanes.
- Stage named paths. End commit messages with the session's attribution lines.
- Every commit passes `npx tsc --noEmit` and `npx vitest run`.

## Review Focus

1. **Ben's old tab is open when Ada makes the first v4 save.** Ben's next edit is kept as a draft and offered after a reload, never sent over Ada's. (Task 9)
2. **Browser storage is full when v4 is first written.** The v3 budget stays readable and North says the change isn't saved. (Task 8)
3. **A price edited before a later price change on an item with fixed amounts.** Both months stay valid, and the later one keeps its own split. (Task 2)
4. **An edit in the month an item starts, or before any dated change on an undated item.** It changes that month on, and no earlier month. (Task 2)
5. **After going back to v3, the shared budget's retained previous version is still v4.** The old app would refuse the whole budget, so the way back removes it. (Task 11)

## Files

| File | Holds |
| --- | --- |
| `src/domain/budgetItem.ts` (new) | Item types and `monthlyContributionPence`, moved from `monthlyBudget.ts`, which re-exports them |
| `src/domain/datedItems.ts` (new) | Dated types, reading a month, validity |
| `src/domain/datedItemEdits.ts` (new) | Edits, and what a removal takes with it |
| `src/domain/monthlyCopies.ts` (new) | v3 to v4 and back, and the self-check |
| `src/test/months.ts` (new) | Test helpers that set and read a month's items in any format |
| `src/test/generatedCopies.ts` (new) | Seeded generator of v3 budgets |
| `supabase/migrations/202612220001_dated_items_v4.sql` (new) | v4 validator, kept originals, guard, way back |
| `scripts/budget-to-v3.mjs` (new) | v4 document on stdin, v3 on stdout |

---

### Task 1: Dated items, read and checked

**Files:** Create `src/domain/budgetItem.ts`, `src/domain/datedItems.ts`, `src/domain/datedItems.test.ts`. Modify `src/domain/monthlyBudget.ts`.

**Interfaces — produces:**

```ts
interface ItemPrice { entryAmountPence: number; frequency: BudgetFrequency }
interface ItemSplit { funding: FundingRule; singleFunderId?: string; customShares?: Record<string, number>; contributions?: FixedContribution[] }
interface ItemDetails { name: string; categoryId: string; destination: BudgetDestination; price: ItemPrice; split: ItemSplit; bill?: RecurringBill }
type ItemChange = Partial<Omit<ItemDetails, 'bill'>> & { bill?: RecurringBill | null }
interface ItemSpan { from?: string; to?: string; starts: ItemDetails; changes: Record<string, ItemChange> }
interface DatedItem { id: string; spans: ItemSpan[] }

const DETAILS: readonly (keyof ItemDetails)[]
detailsOf(item: BudgetItem): ItemDetails
itemOf(id: string, details: ItemDetails): BudgetItem      // works out amountPence
detailsAt(item: DatedItem, month: string): ItemDetails | null
itemsAt(items: DatedItem[], month: string): BudgetItem[]  // in array order
itemVersions(item: DatedItem): BudgetItem[]               // at each start and change, by date
itemDates(items: DatedItem[]): string[]                   // sorted, unique: starts, changes, and the month after an end
validDatedItems(value: unknown, validItem: (item: unknown) => boolean): value is DatedItem[]
```

`to` is the last month an item applies. `bill: null` in a change removes the bill. Absent optional fields stay absent, never `undefined` or `null`.

- [ ] **Step 1: Write failing tests** in `datedItems.test.ts`, using the spec's Film club document (£2.99 from 2026-10, pot to `days-out` in 2027-01, £8.99 in 2027-06):

```ts
expect(itemsAt([film], '2026-09')).toEqual([])
expect(itemsAt([film], '2027-05')[0]).toMatchObject({ amountPence: 299, destination: { kind: 'pot', potId: 'days-out' } })
expect(itemsAt([film], '2027-06')[0]).toMatchObject({ amountPence: 899, destination: { kind: 'pot', potId: 'days-out' } })
expect(itemDates([film])).toEqual(['2026-10', '2027-01', '2027-06'])
expect(itemDates([{ ...film, spans: [{ ...film.spans[0]!, to: '2027-12' }] }])).toEqual(['2026-10', '2027-01', '2027-06', '2028-01'])
expect(itemOf('x', detailsOf(yearly1206)).amountPence).toBe(101)
```

  Also: an undated span applies in `1999-01`; a gap returns nothing between spans; `bill: null` gives an item without a `bill` key; `itemOf(id, detailsOf(item))` equals the item for each funding rule.

- [ ] **Step 2: Test validity.** A table where each row is one change to a valid document, expected `false`: no spans; duplicate id; empty id; overlapping spans; spans out of order; second span without `from`; first of two without `to`; `to` before `from`; change in the starting month; change after `to`; month `2027-13`; empty change `{}`; change with only an unknown key; `starts.bill: null`; fixed split not adding up after a price change; yearly price with a monthly bill. Expected `true`: Film club, undated with changes, a gap, a change equal to the value in force.
- [ ] **Step 3: Run** `npx vitest run src/domain/datedItems.test.ts`. Expect failure: module not found.
- [ ] **Step 4: Implement.** Move the item types and `monthlyContributionPence` to `budgetItem.ts`, so `datedItems.ts` never imports `monthlyBudget.ts`. `validDatedItems` composes the item at every start and change and passes each to `validItem`. Compose from named keys only, so an unknown key inside `price` or `split` can't reach the item.
- [ ] **Step 5: Run** the test, then the whole suite and `npx tsc --noEmit`. Expect PASS.
- [ ] **Step 6: Commit** `feat: dated items, read by month`.

### Task 2: Edits

**Files:** Create `src/domain/datedItemEdits.ts`, `src/domain/datedItemEdits.test.ts`.

**Interfaces — consumes** Task 1. **Produces:**

```ts
editMonth(items: DatedItem[], month: string, change: (items: BudgetItem[]) => BudgetItem[]): DatedItem[]
editRange(items: DatedItem[], from: string, through: string, change: (items: BudgetItem[]) => BudgetItem[]): DatedItem[]
laterDates(item: DatedItem, month: string): { month: string; change: ItemChange | 'returns' }[]
nextDate(item: DatedItem, month: string, details: readonly (keyof ItemDetails)[]): string | null  // first later month one of them changes, or the span has ended
```

Rules, beyond the spec's table:

- `change` runs once, on `month`'s list. Items are compared by id and only differing details are recorded. Nothing different returns the same array.
- An edit in a span's first month changes `starts`. A detail set to what the month before had loses its entry; an entry left empty is removed.
- An added id goes at the end of the array. If the id already exists in the array, the new span ends the month before its next span.
- After any edit, walk that item's later changes. Where the item no longer passes because its fixed amounts don't match the price, or its bill doesn't fit the frequency, store the split or bill **that month had before the edit** in that change. Whenever a price or split is stored and the split in force is fixed, store both. Whenever a frequency change is stored, store the bill (or `null`).
- `editRange` takes the details that differ at `from`, applies them through `through` over any changes to them in between, and stores the earlier values in the month after. An added item gets `to: through`. A removal throws: no screen offers it.

- [ ] **Step 1: Write failing tests**, one for each row of the spec's edit table, plus:

```ts
it('keeps a pot move when a later price change arrives')          // pot moved 2027-01, price 899 in 2027-06: June has both
it('keeps energy at £165.00 past Film club’s change')              // energy 16500 from 2027-01, still 16500 in 2027-06
it('removes later changes and a later return')                     // item gone in every month from 2027-01
it('keeps a planned rise when the same price is typed earlier')    // 899 in Jan, 299 again in Jan: June still 899
it('keeps the later split when an earlier edit makes amounts fixed')
it('keeps the later price’s own fixed split when an earlier price changes')
it('changes an undated item from the month edited, not before')
it('changes an item from its first month')
it('goes back after Until, across a change inside the range')      // 299; 899 from 2027-06; Until 2027-08 at 500: Aug 500, Sep 899
```

- [ ] **Step 2: Run.** Expect failure: module not found.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file, then the suite. Expect PASS.
- [ ] **Step 5: Commit** `feat: edit dated items by detail`.

### Task 3: Conversion both ways

**Files:** Create `src/domain/monthlyCopies.ts`, `src/domain/monthlyCopies.test.ts`, `src/test/generatedCopies.ts`. Extend `datedItemEdits.test.ts`.

**Interfaces — produces:**

```ts
interface MonthlyCopies { snapshots: Record<string, { items: BudgetItem[]; imported?: boolean }>; importedBaseline?: BudgetItem[] }
itemsFromCopies(copies: MonthlyCopies): DatedItem[]
copiesFromItems(items: DatedItem[]): MonthlyCopies
copiesAt(copies: MonthlyCopies, month: string): BudgetItem[]     // v3's rule: latest saved month, else baseline, else []
sameEveryMonth(copies: MonthlyCopies, items: DatedItem[]): boolean
generatedCopies(seed: number): MonthlyCopies
```

- **Order:** start from the latest boundary's order. Going back through earlier ones, put each id not yet placed straight after the item before it in that list; if it was first, before the next placed item; otherwise at the end.
- **`sameEveryMonth`** compares known fields by id at every boundary of either format, and one month before the first and after the last. Order isn't compared. A leftover `singleFunderId`, `customShares` or `contributions` on another funding rule is kept.
- **`copiesFromItems`** writes a copy at each of `itemDates`, and `importedBaseline` when any span is undated.
- **`generatedCopies`** uses a small seeded generator with no dependency. It covers every case in the spec's "How it's proved", including months decades ahead.

- [ ] **Step 1: Write failing tests.** Named: identical copies in 2026-10 and 2027-03 give one span and no changes; missing then back gives two spans; same name with a new id gives two items; empty first month; baseline only; baseline then an empty month; conflicting order takes the latest. Property, seeds 1 to 500, with the seed in the failure message:

```ts
const items = itemsFromCopies(copies)
expect(sameEveryMonth(copies, items), `seed ${seed}`).toBe(true)
expect(sameEveryMonth(copiesFromItems(items), items), `seed ${seed}`).toBe(true)
expect(itemsFromCopies(copiesFromItems(items)), `seed ${seed}`).toEqual(items)
```

  And `sameEveryMonth` returns `false` after a one-penny change to one item in one later month.
- [ ] **Step 2: Property for edits**, in `datedItemEdits.test.ts`: on converted generated budgets, random `editMonth` calls leave `validDatedItems` true, every earlier month equal, and every other item equal in every month.
- [ ] **Step 3: Run.** Expect failure. **Step 4: Implement. Step 5: Run.** Expect PASS.
- [ ] **Step 6: Commit** `feat: convert monthly copies to dated items and back`.

### Task 4: Tests stop naming the format

A refactor on v3 only, so the switch is small enough to review.

**Files:** Create `src/test/months.ts`. Modify every test and testkit that builds or reads `snapshots` or `importedBaseline` (`grep -rlE "snapshots|importedBaseline" src`), except `monthlyBudget.test.ts` and `budgetDocument.test.ts`.

**Interfaces — produces:**

```ts
plannedMonths(months: Record<string, BudgetItem[]>, baseline?: BudgetItem[]): Partial<MonthlyBudget>  // spread into a budget literal
setMonth(budget: MonthlyBudget, month: string, items: BudgetItem[]): void     // mutates: this list from `month` to the next set month
setMonths(budget: MonthlyBudget, months: Record<string, BudgetItem[]>, baseline?: BudgetItem[]): void  // replaces everything
itemsIn(budget: MonthlyBudget, month: string): BudgetItem[]
everyItem(budget: MonthlyBudget): BudgetItem[]                                // every stored version
```

- [ ] **Step 1: Write the helpers** over v3, and move the tests onto them. Change no expectation.
- [ ] **Step 2: Run** `npx vitest run`. Expect PASS with the same number of tests as before.
- [ ] **Step 3: Commit** `test: set up plan months through helpers`.

### Task 5: Take out "Go back to the … budget"

**Files:** Modify `src/pages/PlanScreen.tsx`, `src/pages/MonthHeading.tsx`, `src/pages/budget/useMonthBudget.ts`, `src/pages/PlanScreen.editor.test.tsx`, and the `.month-picker__revert` rule in the styles.

- [ ] **Step 1: Test.** In a month with its own plan, open the month picker and expect no button named `/^(Go back to|Clear) the/`. Run it: FAIL.
- [ ] **Step 2: Remove** `revertLabel`, `onRevert`, `revertReplacement`, `snapshotsWithoutMonth`, `removeDate`, the style and the two tests of the old button. Keep its marks and key.
- [ ] **Step 3: Run** the suite. Expect PASS. **Step 4: Commit** `feat: remove going back to an earlier budget`.

### Task 6: Switch the document to v4

**Files:** Modify `src/domain/`: `monthlyBudget.ts`, `budgetDocument.ts`, `mainBalance.ts`, `potRemoval.ts`, `recurringBills.ts`, `homeFocus.ts`, `billPayments.ts`, `budgetItemDrafts.ts`, `potSum.ts`, and their tests; `src/pages/PlanScreen.tsx`, `src/pages/PlanPage.tsx`, `src/components/draftChanges.ts`, `src/test/months.ts`. Add v4 output to `scripts/baseline-fixture.mjs` as `docs/fixtures/plan-dated-items.json`; keep the v3 fixture.

**Interfaces — produces:**

- `BudgetDocument.version: 4`; `MonthlyBudget.items: DatedItem[]` in place of `snapshots` and `importedBaseline`.
- `decodeBudgetDocument(raw: unknown): BudgetDocument | null` accepts v3 and v4 and returns v4. v3 is validated by today's rules, converted, and refused if `sameEveryMonth` is false.
- `exportV3Document(document: BudgetDocument): Record<string, unknown>`.
- Same signatures: `resolveBudget`, `updateBudgetAtMonth`, `planStartMonth`, `budgetDateMarkers`, `budgetEditScope` (until Task 7).
- `changeBudgetThrough(budget, fromMonth, throughMonth: string, change)`: `throughMonth` can no longer be null.

| Was | Becomes |
| --- | --- |
| `resolveBudget().sourceMonth` | latest `itemDates` month on or before the month |
| `.importedBaseline` | no such month, and an undated span exists |
| `planStartMonth` | `undefined` if any span is undated, else the earliest `from` |
| `started`, `firstRun`, `empty` | whether `items` has any |
| `updateBillPrice` | `updateBudgetAtMonth`, so it stops at the next price change |
| `undoRenewalAnswer` | puts back the item's `DatedItem`; if it has changed since, sets this month's details only |
| `foldMainBalance` | maps `destination` in `starts` and `changes`; same object when nothing changes |
| `potReferences().planItems`, `billsOnCard`, `removeAdult` | any `itemVersions` match counts an item once |
| `draftChanges` months | union of both documents' `itemDates`; undated items keep the title "Plan · earlier items" |

- [ ] **Step 1: Write the bug test first**, in `monthlyBudget.test.ts`, through public functions only so it runs before the switch:

```ts
it('keeps energy at £165.00 when Film club changes in June', () => {
  let budget = updateBudgetAtMonth(base(), '2026-10', () => [item('energy', 14800), item('film', 299)])
  budget = updateBudgetAtMonth(budget, '2027-06', price('film', 899))
  budget = updateBudgetAtMonth(budget, '2027-01', price('energy', 16500))
  expect(amounts(budget, '2027-06')).toEqual({ energy: 16500, film: 899 })
})
```

  Add the same shape for an item added in January, one removed in January, and Film club moved to another pot in January.
- [ ] **Step 2: Run** it on the old code. Expect FAIL with `energy: 14800`. Keep the output for the pull request.
- [ ] **Step 3: Switch**, following the table.
- [ ] **Step 4: Add tests:** the v3 fixture and 200 generated v3 budgets, given incomes and accounts, produce equal `budgetTransfers` and `buildTransferInstructions` for every boundary month before and after (work out "before" from `copiesAt`); a v4 document with `snapshots` is refused; `exportV3Document(decode(v3))` decodes to the same document; decoding a v2 document still works; pence don't depend on item order.
- [ ] **Step 5: Run** the suite. Expectations may change **only** where the design changes behaviour: whole-month boundaries in `monthlyBudget.test.ts`, "later saved budgets" and identical-month marks in `PlanScreen.editor.test.tsx`, `month.test.ts` and `PlanIncome.test.tsx`, and one-per-copy counts in `potRemoval.test.ts`. Any other failing expectation is a bug in this task: stop and find it. `baselineFigures.test.ts` and its snapshot must pass untouched.
- [ ] **Step 6: Commit** `feat: hold each budget item once, with dated changes`.

### Task 7: Say how long an edit lasts

**Files:** Modify `src/domain/monthlyBudget.ts`, `src/domain/budgetImpact.ts`, `src/pages/budget/useMonthBudget.ts`, `PlanTable.tsx`, `PlanPage.tsx`, `BudgetItemEditor.tsx`, `RenewalSheet.tsx`, `src/formatting/month.ts` and tests.

**Produces:** `editScopeOf(before: MonthlyBudget, after: MonthlyBudget, month: string): MonthEditScope` replaces `budgetEditScope`. It takes the items that differ in `month`; the scope ends the month before the earliest `nextDate` of their changed details. A removal, or nothing changed, has no end. `removalNote(budget: MonthlyBudget, item: BudgetItem, month: string): string | undefined` gives the confirmation's extra line.

Copy, exact:

- One later price: `This also removes the change to £8.99 in June 2027.`
- One other later change: `This also removes its change in June 2027.`
- Several, or a return: `This also removes what’s planned for it in June 2027 and September 2027.`

- [ ] **Step 1: Failing tests:** editing energy's price with Film club changing in June reads `From January 2027`; editing Film club's price in January reads `Changes apply: January 2027–May 2027.`; editing only its pot reads `From January 2027`; the row's inline edit says the same as the editor; each removal line appears, in both removal dialogs.
- [ ] **Step 2: Run** FAIL. **Step 3: Implement**, delete `budgetEditScope`. The inline editor works its scope out per row from the typed draft, not from a page-wide label. **Step 4: Run** PASS.
- [ ] **Step 5: Commit** `feat: say how long this item’s edit lasts`.

### Task 8: Browser and per-user storage

**Files:** Modify `src/state/useBudgetDocument.ts`, `src/state/useCloudBudget.ts` and tests; `scripts/baseline-seed.html` stays on v3 on purpose, so every seeded check exercises conversion.

- Browser: read `north.budget.v4`, else `north.budget.v3`, else v2. Write only v4. Never write or remove the v3 key.
- Per-user: pending drafts save to `north.budget.pending.<user>.v4`; a v3 one is read when there is no v4. If both exist, v4 is used and the v3 text is copied to `north.budget.recovery.pending.<user>.v3` before it is cleared.
- Opening a v3 budget isn't dirty and saves nothing.

- [ ] **Step 1: Failing tests:** opening v3 writes nothing; the first edit writes v4 and leaves the v3 text byte for byte; a later write to the v3 key doesn't change what opens; when `setItem` throws on the first v4 write, the error shows and a remount opens the v3 budget; a v3 account budget opens as `Saved` with no update sent, and an edit sends `version: 4` at the next revision; a v3 pending draft against a v4 account budget offers **Choose a version**; both pending keys keep the v3 text under the recovery key.
- [ ] **Step 2: Run** FAIL. **Step 3: Implement. Step 4: Run** PASS. **Step 5: Commit** `feat: save budgets in the new format on this device and per account`.

### Task 9: Shared drafts and unresolved saves

**Files:** Modify `src/state/householdBudgetApi.ts`, `householdBudgetDraft.ts`, `useSharedHouseholdBudget.ts` and tests.

- `HouseholdBudgetAttempt.document` becomes `unknown`: the exact JSON that was sent.
- `parseDraft` returns `base.document` and `document` decoded to v4, and `attempt` untouched.
- Wherever the editor compares with, or adopts, `sending.document`, decode it first.

- [ ] **Step 1: Failing tests:** a v3 budget with a v3 previous version loads; so does v4 with a v3 previous; loading sends nothing; a stored v3 unresolved save is resent deep-equal to its original, and when acknowledged the editor is `saved` with no second save; a stored v3 draft appears for review with `draftChanges` listing only its own edits; an old editor's v3 save at an overtaken revision gets `conflict` and its draft survives a reload into the new app.
- [ ] **Step 2: Run** FAIL. **Step 3: Implement. Step 4: Run** PASS. **Step 5: Commit** `feat: open old shared drafts in the new format`.

### Task 10: The database accepts v4 and keeps the original

**Files:** Create `supabase/migrations/202612220001_dated_items_v4.sql`, `supabase/tests/household_dated_items.test.sql`. Modify `scripts/household-validation-corpus.mjs`, `scripts/test-household-validation.mjs`.

**Produces, all in `private` and revoked from every API role:**

- `v4_items_valid(items, categories, accounts, pots, people)`: Task 1's rules. Compose each item from present keys only, because a missing key and a JSON null differ, then call `v3_item_valid`.
- `v4_budget_valid(budget, people)`: no `snapshots` or `importedBaseline`; valid `items`; and `v3_budget_valid((budget - 'items') || '{"snapshots": {}}', people)`, so the shared rules aren't copied.
- `v3_invalid_section` replaced to accept versions 3 and 4 and choose the budget check. `public.confirm_household_adult_link` replaced to accept both.
- `budget_format_originals`: `household_id` or `user_id` (exactly one, each unique, deleted with its owner), `revision`, `document`, `kept_at`.
- `guard_budget_format()`, a security definer trigger before update of `document` on `public.household_budgets` and `public.budgets`. v3 to v4 keeps the original, once. v4 to v3 raises `22023`, `Budget is in a newer format. Reload North to continue.`, unless `north.allow_older_format` is `on` in the transaction.

- [ ] **Step 1: Extend the corpus.** `richDocument(version)` gives v3 or v4. The v4 one has an undated item, a gap, an end, every detail changed, and `bill: null`. Add Task 1's validity table as named cases, run `mutations()` over both, and give `largeDocument` 300 items with 24 changes each.
- [ ] **Step 2: pgTAP tests:** v3 over v3 saves; v3 to v4 saves and keeps the original at its revision; a second v4 save leaves it; v3 over v4 is refused in both tables; a replayed v3 receipt still answers `saved` after the budget is v4; linking an adult works on v4; `authenticated` can't read originals or call the new functions; cutover and `reopen_legacy_budget` work with v4 at each end.
- [ ] **Step 3: Run** `npm run test:db` and `npm run test:db:validation`. If another local Supabase project exists, ask before passing `--allow-local-reset`. Expect FAIL on v4.
- [ ] **Step 4: Write the migration. Step 5: Run both.** Expect PASS, and the large document under 4,000ms.
- [ ] **Step 6: Commit** `feat: accept dated items in the database and keep the original`.

### Task 11: The way back, and both versions at once

**Files:** Create `scripts/budget-to-v3.mjs`. Modify the Task 10 migration and its test, `scripts/test-household-races.mjs`, `scripts/seed-household-browser.mjs`.

**Produces:** `private.restore_v3_budget(target_household uuid, target_user uuid, expected_revision integer, document jsonb) returns integer`. Exactly one target. It requires v3, runs the validator, checks the revision under lock, sets `north.allow_older_format` locally, saves at revision + 1 and returns it. For a household it also deletes the `household_prior_budgets` row, which the old app couldn't read. The database owner only.

- [ ] **Step 1: Failing tests:** restore after a v4 edit keeps the edit; a wrong revision, a v4 document, both targets and no target are refused; the household has no previous version afterwards; `authenticated` and `service_role` can't call it; a v4 save afterwards works.
- [ ] **Step 2: Race:** a v3 and a v4 save start at the same revision. One is saved, the other gets `conflict`, and the stored document is the winner's.
- [ ] **Step 3: Script:** `node scripts/budget-to-v3.mjs < v4.json` prints v3 that `decodeBudgetDocument` accepts with the same months. Invalid input exits 1 and prints none of the document. Test by piping `plan-dated-items.json`.
- [ ] **Step 4: Add `restore-v3`** to `seed-household-browser.mjs`, for rehearsal.
- [ ] **Step 5: Run** `test:db`, `test:db:races` and `test:db:validation`: PASS. **Step 6: Commit** `feat: go back to the old budget format with later edits kept`.

### Task 12: Documents, rehearsal and pull request

**Files:** Modify `README.md`, `docs/design/design-system.md` (only if it describes going back), test timings.

- [ ] **Step 1: README.** Plan's rule (an edit lasts until that detail of that item next changes; removal ends it), both formats and keys, this release's order, and the way back with its exact commands.
- [ ] **Step 2: Run** `npm run check`, `test:db`, `test:db:races`, `test:db:validation`, `test:db:runner`, then `node scripts/record-test-durations.mjs`.
- [ ] **Step 3: Rehearse with the published app.** Extract `main` with `git archive` into the scratchpad, not a new worktree. On the local stack: Ada and Ben open the old app; apply the migration; both still save; Ada opens the new app and edits; Ben's old tab edits, is held, reloads and finds the draft; then restore v3 and open the old app. Repeat the first-edit step on a browser-only budget with an old tab open.
- [ ] **Step 4: Compare screens** old and new on the baseline fixture: Home, Spending, Plan and Payday at 1440×900, 2000 wide and 375×812. The only differences are the removed button, identical-month marks and the "carried over from" month.
- [ ] **Step 5: Practice copy. Ask the owner first** if a new one is needed. In that browser only, report pass or fail of `sameEveryMonth`, unknown item field names, and how many changes return to an earlier value. Show the last list to the owner in the browser. Write none of it to a file or log.
- [ ] **Step 6: Open the pull request** with the before and after output of the bug test, the release order and the way back. **Don't arm auto-merge.**
- [ ] **Step 7: Ask** to apply the migration to production. Confirm it. **Then ask** to merge.
