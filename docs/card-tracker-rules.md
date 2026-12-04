# Card tracker (Spending) rules

**Status:** agreed with Nick on 11 November 2026. Built in the `card/1`–`card/12` PR series (#126–#137) from the [build plan](card-tracker-build-plan.md), which holds the full design, the Amex export format (§4) and the screens (§7). This document is the contract for what has shipped; keep it current with each PR. Where they disagree, the build plan's decisions (D1–D16, R1) win until this document is updated with Nick.

Related: [transfer calculation rules](transfer-calculation-rules.md) (ticks, Move, Funding), [recurring monthly budget rules](recurring-monthly-budget-rules.md) (calendar months, snapshots), [product design spec](product-design-spec.md) (layout, language, glossary).

## What has shipped

| Part | PR | Code |
| --- | --- | --- |
| Data model, validation, statement and date helpers, Household → Cards | 1 | `src/domain/cardTracker.ts`, `src/pages/CardSettings.tsx` |
| XLSX reader, Amex import, rule matching, synthetic fixtures | 2 | `src/domain/xlsx.ts`, `src/domain/amexImport.ts`, `src/domain/cardSorting.ts`, `scripts/amex-fixture.mjs` |
| Spending tab, Bring in, To sort, manual entry, baseline card data | 3 | `src/pages/Spending.tsx`, `BringInSheet.tsx`, `ManualEntrySheet.tsx`, `src/state/navigation.ts` |
| Sort sheet, suggestions, rules, Sorted by rules, All transactions | 4 | `src/domain/cardSorting.ts`, `src/pages/SortSheet.tsx`, `RulesPanel.tsx` |
| Splits: by amount, half each, funding share, receipt items | 5 | `src/domain/cardSplits.ts`, `src/pages/SplitEditor.tsx` |
| Refund matching, refund of a split, linked rows, payments listed apart; Which purchase is this a refund of? (audit 7) | 6 | `src/domain/cardRefunds.ts`, `src/pages/SortSheet.tsx`, `src/pages/RefundPicker.tsx` |
| This month: planned vs spent, pace, pot detail and chart, pot settings | 7 | `src/domain/cardSpending.ts`, `src/pages/SpendingMonth.tsx`, `BudgetManagement.tsx` |
| Carry-over pots: Free, Check against the bank, annual costs | 8 | `potFree`, `checkPotBalance`, `annualCosts` in `cardSpending.ts`; `src/domain/cardStatements.ts` (settle keys) |
| Statements, statement detail, settle up | 9 | `src/domain/cardStatements.ts`, `src/pages/StatementsPanel.tsx` |
| Month stages, Close <Month>, covers, leftovers and the build-up flag | 10 | `src/domain/monthStages.ts`, `src/pages/CloseMonth.tsx` |
| Home month cards, paydays, England and Wales working days | 11 | `homeMonths` in `monthStages.ts`, `src/domain/workingDays.ts`, `src/pages/HomeMonths.tsx`, `IncomeDialog.tsx` |
| Desktop: keyboard sorting table, side panel, settle up in columns | 12 | `src/pages/SortTable.tsx`, `SpendingSide.tsx` |
| Amex pot 1: set-aside pot setting, moves, what's left to move and its steps | A1 | `src/domain/setAside.ts`, `shareSteps` in `cardStatements.ts`, `src/pages/CardSettings.tsx` |
| Amex pot 2: Move sheet, Spending callout, Undo, moved tags, Home task | A2 | `src/pages/MoveToPotSheet.tsx`, `Spending.tsx`, `HomeMonths.tsx`, `homeMonths` in `monthStages.ts` |
| Amex pot 3: every pot's balance worked out, Check balances, the Amex pot's page | A3 | `src/domain/potBalances.ts`, `src/pages/CheckBalancesSheet.tsx`, `SpendingMonth.tsx` |
| Amex pot 4: settling a statement from the Amex pot | A4 | `settleSteps`, `settleStepDone`, `refreshSettled` in `cardStatements.ts`, `src/pages/StatementsPanel.tsx` |
| Amex pot check 1: should hold, the check, extra and top-ups, covering a bill | C1 | `src/domain/setAsideCheck.ts`, the `gap` flow in `potBalances.ts`, `GapMove` in `cardTracker.ts` |
| Amex pot check 2: the check on the Amex pot's page, Month's Amex row | C2 | `src/pages/SetAsideCheckLead.tsx`, `SetAsidePot` in `SpendingMonth.tsx`, `src/pages/month/PotsSection.tsx` |
| Amex pot check 3: Check balances, settle up's cover line, Home | C3 | `src/pages/CheckBalancesSheet.tsx`, `SettleSteps` in `StatementsPanel.tsx`, `gap` in `homeMonths` and `householdState` |
| Month health 4: one sum per bill and per pot (D1, D2, D13) | health/4 | `src/domain/billSum.ts`, `src/domain/potSum.ts`, `SetAsideCheckLead.tsx`, `PotSumSection` in `SpendingMonth.tsx` |
| Month health 5: pot pages by kind, This week, typical shop, Try an amount (D2, D3) | health/5 | `src/domain/afford.ts`, `src/domain/potSum.ts`, `src/pages/PotLeads.tsx` |
| Month health 8: Can we afford… sheet, the buffer check and the overlap-day month line (P9) | health/8 | `src/domain/afford.ts`, `src/domain/buffer.ts`, `src/pages/AffordSheet.tsx`, `affordText.ts`, `CheckBalancesSheet.tsx` |
| Month health 7: what a bring-in did, Just brought in, earlier months in To sort | health/7 | `src/domain/bringIn.ts`, `src/pages/BroughtInLines.tsx`, `BringInSheet.tsx`, `Home.tsx`, `monthHeads` in `spendingFormat.ts` |
| Month health 9: Expecting back: the Back tick, held lines, the bill's fifth part, refunds, settle up, Not coming back (D11, P7) | health/9 | `src/domain/expectingBack.ts`, `src/pages/ExpectingBack.tsx`, `SplitEditor.tsx`, `MoveToPotSheet.tsx`, `PotLeads.tsx` |
| Month health 10: discounts, original prices and Add discount (D12) | health/10 | `src/domain/cardSplits.ts`, `src/pages/SplitEditor.tsx` |
| Month health 11: How did <Month> go?, leading Home (P8); Needs a look drops a covered overspend | health/11 | `src/domain/monthSummary.ts`, `src/pages/MonthSummaryCard.tsx`, `Home.tsx`, `MonthPage.tsx`, `coveredAtClose` in `cardSpending.ts` |
| Waiting 2: the Waiting mark, what counts where, Close blocked (W1, W4–W6, W10) | waiting/2 | `WaitingMark`, `withSort` in `cardTracker.ts`; `markWaiting`, `clearWaiting`, `transactionsWaiting` in `cardSorting.ts`; `billSum.ts`, `monthStages.ts`, `cardStatements.ts` |
| Waiting 3: Set aside on top, the Waiting section, opening a waiting row (W8, W9) | waiting/3 | `WaitingList.tsx` (the section and `WaitingFields`), `Spending.tsx`, `SortSheet.tsx`; `waitingReason`, `waitingReasons`, `waitedFor` in `spendingFormat.ts` |
| Waiting 4: mark a row waiting: the clock, W and its menu; the sheet's Not ready to sort? (W5–W7) | waiting/4 | `WaitMenu.tsx`, `SortTable.tsx`, `SortSheet.tsx`, `Spending.tsx` |
| Waiting 5: Go through them (W9, WP8) | waiting/5 | `src/domain/goThrough.ts`, `SortSheet.tsx`, `Spending.tsx`; `goThroughTitle`, `goThroughEnded` in `spendingFormat.ts` |
| Waiting 6: Close and Home: Before you can close, Home's waiting rows, waiting on the bill and freshness line (W10, W12, WP10) | waiting/6 | `GoThroughSheet.tsx`, `CloseMonth.tsx`, `Home.tsx`, `homeInbox.ts`, `Freshness.tsx`; `startMonthGoThrough` in `goThrough.ts`; `billParts` in `spendingFormat.ts` |
| Waiting 7: settle up with rows waiting: the buffer covers them, and the Front is recorded (W3, W11, WP3, WP9) | waiting/7 | `src/domain/fronts.ts`; `Front`, `StatementRecord.frontSource`, `bufferSource` in `cardTracker.ts`; `cardStatements.ts`, `potBalances.ts`, `buffer.ts`, `billCover` in `setAsideCheck.ts`; `StatementsPanel.tsx` |
| Waiting 8: paying the buffer back through the Move sheet, and Home's Pay the buffer back (W11) | waiting/8 | `frontsOwed`, `payBackLines`, `paidBackInto` in `fronts.ts`; `moveSteps`, `moveTotal`, `ToMoveRow.front` in `setAside.ts`; `potBalances.ts`, `buffer.ts`, `monthStages.ts`, `homeInbox.ts`; `MoveToPotSheet.tsx`, `setAsideMove.ts`, `Spending.tsx` |
| Review 1: Spending's Review tab as on-page steps: Bring in, Refunds, Sort, Waiting, Set aside, Check the pot, then Done (audit 7, G1–G4, B1–B4, S-1, S-3, S-4) | review/1 | `src/domain/reviewFlow.ts`; `CardTracker.upToDate`, `setUpToDate` in `cardTracker.ts`; `ReviewFlow.tsx`, `Spending.tsx`, `WaitingList.tsx` (`onCopyList`, `embedded`), `BringInSheet.tsx`; `waitingListText` in `spendingFormat.ts` |
| Review 2: refunds match Waiting purchases, and an exact refund cancels its purchase out with no pot (audit 7, R-a, B-3) | review/2 | `merchantKey`, `merchantOf` in `cardTracker.ts`; `cancelsOut`, `cancelMatch`, `cancelOut`, `returnedInFull` in `cardRefunds.ts`; `matchRefundOnImport`; `reviewFlow.ts` (`refunds.toCancel`); `ReviewFlow.tsx`, `TransactionsTable.tsx` |
| Review 3: Home's Amex review route card with the month-end stages, "Includes N to check" on pot cards, and the To do count (audit 7, H-1, H-3, G3, G4) | review/3 | `homeInbox.ts` (`review`, `ReviewRoute`, `homeTodo`, `homeCount`, `PotCard.toCheck`); `Home.tsx` (`ReviewRouteCard`), `Home.css`; `reviewStatus.ts` (`stepStatus`); `REVIEW_STEP_NAMES` in `reviewFlow.ts` |
| Sections 4: Sort as a guided flow: Placed for you (with same as last time), To sort, Questions, To move; no rail, no lock (sections plan §1.3, C2, C6) | sections/4-sort | `sortFlow`, `placedWhy` in `reviewFlow.ts`; `sameAsLastTime`, `lastTimeSort` in `cardSorting.ts`; `amexImport.ts`; `ReviewFlow.tsx` (`SortFlow`), `sortHeadline.ts`, `Spending.tsx` |
| Sections 11: Check pots, one flow per account, since payday, each person their own; Check balances, Pots match Monzo and the pot pages' checks retired (sections plan §1.4, K10, C8) | sections/11-check-pots | `src/domain/potChecks.ts`, `src/pages/CheckPots.tsx`; `checkedSince` in `sectionsModel.ts`; the `check-pots` tasks in `householdState.ts`; `AmexPotLead` in `SpendingMonth.tsx` |

## The contract (decisions D1–D16, R1)

1. **Budget month = calendar month** (D1). Pay that arrives at the end of a month is next month's money. Christmas early pay is January's.
2. **A transaction counts in the month of its date** (D2), whatever statement it's on.
3. **Its statement comes from the export's period** (`statementKey`), not its date (D16, §4.1). Manual entries use the date window.
4. **Everything is sorted** (D3) to a pot or an account. Payments to Amex are not sorted.
5. **Splits are stored as lines that add up to the transaction** (D4): by amount, half each, the 60/40 funding share, or typed-in receipt items.
6. **Refunds go back to the original pot**, in the month they arrive (D5), and lower that pot's share of the next statement.
7. **Settle up once per statement via Joint Monzo** (D6): each pot's share moves to the pay-from account, then the bill is paid by hand from it.
8. **Overspend covers are ticked on the Close month screen** (D7, R1), from the buffer (the pay-from account's main balance) by default, or another pot with money left, or next month's funding (which moves no money).
9. **Leftovers stay in the pot** (D8). A monthly pot holding more than its build-up limit (default 2× its monthly Planned, set per pot) is flagged.
10. **Carry-over pots** (D9) show a balance and what's free, not a pace. **Pace only for steady pots** (D10), a per-pot setting.
11. **One Close button for the household** (D11). Ticks are household-wide for now (D15).
12. **The tab is called Spending** (D12). **Split rules** are modelled but their UI comes last (D13). Every figure is computed from stored data, so a future feed can replace the manual steps (D14).
13. **The Excel export is required** (D16). The CSV isn't supported. Statements for this Amex run from the 25th to the 24th; payment is due 25 days after the close.

## Data model

The tracker is an optional `card` field on the budget document, like `ticks`. A document without it is valid and there is no version bump. `decodeBudgetDocument` validates it with `validCardTracker`; an invalid `card` makes the whole document invalid, as for `ticks`. Every destination must be an existing pot or account, every person an adult, and every transaction's card and statement must exist. Split lines must add up to their transaction. An adult who is a cardholder, a transaction's person, or someone a row is waiting on can't be removed.

Money is integer pence everywhere. Spreadsheet amounts are floats and become pence with `Math.round(value * 100)` (`penceFromAmount`); typed amounts are parsed without floats (`parsePence`).

Types (`src/domain/cardTracker.ts`) follow plan §5.1, with these refinements:

- `CardTransaction.merchant` stores `merchantKey` of the raw description at import. The stored description is whitespace-collapsed, so the padding between merchant and town is gone by then, and suggestions and refund matching need the merchant.
- `TransactionSort.checkedAt` records "Check" on a rule's sort.
- `StatementRecord.finalImportAt` records the final export (an import of the period, taken after its close, that matched Amex's summary), and `settleWithoutFinalAt` the override.
- `MonthRecord.summarySeenAt` records "Seen it" on the month's summary (month-health P8).
- `MonthRecord.allInAt` records "All <Month> transactions are in", and `closedSpent` what each destination had spent at close, for "Changed since closed".
- `PotTracking.keptBuildUpPence` records "Keep it" on a build-up flag.
- `CardTracker.upToDate` (card id → ISO) records the review's "Nothing new: Amex is up to date" tick (audit 7, B2). Validation checks each card id exists and each time parses.
- `PotTracking.checkedBalance` is a `PotCheck`: `{ pence, at }`, plus `reason` (`'spent-outside' | 'transfer-not-made' | 'other'`) and an optional `note` when the figure differs from North's and Explain explained it (audit 8; Check pots, sections PR 11), and `by`, who checked. `checkPotBalance(document, potId, pence, now, why?)` writes it.

Only the reference, date, collapsed description, merchant, pence, card suffix, Amex category, statement and import time are stored for each row. Card Member, address fields and Extended Details are dropped, as are the header block's name and account number.

## Cards (Household)

- Creating a card **requires the closing day (1–28) and the days until payment is due (1–60)**. There are no silent defaults. The form shows the result as you type: "Statements run from the 25th to the 24th. The 24 Nov statement is due 19 Dec."
- The name defaults to "Amex". It's paid from the joint account by default (the first account with more than one owner). The buffer defaults to the pay-from account's main balance and can be any pot or account.
- Cards are mapped to people by the Account # suffix ("Card ending"), stored without Amex's leading minus, never by name. Mapping a suffix gives its earlier unmapped transactions a person.
- There is no delete: a card's transactions and statements depend on it.

## Statements and dates

- For close day *d*, a statement's window runs from the previous close date + 1 to the close date (`statementWindow`). `closeDateFor(date, d)` gives the close date whose window holds a date. Only manual entries use the window; imports use the export's period.
- The due date is the close date + `dueDaysAfterClose` (`dueDate`): the 24 Nov 2026 statement is due 19 Dec 2026.
- Date helpers work on `YYYY-MM-DD` strings in UTC, so a time zone never shifts a day. "Today" is the device's local date.

## Bringing in the Excel export

`importAmexWorkbook(document, cardId, bytes, fileName, now)` reads the workbook and brings it in. It is pure apart from reading the bytes; `now` is the import time.

1. **Read the workbook** with the dependency-free reader in `xlsx.ts`: the ZIP central directory, stored or deflated entries (inflated by `DecompressionStream('deflate-raw')`), the workbook and its relationships to find sheets by name, shared strings (rich-text runs joined, phonetic runs skipped) and cells of type `s`, `inlineStr`, `str`, `n` and `b`, parsed with `DOMParser`.
2. **Check the layout:** both `Transaction Details` and `Transaction Summary` exist, and a row holds the 13 columns in order (row 7 in real exports). Otherwise nothing is imported and the message is "This doesn't look like an Amex Excel export. Download the Excel version of your transactions." A CSV, another spreadsheet or random bytes all get this message.
3. **Read the period** from B1 (`… / Oct 25, 2026 to Nov 24, 2026`, English month abbreviations). The statement is `cardId:<period end>`. Read Previous Balance, Payments & Credits, Charges and Total Balance from the summary sheet (once the statement has closed, Amex calls the total Statement Balance). A missing figure, an unreadable period, or a row whose date or amount can't be read stops the import with a message naming it.
4. **Map each row:** the date (text `DD/MM/YYYY`, or an Excel date serial), pence (`Math.round(value * 100)` for numeric cells), the kind (§4.5: a negative `PAYMENT RECEIVED…`, or a negative blank-category `…PAYMENT…`, is a payment; other negatives are refunds; positives are purchases, fees and interest included), the card ending (without its minus) → person, the Reference, and the statement. A row dated before the period still goes on the export's statement, and counts in the month of its date.
5. **Check the summary** over every row in the file, new or not: positives must equal Charges and negatives Payments & Credits. A mismatch is a warning, not a failure, with the amounts missing. The summary is stored on the statement.
6. **Deduplicate** by Reference; without one, by `date|pence|normalised description|card ending`. Re-importing a file adds nothing; an overlapping export adds only its new rows.
7. **Match refunds, then apply the rules.** Each new refund first looks for its purchase (§6.4, below), among existing transactions and this file's purchases (a file lists newest first, so a refund comes before its purchase). A match wins over the rules. Otherwise, apply the rules to new purchases and refunds (never payments): the first rule, in list order, whose text appears in the normalised description, on its card if it names one. A split rule divides the amount by percent into pennies that add up (floor each share, spare pennies by largest remainder, earlier parts first).
8. **Record** an `ImportRecord` (the last 50 are kept). The result gives the counts for the Bring in sheet: rows, already here, new, sorted by rules, to sort, payments, the summary check and the latest date.
9. **Unknown card endings** are still imported, with no person, and listed so the screen can ask whose card it is. A period that doesn't end on the card's closing day is flagged so the setting can be updated.
10. **A final export:** an import taken after the period's close that matches the summary sets the statement's `finalImportAt` (it is then *complete*, §6.7).

`scripts/amex-fixture.mjs` writes `docs/fixtures/amex-export-sample.xlsx` (15 fictitious rows: a payment, a refund, a row dated the day before the period, a newline in Extended Details, two card endings, a matching summary) and `amex-export-mismatch.xlsx` (Charges £12.34 higher). Tests use only these and workbooks built by `xlsx.testing.ts`. Never put a real export, or anything from one, in the repo.

## What a bring-in did (month-health PR 7)

`importChanges(document, at, today)` in `src/domain/bringIn.ts` says what the import made at `at` changed, as the document stands now. Nothing is stored: the import's rows are the ones whose `importedAt` is `at` (manual entries are never counted), and "before" is the document without them (`withoutImport`). It returns:

- **Sorted to:** the destinations of the added purchases and refunds, biggest first. A split row counts once under each pot.
- **Earlier months:** added purchases and refunds dated before the month of `today`, by month ("3 are October's"). They still count in their own month, as they always did.
- **Pot changes:** each Tracked pot's pace this month, before and after: "Groceries went from on track to £73 ahead". Only pots whose phrase changed are listed.
- **Bills gone out:** added purchases sorted to a Carries over pot.
- **Refunds:** each added refund with the purchase it answers (`refundOf`) and where it went back, or "no purchase found" / "to sort".
- **The bill:** `billSum` of the statement the file was for, as it is now. Null when that statement isn't paid from the Amex pot.

It is null for an unknown import or one that added nothing. The Bring in sheet shows these lines straight after the import, plus the month's verdict (`verdict` in `src/domain/verdict.ts`, on the new document). Home's **Just brought in** card is retired (audit 9): Home asks to review what came in as a task instead.

**To sort by month.** When To sort holds rows from more than one month, each month gets a heading ("November", "October · earlier month"): `monthHeads` in `spendingFormat.ts`, used by the phone list and the desktop table. With one month there are no headings. Close <Month> counts earlier-month rows as before.

## Adding by hand

`addManualTransaction` adds a transaction with id `manual:<uuid>`: a date, description, amount (a refund is negative) and card ending. Its statement comes from the date window (`statementFor`), its merchant is the whole typed description (typed text has no Amex padding), and the rules apply as on import.

## To sort

`transactionsToSort` is every purchase and refund with no sort that isn't waiting (`needsSort`), newest first (by date, then the order they came in). Payments are never listed. "Last brought in" is the latest `ImportRecord`'s time (`lastImport`), so a future feed that records imports updates it the same way.

## Sort (sections plan §1.3, C2, C6; was the Review flow, audit 7)

**Sort** is a flow route (`?view=flow&flow=sort`, `G R`), not a tab: the flow after a bring-in. Spending › Amex is the card's record (no tabs, PR 8) with a **Sort · N** button while there's work. The Bring in sheet's "Sort N transactions" lands here. The six-step rail, "Step N of 6", the Bring in step, the Check the pot step, the Done card, the two "Looks right · confirm N" buttons, the G4 lock on Set aside and Spending's "so far" chips are gone.

- **The header is the task's sentence** (`sortHeadline`): "Today's 15 from Amex · 11 to check · 4 to sort" after a bring-in today, else "Amex · 11 to check · 4 to sort", and "All sorted · £186.40 to move whenever it suits" once nothing is left.
- **No stored progress.** `sortFlow(document, today)` works it all out from the document: `placed`, `toSort`, `questions`, `toMovePence`, `allSorted`, and where it `opens`.
- **1 Placed for you · N** opens first while there's any. Every automatic placement nobody has looked at (C6): a rule's, **same as last time**, an exact refund match, and a refund that cancels its purchase out. A table on desktop (date, merchant, card, amount, **the pot as a select**, why: "Rule TESCO", "Same as last time", "Exact match", "Returned in full"), a list on phones. They already count; nothing waits on this. Changing a pot places the row there by hand, so it leaves the list. The merchant opens the sort sheet (where a rule's row can change the rule too); a pair that cancels out has "Not this purchase…". **Looks right · N** checks them all (`checkRuleSorts`), cancels the pairs out (`cancelOut`), folds the section and opens To sort.
- **Same as last time** (`sameAsLastTime`, on import and on a transaction added by hand): a purchase no rule matches goes where the merchant's newest sorted purchase on the same cardholder's card went, when that was one pot or account that still exists and isn't the Amex pot. It's stored as `by: 'rule'` with no `ruleId` and no `refundOf`, so it's in Placed for you until someone confirms it. Rules win over it.
- **2 To sort · N**: the rows that need a person, newest first, with earlier months headed. Unmatched refunds sit here too. Desktop is the keyboard table: the suggested pot is preselected, so ↵ places it; `/` chooses another pot, `S` splits, `W` asks the cardholder or marks it to discuss, `A` makes a rule. Phones list rows with the suggestion in the meta; a row opens the sort sheet. The Amex pot is never offered (§2.7).
- **3 Questions**: one line per waiting group, the cardholder's first: "Ada · 2 · £71.40 · since Sat 12 Dec", with **Copy the list** for a person (`waitingListText`) and **Go through them**. "To discuss · 1 · £38.00 · since Sun 22 Nov" goes through them. They never block.
- **4 To move**: "£186.40 is sorted and not in the Amex pot yet · whenever suits", with **Move it** (the Move sheet). It's a figure, not a step, and nothing locks it (C2): placements already count. A card with no Amex pot has no To move.
- **The Move sheet** (sections plan §1.3, C4; `movesByPot`): one line per pot the money comes from, the Amex pot's own account first (a move between pots) and others marked **Bank transfer**, money coming back last. Each line has its amount to **Copy** and a tick; "N transactions" folds open to what it covers. Unticking a pot keeps its share to move, so a split row moves its ticked part (`fromTicked` by destination key, audit 8 F4). **Moved £X** records the ticked pots; Undo is a toast. No check follows a move.
- **Pots name the Amex's share** (`AmexShareLine`): a pot page says "£170.70 in Monzo · £22.50 of it the Amex's, to move" ("£22.50 here is the Amex's, to move" before a check) while card spend on it hasn't moved.
- **Any section opens early.** The section heading is its toggle. Home's task lands on the section it names (history state `northStep`: placed, sort, questions, move).
- **All sorted** says what's left to move, and **Done** goes back to where Sort was opened from. Questions and To move stay listed under it.
- **Expecting back** keeps its list (with Not coming back) at the end of Sort until Your Amex questions takes it on (PR 7).
- **Spending › Amex's header (S-4).** While a closed statement isn't settled, it leads with it: "November statement closed Tue 24 Nov · £3,750.76 due Sat 19 Dec · December so far £185.80". Otherwise it shows the open statement as before.
- **On Home** (audit 9, the Home plan; sections plan C4). Sort's work is one task in Home's status: "Review today's transactions" (15 new · 4 to sort, 11 to check), "Check 2 refunds". **The move is deferred (C4):** "Move £186.40 into the Amex pot" is a task only for a closed bill paid from the pot, with To move left on it ("For the November bill · due Sat 19 Dec"), dated by the bill's due date so it joins the status 7 days before. The open bill's To move is never a task, and there's no "Check the Amex pot" task after a move: the Amex pot is checked once, at Pay (PR 6). Bring in is its own task once the last bring-in is 3 days old; each Waiting group is a task for its person or Either of you; the Amex pot's extra or short is a task too. Pay the buffer back is retired (sections F1, PR 6): the Amex pot floats what's waiting at Pay. When a closed bill isn't all in the pot and is due within 7 days, the review task takes the bill's due date. The route card, its month-end stages, "Includes N to check" on pot cards and the To do count are retired; the nav badge is `homeBadge` (product-design-spec, Home).

## Waiting (audit 6, W1–W12)

**Status:** `waiting/2-model` (W1, W4–W6, W10, WP2–WP7), `waiting/3-spending` (W8, W9), `waiting/4-mark` (W5–W7), `waiting/5-go-through` (W9, WP8), `waiting/6-close-home` (W10, W12, WP10) and `waiting/7-front` (W3, W11, WP3, WP9), built 23 November 2026 from the [Waiting build plan](waiting-build-plan.md). A row goes **To sort → Waiting → Sorted**. Waiting is for rows that need the other cardholder, a conversation or an order lookup before they can be sorted. The screens come in later PRs; this section grows with them.

- **The mark** (`CardTransaction.waiting`, W4): `on` is an adult (`{ kind: 'person', personId }`, "Ask Ada") or `{ kind: 'discuss' }` ("To discuss"), with an optional `note` and `at`, when it was first marked. A reason is required and a note is optional (W6). The note is trimmed and kept on one line, up to 140 characters (`WAITING_NOTE_MAX`, WP6). Waiting is a mark on the transaction, never a sort.
- **Validation:** the mark is allowed only on a purchase or refund with no sort, waiting on an adult in the household or To discuss. A mark with a sort, on a payment, for someone else, or with a longer note makes the document invalid.
- **Marking** (`markWaiting`): only a row in To sort (WP4). A sorted row goes back to To sort first. Changing the mark keeps `at`, so days waited count from when it was first marked, not from the purchase date (WP5). **Back to To sort** is `clearWaiting`.
- **Sorting clears it:** every write that sets a sort goes through `withSort`, which drops the mark: `sortTransaction`, `restoreSort`, `sortRefund`, `linkRefund` and rule sorts. Undo of a placing passes the row's old mark to `restoreSort`, so the row goes back to Waiting.
- **Rules never sort a waiting row** (WP7): `addRule`'s "also sorted" skips them. New rows from an import are never waiting. A refund whose purchase is waiting gets the usual suggestions.
- **People:** an adult someone is waiting on can't be removed, as for a cardholder.
- **The list** (`transactionsWaiting`): one group per reason. The Ask <person> groups come first: adults on a card in household order, then other adults. To discuss comes last. Each group has its count and total, with rows newest first, as in To sort.

**On Spending** (`waiting/3`, W8, W9). The To sort tab runs **Set aside** (always on top), then **To sort**, **Waiting** and **Expecting back**.

- **Set aside**, on desktop, is one line: "Set aside in the Amex pot · £172.20 · 6 transactions sorted since Fri 20 Nov", with See the moves (the steps, opened in place), Not all of it and Mark £X moved. On phones, its card moves to the top.
- **Waiting** reads "6 · £212.40" and groups its rows as `transactionsWaiting` does. Each group shows its reason, count, total and **Go through them** (below). Desktop rows show the date, the merchant with its note on a second line (cut short with an ellipsis), the card, the amount and days waited. Phone rows put the date, the cardholder (when they aren't the one being asked), days waited and the note in the meta line.
- **Days waited** count from `at` (WP5): "today", "1 day", "8 days".
- **With nothing to sort** but rows waiting, To sort reads "Nothing left to sort" ("The 6 waiting are below."), never "Everything is sorted".
- **Opening a waiting row** opens the sort sheet. The reason, how long it has waited and the note come first. **Change** shows the reasons as buttons, the cardholder first, then the other adults and To discuss, plus the note box. The footer then reads "Mark waiting · Ask Ada", and the message after it reads "BOOTS 1182 SIDCUP is waiting: To discuss." Choosing a pot leaves Change. **Back to To sort** clears the mark. Placing the row sorts it and drops the mark, and Undo on the tipped-pot toast puts it back in Waiting.

**Marking a row** (`waiting/4`, W5–W7). Only rows in To sort can be marked (WP4). Marking adds no column and no row height.

- **Desktop:** a clock icon sits beside Split, in the same column. Like ✓ Place, it shows only on the hovered or focused row. The clock or the **W** key opens "Not ready to sort?", under the clock, or over it when the row is near the bottom of the window. It lists the reasons with keys: Ask <cardholder> ("Ada's card") first, then the other adult and To discuss ("Both of you"). The cardholder starts chosen, so W then Enter marks a row. 1–3 choose a reason, the note box is optional, and Enter marks it from anywhere in the menu except Cancel. Enter on a reason button marks that reason. Esc and Cancel close it and put focus back on the row. A click elsewhere closes it too. Once a row is marked, it leaves the table and focus moves to the next row, as after placing one. The table's key line adds "W waiting".
- **Sort sheet** (phones, and any row in To sort opened on desktop): **Not ready to sort?** ("It leaves To sort and counts in no pot until it's sorted.") shows the reasons as buttons, with none chosen. Choosing one works like choosing a pot: the footer becomes "Mark waiting · Ask Ada" and the note box appears. Tapping the chosen reason again, or choosing a pot, goes back to Place. Enter in the note box marks it. The section isn't shown on a sorted row or on one already waiting, which uses Change instead.
- **After marking**, the message reads "ZARA UK LONDON is waiting: Ask Ada." with **Undo**, which puts the row back in To sort ("ZARA UK LONDON is back in To sort.").

**Go through them** (`waiting/5`, W9, WP8). It steps through one waiting group in the sort sheet, one row at a time. It opens from the Waiting group headings, from Home's waiting rows, from Close (`waiting/6`) and from the statement page's Waiting on this bill (`waiting/7`). `GoThroughSheet` runs it over whichever page opened it, so it ends back there.

- **The queue** (`goThrough.ts`) is fixed when it opens (WP8): the group's rows in its order, with its count and total. Close's queue (`startMonthGoThrough`) is every row waiting from that month, all reasons in one queue, in `transactionsWaiting`'s order (the cardholder's group first, To discuss last). Rows marked later join the next go-through, so "1 of 4" never shifts. A row that is no longer waiting (sorted, or sent back elsewhere) drops out and counts as gone through. Only which rows have been dealt with is kept. What happened to each one is read from the document.
- **The sheet** is titled "Go through with Ada" ("Go through what's to discuss", or Close's "Go through November's waiting"). Under the title it reads "1 of 4 · £154.40" (phones leave out the total), with a progress bar. The row's name, amount and date come first, then its reason, days waited and note, with **Change** and **Back to To sort**. The pots, Always, Split and Receipt items work as they do in the sort sheet.
- **The footer** has **Skip · still waiting** ("Skip" on phones) and Place, then "Next: BOOTS 1182 SIDCUP · £23.45", followed by the next row's note on desktop. The last row has no Next line.
- **Moving on:** Place, Skip, a new reason or note (Mark waiting), Back to To sort, and linking a return all move on to the next row. Focus lands on Place, or on Skip when nothing is chosen, so Enter walks the group. The same sheet stays open, and each row starts afresh: its suggestion chosen, nothing ticked. A placing that tips a pot gets no toast here, because the impact line says so before Place.
- **Split** opens the split editor. Saving it counts as sorted and goes on to the next row. Cancel comes back to the same row.
- **The end:** "Gone through 4 with Ada: 3 sorted, 1 back in To sort, 1 still waiting." Parts at zero are left out. Closed part way, it reads "Gone through 2 of 4 with Ada: …", and says nothing if no row was gone through. Close's reads "Gone through November's 6 waiting: …" ("Gone through 2 of November's 6 waiting: …"). On Spending it's the status line, on Home a toast, and on Month the month's status line. On Spending, focus goes back to the Go through them button. If that group has gone, it goes to the first group's button, or to the To sort tab when nothing is waiting.

**On Close and Home** (`waiting/6`, W10, W12, WP10).

- **Close <Month>:** its first section is **Before you close November** (it was "Before you can close"; audit 8, D4), shown while it can't close or rows wait. Rows to sort come first ("2 transactions to sort", Sort them). Waiting rows from the month are one row, a note rather than a blocker: "6 waiting · £212.40 · Ask Ada 4 · To discuss 2", "You can close now. They count in November once they're sorted, and November then shows "Changed since closed" with Close again.", with **Go through them**. Late postings come next (Bring in transactions, All November transactions are in). Once they're all in, a done row reads "All November transactions are in · Brought in Thu 3 Dec · nothing to sort". While rows wait, a line under the covers reads "The 6 waiting aren't counted yet, so these figures may change once they're sorted." Close November is enabled with rows waiting (D4 reverses W10). Home's Close row and Start <Month>'s Later say "6 waiting will count once sorted"; the review's Waiting step and Done panel say they don't hold Close up.
- **On Home** (audit 9): one task per waiting group, in `transactionsWaiting`'s order: "Answer 2 Amex questions" (owned by that person) or "Talk through 2 Amex rows" (Either of you), with the group's total and when it started waiting: "£64.98 · waiting since Sat 12 Dec". Questions rank just after anything due within 3 days, because they unblock someone. **Answer them** opens the group's go-through over Home. Close's task says what's waiting: "2 waiting will count once sorted".
- **The freshness line** adds the count: "Amex sorted to Sun 22 Nov · 3 to sort · 6 waiting ›", the link opening Spending's To sort. It reads "all sorted" only once nothing is to sort or waiting.
- **Every bill line** adds "£212.40 waiting" between To sort and Expecting back (`billParts`): Home's Amex row (`billSentence`), Month's Amex row, Bills it pays, How did <Month> go? and the statement page's "In the Amex pot" row.

**What counts where** (W1). Waiting rows count in no pot, no pace and no move, the same as rows to sort.

| Where | With Waiting |
| --- | --- |
| `transactionsToSort`, Spending's tab count, the nav count, Home's Sort task | Rows to sort only, not waiting |
| Spent, Left, pace, To move, Expecting back, Needs a look | Unchanged: waiting rows have no sort, so they're left out |
| `potSum`'s and `afford`'s To sort | Rows to sort only |
| `billSum` | Adds **Waiting** (`waiting`, `waitingPence`): its rows' amounts less anything they had moved, the same as To sort. **Covered** needs none waiting. |
| `freshness` | Adds `waiting`, the count: "· 6 waiting" (`waiting/6`) |
| `closeMonthPlan` readiness | `waiting` is counted apart from `toSort`. **Waiting doesn't block Close** (audit 8, D4; W10 made it block until then): a row sorted after Close shows Changed since closed, with Close again. Home's "All <Month> transactions sorted" is still done only once nothing is waiting. |
| `statementSummary` | `waiting` is counted apart from `toSort`. On a bill paid from the Amex pot, **ready** and **settled** allow rows waiting: the buffer covers them at Pay (W11, `waiting/7`). A statement that settles once, before the Amex pot, still needs every row sorted, waiting ones included, because its shares must add up to the bill (WP3). |

> **Superseded by "Pay, with the Amex pot as the float"** (sections plan F1, PR 6). Pay records no Front and there's no pay-back; a Front already in a document still reads as below, and its rows still pay its source back when they move.

**Settle up with rows waiting** (`waiting/7`, W3, W11, WP3, WP9). A bill paid from the Amex pot can be paid while rows are still waiting. The Amex pot pays what's in it for the bill, and the buffer **fronts** the rest. The household pays Amex from Monzo Joint's main balance after moving the Amex pot's money out, so with the buffer as Joint's main balance, covering needs no extra transfer.

- **The Front** (`Front` in `card.fronts`, `src/domain/fronts.ts`): written by ticking Pay on a bill paid from the Amex pot while rows wait (`setSettleTick` → `recordFront`). It holds the Pay tick's time, the source, and each waiting row with what it still owed the Amex pot: its amount less anything it had moved before it was unsorted (`frontPlan`, the same as `billSum`'s Waiting). Rows that owe nothing are left out, and with nothing waiting there's no Front. Ticking Pay again records it afresh. **Unticking Pay removes it** (WP9). There's at most one per statement (`front:<statementKey>`).
- **The source** ("Cover the waiting from", `StatementRecord.frontSource`, `setFrontSource`) is chosen before Pay. It defaults to the card's buffer (`bufferSource`: Buffer for overspends, else the pay-from account's main balance, never the Amex pot) and can be any pot or account but the Amex pot. Choosing the buffer clears the choice. The Front stores the source it was paid from.
- **Validation:** each Front's card, statement, source and rows must exist, with at least one row, and no statement has two. A chosen source must be an existing pot or account.
- **Readiness:** on a bill paid from the Amex pot, rows waiting don't block **ready** or **settled**, only rows to sort do. The bill counts as settled at Pay (W11). Once a fronted row is sorted it's no part of the statement's "Move the rest" step (it pays the buffer back instead, `waiting/8`), so the bill stays settled. A statement that settles once still needs every row sorted (WP3).
- **Balances:** the Amex pot's `paid` flow is the Pay tick less the Front. A source pot has a `front` flow out at the Pay tick's time ("Covered the waiting on Amex"). A source that is the buffer account comes off `bufferBalance`. Should hold and the Amex pot check don't change: a paid bill never counts in Should hold, and the pot paid only what it held for it. `setAsideStatements`' paid figure is the Pay tick less the Front.
- **Covering the bill** (`billCover`): before Pay, the Amex pot only has to cover the bill less what's waiting (`waitingPence`): "The Amex pot covers its part exactly." ("· £5.80 to spare"), or "£9.20 short of its part: top up the Amex pot before you pay."
- **The statement page:** the Pay step reads **Pay Amex from Monzo Joint** on every bill paid from the Amex pot. While rows wait and before Pay, a box under it reads "£649.23 from the Amex pot + **£212.40 from the buffer** for 6 waiting.", then **Cover the waiting from** (the buffer first, "Monzo Joint (the buffer) · £500.00, checked Thu 10 Dec", then every pot and account by owner, a checked pot with its balance), "North keeps track. Once they're sorted, their pots pay the buffer back." and the cover line. A source other than the pay-from account's main balance adds "Move £212.40 from Holidays to Monzo Joint before you pay." Once paid, it reads what was covered and from where. The summary adds the bill's parts: "In the Amex pot £649.23 · Waiting · 6 £212.40", or once paid "From the Amex pot £649.23 · From the buffer for 6 waiting £212.40". The header's status shows settle progress, not "6 waiting", once the waiting rows don't block.
- **Waiting on this bill** ("6 · £212.40", `statementWaitingGroups`) lists the statement's waiting rows by reason ("Ask Ada · 4", its total, **Go through them**, "Go through" on phones), each opening the go-through over the statement page; its end message shows under the list. A note says what sorting them does: before Pay, "Sort them before you pay, and they go into the Amex pot as usual: the buffer covers less."; once paid, "Once they're sorted, their pots pay the buffer back."; on a statement that settles once, "The October statement settles once, so sort them before you settle up."

**Paying the buffer back** (`waiting/8`, W11). Once a fronted row is sorted, its money goes back to the Front's source instead of into the Amex pot, through the same Move sheet and the same `SetAsideMove`.

- **Which lines pay back** (`paidBackBy`, `payBackLines`): a move's lines for a row on a Front, moved after the Front's Pay tick. Nothing new is stored: unticking Pay removes the Front, and its pay-backs become ordinary Amex pot moves (WP9). Undo on the move undoes the pay-back.
- **The steps** (`moveSteps`): every line is gathered in the Amex pot's account as before (Out of each pot, Send to Monzo Joint). Into the Amex pot is only what isn't paying back (`totalPence`); each source gets its own `payBack` (`payBackPence` in all). A source that is that account's main balance needs no further step (the money stays there). A source pot there gets **Into <pot>**; another account gets **Send to <account>** (then Into its pot). A line already at the source (a row sorted to Joint's one-offs when the buffer is Joint's main balance), or in the Amex pot, moves no money, but recording it still clears what that row owed.
- **Balances:** the Amex pot's `set-aside` flow leaves pay-backs out (`moveTotal`). A source pot gains a `paid-back` flow ("Paid back for the waiting"), and `bufferBalance` adds what's paid back since the buffer was checked (`paidBackInto`). The spending pots' outflow is as for any move. Should hold, the Amex pot check, `setAsideStatements`' moved figure and the bill's settled state don't change.
- **Owed back** (`frontsOwed`): per Front, each row's amount on it less its lines moved since Pay (`owedPence`). `toMove` and `toMovePence` are the sorted rows still to move and the money that moves; `unsorted`, `unsortedPence` and `waiting` are the rows not sorted yet.
- **The Move sheet:** under the steps, "£88.00 stays in Monzo Joint's main balance. It pays the buffer back for the November bill. £124.40 is still owed, for the 4 still waiting." ("goes into Holidays" for a source pot; "It pays Holidays back"). Into the Amex pot's step adds "Only December's". What it covers splits into "Pays the buffer back · November bill" and "Into the Amex pot · December bill". The button counts everything leaving the pots ("Moved £133.10", Nick's call), and the message names both: "Moved £45.10 to the Amex pot and £88.00 back to the buffer."
- **Spending's Set aside band** adds the same line under it, and Mark £X moved counts both. Its figure is the Amex pot's part; with only pay-backs to move, the band reads "Pay the buffer back · £88.00 · 2 transactions sorted since …".
- **On Home** (audit 9): the review's move into the Amex pot leaves fronted rows out, and **Pay the buffer back** ("£88.00 · for the November bill"; "Pay Holidays back" when the bill chose another pot to cover them) is its own Either of you task, opening Spending's Review. It goes once nothing for the Front is left to move.

## Sorting and suggestions (§6.3)

- **Suggestions** (`suggestions`), in order and without repeats: every destination the same merchant went to last time (the most recent sorted transaction with that `merchant`; each line of a split), the cardholder's own pots (pots in accounts owned by that person alone, A–Z), joint pots (accounts with more than one owner, A–Z), the joint account (the card's pay-from account's main balance), then the buffer if it's set to somewhere else. A card ending with no person gets no personal pots. The sheet shows the first six; "All pots and accounts" lists the rest.
- **The Amex pot is never a sort destination** (sections plan §2.7, rule 1). It holds money for the bill, so `suggestions` skips it (even when the merchant last went there), and every sort list (the sort sheet, the desktop sort table's select, the split editor, a rule's destination) uses `sortDestinationGroups`, which leaves it out. Spending's filters still list it.
- **Sorting by hand** (`sortTransaction`) stores the lines with `by: 'person'`. The lines must add up to the transaction, and payments are never sorted. "Move back to To sort" removes the sort.
- **Always** (`addRule`) adds a rule at the end of the list with the edited text (uppercased) and, optionally, the card ending, and sorts every transaction still to sort that it matches (`by: 'rule'`). The tapped transaction itself is sorted by hand.
- **Changing a rule's sort**: when the sort sheet re-sorts a rule-sorted transaction with "Change the rule too", the rule's destination changes (`updateRule`) and the transaction becomes a sort by hand. Other transactions the rule sorted keep their sort.
- **Sorted by rules** lists rule sorts with no `checkedAt`; "They all look right" sets it (`checkRuleSorts`).
- **Rules** apply top to bottom; `moveRule` swaps neighbours, `updateRule` edits the text, card and destination, and `deleteRule` removes one. Editing or deleting a rule never changes past sorts. Split rules (D13) are shown read-only; their editing UI is later.

## Splits (D4)

- A split is a sort with more than one line. Lines keep the transaction's sign (amounts are typed as positive) and must add up to it exactly; Save waits until "Left to place" is £0.00.
- **Half each** and **the funding share** (`halfEach`, `byFundingShare`) give one line per adult, divided with `splitByPercent` (equal weights, or the month's positive employment income per adult, as Transfers' income ratio uses). Each part goes to the person's own pot (A–Z), else their own account, else the card's pay-from account. The button names the share in whole percent ("60/40"); it shows only with two or more adults and some employment income.
- **Receipt items** (`receiptLines`): each typed item is a line with its `item` name; "Everything else" takes what's left as one more line (left out when nothing's left). Items (after any discount) worth more than the transaction can't be saved.
- **Discounts** (month-health PR 10, D12): on a purchase, Receipt items takes **original prices** and has an **Add discount** button: an amount or a percentage, with a tick per item for the items the code covers (all ticked to start). `discountPence` turns a percentage into pence off the covered items' original prices (rounded to the penny). `spreadDiscount` spreads the discount over the covered items in proportion to price, in whole pennies by largest remainder, leftover pennies going to the largest items first, so the shares always add up to the discount; a penny never takes an item to nothing. A discount of nothing, one with no item covered, or one that takes the whole of the covered items can't be saved.
  - Each covered line stores the **discounted** amount in `amountPence`, so every figure (spending, moves, Left, held lines, refunds) reads it as before, and keeps the price before the code in `originalPence`. The sort keeps `discount: { pence, percent? }` so the sheet reopens with original prices, the same ticks and the same code. Resaving without a discount removes it.
  - The check against the charge: the sheet says "£165.00 of items − £17.00 discount = £148.00". The discounted items can't come to more than the charge; what's under it still goes to Everything else (postage, an item not typed), so Save stays off only while the items are over the charge or the discount is invalid. A Back tick holds an item at its discounted price.
  - Not on refunds, and a refund's lines never carry a discount.
- `totalsByDestination` adds the lines up per pot or account ("By pot"); `splitLabel` gives "Split · 4 pots", or "Split · 3 ways" when an account is one of them.
- **Split rules** (D13): `SortRule.split` holds percentages that add up to 100, and `ruleLines` turns them into lines with `splitByPercent`. There's no UI to make one yet.

### Your Amex questions (sections plan §1.3, PR 7)

The cardholder answers their own questions on their own device. Home's "Answer 2 Amex questions" task, opened on the device whose person the rows ask (Settings › On this device), opens **Your Amex questions** (`AnswerSheet.tsx`, `GoThroughSheet`'s `answering`). It's the same go-through queue (W9, WP8), titled "Your Amex questions · 1 of 2". Each row shows the merchant, the amount, "Tue 3 Nov · your card ··41001" and the note. The answers are buttons:

- **Mine** places it in the first suggestion (never the Amex pot), named under the button ("Into Spending · Starling Ada").
- **Mine · some is going back** places the whole purchase there, held as expecting back with no amount (`someGoingBackLines`; see Expecting back).
- **Not mine** offers a pot or account to choose (never the Amex pot), or **Talk it through**, which marks it To discuss and keeps the note.
- **Split it** opens the split editor.
- **Skip for now** leaves it waiting.

With no suggestion, Mine and its "some is going back" twin are disabled and the third button reads "Choose the pot". None of the sorter's tools appear: Change, Back to To sort, Always and the rule fields stay on the sorter's sheet. On any other device (Ben's desk, a shared device) the same group opens the sorter's "Go through with Ada", as before.

## Expecting back (month-health plan D11, P7)

**Status:** month-health PR 9 (`health/9-expecting-back`), built 16 November 2026. `src/domain/expectingBack.ts`.

- **Some is going back (sections F2, PR 7):** a purchase answered "Mine · some is going back" is one line, the whole amount, ticked Back with no item (`someGoingBack`). No amount is asked for: the whole purchase is held, floated at Pay, and the list reads "Some is going back · the net shows once the refund is linked". Linking the refund shows "£148.00 bought · £45.00 came back · £103.00 net". That's everything back counts the net in its pot ("Linked to ASOS · 26 Nov. £103.00 net in Spending · Ada."), and the linked refund reads "The return for ASOS · 26 Nov · £103.00 net".
- **Marking:** Receipt items has a **Back** tick per item, on purchases only (not refunds, not By amount, not Everything else). A ticked item's line stores `expectingBack: true`. Saving says "ASOS: £79.00 expecting back, held in its pot until the refund (or Not coming back)."
- **Held** (`heldOut(tracker, today)`, per transaction and destination): until the refund is linked or the purchase's bill has its **Pay tick** (audit 8, D5; it was until the close date), and after Pay while that Pay tick's Front covers it (`heldInPotNow`), all its held lines are left out of spending (`spentByDestination`, so Left, pace, the verdict, the chart and Close) and out of moves (`pendingLines`, so `toMove`, the Set aside block, the Move sheet, `waitingShares`). The money stays in its pot, so a Tracked pot's sum still adds up: held money is part of Left, not Waiting.
- **Refunds:** a refund linked to the purchase (`refundOf`) whose lines carry `expectingBack` refunds held money. **On the same bill** it cancels it: the cancelled part of the purchase and the refund are left out of spending and moves for good, so nothing moves even after the bill closes. A partial refund leaves the rest held (£79.00 held, £47.00 refunded: £32.00 still expecting back).
- **Linking a return to its order** (health 9b, `linkRefund`): North never guesses. On import (`matchRefundOnImport`), a refund from a shop with an order whose returns are still out is left to sort, unlinked; its To sort row says "Link to an order? asos.com £72.98 · Tue 3 Nov" (desktop: a Link it button, and Enter opens the sheet). The refund's sort sheet leads with **Is this a return?**: the orders with returns out (`ordersWithReturns`: dated on or before the refund, the same shop first, newest first), each "£53.98 expected back · bought Tue 3 Nov". Choosing one shows "£53.98 expected · £51.28 came back", then:
  - **That's everything back** (primary): the refund's lines go against the order's items still out (`linkLines`, item by item, marked `expectingBack`), and the order's held lines get `notComingBackAt`. The order is settled: the difference (a code, postage) counts as spending, and it leaves the list.
  - **More to come**: the same lines, and the rest stays expecting back for the next refund.
  - A refund bigger than what was out sends the extra to the order's biggest kept line as an ordinary refund ("Link it").
  - A linked refund's sheet says "The return for asos.com · 3 Nov: Coat." with **Change**. A refund sorted the old way, or before the Back ticks, can be linked at any time from Transactions, so the order of the two never matters.
  - The plain "Matches …" refund block steps aside while a refund is a return; the pot list is still there for an ordinary refund.
- Sorting a refund by hand to a held line of its matched purchase (`sortRefund`, a line choice) marks it too; the sort sheet labels such a line "Expecting back".
- **Settle up (D5; since sections F1 the Amex pot floats it and it stays held until the refund or Not coming back, with no Front and no pay-back):** a return still held when the bill is paid isn't moved into the Amex pot. The buffer covered it at Pay, as it covers waiting rows: `frontPlan` adds each held purchase on the bill at what's still out (`held: true`), and the Pay tick's Front records it. It stays held in its pot after Pay. The statement page reads "From the Amex pot £649.23 · The buffer covers 6 waiting £212.40 · The buffer covers 1 return on its way £53.98"; the Pay caption says "for 6 waiting and 1 return on its way" and "A return pays it back when its refund lands, or from its pot if it's not coming back."; and the bill's Expecting back list explains the two outcomes. Home's "Pay the buffer back" row adds "£53.98 still owed for 1 return on its way" (`FrontOwed.returns`).
  - **The refund lands before Pay:** on the same bill it cancels as above, so the buffer covers nothing for it. On the next bill it's an ordinary refund and the Front is smaller by it.
  - **Pay first, then the refund:** linked, it releases the held part. The refund (an ordinary refund on its own bill) moves back out of the Amex pot into the purchase's pot, and the purchase's released part, now a fronted row to move, pays the buffer back from that pot. Two moves, each through an existing step; the pot ends where it started.
  - **Not coming back after Pay:** it counts as spending in the purchase's month, and its pot pays the buffer back.
  - A bill paid before D5 (a Pay tick with no Front for the purchase): held stops at Pay, which is what the old close-date rule had already done.
- **A refund after settle up** (on a later bill, for a purchase not held) is an ordinary refund: it counts in its own month, moves back out of the Amex pot, and, being marked, clears the purchase from the list.
- **Not coming back** (`notComingBack`, P7) and **That's everything back** share one mark, `notComingBackAt`: nothing more is coming back. What linked same-bill refunds cancelled stays cancelled; the rest counts as spending in the purchase's month and moves. Undo (`comingBackAgain`) removes the stamp.
- **Spending › Expecting back** (`expectingBack`): a section under To sort and Set aside ("When the refund comes in, open it and link it to its order."), and on the Amex pot page under Bills it pays: each purchase with something still out, newest first: its name and what's out, the held items ("Coat £45.00 · Boots £34.00 · £47.00 refunded"), "Bought Thu 26 Nov · marked Back 4 days ago" (from the sort's time), where it is ("Held in Spending · Ada until the refund (or Not coming back)", "Held in Spending · Ada · the buffer covered it at Pay, and the refund pays it back", or "Paid with the December bill: a refund moves it back") and **Not coming back** with an Undo toast.
- **Elsewhere:** the bill's fifth part in every bill line ("£79.00 expecting back": Bills it pays, Month's Amex row, the statement page, Bring in's bill sum, Home's bill card); a pot page's lead says "£79.00 expecting back · held here until the refund (or Not coming back), not spent" (`heldInPot`; Tracked pots this month, Funded only pots beside Next move); a pot's transaction rows add "£79.00 expecting back"; split lines on Spending add "· expecting back"; the Move sheet says "ASOS: £79.00 expecting back stays in Spending · Ada until the refund (or Not coming back)."
- "Where it went" and Needs a look's reason (`merchantBreakdown`, `lookReason`) leave held money out too, so a pot's brands add up to its card spend.
- **Not built:** the Move sheet naming each pot's parts ("Netflix £9.99 + ASOS kept £69.00 − ASOS refund £42.00"); the typical shop still reads the full lines.

