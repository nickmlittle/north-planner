# Spending: the month as a trend

**Status:** draft for approval · 21 December 2026 · branch `spending-redesign`

**Example:** [docs/design/examples/spending/trends.html](../../design/examples/spending/trends.html). `?history=3|1|0` shows it with three sorted months, one, or none. The review switch at the top is not part of the design.

## Why

The owner wants Spending to answer "how healthy is our month?", not to list bank rows. In their words, sorting, splitting and tagging money as due back "facilitate the true value of spending, which is up-to-date pot spends and trends". What annoyed them about today's page: "it's just a big long list of transactions. North isn't a transaction immutable stream of banking statements, it's a financial planning and health app."

Today's page leads with the list. The pots are squeezed to one side, and on the phone they're folded behind a link. "£X spent" has nothing to compare against, rows to sort are mixed into the list, and the page uses different whose-money words from Home.

## Where Spending sits

North's main pages each cover a span of time, from now to years ahead:

- **Home:** what needs attention now.
- **Spending:** where this month's spent money is going, against how you usually do.
- **Plan:** month by month.
- **Future:** years ahead, later.

Spending covers only spent money. Saving, and the full stack of where all the pay goes, belong to Plan.

## Goals

- **Lead with the month's health.** Each section (Household, Yours) shows:
  - a status;
  - one sentence;
  - a running-total line chart.
- **Show a trend for each pot,** as a figure, a sentence and a small chart.
- **Be honest with little history.** Today only November is fully sorted, so the page must be right with three, one or no sorted months.
- **Keep sorting, the full list, expected-back rows and payments on Spending,** one tap away and quiet.
- **Use Home's whose-money model, statuses and pot panel.**

## Non-goals

- Plan's stacked bars of where all the pay goes, the Future page, and any change to Plan.
- More cards or accounts, or backfilling older statements. The page must stay correct if they come later, but nothing is built for them.
- Changing Sort, Moves, Pay, the upload or the transaction panel.
- Suggestions to change the plan from evidence. That waits until three months are sorted (see Later).

## Anti-goals: things that would make this a failure even if it works

- **A prediction or status that isn't true.** One example is "On track" while money still to sort would take the section over plan. Page principle 4 says not to show a figure that isn't true.
- **The list creeping back as the focus,** or sorting leading the page.
- **Fixes that add clutter:** a banner, a key, an extra label or a new component where changing what's there would do.
- **Breaking links,** saved budgets or tick keys.

## Approaches considered

1. **Health first, with stacked monthly bars** (fixed costs grey, day-to-day spending in Oak). Rejected. To scale, fixed costs bury day-to-day spending: £1,640 against £550 makes a £50 change about 3px. The owner also found the rough layouts "too much information".
2. **Pots by month (a table) or chart and record.** Rejected. A table is mostly empty with one sorted month, and the record layout drifts back to the long list.
3. **A Monzo-style running total (chosen).** A solid line to the last recorded day, a dotted line to where it's heading, a quieter line for how you usually do, and the plan as a level. The same chart serves each section and each pot. The owner proposed it and approved the mock.

## The design

### The page (`?view=spending`, the trend)

The page reads top to bottom, and on desktop from 1180px Household and Yours sit side by side:

1. **Header,** as Home's.
   - The month is the title and opens the month menu: months with transactions, newest first.
   - Under it: "Sunday 20 December · spending recorded to 19 December". The line breaks only at "·".
   - On desktop, Upload sits beside ⋯. On the phone it moves into ⋯ (Add a transaction, Sorting rules, Card settings).
2. **One section per side,** as Home's sections: Household first, then Yours. On a shared device, each adult appears by name. A section with no tracked pots is left out.
   - **Section head:** the name and Home's status, with its icon: **On track**, **Needs attention** or **Not up to date**.
   - **The sentence** says what the status rests on (wording below).
   - **The chart** (described below).
   - **Pots:** one row for each tracked pot on that side, in the side's order. Each row has:
     - the name;
     - the figure "£166.80 of £300";
     - one line, "Heading for about £226", or "Heading for about £217, £67 over";
     - a small chart of its own (88×36, no labels).

     The row opens the pot panel.
   - **Fixed costs:** one quiet line for the side's bills, if any: "Fixed costs £1,470 of £1,640 paid · 2 to come", or "Fixed costs £59 paid" once all are paid. It covers the month's bills to the side's **bills-group** pots (`monthBills`/`potBillTotals`). "Paid" means what `monthSpending` already counts: assumed paid once the bill's day has come, or marked paid. Bills that go out from a tracked pot are already in that pot's line, so they're not counted again.
   - **Savings pots:** one more line for spending from a savings pot, only when there was some: "Spent from Holidays · £640".
