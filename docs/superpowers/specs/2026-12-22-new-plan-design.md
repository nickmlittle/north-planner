# The new Plan: one current plan, quick to keep up to date

**Status:** approved · 22 December 2026 · branch `new-plan` · step 3 of 4 towards [Plan, kept up to date](../../design/design-system.md#plan-kept-up-to-date)

Drawing: [keeping-up.html](../../design/examples/plan/keeping-up.html) (add `?phone` for the phone). Figures and names here are synthetic.

## Why

The owner doesn't add subscriptions when they sign up, because it's a pain. They'd do it on the phone if it took about ten seconds. Finding an item in a long list, and working out which month you're in, are the other sources of friction. A new subscription also needs covering, because the pot it comes from was filled before it existed.

## Goals

- Plan is the plan as it is now. Dates belong to changes, not to the page.
- Adding a subscription on the phone takes a name, a price and one press, when the suggestion is right.
- A price can be changed under its row, now or from a later month.
- A new item paid this month ends with its pot covered, or with a clear choice not to.

## Not in this step

- The reminder before an introductory price goes up (step 4). The drawing's **Tell me before it goes up** isn't built.
- Setting up a first plan. **Start your plan** stays as it is.
- The shared budget switch, any database change and any production change.
- Whether "to spare" should allow for overspending, and an "Add to plan" button on Home. Both are still open.

It fails if someone changes the wrong month without knowing, if an old link lands somewhere that doesn't answer it, or if North asks twice for the same money.

## Constraints

- Saved budgets, tick keys and deep links keep working. The saved format stays at version 4, with nothing new in it.
- Money calculations stay in `src/domain`.
- Plan keeps using `PageLayout` and `PageFind`. Nothing pinned moves or changes size.
- Match the drawing. Nothing is added to a screen that isn't drawn or listed under **Differences from the drawing**.

## Decided with the owner

1. **A link to a later month opens Plan with Coming up at that month.** Price edits opened there start from it. Coming up lists pay changes too, and Income gets a **From** month.
2. **A short pot with no usual cover asks with one select and nothing chosen.** North doesn't guess which money can be spared.
3. **These go:** Filter, "3 changes since November", "Anything new or one-off?", **Add and start another**, and changing a pot or split from a later month. So do each person's amounts by destination, which Payday shows.
4. **Build it in place, in one pull request.**

## Approaches considered

| | Trade-off |
| --- | --- |
| **Rework the live Plan in place, one pull request (chosen)** | Links, search, focus and shared saving stay on code whose tests already guard them. It is one large pull request. |
| The same work in two pull requests | Easier to check, and quick adding arrives sooner. Until the second lands, a new item can leave its pot short with no cover step. |
| A new page beside the old one, swapped at the end | The cleanest code, but links, focus and shared saving would have to be rebuilt and proved again. |

## The page

| | Title row | Scrolls away | Sections | Find box |
| --- | --- | --- | --- | --- |
| Phone | Plan, ✓ £1,808.77 to spare | Date | Items, Coming up, Pay | Items |
| Desktop | Date, **Add item** | | Household plan, items, Coming up at the side | Above the items |

- The answer is what the plan leaves of this calendar month's pay, as `planFit` works it out today.
- The items list has **Now** and **Next change**. On the phone the next change goes under the name. An item that starts later says **Not yet**.
- Groups start folded. A search shows matches without their groups. Desktop can group by category or destination; the phone uses category.
- Pay is each person's part, with **Change** for income.
- **Payday for January** follows Coming up. It opens the month whose moves are next.

### Find or add

- The box is always there once there's a plan, however few items it has.
- Search matches name, category, pot and account.
- Return opens the first match's price. With no match, it opens Add with the name filled in.
- **Add "Now TV"** follows the matches unless an item has exactly that name.
- After adding, the search clears and Items shows the new item, in its open group, with focus on it. This holds wherever Add was opened, which settles the leftover from #330. The phone has no other way to add.

### Changing a price under its row

- Choosing the price opens one line under the row, from **Now**. Choosing the next change opens it on that change. Choosing an empty Next change starts one from next month.
- The line has the new amount, **From** (now and the next 23 months), **Save**, **Cancel**, and **It stops instead**. A change that exists also has **Remove this change**.
- It says what that month has to spare before and after, and how long the price runs.
- A yearly item, or one with fixed amounts for each person, opens the full form instead, because one number isn't enough.
- Moving a change to another month moves it. It doesn't leave a copy behind.

### Coming up

- Every later month with a change, with what it leaves. A month that doesn't fit says so there, and on the phone's tab.
- Changes listed: a price, a start, a stop, pay, and any pot, split or name change already saved. A change that alters no figure says what changes, such as "Moves to Bills".
- An item opens its form. A pay change opens Income on that month.
- **Look back**, on a wide screen, opens one of the last six months, read only, with **Back to now**.

## Links

| Link | Opens |
| --- | --- |
| Plan with no month, or this month | Plan now |
| A later month | Coming up at that month, which is listed even if nothing changes in it |
| An earlier month | That month, read only, with **Back to now**, at any width |
| A pot or account | Items filtered to it, with the chip that clears it |
| An item | Its form. From a later month, with a price change from that month started |
| Income | Income. From a later month, with **From** set to it |
| Show Ada's items | Items filtered to hers, with a chip that clears it |

Search and the filter chip still survive a trip to Spending or Sort.

## Adding and editing

One form does both, in the drawing's order: name, price, every month or year, first payment, later prices or a stop, then where it goes.

### The suggestion

A suggestion copies one existing item: its pot, category, split and how it's paid. The first rule that finds one wins:

1. An item whose name shares a word of four letters or more: "Like Film club".
2. For a name that reads like a subscription (a short fixed list such as TV, Plus, Music, Prime and Cloud), the most typical item in the category or pot whose name contains "subscription".
3. The most typical item in the pot most items go to: "Where most of your items go".

It updates as the name is typed, until **Change** is pressed. **Change** shows everything the editor can do today: the pot or a new one, the category or a new one, all five splits, and the bill details. An item with fixed amounts isn't copied, because its amounts belong to its own price; the suggestion then uses the income ratio.

### First payment

- The date sets the month the item starts. The earliest is the first of this month.
- If the copied item is a recurring bill, the new one is too, on that day. The 29th to 31st become the last day of the month, which is how North holds them.
- If it isn't a bill, only the month is kept, as for any item today.

### Editing

- Changes to the name, pot, category, split and bill start now. A later change to that same detail still happens.
- For an item that hasn't started, they start when it does.
- **Duplicate** and **Remove item** stay. Removing says what later changes go with it, as today.
- The foot says whether it fits, before and after, for the month the item starts.
- On a shared budget, an edit is checked against what the form opened with, as today.

## Covering it

**When it appears.** All of these are true:

- a new item was just added, and its first payment is this month;
- it goes to a pot. North has no Find for an account;
- this month's payday moves are behind us, as Payday already judges it. Before that, Payday asks for the extra, so a cover step would ask for the same money twice;
- the pot can't cover it, or North doesn't know what the pot holds.

**How much.** The first payment, less what the pot has free before it, never more than the payment. A yearly item needs its full price. A shortfall that was already there stays with Home. A payment dated before the pot's last check needs nothing, because that balance already allows for it.

**What it says.**

- Known: "Now TV is in your plan. Subscriptions needs £7.99 more this month."
- Not known: "Now TV is in your plan. Subscriptions may be short this month." It offers the whole payment.
- With a usual cover: that pot, what it holds and "your usual cover", with **Change** opening the select.
- With none: the select, "Take it from", with nothing chosen and **I've moved £7.99** off until something is.
- A source North knows holds too little: the current picker, where the amount can be lowered and the rest found elsewhere.

**I've moved £7.99** saves a move between the two pots, as Find does today, with Undo in the toast. **Not now** leaves the item in the plan. When North counts the pot as short, Home asks. For a payment on a tracked card, that is once the charge is sorted.

**Home's Find** takes the same form for a short pot: one suggestion with **Change**, or the select. It keeps **Copy £270** and **Change the usual cover**, which it needs and the drawing doesn't show. Check pots and Pay keep the current picker.

## In the domain

| New | Does |
| --- | --- |
| Price changes | Set, move, stop or remove one item's price from a month, on top of `editMonth` |
| Plan ahead | An item's price now and its next change, and the months in Coming up with what each leaves |
| Suggestion | The item to copy for a name, and why |
| Cover need | Whether a new item needs covering, how much, and whether that's known |

Each is pure and tested first. Screens only word what these return.

## Differences from the drawing

- No **Tell me before it goes up**.
- **Change** holds new pots, all five splits and bill details.
- Coming up lists pay changes. Income has **From**.
- The cover step has the no-usual-cover, not-known and too-little forms.
- Find on Home keeps Copy and **Change the usual cover**.
- A category's heading keeps its ⋯, because Plan is the only place to rename one.

The drawings are updated to show each of these.

## Drawings and rules to update

- `plan/keeping-up.*`: the differences above.
- `plan/the-month.html`: retired. Links to it move to `keeping-up.html`.
- `payday-flow/home.js` and `index.html`, and `home/split.js`: Find's new form.
- `design-system.md`: **Plan, kept up to date** becomes current behaviour and replaces **Plan**; **Phone page layout**, **Pot panel**, **Month picker** and **Page header** follow.
- The README's Plan paragraph, and the examples' README.

## Checking it

- Domain tests for every rule here, using the dated-items fixture, including a price changed before, on and after an existing change.
- Tests for each link in the table, and for a shared budget changed while a form or line is open.
- A saved budget opened and left alone stays byte for byte the same.
- Browser checks with Ada and Ben at 375×812, 1440×900 and 2000 wide, each beside its drawing. On the phone, the pinned rows are measured while scrolling and searching.
- Timing the main path on the phone: Now TV at £7.99, from opening Plan to saved.
- `npm run check` before pushing. Screens to the owner before the pull request, and a yes before merging.

## Left to the builder

File and component names, how the old table is split up, and the order of commits within: domain, page, add form, cover step and Find, then drawings and rules.
