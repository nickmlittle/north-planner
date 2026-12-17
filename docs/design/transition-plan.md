# Design transition plan (temporary)

Moves North from the wireframes in `docs/design/examples/` to a design system and a working app. Delete this file when step 7 is done.

**Any agent or tool: read this first, do the first unticked step, then update Status and Log before you stop.** Step names are tool-neutral. Impeccable commands appear in brackets for tools that have them; others work from the written outcome.

## Sources of truth

| What | Where |
| --- | --- |
| Rationale, principles, voice, components, patterns | `docs/design/design-system.md` |
| Drawn states (Home 10, Sort 4, Moves 1, Spending 1, Plan 1, Payday 1) | `docs/design/examples/` and its README |
| Wireframe tokens | `docs/design/examples/tokens.css` (moves to the app in step 4) |
| Product truth | `PRODUCT.md` (step 1) |
| Design system as shipped | `DESIGN.md` (step 3) |
| App behaviour and working rules | `README.md`, `AGENTS.md`, tests beside the code |

Critique snapshots in `.impeccable/critique/` are local only and not committed. The Home critique (62 findings, 16 Dec 2026) is the extract checklist. Its reusable rules are recorded in [Components](design-system.md#components) and [Wireframe scales](design-system.md#wireframe-scales).

## Steps

- [x] **1. Product context.** Write `PRODUCT.md` from the design doc's Purpose, Principles and Voice. Product truth only, no visual decisions. [`/impeccable init`]
- [x] **2. Componentise.** Extract the repeated patterns from the examples (`.card`, shared tracker and pay row, `.supporting` / `.note`) into shared CSS, promote `tokens.css` to real tokens, and update `design-system.md`'s component rules to match. Use the Home critique as the checklist. [`/impeccable extract`]
- [x] **3. Record the system.** Generate `DESIGN.md` from the finished examples, not from intentions. [`/impeccable document`]
- [x] **4. Foundation PR in the app.** Swap the token layer in `src/styles.css`, keeping old variable names as aliases. Add shared component styles and fonts. No layout changes. `npm run check`, token and contrast tests stay green.
- [x] **5. Build Home, then Sort.** One PR per screen: brief from the example, build to it, critique, polish, audit at 375×812 and 1440×900. Domain code untouched; saved budgets, tick keys and deep links preserved. [`shape`, `critique`, `polish`, `audit`]
- [ ] **6. Remaining screens.** Moves and Spending are done. The rest go in two bundles, each one branch and one PR with a commit per screen. The owner reviews the running screens locally with synthetic data, and nothing merges until they approve it, so leave auto-merge off. [`adapt`, `harden` for edge cases]
  - [x] **Bundle 1, restyle without drawings:** Pay, Check pots, Your questions, Settings, Setup, and the shared panels (Upload, Filter, Split, Add a transaction and the full sort panel). Reuse what Home, Sort, Moves and Spending already use. Add no new patterns, and don’t change behaviour or money logic. If a screen can’t be done that way, leave it and say so in the log.
  - [x] **Bundle 2, draw first:** Plan, then Payday. Draw one example of each for the owner to approve before building, because Plan needs new layout decisions and both carry the main money figures.
- [ ] **7. Final pass.** Audit and polish the whole app, remove the old CSS aliases and per-page leftovers, then delete this file and its pointer in `AGENTS.md`. Three PRs:
  - [x] **(1) CSS cleanup:** old aliases and unused styles removed, no visual change.
  - [ ] **(2) Old-style parts and wording:** the “Old-style parts” and “Wording” lists in the Bundle 2 entry below.
  - [ ] **(3) Layout fixes, whole-app audit, and deleting this plan:** the “Layout” list below, then audit at 375×812 and 1440×900.

## Decisions

- 17 Dec 2026: on Plan, the answer and income are one card with a row for each person. The payday date and the account pay lands in move into the income sheet.
- 17 Dec 2026: Plan and Payday’s month heading opens a year of months, and the ‹ › arrows go.
- 17 Dec 2026: Plan’s answer scrolls away with the page instead of staying fixed on desktop.
- 17 Dec 2026: on the phone, Plan’s items come before the links to changes and Payday, and by destination each person’s amounts in words replace the share bar and percentages.
- 17 Dec 2026: the item editor opens beside the list from 1180px, over the right edge from 768px and from the bottom on phones. Duplicate and Remove are at the end of the form.
- 17 Dec 2026: the button that confirms removing or discarding is Ink, not red.
- 17 Dec 2026: Payday is one card with every move, each with Copy and **Sent it**, and no green box for the next one. The next amount is still copied.
- 17 Dec 2026: joint moves that wait for someone’s share have dashed circles and regular weight, and can still be ticked early.
- 17 Dec 2026: Payday’s moves lead with the amount, “Send £1,400.00 to Monzo Joint”.
- 17 Dec 2026: the remaining screens go in two bundles. Bundle 1 skips the drawn examples, because its screens reuse agreed components; the owner reviews the built screens instead.
- 17 Dec 2026: Spending is one page. The separate Amex page is merged into it, its links land on the right month and row, and the pots fold above the list below 1180px.
- 17 Dec 2026: Moves keeps one tick per transfer and one button for the rest, as payday steps in a single card grouped by account, with the pots beside it.
- 17 Dec 2026: on Sort, waiting rows sit under a folded **Waiting** heading like Placed; asking, notes and rules are under **More pots**; **Placed** opens in place; the ⋯ menu goes (it stays on Spending).
- 17 Dec 2026: Sort’s All sorted card opens Moves with **Make the moves** instead of one **Sent it**, because each transfer is ticked there.
- 17 Dec 2026: Home takes the example’s date header now; other screens keep the pine header until their turn in step 6.
- 17 Dec 2026: a plan shortfall is the Household plan’s sentence with one **Make the plan fit** action, not a banner or a task.
- 17 Dec 2026: page colour is Pale pebble `#EFEEEB`, replacing Limewash; keep existing ochre and hedgerow green.

- 15 Dec 2026: page colour is Limewash `#F0EFEA` against hedgerow-green navigation (`design-system.md`, Colour).
- 16 Dec 2026: draw all states and one non-Home screen before componentising, to avoid abstracting from one workflow.
- 17 Dec 2026: Sort is the non-Home screen; desktop is where Upload → Sort → Moves happens until statement export is automated, but phone Sort is never cut down.
- 17 Dec 2026: this plan lives in the repo as a temporary file; critiques are not committed.

## Status and log

Current step is **7, final pass**, PR 1 of 3 (CSS cleanup) is open. Every screen is built and Bundle 2 has merged. Newest entry first, with date, who or what tool, and the next action.

The sticky Home header passed the iPhone appearance check. The owner preferred the way Spending and Plan let their date headers scroll away. The shared scrolling treatment is on `codex/mobile-header-scroll` and awaits an iPhone check.

- 17 Dec 2026, Claude Code: step 7, PR 1 of 3, the CSS cleanup. Pointed every use of the old aliases at the real tokens (`--pine` → `--hedgerow`, `--cream` → `--pale-pebble`, `--charcoal`/`--text` → `--ink`, `--card`/`--surface` → `--paper`, `--line`/`--border` → `--lichen`, `--line-strong` → `--pebble`, `--soft-fern`/`--surface-selected` → `--linen`, `--muted`/`--text-muted` → `--moss`, `--accent`/`--positive` → `--hedgerow`, `--surface-sunken` → `--surface-subtle`) and deleted the alias definitions. The button line-height variable that was also called `--line` is now `--button-line`. Deleted the unused styles after checking each name against the code: the budget, account-menu, sidebar-status, spending-big, pot-chart, carry-over and move-sheet rules in `styles.css`, all of `PotPage.css` (it was never imported), the `wait-menu*` rules, and PageFrame's workspace shape (`shape`, `panel`, `regions`, `contentWidth`, the `.workspace*` rules and `--page-workspace`). Contrast, token and PageFrame tests follow the new names. Compared main and the branch on synthetic data at 375×812 and 1440×900: all 16 pages are pixel-identical with identical computed styles, and so are the setup screens and the sheets opened by each page's buttons (202 checked; the 6 that differed on the first run matched on rerun, and in two of them main differed from itself). `npm run check` passed. Still unused and left for PR 2: `.waiting-go`, `.record-head`, `.settings-row-end`, `.tracker-card`, `.step--waiting`, `.step__icon--done` and `--todo`, the `--home-column` and `--home-reading` tokens, and Sheet's panel placement (`#workspace-panel`), which no page provides any more. Next PRs: (2) the old-style parts and wording, then (3) the layout fixes, the whole-app audit and deleting this plan.
- 17 Dec 2026, Codex: restored Home’s scrolling date and account header. Home, Spending and Plan now share a fixed Pale pebble status background with no controls. Verified all three tabs at 375 × 812 in Chromium with simulated standalone styling and 0px and 59px top insets, and at 1440 × 900. `npm run check` passed. Next, confirm that the date stays sharp on an iPhone Home Screen launch.
- 17 Dec 2026, Codex: made Home’s opaque date and account header sticky in portrait standalone mode so WebKit can extend its colour into the system status area. Kept the original header spacing. Checked synthetic Home in Chromium at 375 × 812 with simulated standalone styling and 0px and 59px top insets, including scrolling and account navigation, and at 1440 × 900. `npm run check` passed. Next, verify that the status area and date stay sharp on an existing Home Screen install and a fresh test install.
- 17 Dec 2026, Codex: added 24px below the existing date-header spacing in portrait standalone mode on phones. Checked synthetic Home at 375 × 812 with simulated standalone styling and 0px and 59px top insets, and at 1440 × 900 in Chromium. `npm run check` passed. Next, check the date and account button on an iPhone Home Screen launch.
- 17 Dec 2026, Codex (Impeccable adapt): removed the translucent status bar setting and fixed pine strip, and matched the mobile theme and launch colours to Pale pebble. Checked synthetic Home in Chromium at 375 × 812 and 1440 × 900, including phone scrolling and bottom navigation. `npm run check` passed. Next, verify the status bar on a physical iPhone with an existing Home Screen icon and a fresh install.
- 17 Dec 2026, Codex (Impeccable adapt): revised the status bar proposal using the Monzo reference. Match the iOS status bar to Home’s Pale pebble background and remove the translucent setting and Home’s fixed pine strip in the candidate. Check that the date and account button remain sharp and clear of the Dynamic Island, with no visible colour seam on launch or scroll. Verify on a physical iPhone with synthetic data before shipping.
- 17 Dec 2026, Claude Code: built Plan and Payday as drawn, and restyled the top-up picker and confirmations. Compared production builds of main and the branch at 1440, 820 and 375, opening each page by its link and its main sheets from there; the other pages match main, apart from their confirmations, menus and empty states. npm run check passed; no independent critique was run. Next: owner reviews the PR locally, then step 7. For step 7 to pick up:
  - **Old aliases:** `--pine`, `--cream`, `--charcoal`, `--card`, `--line`, `--line-strong`, `--soft-fern`, `--muted` and the names built on them, such as `--bg`, `--text`, `--accent` and `--border`.
  - **Unused styles:** 31 classes in `styles.css` (`pot-chart*`, `move-pot-*`, `budget-mobile-*`, `budget-month-actions`, `spending-*` and others), most of `PotPage.css`, the `wait-menu*` rules in `WaitingList.css`, and `PageFrame`’s workspace shape.
  - **Old-style parts:** the renewal sheet, `BudgetInfoDialog`, account sign-in, the save conflict screen, and everything else still using `primary-button`, `secondary-button` or `text-button`; “›” typed as text on Pay where other links have the chevron icon.
  - **Wording:** Home’s payday step still says “Send to Monzo Joint · £1,400.00”, because the sentence comes from the domain layer; short dates on Pay, Check pots and ticked steps, such as “Sat 19 Dec”; “Within the current filters” when a search finds nothing and no filter is set; “Remembered on this computer” on a phone.
  - **Layout:** the sidebar is 216px, not 232px; the phone tab bar leaves room for a fourth destination; the selected item’s shape differs from the examples; Filter’s way out is an outline button on Spending and a quiet one on Plan.
- 17 Dec 2026, Claude Code: drew Plan, [the-month.html](examples/plan/the-month.html), and Payday, [your-moves.html](examples/payday/your-moves.html), with figures worked out by the app’s own code from a synthetic household, and checked them at 320, 375, 820 and 1440. Owner approved both, with the decisions above.
- 17 Dec 2026, Claude Code: reviewed Bundle 1 against main and fixed what it found: moved fields, errors, and disabled and chosen buttons into the foundation, because pages opened directly were missing them; restored the refund and return choices, select arrows and focus rings; and gave Check pots and Settings the main column’s width, with Check pots’ table back on tablets. Left: the top-up picker, shared with Pay and Check pots, keeps its green button and old fields. Owner approved it for merging. Next: Bundle 2, Plan and Payday.
- 17 Dec 2026, Codex: restyled Pay, Check pots, the shared panels, Your questions, Settings and Setup, and checked the covered entry points at 375 × 812 and 1440 × 900 against Spending. The editable Check pots table keeps its layout, and shared top-up and confirmation dialogs retain their existing treatment. Next: owner reviews Bundle 1 locally before any merge.
- 17 Dec 2026, Claude Code: added the screens this plan had missed (Plan, Payday, Your questions and the shared panels) and split what’s left into two bundles, as the owner agreed. Next: bundle 1, starting with Pay.
- 17 Dec 2026, Claude Code: built Spending as drawn, which the owner approved, and removed the Amex page with its table, day bands, avatars and toast. Added what the drawing left open: an Undo notice, folded Other months and Expecting back, and Upload in the phone ⋯ menu. Compared it with the example at 1440 and 375 and checked 320, 820 and 1180; no independent critique was run. Left: the filter, upload, manual entry and split panels keep the old look. Next: draw one example for Pay.
- 17 Dec 2026, Claude Code: drew Spending as one page, [this-month.html](examples/spending/this-month.html), with the month’s list in the main column and the task and pots beside it, folded above the list below 1180px; checked it at 320, 375, 820, 1180 and 1440. Proposed, not agreed: rows open in place, so the separate Amex page goes and its links land here. Next: owner approves or changes the drawing, then record its rules in design-system.md and build it.
- 17 Dec 2026, Claude Code: drew Moves and built it to the example, moved the shared frame and pots panel styles into the foundation, and redrew the back link, which was white on the pale page on phone Sort. Compared it with the example at 1440 and 375 and checked 320, 820 and 1200; no independent critique was run. Owner approved it for merging. Next: draw one example for Spending.
- 17 Dec 2026, Claude Code: built Sort from its four examples, with a read-only preview of the pots and the move in the domain layer; critiqued it (32/40, no major findings), fixed what it found, and checked it at 320, 375, 820 and 1440. npm run check passed. Left: the sort, split and upload sheets keep the old look until step 6, and whether another adult’s pots belong in More pots is the owner’s call. Owner approved it for merging. Next: step 6, starting with one drawn example for the screen opened most often.
- 17 Dec 2026, Claude Code: a second critique found Home had drifted from the examples (26/40), so rebuilt it on the shared cards, pay rows, steps, task links and side panel, reset the old global button and header styles inside the foundation, and checked phone, tablet and desktop. Left: the sidebar is still 216px (232px in the examples), the Home nav badge, and short dates in task lines. Owner approved Home for its PR. Next: build Sort against its examples in its own PR.
- 17 Dec 2026, Codex: addressed the nine Home critique findings, checked synthetic Home at phone and desktop sizes, and passed npm run check. Next: review the changes and finish the Home polish and audit.
- 17 Dec 2026, Codex: ran an independent Impeccable critique of Home at phone and desktop sizes; the local snapshot records three major and six minor findings. Next: address the review findings and polish Home.
- 17 Dec 2026, Codex: prepared the Home draft for review using existing payday actions, added scoped pot statuses and copy failure feedback, and passed npm run check. Next: critique and polish Home against all examples, including the wider household assessment and review grouping.
- 17 Dec 2026, Codex: limited positive wording to the displayed pots and added stale and attention explanations; npm run check passed. Next: complete the household assessment, Home states and review grouping before critique and polish.
- 17 Dec 2026, Codex: fixed the Home phone header overlap and stale-status precedence, updated the navigation regression, and passed npm run check; captured three Home states at both requested sizes. Next: review financial assessment accuracy and remaining example states, finish the Home audit and PR, then build Sort.
- 17 Dec 2026, Codex: stopped mid-transition at the user's request after 1,364 of 1,365 tests passed and desktop and phone captures. Next: finish Home against its example, fix the App.links regression, run the full check and visual audit, then make its PR.
- 17 Dec 2026, Codex: recorded the Sort constraint that actual transfers remain individually ticked in Moves. Next: build Sort in its own PR after Home.
- 17 Dec 2026, Codex: chose existing payday dates and transfer ticks for Home, and separate named personal plans on shared devices. Next: build the Home screen.

- 17 Dec 2026, Codex: prepared the visual foundation for review after local checks and Safari viewport inspection. Next: build Home against its example once the foundation lands.

- 17 Dec 2026, Codex: inspected the isolated Home and Sort views in Safari at 1440 × 900 and 375 × 812, including phone scrolling. Next: review the foundation changes and prepare the PR.

- 17 Dec 2026, Codex: applied the agreed foundation and passed npm run check; browser access was unavailable. Next: verify the isolated app at desktop and phone sizes and prepare the foundation PR.

- 17 Dec 2026, Codex: paused step 4 because the requested product-truth-only scope conflicts with applying the visual foundation. Next: clarify the intended scope.

- 17 Dec 2026, Codex: applied Pale pebble to shared example tokens and recorded the palette decision. Next: step 4, foundation PR in the app.

- 17 Dec 2026, Codex: reviewed Pale pebble with existing ochre in five Home and Sort states at desktop and phone sizes, including picker focus. Next: record the chosen palette before step 4.
- 17 Dec 2026, Codex: checked preferred Pale pebble against existing text and control colours; existing ochre passes. Next: confirm the palette and check it in the examples before step 4.
- 17 Dec 2026, Codex: checked Mushroom and darker ochre in five Home and Sort states at full desktop and phone viewports, including picker focus. Next: confirm the palette before step 4.
- 17 Dec 2026, Codex: compared Mushroom with darker ochre in Home and Sort captures at desktop and phone sizes. Next: confirm the palette and validate full-height interactive states before step 4.
- 17 Dec 2026, Codex: checked the preferred Mushroom page candidate against example colour roles; attention text needs adjustment and rendered checks remain outstanding. Next: resolve the palette before step 4.
- 17 Dec 2026, Codex: paused the foundation step to shape a review of the brand palette and Impeccable configuration. Next: resolve the palette direction with the user before step 4.
- 17 Dec 2026, Codex: corrected the remaining Amex row count in the Sort example and DESIGN.md. Next: step 4, foundation PR in the app.
- 17 Dec 2026, Codex: clarified tracker figures, Home actions, button emphasis, amount validation and move receipts in DESIGN.md. Next: step 4, foundation PR in the app.
- 17 Dec 2026, Codex: reviewed DESIGN.md against the examples. Next: clarify the reusable state and interaction rules before the foundation PR.
- 17 Dec 2026, Codex: recorded the system used by the finished Home and Sort examples in DESIGN.md, distinguishing proposals from current product behaviour. Next: step 4, foundation PR in the app.
- 17 Dec 2026, Codex: rechecked step 2 against the Home critique, shared the shell and controls across Home and Sort, and verified 34 matching phone and desktop renders. Next: step 3, record the system from the finished examples.
- 17 Dec 2026, Codex: extracted the existing wireframe components and tokens without changing their appearance. Next: step 3, record the system from the finished examples.
- 17 Dec 2026, Codex: clarified product boundaries and the longer-term planning and integration direction in PRODUCT.md. Next: step 2, componentise the examples.
- 17 Dec 2026, Codex: captured product context with both individuals and households as primary users. Next: step 2, componentise the examples.
- 17 Dec 2026, Claude: wrote this plan. Next: step 1.
