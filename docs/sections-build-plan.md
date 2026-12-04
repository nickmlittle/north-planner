# Month, Plan and Spending from a clean sheet: design and PR build plan

**From:** audit 10, a pair review on 1–2 Dec 2026 that redesigned the sections behind Home (audit 9's `home-build-plan.md`) from a clean sheet. The brief, the session log, the findings and the wireframes are local working files. This plan uses the Ada/Ben fixtures and **example figures** only, because the repo is public. The examples in §3 are illustrative, and the seeded review states have figures of their own.

**The goal:** every section opens with the answer Home already gives, shows work only as exceptions, and keeps the evidence one tap away. The household's monthly upkeep falls from about 415 touches to **≤ 139 with the bring-in script** (≤ 184 without). That's counted from North's own records: sorts, ticks, checks, answers and closes.

**Who builds it:** one agent, PR by PR, in order, without stopping between PRs.
- §0 and §6 are the working rules.
- §1–§3 are the design, the model and worked examples.
- §4 maps it to today's code.
- §5 is the PR series, and §7 the decisions already taken.
- §9 is work a PR left for a later one. Read it before starting a PR.

---

## 0. How every PR is done

1. **Start clean.**
   - Run `git fetch`, then branch `sections/<n>-<slug>` from `origin/main`.
   - If the previous PR hasn't merged, merge it first or stop.
   - If local `main` is stale, run `git branch -f main origin/main` from another branch.
2. **Build.**
   - Domain first, with unit tests for every rule in §2 this PR touches. Then the UI, with component tests (jsdom renders the phone layout, because it has no `matchMedia`).
   - Update the docs listed in the PR's entry in the same PR.
   - First do every line in §9 addressed to this PR, and remove those lines.
   - Stay in scope. Note anything deferred in the PR body, and add a line to §9 naming the PR that will pick it up.
3. **Check locally:** `npx eslint src scripts && npx vitest run --exclude 'docs/**' && npm run build`.
   - Untracked audit tools under `docs/` break the bare `npm run check` locally. CI runs `npm run check` on a clean checkout.
4. **Verify the desktop in Chrome** (§6.1) and **the phone in Device Hub** (§6.2), for every state in the PR's Verify line.
   - Both are required before the PR is raised. Fix what you find and re-check.
   - A PR that changes no screen says so and skips both.
5. **Raise the PR.**
   - Stage named paths only. Never `git add .`, `git add docs` or `.claude`.
   - Run `git status --short` and `git diff --stat` before committing, and stop on any unexpected deletion.
   - The title is "Sections <n>: …". The body has:
     - what changed
     - the decisions applied (§7)
     - what was deferred
     - **Checked**: a table of state × (desktop 1440, desktop 1024, iPhone SE, iPhone 17), with ✓ or what was fixed
6. **Merge.**
   - Wait until `gh pr checks <n>` lists a run, then `gh pr checks <n> --watch`.
   - Merge with `gh pr merge <n> --squash --delete-branch` **only when every row says pass**. Never chain the merge after a pipe.
   - Then check that `main`'s CI passes, and start the next PR.

**Words:** Ada and Ben, example figures, British English, and the glossary in `docs/product-design-spec.md`, plus §1.1 K9. No real household names or figures go anywhere in the repo, PR bodies or screenshots.

---

## 1. What we're building

### 1.1 Principles (they hold in every section)

| # | Rule |
| --- | --- |
| **K1** | **A section opens with its Home row, word for word,** read from `householdState`. Spending opens with Home's Spending section, Spending › Amex with Home's Amex row, Plan with Home's Plan row, Payday with Home's Payday row, and a pot page with Home's line for that pot. **No section recomputes** now, freshness, pace, a bill or a check |
| **K2** | **At most one exception line** under the answer, and only when Home has that task, in the task's own sentence |
| **K3** | **Work is a flow, and a flow is one page in two states**: the work, then its record. The record is reachable without a task (from Home's row and from Spending or Plan) |
| **K4** | **Lists scroll.** Nothing hides behind "+N more" or "Show all". A section may fold away once it's confirmed, but an open list shows every row |
| **K5** | **Changes are rows:** the name, old → new, and the difference right-aligned. Never a sentence. They grow a row at a time |
| **K6** | **One forward figure per pot**: Home's "about £X a week". Never "about £X a day" or "This week £X" beside it. **Only for a pot with spending this month or last.** A pot with neither says "nothing spent yet" |
| **K7** | **One freshness voice**: Home's "Amex brought in today · up to date to Mon 7 Dec" |
| **K8** | **Your own first**: your tasks, pots and steps, from the device's person (`north.transferPerson`). The other person shows as one line. **A desk with no person asks "Who's sending?"** before anything person-specific |
| **K9** | **Words:** *bill* (not statement), *to spare* / *over*, *got* (not "starts with"), *Either of you* (not Both), *Send* (between accounts) / *Move* (into a pot), *before the plan* (not over), *Matched Monzo · <day>*. *Not explained* only for a gap North can't name |
| **K10** | **One check, one meaning:** per account, since payday, each person their own. **The Amex pot is checked once, at Pay** |
| **K11** | **The pot palette, in fixed order:** Groceries `#2A7F4F`, Spending `#3B76B5`, Going out `#C8643A`, Travel `#9C4D8E`, Treats `#C38A1F`, Everything else `#A59D8C`. Tints use the colour at 14% (`…24`). Text stays in the text colours |
| **K12** | **A Home target names the step**, never just a section |

### 1.2 The cut

```
Desktop sidebar            Phone tab bar
  Home                       Home · Spending · Plan
  Spending   (evidence: pots, the Amex, months, Trends)
  Plan       (intent: the plan, Income, Try it)
  ─
  Settings   (Household, Accounts & pots, Cards, Sorting rules, Account & sync)

Flows (from Home's tasks and rows, or a section's one exception line):
  Sort · Move into the Amex pot · Pay · Your Amex questions · Check pots · Close · Payday · Make <Month> fit
```

- **Month retires.**
  - Its pots and pot pages go to **Spending**, and its Close becomes a **flow**.
  - Its Payday becomes a **flow**, and its How it went becomes **Spending › <Month>**.
  - Every `view=month` link redirects (§5 PR 3).
- **Today's Spending tab becomes Spending › Amex** (the record), and its Review becomes the **Sort** flow.

### 1.3 The card's work (Sort, the move, Pay, questions, the Amex record)

**Sort** (the flow after a bring-in, `G R`; Bring in is `I` from anywhere and opens the file picker straight away):
- The header is the task's sentence: "Today's 15 from Amex · 11 to check · 4 to sort".
- **Four sections in a guided order.** Each opens as the one above is confirmed, and any can be opened early:
  1. **Placed for you · N**, expanded first. Every automatic placement is here: your rules, "same as last time", and exact refund pairs. A table shows date, merchant, amount, **the pot (a select, so it can be changed)** and **why** ("Rule TESCO", "Same as last time", "Exact match").
     - **Looks right · N** folds the section and opens the next.
     - **They already count and nothing waits on this confirm.** It's a review, not a lock (C2, C6).
  2. **To sort · N**: the rows that need a person.
     - The suggested pot is preselected, so ↵ places it. `/` chooses another pot, `S` splits, `W` asks the cardholder or talks it through.
     - Unmatched refunds sit here.
     - **The Amex pot is never offered as a pot.**
  3. **Questions**, one line per person: "Ada · 2 · £71.40 · since Sat 12 Dec · Copy the list". They never block.
  4. **To move**: "£186.40 is sorted and not in the Amex pot yet · whenever suits". It never blocks.
- When To sort is empty: "All sorted · £186.40 to move whenever it suits". It then returns to where it was opened from.
- **Gone:** the six-step rail, "Step N of 6", the Done card, the Bring in step, the Check the pot step, and the "so far" chips.

**The move into the Amex pot (C4, deferred):**
- To move is **a figure, not a task**.
- **Pots show their balance after the move.** For example, Groceries "£132.10 in Monzo · £22.50 of it is the Amex's, still to move".
- **It becomes a Home task only when a closed bill needs it:** due by the bill's due date, and joining the status 7 days before. The open bill's To move never becomes a task.
- **The sheet:** one line per source pot (Monzo pots first; others are marked "bank transfer"), each with **Copy** and a tick, then **Moved £X** (or part of it). Undo is a toast. **No check follows.**

**Pay, with the Amex pot as the float:**
- **Covered** means the Amex pot holds at least the bill from what's recorded as moved. **The Amex pot floats** the bill's Waiting and Expecting back parts from the next bill's money. When it can't, the buffer can, checked against its balance. When neither can: "£83.94 short · move it into the Amex pot first".
- **The bill page, when Pay is due,** shows in order:
  1. the answer
  2. the sum, with the floated parts named
  3. **the month's one Amex pot check**: "Monzo shows [ £ ]" against North's expected figure, giving ✓ Matches or the gap
  4. **Pay** (Copy, then **Paid it**). The payment row in a later import ticks Paid itself
  5. what Pay leaves for the next bill
- **Afterwards the page is the record:** "Paid Fri 18 Dec · £1,250.00 from the Amex pot · £90.00 floated". **There's no "Pay the buffer back".**

**Your Amex questions** (the cardholder's phone, from Home's task):
- The title is "Your Amex questions · 1 of 2".
- Each row: the merchant, the date, "your card ··41001", the amount, and the note.
- **Answers are buttons:**
  - **Mine**: places it in the suggested pot.
  - **Mine · some is going back**: places it and marks it expecting a refund, **with no amount needed**. The float covers it, and when the refund is linked North shows the net.
  - **Not mine**: choose the pot, or talk it through.
  - **Split it.**
- None of Ben's tools appear (Change, Back to To sort, Always).

**Spending › Amex (the record):**
- Home's Amex row (C5): **one status line**, "Amex · nothing to do" (or the task), then **one row per bill in play**:

  ```
  November · £1,250.00 in the pot
  December · £349.90 in the pot · £62.40 to move
  ```

- Then the month's transactions as a **full-width ledger**: date headings; an avatar tinted in the pot's colour (K11); merchant; pot · who / rule; amount; and *moved* / *to move*. It scrolls, with **All accounts | Amex only**.
- **Paid bills** and **the Amex pot** are links. The bills' history lives in **Trends**.

### 1.4 Spending

**Spending's page (the now month, `householdState.nowMonth`):**

| Order | What |
| --- | --- |
| 1 | "Spending · December", the date, ‹ November, **Trends ›** |
| 2 | **Home's Spending section, word for word:** the freshness line, then each Tracked pot with Left, the bar (with today's pace marker), "On track · about £91 a week" and "£138.40 of £450.00 spent" |
| 3 | **At most one exception line** (K2): "Close November · Groceries £97.32 over to cover ›" or "Check pots · 0 of 16 since payday ›" |
| 4 | **Bills and savings** (carries over): "Bills · £348.40 spare after £414.00 due before payday", "Holidays · £1,180.00 · +£400.00 in December" |
| 5 | **Your pots, then the other person's** (funded only): "Spending · £280.00 in · £12.99 on the Amex" |
| 6 | **Amex** (§1.3), then the ledger |

There's **no stage chip, no header sum, no 5-column table, no Needs a look and no "N more pots with nothing spent"**. A pot with nothing spent is a short row.

**A pot's page:** the lead is Home's line for that pot (K1, K6). Then:

| | Tracked (Groceries) | Carries over (Bills) | Save-up (Holidays) | Funded only |
| --- | --- | --- | --- | --- |
| Answer | "£148.20 left · £76.80 ahead · about £65 a week keeps it on plan" | "**£348.40 spare** after £414.00 due before payday" | "£1,180.00 · +£400.00 in December" | "£280.00 in · £64.00 on the Amex" |
| Try | Can we afford… (an amount → "£68.20 left · about £30 a week") | — | — | — |
| Its money | "£170.70 in Monzo · £22.50 of it the Amex's, still to move" | "£762.40 in Monzo · 4 of 8 bills paid" | the balance | the balance, if checked |
| The gap | **Named:** "£12.30 is November's money left · stays when November closes". Only a gap North can't name says "Not explained · Check ›" | — | — | — |
| Rows | the month's rows in this pot, and where they went | the month's bills (paid / due) and yearly set-asides | ins and outs | its Amex rows |
| Months | month bars. **Months before the plan show "before the plan"**, never "over". Trends › | paid each month | balance by month | — |
| Checked | "Matched Monzo · Tue 1 Dec · Check ›" | same | same | "Not checked · Ada's to check" |
| Rules | "2 rules sort here · Settings ›" | — | — | — |

The **Planned / Spent / Left block** on a bill pot's page goes, and so do **This week** and **about £X a day**.

**Check pots (one flow, C8, K10):**
- It opens from Home's task, the exception line, or a pot's "Check ›" (scoped to that pot).
- **Per account:** "Monzo Joint · 10 · North has … · Monzo shows [ ]". **Everything matches · N** closes the account in one tap.
- **A typed gap** offers **Top up** (when Monzo shows less), **Explain** (a reason, kept) and **Leave it**.
- **North has = what Monzo should show,** including moves not made yet: "Groceries · £83.70 = £61.20 left + £22.50 still to move".
- **Each person checks their own pots.** Ada's Starling pots are *her* task ("Check your pots · 5"). Ben's task covers the joint and his own.
- The joint main balance stays in, as one row. The Amex pot isn't in it.
- **"Checked" means since the last payday** everywhere.
- **Record:** "Checked Thu 24 Dec · Monzo Joint 10 ✓ · Nationwide Ben 6 ✓ · Starling Ada 5 ✓ (Ada)".

**Close <Month> (a flow, C7):**
1. **Cover what went over** (only the pots that did): "Groceries · £24.10 over · cover from [Monzo Joint · main balance ▾]", then Copy and **Moved it**. The sources are as today, including "January's Groceries (moves no money)".
2. **Money left stays in its pot**, as one sentence with Change: "Going out £41.20 stays in Going out".
3. **Still waiting**, for information only: "1 waiting · £36.00 · counts in December once it's sorted".
4. **Close December.**

- **Close is available from the 1st.** A row that posts after the close, like a waiting row today, shows "**Changed since closed** · +£18.20 in Groceries · Close again".
- The late-posting gate, "All <Month> transactions are in" and "You can close now" all go.
- **There are no month tables or payday under Close.**
- **Ada can close alone on her phone,** in about one screen.

**Spending › <Month> (an earlier month, the record):**
- It leads with **How <Month> went**, word for word as Home's "How November went ›": "Groceries £24.10 over, covered from Monzo Joint. Going out £41.20 left, stayed in Going out. Closed Mon 4 Jan by Ada."
- Then the one exception line when relevant: "Changed since closed · … · Close again ›".
- Then how each pot ended; **what happened** (Close's moves; "Payday · all 26 sent ›"; "Pots checked · …"; the bill); and the month's ledger.
- **There's no Start, no live Amex figures and no checks.**

**Trends:**
- Spend by pot per calendar month, as a stacked bar (K11 palette, a legend, a 2px gap between segments, the current month faded).
- **All accounts | Amex only**, and a table view underneath.
- It opens on one pot from a pot page, and a bar opens that month's rows.
- Months before the plan are plain spend.
- It replaces each pot's "Last 3 months".

### 1.5 Payday (one person's sitting)

Both people make every transfer by hand and **tick as they go**, so the checklist is the working tool. **One tick per transfer.**

**The page** (`{flow:'payday', month, person}`):

| Order | What |
| --- | --- |
| 1 | "Payday · January" with Home's row sentence: "Your pay landed today · Ada sent hers yesterday". The count ("2 of 9") is the same on every device |
| 2 | At most one exception line: "January's plan is £118.00 more than your pay · Plan ›" (C11) |
| 3 | **What changes from December:** two lists, **In the plan** and **In the transfers · N of 18**, one row each (K5). During the sitting this is one line, "4 of these 18 transfers changed", and each changed step shows "changed · was £X" |
| 4 | **Your steps, in the order you make them,** grouped by source account ("From Nationwide Ben · 4 sends", then "In Monzo Ben · 5 moves"). **The next step is large and its amount is already copied:** "Send **£600.00** to Monzo Ben · from Nationwide Ben · copied". Then **Sent it** (Space on desktop), which ticks and copies the next amount. Each ticked step shows its time |
| 5 | **A netted send, explained once,** on its row: "£310.00 = your £350.00 to Ada, less her £40.00 to you" |
| 6 | **The other person, as one line:** "Ada · 8 of 8 · Wed 23 Dec" |
| 7 | **Either of you · 9 moves in Monzo Joint:** ready once both have sent to Monzo Joint. Each tick shows who and when, live, so two people never do the same move |
| 8 | "£4,382.63 of your £4,500.00 pay · £117.37 stays in Nationwide Ben" |

- **At a desk with no device person,** it asks **Who's sending? Ben · Ada** (remembered on this computer, with "Not you?" to switch). Start never copies someone else's step.
- **One live month (C10):**
  - Payday shows the next month to fund.
  - If a person's steps are still open **7 days after their pay landed**, or when the next month's pay lands (whichever comes first), **Home asks them once**: "Did these go? · Both went · Show them". Both went ticks them as *confirmed later*.
  - Old steps never come back as new send tasks.
- **Home's inline step** (audit 9) names every remaining step: "then 3 more: Monzo Joint Savings £704.75 · Ben £374.04 · your Spending £1,135.42".
- **"Send" only for sends.** A move inside your own account is "Move to your Spending".
- **The record:**
  - "January funded · Thu 24 Dec · all 26 · £7,378.00 to 6 accounts".
  - **Who sent what, with times**, and every step (it scrolls).
  - **What each account got** ("Monzo Joint got £4,070.00 · Bills … · Groceries …"). It says *got*, not "starts with".
  - What changed since last month, and any step confirmed later.
- **Gone:**
  - Payday as a section of Month, and the three columns.
  - By account, which moves to Plan.
  - The stage chip ("Money arrives …").
  - "Planned amounts, not payments" (×2).
  - Netting explained four times.
  - The person head's "£X over · Review on Plan".
  - The "Both" tab.

### 1.6 Plan

**The page:**

| Order | What |
| --- | --- |
| 1 | "Plan · January", ‹ ›, **Try it ›**, Add item. It opens at Home's Plan-row month, not the calendar month |
| 2 | **The answer, Home's Plan row word for word:** "January fits · £16.00 to spare", per person "Ben £9.11 · Ada £6.89 to spare". Over: "**January is £118.00 more than your pay** · Ben £67.21 over · Ada £50.79 over". Red is used only here, and only when true |
| 3 | At most one exception line: "Make January fit before Mon 28 Dec · Find £118.00 ›" or, in payday week, "anything new or one-off for January? Add it ›" |
| 4 | "**3 changes since December ›**" opens the change rows (K5). It's not a count on a switch |
| 5 | **Income** (from Settings): "£7,900.00 a month · Ben £4,500.00 (salary on the 30th → Nationwide Ben) · Ada £3,400.00 (on the 28th → Starling Ada) · Edit". An edit shows its impact per person, including how joint items re-split by income |
| 6 | **The plan:** Category \| **Destination** \| Dates. Destination gains **Ben · Ada · Total** columns per account (Payday's old By account). **There's no Total row.** Dates tells the truth about reminders: "Asked on Home" while open, "Checked Wed 2 Dec · same price" after |

- **No monthly "Looks right" (C12):**
  - Changes are the line in row 4, and payday flags them.
  - A renewal is answered **only** by its own Home task.
  - The first-week bills line goes.
- **The only plan task is "Make <Month> fit".** It appears 7 days before the first pay lands, only when the month is over, and opens Try it set to the gap.
- **On a phone,** each person's red applies to their own items only: **Your items ›** (no "Review Ben's items" on Ada's phone). Categories are renamed or added from a group's ⋯.

**Try it (C13):** a sandbox. **Nothing changes until "Apply from <month>"**, which writes ordinary plan changes (with the impact preview) that payday then flags.
- **We want…** "£3,000.00 in Car deposit by 31 Aug" gives "It has £800.00 and gets £200.00 a month: £600.00 short. Needs £75.00 a month more, from January." The ways to find it are each one row:
  - from spare
  - from spare and the pots you choose (by share; flexible pots by default)
  - a later date ("30 Nov, with no cuts")
- **If we cut…** "Going out −£100.00 · Ada's Treats −£50.00 · for 6 months from February · into a new pot, Wedding" gives "**£900.00 by 31 Jul**". The new pot is **funded by what each person cuts** (Ben £56.96, Ada £93.04), so nobody is pushed over. The cuts and the pot end by themselves after July.
- **Saved scenarios** (named, dated) stay on Try it and touch nothing.

### 1.7 Gone (across the series)

- **Month as a tab**, and its stage chip, header sum, pots table, Needs a look and "N more pots".
- **Review's rail**, "Step N of 6", the Done card, the Check the pot step, both "Looks right · confirm N" (Refunds, Sort), and the "so far" chips.
- **"Pay the buffer back".**
- **Three of four pot-check UIs** (Check balances, the pot page's inline checks, the Amex pot's per-review check).
- **The late-posting gate** on Close.
- **Payday as a Month section**, the three columns, By account, and the done card's "starts with".
- **Plan's What's changed switch, the check view and Looks right**, the first-week bills line, and the Total row.
- **Settings' Pay & income and Categories** (moved to Plan).

---

## 2. The model

Extend `src/domain/householdState.ts` (audit 9). Sections read it; they don't recompute (K1).

### 2.1 Pots (`householdState.pots`)

```ts
type PotLine = {
  potId: string; kind: 'tracked' | 'carry' | 'saveup' | 'funded'
  answer: { left?: number; spare?: number; balance?: number; inThisMonth?: number }
  tone: 'on-track' | 'ahead' | 'over' | 'not-started'
  weekly?: number                      // K6: only with spending this month or last
  monzo?: { expected: number; parts: { thisMonth: number; lastMonthLeft?: number; toMove?: number; notExplained?: number } }
  lastCheck?: { at: string; matched: boolean }; checkedSincePayday: boolean
  owner: 'joint' | PersonId
}
```

- **Spare** (carry pots) = the balance less **the bills due before the next payday's money lands**. After a payday, that includes the next month's early bills.
- **Last month's money left** is a named part of the Monzo figure until that month closes, so it's never "Not explained".
- **`planStartMonth`**: months before it show spend only.

### 2.2 The Amex (`householdState.amex`)

- **The status:** one line ("nothing to do", or the most urgent Amex task), and **`bills`**: one row per bill in play, `{ key, month, inPot, toMove, due?, paid? }` (C5).
- **One which-bill rule** (`homeBill` / `unpaidClosedBills`) for the header, the row and the tasks.
- **Covered and the float:** the Amex pot holds at least the bill from recorded moves. The floated parts are the bill's Waiting and Expecting back, shown on the next bill. When the pot can't float them, the checked buffer can.
- **Placements carry `by: 'rule' | 'last-time' | 'refund-pair' | 'person'`.** A merchant + card with a one-pot history places like a rule. G4's lock goes.
- **Expecting back can have no amount** ("some is going back"). The net is worked out when the refund is linked.
- **To move** is by pot. It's a Home task only for a closed bill (due by its due date, joining 7 days before). The Amex pot check compares against what's recorded as moved (`holds`).

### 2.3 Payday (`householdState.payday`)

```ts
type Payday = {
  month: string
  people: Array<{ person: PersonId; payLanded?: string; steps: Step[]; done: number }>
  joint: { ready: boolean; steps: Step[] }
  changed: Array<{ stepId: string; from: number; to: number }>   // and plan-level changes for the rows
  olderUnticked?: { month: string; person: PersonId; steps: Step[] }  // → "Did these go?"
}
type Step = { id: string; kind: 'send' | 'move'; from: string; to: string; amount: number; changedFrom?: number; netting?: string; ticked?: { by: PersonId; at: string; confirmedLater?: boolean } }
```

- **One live month:** the earliest unfunded month. A person's steps still open 7 days after their pay landed, or when the next month's pay lands, become `olderUnticked`. They never become send tasks.
- **Counts are the same on every device.**
- **The tick records who and when.** At a shared desk, the chosen person is recorded.

### 2.4 Plan (`householdState.plan`)

- **`{ month, fits, spare, over, perPerson, changesSince, nextPayLands, anythingNewDue }`.**
- **`planChecks` retires** (C12).
- **Tasks:** `make-fit` (7 days before the first pay lands, only when over), with Home's row "January fits · £16.00 to spare" or "January is £118.00 more than your pay". The "Check <Month>'s plan" task goes.
- **Plan changes can end** (`untilMonth`).
- **Try it** (pure, in `domain/tryIt.ts`):
  - `simulateCuts(document, cuts, months, from, into)` gives `{ total, byDate, perPerson, fitsAfter }`.
  - `goalSeek(document, { amount, potId, by })` gives `{ has, inflow, shortfall, monthly, options[] }`.
  - **Each person's fit is kept:** a goal or cut is funded by what each person gives up.
  - Scenarios are stored apart from the plan. Apply writes item changes from a month.

### 2.5 Checks and Close

- **Checks are per account and per person,** "since payday". The Amex pot isn't in it (it's checked at Pay).
- **Close is available from the 1st** (C7). A row that posts after the close marks the month "Changed since closed".

### 2.6 Home targets (K12)

```ts
type HomeTarget =
  | { view: 'review'; step: 'placed' | 'sort' | 'questions' | 'move' }
  | { view: 'bill'; key: string; step?: 'pay' }
  | { view: 'move' }
  | { view: 'questions'; person: PersonId }
  | { view: 'spending'; pot?: string; month?: string }
  | { view: 'trends'; pot?: string }
  | { flow: 'check'; person?: PersonId; pot?: string }
  | { flow: 'close'; month: string }
  | { flow: 'payday'; month: string; person?: PersonId }
  | { view: 'plan'; month: string; tryIt?: { want?: number } }
  | { view: 'settings'; section: string }
```

### 2.7 Rule fixes that ship first (PR 1)

1. **The Amex pot is never a sort destination.**
2. **Last month's money left is named on a pot page** ("£12.30 is November's money left · stays when November closes"). It's not "Not explained".
3. **A carry pot's spare is to the next payday.**
4. **Months before the plan show "before the plan"**, never "£X over" against £0.00.
5. **The header's "£X spent of £Y" is labelled for the Tracked pots** it covers (the header goes in PR 9).
6. **Payday's done card says "got"**, not "Each pot starts <Month> with its amount".
7. **Home's inline payday preview names every remaining step.**
8. **Dates' reminder says "Asked on Home" only while the task is open,** and "Checked <day> · same price" after.
9. **Close no longer says "You can close now" under a disabled Close.** One sentence for the late-posting state until PR 12 replaces the rule.

---

## 3. Worked examples (Ada and Ben, example figures)

These figures are illustrative. **They add up:**
- Ben's pay is £4,500.00, landing on the 30th in Nationwide Ben.
- Ada's pay is £3,400.00, landing on the 28th in Starling Ada.
- Joint items split by income: Ben 56.96%, Ada 43.04%.

1. **Spending, Tue 8 Dec.**
   - Groceries: £450.00 planned, £138.40 spent → "£311.60 left · On track · about £91 a week" (24 days left: £311.60 ÷ 24 × 7 = £90.88).
   - Bills: £762.40 in Monzo, with £414.00 due before payday (Thu 24 Dec) → "**£348.40 spare** after £414.00 due before payday". A £36.00 bill on Mon 28 Dec, after payday, doesn't count.
2. **A pot's gap, Wed 2 Dec, before November closes.** Groceries: £462.30 in Monzo = £450.00 left this month + **£12.30 November's money left**. The pot page names it, and Close lists the same £12.30 under Money left.
3. **The deferred move.** Groceries shows "£148.20 left". Its Monzo figure is "£170.70 · £22.50 of it the Amex's, still to move". Check pots expects £170.70.
4. **Pay with the float, Fri 18 Dec.**
   - The November bill is £1,250.00 = £1,160.00 in the Amex pot + **£90.00 the Amex pot floats** (Ada's question £36.00 · a return £54.00).
   - The check expects Monzo to show £1,572.30 (£1,160.00 for November + £412.30 for December so far) → ✓ Matches.
   - After Pay, the Amex pot holds £322.30 for December: £90.00 under December's £412.30 until Ada answers and the refund lands.
5. **Check pots, Thu 24 Dec.** In Monzo Joint, Bills: North has £1,035.40, Monzo shows £1,047.80 → "£12.40 more in Monzo · Explain · Leave it". "Everything else matches · 9" closes the account.
6. **Close December, Mon 4 Jan.**
   - Groceries: £474.10 of £450.00 → "£24.10 over · cover from Monzo Joint · main balance". Going out: "£41.20 stays in Going out".
   - Close. On Wed 6 Jan a late £18.20 Tesco row posts → "Changed since closed · +£18.20 in Groceries · Close again".
7. **Payday, Thu 24 Dec (Ben).** From Nationwide Ben:
   - Send to Monzo Joint **£2,312.63** (changed, was £2,332.11)
   - Send to Monzo Joint Savings £1,160.00
   - Send to Monzo Ben £600.00
   - Send to Ada **£310.00** (= £350.00 less her £40.00)

   That totals £4,382.63 of £4,500.00, so £117.37 stays. Then 5 moves in Monzo Ben (£600.00 in total).
8. **Plan.**
   - **December:** £7,884.00 planned of £7,900.00 → "fits · £16.00 to spare" (Ben £9.11, Ada £6.89).
   - **January** adds Groceries +£30.00, Gym £36.00 new and Photo album £68.00 new (+£134.00) → "**£118.00 more than your pay**" (Ben £67.21, Ada £50.79). Make January fit with Going out −£80.00 and Holidays −£54.00 (both joint) → back to £16.00 to spare, with each person's spare unchanged.
9. **Try it.**
   - **We want £3,000.00 in Car deposit by 31 Aug.** It has £800.00 and gets £200.00 × 8 → £2,400.00 → £600.00 short → £75.00 a month more from January. The ways:
     - spare £16.00 + Going out −£40.00 + Ben's Treats −£19.00
     - or 30 Nov with no cuts (£800.00 + £200.00 × 11)
   - **If we cut** Going out −£100.00 and Ada's Treats −£50.00 for 6 months from February, into a new Wedding pot → £900.00 by 31 Jul. Wedding is funded Ben £56.96 and Ada £93.04 (what each cut).
10. **Income.** Ben's salary rises to £4,650.00 from February → **£166.00 to spare**. The joint items (£6,230.00) re-split by income: Ben 57.76%, up £49.96. So Ben's spare goes £9.11 → £109.15, and Ada's £6.89 → £56.85.

---

## 4. Keep, change, delete (today's code)

| Code | Verdict | Where it goes |
| --- | --- | --- |
| `domain/householdState.ts` | **Change** (PR 2) | §2: pots, the Amex bills, payday, plan, and targets that name a step |
| `state/navigation.ts`, `components/PlannerHeader.tsx`, `App.tsx` routing, `state/navCounts.ts`, `state/shortcuts.ts`, `state/commands.ts` | **Change** (PR 3) | Home · Spending · Plan. Flow routes. `view=month` redirects: the now month goes to Spending; an earlier month to Spending › <Month>; `pot=` to Spending › pot; `close=1` to the Close flow; the Payday section to the Payday flow. `G M` goes, `G S` and `G P` stay |
| `pages/MonthlyBudget.tsx`, `MonthPage.tsx`, `MonthControl.tsx`, `pages/month/PotsSection.tsx`, `NeedsALook.tsx` | **Delete** (PRs 9, 20) | Spending's page (PR 9) |
| `pages/month/PaydaySection.tsx`, `PaydayDone.tsx`, `pages/PaydaySteps.tsx`, `TransferCalculationNotes.tsx`, `domain/transferTicks.ts`, `personTransfers.ts`, `paydayCard.ts` | **Change** (PRs 14–15) | The Payday flow and its record |
| `pages/TransferTable.tsx` | **Change** (PR 16) | Plan's Destination grouping with person columns |
| `pages/PotLeads.tsx`, `PotBills.tsx`, `AffordSheet.tsx`, `affordText.ts`, `formatting/paceLabels.ts` | **Change** (PR 10) | The pot page under Spending (K6) |
| `pages/PotsMatchSheet.tsx` | **Change** (PR 11) | The one Check pots flow |
| `pages/CheckBalancesSheet.tsx`, `SetAsideCheckLead.tsx` | **Delete** (PR 11) | — |
| `pages/CloseMonth.tsx` | **Change** (PR 12) | The Close flow (four parts) |
| `pages/MonthSummaryCard.tsx`, `domain/monthSummary.ts` | **Keep** (PR 12) | Leads Spending › <Month> |
| `pages/Spending.tsx`, `ReviewFlow.tsx`, `reviewStatus.ts`, `domain/reviewFlow.ts` | **Change** (PRs 4, 8) | The Sort flow, and Spending › Amex |
| `pages/SortTable.tsx`, `SortSheet.tsx`, `SplitEditor.tsx`, `RefundPicker.tsx`, `ReturnLink.tsx`, `domain/cardSorting.ts`, `cardRefunds.ts` | **Keep / Change** (PR 4) | Inside Sort. The Amex pot is filtered out of the destinations (PR 1) |
| `pages/WaitingList.tsx`, `GoThroughSheet.tsx`, `WaitMenu.tsx`, `domain/goThrough.ts`, `expectingBack.ts` | **Change** (PR 7) | Your Amex questions, including "Mine · some is going back" |
| `domain/setAside.ts`, `pages/setAsideMove.ts`, `MoveToPotSheet.tsx`, `domain/setAsideCheck.ts` | **Change** (PR 5) | The deferred move. Checking at Pay only |
| `domain/billSum.ts`, `fronts.ts`, `buffer.ts`, `cardStatements.ts`, `pages/StatementsPanel.tsx`, `billLabels.ts` | **Change** (PR 6) | The float, the bill page, and Pay. Pay the buffer back goes |
| `pages/TransactionsTable.tsx`, `transactionFilters.ts`, `spendingFormat.ts` | **Change** (PR 8) | The full-width ledger (All accounts \| Amex only) |
| `pages/SpendingMonth.tsx` | **Change** (PR 13) | Trends |
| `pages/PlanPage.tsx`, `PlanTable.tsx`, `PlanToolbar.tsx`, `PlanDates.tsx`, `planRows.ts`, `components/AllocationMeter.tsx`, `meterSummary.ts`, `pages/budget/*` | **Change** (PR 16) | The answer, the changes line, Income, Destination with persons, Dates' truth, no Total row |
| `pages/WhatsChanged.tsx`, `domain/planChanges.ts` (check parts), `planChecks` | **Delete / Change** (PR 17) | Changes become the line plus rows. `planChanges` stays as the change source |
| `pages/settings/PayAndIncome.tsx`, `settings/Categories.tsx` | **Move** (PR 16) | Into Plan |
| `pages/BudgetItemEditor.tsx`, `components/ImpactPreview.tsx`, `domain/budgetImpact.ts` | **Change** (PRs 16, 18) | An end month, and the per-person impact |
| `pages/RenewalSheet.tsx`, `domain/recurringBills.ts`, `comingUp.ts` | **Keep** | Answered only by its own task |
| `pages/HomeRows.tsx`, `HomeStatus.tsx`, `HomeSpending.tsx` | **Change** (PRs 8, 15, 17) | C5's Amex row, the payday preview, and the Plan row's words |
| `pages/Freshness.tsx` | **Keep** | The one voice (K7), fed by `householdState` |
| `src/copy.vocabulary.test.ts` | **Change** (each PR) | K9. Retire "statement" on screens, "Both", "Not explained" where named, "Looks right" (PR 17), "to fund", "Money arrives" |
| `docs/product-design-spec.md`, `card-tracker-rules.md`, `transfer-calculation-rules.md`, `recurring-monthly-budget-rules.md`, `month-start-rules` sections | **Change** (each PR) | Section by section, as each PR lands |

---

## 5. The PR series

The order: what's wrong first, then the model and the cut, then the most touches. Each PR ships on its own.

### PR 1 · `sections/1-wrong-rules`: the rules North gets wrong that survive the redesign
- **Build:** §2.7, items 1–9.
- **Tests:**
  - the Amex pot is absent from every sort destination list
  - a pot's gap is split into last month's left, to move and not explained
  - spare with a bill after payday
  - a month before `planStartMonth` shows spend only
  - the payday preview lists every remaining step
  - the reminder status before and after a renewal is answered
- **Docs:** card-tracker-rules (sorting destinations), recurring-monthly-budget-rules (spare, before the plan), the spec (Payday, Dates).
- **Verify:** Month › Groceries and Bills on the base fixture `?today=2026-12-02`; Plan › Dates on s9; Home on s6 as Ada; Close on s9 (November).

### PR 2 · `sections/2-household-state`: the model (no UI)
- **Build:** §2.1–§2.6 in `householdState.ts` (and `domain/tryIt.ts` stubs only if needed for types).
- **Unit tests:**
  - every pot kind's answer
  - the weekly-figure rule (K6)
  - each bill row
  - covered with the float, and when the float can't, the buffer
  - To move becoming a task only for a closed bill
  - payday counts per device
  - `olderUnticked` at 7 days and at the next pay
  - the plan's `fits`/`over` per person
  - `make-fit` timing
  - every new `HomeTarget`
- **Property tests:**
  - a pot's Monzo parts sum to its expected figure
  - every bill row sums
  - each person's spare plus the planned amount equals their pay
- **Review states (local, untracked):** add any missing states beside s1–s13 in the local seed tools, following audit 9's PR 2. Don't commit them. Useful ones:
  - December closed with a late row
  - January over by £118.00 in payday week
  - a payday with an older month unticked
- **Verify:** no screen changes. Say so.

### PR 3 · `sections/3-the-cut`: Home · Spending · Plan
- **Build:**
  - The nav and phone tab bar become Home · Spending · Plan.
  - Month's content is reachable under its new homes, **unchanged for now**: Month's pots page as Spending's top, pot pages as Spending › pot, Close as a flow route, Payday as a flow route, How it went as Spending › <Month>.
  - Today's Spending tab becomes Spending › Amex (below), and Review becomes the Sort flow route (`G R`).
  - All `view=month` links redirect.
  - **Home's targets use §2.6**, so each task lands on its step.
  - The Month and Plan tabs open Home's month, not the calendar month.
- **Tests:** every old URL lands; every Home task lands on its step (a table test over §2.6).
- **Docs:** the spec (navigation), the shortcuts list.
- **Verify:** every Home task on s1, s4, s6, s7, s9, s12 and s13 (desktop and phones); the old Month links; back links ("← Home").

### PR 4 · `sections/4-sort`: Sort as a guided flow
- **Build:** §1.3 Sort. Placed for you (every automatic placement, with the pot select and why) → Looks right · N folds → To sort → Questions → To move. "All sorted". Bring in lands here.
- **Delete:** the rail, Step N of 6, the Done card, the Bring in step, "Looks right · confirm N" (Refunds and Sort), the Check the pot step, and the "so far" chips.
- **Tests:**
  - same-as-last-time placement
  - exact refund pairs in Placed for you
  - changing a pot in Placed for you
  - Looks right folds and opens To sort
  - Questions and To move never block
  - ↵ places the suggestion
- **Docs:** card-tracker-rules (review), the spec (Sort).
- **Verify:** base `?today=2026-11-10` after a bring-in, s2, s5, s11, and the keyboard path on desktop.

### PR 5 · `sections/5-deferred-move`: the move into the Amex pot, deferred
- **Build:**
  - Pots show after-move balances with the to-move part named.
  - The move sheet (per pot, Copy, ticks, Moved £X).
  - The To move task only for a closed bill (7 days before due).
  - The Amex pot check moves to Pay.
- **Delete:** the per-review move task and the check after a move.
- **Tests:** after-move balances; the task timing; part-moves; Undo.
- **Docs:** card-tracker-rules (set aside), the spec.
- **Verify:** s11 (to move, no task), s12 (task within 7 days), the move sheet on iPhone SE.

### PR 6 · `sections/6-pay-float`: Pay with the Amex pot as the float
- **Build:** covered with the float; the bill page in five parts (§1.3); the month's one Amex pot check; Paid it; the paid record. The payment row ticks Paid itself.
- **Delete:** Pay the buffer back, and its task.
- **Tests:** §3 example 4 end to end; the float can't cover → the buffer → short; the record after settling a floated part.
- **Docs:** card-tracker-rules (bill sums, fronts), the spec.
- **Verify:** s10 and s12 (bill due), s13, and the paid record.

### PR 7 · `sections/7-questions`: Your Amex questions
- **Build:** the answer buttons (Mine, Mine · some is going back, Not mine, Split it) on the cardholder's device; a refund linked later shows the net. Ben's tools are hidden on Ada's sheet.
- **Tests:** Expecting back with no amount; the net on linking; the title per device.
- **Docs:** card-tracker-rules (waiting, expecting back), the spec.
- **Verify:** s6 and s9 on iPhone SE and iPhone 17 as Ada; desktop as Ben.

### PR 8 · `sections/8-amex-record`: Spending › Amex and Home's Amex row (C5)
- **Build:**
  - the status line plus per-bill rows, on both Spending › Amex and Home
  - the full-width ledger with K11's palette, date headings, *moved* / *to move*, and All accounts \| Amex only
  - Paid bills and the Amex pot as links
- **Delete:** the Statements tab view (it becomes Paid bills), and the header's statement wording.
- **Tests:** the bill rows per state; the ledger filter; the palette order.
- **Docs:** the spec (Home's Amex row: amends audit 9 §1.5's lines, not its sums), card-tracker-rules.
- **Verify:** s9, s11, s12 and s13 on Home and Spending › Amex.

### PR 9 · `sections/9-spending-page`: Spending's page
- **Build:** §1.4 Spending's page (Home's section, the exception line, Bills and savings, your pots then the other person's, the Amex, the ledger).
- **Delete:** Month's pots table, the stage chip, the header sum, Needs a look, and "N more pots with nothing spent".
- **Tests:** every pot appears; the exception line mirrors Home's task; the order of your pots per device.
- **Docs:** the spec (Spending), card-tracker-rules (month cards).
- **Verify:** s9, s11, s12 and s13, plus a closed-month state.

### PR 10 · `sections/10-pot-pages`: pot pages
- **Build:** §1.4's pot page table (all four kinds), K6, its money with the named gap, months with "before the plan", rules as a link, and Can we afford… with the one figure.
- **Delete:** This week, about £X a day, the bill pot's Planned/Spent/Left, and "Last 3 months".
- **Tests:** K6 on a save-up pot with no spending; the gap's parts; spare.
- **Docs:** recurring-monthly-budget-rules (pot pages), the spec.
- **Verify:** Groceries, Bills, Holidays and a funded-only pot on s11 and the base fixture `?today=2026-12-02`.

### PR 11 · `sections/11-check-pots`: one check
- **Build:** the per-account flow (Everything matches · N, Top up / Explain / Leave it), "North has" including to move, each person their own (Ada's task on her device), since payday, and the record.
- **Delete:** `CheckBalancesSheet`, `SetAsideCheckLead`, and the pot page's inline checks.
- **Tests:** the per-person split; since payday; Explain is kept; to move is included.
- **Docs:** the spec (checks), card-tracker-rules (pot checks).
- **Verify:** s9 (check-pots task) on desktop as Ben and iPhone as Ada.

### PR 12 · `sections/12-close`: Close and Spending › <Month>
- **Build:** the four-part Close (C7), Changed since closed / Close again, Spending › <Month> (How it went, how each pot ended, what happened, the ledger).
- **Delete:** the late-posting gate, "All <Month> transactions are in", and the tables and payday under Close.
- **Tests:** close from the 1st; a late row reopens it as changed; cover sources; money left stays.
- **Docs:** the spec (Close), month-start rules (D4 extended to late rows).
- **Verify:** s9 (Close November), s11 (closed November), the late-row state, and iPhone SE as Ada closing alone.

### PR 13 · `sections/13-trends`: Trends
- **Build:** the stacked bar by pot per month (K11; a legend; a 2px gap; the current month faded; the hover/tap value), All accounts \| Amex only, the table view, a pot filter from a pot page, and a bar opening its rows.
- **Tests:** totals per month; the filter; months before the plan.
- **Docs:** the spec (Trends).
- **Verify:** s11 and s13 on desktop and iPhone 17.

### PR 14 · `sections/14-payday-sitting`: Payday as a flow
- **Build:** §1.5's page:
  - Home's sentence
  - the changes (two lists, then one line during the sitting)
  - your steps by source account, with the next one large and copied and Sent it ticking and copying the next
  - netting explained once
  - the other person as one line
  - the live joint moves with who and when
  - the record (who, when, what each account got)
- **Delete:** Month's Payday section and three columns, the By account switch, the stage chip, "Planned amounts, not payments", and the person head's over line.
- **Tests:** ticking copies the next; the counts; netting once; the joint moves ready after both sends; the record sums.
- **Docs:** transfer-calculation-rules (presentation), the spec (Payday).
- **Verify:** s6, s7 and s13 on desktop as Ben, and iPhone SE and 17 as Ada.

### PR 15 · `sections/15-payday-month`: one live month and the shared desk
- **Build:** C10's "Did these go?" (Both went / Show them, confirmed later), "Who's sending?" at a desk with no person, Home's preview naming every step (if not done in PR 1), and "Move to your Spending" for moves.
- **Tests:** 7 days after the pay; the next pay landing first; a shared desk records the chosen person.
- **Docs:** the spec (Payday, Home).
- **Verify:** s6 (two months open: the question, never two sends), s7, and a desk with no person.

### PR 16 · `sections/16-plan-answer`: Plan's answer
- **Build:** §1.6 rows 1–6:
  - the answer per person
  - the changes line and rows
  - **Income in Plan**, with the impact (including the re-split of joint items)
  - Categories from a group's ⋯
  - Destination with Ben · Ada · Total
  - Dates' truth
  - no Total row
  - "Your items" on a phone
  - C11 on Payday
- **Move:** Settings' Pay & income and Categories into Plan (Settings keeps a link while PR 16 is new).
- **Tests:** the per-person answer; the re-split on an income change (§3 example 10); the Destination sums equal each pay.
- **Docs:** the spec (Plan, Settings).
- **Verify:** s6 (over), s9, s11; Income edit on desktop; iPhone as Ada.

### PR 17 · `sections/17-retire-check`: retire Looks right
- **Build:** `make-fit` (7 days before the first pay, only when over, opening Plan with the gap); the "anything new" exception line in payday week; Home's Plan row "fits · £X to spare" or "£X more than your pay".
- **Delete:** `WhatsChanged.tsx`, the switch, the check view, Looks right, its renewal side-effect, "Check <Month>'s plan" tasks, and `planChecks` (with a migration that ignores stored checks).
- **Tests:** `make-fit` timing and absence when it fits; renewals still asked by their own task only.
- **Docs:** the spec (Plan, Home's Plan row), recurring-bills rules (renewals), the copy guard.
- **Verify:** s6, s13, and the January-over state.

### PR 18 · `sections/18-try-it-engine`: Try it's engine (no UI)
- **Build:** `domain/tryIt.ts` (`simulateCuts`, `goalSeek`); plan changes with `untilMonth` (the editor gains "until <month>"); each person's fit; scenarios stored apart.
- **Tests:** §3 examples 8 and 9 exactly; a cut that would push one person over is funded by what they cut; end months return items to their old amounts.
- **Verify:** no screen changes beyond the editor's "until". Check that on desktop and iPhone SE.

### PR 19 · `sections/19-try-it`: Try it
- **Build:** Plan › Try it (We want… / If we cut…, ways to find it, what it does, Apply from <month>, Save, saved scenarios). "Make <Month> fit" opens it set to the gap.
- **Tests:** Apply writes ordinary changes that payday flags; Save touches nothing; Undo.
- **Docs:** the spec (Try it).
- **Verify:** desktop goal and what-if; iPhone 17 what-if; the January-over state through Make it fit.

### PR 20 · `sections/20-tidy`: dead code and docs sweep
- **Delete:** `MonthPage`, `MonthlyBudget`, `pages/month/*`, `MonthControl`, Review's rail leftovers, and dead CSS. Trim domain modules of unused exports.
- **Docs sweep:** the spec, card-tracker-rules, transfer-calculation-rules and recurring-monthly-budget-rules. Make sure every K9 word is in the copy guard.
- **Verify:** the full state matrix once more on desktop and phones.

---

## 6. Verification before every PR is raised

As `docs/home-build-plan.md` §6, unchanged:
- The local server is `npm run dev -- --port 5174 --strictPort --mode localonly`, with no sign-in and this device's storage only. **Never point a check at the live site.**
- **Seeds:**
  - `http://localhost:5174/scripts/baseline-seed.html` loads the Ada/Ben baseline.
  - The local review states load with `http://localhost:5174/docs/audit-6/tools/seed.html?state=sN&view=home`, which also sets the day.
  - Stage any day with `?today=YYYY-MM-DD`. Clear it with `?today=`.
- **Desktop (Claude in Chrome), required:**
  - Use a new tab in Claude's tab group, at 1440×900 and 1024×768.
  - Check the layout and padding, no clipping or sideways scroll (scroll with the wheel, then walk ancestors for `overflow: hidden`), every £ adding up on screen, the keyboard path, and a clean console.
- **Phone (Device Hub, the iOS Simulator), required:**
  - Use iPhone SE (3rd generation) and iPhone 17, and iPhone 17 Pro Max for PRs 8, 9, 14 and 16.
  - Set the device person with `localStorage.setItem('north.transferPerson','ada')` on the local origin when a PR needs Ada's view.
  - Check nothing sideways, 44px targets, the tab bar not covering content, and long lists scrolling to the last row.
  - Never attach to or reload a live-site tab in a simulator's Safari.

---

## 7. Decisions

Agreed with the user, 1–2 Dec 2026:

| # | Decision | Agreed |
| --- | --- | --- |
| C1 | The cut | Home · Spending · Plan. Work is flows, and each flow keeps its record |
| C2 | G4's lock on Set aside | Retired |
| C3 | Pay & income, and Categories | Move to Plan |
| C4 | The move into the Amex pot | Deferred, never scheduled. A Home task only for a closed bill, 7 days before due. Pots show after-move balances. The Amex pot is checked once, at Pay |
| C5 | Home's Amex row | One status line plus one row per bill |
| C6 | Automatic placements | Every one is reviewed (Placed for you), even once a bring-in script runs |
| C7 | Close's timing | From the 1st. A late row shows "Changed since closed · Close again" |
| C8 | Pot checks | Each person checks their own |
| C9 | The weekly figure | Only for a pot with spending this month or last |
| C10 | A payday step never ticked | Asked once after 7 days ("Did these go?"). Never a new send |
| C11 | The plan's verdict on payday | One exception line |
| C12 | The monthly "Looks right" | Retired. "Make <Month> fit" is the only plan task |
| C13 | What-ifs and goals | Plan › Try it, built last |
| F1 | The float | The Amex pot floats Waiting and Expecting back at Pay, so there's no buffer pay-back |
| F2 | Mine · some is going back | An answer with no amount. The net shows when the refund is linked |
| L1 | Lists | Scroll. Never "+N more" or "Show all" |
| L2 | Changes | Rows, never a sentence |

Decided while planning (defaults, so build to these):
- **Spare** runs to the next payday, not the calendar month end.
- **Ada edits** her own items. A joint item's edit shows its effect on both people before saving.
- **Who funds a what-if pot:** what each person cut, so nobody's spare changes.
- **The joint moves** are ready once both people have sent to Monzo Joint. Either of them can do them.

---

## 8. Out of scope

- **Automating the bring-in.** The design tolerates it: Placed for you grows (C6).
- **A bank feed for checks and payday ticks.**
- **Per-person sign-in.** "On this device" stays a preference.
- **Phone-first redesigns beyond the phone layouts in §1.** Each PR keeps the phone tidy and usable.

---

## 9. Carried forward

Work a PR left for a later one. The PR that does it removes the line. Add a line here whenever a PR defers something, naming the PR that picks it up.

- **PR 13** · Add **Trends ›** to Spending's header (left by PR 9, Trends doesn't exist until PR 13).
- **PR 12** · An earlier month's Spending page still shows the pot lines with today's balances for Bills and savings and the person's pots; make it Spending › <Month> with how each pot ended (left by PR 9, the record is PR 12's).
- **PR 13** · Add **Trends ›** to a pot page's Months, opening Trends on that pot (left by PR 10, Trends doesn't exist until PR 13).
- **PR 14** · Payday's **Next: check pots against Monzo** still shows on `monthStart`'s pots line (`potsMatched`: since the month's last payday tick, only pots ever checked); read `potChecks` instead, so it shows until the device person's pots are checked since payday (left by PR 11, the done card is rebuilt in PR 14).
