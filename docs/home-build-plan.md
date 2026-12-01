# Home from a clean sheet: design and PR build plan

**From:** audit 9, a pair review on 30 Nov – 1 Dec 2026 that asked what Home would be if we threw today's away. The session log, findings and wireframes are local working files. This plan uses the Ada/Ben fixtures and example figures only, because the repo is public.

**The goal:** open Home on any day of the month and know within five seconds whether we're OK and what to do next, if anything. Every number on Home adds up on the screen.

**Who builds it:** one agent, PR by PR, in order, without stopping between PRs. Sections 0 and 6 are the working rules. Sections 1–3 are the design and the model, section 4 maps it to today's code, and section 5 is the PR series.

---

## 0. How every PR is done

1. **Start clean.**
   - Run `git fetch`, then branch `home/<n>-<slug>` from `origin/main`.
   - If the previous PR hasn't merged, merge it first or stop.
   - If local `main` is stale or tracks files the remote untracked, run `git branch -f main origin/main` from another branch.
2. **Build.**
   - Domain first, with unit tests for every rule and edge case in §2 that this PR touches. Then the UI, with component tests (jsdom renders the phone layout, because it has no `matchMedia`).
   - Update the docs listed in the PR's row in the same PR.
   - Stay in scope. Note anything deferred in the PR body.
3. **Check locally:** `npx eslint src scripts && npx vitest run --exclude 'docs/**' && npm run build`.
   - Untracked audit tools under `docs/` break the bare `npm run check` locally. CI runs `npm run check` on a clean checkout.
4. **Verify the desktop in Chrome** (§6.1) and **the phone in Device Hub** (§6.2), for every state in the PR's verification row.
   - **Both are required before the PR is raised.** Fix what you find and re-check.
   - A PR that changes no screen says so and skips both.
5. **Raise the PR.**
   - Stage named paths only. Never `git add .`, `git add docs` or `.claude`.
   - Run `git status --short` and `git diff --stat` before committing, and stop on any unexpected deletion.
   - The title is "Home <n>: …". The body has: what changed; the decisions taken (§7); what was deferred; and **Checked**: a table of state × (desktop 1440, desktop 1024, iPhone SE, iPhone 17), with ✓ or what was fixed.
6. **Merge.**
   - Wait until `gh pr checks <n>` lists a run, then `gh pr checks <n> --watch`.
   - Merge with `gh pr merge <n> --squash --delete-branch` **only when every row says pass**. Never chain the merge after a pipe.
   - Then check that `main`'s CI passes, and start the next PR.

**Words:** Ada and Ben, example figures, British English, and the glossary in `docs/product-design-spec.md`. No real household names or figures go anywhere in the repo, PR bodies or screenshots.

---

## 1. What we're building

### 1.1 Principles

1. **A status only holds things we can finish.** It reads "✓ We're up to date" or "N things to do". Nothing that can't be ticked off (pace, a pot over) is ever in it, so it can always reach "up to date".
2. **Things we watch sit beside the status, with guidance.** Each comes with what to do to get back on track, or what happens if you don't: "Ahead of pace · about £48 a week keeps it on plan".
3. **One concept, one sum, shown once.** Every £ on Home is part of a sum that is visible on Home.
4. **"Now" is the month whose money is in.** Home turns to the next month when every one of that month's payday steps is ticked, not on the 1st.
5. **Upkeep isn't content.** Bring in, sort and check exist to make the answers trustworthy. On Home they appear only as tasks (when they're due) and as the freshness caption.

### 1.2 Layout

The order is the same on every day and every device. Only the contents change.