## Refunds (D5, §6.4)

- **Matching** (`findRefundMatch`, from `refundCandidates`): purchases on the same card ending with the same merchant, dated on or before the refund and no more than 180 days earlier, with at least the refund's amount not refunded already (by other refunds linked to them), and not a purchase that another refund still to sort pays back exactly (that one is its pair). An exact amount wins, then the most recent. With no exact amount, North matches only when there's one possible purchase. When several could be it, it doesn't guess (audit 7): the refund is left to sort, with "Which purchase is this a refund of?".
- A **sorted** refund with no `refundOf` has no purchase (`refundPurchase`). It was sorted by hand, so nothing is matched to it afterwards.
- **Where it goes back** (`refundPlan`): a purchase with one line → that pot or account; a split purchase with a line of exactly the refund's amount → that line; any other split → the user picks a line or "Spread across the split" (`spreadLines`: in proportion to the lines, pennies by largest remainder); an unsorted purchase → the usual suggestions.
- **On import** (`matchRefundOnImport`): an exact match that cancels out is linked and left to confirm (see Returned in full); otherwise a clear match sorts the refund straight back with `by: 'rule'` and no `ruleId` (so it shows under Sorted by rules, tagged Refund, for checking) and sets `refundOf` (with `lineIndex` for an exact split line). An unclear match only sets `refundOf` and leaves the refund to sort.
- **By hand** (`sortRefund`): choosing a line, spreading, or any other pot or account sorts the refund and sets `refundOf`. The refund counts in the month of its own date, and lowers its pot's share of the statement it's on.
- **Which purchase is this a refund of?** (audit 7, `RefundPicker`, `pickRefundPurchase`). Opened from the sort sheet: "Which purchase is it a refund of?" when nothing matched, "Not this purchase…" when something did. Sort's Placed for you uses "Not this purchase…", which opens the sheet on it; an unmatched refund in To sort opens the sheet, where "Which purchase is it a refund of?" is the first choice.
  - It lists `refundCandidates`: the same shop on the same card, exact amount first, then newest, each with its pot or Waiting reason. "Show all purchases" widens it to every purchase on the card, with a search.
  - While it's open, the pots, Place and Always step aside: linking is the one action.
  - Choosing a purchase says what linking does; then **Link to this purchase**. If the amount is exact and the pair cancels out (see Returned in full), it's cancelled out at once: picking it is the check. If the purchase went to one place, the refund is sorted back there (`by: 'person'`). If it was split, the refund is linked and the sheet asks which part.
  - Any earlier sort of the refund is replaced. A refund that already cancelled out can't be re-linked.
  - **None of these · put it in a pot**: the refund is placed by hand and loses any `refundOf` (`unlinkRefund`).
  - A refund still to sort whose exact purchase it cancels out gets **Returned in full · cancel them out** in the sheet. Placing it in a pot instead is still possible.
