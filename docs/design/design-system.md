# North design system

## Purpose

North helps people understand their finances and make confident decisions about what their money can do.

It brings income, commitments, accounts and spending together into a useful picture of the present, while helping people plan for what comes next. For someone opening North day to day, the starting point is usually: **“How am I doing this month?”** For a shared household, that becomes: **“How are we doing?”**

North should make keeping that picture accurate as effortless as possible. Where a person needs to provide information or complete a task, the reason and benefit should be clear.

## Design principles

**Lead with understanding.** Show people a useful picture of their financial position before asking them to navigate the work behind it. Make necessary tasks easy to find and complete.

**Make money meaningful in context.** Connect the numbers to the decisions and experiences they support—from understanding what is left for groceries to reviewing the cost of a holiday.

**Interpret, then explain.** Give a clear reading of the situation alongside the figures and time period behind it. Use supportive, plain language. Be honest when information is incomplete or uncertain.

**Help people move forward.** When something needs attention, explain what has happened and show practical options and their consequences. Leave decisions and trade-offs with the user.

**Show the right level of the picture.** Give individuals a view of their own position and households a shared view of theirs. Lead with the relevant totals, then make contributions, commitments and account details available to explore.

**Adapt to real financial lives.** Support different household arrangements, accounts and ways of paying. Use familiar names for a person’s own setup, and avoid assuming everyone uses the same bank, card or budgeting method.

**Be clear without judgement.** Treat financial information with care. Be warm when there is room for personality, and calm and precise when the stakes or uncertainty call for it.

## Personality and voice

North is a **helpful financial coach**. It gives people a clear picture of how they’re doing, explains what the figures mean and helps them consider what to do next.

- **Speak naturally and directly.** Use conversational, plain language. Be clear about difficult news without softening the facts or assigning blame.
- **Interpret with evidence.** A statement such as “You’re on track this month” needs figures and a time period to support it. Explain meaningful uncertainty alongside the affected figure, including what is missing and its possible effect when known.
- **Encourage real progress.** Praise specific positive outcomes when the evidence supports them: “Nice work—you spent £85 less than planned.” Don’t assume spending less is always a success.
- **Offer practical help.** Highlight a useful option and its consequence, while leaving room for other choices. For example: “Moving £50 from eating out would cover the difference and leave £30 for eating out.” Leave the decision to the person; don’t assume North knows their priorities.
- **Keep a quick check focused.** Group routine items into a concise, action-led summary, such as **Sort 3 transactions**. Surface an urgent financial consequence with its amount and timing.
- **Use personality with care.** The main financial picture stays friendly and focused. Reviews can be more playful: “Pub trips added up to £80. That’s a lot of beers!” Avoid humour where it could feel judgemental or obscure a concern.
- **Address people naturally.** Use “you” and “your” for personal and shared views. Make the scope of a figure clear when it could otherwise be misunderstood.
- **Name where a link goes.** Link text describes its destination and makes sense out of context, such as **View household plan** rather than “See all”. Use the same words for the same kind of link everywhere.

These examples describe the intended experience. Specific recommendations and reviews depend on North having the information and capabilities to support them; they are not a claim that those capabilities exist today.

## Visual foundations

North’s visual direction is a **design hypothesis to validate against real workflows** on desktop and mobile before formalising the component system or undertaking widespread implementation. The direction below is agreed; the proposed values, type choices and patterns need testing in context.

### Character and restraint

North feels like a premium lifestyle application with a sophisticated financial engine underneath: clean, warm, refined and understated. It draws on contemporary Daylesford and Cotswolds interiors without looking rustic. Avoid cool greys, stark whites and saturated software-dashboard colours.

**A financial planning app first.** The lifestyle references bring calm from nature and the ease of a relaxed day out, so North feels approachable rather than like a stuffy finance app. They are not a heritage or country-pub theme: avoid nostalgic serifs, menu-board styling and rustic decoration.

Not everything needs a card, icon, badge or container. Use typography, alignment and spacing to create structure. Reuse visual patterns across workflows so North feels like one cohesive application.

### Typography

Use one modern, open sans-serif family for the whole interface, including the wordmark. Character comes from warm, open letterforms and a little editorial voice in the words of headings and reviews, not from a second, heritage display face; a serif trial for headings read as too country-pub. Keep figures, labels and controls highly legible, and choose only a family whose figures can be tabular. Use tabular numerals where amounts line up for comparison, and a consistent typographic hierarchy for financial information. Align comparable amounts and allow them to reflow without losing meaning.

