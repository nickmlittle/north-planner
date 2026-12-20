# Home: household and yours, full width, pinned pots

**Look:** [split.html](../../design/examples/home/split.html), every state. Where this text and the example differ, this text wins: the example uses made-up figures and controls.

## Intent

Home's single headline, card and lists mix shared and personal money, so a short pot doesn't say whose it is. On a wide screen the content stops at 1,000px. A household should see at a glance what is shared, what is theirs, and the one thing to do next, and choose which pots sit on Home.

Not goals: new sources of transactions, a second card (upload reads Amex; sorting assumes one card), tracking all accounts, pensions or ISAs. Grouping by account owner leaves room for those.

## Whose it is

- An account with one adult as owner is theirs. Two owners, or none, is **Household**. A pot follows its account.
- A card belongs to whoever owns its pay-from account. So a joint Amex is Household, whoever holds the plastic, and its upload, sort, refund and bill tasks are too.
- A task for you by name (your sends, your questions, checking your pots) is **Yours**. The other person's are Household.
- A renewal follows the account its bill is paid from. Make-fit, pay dates, account review and "Talk through" are Household.
- On your Home the other person's own pots don't show. On a shared computer there is a section per adult, named, and none called Yours.
- A section with nothing in it isn't shown (a one-adult household has no Household unless it has a joint or unowned account).

## The page

**Header:** the month and date, and "Spending recorded to 7 December". The single headline and the line under it go.

**Next-up card:** what leads today, unchanged in order (`homeFocus`). It names its side ("Household · …"). A short bills pot reads "Bills is £45 short" with **Find £45**. It is today's stop on **Coming up**.

**Coming up:** unpaid bills and card bills from today to the next payday, soonest first, each with its name, amount, date and side, then Payday. A bill its pot can't pay says **Short**. With no pay dates: the rest of this month, no Payday row. Six rows, then **Show N more**.

**Sections:** title, status, pots, a note, then tasks.

| Status | When (first that applies) |
|---|---|
| Needs attention | a short bills pot; a pot over or ahead; a task overdue or due within 3 days; Household only: the plan is over your pay |
| Not up to date | it has spending pots and card spending is missing |
| Needs a balance | a bills pot has never been checked |
| On track | otherwise, if it has pots |

Both sections use amber when both need attention. Pressing a status says why, in sentences, over the page; Escape or a press elsewhere closes it.

A section's pots share one card. A tracked pot's line reads "of £300 · about £9 a day" (what's left over the days left in the month) or "of £300 · £51 faster than an even pace". With spending missing it says neither.

Home's way into the plan ("Make December fit", "Open plan") sits under Household unless the card is already that.

**To-dos:** under their section from 768px. On phones one **To do** list under the card, each row labelled with its side, three then **Show N more**.

## Pinned pots

- One list for the household, saved with the budget (`pins`: pot ids). No database migration: the shared save check doesn't look at new top-level fields, and older app versions keep them.
- A section with any of its pots pinned shows those, plus any needing attention or never checked. The rest sit behind **All household pots · N more** (or **your pots**, **Ada's pots**). Open, the control reads **Show pinned only**.
- A section with nothing pinned shows all its pots, as now.
- Pin and unpin from the opened pot. It says who will see it: "Pins on household pots show for both of you." or "Only your Home shows this pin." Unpinning the only pin says all N pots will show. Each has Undo.
- A pin whose pot has gone is ignored.

## Finding money

The existing picker (`TopUpPicker`), with its moves, Sent it and Undo, gains:

- sources on the same side as the short pot come first;
- a source on another side says so: "household money", "your money", "Ben's money";
- where North knows the balance, "£180 now, £135 after". Only "£180 now" when the after figure would be below zero, or when Check pots tops up a pot other than the Amex pot, which records nothing against the source.

When every source is in a step and money is still to find, **Start again** asks only for what hasn't been sent; moves already sent stay part of the top-up.

When the card's Find is finished, the card says "Bills is covered", where the money came from, and **Undo**, until you leave Home. A short pot or payday moves take the card instead, and Undo is in a toast.

## Layout

- From 1,380px: Coming up, Household, Yours in three columns, up to 1,504px, centred.
- 1,100 to 1,379px: Coming up beside Household above Yours.
- Below 1,100px: one column: card, Household, Yours, Coming up. On phones, To do follows the card.
- On a shared computer the third column holds both adults.
- Column headings line up, and nothing scrolls sideways at 375, 1,200, 1,440 or 2,000px.

## Approaches

- **Household and Yours sections with one next-up card** (chosen): both are always in view and one thing leads.
- A Household/Yours switch: less on screen, but it can hide a short pot.
- Two complete Homes side by side: two cards compete for attention.

## Delivery

Two changes: the split, width and Coming up first; then pins, finding money and the done card. Pins need a check with two accounts.
