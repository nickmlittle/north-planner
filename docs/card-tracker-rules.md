# Card tracker (Spending) rules

The contract for the Amex card tracker in Spending: what North stores, works out and shows. Keep it current when behaviour changes.

Related: [transfer calculation rules](transfer-calculation-rules.md) (ticks, Move, Funding), [recurring monthly budget rules](recurring-monthly-budget-rules.md) (calendar months, snapshots), [product design spec](product-design-spec.md) (layout, language, glossary).

## The contract

1. **Budget month = calendar month**. Pay that arrives at the end of a month is next month's money. Christmas early pay is January's.
2. **A transaction counts in the month of its date**, whatever statement it's on.
3. **Its statement comes from the export's period** (`statementKey`), not its date. Manual entries use the date window.
4. **Everything is sorted** to a pot or an account. Payments to Amex are not sorted.
5. **Splits are stored as lines that add up to the transaction**: by amount, half each, the 60/40 funding share, or typed-in receipt items.
6. **Refunds go back to the original pot**, in the month they arrive, and lower that pot's share of the next statement.
7. **Settle up once per statement via Joint Monzo**: each pot's share moves to the pay-from account, then the bill is paid by hand from it.
8. **A month ends by itself**. Nothing is closed by hand: once a month has ended, each Tracked pot's Left (over or under) stays in the pot and carries into its sum (see Bill and pot sums).
9. **Two groups of pot**: Tracked pots get Left and pace; Bills and savings pots keep what's left and show what's spare.
10. **Pace only for Tracked pots**. Ticks are household-wide for now.
11. **The tab is called Spending**. **Split rules** are modelled but their UI comes last. Every figure is computed from stored data, so a future feed can replace the manual steps.
12. **The Excel export is required**. The CSV isn't supported. Statements for this Amex run from the 25th to the 24th; payment is due 25 days after the close.

## Data model

The tracker is an optional `card` field on the budget document, like `ticks`. A document without it is valid and there is no version bump. `decodeBudgetDocument` validates it with `validCardTracker`; an invalid `card` makes the whole document invalid, as for `ticks`. Every destination must be an existing pot or account, every person an adult, and every transaction's card and statement must exist. Split lines must add up to their transaction. An adult who is a cardholder, a transaction's person, or someone a row is waiting on can't be removed.

Money is integer pence everywhere. Spreadsheet amounts are floats and become pence with `Math.round(value * 100)` (`penceFromAmount`); typed amounts are parsed without floats (`parsePence`).

Types (`src/domain/cardTracker.ts`) include:

