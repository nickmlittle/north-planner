# Recurring plans and monthly budgets

The contract for how the plan and income change from month to month. Keep it current when behaviour changes.

## Product contract

A budget is a sequence of complete, effective-dated versions, rather than a separate copy created every time a month is viewed. Periods are calendar months (`YYYY-MM`). Opening a month does not save or freeze it. Payday ticks don't affect these rules: a tick records what someone did, never changes the plan.

An item addition, edit or removal creates or updates the complete budget snapshot for the selected month. The snapshot supplies that month and subsequent months until the next saved budget starts. The next snapshot is independent, including items that were unchanged when it was saved. Earlier months are unchanged by a later edit. Deliberate corrections to earlier months are allowed and can change later inherited months. There is no automatic historical lock.

There are no “this month only” edits (a change can end, see *A change that ends*). A range that happens to contain just one month is still a recurring change bounded by the next saved budget, not a protected exception.

Before saving, show an inclusive affected range: “December 2026–February 2027”, “December 2026” when January has the next snapshot, or “December 2026 onward” when there is no later snapshot. Show this in the full item editor and beside the active inline amount control, and use it in removal confirmations. Leaving an inline amount unchanged must not create a new boundary.

Plan and Payday resolve the same items for the same selected month. Transfers are derived again from those items, that month's income and the shared destination records; they are instructions for planned contributions, not records of money already moved.

### Income, funding and destinations

Income sources have their own effective dates. Editing one source applies from the selected month until that source's next recorded change. A new source starts in the selected month and continues onward. Entering zero stops that source for the affected range; an existing later change can restart it. Show the range separately for each source. Do not create a budget snapshot when income changes.

Employment income determines income-ratio contributions; additional income increases available money without changing those proportions. Income edits can therefore change contributions even when the item snapshot stays the same. Other funding rules remain attached to the saved item.

Changing an item's destination or funding rule follows the budget snapshot range. Changing shared account ownership, a pot's parent account, a name or a category is different: those records are shared across every month, including the past. Ownership is destination context, distinct from who funds an item. The management screen must disclose the all-month scope. Historic views are not immutable copies of account details or previously calculated contributions.

### Missing, empty and incomplete budgets

| State | Behaviour |
| --- | --- |
| No snapshot on or before the month, no imported baseline | No budget is set; offer item creation. Future snapshots do not supply earlier months. |
| Snapshot in the selected month | Show no note (the month button and picker markers already say it). The month picker and Month & income offer going back to the budget before it. |
| Inherited snapshot | Identify its source month ("Using the October 2026 budget"); offer no going back. |
| Intentional empty snapshot | Keep it as a real boundary. Inherited months remain intentionally empty rather than falling back to an older populated budget. |
| Imported baseline | Continue using it before the first saved boundary and identify its legacy origin. |
| Items with unresolved income-ratio funding | Preserve the planned items, show incomplete allocations and offer income correction. Do not imply that every contribution was calculated. |

Removing a budget date affects the same range as editing it. Explain what replaces it: the previous snapshot, imported baseline, or no budget. Preserve every later saved snapshot.

### Before the plan, and Spare

- **The plan starts** in the first month with a saved plan that has items (`planStartMonth` in `monthlyBudget.ts`). With an imported baseline every month is planned, so there's no start. A month before it is **before the plan** (`beforePlan`): its pots show what was spent, "£84.20 spent · before the plan", never "£84.20 over" against £0.00.
- **Spare** on a carry-over pot (Bills) is its balance less the spend waiting to move and **the bills due before the next payday's money lands**, not before the month's end. After a payday that includes the next month's early bills. Rules: [card-tracker-rules](card-tracker-rules.md#bill-and-pot-sums).

### Pot pages

A pot's page reads `householdState` and has the same order for every kind; a part a kind doesn't have is left out.

| | Tracked (Groceries) | Carries over (Bills) | Save-up (Holidays) | Funded only |
| --- | --- | --- | --- | --- |
| Answer | Home's line: "£148.20 left", its guidance ("Ahead of pace · about £65 a week keeps it on plan") and "£301.80 of £450.00 spent" | "£348.40 spare after £414.00 due before payday" | "£1,180.00 · +£400.00 in December" | "£280.00 in · £64.00 on the Amex" |
| Try | Can we afford… ("£68.20 left · about £30 a week") | — | — | — |
| Its money | "£170.70 in Monzo · £22.50 of it the Amex's, to move" ("should be in Monzo" before a check) | "£762.40 in Monzo · 4 of 8 bills paid" | the balance | the balance, once checked |
| The gap | Named: "£12.30 is November's money left · stays when November closes", "£50.00 carried over from earlier months". Only a gap North can't name says "£8.00 not explained · Check ›" | — | — | — |
| Rows | Where it went and the month's rows | the month's bills (paid / due) and yearly set-asides | ins and outs | its Amex rows ("On the Amex") |
| Months | the last 6 months as bars, "before the plan" for a month before it | paid each month | the balance at each month's end, worked back from the last check | — |
| Checked | "Matched Monzo · Tue 1 Dec · Check ›" ("Checked … · explained" with a reason; "Not checked · Ada's to check" for a person's pot) | same | same | same |
| Rules | "2 rules sort here · Settings ›", with Make rule for a merchant sorted here twice | — | — | — |

- **One forward figure:** "about £X a week", only for a Tracked pot with spending this month or last. A pot with neither says "nothing spent yet". There's no "about £X a day", no "This week" and no run-out sentence; the pace chart still draws the run-out.
- **A bill pot has no Planned / Spent / Left block**, and no pot has "Last 3 months": Months replaces it, and Trends holds the longer history.
- **Can we afford…** answers "£68.20 left · about £30 a week" (or over, with the buffer). A typical shop sits in the sheet, with Use it.

### A change that ends

The budget is stored as month snapshots, so an end month adds no field. A change **until** a month is written into every saved month from its first month through its last, and the month after the last is saved with what it has now (unless it's already saved). So “Groceries £300.00, February until July” changes February, every saved month up to July (say March), and gives August its old amount. As with any saved month, a later edit to an earlier month doesn't carry into these.

## Worked examples

1. **Recurring edit:** November has £100 rent and March has an independently saved £100 rent plus a holiday item. Set December rent to £120. November remains £100; December–February become £120; March remains £100 plus its holiday item.
2. **Past correction:** Revisit December in April and change rent again. The same December–February range changes. Being in the past does not freeze it.
3. **Income boundary:** Salary is £2,000 with £3,000 recorded from February. Edit December to £2,300: December–January use £2,300, February still uses £3,000. A gift with its next change in January is affected only in December. Neither edit creates a budget snapshot.
4. **Empty month:** Save an empty December budget before a March budget. December–February have no items. Remove December's date and they inherit November again.
5. **Destination correction:** Change December rent from account A to B; only December–February change. Move the shared destination pot to another parent account in management; transfer routing changes in every month referencing that pot.
6. **After payday:** Editing December after making a bank transfer still updates the plan under the same range rules. A ticked step whose amount then changes shows the difference (see the transfer rules).

## Compatibility

Version 2 documents migrate to version 3 when loaded, and the source data is kept until the migrated document is safely saved. Version 3 snapshots keep their meaning, including intentional empty and imported snapshots.
