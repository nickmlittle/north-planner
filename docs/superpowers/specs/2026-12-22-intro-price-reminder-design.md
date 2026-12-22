# A reminder before an intro price goes up

**Status:** approved · 22 December 2026 · branch `intro-price-home` · step 4 of 4 towards [Plan, kept up to date](../../design/design-system.md#plan-kept-up-to-date)

Drawings, agreed 22 December: [Home, price going up](../../design/examples/home/split.html?state=rise), [on a busy day](../../design/examples/home/split.html?state=risebusy) and [the item form](../../design/examples/plan/keeping-up.html?find=film). Figures and names are synthetic.

## Why

The owner signs up at an intro price and doesn't notice when it goes up. Example: Film club is £2.99 for 6 months, then £8.99 from June.

## Goals

- Before a rise they asked about, Home says what it goes to, when, and the date to cancel by.
- It's answered once, and isn't asked again.
- Adding a subscription takes no extra presses.

It fails if a rise they asked about passes in silence, if the cancel-by date is too late, or if anything is asked twice.

## Not in this step

First plan setup, the shared budget switch, other follow-ups, notifications outside North, any production change, and yearly items. Yearly bills keep their renewal reminder exactly as it is.

## Decided with the owner

1. **Only rises they ask about.** **Tell me before it goes up** is on the item form, shown when a later price is higher. It starts ticked for a new item and unticked for one already in the plan.
2. **Cancel by** is filled in and can be changed. It's the day before the payment, or the last day of the month before when North knows only the month. Moving the rise to another month works it out again.
3. **Two weeks before** the cancel-by date, with no setting.
4. **Keep it** leaves the plan alone. **I've cancelled it** stops the item from the month of the rise. Both have Undo. **Different price? Edit the item** opens its form. There's no snooze.
5. **Unanswered,** it stays until the price goes up, then says it went up for four weeks. **I've cancelled it** then stops the item from the next payment not yet taken.

## Approaches considered

| Where the tick and answer are saved | Trade-off |
| --- | --- |
| **An optional list of its own on the budget (chosen)** | Works as pinned pots do: both checks already allow it, so no migration. An older open copy of North keeps it. |
| Inside each item's dated price | It would sit beside the rise it's about, but today's code rebuilds an item from known fields, so an edit in an older copy would drop it. |
| With the renewal answers | The closest match in meaning, but answering a renewal in an older copy rewrites that record and would drop it. |

## What's saved

`priceReminders`, by item id. An entry means the item is ticked. Each holds:

- `cancelBy` (optional): a chosen date and the month of the rise it's for. Ignored once the rise is in another month. A new item that isn't a bill saves the date worked out from its first payment, because the plan keeps no day for it.
- `answered` (optional): the month of the latest rise answered, and when.

A badly formed entry is dropped when the budget is read, as a bad pin is; it never locks the budget. The saved format stays at version 4, and a budget with nothing ticked is saved exactly as before.

## Rules

- **A rise** is a monthly item's price going above the price of the month before. A stop, a start, a return after a stop and a change to yearly aren't rises.
- **Its date** is the bill's day in that month. With no bill, North knows only the month, and treats it as gone up from the 1st.
- **In view** from 14 days before the cancel-by date until 28 days after the rise. From the day of the rise the words are "went up".
- **Answered** covers that rise and any earlier one, so a later rise on the same item still asks.
- If two of one item's rises are in view, only the earlier unanswered one shows.
- **Whose it is** follows the pot or account the item is paid from, as a renewal does. Either adult can answer.
- **Order** on Home: with renewals, by the cancel-by date, then by the date of the rise once cancel-by has passed.

## Words

| | Title | Under it |
| --- | --- | --- |
| Day known | Film club goes up to £8.99 | on 14 June · cancel by 13 June |
| Month only | Film club goes up to £8.99 | in June · cancel by 31 May |
| Cancel-by passed, not yet up | Film club goes up to £8.99 | on 14 June · cancel-by was 15 May |
| Gone up | Film club went up to £8.99 | on 14 June |

## On the screens

- **Home's card and to-do** use the renewal's layout: **Decide** or the row opens the sheet, and **Keep it** answers in place.
- **The sheet** is the renewal sheet's shape. Its last line on a rise that's gone up says cancelling stops it from July.
- **Undo** works as a renewal's does, and does nothing if the item or answer has changed since.
- **The form's** two controls show only while there's a rise, for a monthly item. Unticking removes the entry on save. Cancel leaves everything alone.
- **A shared budget:** the tick saves with the item in one save, and a clash keeps the form open as today. The list of unsaved changes names the reminder in words.

## Checking it

- Domain tests first: each rule and row above, month ends, a leap February, two rises, a moved rise, both answers before and after the rise, and Undo.
- Saved format: old budgets unchanged byte for byte; the app and database agree on good and bad entries.
- A yearly bill with a price rise gives one renewal and no second reminder.
- Browser checks with Ada and Ben at 375×812, 1440×900 and 2000 wide, beside the drawings.
- `npm run check` before pushing. Screens to the owner before the pull request, and a yes before merging.

## Also updated

`design-system.md` (**Plan**, **Keep reviews calm**), the examples' README, and the README's Home and Plan paragraphs.

## Left to the builder

File and component names, how much the two sheets share, and commit order: domain, form, Home, then documents.
