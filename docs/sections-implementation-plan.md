# Sections PRs 18–20: Try it and the tidy-up — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the sections series: plan changes that end, Plan › Try it (goals, what-ifs, "Make <Month> fit"), and the dead-code and docs sweep.

**Architecture:** Try it is a pure engine (`domain/tryIt.ts`) that reads the document and returns a `PlanEdit`. Applying an edit writes ordinary budget snapshots, so payday and Plan's change rows pick it up with no new code. Saved scenarios are an optional top-level field of the document that nothing else reads.

**Tech Stack:** React 19, TypeScript 6 (strict, `noUncheckedIndexedAccess`), Vite 8, Vitest 5 with Testing Library (jsdom renders the phone layout, because it has no `matchMedia`), ESLint 10. Money is integer pence. Months are `YYYY-MM` strings.

**Spec:** [`docs/sections-build-plan.md`](sections-build-plan.md), the source of truth for scope, decisions and acceptance. Read its §0, §1.1, §1.6, §2.4, §3 (examples 8–10), §6, §7 and §9 before Task 1. The Try it boards are on the private audit 10 · 2.4 canvas linked from `docs/audit-10/03-plan.md` §4 (local file): `S2-desktop`, `S2-phone`, `S3-desktop`, `S1-phone`, `I1-goal`, `I2-cut`, `I3-fit`. The boards carry older figures; §3's figures win.