```
December                                                Tuesday 8 December        Coming up ›
┌ Status ───────────────────────────────────────────────────────────────────────────────────┐
│ ✓ We're up to date                                                                          │
│   Next: pay the November bill by Sat 19 Dec                                                 │
│  — or —                                                                                     │
│ 3 things to do   1 due in 3 days                                                            │
│ [You]           Review today's transactions · 15 new · 4 to sort, 11 to check   [ Review ]  │
│ [Either of you] Pay the November bill · £1,250.00 from the Amex pot · due Sat 19 Dec [Open] │
│ [Ben]           Answer 2 Amex questions · £64.98 · waiting since Sat 12 Dec        [ View ] │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
┌ Spending · December ──────────────────────────────── Amex brought in today · up to date to Mon 7 Dec ┐
│ Groceries                                                                  £109.60 left  │
│ ▓▓▓▓▓▓▓▓▓▓▓▓│▓▓▓▓▓░░░░░  Ahead of pace · about £48 a week keeps it on plan   £310.40 of £420.00 │
│ Going out                                                                  £220.00 left  │
│ ▓▓▓▓▓▓▓▓░░░│░░░░░░░░░░  On track · about £96 a week                        £160.00 of £380.00 │
└──────────────────────────────────────────────────────────────────────────────────────────┘
┌ Plan    ✓ December checked Mon 30 Nov · £20.00 unassigned                              › ┐
│ Payday  ✓ December funded · all 12 steps ticked Mon 30 Nov                             › │
│ Amex    · November bill covered · due Sat 19 Dec                                       › │
│           £1,250.00, all in the Amex pot                                                 │
│           December so far £1,026.75 = £702.35 in the Amex pot + £186.40 to move          │
│           + £73.02 to sort + £64.98 waiting                                              │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Desktop:** the sidebar, then one centred column (max 880px).
  - The cards are the status, then Spending, then the rows: `--surface`, `--border`, `--radius-lg`, 24px padding (20px on Spending), and 20px gaps.
  - Status titles are `--text-2xl`. Section headings are `--text-lg`. Figures are `--text-xl`. Meta is `--text-sm`, muted.
  - The first task's action is the only primary button on Home.
- **Phone:** the same order.
  - The status card is 16px padding with a `--text-xl` title.
  - Each task stacks: its owner chip and title, then the meta line, then, for the first task only, a full-width 44px button.
  - The other tasks are rows with a chevron.
  - In Spending, each pot is a name and figure, then the bar, then the guidance line.
  - Each row is one line: icon, name, short text, chevron (52px tall).
  - The tab bar is unchanged. The bespoke phone design comes after this series (§8). Here the phone layout only has to be clear, tidy and fully usable.
- **The header** is the month (h1 "Home, December") and today's date, with **Coming up ›** (a text button) at the right. There's no stage chip.

### 1.3 The status

- **Up to date** when no task is available now (§2.3): a check icon, "We're up to date", and under it the **Next** line. Next is the earliest task that isn't available yet or is due more than 7 days out: "Next: pay the November bill by Sat 19 Dec", "Next: close November on Thu 3 Dec", "Next: your January sends, when your pay lands Wed 30 Dec". With nothing ahead, there's no Next line.
- **N things to do** otherwise ("1 thing to do", "3 things to do"), then the tasks, ranked (§2.3).
- **The second line says how urgent it is**, from the first that applies:
  - "1 overdue"
  - "Both due tomorrow", "1 due today", "1 due in 3 days" (for anything due within 3 days)
  - "Your pay has landed" or "Ben's pay has landed", while a payday is under way
  - "Spending may be behind", when Bring in is a task

  It's amber (`--warning`) when something is overdue or due within 3 days, and muted otherwise.
- **The status is the household's:** it counts everyone's tasks. Each task carries an **owner chip**:
  - **You** for the device's person (filled pine)
  - **Either of you**
  - the other person's name (both of these in `--surface-selected`)

  On a shared device (§2.6) there's no "You": every chip is a name or Either of you. The device person's own tasks rank first at equal urgency.
- **The first task's action is primary.** The others are secondary buttons on desktop and chevron rows on phones. Actions open the task's work screen, except:
  - **Answer them** opens the go-through sheet over Home (as today).
  - A renewal's **Same price** answers in place, with Undo in a toast (as today). **New price** opens the Renewal sheet.
  - On the person's own device, their next payday step shows the step itself ("Send to Monzo Joint · £2,223.22") with **Copy £2,223.22** and **Sent it**. Sent it ticks the step with `nextStep` and copies the next amount, with Undo in a toast (the same functions as Payday).

### 1.4 Spending (things we watch)

- **The heading is "Spending · <now month>".**
  - At the right is the freshness caption: "Amex brought in today · up to date to Mon 7 Dec". The first part is the last import or up-to-date tick, and "up to date to" is the newest transaction's date.
  - When Bring in is a task (≥ 3 days, §2.3), the caption turns amber: "Only up to Tue 8 Dec · may be behind".
- **One block per Tracked pot** of the now month, in plan order, the same pots the verdict uses today (`monthSpending` rows with `kind === 'tracked'`). Each opens the pot's page.
  - **Name, and the figure:** "£109.60 left", or "£12.83 over" in `--critical`.
  - **A bar** of spent against planned (8px, `--surface-selected` track), with a 2px `--text` marker at today's share of the month (day ÷ days in month).
    - The fill is `--accent` when on track, `--warning` when ahead and `--critical` when over (100%).
    - When stale it's `--border-field` grey, with the marker at the newest transaction's day.
    - The bar has `role="img"` and an `aria-label` ("74% spent, 52% of the month gone").
  - **The guidance line,** coloured as the fill:
    - "On track · about £96 a week"
    - "Ahead of pace · about £48 a week keeps it on plan"
    - "Over · the buffer covers it when December closes" (or "…is £20.00 short of covering it" when the checked buffer can't, using the same rule as Can we afford)
    - when stale, "Looked on track on Tue 8 Dec" (muted)
  - **On desktop, at the right:** "£310.40 of £420.00 spent" (", to Tue 8 Dec" when stale).
- **"About £X a week"** = Left × 7 ÷ days left in the month, counting today, rounded to the pound. It's shown only while Left > 0 and the month isn't over.
- **The overlap (now turned early, before the 1st):** the figure is the new month's plan, "£420.00", with "for December, from Tue 1 Dec · + £18.20 left from November". That's because that's what's in the pot, and it's how Monzo reads.
  - The £18.20 is November's Left, still counting late November spend.
  - The bar is empty, and the guidance line is that sentence.
  - It adds up to the pot's In the pot when nothing is waiting to move: £438.20 = £420.00 + £18.20.
- **After Close, for 7 days:** a text button in the heading, "How November went ›", opens Month at November, which leads with its summary. The summary no longer leads Home.
- **No Tracked pots, or a first run:** no Spending section.

### 1.5 The rows (Plan, Payday, Amex)

Each row has an icon, its name, one line of state, its sum, and a chevron. The whole row opens its screen.

**Icons:**
- **✓** (`--accent` check circle) when done or fine.
- **!** (`--warning`) when it needs doing within the month start, is over, or is short near its due date.
- **·** (dashed muted circle) when it's under way or waiting on a date.

Words always go with the colour.

- **Plan:**
  - Its month is the month being started during the month-start window (`monthStartWindow`), otherwise the now month.
  - Its text, by case:
    - "December checked Mon 30 Nov" / "£20.00 unassigned" (✓)
    - "January · 2 changes since December · not checked yet" / "£22.00 unassigned" (!)
    - "Changed since you checked" (!)
    - the figure "£12.00 over" in `--critical`, while that month isn't funded yet (!)
  - Opens Plan at that month (What's changed when it isn't checked).
- **Payday:**
  - Its month is the month being funded: the next month once its first pay lands or a step is ticked, otherwise the now month.
  - Its text, by case:
    - "December funded" / "All 12 steps ticked Mon 30 Nov" (✓)
    - "January · 0 of 12 steps" / "Ben's pay landed today · Ada's lands Wed 30 Dec" (·)
    - "January · Ada 3 of 4 · Ben 0 of 3 · Either of you 0 of 5" (·)
    - "Set when your pay lands: Ben's salary has no payday" (!)
  - Opens Month › Payday at that month.
- **Amex:**
  - It shows the oldest unpaid bill (`homeBill`), then, when that one has closed, a second line for the open bill.
  - **Each line is the bill's sum, with only the parts that aren't £0:** "£1,250.00 = £1,020.00 in the Amex pot + £180.00 to move + £50.00 waiting", or "£1,250.00, all in the Amex pot".
  - **Covered** = closed, with To move and To sort both £0. Any Waiting and Expecting back is fronted by the buffer at Pay, and the line says so: "£1,250.00 = £1,180.00 in the Amex pot + £70.00 the buffer covers at Pay".
  - Its text, by case:
    - "November bill covered · due Sat 19 Dec" (✓)
    - "December bill so far · closes Thu 24 Dec" (·)
    - "November bill · £140.59 not in the Amex pot yet · due tomorrow" (!, when due within 7 days)
    - "November bill paid Fri 18 Dec" (✓, as a second line, for 7 days after the Pay tick)
  - Opens Spending › Review, or the bill's statement once it has closed.
  - **"In the Amex pot" on Home always means the bill's share.** The pot's total lives on Month, where its row now reads "£1,200.75 in the pot = November bill £1,020.00 + December so far £180.75" (§5, PR 5).

### 1.6 Gone from Home

These all go:
- the "Transfers is now Payday" note
- the stage chip
- **Start <Month>** (the card, ready chip, person boxes and Later)
- the Amex review route card
- **Just brought in**
- the verdict block and its freshness line
- **To do / Also to do**, the heads-ups, and the To do sheet's To do and Done lists
- the pot cards and the bill card
- **Can we afford…** (it stays on each pot's page)
- the Bills, Saving and Plan tiles
- **How did <Month> go?** as a card leading Home

Their jobs move as §1.3–1.5 say. Coming up stays, as its own sheet.

---

## 2. The model: `householdState`

There's one new pure module, `src/domain/householdState.ts`.

- It **stores nothing new** and reads only the rules that already exist. Home, the nav badge and the Bring in result read it.
- It never recomputes stage, settle, pace or payday rules.

### 2.1 Types (a sketch: adjust names to fit the code)

```ts
type Owner = { kind: 'person'; personId: string } | { kind: 'either' }
type TaskKind = 'review' | 'bring-in' | 'questions' | 'discuss' | 'final-export' | 'pay-bill' | 'pay-back'
  | 'amex-gap' | 'check-plan' | 'set-pay-dates' | 'send' | 'joint-moves' | 'check-pots' | 'close'
  | 'renewal' | 'review-accounts'
