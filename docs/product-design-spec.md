# North Planner: product, brand and interface specification

**Audience:** future developers, designers and coding agents.

This is the shared direction for new work and a description of the current interface. The financial contracts in [recurring and monthly budget rules](recurring-monthly-budget-rules.md) and [transfer calculation rules](transfer-calculation-rules.md) govern the detailed behavior. When changing behavior, update the relevant contract and this guide together. Where this guide says **Direction**, it describes a goal for future work, not a claim that every existing screen meets it.

## Purpose and product principles

North helps our household make a coherent recurring budget, understand how its members fund it, and work out where money needs to be allocated each month. It supports two frequent jobs: adjusting a plan as life changes, and checking the resulting funding and pot movements. The intended audience is our household; make common routines efficient and understandable for the people actually using them.

North should feel **calm, practical and reassuring**. It should be credible without feeling like a banking dashboard or a game. Favor a clear answer and a useful next action over decoration, persuasive messaging or unexplained numbers.

- **Make money legible.** Name the amount, person, destination and period; preserve pennies where they matter. Show the difference between what is planned, what is allocated and what remains.
- **Expose consequences before commitment.** Make the months affected by an edit and its financial impact visible before saving. Shared names, accounts, pots and categories can affect all months.
- **Be honest about uncertainty.** Mark incomplete allocations and save failures clearly. Transfer instructions are derived planning information; they are not proof of payment or an instruction to move money from a known source.
- **Support both overview and detail.** Put the immediate decision first; reveal contribution breakdowns, calculations and less common settings when needed. Keep the user's place when returning.
- **Fit the device and the task.** Desktop supports comparison across a wider workspace. Mobile prioritizes scanning, touch and one task at a time. Both must preserve the same underlying financial meaning.
- **Respect attention.** Use restrained surfaces and familiar controls; emphasize exceptional states with words as well as color. Do not add celebratory or alarming language to routine financial work.

## Product model and journeys

A household has a name and adults. Setup must be complete before using the budget. Income, categories, accounts and pots supply context for budget items; account ownership and the person funding an item are distinct. A new budget starts empty.

The selected calendar month resolves the applicable saved budget and income. An edit can affect the selected month and subsequent months up to the next relevant saved boundary. Earlier months remain editable. Plan and Payday use the same resolved data. The dedicated rule documents define inheritance, rounding, incomplete allocations, migration and exceptions; do not reconstruct those rules from a screen.

1. **Set up:** name the household and adults, then add income and budget structure as needed. Clearly explain missing or invalid information and how to correct it.
2. **Plan:** choose a month, understand the budget balance and effective date, find items by browsing or searching, and add or edit them. Show affected months and any relevant impact before save, then give clear feedback.
3. **Understand funding:** inspect each person's position and destination totals. Account funding already includes its pot allocations; pot movements are subsequent allocations, not additional contributions. Explanations must preserve that distinction.
4. **Maintain shared structure:** manage accounts, pots and categories with clear all-month implications. Confirm consequential removal and explain dependencies.
5. **Recover:** communicate local/cloud save status and conflicts; make a failure visible and provide a clear next step. Do not imply that an unsaved change is safely stored.

## Visual identity

The interface is quiet and functional: deep pine navigation and primary actions, a warm cream canvas, soft off-white surfaces, muted green-gray secondary text, fine borders and modest rounding. All values are tokens in the `:root` block of `src/styles.css`; `styles.tokens.test.ts` keeps raw values out of every other rule and stylesheet, and `styles.contrast.test.ts` checks the combinations below.

New and touched code uses the **semantic tokens**. The palette names stay as their source values.

| Role | Semantic token | Palette token | Value |
| --- | --- | --- | --- |
| Page background | `--bg` | `--cream` | `#f3eedf` |
| Surface (cards) | `--surface` | `--card` | `#fbf8ef` |
| Sunken surface | `--surface-sunken` | `--surface-subtle` | `#f5f7f2` |
| Selected / subtle selection | `--surface-selected` | `--soft-fern` | `#e7e9dc` |
| Main text | `--text` | `--charcoal` | `#29312a` |
| Secondary text | `--text-muted` | `--muted` | `#59665a` |
| Primary, navigation, links, positive | `--accent`, `--positive` | `--pine` | `#203e32` |
| Divider | `--border` | `--line` | `#d6d2c3` |
| Field edge (inputs, selects, textareas) | `--border-field` | — | `#80887a` (3.2–3.7:1) |
| Over / error | `--critical`, `--critical-bg` | `--status-error`, `--status-error-bg` | `#a54232`, `#fbf0ed` |
| Pace / needs review | `--warning`, `--warning-bg` | `--status-review`, `--status-review-bg` | `#8a5a14`, `#fff3db` |
| Focus ring | `--focus` (`--focus-on-pine` on pine) | `--pine` (`--cream`) | |

Red marks only an amount that is over; amber only pace and needs-review. Never rely on colour alone: always a word too.

**Type.** Manrope (variable, 400–800) with system sans-serif fallbacks; tabular numerals everywhere. Sizes are `--text-xs` 12 (eyebrow labels, picker captions), `--text-sm` 13 (meta), `--text-md` 14 (body, rows, buttons), `--text-lg` 16 (section headings), `--text-xl` 20 (key figures) and `--text-2xl` 28 (page titles); the 42px display size is for the setup wizard only. **Three weights:** `--weight-regular` 400, `--weight-medium` 600 and `--weight-bold` 700. Only the `north.` wordmark may use 800. Use hierarchy, weight, whitespace and alignment to distinguish headings, labels and amounts, and don't treat the font download as a prerequisite for legibility. Small secondary copy must remain readable at enlarged text sizes.

**Space, size and shape.** Spacing is `--space-1` to `--space-7` (4, 8, 12, 16, 24, 32, 48). Inputs, selects and buttons share one height, `--control-h`: 36px on desktop and 44px (`--control-h-touch`) in the phone layout. List rows use `--row-h` (44px, 56px on phones). Radii are `--radius-sm` 4 (keys), `--radius-md` 8 (controls), `--radius-lg` 12 (cards) and pill. Use subtle shadows sparingly.

**Focus.** One ring everywhere: `outline: 2px solid` the focus colour with a 2px offset, or `-2px` inside rows and tables where an outside ring would clip. On pine surfaces (the sidebar, the phone header and tab bar) the ring is cream. Never remove an outline without a replacement; the only exceptions are elements focused by script (`h1`, the error summary, `tabindex="-1"` regions).

**Links and text buttons** are pine at the medium weight with no underline, underlined on hover. Destructive text actions keep the error colour.

Lucide line icons support labels and actions; icons alone require accessible names. The compact desktop sidebar can reveal the `north.` wordmark when expanded. There is no separate logo, illustration or photography system established here.

## Interface patterns

### Navigation and layout

