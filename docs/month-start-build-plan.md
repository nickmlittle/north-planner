# Starting the month: design and PR build plan

**From:** audit 8, a live walk-through on 30 Nov 2026 asking "are we in a good state to start this month?". The findings and decisions D1–D12 are agreed. The session log and findings are local working files. This plan uses the Ada/Ben fixtures and example figures only, because the repo is public.

**Already shipped from the audit:** #219, part-moving a split row in Set aside (F4).

## 1. What we're building

The month start is a **checklist of four outcomes**, not a route of stages. It's one card at the top of Home, **Start <Month>**:

| # | Line | Done when | Opens |
| --- | --- | --- | --- |
| 1 | **<Last month>'s Amex** | The review has nothing to sort, check or move, the Amex pot is checked, and it was brought in within 3 days. Waiting rows don't count: they show as "3 waiting on Ada (only Close needs them)". | Spending › Review, at its landing step |
| 2 | **<Month>'s plan** | **Looks right** was pressed for the month (`planChecks[month]`), and the plan hasn't changed since | Plan, at **What's changed** |
| 3 | **Payday** | Every step of the month is ticked: each person's and Either of you | Month › Payday |
| 4 | **Pots match Monzo** | Every pot with a balance has been checked since the last payday tick, and each one matches, was topped up, or has a reason | Check balances |

The card has these parts:
- **A ready line** at the top: "Not ready yet · 2 to do", or "Ready for December".
- **One small box per person, plus Either of you.** For example: "Ada · 9 transfers · 3 Amex questions"; "Ben ✓ · all 10 sent"; "Either of you · 3 of 9 pot moves".
- **Later** under the lines, not counted in ready: "Close November · from Thu 3 Dec · Groceries £18.20 over to cover" and "Settle Amex · £1,250.00 by Sat 19 Dec". Each comes with its date or what it's waiting for.

**Order is soft.** Nothing is locked except line 4, which waits for Payday. The card says "Amex first if you can."

**When it shows (D2):**
- **Starts:** whichever comes first of the 3 days before the month ends and the month's first payday.
- **Ends:** once all four lines are done, plus Close and Settle, or on the 7th of the month.
- **Once ready:** it shrinks to the ready line and Later.

**Words on screen:** the wireframes are a private Design canvas, linked from the audit 8 findings.

### What it replaces (D12)

- **Retired:** the route card's month-end stages (`RouteStage`, `MONTH_END_DAYS`, "5 stages. You're on the first."), and the payday card (`HomeInbox.payday`, `PaydayCardView`).
- **During the window,** the card stands in for these To do rows: Fund <Month>, the review's rows (as the route card does now), Close <Month> and Settle (in Later).
- **Outside the window,** Home is as it is today, and the mid-month Amex review route card stays.

## 2. Data model and rules

**Stored:** one new optional field. Everything else is worked out from the document, as in B3 (no stored progress).

- `BudgetDocument.planChecks?: Record<MonthKey, { at: string; itemsHash: string }>` holds when Looks right was pressed and a hash of the month's resolved items at that moment.
  - It's validated like the other optional maps.
  - An older document loads unchanged.
- When the month's items no longer hash the same, the line reads **Changed since you checked**. Snapshots carry no timestamp, so the hash is what tells (MP1).
- `PotCheck.reason?` (`'spent-outside' | 'transfer-not-made' | 'other'`, plus an optional note) sits on `CardTracker.pots[id].checkedBalance`. It's the "It's right: why?" answer.

**Worked out** (new `src/domain/monthStart.ts`):
- `monthStartWindow(document, today)` gives `{ month, from, until } | null`, where `month` is the month being started.
- `monthStart(document, today)` gives the lines, people, Later items and `ready`.
  - It reuses `reviewFlow`, `paydayPlans` with `personProgress`/`householdProgress`, `closeMonthPlan`, `statementSummary` and `potBalance`.
  - It never recomputes their rules.