type HouseholdTask = {
  key: string; kind: TaskKind; owner: Owner
  title: string; meta: string
  /** Can be done from this day (YYYY-MM-DD); absent = now. */
  availableFrom?: string
  /** Due by (YYYY-MM-DD); absent = undated. */
  due?: string
  target: HomeTarget            // existing HomeTarget union, moved here
}
type HouseholdState = {
  month: string                 // now (§2.2)
  turnedEarly: boolean          // the next month is funded and today is before its 1st
  tasks: HouseholdTask[]        // available now and (undated or due ≤ 7 days), ranked (§2.3)
  upcoming: HouseholdTask[]     // the rest, soonest first: Next is upcoming[0]
  status: { upToDate: boolean; count: number; urgency?: { text: string; tone: 'warning' | 'neutral' } }
  spending?: { month: string; fresh: { text: string; stale: boolean }; pots: SpendingPot[]; wentLink?: string }
  rows: { plan: HomeRow; payday: HomeRow; amex: HomeRow }
}
function householdState(document: BudgetDocument, today: string, person: string /* personId | 'both' */): HouseholdState
function homeBadge(state: HouseholdState, person: string): number   // §2.6
```

### 2.2 Now

- `nowMonth(document, today)`: the next month if every one of its payday steps is ticked (`paydayPlans` + `personProgress` + `householdProgress`, all done, total > 0); otherwise the calendar month.
- `turnedEarly` is true when that's the next month and today is still in the calendar month.
- **Spending** uses the now month. During `turnedEarly`, it uses the overlap form (§1.4).

### 2.3 Tasks

Each task comes from an existing rule. "Available" means it can be done today. A task is in `tasks` when it's available and either undated or due within 7 days (`TASK_DUE_DAYS = 7`). Otherwise it's in `upcoming`.

| Kind | Owner | Available | Due | Title (meta) | Source |
| --- | --- | --- | --- | --- | --- |
| review | Either | `reviewFlow` has a step other than Bring in and Waiting with work | — | By its landing step: "Review today's transactions" (15 new · 4 to sort, 11 to check), "Check 2 refunds", "Move £186.40 into the Amex pot" (3 transactions sorted since the last move), "Check the Amex pot" | `reviewFlow`, `toMove` |
| bring-in | Either | no import or up-to-date tick within `BRING_IN_AFTER_DAYS` (3) | — | "Bring in Amex transactions" (Last brought in Wed 9 Dec, 5 days ago) | `reviewFlow.bringIn.fresh` |
| questions | that person | a Waiting group "Ask <person>" | — | "Answer 2 Amex questions" (£64.98 · waiting since Sat 12 Dec) | `transactionsWaiting` |
| discuss | Either | a Waiting group "To discuss" | — | "Talk through 2 Amex rows" (£40.00 · waiting since …) | `transactionsWaiting` |
| final-export | Either | a closed bill not complete | its due date | "Bring in the final November export" | `homeMonths` final-export |
| pay-bill | Either | the bill has closed and is ready to pay, or its due date is within 7 days | its due date | "Pay the November bill" (£1,250.00 from the Amex pot · due Sat 19 Dec; or "£140.59 to move first") | `statementSummary`, `billSum` |
| pay-back | Either | fronted rows sorted since Pay | — | "Pay the buffer back" (£88.00 · for the November bill) | `frontsOwed` |
| amex-gap | Either | the Amex pot check shows extra or short | — | "Move £5.80 extra out of the Amex pot", "The Amex pot is £9.20 short" | `setAsideCheck` |
| check-plan | Either | the month-start window is open and the plan line isn't done | the first pay-landing date of that month | "Check January's plan" (2 changes since December · Car insurance renews 14 Jan · £12.00 over) | `monthStart` plan line, `planChanges` |
| set-pay-dates | Either | the month-start window is open and a salary has no payday | — | "Set when your pay lands" (Ben's salary has no payday) | `monthStart` payday line |
| send | that person | that person's pay for the month has landed, or any of their steps is ticked | the landing date | Own device: their next step, "Send to Monzo Joint · £2,223.22" (1 of 4 January steps · then Monzo Joint Savings £518.98 …). Others: "Send January's money" (4 steps · £4,172.26) | `paydayPlans`, `nextStep`, `paydayArrivals` |
| joint-moves | Either | the household steps aren't all ticked and at least one isn't waiting | the landing date | "Move January's money into the joint pots" (5 moves · £4,366.64) | `householdProgress`, `waitingSteps` |
| check-pots | Either | the month's payday is all ticked and `potsMatched` isn't all matched | — | "Check pots against Monzo" (1 of 5 checked since payday · Groceries looks off) | `potsMatched` |
| close | Either | `closeMonthPlan` can close (from the 3rd, postings in) | — | "Close November" (Going out £9.40 over to cover · 2 waiting will count once sorted) | `closeMonthPlan` |
| renewal | Either | unanswered and in its reminder window, and not answered by Looks right (§2.7) | its renewal date | "Has Breakdown cover's price changed?" (Renews 6 Jan · £1,395.60 a year · Card · Amex) | `renewalsInView` |
| review-accounts | Either | `paydayPlans.needsReview` | — | "2 accounts need review" | `paydayPlans` |

**Rank:**
1. Overdue first.
2. Then due within 3 days.
3. Then tasks that unblock someone else: `send` steps that others wait for, then `questions`.
4. Then due within 7 days, by date.
5. Then undated.

Ties go to the device person's own tasks, then Either, then others, then the order of the table. The badge, the status count and the list all read the same `tasks`.

**Not tasks:**
- a pot ahead or over (that's Spending)
- the plan being over for a month that's already funded
- Close before it can happen (that's upcoming)
- the month summary

### 2.4 Status

- `upToDate = tasks.length === 0`, and `count = tasks.length`.
- `urgency` is the first that applies: "N overdue", the due-soon phrasing ("Both due tomorrow", "1 due today", "1 due in 3 days"), "<Name>'s pay has landed" or "Your pay has landed" (a `send` task exists), or "Spending may be behind" (a `bring-in` task exists).
  - The tone is `warning` for overdue or within 3 days, and `neutral` otherwise.
- **Next** (shown only when up to date) is `upcoming[0]`, phrased "Next: <title, lower-case first word> <by|on|when> <date>".

### 2.5 Spending and rows

- **`SpendingPot`:**
  ```ts
  { potId, name,
    figure: { pence, kind: 'left' | 'over' | 'overlap' },
    spentPence, plannedPence, markerShare, tone: 'on-track' | 'ahead' | 'over' | 'stale',
    guidance: string, weeklyPence?: number, carriedFromPence?: number }
  ```
  - `weeklyPace(leftPence, month, today)` lives in `potSum.ts` beside `weekFigures`.
  - "Over" covered-or-short reuses `affordCheck`'s `over.buffer` logic. Extract it as a shared `bufferCovers(document, month, potId, today)` rather than call the sheet's API.
- **`HomeRow`:** `{ state: 'ok' | 'warn' | 'wait', title, lines: string[], target }`. The Amex lines are built from `billSum` parts only. Write the sentence builder once (`billSentence(sum)`) and test it so it can never leave a part out.

### 2.6 Whose Home and the badge

- **The device's person** is `north.transferPerson`: a person id, or `both`. Payday's phone switch already writes it.
- **Settings › Account & sync** gets "On this device: Ada · Ben · Both of us", which writes the same key. It's unset on a new device, which means `both`.
- **The nav badge** is `homeBadge(state, person)`: the number of `tasks` owned by that person or Either, that are undated or due within 3 days. With `both`, it's every task that's undated or due within 3 days. No badge at 0.

### 2.7 Rule fixes that ship first (PR 1)

- **Coming up's plan row** uses `planChanges` (pairs replaced items, folds tidy-ups) instead of its own diff by item id: "January plan: 2 changes". Today it can list replaced items as new.
- **Looks right answers the month's renewals.** `checkPlan` records Same price for each of the month's unanswered renewals (`answerRenewal`). Undo restores both the check and the answers. A renewal is then never asked twice.
- **The tidy-up line** in What's changed doesn't repeat "Was <pot>" when an item's name and pot both changed. It reads "Was Spending · Monzo Joint", not "Was Spending · Was Spending · Monzo Joint".

---

## 3. Worked examples (Ada and Ben, example figures)

In these, Ada's device is a desktop (`person = ada`) and Ben's is a phone (`person = ben`).

**1 · Tue 8 Dec, a quiet day.** December was funded on Mon 30 Nov and November was closed Thu 3 Dec. The November bill is £1,250.00, all in the Amex pot, due Sat 19 Dec. Brought in today.
- **Status:** "✓ We're up to date", "Next: pay the November bill by Sat 19 Dec". Badge: none.
- **Spending** (up to date to Mon 7 Dec):
  - Groceries £311.60 left, £108.40 of £420.00, "On track · about £91 a week"
  - Going out £304.00 left, £76.00 of £380.00, "On track · about £89 a week"
- **Rows:**
  - Plan ✓ "December checked Mon 30 Nov · £20.00 unassigned"
  - Payday ✓ "December funded"
  - Amex ✓ "November bill covered · pay by Sat 19 Dec", "£1,250.00, all in the Amex pot", "December so far £412.30, all in the Amex pot · closes Thu 24 Dec"

**2 · Wed 16 Dec, just after a bring-in.**
- **Status:** "3 things to do · 1 due in 3 days". On Ada's desktop:
  - [You] Review today's transactions (15 new · 4 to sort, 11 to check) — **Review**
  - [Either of you] Pay the November bill (£1,250.00 from the Amex pot · due Sat 19 Dec)
  - [Ben] Answer 2 Amex questions (£64.98 · waiting since Sat 12 Dec)

  On Ben's phone, his questions come first, with **Answer them**. Badge: Ada 2, Ben 2.
- **Spending:** Groceries £109.60 left (£310.40 of £420.00, day 16 of 31): "Ahead of pace · about £48 a week keeps it on plan".
- **Amex:** "December so far £1,026.75 = £702.35 in the Amex pot + £186.40 to move + £73.02 to sort + £64.98 waiting".

**3 · Thu 24 Dec, payday.** Ben's pay landed today and Ada's lands Wed 30 Dec. The January plan has 2 changes and isn't checked.
- **Status:** "2 things to do · Ben's pay has landed" (Ada's desktop):
  - [Either of you] Check January's plan — **Check January**
  - [Ben] Send January's money (3 steps · £3,764.25)

  Then, as upcoming: "Next: your January sends, when your pay lands Wed 30 Dec".
- **On Ben's phone:** [You] "Send to Monzo Joint · £1,796.27", "1 of 3 January steps · then Monzo Joint Savings £718.48 and your Spending £1,249.50", with **Copy £1,796.27** and **Sent it**.
- **Spending** stays December (January isn't funded).
- **Rows:**
  - Plan ! "January · 2 changes since December · not checked yet"
  - Payday · "January · 0 of 12 steps · Ben's pay landed today · Ada's lands Wed 30 Dec"

**4 · Fri 18 Dec, a pot over and the bill due tomorrow.**
- **Status:** "2 things to do · Both due tomorrow":
  - Move £140.59 into the Amex pot (so the November bill is all in the pot before it's due) — **Move it**
  - Pay the November bill (£1,250.00 from the Amex pot · due tomorrow, Sat 19 Dec)
- **Spending:** Groceries "£12.83 over" (red) with "Over · the buffer covers it when December closes". **It's not a task.**
- **Amex:** ! "November bill · £140.59 not in the Amex pot yet · due tomorrow", "£1,250.00 = £1,109.41 in the Amex pot + £140.59 to move".

**5 · Mon 14 Dec, not up to date.** Last brought in Wed 9 Dec.
- **Status:** "2 things to do · Spending may be behind":
  - Bring in Amex transactions (Last brought in Wed 9 Dec, 5 days ago) — **Bring in**
  - Pay the November bill (… due Sat 19 Dec)
- **Spending:** the caption reads "Only up to Tue 8 Dec · may be behind". The bars are grey, and each guidance line reads "Looked on track on Tue 8 Dec".

**Overlap · Mon 30 Nov, after December's payday is all ticked.**
- Home is "December".
- **Spending · December:** Groceries "£420.00", "for December, from Tue 1 Dec · + £18.20 left from November".
- **Rows:** Payday ✓ "December funded"; Plan ✓ "December checked Mon 30 Nov".
- No November figure leads, and November's "£12.00 over" plan isn't a task, because November is funded.

---

## 4. Keep, change, delete (today's code)

| Code | Verdict | Where it goes |
| --- | --- | --- |
| `src/pages/Home.tsx`, `Home.css`, `Home.test.tsx` | **Change** (rewrite) | Status (PR 3), Spending (PR 4) and rows (PR 5). The renewal sheet, go-through sheet and toasts stay wired |
| `src/domain/homeInbox.ts`, `homeInbox.test.ts` | **Delete** (PR 7) | Coming up becomes `domain/comingUp.ts`. The verdict becomes `domain/verdict.ts` (Bring in's result uses it). `HomeTarget` moves to `householdState.ts`. Everything else is replaced by `householdState` |
| `src/pages/StartMonthCard.tsx`, `.css`, `startMonthView.tsx` | **Delete** (PR 3) | Its lines are tasks and rows |
| `src/domain/monthStart.ts` | **Keep**, then trim (PR 7) | `householdState` reads its plan, payday and pots lines and its window. Month's `PotsMatchSheet` still uses it. `people` and `later` go if unused |
| `ReviewRouteCard`, `JustBroughtIn`, `TodoSheet` (inside Home.tsx) | **Delete** (PR 3) | `TodoSheet` becomes `ComingUpSheet` (Coming up only) |
| `src/pages/WhatMoved.tsx`, `.css` | **Delete** (PR 1) | — |
| `HomeCard` (pot and bill cards), Home's `StatStrip` use | **Delete** (PRs 4 and 5) | `StatStrip`/`StatTile` stay for `PotBills` and the gallery |
| `MonthSummaryCard` | **Keep** | It leaves Home (PR 4) and stays on Month |
| `AffordSheet`, `affordText.ts` | **Keep** on the pot page | Home's button goes (PR 4). Delete `canAskAfford` if nothing else uses it |
| `Freshness.tsx` (`FreshnessLine`) | **Keep** | Month and Spending use it. Home's caption is built by `householdState` |
| `BroughtInLines` | **Keep** | Bring in's result |
| `GoThroughSheet`, `RenewalSheet` | **Keep** | Opened from tasks |
| `src/state/navCounts.ts` | **Change** (PR 3, then PR 6) | `homeBadge`, using the device's person |
| `src/state/startFrom.ts`, `StartMonthBack.tsx`, `northStartMonth` in `App.tsx`, `PlanPage`, `WhatsChanged` | **Change** (PR 7) | A page opened from a Home task shows "← Home" (history state `northFromHome`). Looks right goes back to Home, so the status shows the next task. The "next: payday" chaining goes |
| `src/state/transferPerson.ts` | **Keep** | It's also written from Settings (PR 6) |
| `SettingsPage` › Account & sync | **Change** (PR 6) | "On this device: Ada · Ben · Both of us" |
| `planChanges.ts`, `WhatsChanged.tsx`, `recurringBills.ts` | **Change** (PR 1) | The §2.7 fixes |
| `BringInSheet.tsx` | **Change** (PR 7) | The verdict from `domain/verdict.ts` |
| `monthStages.ts` (`homeMonths`) | **Keep** | It's the source for the settle, final-export, gap, pay-back and close tasks |
| `MonthPage` (`PotsSection`) | **Change** (PR 5) | The Amex pot row's "= November bill … + December so far …" |
| `src/copy.vocabulary.test.ts` | **Change** (PR 3) | Allow "We're up to date". The rule against "you're both up to date" stays. Retire "Also to do" and "Start <Month>" from screens |
| `docs/product-design-spec.md` | **Change** (each PR) | §Home is rewritten. §Starting the month is marked superseded by Home's status (the model sections stay). The glossary: Verdict retired, and Up to date / Status / Things to do added. Tone: the status line is the one first-person-plural headline (it amends audit 3 D11) |
| `docs/card-tracker-rules.md` | **Change** (PRs 4–5) | "Home month cards" and "Bill and pot sums › Home's verdict and pot cards" describe the Spending section and the Amex row |

---

## 5. The PR series

The order puts the most friction first, and each PR ships on its own. The branches are `home/<n>-<slug>`.

### PR 1 · `home/1-wrong-rules`: the rules North gets wrong today
- The §2.7 fixes: Coming up's plan row uses `planChanges`; Looks right answers the month's renewals; the tidy-up line.
- Delete the "Transfers is now Payday" note (`WhatMoved`).
- **Tests:**
  - `planChanges`-driven Coming up with a replaced item (same name and pot, new id)
  - Looks right then Undo restores the renewal answers
  - the tidy-up line when the name and pot both changed
- **Docs:** spec (Coming up, What's changed), recurring-bills-rules (renewals answered by Looks right).
- **Verify:**
  - Desktop: Plan › What's changed on the s6 seed, and Home's To do sheet → Coming up.
  - Phone: the same screens on iPhone SE.

### PR 2 · `home/2-household-state`: the model (no UI)
- Build `householdState.ts`, with `nowMonth`, tasks, rank, status, Spending, the rows, `homeBadge`, `weeklyPace`, `billSentence` and `bufferCovers` (§2).
- **Unit tests** for every task row in §2.3 (available, due, owner), the rank, the urgency line, Next, the overlap, staleness, and the five §3 examples end to end.
- **Property tests:**
  - every Amex sentence sums to the bill
  - an overlap pot's figure plus last month's Left equals its In the pot (with nothing waiting)
  - the badge is never more than the task count
- **Review states (local, untracked):** add the missing states to `docs/audit-9/tools/states.test.ts`, following `docs/audit-8/tools/states.test.ts`:
  - **s11** · Tue 8 Dec, up to date
  - **s12** · Fri 18 Dec, Groceries over and £140.59 to move on the November bill
  - **s13** · Thu 24 Dec, Ben's pay landed, Ada's not, January not checked

  Write them beside s1–s10 and add their days to the seed page's map. Don't commit them.
- **Verify:** no screen changes, so the Chrome and Device Hub checks are skipped. Say so in the PR body.

### PR 3 · `home/3-status`: the status and tasks replace Start, the review card and To do
- Home's top becomes the status card (§1.3), driven by `householdState`.
- **Owner chips** use names (and "You" once PR 6 lands). Show the device person's own tasks first once PR 6 lands; until then, show names on every chip.
- **The Coming up ›** header button opens `ComingUpSheet`.
- **Delete:** Start <Month> (`StartMonthCard`, `startMonthView`, CSS, tests), `ReviewRouteCard`, `JustBroughtIn`, the verdict block, To do / Also to do, the heads-ups, and the To do sheet's To do and Done lists.
- The nav badge uses `homeBadge` (person = `both` until PR 6).
- **For now,** the pot cards, the bill card, Can we afford… and the tiles stay below the status.
- **Docs:** the spec's §Home status, §Starting the month (marked superseded), the glossary and the copy guard.
- **Verify** (desktop 1440 and 1024, iPhone SE and iPhone 17), on every state: baseline `?today=2026-11-10` (after a bring-in), baseline `2026-11-17` (stale), s6, s7, s8, s10, s11, s12 and s13.

### PR 4 · `home/4-spending`: Spending replaces the verdict and pot cards
- **Build:** the Spending section (§1.4), with the bar and today marker, weekly guidance, over with the buffer, staleness, the overlap form, and "How <Month> went ›" after Close.
- **The now month drives Home's header,** so "December" shows on 30 Nov once funded.
- **Delete:** the pot cards, Can we afford… on Home, and the month summary leading Home (`summaryMonth`'s Home use).
- **Docs:** the spec's §Home Spending, and card-tracker-rules "Home month cards".
- **Verify:** as PR 3, plus an overlap state (s9: payday ticked, before the 1st, or `?today=2026-11-30` on s8 if it fits).

### PR 5 · `home/5-rows`: the Plan, Payday and Amex rows replace the bill card and tiles
- **Build:** the three rows (§1.5), with the Amex `billSentence`, Covered and the buffer, and a second bill line.
- **Delete:** the bill card, and the Bills, Saving and Plan tiles.
- **On Month,** the Amex pot row gets "= November bill … + December so far …" (A5 on Month).
- **Docs:** the spec's §Home rows and §Month Pots (the Amex row), and card-tracker-rules "Bill and pot sums".
- **Verify:** as PR 3, plus Month › Pots (the Amex row) on s10.

### PR 6 · `home/6-whose-home`: "You", your tasks first, and your own payday step
- **Build:**
  - "On this device" in Settings › Account & sync.
  - Home reads `north.transferPerson`: the **You** chip, your own tasks first, and a person-specific badge.
  - On your own device, your next payday step shows inline with **Copy** and **Sent it** (tick, copy the next amount, Undo), using Payday's functions.
- **Tests:** Ada's device vs Ben's device vs `both`, on s7 and s13. Sent it then Undo restores the tick exactly (`restoreStepTick`).
- **Docs:** the spec's §Home, §Settings and §Month › Payday (the shared preference).
- **Verify:** s7 and s13 on desktop as Ada, and on iPhone SE and iPhone 17 as Ben (set "On this device" first).

### PR 7 · `home/7-tidy`: back links, dead code, docs sweep
- **Back links:** replace `StartFrom`/`StartMonthBack` with "← Home" (`northFromHome`). Looks right then returns to Home.
- **Delete** `homeInbox.ts` (keep `comingUp.ts` and `verdict.ts`). Trim `monthStart` of unused `people` and `later`. Remove dead CSS.
- **Docs sweep:** the spec, card-tracker-rules and transfer-calculation-rules (Home mentions).
- **Verify:** Plan, Month and Settings opened from a Home task show "← Home" and go back. Run the full state matrix once more on desktop and phones.

---

## 6. Verification before every PR is raised

The local server is `npm run dev -- --port 5174 --strictPort --mode localonly`. It's the `.claude/launch.json` config "North Planner (local storage, no sign-in)", and it's often already running. It has no sign-in and uses this device's storage only. **Never point a check at the live site.**

**Seeds:**
- `http://localhost:5174/scripts/baseline-seed.html` loads the Ada/Ben baseline.
- The local review states load with `http://localhost:5174/docs/audit-6/tools/seed.html?state=sN&view=home`, which also sets the day.
- Stage any other day with `?today=YYYY-MM-DD`. It's stored, so open `?today=` to clear it afterwards.

