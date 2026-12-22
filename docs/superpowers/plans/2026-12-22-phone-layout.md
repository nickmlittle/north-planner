# One phone layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Home, Spending and Plan share one phone layout that decides what stays pinned and how scrolling works.

**Architecture:** A new `PageLayout` puts together the existing `PageHeader`, `useSectionTabs` and page body, and measures the pinned title row into CSS variables. `PageFind` is the one pinned find row. From 768px both return today's markup.

**Tech Stack:** React, TypeScript, CSS, Vitest with Testing Library. Playwright from the npx cache and the iOS simulator for checks only.

**Spec:** [docs/superpowers/specs/2026-12-22-phone-layout-design.md](../specs/2026-12-22-phone-layout-design.md)

## Global Constraints

- No change to desktop, saved budgets, calculations, the database or production. Tick keys and existing links keep their meaning.
- Pinned, in order: title row, section tabs, find box. Nothing pinned changes size while scrolling, searching or filtering.
- "Phone" means `MOBILE_QUERY` matches and `window.matchMedia` exists, as `useSectionTabs` has it. Plain jsdom therefore still shows every section.
- Settings, Setup, Payday, Pay, Sort, Moves, Check pots and Your questions keep today's header.
- Tokens only in CSS. Targets are at least 44 by 44px. No new visible elements beyond the spec.
- Synthetic data only (Ada, Ben). Screenshots and scripts stay in the scratchpad.
- No subagents without asking. No parallel lanes. Never touch the simulator's production North tab.
- Stage named paths. End commit messages with the session's attribution lines. Every commit passes `npx tsc --noEmit` and `npx vitest run`.
- Ask before opening the pull request and before merging.

## Review Focus

1. **Back after changing month in Transactions.** Spending stays on screen between those entries, so Back must show the section that entry had. (Task 1)
2. **Opening Spending from Home's Coming up.** Home's section must not carry into Spending's entry; both have one called `household`. (Task 1)
3. **A search with no matches, or one match, from far down a long list.** The box stays put and the result sits under it, not above the screen. (Task 4)
4. **Larger text or a long figure wraps the title row.** Tabs and find box move down with it; nothing is covered. (Task 2)
5. **Turning the phone, or crossing 768px, with a search typed or Pay open.** The search and section survive, and no pinned gap is left behind. (Tasks 2 and 5)

## Files

| File | Holds |
| --- | --- |
| `src/components/ui/PageLayout.tsx`, `.css`, `.test.tsx` (new) | Order, sections, measuring, scrolling |
| `src/components/ui/PageFind.tsx`, `PageFind.test.tsx` (new) | The find row; its styles are in `PageLayout.css` |
| `src/components/ui/PageHeader.tsx`, `.css` | Gains `figure` and `dateInPage`; loses `pinnedTitle` |
| `src/components/ui/SectionTabs.tsx`, `Tabs.css` | Section kept per history entry; fixed offsets go |
| `src/pages/Home.tsx`, `SpendingTrend.tsx`, `SpendingRecordView.tsx`, `SpendingRecord.tsx` | Content only |
| `src/pages/PlanScreen.tsx`, `PlanPage.tsx`, `PlanAnswer.tsx`, `PlanToolbar.tsx`, `PlanTable.tsx` | Items and Pay |
| `docs/design/examples/*`, `docs/design/design-system.md`, `README.md` | Drawings and guidance |

---

### Task 1: Each history entry keeps its own section

**Files:** Modify `src/components/ui/SectionTabs.tsx`. Test `src/pages/SectionTabs.test.tsx`.

**Interfaces — produces:** `useSectionTabs({ label, tabs, initial })` also returns `show(id: string, options?: { focus?: boolean }): void`. `focus` moves focus to that section's panel after it shows. History state becomes `northSection: { page: label, id }`; a value for another `page` is ignored.