The app has three destinations, **Home · Spending · Plan**, plus **Settings**. Home is what to do; Spending is the evidence (the pots, the Amex, the months); Plan is the intent (the plan, Income). Work is a **flow** opened from Home's tasks and rows, or a section's one exception line: **Sort**, **Payday** and **Check pots**, each one page that becomes its own record. A month ends by itself: there's no Close. Opening the app lands on Home. Spending opens at Home's now month and Plan at the month Home's Plan row shows, not the calendar month; a link that names a month keeps it. URLs take the form (`view=home|spending|plan|settings|flow`, with `month`; `section` for Spending › Amex (`amex` or `transactions`: the record; `statements`: Paid bills and a bill's page) or a Settings area; `pot` (the Amex pot's page) and `statement` on Spending; `flow` (`sort`, `payday`, `check`) and `person` on a flow; and `planDestination` on Plan); older links are rewritten in place to it. A link to a screen that's gone lands where it lived: Trends and Close on Spending, Try it on Plan, and another pot's old page on Spending › Transactions filtered to it. **Home's tasks land on the step they name**: `sectionTarget` maps each task, `targetLocation` (`src/state/targets.ts`) maps each target to its place, and the page shows “← Home”.

Desktop uses a pine sidebar with Home, Spending and Plan, and Settings at its foot. It starts expanded (216 px, icon and label) on windows 1280 px and wider and collapsed (icons, with the name on hover) below; its toggle overrides that, remembered on the device. Under Spending, one muted loop line appears when there is work and the page does not already say it (“4 to sort · £140.59 to move”); it opens Sort until nothing is left to sort, then Moves. A dot replaces the line on the collapsed sidebar, with the words kept for screen readers. Every page header has one shape: title, then ‹ month › beside it, then that page's actions. The viewport-oriented shell gives the page body or bounded workspace regions control of scrolling, with sticky context where useful.

Mobile uses a pine header and labeled bottom navigation for Home, Spending and Plan (three 48 px targets at 375 px). A flow highlights the section it belongs to (Payday: Home; Sort and Check pots: Spending). The right-most button in the header is always the account button (“Account and settings”), which opens Settings directly; save status and Sign out live in Sign-in and this device. The button shows a status mark only when there is something to know (saving, unsaved, a version to choose, or a failure), never for Saved. A page's own ⋯ (Plan's options) sits to its left. A save failure also appears visibly on the page. Editing flows take priority over persistent navigation. The mobile layout applies at widths up to 767 px and also to short, coarse-pointer landscape screens covered by the existing media query. Other component-specific breakpoints exist; do not assume one breakpoint governs every layout.

Pages use the shared `AppLayout` and `PageFrame` shell: the title and essential context in the frame's heading, summary and page-controls regions, the main work in its body. Desktop has two page shapes. A **Reading column** is at most 680px and centred; Payday, Moves, Check pots, Settings and pages not drawn on desktop use it. A **Workspace** is at most 1,120px, with a main list and a 360px right-hand panel; Spending, Sort and Plan use it. At 1024px the panel is 320px and remains beside the list. It shows a quiet summary at rest and the opened sheet in the same space, stays pinned beside the list while the page scrolls, and scrolls its own contents without moving the page. On pages without an embedded panel, sheets slide in at the right edge at the same width. Home keeps its custom two-column layout within 1,000px. On desktop the shell fills the viewport and the body owns scrolling; a workspace page may bound its main table or list as its own scroll region with sticky headings. On phones and short screens, persistent context compacts and the page scrolls whenever a fixed shell would clip. Dialogs and drawers scroll independently and stay keyboard reachable.

**Direction:** Keep the primary content reachable above safe areas and persistent controls, allow page scrolling on short screens, and avoid horizontal overflow or clipping at narrow widths and increased text sizes. Preserve logical focus and browser Back/Forward behavior when changing navigation.

**Installable.** North is a web app you can add to a phone's home screen (`public/manifest.webmanifest`): it opens standalone at Home, pine, with its icon, the wordmark's “n.” in cream on pine (`public/icons/`, maskable version inside the safe circle). A service worker (`public/sw.js`, production builds only) opens the app offline after one visit: navigations are network-first with the cached shell as fallback, the build's hashed files are all cached on install (`asset-manifest.json`), Google Fonts are stale-while-revalidate, and nothing else, Supabase included, is ever cached. Each build registers a new version; when one is waiting, a toast says “A new version of North is ready · Reload” and nothing reloads by itself.
### Home

Home answers “are we OK, and what do we do next?” within five seconds, on any day of the month. It is two things: the tasks, then the **Pots**. Everything on it comes from `householdState(document, today, person)` in `domain/householdState.ts`, which stores nothing and reads only the rules that already own each answer.

**Header.** The month (the h1 reads “Home, December”) and today's date (“Wednesday 9 December”). There's no stage chip. The header's month is the now month: the next month once its payday is all ticked, so “December” shows on 30 Nov once December is funded.

**Layout.** On phones the tasks, then the Pots. On desktop from 1,180px wide, two columns from the top: every task on the left, the Pots on the right; below 1,180px one centred column, tasks first.

**The status.** The household's one answer:
- **“✓ We're up to date”** when nothing can be done now, with **Next** under it as a link: the earliest task that isn't available yet (“Next: payday, Mon 28 Dec ›”, “Next: pay the November bill by Sat 19 Dec ›”). It opens that task's screen: Payday, or Pay when the bill is next. Nothing ahead: no Next.
- **“N things to do”** otherwise, with how urgent it is beside it, from the first that applies: “1 overdue”; “Both due tomorrow”, “1 due today”, “1 due in 3 days”; on payday, when the only work due is the payday's, “Ben's pay has landed”; or “Spending may be behind” when Upload is a task. It's amber when anything is overdue or due within 3 days, muted otherwise.

