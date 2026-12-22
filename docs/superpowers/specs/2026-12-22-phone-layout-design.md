# One phone layout for Home, Spending and Plan

**Status:** for review · 22 December 2026 · branch `phone-layout` · step 2 of 4 towards [Plan, kept up to date](../../design/design-system.md#plan-kept-up-to-date)

Figures and names here are synthetic.

## Why

Home and Spending show one section at a time under a pinned header, and Plan doesn't. The header and tabs are shared, but Home and Spending each put the layout together themselves. The owner wants one layout that decides what stays pinned and how scrolling works, so the pages behave the same and the new Plan in step 3 only has to supply content.

## Goals

- Below 768px, Home, Spending (the trend and its transactions page) and Plan use one layout component. No page has its own pinned header or scrolling code.
- Only the title row, the section tabs and a list's find box stay pinned. None of them changes size while scrolling, searching or filtering.
- Every item, figure and action on the phone today can still be reached.

## Not in this step

- The new Plan: find-or-add, prices under a row, Coming up, the cover step (step 3). The price reminder (step 4).
- Any change to desktop, saved budgets, calculations, the database or production.
- Settings, Setup, Payday, Pay, Sort, Moves, Check pots and Your questions. They keep today's header.

It fails if someone edits the wrong month, if anything sits behind the pinned rows or bottom menu, or if desktop moves.

## Decided with the owner

1. **Until step 3, Plan's title is its month,** as on Spending. Edits apply from the month shown, so it stays in sight. Its sections are Items and Pay.
2. **One layout component around the existing header, tabs and account button.**

## Approaches considered

| | Trade-off |
| --- | --- |
| **One component around the shared parts (chosen)** | Other pages keep their header. The title row still lives in the app's outer header, so the two parts must stay in step. |
| One component with its own header and account button | Everything pinned is in one place, but the account button and save warning exist twice, or every page moves. |
| A fixed header over a separate scrolling area | Content can't pass under the header, but the page itself stops scrolling, which risks tap-to-top, returning to your place and the keyboard on iPhone. |

For Plan until step 3, the owner chose the month as title over "Plan" with a month that scrolls away (nothing would say which month you're editing) and over this month only (January couldn't be opened on the phone).

## What each page shows

| | Title row | Scrolls away | Sections | Find box |
| --- | --- | --- | --- | --- |
| Home | December | Date, basis, card | To do, Household, Yours or each adult, Coming up | None |
| Spending | December ⌄, ⋯ | Date, basis | Household, Yours or each adult, Transactions | None |
| Spending's transactions | December ⌄, £918.66 spent, ⋯ | Back link, date, basis | None | Search, Filter |
| Plan | December ⌄, ✓ £1,541.76 to spare, + | Back link, date, basis | Items, Pay | Items: Search, Filter |

The account button ends every title row.

```
December ⌄                 [+] (A)   pinned
! £1,141.87 over your pay            pinned
Tuesday 8 December                   scrolls away
Items              Pay !             pinned
[Search            ] [Filter]        pinned
> Home 7                   £745.20
```

### Title row

- A figure shares the name's line where the row has no other button. With a ⋯ or +, it always takes its own full-width line below, so a longer figure during a search can't change the row's height.
- + stays on Plan until step 3's box can add items.

### Plan

- **Items** has the list and its empty states. Its count and total leave the screen, as in the drawing, but stay for screen readers. While a search or filter is on, they show above the results, because no other figure gives that sum.
- **Pay** has each person's part with Change, the "Make January fit before…" line, then today's More links: anything new, changes since last month, Payday. Its tab carries the attention icon when someone is over.
- **Show Ada's items** in Pay switches to Items with the filter on.
- A plan with no items and no income has one section, so no tabs. A link to one destination shows Items alone, without tabs or the figure, as today.
- An open group's heading no longer pins on the phone. It still does on desktop.

### Find box

- Chips for filters that are on sit under the pinned box and scroll away. The Filter button carries the count, **Filter · 1**, on both pages.
- Typing puts the first result directly under the box. Clearing Plan's search returns to where you were, as today.

## How it behaves

- **Order.** The component places the title row, back link, date and basis, card, tabs, then the section. Pages can't change that order or set pinned positions.
- **Pinned positions are measured,** from the title row's real height including the safe area. The tabs, find box and scroll padding all use that one measurement. It updates on rotation, resize, font loading and larger text.
- **Scrolling.** The page itself scrolls. Switching section with the tabs pinned starts the new section just under them; otherwise the page keeps its place.
- **Links.** Every existing link keeps its meaning. A link to an item or destination, or to a person's items, opens Items. One that opens income opens Pay. A pot opens on its Home section. The chosen section stays in the history entry, not the link. Back and forward restore it, including when the page stays on screen between entries.
- **Focus.** A focused control is never under a pinned row, the bottom menu or the keyboard. Tab order is title row, content above the tabs, tabs, find box, section. If a page switches section for you, focus goes to what you asked for.
- **Screen readers.** One h1 per page. Plan keeps "Plan, December 2026", though it shows only the month. The find box is inside its section's panel. The tabs' roles and arrow keys don't change.
- **Sideways phones.** As today, the title row scrolls away and the tabs pin at the top. The find box scrolls too, because the screen is too short for three pinned rows.
- **iPhone app.** The title row keeps its solid background up through the safe area, which stops iOS blurring the top.
- **From 768px** the component returns the page as it is today, with the same markup, styles and focus order.

## Code

- A new shared component in `src/components/ui` owns the order, measurement and scrolling. It uses `PageHeader`, `useSectionTabs` and the app header's slot. The pages pass content and stop calling those two directly.
- One shared find row serves Plan and Spending on the phone. Each keeps its own filters.
- `PageHeader` gains the figure. Its date and basis move into the page on these pages only.
- Plan's swap of date for month (`pinnedTitle`) and the fixed sums for the tabs' position are removed.

## Drawings and guidance

- The shared phone layout moves out of `plan/keeping-up.css` into the examples' shared files. Every Home and Spending example with section tabs, `spending/this-month.html` and `plan/the-month.html` use it. `the-month.html` shows the interim Plan at phone width; `keeping-up.html` stays as step 3's target.
- In the design system, "Phone page layout" becomes current behaviour and says what Plan has until step 3. "Page header", "Section tabs", "Plan" and "Layout being tested" are brought into line. README's paragraph on the iPhone app and the examples' README are updated.

## Checks

**Tests first,** beside the code: what each page puts in each region, sections and statuses, every link above, Back and forward between sections, focus after a switch, search, filters and chips, empty plans, and the desktop markup.

**In the browser,** with synthetic data:

- 375 × 812, 320 × 568 and 430 wide, plus sideways: pinned heights stay the same while scrolling, searching and filtering, and the last row clears the bottom menu.
- Desktop at 1440 × 900 and 2000 wide: screenshots from before and after match.
- Each page beside its drawing. Anything without a counterpart is listed.

**In the iOS simulator,** before the pull request: Safari and the installed app, touch scrolling, the keyboard with the pinned find box both at the top and part-way down, safe areas and the top blur. The simulator's Safari has a production North tab, which must not be touched.

Then `npm run check`, a phone-sized look for the owner before the pull request, and their go-ahead before merging.

## Left to the builder

Names, props, and how the measurement is made, provided pages can't set pinned positions and nothing visibly jumps on first paint.