- Rows link both ways: "Refund of COSTCO £186.40 · 24 Oct" on the refund, "Refunded −£14.99 · 6 Nov" on the purchase (`refundsOf`).

### Returned in full (audit 7, R-a)

- **The merchant (B-3).** `merchantKey` drops an order reference after `*` (a run of letters and digits with a digit in it) before taking out digits: "AMZNMKTPLACE*1C8LD7BX5" → "AMZNMKTPLACE", so Amazon refunds find their purchases. "PAYPAL *EBAY" keeps EBAY. Rows brought in before the fix kept the reference's letters in `merchant`. Matching (`findRefundMatch`, `ordersWithReturns`, import) uses `merchantOf`, which works the key out again from a description with a `*` reference. The stored description has its padding collapsed (one space before the town), so `merchantOf` takes what comes before the reference: "AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK" → "AMZNMKTPLACE". (#216 worked it out from the whole stored description, "AMZNMKTPLACE AMAZON.CO.UK", so no Amazon refund matched.) Stored values are never rewritten.
- **When a refund cancels its purchase out** (`cancelsOut`):
  - it's the whole amount, on the same card ending and at the same shop;
  - it's dated on or after the purchase, on the same bill and in the same month;
  - the bill isn't paid (no Pay tick);
  - the purchase has no Back lines and no other refunds.
  A **Waiting** purchase qualifies (its refund used to sit in To sort with a guessed pot). A refund in a later month is R-b, which isn't built yet: it stays an ordinary refund.