### 6.1 Desktop: Claude in Chrome (required)

1. Load the Chrome tools in one ToolSearch call. Call `tabs_context_mcp`, then open **a new tab** in Claude's tab group. Don't use the user's tabs.
2. For each state in the PR's row: seed, stage the day, and open Home (and any other screen the PR changed).
3. **Check at 1440×900 and 1024×768.** If `resize_window` doesn't take, write a same-origin `<iframe>` at the exact size into the tab with `javascript_tool` (storage is shared, so the seed and day carry over), and rebuild it after a source edit. 1024 also checks the collapsed sidebar.
4. **What to check, with screenshots** (save to the scratchpad, never commit them):
   - **Layout and padding** match §1.2: 24px card padding (20px on Spending), 20px between cards, the 880px column centred, chips and buttons aligned to the task text, nothing touching a card edge, and figures right-aligned and tabular.
   - **No clipping or sideways scroll.** Scroll the page with the **wheel** (the computer tool's `scroll`), not `scrollIntoView`. Then walk the ancestors of each new block for `overflow: hidden` with `scrollHeight > clientHeight`.
   - **One primary button** on Home. Colours carry words. Red only for over, amber only for pace or due.
   - **Every £ on Home adds up on the screen.** Check each Amex sentence and each overlap line by hand.
   - **The keyboard:** Tab reaches every task action and row in order, the focus ring shows, and J/K navigation still works where lists use it.
   - **The console:** `read_console_messages` with a pattern for errors shows none.
5. Fix, rebuild, and re-check until clean. Record the matrix for the PR body.

### 6.2 Phone: Device Hub, the iOS Simulator (required)

Xcode's DeviceHub replaces Simulator.app. Use `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl …`. Find the devices with `xcrun simctl list devices available`.

1. **Use iPhone SE (3rd generation)** (375 wide, the smallest) and **iPhone 17**. Use **iPhone 17 Pro Max** too for PRs 3–5. Boot what isn't booted (`simctl boot <udid>`).
2. Open the seed, then the state, in the simulator's Safari: `simctl openurl <udid> "http://localhost:5174/docs/audit-6/tools/seed.html?state=s11&view=home"`.
   - Never attach to or reload a `north.nicklittle.co` tab that may be open in a simulator's Safari.
3. Take a screenshot with `simctl io <udid> screenshot <scratchpad>/<n>-<state>-<device>.png`, then **look at it** (Read the PNG).
4. **What to check:**
   - nothing sideways
   - tap targets of at least 44px (task buttons 44px, rows 52px)
   - the status, tasks and Spending readable at the default text size
   - chips wrap cleanly with long titles
   - the tab bar and the home indicator don't cover content
   - the first task's full-width button is reachable
   - the page scrolls to the last row

   If a check needs interaction (scrolling a long page, opening a sheet), use Xcode's `DeviceInteraction` tools where they're available. Otherwise stage a shorter state and note it.
5. Fix and re-check until clean. Record the matrix for the PR body.

---

## 7. Decisions

Agreed with the user, 1 Dec 2026:

| # | Decision | Agreed |
| --- | --- | --- |
| D1 | Direction | A · one answer: status, Spending, rows |
| D2 | Who owns household tasks (the review, plan check, renewals, Close, Pay) | Either of you: shown to both, with the device person's own tasks first |
| D3 | Whose Home on a device | Payday's per-device person (`north.transferPerson`), plus "On this device" in Settings. Unset means Both |
| D4 | Renewals asked twice | Looks right answers the month's renewals as Same price, with Undo |
| D5 | The Bills and Saving tiles | Off Home (Month keeps them) |
| D6 | How did <Month> go? | One tap from Spending's heading for a week after Close |
| D7 | When staleness changes the status | 3 days, the existing `BRING_IN_AFTER_DAYS` |
| D8 | The To do sheet | Retired. Coming up is its own sheet from the header |
| D9 | The nav badge | My tasks (and Either's) that are undated or due within 3 days |
| S1 | The status | The household's: "We're up to date" or "N things to do", with the tasks underneath and owner chips |
| S2 | When a dated task joins | Within 7 days of its due date. Before that it's Next |
| S3 | Order | The status, then Spending, then the rows, on desktop and phone |
| S4 | Pace wording | "about £X a week keeps it on plan" when ahead, "about £X a week" when on track |

Decided while planning (defaults, so build to these):
- **Owner of To discuss rows:** Either of you.
- **Pay the bill joins early:** once the bill has closed and is ready to pay, the task is available, but it only enters the status within 7 days of the due date. Until then it's Next.
- **Over isn't a task,** unless the checked buffer can't cover it. Then it's an Either task: "Groceries is £12.83 over and the buffer is £5.00 short", opening the pot's page.

---

## 8. Out of scope

- **The other tabs** (Month, Plan, Spending, Settings) are a later audit.
- **A bespoke phone design** comes after this series. Here the phone has the same blocks, tidy and usable.
- **Automating Bring in.** The design already tolerates it: a fresh import simply removes the Bring in task.
- **Per-person sign-in.** "On this device" is a preference, not an identity.