- [ ] **Step 1: Write failing tests**
  - `returns to each entry's own section while the page stays on screen`: render Spending's trend on a phone; choose Transactions; `navigateTo({ month: '2026-10' })`; still Transactions; choose Household; `history.back()`; `await waitFor` Transactions selected.
  - `never takes another page's section`: with `{ northSection: { page: 'Home sections', id: 'yours' } }` in state, Spending opens on `Household`.
  - `leaves history alone from 768px`: state stays `null`.
  - Update the existing assertion to `{ northSection: { page: 'Home sections', id: 'household' } }` and the restore test's state to match.
- [ ] **Step 2:** `npx vitest run src/pages/SectionTabs.test.tsx`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** While tabs show, every entry is stamped with its section, on mount and on `popstate`. `navigateTo` also fires `popstate`, so the handler reads the entry: a stamp for this page selects that section; no stamp writes the current one. Spread existing state when writing.
- [ ] **Step 4:** Run that file, then `npx vitest run src/App*.test.tsx`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: each history entry keeps its own page section`.

### Task 2: PageLayout, with Home on it

**Files:** Create `PageLayout.tsx`, `PageLayout.css`, `PageLayout.test.tsx`. Modify `PageHeader.tsx`, `PageHeader.css`, `Tabs.css`, `ui/index.ts`, `src/pages/Home.tsx`, `Home.css`.

**Interfaces — produces:**

```ts
// PageHeader: two new props
figure?: ReactNode      // in the phone's title row
dateInPage?: boolean    // phone: the row leaves out date and basis

type PageSections = { label: string; tabs: SectionTab[]; initial?: string }
type PageLayoutParts = { phone: boolean; panel: (id: string) => HTMLAttributes<HTMLElement>; show: (id: string, options?: { focus?: boolean }) => void }
function PageLayout(props: {
  header: Omit<ComponentProps<typeof PageHeader>, 'figure' | 'dateInPage' | 'portal'>
  /** The phone's title row, where it differs from the header's title. */
  phoneTitle?: ReactNode
  figure?: ReactNode
  card?: ReactNode
  sections?: PageSections
  className: string        // the page frame
  bodyClassName: string    // home-split, trend-body, pictures, home-grid plan-grid
  frameRef?: Ref<HTMLDivElement>
  onClickCapture?: MouseEventHandler<HTMLDivElement>
  children: (parts: PageLayoutParts) => ReactNode
}): ReactElement
```

CSS variables on `<html>`, set only while a `PageLayout` is on a phone and removed when it leaves: `--pinned-title`, `--pinned-tabs`, `--pinned-find`, in px.

- [ ] **Step 1: Before changing styles, capture desktop.** In the scratchpad, script Home, Spending, transactions and Plan (list and open editor) at 1440 × 900 and 2000 × 1100, `?today=2026-11-09`, from `/scripts/baseline-seed.html`. Use a free port. Keep as `before/`.
- [ ] **Step 2: Write failing tests** in `PageLayout.test.tsx`, with a `#mobile-header-page-slot` in the document:
  - `phone order`: slot holds title, figure, menu and no date; the page holds date, basis, card, tablist, panel in that order.
  - `measures the title row`: with `.mobile-app-header` `offsetHeight` stubbed to 96, `--pinned-title` is `96px`; after the `ResizeObserver` callback with 130 it is `130px`; on unmount all three are removed.
  - `sideways`: with `(orientation: landscape)` matching, `--pinned-title` is `0px`.
  - `from 768px`: DOM is header, then body with card and children; no `.page-date`, no variables, no figure.
  - `show with focus`: the chosen panel is `document.activeElement`.
  - In `SectionTabs.test.tsx`, Home's existing tests keep passing unchanged.
- [ ] **Step 3:** Run both files. Expected: FAIL, `PageLayout` not found.
- [ ] **Step 4: Implement `PageLayout`.** Measure in a layout effect so the first paint is right, then with `ResizeObserver` on the app header plus `resize` and orientation changes. The date block is `<div className="page-date">` with today's two date classes.
- [ ] **Step 5: Styles.** Tabs pin at `--pinned-title`; `html` scroll padding is the sum of the three. Title row: `figure` sits on the name's line, wrapping under when it doesn't fit; when a `.page-header-menu` is present it always has its own full-width row. Menu and account centre on the name's line. The background runs up through the safe area. Remove `1.25 * var(--text-2xl)` offsets from `Tabs.css` and `PageHeader.css`.
- [ ] **Step 6: Move Home.** `card` is `HomeNext`; sections and `initial` as now; Home stops calling `PageHeader` and `useSectionTabs`.
- [ ] **Step 7:** `npx vitest run`. Look at Home at 375, 320 and 430. Compare desktop with `before/`: no differing pixels.
- [ ] **Step 8:** Commit `feat: one page layout, with Home on it`.