- **How it's stored** (`cancelOut`): this reuses Expecting back. Every line of the purchase is marked `expectingBack`, and the refund is linked against each one (negated lines, `expectingBack`, `refundOf`). On the same bill, linked refunds cancel held money for good (`heldOut`), so neither row counts as spending, in a pot's Left or on the bill's parts, and neither moves.
  - A purchase that wasn't sorted gets one line to the card's buffer, which is never counted. Sorting it drops its Waiting mark.
  - Money already moved into the Amex pot for the purchase moves back out to its pots, through Set aside.
  - Neither row shows a pot: Transactions says "Returned in full" (`returnedInFull`).
- **On import**, an exact match that cancels out is linked but left to sort. It isn't sorted back to the purchase's pot. Sort's Placed for you lists the pair, "Returned in full", and Looks right cancels it out with the rest. "Not this purchase…" opens the sort sheet on "Which purchase is this a refund of?".

## Month figures (§6.5)

`monthSpending(document, month, today)` works out each destination's figures for a calendar month. The screens never recompute them.

- **Planned**: the month's resolved items (`resolveBudget`) for that pot, monthly amounts. Accounts have no Planned on this screen: direct items (rent, childcare) aren't card spending.
- **Spent**: the split lines of purchases and refunds *dated in the month* (D2), whatever statement they're on. Refunds are negative. Unsorted transactions and payments don't count.
- **Taken**: the previous month's next-month covers for the pot (R1). **Left** = Planned − Spent − Taken.
- **Pace** (steady pots in the current month only): day = today's day of the month; expected = Planned × day ÷ days in month. **Ahead of pace** when (Spent + Taken) − expected ≥ max(£10, 10% of Planned). **Over** when Left < 0 (in any month). **Runs out** when the daily average would reach Planned before the month's last day; the screens show it only when ahead. The thresholds are constants in `cardSpending.ts`.
- **Needs care** = over or ahead. "Sorted to" is the latest transaction date brought in.
- **Status**: over, ahead, on track, left (no pace, or a past month), one-offs (accounts, and pots with no plan), funded (a Funded only pot) or saving (a Saving pot). Carry-over pots show what was spent this month (Free comes with PR 8).
- **Which rows show**: paced pots with a plan (even at £0 spent), Funded only pots with a plan, and any pot or account with spending or a cover taken. Rows are grouped by kind (see Pot kinds), each ordered Joint first, then each adult (a pot belongs to its account's single owner), then A–Z. **Spending this month counts Tracked pots only** (D4): the month's Planned and Spent totals are the Tracked rows'. Bills, Saving, Funded only pots and an account's one-offs are listed in their own groups, not in that total.
- **Pot settings** (`potSettings`, `savePotSettings`): the pot's kind decides. Pace is steady for a Tracked pot (unless pace was switched off) and none for any other kind; carries-over is true only for Carries over. Build-up limit defaults to 2× the monthly Planned. Edited in Settings › Accounts & pots, where the pot's kind is chosen.
- **Pot detail**: what's left and for how many days, about £X a day (Left ÷ days left) against the average so far (Spent ÷ day), the cumulative chart (`cumulativeByDay`) against the planned pace, and the pot's transactions in the month (`destinationTransactions`), each split showing only its line for this pot.
- **Sort sheet**: `leftByDestination` gives "£X left" for every planned Tracked pot, in the transaction's month. A Funded only pot's option says "Funded only" and a Saving pot's says "Saving": they have no Left. Placing spend on them shows no impact line.

## Pot kinds (month-health plan D3–D5, P2)

`PotTracking.kind` is `tracked`, `funded-only`, `saving` or `carries-over`, kept in `card.pots[potId]` and validated like its neighbours. Rules and defaults live in `src/domain/potKinds.ts`.

| Kind | What North does | Spending's page shows (sections plan PR 9) |
| --- | --- | --- |
| **Tracked** (Groceries, Going out) | Left this month, pace, covers and leftovers at Close, build-up flag | Home's Spending section: Left, the bar, “about £X a week”; with nothing spent, a short row “£60.00 left · nothing spent yet” |
| **Funded only** (Ada's and Ben's Spending) | Moves the money in on payday and stops there. No Left, no pace, no leftovers or build-up, not counted in Spending this month | Under Your pots or the other person's: “£280.00 in · £12.99 on the Amex” |
| **Saving** (Holidays, Emergency) | No Left or pace, nothing to cover or carry. (Built up is a later PR) | Bills and savings: “£1,180.00 · +£400.00 in December” |
| **Carries over** (Bills) | What's left stays in the pot; Spare (below) | Bills and savings: “£348.40 spare after £414.00 due before payday” |

- **Default** (`defaultPotKind`, P2), when nobody has chosen: a pot with the older `carriesOver` flag is Carries over; a savings pot or a pot in a savings, ISA or pension account is Saving; a spending pot in one person's account is Funded only; anything else is Tracked. A savings pot kept in a current account (Holidays in Monzo Joint) is set to Saving by hand.
- **Chosen** (`savePotKind`): stored only when someone picks one in Settings › Accounts & pots; until then a pot follows where it is (move it to a joint account and it becomes Tracked). It sets `pace` and `carriesOver` to match, so older readers agree. `savePotSettings` with `carriesOver` moves a chosen kind with it.
- **The Amex pot has no kind** (`potKind` returns nothing for a card's set-aside pot); Spending's page links to it from the Amex (“The Amex pot”) and it has no choice in settings.
- **Close** (`closeMonthPlan`) covers overspends, lists leftovers and flags build-ups for Tracked pots only.
- A Funded only pot's row is named by the pot (“Spending”) under its owner's heading (“Your pots”, “Ben's pots”); a person's Carries over or Saving pot is named with its account (“Spending · Ada”).

## Carry-over pots (D9, §6.6)

Since month health 4 this figure is called **Spare** on screen ("Free" is retired, plan §2). The code still calls it `freePence`.

```
spare = checked balance
     + payday Move ticks into the pot made after the check
     − settle-up "Out of <pot>" ticks made after the check (net of "Into <pot>")
     − card spend on the pot not yet settled
```

- (Since A3 this is `potBalance` in `potBalances.ts`, which also counts covers, built-up moves and moves to the Amex pot; see "The Amex pot".)
- **Not yet settled**, per statement: the pot's share of that statement (its split lines, by `statementKey`) minus what its settle-up tick moved (`settle:out:<potId>`, less `settle:into:<potId>`). A late refund after settling leaves a negative amount waiting (money to come back). Each statement with something waiting is listed by name ("Waiting to settle · October statement").
- **Moves** are payday ticks whose key ends `:move:<potId>`, in any month, made after the check.
- With no checked balance there's no figure: "Check the balance to see what's spare". **Check pots** (`checkPotBalance`) records the balance and the time; the bank's name is the pot's account provider.
- **Annual costs** (`annualCosts`) are the month's Plan items to the pot entered yearly, shown as "£612.00 a year".
- Carry-over pots never show pace or "£X left"; This month shows what they spent this month and what's spare. ("Carries over" is one of the four pot kinds, see Pot kinds.)

## Month stages (§6.9)

`monthStage(document, month, today)`:

| Stage | When |
| --- | --- |
| upcoming | The month hasn't started and none of its payday steps are ticked. |
| funding | Before the month, some but not all of its payday steps done. |
| funded | Before the month, every payday step done. During the month, "Funded" (or "Funding · 3 of 8") shows as a chip. |
| in-progress | Today is in the month. |
| closing | The month has ended and isn't closed. |
| to-settle | Closed, but a statement holding any of its purchases or refunds isn't settled. |
| settled | Closed, and all those statements are settled. |

Payday progress (`paydayProgress`) counts the month's Transfers steps and ticks for the whole household, exactly as Transfers and Home do.

## Closing a month (D7, D8, D11, R1, §6.10)

- **Can close** (`closeMonthPlan`'s readiness) once the month has ended, nothing dated in it is left to sort (rows waiting don't count: audit 8, D4; a row sorted after Close shows Changed since closed), and the latest import is at least 3 days after the month's last day (`LATE_POSTING_DAYS`), or "All <Month> transactions are in" was pressed (`markAllIn`).
- **Overspends**: every Tracked pot with a plan and Left below 0 (Funded only, Saving and carry-over pots have none). Each is covered by its whole overspend from the buffer by default, or from another monthly pot with money left that month (most left first), or from next month's funding for the pot. A chosen source is stored at once (`setCover`) so its step can be ticked before Close; changing the source drops the step's tick.
- **Cover steps** (`cover:<potId>`), ticked like any step (`setCoverTick`): from an account, "Move £35.00 from Joint Monzo into Eating out"; from a pot, "Out of Treats £35.00, then move into Eating out". A next-month cover moves no money; next month's pot shows "£35.00 taken by October" and has that much less left.
- **Leftovers**: Planned − Spent (− anything last month took, − covers taken from the pot), above 0, for each Tracked pot with a plan.
- **Built up** (`builtUp`) = Σ leftovers of closed months − Σ moved out. The close screen shows it including this month. A pot is flagged when built up > its limit × this month's Planned, unless "Keep it" recorded at least that much (`keptBuildUpPence`). "Move £X…" suggests keeping one month's worth and records what was moved (`moveBuiltUp`); the money itself moves in the bank.
- **Close** (`closeMonth`), one button for the household, records `closedAt`, the covers, the leftovers and what each destination had spent (`closedSpent`). A later re-sort or late transaction in the month shows "Changed since closed" with Close again, which records them afresh.

### How did <Month> go? (month-health PR 11, P8)

`monthSummary(document, month, today)` is null until the month is closed, and is worked out from the record, `monthSpending`, `closeMonthPlan` and `homeBill`; only `summarySeenAt` is stored.
- **Verdict**: Tracked pots only, over first (worst first), then what's left, the tightest first: "Eating out £35.00 over. Groceries £8.20 left. Car £45.00 left."
- **Tracked pots**: spent of planned for the month, with each pot's difference from the month before ("£41.80 more than September"). The comparison shows once the month before had Tracked spending.
- **Bills** (Carries over): "£40.00 of £150.00 went out". **Saving**: put by, and what was spent from those pots. Neither is judged.
- **Covers**: each overspend with its source and whether its step is ticked ("moved" or "not moved yet"); a next-month cover "moves no money". "From the buffer" totals the covers taken from the card's buffer (`bufferOf`).
- **Into <Next month>**: each pot's leftover and its built-up total, and any next-month cover ("December starts £35.00 short"). Then the bill Home shows now (`homeBill`), as parts.
- **No longer leads Home** (audit 9, D6). For 7 days after Close, Home's Spending heading has **How November went ›**, which opens Month at November with the summary open (history state `northMonthSummary`). `summaryMonth`, `summarySeenAt` and Seen it are no longer read by Home.
- **On Spending's earlier month** (‹ November), a closed month keeps the summary as one collapsed line that opens in place (no Seen it); opened from Home's link it starts open.
- **Needs a look after close** went with Needs a look (sections plan PR 9).

## Home month cards (§7.1)

**Retired as cards** (audit 9). `homeMonths(document, today)` still works out each unfinished month's tasks (bring in once the last import is 3 or more days old, `BRING_IN_AFTER_DAYS`; the final export of a closed statement; Close and Settle for each past month not settled; next month's payday once a step is ticked, and early pay, `EARLY_PAY_DAYS`), but Home reads them through `householdState`'s tasks: see [product-design-spec](product-design-spec.md#home).

**Home's Spending** (the Home plan's PR 4, §1.4) takes the place of the verdict and the pot cards:
- **The heading** is "Spending · <now month>", with the freshness caption at the right: "Amex brought in today · up to date to Mon 7 Dec" (the last import or up-to-date tick, then the newest transaction). Once Bring in is a task (3 days), it turns amber: "Only up to Tue 8 Dec · may be behind".
- **One block per Tracked pot** of the now month, in plan order (the `monthSpending` rows with `kind === 'tracked'`, as the verdict used): the name and "£109.60 left" (or "£12.83 over" in red); a bar of spent against planned (spent here is Planned − Left, so the bar, the figure and "£310.40 of £420.00 spent" add up), with a marker at today's share of the month; and the guidance line, coloured as the bar: "On track · about £96 a week", "Ahead of pace · about £48 a week keeps it on plan", "Over · the buffer covers it when December closes" (or "…is £20.00 short of covering it", or "…isn't checked yet", by `bufferCovers`, the rule Can we afford uses). Stale, the bar is grey and the line reads "Looked on track on Tue 8 Dec", by that day's pace.
- **About £X a week** (`weeklyPace`) = Left × 7 ÷ days left, counting today, to the pound; in the month's last week it's all of Left.
- **The overlap** (Home turned early: the next month's payday all ticked, before its 1st): each pot shows the new month's plan, "£420.00", with "for December, from Tue 1 Dec · + £18.20 left from November" and an empty bar; with nothing waiting to move, the two add up to In the pot.
- **Never a task**: a pot ahead or over is Spending's. The one exception is an over pot the checked buffer can't cover, which is an Either of you task.
- No Tracked pots, or a first run: no Spending.

**Spending's page reads the same answer** (sections plan PR 9): it leads with Home's Spending section word for word (`householdState.spending`), adds every other pot from `householdState.pots` as a line, and shows Home's Close or Check pots task as its one exception line. It never recomputes pace or freshness.

## Paydays and working days (§5.2)

- An employment income source can have a **payday** (`{ day, ifNotWorkingDay: 'previous' | 'next' }`), edited in the income dialog ("Paid on day", "On a weekend or bank holiday"). It is shared by every month; an empty day removes it.
- **Working days** (`workingDays.ts`) exclude weekends and bank holidays in England and Wales, worked out without a network: New Year's Day, Good Friday and Easter Monday (from Easter), the early May, spring and summer bank holidays, Christmas Day and Boxing Day with substitute days, plus known one-off changes (2020, 2022, 2023) and any extras passed in.
- A payday is the rule's day in a month (or the month's last day), moved back or forward to a working day (`paydayIn`). A month's money arrives in the month before (`moneyArrives`): 28 Dec 2026 is the Boxing Day substitute, so January's money comes Thu 24 Dec (previous) and Tue 29 Dec (next). With "next working day" it can land in the month itself (28 Feb 2026 is a Saturday, so March's arrives Mon 2 Mar); it's still that month's money.

## Desktop sorting (board 7)

On desktop, To sort is a table. Each row's "Pot or account" starts at its first suggestion (or the refund's purchase pot); Enter or Place sorts it there, as the sort sheet does: a refund is linked to its purchase, and Always makes a rule from the first word or two of the merchant (it also sorts anything else waiting that it matches). A refund of a split purchase opens the sort sheet to choose the part. Rows take ↑/↓, /, Enter, A and S, and focus moves to the next row after placing. The side panel's figures come from `monthSpending` and `statementSummary`, like every other screen.

## Payments

Payments to Amex (`payments`) are never sorted or counted as spending. They're listed apart under All transactions, and on their statement as "Amex shows a payment of £X on 8 Nov". When one equals an open Pay step, the statement says so (`paymentMatchingPay`). For a bill paid from the Amex pot, a payment row brought in **ticks Paid itself** (`tickPaidFromPayments`, sections PR 6): the oldest bill that closed before the payment, has no Pay tick and comes to the same amount, ticked on the payment's day. A bill that settles once is never ticked automatically.

## Spending › Amex, the record (sections plan §1.3, C5, PR 8)

- **The status line and the bills in play** come from `householdState.amex` (`amexState`), the same on Home's Amex row and at the top of Spending › Amex (K1). The status is "Nothing to do" or the most urgent Amex task's title (`amexStatusLine`). Each bill in play is one row (`billRowText`): "November · £1,250.00 in the pot", "December · £349.90 in the pot · £62.40 to move", and for 7 days after its Pay tick "November · paid Fri 18 Dec". "In the pot" is the bill's share (`potBills`). A closed bill from before the Amex pot that's still to pay settles once, so it reads "October · £646.88 to pay · due Wed 18 Nov" (`beforePot`). Home's row keeps its icon rules (audit 9 §1.5) and opens Spending › Amex, or the closed bill's page.
- **Paid bills** replaces the Statements tab: only settled bills, newest first. A bill in play is opened from its row.
- **The ledger** is every card row but payments, by month then by day. **All accounts** (the default) adds each recurring bill that isn't on a tracked card, on its day, once that day has come (`ledgerBills`); a search or filter shows card rows only. **Amex only** is the card's rows.
- **The palette** (K11, `potPalette.ts`): `#2A7F4F`, `#3B76B5`, `#C8643A`, `#9C4D8E`, `#C38A1F` go to the tracked pots in the plan's order, then to the other pots; the Amex pot never takes one. Everything else (later pots, accounts, rows to sort) is `#A59D8C`. An avatar's tint is the colour at 14% (`…24`); its text stays in the text colour.
- **Moved / to move** is the row's `moveState` for a bill paid from the Amex pot: moved, to move, part moved, or changed since moved.

## Statements (§6.7)

- **Which statement** a transaction is on is its `statementKey`. A statement is named by the month it closes in: the 25 Oct – 24 Nov statement is the "November statement". Statements are listed newest first (`statementKeys`).
- **Total** = Σ purchases and refunds on it; payments are excluded. **Which months it counts in**: the same transactions totalled by the month of their date.
- **Summary check**: North's positive rows against Amex's Charges, and negative rows (refunds and payments) against Payments & Credits, from the latest import of the period.
- **Open** while today ≤ the close date. **Complete** once a final export is in (`finalImportAt`) or "Settle without the final export" is chosen (`settleWithoutFinalAt`). **Ready to settle**: closed, complete and every purchase and refund on it sorted. Waiting rows block only a statement that settles once; on a bill paid from the Amex pot the pot floats them (see "Pay, with the Amex pot as the float"). **Settled**: ready, and every settle-up step done (`settledAt` records when the last tick made it so; unticking or a later change clears it).

## Settle up (§6.8)

`settleSteps(document, statementKey)`:

1. **Shares**: Σ the statement's split lines by destination; each pot share goes to its account, account shares stay on their account.
2. **Accounts in order**: each person's own accounts (household order), then joint accounts, then accounts without an owner, with the pay-from account last. For each: **Out of <pot>** for each pot share above 0 (`settle:out:<potId>`), **Into <pot>** for one below 0 (`settle:into:<potId>`), pots A–Z; then, unless it's the pay-from account, **Send to <pay-from account>** with the account's net share (`settle:send:<accountId>`), or, when the net is below 0, the pay-from account sends the difference back (`settle:return:<accountId>`). Spend sorted to the pay-from account itself needs no step: "Includes £95.00 of one-offs already in Monzo Joint".
3. The last step is **Pay <card> from <pay-from account>** for the statement total (`settle:pay`). The steps add up to the bill by construction.
4. Ticks reuse `StepTick` and `stepStatus`: a step ticked at a different amount (a late refund, a re-sort) shows "Changed since ticked" with the difference to copy, and tapping its circle accepts the new amount. Each account says who makes its steps: the owner, or "Either of you" for a joint account. Tap-to-copy and the one-time hint are shared with Transfers (`copyHint.ts`).

## Pay, with the Amex pot as the float (sections plan §1.3, F1, PR 6)

A bill paid from the Amex pot is paid **in full from the pot**. What it needs beyond what has moved in for it (its Waiting, Expecting back and anything still to sort) the pot **floats** from the next bill's money. Nothing is recorded at Pay beyond the tick, and nothing is paid back: when a floated row is answered, it moves into the Amex pot like any other.

- **Covered** (`payCover` / `coverWith` in `sectionsModel.ts`): the bill less what's in the pot for it (and anything topped up for it) and what's still to move is the gap. The pot's other money floats it first: what's in it for the other unpaid bills, less what paid bills still owe it. What it can't, the **checked** buffer can; the rest is **short**. Anything still to move is never covered: it moves first.
- **Outstanding** (`billOutstanding`, `floatOutstanding` in `payFloat.ts`): for each bill paid from the pot without a Front, what Pay took out less what has moved in for its rows. **Should hold** (`shouldHold`, `setAsideCheck`) is what has moved in for unpaid bills, plus top-ups made for them, less the outstanding float, so the pot still matches after Pay while the float is out.
- **A top-up for the bill** (the buffer's part, or a short): "Moved £60.00" records a gap move into the pot whose id is `float:<statementKey>:…` (`floatTopUpId`). Before Pay it counts towards the bill and towards Should hold; after Pay it comes off the bill's outstanding (never below £0), so once the floated rows move in, the buffer's money shows as the Amex pot's extra and goes back through the extra's own step.
- **Held returns** (`heldInPotNow`): held through Pay until the refund or Not coming back. A refund linked on a later bill moves out of the pot and releases the purchase, which moves in: the two net to nothing. A bill paid with a Front from before the float keeps the old rule: held after Pay only if the Front covered it.
- **The bill page, when Pay is due** (`PayBill.tsx`; a closed, complete bill paid from the pot), in order:
  1. **The answer:** "Covered · £90.00 floated by the Amex pot", "Covered · all in the Amex pot", "£12.50 to move first" (Move it), "£60.00 from Monzo Joint · move it into the Amex pot first" or "£83.94 short · move it into the Amex pot first" (Moved £X).
  2. **The sum:** In the Amex pot, what it floats, From the buffer or Short, the floated parts named ("Ada's question £36.00", "A return on its way £54.00", "2 to sort"; `floatParts`), then the bill.
  3. **The month's one Amex pot check:** "North expects £1,572.30: £1,160.00 for November + £412.30 for December so far", and "Monzo shows [ £ ]". It gives "✓ Matches · checked Fri 18 Dec", or "£7.70 more in Monzo · move it to Monzo Joint" (Moved £7.70) / "less in Monzo · top it up from …" (Topped up £X), each with Undo.
  4. **Pay:** "Pay Amex from Monzo Joint", the amount to Copy, and **Paid it**, which ticks `settle:pay` at the bill.
  5. **What Pay leaves:** "After Pay, the Amex pot holds £322.30 for December: £90.00 under December's £412.30 until Ada answers and the refund lands."
- **The record**, once paid (`paidRecord`): "Paid Fri 18 Dec · £1,250.00 from the Amex pot · £90.00 floated" (floated = the tick less what had moved in by then, less any top-up), and "£54.00 still floated: a return on its way. It moves into the Amex pot once the refund lands." while any is out. Untick Paid undoes it.
- **Retired:** Pay the buffer back (its task and its wording), "Cover the waiting from" and `setFrontSource`, `billCover`, and the Move the rest step on a bill paid from the pot.

## Baseline fixture

`scripts/baseline-fixture.mjs` gives the baseline household an Amex (closes on the 24th, due 25 days later, paid from Monzo Joint), Ada's card ending 41001 and Ben's 41009, four rules, and 27 transactions from 2 Oct to 8 Nov 2026 on the 24 Oct and 24 Nov statements, including a row dated 24 Oct on the November statement, a refund, a payment and four to sort. Bills carries over. Groceries has its own joint pot so it can be paced.

## Text

- `normaliseDescription`: uppercase, whitespace collapsed, trimmed. Rules match against it.
- `merchantKey`: the raw description before its first run of 2+ spaces, uppercase, without digits or `*`, whitespace collapsed: `"B&M Retail - 10742 B&M  Dartford"` gives `"B&M RETAIL - B&M"`.
- A rule made from the sort sheet defaults its text to the first word of the merchant, or the first two when the first is three letters or fewer (`defaultRuleText`).

## The Amex pot (set aside as you go)

**Status:** agreed with Nick on 11 November 2026, after #137. Nick keeps an "Amex" pot in Monzo and moves money into it from the spending pots during each review, rather than once per statement. Built in the `amex-pot/1`–`4` PR series (A1–A4 in the table above). Since month health 4, "free" is **Spare**, "still to move" is **To move**, "In Monzo now" is **In the pot**, and the Amex pot's statements are bills (see "Bill and pot sums").

- **The setting** (Household → Cards): "Set money aside in" a pot, "Starting with" a statement (`CardAccount.setAside = { potId, fromCloseDate }`). The choices are the two statements before the open one, the open one (the default) and the next. Statements closing on or after `fromCloseDate` are paid from the pot (`usesSetAside`); earlier ones keep settling once via the pay-from account (§6.8). With no pot, nothing changes.
- **A move** (`SetAsideMove`, `card.moves`) records when it happened and, for each transaction, the lines it moved: all its lines the first time, the change since it was last moved after that. What a transaction has moved is the sum over moves (`movedByTransaction`), so undoing any move (`undoMove`) is just removing it.
- **To move** (`toMove`): sorted purchases and refunds on statements paid from the pot whose lines differ from what has moved (`pendingLines`), newest first. Unsorted transactions wait until they're sorted; payments never move. A transaction re-sorted or split after moving is **Changed since moved** (`moveState`) and moves only the difference: "Out of Eating out £20.00, Into Groceries £20.00".
- **The steps** (`moveSteps`) are settle-up's (`shareSteps`) with the pot's account as the hub: for each account, Out of each pot (Into one whose refunds outweigh its spend), then Send to the pot's account (or it sends the difference back); spend sorted to the pot's account itself is already in its main balance. The last step is Into the pot with the total (Out of it when refunds outweigh spend). Lines sorted to the pot itself need no step.
- **Moved** (`recordMove`) records what's still to move for the ticked transactions at that moment. Transactions with nothing to move are skipped.
- **Every pot's balance** (`potBalance`, replacing PR 8's `potFree`) = the balance last checked against the bank + every move North knows about since (`potFlows`): payday Move ticks in, Close month covers in or out (ticked, not next-month ones), built-up money moved out, settle-up Out of / Into ticks, moves to the Amex pot (out of a spending pot; into the Amex pot, less lines sorted to it), paying the card from the Amex pot (its Pay tick on a statement paid from the pot, less what the buffer covered for rows waiting), and covering waiting rows out of a source pot at Pay (`front`). With no check there's no balance. **Waiting** (`waitingShares`) is each statement's card spend on the pot less its settle-up ticks and what has moved to the Amex pot ("Still to move · November statement", or "Waiting to settle" on a statement that settles once); **Free** = balance − waiting. The Amex pot waits on nothing.
- **Where balances show:** This month adds "£289.75 in Monzo" to each monthly pot's line (carry-over pots keep "£X free in the pot"), and its summary links to the Amex pot and opens **Check balances**. Pot detail has "In Monzo now" with its sums and "Check against Monzo" for every pot. The sort sheet shows "£X free" for a checked carry-over pot. Home's move task adds what the Amex pot has.
- **Check balances** (`checkPotBalances`; replaced by Check pots in sections PR 11): every pot by account, North's figure and when it was checked, and a box for what the bank shows; it says "Matches" or "£5.40 less than North worked out". "Same as North" fills in North's figure. Blank pots keep their last check.
- **The Amex pot's page** (pot detail for the set-aside pot): its balance, and each statement it pays (`setAsideStatements`): the total, what's moved in, what's still to move (sorted or not) and what's been paid.
- **Settling up from the pot** (§6.8 for statements paid from it): `settleSteps` gives no account steps; its `setAside` says what's still to move for the statement. The steps are **Move the rest to the Amex pot** (`settle:move`, done once nothing sorted on the statement is left to move; "Move them" opens the Move sheet for just this statement) and **Pay Amex from Monzo Joint** (`settle:pay`, ticked as before, from the pot's account; renamed in `waiting/7`, since the household empties the Amex pot into Joint and pays from there). `settleStepDone` decides each step, so a statement is settled when everything on it is in the pot and Pay is ticked. A move that finishes the last step records `settledAt` (`refreshSettled`). The statement detail shows "£312.85 of £649.23 is in the Amex pot · £140.59 sorted and still to move" with "Move it", and Shares are still shown per account, gathered in the pot's account.
- **On screen:** Sort's To move shows what's left to move, and Home has "Move £140.59 into the Amex pot" only for a closed bill, 7 days before it's due (sections plan C4). The **Move sheet** lists the moves to make per account (tap an amount to copy it), then "What it covers": every transaction to move, all ticked, a re-sort tagged "Changed since moved" with its change. Unticking one takes it out of the moves and leaves it for next time. A split row (lines from more than one pot or account) also has a tick per part, so one person's share moves while the other's waits: the row's tick shows mixed, Moved records the ticked parts only (`partKey` in `fromTicked`'s `skip`; audit 8 F4) and the row reads **Part moved** until the rest moves. **Moved £X** records it; the message offers **Undo**. All transactions tags each row on a pot statement **Moved** or **Changed since moved**.

## Checking pots

**Status:** sections plan PR 11 (§1.4, §2.5, K10, C8). One flow, **Check pots** (`src/domain/potChecks.ts`, `src/pages/CheckPots.tsx`), replaces Check balances (`CheckBalancesSheet`), Pots match Monzo (`PotsMatchSheet`), the pot page's own Check against Monzo sheet and the Amex pot page's check (`SetAsideCheckLead`). Quoted copy below in older sections is as those shipped.

- **What's in it** (`potChecks`): every pot but the Amex pot, by account, in the accounts' order, from Home's pot lines (`householdState.pots`, K1). The buffer's main balance (when the buffer is an account's main balance, `bufferBalance`) stays in as one row of its account. **The Amex pot is checked once, at Pay** (C4), never here.
- **North has** is what the bank should show: the pot line's `monzo.expected`, including the Amex's share still to move into the Amex pot (`monzo.parts.toMove`, C4), so after-move balances never read as a gap. A Tracked pot whose figure is only this month's Left and To move shows both ("£148.20 left + £22.50 to move"). With no figure (a carry-over, Save-up or Funded only pot never checked, or an unchecked main balance) the row is a first check: type what the bank shows.
- **Since payday** (`checkedSince`, shared with `potLines`' `checkedSincePayday`): a check counts when it's on or after the day the last pay landed (`lastPayLanded`); with no pay date set, when it's this calendar month.
- **Whose** (`checkerOf`, C8): an account's owner checks it. A joint account goes to whoever puts most into it, the larger share of pay (`fundingShares`); the first adult on a tie or when nobody has pay set. `checksFor(checks, person)` is one person's accounts.
- **Everything matches · N** (`checkMatching`, `matchingRows`): records every row with a figure, the typed one when it has no gap (or is a first check), else North's, at one time. Rows with a typed gap or no figure are left; the button then reads **Everything else matches · N**.
- **A gap** (typed − North has; + more in the bank): **Top up** (pots only, when the bank shows less) records a check at North's figure once the money has moved; **Explain** (pots only) records the bank's figure with `PotCheck.reason` (and `note`), which is kept, so the row reads explained and the figure follows the bank; **Leave it** records the bank's figure with no reason.
- **Who checked:** `PotCheck.by` records the device person (absent at a shared desk). The main balance's check (`CardTracker.accounts[id].checkedBalance`) doesn't record who.
- **Home** (`householdState`): one `check-pots` task per person with rows not checked since payday, in the same window as before (the funded month's start), "Check your pots" / "Check Ben's pots", "0 of 6 since payday", landing on the flow for that person (`{ flow: 'check', person }`). Spending's exception line is the first of them in Home's order.
- **The record** (`recordText`, K3): once all of your rows are checked since payday, "Checked Thu 3 Dec · Monzo Joint 5 ✓ · Starling Ada 1 ✓ · Nationwide Ben 1 ✓ (Ben)", every account, with who checked it when that wasn't you, and Check again.
- **Opened from** Home's task, Spending's exception line and ⋯ › Check pots, Payday's Next: check pots against Monzo, and a pot page's Check › (the Checked line, a Not explained gap), which opens just that pot.

## Checking the Amex pot

**Status:** agreed with Nick on 15 November 2026, from the [Amex pot check build plan](amex-pot-check-build-plan.md) (decisions R1–R5, Q1–Q5). Built in the `amex-check/1`–`3` PR series (C1–C3 in the table above); this section grows with each PR.

> Since sections PR 11 the Amex pot's page has no check of its own and Check balances is gone: the Amex pot is checked once, at Pay (see "Checking pots"). Since month health 4 the screens word this differently (see "Bill and pot sums"): Should hold is **Expected** in Check balances and the sum of the bills' **In the Amex pot** elsewhere; "In Monzo now" is **In the Amex pot**; "Matches" shows only after a check made since the last move. The rules below are unchanged; the quoted copy is as C1–C3 shipped it.

- **Should hold** (`shouldHold`, `src/domain/setAsideCheck.ts`): what has moved into the card's set-aside pot for the statements paid from it that have no Pay tick yet. It's Σ every moved line of their transactions, refunds negative, lines sorted to the pot itself included (a purchase sorted to the Amex pot is paid from what's in it). It comes from the moves alone, never from a balance check, so extra money can't hide in a checked balance.
- **Holds:** the pot's balance (`potBalance`): the last check plus every flow since.
- **The check** (`setAsideCheck`): gap = Holds − Should hold, exact to the penny (Q2). It **matches** at £0, has **extra** above and is **short** below; it's **unchecked** until the pot is checked against the bank. Moves and payments shift both figures together, so a gap only opens with something North doesn't know about: a transfer not made or rounded up, money moved before the purchase reached North, a fee. The check also carries what's still to move (the Move sheet's total), the closed statements with money in and no Pay tick (`unpaidClosed`: a bill paid but not ticked reads short) and the card's last five moves, newest first (`recentMoves`).
- **Evening it up** (`GapMove` in `card.gapMoves`, `recordGapMove`, `undoGapMove`): extra moved out of the pot (positive) or a top-up into it (negative), to or from the card's buffer (`gapDestination`: Buffer for overspends, else the pay-from account's main balance, never the Amex pot itself; Q1). The destination is stored as it was when recorded. It's the `gap` flow: out of the Amex pot, and into the buffer when that's a pot. The sums say "Extra moved out" or "Topped up" on the Amex pot, and "Extra from the Amex pot" on the buffer pot.
- **The steps** (`gapSteps`): extra is Out of the Amex pot, then Send to the buffer's account when it's another account, then Into the buffer pot when it's a pot. A top-up runs the other way and ends Into the Amex pot.
- **Covering a bill** (`billCover`): for an unpaid statement paid from a checked pot, Holds less what has moved in for the card's other unpaid statements, against the statement's purchases and refunds less what the buffer will cover for rows waiting (`waiting/7`). The difference is to spare or short.
- **Order:** press Moved before checking the pot against the bank. A check made after a transfer but before Moved counts the transfer twice, and it reads as extra.
- **The Amex pot's page** (`amex-check/2`, `SetAsideCheckLead`): the check leads the page, above Statements it pays.
    - **Unchecked:** "Should hold £312.85", what that means, and **Check against Monzo**.
    - **Checked:** "Checked against Monzo · Sat 14 Nov", then "Matches", "£5.80 extra" or "£9.20 short" (toned), over the sums Should hold and In Monzo now.
    - **Extra:** "Move it to Monzo Joint." (the buffer's name), the banking steps (`gapSteps`, tap to copy), **Moved £5.80**, and a hint for money moved early: leave it, it matches once the purchase arrives and is marked moved. Moved records a `GapMove`; the message "Moved £5.80 to Monzo Joint. The Amex pot matches." offers Undo.
    - **Short:** "Did a transfer not happen? Make it now, then check the Amex pot again.", a line for each closed statement with no Pay tick (**Open the November statement**), **Recent moves** ("Fri 6 Nov · £312.85", "7 transactions · Groceries £230.25, Spending £55.10, Bills £15.00 and 1 more", each with Undo, which is `undoMove`), then "Or top up the Amex pot from Monzo Joint." with its steps and **Topped up £9.20**.
    - "How In Monzo now is worked out" folds the pot's sums once anything has moved since the check. Each statement it pays opens on Spending.
- **Month's Amex row** (`amex-check/2`): when the check has a gap, "£5.80 extra" or "£9.20 short" (toned) takes the place of what's still to move.
- **Check balances** (`amex-check/3`): the Amex pot's row reads "Should hold £312.85 · checked Sat 31 Oct". A typed figure says Matches, "£5.80 extra" or "£9.20 short" against what it should hold. While anything sorted is still to move, the row adds "£140.59 sorted and still to move. Moved it in Monzo already? Press Moved first, or it counts twice." Same as North shows only when the pot already holds what it should. Saving says "1 balance checked. The Amex pot has £5.80 extra." (or "is £9.20 short."), with **Open Amex pot** on Month and Spending.
- **Settle up** (`amex-check/3`, `billCover`): on a statement paid from the pot, once nothing is left to move and until Pay is ticked, the Pay step says "The Amex pot covers the £169.20 bill · £5.80 to spare.", "£9.20 short of the bill: top up the Amex pot before you pay." or, before any check, "Check the Amex pot against Monzo to see if it covers the bill."
- **Home** (`amex-check/3`): with a gap, To do has "Move extra out of the Amex pot" (£5.80, "To Monzo Joint · checked Sat 14 Nov") or "The Amex pot is short" (£9.20, "Less than it should hold · checked Sat 14 Nov"), toned, opening the Amex pot's page. It's the `gap:<cardId>` task in `homeMonths`.

## Bill and pot sums

**Status:** month-health plan PR 4 (`health/4-sums`), decisions D1, D2, D13 and P1, built 16 November 2026. One sum per bill and one per pot, so every figure on screen adds up.

**The bill** (`billSum(document, statementKey, today)`, `src/domain/billSum.ts`), for a statement paid from the Amex pot (null otherwise):

```
Bill = In the Amex pot + To move + To sort + Expecting back + Waiting
```

- **In the Amex pot:** Σ what has moved in for the bill's purchases and refunds, lines sorted to the pot itself included.
- **To move:** sorted and not moved yet (`toMove` for the statement), with how many transactions.
- **To sort:** purchases and refunds not sorted yet and not waiting, less anything they moved before they were unsorted, so the parts always add up to the bill (Σ purchases and refunds, payments left out).
- **Waiting** (`waiting/2`): rows in Waiting, worked out the same way as To sort.
- **Expecting back** (month-health PR 9): what `heldOut` leaves out of the bill's sorted rows: held returns less refunds on the same bill, until the bill's Pay tick (audit 8, D5), when the buffer covers them (see "Expecting back" below).
- **Open** while today ≤ the close date: "November bill so far". **Covered** once it has closed and nothing is left to move, sort or waiting, until the Pay tick. **Paid** once Pay is ticked.
- **Known** (`amexPotKnown`): **checked** only when the Amex pot was checked after its last move (no flow since the check) and matched; otherwise **worked out**. "Matches Monzo" appears only when checked.
- **Which bills** (`potBills`): every unpaid statement paid from the pot with something on it or in the pot, oldest first, then the open one even when empty. **Home's bill** (`homeBill`) is the first of them: the oldest unpaid bill until its Pay tick, then the open one.

**Home's Spending and Amex row** (audit 9, the Home plan's PRs 4–5). Spending reads the Tracked pots' rows from `monthSpending` (`kind === 'tracked'`; Funded only, Saving and Carries over never count, and neither does a pot with nothing planned or spent): see "Home month cards". The Amex row is `homeBill` and, once it has closed, the open bill, each as one sum with only the parts that aren't £0 (`billSentence` in `householdState.ts`): "£1,250.00 = £1,020.00 in the Amex pot + £180.00 to move + £50.00 waiting", "£1,250.00, all in the Amex pot". Once a bill has closed with nothing to move or sort, its Waiting and Expecting back read "the buffer covers at Pay". The Bills and Saving tiles are gone from Home (Month keeps those figures).

**The pot** (`potSum(document, potId, month, today)`, `src/domain/potSum.ts`):

```
In the pot = Left this month + Last month's Left + Waiting to move + Carried over   (Tracked pots)
Not explained = In the pot − (Left + Last month's Left + Waiting + Carried over)  (once checked, this month only)
Spare = In the pot − waiting to move − bills due before payday                     (Carries over pots)
```

- **Last month's Left** (sections plan §2.7, rule 2): the month before's Left while that month isn't closed, named on the pot page as "November's money left · stays when November closes" (or "November's over · covered when November closes"). It's never Not explained. Once November closes it becomes part of Carried over. A month before the plan has none.
- **Bills due before payday** (rule 3): the untracked bills still to leave the pot after today and before the next payday's money lands (`billsBeforePayday`, `nextPayLands` in `recurringBills.ts`: the first pay date after today). After a payday it takes in the next month's early bills. With no pay dates it's the rest of this month's.

- **Left this month** is Month's Left. **Waiting to move** is `waitingShares`: card spend on the pot not yet moved out (per bill: "Waiting to move · November bill"; "Waiting to settle · October statement" for a statement that settles once). **Carried over** is `builtUp` without this month (P1). It's shown, never part of Left (D13).
- **In the pot** is `potBalance`: the last check plus every flow since. Before the first check there's none: the pot shows Left and Waiting, "Not checked against Monzo yet" and **Check ›** into Check pots (§7).
- **Not explained** is its own line whenever it isn't £0 (a missed transfer, interest, an unticked payday move), toned, with Check › into Check pots, until a check makes it add up. It's only worked out for the current month, since the balance is today's.
- Funded only and Saving pots show In the pot and what's waiting, under their own leads (below). The month's to-sort total (`toSortPence`) rides along; the lead's freshness line already says "N to sort".
- A pot that changes kind recomputes (it's read from `potKind` each time); closed months keep their records.

**On screen:**
- **Pot page** (`PotSumSection`): an **In the pot** section in place of Balance, its count the total: the sum's lines, "Checked against Monzo Wed 11 Nov" when nothing has moved since the check, else "Worked out from Monzo on Sat 31 Oct", and "How In the pot is worked out" folding the flows. A carry-over pot leads with **Spare** and its sums end in Spare.
- **Amex pot page** (`SetAsideCheckLead`): **In the Amex pot**, its figure (the bank's when checked, else the moves'), a status line ("Matches Monzo · checked Thu 12 Nov", "Worked out · checked against Monzo Thu 12 Nov", "Worked out · not checked against Monzo yet", or "£5.80 extra · checked Thu 12 Nov" toned), then one line per bill it holds money for ("For the November bill so far £109.20"), Extra or Short, and the total. **Bills it pays** lists each bill: "November bill so far · £44.60 in the Amex pot · £58.20 to move · £18.00 to sort · £120.80", or "Covered · all in the Amex pot". Evening up extra or a top-up says "The Amex pot has what its bills need." and reads worked out until the next check.
- **Month's Amex row:** its figure is In the Amex pot ("£1,200.75 in the pot"), its status what that is by bill: "= November bill £1,020.00 + December bill so far £180.75" (each unpaid bill's In the Amex pot, `potBills`), so the pot's total adds up on Month while Home shows each bill's share (audit 9). When the parts don't add up to the figure it falls back to the bill closing that month ("November bill so far · £60.00 to move", "… · covered", "… · paid"); extra or short still takes its place.
- **Statement page:** "£312.85 of £649.23 is in the Amex pot", then "£140.59 to move · £18.00 to sort" or "All moved in".
- **Check balances** (now Check pots' main balance row): when the buffer is an account's main balance (not a pot), a “Buffer for overspends” row follows the accounts, with its worked-out figure and check date, saved as that account's check (P9). The Amex pot's row reads "Expected £109.20 · checked …" (the only place "Expected" is used), and warns "£60.00 sorted, to move. Moved it in Monzo already? Press Moved first, or it counts twice."
- **Home's Amex row** (audit 9): "December bill so far · closes Thu 24 Dec" over "£649.23 = £312.85 in the Amex pot + £140.59 to move + £195.79 to sort"; once it closes, "November bill covered · due Sat 19 Dec" (or "… · £140.59 not in the Amex pot yet · due tomorrow" within 7 days), with the open bill as a second line. The gap task says "Less than its bills need".
- **Retired** (copy guard, `src/copy.vocabulary.test.ts`): "free", "this statement", "£X set aside" and "In Monzo now", "still to move", "should hold".

**Pot pages by kind** (month-health plan PR 5, `health/5-pot-pages`, D2, D3, D13, P3, P4; 16 November 2026), `src/domain/potSum.ts`, `src/domain/afford.ts`, `src/pages/PotLeads.tsx`:
- **This week / This weekend** (`weekFigures(leftPence, month, today)`): Left × days to Sunday ÷ days left in the month, both counting today. Monday to Thursday it's labelled "This week", Friday to Sunday "This weekend". The month ending before Sunday makes the days equal, so it's all of Left. Left ≤ 0 gives £0.00. Only the current month has one, and only Tracked pots show it.
- **A typical shop** (`typicalShop`): the average of the pot's split lines of £30 or more (`SHOP_MIN_PENCE`) on purchases dated after today's date 3 months ago; absent until there are 3 (`SHOPS_NEEDED`). Refunds and smaller lines don't count.
- **Can we afford…** (`affordCheck(document, potId, pence, today)`; PR 5 called it Try an amount) records nothing. A Tracked pot answers `within` (Left after, days left, `pace`: on pace or `ahead` by `aheadPence` to the pound, only for steady pots) or `over` (by how much), each with `toSort` (the month's unsorted rows card-wide, and Left if they all went there). A Funded only pot answers `funded-only` with whether an Amex pot is set. Saving, carry-over, the Amex pot, no amount, or a pot with no plan this month: `not-offered`. 
- **The buffer (P9)** is the first card's `bufferOf`: its Buffer for overspends, else the pay-from account's main balance (`src/domain/buffer.ts`). It is checked like a pot. A buffer **pot** uses the pot's own check and worked-out balance. A buffer **account** keeps `CardTracker.accounts[accountId].checkedBalance` (set by Check balances, `checkBuffer`), and `bufferBalance` works its balance out as the check, less covers ticked out of it since, plus the Amex pot's extra moved to it and top-ups from it since (`gapMoves` to that destination, signed), less waiting rows it covered at Pay since (`fronts`, `waiting/7`). Nothing before the check counts.
- **An over pot's answer** (`over.buffer`) says whether the buffer covers it when the month closes: its balance (when it was checked) less what the month's other Tracked pots that are over will take (`otherOverPence`). Covers: "Monzo Joint, the buffer, covers it when November closes (£500.00, checked Thu 19 Nov)". Too little: "…is £20.00 short of covering it…", the rest from another pot or next month. Not checked yet: it says so and points at Check pots; it never guesses. No card: "Covered when November closes".
- **The month line** (`overlap`): from next month's first payday to the 1st, the answer adds "This counts in November. December's Groceries (£251.77) starts on Tue 1 Dec." (the pot's plan for the next month; absent when it has none). The spend still counts in this month.
- **Carried over by month** (`carriedOverByMonth`): each closed month's leftover for the pot (not `month` itself) and the moved-out rows; `totalPence` is `builtUp`, so the list adds up to the sum's Carried over line.
- **Last 3 months** (`recentMonths`): the 3 months before, each as planned, spent and left (`monthSpending`). A month shows only with something spent or a close record, since its plan alone says nothing.
- **Money in** (`moneyIn`): a Funded only or Saving pot's planned amount, what its Move ticks say went in this month (`:move:<potId>` keys, household or per person), and its card spend (`spentPence − billsPaidPence`: "£115.30 on the Amex").
- **Leads:** a Funded only pot leads with Moved in on payday (or To move in on payday), its Amex spend and "Check <bank>"; the Amex's share in it is the pot page's share line. A Saving pot leads with Built up (`potBalance.balancePence`, "—" before a check), Put by this month and Spent from it. Both show whether or not a row exists, because a pot with a plan and nothing spent still has money moving in. **Not built:** a Saving pot's "before this month + put by − spent" sum, since North has no history of a saving pot's balance before its first check; Built up is the checked balance and what has moved since.

## Links between Spending and Month

**Status:** agreed with Nick on 14–15 November 2026, from the [Spending ↔ Month link build plan](spending-month-link-build-plan.md) (decisions L1–L7). Built in the `link/1`–`link/5` PR series; this section grows with each PR.

- **Spending → Month** (`link/1`): on desktop Transactions, a transaction placed in one pot shows its Pot or account cell as a link, "Open Groceries in Month" to a screen reader. It opens that pot's page for the transaction's month (`monthOf(date)`), without opening the sort sheet. An account, a split or a To sort cell stays plain text. The sort sheet of a transaction placed in a pot has **Open Groceries in Month**: it's the phone's way across, because a phone row is a single button, and the keyboard's way on desktop.
- **Month → Spending** (`link/1`): each transaction on a pot page opens Spending › Transactions with that row in view, focused and marked (`?transaction=<id>`, `is-arrived`). **See in Spending** (the Transactions section's aside, and the pot page's ⋯) opens Transactions filtered to the pot. An account's one-offs row on Month ("See Monzo Joint one-offs in Spending") opens Transactions filtered to that account. The filter rides in history state (`northTransactionFilter`, `transactionFilterState`), so Back and Forward keep it and a shared link doesn't. It shows as a removable chip.
- **Back:** every link pushes a history entry, so Back returns to the pot page or the row you came from.
- **Freshness** (`link/1`, `freshness` in `spendingFormat.ts`): wherever pace shows, say how far the card is sorted. "Amex sorted to Fri 13 Nov · 3 to sort ›" (the newest purchase or refund brought in, payments left out, and the To sort count, linking to To sort), "… · all sorted" with nothing waiting, and "Amex not brought in yet" before any bring-in. With more than one card it says "Cards". It shows beside Pots on desktop Month (before "Checked against Monzo"), under the month in the pine header on phones, and under the pace chart on a pot page. A month that hasn't started has none.
- **Where it went** (`link/2`, `src/domain/merchants.ts`): a pot page shows its card spend by brand (`brandOf`), biggest first: up to five bars, then **Other** for the rest (six brands show all six). Only each transaction's lines on the pot count, so splits and refunds add up to the pot's card spend (`merchantBreakdown`). A brand is a known chain's name by prefix (Tesco, Sainsbury's, Lidl, Aldi, Asda, M&S, Waitrose, Morrisons, Co-op, B&M, IKEA, Amazon, Uber, Uber Eats, Deliveroo, Just Eat). Otherwise it's the merchant up to " - " or the first word that describes the shop (STORE, STORES, EXPRESS, RETAIL, LTD, ONLINE…), title-cased: "TESCO STORE 3180 SIDCUP" and "TESCO STORES" → "Tesco", "GREEN GROCER" → "Green Grocer". Each bar reads "Tesco · 4 transactions £303.38"; tapping one shows only its transactions below ("Transactions · Tesco only"), and tapping it again or **Show all** shows them all. A pot with no card spend has no Where it went.
- **By today** (`link/2`): this month's pace chart marks the plan's figure for today on the planned-pace line, labelled "£210 by today", so the gap to the Spent dot reads as ahead or behind. The label sits on the side away from the Spent line.
- **Needs a look** (`link/3`) is gone (sections plan PR 9): `needsALook` and `lookReason` were removed with Month's pots table. Spending's page reads Home's Tracked pots instead (K1).
- **November so far** (`link/3`): Spending shows this month's Needs a look pots as chips under its tabs, "Groceries £102 ahead", opening the pot's page. Pots that share a name share a chip, "Treats · 2 over" (or "· 2 ahead", "· 2 to look at"), which opens Month.
- **Pace words** (`link/3`, `src/formatting/paceLabels.ts`): "£102 ahead" (whole pounds), "£203.82 over", "runs out ~Sat 21 Nov", "covered when November closes" and the reason line come from one place, used by Month's Pace column, Needs a look, Home's heads-up and the so-far chips.
- **Pace in the picker** (`link/4`, `pickerPace` in `src/pages/sortPace.ts`): each pot in the sort sheet and the desktop To sort select carries its Left and pace for the transaction's month, as Month works them out (assumed bills included): "£130.00 left · £110 ahead" (toned), "£150.00 over", "£130.00 left", "nothing planned" for a pot with no plan that month (decision L3), and "£80.00 free" for a carry-over pot once its balance is checked. On desktop it follows the pot's name in each option's text, "Groceries · Monzo Joint · £130.00 left" (decision L6). Accounts have none.
- **Impact line** (`link/4`, `paceIfPlaced` in `cardSpending.ts`): what placing the transaction would change, before it's placed, naming the pot alone: "Groceries: On track → £110 ahead · runs out ~Fri 20 Nov", "Fuel: £61.80 left → £38.20 over · covered when November closes". When the pace doesn't move it shows Left instead ("£86.00 left → £85.00 left"); a pot with no plan says "Spending has nothing planned in November"; a carry-over pot shows Free; an account, or the pot it's already in, has none. It's toned once ahead or over. In the sort sheet (both sizes) you choose a pot, which starts as where the transaction is now or else the suggestion, and the line sits above **Place in Groceries · Monzo Joint** in the sheet's footer (board M2); a pot it's already in says "Already in …" with Place off, until Always or Change the rule is ticked. A split refund's parts still place with one tap. In the desktop To sort table it's under the focused row, for the pot chosen in its select, and describes that select.
- **Tipped toast** (`link/4`): only when a placing tips a pot into ahead or over (it wasn't already): "Groceries is now £110 ahead of pace" or "Groceries is now £150.00 over", with **Open Groceries** (the pot on Month, for the transaction's month) and **Undo** (`restoreSort`: back to its previous sort, or To sort, saying "TESCO STORES is back in To sort."). It stays 8 seconds. A refund lowers Spent, so it never tips a pot. On phones Spending's message line sits under the tabs, so the tabs keep the pine band.
- **Sorts itself here** (`link/5`, `rulesFor` and `ruleSuggestions` in `cardSorting.ts`): at the foot of a pot page, the single-pot rules that send transactions to it, A to Z ("TESCO · Your rule", "LIDL · Your rule · only on Ada's card"), each opening Settings › Sorting rules, as does the section's **Sorting rules**. Split rules aren't listed. Then a **Make rule** for each merchant sorted here by hand at least twice (`SUGGEST_AFTER`, decision L7) that no rule matches yet: "TESCO STORES · Sorted here 2 times · a rule for "TESCO"". Merchants group by the rule they'd make (`defaultRuleText`), so TESCO STORES and TESCO STORE 3180 count together. Only whole hand-sorted purchases count (not rule sorts, splits or refunds), and a merchant hand-sorted elsewhere as often as here isn't suggested. Make rule uses `addRule`, which also sorts what's waiting in To sort: "Rule added. It also sorted 1 more." With no rules and nothing to suggest, there's no section.

## Words on screen

See the [glossary](product-design-spec.md#glossary). **Spent**, **Left**, **Bring in**, **Sort / To sort / Sorted**, **Split**, **Pace**, **Close <Month>**, **Settle up**, **Built up**, **Bill**, **In the Amex pot**, **To move**, **To sort**, **In the pot**, **Waiting to move**, **Carried over**, **Not explained** and **Spare** are this feature's words. **Move** keeps its meaning (account → pot). Money leaving a pot is "Out of <pot>", and account to account is "Send to <account>". The UI says "sort", never "assign".