- `CardTransaction.merchant` stores `merchantKey` of the raw description at import. The stored description is whitespace-collapsed, so the padding between merchant and town is gone by then, and suggestions and refund matching need the merchant.
- `TransactionSort.checkedAt` records "Check" on a rule's sort.
- `StatementRecord.finalImportAt` records the final export (an import of the period, taken after its close, that matched Amex's summary), and `settleWithoutFinalAt` the override.
- `MonthRecord` (`card.months`) is a stored Close record: `closedAt`, `closedBy`, the covers, the leftovers and `closedSpent` (what each destination had spent then). Nothing writes new ones; a stored record still counts in each pot's Carried over (see Bill and pot sums). `summarySeenAt` and `allInAt` are decoded and kept, and nothing reads them.
- `PotTracking.keptBuildUpPence`, `buildUpLimit` and `kind` are decoded and kept. `kind` is read as one of the two groups (see Pot groups); the build-up fields are not read.
- `CardTracker.upToDate` (card id → ISO) records the review's "Nothing new: Amex is up to date" tick. Validation checks each card id exists and each time parses.
- `PotTracking.checkedBalance` is a `PotCheck`: `{ pence, at }`, plus `reason` (`'spent-outside' | 'transfer-not-made' | 'other'`) and an optional `note` when the figure differs from North's and Explain explained it (Check pots), and `by`, who checked. `checkPotBalance(document, potId, pence, now, why?)` writes it.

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
4. **Map each row:** the date (text `DD/MM/YYYY`, or an Excel date serial), pence (`Math.round(value * 100)` for numeric cells), the kind (a negative `PAYMENT RECEIVED…`, or a negative blank-category `…PAYMENT…`, is a payment; other negatives are refunds; positives are purchases, fees and interest included), the card ending (without its minus) → person, the Reference, and the statement. A row dated before the period still goes on the export's statement, and counts in the month of its date.
5. **Check the summary** over every row in the file, new or not: positives must equal Charges and negatives Payments & Credits. A mismatch is a warning, not a failure, with the amounts missing. The summary is stored on the statement.
6. **Deduplicate** by Reference; without one, by `date|pence|normalised description|card ending`. Re-importing a file adds nothing; an overlapping export adds only its new rows.
7. **Match refunds, then apply the rules.** Each new refund first looks for its purchase (below), among existing transactions and this file's purchases (a file lists newest first, so a refund comes before its purchase). A match wins over the rules. Otherwise, apply the rules to new purchases and refunds (never payments): the first rule, in list order, whose text appears in the normalised description, on its card if it names one. A split rule divides the amount by percent into pennies that add up (floor each share, spare pennies by largest remainder, earlier parts first).
8. **Record** an `ImportRecord` (the last 50 are kept). The result gives the counts for the Upload sheet: rows, already here, new, sorted by rules, to sort, payments, the summary check and the latest date.
9. **Unknown card endings** are still imported, with no person, and listed so the screen can ask whose card it is. A period that doesn't end on the card's closing day is flagged so the setting can be updated.
10. **A final export:** an import taken after the period's close that matches the summary sets the statement's `finalImportAt` (it is then *complete*).

`scripts/amex-fixture.mjs` writes `docs/fixtures/amex-export-sample.xlsx` (15 fictitious rows: a payment, a refund, a row dated the day before the period, a newline in Extended Details, two card endings, a matching summary) and `amex-export-mismatch.xlsx` (Charges £12.34 higher). Tests use only these and workbooks built by `xlsx.testing.ts`. Never put a real export, or anything from one, in the repo.

## What a upload did

`importChanges(document, at, today)` in `src/domain/bringIn.ts` says what the import made at `at` changed, as the document stands now. Nothing is stored: the import's rows are the ones whose `importedAt` is `at` (manual entries are never counted), and "before" is the document without them (`withoutImport`). It returns:

- **Sorted to:** the destinations of the added purchases and refunds, biggest first. A split row counts once under each pot.
- **Earlier months:** added purchases and refunds dated before the month of `today`, by month ("3 are October's"). They still count in their own month, as they always did.
- **Pot changes:** each Tracked pot's pace this month, before and after: "Groceries went from on track to £73 ahead". Only pots whose phrase changed are listed.
- **Bills gone out:** added purchases sorted to a carry-over pot.
- **Refunds:** each added refund with the purchase it answers (`refundOf`) and where it went back, or "no purchase found" / "to sort".
- **The bill:** `billSum` of the statement the file was for, as it is now. Null when that statement isn't paid from the Amex pot.

It is null for an unknown import or one that added nothing. The Upload sheet shows these lines straight after the import, plus the month's verdict (`verdict` in `src/domain/verdict.ts`, on the new document). Home asks to review what came in as a task.

**To sort by month.** When To sort holds rows from more than one month, each month gets a heading ("November", "October · earlier month"): `monthHeads` in `spendingFormat.ts`, used by the phone list and the desktop table. With one month there are no headings. Close <Month> counts earlier-month rows as before.

## Adding by hand

`addManualTransaction` adds a transaction with id `manual:<uuid>`: a date, description, amount (a refund is negative) and card ending. Its statement comes from the date window (`statementFor`), its merchant is the whole typed description (typed text has no Amex padding), and the rules apply as on import.

## To sort

`transactionsToSort` is every purchase and refund with no sort that isn't waiting (`needsSort`), newest first (by date, then the order they came in). Payments are never listed. "Last uploaded" is the latest `ImportRecord`'s time (`lastImport`), so a future feed that records imports updates it the same way.

## Sort

**Sort** is a flow route (`?view=flow&flow=sort`), not a tab: the flow after an upload. The Upload sheet's "Sort N transactions", Spending's **Sort · N** and the sidebar's loop line ("4 to sort · £140.59 to move") land here. The page is titled Sort, with the freshness line, Upload and a ⋯ menu (Add a transaction, Sorting rules, Card settings).

- **No stored progress.** `sortFlow(document, today)` works it all out from the document: `placed`, `toSort`, `questions`, `toMovePence`, `allSorted`, and where it `opens`.
- **The sections**, in order: **To sort**, **Waiting**, **Placed for you**, then **the Moves step**. Every row is in one of them, read from the data. Home's task brings the section it names into view (history state `northStep`).
- **To sort · N**: the rows that need a person, newest first, with earlier months headed. Unmatched refunds sit here too. With none left it reads "✓ Nothing left to sort".
  - **Phones** list rows with the date, the cardholder and "Suggested: Groceries" (a refund reads "which order?"). A row opens the sort sheet, and placing it opens the next row.
  - **Desktop** is a table. Each row has a pot picker and **Place**. Last time's pot fills the picker; with no suggestion it reads "Pot" and Place stays unavailable until one is chosen. A refund row shows **Which order? ›** instead of a picker. Clicking a merchant opens the sort panel beside the table; that row then reads "Open in the panel →", and placing it moves the panel on to the next row. The Amex pot is never offered.
- **Waiting · N**: one group per reason, the Ask groups first ("Ask Ben · 2 · £71.40", with the merchants, **Copy the list** (`waitingListText`) and **Go through them**), then **Talk it through**. They never block.
- **Placed for you · N**: every automatic placement nobody has looked at: a rule's, **same as last time**, an exact refund match, and a refund that cancels its purchase out. They already count as sorted: nothing waits on this. Three rows show, then "+ N more". **Change** opens the pot picker, and a new pot places the row by hand, so it leaves the list. **Looks right · N** is an optional check: it checks them all (`checkRuleSorts`), cancels the pairs out (`cancelOut`) and folds the section to "Placed for you · N ✓ Looks right".
- **Same as last time** (`sameAsLastTime`, on import and on a transaction added by hand): a purchase no rule matches goes where the merchant's newest sorted purchase on the same cardholder's card went, when that was one pot or account that still exists and isn't the Amex pot. It's stored as `by: 'rule'` with no `ruleId` and no `refundOf`, so it's in Placed for you until someone checks it. Rules win over it.
- **The Moves step** (a card with an Amex pot only): sort everything, then move once. While rows are left to sort it reads "£140.59 to move into the Amex pot so far. Sort the last 4, then move it once." and has no button. Once To sort is empty it reads "✓ Nothing left to sort" above the amount, with **Make the moves** as the page's main button, or "✓ Nothing to move". On desktop the Moves step is the panel's resting state.

## The sort sheet

The sort sheet (phones) and the sort panel (desktop) are one component.

- **Pots**: up to six suggestions as one-tap buttons, each with its Left and pace, then **All pots and accounts** (grouped like Plan, with a filter). **Tapping a pot places the row**; there's no separate Place. A placing that tips a pot gets a toast with Open <pot> and Undo. Under the suggestions, one line says what placing the suggested pot would change.
- **Split across pots** opens the split editor; on a row already split it reads "Change the split". Cancel goes back to the row's sort sheet.
- **Always put GREEN GROCER in the pot I pick**: a tick, so the pot tapped next also makes a rule.
- **Not sure?** takes a note, then **Ask <the other person>** or **Talk it through**. Either marks the row waiting in one tap and puts it in that person's questions. Who "the other person" is comes from the device (`north.transferPerson`): Ada's phone offers Ask Ben; a shared device (unset, or both) offers every adult.
- **A refund leads with its purchase**: an unmatched refund in To sort opens on "Which purchase is it from?" (see Refunds).
- A sorted row offers **Move back to To sort**; a rule's row offers "Change the rule too".

## Moves

**Moves** is a flow route (`?view=flow&flow=moves`) that makes the moves into the Amex pot. It opens from Sort's Make the moves, from Home, or from the sidebar's loop line once nothing is left to sort. It is titled "Move £140.59 into the Amex pot" ("Move £20.00 back out of the Amex pot" when refunds outweigh it).

- **The model** (`movesModel(document, today)`): the rows still to move, grouped by the account they move from. The Amex pot's own account comes first, headed "In Monzo Joint" (a move between pots); every other account is headed "Nationwide Ben · by bank transfer". A pot in one person's account reads "Ben's Spending".
- **Each row** is the pot, its amount as a **copy button** and a tick, with "N transactions" folding open to what it covers. Ticking records a `SetAsideMove` with `ticked` (the pot's destination key), `by` (the person whose device ticked it) and `at`, and the row reads "Ticked 09:41 · Ada". Unticking removes it. A tick shows during today's round only (rows ticked today since the last Moved).
- **Back to** rows (money coming back out of the Amex pot to a pot, from refunds) sit in the Amex pot account's group, or under "Back out of the Amex pot".
- **Moved £140.59** ticks them all (`tickAllMoves`), with Undo on the toast. Undo undoes only Moved; rows ticked one at a time stay ticked. An unticked row stays to move. With every row already ticked, Moved records nothing and has no Undo.
- **It returns to whatever opened it.** From Sort it goes back past Sort to where the loop was opened (a cold link lands on Spending), and the toast reads "Sorted 4 · moved £140.59" (the rows sorted on that visit to Sort); elsewhere it reads "Moved £140.59". The page's "← Sort" (or "← Plan", or whatever opened it) goes back without moving.
- With nothing to move: "Nothing to move · Everything sorted is already in the Amex pot."
- The loop line in the sidebar is hidden on Home, Spending, Sort and Moves, which already say it.

## Waiting

A row goes **To sort → Waiting → Sorted**. Waiting is for rows that need the other cardholder, a conversation or an order lookup before they can be sorted.

- **The mark** (`CardTransaction.waiting`): `on` is an adult (`{ kind: 'person', personId }`, "Ask Ada") or `{ kind: 'discuss' }` ("Talk it through"), with an optional `note` and `at`, when it was first marked. A reason is required and a note is optional. The note is trimmed and kept on one line, up to 140 characters (`WAITING_NOTE_MAX`). Waiting is a mark on the transaction, never a sort.
- **Validation:** the mark is allowed only on a purchase or refund with no sort, waiting on an adult in the household or Talk it through. A mark with a sort, on a payment, for someone else, or with a longer note makes the document invalid.
- **Marking** (`markWaiting`): only a row in To sort. A sorted row goes back to To sort first. Changing the mark keeps `at`, so days waited count from when it was first marked, not from the purchase date. **Back to To sort** is `clearWaiting`.
- **Sorting clears it:** every write that sets a sort goes through `withSort`, which drops the mark: `sortTransaction`, `restoreSort`, `sortRefund`, `linkRefund` and rule sorts. Undo of a placing passes the row's old mark to `restoreSort`, so the row goes back to Waiting.
- **Rules never sort a waiting row**: `addRule`'s "also sorted" skips them. New rows from an import are never waiting. A refund whose purchase is waiting gets the usual suggestions.
- **People:** an adult someone is waiting on can't be removed, as for a cardholder.
- **The list** (`transactionsWaiting`): one group per reason. The Ask <person> groups come first: adults on a card in household order, then other adults. Talk it through comes last. Each group has its count and total, with rows newest first, as in To sort.
- **Linked refunds** (`waitingNetPence`): a waiting purchase with refunds linked to it (`refundOf`) asks only what is still owed: its amount less those refunds. Group totals, Home's task, the statement's Waiting on this bill all use that net, and the sheet reads "£39.98 bought · £16.04 came back · £23.94 net". The row keeps the whole purchase, so placing it moves the whole amount into its pot and the refund moves back out on its own; the two net to what is owed. The Amex pot's float is unchanged.

**On Spending**. The To sort tab runs **Set aside** (always on top), then **To sort**, **Waiting** and **Expecting back**.

- **Set aside**, on desktop, is one line: "Set aside in the Amex pot · £172.20 · 6 transactions sorted since Fri 20 Nov", with See the moves (the steps, opened in place), Not all of it and Mark £X moved. On phones, its card moves to the top.
- **Waiting** reads "6 · £212.40" and groups its rows as `transactionsWaiting` does. Each group shows its reason, count, total and **Go through them** (below). Desktop rows show the date, the merchant with its note on a second line (cut short with an ellipsis), the card, the amount and days waited. Phone rows put the date, the cardholder (when they aren't the one being asked), days waited and the note in the meta line.
- **Days waited** count from `at`: "today", "1 day", "8 days".
- **With nothing to sort** but rows waiting, To sort reads "Nothing left to sort" ("The 6 waiting are below."), never "Everything is sorted".
- **Opening a waiting row** opens the sort sheet. The reason, how long it has waited and the note come first. **Change** shows the reasons as buttons, the cardholder first, then the other adults and Talk it through, plus the note box. The footer then reads "Mark waiting · Ask Ada", and the message after it reads "BOOTS 1182 SIDCUP is waiting: Talk it through." Choosing a pot leaves Change. **Back to To sort** clears the mark. Placing the row sorts it and drops the mark, and Undo on the tipped-pot toast puts it back in Waiting.

**Marking a row**. Only rows in To sort can be marked, from the sort sheet (phones) or the sort panel (desktop).

- **Not sure?** (not on a sorted row, or one already waiting, which uses Change instead): a note box, then **Ask <the other person>** or **Talk it through**. One tap marks the row waiting with the note typed so far. The device decides who is asked: Ada's device offers Ask Ben; a shared device offers every adult.
- **After marking**, the message reads "ZARA UK LONDON is waiting: Ask Ben." with **Undo**, which puts the row back in To sort ("ZARA UK LONDON is back in To sort."). The next row opens.

**Go through them**. It steps through one waiting group in the sort sheet, one row at a time. It opens from the Waiting group headings, from Home's waiting rows and from the statement page's Waiting on this bill. `GoThroughSheet` runs it over whichever page opened it, so it ends back there.

- **The queue** (`goThrough.ts`) is fixed when it opens: the group's rows in its order, with its count and total. Rows marked later join the next go-through, so "1 of 4" never shifts. A row that is no longer waiting (sorted, or sent back elsewhere) drops out and counts as gone through. Only which rows have been dealt with is kept. What happened to each one is read from the document.
- **The sheet** is titled "Go through with Ada" ("Go through what's to talk through"). Under the title it reads "1 of 4 · £154.40" (phones leave out the total), with a progress bar. The row's name, amount and date come first, then its reason, days waited and note, with **Change** and **Back to To sort**. The pots, Always and Split work as they do in the sort sheet.
- **The footer** has **Skip · still waiting** ("Skip" on phones), then "Next: BOOTS 1182 SIDCUP · £23.45", followed by the next row's note on desktop. The last row has no Next line.
- **Moving on:** tapping a pot, Skip, a new reason or note (Mark waiting), Back to To sort, and linking a return all move on to the next row. Focus lands on Skip, so Enter walks the group. The same sheet stays open, and each row starts afresh. A placing that tips a pot gets no toast here, because the impact line says so before the tap.
- **Split** opens the split editor. Saving it counts as sorted and goes on to the next row. Cancel comes back to the same row.
- **The end:** "Gone through 4 with Ada: 3 sorted, 1 back in To sort, 1 still waiting." Parts at zero are left out. Closed part way, it reads "Gone through 2 of 4 with Ada: …", and says nothing if no row was gone through. On Spending it's the status line, and on Home a toast. On Spending, focus goes back to the Go through them button. If that group has gone, it goes to the first group's button, or to the To sort tab when nothing is waiting.

**On Home**.

- **Tasks**: one task per waiting group, in `transactionsWaiting`'s order: "Answer 2 Amex questions" (owned by that person) or "Talk through 2 Amex rows" (no owner chip), with the group's total and when it started waiting: "£64.98 · waiting since Sat 12 Dec". They're undated, so they rank after dated tasks (Home's rank). **Answer them** opens the group's go-through over Home.
- **The freshness line** adds the count: "Amex sorted to Sun 22 Nov · 3 to sort · 6 waiting ›", the link opening Spending's To sort. It reads "all sorted" only once nothing is to sort or waiting.
- **Every bill line** adds "£212.40 waiting" between To sort and Expecting back (`billParts`): Home's Amex row (`billSentence`), Bills it pays and the statement page's "In the Amex pot" row.

**What counts where**. Waiting rows count in no pot, no pace and no move, the same as rows to sort.

| Where | With Waiting |
| --- | --- |
| `transactionsToSort`, Spending's tab count, the nav count, Home's Sort task | Rows to sort only, not waiting |
| Spent, Left, pace, To move, Expecting back | Unchanged: waiting rows have no sort, so they're left out |
| `potSum`'s To sort | Rows to sort only |
| `billSum` | Adds **Waiting** (`waiting`, `waitingPence`): its rows' amounts less anything they had moved, the same as To sort. **Covered** needs none waiting. |
| `freshness` | Adds `waiting`, the count: "· 6 waiting" |
| `statementSummary` | `waiting` is counted apart from `toSort`. On a bill paid from the Amex pot, **ready** and **settled** allow rows waiting: the buffer covers them at Pay. A statement that settles once, before the Amex pot, still needs every row sorted, waiting ones included, because its shares must add up to the bill. |

**Fronts in older documents.** Pay records no Front: the Amex pot floats a bill (see "Pay, with the Amex pot as the float"). A `Front` already in a document (`card.fronts`, `src/domain/fronts.ts`) is still validated and read: its rows pay its source back when they move, through Moves, and unticking Pay removes it.

## Sorting and suggestions

- **Suggestions** (`suggestions`), in order and without repeats: every destination the same merchant went to last time (the most recent sorted transaction with that `merchant`; each line of a split), the cardholder's own pots (pots in accounts owned by that person alone, A–Z), joint pots (accounts with more than one owner, A–Z), the joint account (the card's pay-from account's main balance), then the buffer if it's set to somewhere else. A card ending with no person gets no personal pots. The sheet shows the first six; "All pots and accounts" lists the rest.
- **The Amex pot is never a sort destination**. It holds money for the bill, so `suggestions` skips it (even when the merchant last went there), and every sort list (the sort sheet, the desktop sort table's select, the split editor, a rule's destination) uses `sortDestinationGroups`, which leaves it out. Spending's filters still list it.
- **Sorting by hand** (`sortTransaction`) stores the lines with `by: 'person'`. The lines must add up to the transaction, and payments are never sorted. "Move back to To sort" removes the sort.
- **Always** (`addRule`) adds a rule at the end of the list with the edited text (uppercased) and, optionally, the card ending, and sorts every transaction still to sort that it matches (`by: 'rule'`). The tapped transaction itself is sorted by hand.
- **Changing a rule's sort**: when the sort sheet re-sorts a rule-sorted transaction with "Change the rule too", the rule's destination changes (`updateRule`) and the transaction becomes a sort by hand. Other transactions the rule sorted keep their sort.
- **Placed for you** lists rule sorts with no `checkedAt`; Looks right sets it (`checkRuleSorts`).
- **Rules** apply top to bottom; `moveRule` swaps neighbours, `updateRule` edits the text, card and destination, and `deleteRule` removes one. Editing or deleting a rule never changes past sorts. Split rules are shown read-only; their editing UI is later.

## Splits

- A split is a sort with more than one line. Lines keep the transaction's sign (amounts are typed as positive) and must add up to it exactly. **By amount** has "+ Add a line", and "£12.81 to place" shows until the lines add up; **Save the split** waits for it.
- **Half each** and **the funding share** (`halfEach`, `byFundingShare`) give one line per adult, divided with `splitByPercent` (equal weights, or the month's positive employment income per adult, as Transfers' income ratio uses). Each part goes to the person's own pot (A–Z), else their own account, else the card's pay-from account. The button names the share in whole percent ("Split by your 60/40 share"); it shows only with two or more adults and some employment income.
- **By item** (`receiptLines`): "+ Add an item", and **Save N items**. Each typed item is a line with its `item` name; "Everything else" takes what's left as one more line (left out when nothing's left). Items (after any discount) worth more than the transaction can't be saved.
- **Discounts**: on a purchase, By item takes **original prices** and has an **Add discount** button: an amount or a percentage, with a tick per item for the items the code covers (all ticked to start). `discountPence` turns a percentage into pence off the covered items' original prices (rounded to the penny). `spreadDiscount` spreads the discount over the covered items in proportion to price, in whole pennies by largest remainder, leftover pennies going to the largest items first, so the shares always add up to the discount; a penny never takes an item to nothing. A discount of nothing, one with no item covered, or one that takes the whole of the covered items can't be saved.
  - Each covered line stores the **discounted** amount in `amountPence`, so every figure (spending, moves, Left, held lines, refunds) reads it as before, and keeps the price before the code in `originalPence`. The sort keeps `discount: { pence, percent? }` so the sheet reopens with original prices, the same ticks and the same code. Resaving without a discount removes it.
  - The check against the charge: the sheet says "£165.00 of items − £17.00 discount = £148.00". The discounted items can't come to more than the charge; what's under it still goes to Everything else (postage, an item not typed), so Save stays off only while the items are over the charge or the discount is invalid. A Back tick holds an item at its discounted price.
  - Not on refunds, and a refund's lines never carry a discount.
- `totalsByDestination` adds the lines up per pot or account ("By pot"); `splitLabel` gives "Split · 4 pots", or "Split · 3 ways" when an account is one of them.
- **Split rules**: `SortRule.split` holds percentages that add up to 100, and `ruleLines` turns them into lines with `splitByPercent`. There's no UI to make one yet.

### Your questions

The cardholder answers their own questions on their own device. Home's "Answer 2 Amex questions" task, opened on the device whose person the rows ask (Settings › On this device), opens **Your questions** (`QuestionsPage.tsx`, `AnswerQuestion.tsx`): a page, not a sheet, titled "Your questions · 1 of 2". The queue is fixed when the page opens, so the count never shifts. A back link names where it opened (← Home from a Home task). Each question shows the merchant, the amount, "Tue 3 Nov · your card ··41001" and the note in quotes with who asked ("“Which one was this?” · Ben"). The answers are full-width buttons:

- **Mine** places it in your own pot: where the merchant went last time when that's one of yours, else your tracked spending pot, else your first pot, else your account (never the Amex pot). The button names it ("Into your Spending").
- **Mine · sending some back** places the whole purchase there, held as expecting back with no amount (`someGoingBackLines`; see Expecting back).
- **Not mine** opens a short list in place: the joint pots (a pot whose name two joint accounts share names its account), then each other adult's pots ("Ben’s Spending") and account ("Ben’s One-offs"), then **Talk it through**, which marks it waiting to talk through and keeps the note, then Back. It is not the full sort sheet.
- **Split it** opens the split editor.
- **Skip for now** leaves it waiting.

With no pot of your own, Mine and its twin are disabled. None of the sorter's tools (Change, Back to To sort, Always, the rule fields) appear. When every question has been gone through the page ends "All answered · £71.40 to move", or "2 still to answer" (rows skipped) and "1 to talk through" when some were answered with Talk it through. Once nothing is left to sort it offers **Make the moves**, which opens Moves; the line reads "£X to move back out of the Amex pot" when the net goes the other way, and while rows are still in To sort it says how many to sort first and offers no button. On any other device (Ben's desk, a shared device) the same group opens the sorter's "Go through with Ada".