- `planChanges(document, from, to)` (new `src/domain/planChanges.ts`) gives items added, removed and changed (amount, destination, funding), plus income changes and the before/after balance. Both months come from `resolveBudget`.
- `potsMatched(document, month, today)` gives each pot with a balance, its last check and whether that check was since the last payday tick of `month`, and its state: matches · short · extra · explained · unchecked.

**Rule changes:**
- **D8:** the review's Bring in step is done within 3 days of an import or an up-to-date tick (`BRING_IN_AFTER_DAYS`), not only today.
- **D4:** `closeMonthPlan` readiness drops `waiting === 0` from `canClose`.
  - `waiting` stays counted for the screens.
  - A row sorted after Close already shows Changed since closed.
  - card-tracker-rules W10 and the Close section are updated.
- **D5:** Expecting back is held until the refund is linked or the bill's Pay tick, not the close date.
  - At Pay, held lines join the Front, as waiting rows do. The refund linked later pays the source back, with `paidBackBy` reading refund links as well as moves.
  - This changes `heldOut`'s `open` (today ≤ close date becomes "no Pay tick yet") and `frontPlan`.
  - card-tracker-rules Expecting back and D11 are updated.

## 3. Worked example (Ada and Ben, example figures)

Mon 30 Nov. The November bill is £1,250.00, with £1,020.00 in the Amex pot, £180.00 to move and £50.00 waiting on Ada. December's plan has 3 changes. December's payday: Ada 0 of 9, Ben 0 of 8, Either of you 0 of 7.

- **Ready line:** "Not ready yet · 4 to do". People: "Ada · 9 transfers · 2 Amex questions", "Ben · 8 transfers", "Either of you · 7 pot moves, once you've both sent".
- **Line 1:** "All sorted · £180.00 to move into the Amex pot, then check it · 2 waiting on Ada (only Close needs them)" · Continue · Set aside.
- **Line 2:** "3 changes since November · Car insurance renews 12 Dec · £20.00 unassigned · not checked yet" · Check December.
- **Line 3:** "Ada 0 of 9 · Ben 0 of 8 · Either of you 0 of 7 · £7,700.00 in all · Ada's landed Fri 27 Nov · Ben's lands today" · Open payday.
- **Line 4:** "After payday · last checked Mon 16 Nov" (locked).
- **Later:**
  - "Close November · from Thu 3 Dec, once late spending is in · Groceries £18.20 over to cover"
  - "Settle Amex · £1,250.00 by Sat 19 Dec"

On Fri 4 Dec, with all four lines done: "Ready for December · Amex up to date · plan checked · all 24 payday steps ticked · every pot matches Monzo (Thu 3 Dec)". Later: "Close November · ready to close · 2 waiting on Ada will count once sorted" with **Close November**.

## 4. The PR series

Branches are `month-start/<n>-<slug>`. Each PR merges before the next starts. Review follows the waiting-series rule: Chrome (Claude in Chrome) for desktop, using the localonly review clock (`?today=`) and the seeded states. These are desktop-first (wireframe scope); phone content just has to work. Each PR updates the rules docs it touches.

### 4.1 Model (`month-start/1-model`)
- `monthStart.ts`, `planChanges.ts`, `potsMatched`, `planChecks` (with validation and the changed-since check) and `PotCheck.reason`.
- The D8 Bring in rule in `reviewFlow`.
- Tests:
  - the window edges: 3 days before the end, the first payday, the 7th, and all done;
  - each line's states;
  - per-person counts, including a netted transfer and "Already in";
  - Later dates (late postings, due date);
  - planChanges (added, removed, changed, income, funding);
  - potsMatched against payday ticks.
- No UI.

### 4.2 Home card (`month-start/2-home`)
- `HomeInbox.monthStart` and the `StartMonthCard` component (board 1, board 5, board 6).
- Retires the route card's stages and the payday card.
- During the window, `homeTodo` leaves out the rows the card stands in for, and `homeCount` counts the card as one.
- **D3:** with no payday on a salary, line 3 reads "Set when your pay lands" and opens Settings › Pay & income.
- Back links: Plan, Payday and Check balances, when opened from the card, show "← Start December · N of 4" (a history-state flag, like `northBringIn`).
- Spec Home section updated.

