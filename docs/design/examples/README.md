# Design examples

Static HTML pages that apply the [design system](../design-system.md) to real North workflows with synthetic data. They are design proposals, not the app: figures are illustrative and nothing here ships.

Each page is responsive, so one file shows a state at every width. [home/payday.js](home/payday.js) is the one shared script: it shows and hides done steps, including one someone else made, remembering that for the session, ticks and unticks steps with Sent it and Undo, confirms a copy or says it failed, after Not yet opens Home with focus on Confirm your pay, and says what an amount will do, or what’s wrong with it, in place of the line under the field, for any page whose markup opts in. `?amount=` on payday-expected opens it with that figure, as if typed and, when it’s wrong, confirmed. All four workflows load [tokens.css](tokens.css) for colours, type and dimensions, [shell.css](shell.css) for navigation and page layout, and [components.css](components.css) for cards, trackers, controls and move steps. Home adds the payday form and task links. Sort adds transaction rows, the pot picker and Moves panel. Moves reuses Sort’s pots and adds its grouped steps and back link; [moves/moves.js](moves/moves.js) ticks its steps in place and opens their rows. Spending reuses Sort’s rows and pots; [spending/spending.js](spending/spending.js) filters its list and opens its rows. The trend page has its own [trends.js](spending/trends.js) and [trends.css](spending/trends.css).

