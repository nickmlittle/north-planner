# Spending month trend: implementation plan

> For agentic workers: use superpowers:subagent-driven-development. A fresh Sonnet 5.5 (medium) implementer per task, an Opus 5.5 (high) review after each, then a whole-branch Opus review, then a PR with squash auto-merge.

**Goal:** Spending leads with each side's month as a running-total trend against how you usually do, the record moves one tap away, and one pace rule judges pots everywhere.
**Architecture:** a new pure domain module builds trends from transactions, plans and bills; `monthSpending` takes its "ahead" verdict from it; a shared chart component draws it on Spending and in the pot panel; the record becomes a second view of Spending.
**Tech:** React 19, TypeScript, Vite, Vitest with Testing Library. Run `npx vitest run <file>` per task and `npm run check` before the PR.
**Spec:** docs/superpowers/specs/2026-12-21-spending-month-trend-design.md · **Example:** docs/design/examples/spending/trends.html

## Global constraints
- Money is in pence, computed only in `src/domain`. Pages format and nothing else.
- No new stored data. Saved budgets, tick keys and every existing link keep working.
- Wording rules: recorded figures exact ("£326.70"), estimates rounded with "about"; dates in full ("19 December"); colour only on a section status, with Home's icon and word.
- Pace threshold is the existing `PACE_AHEAD_MIN_PENCE` and `PACE_AHEAD_SHARE` (£10 and 10% of plan), against the estimate when there's sorted history and against an even pace when there isn't.
- With no sorted history, every surface behaves and words exactly as today; existing tests stay green unchanged.
- Fixes never add a new line, label, banner or component; match the example at 375×812, 1440×900 and 2000 wide.

## Review focus (each gets a test in its owning task)
- A refund bigger than the day's spend: the running total dips, never breaks the line or the estimate (Task 1).
- A tracked pot with spending but no plan this month: shown as "£12.00 spent", no estimate, never makes its side heavy on its own (Task 1).
- Money held as expected back is never in the line, and the line ends exactly at `monthSpending`'s spent plus taken (Task 1).
- Early in the month with spending recorded only to last month: no solid line, sentence "Nothing recorded for December yet" (Tasks 1 and 6).
- A shared device ("both"): one section per adult plus Household, as Home (Task 6).

### Task 1: The trend in the domain
Files: create `src/domain/monthFigures.ts` (move `monthTransactions`, `spentByDestination`, `plannedByDestination` here; `cardSpending.ts` re-exports them so no importer changes) and `src/domain/spendingTrend.ts` with `spendingTrend.test.ts`. `spendingTrend.ts` must not import `cardSpending.ts`.
Produces:
- `recordedDay(document, today): string | undefined`, from `reviewFlow(...).bringIn.through`.
- `sortedMonths(document, month, today): string[]`: at most 3, newest first, within the 6 months before `month`, by the spec's rule (statement windows via `parseStatementKey` and `statementWindow`; no row in the month still to sort or waiting).
- `potTrend(document, potId, month, today): PotTrend` with `{ runningPence: number[] (index = day, to the recorded day), comparisonPence: number[] (0..month length), comparison: { kind: 'usual' | 'month' | 'pace'; months: string[] }, estimatePence?: number, plannedPence, spentPence, basis: 'estimate' | 'pace', heavy: boolean, close: boolean, overPence: number }`.
- `sideTrend(document, side, month, today): SideTrend`, the sum of its tracked pots, plus `toSortPence` (rows dated in the month still to sort or waiting, less expected back; only on the side that pays the card), `status: 'on-track' | 'attention' | 'stale' | undefined` and `fixedCosts: { paidPence, allPence, toCome }`.
- Tests: three, one and no sorted months give the comparison kinds and estimates; a pot with no plan in a sorted month falls back to pace; the line ends at `monthSpending` spent plus taken (bills on their day, held rows left out); a refund dips the line; nothing recorded gives an empty line and no estimate; heavy and close at the threshold edges (£10, 10%); a month with a row waiting doesn't count as sorted; toSortPence counts against Household only.
Commit: "domain: month trend for pots and sides".