### Task 3: Spending's trend on it

**Files:** Modify `src/pages/SpendingTrend.tsx`, `SpendingTrend.css`. Test `SectionTabs.test.tsx`, `SpendingTrend.test.tsx`.

- [ ] **Step 1: Failing test** `puts Spending's month and ⋯ in the title row and its date in the page`: on a phone, the slot has the `November` button and `More Spending options`, not "Spending recorded to"; the page has it.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Move the trend onto `PageLayout` with `bodyClassName="trend-body"`. No figure.
- [ ] **Step 4:** Run both files, compare desktop. Expected: PASS, no difference.
- [ ] **Step 5:** Commit `feat: Spending's trend uses the page layout`.

### Task 4: The find row, and the transactions page

**Files:** Create `PageFind.tsx`, `PageFind.test.tsx`. Modify `PageLayout.css`, `SpendingRecord.tsx`, `SpendingRecordView.tsx`. Test `Spending.test.tsx`, `SpendingPage.test.tsx`.

**Interfaces — produces:**

```ts
/** Pins on the phone while its parent is on screen. `query` changing puts the results directly under it. */
function PageFind(props: { query: string; className?: string; chips?: ReactNode; children: ReactNode }): ReactElement
```

Desktop keeps `.find` with the chips inside. On the phone the chips are a sibling after it.

- [ ] **Step 1: Failing tests**
  - `PageFind`: phone chips are outside the pinned row, desktop chips inside; `--pinned-find` is its height and `0px` once it goes; a new query while scrolled past the row's natural place calls `scrollTo` with that place; clearing the query doesn't scroll.
  - Transactions on a phone: the slot has the month button, `£918.66 spent` in the same form as the page's own figure for the seed, and ⋯; there is no second month heading in the page; "Other months" is a sibling after the find row, inside the same parent.
  - `a filter adds its count to the button, not height to the row`: button text is `Filter · 1`, its chip is outside the row.
  - `searching changes the figure`: the title row says `N transactions · £X`, politely announced.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** The record uses `PageLayout` with `bodyClassName="pictures"`; its `phoneTitle` is the month menu with id `spending-month`, so labels and focus that use that id still work; the same control stays the section heading on desktop. The find row is a direct child of the body on the phone so it stays through "Other months". With no card or no upload: title and empty state, no figure or find row.
- [ ] **Step 4:** `npx vitest run src/pages src/App.links.test.tsx`, compare desktop. Check `?transaction=` and `?pot=` links land clear of the pinned rows.
- [ ] **Step 5:** Commit `feat: transactions keep their month and find box in reach`.

### Task 5: Plan, with Items and Pay

**Files:** Modify `PlanScreen.tsx`, `PlanPage.tsx`, `PlanAnswer.tsx`, `PlanToolbar.tsx`, `PlanTable.tsx`, `src/foundation-components.css`. Test: create `src/pages/PlanPhone.test.tsx`; modify `PlanScreen*.test.tsx`, `App.links.test.tsx`.

**Interfaces:** Consumes `PageLayout`, `PageFind`, `show`. Produces `PlanFigure({ document, month, today })`, today's status from `PlanAnswer`, used by both the title row and the desktop heading.

