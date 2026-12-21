# Payday you confirm

**Status:** draft for approval · 21 December 2026 · branch `live-app-data-review`

**Examples:** [docs/design/examples/payday-flow/index.html](../../design/examples/payday-flow/index.html) lists every state. [home.html](../../design/examples/payday-flow/home.html) takes `?state=before|date|expected|confirmed|waiting|ready|funded|shared|cover`; [transfers.html](../../design/examples/payday-flow/transfers.html) takes `?step=1|2|3|done|joint|funded`. The review switch at the top of Home is not part of the design. Ada is paid on 23 December and Ben on 24 December. Figures are synthetic.

## Why

A review of the live app three days before payday found three things, in the owner's words or close to them:

- **Moves showed before anyone was paid.** Home listed every person's payday moves from 3 days before the first pay, with nothing saying they were waiting for money. They read as things to do now.
- **The calendar decides, not the people.** North stores a day of the month for each pay, so it cannot say "this December I'm paid on the 23rd and Ben on the 24th". The owner wants to open the app on payday, confirm they've been paid, and be led through their transfers.
- **"Do I owe the household anything?" has no answer on Home.** Ben asked it of the owner out loud. He doesn't track his personal spending in North and only needs to know whether the household is expecting money from him. Home showed "Needs attention" for two unchecked balances and a payday task, and nothing about owing.

## Where it sits

Home is *now*. Everything here is about what needs doing today and who it belongs to, so it all lands on Home plus one full-screen flow. Plan keeps the pay rows and the payday steps it has. The design system's payday card, pay row and payday steps already describe most of this; today's code has the steps and the waiting joint moves but not the confirmation.

## Goals

- **Nothing about moves before a person confirms their pay.** Home says when each person is expected to be paid and nothing else about payday.
- **Home follows the signed-in account.** No shared devices: your Home is the household and you.
- **Each person confirms their own pay, makes their own moves, and the joint pot moves unlock once both have confirmed and made theirs.**
- **A pay date can change for one month** from Coming up, without touching the usual day.
- **A full-screen funnel, Do my transfers,** that takes a person through their moves one at a time, opened from Home and always leaving by Close.
- **Each adult's section answers "do I owe the household anything?"** in one line, including when the answer is nothing.
- **A short pot can be covered in one tap** from its usual cover.
- **A job that clears a problem down feels finished:** the tick draws, holds, and the card folds away.

## Non-goals and anti-goals

- No question about pay before its expected date. The owner finds being asked early annoying: "we've set our dates so that we're never really going to get paid before that date."
- No automatic detection of pay from bank data. People confirm it.
- No splitting a shared shortfall between adults. The owner's answer: each short pot has its own usual cover (Subscriptions from Bills, Groceries from joint Spending, a personal pot from that person's Spending).
- No new spending or Plan pages, no change to Sort, Moves, Pay or Check pots beyond reading from them.
- Not a modal for the funnel, not a wizard that traps: Close always returns to Home with progress kept.

## Approaches

**The payday moment** (picked: C).
- **A. A card on Home.** The design already drawn in `home/payday-*.html`. The least to build, but not the dedicated flow the owner asked for.
- **B. Only a full-screen funnel.** Home would show nothing about payday except a link into it. It traps people on days they don't want the full flow.
- **C. The card on Home opens the funnel.** One logic underneath, two ways in. Picked: Home stays honest, and the funnel is the lovely part.

**Who the joint moves wait for** (picked: each person acts as their own pay lands). One household flow that waits for both gives the first person nothing to do on their day; one flow either could confirm for both breaks if a pay doesn't land.

**Pay dates** (picked: a one-off date per month, edited in Coming up). Telling North only when money lands would leave Coming up showing the wrong date for the month; a setting in Plan would hide a change you make in the week it matters.

**Shortfalls** (picked: a usual cover for each pot, offered first in Find, and always one tap). Splitting by default would invent a rule the household doesn't use, and covering without a tap would change what someone owes behind their back; the owner chose the tap.

## Order

Three projects, each its own worktree and PR from main, one at a time, because each builds on the last and all touch Home.

1. **Payday you confirm,** which starts with Home following the signed-in account.
2. **Do my transfers.**
3. **What you owe, and usual covers.**

## 1 · Payday you confirm

**Behaviour**
- **Before a person's expected date,** their moves and the joint pot moves aren't tasks, rows or badge counts. This removes the 3-day lead (`PAYDAY_LEAD_DAYS`, `householdState.ts`) for the `send` and `joint-moves` tasks. Coming up lists each person's expected pay with its date.
- **On the expected date,** the dark card asks "Is your pay in?" with **Yes, it's in** and **Not yet** (fixed pay). For varying pay it keeps the existing amount form and its warnings from [payday-expected](../../design/examples/home/payday-expected.html). It stays until the person confirms, so a late pay isn't forgotten. Nothing asks earlier.
- **Confirming** makes that person's moves appear (their `send` steps) and changes the card to "Your pay is in" with **Do my transfers** (project 2; until then the card lists the moves as today). **Not yet** returns Home to its usual order.
- **Someone else's pay** shows as their name and date in Moss, with no controls. Their date changes on their own Home.
- **The joint pot moves** show as a waiting row, "Waiting for Ben's pay", until both have confirmed. Then they appear as a task for either person, and the existing `waitsFor` rule already holds a joint step until the steps it needs are ticked.
- **The month is funded** when every step is ticked. "January is funded" stays as a receipt, as today.

**Pay date for one month.** In Coming up your own pay date is a quiet button with a pencil. It opens a sheet, "When is your pay this month?", with a date field and "Only for December. January goes back to the 28th." Saving changes when the card appears and where the date shows.