### Task 2: One pace rule everywhere
Files: `src/domain/cardSpending.ts`, `src/formatting/paceLabels.ts`, `src/domain/householdState.ts`, `src/domain/homeSections.ts`, `src/pages/spendingFormat.ts`, `src/domain/bringIn.ts`, `src/domain/homeFocus.ts`, and their tests.
Consumes `potTrend`. Produces `DestinationSpending.paceBasis?: 'estimate' | 'pace'`; for a steady pot in the current month with sorted history, `status: 'ahead'` comes from `potTrend(...).heavy`, `aheadPence` is the estimate's overspend, `runsOut` is the day the straight estimate line reaches the plan.
Wording on the estimate basis: `aheadText` gives "heading £67 over"; Home's guidance gives "Heading over · about £12 a week keeps it on plan"; `paceWords` gives "heading about £67 over"; stale gives "Looked to be heading over on 8 December". The pace basis keeps today's strings exactly.
Tests: each changed helper on both bases; a Home test with three sorted months where a pot is past an even pace but heading under plan shows On track (and the reverse); the existing Home, Sort and upload tests pass untouched.
Commit: "domain: judge pace by the estimate once months are sorted".

### Task 3: The trend chart
Files: create `src/components/ui/TrendChart.tsx`, `TrendChart.css`, `TrendChart.test.tsx`; export from `src/components/ui/index.ts`; add a case to the dev UiGallery.
Props: `{ running: number[]; comparison: number[]; estimate?: number; plan: number; length: number; recordedLabel?: string; comparisonLabel?: string; label: string; size: 'section' | 'panel' | 'mini' }` (pence). It measures its own width with a ResizeObserver and follows the spec's chart table exactly: Oak solid line and dot, straight dotted Oak estimate, 2px Pebble comparison, 1.5px Lichen plan, end labels in a measured gutter nudged 17px apart, only the recorded day as axis text, 13px Small text, a pointer-only crosshair tooltip that flips left, mini at 88×36 with no labels and `aria-hidden`.
Tests: no dotted line without an estimate; no comparison end label when it's an even pace; the section chart's `role="img"` label; mini is `aria-hidden`; tooltip text for a recorded day and a later day.
Commit: "ui: trend chart".

### Task 4: The record as its own view
Files: `src/state/navigation.ts` (+test), `src/App.tsx`, `src/pages/SpendingScreen.tsx`, `src/pages/Spending.test.tsx`, `src/App.links.test.tsx`.
A plain `?view=spending` will be the trend; `pot`, `transaction` or `section=transactions` open the record. `section=transactions` keeps `pot` now. Move the record into `SpendingRecordView` (same file split as needed), drop its side panel of pots and the task, and add Home's back link "Spending". Until Task 6 lands, the plain view still renders the record, so this task changes no behaviour a user sees except the side panel.
Tests: the link table in the spec, one assertion per row; every existing `openPot` caller still lands on the filtered record.
Commit: "spending: the record as its own view".

### Task 5: The pot panel's trend
Files: `src/pages/PotSheet.tsx`, `PotSheet.css`, `PotSheet.test.tsx`, `src/pages/Home.tsx` (link label only).
For a tracked pot, under the figure: the pot's sentence (from the spec's pot wording) and a `TrendChart size="panel"`. A new `linkLabel?: string` prop; Home keeps "See in Spending", Spending passes "All Groceries transactions". Everything else in the panel is unchanged.
Tests: a tracked pot shows its sentence and chart; a bills pot shows neither; the link label.
Commit: "pot panel: the pot's month trend".

### Task 6: The trend page
Files: create `src/pages/SpendingTrend.tsx`, `SpendingTrend.css`, `SpendingTrend.test.tsx`; `src/pages/SpendingScreen.tsx` renders it for the plain view.
Header: `PageHeader` with the month as its title and menu (calendar month by default, months with transactions only), "Sunday 20 December · spending recorded to 19 December", Upload beside ⋯ on desktop and inside ⋯ on the phone. Sections from `homeSections` sides: name, Home's status markup, the sentence (spec wording, all cases including close, pot over, to sort, usual, nothing recorded, past month), `TrendChart size="section"`, pot rows (figure, line, mini chart) opening `PotSheet` as a sheet, then the fixed costs line and the savings-pot line when non-zero. Then the Transactions group: the card-loop task link with this month's to-sort line, All N transactions, Expecting back · N, Payments to Amex · N.
Tests: each status; each sentence form; a past month has no status and says how it ended; nothing recorded; the task link counts the card but its line counts the month; pot row opens the panel and its link opens the filtered record; shared device sections.
Then check in the isolated origin with synthetic data at 375×812, 1440×900 and 2000 wide beside the example; list anything with no counterpart and fix by removing or changing.
Commit: "spending: lead with the month's trend".

### Task 7: Docs and the PR
Files: `README.md` (Spending paragraph and link notes), `docs/design/design-system.md` (Spending section, a Trend chart component rule, pot panel, the pace rule), `docs/design/examples/README.md` (trends.html; this-month.html is now the record), commit the example and the spec.
Then the whole-branch Opus review, `npm run check`, push, open the PR, arm squash auto-merge, and confirm it merged.
Commit: "docs: Spending as the month's trend".