- [ ] **Step 1: Failing tests** in `PlanPhone.test.tsx`, a phone with the baseline household, January 2027:
  - Title row: `January` month button, `£1,141.87 over your pay`, `Add item`. One h1, `Plan, January 2027`. Date in the page.
  - Tabs `Items` and `Pay`; Pay's name is `Pay, Needs attention` with its mark when someone is over, and `Pay` with no mark otherwise.
  - Items holds the find row and list, no visible count or total; after searching, `1 item` and its sum show above the results.
  - Pay holds Ada, Ben, Change, and `Payday for January`; there is no `More for January` panel elsewhere.
  - `Show Ada's items` selects Items, sets Owner to Ada, and focuses the Items panel.
  - `northEditIncome` opens Pay with the income sheet; `northEditItem`, `planItemId` and `reviewPersonId` open Items.
  - `planDestination`: no tabs, no figure, the destination chip and its items.
  - No items and no income: no tabs, `Start your plan`. No items but income: both tabs.
  - Changing month keeps the section and the search. Switching to 768px and back keeps both.
  - No `.plan-sticky-band` on a phone after scrolling an open group, and its in-table heading stays visible and focusable.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** On the phone `PlanRest` goes inside the Pay section after the people's card, and the aside isn't rendered; on desktop both stay where they are. `PlanTable` passes no sticky groups and `stickable={false}` on phones. Remove Plan's `--page-sticky-top`.
- [ ] **Step 4:** Update existing phone tests whose layout changed on purpose; list each in the commit body. Don't loosen any others.
- [ ] **Step 5:** `npx vitest run`, compare desktop including the open editor.
- [ ] **Step 6:** Commit `feat: Plan shows Items or Pay under the shared phone layout`.

### Task 6: Take out what nothing uses

**Files:** Modify `PageHeader.tsx`, `PageHeader.css`, `PlannerHeader.tsx`, their tests, `Tabs.css`, `styles.css`.

- [ ] **Step 1:** Add a test that the three pages' sources don't import `PageHeader` or `useSectionTabs`.
- [ ] **Step 2:** Remove `pinnedTitle`, `.page-header-pinned`, `--header-scrolled` and their tests. Keep `is-scrolled`, which draws the hairline on other pages.
- [ ] **Step 3:** `npx vitest run && npx tsc --noEmit`. Look at Settings, Pay and Sort at 375: unchanged from `main`.
- [ ] **Step 4:** Commit `refactor: drop the old pinned headers`.

### Task 7: Drawings and guidance

**Files:** Modify `docs/design/examples/{shell.css,components.css,sections.js,README.md}`, `home/*.html` with section tabs, `payday-flow/home.html`, `spending/{trends,this-month}.html` and their CSS, `plan/{the-month,keeping-up}.html`, `plan/{plan,keeping-up}.css`, `docs/design/design-system.md`, `README.md`.

- [ ] **Step 1:** Move the phone title row, date and find rules from `keeping-up.css` into `shell.css` and `components.css`. Apply to every example that has section tabs, `this-month.html` and `the-month.html`, which gains Items and Pay below 768px.
- [ ] **Step 2:** Make "Phone page layout" current behaviour, with Plan's interim title and sections. Bring "Page header", "Section tabs", "Plan", "Layout being tested" and README's iPhone paragraph into line.
- [ ] **Step 3:** Capture every changed example at 375 and 1440, before and after. Desktop is unchanged; `keeping-up.html?phone` is unchanged.
- [ ] **Step 4:** Commit `docs: the phone layout, drawn and described as built`.

### Task 8: Check it, then show it

- [ ] **Step 1: Browser script** at 375 × 812, 320 × 568, 430 × 932 and 812 × 375 sideways, on all four pages. Assert: pinned rows have the same height and position at rest, scrolled, searching and filtering; tabbing through each page never leaves focus under a pinned row or the bottom menu; the last row clears the menu; no sideways scroll; root text at 130% covers nothing.
- [ ] **Step 2:** Each page beside its drawing at 375. List anything without a counterpart.
- [ ] **Step 3: iOS simulator.** Boot one that is shut down (iPhone 17e, and SE for 375 wide), never the iPhone 17. Safari and Add to Home Screen: touch scrolling, find box with the keyboard at the top and part-way down, month menu, safe areas, top blur. Shut down only what was booted. If a gesture can't be driven from here, say so and ask the owner to try it.
- [ ] **Step 4:** `npm run check`. If slow tests were added, `node scripts/record-test-durations.mjs`.
- [ ] **Step 5:** Show the owner the phone screens. Wait for their go-ahead before opening the pull request, and again before merging.