**The tasks** (`rankTasks`): overdue first, then due within 3 days, then by date, then undated; ties go to the device person's own tasks first. A task shows once it's available. They are:
- **The card loop**, one task: “Sort 4 new transactions” (Sort 4, opens Sort) with “Then move them into the Amex pot: £140.59 so far”, which becomes “Move £140.59 into the Amex pot” (Make the moves, opens Moves) once nothing is left to sort. It's dated by a closed bill due within 7 days (“For the November bill · due Sat 19 Dec”).
- **Upload** (“Upload Amex transactions”) once the last upload is 3 days old; **Check 2 refunds** for refunds placed back to their purchase; each Waiting group (“Answer 2 Amex questions” for that person, “Talk through 2 Amex rows” with no chip).
- **Pay the November bill**, from 7 days before it's due; the Amex pot's extra or short.
- **Payday**: each person's sends and the joint moves, from 3 days before the month's first payday (the live month's only).
- **Set when your pay lands**, **Make <Month> fit** (from 7 days before the month's first pay lands, only when the plan is more than the pay; opens Plan), and accounts that need review.
- **Check your pots** (“3 left to check since payday”), one per person, once the month is funded.
- **Renewals** in their reminder window: “Breakdown cover's price” with “Renews Wed 6 Jan · now £139.56 a year”.

A pot ahead or over is never a task (its own line says it), nor is a month ending. With no card there's no Upload or card loop.

**Owner chips:** only **You** (filled pine) for this device's person (Settings › On this device), or the other person's name. A task with no chip is for either of you. On a shared device (Both of us, or never set) there's no You: every chip is a name.

**One live month**: Payday has one live month, the earliest that isn't funded and isn't behind us. A person's steps still open **7 days after their pay landed**, or once their next month's pay has landed (whichever is first), are behind us; so are the joint moves, 7 days after the last pay landed or once anyone's next pay has. Behind-us steps are never sent again and nothing asks about them: they stay unticked.

**Actions.** The first task has the page's only main button. Every other task is a row with a chevron that opens its task, on both widths. A renewal's row keeps a small **Same price** that answers in place with Undo in a toast; the row opens the Renewal sheet (on desktop it slides in at the right edge). **Answer them** opens the go-through sheet over Home. On your own device your next send shows the step itself, “Send to Monzo Joint · £2,223.22”, with **Copy £2,223.22** and **Sent it** (Undo in a toast); “Send” only for sends, so a move inside your own account is “Move to your Spending · £1,135.42”.

**Phones** show the first three tasks, then **Show N more** with the rest's titles, which opens them in place. Desktop shows every task.

**Nav badge**: the tasks owned by this device's person or with no owner that are undated or due within 3 days (`homeBadge`). A shared device counts every one. No badge at 0. It follows a change to On this device straight away.

**The Pots** are what we watch: “Pots” with “Up to Mon 7 Dec · Upload ›” (Upload is always there; the date turns amber, “may be behind”, after 3 days), then one block per Tracked pot (name and figure, a bar with today's marker, and guidance coloured as the bar: on track, or ahead with “about £48 a week keeps it on plan”; a pot over shows “£15.60 over” in red with no guidance line). It never makes a task. A pot opens Spending, filtered to it. Rules: [card-tracker-rules](card-tracker-rules.md#homes-spending).

There's no Coming up, no How <Month> went, no Plan, Payday or Amex rows and no starting-the-month checklist on Home.

### Starting the month

There's no month-start checklist: Home carries the work as tasks. The **month start** (from 3 days before the month before ends, or the month's first payday if that's earlier, until the 7th) only times two tasks: **Set when your pay lands** for a salary with no payday, and each person's **Check your pots** once the month is funded.

**Back to Home.** Any page opened from a Home task or row shows “← Home” above it (history state `northFromHome`); it goes back to Home. On desktop it sits in the page's top inset, since desktop pages are exactly the window's height.

**Check pots** is one flow (`view=flow&flow=check`, `src/pages/CheckPots.tsx`), from Home's task, Spending's “Check against Monzo” on its Pots and ⋯ › Check pots, and Payday's **Next: check pots against Monzo**. A back link names where it opened (“← Home”, “← Spending”, “← Payday”), and **Done** at the end goes back there. Its header says “Since payday, Mon 30 Nov · 2 of 7 checked”. While money is waiting to move into the Amex pot the page leads with it: “Make the £140.59 moves first, so Monzo's figures line up · Move ›”.
- **Per account** (“Monzo Joint”, “2 of 5 checked”): each pot with **North has**, what Monzo should show including the Amex's share not moved yet (“£170.70 · £148.20 left + £22.50 to move”), a **Monzo shows** box and a result. The Amex pot is a row like any other (“Amex pot · £X short”), and there is no main-balance or buffer row.
- **Everything matches · N** checks the account in one tap at North's figures (or the typed ones that match, and first checks typed for a pot North has no figure for). With a gap or a pot still to type it reads **Everything else matches · N**. A checked account folds to “✓ 5 pots match Monzo · Thu 3 Dec” with Check again.
- **A typed gap** (“£12.40 more in Monzo”) offers **Top up** (when Monzo shows less: “Where do you want to take £12.40 from?”, Monzo Joint's main balance chosen first, then every other account and pot with what North has in it; each source becomes one step row, ticked once the move is made, and “£Y still to find” asks again until nothing is left; once every step is ticked the row matches), **Explain** (Spent from it outside the Amex · A transfer I haven't made · Something else, and an optional note; the reason is kept on the check, and the row reads “✓ Explained · …”) and **Leave it** (records Monzo's figure; North follows it). A Tracked pot showing less in Monzo reads “Monzo has £12.00 less · counted as spent outside the Amex”, with **It's something else** to change it. Extra in the Amex pot offers **Move £5.80 back to Monzo Joint**, or Leave it.
- **Each person checks their own**: your accounts first, the other person's as one line (“Ada's pots · 0 of 1 checked · Ada's to check”, with Check them here). A joint account is checked by whoever puts most into it (the larger share of pay); a shared desk lists every account. Home has one task each: “Check your pots · 6 left to check since payday”, “Check Ben's pots · 1 left to check since payday”.
- **“Checked” means since the last payday** (the day the last pay landed) everywhere: the task and the flow.
- **The record**: once every one of your pots is checked since payday, “✓ Checked Thu 3 Dec · Monzo Joint 5 ✓ · Starling Ada 1 ✓ · Nationwide Ben 1 ✓ (Ben)”, naming who checked an account when it wasn't you, with **Check again**.

### Spending's month page and the flows

In the code `PlanScreen` is Plan and `SpendingScreen` is this page.

**Spending's page** (`view=spending`) is the now month (Home's month), and it opens with Home's answer. Its header is “Spending · December”, today's date and **‹ November** (an earlier month adds **December ›**; on phones the two are chevrons), with ⋯: Check pots and Plan for this month. There's no stage chip and no header sum. Then, in order: **Tracked pots**, Home's Spending section word for word (the freshness line and each Tracked pot with its figure, the bar with today's marker, “On track · about £91 a week” and “£138.40 of £450.00 spent”), with any Tracked pot Home leaves out as a short row in the same card (“Emergency · £0.00 left · nothing spent yet”); **at most one exception line**, only when Home has the task and in its own sentence: “Check your pots · 0 of 6 since payday ›”, landing where Home's task does; **Bills and savings** (“Bills · £348.40 spare after £414.00 due before payday”); then **Amex**: Spending › Amex's lead (the status, a row per bill in play, Paid bills and the Amex pot) and its full ledger, whose rows open on Spending › Amex. Every pot shows. Tapping a pot opens Spending › Transactions filtered to it; only the Amex pot has a page of its own. An earlier month (‹ November) is **Spending › <Month>**: how each pot ended (“£301.80 of £450.00 · £148.20 left”, a bills pot's “£40.00 of £150.00 went out”) and that month's ledger, with no exception line and no live Amex figures.

#### Payday

**Payday is a flow** (`view=flow&flow=payday`, `src/pages/PaydayFlow.tsx`): one person's sitting, then the month's record. It opens from Home's send and joint-move tasks and its Next line, Plan's “View affected Payday steps” and old Transfers links. The page reads the sections model (`paydayMonth` in `sectionsModel.ts`, with `domain/paydayFlow.ts` for the sitting), never recomputing the steps. In order:

1. **“Payday · January”**, with the month's progress as its context: “January · Ada 3 of 4 · Ben 0 of 3 · Joint 0 of 5 · Ada's pay landed Fri 27 Nov · Ben's lands Mon 30 Nov”. The count is the household's, the same on every device. ‹ and › step months (on phones, chevrons); ⋯ holds How funding is worked out and Plan for this month.
2. **At most one exception line**: “January's plan is £118.00 more than your pay · Plan ›”.
3. **What changes from December**: two lists of rows, **In the plan** (each item or pay change: name, old → new, the difference right-aligned) and **In the transfers · 2 of 8** (your steps and the joint moves whose amount moved). Once you've ticked a step this is one line, “2 of these 8 transfers changed”, and each changed step still open says “changed · was £2,193.22”.
**At a desk with no device person** the page asks **Who's sending? Ada · Ben** before anything person-specific: no steps, no joint moves, nothing copied. The answer is remembered on this computer (`north.paydaySender`, not the device's person, so Home stays shared), the page says “Ben is sending · **Not you?**”, and Not you? asks again, keeping the ticks.

**One live month**: on a month whose steps are behind us (7 days after the pay, or the next month's pay), there's no large next step, no copy and no question: those steps are never offered as sends again.

4. **Your steps, in the order you make them** (“Your steps · 1 of 4”), grouped by the account the money leaves: “From Starling Ada · 3 sends · 1 move”, “In Monzo Ben · 5 moves”. The sends come first. **The next step is large**, its amount already copied when the browser allows it (else **Copy £2,223.22**): “Send **£2,223.22** to Monzo Joint · from Starling Ada · copied” (a move: “Move £1,135.42 to your Spending”), then **Sent it** (**Moved it** for a move; Space on desktop), which ticks it and copies the next in your run, with Undo in a toast. A step waiting for someone else's money is skipped and says so (“Waiting for Ben's £294.64”). Every step keeps its tick circle and copyable amount, so a step can be ticked or unticked out of order; a ticked step shows when (“Sent 09:41”, or the day). A send has “26 items ›”, Plan filtered to the account it funds, and Back returns to it.
5. **A netted send, explained once**, on its row: “£294.64 = your £810.74 to Ben, less Ben's £516.10 to you”. The other side's netted-away send isn't shown.
6. **The other person, as one line**: “Ben · 0 of 3 · pay landed Mon 30 Nov” (or the day they finished). Their steps are theirs: Home's task for them opens this page on them.
7. **Joint moves · 4 moves in Monzo Joint**: the joint pot moves, made once at the household total, ready once both people have sent to that account (“Ready once your £2,223.22 and Ben's £1,796.27 are sent”, said, never enforced). Each tick shows who and when (“Ben · 09:41”), so two people never make the same move.
8. **“£3,036.84 of your £4,200.00 pay · £1,163.16 stays in Starling Ada”.**

**Whose steps:** at a desk, who's sending; else the person Home's task names, else this device's person (`north.transferPerson`, Settings › Sign-in and this device › **On this device**, shared with Home's “You”). **A tick records who made it** (`StepTick.by`: this device's person, the person chosen at a desk, or the person shown).

**The record**, once every step is ticked: “✓ January funded · Thu 24 Dec · all 26 · £7,378.00 to 6 accounts”, **Next: check pots against Monzo** while this device's person's pots aren't all checked since payday (Home's Check pots task, which reads `potChecks`), **Who sent what** (each person's steps and the joint moves, with times; every step, so it scrolls), **What each account got** (“Monzo Joint got £4,070.00” and its pots: it says *got*, never “starts with”), what changed from the month before, and any step stored as **confirmed later** (“3 steps confirmed later”, and on the step, “Confirmed later · Ada · Wed 4 Nov 08:00”).

Every money move in the app (payday, setting aside, settling up) uses the same step row. Each step has a circle to tick once the money has moved, and its amount is the copy button: it copies the plain number (“2215.45”) and briefly confirms “Copied £2,215.45”. A step whose amount changed after it was ticked keeps its tick but shows the difference (“Changed since ticked: you sent £959.00, it's now £1,009.00. Send £50.00 more.”); its amount reads “+£50.00” and copies just that, and ticking accepts the new amount. Tick rules are in [transfer-calculation-rules](transfer-calculation-rules.md#ticking-off-steps). Captions name cross-person dependencies (“Includes £436.70 from Ben”, “Ada moves it into Spending”). Accounts that need review have their steps withheld and are listed at the end with any known amounts, “Not calculated” where there are none, and the reason.

With no items: “Nothing to send yet. Add items on the Plan and each person's payday steps appear here.” with Open Plan. Ticks record what people did; they never change the plan, and the app doesn't verify payments.

Zero and unresolved allocations are different states. Do not imply that a missing calculation is a completed zero. Show warnings and the route to fix missing input near the affected information. The payday steps show planned funding and movements, ticked off by hand; not payment execution or automatic-payment detection.

#### Pots

Each pot is a line on Spending's page (above), read from `householdState.pots`. A pot has no page of its own: tapping it opens Spending › Transactions filtered to it (a removable chip), and a link to a pot's old page lands there too. Rules: [recurring-monthly-budget-rules](recurring-monthly-budget-rules.md#pots-on-screen).

The sort sheet shows “£181.40 left” (or “£12.50 over”) beside each planned Tracked pot, “£80.00 spare” beside a carry-over pot once it's checked, and “Saving” beside a savings pot.

The **Amex pot** is the one pot with a page (`pot`, the card's set-aside pot), titled “Amex pot”, “Pays the Amex from the November statement”. It leads with **In the Amex pot**, “Matched Monzo · Thu 12 Nov” only after a check made since the last move (otherwise “Worked out from the moves · checked against Monzo at Pay”, or the gap the last check found, “£5.80 extra · checked Thu 12 Nov · evened up at Pay”), and one line per bill it holds money for. It has no check of its own: it is a row in Check pots. **Bills it pays** has one sum per bill, oldest unpaid first: “November bill so far · £312.85 in the Amex pot · £336.38 to move · £18.00 to sort · £667.23”. **Expecting back** follows.

**A month ends by itself.** There's no Close: on the 1st, each Tracked pot's Left for the month just ended, over or under, stays in the pot as Carried over (rules: [card-tracker-rules](card-tracker-rules.md#when-a-month-ends)). Nothing is covered or flagged, and Home has no task for it.

### Plan

Present the selected month and whether its budget is saved or inherited near the top. The scope of an edit is shown where it is saved.

**The answer**. One card leads the page, Home's Plan row in words: “January fits · £16.00 to spare” in pine, or “January is £118.00 more than your pay” in red (red only here, only when true), then each person: “Ben £9.11 · Ada £6.89 to spare”, or “Ben £67.21 over · Ada £50.79 over” (this device's person first). When someone is over, a link opens their items (the Plan filtered to their accounts, groups open): on a desktop “Ben's items ›” for each; on a phone only **Your items ›**, never another person's. “**3 changes since December ›**” opens the change rows in a sheet (the name, old → new, the difference right-aligned; the same rows as Payday's “What changes”). Under a rule, **Income** (moved from Settings): “£7,900.00 a month · Ben £4,500.00 (salary on the 30th → Nationwide Ben) · Ada £3,400.00 (on the 28th → Starling Ada)” and **Edit**, which opens one sheet listing each source; a source edits in place (see Pay & income below), and an amount change shows what it does before it's saved: the month's spare before → after, each person's, and how the joint items re-split by income (“Joint items (£6,230.00) re-split by income: Ben 56.96% → 57.76%, +£49.96 · Ada 43.04% → 42.24%, −£49.96”). Home's “Set when your pay lands”, Plan's ⋯ Edit income, first-run Add income and Payday's Edit income open that sheet. There's no meter and no docked mini meter.

**One exception line** sits under the people. While Home has the task: “Make January fit before Mon 28 Dec”; Home's task (**Find it**) opens Plan at that month. Otherwise, in the week before the month's first pay lands: “Anything new or one-off for January?” with **Add it ›**, which opens the item editor. Plan opens at Home's Plan-row month: next month during that week.

**Toolbar.** One row above the table: **Search items** (× or Esc clears it), **Category | Destination**, **Filter** (a sheet with Owner and Category; “Filter · 1” when one is on), the active filters as removable chips with Clear filters, then the count (“40 items”, or “26 items · £3,767.72” while searching or narrowed) and **Collapse all** / **Expand all**. Search and Filter appear from five items. Arriving from Payday's “26 items ›”, a “← Back” link and a removable “Monzo Joint ×” chip lead the toolbar. On phones it's search, a Filter icon button and +; the sheet also holds Group by and Expand all.

**Table.** Item · Share of plan · Monthly, with a 40px band per group (“▾ Home · 7 items”, its share and total) and 44px rows (name, then “Equal split · Groceries · Monzo Joint”). Groups start open on desktop and closed on phones; opening and closing is remembered for the session, so a new session opens them again on desktop. The amount is plain text; the pencil and ⋯ (Duplicate, Remove) appear on hover and focus (always on touch). Fixed amounts show a lock: “Fixed amounts: edit in the item”. Groups have a second level: by Category, whose account the money goes to (Joint accounts, then each adult's, then any needing an owner); by Destination, each account's Direct items and then each pot. A level with only one entry is skipped, so the items show directly. The second level is a heading with its subtotal (and share on desktop), not another disclosure, so a phone never needs a third tap. Search results stay flat. There's no Total row: the answer says it. **By Destination** (Payday's old By account) the columns are Item · Ben · Ada · Total on desktop: each person's part of every item, pot heading and account band, so each person's column adds up to what they send, and with their spare to their pay; on phones the band's second line reads “26 items · Ada £2,187.21 · Ben £1,540.98”. **Categories** are renamed or added from a category group's ⋯ (“Rename Home”, “Add a category”), on phones beside the group's heading; names are unique, ignoring case, and shared by every month.

**Editing an amount in place.** Click the amount: it becomes a 120px field with its text selected, and one line under the row reads “Changes November 2026–February 2027 · Plan £1,141.87 over → £1,166.40 over · Ada +£12.26 · Ben +£12.27”, updated as you type, with **Save**, **Cancel** and, on desktop, **Open editor** (the full editor with the typed amount). Enter saves and Escape cancels; leaving the row without saving cancels. A save confirms in a toast, “Groceries saved”, with **View affected Payday steps** when the change moves money.

Search matches item names, categories, owners and destination account/provider/type/pot text. Owner, category and destination filters constrain matches where available. A nonblank search shows direct matching rows with context. Clearing returns to the prior browsing context and focus; search and filters persist while switching mounted views but reset on reload. Keep item editing and amounts discoverable in both browse and search states.

**The item editor.** Adding and editing use one short form in a Sheet (“Add item” or “Edit item”, with the month under the title; full height on phones), in the order people think: **Name** (focused on open); **Amount** and **Every** (Month or Year, with the monthly equivalent for a yearly amount); **Goes to**, up to five chips for the destinations this month's items use most (this device's last-used first, the selected one filled), then **Other…** for the full picker (owner › account › pot, and creating an account or pot inline; on a first run with no accounts it reads **Add an account…**); then **Category** and **Funding** side by side, then **Until** (**No end** by default, or one of the next 24 months: the change applies through that month and then things are as before), with the funding-specific fields (one person, fixed amounts, relative weights) under them and one muted line of the split (“Ada £9.23 · Ben £5.77”). Adding remembers this device's last destination, category and funding. The footer states the scope (with an end month: “Changes apply: February 2027–July 2027. Then back as before.”) and the plan balance before → after, with Funding changes folded. On a short phone with the keyboard up, Duplicate and Remove item step aside. Adding offers **Add and start another**, which adds the item, keeps Goes to, Category and Funding, clears Name and Amount and confirms in a toast (“Netflix added”); Add item is off until something is entered. Editing has Duplicate (a new item, “Netflix (copy)”) and Remove item (which confirms with its impact). Errors sit under their field, and the first one takes focus. Leaving with unsaved changes asks “Discard this item?”.

**Recurring bill.** Below Funding, a bordered section with a **Recurring bill** checkbox, off by default (“Comes out on a set date, like council tax, insurance or a subscription.”). Ticked, it shows **Paid by** (Direct debit · Card), **Card** (each tracked card, “Amex (tracked in Spending)”, then Another card), then **Comes out on** (1st–28th or Last day) for a monthly item, or **Renews on** (a day and a month) and **Remind me** (2, 4, 6 or 8 weeks before, or Don’t remind me; 4 by default) for a yearly one. One muted line says what North will do: “North marks £52.13 as paid from Bills on the 3rd each month.”, or for a tracked card “You’ll sort the charge from the Amex statement as usual.” A yearly bill in a pot that doesn’t carry over is warned about, and still saves. Rules: [recurring-bills-rules](recurring-bills-rules.md).

### Spending

Behaviour is in [card-tracker-rules](card-tracker-rules.md).

The page header is **Spending · <month>**, ‹ month ›, the freshness line (“Up to Mon 7 Dec”; after three days it turns amber and adds “may be behind”), and **Upload** as the main action. The card loop shows “4 to sort” and the amount “to move into the Amex pot” when either needs work.

**Pots.** Every Tracked pot appears, for both people, with pace, its amount left and one guidance line. A pot with spending from outside the Amex says “includes £12.00 spent outside the Amex”. The Pots heading has **Check against Monzo ›**. Selecting a pot filters the transaction list and adds a removable chip. On desktop, the pots sit in the workspace panel.

**Transactions.** Search precedes the quick filters **To sort**, **Waiting** and **Expecting back**. Rows group by day and show merchant, pot · who, amount and “to move”. Payments to Amex fold away. **Missing one? Add a transaction** opens the manual-entry sheet. Earlier months use the same page.

**Upload** is a sheet on phones and a centred dialog on desktop. An Amex Excel file dropped anywhere on Spending or Sort opens Upload with that file already chosen. It names the file and statement, shows Already here, New, Placed for you and To sort counts, and checks the file against Amex's summary. Its result explains earlier-month rows, refunds, bills paid, pot changes and the bill total. **Sort N transactions** opens To sort; when nothing needs sorting, the action is Done. A file that isn't an Amex Excel export gets an error with instructions to download the Excel version.

**Sort** (`view=flow&flow=sort`) follows Upload. It has no tabs. Its sections run **To sort**, **Waiting**, **Placed for you**, then **the Moves step**. Placed for you already counts as sorted: three rows show, then “+ N more”, each with **Change**, and **Looks right · N** is an optional check that folds it. The Moves step reads “£140.59 to move into the Amex pot so far. Sort the last 4, then move it once.” with no button while rows are left; once To sort is empty it reads “✓ Nothing left to sort”, with **Make the moves** as the page's main button. On desktop the Moves step is the panel's resting state. With nothing uploaded it says “Nothing uploaded yet”.

Without a card, Spending says “Add your card first” and offers Set up a card.

**Add a transaction** is a dialog with Date, Description, Amount, “It's a refund” and Whose card. Its statement comes from its date.

**Sorting.** On phones each To sort row is the tap target (“TRAIN TICKETS ONLINE · Sun 8 Nov · Ada · Suggested: Spending · £112.81 ›”, or “which order?” on a refund); it opens the **sort sheet**, and placing a row opens the next one. The sheet has the amount and date, then up to six suggested pots as one-tap buttons, each with its Left and pace; **tapping a pot places the row**. Under them, one line says what placing the suggested pot would change. Then “All pots and accounts” (grouped like Plan, with a filter), **Split across pots**, and the tick “Always put GREEN GROCER in the pot I pick”, which makes a rule from the next tap. **Not sure?** takes a note, then **Ask Ben** (the other person on this device; every adult on a shared device) or **Talk it through**: either moves the row to Waiting in one tap. A sorted row offers “Move back to To sort”, and a rule's row “Change the rule too”. A placing that tips a pot gets a toast with Open <pot> and Undo.

**Splits.** “Split across pots” in the sort sheet (“Change the split” for one already split) opens the split editor: the amount and card, then **By amount** or **By item**. By amount lists lines (Pot or account, Amount, an optional Note) with “+ Add a line”, plus Half each and “Split by your 60/40 share” shortcuts that put each person's part in one of their own pots, for them to change. By item lists typed items (“+ Add an item”) (Item, Amount, Pot or account and, on a purchase, a **Back** tick for anything being sent back) and an Everything else line that takes the rest, with where it goes. Ticked items read “£148.00 in items · £79.00 expecting back”. A live line says “Left to place £12.81” (by amount) or the items' total, a By pot list totals the lines, and Save split (or “Save 3 items”) only works when the lines add up. A split row in a list says “Split · 2 pots” (or “Split · 3 ways” when an account is one of them) with its lines beneath: “Spending · Starling Ada · Kettle £34.99”.

**Refunds and payments.** A refund's sort sheet names its purchase (“Matches BOOK NOOK £30.00 on 20 Oct. It counts in November, the month it arrived.”) and leads with where the purchase went (“Suggested · Where the purchase went”); it has no Always. For a split purchase it asks “Which part came back?”, listing each line (item name, “Exact match” where the amount matches, the pot and amount) and “Spread across the split · In proportion to each line”. Rows show the link both ways: “Refund of COSTCO £186.40 · 24 Oct” and “Refunded −£14.99 · 6 Nov”. A refund matched on import shows in Placed for you. An unmatched refund leads with **Which purchase is it from?**: at most three purchases from the same shop, closest amount first, with the rest behind **See everything**; choosing one says what linking does, then **Link to this purchase**. Payments to Amex are listed apart at the foot of Transactions, folded (“Payments to Amex · never sorted”), never in To sort.

**Paid bills** (`section=statements`, a link from Spending › Amex; it replaces the Statements tab) lists each paid bill newest first as a row: its name by the month it closes in (“November bill”), “25 Oct – 24 Nov · due Sat 19 Dec”, its total and “Settled Mon 23 Nov”. The bills still in play are on Spending › Amex; the card's spend month by month is Trends' **Amex only**. With none: “No paid bills yet” with Back to Amex. A bill's page is headed “November bill”, and its breadcrumb goes back to Paid bills once it's paid, else to Amex.

A **statement's page** (`statement`) has a breadcrumb back to the list (focus returns to its row), its title with the state chip, “25 Sep – 24 Oct · due Wed 18 Nov”, and ⋯ with “Upload the final export” and “Settle without the final export” when that applies. A summary card says “To Amex by Wed 18 Nov · £646.88”, the checks as chips (“✓ All 12 sorted”, “✓ Matches Amex's summary”, “✓ Final export in”, or warnings such as “4 to sort” or “£12.34 of charges missing”), and, once there are steps, “0 of 8 done” with a meter. Until it can be settled, **Before you can settle up** lists what it's waiting for: “4 transactions to sort” (Sort them), “Closes Tue 24 Nov”, “Upload the final export” (Bring it in, Settle without it), with the Amex pot “£312.85 of £649.23 is in the Amex pot · £140.59 sorted and still to move” (Set aside), and any payment Amex shows.

Once it's ready, the **Settle up** steps are on the page itself. One card per account (“Starling Ada · Ada”, “Monzo Joint · Joint”, side by side on wide screens) holds the payday step rows, pot moves indented: a tick circle, “Out of Treats”, “Into Car”, “Send to Monzo Joint”, the amount to tap and copy, “Ticked Wed 18 Nov”, and “Changed since ticked: it was £186.75, it's now £176.75. £10.00 less is needed.” The paying account's card comes last, with “Pay Amex from Monzo Joint” (tinted), “Includes £95.00 of one-offs already in Monzo Joint”, and, when Amex shows a matching payment, “Amex shows a payment of £350.00 on 8 Nov” with “Tick Pay Amex”. A bill paid from the Amex pot has no steps: it's **Pay, with the Amex pot as the float**, in five parts. (1) The answer: “Covered · £90.00 floated by the Amex pot”, “£12.50 to move first” with Move it, or “£83.94 short · move it into the Amex pot first” with Moved £83.94. (2) The sum: In the Amex pot, what it floats with the parts named (“Ada's question £36.00”, “A return on its way £54.00”), then the bill. (3) The month's one Amex pot check: “North expects £1,572.30: £1,160.00 for November + £412.30 for December so far”, “Monzo shows [ £ ]”, then “✓ Matches · checked Fri 18 Dec” or the gap with what to do. (4) “Pay Amex from Monzo Joint”, the amount to copy and **Paid it**; a payment row in a later upload ticks Paid itself. (5) “After Pay, the Amex pot holds £322.30 for December: £90.00 under December's £412.30 until Ada answers and the refund lands.” Afterwards the page is the record: “Paid Fri 18 Dec · £1,250.00 from the Amex pot · £90.00 floated”, with what's still floated and Untick Paid. There's no “Pay the buffer back”. When every step is ticked the chip reads Settled and the steps fold to one line (“Settle up · 8 of 8 done”). Underneath, two disclosures stay closed until opened: “Which months it counts in” (“October £646.88”) and “Shares by account” (“Starling Ada £27.39 · …”, with each pot's share and “One-offs, already in Monzo Joint”).

**Moves** (`view=flow&flow=moves`) makes the moves into the Amex pot. It opens from Sort's Make the moves, Home, or the sidebar's loop line once nothing is left to sort. Its title is “Move £140.59 into the Amex pot”. The moves are grouped by account: “In Monzo Joint” first (moves between pots), then “Nationwide Ben · by bank transfer”. Each row is the pot (“Ben's Spending”), its amount as a copy button and a tick, with “N transactions” folding open; a tick reads “Ticked 09:41 · Ada”. Any “Back to Groceries” moves (refunds coming back out) sit there too. “Tick each as you go, or Moved ticks them all. An unticked one stays to move.” **Moved £140.59** ticks them all, and the page returns to whatever opened it, with the toast “Sorted 4 · moved £140.59” and Undo. No check follows: the Amex pot is checked once, at Pay. Every pot page names the Amex's share still in it: “£170.70 in Monzo · £22.50 of it the Amex's, to move”.

**Expecting back** sits on Spending › Amex, between its lead and the ledger (and on the Amex pot page under Bills it pays) whenever something ticked Back hasn't been refunded: “ASOS £79.00”, “Coat £45.00 · Boots £34.00”, “Bought Thu 26 Nov · marked Back 4 days ago”, “Held in Spending · Ada until the refund (or Not coming back)” and **Not coming back** (Undo in a toast), one per item still out when more than one is held. Held money isn't spent or moved until the refund or Not coming back (through Pay). When the refund lands it waits in To sort (“Link to an order? asos.com £72.98 · Tue 3 Nov”), and its sort sheet leads with **Is this a return?**: pick the order, see “£53.98 expected · £51.28 came back”, then **That's everything back** (the order is settled, the difference is spending) or **More to come**. A linked refund says “The return for asos.com · 3 Nov” with Change. Whatever is still held when the bill is paid, the Amex pot floats, like the waiting rows (“A return on its way £54.00”); the refund, or Not coming back, then moves in or out like any other row. The statement page lists the bill's returns with what happens either way. An order answered **Mine · some is going back** has no amount: it reads “Some is going back · the net shows once the refund is linked”, and linking shows “£148.00 bought · £45.00 came back · £103.00 net”. See card-tracker-rules › Expecting back.

**Your questions** is the cardholder's own go-through, a page (not a sheet) opened from Home's “Answer 2 Amex questions” on their device, with a back link naming where it opened. Its title is “Your questions · 1 of 2”. Each question shows the merchant, the amount, “Tue 3 Nov · your card ··41001” and the note in quotes with who asked, then four full-width buttons: **Mine** (“Into your Spending”), **Mine · sending some back** (“No amount needed”), **Not mine** (a short list in place: the joint pots, Ben's Spending and One-offs, then **Talk it through**) and **Split it**, with **Skip for now** under them. None of the sorter's tools (Change, Back to To sort, Always) appear. When every question is gone through it ends “All answered · £71.40 to move” and, once nothing is left to sort, **Make the moves**. On another device the group opens the sorter's “Go through with Ada”.

**Desktop To sort** is a table. Each row has a pot picker and **Place**: last time's pot fills the picker; with no suggestion it reads “Pot” and Place stays unavailable. A refund row shows **Which order? ›** instead. Clicking a merchant opens the sort panel beside the table, and that row reads “Open in the panel →”; placing it moves the panel on to the next row. Settle up lays its account cards out in columns, like desktop Payday.

**Pot settings** sit in Settings › Accounts & pots, in each pot's editor: a **Kind** choice of two, **Tracked** (Left and pace) or **Bills and savings** (keeps what's left); the Amex pot has none. Until one is picked, the pot follows where it is: a savings pot, a pot in a savings account or a pot that carries over is Bills and savings, anything else is Tracked. Stored kinds from before are read as one of the two, never rewritten.

### Settings

Settings (at the sidebar foot; from the account button on phones) holds everything that sets the budget up, one section per area: **Household**, **Accounts & pots**, **Cards**, **Sorting rules** and **Sign-in and this device**. Pay & income and Categories moved to Plan; while that's new their sections say so and link there (“Open Income on Plan”, “Open Plan”). On desktop a section nav sits on the left (each item with a muted count: “4 · 7” accounts and pots, “2” rules), and the right shows one section at a time; `section` in the URL names it and reload keeps it. With no `section`, desktop shows Household. On phones Settings is a list of the sections, each with a summary (“Ada, Ben”, “1 card”, “2 rules”, “This phone is Ada's · Sign out” when signed in); a section is its own page with a breadcrumb (“Settings › Cards”) and the browser’s Back returns. Editors open in the shared Sheet. Until the household is set up, Settings shows only Household. Spending’s ⋯ links to Sorting rules and Card settings.

**Household.** The household name saves on blur or Enter, with a “Saved” toast; a blank name or adult is flagged in place. Each adult is a name field with a remove button (“Remove Ada”), which confirms and explains that anyone who owns an account, has income or pays a fixed amount can’t be removed until that is reassigned. “+ Add an adult” adds a row.

**Pay & income** (on Plan, in Income's sheet). Plan's month is the context, because amounts change from a month on. Each source is a row: “Ada · Salary”, “£4,000.00 a month · paid on the 28th (or the working day before)”, which opens its editor in the same sheet. The editor has the amount for that month with its scope (“Changes apply: December 2026 onward.”; £0 stops a source) and, for salary, the payday, which every month shares. “Add income source” adds a recurring source from the month shown (“New income applies: …”). Income changes never create a budget date. A salary's editor also has **Pay lands in** (“Not set”, the person's own accounts, then joint ones), shared by every month; the row adds “lands in Starling Ada”. With it set, that person's payday steps read from it (“Starling Ada → Monzo Joint”), and funding the account it lands in shows as a quiet “Already in Starling Ada” row instead of a step. Setup's Pay step asks “Where does it land?” (optional), with “Add the account…” to create it there (bank, type, owners preset to the person), so the first item can go to it. With none: “No income yet”, and Add income source.

**Accounts & pots.** “Shared by every month.” One list, ordered by owner (Joint, then each adult, then any needing an owner): each account (“Monzo Joint”, “Monzo · Current account · Joint”, or a “Needs owner” chip; “4 pots”) with its pots under it, indented. A pot’s meta says its group (“Tracked”, “Bills and savings”, or “Set-aside pot · pays Amex from the November statement”), and its balance shows when it’s known (“£609.75 in Monzo”). Edit opens the account form or the pot form (name, parent account, kind, build-up limit) in a Sheet. “Add pot” adds a pot to one or several accounts at once and skips any that already have it. Plan’s ⋯ “Accounts, pots & categories” opens this section.

**Cards.** One row per card: “Closes on the 24th · due 25 days later · paid from Monzo Joint · Ada ··41001 · Ben ··41009”, with Edit under ⋯ (and Remove while the card has no transactions or statements; its confirm names any recurring bills paid on the card, which North then assumes are paid on their day). “Add a card” is below the list; with none, “No cards yet”. The form, in a Sheet, asks for the name (Amex), the statement closing day and the days until payment is due, both required with no defaults, and previews the result (“Statements run from the 25th to the 24th. The 24 Nov statement is due 19 Dec.”). Paid from defaults to the joint account and the buffer to its main balance. “Whose card is whose” maps each card ending to an adult. Without any accounts it asks for one first.

**Sorting rules.** “The first rule that matches sorts a transaction.” Each rule is a row in plain text (“GREEN GROCER” → Groceries · Monzo Joint, “Only Ben ··41009 · Sorted 3 transactions”) with Edit (in a Sheet), Move up, Move down and Delete under ⋯. Delete confirms. With none: “No sorting rules yet”, and how to make one.

**Sign-in and this device.** The save status and any warning, the signed-in email and Sign out; signed out (this device only), “Saved on this device”. Then **On this device** (two or more adults): “Ada · Ben · Both of us”, whose phone or computer this is. It's the per-device choice (`north.transferPerson`) that Payday opens on; unset is Both of us. Home then shows that person's tasks first with a **You** chip, counts theirs (and Either of you's) in its nav badge, and offers their next payday step in place. It's a preference, not a sign-in.

### Controls, overlays and feedback

Use a filled pine primary button for the main action, outlined secondary buttons for alternatives, and restrained text actions for lower-priority operations. Form controls need persistent labels, clear validation, and visible focus. Tables and grouped lists should expose their hierarchy and totals rather than rely on color alone. Use disclosures for secondary detail without hiding critical warnings.

Dialogs and sheets need an accessible title, keyboard containment, Escape/close behavior, background isolation, independent scrolling and focus restoration. Preserve context when returning from detail. Status changes, validation and failures should be announced appropriately and remain understandable without color or icons. Ensure tap targets are comfortably usable; the mobile navigation is designed around at least 48 px targets and common controls around 44 px, but existing controls should be checked rather than assumed compliant.

#### Keyboard

Every action is a control you can reach with Tab and use with Enter or Space. There are no app-wide shortcuts and no search palette. Sheets, menus and pickers close on Escape and give focus back to what opened them; tabs and menus move with the arrow keys; Enter in a form's last field submits it.

### Language

Use plain, concise British English and familiar household finance terms. Label actions with verbs (“Edit income”, “Add item”) and name amounts with the glossary below. Explain scope in calendar months. State what needs attention and how to resolve it without blame. Avoid implying a payment has happened or that an account owner necessarily funds every item.

Name a destination one way everywhere it is shown (Plan rows, the item editor, the payday steps): the pot, then the account's short name, as in “Bills · Monzo Joint”. The short name is the account's nickname, or else bank and owner; `shortAccountLabels` in `budgetLabels` is the one place it is built. Pickers and Manage, which choose between accounts, keep the fuller bank · type labels.

Keep text to what changes a decision: the scope and impact above Save, real warnings, and empty states. Don't explain what a label or number already says, and don't repeat a caveat that is already on the screen. Put secondary detail behind one ⓘ.

#### Glossary

These four words are the only names for these concepts in the UI. `src/copy.vocabulary.test.ts` fails CI on the retired ones.

| Word | Means | Not |
| --- | --- | --- |
| **Available** | Income for the month, for the household or for one person. | Available income, available money |
| **Planned** | The total of the month's items. The balance against Available reads “£X unassigned”, “£X over” or “Balanced”. “Left” is only ever a pot's Left. | Planned budget, Budget balance, remaining, left to allocate, shortfall |
| **Funding** / **Fund** | What one person pays into one account, including its pots. A fixed-rule item has **Fixed amounts**, and its remainder is “unassigned”. | Funding total, contributions, allocations, Transfers by destination |
| **Move** | Money moved from an account into one of its pots. It is already inside the account's funding. Money leaving a pot is “Out of <pot>”, and account to account is “Send to <account>”. | Pot movements as an extra amount, “Ada moves” for a funding total |

The screens are **Home**, **Spending**, **Plan** and **Settings**; the flows are **Sort**, **Payday** and **Check pots**. “Transfers” isn't a screen name; it survives only in “Funding by account”.

The card tracker (Spending) adds these words. Its rules are in [card-tracker-rules](card-tracker-rules.md).

| Word | Means | Not |
| --- | --- | --- |
| **Spending** | The tab where card spending is uploaded, sorted and settled. | Card tracker, Transactions |
| **Status** | Home's one answer, the household's: “We're up to date” or “N things to do”, with how urgent it is. It only ever holds things you can finish. | Verdict, summary, health |
| **Up to date** | Nothing on Home's status can be done now: “✓ We're up to date”, then “Next: …”. | Done, all clear, nothing to do |
| **Things to do** | Home's tasks, each with an owner chip (“You” or a name; none for either of you): “3 things to do”. | To do, Also to do, inbox |
| **Spent** | Card spend sorted to a pot or account in a month, plus the recurring bills North assumes went out: “£338.60 of £520.00 spent”. | Used, actual |
| **Left** | Planned minus Spent for a Tracked pot: “£181.40 left”. Negative is “£12.50 over”. Only a pot has a Left; the Plan's balance is “unassigned”. | Remaining, balance |
| **Tracked** / **Bills and savings** | A pot's group, chosen in Settings › Accounts & pots. Tracked pots have Left and pace; a Bills and savings pot keeps what's left, and a bills pot shows Spare. | Monthly, funded only, carries over |
| **Upload** | Import the Amex Excel export: “Upload Amex transactions”, “Last uploaded Mon 9 Nov”. | Sync |
| **Sort** / **To sort** / **Sorted** | Give a transaction a pot or account. What a rule or last time placed is “Placed for you”. | Assign, categorise, sorted by rules |
| **Waiting** | A row that can't be sorted yet: it needs the other cardholder or a conversation. It counts in no pot until it's sorted: “6 waiting”, “£212.40 waiting”. On its own the word means only this. | Parked, on hold, pending |
| **Ask <person>** / **Talk it through** | Why a row is waiting: “Ask Ben”, “Talk it through”. | To discuss |
| **Go through them** | Step through waiting rows one at a time in the sort sheet: “Go through with Ada · 1 of 4”, “Go through 4 with Ada” on Home. | Review, triage |
| **Split** | A transaction with more than one line. | |
| **Pace** | “On track”, “£131 ahead of pace”, “Runs out around Thu 19 Nov”. | Burn rate |
| **Month end** | A month ends by itself: each Tracked pot's Left stays in the pot as Carried over. Nothing to do. | Close, finalise, lock |
| **Settle up** | Paying a statement. Steps: “Out of Treats”, “Send to Joint Monzo”, “Pay Amex”. | Pay off |
| **Spare** | A carry-over pot's money minus card spend waiting to move and the bills still due this month: “£1,185.02 spare”. | Free, available (that is income) |
| **Bill** | What a card statement costs, named by the month it closes: “November bill”, “November bill so far” while open. Bill = In the Amex pot + To move + To sort + Waiting + Expecting back. | This statement, balance |
| **Expecting back** | Items ticked **Back** (By item): a return on its way, held in its pot (not spent, not moved) until the refund is linked or the bill. **That's everything back** settles the order; **Not coming back** makes it spending. | Pending refund, returned |
| **In the Amex pot** | What has moved into the Amex pot for a bill; on the Amex pot's page, what's in it. “Worked out” until a check made after the last move matches: “Matches Monzo”. | Set aside (as a balance), should hold, in Monzo now |
| **To move** / **To sort** | A bill's sorted spend not moved to the Amex pot yet, and its spend not sorted yet. | Still to move |
| **In the pot** | A pot's money: Left this month + Waiting to move + Carried over, worked out from the last check. | Balance, free |
| **Waiting to move** | Card spend on a pot that hasn't moved out of it yet: “Waiting to move · November bill”. | Pending |
| **Carried over** | Ended months' Left still in a pot, over or under. Part of In the pot, never part of Left. | Rollover, built up |
| **Not explained** | In the pot less its parts, when the bank's figure doesn't add up. Check pots clears it. | Discrepancy, error |
| **Expected** | The Amex pot's check at Pay only: what the Amex pot should have for its unpaid bills. | Should hold |
| **Pay lands in** | The account a salary arrives in (Plan › Income, or setup's “Where does it land?”). It is the “from” of that person's payday steps: “Starling Ada → Monzo Joint”. | Source account, home account |
| **Joint moves** | Payday's household steps: a joint pot move made once, by whichever of you does it, at the household total. | Either of you, together, shared, both |
| **Net transfer** | One transfer between two people who each fund the other's pay account: the difference, sent by whoever owes more (“£810.74 less Ben's £516.10”). | Settlement, balance |
| **Already in** | Funding into the account the pay already lands in: shown on Payday (“Already in Starling Ada · £698.72”), muted, copyable, but not a step and not counted. | Skipped, done |
| **Set aside** | Moving what was sorted since the last move into the card's pot, so the statement is covered when it comes: “Set aside in the Amex pot”, “Mark moved”. | Reserve, ring-fence |

Recurring bills add these words. Their rules are in [recurring-bills-rules](recurring-bills-rules.md).

| Word | Means | Not |
| --- | --- | --- |
| **Recurring bill** | A plan item that comes out on a set date. | Scheduled payment, standing item |
| **Paid by** | Direct debit or Card (then which card). | Payment method |
| **Paid** | A bill whose day has passed. North assumes it went out unless it's on a tracked card. | Counted, assumed, cleared |
| **Due** | A bill this month whose day hasn't come yet: “£172.00 of it due”, “Due 22 Nov”, “Due in 5 days”. | Pending, upcoming, outstanding |
| **Renews** | A yearly bill's date: “Renews 3 Mar”. | Expires, due date |
| **Via Amex** | A bill on a tracked card, listed for its date only: its spending comes from Sort. | |

**Tone.** Lead with the figure, not the person: “£1,141.87 over”, “Ada £429.66 over”, “Groceries · Monzo Joint £40 ahead of pace”, never “You're both over” or “Ada is over”. The one first-person-plural headline is Home's status, “We're up to date”. A finished section folds to its count (“Payday · 18 of 18 done”) instead of congratulating. Verbs name actions. Nothing says “fits”, “left” or “up to date” when nothing is planned. Empty lists use one EmptyState where the content would be: what's missing, one sentence, one action. A failed save is a critical Notice under the page header on every screen (“Your changes aren't saved. Check your connection, then try again.” with Try again and Details); loading shows the page's skeleton.

## Review checklist for future changes

- Does the change help one of the household's real tasks and preserve the distinction between plan, funding and payment?
- Are selected month, effective range, ownership and calculation uncertainty clear where relevant?
- Have desktop and mobile flows, empty and populated states, long labels, large amounts, errors and save status been considered?
- Are keyboard focus, accessible names, contrast, touch targets, zoom, safe areas and dialog/back behavior usable?
- Have the rule contracts, this specification and meaningful automated tests been updated when behavior changes?