**Data.**
- A person's confirmation is recorded per month and person, with the amount for varying pay, optional like `ticks` so older documents stay valid with no version bump.
- A one-off date per person per month is likewise optional and must not carry forward the way income `changes` do: it applies to that month only.
- Both must pass the document validators and the sync that Settings and the household use.

**Tests.** Domain tests for what each day shows (before, on, after, late, early by override); the joint unlock with both confirmed, one confirmed and neither; the override not leaking to the next month. A Home test for each state in the examples.

## 2 · Do my transfers

**Behaviour**
- Full screen with no navigation: a **Close** at the top left, a count and progress segments, then one move per screen: the amount, where it goes, where it comes from and what it's for, **Copy**, and **Sent it**, with **Back** and **Skip for now**.
- Opened by **Do my transfers** on the Home card. Close returns to Home with ticks kept; skipped moves stay on Home.
- After the last move: "Your moves are done" with each move's state and "Joint pot moves: waiting for Ben's pay" if he hasn't confirmed.
- When both have confirmed, the joint pot moves open the same funnel as a list of moves, each with **Sent it**, **Undo**, and **Sent the other N**. A move made by the other person says "Made by Ben" and keeps its Undo.
- Ending: "January is funded".
- The tick uses the same step keys and amounts as today's Payday steps, so saved ticks, the Plan page's Payday card and deep links still agree.

**Phone and desktop.** One column, 640px wide on desktop. Actions stack on the phone and sit in a row on desktop.

**Tests.** The funnel advances only on Sent it; Back and Skip don't tick; reloading mid-way resumes where the ticks say; two people ticking the same joint move.

## 3 · What you owe, and usual covers

**What you owe.** Under each personal section's title, one line:
- Nothing owed: "Nothing needed from Ben for December's spending" with a check.
- Something owed: "£212.40 to send to Joint for your Amex spending" with a chevron to Moves.

It adds up what is still to move from that person's own pots (the Amex rows taken from them) and their unsent moves into the household. It reads from the same figures as the Moves page; it never recomputes them. Showing "nothing needed" is the point: it is always there, so nobody has to ask.

**Usual cover.** Each pot can have a usual source for covering a shortfall (the card tracker already has one default for overspend covers). Find, from a short pot, lists that source first, labelled "Usual cover for Subscriptions" and already chosen, so covering is **I've moved £37.55**. **Change the usual cover** and the other sources stay below. Choosing it records a move from that source, which then belongs to whoever's pot it leaves.

**Cleared down.** When Find covers the shortfall and nothing is left to do, the dark card shows its tick, holds for about two seconds, then folds up and fades, leaving the calm line "Nothing needs you today" with what was done. Reduced motion skips the fold. It only applies where nothing is left: "Your moves are done" and "January is funded" stay until they've served their purpose.

## Calls made after review

These were open when a builder first read the design. Each is a call, not something the owner decided, so change any of them.

- **Fixed pay only in project 1.** The amount form in the older examples (for pay that varies) is not built here. **Yes, it's in** records that the pay arrived, and the payday steps keep the planned figures, so no step amount or tick key changes. A different amount is a later piece (see Later). The Home card still offers **It's a different amount** as a way to say so, and that records the figure without changing the plan.
- **People are their accounts, so there is no shared device.** Each adult signs in as themselves and Home shows the household and the signed-in adult's own side, never two adults. The signed-in account's linked adult decides whose view it is, replacing the per-device "whose transfers" choice (`transferPerson.ts`, which defaults to "both" and is why the live Home showed everyone's sections). It also decides whose card, moves and pay date appear, and attributes the tick or confirmation. The membership design already says device preferences carry no authority. Local-only mode, with no accounts, keeps the device choice as its fallback. The "shared computer" examples are retired.
- **A send ticked on the Payday page counts as confirming that person's pay,** so the card stops asking and the joint moves can unlock. The Payday page itself stays as it is and is not gated. **Do my transfers** is its own route, `?flow=transfers`; Home's task links point to it, and `?flow=payday` keeps working.
- **Months already in progress.** With no confirmation stored, a month whose expected pay date has passed counts as confirmed if any of that person's steps are ticked. Otherwise the card asks once, which is right for a pay that hasn't been confirmed.
- **What you owe adds up** only what is still to move from that person's own pots into the household (the Amex rows taken from them, and any covers they've recorded), as the Moves page counts it. Payday sends are left out, because the dark card already carries them. It covers everything outstanding, not only one month, so the text reads "for your Amex spending". When some Amex rows are still unsorted, "nothing needed" would be a guess, so the line reads "Nothing needed so far" with "4 Amex rows are still to be sorted" under it.
- **Not yet** hides the card until the next day. It is saved with the document so both devices agree, and the card returns the next morning until pay is confirmed.

## Constraints

- Money maths stays in the domain layer, and the funnel and Home read it. Preserve saved budgets, tick keys and deep links.
- Reuse the shared components, vocabulary and CSS tokens, and the One Joinery Rule: the dark card is Home's one next-thing card, and the funnel uses none.
- Dates are written in full ("23 December"). Targets are at least 44px.
- Check each page at 375×812, 1440×900 and 2000 wide.
- The README and the design system change only as each project lands, to describe what the app then does.

## Left to the builder

- The exact stored shape of a confirmation and a one-off date, and their validators.
- Whether the Home card and the funnel share a view-model.
- Where the usual cover lives in Settings.
- The wording of states the examples don't draw (an override on the day itself, a person with no pay date, a late pay on a bank holiday).

## Later

- Reading pay from the bank instead of asking.
- A cover rule that depends on the size of the shortfall.
- Pay that varies: the amount form and its warnings from [payday-expected](../../design/examples/home/payday-expected.html), and what a confirmed amount does to the month's income and steps.
