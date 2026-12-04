# Transfer calculation and money-movement rules

**Status:** Agreed with Nick on 7 November 2026; implementation of [roadmap item 1.2](https://github.com/nickmlittle/north-planner/blob/0f2d2b6/docs/plan-transfers-ux-implementation-plan.md#12-define-how-transfer-instructions-are-calculated).

## Meaning of the amounts

| Term | Meaning |
| --- | --- |
| Budget allocation | What an item is planned to cost each month, with its destination and funding rule. |
| Contribution | The portion of that allocation a household member is responsible for funding. Funding is independent of account ownership. |
| Account funding requirement | One person's contributions to an account, including its pots. It states how much funding is needed there, not necessarily a bank transfer from somewhere else. |
| Pot movement | A subsequent movement from a parent account into one of its pots. It is already included in account funding, not a second contribution. |
| Breakdown | The budget items and original contributors that explain an amount. |

The UI uses four words for these: **Available**, **Planned**, **Funding** (contributions and account funding requirements) and **Move** (pot movements). See the [glossary](product-design-spec.md#glossary).

Periods and inheritance follow the [recurring monthly budget contract](recurring-monthly-budget-rules.md). Instructions are derived from the selected month's resolved items, income and shared destinations. They are not stored payments or frozen historical records; ticks (below) record what people say they did, without changing them.

## Contribution calculations

Amounts remain integer GBP pence. Each item's stored monthly amount is allocated independently:

- **Income ratio:** use positive employment income for each adult. Additional income increases budget availability but does not alter these proportions. With no positive employment income, a positive proportional item remains unresolved.
- **Equal:** use equal weights across household adults.
- **Custom:** use the item's non-negative relative weights. Positive amounts without a usable positive weight are unallocated.
- **Fixed:** preserve the saved penny amounts for each contributor; valid fixed contributions sum to the item's monthly amount.
- **One person:** assign the amount to the specified member. A missing member selection leaves it unallocated; unknown references invalidate the document.

For weighted rules, calculate each exact share, floor to whole pennies, then distribute remaining pennies in descending order of fractional remainder. Household order breaks ties. Do this once per item; derive account, pot, person and household totals by summation, not by reallocating those totals.

An annual entry retains the existing `Math.round(entryAmountPence / 12)` monthly conversion. For example, £100.01 annually becomes £8.33 per month. This is a monthly planning amount, not a schedule that promises to collect exactly the annual entry over twelve months. No new annual balancing adjustment is introduced.

Zero allocations create no actionable steps. Existing income-policy fields remain compatible; this item does not add surplus routing, savings withdrawals, balance-based netting, credit-card settlement or other money movements inferred from allocation purpose.

## Routing and responsibility

1. **Fund accounts:** group contributions by person and destination account, including both direct allocations and its pot allocations. The source is where that person's pay lands, when it's set (see *Source account*); otherwise it is unknown (`null`) and nothing is assumed about where salaries arrive.
2. **Distribute pots:** after funding, derive movements from the parent account to each pot. For a joint account, each contributor handles their own shares, including a contributor who is not one of the joint owners. For a sole-owned account, its owner moves the combined pot allocation, retaining every original contributor in the breakdown. An account without an owner has unresolved pot responsibility. From December 2026, payday shows a joint account's moves once for the household instead (see *Household payday*); the instructions themselves don't change.

### Source account ("Pay lands in")

Agreed 13 November 2026 (audit 3, decision D9).

- **Where pay lands.** An employment income can name the account it lands in (`landsInAccountId`), shared by every month like its payday. A person's **source** for a month is the landing account of their employment income with the largest amount that month; ties go to the first. With none set, or when that account no longer exists, the source is `null` and the steps read as before.
- **Already there.** A funding requirement into the person's own source account is money already in place: it is marked `alreadyThere`, shown ("Already in Starling Ada"), but is not a step. It is left out of the actionable `steps`, their funding total, the person's "to fund" count and their progress, and it is not a dependency of the pot moves out of that account. Those pot moves remain steps.
- **From → to.** Every other funding requirement keeps its amount and reads as a transfer from the source ("Starling Ada → Monzo Joint"), including a cross-person one ("Starling Ada → Nationwide Ben", with Ben's pot move captioned as before).
- **Ticks.** Step keys don't change, so existing ticks stay on their steps. A tick left on a step that became "already there" is ignored, not deleted, and counts again if the source changes back.
- The landing account is a reference the app tolerates losing: deleting the account doesn't invalidate the document; the source just falls back to `null`.

Automation and account operating permissions have not been verified. A complete calculated instruction does not mean a bank payment is required, manual, authorised or completed. The app does not execute payments.

Funding dependencies link each joint pot step to that person's account-funding requirement. A sole-owner pot step depends on all contributions to its account. These links describe planning order, not tracked payment completion. The mobile step list orders each person's steps by account, funding first and then that account's pot moves; where a pot move depends on someone else's funding, it says so in a caption rather than reordering across people.

### Household payday (D6, D7)

Agreed 15–16 November 2026 (audit 4, [build plan](month-health-build-plan.md) §5, decisions D6, D7, P5 and P6). Payday steps are a projection of the instructions above. The household layout changes who makes each move and in what order. It never changes what each account or pot receives, or what each person contributes.

- **Joint pot moves, once (D6).** Both of you fund a joint account (two or more owners). Then *either of you* makes each of its pot moves once, at the household total. These are household steps, keyed `household:move:<potId>`. The key ends in `:move:<potId>` like a person's move, so pot balances read it unchanged. Each move keeps its parts by person ("Ada's £162.74 and Ben's £162.73"). A sole-owned account is unchanged: its owner moves everything.
- **Paying each other (D7).** Two people may each fund the other's *pay account*: the account their pay lands in, owned by them alone. Those two transfers become one. The person who owes more sends the difference under their usual fund key (`<person>:fund:<account>`), and the other side's transfer is no longer a step. Equal amounts cancel out, and nobody sends anything. Both rows keep their funding, so each person's contribution, and "£X from £Y available", is unchanged. Nothing is netted without both landing accounts, one way only, or into an account that isn't the other person's own.
- **Waiting (P6).** A step that needs someone else's money waits for their transfer to be ticked. A household move waits for every transfer into its joint account ("Waiting for Ben's £1,796.27"). A person's move waits only when it includes someone else's money, and then only for their transfer into that account. A transfer netted down to nothing is nothing to wait for. Any tick unlocks a step, including a tick at a different amount. Transfers wait for nothing. Waiting describes order only. It never blocks a tick.
- **Which months (P5).** A month uses the household layout unless it was already ticked under the per-person one. That shows as a tick on a person's own move into a joint pot (`<person>:move:<jointPotId>`), a key the household layout never makes. So November 2026, ticked before the change, keeps its steps and isn't netted, and December, the first month with no ticks, starts the new ones. A tick on a fund step or a personal-account move is the same in both layouts, so it doesn't decide.
- **One adult:** nothing changes.
- **Same money.** A test checks every fixture month, with and without landing accounts. The household steps give every account the same net money by transfer and every pot the same moves as the per-person steps.

### Reading the steps (month-health PR 2: D8, D9, D10)

These change how steps are grouped, copied and shown, never what they move.

- **By the account the money leaves (D8, sections plan §1.5).** A person's steps run in one order everywhere (`planSteps`, so Home's inline step, the Payday flow and `nextStep` agree): one group per account they send from, its transfers then the pot moves they make in it; the groups with sends come before the accounts they only move within. `stepSources(plan)` does the grouping. Pay that lands in an account leaves from it, and a transfer with no known source is grouped under the account it funds. Joint moves are grouped by the joint account. A month ticked under the per-person steps uses the same order.
- **One pass (D9).** `nextStep(steps, ticks, { after, personId })` is the first step that still needs doing, in order, that isn't done and isn't waiting. A tick at another amount still needs doing (the difference). The Payday flow copies the first as it opens (when the browser allows) and **Sent it** copies the next in the same person's run (`personId`), so you stay in one app; once their own run is done, the joint moves follow when they're ready. The one just ticked is left out with `after`. A waiting step is skipped, so a run can end early. Copying an amount still never ticks a step.
- **Undo.** Every tick and untick toasts with Undo, which puts the tick back exactly as it was (`restoreStepTick`: the saved tick, or none).
- **Waiting is said, not enforced.** `waitingSteps(steps, step, ticks)` gives the unticked steps a step waits on, with whose they are and their amounts. The step says "Waiting for Ada’s £294.64" until they are ticked. It never blocks the tick: someone may have moved the money before ticking.
- **What has landed (D10).** `paydayArrivals` gives each person's pay for a month and the day it arrives (the working day before their payday in the month before, the latest if they have several), and whether it has landed by today. Home's Payday row says it (“Ben's pay landed today · Ada's lands Wed 30 Dec”), and a person's sends become their task on Home once their pay has landed (audit 9).
- **Where it went.** `paydayWent` adds up the record: each account that gets money with its pots (“Monzo Joint got £4,070.00”), and what is unassigned. The record's headline is the sum of what the accounts got.
- **Presentation (sections plan §1.5, PR 14).** The Payday flow (`src/pages/PaydayFlow.tsx`) reads `paydayMonth(document, month, today)`, the §2.3 model: each person's steps (`from`, `to`, `amount`, `netting`, `ticked` with who and when, `waitingOn`), the joint moves and whether they're `ready` (every transfer they wait on ticked at its amount), and the steps whose amount moved since the month before. `domain/paydayFlow.ts` groups a person's steps (`stepGroups`), picks the next (`nextStepOf`), adds their sends against their pay (`paySitting`: “£4,382.63 of your £4,500.00 pay · £117.37 stays in Nationwide Ben”) and lists the changes (`paydayChanges`). A netted send is explained once, on its row: “£310.00 = your £350.00 to Ada, less Ada's £40.00 to you”. There's no By account table and no “Planned amounts, not payments” caveat.

`paydayPlans(document, month, accounts, instructions)` in `src/domain/personTransfers.ts` is the one entry point for the Payday flow, Home (`householdState`) and the month's stage. `paydaySteps(plans)` in `transferTicks.ts` lists every step with what it `waitsFor`, and `waitingOn(step, ticks)` gives what is still unticked.

## Totals, precision and incomplete data

Show exact pounds and pence in transfer summaries, account details, personal contribution figures, matrix cells and sticky subtotals. Do not independently round displayed contributions or abbreviate large transfer amounts. Plan's adjacent monetary figures also use exact amounts so users can compare them directly.

An account's funding total equals its direct allocation plus its pot allocations. Household funding equals the sum of account funding totals, or equivalently the sum of personal contributions. Pot-movement totals are reported separately; never add them to funding and call the result the budget total. Direct allocations remain in the account and do not generate an extra movement step.

Keep the following distinct:

- Planned amount: all budget items, including unresolved items.
- Allocated funding: the contributions successfully calculated, including partial comparison figures for accounts needing review.
- Actionable funding: funding requirements only from accounts with complete calculations and resolved pot responsibility.
- Pot allocation: amounts successfully allocated to pots, already included in allocated funding.
- Actionable pot movements: the second-stage movements for complete accounts.

Any unresolved item or missing pot owner puts its entire account into `needs-review`. Keep its calculated breakdown visible, but withhold every step for that account from the actionable list. Unaffected accounts remain available. Existing comparison views label affected accounts and show review guidance; their funding total is a comparison of calculated contributions, not a claim that every instruction is ready.

Invalid document references or an invalid calendar-month argument fail explicitly rather than silently producing an empty instruction set. The UI marks unavailable instructions and keeps the existing comparison fallback. A valid empty budget returns no steps and no issues.

## Ticking off steps

Agreed with Nick on 10 November 2026 (Immy's feedback). People tick each payday step once they have made it; when everything is ticked the household is up to date for the month.

- **Per month, per step.** A tick belongs to one month and one step: a person funding an account (`person:fund:account`), a person's pot move (`person:move:pot`) or, on the household layout, a joint pot move either of you makes (`household:move:pot`). It stores the amount it was ticked at, when, and who ticked it (`by`: this device's person, the person chosen at a shared desk (“Who's sending?”), or the person whose steps are shown; optional, so older ticks stay valid). A tick from Home's **Did these go?** is marked `confirmedLater` (sections plan C10). A joint move's record names who made it. Ticks live in the budget document (`ticks`), so they sync like the rest of the budget.
- **Shared by the household for now.** Any signed-in device can tick any person's step. Once shared login links an account to an adult, ticks become per person.
- **Done** means ticked at today's amount. **Changed** means ticked at a different amount: the step stays ticked, shows the difference (more to send, or less needed) and is not counted as done until it is ticked again, which records the new amount.
- **Steps that disappear** (an item removed, an account no longer funded) lose their tick silently. Withheld steps (needs review) can't be ticked.
- **Up to date** means every step for every person, and every household step, is done.
- **Ticks never change the plan** or any amount. They are a record of what people did, not a payment ledger; the app doesn't verify them against a bank. Copying an amount never ticks a step.
- **A new month starts with nothing ticked.** Past months keep their ticks.
- **One live month** (sections plan C10). A person's steps still open 7 days after their pay landed, or once their next month's pay has landed (whichever is first), are behind us; the joint moves are behind 7 days after the last pay landed, or once anyone's next pay has. Behind-us steps are never offered as sends again: for the month just before the live one, Home asks once, “Did these go?”, and the answer ticks them at their amounts as *confirmed later* (`confirmStepsLater`). A month further back is never asked about.

## Agreed worked examples

### One person: £100 funding, £60 pot movement

An item allocates £40 directly to an account and another allocates £60 to its Bills pot. The person has one £100 account-funding requirement, followed by one £60 pot movement. Total funding is **£100**, not £160.

### Joint account with two pots: £300 split 2:1

Employment incomes of £2,000 and £1,000 give Nick and Immy these allocations:

| Allocation | Nick | Immy | Total |
| --- | ---: | ---: | ---: |
| Direct to account | £40.00 | £20.00 | £60.00 |
| Bills pot | £100.00 | £50.00 | £150.00 |
| Savings pot | £60.00 | £30.00 | £90.00 |
| Account funding | **£200.00** | **£100.00** | **£300.00** |

After funding, Nick moves £100 and £60 into the pots; Immy moves £50 and £30. Pot movements total £240, included within the £300 account funding.

### Personal pot funded by another member

Immy owns an account. Its pot needs £100.01: Nick contributes £70.01 and Immy £30.00 using fixed funding. Account-funding requirements preserve those two contributions. Immy handles one £100.01 pot movement, whose breakdown still attributes £70.01 to Nick and £30.00 to Immy.

### Household payday: Ada and Ben, December 2026

Ada's pay lands in Starling and Ben's in Nationwide. Both fund Monzo Joint and Monzo Joint Savings. Each also funds part of the other's Spending pot: Ada £810.74 into Ben's, Ben £516.10 into Ada's.

| In | Who | Steps |
| --- | --- | --- |
| Starling | Ada | Send to Monzo Joint £2,223.22 · Send to Monzo Joint Savings £518.98 · Send to Ben £294.64 (£810.74 less Ben's £516.10) · Move to her Spending £1,135.42, which needs no wait because Ben's £516.10 was netted, not sent |
| Nationwide | Ben | Send to Monzo Joint £1,796.27 · Send to Monzo Joint Savings £718.48 · Move to his Spending £1,249.50, which waits for Ada's £294.64 |
| Monzo | Either of you, once both have funded | Bills £965.58 · Groceries £325.47 · Going out £251.77 · Holidays £1,586.36 (from Monzo Joint) · Emergency £1,237.46 (from Joint Savings) |

That makes 12 steps: Ada 4, Ben 3 and 5 household moves. On the per-person steps it was 18: each of you moved your own share of each of the five joint pots, and both cross transfers were sent in full. Starling's net is the same either way: −£2,223.22 − £518.98 − £810.74 + £516.10 = −£2,223.22 − £518.98 − £294.64.

### Spare penny and incomplete funding

An equal split of £1.01 gives the first household adult £0.51 and the second £0.50. The displayed amounts sum to £1.01. If another item in that account cannot be allocated, these known shares remain in the comparison, but the account has no actionable steps until the unresolved funding is corrected.

## Implementation, compatibility and validation

`buildTransferInstructions(document, month)` is a pure projection in `src/domain/transferInstructions.ts`. It reuses the validated transfer matrix projection and existing `budgetTransfers` calculations. It returns per-account funding requirements, pot movements, issues, separate totals and an actionable `steps` list with funding before pot movements. Each step includes its month, kind, actor, source/destination, amount, item/contributor breakdown, dependencies and readiness status.

IDs encode kind, month, account, contributor/actor and, for pot movements, pot. They remain stable when amounts change, but do not imply continuity of completion state. Amounts, names and statuses are recomputed from current inputs. Withheld unresolved-owner pot steps can have a null actor; actionable steps always have an actor.

No schema version, database, local storage, migration or saved budget is changed. Existing matrix row identities and Plan navigation are preserved. The personal checklist, automation flags/exclusion, partial payments, completion history and changed-payment handling remain deferred to later roadmap items.

Automated scenarios cover the examples above, all funding rules, annual conversion, zero values, missing ownership, invalid references, unresolved contributions, independent account readiness, non-owner joint contributors, inherited months, income changes, deterministic IDs, immutable inputs, exact matrix sums and personal-account movement wording. Run `npm run check` for lint, tests, type checking and production build. Visual inspection covers the running app in Device Hub and narrow/mobile and desktop Safari previews; exact amounts must remain readable with all columns reachable.

### Verification results

`npm run check` passed: 176 tests across 19 files, lint, type checking and production build. Inspected the live local app on iPhone 17 in Device Hub (iOS 27.2), desktop Safari, and Safari responsive previews at 390 × 932 and 375 × 932. Verified exact overview shares, account/direct/pot reconciliation, joint pot-handler notes and matrix total-column access. The matrix now uses 60-pixel keyboard steps so an intermediate contributor amount can be revealed beside the frozen destination column; other grouped tables retain their default step. No budget edits or deletions were submitted during inspection.