3. **Transactions,** a quiet group that is one column wide on desktop.
   - **The sort task link,** when there are rows to sort. Its title is the card-loop task's own title ("Sort 4 Amex transactions"), which counts every row on the card. Its line is "£111.69 isn't in December's figures yet", where the amount is the money still to sort **dated in the month shown** (see below). When none of it is in that month, the line is the task's own meta. It opens Sort, as the current task does.
   - **All 41 December transactions** opens the record.
   - **Expecting back · N** and **Payments to Amex · N** open the record scrolled to those groups.

   This is the only place the sorting task appears on the page. The nav badge still counts the rows to sort.

### The chart

| Element | Drawn as | Shows |
|---|---|---|
| This month | Solid Oak line, 2.5px, ending in a dot | The running total of the side's tracked-pot spending, day by day, up to **the recorded day**: the last day with card spending, as Home's "spending recorded to" uses, not today. |
| Heading for | Dotted Oak line | A straight line from the dot to the month-end estimate. Drawn only when at least one month is sorted. |
| Comparison | Pebble line, 2px | The average running total of the sorted months by day of the month ("usually"), or the one sorted month (named, for example "November"). With none, the plan's even pace from 0 to the plan. |
| Plan | Lichen level, 1.5px | The side's planned total for its tracked pots. |

- **End labels** sit in a gutter sized to the longest label: "about £611" in Ink at 600, then "usually £540" or "November £512", then "plan £550", nudged apart so they never overlap. With no sorted months, the comparison label is dropped, because the even pace ends at the plan.
- **The only axis text** is the recorded day, in full, under the dot: "19 December".
- **There's no key and no y-axis.**
- **Chart text** is Small (13px) in Moss, with Ink for the estimate and the recorded day.
- **Hover** (pointer only) shows a crosshair and a tooltip for the day: "12 December · £236.25 spent · usually £157", or "heading for about £520" past the recorded day. The tooltip flips left when it would cover the end labels.
- **Accessibility:**
  - The section chart is `role="img"` with a label giving the figures.
  - The small pot charts are `aria-hidden`, because their row already says it.
  - The tooltip is `aria-hidden`.
- **Sizing:** the chart is drawn at its real width (measured), so text stays the same size at every width. The section chart is 190–260px tall; the panel chart is 180px.

### Numbers and words

**The estimate.** Spent so far, plus what the comparison adds from the recorded day to the month end. With no sorted month there is no estimate: the sentence and rows talk about an even pace instead.

**"Heavy" means**, with the constants already in `cardSpending.ts` (`PACE_AHEAD_MIN_PENCE`, `PACE_AHEAD_SHARE`):

- with an estimate: the estimate is over the plan by at least the larger of £10 and 10% of plan;
- without one: today's rule. The pot is at least that much faster than an even pace.

An estimate over the plan by less than that is **close to the plan**. It isn't heavy, and the words say so (below).

**Section status:**