## Expecting back

`src/domain/expectingBack.ts`.

- **Some is going back:** a purchase answered "Mine · some is going back" is one line, the whole amount, ticked Back with no item (`someGoingBack`). No amount is asked for: the whole purchase is held, floated at Pay, and the list reads "Some is going back · the net shows once the refund is linked". Linking the refund shows "£148.00 bought · £45.00 came back · £103.00 net". That's everything back counts the net in its pot ("Linked to ASOS · 26 Nov. £103.00 net in Spending · Ada."), and the linked refund reads "The return for ASOS · 26 Nov · £103.00 net".
- **Marking:** By item has a **Back** tick per item, on purchases only (not refunds, not By amount, not Everything else). A ticked item's line stores `expectingBack: true`. Saving says "ASOS: £79.00 expecting back, held in its pot until the refund (or Not coming back)."
- **Held** (`heldOut(tracker, today)`, per transaction and destination): until the refund is linked or the purchase's bill has its **Pay tick** (it was until the close date), and after Pay while that Pay tick's Front covers it (`heldInPotNow`), all its held lines are left out of spending (`spentByDestination`, so Left, pace, the verdict, the chart and Close) and out of moves (`pendingLines`, so `toMove`, the Set aside block, Moves, `waitingShares`). The money stays in its pot, so a Tracked pot's sum still adds up: held money is part of Left, not Waiting.
- **Refunds:** a refund linked to the purchase (`refundOf`) whose lines carry `expectingBack` refunds held money. **On the same bill** it cancels it: the cancelled part of the purchase and the refund are left out of spending and moves for good, so nothing moves even after the bill closes. A partial refund leaves the rest held (£79.00 held, £47.00 refunded: £32.00 still expecting back).
- **Linking a return to its order** (health 9b, `linkRefund`): North never guesses. On import (`matchRefundOnImport`), a refund from a shop with an order whose returns are still out is left to sort, unlinked; its To sort row says "Link to an order? asos.com £72.98 · Tue 3 Nov" (desktop: a Link it button, and Enter opens the sheet). The refund's sort sheet leads with **Is this a return?**: the orders with returns out (`ordersWithReturns`: dated on or before the refund, the same shop first, newest first), each "£53.98 expected back · bought Tue 3 Nov". Choosing one shows "£53.98 expected · £51.28 came back", then:
  - **That's everything back** (primary): the refund's lines go against the order's items still out (`linkLines`, item by item, marked `expectingBack`), and the order's held lines get `notComingBackAt`. The order is settled: the difference (a code, postage) counts as spending, and it leaves the list.
  - **More to come**: the same lines, and the rest stays expecting back for the next refund.
  - A refund bigger than what was out sends the extra to the order's biggest kept line as an ordinary refund ("Link it").
  - A linked refund's sheet says "The return for asos.com · 3 Nov: Coat." with **Change**. A refund sorted the old way, or before the Back ticks, can be linked at any time from Transactions, so the order of the two never matters.
  - The plain "Matches …" refund block steps aside while a refund is a return; the pot list is still there for an ordinary refund.
