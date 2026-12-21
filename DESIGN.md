---
name: North
description: A household money planner that reads like a calm, well-made room.
colors:
  pale-pebble: "#efeeeb"
  paper: "#fdfdfa"
  linen: "#e7e5de"
  lichen: "#d0d0c7"
  pebble: "#808179"
  moss: "#61655b"
  ink: "#1f241f"
  oak: "#7e5b3b"
  hedgerow: "#1c3929"
  hedgerow-raised: "#304c3c"
  hedgerow-muted: "#b4c2b6"
  fern: "#376441"
  ochre: "#84652b"
typography:
  heading:
    fontFamily: "Onest, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: "28px"
  body:
    fontFamily: "Onest, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: "24px"
  small:
    fontFamily: "Onest, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "18px"
rounded:
  bar: "2px"
  control: "6px"
  card: "8px"
  sheet: "12px"
  pill: "999px"
spacing:
  space-1: "4px"
  space-2: "8px"
  space-3: "12px"
  space-4: "16px"
  space-5: "24px"
  space-6: "32px"
  space-7: "48px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "#404540"
  button-primary-disabled:
    backgroundColor: "{colors.linen}"
    textColor: "{colors.moss}"
  button-outline:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "44px"
  button-outline-hover:
    backgroundColor: "{colors.pale-pebble}"
  button-small:
    typography: "{typography.small}"
    padding: "0 12px"
    height: "44px"
  button-quiet:
    textColor: "{colors.ink}"
    padding: "0 8px"
    height: "44px"
  button-icon:
    rounded: "{rounded.control}"
    size: "44px"
  card:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.card}"
    padding: "12px 16px"
  field:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: "44px"
  pot-option:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
    height: "44px"
  nav-item-selected:
    backgroundColor: "{colors.hedgerow-raised}"
    textColor: "{colors.paper}"
    rounded: "{rounded.control}"
  tab-icon:
    rounded: "{rounded.control}"
    width: "56px"
    height: "28px"
  tab-icon-selected:
    backgroundColor: "{colors.hedgerow-raised}"
    textColor: "{colors.paper}"
  nav-count-badge:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.hedgerow}"
    rounded: "{rounded.pill}"
    height: "22px"
  segmented:
    backgroundColor: "{colors.linen}"
    rounded: "{rounded.control}"
    padding: "2px"
  segmented-option-selected:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    height: "44px"
  sheet:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sheet}"
    width: "560px"
---

# Design System: North

Tokens live in [src/styles.css](src/styles.css); shared components in [src/foundation-components.css](src/foundation-components.css) (screens opt in with `.north-foundation`) and [src/components/ui](src/components/ui). Rationale, product language and the full component rules are in [docs/design/design-system.md](docs/design/design-system.md); the [examples](docs/design/examples/README.md) show each state with synthetic data and are not evidence of shipped capability. Behaviour is in [README](README.md) and [PRODUCT.md](PRODUCT.md).

## Overview

**Creative North Star: "Light Walls, Painted Joinery"**

North is a financial planner first, furnished like a calm, well-made room: plaster-pale walls, paper surfaces, stone borders and one deep bottle-green region for navigation, like painted joinery. The contrast between light walls and dark joinery is what makes it recognisable; an all-beige palette would read as a generic tasteful default. It is warm and understated, never rustic: no heritage serifs, menu-board styling, cool greys, stark whites or saturated dashboard colours.

Structure comes from type, alignment and spacing before containers. Not everything gets a card, icon or badge. The phone comes first and shows Home’s and Spending’s sections one at a time; desktop arranges the same content in the same order into columns and a side panel rather than adding different content.

**Key Characteristics:**
- One sans family (Onest) for everything, including the wordmark.
- Hedgerow is for navigation and a page’s one next-thing card; actions are Ink.
- Thin warm borders, tailored corners, almost no shadow.
- Colour reports an assessment and always comes with a word.
- Every interactive target is at least 44px.

## Page principles

What made Home work. Apply them when Spending, Plan or a new page is designed; they don’t describe those pages as they are today.

1. **Whose money.** Household and Yours stay separate, each with its own status. A thing follows its account, so a shared card is household spending whoever holds it.
2. **One thing leads.** At most one Hedgerow card, for the next thing to do. Everything else is quieter, and with nothing to do there’s no card to fill.
3. **Width has a job.** A wide screen puts different questions side by side rather than stretching one list or leaving half the screen empty. The phone takes them one at a time: a row of their names under the header, each carrying its section’s status.
4. **Say what it means.** Pace and outcomes are in words, not only bars, and no figure or prediction is shown unless it’s true.
5. **Act in place.** An action is confirmed where it was done, with Undo.

The Coming up timeline and pinned pots are Home’s own. Another page takes one only when it has its own need for it.

## Colors

Warm neutrals carry the page; one dark green anchors navigation and a page’s one next-thing card; oak, fern and ochre carry meaning.