- **Needs attention** when the section is heavy, or any of its pots is.
- Otherwise **Not up to date** when:
  - the upload is stale (Home's freshness rule), or
  - the money still to sort on this side's card is more than the room left: the plan less the estimate, or with no estimate, the plan less spent so far.
- Otherwise **On track**.

**What's still to sort counts against the side** of the account that pays the card, as Home's card tasks do. For the Amex, that is Household. The amount is the card's rows dated in the month shown that are still to sort or waiting, less anything held as expected back. It's the money `monthSpending` can't place yet. It is not the card-loop task's count, which covers every month.

**Pots without comparable history.** A pot takes its comparison only from sorted months in which it had a plan (`plannedByDestination` for that month). A pot with no such month uses the plan's even pace for its own comparison and estimate: spent so far plus its plan's even share of the days left. A section's comparison line and estimate are the **sums of its pots'**, so the rows always add up to the section. A section uses the estimate wording when any of its pots has sorted history. A pot with no history then says "Heading for about £X" like the others, because its estimate exists; only a section with no sorted month at all uses the even-pace wording.

**Sentences:**

- **Recorded figures are exact. Estimates are rounded and say "about".**
- **Section, with an estimate:** "£326.70 so far, heading for about £539 of the £550 plan." When close: "…heading for about £555, close to the £550 plan." When heavy: "£326.70 so far, heading for about £611: £61 over the £550 plan."
- **Section, without one:** "£326.70 so far, £10 slower than an even pace." Faster uses "faster than an even pace", as Home does.
- **Then, when it applies, one of each:**
  - **a pot over:** "Eating out could go over by about £67." Without an estimate: "Eating out is £26 faster than an even pace."
  - **to sort:** "The £111.69 still to sort could take Household over."
  - **with three sorted months:** "About £49 less than usual, from September to November." Within £10: "About what you usually spend, from September to November." The difference is taken between the rounded figures shown.
- **Pot row:** "Heading for about £226", "Heading for about £105, close to plan" or "Heading for about £217, £67 over". Without an estimate: "£17 slower than an even pace", "£26 faster than an even pace" or "On an even pace".
- **Pot lines are not coloured.** Only a section's status is: Fern or Ochre with its icon, as Home's.

### Fully sorted months

A month counts as history when all of these are true:

- it is before the month shown;
- spending is recorded across all of it: the earliest uploaded statement window starts on or before its 1st, and the recorded day is on or after its last day;
- no transaction dated in it is still to sort or waiting.

The comparison uses the three most recent such months within the six before the month shown. With one or two, it uses those: one is named ("November"); two are averaged and called "usually", with the sentence naming the months ("from October to November"). A manual entry alone never makes a month count.

### Which month, and before anything is recorded

Spending opens on the **calendar month**, the one being spent, even when Home has turned to next month after payday. A month that hasn't started isn't in the menu.

**Nothing recorded yet in the month** (for example the 2nd, with spending recorded to 30 November):

- The chart shows the comparison and the plan, with no solid line or dot.
- The sentence is "Nothing recorded for December yet · spending recorded to 30 November".
- The status is **Not up to date** if the upload is stale. Otherwise there is no status.

**A past month that isn't fully recorded** (November seen on 2 December, recorded to 28 November):

- The month is drawn as the current month is: the solid line to the recorded day, with its dot and the estimate.
- The status follows the same rules as the current month.

A month becomes "past" only once the recorded day reaches its last day.

### A past month

Choosing an earlier month that's fully recorded shows the same page for that month:

- The solid line runs to the month end, with no dot label and no dotted line.
- The comparison uses the sorted months before it.
- There is no status. The sentence says how it ended: "Ended at £512 of the £550 plan" or "Ended at £574: £24 over the £550 plan."
- Pot lines use the same words ("Ended £12 over").

### The pot panel

A pot opens **Home's pot panel** (`PotSheet`) over Spending, as a sheet: from the bottom on the phone, 440px on desktop. The panel gains the pot's **chart and sentence** under its figure, everywhere it opens, Home included.

It keeps:

- its figure;
- its sum, including the folded **Spent** list of rows;
- what's still to come.

Its link at the foot opens the record filtered to the pot (`?view=spending&pot=X`): "See in Spending" on Home, "All Groceries transactions" on Spending. On Spending the panel is the page's own state, like a row opened in place. It is not in the link. A row in the Spent list opens the record on that transaction, where it can be moved, split or marked as expected back.

### The record (`?view=spending&section=transactions`)

The current month list, unchanged in what it does. That covers:

- search and filters;
- the row that opens in place to move;
- the full panel for a refund, a split or a waiting row;
- the split editor;
- other months, Expecting back, Payments;
- undo;
- dropping a file to upload.

Changes:

- It's reached from the Transactions group and from a pot panel, and has Home's back link ("← Spending").
- The side panel of pots and the task go. The pots live on the trend page now, and a pot filter shows as a filter that's on.
- A pot in the link filters it, as today.

### Links (kept working)

| Link | Opens |
|---|---|
| `?view=spending` and `&month=` | The trend for that month |
| `?view=spending&pot=X` (and `&month=`) | The record for that month, filtered to X, as today |
| `?view=spending&section=transactions` (and `&transaction=ID`) | The record, on that row, marked, as today |
| `?view=spending&section=transactions&pot=X` | The record filtered to X (new; `pot` is no longer dropped there) |
| Legacy forms in `navigation.ts` | What they open today |

So a `pot` or a `transaction` in the link means the record, and the plain view means the trend. Every existing caller of `openPot` is unchanged: Sort's and SortSheet's "Groceries transactions", Moves' pot rows, GoThrough, Home's "See in Spending" and the legacy forms. The Transactions group's "All N transactions" opens the record with no pot. The record needs a way to say it's the record without a pot or a row. The builder chooses between `section=transactions` and keeping it in history state; the link table above must hold either way. Document titles stay as they are.

## One rule for pace, everywhere (owner's decision)

The owner chose one rule for the whole app. Whether a tracked pot is running heavy this month is decided once, by the rule above, wherever North says it:

- Home's pot lines;
- Home's section status and its reasons;
- Home's next-up card;
- the pot panel;
- Sort's "what placing this would do";
- the upload result;
- Spending.

Once a month is sorted, Home uses the estimate too. With none it keeps the even pace.

**Where it changes.** Every one of those reads `monthSpending`'s row status `'ahead'`, which today `cardSpending.ts` sets from the even pace for steady pots in the current month. That decision becomes the shared rule. `monthSpending` asks the trend for the pot's estimate when there is sorted history, so every consumer follows without its own rule. The builder must keep the modules free of an import cycle. A row also says which basis it was judged on, the estimate or the even pace, so the words can follow it:

- `aheadPence` is how far the estimate is over plan, or how far spending is past an even pace.
- `runsOut` is the day the straight dotted line reaches the plan, or today's average-based day.
- Wording that reads `'ahead'` says the right thing for the basis:
  - `aheadText`, `runsOutText`, `optionPaceText`, Home's `paceWords`, `paceLine`, the stale "Looked ahead of pace", `bringIn`'s line and `homeFocus`'s hot pot.
  - With the estimate: "heading £67 over", "Heading over · about £12 a week keeps it on plan".
  - With the even pace: today's words, unchanged.
- Home's weekly guidance ("about £40 a week keeps it on plan") stays. It's about what's left, not the basis.

**Home's section status still covers more than spending:** short bills pots, plan over pay, unchecked balances and tasks. Spending's status covers only spending. That difference is intended. Where both speak about spending, they agree.

**Tests.** Home, Sort, upload and `householdState` tests that set up an "ahead" pot keep passing with no sorted history, because the even-pace basis is unchanged. New tests cover the estimate basis on each surface.

## Constraints

- **Money stays in `src/domain`.**
  - A new `spendingTrend.ts` builds:
    - the sorted-month list;
    - each pot's and side's daily running total for a month;
    - the comparison line, the estimate, heaviness and the section status.
  - The daily totals must add up to `monthSpending`'s spent (plus taken) for the same pots on the recorded day. That includes assumed bills on their day, and leaves out anything held as expected back.
  - Amounts are in pence.
  - Pages only format.
- **The whose-money model is reused, not rebuilt:**
  - which pots are tracked, from `potGroup`/`potKind`;
  - sides, from `ownership`/`homeSections`;
  - freshness, from `householdState`.
- **Saved budgets, tick keys and links are preserved. Nothing new is stored.**
- **The shared UI is reused:**
  - `PageHeader` (with its month menu);
  - the status markup;
  - task links;
  - `Sheet`;
  - `PotSheet`;
  - the transaction rows.
- **Check:**
  - the isolated origin with synthetic data, at 1440×900, 2000 wide and 375×812;
  - `npm run check` before pushing.

## Left to the builder

- Component and file names beyond `spendingTrend.ts`, and how the chart is split.
- Exactly how the recorded day comes from `householdState`'s freshness for a past or current month.
- How a two-month comparison names its months, within the rule above.
- How the measured chart width is observed.

## Calls I made

These are my calls, not the owner's. They are open to correction.

1. **The record is a second view, not a fold on the trend page.** `pot=` and `transaction=` links keep opening it, so no caller changes. This keeps the trend page short.
2. **What's still to sort counts against the side that pays the card, Household for the Amex.**
3. **The pot panel keeps its own figure ("£31.70 left") rather than the row's "£118.30 of £150".** It's shared with Home, and its sum already says both.
4. **The chart is added to the pot panel on Home too,** because a design change applies everywhere.
5. **A past month has no status, only how it ended.** Spending opens on the calendar month, and a month is "past" only once it's fully recorded.
6. **The dotted line is always straight,** rather than following the comparison's shape. Two critiques found the shaped line implied knowing which days you'd spend.
7. **Pots without sorted history fall back to an even pace, and sections are the sums of their pots,** so a new pot can't make a section look better than it is.
8. **"Still to sort" on this page is that month's money still to sort.** The task link keeps the card-wide count.

## Later (not in this build)

- Tap or keyboard access to a day's figures on the phone. The hover is pointer only; the sentences carry the totals.
- After three sorted months, suggest changing a pot's plan when it's usually over or under (handoff E in the horizons map).
- Plan's month-by-month stacked bars, and the Future page.
- A card or account filter when there's more than one card.
- Saying more when a month goes well ("£49 less than usual" is the first step).
- A "Not up to date" state in the example's review switch.