The agreed direction is **[Onest](https://fonts.google.com/specimen/Onest)**. Its open shapes and rounded “a” keep it friendly, and its sturdy figures stay clear at small sizes. Its figures are proportional by default, and its tabular “1” is padded so wide that a standalone amount reads with a gap (“£1 72”). Use the default lining figures for amounts that stand alone, in sentences, tracker figures and buttons. Set `font-variant-numeric: tabular-nums` only where amounts change in place or line up in a column, such as the amount field or a table of transactions, and set it after any `font` shorthand, which resets it. It replaces Manrope, whose wide geometric shapes are common in templated fintech and SaaS designs. Self-host it as a variable WOFF2 file with `font-display: swap` and a system-ui fallback, as the [design examples](examples/fonts/fonts.css) do. The app also self-hosts Onest.

On the dark navigation, set light labels one weight step heavier than on light surfaces (600 rather than 500) so they hold their weight against Hedgerow.

### Colour

The agreed direction is **pale pebble, oak and hedgerow**: plaster-like walls, paper surfaces, stone borders, oak for progress and a deep bottle green for the navigation, like painted joinery. An all-beige palette reads as a generic “tasteful” default, so the contrast between light walls and dark joinery is what makes North recognisable. The values are candidates to validate in context:

| Role | Colour | Value | Use |
| --- | --- | --- | --- |
| Page | Pale pebble | `#EFEEEB` | Page background |
| Surface | Paper | `#FDFDFA` | Cards and panels |
| Subtle surface | Linen | `#E7E5DE` | Progress tracks, dividers inside a list, selected items on light surfaces |
| Separation | Lichen | `#D0D0C7` | Card and section borders |
| Control boundary | Pebble | `#808179` | Field and control borders that must reach 3:1 |
| Supporting text | Moss | `#61655B` | Supporting lines (5.14:1 on Pale pebble) |
| Primary text | Ink | `#1F241F` | Main text (13.60:1 on Pale pebble) |
| Progress | Oak | `#7E5B3B` | Progress fills and count badges on light surfaces |
| Anchor | Hedgerow | `#1C3929` | Navigation surfaces and the next-thing card; text on it uses Paper (12.4:1) |
| Anchor, raised | Hedgerow raised | `#304C3C` | Selected navigation item on Hedgerow |
| Anchor, muted text | Hedgerow muted | `#B4C2B6` | Secondary text on Hedgerow (6.8:1) |

Give Hedgerow one deliberate region, the navigation, plus at most one card on a page for the next thing to do, rather than scattering it as small accents. The current app’s pine header (`#203E32`) is the same idea.

Use neutral surfaces as the base and restrained botanical and heritage accents for meaning and emphasis. Candidate status colours are fern `#376441` for positive or on-track status, ochre `#84652B` for attention (4.67:1 on Pale pebble), and slate blue `#526A76` for information. Terracotta `#914E46` is held in reserve: a shortfall is an attention status, ochre on the section and Ink on the item (see [Status](#status)). Reserve stronger red `#B42318` for genuinely urgent or actionable problems. Colour intensity reflects urgency, not simply whether a number is positive or negative. Pair status colours with words and, where useful, icons.

### Charts and visualised data

Use one main colour against a neutral background for a single measure. Where categories benefit from colour, explore a coordinated heritage palette: olive `#737A59`, mushroom `#B5AA98`, slate blue `#76858B`, terracotta `#AB7760`, antique brass `#B29A6B`, heather `#8C7C85` and smoked oak `#594D40`. Keep category colours consistent across North, label the data and use other distinctions where needed so colour is never the sole means of interpretation. Avoid rainbow palettes, unnecessary gradients and decoration.

### Spacing and layout

Create calm through hierarchy, organisation and consistency. Separate distinct sections generously; keep related figures compact and consistently spaced. Avoid oversized cards, excess padding and headings that add little. Say each thing once: don’t stack a label, a heading and a link that repeat the same words.

**Design for the phone first.** On the phone, prioritise a glanceable picture and minimise unnecessary scrolling: Home, Spending and Plan share one [layout](#phone-page-layout) that shows one section at a time, so each is about a screen. Desktop shows the same content in the same reading order, with the same type and spacing scales. It uses the extra space by arranging that content, for example into columns or a side panel, not by adding different content.

### Shape and elevation

Use tailored shapes with subtle rounding: explore **6–8px for cards** and **4–6px for controls**. Prefer thin warm-toned borders and minimal shadows. Reserve stronger elevation for elements that need to appear above content. Avoid excessive pills and overly rounded cards.

### Wireframe scales

These values are shared by the Home and Sort wireframes through [tokens.css](examples/tokens.css). They are the tokens for the examples; applying them to the app is a later step. Continue to validate them against real workflows.

| Type style | Size / line height | Weight | Use |
| --- | --- | --- | --- |
| Heading | 20 / 28 | 700 | Section headings and the wordmark |
| Body | 16 / 24 | 400; 600 for names, figures and statuses | Main text, trackers and task links |
| Small | 13 / 18 | 400; 600 for the date and quiet headings | Supporting lines and the Things to do heading |
| Caption | 12 / 16 | 600 on the navigation; 700 when selected | Phone navigation labels and count badges |

Use spacing in steps of **4, 8, 12, 16, 24, 32 and 48px**. Measure a gap between things people can see: a line of text, at its line height, or a card’s edge. A 44px tap target can be taller than its text; its spare height overlaps the gap rather than adding to it, so a heading on its 28px line still sits 8px above its card.

- 4 between a link’s text and its trailing chevron.
- 8 between a heading and its content, between the rows inside a tracker, above a card action, and between a status icon and its word.
- 12 × 16 inside a tracker, measured inside the card’s 1px border, so card content sits 17px in from the card’s edge.
- 16 for phone page gutters, including above the page header, and between desktop trackers.
- 32 from the page header to the first section at every width, between sections on the phone, above the page header on desktop, and inside the side panel’s divider.
- 48 between sections and columns on desktop, and for desktop side gutters.

Tappable rows and links are at least 44px tall. Cards use an 8px radius, and controls and navigation items use 6px. Icons in content are 16px. Align an icon by its visible mark: where a chevron ends a row, its stroke, not its box, ends on the edge.

Keyboard focus is a 2px ring in Ink, or Paper in the navigation, 2px outside the control and following its corners. A row that fills a card, such as a tracker or a card action, has its ring just inside its own edge instead, with the card’s inner corners (its radius less the 1px border), so the card never clips it. A quiet button’s ring sits on the edge of its target, which already clears its text, so the ring stays clear of the text beside it.

Colours and their roles are in [Colour](#colour).

The shell and components take their dimensions from the wireframe tokens, including the tab bar, sidebar, panel, card grid, badge, bar and pace marker. Tracker examples supply the fill and pace as percentages on the bar. Sort previews can also supply the share that a suggested transaction would take.

Below **768px** the phone shell has a bottom bar and one column. From 768px a 232px sidebar replaces the bottom bar. From **1180px**, content that has a side panel gains a 320px column. Desktop content is at most 1112px wide, inside 48px gutters.

### Validation and themes

Validate proposed colours, typography, spacing, shapes and reusable patterns in real North workflows at phone and desktop sizes, including 375 × 812, 1440 × 900 and 2000 wide. Check actual foreground and background combinations, adjacent chart colours, keyboard focus, text scaling, long labels and meaningful financial states. Adjust values where necessary for accessibility and clarity.

Establish the light theme first. Use semantic design tokens rather than hardcoded component colours so a future dark theme can be a cohesive warm interpretation of North, not an inversion of the light theme. The current implementation and its token definitions live in [styles.css](../../src/styles.css); they do not yet represent all of the direction above.

## Financial language and meaning

### Spending against a plan

“£120 left” can mean the amount remaining in a spending plan when the surrounding context makes that clear. It does not necessarily mean that £120 is available in an account. Distinguish planned spending from money actually available.

### Dates and time left

Write a date the way people say it, and never abbreviate days or months.

- **Within the next six days,** use the day: “Due today”, “due tomorrow”, “due Friday”.
- **Otherwise,** use the day and month: “24 December”, “Spending recorded to 7 December”. Add the year only when the date would otherwise be ambiguous.
- **The page header** adds the weekday to today’s date: **Tuesday 8 December**.
- **A day that repeats every month,** such as a payday, is “the 28th” when describing the schedule: “Ben is paid on the 28th”. A particular upcoming payday is still a date: “Payday tops it up on 24 December”.

**Days left** count today. On 8 December a 31-day month has 24 days left, and an even pace spreads what’s left of the plan over those 24 days.

When recorded spending exceeds the plan, lead with a plain explanation such as **“£20 over plan”**, supported by the amount spent and the planned amount. Avoid making people interpret a negative amount as the explanation.

### Refunds

Link a refund to its original purchase. Once linked, automatically update the original purchase month’s net spending and trends; do not ask for another confirmation to revise the month. If North cannot confidently match the refund, ask the person to link it.

Account for the money when it actually arrives, separately from the purchase-month spending view. Explain any resulting funding adjustment when it can be calculated. After linking, briefly confirm what changed, such as the effect on the original month and any current funding adjustment. Do not count the same refund twice.

### Forecasts and uncertainty

Explain what a status is based on and be honest about uncertainty. When recorded spending is within plan but there is no useful forecast, “within plan so far” can describe the known position. A simple straight-line projection may be misleading for irregular or weekly spending; do not present it as a certain outcome.

A future forecast could use spending frequency and typical amounts, or planned events, to estimate the rest of a period. These are future capabilities to design and validate, including the evidence needed for a useful forecast and how its uncertainty is explained.

## Components

The examples use the following component rules. Current app behaviour is marked separately.

- **Shell.** Every page except [Do my transfers](#do-my-transfers) shares the page header, navigation, main column and side panel. The phone tab bar sets the clearance for page content and sticky actions. The desktop sidebar carries the wordmark. Side-panel headings use small semibold type in Moss. [Shell styles](examples/shell.css)
- **Cards and rows.** Tracker groups, payday cards, transaction lists and Moves cards use the Paper surface, Lichen border and 8px corners. A 1px Linen hairline divides adjacent records. Tracker and pay rows share the same padded grid. The name and figure occupy the first line, and supporting text spans both columns. [Component styles](examples/components.css)
- **Supporting text and notes.** Use small type in Moss for context such as the source date, amount basis or move state. Use a small Ink note to explain what a figure means or what confirming it will do. A sentence introducing a whole section uses body type. [Tracker](#tracker) · [Pay row](#pay-row)
- **Figures.** Standalone amounts use proportional numerals. Use tabular numerals for an amount being edited or a column of transaction amounts. Apply the numeric variant after the font shorthand, which resets it. [Typography](#typography)
- **Controls and focus.** A quiet button shares the type of the surrounding line and uses that line’s height to position its 44px target. Its focus ring sits on the target edge. A row filling a card brings its ring inside the border. Other controls use the shared outer ring. [Button](#button) · [Wireframe scales](#wireframe-scales)

These components come from the Home examples, which show each one in use: [quiet mid-month](examples/home/quiet.html), [needs attention](examples/home/attention.html), [payday expected](examples/home/payday-expected.html), [one person paid](examples/home/payday-one-paid.html) and [uncertain picture](examples/home/uncertain.html).

### Page header

Show the date and what the figures are based on, such as **Tuesday 8 December** and “Spending recorded to 7 December”. When one source lags the rest, name it after the shared date: “Spending recorded to 18 December · Amex to 7 December”. This is the one place the lagging date is given. The line breaks only at the “·”, never inside a part. On the phone, the person’s initial on the right links to account and settings, with a 44px target. The circle ends on the page gutter; its target overhangs the gutter and the header’s two lines. Home, Spending and Plan keep only their title row in the phone’s header; the date and basis lines follow it in the page and scroll away ([Phone page layout](#phone-page-layout)).

Home and Spending show one month, so its name leads the header as the page’s title, **December**, in 28px bold over the same date and basis lines as every other dated page. On Spending the title is the month menu, **December ⌄**. On the phone, Plan’s title is **Plan**, because it shows no month.

Pay, Check pots and Your questions use the same dated header with the spending basis and keep their task titles visible below it. Settings and Setup use the date and keep their titles visible.

A page opened from another starts with a **back link** that names it, ← **Sort**: a [quiet button](#button) in small type on the page’s left edge, 8px above the date. On the phone it follows the header instead, above the first section.

Less frequent actions go behind one **⋯** button at the right end of the header, 12px from the action beside it. On the phone it sits before the person’s initial, and it also holds the header’s other actions, such as **Upload**, so the header stays on one line.

### Section heading

Use a section heading to introduce a financial picture: **Household plan** or **Personal plan**. The heading links to the full view, shown by a chevron. A status sits on the right. The heading text starts on the page’s left edge, in line with the page header and, below 1180px, Things to do. The status shares the heading’s baseline and ends on the same right edge as the figures and statuses inside the cards below, inset by the card’s padding and border, so every right-aligned value forms one column. In a two-column card grid that edge is the right-hand card’s, and a section with one tracker gives it the whole row, so a status never sits above an empty column. Heading and status never break inside; when they can’t share a line, as with **Household plan** and **Needs attention** below 375px, the status wraps underneath and stays on the right edge. Use the heading level that fits the page outline, independently of its visual size.

Don’t add a separate label or a “View” link that repeats the heading. Add one sentence of explanation underneath only when it says something the content below doesn’t, such as which issues need attention and when: “Council tax is due Friday and the bills pot is short. Groceries could go over plan.” Leave the amounts to the trackers. The exception is an amount no tracker shows, such as a plan that costs more than the household’s pay: “December is £1,141.87 more than your pay.”

When the whole picture needs the next step, not one tracker, put it under the sentence as a **section action**, such as **Make the plan fit**: a [quiet button](#button) in body type with its chevron 4px after the text, 8px under the sentence. Use one per section, and don’t repeat it in Things to do. A step for one tracker stays on that tracker as a [card action](#card-action). **Current behaviour:** when a plan doesn’t fit, Home makes this the next-up card. On Payday the same action is an outline button, because the page has no tracker or task link to carry it.

A section that shows one month at a time has the month as its heading, **December ⌄**, which opens a menu of the months with something in them, newest first, with the current one at 600. It names the year only when it isn’t this one. What the month came to sits on the right, where a status would: “£918.66 spent”. When the list is narrowed it counts what’s showing instead: “14 transactions · £225.60”.

Content that isn’t needed every time folds under its heading: closed, the chevron points right, and the heading gives the count, **Payments to Amex · 1**.

### Section tabs

**Current behaviour:** below 768px, Home, Spending and Plan show one section at a time. A row of the sections’ names, a [tablist](../../src/components/ui/Tabs.tsx) built by `useSectionTabs`, sits at the top of Home, Spending and Plan, under the date, and pins under the title row; its Lichen line replaces the header’s hairline. Names are Small at 600 in Moss, spread across the row with at least 44 by 44px each (two names each sit in the middle of their half, not at the edges), and the shown one is Ink at 700 over a 2px Ink line. Home’s are **To do**, **Household**, **Yours** (each adult, named, on a shared device) and **Coming up**; Spending’s are **Household** and **Yours**; Plan’s are **Items**, **Coming up** and **Pay**. A section with nothing in it has no name.

- **Status.** A name whose section needs attention or isn’t up to date carries that status’s 14px icon, ochre or Ink. The icon stands without its word, the one exception to pairing them, because the word is in the tab’s accessible name (“Household, Needs attention”) and leads the section as soon as it shows. On track has no icon.
- **In the section.** The section’s heading gives way to the name in the row, kept for screen readers, and its status starts on the left edge 16px under the row. Why a status says what it does opens under it. A list’s first row overhangs its target into that gap, so its text also starts 16px under the row.
- **Choosing.** A tap shows a section in place of the others; there is no swipe. The arrow keys, Home and End move along the row, and the shown section can take focus. A pinned row stays where it is; otherwise the page keeps its place. The history entry keeps the chosen section, so Back returns to it, without changing the link. Each visit opens on the first name, except that a link opens the section it is about: a pot’s on Home, and on Plan **Coming up** for a later month and **Pay** for income.
- **From 768px** there is no row and every section shows, as before.

### Arriving and loading

**Current behaviour:** content rises in once when it shows: 8px up and from clear, over 0.8 seconds, landing softly (`--rise`, `--rise-time`, `--rise-ease` and the `page-in` keyframes in [styles.css](../../src/styles.css)). A page does it on opening, at every width; on the phone a section (and Home’s card) does it each time its tab shows it; Home’s card does it when what leads changes; and each payday move does it as it arrives. What is pinned stays still: the title row, the date and the tabs. Sheets and toasts lie over the page and keep their own motion. With reduced motion nothing moves.

A press is answered at once, never held back to make time for loading. On the phone a tab or a bottom-bar button answers by becoming the chosen one straight away; the browser’s grey tap flash is switched off on both. Instead, the code for Home, Spending and Plan is fetched just after the app opens, and a page whose code is there opens straight away with no placeholder ([lazyPage](../../src/components/ui/lazyPage.tsx)), so moving between them doesn’t wait. Where a page’s code is still on its way, its [placeholder](../../src/components/ui/PageSkeleton.tsx) is held back a quarter of a second so a quick load never flashes it, and on the phone the header waits blank on the page’s own ground, without the pine or the wordmark.

### Phone page layout

**The quiet line’s link.** A page whose detail lives on another view ends the quiet line under the date with a link to it (`basisLink`, drawn by [BasisLine](../../src/components/ui/PageHeader.tsx) at every width): on Spending, “Spending recorded to 20 December · **58 transactions** ›” opens the month’s transactions, and on the phone, where the line is shorter (“Recorded to 20 December · …”), from whichever section shows. The link is Ink at 600 in the line’s own type with a Moss chevron and a 44px target; the line stays one row, its own words shortening first, so the header keeps its height and the phone’s tabs start where they do on Home and Plan. Nothing is added to the title row for this, and a page’s views are not a switch above the tabs: both were tried and change the header. It is the only door on the trend: there is no Transactions group and no task at the foot of the page, so it ends with its pots. Sorting and moving start from Home’s To do; Expecting back and Payments are in the record.

**Current behaviour:** below 768px, Home, Spending and Plan share one layout, [PageLayout](../../src/components/ui/PageLayout.tsx), and each page supplies only its content. [Home](examples/home/split.html), [Spending](examples/spending/trends.html), [its transactions](examples/spending/this-month.html) and [Plan](examples/plan/keeping-up.html) draw it. What stays pinned, in this order:

1. **The title row:** the page’s name, its figure or control, and the account. Home has **December**, Spending **December ⌄** and its ⋯, Spending’s transactions the same with **£918.66 spent**, and Plan **Plan** with **£1,808.77 to spare**. Where they don’t fit on one line, the figure goes under the name.
2. **The [section tabs](#section-tabs),** with their warnings. One section shows.
3. **A find box,** only in a section or page that is a list to search: Plan’s items and Spending’s transactions. Spending has **Filter** beside it; the filters that are on follow it in the page.

Everything else scrolls away: the date, what the figures are based on, Home’s card and Plan’s group headings. Every page has both lines: Plan’s second line says when the plan next changes and whether it still fits, “Next change in January · still fits”, “Next change in February · goes over your pay” or “No changes coming up”. The date block keeps room for its two lines on every page, so the tabs’ line and the start of a section are at the same height on Home, Spending and Plan. Home’s card is the first thing in **To do** and shows with that section only, so the other sections start straight under the tabs; a day with a card always has **To do**. With nothing to do and so no **To do**, Home’s one calm line leads the page above the tabs. Nothing pinned changes size. Once the page is under them, the lowest pinned row draws one Lichen hairline as the pinned area’s edge: the title row until the tabs reach it, then the tabs’ line, then the find box. At the top of the page there is no edge. The date and what the figures are based on fade out over their first 24px of travel, so they are never seen cut by that edge. A section scrolls only when it is longer than the screen. One that fits stays still when dragged, so nothing slides under the pinned rows; a longer one keeps the phone’s bounce at its ends. On a phone held sideways only the section tabs stay, because the screen is too short for more.

### Status

A status pairs an icon with a word, such as ✓ **On track**, ✓ **Covered**, or an alert icon with **Needs attention**. Never rely on colour alone.

- **Section status**, beside a section heading, uses the status colour from [Colour](#colour): fern when on track, ochre when it needs attention.
- **Not up to date**, with a clock icon, is the section status when missing information could change the assessment, such as 12 days of Amex spending not yet uploaded. It is Ink, like an item status, because it claims neither that the picture is on track nor that it has a problem. It stays Ink even when the likely answer is worse, because the assessment can’t be made yet; the section’s sentence carries the weight instead. It says how much is missing, what it probably does and what it doesn’t touch, without repeating the date the page header gives: “12 days of Amex spending aren’t in yet, so groceries probably has less left. Bills don’t depend on the Amex.” The affected tracker says by how much. A section whose figures don’t depend on the missing information keeps its own status.
- **Item status**, inside a tracker, uses Ink. Only the assessment of a whole picture carries colour, so colour stays meaningful when something changes.
- **Outcome**, leading a card, such as the [payday card](#payday-card)’s ✓ **January is funded**, assesses a whole month, so it uses fern like a section status. It is then the card’s only check: the rows under it drop theirs, so the one verdict stands alone.

### Tracker

A tracker is one row: a short name and the main figure, then a progress bar, then a supporting line. The whole row opens its pot. On Home that is the [pot panel](#pot-panel) over the page; elsewhere it links to that category or goal.

- **The bar shows the main figure** as a share of the total: what’s left of a spending plan, or what’s saved towards a goal. A short marker shows where an even pace would be today, unless the figure is a ceiling (see below). The bar supports the figures and never replaces them, and its text alternative says the same thing in words.
- **The supporting line adds what the figure doesn’t,** usually the total and the period: “of £300 · 24 days left”. Don’t repeat the main figure in other words.
- **A commitment that is accounted for** shows an item status, such as ✓ Covered, in place of the figure and bar. Its supporting line says what covers it: “The bills pot holds £1,240 for 3 bills due this month”.
- **A commitment that is short** shows the shortfall as its item status, an alert icon with **£45 short**, with the bill and its timing in the supporting line: “£185 council tax due Friday · £140 in the pot”. A note says why it’s short and when that changes: “Payday tops it up on 24 December, after the bill”. A [card action](#card-action) underneath names the next step: **Find £45 for council tax**.
- **A forecast** goes in a note under the supporting line, in Ink because it interprets the figures. It says what it’s based on: “At £70 a week, about £30 over plan this month”. The figure still shows what’s left today.
- **A figure missing spending** says it is a ceiling, **Up to £202 left**. Its bar and supporting line stay as recorded, but the even-pace marker goes, because a ceiling can’t be compared with a pace: left in, it makes a likely shortfall look ahead. A note leads with the likely figure and what it means, then what the estimate is based on: “Likely about £70 left once the Amex is in, behind an even pace. Based on the last 3 months.” With no useful estimate, the note says only what is missing. The bar’s text alternative says the same: “Up to £202 of £300 left before the Amex since 7 December. Likely about £70 left, behind an even pace of about £126.” A tracker whose figure doesn’t depend on the missing source, such as a pot balance, is unchanged. The row still links to the category, whose own view starts with what is missing and since when.

The layout is the same at every width. On the phone, trackers in a section share one card, divided by Linen hairlines. On wider screens, each tracker is its own card: in two columns when each card can be at least 280px wide, otherwise in one. A section with one tracker spans the row. A long name wraps before a figure does; a figure wraps only where the name can’t give way, as in the side panel, rather than be cut off.

Put a tracker that needs attention first, the soonest due first. Otherwise keep the person’s usual order, so trackers move only when something changes: Groceries leads when all is well, and Bills moves ahead of it when it’s short.

**On Spending’s trend,** a pot row is a button that opens the [pot panel](#pot-panel): the name, “£166.80 of £300”, one line (“Heading for about £226”, or “£17 slower than an even pace” before any month is sorted) and a mini [trend chart](#trend-chart). Below 768px the row has no mini chart, so the line stays on one line and the row is 68px; the pot’s chart is in its panel. For an earlier month the line says how it ended, “Ended £12 over”. A section’s only pot keeps just its name and figure, because the section’s sentence and chart already say the rest.

**Pace is one rule.** A tracked pot is heavy when, once months are sorted, its estimate is at least £10 and 10% over plan; with none, when it is that far past an even pace. Home, Sort, upload and Spending all follow it, and the words follow the basis: “heading £67 over” for an estimate, today’s even-pace wording otherwise. A section is judged the same way on its pots together, and a tracked pot with spending but no plan counts towards it. When that takes the section over, Home and Spending both say **Needs attention** and name it: “£90.00 went on Gifts, which has no plan.” On Home it is one of the section’s reasons; on Spending it follows the section’s sentence. When the pots are over only together, Home’s reason is “Spending is heading about £27 over plan.”

### Pot panel

A pot opened from Home answers why its card says what it does, and says each thing once:

- **The answer**, in Ink: **£270 short**, **Covered**, **£140 left**, **Not checked**. It matches the card. A short one names the first bill the pot can’t pay.
- **The sum**, whose lines are the things themselves. A bills pot: what it holds, then each bill still to come, then card spending not moved. A paced pot: its plan, then what is spent. There is no total row, because the answer is the total. A line with rows behind it opens to them.
- **What has gone**, one line that opens. It starts closed.
- A tracked pot also has its [trend chart](#trend-chart) and one sentence under its figure: where it is heading, then what usually happens (“Usually about £210, from September to November”) or how many days are left. Before anything is recorded, or with no plan, there is no sentence.
- Last and quietest, how many days of card spending are missing, and a link to the pot’s transactions when it has card rows this month: **See in Spending** on Home, **All Groceries transactions** on Spending, where the panel is the page’s own state and not in the link.

A bill to come offers **Mark paid** beside its date, and one that has gone offers **Change**. The panel then takes the bill’s name and asks the amount, the date, what paid it, and **Is this already out of the £150 you entered on 18 December?** The dates answer that, except on the day of the check, when nothing is picked. A price that differs from the plan’s is offered to the plan from the next month, never written without asking. Bills on a card North tracks arrive through Upload, so they offer neither.

A short bills pot’s one main button is **Find £270 for Bills**. What it records is saved at once as a move from that source to the pot, and changes neither’s last check. It asks for what the pot still needs, even as someone else tops it up, until the amount is copied or a source is taken; from then it keeps the amount shown.

- **It suggests one source,** the pot’s usual cover, as one line: “From House”, “£120.00 there · your usual cover”, with **Change** opening one select. With no usual cover the select shows straight away with nothing chosen. **Copy £270** is for the bank, and **I’ve moved £270** records it in one tap. Choosing another source is for this time only. **Change the usual cover** turns the panel into one select, ending in **No usual cover**, with **Save** and **Cancel**. Settings has the same select in a Bills and savings pot’s form.
- **When the source is known to hold too little,** it asks where to take the money from, and the amount can be lowered and the rest found elsewhere. That source starts chosen, and a usual cover is first and tagged. Once the amount is copied, the form stays as it is. Each **Sent it** has its own Undo.

An unchecked pot’s main button is **Check balance**. The panel is a bottom sheet on the phone, takes the panel column from 1,180px, and has its own link, so Back closes it.

### Trend chart

`TrendChart` draws a month as a running total, for a section, a pot panel or a pot row. Pot rows use the same chart at 88×36 with no labels; the other two are drawn at their measured width so the 13px text never scales.

- **This month** is a solid Oak line, 2.5px, to the last recorded day, ending in a dot. It is the running total of tracked-pot spending, not today’s date.
- **Heading for** is a dotted Oak line, always straight, from the dot to the month-end estimate. It is drawn only once a month is sorted.
- **Under this month** the area is hatched in Oak, fine diagonal lines to the recorded day and sparser, fainter ones under “heading for”, so what is recorded and what is a guess look different. It is decoration, behind every line. A pot row is too small for a hatch and has a pale Oak fill.
- **The plan** is a level, 1.5px, half Lichen and half Pebble so it holds over the hatch; Lichen on a pot row.
- **One comparison.** The chart is this month against one thing. Once there is an estimate that is the dotted line, and how you usually do is not drawn: it is already in the estimate, in the sentence and in the hover. With no estimate a Pebble line, 2px, stands in: the average of up to three sorted months by day of the month, the one sorted month, or with none the plan’s even pace.
- **Labels** sit inside the plot, which runs the full width: **plan £550** above the left end of the plan’s line, and at the right end **about £611** in Ink at 600 above the dotted line, or **usually £540** or **November £512** above a named comparison. Each has a halo of the surface. The only axis text is the recorded day under the dot, “19 December”. There is no key, no gutter and no y-axis.
- **Sizes:** section 190–260px tall, panel 180px, mini 88×36.
- **Hover** shows a crosshair and a tooltip for the day, for a pointer only; it flips left when it would cover the end labels. Touch and keyboard get the sentences. The section and panel charts are `role="img"` with the figures in their label; the mini chart and the tooltip are `aria-hidden`.
- **A month that has ended** has no dot, no dotted line and no recorded day. One with nothing recorded yet shows the comparison and the plan alone.

### Card action

A card action is the next step for a tracker that needs attention, such as **Find £45 for council tax**. Its label starts with a verb and names the amount and the thing it’s for, so it makes sense read on its own or by a screen reader. Don’t use a label that only makes sense beside its tracker, such as “Cover the shortfall”. It leads to the choice, such as where the money comes from, and leaves the decision with the person.

It hangs from its tracker inside the same card, with its own link, so the tracker row still links to the category. There is no hairline above it: it sits 8px under the tracker’s last line, like the rows inside a tracker, and 12px above the card’s edge, so its 44px target is 8 + 24 + 12. It uses body type at 600 in Ink, and its chevron follows the text 4px after it, as a section heading’s does, so it doesn’t read as another tracker or a task.

### Task link

A task link is a whole row with an action-led title, a supporting line that gives the reason or benefit, and a chevron. Name the card or account, such as **Sort 2 Amex transactions**, and say when it’s personal: “Your card · keeps your plan accurate”. Rows are divided by Linen hairlines and are at least 44px tall. They sit on the page rather than in a card, so they span the content edges: the text starts on the left edge and the chevron’s stroke ends on the right. Use task links in **Things to do**. A task that brings in missing information, such as **Upload the Amex statement**, comes first while a picture is not up to date. Its supporting line gives anything the person needs to know to do it, then the benefit: “Needs a computer · updates groceries”. The section’s sentence has already said how much is missing. Only Home and the category’s own view say a source is out of date: Spending’s badge counts only transactions to sort, so the badge never mixes a count with a warning.

### Button

A button does something on the spot, such as **Confirm** or **Sent it**; a link goes somewhere. Buttons are at least 44px tall, with text at 600 and a 6px radius, and their label names the action. Filled and outline buttons use body type, except a small outline button in a row of a list; quiet buttons take the type of their line.

- **Filled** buttons are Ink with Paper text. Use one per step, for the action that moves it on, such as **Confirm**. One that removes or discards is Ink too: the question above it says what will go, so red would only repeat it. Hedgerow stays in the navigation.
- **Outline** buttons are Paper with a Pebble border, for a helpful secondary action beside a filled one. In a row of a list where each row records something, such as a payday step’s **Sent it**, a small outline button in small type, still 44px tall, sits at the row’s right edge, so the tap that records stands apart from the row’s quiet actions and its target is well clear of theirs.
- **Quiet** buttons are text in Ink at 600, in the type of the line they sit in, for a way out such as **Not yet**, a small change such as **Change**, or a helper in a row of a list, such as a payday step’s **Copy £1,400**, where several rows each have their own. Put a way out on the same row as the action it declines, so its position shows it’s a choice. Every quiet button has one shape: its 44px target overhangs the text by 8px at each side and fills the rest of the 44px above and below the line, so the text sits where plain text would, on the content edge where it starts or ends a row, and its focus ring has room.

A button that copies, such as **Copy £1,400**, keeps its label, so its name never changes. It copies the figure alone, 1400, so it pastes into a bank’s amount field. The result shows beside it in Moss, ✓ “Copied”, and stays until the next copy or until the button’s amount changes, so after a trip to a banking app it still says which figure is on the clipboard; only the last copy shows. A polite status says it once: “£1,400 copied”. If the browser refuses, the result says “Couldn’t copy” and the status says what to do instead, “Couldn’t copy £1,400. Type 1,400 in your banking app.”, so nobody pastes an old figure thinking it’s this one.

A **disabled** button looks it: a filled one turns Linen with Moss text, an outline one keeps its border and turns its text Moss, and a quiet one turns Moss. Where a set of outline buttons offers one answer, such as why a pot is different, the chosen one has a 2px Ink border. Both belong to the button itself, so they are the same on every screen.

Keep the visible label as the accessible name, so people using voice control can say what they see. A button that shows and hides content may be named by what it holds, such as “1 of 3 done”, when its chevron and `aria-expanded` say it opens. When a short label relies on its row, describe it with that row’s text instead: **Sent it** is described by “Send £1,400 to Joint”.

### Toast

**Current behaviour:** a toast confirms what a press did, such as “Pay confirmed”, at the bottom right on desktop and above the tab bar on phones. It stays for 2.5 seconds, or 8 with an action such as **Undo**. One with an action waits while the pointer is on it or it has the focus, then stays at least 2.5 seconds more.

Its **Undo** puts back only what the press changed. After a payday tick, a pay date or confirmation, a payment, a sort or a card move, it checks first: when someone has changed that since, nothing changes and the message says “Changed since, so it wasn’t undone”. After several joint pot moves sent at once, it puts back the ones nobody has changed, and says so only when there are none. After money found for a pot, it removes only that find’s moves, and says the same when they have all gone. After a pin, it doesn’t check.

### Amount field

An amount field has a visible label above it on the phone and beside it from 768px, such as **Amount in**. The £ sits inside the field, in Moss, outside the value, so the value can be edited on its own. It uses `inputmode="decimal"`, tabular figures at 600, a Pebble border at 3:1, a 6px radius and a 44px height. Its focus ring wraps the whole field. It is never narrower than 9 characters, so £10,800.00 shows in full; where the field, **Confirm** and **Not yet** can’t share a line, below 360px, **Not yet** wraps under **Confirm**, its text still ending on the content edge. Pre-fill it with the likeliest amount, such as last month’s pay, so the usual case is one tap, and say underneath what confirming will do, in Ink because it interprets the figure, with the figure to move at 600, since it’s what the person carries to their bank: “**£2,550** above what you live on: you’ll move it to Contractor savings”. It says “you’ll move it” because North doesn’t move money, and it names the person’s own pot, chosen with the amount they live on, never one North picked. Until the figure is edited, that line starts with where it came from, in Moss: “From last month · ”, so a pre-fill never reads as a fact North already knows; it goes at the first keystroke. The first tap selects the whole pre-fill, since it is a guess to replace, and the whole field, £ included, is the target. The keyboard’s return key reads Done. A pre-filled figure is never confirmed without its effect in view. The field itself shows the pre-filled amount, so don’t repeat it in a line nearby.

The effect line is the field’s only message, so every message replaces it in place and the card never grows a second line under the field. On the phone it keeps room for two lines, so a message changing on **Confirm** doesn’t move the card. The field and **Confirm** are both described by it (`aria-describedby`), and it is a polite live region that updates once typing pauses, so a screen reader hears the result once, not at every keystroke. **Confirm** never goes past a line nobody has seen: if the line would change, as when someone types and confirms within that pause, it changes and waits for a second **Confirm**. When it already says what the figure will do, one tap confirms.

- **Below what someone lives on** isn’t a mistake: the line says where the rest comes from, in Ink like any effect: “**£100** below what you live on: you’ll move it from Contractor savings”. If that pot holds less than the top-up, the line says so and gives its balance; otherwise it stays one line. The source can be changed for one month on the top-up step itself. Exactly the amount reads “That’s what you live on, so there’s nothing to move”.
- **Implausible**, more than double or less than half of last month, is a warning that still lets **Confirm** through: the alert icon in ochre, then the reason and the effect together, so nothing is confirmed without it: “More than double last month’s £5,400. If it’s right, **£9,150** above what you live on: you’ll move it to Contractor savings”. The low one catches a dropped digit, such as 540 for 5,400, before it becomes a top-up nobody meant: “Less than half of last month’s £5,400. If it’s right, **£2,310** below what you live on: you’ll move it from Contractor savings”.
- **Empty, nothing or not a number** are errors, shown only on **Confirm**, which they stop: the alert icon in ochre and the message at 600, a 2px ochre border on the field, `aria-invalid="true"`, a visually hidden “Error:” before the message, and focus back in the field, where the focus ring sits on the border rather than a gap away. Each says what to do: “Enter the amount that came in, or choose Not yet”, and for commas out of place, such as 5,4, “Enter the amount in pounds, such as 5400”, without a comma, which a phone’s number keypad can’t type. A letter is named, not the figure, because in Onest a letter O looks like a zero: “Use numbers only: there’s a letter O where a zero should be”. Before **Confirm**, the same words show in Moss as a hint, and once an error has shown it clears as soon as the figure is fixed. They’re ochre, not red, because a slip in a field isn’t urgent.

### Payday card

The payday card is the one component payday puts on Home. It is built from the expected state, and every later state reuses that structure, changing only what fills each part.

The card holds one [pay row](#pay-row) per person, yours first, in every state. Linen hairlines divide people, never parts of one person’s pay, so Ben’s row stays in place while your steps are in progress. Each pay row has three parts:

| Part | Holds | Expected today | One person paid | Someone else’s pay |
| --- | --- | --- | --- | --- |
| **Head** | The name and one figure | Your pay · **Due today** | Your pay · ✓ **£5,600 in** | Ben’s pay · Due 24 December, in Moss |
| **Line** | What the pay is measured against, with **Change** after it | “You live on £2,850” · **Change** | “You live on £2,850” · **Change** | None |
| **Body** | The one thing to do now | The [amount field](#amount-field), **Confirm**, **Not yet**, and what confirming will do | “1 of 3 done”, which shows the done steps, then your [payday steps](#payday-steps) still to make, each with **Copy** and **Sent it** | None |

A new state fills these parts rather than adding rows or sections. The one exception is the end: once the month is funded, an **outcome** row leads the card, a positive status such as ✓ **January is funded** with how it happened underneath, naming the money so “shares” has something to point at: “Your £1,400 and Ben’s share are both in Joint. Ben made the pot moves.”, divided from the pay rows by a hairline because it belongs to the household, not to one person. It is the card’s only Fern status, because it is the only assessment payday makes. Under it, the card is a receipt: each pay row says the same fact the same way, and nothing on it can reopen the month. Each pay row is a group named by its name, so a screen reader hears whose pay each figure is. **Change** always reopens what that row has closed: in the expected state that is the live-on amount, and once pay is confirmed it is the whole expected body, with the live-on line. Someone else’s row keeps only its head on your Home, before and after their pay arrives: their line, body and steps belong on their own Home. For someone with fixed pay, the expected body is the expected amount with **Confirm** and **It’s a different amount**, and there is no live-on line.

### Pay row

A pay row shows one person’s pay in the [payday card](#payday-card). Its head and line use the tracker’s layout: a name and a figure on the first line, then a supporting line. Its body starts 12px under the line and spans the row. When something on the row can be changed, a quiet **Change** in Ink follows the supporting line’s text on the same line, next to the figures it changes, never at the far edge of the card. It is the same control in every state until the month is funded; after that the row is a record, and changes belong in the Payday flow.

- **Your pay, expected:** **Due today**, with “You live on £2,850” underneath. Its **Change** opens the whole live-on setting, the amount and the pot that pay above it goes to and a top-up comes from, so the pot the effect line names is one the person chose and can see where to change. Both change rarely. Its body holds the amount field, **Confirm** and **Not yet**. Someone with fixed pay has no live-on line.
- **Your pay, confirmed:** an item status, ✓ **£5,600 in**, with “You live on £2,850” underneath, never what’s above it. Its **Change** reopens the expected body and live-on line; a new amount changes only the savings or top-up step. Its body holds your steps.
- **Your pay, once the month is funded:** the amount in Ink, then the date in Moss, **£5,600** · Paid 15 December, so it says the same fact the same way as the other person’s row. No check, no line and no **Change**. Its body keeps only the moves, folded. Where the line is too narrow, the date drops under the amount.
- **Someone else’s pay:** their name and date in Moss, such as **Ben’s pay** · Due 24 December, and once it has landed, **Paid today**, still a date in Moss with no check. It isn’t a link and has no status or chevron, so it never reads as received or as something you can act on. It has no line and no body: why their date moved belongs in the payday flow, and their steps belong on their Home.

### Payday steps

Payday steps are the moves one person makes after their pay arrives. Moves of their own money don’t depend on each other, so each can be made now, in any order: someone working through their banking apps can make two transfers in one session. Only a step that needs someone else’s money waits. Each step has a 16px marker and either a word or its actions, so its state never relies on colour or weight:

- **To do:** an open Ink circle and text at 600, with a quiet **Copy** of the amount underneath in small type, and **Sent it**, a small outline button, at the row’s right edge across both lines. Every step still to make has them, so the amount for each transfer is in view and one tap from the clipboard, and the tap that records a move has its own form, well clear of Copy. **Sent it** is described by its step’s text.
- **Done:** a check in a circle, text in Moss, and “Done” after it, with a quiet **Undo** in small type at the row’s right edge, where **Sent it** was, described by its step’s text. Undo only removes the tick: the step goes back to do, the status says “Send £1,400 to Joint: back to do. No money was moved.”, and focus moves to its **Sent it**.
- **Waiting:** on Home the joint pot moves row waits greyed in Household, “Joint pot moves · Household · waiting for Ben’s pay” (“waiting for your pay” on that adult’s own Home), with no button or chevron; it never counts toward the badge, status or urgency. Elsewhere, a dashed Pebble circle and what it waits for after its text, for a step that needs someone else first: **Joint pot moves** · “Waiting for Ben’s share”. Name the real trigger, the other person’s share arriving, not just their payday; their row below already shows the date. A waiting step stays in view. When someone else makes it, it becomes done with who made it as its word, **Joint pot moves** · “Made by Ben”, and keeps its **Undo**, because either person can correct the joint record. It folds with your done steps but isn’t counted in your progress.

Once the month is funded, the steps are a receipt: each is done with its word and nothing else, no **Copy**, **Sent it** or **Undo**, because unticking a move would quietly un-fund a month the card calls finished. Progress becomes a plain label, **Your 3 moves**, with no check, since the outcome above already says it.

**Sent it** ticks the step in place: it becomes done, the progress counts it, focus moves to its **Undo** and the status says “Send £1,400 to Joint: done”. A step ticked while done steps are folded stays in view, with its Undo, until the list is folded again, so a mistaken tick can be seen and undone straight away. In [Do my transfers](#do-my-transfers) your own moves are a screen each, so **Sent it** goes on to the next and its Undo is in a [toast](#toast).

A step with no actions reads on one line, its word after its text, and wraps when the line is too narrow. Steps sit 12px apart in the body of your pay row, without hairlines, because they are one set of moves and part of your pay. Steps to make come before waiting ones, the one others wait for first, such as the send to Joint. There is no hint to start with it: the joint pot moves need every share, so nothing is late until the last one arrives.

- **Progress shows the done steps:** the list starts with its progress, such as “1 of 3 done”, as a quiet button in small type with a chevron. It counts only the person’s own moves. When they’re all done it reads **All 3 moves done**, led by a check in the marker column, so the moves are acknowledged while folded and the words line up with the steps under them; a waiting step stays in view beneath it. Where done steps fold behind it, that keeps the steps still to make on the phone’s first screen. The Payday page keeps them in place until the month is funded, and Home shows its card and never the steps. It opens them in place at the top of the list, right under it, with its chevron turned up and `aria-expanded` set; its label stays the same, and focus stays on it. Being one control, progress and the way to the done steps take one line. Screen readers also hear it as the list’s description. The open state lasts for the session, so switching to a banking app and back doesn’t fold the list again.

### Transaction row

A transaction row is one Amex row in a list of rows to sort or already placed, in a card of rows divided by Linen hairlines, like trackers on the phone. Its first line is the merchant at 600 and the amount at 600; its supporting line, in small Moss, gives the date as “19 December”, whose card it is, “Your card” or “Ben’s card”, and why North suggested or placed it: “Same as last time”, “In Groceries, your rule”. The amounts of a list sit in one column, so their figures are tabular and end on the same edge; the action sits in its own column to their right.

- **The name is the row’s link** and its target stretches over the whole row, to open the sort panel. Its focus ring sits just inside the row, as a tracker’s does. The row’s action sits above that link, so they never share a target.
- **One action per row, always in the same place:** at the row’s right edge once the card is at least 560px wide, under the supporting line when it is narrower. The card’s own width decides, not the screen’s: beside the Moves panel it is narrower than at the same screen width without it. A row to sort with a suggestion has a small outline button that records it, **Place in Eating out**, which names the pot as a [button](#button) in a list should name what it does. A row with no suggestion has a link in the same form, **Choose a pot**, since it goes to the panel instead of recording anything. A placed row has a quiet **Change**. Each is described by the merchant’s name.
- **The row doesn’t explain its effect; the pots do.** What placing a suggestion would do to its pot is shown as pots in the [Moves panel](#moves-panel), not as a line in the row, so each row stays to its name, amount, date, card and reason. Where the panel isn’t beside the rows, it follows them directly, so the effect is still the next thing read.
- **Choosing a pot opens the row in place.** The row stays where it is and grows a form under its supporting line. Its group’s name, “Place Amazon in”, is read by a screen reader and not shown, since the row’s name is just above. It opens with **nothing chosen** and the filled button disabled: North doesn’t file a guess it didn’t suggest. Four pots show as radio buttons drawn as 44px buttons, ranked by where the person has put this merchant before, then by the pots of the card the row is on, in a column of four where there is room for them and one column on the phone. The chosen pot has an Ink border and a tick, not colour alone. The filled button names the pot, **Place in Treats · Yours**, with a quiet **Cancel** beside it. Everything else is behind a quiet **More pots** disclosure: the other pots by owner, each owner’s group labelled, and two quiet links last: **Split across pots**, and **Ask or make a rule**, which opens the full sort panel for a question, a note or a rule. Choosing a pot is a preview: the [Moves panel](#moves-panel) shows its effect, and nothing is recorded until the filled button is pressed. Where the panel isn’t beside the rows, one line above the button says the effect in words, “Treats · Yours: £25 left of £120 after this”, and on the phone that line and the buttons stay above the tab bar while the row is open, so a long list of pots never takes them off screen. The two links are quiet buttons with a chevron, a space-3 under the last group, and each owner’s label sits a space-3 under the group before it.
- **Pots can share a name across owners.** A joint plan and each person’s own plan can each have an **Eating out** or **Treats**. A person sees the joint pots and their own first. In More pots, another adult’s pots come last under their name, because a card can pay for something that comes out of them; they join the four likely pots only for a row on that adult’s card, or when this merchant went there before. Where pots are grouped by owner, as in More pots and the Moves panel, the group’s label, **Joint** or **Yours**, says whose it is and the names stay plain. Where a pot is named on its own, in a picker choice, a button, a notice or a screen reader’s label, the owner follows the name only when two pots in view share it: **Treats · Yours**, **Eating out · Joint**. A pot whose name is unique, such as Household, never carries one.
- **After placing,** the row leaves To sort for Placed, the heading counts, the Spending badge and the Moves figures change, and a polite status above the list says what happened, ✓ “The Gardener’s Arms placed in Eating out · Joint”, with a quiet **Undo** at its right edge. Focus moves to the next row to sort.
- **A list shows every row to sort,** from every account, so its heading’s count matches the Spending badge. The supporting line says which card the row is on: “Your card”, “Ben’s card”, “Your Monzo”.

**In the record,** on Spending, a row has no action of its own. It shows the pot the transaction is in, or **To sort** at 600, under the amount on the phone and in its own column from 768px. A split says “Split across 2” and lists its parts under the row. Opening a row adds why it’s there and whether it has moved, “Your rule · Not moved yet”, then the same pot choices as Sort, starting on the pot it’s in, with the filled button disabled until another is chosen. Placing it keeps the row where it is, and focus returns to it. A refund, a split or a waiting row opens the full sort panel instead, because one pot can’t answer it.

**Finding one:** a search field and a **Filter** button sit above the list. Each filter that’s on is a small outline button with a ✕, under them. The list shows the month; matches from other months go under a folded **Other months · 5**, opened for the person when the month has none.

### Surprise

On a budget two adults share, an adult can keep a purchase of their own from the other until a day they choose. It is one control for the purchaser and one row for everyone else. Neither appears on a budget one person keeps.

- **The control is a tick box, Keep this a surprise.** On the purchase’s row open in place, in Sort and in Spending’s record, it sits under **More pots** and above the row’s buttons, on the row’s own ground with the panel’s gaps and no block of its own. On the purchase’s sort panel it shares the Pale pebble block with **Always put … in the pot I pick**, both boxes on one edge and each at the top of its words. In Add a transaction it follows **Whose card**. Unticked, a supporting line under its words says what the other adult will see: “Ben sees “Surprise purchase”, the amount, the date and the pot.” It shows only on the signed-in adult’s own purchases and refunds.
- **Ticked, it opens the day.** The supporting line goes and a date field, **Show it to Ben on**, sits under the box’s words on their text edge, 10rem wide, its earliest day tomorrow. Empty means until the purchaser shows it. On the row and the panel a quiet **Show it now** sits beside the field, level with it, and under it when there isn’t room. A form that saves later has no Show it now.
- **On the row and the panel each change saves at once.** On the row it doesn’t place, move or close the row. Once saved, the box is ticked and disabled, and on the panel Always put is left out: a shop that’s a secret gets no rule. The way back is **Show it now**, which can’t be undone.
- **The limit is said once.** The first time the box is ticked on a device, a note in small type follows the day: “This stops Ben coming across it by accident. It can’t stop someone who inspects the app’s data.” It stays while the control is open and isn’t shown again.
- **What’s wrong is a field error:** “Choose a day from tomorrow on.” under the day, and a mark that couldn’t be saved under the box. A form says its purchase hasn’t been added.
- **Once shown,** one sentence takes the control’s place: “It was a surprise until 22 December. Ben can see it now.” There is no box to tick again.
- **During an upload,** a tick box, **I’ve bought a gift** · “Let me hide it before this is saved.”, sits above **Choose the Excel file**. Ticked, the file isn’t saved when it’s read. The sheet says how many transactions are new at 600, then “5 are on your card. Tick any that are a surprise. Nothing is saved yet.” (“1 is on your card. Tick it if it’s a surprise.”; with none, “None are purchases on your card, so there’s nothing to keep a surprise.” and no list). The uploader’s new purchases follow, newest first, as one card of rows divided by hairlines: a tick box, the description at 600 with its date under it in small Moss, and the amount at the row’s edge in tabular figures. Then **Show them to Ben on**, with “Leave empty to choose later.” under the field, and one filled button in the footer, **Add 12 transactions**, which names the whole file.
- **The hidden row** is a [transaction row](#transaction-row) whose name reads **Surprise purchase**. It keeps its amount, date and whose card it is, and in the record its pot. It has no action and never opens in place. Its name opens a panel titled **Surprise purchase**: the amount over “14 December · Ada’s card · Gifts”, and one sentence, “Ada is keeping this a surprise, so that’s all North shows you.” Nothing in it can be changed. Before its purchaser has placed it, it sits under **Waiting** in the purchaser’s group, **Ask Ada**, and the record shows **Waiting** where its pot would be. It is never a question to answer, and a group of nothing but surprises has no **Copy the list** or **Go through them**. A search for the shop doesn’t find it.

### Upload result

After an upload, the page opens with an item status, ✓ **Amex statement added**, and one line in small Moss: how many rows came in and how many were already there. “31 new rows · 3 were already in”. The dates are the header’s: “Spending recorded to 19 December”. There is one ✓ status above the rows, so the newest event replaces the older: the upload result on arrival, then the placed notice once a row is placed. **Up to date** describes only whether a source is current, as in the [status](#status) rule; a figure that rows still to sort could change says so beside the figure, as the pot’s note does.

When North placed most of the rows, the section for them is a [section heading](#section-heading), **Placed · 28**, that opens them in place. It starts folded, because they need nothing. Its count includes the rows the person places. Opened, each row says where it went and why, with a quiet **Change** that opens the row as Choose a pot does, and **Looks right** after the last one confirms them and folds the list.

Rows someone has been asked about, or that need talking through, are not to sort. They sit under the same kind of heading, **Waiting · 2**, before Placed, and the heading is left out when there are none. Opened, they are grouped by who, **Ask Ben** or **Talk it through**, with **Copy the list** and **Go through them** under each group. They never hold up the move.

### Moves panel

On Sort, the side panel from 1180px, and the block after the rows to sort below it, holds two things in this order: the pots the rows to sort affect, then the moves.

- **Pots after placing.** One [tracker](#tracker) for each pot a suggestion would go into, plus any pot the person has been watching, such as Groceries. Each shows its position as it would be with every suggestion placed: the fill is what would be left, a grey segment after it is what the suggestions take of what is left now, and the even-pace marker is where it is on any other day. A pot that would go over plan shows an alert icon with the amount over, **£9 over**, as a short commitment does, and its bar is the grey segment alone. The supporting line names the row that causes it: “of £150 · The Gardener’s Arms takes £62.50”. A pot the unsorted rows could still change, because a row has no suggestion, says so in its note: “Amazon isn’t placed yet, so this may change.” Once that row’s pot is chosen, the note goes and the bar shows it. The panel heading says what the pots are: “Pots after placing”. The supporting line is the total and the period, as any tracker’s, “of £100 · 12 days left”; only a pot that would go over names the row that takes it. When pots from more than one owner are in the panel, a small **Joint** or **Yours** label heads each group and the names stay plain; with one owner there are no labels. The panel follows the person’s choices: a pot the person is choosing for the open row joins it with its segment, and as a row is placed its segment becomes part of the fill’s loss and its supporting line goes. A pot a placed row has gone into stays, so the person sees what they did: **Eating out £9 over** stays after the Gardener’s Arms is placed. The heading’s count falls with each row.
- **Moves.** Read-only until nothing is left to sort, then it carries the button that moves the money. Until then it holds the amount placed so far, **£591.37 to move into the Amex pot**, and what it will be once the rest are placed, “£724.86 once the 3 Amex rows are placed”, with a link to the split by pot. It isn’t a link itself and has no chevron.

- **When nothing is left to sort,** the page is about the move. The section of rows goes and the Spending badge goes. The one ✓ status above the page says ✓ **All sorted**, with the **Undo** of the last placement, described by what it undoes, “Boots placed in Household”, and one line under it in small Moss says what it means in the person’s own figures: “Groceries is £74 left, close to the £70 Home expected. Eating out is £9 over.” It states facts and doesn’t applaud: an overrun isn’t praise. **Moves** takes the main column as a card, because the move is what the page is for: a line in small Moss says where the money comes from, “What the 31 new Amex rows took from your pots”, and one [payday step](#payday-steps) follows, **Move £724.86 into the Amex pot**, in heading type, with **Copy £724.86** under it and **Sent it** at its right edge, then a quiet link to the split by pot. In the app the amount is several transfers, one per pot, and each is ticked on [Moves](#moves), so the card has one filled button instead, **Make the moves**, which opens them. The pots stay in the side panel, headed **Pots** now that nothing is a preview, with owner labels lighter than that heading, and follow Moves on the phone. A row placed in another account, such as a Monzo row, adds nothing to the move into the Amex pot. How a placement in a personal pot moves money is not drawn yet.
- **After the move,** the status says ✓ **£724.86 moved into the Amex pot** with one line, “The Amex pot is up to date.”, and the step is done: a check, its text in Moss at body size, **Done** and a quiet **Undo** where **Sent it** was. Undo only removes the tick; no money moves from here. There is no confetti, count or streak: the sentence that states what is now true is the acknowledgement.

A button that is a link, such as **Choose a pot** or **Upload**, has the same look as a button: no underline at rest, and a quiet one underlines on hover. Uploading needs a file from a computer, so the phone’s header leaves **Upload** out.

### Moves

Moves opens Sort’s one amount into the transfers that make it up, so it keeps Sort’s layout: the move in the main column, the pots it comes from in the side panel, headed **Pots**. Everything is in one card under the section heading, with Linen hairlines between its parts. [Making the moves](examples/moves/making-the-moves.html)

- **The amount leads,** in heading type and in Sort’s words, **Move £724.86 into the Amex pot**, over the same line in small Moss, “What 31 Amex rows took from your pots”. It is the whole round’s amount, so it doesn’t fall as steps are done. When refunds send money back, the line says why the amount is less: “less £30.00 going back”.
- **One part for each account the money leaves,** laid out as a [pay row](#pay-row): the account’s name, and how its money gets there in small Moss. The Amex pot’s own account comes first, “Same account as the Amex pot”; the others say “By bank transfer to Joint”. Money going the other way has the last part, **Back out of the Amex pot**.
- **One [payday step](#payday-steps) for each pot,** with the same **Copy**, **Sent it**, **Done** and **Undo**, largest first. The amount leads its text, **£118.40 from Eating out**, because the amount is what someone carries to the bank and the card has already said it’s a move. A done step keeps its place, so the list doesn’t shift while someone switches to a banking app. A step someone else made says “Made by Ben” and keeps its **Undo**, because either person can correct the joint record.
- **What a step covers** is beside its Copy: a quiet **3 rows** with a chevron that opens the rows under the step, or the merchant’s name when there is only one. On the phone, “Copied” goes under them so they don’t move.
- **A row from a bill already paid** names it after the merchant, “· from November’s bill”, because the bill was paid without that money. It stays until it’s moved, or left out with a quiet **Covered another way** after its name, for money that reached the Amex pot some other way. What was left out folds into one quiet line under the moves, **1 covered another way**, where each has **Undo**. The status says “No money was moved.” both times.
- **One filled button ends the card,** for someone who has made every transfer before coming back: **Sent all 5**, then **Sent the other 4** and **Sent the last one**. It ticks what’s left and returns to the page that opened Moves, where a notice has the **Undo**. With a single step there is no such button.
- **Once every step is done,** the amount becomes ✓ **£724.86 moved into the Amex pot**, in Ink, and the button becomes **Done**, which returns. Nothing else changes.

### Navigation

**Current behaviour:** the app has three destinations, **Home, Spending and Plan**, with Settings under the person’s account. Spending shows a count of transactions to sort, such as “Spending, 3 to sort”. Phone uses a bottom bar. Desktop uses a sidebar with the same destinations, which can collapse to icons. The phone header is the [page header](#page-header) instead, on every page. [Do my transfers](#do-my-transfers) fills the screen, with neither. See [PlannerHeader](../../src/components/PlannerHeader.tsx).

The selected destination has a Hedgerow raised shape and Paper text as well as a bolder label, so it doesn’t rely on weight alone: behind the icon on the phone (56 by 28px), behind the whole row in the sidebar (232px wide when expanded), both with the 6px control radius. The phone bar shares its width equally among its destinations, so a fourth fits without a gap, and shows each count as a Paper badge on the icon. The count belongs to the destination, never to a second line or button under it.

### Month picker

A small Paper panel of months. On Payday the month in the [section heading](#section-heading) opens it: **January** with a chevron pointing down, and a year of months with arrows for the year. A dot marks a month whose plan changed and a ring one whose income changed, with a key underneath. On Plan, **Look back** opens the last six months. The month shown has a 2px Ink border. Spending keeps its short list of months with transactions. There are no arrows beside a heading.

### Plan

**Current behaviour:** Plan is for keeping an existing plan up to date, often on the phone just after signing up for something. It answers “what’s to spare this month?”, then lists what is in the plan. [Keeping it up to date](examples/plan/keeping-up.html)

- **One plan, as it is now.** Dates belong to changes, not to the page. The answer is what the plan leaves of this month’s pay, so it doesn’t say the money is still there.
- **The answer and the income are one card,** with a [pay row](#pay-row) for each person: the name and **£931.37 to spare**, or the alert icon and **£98.24 over**, then “£1,918.63 planned of £2,850.00 pay” with a quiet **Change**. Two people sit side by side from 768px. The household’s figure is the heading’s status, and on the phone it is in the title row. **Change** opens income, which has the amount, the month it changes **From**, the payday and the account pay lands in.
- **Now and Next change.** Each item shows its price now and the next one with its month, “£8.99 from June”; on the phone, “then £8.99 from June” under the name. One that starts later says **Not yet**. A price runs until that item’s own next change, whatever else changes in between. Choosing either opens one line under the row: the new amount, from when, or that it stops.
- **Find or add** is one box above the list. A search lists matches without their groups, names first, and Return opens the first one’s price. Words that match no item’s name can be added from the same box. There is no Filter; **Show Ada’s items** and a link to a destination each leave a chip that takes itself off.
- **Groups** are one card with a heading row each: a chevron, the name at 600, its count, and its subtotal in the column the items’ amounts use. They start folded. From 768px they can be by category or destination. A category’s ⋯ renames it.
- **Coming up** lists later changes by month, pay included, with what each month leaves. A month that doesn’t fit says so there. A link to a later month opens Plan here. Then [task links](#task-link) lead to Payday and, from 768px, **Look back**, which shows an earlier month, read only, with **Back to now**. It is the side panel from 1180px and follows the items below that.
- **On the phone** the title row is **Plan** and its answer, and **Items**, **Coming up** and **Pay** take turns under it. There is no +, because the box adds.

**Adding** asks for the name, price, how often, the first payment’s date and any later price or stop. The pot, category and split are suggested from similar items and shown before saving, with **Change** for those, a new pot and the bill’s details. When a later monthly price is higher, **Tell me before it goes up** and **Cancel by** follow the prices: ticked for a new item, unticked for one already in the plan, with the date filled in as the day before the payment. [Home](#keep-reviews-calm) does the reminding. The foot says whether it fits: “It fits: £1,808.77 to spare → £1,800.78 to spare this month”. Saving returns to the new item’s row.

**Covering it.** When the first payment is this month and its pot can’t cover it, the same sheet ends by moving the money, in the form Home’s [Find](#pot-panel) takes: the pot’s usual cover as one line, with **Change** opening a single select, or that select with nothing chosen when there is no usual cover. Then **I’ve moved £7.99** or **Not now**. The item is saved either way. Say the pot may be short when its balance isn’t known.

**Editing an item or income** opens beside the list from 1180px, in the side panel’s place and without dimming the page, so the list stays readable and usable. From 768px to 1179px the same panel slides over the page’s right edge, and on the phone it comes up from the bottom. The main button and the effect line stay in view at its foot. **Duplicate** and **Remove item** come at the end of the form rather than beside **Save item**.

### Payday page

Payday is one card in the [payday card](#payday-card)’s layout, under **Payday for January**, and lists every move. [Your moves](examples/payday/your-moves.html)

- **Your pay** comes first with all its [payday steps](#payday-steps), done ones in place. The next amount is copied as the page opens and as you tick the last one, never because of someone else’s change. ✓ “Copied” shows beside that step, so no separate box repeats it. Each step leads with its verb and amount, “Send £1,400.00 to Monzo Joint”.
- **Another person’s pay** is one line: the date, and how many of their moves are made.
- **Joint moves** follow, under the account the money leaves. Until every share is in, they have the waiting marker and regular weight, and the row says what they wait for: “Ready once Ben’s £1,143.84 is sent”. They can still be ticked early, because North can’t see the bank, unless the pot is [linked](#balances-from-the-bank).
- **A changed amount** says so on its step: “Changed, was £280.00”, “Send £20.00 more to Monzo Joint” with “Changed, £1,380.00 already sent”, or “Already sent £1,410.00 to Monzo Joint” with “£10.00 less is needed now” and **Got it**.
- **Once funded,** the card leads with ✓ **January is funded** and **Check your pots**, and folds each set of moves. **Current behaviour:** they keep their **Undo** there.
- **On a computer nobody has claimed,** the card asks **Who’s sending?** first.
- **When someone else changes a move,** a press on its row, or a tap on a row that has just shifted, is ignored for half a second. **Copy** always works.

### Do my transfers

**Current behaviour:** Home’s card opens your moves full screen, one at a time, then the joint pot moves as a list. There is no header or navigation: **Close** returns to Home with every tick kept, beside a count, “Your moves · 1 of 3”, over a bar with a segment for each move. Everything sits in one column, at most 640px wide. It opens once you have confirmed your pay, on the first move still to make. On a device set to both adults, Payday opens instead, and someone with no pay date uses Payday too. [The example](examples/payday-flow/index.html)

**Each move** leads with its amount in 44px type and where it goes, then **From** and **What it’s for**. A move that needs someone else’s money comes last. **Back** sits above the card at its left edge. The first move has none, unless it goes back to [how much came in](#pay-that-varies). Under the card the main button is full width, with the one quiet way on (**Skip for now**, **Leave it at £630.00**, **Undo**) centred beneath it.

**Buttons on a full-screen page.** Every payday screen has them as above, on phone and desktop alike: how much came in’s moves, your moves, the joint pot moves and the end screens. [Update](#accounts-and-update) and [setting up a bank](#setting-up-a-bank) have their own layout from 768px, with the quiet button beside the main one.

| Move | Says | Buttons |
| --- | --- | --- |
| To make | “Send”, or “Move” inside your own account | **Copy £1,400.00**, **Sent it**, **Back** and **Skip for now**, or **Skip to the end** on the last |
| Needs someone else’s money | The same, with **Waiting for** “Ben’s £250.00” | The same |
| Needs more than was sent | Only the difference, with **Changed** “£1,380.00 already sent” | The same |
| Needs less than was sent | “Already sent” and what went, with **Changed** “£10.00 less is needed now” | **Got it** and **Back** |
| Sent | “Sent 09:41” | **Next**, **Back** and **Undo** |

- **After your last move,** the heading is “Your moves are done”, or “2 of your moves are still to send” with “Skipped ones stay on Home.” Your moves are listed one to a line in small type, each ending “Sent” or “Moved”, so eight moves fit a phone without scrolling, then **Joint pot moves**: “Ready”, or dashed with “Waiting for Ben’s pay” or “Waiting for your moves”. When they are ready, **Do the joint pot moves** is the main button; otherwise it is **Back to Home**.
- **Joint pot moves** are [payday steps](#payday-steps) in one card, under each account’s name when there is more than one. The line above says “Out of Joint, into each pot. Ben’s pay and yours are both in, so either of you can make these.”, or “Ready once Ben’s £1,540.00 is sent”, when the rows are dashed but can still be ticked. A done row says “Sent 09:41” or “Made by Ben”, with **Undo** either way. The main button ticks the rest: **Sent all 6**, **Sent the other 5** or **Sent the last one**. It leaves out a move that needs less than was sent, which keeps its own **Got it**.
- **The amount shown is the amount recorded.** An open move keeps the amount it first showed, in its text, **Copy** and **Sent it**, until it’s sent, someone else changes its tick, or the page is left, because someone may already be at their bank with it. When the plan changes meanwhile, **Sent it** records what was shown. Then the move asks for the £123.08 still to send, or says “Already sent” with **Got it**, and the month isn’t funded until that’s done. Your own moves stay on that screen instead of going on. A move taken out of the plan leaves the page, and nothing is recorded for it. The joint list, the Payday page and the card’s **Moves** do the same; on Moves a row keeps its transactions too, and what’s sorted there later stays to move. On [Pay](#task-pages-and-shared-panels) an unpaid bill keeps the amount it first showed, in its figure, **Copy**, **Paid it** and what the pot is short, until it’s paid, an upload from that page, or the page is left. **Paid it** never replaces a payment someone else has recorded, and a press in the half second after the page turns to another bill is ignored. A top-up’s step keeps its amount until it’s sent or the top-up is closed, and more to find is asked for separately. Home always shows the plan’s amounts.
- **Made:** when every joint move is made but someone’s own aren’t, the heading is “Joint pot moves are made”, with “January is funded once Ben’s moves are sent.”
- **Funded:** when every move is ticked, the heading is “January is funded”, with whose shares are in the joint account and the next payday.
- **The seal,** a 44px Fern ring and check that draws itself once, shows only beside the heading of “Your moves are done” and “January is funded”, and where [Update](#accounts-and-update) and [setting up a bank](#setting-up-a-bank) end well. “Joint pot moves are made” has none, because a tick there would read as January funded. A plan with no joint pot moves shows a move that needs less than was sent, with its **Got it**, before either.
- **Sent it answers first:** the button turns Fern and says “Sent” or “Moved” with a check for just under half a second, then the next move rises in and the progress fades to its new state. With reduced motion the press acts at once.
- **Undo:** **Sent it** on one of your moves shows “£1,400.00 sent” in a [toast](#toast), and its **Undo** brings that move back on screen. On the joint list a row’s Undo is in place; the toast is for the main button, “6 moves sent”, and for the tick that ends the list. Undoing a top-up made on the same visit puts back the earlier, smaller send.
- **The toast’s place:** on phones it sits at the bottom edge under a move, and at the top, under the bar, on the screens after your last move and on the joint list. On desktop it is at the bottom right.
- **One press records one move.** For half a second after a screen appears, its buttons ignore a press, except **Close** and **Copy**, so a double tap never reaches the next move. On the joint list the same goes for a second press on the same row or in the same place, a row someone else has just changed, and a tap on a row that has just shifted.

### Balances from the bank

**Current behaviour:** once a pot is linked to a bank, its balance and moves come from there and nobody taps to confirm them. North asks only where the bank and the plan disagree. The bank is named as people know it, **Monzo**. [The examples](examples/bank-balances/index.html)

- **A step the bank makes** is a [payday step](#payday-steps) with **Copy** and no **Sent it**. One line for its group says “North ticks these when Monzo shows them.” Done, it says “Moved 09:38” and has no **Undo**. In the same group, a pot that isn’t linked keeps **Sent it**, and the line names it: “Holidays isn’t linked, so tick it yourself.” Sends between accounts always keep theirs. In [Do my transfers](#do-my-transfers) the move says “Ticked: When Monzo shows it”, and **Next** passes it without ticking it. If Monzo shows it while it’s on screen, it turns to “Moved 09:38” there, with **Next**.
- **Less than planned:** the step asks for the rest, “Move £10.00 more to Groceries”, over “£630.00 moved, £10.00 less than planned”, with a quiet **Leave it at £630.00**. Left, it says “Moved 09:38, £10.00 less than planned” with **Undo**. If the plan is raised afterwards, it asks again for what the bank hasn’t moved.
- **Times.** When a balance was read or a move was made shows as the time alone today, **09:12**, and with its day before that, **22/12 09:12**.
- **[Check pots](#task-pages-and-shared-panels)** shows a linked pot’s balance with “From Monzo · 09:12” and has nothing to type.
- **A move North can’t name** is one row in To do: “£30.00 left Groceries on 15 December · say what it was”, or “2 moves to explain”, which opens a list. A move on a pot kept off Home is only counted, “1 move to explain”, with no pot or amount. **What was it?** is a small sheet of outline buttons with only the answers that fit. A planned move still open, or a bill of about that amount, comes first and is filled: “It paid Broadband”, over “£87.78 planned for 22 December, and this was £19.00 more”. **It went to another pot** opens the pots the same amount went into. While one is about the Amex pot, Home and Check pots leave out “Move £50.00 extra out of the Amex pot” until it’s answered. An answer shows a [toast](#toast) with **Undo**. What North answered the same way by itself is under **Moves explained** in the [pot panel](#pot-panel), with **Undo**.
- **A bill Monzo shows has left** is under **Gone out** in the [pot panel](#pot-panel) on the day it left, with nothing to mark or change, and no longer in what’s still to come.
- **The Amex bill** has “North marks this Paid when Monzo shows it.” in place of **Paid it**. Past its due date with no payment shown, it says so and offers **Paid another way**.
- **When the bank can’t be reached,** the line is “Can’t reach Monzo, last checked 09:12.” Nothing that rests on it gives an amount to move or copy. Payday gives the plan’s whole amounts and says that’s what they are, a top-up lists the pot without what it holds, and a bill due asks the person to check it isn’t already paid, or says “Money may still need moving first”.
- **A spending pot that holds less than its budget has left** shows the lower figure. Its panel says why, and **Not in the pot** in the sum makes up the difference. With nothing left it says “nothing left to spend”. Short, it leads the pots with **£30.00 short** and the section needs attention, with no to-do. Its panel then leaves out where spending is heading.

### North makes the moves

**Proposed:** North moves money between [linked](#balances-from-the-bank) pots and their own account’s main balance, only when someone presses. [The examples](examples/north-moves/index.html)

- **The word is Move,** never Send. **Sent it** records what someone did at their bank, so the two must not be confused.
- **Each move has a small outline Move** where **Sent it** would be, and one filled button under the list moves the rest, with their number and total: **Move all 3 · £172.19**, then **Move the other 2 · £87.99**. The last one left has only the filled button. These moves have no **Copy**.
- **Moves North can’t make** follow in their own part, with **Copy** and why they stay with the person. **Sent it** shows only where no bank will tick it.
- **On payday** the moves North can make share one list. Sends between banks stay one to a screen.
- **On its way:** a turning arc and “Moving…” until the bank’s record shows it, then “Moved 09:41”. The button counts, “Moving 2 of 3…”, over a quiet **Stop after this one**, for either adult. With reduced motion the arc stands still.
- **Half made:** “It left Spending but isn’t in the Amex pot yet. The £66.00 is in Monzo Joint’s main balance.” The filled button is **Finish moving £66.00**.
- **Unsure:** the arc stays, over “Monzo hasn’t said if this went. North is checking, so don’t move it yourself yet.” It has no button. The rest can be pressed again.
- **Didn’t move:** the alert icon, the reason and “nothing moved”, with **Try £84.20 again**. When the bank refused, a quiet **Leave it to me** puts it with the moves North can’t make.
- **Over a limit** is known before a press. A move over the limit for one goes with those North can’t make. When the list is over what’s left for the day, a line replaces its button: “You can move £150.00 more today, and these come to £172.19. Move some of them now.”
- **The list changed** since it was shown: nothing moves, the list is drawn again, and a line above the button says why, “Ben moved one while this was open, so your press moved nothing. Here’s what’s left.” or “You moved one on another device, so this press moved nothing. Here’s what’s left.”
- **The bank needs approving again:** the moves left have no button, under “Monzo needs approving again before North can move the rest.” with **Approve again**. For someone who didn’t connect it, the line ends “Ben can do that.” and there is no button.
- **Turned off,** by either adult: the moves left get **Copy** back, under “Moving money has been turned off for both of you. Copy these, or turn it on again.” with **Turn on again**, which opens Settings. A half-made move keeps saying where the money is, and can be finished once it’s on: “Turn it on again and North can finish the £66.00.”

### Checking moves made by hand

**Proposed:** when money has been moved by hand and nobody has looked at it since, North shows all of it and offers no **Move**, **Move all** or **Finish** until someone confirms it, so nothing is moved twice. This applies only where [North makes the moves](#north-makes-the-moves). [The examples](examples/look-through/index.html)

- **It takes the place of the moves,** in the same card on Moves and on the same screen on payday, so it adds no step to payday’s count. **Check 8 moves made by hand** leads, over “Some may be part of the £261.79 going into the Amex pot. North has filled in what it thinks.” One that North made itself makes it **Check 1 earlier move**.
- **A row** is one thing someone did, however many moves the bank shows for it: “Groceries to the Amex pot”, “Out of Spending” or “Into Bills”, its date, and its amount in one column. A chevron shows where there’s an answer to change. A row with none couldn’t have been for any of these moves and isn’t pressed.
- **Two groups are the two answers:** **Part of the £261.79**, then **Not part of it**. A row says more only when the group doesn’t: “Part of the £66.00 from Spending”. On payday each account has its own name over its groups when there’s more than one.
- **One press confirms the list:** **Confirm**, **Confirm both** or **Confirm all 8**, under what that leaves, “Leaves £106.19 to move: £26.00 from Spending, £21.99 from Subscriptions and £58.20 from your Spending.” More than three are counted: “Leaves £177.59 to move, in 4 moves.” A long list, such as the first one, is shown whole, and the button stays at the bottom of the screen.
- **What was it for?** is a small sheet with the moves the money could have been, each saying what it would count, then **None of these**. A tap saves it and the row changes group. Money counts only for the pot it’s in. **Only some of it** takes an amount. What’s left over becomes a row of its own, “The rest of the £1,000.00”, so one sum can be for two moves.
- **Confirm records only whether the money was part of these moves.** What the rest was spent on is recorded only when someone opens the row and picks it, **I spent it** or **It paid Broadband**, so confirming never changes a spending figure. Until then the row says “North isn’t sure what it was for”.
- **When North isn’t sure it was part of these moves,** the row leads its group with the alert icon and a question, “North isn’t sure. Was it part of the £31.40 from Ben’s Spending?”, and the line at the top ends “but isn’t sure about 1.”
- **One that has come back** says why, in Ink: “On 10 December you said it wasn’t part of a move. £75.00 from Holidays has come up since.” Ones answered before that aren’t asked about again fold into **6 checked before**, after the groups.
- **In the wrong pot:** “Bills needs £140.00. If this was for Bills, move it there in Monzo and North will count it.” Confirmed as it is, both pots are still asked for in full.
- **Not arrived:** money taken out by hand for one of these moves says “It isn’t in the Amex pot yet. North won’t move this one until it is.” Confirming the list lets the other moves go. One North has half made is under **Not finished**, with nothing to answer, and has its **Finish** once the list is confirmed.
- **Once confirmed,** the moves show with what’s left: “£84.20 from Groceries · Moved by hand 14 December”, or “£26.00 more from Spending” over “£40.00 moved by hand 13 December”. A [toast](#toast) says “8 checked” with **Undo**. **8 made by hand, checked 09:41** folds under the moves and opens the same rows, where an answer can still be changed.
- **Confirm covers only what was on screen.** One made meanwhile isn’t added to the open list. It’s a list of its own afterwards, “Made while you were checking the others.”, and nothing can be moved until that’s confirmed too.
- **Either adult can confirm.** An answer is saved as it’s picked, so the other sees it with “Ada’s answer”. Once Ada confirms, Ben’s screen shows the moves, over “8 made by hand, checked by Ada 09:41”.
- **Skip for now,** on your own payday moves, leaves every pot move from that account for later. The last screen marks them “To check” and has no **Move**. The joint pot moves have only **Close**.
- **On Home,** the moves’ own row says “check 2 moves made by hand first”, and nothing else asks about that money. Once the list is confirmed, Home asks what any of it was, as in [Balances from the bank](#balances-from-the-bank), unless someone has said so in the list.

### Accounts and Update

**Current behaviour:** one line under Home’s date says how fresh every account is, and one Update brings in what’s due. Nothing is said when no account is connected. [The examples](examples/one-update/index.html)

- **The line** follows the newest transaction: “Latest transaction 15 December · **2 of 4 accounts out of date**”, or **All up to date**, or what needs a person, such as **Approve Monzo again by 29 December**. It opens the list. On the phone it is shortened to stay within two lines.
- **Accounts** is a sheet in groups: approval first, with **Approve again** once for the connection and not for each account, then **Out of date**, **Up to date** and the other adult’s own, which are listed and not counted. The main button is **Update**, or **Check now** when nothing is due. On the phone a balance is typed from here and an upload says it needs a computer.
- **Update** is a page like [Do my transfers](#do-my-transfers), with one step for each account that needs a person, cards first. The banks are checked meanwhile and hold nothing up. **Skip for now** leaves an account due, and closing keeps what’s done. An unchanged balance is one press, **Still £2,400.00**.
- **On Home** Update is the last to-do on the computer and never on the phone. Ended approval is a to-do on both, for the person who connected the bank.

### Setting up a bank

**Current behaviour:** connecting a bank is a page like [Do my transfers](#do-my-transfers), “Set up Monzo · 3 of 5”, and no figure changes until **Finish**. [The examples](examples/account-setup/index.html)

- **The steps** are what connecting does, the bank’s approval, **Match your pots**, **Sort out balances** and **Check and finish**. With no difference to settle, the fourth is passed over. Closing keeps the answers, and it opens again where it was left.
- **A question** is a card with the pot’s name, what the bank shows, North’s figure beside the bank’s, and its answers as outlined choices, each saying what it leads to. What only the person can say comes first, then **North’s suggestions** with the answer already chosen, then what has nothing to choose. A suggestion is made only when it explains the amount exactly. Alike moves share one answer, with **Answer one at a time**.
- **An answer still missing** stops the main button with a line on its card.
- **Check and finish** lists each pot that changes with **Now** and **After**, and why. Money to move in leads. A pot being added has a dash for Now. Pots that stay the same are folded. **Change answer** goes back to the question.
- **When Finish is pressed** the button says “Checking Monzo…” while North asks the bank once more. Money that moved meanwhile is **One more change**, alone on the page, with **Finish** again. If the bank can’t be reached, a line above the button says so and that nothing has changed.
- **The end** says what to move next, with the [seal](#do-my-transfers) beside the heading, **Back to Home** and a quiet **Undo setup**. Undo is a [confirmation](#confirmation). Once money has moved it says why it can’t be undone, and offers **Disconnect** and **Close**.
- **Approving again** uses the same page without the count and asks nothing about pots.

### Confirmation

A confirmation is a small sheet whose title asks the question, “Remove Mortgage?”, over what will change in the plan’s own figures. The filled button repeats the verb, **Remove item**, and the quiet one keeps things as they are. On the phone they share one line, the filled one taking the space left.

### Task pages and shared panels

Task pages start on the same left edge as Home and Spending. A list, such as Check pots’ accounts or Settings with its section nav, is as wide as the main column beside a side panel, 744px, so a name is never far from its figure; a single step, as on Pay, Your questions and Setup, keeps to the 60-character measure.

Pay puts the existing payment step in a Paper card, with the copied amount and due date above it. Check pots keeps editable balances beside their expected amounts and groups the rows by account in Paper cards. A top-up opens in place on both: where the money comes from as outlined pot choices, the amount, and then a [payday step](#payday-steps) to copy and tick. Pay records each move as it’s sent; Check pots records them all with the pot’s check, once the last is sent. A tracker opens a spending view, so reconciliation rows use labelled fields and keep their existing controls. An account’s rows are a table once its card has 600px inside, and stack below that: the pot and what North has, the field beside them, the result underneath. The card’s own width decides, not the screen’s. When moves should come first, a sentence says so, led by the alert icon in ochre, with a quiet **Move**; it is not a banner. Your questions uses the shared transaction row for the merchant, amount and context, followed by its existing answer actions.

The full sort panel uses the same outlined pot choices as the in-row picker. It keeps its one-tap placement and shows the existing tick and Ink border on the chosen pot. A refund’s purchases and the orders it could be a return for are the same choices. A long pot name wraps before its figure does. Split, Upload, Filter and Add a transaction use the shared sheet shell, button treatments and input borders. Spending and Plan each keep the controls appropriate to their own filters. Settings groups lists in cards with Linen dividers. Setup uses the same card and form styling across Household, Adults and Pay.

**Fields** in forms and sheets have a label above, body type, a Pebble border and a 44px height, and a select keeps its arrow. An error follows the [amount field](#amount-field): a 2px ochre border, and under it the ochre alert icon and the message at 600 in small type.

**A switch between two or three views of the same form,** such as **By amount** and **By item**, is one Linen tray with the chosen option raised on Paper, not a pair of outline buttons.

## Product patterns

### Home: financial overview

**Current behaviour:** Home leads with one dark green card for the thing to do, then a **Household** section and **Yours** (the signed-in account’s adult; on a device with no account, the adult chosen for the device), and **Coming up**: the unpaid bills and card bills to the next payday. There is no headline: the header gives the month, with the date and what spending is recorded to under it. On the phone the card is the first thing in **To do** ([phone page layout](#phone-page-layout)). A section with nothing in it isn’t shown, and a lone section takes the room of both.

- **Whose it is:** Home follows the signed-in account’s adult; a device with no account keeps its own choice, in Settings › Sign-in and this device. A pot follows its account, and a card belongs to whoever owns the account that pays it. The other person’s own pots and moves don’t show on your Home.
- **Each section** has a status, its pots on one shared card at every width, a note and its to-dos. Both use ochre when both need attention. Pressing a status says why, over the page, so nothing moves; Escape or a press elsewhere closes it. The status ends on the same edge as the figures in the card below.
- **What an adult owes for the card** is one line of small type between their section’s heading and its pots, when there are two adults and a household pot pays the card. It adds up their open rows on [Moves](#moves), which an amount opens: “**£212.40 to send** to Monzo Joint for your Amex spending” or, with nothing to send, “**£12.50 to come back** to you from Monzo Joint”. With neither it is only words: ✓ “**Nothing needed from you** for Amex spending”, or with a clock “**Nothing needed so far**”, with “4 Amex rows are still to be sorted” under it, or alone when only an upload is due. On a shared device it names the adult. It never changes the section’s status, and only an amount brings up a section with nothing else in it.
- **Coming up on the phone** is the month as a [calendar](../../src/pages/ComingCalendar.tsx): whole weeks from Monday, every day of the month, running on into the next month whenever the week after today would pass its end, so it is five or six rows and never scrolls. A day with something on it is a Paper tile with a Lichen hairline that holds its number and its mark, so the mark can’t be read as the next row’s: the total going out (“£165”), or **Pay** on Fern for a payday. Past days are Moss, today’s number sits on an Ink circle, and a bill its pot can’t pay is Ochre. Under the grid, **Next** lists the next three things with their dates; pressing a day lists that day (“Gone out”, “Landed”, or whose it is) and pressing it again returns to **Next**. A bill counts as gone out once its date has passed. Your own pay keeps its date button. From 768px Coming up stays a list.
- **To-dos** sit under their section from 768px. On phones they form one **To do** list, each labelled with its side, the first of Home’s [section tabs](#section-tabs), under the card.
- **Coming up** is one line of dated stops to payday, with each adult’s pay (**Your pay**, **Ben’s pay**, “Due Thursday 24 December”) until it is confirmed. Your own date is a button that opens **When is your pay this month?**, a sheet to move this month’s pay date within the allowed range; the month after goes back to the usual day. A quiet line says “Your pay is due on Thursday 24 December”. A bill its pot can’t pay says **Short** and has a filled dot. Six rows, then **Show N more**.

| State | Card |
| --- | --- |
| Plan costs more than pay | Make November fit (after a short bills pot) |
| Quiet | None; **Nothing needs you today**, over a line for what’s next |
| Bills pot short | Bills is £X short, with **Find £X** opening on where to take it from |
| Bills pot just covered | **Bills is covered**, with “£45 moved from House”, until it clears, gives way or you leave Home |
| Spending out of date | Upload |
| Pot over plan or running ahead | First task, else Look at Groceries |
| Balance unchecked | First task, else Check the Emergency balance |
| Pay due, not confirmed | **Is your pay in?** with **Yes, it’s in** and a quiet **Not yet**; no moves until it is answered |
| Pay confirmed | **Your pay is in**, with “3 moves, £2,750” or “2 moves left, £1,350”, and **Do my transfers** |
| Only a changed move left | **Your pay is in**, with “1 move has changed since you sent it”, and **Do my transfers** |
| Your moves done | **Your moves are done**, with the date the joint pot moves wait for |
| Joint pot moves ready | **Joint pot moves are ready**, once your own are made, with **Do the joint pot moves** opening their list |
| Joint pot moves made | **Your moves are done**, with “Waiting for Ben’s moves.” |
| Funded | **January is funded**: every move is ticked, with the next payday |
| First run | Start your plan |

**The covered card** follows the card’s own Find. Whether it clears is settled when the pot is covered. If nothing else would lead then, it holds for two seconds, so its tick is seen, then folds up and fades in half a second, leaving **Nothing needs you today** with “Bills is covered” in place of what’s next. Its **Undo** is in a [toast](#toast), since the card is going. Under reduced motion it holds as long, then goes without the fold. If something else is left, or arrives before it has gone, it has its own **Undo** and stays until you leave Home, even once that is done; another short pot or payday moves take its place, with **Undo** in a toast unless another Undo is already showing. **Your moves are done** and **January is funded** don’t clear themselves away.

**Layout:** from 1,380px three columns, Coming up, Household and Yours (your side in the third), up to 1,504px and centred. From 1,100px to 1,379px, Coming up beside the sections stacked. In both, the card is today’s stop on the Coming up line, between its heading and its first date, and column headings and first edges are level. Below 1,100px, one column: card, Household, Yours, Coming up, with To do after the card on phones. [The example](examples/home/split.html) also draws a Find button for a short pot, under its row and in To do, which is not built.

Uploading, checking a balance, finding money for a pot and renewals open over Home, and a task finished in a sheet closes it. Motion is short, plays once and is off under reduced motion. Where the rest of this section differs, it is design direction rather than the app.

This pattern describes the agreed intended experience. Forecasting, reminders and person-specific views may require capabilities North does not yet have. The figures, calculation rules and layouts still need design and validation against real workflows with synthetic data on desktop and mobile.

#### Purpose

Help someone quickly understand how their household plan is doing, then see their own personal position and any useful actions or reviews.

#### Lead with the household assessment

The first section answers **“How is the household doing?”** It covers shared commitments and shared spending, not another person’s personal spending.

Lead with a heading and a status: **Household plan · On track**. The heading links to the full plan, and the trackers underneath give the evidence. When the picture isn’t on track, add one sentence that names the issues, the most urgent first, and when each matters, as described under [Section heading](#section-heading). Leave the amounts and figures to the trackers.

Base the assessment on the household’s agreed plan and the activity it tracks. Choosing not to track a person’s spending is a normal arrangement, not missing admin. Make the scope of the assessment clear in the details when needed.

A commitment is accounted for when the money to cover it is available where it is needed, or expected to arrive in time. Consider known future commitments as well as the current month. Explain what is available and what is expected in the details.

#### Show a separate personal picture

A person’s income supports their personal commitments and their contributions to shared commitments. Their personal assessment can consider their own tracked spending and future commitments without changing the household headline.

For example, a personal tax bill due on 16 February might be **on pace** if the existing balance and planned monthly savings are expected to reach the required amount by 1 February.

Show a person’s own details in their view. Other household members’ personal spending does not need to appear there. This is a relevance and clutter decision, not a security boundary.

#### Explain attention and uncertainty

When the household plan needs attention, the status changes and a sentence explains the issues underneath:

> **Household plan** · Needs attention
>
> Two upcoming commitments may be short, including one due Friday.

A forecast that spending is likely to exceed the plan can also prompt attention before an overrun happens. If important information is too uncertain to assess the position confidently, say what is missing and why it matters:

> **Household plan** · Not up to date
>
> 12 days of Amex spending aren’t in yet, so groceries probably has less left. Bills don’t depend on the Amex.

The status is **Not up to date**, never “On track so far”, because the missing spending could change the answer.

While a picture is not up to date, the task that fixes it must be easy to reach. Below 1180px, where Things to do follows the pictures, it comes before a payday card that has nothing left for this person to do, such as **Your moves done** on a later day, so the upload is on the phone’s first screen. A payday card that still asks something of the person keeps its place.

Keep routine admin visible without letting it take over the financial picture. A small unsorted transaction, for example, need not prevent an on-track assessment if North can reliably determine that it would not change it.

#### Let people acknowledge a forecast

Someone can acknowledge a forecast they’ve reviewed. Stop repeatedly demanding attention for the same situation while still describing it accurately:

> **You’ve reviewed your spending**
>
> At the current pace, shared spending could be £80 over plan this month. You’ve acknowledged this.

Return to “on track” when the underlying assessment supports it, for example after a plan change. Re-surface an acknowledged warning if it gets materially worse; the threshold still needs to be defined and tested.

#### Keep reviews calm

Put routine prompts in **Things to review**. A renewal can appear around one month before its date, when it may be time to get quotes:

> **Home insurance renews in a month**  
> It might be time to get some quotes.

**A price about to rise.** For an item ticked **Tell me before it goes up**, Home says so from two weeks before the date to cancel by, in the renewal’s layout:

> **Film club goes up to £8.99**  
> Household · on 14 June · cancel by 13 June

- **Keep it** answers where it stands and leaves the plan alone. **Decide**, or the row, opens the sheet: the price now and from June, the date to cancel by, **I’ve cancelled it** and **Keep it**, then **Different price? Edit the item**. [Price going up](examples/home/split.html?state=rise)
- **I’ve cancelled it** is only in the sheet, because it changes the plan: the item stops from the month of the rise. North can’t cancel for anyone, so the words say it’s been done. Both answers have Undo.
- When only the month is known, say “in June · cancel by 31 May”. A date to cancel by that has passed is “cancel-by was 15 May”.
- There is no snooze: it stays until it’s answered. Once the price is up it says “went up to £8.99” for four weeks, and cancelling stops the next payment.
- Each rise is asked about once. Yearly bills have their renewal reminder instead, never both.

For other prompts, offer **dismiss** and **snooze**. Dismissing a review prompt should not hide a separate funding shortfall. If the renewal amount or date is uncertain, make that clear.

#### Home content and hierarchy

Home starts with the **household picture**, followed by the current person’s **personal picture**. Each has its own assessment and relevant figures. Personal spending does not change the household assessment.

Home should answer both **“Does anything need attention?”** and **“How are the things I care about doing?”** A category can be useful to see even when it’s on track.

- Surface important issues without requiring someone to inspect every category.
- Give people a concise view of relevant trackers, including ones that are doing fine. Pinned trackers are one possible approach to explore.
- Avoid relying on an overall amount that could hide a shortfall in an individual category.
- Let people explore the full breakdown without putting every category on Home.

Show trackers with the [Tracker](#tracker) component.

For example:

> **Household plan** · On track
>
> **Groceries** · £220 left
>
> of £300 · 24 days left
>
> **Personal plan** · On track
>
> **Tax savings** · £1,650 saved
>
> of £2,400 · on pace for 1 February

#### Tasks and reviews

Group routine admin in one quieter **Things to do** list for the page, using [task links](#task-link). Each task starts with its action and names the card or account, such as **Sort 2 Amex transactions**, so separate tasks can’t be mistaken for the same work. Its supporting line gives the benefit. Most admin is shared: either adult can complete it for the household. When a task belongs to one person, say so: “Your card · keeps your plan accurate”.

Keep Things to do visibly separate from both the household and personal pictures so it doesn’t read as part of either. If missing or outdated information materially affects a financial assessment, explain the uncertainty beside that assessment as well.

Use **Things to review** for calmer prompts, such as an upcoming renewal. Keep a financial issue visible separately if it needs attention. It stays on its tracker, with its [card action](#card-action), and isn’t repeated as a task, so each thing is said once.

#### Payday on Home

Home adapts as payday approaches:

1. **Coming up:** Around two or three days before expected pay, show a gentle payday transition while the usual financial picture remains prominent.
2. **Expected today:** Temporarily let the payday journey lead Home, asking whether the relevant pay has arrived. Household and personal pictures remain easy to find.
3. **Not yet received:** Return to the standard Home view with no badge, header line or coloured row: the person has just said “not yet”, and the card’s return is the reminder. **Not yet** says “We’ll ask again in an hour”, with Undo, because pay often lands later on payday: an hour on, if the pay still hasn’t been confirmed, the card leads Home again and asks once more, without a reload. It also asks again the next morning. During that hour the pay can still be confirmed: in Coming up, **Your pay** on its day carries a small outline **Yes, it’s in**. Today’s pay stays under **Next** until it is confirmed, so Coming up opens with it.
4. **One person paid:** That person carries on with their own steps, in any order. Steps that need someone else’s money wait for it and say so.
5. **Your moves done:** the card keeps your pay, **All 3 moves done** with your done steps folded behind it, the waiting step and the other person’s date. It stays first on Home for the rest of that day. From the next day it follows the personal picture until the waiting step can be made, because there is nothing for you to do until then; while a picture is [not up to date](#explain-attention-and-uncertainty), it also follows Things to do below 1180px.
6. **Complete:** once the waiting step is made, the card leads with ✓ **January is funded** and how it happened, and becomes a receipt: **Your pay** · **£5,600** · Paid 15 December over **Your 3 moves**, folded, then **Ben’s pay** · Paid today. It stays first on Home for the rest of that day, so whoever didn’t make the last move sees it’s finished, and leaves Home the next morning. The Payday flow keeps the record.

On the days it leads, payday is the first section on Home, introduced by a [section heading](#section-heading) that names the month it funds, **Payday for January**, and links to the Payday flow. Say “for”: pay that arrives in December funds January, so “January payday” would read as a payday that happens in January. It is the name Plan already gives the same flow. It leads by position, not colour: it has no section status, because it is a journey rather than an assessment, and its progress lives in the card. The household and personal pictures follow unchanged. On the phone, the Household plan and Personal plan headings both stay on the first screen in both states.

**Current behaviour:** on your expected pay day the card asks **Is your pay in?** with **Yes, it’s in** and a quiet **Not yet**, which asks again tomorrow; both have an Undo in a toast. Each adult confirms their own pay, which unlocks only their own moves; another adult’s pay shows as a date, never a status. Your moves wait until you confirm, then the card is **Your pay is in**, opening [Do my transfers](#do-my-transfers); ticking one on Payday also counts as confirming. Someone who lives on a set amount says [how much came in](#pay-that-varies) instead. The joint pot moves wait greyed in Household until every adult has confirmed, then, once your own are made, lead as **Joint pot moves are ready**, opening their list. **Your moves are done** and **January is funded** are done cards.

#### Pay that varies

**Current behaviour:** on Plan’s income form, **Your pay varies** turns a salary’s amount into the amount someone lives on. The plan, the split of joint costs and everyone’s moves use only that. Under it are an optional goal, its pot with what’s left to save and the amount each payday, and the pot for the rest, which also makes a low payday up. A goal that has had it all reads ✓ **Course fees is saved** with **Save for something else**, never £0.00 left to save. The [example](examples/live-on/setup.html) shows each state.

On payday, **Yes, it’s in** opens **How much came in?** in [Do my transfers](#do-my-transfers), before the usual moves ([example](examples/live-on/payday.html)). It has no progress bar, and it says where the money goes as it’s typed. Living money comes first, then the goal, then the pot for the rest. **Confirm** gives one send for each account and a move for each pot, or the other way round for a top-up. They come one to a screen like the usual moves, counted “Your pay · 1 of 3”. **Back** from the first is the amount. **Sent it** and **Skip for now** pass over any already made, and the last says **Skip to the end**. After the last, the list of them is the end screen: “Before your usual moves” with any still to make, or “Now your usual moves”. **Back** from the usual moves returns to that list. Exactly the set amount goes straight to the usual moves. Moves skipped here stay on Home as a to-do until they’re made, even once the usual moves have funded the month, and Home’s card doesn’t say you’re done while there are any. **Change** corrects the amount, and then only the difference from what’s made is asked for. Changing the goal or a pot after this payday’s moves are made starts with the next one: a payday that’s finished never asks again.

With those pots linked, the bank ticks their moves, as in [balances from the bank](#balances-from-the-bank), and only the sends have **Sent it**. One made in part asks for the rest and has no **Leave it at**: **Change** the amount instead. While the bank can’t be reached, a move that rests on it gives no amount: its screen says “Planned”, “Move to Monzo Ada” and why, with only **Next**, and the list says “Move from Contractor savings”. Home leaves it out without saying you’re done. The income form has no **In it now** for a linked pot.

Only a send ever shows pots added together. No screen says what the extra comes to, and pots used only for it stay off Home, Spending and Plan and aren’t offered to cover another pot. Settings lists them. The setting is one person’s, so a device for both of you doesn’t ask.

**Proposals needing validation.** The rules below describe intended behaviour. Today the app unlocks the joint pot moves when every adult has confirmed pay, not when every share is ticked.

- **Pay funds the following month.** Pay on 15 December or the 28th is January money, as the app already works it out.
- **Fixed pay** is confirmed in one tap: the prompt shows the expected amount, with **It’s a different amount** as the way out.
- **Joint pot moves wait for every share.** Each person sends their share to the joint account on their own payday and ticks it. The joint pot moves unlock once every share is ticked, not when pay is confirmed, and either owner makes them once. The journey accounts for steps already completed so that money isn’t moved twice.
- **Ring-fence next month’s money.** Money that arrives early for next month is left out of this month’s picture. A shortfall this month may offer it only as a named choice that says what it does to next month, such as “Use £45 of Ada’s January share. January’s bills will be £45 short until it’s topped up.”
- **The Payday flow is the full list.** The section heading on Home links to it. It shows every step with nothing folded: where the money comes from and goes, such as “From Monzo to Joint”, with **Copy** and **Sent it**. A waiting step says what it asks of the person, such as “Nothing to do until Ben sends his share”. [Do my transfers](#do-my-transfers) is where to make them; the flow is where to check an account or a reason.
- **Not yet** could move the prompt into Things to do as **Confirm your pay** · “Due today · then your payday moves”, opening the Payday flow, with Home returning to its usual order and a polite “Moved to Things to do”. The app asks again the next morning instead.

If delayed funding puts a commitment at risk, surface that financial consequence separately—even when the payday prompt itself is quiet.

Test the hierarchy and examples against real household and personal workflows on phone and desktop. The exact tracker presentation, payday timing, calculations and transfer flow still need design and validation.

## Applied examples

Applied examples test the hierarchy and visual foundations against realistic situations before they become component guidance. They are responsive HTML pages in [examples](examples/README.md), with synthetic data, checked at 375 × 812, 1440 × 900 and 2000 wide.

### Home validation scenarios

These agreed scenarios are the first test of Home. Each shows one household, Ada and Ben, from Ada’s view. Shared bills and groceries are tracked; Ben’s personal spending is not.

| Scenario | Situation | What it tests |
| --- | --- | --- |
| [Quiet mid-month](examples/home/quiet.html) | Tuesday 8 December, spending recorded to the 7th. The household plan is on track; groceries have £220 left of £300, close to an even pace. Ada’s tax savings are on pace. Two Amex transactions and one of Ada’s Monzo transactions need sorting. | Whether an on-track Home is still useful, and whether routine admin stays quiet. |
| [Needs attention](examples/home/attention.html) | Council tax is due Friday and the bills pot is £45 short. Grocery spending is forecast to exceed the plan. | How two issues of different urgency stack without alarm, and how each explains its consequence and options. |
| [Payday expected today](examples/home/payday-expected.html) | Tuesday 15 December. Ada’s pay varies and is expected today; she lives on £2,850 and last month £5,400 arrived. Ben is paid on the 28th, a bank holiday in 2026, so his pay lands on Thursday 24 December. | Whether the payday journey can lead Home while the household and personal pictures stay easy to reach, and whether pay is confirmed per person. |
| Amount field states, on [payday expected](examples/home/payday-expected.html) | Still 15 December. The field holds £5,400 from last month. Ada types what came in: nothing ([empty](examples/home/payday-expected.html?amount=)), [5,6OO](examples/home/payday-expected.html?amount=5,6OO) with letter Os, [£12,000](examples/home/payday-expected.html?amount=12,000), [£540](examples/home/payday-expected.html?amount=540), a dropped digit, or [£2,750](examples/home/payday-expected.html?amount=2,750), below the £2,850 she lives on. | Whether each message replaces the effect line without the card growing, whether an implausible figure, high or low, is questioned without being refused, whether a typo can be found from its message, whether pay below what she lives on reads as a top-up, not a mistake, and whether the pre-fill reads as last month’s figure, not a fact. |
| [Pay not yet in](examples/home/payday-not-yet.html) | Still 15 December. Ada tapped **Not yet**: her pay hasn’t arrived. Home is back in its usual order, and **Confirm your pay** · “Due today · then your payday moves” leads Things to do. | Whether declining the prompt quietens Home without losing the way back, and whether confirming pay reads as admin, not a warning. |
| [One person paid](examples/home/payday-one-paid.html) | Ada has confirmed £5,600 and moved £2,750 above what she lives on to Contractor savings. Her send to Joint and her move to Tax savings are both still to make, in any order, each with **Copy** and **Sent it**; the joint pot moves wait for Ben’s share. Her done step is folded behind “1 of 3 done” and opens in place. | Whether a payday in progress still leaves the household and personal pictures in reach, whether waiting steps read as waiting, not overdue, and whether every transfer still to make can be read and copied while switching to a banking app. |
| [Your moves done](examples/home/payday-mine-done.html) | Still 15 December. Ada has ticked all three of her moves, £4,350 in all; the joint pot moves wait for Ben’s share. **All 3 moves done** folds her steps, and each can be undone. | Whether finished moves are acknowledged while folded, whether a mistaken tick is easy to see and undo, and whether a card with nothing to do still earns its place. |
| [Payday complete](examples/home/payday-complete.html) | Thursday 24 December, Ben’s payday. Ben sent his share and made the joint pot moves. The card leads with **January is funded** and becomes a receipt: Ada’s pay reads **£5,600** · Paid 15 December and Ben’s **Paid today**, with no other checks or controls. The trackers still show December, because January’s money is ring-fenced. | Whether the end of payday is acknowledged as an outcome, not just a last tick, whether two people’s pay reads at a glance as two matching facts under one verdict, and whether a finished card stays calm enough to leave Home the next day. |
| [Uncertain picture](examples/home/uncertain.html) | Saturday 19 December. The Amex statement was last uploaded on 7 December, 12 days ago, and only comes from the Amex site on a computer; Monzo is recorded to the 18th. The household plan is **Not up to date** and Groceries shows **Up to £202 left**, with no pace marker, and “Likely about £70 left once the Amex is in, behind an even pace”. Bills and Ada’s tax savings don’t depend on the Amex and keep their status. **Upload the Amex statement** · “Needs a computer · updates groceries” leads Things to do, which comes before Ada’s finished payday card while it waits for Ben. | Whether Home explains what is missing and its possible effect beside the affected figures, without overstating confidence, and whether figures that don’t depend on it still read as reliable. |

The figures are illustrative and do not describe current calculations.

### Sort validation scenarios

These scenarios test the Upload, Sort and Moves loop for the Amex, from Ada’s view, on desktop. Each is one page in [examples/sort](examples/README.md). Home’s Spending badge counts the rows to sort, so it reads 4 here: 3 Amex rows and one of Ada’s Monzo transactions.

| Scenario | Situation | What it tests |
| --- | --- | --- |
| [Just uploaded](examples/sort/just-uploaded.html) | Sunday 20 December. Ada uploaded the Amex statement the Home uncertain-picture page asked for: 34 rows from 8 to 19 December, of which 3 were already in. North placed 28; 3 Amex rows and 1 Monzo row need her. Groceries is now £74 left of £300, close to the “about £70” Home forecast. The side panel shows the pots after placing (Groceries £74 left, Eating out £9 over, Household £8 left) and the Moves figure, £591.37 so far and £724.86 once the 3 Amex rows are placed. Placing the Gardener’s Arms in Eating out would take it £9 over plan. | Whether the page says what the upload did, what North did with it and what is left, whether the pots’ consequences read as a picture before the words, and whether one tap places a suggestion while its effect is in view. |
| [Sorting a row](examples/sort/sorting-a-row.html) | Minutes later. Ada has placed the Gardener’s Arms in Eating out (Joint), now £9 over plan, and opened Amazon on her card, which has no suggestion. Eating out and Treats exist in both Joint and her own pots, so the picker shows four ranked pots with nothing chosen and Treats named by owner, and More pots holds the rest by owner. She has chosen Treats · Yours but not yet placed it. The panel groups Joint (Groceries £74 left, Eating out £9 over, Household £8 left) and Yours (Treats £25 left, with a grey segment for Amazon), and Moves reads £653.87 so far. | Whether the picker is quick and unambiguous when pots share a name across Joint and personal, whether choosing a pot previews its effect before anything is recorded, and whether a placed row’s result, the Undo and the pots changing are clear. |
| [All sorted](examples/sort/all-sorted.html) | Moments later. Ada has placed Amazon in Treats (Yours), Pret in Eating out (Yours) and Boots in Household, so all 32 rows are placed and the badge has gone. Moves leads, as one payday step in a card: Move £724.86 into the Amex pot, with Copy and Sent it, a line that says where it comes from, and a line above that says what the sort left, Groceries £74 left and Eating out £9 over. The pots sit beside it as placed: Joint Groceries £74 left, Eating out £9 over, Household £8 left; Yours Treats £25 left, Eating out £33 left. | Whether it is clear that the sorting is done and the move is next, whether the payday step reads the same here as on Home, and whether the pots still tell the person what they did. |
| [Moved](examples/sort/moved.html) | A moment later. Ada has moved the £724.86 in her banking app and pressed Sent it. The status says £724.86 moved into the Amex pot, one line says the Amex pot is up to date, and the step is done with an Undo. The pots are unchanged. | Whether the loop has a clear last word, and whether a done step in the Moves card reads the same as on Home. |

### Moves validation scenario

| Scenario | Situation | What it tests |
| --- | --- | --- |
| [Making the moves](examples/moves/making-the-moves.html) | Sunday 20 December, after All sorted. Ada pressed **Make the moves**. The £724.86 is five transfers: Bills £319.67, Groceries £127.60, Eating out £118.40 and Household £64.20 between pots in Joint, then Treats £94.99 from her Monzo by bank transfer. She has made the Groceries one and opened the rows behind Eating out. | Whether the page reads as Sort’s amount opened up, whether each transfer can be read, copied and ticked while switching to a banking app, and whether it’s clear which money needs a bank transfer. |

### Spending validation scenarios

| Scenario | Situation | What it tests |
| --- | --- | --- |
| [Month trend](examples/spending/trends.html) | Sunday 20 December, spending recorded to 19 December. Household and Yours each have a status, a sentence and a running-total chart, a row for each pot, and the link to the transactions on the line under the date. `?history=3`, `1` or `0` shows three sorted months, one, or none. | Whether the page answers “how healthy is our month?” before it lists anything, and stays honest with little history. |
| [This month, the record](examples/spending/this-month.html) | The same December as a list: 41 transactions, £918.66 spent, 4 still to sort. | Whether one list answers “where did it go?”, whether a pot is an obvious way to narrow it, and whether a transaction in the wrong pot can be moved where it’s found. |

### Surprise validation scenario

| Scenario | Situation | What it tests |
| --- | --- | --- |
| [Keeping a surprise](examples/surprises/keeping-a-surprise.html) | Tuesday 22 December, on a budget Ada and Ben share. On 14 December Ada bought Ben a £40.00 present on her card, in Gifts. `?state=` shows her panel with the box off, just ticked, on, with 25 December chosen and after it’s shown; Ben’s record, Waiting and panel; and the upload and Add a transaction that bring it in. | Whether hiding a gift takes one tick where the purchase already is, whether Ben’s row says enough for the figures to make sense and nothing more, and whether it’s clear that showing it can’t be undone. |

### Plan and Payday validation scenarios

| Scenario | Situation | What it tests |
| --- | --- | --- |
| [Plan, keeping it up to date](examples/plan/keeping-up.html) | Tuesday 8 December. £1,808.77 to spare, with changes in January, April and June. | Whether a new subscription can be added and its pot covered in one go on a phone, and whether an amount can be changed without losing the list. |
| [Payday, your moves](examples/payday/your-moves.html) | Tuesday 15 December. Ada’s pay is in and one of five moves is sent; Ben is paid on 24 December. | Whether one list is enough to work from in a banking app, and whether waiting joint moves read as later rather than blocked. |

Spending has two views. The trend leads, one section at a time under [section tabs](#section-tabs) on the phone, with Household and Yours side by side from 1180px, sharing rows so their charts and pots line up however long a sentence runs. On the phone a section has no sentence: the status line carries what is spent on its right (“£160.00 so far”), the chart’s labels say where it is heading and the plan, and pressing the status says the sentence over the page, as on Home. So the chart and the pots start at the same height in every section, and only the pots make a section longer. A section with no status keeps its sentence. On a shared device each adult stacks beside Household, as on Home, and Transactions take the space under Household; beside a lone section they take the other column. The record of transactions is one tap away; a link to a month lands on that month, and a link to a pot or a row lands on the record.

### Layout being tested

- **Phone:** the [shared layout](#phone-page-layout): the title row, the date, Home’s card, then the [section tabs](#section-tabs), one section showing. At 375 × 812 Home’s To do, Yours and Coming up and Spending’s Yours fit on one screen; Household, the longest on both pages, scrolls by up to about one tracker row. At 320 × 568 most sections scroll.
- **From 768px:** the same content in the same order, with the sidebar. The household and personal pictures are stacked bands that share one card grid, so their headings and trackers align. Things to do follows them. The payday card spans that grid above them, and its amount label, field and buttons share one line.
- **From 1180px:** Things to do moves to a separate side panel: 48px from the cards, then a Lichen divider and 32px inside it. Its heading is centred on the first section heading’s line.
