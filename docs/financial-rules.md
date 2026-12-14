# Financial rules

North keeps plan amounts, instructions for moving money, and records of what people did separately. All calculations use integer GBP pence. These rules explain how the figures on different pages relate.

## Plan and income

A budget snapshot contains the complete item list for its first calendar month. It supplies each following month until the next saved snapshot. Opening a month creates no boundary. An empty snapshot is intentional. Before the first snapshot, an imported baseline can supply items. Otherwise the month has no plan. A pot before the plan starts shows spending against that context.

An ordinary edit starts in the selected month. Earlier months remain editable, including after payday. An edit with an explicit end applies across intervening saved months and restores the previous plan from the following month. Removing a boundary resumes the preceding plan up to the next boundary. Show the affected range before saving. Each income source has its own effective dates. Changing a source leaves item snapshots alone. Account ownership, pot parentage, categories and shared names apply across months.

An annual item's monthly contribution is its entered price divided by twelve, rounded to the nearest penny. Allocate each item separately. Income-ratio funding uses positive employment income. Additional income increases available money. Equal and custom rules use relative weights. Floor each weighted share, then distribute spare pennies by largest fractional remainder, breaking ties in adult order. Fixed contributions must sum to the item amount. One-person funding assigns the full amount to that person. [Monthly budgets](../src/domain/monthlyBudget.ts) · [Allocations](../src/domain/budgetTransfers.ts)

## Payday

An account needs its direct allocations plus the allocations to its pots. If £100 is needed in an account and £60 of it belongs in a pot, the pot move is a second step within that £100. Contributions follow funding rules. Responsibility for making a pot move follows ownership. An unresolved contribution or pot owner withholds the affected account's steps while other complete accounts can proceed.

A person's source is the landing account of their largest employment income for the month, with the first source winning ties. Funding already in that account requires no send. When two people owe each other's sole-owned pay accounts, the household sends the net difference. The sole owner handles a personal account's pot moves. Joint pot moves appear once at the household total. Months with an existing per-person joint-pot move tick retain that layout.

A budget month's pay is scheduled in the preceding calendar month, adjusted by the source's previous/next working-day rule using England and Wales holidays. Home offers payday tasks from three days before the first payday. Payday groups sends and moves by source account and indicates whose transfer a step awaits. People can tick a step after moving the money, including when another person's tick is missing. Copying an amount leaves the step open.

Ticks record the month, step, amount, time and, when known, actor. A changed amount shows the difference until confirmed again. A person's unfinished steps age out seven days after pay lands or when their next month's pay lands, whichever comes first. Joint moves use the last arrival for the seven-day window and the first arrival of next month's pay. Saved ticks remain meaningful if amounts or routing change. [Transfer instructions](../src/domain/transferInstructions.ts) · [Household routing](../src/domain/personTransfers.ts) · [Payday projection](../src/domain/sectionsModel.ts) · [Working days](../src/domain/workingDays.ts)

## Recurring bills

Monthly bills take day 1–28 or the last day. Annual bills also have a renewal month and fall due at the full annual price. These dates follow the calendar. A pot's direct debit or untracked-card bill counts as spent on its date. A tracked-card bill counts through the sorted card charge, so North counts it once. Account-level bills have a schedule but contribute nothing to pot spending. Upcoming bills reserve some of the money left and affect pace.

Yearly reminders can be off or start two, four, six or eight weeks before renewal (four by default). An unanswered renewal can appear for four weeks afterwards. An answer covers dates within the six-month renewal window. A changed price takes effect from the renewal month under the snapshot rules. [Bills and renewals](../src/domain/recurringBills.ts)

## Upload, Sort and Moves

An Amex statement is identified by card and closing date. A transaction's calendar month determines when its spending appears. The import checks Amex's charges and credits against the rows and deduplicates by reference, falling back to date, amount, normalised description and card suffix. A repeated upload preserves existing sorting. Payments to Amex are separate from purchases and refunds. [Importer](../src/domain/amexImport.ts) · [Statements](../src/domain/cardStatements.ts)

A purchase can go to an account or pot, split across destinations, or wait for an answer. Merchant rules can place rows automatically. Waiting rows can go to a named adult or be discussed together. A split must account for the whole amount. Expected returns can apply to individual items. Candidates for a refund have the same card ending, fall within the preceding 180 days and have enough value left to refund. Refund matching considers the purchase and its split before merchant rules. Exact offsetting pairs on the same unpaid bill and in the same calendar month can be confirmed as returned in full. A later refund of a paid purchase credits the pot in its arrival month. [Sorting](../src/domain/cardSorting.ts) · [Refunds](../src/domain/cardRefunds.ts) · [Expected returns](../src/domain/expectingBack.ts)

Sorting determines which pot bears the cost. Moves shows the difference between what is allocated and what has already moved into the Amex pot. Re-sorting a moved purchase can therefore produce a correcting move. Recording a move identifies the underlying transaction lines and preserves what actually moved. [Set-aside ledger](../src/domain/setAside.ts) · [Moves](../src/domain/moves.ts)

## Pot balances and checks

Tracked pots show spending and pace. Bills and savings pots can accumulate a balance. North maps stored kinds to these groups on read. The card's set-aside pot is treated separately. Month end carries forward tracked leftovers, including overspending. Preserve saved close figures and distinguish unknown historical carry from zero.

For a tracked pot, start with planned money less spending and amounts taken. Money still waiting to move to the Amex pot can still be in the bank balance. Reconcile expected holdings using the month's left, waiting moves and carry. Check pots compares that figure with the observed balance and can record spending outside the Amex. A bills pot's spare balance allows for waiting moves and untracked bills due before the next pay lands, including early bills next month. With no pay date the calculation looks to month end. [Pot figures](../src/domain/potSum.ts) · [Balance history](../src/domain/potBalances.ts) · [Checks](../src/domain/potChecks.ts)

## Paying the Amex

Pay uses the bill's purchases and refunds, money already moved in and bill-specific top-ups. Sorted amounts still to move must move first for the bill to read as covered. Other unpaid bills' money already in the Amex pot can cover rows waiting on answers, after allowing for outstanding amounts from paid bills. For example, with £90 waiting and £30 available from those bills, Pay shows £60 short.

Card settings retain a “Buffer for overspends” selection. Pay does not automatically draw money from that source. A shortfall opens the top-up picker, starting with the card's pay-from main balance. A user can split the top-up across sources. Check pots can return an excess to the main balance. Pay records the payment tick. A matching payment in an upload can tick the oldest eligible unpaid bill of the same amount that closed before the payment. Bills closed before the Amex pot's configured start count as paid outside North. Older documents can contain explicit advances against waiting transactions. Their repayments still affect balances. [Cover calculation](../src/domain/sectionsModel.ts) · [Payment history](../src/domain/payFloat.ts) · [Top-ups](../src/domain/topUp.ts)