**Scope:** PRs 1–17 are merged (`main` at #255). This plan covers PRs 18, 19 and 20, plus a final check of the whole series.

---

## Decisions to confirm before execution

Each has a recommendation, and the tasks below are written to it.

| # | What the code shows | Recommendation |
| --- | --- | --- |
| **D1** | §2.4 says plan changes can end (`untilMonth`), but the budget is stored as month **snapshots**, not as changes | **No new stored field.** An end month writes the change into every saved month in the range and saves the month after the end with its old items. As with any saved month today, a later edit to an earlier month doesn't carry into these |
| **D2** | PR 20 says delete `MonthPage`, `MonthlyBudget` and `MonthControl`. All three are live: `MonthlyBudget` hosts Plan, `MonthPage` hosts Spending, pot pages and Close, and `MonthControl` is Plan's month picker. `pages/month/*` is already gone | **Rename the two hosts** (`PlanScreen`, `SpendingScreen`), drop the `month` branch, keep `MonthControl` |
| **D3** | §3 gives January Ben £67.21 over and December Ben £9.11 to spare. With per-item rounding, both can't hold: from £9.11 the three January changes give **£67.22** (Ada £50.78) | Keep the code's rounding. Assert totals exactly and the code's per-person pence |
| **D4** | "Flexible pots by default" has no field in the model. The board lists Going out, Treats and Holidays | Flexible = Tracked, Funded only or Saving pots with money planned, not the goal pot or the Amex pot. Groceries is therefore ticked and can be unticked; the choice is kept on the device |
| **D5** | A goal's extra money has to be funded by what each person gives up | Add a **second item** in the goal pot ("<Pot> top-up", fixed amounts per person) that ends after the goal month. The existing item is untouched |
| **D6** | "It has £800.00" needs a checked balance, and "from January" needs a rule | Use the checked balance; if the pot was never checked, ask "It has £ [ ]" and show no answer until filled. "From" is the first month after this one with no payday ticks |
| **D7** | A new pot needs an account | An "in <account>" select, defaulting to the first savings pot's account, else the first joint account |
| **D8** | §1.3 says `I` brings in from anywhere and opens the file picker. Today it works on Spending only and opens a sheet. PR 4 deferred this to PR 20, but §9 doesn't list it | Do it in Task 6 |
| **D9** | Settings still lists Pay & income and Categories as "moved" stubs ("while PR 16 is new") | Remove both in Task 6; old links open Plan |
| **D10** | The boards add "Put the £150.00 somewhere? Try it ›" after an income edit. The build plan doesn't | Leave it out |

Also: the review state `s15` (January over) holds a negative item amount, so it fails to load. Task 4 builds a replacement.

---

## Global Constraints

- **Branches:** `sections/18-try-it-engine`, `sections/19-try-it`, `sections/20-tidy`, each from `origin/main` after the previous PR merged.
- **Local check:** `npx eslint src scripts && npx vitest run --exclude 'docs/**' && npm run build`. Baseline on 8 Dec 2026: 110 test files, 1330 tests, all passing. CI runs `npm run check` on a clean checkout.
- **Staging:** named paths only. Never `git add .`, `git add docs` or `.claude`. Run `git status --short` and `git diff --stat` before committing; stop on an unexpected deletion.
- **PRs:** title "Sections <n>: …". Body: what changed, decisions applied (§7 and D1–D10), what was deferred, and **Checked** (state × desktop 1440, desktop 1024, iPhone SE, iPhone 17). Merge with `gh pr merge <n> --squash --delete-branch` only when every `gh pr checks <n>` row passes, never chained after a pipe. Then check `main`'s CI.
- **§9 Carried forward:** do every line addressed to the PR and remove it; add a line for anything deferred.
- **Words:** Ada and Ben, example figures, British English (the repo is public: no real names or figures in code, docs, PR bodies or screenshots). K9: *bill*, *to spare* / *over*, *got*, *Either of you*, *Send* / *Move*, *before the plan*, *Matched Monzo · <day>*. `src/copy.vocabulary.test.ts` also bans "shortfall", "remaining", "allocat…" and "contribut…" in on-screen text.
- **K4:** lists scroll; never "+N more" or "Show all". **K5:** changes are rows (`ChangeRows`), never a sentence. **K11** palette for anything coloured by pot.
- **C13:** nothing changes until "Apply from <month>". Scenarios don't touch the plan or payday.
- **No new dependencies.** No document version bump: new fields are optional, and `decodeBudgetDocument` must keep loading every older document.

## Review Focus

1. A saved month inside a what-if's range (say March, in a February–July cut): the cut applies there too. (Task 1, Task 3)
2. A cut bigger than what the pot gets: the item stops at £0.00 and the answer counts only what was really cut. (Task 2)
3. A cut on a yearly or fixed-amounts item: the applied document still loads. (Task 3)
4. A pot or account deleted after a scenario was saved: the document loads and Try it doesn't crash. (Task 3, Task 4)
5. Undo after another edit elsewhere in the budget: only the apply is undone. (Task 3)

---

## Browser check procedure

Used by Tasks 1, 4, 5 and 6. It is §6 of the build plan plus screenshot records. If Claude in Chrome or the simulator tools are unavailable, **stop and say so**; don't skip.

- **Server:** `npm run dev -- --port 5174 --strictPort --mode localonly` (background). Never point a check at the live site, and never attach to a live-site tab in a simulator.
- **States:** `http://localhost:5174/docs/audit-6/tools/seed.html?state=sN&view=home` loads a state and sets its day. `&view=plan&month=2027-01` opens elsewhere. Clear the clock afterwards with `?today=`.
- **Desktop:** Claude in Chrome, a new tab, 1440×900 and 1024×768. If `resize_window` doesn't take, put a same-origin iframe of that size in the tab. Check with the mouse wheel (not `scrollIntoView`), then walk ancestors for `overflow: hidden`.
- **Phone:** iPhone SE (3rd generation) and iPhone 17. Find them with `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl list devices | grep -E "iPhone SE \(3rd|iPhone 17 \("`; open with `simctl openurl <udid> <url>`; capture with `simctl io <udid> screenshot <path>`; tap and type with the Device Hub interaction tools. Ada's view: `localStorage.setItem('north.transferPerson','ada')` on the local origin.
- **Screenshots:** save to `docs/audit-10/shots/pr<n>/<state>-<view>-<1440|1024|se|17>.png` (untracked). **Open each one and look at it** next to the named board.
- **Record:** write `docs/audit-10/shots/pr<n>/findings.md`, one line per screenshot: path, ✓ or what differs, what was fixed. Re-capture after a fix. The PR's Checked table comes from this file.
- **Every screen passes when:** no sideways scroll or clipped content; the last row of every list is reachable by wheel or swipe; phone targets are at least 44px; the tab bar covers nothing; every £ on screen adds up; the console is clean.

---

## Task 1: Plan changes with an end month (PR 18)

**Files:**
- Modify: `src/domain/monthlyBudget.ts`, `src/domain/budgetItemDrafts.ts`, `src/pages/BudgetItemEditor.tsx`, `src/pages/BudgetItemEditor.css`
- Test: `src/domain/monthlyBudget.test.ts`, `src/pages/BudgetItemEditor.test.tsx` (create)
- Docs: `docs/recurring-monthly-budget-rules.md`, `docs/product-design-spec.md` (the item editor)

**Interfaces:**
- Produces: `changeBudgetThrough(budget: MonthlyBudget, fromMonth: string, throughMonth: string | null, change: (items: BudgetItem[]) => BudgetItem[]): MonthlyBudget` in `monthlyBudget.ts`. `null` means every later saved month.
- Produces: `BudgetItemBatch.until?: string` (last month the change applies, inclusive); `BatchError['field']` gains `'until'`.

- [ ] **Step 1: Branch.** `git fetch && git switch -c sections/18-try-it-engine origin/main`. Expected: new branch at #255 or later.

- [ ] **Step 2: Write the failing domain tests** in `src/domain/monthlyBudget.test.ts`:

```ts
describe('changeBudgetThrough (sections D1)', () => {
  const item = (pence: number): BudgetItem => ({ id: 'a', name: 'Going out', categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', funding: 'equal', destination: { kind: 'account', accountId: 'x' } })
  const budget = { ...defaultMonthlyBudget(), snapshots: { '2027-01': { items: [item(40000)] }, '2027-03': { items: [item(42000)] } } }
  const cut = (items: BudgetItem[]) => items.map(row => ({ ...row, amountPence: row.amountPence - 10000, entryAmountPence: row.entryAmountPence - 10000 }))
  const at = (b: MonthlyBudget, month: string) => resolveBudget(b, month).items[0]!.amountPence

  it('changes every saved month in the range and gives the old items back after it', () => {
    const next = changeBudgetThrough(budget, '2027-02', '2027-07', cut)
    expect([at(next, '2027-01'), at(next, '2027-02'), at(next, '2027-03'), at(next, '2027-07'), at(next, '2027-08')]).toEqual([40000, 30000, 32000, 32000, 42000])
  })
  it('with no end, changes every later saved month', () => {
    const next = changeBudgetThrough(budget, '2027-02', null, cut)
    expect([at(next, '2027-02'), at(next, '2028-01')]).toEqual([30000, 32000])
  })
  it('keeps a saved month just after the end as it is', () => {
    const next = changeBudgetThrough(budget, '2027-02', '2027-02', cut)
    expect(next.snapshots['2027-03']!.items[0]!.amountPence).toBe(42000)
  })
})
```

- [ ] **Step 3:** `npx vitest run src/domain/monthlyBudget.test.ts`. Expected: FAIL, `changeBudgetThrough` is not exported.
- [ ] **Step 4: Implement it.** Read every month from the **original** budget: first add the snapshot at the month after `throughMonth` (if none) holding what that month resolves to now, then rewrite `fromMonth` and each saved month inside the range.
- [ ] **Step 5:** Re-run. Expected: PASS.
- [ ] **Step 6: Write the failing editor test** in `src/pages/BudgetItemEditor.test.tsx` (`// @vitest-environment jsdom`): render the editor on `planExample()`, month `2027-02`, editing the `groceries` item; choose **Until** = `2027-07`, set Amount `3000.00`, save. Assert `onSave` received a batch with `until: '2027-07'`; that `commitItemBatch(document, '2027-02', batch)` gives 300000 in `2027-02`, and 311500 in `2027-08`; that the footer reads `Changes apply: ${formatEditScope({ fromMonth: '2027-02', throughMonth: '2027-07' })}. Then back as before.`; and that `until: '2027-01'` returns `{ error: { field: 'until', message: 'Choose a month from February on.' } }`.
- [ ] **Step 7:** `npx vitest run src/pages/BudgetItemEditor.test.tsx`. Expected: FAIL, no "Until" control.
- [ ] **Step 8: Implement.** `commitItemBatch` uses `changeBudgetThrough` when `until` is set, else `updateBudgetAtMonth` as now. The editor gains a **Until** select under Category and Funding: "No end" (default), then the 24 months from `month`.
- [ ] **Step 9:** Re-run both files, then `src/pages/MonthlyBudget.test.tsx`. Expected: PASS.
- [ ] **Step 10: Browser check** (`s11`, `view=plan&month=2027-02`): open a monthly item, set Until to July 2027 and change the amount, read the footer, save, then step ‹ › to February, July and August. Viewports: 1440×900, 1024×768, iPhone SE (§5 PR 18) and iPhone 17. Reference: the existing editor sheet. Passes when the Until control matches the other fields, the footer stays above the keyboard on SE, February–July show the new amount and August the old one.
- [ ] **Step 11: Docs.** Add "A change that ends" to the budget rules (D1, with the February–July example) and the Until control to the spec's item editor.
- [ ] **Step 12: Commit.**

```bash
git add src/domain/monthlyBudget.ts src/domain/monthlyBudget.test.ts src/domain/budgetItemDrafts.ts src/pages/BudgetItemEditor.tsx src/pages/BudgetItemEditor.css src/pages/BudgetItemEditor.test.tsx docs/recurring-monthly-budget-rules.md docs/product-design-spec.md docs/sections-implementation-plan.md
git commit -m "feat: plan changes can end after a chosen month"
```

---

## Task 2: Try it's engine (PR 18)

**Files:**
- Create: `src/domain/tryIt.ts`, `src/domain/tryIt.test.ts`, `src/test/tryItExample.ts`

**Interfaces:**
- Consumes: `budgetTransfers`, `resolveBudget`, `planFit` (`sectionsModel`), `potKind`.
- Produces (all pence; `by`, `from` are months):

```ts
export type Cut = { potId: string } & ({ pence: number } | { percent: number })
export type Into = { potId: string } | { newPot: { name: string; accountId: string } }
export type PersonEffect = { person: string; gives: number; spareBefore: number; spareAfter: number }
export type PlanEdit = { from: string; until: string | null; cuts: Array<{ itemId: string; pence: number }>; remove?: string[]
  add?: { item: BudgetItem; pot?: BudgetPot; category?: BudgetCategory } }
export type CutResult = { monthly: number; total?: number; byDate?: string; perPerson: PersonEffect[]; fitsAfter: boolean; edit: PlanEdit }
export type Goal = { amount: number; potId: string; newPot?: { name: string; accountId: string }; by: string; from: string; has: number; pots: string[] }
export type GoalOption =
  | { kind: 'spare'; pence: number; short: number }
  | { kind: 'cuts'; spare: number; cuts: Array<{ potId: string; pence: number }>; short: number }
  | { kind: 'later'; by: string; monthsLater: number }
export type GoalResult = { has: number; inflow: number; byThen: number; shortfall: number; monthly: number; options: GoalOption[] }
export type FitOption = { kind: 'undo'; itemId: string; name: string; pence: number; cuts: Array<{ potId: string; pence: number }> }
  | { kind: 'spread'; cuts: Array<{ potId: string; pence: number }> }

export function splitByShare(pence: number, weights: number[]): number[]          // largest remainder, sums to pence
export function flexiblePots(document: BudgetDocument, month: string, exclude?: string): string[]   // D4
export function simulateCuts(document: BudgetDocument, cuts: Cut[], months: number | null, from: string, into: Into): CutResult
export function goalSeek(document: BudgetDocument, goal: Goal): GoalResult
export function goalEdit(document: BudgetDocument, goal: Goal, kind: 'spare' | 'cuts'): CutResult
export function fitOptions(document: BudgetDocument, month: string, want: number, pots: string[]): FitOption[]
export function fitEdit(document: BudgetDocument, month: string, cuts: Cut[], remove?: string[]): CutResult
```

§2.4 writes `goalSeek(document, { amount, potId, by })`; `from`, `has` and `pots` are added so the function stays pure.

**Rules the signatures don't settle:**
- A pot's cut is split across its items by monthly amount and clamps at £0.00. A yearly item loses `12 × pence` from its yearly amount; fixed contributions shrink in proportion.
- `gives` per person = their planned pence before − after (from `budgetTransfers` at `from`).
- A cut's destination item is `funding: 'fixed'` with `contributions` = `gives` (zeros left out), so spare is unchanged. A goal's top-up item (D5) also takes each person's share of the spare used.
- `byThen` = `has` + what the pot is planned to get in each month `from`…`by`; `monthly` = `ceil(shortfall / months)`.
- "By share" (spare across people; the rest across chosen pots) is `splitByShare` weighted by spare, then by each pot's planned monthly amount.
- `later` is the first month the pot reaches `amount` at its planned inflow; omitted when inflow is 0. `shortfall <= 0` gives no options. `by < from` gives `options: []` and `monthly: 0`.
- `fitsAfter` is the household's fit; the per-person figures show anyone still over.

- [ ] **Step 1: Write the fixture** `src/test/tryItExample.ts`, exporting `tryItExample(): BudgetDocument` and `januaryOver(document): BudgetDocument`. Start from `planExample()` and replace `snapshots` with one month, `'2026-12'`. Add joint pots `going-out`, `holidays` and `car` ("Car deposit", `kind: 'savings'`), and `ben-treats` / `ada-treats` ("Treats") in `monzo-ben` / `monzo-ada`; set `bills` to Carries over with `savePotKind`; check `car` at 80000 with `checkPotBalance(…, new Date('2026-12-15T09:00:00Z'))`. Items (monthly, pence): joint, income ratio: bills 478000, groceries 45000, going-out 40000, holidays 40000, car 20000. Ben only: ben-treats 19000, ben-own 75216 (account `monzo-ben`). Ada only: ada-treats 12500, ada-own 58684 (account `monzo-ada`). `januaryOver` adds a `'2027-01'` snapshot: groceries 48000, plus joint items `gym` 3600 and `album` ("Photo album") 6800 in `bills`.

- [ ] **Step 2: Write the failing tests** in `src/domain/tryIt.test.ts`:

```ts
const doc = tryItExample()
const spares = (d: BudgetDocument, month: string) => planFit(d, month).perPerson.map(row => row.spare)

it('the fixture is §3 example 8', () => {
  expect(spares(doc, '2026-12')).toEqual([911, 689])
  expect(planFit(januaryOver(doc), '2027-01')).toMatchObject({ fits: false, over: 11800 })
  expect(spares(januaryOver(doc), '2027-01')).toEqual([-6722, -5078])          // D3
})

it('§3 example 9: We want £3,000.00 in Car deposit by 31 Aug', () => {
  const goal = { amount: 300000, potId: 'car', by: '2027-08', from: '2027-01', has: 80000, pots: ['going-out', 'ben-treats'] }
  expect(goalSeek(doc, goal)).toEqual({ has: 80000, inflow: 20000, byThen: 240000, shortfall: 60000, monthly: 7500, options: [
    { kind: 'spare', pence: 1600, short: 5900 },
    { kind: 'cuts', spare: 1600, cuts: [{ potId: 'going-out', pence: 4000 }, { potId: 'ben-treats', pence: 1900 }], short: 0 },
    { kind: 'later', by: '2027-11', monthsLater: 3 },
  ] })
  const result = goalEdit(doc, goal, 'cuts')
  expect(result.edit.until).toBe('2027-08')
  expect(result.edit.add!.item.contributions).toEqual([{ personId: 'ben', amountPence: 5090 }, { personId: 'ada', amountPence: 2410 }])
  expect(result.perPerson.map(row => row.spareAfter)).toEqual([0, 0])
})

it('§3 example 9: If we cut, funded by what each person cuts', () => {
  const result = simulateCuts(doc, [{ potId: 'going-out', pence: 10000 }, { potId: 'ada-treats', pence: 5000 }], 6, '2027-02', { newPot: { name: 'Wedding', accountId: 'joint' } })
  expect(result).toMatchObject({ monthly: 15000, total: 90000, byDate: '2027-07-31', fitsAfter: true })
  expect(result.perPerson.map(row => row.gives)).toEqual([5696, 9304])
  expect(result.perPerson.map(row => row.spareAfter)).toEqual([911, 689])
})

it('a cut bigger than the pot stops at £0.00', () => {
  expect(simulateCuts(doc, [{ potId: 'ada-treats', pence: 20000 }], 6, '2027-02', { potId: 'car' }).monthly).toBe(12500)
})

it('§3 example 8: Going out and Holidays make January fit', () => {
  const result = fitEdit(januaryOver(doc), '2027-01', [{ potId: 'going-out', pence: 8000 }, { potId: 'holidays', pence: 5400 }])
  expect(result.fitsAfter).toBe(true)
  expect(result.perPerson.map(row => row.spareAfter)).toEqual([911, 689])
  expect(result.edit.until).toBeNull()
})
```

Add: `fitOptions(januaryOver(doc), '2027-01', 11800, pots)` gives `undo` for `album` (6800) with `cuts` totalling 5000, then `spread` with `cuts` totalling 11800; `flexiblePots(doc, '2026-12', 'car')` equals `['groceries', 'going-out', 'holidays', 'ben-treats', 'ada-treats']`; `{ percent: 25 }` of going-out cuts 10000; `months: null` gives no `total` or `byDate` and `until: null`; a new-pot goal has `inflow: 0` and no `later` option.

- [ ] **Step 3:** `npx vitest run src/domain/tryIt.test.ts`. Expected: FAIL, cannot resolve `./tryIt`.
- [ ] **Step 4: Implement `src/domain/tryIt.ts`** to the interfaces and rules above. `perPerson.spareAfter` comes from `planFit` on the applied budget, so build the apply (`changeBudgetThrough` with the edit) as an internal function here; Task 3 exports it.
- [ ] **Step 5:** Re-run. Expected: PASS.
- [ ] **Step 6: Commit.** `git add src/domain/tryIt.ts src/domain/tryIt.test.ts src/test/tryItExample.ts && git commit -m "feat: Try it engine for goals, cuts and fitting a month"`

---

## Task 3: Apply, undo and saved scenarios; ship PR 18

**Files:**
- Modify: `src/domain/tryIt.ts`, `src/domain/budgetDocument.ts`
- Create: `src/domain/scenarios.ts`, `src/domain/scenarios.test.ts`
- Test: `src/domain/tryIt.test.ts`

**Interfaces:**
- Produces: `applyPlanEdit(document: BudgetDocument, edit: PlanEdit): BudgetDocument`; `undoPlanEdit(current: BudgetDocument, before: BudgetDocument, applied: BudgetDocument): BudgetDocument`.
- Produces in `scenarios.ts`:

```ts
export type Scenario = { id: string; name: string; savedAt: string } & (
  | { kind: 'want'; goal: Omit<Goal, 'from' | 'has'> }
  | { kind: 'cut'; cuts: Cut[]; months: number | null; from: string; into: Into })
export function validScenarios(value: unknown): value is Scenario[]
export function saveScenario(document: BudgetDocument, scenario: Scenario): BudgetDocument   // newest first; same id replaces
export function deleteScenario(document: BudgetDocument, id: string): BudgetDocument
```

- `BudgetDocument.scenarios?: Scenario[]`. `validScenarios` checks shape only, **never** that a pot or account still exists.

- [ ] **Step 1: Write the failing tests:**
  - Apply the 9b result: `spares(next, '2027-02')` is `[911, 689]`; `resolveBudget(next.budget, '2027-08').items` equals the original December items; a `Wedding` pot exists; `decodeBudgetDocument(next)` is not null.
  - Same with a `'2027-03'` snapshot already saved: March is cut too.
  - A pot holding a yearly item (`entryAmountPence: 480000, frequency: 'annually'`) and a fixed-amounts item, cut by 5000: `decodeBudgetDocument(applyPlanEdit(...))` is not null.
  - Apply, then rename an unrelated category, then `undoPlanEdit(renamed, before, applied)`: snapshots equal `before`'s, the Wedding pot is gone, the rename stays.
  - `planChanges(next, '2026-12', '2027-01')` after applying the 9a result lists the top-up as `added` and both cuts as `changed` (payday flags them).
  - `scenarios.test.ts`: save then delete round-trips; `decodeBudgetDocument` keeps a scenario naming a missing pot; it returns null for `scenarios: [{ id: 1 }]`; `saveScenario` leaves `budget` and `ticks` identical.
- [ ] **Step 2:** `npx vitest run src/domain/tryIt.test.ts src/domain/scenarios.test.ts`. Expected: FAIL, `applyPlanEdit` and `./scenarios` missing.
- [ ] **Step 3: Implement.** `undoPlanEdit` restores only the snapshot months that differ between `before` and `applied`, and drops an added pot or category nothing references.
- [ ] **Step 4:** Re-run. Expected: PASS.
- [ ] **Step 5: Gate.** Run the local check. Expected: lint clean, all tests pass, build succeeds.
- [ ] **Step 6: Commit and ship PR 18** ("Sections 18: Try it's engine"), per Global Constraints. The only screen change is Task 1's Until. Expected: every check passes, the PR merges, `main` is green.

---

## Task 4: Plan › Try it (PR 19)

**Files:**
- Create: `src/pages/TryIt.tsx`, `src/pages/TryIt.css`, `src/pages/TryIt.test.tsx`, `docs/audit-10/tools/tryit-states.test.ts` (untracked)
- Modify: `src/state/navigation.ts`, `src/state/targets.ts`, `src/App.tsx`, `src/pages/MonthlyBudget.tsx`, `src/pages/budget/BudgetPageHeader.tsx`
- Test: `src/state/navigation.test.ts`, `src/state/targets.test.ts`
- Docs: `docs/product-design-spec.md` (Try it)

**Interfaces:**
- Consumes: everything Task 2 and 3 produce; `ChangeRows`, `planChangeRows`, `planChanges`, `useToast`, `potBalance`.
- Produces: URL `?view=plan&section=try-it&month=<m>` (`NavigationState.section` gains `'try-it'`). `targetLocation({ view: 'plan', month, tryIt })` → that URL, with history state `northTryItWant: tryIt.want` when set.
- Produces: `TryIt({ document, setDocument, month, today, person, want, onBack }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; month: string; today: string; person: string; want?: number; onBack: () => void })`.

**The page** (boards `S2-desktop`, `S2-phone`, `I1`, `I2`): "‹ Plan · <Month>", heading **Try it**, segmented **We want… | If we cut…**, "Nothing changes until you apply it".

| | We want… | If we cut… |
| --- | --- | --- |
| Inputs | "We want [amount] in [pot ▾, with A new pot…] by [month ▾, shown as 31 Aug 2027]" (D6, D7) | **Cut** rows (pot ▾, its monthly amount, £ or %), **Add a pot**; **For** n months / Until we stop, from [month]; **Into** a pot or a new one |
| Answer | "Car deposit has £800.00 and gets £200.00 a month. By 31 Aug that’s £2,400.00." / "£600.00 short: it needs £75.00 a month more, from January" | "£900.00 by 31 Jul" / "£150.00 a month into Wedding · the plan still fits", your own line ("You: …"), "From August the cuts end by themselves" |
| Ways | "Ways to find £75.00 a month": **From spare** ("£16.00 a month: still £59.00 short", not enough) · **From spare and the pots you choose** ("Spare £16.00 · Going out −£40.00 · Ben’s Treats −£19.00", **Choose pots**) · **A later date** ("30 Nov 2027, with no cuts", "3 months later") | — |
| What it does | "January would fit · £0.00 to spare", the change rows (K5), "Payday flags the N transfers that change" | the same |
| Buttons | **Apply from January**, **Save as a scenario**; ↵ applies | **Save as a scenario**, **Apply from February** (this order on phones); ↵ saves |

A pot owned by this device's person reads "your Treats", another's "Ben’s Treats". **Saved** (beside the form on desktop, below on phones) lists name, "If we cut · £900.00 by 31 Jul · Mon 14 Dec", opens into the form, can be deleted, and says "Saved ones don’t touch the plan or payday". Save asks for a name, prefilled with the pot's. Apply shows a toast "3 changes from January" with **Undo**. Entry is **Try it ›** on Plan's title row (desktop) and in the app header slot (phones, board `S1-phone`).

- [ ] **Step 1: Branch and build review states.** `git switch -c sections/19-try-it origin/main`. Write `docs/audit-10/tools/tryit-states.test.ts` to write `docs/audit-6/tools/s17.json` (`tryItExample()`) and `s18.json` (`januaryOver(tryItExample())`); add `s17: '2026-12-16', s18: '2026-12-21'` to `days` in `docs/audit-6/tools/seed.html`. Run `npx vitest run docs/audit-10/tools/tryit-states.test.ts`. Expected: PASS and both JSON files exist.
- [ ] **Step 2: Write the failing tests.**
  - `navigation.test.ts`: `?view=plan&section=try-it&month=2027-01` parses to `{ view: 'plan', section: 'try-it', month: '2027-01' }` and round-trips through `navigateTo`.
  - `targets.test.ts`: `{ view: 'plan', month: '2027-01', tryIt: { want: 11800 } }` lands on that search with `northTryItWant: 11800`.
  - `TryIt.test.tsx` (on `tryItExample()`, `today: '2026-12-16'`, `person: 'ben'`): fill the goal, untick every pot but Going out and your Treats, and see each We want string in the table above (with "your Treats"); typing alone never calls `setDocument`; Apply writes a document where `spares(…, '2027-01')` is `[0, 0]` and Undo restores `budget.snapshots`; Save adds one scenario and leaves `budget` identical; the 9b inputs show "£900.00 by 31 Jul" and ↵ saves; a goal pot with no checked balance shows "It has £" and no answer; a saved scenario whose pot was deleted lists with "This pot is gone" and doesn't open.
- [ ] **Step 3:** `npx vitest run src/pages/TryIt.test.tsx src/state/navigation.test.ts src/state/targets.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement** the route, the entry link and `TryIt`. Use the existing `components/ui` controls and `PageFrame`; lazy-load the page as `App.tsx` does for Trends.
- [ ] **Step 5:** Re-run, plus `npx vitest run src/copy.vocabulary.test.ts`. Expected: PASS.
- [ ] **Step 6: Browser check.**
  - `s17&view=plan&month=2026-12`, desktop 1440 and 1024 as Ben: Try it › → the goal (Tab through the sentence, ↵) against `S2-desktop` and `I1`; Choose pots; Apply; Undo; Save; reopen the saved one.
  - `s17`, iPhone 17 and SE as Ada: If we cut Going out −£100.00 and your Treats −£50.00, 6 months from February, into Wedding, against `S2-phone` and `I2`; Save; Apply; check Plan for February and August, and Payday's change rows.
  - Passes when: figures equal §3 example 9; nothing on Plan changes before Apply; two columns on desktop that don't overflow at 1024; one column on phones with the buttons reachable above the tab bar; the keyboard path works with no mouse.
- [ ] **Step 7: Docs** (spec: Plan › Try it, including D4–D7).
- [ ] **Step 8: Commit.** `git add src/pages/TryIt.tsx src/pages/TryIt.css src/pages/TryIt.test.tsx src/state/navigation.ts src/state/navigation.test.ts src/state/targets.ts src/state/targets.test.ts src/App.tsx src/pages/MonthlyBudget.tsx src/pages/budget/BudgetPageHeader.tsx docs/product-design-spec.md && git commit -m "feat: Plan › Try it for goals and what-ifs"`

---

## Task 5: "Make <Month> fit" opens Try it; ship PR 19

**Files:**
- Modify: `src/pages/PlanAnswer.tsx`, `src/pages/PlanPage.tsx`, `src/pages/TryIt.tsx`, `src/domain/householdState.ts`, `src/domain/sectionsModel.ts` (`fromHomeTarget`), `docs/sections-build-plan.md` (§9)
- Test: `src/pages/PlanAnswer.test.tsx`, `src/pages/TryIt.test.tsx`, `src/domain/householdState.test.ts`

**Interfaces:**
- Consumes: `fitOptions`, `fitEdit`, `TryIt`'s `want`.
- Produces: `HomeTarget`'s plan variant gains `tryIt?: { want?: number }`, and `fromHomeTarget` passes it on. `PlanAnswer` gains `onFind: (want: number) => void`.

- [ ] **Step 1: Write the failing tests.**
  - `householdState.test.ts`: the `make-fit` task's target is `{ view: 'plan', month, tryIt: { want: <over> } }` and its action is "Find it".
  - `PlanAnswer.test.tsx`: update the existing line to "Make January fit before Thu 24 Dec · Find £1,141.87"; clicking it calls `onFind(114187)`.
  - `TryIt.test.tsx` with `januaryOver`, `want: 11800`: shows "We want £118.00 a month, from January", the three changes as rows under **Why**, and three choices (drop the Photo album and find the rest; choose cuts with editable amounts; spread over the flexible pots by share). Typing Going out 80 and Holidays 54 shows "January fits · £16.00 to spare"; Apply is disabled while the month is still over; applying gives a "January fits" toast with Undo, and `householdState` has no `make-fit` task.
- [ ] **Step 2:** `npx vitest run src/pages/PlanAnswer.test.tsx src/pages/TryIt.test.tsx src/domain/householdState.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, and delete the §9 "PR 19" line.
- [ ] **Step 4:** Re-run. Expected: PASS.
- [ ] **Step 5: Browser check** (`s18`, boards `S3-desktop` and `I3`): from Home's task and from Plan's line, desktop 1440/1024 as Ben (↵ on the task, arrows to choose, ↵ to apply) and iPhone SE/17 as Ada. Passes when: both entries land on Try it set to £118.00; the example 8 cuts give £16.00 to spare; Home's task is gone after Apply and back after Undo; Payday flags only joint moves.
- [ ] **Step 6: Gate and ship.** Local check, commit the files above, PR "Sections 19: Try it", merge when green.

---

## Task 6: Tidy-up, the global `I`, and the docs sweep (PR 20)

**Files:**
- Rename: `src/pages/MonthlyBudget.tsx` → `PlanScreen.tsx`; `MonthPage.tsx` → `SpendingScreen.tsx`; `MonthPage.css` → `SpendingScreen.css`; `MonthlyBudget.test.tsx` → `PlanScreen.test.tsx`; `MonthlyBudget.filters.test.tsx` → `PlanScreen.filters.test.tsx`
- Modify: `src/App.tsx`, `src/pages/Spending.tsx`, `src/pages/BringInSheet.tsx`, `src/pages/SettingsPage.tsx`, `src/state/navigation.ts`, `src/copy.vocabulary.test.ts`, `src/styles.css` and page CSS, the strings in Step 5, `docs/product-design-spec.md`, `docs/card-tracker-rules.md`, `docs/transfer-calculation-rules.md`, `docs/recurring-monthly-budget-rules.md`
- Test: `src/App.test.tsx`, `src/pages/SettingsPage.test.tsx`, `src/state/navigation.test.ts`

**Interfaces:**
- Produces: `PlanScreen` (Plan only, no `view` prop), `SpendingScreen` (today's `MonthPage` props); `BringInSheet` gains `pick?: boolean`, which clicks its file input as it opens.

- [ ] **Step 1: Branch** `sections/20-tidy`. **Rename** with `git mv`, split `App.tsx`'s `budgetPage` into the two screens, and point the tests' `view="month"` harness cases at `SpendingScreen`. Run `npx vitest run --exclude 'docs/**' && npm run typecheck`. Expected: PASS with the same test count (a pure rename). Commit.
- [ ] **Step 2: Write the failing tests for `I`** (D8) in `App.test.tsx`: with a card set up, pressing `i` on Home, Plan and Spending opens "Bring in transactions" and calls `HTMLInputElement.prototype.click` once; without a card it does nothing; after a file is read, "Sort N transactions" lands on the Sort flow.
- [ ] **Step 3:** Run it (FAIL), then implement: the shortcut and sheet move to `App.tsx`, opening synchronously (`flushSync`) so the key press still counts as user activation; `Spending.tsx` drops its own `i`. Re-run (PASS). Commit.
- [ ] **Step 4: Settings** (D9). Failing test: `SettingsPage` lists no "Pay & income" or "Categories"; `?view=settings&section=income` redirects to Plan with Income open, `section=categories` to Plan. Implement, run, commit.
- [ ] **Step 5: Copy guard.** In `src/copy.vocabulary.test.ts`, strip `${…}` from prose before matching, and add: `/\bstatements?\b/i` → "bill"; `/^Both$|· Both\b/` → "Either of you" (not "Both went", C10); `/\bto fund\b(?! this item)/i` → "nothing: Home's row says when pay lands". Run it. Expected: FAIL listing "statement" in `RenewalSheet.tsx`, `SpendingMonth.tsx`, `CardSettings.tsx` (three) and `RecurringBillFields.tsx`. Reword each to "bill", update any test asserting the old text, re-run (PASS). Commit.
- [ ] **Step 6: Dead code.** List exports with no importer:

```bash
for f in $(git ls-files 'src/**/*.ts' 'src/**/*.tsx' | grep -v '\.test\.'); do
  for n in $(grep -oE '^export (async )?(function|const|type|interface|class) [A-Za-z0-9_]+' "$f" | awk '{print $NF}'); do
    grep -rqw "$n" src --exclude="$(basename "$f")" || echo "$f $n"
  done
done
```

  and CSS classes with no user: `for c in $(cat src/styles.css src/pages/*.css | grep -oE '\.[a-z][a-z0-9-]+' | sort -u); do grep -rq -- "${c#.}" src --include='*.tsx' --include='*.ts' || echo "$c"; done`. For each hit, check by hand (class names are often built from parts), then delete it or drop its `export`. Also remove Review's rail leftovers. **Keep** the legacy Front reading paths in `domain/fronts.ts`: old documents still need them. Expected after: local check passes. Commit.
- [ ] **Step 7: Docs sweep.** Rewrite the spec's "Month" section under Spending and the flows, and its shortcuts table (`I` anywhere). Then:

```bash
grep -nE "Month tab|view=month|G M|MonthlyBudget|MonthPage|Pay the buffer back|Looks right · confirm|What’s changed|By account switch" docs/product-design-spec.md docs/card-tracker-rules.md docs/transfer-calculation-rules.md docs/recurring-monthly-budget-rules.md README.md
```

  Expected: only lines that describe a redirect or say a thing was retired. Commit.
- [ ] **Step 8: Full browser matrix** (§5 PR 20). For `s1, s4, s6, s7, s9, s11, s12, s13, s14, s16, s17, s18`: Home, Spending, Plan, and every Home task to its step, at 1440, 1024, iPhone SE and iPhone 17 (iPhone 17 Pro Max for Spending, Payday and Plan). Also: `i` on desktop opens the file picker from Home; an old `?view=month&pot=groceries` link lands. Reference: screenshots of the same states on `main` before this branch (capture those first); a rename PR passes only if nothing but the listed copy and Settings rows differs.
- [ ] **Step 9: Gate and ship** "Sections 20: tidy and docs".

---

## Task 7: Final verification of the series

**Files:** Create `docs/audit-10/shots/final-verification.md` (untracked).

- [ ] **Step 1:** On a clean checkout of merged `main`: `git fetch && dir="$(mktemp -d)/north-final" && git worktree add "$dir" origin/main && (cd "$dir" && npm ci && npm run check)`. Expected: lint, all tests and build pass. Then `git worktree remove "$dir"`.
- [ ] **Step 2:** `gh run list --branch main --limit 3`. Expected: CI and Pages deploy succeeded.
- [ ] **Step 3:** For each row, run the named tests, **open the test and confirm it asserts the criterion**, and record pass or gap in the file. A gap gets a test in a follow-up PR, not a tick.

| Criterion | Proved by | Evidence |
| --- | --- | --- |
| K1 sections open with Home's row | shipped PRs 9, 10, 16 | `SpendingPage.test.tsx`, `PotKinds.test.tsx`, `PlanAnswer.test.tsx`; side-by-side with Home in Task 6 step 8 |
| K2 one exception line | PRs 9, 16, 17 | `SpendingPage.test.tsx` "one exception line", `PlanAnswer.test.tsx` |
| K3 flows with records | PRs 3, 11, 14 | `targets.test.ts`, `PaydayFlow.test.tsx` "becomes the record", `potChecks.test.ts` "records who checked" |
| K4 lists scroll | all | Task 6 step 8 wheel and swipe checks |
| K5 changes as rows | PRs 14, 16, 19 | `PaydayFlow.test.tsx` "lists what changes", `TryIt.test.tsx` |
| K6 weekly figure | PRs 2, 10 | `sectionsModel.test.ts` "weekly figure" |
| K7 one freshness voice | PR 9 | Task 6 step 8: Home against Spending |
| K8 your own first | PRs 9, 15, 19 | `SpendingPage.test.tsx` "your pots first", `PaydayFlow.test.tsx` "who’s sending" |
| K9 words | every PR, Task 6 | `copy.vocabulary.test.ts` |
| K10 one check | PRs 6, 11 | `potChecks.test.ts`, `PayBill.test.tsx` |
| K11 palette | PR 13 | `trends.test.ts` "fixed order" |
| K12 targets name the step | PRs 3, 19 | `targets.test.ts`, `householdState.test.ts` |
| §2.7 rules 1–4, 8 | PR 1 | `sectionsRules.test.ts` |
| §2.7 rules 6, 7, 9 | PRs 1, 12, 14 | `PaydayFlow.test.tsx`, `Home.test.tsx`, `monthStages.test.ts` "closes from the 1st" |
| §2 property tests | PR 2 | `sectionsModel.test.ts` "(property)" |
| §3 ex. 1–3 | PRs 1, 2, 10 | `sectionsModel.test.ts`, `SpendingPage.test.tsx`, `sectionsRules.test.ts`, `potChecks.test.ts` "still to move" |
| §3 ex. 4–6 | PRs 6, 11, 12 | `payFloat.test.ts` "example 4", `CheckPots.test.tsx`, `monthStages.test.ts` "a late row reopens" |
| §3 ex. 7 | PR 14 | `paydayFlow.test.ts`, `PaydayFlow.test.tsx` (rules; confirm whether the exact figures are asserted) |
| §3 ex. 8, 9 | Tasks 2, 4, 5 | `tryIt.test.ts`, `TryIt.test.tsx` |
| §3 ex. 10 | PR 16 | `sectionsModel.test.ts`, `PlanIncome.test.tsx` |
| §1.7 gone | PRs 3–17, Task 6 | `copy.vocabulary.test.ts`, Task 6 steps 6–8 |
| C1–C13, F1, F2, L1, L2 | rows above | C13: Tasks 2–5. C12: Task 5 (only `make-fit`). Others: the rows for their section |
| Upkeep ≤ 139 touches a month with the bring-in script (≤ 184 without) | not provable at build | Record "to measure": count sorts, ticks, checks, answers and closes after one full live month |

- [ ] **Step 4:** Report: the three PR links, the gaps found (if any), what §9 still holds, and the live checks left for the household.