### Neutral
- **Pale pebble** (#efeeeb): the page, and the hover tint on rows and outline buttons.
- **Paper** (#fdfdfa): cards, sheets, fields, menus; text and badges on Hedgerow.
- **Linen** (#e7e5de): hairlines inside a card, progress tracks, the segmented tray, disabled filled buttons.
- **Lichen** (#d0d0c7): card, sheet and section borders.
- **Pebble** (#808179): field and control borders (3:1 on every light surface), the dashed waiting marker, the ghost segment on a bar.
- **Moss** (#61655b): supporting text, placeholders, chevrons, disabled text.
- **Ink** (#1f241f): text, filled buttons, the chosen border, the focus ring.

### Anchor
- **Hedgerow** (#1c3929): the sidebar, the phone tab bar and the next-thing card.
- **Hedgerow raised** (#304c3c): the selected navigation item.
- **Hedgerow muted** (#b4c2b6): unselected navigation labels and secondary text on Hedgerow.

### Accent and status
- **Oak** (#7e5b3b): progress fills and month-picker marks.
- **Fern** (#376441): section status and outcome when on track or funded.
- **Ochre** (#84652b): attention status, warning and field-error icons, the 2px error border.

### Named Rules
**The One Joinery Rule.** Hedgerow appears in the navigation region and in at most one card on a page, the one for the next thing to do (today, Home’s next-up card). A filled button, a link, a heading or a toast on a light surface is never Hedgerow.

**The Assessment Colour Rule.** Only an assessment of a whole picture is coloured (section status, payday outcome). Item status, “Not up to date” and every figure stay Ink, and every status pairs its colour with a word and icon.

Older screens still use pre-foundation values from styles.css (warning and critical tints, an orange alert dot, Hedgerow toasts and sheet titles). They are being retired screen by screen and are not for new work.

## Typography

**Font:** Onest, self-hosted variable WOFF2 with `font-display: swap`, falling back to system-ui. Open shapes and sturdy figures; character comes from the words, not a second display face.

### Hierarchy
- **Title** (700, 28/35px): the month over the header’s date on Home and Spending.
- **Heading** (700, 20/28px): section headings, sheet titles, the amount a Moves card leads with.
- **Body** (400, 16/24px; 600 for names, figures, statuses and buttons): main text, trackers, fields, task links.
- **Small** (400, 13/18px; 600 for the header date and quiet headings): supporting lines in Moss, notes in Ink, small buttons, count badges, phone tab labels (600, 700 when selected).

Three weights only: 400, 600, 700 (800 for the wordmark alone). The header’s today line is Small at 600 in Ink over the basis in Moss. Write dates in full, as people say them: “9 November”, **Tuesday 8 December** in the header.

**The Figures Rule.** Amounts use lining figures. Use `tabular-nums` only where amounts change in place or line up in a column (amount fields, transaction and plan columns), and set it after any `font` shorthand, which resets it.

## Layout

- **Phone, below 768px:** one column, 16px gutters (20px from 641px), a fixed Hedgerow tab bar (60px plus the safe area) and a date header that stays pinned when upright, gaining a hairline once the page scrolls (Plan’s date gives way to its month) and scrolling away on its side. Home and Spending show one section at a time under section tabs that pin beneath it.
- **From 768px:** a Hedgerow sidebar, 232px expanded or a 68px icon rail, replaces the tab bar; 48px side gutters; the page is at most 1208px including them.
- **From 1180px:** a 320px side panel (Things to do, pots, More for the month) sits beside the main column, divided by a Lichen line and 32px. Below 1180px it follows the main content.
- **Home:** its own columns. From 1380px Coming up, Household and Yours, up to 1504px and centred; from 1100px Coming up beside the two stacked; below, one column. The next-up card is today’s stop on the Coming up line.
- **Rhythm:** steps of 4, 8, 12, 16, 24, 32 and 48px, measured between visible edges. 32px from page header to the first section; 32px between sections on the phone, 48px on desktop; 8px from a heading to its content; cards pad 12px by 16px inside a 1px border.
- **Trackers:** one shared card on the phone; from 768px each is its own card, two columns when each can be 280px, 16px apart.
- **Measures:** task-page lists use the main-column width (744px); single steps and notes keep to 60ch.

## Elevation & Depth

Flat, tonal and bordered: cards, fields and rows carry no shadow. Depth is Paper on Pale pebble with a Lichen edge. Shadow is only for what floats above content.

**Shadow Vocabulary**
- **Pop** (`0 8px 24px #12241c30`): menus, the month picker, the pinned phone bar, the copied toast.
- **Dialog** (`0 16px 60px #12241c30`): a centred sheet, over a `#12241c66` scrim.
- **Control** (`0 1px 3px #28382a24`): the chosen option in a segmented tray.

## Shapes

Tailored, lightly rounded: cards and menus 8px (7px inside the border for anything filling a card), controls and navigation items 6px, bars and pace marks 2px, sheets 12px (top corners only on the phone). Pills are kept for count badges. Borders are 1px; a 2px Ink border marks a chosen option and a 2px ochre border an error, taken from padding so nothing moves.

Focus is one 2px ring, 2px outside, in Ink, or Paper on Hedgerow. A row that fills a card insets it to the card’s inner corners; a quiet button puts it on its target edge.

## Components

**Buttons.** At least 44px, 6px corners, text at 600. *Filled*: Ink with Paper text, one per step, removal and discard included; hover 85% Ink; disabled Linen with Moss text. *Outline*: Paper with a Pebble border, hover Pale pebble; *small* takes Small type and 12px padding at the same height; the chosen one of a set gets a 2px Ink border. *Quiet*: Ink text in the type of its line, its 44px target overhanging the text by 8px each side, underlined on hover, Moss when disabled; the way out of a sheet or confirmation. *Icon*: a 44px square; the remove × and a row’s ⋯ are quiet icon buttons, the header’s ⋯ and Plan’s phone + are outline.

**Fields.** Label above, Body type, Paper, a 1px Pebble border, 6px corners, 44px. The amount field puts a Moss £ inside the border and uses tabular figures at 600. An error is a 2px ochre border, `aria-invalid`, and a message under it: an ochre alert icon and Small text at 600 in Ink. Search sits in the same box with a Moss icon.

**Pot choice.** A radio drawn as a 44px outline button; the chosen one has a 2px Ink border, a tick and 600 text.

**Cards and rows.** Paper, a Lichen border, 8px corners; Linen hairlines between records. Trackers and pay rows share one grid: name and figure on the first line, a 4px Linen track with an Oak fill and a 2×10px Ink pace mark, then the supporting line. Rows tint Pale pebble on hover. Task links are unboxed rows with a Moss chevron whose stroke ends on the content edge.

**Navigation.** Hedgerow surfaces; sidebar labels are light, tab-bar labels Hedgerow muted. The selected item, the sidebar row and the tab bar’s 56×28px icon shape alike, is Hedgerow raised with Paper text and 6px corners, and its label goes to 700. The tab bar lays destinations out by column, so a fourth fits without new rules. Counts (to do on Home, to sort on Spending) are pills: Paper with Hedgerow text on the tab-bar icons and on the selected sidebar row, a faint light tint elsewhere in the expanded sidebar, and a dot on the collapsed rail.

**Section tabs.** Below 768px, Home and Spending show one section at a time under a row of their names, which pins under the date header and draws the pinned area’s Lichen line. Names are Small at 600 in Moss, at least 44px square and spread across the row; the shown one is Ink at 700 over a 2px Ink line. A section that needs attention or isn’t up to date carries its 14px status icon after the name, its word in the accessible name and again at the top of the section, 16px under the row, where the section’s own heading gives way to the name. Tap only; the history entry keeps the chosen section, so Back returns to it, and a linked pot opens on its own.

**Segmented.** A Linen tray, 2px inset, holding 44px options in Body at 600; the chosen option is raised on Paper.

**Sheets.** A centred Paper dialog on desktop (440, 560 or 720px), a bottom sheet with a handle on the phone, and an edge or in-panel sheet for editing beside a list. Heading type in Ink; Linen lines under the header and over the footer. Confirmations and filter sheets end with an Ink main button and a quiet second choice (**Cancel**, **Clear**); on the phone a confirmation keeps both on one line, the main button taking the rest.

**Menus and month picker.** A Paper card with a Lichen border, 8px corners and the Pop shadow; items 44px with 6px corners. The month picker (`MonthHeading`, on Plan and Payday) opens from the month in a section heading, with no arrows beside it: a 4-column grid of 44px months, the shown month with a 2px Ink border, Oak marks for changes.

**Shared parts.** Use `Sheet`, `Segmented`, `Tabs`, `useSectionTabs`, `FieldError` and `MoveStep` (the row for a transfer someone copies and ticks) rather than rebuilding them. A list in a card decides its layout by the card’s width, not the screen’s (Check pots is a table from 600px inside its card; a transaction row’s action moves under its text below 560px). Product patterns (trackers with missing data, payday, moves, sort, the spending record) are specified in [design-system.md](docs/design/design-system.md#components).

## Do's and Don'ts

### Do:
- **Do** use Ink with Paper text for the one main action in a form, including **Remove** and **Discard**.
- **Do** pair every status colour with a word and an icon.
- **Do** give every tap target at least 44px, overhanging the gap rather than adding to it.
- **Do** use the shared `.button`, field, sheet and `Segmented` styles rather than restyling them on a screen.
- **Do** write dates in full: “9 November”, never “9 Nov” or “Mon 9 Nov”.
- **Do** check layouts at 375×812, 1440×900 and 2000 wide.

### Don't:
- **Don't** use Hedgerow outside the navigation and a page’s one next-thing card.
- **Don't** colour an item status or a figure; colour belongs to the assessment of a whole picture.
- **Don't** add shadows to cards, rows or fields.
- **Don't** use pills for buttons, chips or cards.
- **Don't** add a kicker or eyebrow above a title, or a label that repeats a heading.
- **Don't** use red for a field error; a slip is ochre.