- Sorting a refund by hand to a held line of its matched purchase (`sortRefund`, a line choice) marks it too; the sort sheet labels such a line "Expecting back".
- **Settle up (the Amex pot floats it, and it stays held until the refund or Not coming back):** a return still held when the bill is paid isn't moved into the Amex pot. The buffer covered it at Pay, as it covers waiting rows: `frontPlan` adds each held purchase on the bill at what's still out (`held: true`), and the Pay tick's Front records it. It stays held in its pot after Pay. The statement page reads "From the Amex pot £649.23 · The buffer covers 6 waiting £212.40 · The buffer covers 1 return on its way £53.98"; the Pay caption says "for 6 waiting and 1 return on its way" and "A return pays it back when its refund lands, or from its pot if it's not coming back."; and the bill's Expecting back list explains the two outcomes. (Home's “Pay the buffer back” row that once added “£53.98 still owed for 1 return on its way” is retired.)
  - **The refund lands before Pay:** on the same bill it cancels as above, so the buffer covers nothing for it. On the next bill it's an ordinary refund and the Front is smaller by it.
  - **Pay first, then the refund:** linked, it releases the held part. The refund (an ordinary refund on its own bill) moves back out of the Amex pot into the purchase's pot, and the purchase's released part, now a fronted row to move, pays the buffer back from that pot. Two moves, each through an existing step; the pot ends where it started.
  - **Not coming back after Pay:** it counts as spending in the purchase's month, and its pot pays the buffer back.
  - A bill paid before D5 (a Pay tick with no Front for the purchase): held stops at Pay, which is what the old close-date rule had already done.
- **A refund after settle up** (on a later bill, for a purchase not held) is an ordinary refund: it counts in its own month, moves back out of the Amex pot, and, being marked, clears the purchase from the list.
- **Not coming back** (`notComingBack`) and **That's everything back** share one mark, `notComingBackAt`: nothing more is coming back. What linked same-bill refunds cancelled stays cancelled; the rest counts as spending in the purchase's month and moves. Undo (`comingBackAgain`) removes the stamp.
- **Spending › Expecting back** (`expectingBack`): a section under To sort and Set aside ("When the refund comes in, open it and link it to its order."), and on the Amex pot page under Bills it pays: each purchase with something still out, newest first: its name and what's out, the held items ("Coat £45.00 · Boots £34.00 · £47.00 refunded"), "Bought Thu 26 Nov · marked Back 4 days ago" (from the sort's time), where it is ("Held in Spending · Ada until the refund (or Not coming back)", "Held in Spending · Ada · the buffer covered it at Pay, and the refund pays it back", or "Paid with the December bill: a refund moves it back") and **Not coming back** with an Undo toast. A purchase with more than one held item lists each item still out (net of any linked refund naming it), each with its own **Not coming back**, which closes that item alone.
- **Elsewhere:** the bill's fifth part in every bill line ("£79.00 expecting back": Bills it pays, the statement page, Upload's bill sum, Home's bill card); a transaction row adds "£79.00 expecting back"; split lines on Spending add "· expecting back"; Moves says "ASOS: £79.00 expecting back stays in Spending · Ada until the refund (or Not coming back)."
- **Not built:** Moves naming each pot's parts ("Netflix £9.99 + ASOS kept £69.00 − ASOS refund £42.00"); the typical shop still reads the full lines.

## Refunds

- **Matching** (`findRefundMatch`, from `refundCandidates`): purchases on the same card ending with the same merchant, dated on or before the refund and no more than 180 days earlier, with at least the refund's amount not refunded already (by other refunds linked to them), and not a purchase that another refund still to sort pays back exactly (that one is its pair). An exact amount wins, then the most recent. With no exact amount, North matches only when there's one possible purchase. When several could be it, it doesn't guess: the refund is left to sort, with "Which purchase is this a refund of?".
- A **sorted** refund with no `refundOf` has no purchase (`refundPurchase`). It was sorted by hand, so nothing is matched to it afterwards.
- **Where it goes back** (`refundPlan`): a purchase with one line → that pot or account; a split purchase with a line of exactly the refund's amount → that line; any other split → the user picks a line or "Spread across the split" (`spreadLines`: in proportion to the lines, pennies by largest remainder); an unsorted purchase → the usual suggestions.
- **On import** (`matchRefundOnImport`): an exact match that cancels out is linked and left to confirm (see Returned in full); otherwise a clear match sorts the refund straight back with `by: 'rule'` and no `ruleId` (so it shows in Placed for you) and sets `refundOf` (with `lineIndex` for an exact split line). An unclear match only sets `refundOf` and leaves the refund to sort.
- **By hand** (`sortRefund`): choosing a line, spreading, or any other pot or account sorts the refund and sets `refundOf`. The refund counts in the month of its own date, and lowers its pot's share of the statement it's on.
- **Which purchase is it from?** (`RefundPicker`, `pickRefundPurchase`). A refund leads with its purchase: an unmatched refund in To sort opens its sheet (or, on desktop, its "Which order? ›") on this question. A matched one offers "Not this purchase…", as Placed for you does.
  - It lists `refundChoices`: at most three purchases from the refund's own shop on the same card (`refundCandidates`), closest amount first, each with when it was bought, its pot or Waiting reason, and "Exact amount" where it matches. **See everything** adds every other purchase on the card it could be, with a search.
  - While it's open, the pots and Always step aside: linking is the one action.
  - Choosing a purchase says what linking does; then **Link to this purchase**. If the amount is exact and the pair cancels out (see Returned in full), it's cancelled out at once: picking it is the check. If the purchase went to one place, the refund is sorted back there (`by: 'person'`). If it was split, the refund is linked and the sheet asks which part.
  - Any earlier sort of the refund is replaced. A refund that already cancelled out can't be re-linked.
  - **Not a return: sort it like any other**: the refund is placed by hand and loses any `refundOf` (`unlinkRefund`).
  - A refund still to sort whose exact purchase it cancels out gets **Returned in full · cancel them out** in the sheet. Placing it in a pot instead is still possible.