| Page | Scenario |
| --- | --- |
| [home/quiet.html](home/quiet.html) | Home, quiet mid-month |
| [home/attention.html](home/attention.html) | Home, needs attention: a bill short before Friday and a grocery forecast over plan |
| [home/payday-expected.html](home/payday-expected.html) | Home, payday expected today: Ada confirms how much of her varying pay arrived |
| [home/payday-expected.html?amount=](home/payday-expected.html?amount=) and [?amount=5,6OO](home/payday-expected.html?amount=5,6OO) | The amount field’s errors, as after Confirm: empty, and not a number |
| [home/payday-expected.html?amount=12,000](home/payday-expected.html?amount=12,000) and [?amount=540](home/payday-expected.html?amount=540) | The amount field’s warnings: more than double or less than half of last month, which still let Confirm through |
| [home/payday-expected.html?amount=2,750](home/payday-expected.html?amount=2,750) | Pay below what Ada lives on: the effect line becomes a top-up from Contractor savings |
| [home/payday-not-yet.html](home/payday-not-yet.html) | Home, pay not yet in: after Not yet, Home returns to its usual order and “Confirm your pay” leads Things to do |
| [home/payday-one-paid.html](home/payday-one-paid.html) | Home, one person paid: Ada’s two remaining moves, each with Copy and Sent it, while the joint pot moves wait for Ben. The done step folds |
| [home/payday-mine-done.html](home/payday-mine-done.html) | Home, your moves done: all three of Ada’s moves ticked and folded behind “All 3 moves done”, each with Undo, while the joint pot moves wait for Ben |
| [home/payday-complete.html](home/payday-complete.html) | Home, payday complete: on Ben’s payday, “January is funded” leads and the card becomes a receipt, Ada’s pay and Ben’s written the same way, with no other checks or controls. The card leaves Home the next morning |
| [home/uncertain.html](home/uncertain.html) | Home, uncertain picture: the Amex statement is 12 days out of date, so the household plan is “Not up to date”, Groceries shows “Up to £202 left” without a pace marker and with the likely figure, and Things to do, led by Upload the Amex statement, comes before the finished payday card |
| [home/split.html](home/split.html) | Home split into Household and Yours. Pinned pots and the extra ways to find money are not built. `?state=` picks `attention`, `quiet`, `stale`, `over`, `payday`, `shared` or `unpinned`; a pot opens to pin it. Under 768px today’s card stays above a row of section names (To do, Household, Yours or each adult, Coming up) that shows one at a time |
| [sort/just-uploaded.html](sort/just-uploaded.html) | Sort, just uploaded: the Amex statement was added on 20 December, North placed 28 rows and left 4 (one from Ada’s Monzo), each with a one-tap “Place in” or “Choose a pot” while the side panel shows Groceries, Eating out and Household as they’d be once those are placed, with a bar for each and Eating out £9 over, above the Moves figure |
| [sort/sorting-a-row.html](sort/sorting-a-row.html) | Sort, sorting a row: the Gardener’s Arms is placed (Eating out · Joint, £9 over), Amazon is open with four ranked pots and Treats · Yours chosen, and the side panel groups Joint and Yours pots with Amazon previewed in Treats. |
| [sort/all-sorted.html](sort/all-sorted.html) | Sort, all sorted: every row is placed, so Moves leads as one payday step (Move £724.86 into the Amex pot, Copy and Sent it) with the final Joint and Yours pots beside it. |
| [sort/moved.html](sort/moved.html) | Sort, moved: Ada has sent the money, so the status says £724.86 moved into the Amex pot, the Amex pot is up to date, and the Moves step is done with an Undo. |
| [moves/making-the-moves.html](moves/making-the-moves.html) | Moves, making the moves: the £724.86 is five transfers, grouped by the account they leave, each with Copy, Sent it and the rows it covers. Groceries is done, Eating out’s rows are open, and Sent the other 4 ticks the rest |
| [spending/trends.html](spending/trends.html) | Spending, the month’s trend: Household and Yours each with a status, a sentence and a running-total chart, a row and mini chart for each pot, and the Transactions group. A pot opens its panel with the chart. `?history=3`, `?history=1` and `?history=0` show three sorted months, one, or none; `?state=quiet`, `stale`, `shared` or `lone` changes the month. Under 768px a row of names shows Household, Yours (or each adult) and Transactions one at a time; the switch at the top is for review and is not part of the design |
| [spending/this-month.html](spending/this-month.html) | Spending, the record: December’s 41 transactions with 4 still to sort. Choosing a pot or searching narrows the list in place, and a row opens its pot choices under it; placing one changes no figures here |
| [plan/the-month.html](plan/the-month.html) | Plan, the month: January two days before payday, £1,541.76 to spare, with each person’s part, the 19 items by category and the links beside them. Items search, filter, fold and open; saving only closes the editor |
| [plan/the-month.html?month=over](plan/the-month.html?month=over), [?month=carried](plan/the-month.html?month=carried) and [?month=empty](plan/the-month.html?month=empty) | Plan over the pay, carried over from an earlier month, and with nothing in it |
| [plan/the-month.html?group=destination](plan/the-month.html?group=destination) and [?open=edit](plan/the-month.html?open=edit) | Items by destination, and Plan with a sheet open: `edit`, `add`, `yearly`, `other`, `quick`, `income`, `pay`, `filter`, `changes`, `remove` or `months` |
| [payday/your-moves.html](payday/your-moves.html) | Payday, your moves: Ada’s pay is in and one of five moves is sent; Ben is paid on 24 December, so the joint moves wait. Same household as Plan |
| [payday/your-moves.html?state=funded](payday/your-moves.html?state=funded) | Payday in its other states: `funded`, `waiting`, `changed`, `over`, `who` (a shared computer) and `empty` |
| [payday-flow/index.html](payday-flow/index.html) | Payday you confirm (proposal): an index of the pages below. Ada is paid on 23 December, Ben on 24 December |
| [payday-flow/home.html](payday-flow/home.html) | Home through the payday: `?state=` picks `before`, `date`, `expected`, `confirmed`, `waiting`, `ready`, `funded`, `ben` (Ben’s own Home) or `cover`. No moves show before pay is confirmed; a pay date in Coming up changes for one month; joint pot moves wait for both people; each adult’s section says what they owe the household; Find offers the usual cover first |
| [payday-flow/transfers.html](payday-flow/transfers.html) | The full-screen Do my transfers funnel, one move at a time: `?step=1`, `2`, `3`, `done`, `joint` or `funded` |

Serve this folder locally and check each page at 375 × 812, 1440 × 900 and 2000 wide:

```sh
python3 -m http.server 5180 --directory docs/design/examples
```

Then open `http://localhost:5180/home/quiet.html`.