### 4.3 What's changed and Looks right (`month-start/3-plan-check`)
- Plan gets a **What's changed · N | All N items** switch, shown for a month whose snapshot differs from the month before (board 2).
- The page shows, in order:
  - the balance before → after;
  - New, Changed and Gone rows, each with Edit (the item editor) or Undo for Gone (restore from the previous month);
  - **Coming up in <Month>:** renewals in that month (Same price / New price, reusing the Renewal sheet), and bills due in its first 7 days as one row;
  - "Anything new or one-off?" with Add item;
  - the footer **Looks right · next: payday**, which stores `planChecks[month]` and goes on to Payday when opened from the card.
- The "December budget: changes" Coming up row links here.

### 4.4 Pots match Monzo (`month-start/4-pots`)
- Check balances gets a page-sized layout for the month start (board 4):
  - grouped by account;
  - "since payday" status;
  - each pot's North / Monzo / result.
- **Short or extra:**
  - Top it up / Move it out: the Amex pot keeps its gap moves; other pots get banking steps to and from the buffer, recorded as a check at the new figure.
  - **It's right: why?** stores `reason`; from then on the pot's figure follows the check.
- Payday's Done view gets "Next: check pots against Monzo".
- The review's step 6 is unchanged.

### 4.5 Close with rows waiting (`month-start/5-close-waiting`, D4)
- Close is enabled while rows wait. "Before you can close" becomes "Before you close". The waiting row becomes a note with Go through them (board 7).
- Home, Later and the Review Done panel say "only Close needs them" / "will count once sorted" instead of "can't close".
- Tests for re-close after a waiting row is sorted.
- **D4 extended to late rows** (sections plan C7, PR 12): Close is available from the 1st, with no wait for late postings and no "All <Month> transactions are in". A row that posts after the close is treated like a waiting row sorted after it: it counts once sorted, and the month shows "Changed since closed · +£18.20 in Groceries · Close again". Only rows to sort still hold Close up. The Close flow's Still waiting is one line for information ("1 waiting · £36.00 · counts in November once it's sorted"), without Go through them.

### 4.6 Returns held until the bill is paid (`month-start/6-held-returns`, D5)
- Changes to `heldOut`, `frontPlan` and `recordFront` (held lines on the Front), plus refund-link pay-back.
- **Statement page:** the third summary box is "Buffer covers 1 return on its way". The Pay caption names it. The Expecting back note explains the two outcomes (board 8).
- **Tests:**
  - the refund lands before Pay, so it cancels and the Front is smaller;
  - Pay comes first, so the Front includes the held lines and the refund pays the buffer back;
  - Not coming back after Pay, so the purchase moves to its pot and pays the buffer back.

## 5. Order and deadlines

- **PRs 1–2 first:** December's start is happening now, and PR 2 gives Home the card.
- **PR 5 before November is closed:** late postings clear Thu 3 Dec.
- **PR 6 before the November bill is paid:** due Sat 19 Dec. If PR 6 slips, pay after the refunds land, or mark them Not coming back.
- PRs 3 and 4 then complete the card. Until they land, lines 2 and 4 open today's Plan and Check balances.

## 6. Decisions made while planning (to confirm)

| # | Topic | Proposal |
| --- | --- | --- |
| MP1 | What "changed since you checked" compares | The month's resolved items (a hash stored with the check), so an edit to a later month doesn't reopen it |
| MP2 | Gone rows' Undo | Restores the item into the month from the previous month's snapshot. Removal itself is unchanged. |
| MP3 | Pots that count for line 4 | Every pot with a balance North works out (any check ever), plus the Amex pot. Pots never checked show "Not checked yet" but don't block until checked once. |
| MP4 | Top it up for non-Amex pots | Shows steps from the buffer, and records a check at the new figure. No new flow type. |
| MP5 | Card on phones | The same card, stacked. The person boxes become one line each. |