- Rows link both ways: "Refund of COSTCO £186.40 · 24 Oct" on the refund, "Refunded −£14.99 · 6 Nov" on the purchase (`refundsOf`).

### Returned in full

- **The merchant.** `merchantKey` drops an order reference after `*` (a run of letters and digits with a digit in it) before taking out digits: "AMZNMKTPLACE*1C8LD7BX5" → "AMZNMKTPLACE", so Amazon refunds find their purchases. "PAYPAL *EBAY" keeps EBAY. Rows uploaded before the fix kept the reference's letters in `merchant`. Matching (`findRefundMatch`, `ordersWithReturns`, import) uses `merchantOf`, which works the key out again from a description with a `*` reference. The stored description has its padding collapsed (one space before the town), so `merchantOf` takes what comes before the reference: "AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK" → "AMZNMKTPLACE". (#216 worked it out from the whole stored description, "AMZNMKTPLACE AMAZON.CO.UK", so no Amazon refund matched.) Stored values are never rewritten.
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

## Month figures

`monthSpending(document, month, today)` works out each destination's figures for a calendar month. The screens never recompute them.

- **Planned**: the month's resolved items (`resolveBudget`) for that pot, monthly amounts. Accounts have no Planned on this screen: direct items (rent, childcare) aren't card spending.
- **Spent**: the split lines of purchases and refunds *dated in the month*, whatever statement they're on. Refunds are negative. Unsorted transactions and payments don't count.
- **Taken**: the previous month's next-month covers for the pot. **Left** = Planned − Spent − Taken.
- **Pace** (Tracked pots in the current month only): day = today's day of the month; expected = Planned × day ÷ days in month. **Ahead of pace** when (Spent + Taken) − expected ≥ max(£10, 10% of Planned). **Over** when Left < 0 (in any month). **Runs out** when the daily average would reach Planned before the month's last day; the screens show it only when ahead. The thresholds are constants in `cardSpending.ts`.
- **Needs care** = over or ahead. "Sorted to" is the latest transaction date uploaded.
- **Status**: over, ahead, on track, left (no pace, or a past month), one-offs (accounts, and pots with no plan) or saving (a savings pot). Carry-over pots show what was spent this month.
- **Which rows show**: Tracked pots with a plan (even at £0 spent), and any pot or account with spending or a cover taken. Rows are grouped (see Pot groups), each ordered Joint first, then each adult (a pot belongs to its account's single owner), then A–Z. **Spending this month counts Tracked pots only**: the month's Planned and Spent totals are the Tracked rows'. Bills and savings pots and an account's one-offs are listed apart, not in that total.
- **Pot settings** (`potSettings`): the pot's group decides. Pace is steady for a Tracked pot and none for a Bills and savings pot; carries-over is true for a pot stored as carrying over.
- **Sort sheet**: `leftByDestination` gives "£X left" for every planned Tracked pot, in the transaction's month. A savings pot's option says "Saving": it has no Left. Placing spend on it shows no impact line.

## Pot groups

Every pot but the Amex pot is in one of two groups (`potGroup`, `POT_GROUP_LABELS`, `src/domain/potKinds.ts`), chosen in Settings › Accounts & pots.

| Group | What North does | Spending's page shows |
| --- | --- | --- |
| **Tracked** (Groceries, Going out, Ada's and Ben's Spending) | Left this month and pace. An ended month's Left stays in the pot and carries into its sum. | Home's Spending section: Left, the bar, “about £X a week”; with nothing spent, a short row “£60.00 left · nothing spent yet” |
| **Bills and savings** (Bills, Holidays, Emergency) | No pace. What's left stays in the pot; a bills pot shows Spare (below), a savings pot what it holds. | Bills and savings: “£348.40 spare after £414.00 due before payday”, “£1,180.00 · +£400.00 in December” |

- **Stored kinds** (`PotTracking.kind`: `tracked`, `funded-only`, `saving` or `carries-over`) are never rewritten on load. `potGroup` reads `tracked` with pace and `funded-only` as Tracked, and the rest as Bills and savings.
- **Default** (`defaultPotKind`), when nobody has chosen: a pot with the older `carriesOver` flag carries over; a savings pot or a pot in a savings, ISA or pension account is a savings pot; a spending pot in one person's account, or anything else, is Tracked.
- **Chosen** (`savePotGroup`): stored only when someone picks a group; until then a pot follows where it is. Tracked stores `tracked` with steady pace; Bills and savings stores `carries-over`.
- **The Amex pot has no group** (`potKind` returns nothing for a card's set-aside pot); Spending's page links to it from the Amex (“The Amex pot”) and it has no choice in settings.
- A person's Tracked pot is named by the pot (“Spending”) under its owner's heading (“Your pots”, “Ben's pots”); a person's Bills and savings pot is named with its account (“Spending · Ada”).

## Carry-over pots

On screen this figure is **Spare**. The code calls it `freePence`.

```
spare = checked balance
     + payday Move ticks into the pot made after the check
     − settle-up "Out of <pot>" ticks made after the check (net of "Into <pot>")
     − card spend on the pot not yet settled
```

- (This is `potBalance` in `potBalances.ts`, which also counts stored covers, money moved out of the pot and moves to the Amex pot; see "The Amex pot".)
- **Not yet settled**, per statement: the pot's share of that statement (its split lines, by `statementKey`) minus what its settle-up tick moved (`settle:out:<potId>`, less `settle:into:<potId>`). A late refund after settling leaves a negative amount waiting (money to come back). Each statement with something waiting is listed by name ("Waiting to settle · October statement").
- **Moves** are payday ticks whose key ends `:move:<potId>`, in any month, made after the check.
- With no checked balance there's no figure: "Check the balance to see what's spare". **Check pots** (`checkPotBalance`) records the balance and the time; the bank's name is the pot's account provider.
- **Annual costs** (`annualCosts`) are the month's Plan items to the pot entered yearly, shown as "£612.00 a year".
- Carry-over pots never show pace or "£X left"; they show what they spent this month and what's spare. (They're in Bills and savings, see Pot groups.)

## When a month ends

A month ends by itself on its last day. Nothing is closed, covered or flagged by hand, and Home has no task for it.

- **Left carries**: each Tracked pot's Left for the ended month (over or under) stays in the pot and adds to its Carried over (see Bill and pot sums). A pot over carries a negative amount; nothing covers it.
- **A stored Close record** (`card.months`) still counts; nothing writes new ones: its saved leftovers, covers and `closedSpent` are what that month's Carried over reads. A record with no spend snapshot whose pot can't be worked out leaves the pot's Carried over unknown.
- **Next-month covers** already stored count once, in the month that took them (`Taken`).

## Home's Spending

- **The heading** is "Spending · <now month>", with the freshness caption: "Up to Mon 7 Dec" (the newest transaction date). After 3 days without an upload, it turns amber: "Up to Tue 8 Dec · may be behind".
- **One block per Tracked pot** of the now month, in plan order (the `monthSpending` rows whose pot `potGroup` reads as Tracked): the name and "£109.60 left" (or "£12.83 over" in red); a bar of spent against planned (spent here is Planned − Left, so the bar, the figure and "£310.40 of £420.00 spent" add up), with a marker at today's share of the month; and the guidance line, coloured as the bar: "On track · about £96 a week", "Ahead of pace · about £48 a week keeps it on plan". A pot over says only "£12.83 over", with no guidance line. Stale, the bar is grey and the line reads "Looked on track on Tue 8 Dec", by that day's pace.
- **About £X a week** (`weeklyPace`) = Left × 7 ÷ days left, counting today, to the pound; in the month's last week it's all of Left.
- **The overlap** (Home turned early: the next month's payday all ticked, before its 1st): each pot shows the new month's plan, "£420.00", with "for December, from Tue 1 Dec · + £18.20 left from November" and an empty bar; with nothing waiting to move, the two add up to In the pot.
- **Never a task**: a pot ahead or over is Spending's.
- No Tracked pots, or a first run: no Spending.

**Spending's page** shows the freshness line, Upload, the two card-loop lines when needed, and every Tracked pot for both people. The pots sit in the desktop panel; tapping a pot filters the day-grouped transaction list and adds a removable chip. Each pot keeps the same pace and guidance as Home and says when some spending happened outside the Amex. Spending does not recompute freshness.

## Paydays and working days

- An employment income source can have a **payday** (`{ day, ifNotWorkingDay: 'previous' | 'next' }`), edited in the income dialog ("Paid on day", "On a weekend or bank holiday"). It is shared by every month; an empty day removes it.
- **Working days** (`workingDays.ts`) exclude weekends and bank holidays in England and Wales, worked out without a network: New Year's Day, Good Friday and Easter Monday (from Easter), the early May, spring and summer bank holidays, Christmas Day and Boxing Day with substitute days, plus known one-off changes (2020, 2022, 2023) and any extras passed in.
- A payday is the rule's day in a month (or the month's last day), moved back or forward to a working day (`paydayIn`). A month's money arrives in the month before (`moneyArrives`): 28 Dec 2026 is the Boxing Day substitute, so January's money comes Thu 24 Dec (previous) and Tue 29 Dec (next). With "next working day" it can land in the month itself (28 Feb 2026 is a Saturday, so March's arrives Mon 2 Mar); it's still that month's money.

## Desktop sorting

On desktop, To sort is a table. Each row's "Pot or account" starts at its first suggestion (or the refund's purchase pot); its ✓ Place sorts it there, as the sort sheet does: a refund is linked to its purchase, and Always makes a rule from the first word or two of the merchant (it also sorts anything else waiting that it matches). A refund of a split purchase opens the sort sheet to choose the part. Focus moves to the next row's pot picker after placing. The side panel's figures come from `monthSpending` and `statementSummary`, like every other screen.

## Payments

Payments to Amex (`payments`) are never sorted or counted as spending. They're listed apart under All transactions, and on their statement as "Amex shows a payment of £X on 8 Nov". When one equals an open Pay step, the statement says so (`paymentMatchingPay`). For a bill paid from the Amex pot, a payment row uploaded **ticks Paid itself** (`tickPaidFromPayments`): the oldest bill that closed before the payment, has no Pay tick and comes to the same amount, ticked on the payment's day. A bill that settles once is never ticked automatically.

## Spending › Amex, the record

- **The status line and the bills in play** come from `householdState.amex` (`amexState`), the same on Home's Amex row and at the top of Spending › Amex. The status is "Nothing to do" or the most urgent Amex task's title (`amexStatusLine`). Each bill in play is one row (`billRowText`): "November · £1,250.00 in the pot", "December · £349.90 in the pot · £62.40 to move", and for 7 days after its Pay tick "November · paid Fri 18 Dec". "In the pot" is the bill's share (`potBills`). A closed bill from before the Amex pot that's still to pay settles once, so it reads "October · £646.88 to pay · due Wed 18 Nov" (`beforePot`). Home's row keeps its icon rules and opens Spending › Amex, or the closed bill's page.
- **Paid bills** replaces the Statements tab: only settled bills, newest first. A bill in play is opened from its row.
- **The ledger** is every card row but payments, by month then by day. **All accounts** (the default) adds each recurring bill that isn't on a tracked card, on its day, once that day has come (`ledgerBills`); a search or filter shows card rows only. **Amex only** is the card's rows.
- **The palette** (`potPalette.ts`): `#2A7F4F`, `#3B76B5`, `#C8643A`, `#9C4D8E`, `#C38A1F` go to the tracked pots in the plan's order, then to the other pots; the Amex pot never takes one. Everything else (later pots, accounts, rows to sort) is `#A59D8C`. An avatar's tint is the colour at 14% (`…24`); its text stays in the text colour.
- **Moved / to move** is the row's `moveState` for a bill paid from the Amex pot: moved, to move, part moved, or changed since moved.

## Upload

- **Upload** opens from Spending or Sort. On desktop it is a centred dialog; on phones it is a sheet. Dropping an Amex Excel file anywhere on Spending or Sort opens Upload with that file selected.
- Choose the `.xlsx` export from Amex online. The result names the file and statement, shows Already here, New, Placed for you and To sort counts, and summarizes whether the rows match Amex. It calls out earlier-month rows, refunds, bills paid and what changed in the pots.
- **Sort N transactions** closes Upload and opens To sort. If no rows need sorting, the action is Done. Upload another file starts another import.

## Statements

- **Which statement** a transaction is on is its `statementKey`. A statement is named by the month it closes in: the 25 Oct – 24 Nov statement is the "November statement". Statements are listed newest first (`statementKeys`).
- **Total** = Σ purchases and refunds on it; payments are excluded. **Which months it counts in**: the same transactions totalled by the month of their date.
- **Summary check**: North's positive rows against Amex's Charges, and negative rows (refunds and payments) against Payments & Credits, from the latest import of the period.
- **Open** while today ≤ the close date. **Complete** once a final export is in (`finalImportAt`) or "Settle without the final export" is chosen (`settleWithoutFinalAt`). **Ready to settle**: closed, complete and every purchase and refund on it sorted. Waiting rows block only a statement that settles once; on a bill paid from the Amex pot the pot floats them (see "Pay, with the Amex pot as the float"). **Settled**: ready, and every settle-up step done (`settledAt` records when the last tick made it so; unticking or a later change clears it).

## Settle up

`settleSteps(document, statementKey)`:

1. **Shares**: Σ the statement's split lines by destination; each pot share goes to its account, account shares stay on their account.
2. **Accounts in order**: each person's own accounts (household order), then joint accounts, then accounts without an owner, with the pay-from account last. For each: **Out of <pot>** for each pot share above 0 (`settle:out:<potId>`), **Into <pot>** for one below 0 (`settle:into:<potId>`), pots A–Z; then, unless it's the pay-from account, **Send to <pay-from account>** with the account's net share (`settle:send:<accountId>`), or, when the net is below 0, the pay-from account sends the difference back (`settle:return:<accountId>`). Spend sorted to the pay-from account itself needs no step: "Includes £95.00 of one-offs already in Monzo Joint".
3. The last step is **Pay <card> from <pay-from account>** for the statement total (`settle:pay`). The steps add up to the bill by construction.
4. Ticks reuse `StepTick` and `stepStatus`: a step ticked at a different amount (a late refund, a re-sort) shows "Changed since ticked" with the difference to copy, and tapping its circle accepts the new amount. Each account says who makes its steps: the owner, or "Joint" for a joint account. Tap-to-copy and the one-time hint are shared with Transfers (`copyHint.ts`).

## Pay, with the Amex pot as the float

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

The household keeps an "Amex" pot in Monzo and moves money into it from the spending pots during each review, rather than once per statement. On screen, a pot's free money is **Spare**, what's still to move is **To move**, its balance is **In the pot**, and the Amex pot's statements are bills (see "Bill and pot sums").

- **The setting** (Household → Cards): "Set money aside in" a pot, "Starting with" a statement (`CardAccount.setAside = { potId, fromCloseDate }`). The choices are the two statements before the open one, the open one (the default) and the next. Statements closing on or after `fromCloseDate` are paid from the pot (`usesSetAside`); earlier ones keep settling once via the pay-from account. With no pot, nothing changes.
- **A move** (`SetAsideMove`, `card.moves`) records when it happened and, for each transaction, the lines it moved: all its lines the first time, the change since it was last moved after that. What a transaction has moved is the sum over moves (`movedByTransaction`), so undoing any move (`undoMove`) is just removing it.
- **To move** (`toMove`): sorted purchases and refunds on statements paid from the pot whose lines differ from what has moved (`pendingLines`), newest first. Unsorted transactions wait until they're sorted; payments never move. A transaction re-sorted or split after moving is **Changed since moved** (`moveState`) and moves only the difference: "Out of Eating out £20.00, Into Groceries £20.00".
- **The steps** (`moveSteps`) are settle-up's (`shareSteps`) with the pot's account as the hub: for each account, Out of each pot (Into one whose refunds outweigh its spend), then Send to the pot's account (or it sends the difference back); spend sorted to the pot's account itself is already in its main balance. The last step is Into the pot with the total (Out of it when refunds outweigh spend). Lines sorted to the pot itself need no step.
- **Moved** (`recordMove`) records what's still to move for the ticked transactions at that moment. Transactions with nothing to move are skipped.
- **Every pot's balance** (`potBalance`) = the balance last checked against the bank + every move North knows about since (`potFlows`): payday Move ticks in, stored Close covers in or out (ticked, not next-month ones), money moved out of the pot, settle-up Out of / Into ticks, moves to the Amex pot (out of a spending pot; into the Amex pot, less lines sorted to it), paying the card from the Amex pot (its Pay tick on a statement paid from the pot, less what the buffer covered for rows waiting), and covering waiting rows out of a source pot at Pay (`front`). With no check there's no balance. **Waiting** (`waitingShares`) is each statement's card spend on the pot less its settle-up ticks and what has moved to the Amex pot ("Still to move · November statement", or "Waiting to settle" on a statement that settles once); **Free** = balance − waiting. The Amex pot waits on nothing.
- **Where balances show:** This month adds "£289.75 in Monzo" to each monthly pot's line (carry-over pots keep "£X free in the pot"), and its summary links to the Amex pot and opens **Check balances**. Pot detail has "In Monzo now" with its sums and "Check against Monzo" for every pot. The sort sheet shows "£X free" for a checked carry-over pot. Home's move task adds what the Amex pot has.
- **The Amex pot's page** (pot detail for the set-aside pot): its balance, and each statement it pays (`setAsideStatements`): the total, what's moved in, what's still to move (sorted or not) and what's been paid.
- **Settling up from the pot** (for statements paid from it): `settleSteps` gives no account steps; its `setAside` says what's still to move for the statement. The steps are **Move the rest to the Amex pot** (`settle:move`, done once nothing sorted on the statement is left to move; "Move them" opens Moves for just this statement) and **Pay Amex from Monzo Joint** (`settle:pay`, ticked as before, from the pot's account; renamed in `waiting/7`, since the household empties the Amex pot into Joint and pays from there). `settleStepDone` decides each step, so a statement is settled when everything on it is in the pot and Pay is ticked. A move that finishes the last step records `settledAt` (`refreshSettled`). The statement detail shows "£312.85 of £649.23 is in the Amex pot · £140.59 sorted and still to move" with "Move it", and Shares are still shown per account, gathered in the pot's account.
- **On screen:** Sort's Moves step shows what's to move so far, and Home has "Move £140.59 into the Amex pot" only for a closed bill, 7 days before it's due. **Moves** lists the moves per account, each amount a copy button with a tick (see "Moves"). A pot's tick moves its share of every row, and a split row's share for another pot waits for that pot's tick: the row reads **Part moved** until the rest moves. All transactions tags each row on a pot statement **Moved** or **Changed since moved**. The statement page's settle-up keeps the older move sheet, with a tick per transaction.

## Checking pots

One flow, **Check pots** (`src/domain/potChecks.ts`, `src/pages/CheckPots.tsx`), checks every pot against Monzo. There is no buffer: nothing covers a short pot quietly, and every top-up is a move the household sees and makes.

- **What's in it** (`potChecks`): every pot, the Amex pot included, by account, in the accounts' order, from Home's pot lines (`householdState.pots`). An account's main balance has no row, and there is no buffer row. The Amex pot is a row in its account (`CheckRow.kind` `'amex'`); a Tracked pot is `'spending'`; any other pot is `'pot'`. One count sits under the title ("Since payday, Mon 30 Nov · 3 of 8 checked").
- **Moves lead** (`cardLoop`): while money is waiting to move into the Amex pot, the page opens with "Make the £140.59 moves first, so Monzo's figures line up · Move ›", which opens Moves (its back link reads "← Check pots").
- **North has** is what the bank should show: the pot line's `monzo.expected`, including the Amex's share still to move into the Amex pot (`monzo.parts.toMove`), so after-move balances never read as a gap. A Tracked pot whose figure is only this month's Left and To move shows both ("£148.20 left + £22.50 to move"). For the Amex pot it is what it should hold (`setAsideCheck`). With no figure (a Bills and savings pot never checked) the row is a first check: type what the bank shows.
- **Since payday** (`checkedSince`, shared with `potLines`' `checkedSincePayday`): a check counts when it's on or after the day the last pay landed (`lastPayLanded`); with no pay date set, when it's this calendar month.
- **Whose** (`checkerOf`): an account's owner checks it. A joint account goes to whoever puts most into it, the larger share of pay (`fundingShares`); the first adult on a tie or when nobody has pay set. `checksFor(checks, person)` is one person's accounts. The other person's pots are one line ("Ben's pots · 1 to check · Check them here ›") that opens them in place.
- **Everything matches · N** (`checkMatching`, `matchingRows`): records every row with a figure, the typed one when it has no gap (or is a first check), else North's, at one time. Rows with a typed gap or no figure are left, and the button then reads **Everything else matches · N**. A Tracked pot showing less in the bank counts as matching (see below).
- **A Tracked pot showing less in Monzo:** the difference counts as **spent outside the Amex**. It is stored as the check's reason `'spent-outside'` (`spentOutsideGap`) without anyone answering, and the row reads "Monzo has £12.00 less · counted as spent outside the Amex". **It's something else** (`somethingElse`) re-stores it with reason `'other'`. Spending shows the figure as the pot's `outsidePence`.
- **Any other gap** (typed − North has; + more in the bank): **Top up** (when the bank shows less), **Explain** and **Leave it**. **Explain** records the bank's figure with `PotCheck.reason` (and `note`), which is kept, so the row reads explained and the figure follows the bank. **Leave it** records the bank's figure with no reason.
- **The Amex pot** reads "£X short" with Top up, Explain and Leave it; extra adds **Move £X back to Monzo Joint** (`extraBack`), one step row ticked once the money has moved, which records the check at North's figure.
- **Top up** (`TopUpPicker`, `src/domain/topUp.ts`): "Where do you want to take £X from?" `topUpSources` lists the card's pay-from account's main balance first, chosen, then every other account and pot except the target, each with what North has in it where it knows (`northHasPence`). The whole amount comes from the choice unless it's lowered (`topUpPlan` caps each step at what's still short). While the steps don't cover it, "£Y still to find" asks again, with the sources already used left out; with every source used it offers Start again, and with nowhere to take it from it says so. Each source becomes one step row ("Move from Monzo Joint into the Amex pot"), ticked once the move is made, with the day. Once every step is ticked and nothing is left to find, `onSteps` fires and Check pots records the pot at North's figure ("topped up").
- **What a made top-up records** (`recordTopUp`): for the Amex pot, one `GapMove` per step in `card.gapMoves`, pence `−step` and the destination the chosen source (`top-up:<at>:<n>`), recorded before the pot's check. The source then holds that much less: a source pot through `potFlows`, and an account that is the card's pay-from main balance through `movesSince`. For any other pot (Bills from Holidays, say) only the target's check is recorded; the sources' moves are not, so a source's next check shows the gap. The same holds for "Move £X back to Monzo Joint", which records only the Amex pot's check.
- **Who checked:** `PotCheck.by` records the device person (absent at a shared desk).
- **Home** (`householdState`): one `check-pots` task per person with rows not checked since payday, "Check your pots" / "Check Ben's pots", "6 left to check since payday", landing on the flow for that person (`{ flow: 'check', person }`). The Amex pot's gap task (`amex-gap`) reads that check: "Move £5.80 extra out of the Amex pot" or "The Amex pot is £9.20 short", and opens Check pots on the Amex pot's row (`{ flow: 'check', pot }`), where Top up and Move back are.
- **The record:** once every row shown is checked since payday, "✓ Checked Wed 9 Dec · all 8 match or are explained" and Check again. **Done** ends the page and goes back to whatever opened it (Home, Payday, Spending), else Home.
- **Opened from** Home's task, Spending's "Check against Monzo" on its Pots, and Payday's Next: check pots against Monzo. A back link names the opener ("← Spending", "← Payday"; from Home, "← Home").

## Checking the Amex pot

The Amex pot is a row in Check pots like any other (see "Checking pots"). On screen, Should hold is **Expected** at Pay and the sum of the bills' **In the Amex pot** elsewhere; the pot's balance is **In the Amex pot**.

- **Should hold** (`shouldHold`, `src/domain/setAsideCheck.ts`): what has moved into the card's set-aside pot for the statements paid from it that have no Pay tick yet. It's Σ every moved line of their transactions, refunds negative, lines sorted to the pot itself included (a purchase sorted to the Amex pot is paid from what's in it). It comes from the moves alone, never from a balance check, so extra money can't hide in a checked balance.
- **Holds:** the pot's balance (`potBalance`): the last check plus every flow since.
- **The check** (`setAsideCheck`): gap = Holds − Should hold, exact to the penny. It **matches** at £0, has **extra** above and is **short** below; it's **unchecked** until the pot is checked against the bank. Moves and payments shift both figures together, so a gap only opens with something North doesn't know about: a transfer not made or rounded up, money moved before the purchase reached North, a fee. The check also carries what's still to move (Moves's total), the closed statements with money in and no Pay tick (`unpaidClosed`: a bill paid but not ticked reads short) and the card's last five moves, newest first (`recentMoves`).
- **Evening it up** (`GapMove` in `card.gapMoves`, `recordGapMove`, `undoGapMove`): a move out of the pot (positive) or into it (negative) against the card's Amex pot, to or from a destination stored as it was when recorded. A top-up from the picker records one per source (see "Checking pots").
- **Covering a bill** (`billCover`): for an unpaid statement paid from a checked pot, Holds less what has moved in for the card's other unpaid statements, against the statement's purchases and refunds less what the Amex pot will float for rows waiting. The difference is to spare or short.
- **Order:** Make the moves before checking the pot against the bank. A check made after a transfer but before it is ticked counts the transfer twice, and it reads as extra.
- **Settle up** (`amex-check/3`, `billCover`): on a statement paid from the pot, once nothing is left to move and until Pay is ticked, the Pay step says "The Amex pot covers the £169.20 bill · £5.80 to spare.", "£9.20 short of the bill: top up the Amex pot before you pay." or, before any check, "Check the Amex pot against Monzo to see if it covers the bill."

## Bill and pot sums

One sum per bill and one per pot, so every figure on screen adds up.

**The bill** (`billSum(document, statementKey, today)`, `src/domain/billSum.ts`), for a statement paid from the Amex pot (null otherwise):

```
Bill = In the Amex pot + To move + To sort + Expecting back + Waiting
```

- **In the Amex pot:** Σ what has moved in for the bill's purchases and refunds, lines sorted to the pot itself included.
- **To move:** sorted and not moved yet (`toMove` for the statement), with how many transactions.
- **To sort:** purchases and refunds not sorted yet and not waiting, less anything they moved before they were unsorted, so the parts always add up to the bill (Σ purchases and refunds, payments left out).
- **Waiting**: rows in Waiting, worked out the same way as To sort.
- **Expecting back**: what `heldOut` leaves out of the bill's sorted rows: held returns less refunds on the same bill, until the bill's Pay tick, when the buffer covers them (see "Expecting back" below).
- **Open** while today ≤ the close date: "November bill so far". **Covered** once it has closed and nothing is left to move, sort or waiting, until the Pay tick. **Paid** once Pay is ticked.
- **Known** (`amexPotKnown`): **checked** only when the Amex pot was checked after its last move (no flow since the check) and matched; otherwise **worked out**. "Matches Monzo" appears only when checked.
- **Which bills** (`potBills`): every unpaid statement paid from the pot with something on it or in the pot, oldest first, then the open one even when empty. **Home's bill** (`homeBill`) is the first of them: the oldest unpaid bill until its Pay tick, then the open one.

**Home's Spending and Amex row**. Spending reads the Tracked pots' rows from `monthSpending` (Bills and savings pots never count, and neither does a pot with nothing planned or spent): see "Home's Spending". The Amex row is `homeBill` and, once it has closed, the open bill, each as one sum with only the parts that aren't £0 (`billSentence` in `householdState.ts`): "£1,250.00 = £1,020.00 in the Amex pot + £180.00 to move + £50.00 waiting", "£1,250.00, all in the Amex pot". Once a bill has closed with nothing to move or sort, its Waiting and Expecting back read "the buffer covers at Pay". The Bills and Saving tiles are gone from Home (Month keeps those figures).

**The pot** (`potSum(document, potId, month, today)`, `src/domain/potSum.ts`):

```
In the pot = Left this month + Waiting to move + Carried over   (Tracked pots)
Not explained = In the pot − (Left + Waiting + Carried over)  (once checked, this month only)
Spare = In the pot − waiting to move − bills due before payday                     (carry-over pots)
```

- **Carried over** (`carriedOverByMonth`): every ended month's Left for the pot, over or under, less money moved out of the pot. A stored Close record's leftover takes the place of that month's Left. A month before the plan has none. When an older Close record can't say what the pot had then, Carried over is unknown and the sum shows Left and Waiting only.
- **Bills due before payday**: the untracked bills still to leave the pot after today and before the next payday's money lands (`billsBeforePayday`, `nextPayLands` in `recurringBills.ts`: the first pay date after today). After a payday it takes in the next month's early bills. With no pay dates it's the rest of this month's.

- **Left this month** is the month's Left (Month figures). **Waiting to move** is `waitingShares`: card spend on the pot not yet moved out (per bill: "Waiting to move · November bill"; "Waiting to settle · October statement" for a statement that settles once). **Carried over** is above. It's shown, never part of Left.
- **In the pot** is `potBalance`: the last check plus every flow since. Before the first check there's none: the sum has Left and Waiting, and "Not checked against Monzo yet".
- **Not explained** is its own part whenever it isn't £0 (a missed transfer, interest, an unticked payday move), shown in Check pots, until a check makes it add up. It's only worked out for the current month, since the balance is today's.
- Bills and savings pots that don't carry over show In the pot and what's waiting. The month's to-sort total (`toSortPence`) rides along.
- A pot that changes group recomputes (it's read from `potGroup` each time); stored Close records are kept.

**On screen:**
- **Spending's page**: a carry-over pot's row reads its Spare ("£348.40 spare after £414.00 due before payday"). **Check pots** sets In the pot beside what North has.
- **Amex pot page** (`SetAsideCheckLead`): **In the Amex pot**, its figure (the bank's when checked, else the moves'), a status line ("Matches Monzo · checked Thu 12 Nov", "Worked out · checked against Monzo Thu 12 Nov", "Worked out · not checked against Monzo yet", or "£5.80 extra · checked Thu 12 Nov" toned), then one line per bill it holds money for ("For the November bill so far £109.20"), Extra or Short, and the total. **Bills it pays** lists each bill: "November bill so far · £44.60 in the Amex pot · £58.20 to move · £18.00 to sort · £120.80", or "Covered · all in the Amex pot". Evening up extra or a top-up says "The Amex pot has what its bills need." and reads worked out until the next check.
- **Month's Amex row:** its figure is In the Amex pot ("£1,200.75 in the pot"), its status what that is by bill: "= November bill £1,020.00 + December bill so far £180.75" (each unpaid bill's In the Amex pot, `potBills`), so the pot's total adds up on Month while Home shows each bill's share. When the parts don't add up to the figure it falls back to the bill closing that month ("November bill so far · £60.00 to move", "… · covered", "… · paid"); extra or short still takes its place.
- **Statement page:** "£312.85 of £649.23 is in the Amex pot", then "£140.59 to move · £18.00 to sort" or "All moved in".
- **Home's Amex row**: "December bill so far · closes Thu 24 Dec" over "£649.23 = £312.85 in the Amex pot + £140.59 to move + £195.79 to sort"; once it closes, "November bill covered · due Sat 19 Dec" (or "… · £140.59 not in the Amex pot yet · due tomorrow" within 7 days), with the open bill as a second line. The gap task says "Less than its bills need".
- **Retired** (copy guard, `src/copy.vocabulary.test.ts`): "free", "this statement", "£X set aside" and "In Monzo now", "still to move", "should hold".

**The buffer** is the first card's `bufferOf`: its Buffer for overspends, else the pay-from account's main balance (`src/domain/buffer.ts`). Pay draws on it to cover a bill's rows still waiting or expected back (see "Pay, with the Amex pot as the float"), and Check pots no longer checks it. A buffer **pot** uses the pot's own check and worked-out balance. A buffer **account** keeps `CardTracker.accounts[accountId].checkedBalance`, and `bufferBalance` works its balance out as the check, less stored covers ticked out of it since, plus the Amex pot's extra moved to it and top-ups from it since (`gapMoves` to that destination, signed), less waiting rows it covered at Pay since (`fronts`). Nothing before the check counts.

## Links to a pot's transactions

- **From a pot**: a pot has no page of its own (only the Amex pot does). Tapping a pot on Home or Spending's page, its cell in desktop Transactions ("Groceries transactions" to a screen reader) or **Groceries transactions** in the sort sheet of a transaction placed in it opens Spending › Transactions filtered to that pot. A link to a pot's old page lands there too. An account, a split or a To sort cell stays plain text.
- **To a transaction**: a ledger row opens Spending › Transactions with that row in view, focused and marked (`?transaction=<id>`, `is-arrived`).
- **The filter** rides in history state (`northTransactionFilter`, `transactionFilterState`), so Back and Forward keep it and a shared link doesn't. It shows as a removable chip.
- **Back:** every link pushes a history entry, so Back returns to where you came from.
- **Freshness** (`freshness` in `spendingFormat.ts`): wherever pace shows, say how far the card is sorted. "Amex sorted to Fri 13 Nov · 3 to sort ›" (the newest purchase or refund uploaded, payments left out, and the To sort count, linking to To sort), "… · all sorted" with nothing waiting, and "Amex not uploaded yet" before any upload. With more than one card it says "Cards". It shows at the head of Home's and Spending's Tracked pots. A month that hasn't started has none.
- **Pace words** (`src/formatting/paceLabels.ts`): "£102 ahead" (whole pounds), "£203.82 over" and "runs out ~Sat 21 Nov" come from one place, used by the sort picker, the impact line and the tipped toast. An overspend is the figure alone.
- **Pace in the picker** (`pickerPace` in `src/pages/sortPace.ts`): each pot in the sort sheet and the desktop To sort select carries its Left and pace for the transaction's month (assumed bills included): "£130.00 left · £110 ahead" (toned), "£150.00 over", "£130.00 left", "nothing planned" for a pot with no plan that month, and "£80.00 spare" for a carry-over pot once its balance is checked. On desktop it follows the pot's name in each option's text, "Groceries · Monzo Joint · £130.00 left". A savings pot says "Saving". Accounts have none.
- **Impact line** (`paceIfPlaced` in `cardSpending.ts`): what placing the transaction would change, before it's placed, naming the pot alone: "Groceries: On track → £110 ahead · runs out ~Fri 20 Nov", "Fuel: £61.80 left → £38.20 over". When the pace doesn't move it shows Left instead ("£86.00 left → £85.00 left"); a pot with no plan says "Spending has nothing planned in November"; a carry-over pot shows Spare; an account, or the pot it's already in, has none. It's toned once ahead or over. In the sort sheet (both sizes) you choose a pot, which starts as where the transaction is now or else the suggestion, and the line sits above **Place in Groceries · Monzo Joint** in the sheet's footer (board M2); a pot it's already in says "Already in …" with Place off, until Always or Change the rule is ticked. A split refund's parts still place with one tap. In the desktop To sort table it's under the focused row, for the pot chosen in its select, and describes that select.
- **Tipped toast**: only when a placing tips a pot into ahead or over (it wasn't already): "Groceries is now £110 ahead of pace" or "Groceries is now £150.00 over", with **Open Groceries** (the pot's transactions) and **Undo** (`restoreSort`: back to its previous sort, or To sort, saying "TESCO STORES is back in To sort."). It stays 8 seconds. A refund lowers Spent, so it never tips a pot. On phones Spending's message line sits under the tabs, so the tabs keep the pine band.

## Words on screen

See the [glossary](product-design-spec.md#glossary). **Spent**, **Left**, **Upload**, **Sort / To sort / Sorted**, **Split**, **Pace**, **Settle up**, **Bill**, **In the Amex pot**, **To move**, **To sort**, **In the pot**, **Waiting to move**, **Carried over**, **Not explained** and **Spare** are this feature's words. **Move** keeps its meaning (account → pot). Money leaving a pot is "Out of <pot>", and account to account is "Send to <account>". The UI says "sort", never "assign".
