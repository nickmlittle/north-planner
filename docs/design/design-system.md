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

The agreed direction is **[Onest](https://fonts.google.com/specimen/Onest)**. Its open shapes and rounded “a” keep it friendly, and its sturdy figures stay clear at small sizes. Its figures are proportional by default, and its tabular “1” is padded so wide that a standalone amount reads with a gap (“£1 72”). Use the default lining figures for amounts that stand alone, in sentences, tracker figures and buttons. Set `font-variant-numeric: tabular-nums` only where amounts change in place or line up in a column, such as the amount field or a table of transactions, and set it after any `font` shorthand, which resets it. It replaces Manrope, whose wide geometric shapes are common in templated fintech and SaaS designs. Self-host it as a variable WOFF2 file with `font-display: swap` and a system-ui fallback, as the [design examples](examples/fonts/fonts.css) do. The app still uses Manrope until a change moves it over.

On the dark navigation, set light labels one weight step heavier than on light surfaces (600 rather than 500) so they hold their weight against Hedgerow.

### Colour

The agreed direction is **limewash, oak and hedgerow**: plaster-like walls, paper surfaces, stone borders, oak for progress and a deep bottle green for the navigation, like painted joinery. An all-beige palette reads as a generic “tasteful” default, so the contrast between light walls and dark joinery is what makes North recognisable. The values are candidates to validate in context:

| Role | Colour | Value | Use |
| --- | --- | --- | --- |
| Page | Limewash | `#F0EFEA` | Page background |
| Surface | Paper | `#FDFDFA` | Cards and panels |
| Subtle surface | Linen | `#E7E5DE` | Progress tracks, dividers inside a list, selected items on light surfaces |
| Separation | Lichen | `#D0D0C7` | Card and section borders |
| Control boundary | Pebble | `#808179` | Field and control borders that must reach 3:1 |
| Supporting text | Moss | `#61655B` | Supporting lines (5.2:1 on Limewash) |
| Primary text | Ink | `#1F241F` | Main text (13.7:1 on Limewash) |
| Progress | Oak | `#7E5B3B` | Progress fills and count badges on light surfaces |
| Anchor | Hedgerow | `#1C3929` | Navigation surfaces; text on it uses Paper (12.4:1) |
| Anchor, raised | Hedgerow raised | `#304C3C` | Selected navigation item on Hedgerow |
| Anchor, muted text | Hedgerow muted | `#B4C2B6` | Secondary text on Hedgerow (6.8:1) |

Give Hedgerow one deliberate region, the navigation, rather than scattering it as small accents. The current app’s pine header (`#203E32`) is the same idea.

Use neutral surfaces as the base and restrained botanical and heritage accents for meaning and emphasis. Candidate status colours are fern `#376441` for positive or on-track status, ochre `#84652B` for attention (darkened from `#88682E` to reach 4.5:1 on Limewash), and slate blue `#526A76` for information. Terracotta `#914E46` is held in reserve: a shortfall is an attention status, ochre on the section and Ink on the item (see [Status](#status)). Reserve stronger red `#B42318` for genuinely urgent or actionable problems. Colour intensity reflects urgency, not simply whether a number is positive or negative. Pair status colours with words and, where useful, icons.

### Charts and visualised data

Use one main colour against a neutral background for a single measure. Where categories benefit from colour, explore a coordinated heritage palette: olive `#737A59`, mushroom `#B5AA98`, slate blue `#76858B`, terracotta `#AB7760`, antique brass `#B29A6B`, heather `#8C7C85` and smoked oak `#594D40`. Keep category colours consistent across North, label the data and use other distinctions where needed so colour is never the sole means of interpretation. Avoid rainbow palettes, unnecessary gradients and decoration.

### Spacing and layout

Create calm through hierarchy, organisation and consistency. Separate distinct sections generously; keep related figures compact and consistently spaced. Avoid oversized cards, excess padding and headings that add little. Say each thing once: don’t stack a label, a heading and a link that repeat the same words.

**Design for the phone first.** On the phone, prioritise a glanceable picture and minimise unnecessary scrolling. Desktop shows the same content in the same reading order, with the same type and spacing scales. It uses the extra space by arranging that content, for example into columns or a side panel, not by adding different content.

### Shape and elevation

Use tailored shapes with subtle rounding: explore **6–8px for cards** and **4–6px for controls**. Prefer thin warm-toned borders and minimal shadows. Reserve stronger elevation for elements that need to appear above content. Avoid excessive pills and overly rounded cards.

### Provisional scales

**Proposal needing validation.** These values come from the quiet mid-month Home example, and the [design examples](examples/README.md) apply them through [tokens.css](examples/tokens.css). Test them against the other Home scenarios and a second workflow before they become app tokens.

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

Layout widths: below **768px** the phone shell has a bottom bar and one column. From 768px a 232px sidebar replaces the bottom bar. From **1180px**, content that has a side panel gains a 320px column. Desktop content is at most 1112px wide, inside 48px gutters.

### Validation and themes

Validate proposed colours, typography, spacing, shapes and reusable patterns in real North workflows at phone and desktop sizes, including 375 × 812 and 1440 × 900. Check actual foreground and background combinations, adjacent chart colours, keyboard focus, text scaling, long labels and meaningful financial states. Adjust values where necessary for accessibility and clarity.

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

**Proposals needing validation**, except where marked as current behaviour. These components come from the Home examples, which show each one in use: [quiet mid-month](examples/home/quiet.html), [needs attention](examples/home/attention.html), [payday expected](examples/home/payday-expected.html), [one person paid](examples/home/payday-one-paid.html) and [uncertain picture](examples/home/uncertain.html).

### Page header

Show the date and what the figures are based on, such as **Tuesday 8 December** and “Spending recorded to 7 December”. When one source lags the rest, name it after the shared date: “Spending recorded to 18 December · Amex to 7 December”. This is the one place the lagging date is given. The line breaks only at the “·”, never inside a part. On the phone, the person’s initial on the right links to account and settings, with a 44px target. The circle ends on the page gutter; its target overhangs the gutter and the header’s two lines.

### Section heading

Use a section heading to introduce a financial picture: **Household plan** or **Personal plan**. The heading links to the full view, shown by a chevron. A status sits on the right. The heading text starts on the page’s left edge, in line with the page header and, below 1180px, Things to do. The status shares the heading’s baseline and ends on the same right edge as the figures and statuses inside the cards below, inset by the card’s padding and border, so every right-aligned value forms one column. In a two-column card grid that edge is the right-hand card’s, and a section with one tracker gives it the whole row, so a status never sits above an empty column. Heading and status never break inside; when they can’t share a line, as with **Household plan** and **Needs attention** below 375px, the status wraps underneath and stays on the right edge. Use the heading level that fits the page outline, independently of its visual size.

Don’t add a separate label or a “View” link that repeats the heading. Add one sentence of explanation underneath only when it says something the content below doesn’t, such as which issues need attention and when: “Council tax is due Friday and the bills pot is short. Groceries could go over plan.” Leave the amounts to the trackers.

### Status

A status pairs an icon with a word, such as ✓ **On track**, ✓ **Covered**, or an alert icon with **Needs attention**. Never rely on colour alone.

- **Section status**, beside a section heading, uses the status colour from [Colour](#colour): fern when on track, ochre when it needs attention.
- **Not up to date**, with a clock icon, is the section status when missing information could change the assessment, such as 12 days of Amex spending not yet uploaded. It is Ink, like an item status, because it claims neither that the picture is on track nor that it has a problem. It stays Ink even when the likely answer is worse, because the assessment can’t be made yet; the section’s sentence carries the weight instead. It says how much is missing, what it probably does and what it doesn’t touch, without repeating the date the page header gives: “12 days of Amex spending aren’t in yet, so groceries probably has less left. Bills don’t depend on the Amex.” The affected tracker says by how much. A section whose figures don’t depend on the missing information keeps its own status.
- **Item status**, inside a tracker, uses Ink. Only the assessment of a whole picture carries colour, so colour stays meaningful when something changes.
- **Outcome**, leading a card, such as the [payday card](#payday-card)’s ✓ **January is funded**, assesses a whole month, so it uses fern like a section status. It is then the card’s only check: the rows under it drop theirs, so the one verdict stands alone.

### Tracker

A tracker is one row: a short name and the main figure, then a progress bar, then a supporting line. The whole row links to that category or goal.

- **The bar shows the main figure** as a share of the total: what’s left of a spending plan, or what’s saved towards a goal. A short marker shows where an even pace would be today, unless the figure is a ceiling (see below). The bar supports the figures and never replaces them, and its text alternative says the same thing in words.
- **The supporting line adds what the figure doesn’t,** usually the total and the period: “of £300 · 24 days left”. Don’t repeat the main figure in other words.
- **A commitment that is accounted for** shows an item status, such as ✓ Covered, in place of the figure and bar. Its supporting line says what covers it: “The bills pot holds £1,240 for 3 bills due this month”.
- **A commitment that is short** shows the shortfall as its item status, an alert icon with **£45 short**, with the bill and its timing in the supporting line: “£185 council tax due Friday · £140 in the pot”. A note says why it’s short and when that changes: “Payday tops it up on 24 December, after the bill”. A [card action](#card-action) underneath names the next step: **Find £45 for council tax**.
- **A forecast** goes in a note under the supporting line, in Ink because it interprets the figures. It says what it’s based on: “At £70 a week, about £30 over plan this month”. The figure still shows what’s left today.
- **A figure missing spending** says it is a ceiling, **Up to £202 left**. Its bar and supporting line stay as recorded, but the even-pace marker goes, because a ceiling can’t be compared with a pace: left in, it makes a likely shortfall look ahead. A note leads with the likely figure and what it means, then what the estimate is based on: “Likely about £70 left once the Amex is in, behind an even pace. Based on the last 3 months.” With no useful estimate, the note says only what is missing. The bar’s text alternative says the same: “Up to £202 of £300 left before the Amex since 7 December. Likely about £70 left, behind an even pace of about £126.” A tracker whose figure doesn’t depend on the missing source, such as a pot balance, is unchanged. The row still links to the category, whose own view starts with what is missing and since when.

The layout is the same at every width. On the phone, trackers in a section share one card, divided by Linen hairlines. On wider screens, each tracker is its own card: in two columns when each card can be at least 280px wide, otherwise in one. A section with one tracker spans the row. Figures don’t wrap; a long name wraps instead.

Put a tracker that needs attention first, the soonest due first. Otherwise keep the person’s usual order, so trackers move only when something changes: Groceries leads when all is well, and Bills moves ahead of it when it’s short.

### Card action

A card action is the next step for a tracker that needs attention, such as **Find £45 for council tax**. Its label starts with a verb and names the amount and the thing it’s for, so it makes sense read on its own or by a screen reader. Don’t use a label that only makes sense beside its tracker, such as “Cover the shortfall”. It leads to the choice, such as where the money comes from, and leaves the decision with the person.

It hangs from its tracker inside the same card, with its own link, so the tracker row still links to the category. There is no hairline above it: it sits 8px under the tracker’s last line, like the rows inside a tracker, and 12px above the card’s edge, so its 44px target is 8 + 24 + 12. It uses body type at 600 in Ink, and its chevron follows the text 4px after it, as a section heading’s does, so it doesn’t read as another tracker or a task.

### Task link

A task link is a whole row with an action-led title, a supporting line that gives the reason or benefit, and a chevron. Name the card or account, such as **Sort 2 Amex transactions**, and say when it’s personal: “Your card · keeps your plan accurate”. Rows are divided by Linen hairlines and are at least 44px tall. They sit on the page rather than in a card, so they span the content edges: the text starts on the left edge and the chevron’s stroke ends on the right. Use task links in **Things to do**. A task that brings in missing information, such as **Upload the Amex statement**, comes first while a picture is not up to date. Its supporting line gives anything the person needs to know to do it, then the benefit: “Needs a computer · updates groceries”. The section’s sentence has already said how much is missing. Only Home and the category’s own view say a source is out of date: Spending’s badge counts only transactions to sort, so the badge never mixes a count with a warning.

### Button

A button does something on the spot, such as **Confirm** or **Sent it**; a link goes somewhere. Buttons are at least 44px tall, with text at 600 and a 6px radius, and their label names the action. Filled and outline buttons use body type, except a small outline button in a row of a list; quiet buttons take the type of their line.

- **Filled** buttons are Ink with Paper text. Use one per step, for the action that moves it on, such as **Confirm**. Hedgerow stays in the navigation.
- **Outline** buttons are Paper with a Pebble border, for a helpful secondary action beside a filled one. In a row of a list where each row records something, such as a payday step’s **Sent it**, a small outline button in small type, still 44px tall, sits at the row’s right edge, so the tap that records stands apart from the row’s quiet actions and its target is well clear of theirs.
- **Quiet** buttons are text in Ink at 600, in the type of the line they sit in, for a way out such as **Not yet**, a small change such as **Change**, or a helper in a row of a list, such as a payday step’s **Copy £1,400**, where several rows each have their own. Put a way out on the same row as the action it declines, so its position shows it’s a choice. Every quiet button has one shape: its 44px target overhangs the text by 8px at each side and fills the rest of the 44px above and below the line, so the text sits where plain text would, on the content edge where it starts or ends a row, and its focus ring has room.

A button that copies, such as **Copy £1,400**, keeps its label, so its name never changes. It copies the figure alone, 1400, so it pastes into a bank’s amount field. The result shows beside it in Moss, ✓ “Copied”, and stays until the next copy, so after a trip to a banking app it still says which figure is on the clipboard; only the last copy shows. A polite status says it once: “£1,400 copied”. If the browser refuses, the result says “Couldn’t copy” and the status says what to do instead, “Couldn’t copy £1,400. Type 1,400 in your banking app.”, so nobody pastes an old figure thinking it’s this one.

Keep the visible label as the accessible name, so people using voice control can say what they see. A button that shows and hides content may be named by what it holds, such as “1 of 3 done”, when its chevron and `aria-expanded` say it opens. When a short label relies on its row, describe it with that row’s text instead: **Sent it** is described by “Send £1,400 to Joint”.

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
| **Line** | What the pay is measured against, with **Change** after it | “You live on £2,850” · **Change** | “£2,750 above the £2,850 you live on” · **Change** | None |
| **Body** | The one thing to do now | The [amount field](#amount-field), **Confirm**, **Not yet**, and what confirming will do | “1 of 3 done”, which shows the done steps, then your [payday steps](#payday-steps) still to make, each with **Copy** and **Sent it** | None |

A new state fills these parts rather than adding rows or sections. The one exception is the end: once the month is funded, an **outcome** row leads the card, a positive status such as ✓ **January is funded** with how it happened underneath, naming the money so “shares” has something to point at: “Your £1,400 and Ben’s share are both in Joint. Ben made the pot moves.”, divided from the pay rows by a hairline because it belongs to the household, not to one person. It is the card’s only Fern status, because it is the only assessment payday makes. Under it, the card is a receipt: each pay row says the same fact the same way, and nothing on it can reopen the month. Each pay row is a group named by its name, so a screen reader hears whose pay each figure is. **Change** always reopens what that row has closed: in the expected state that is the live-on amount, and once pay is confirmed it is the whole expected body, with the live-on line. Someone else’s row keeps only its head on your Home, before and after their pay arrives: their line, body and steps belong on their own Home. For someone with fixed pay, the expected body is the expected amount with **Confirm** and **It’s a different amount**, and there is no live-on line.

### Pay row

A pay row shows one person’s pay in the [payday card](#payday-card). Its head and line use the tracker’s layout: a name and a figure on the first line, then a supporting line. Its body starts 12px under the line and spans the row. When something on the row can be changed, a quiet **Change** in Ink follows the supporting line’s text on the same line, next to the figures it changes, never at the far edge of the card. It is the same control in every state until the month is funded; after that the row is a record, and changes belong in the Payday flow.

- **Your pay, expected:** **Due today**, with “You live on £2,850” underneath. Its **Change** opens the whole live-on setting, the amount and the pot that pay above it goes to and a top-up comes from, so the pot the effect line names is one the person chose and can see where to change. Both change rarely. Its body holds the amount field, **Confirm** and **Not yet**. Someone with fixed pay has no live-on line.
- **Your pay, confirmed:** an item status, ✓ **£5,600 in**, with what it means underneath: “£2,750 above the £2,850 you live on”. Its **Change** reopens the expected body and live-on line; a new amount changes only the savings or top-up step. Its body holds your steps.
- **Your pay, once the month is funded:** the amount in Ink, then the date in Moss, **£5,600** · Paid 15 December, so it says the same fact the same way as the other person’s row. No check, no line and no **Change**. Its body keeps only the moves, folded. Where the line is too narrow, the date drops under the amount.
- **Someone else’s pay:** their name and date in Moss, such as **Ben’s pay** · Due 24 December, and once it has landed, **Paid today**, still a date in Moss with no check. It isn’t a link and has no status or chevron, so it never reads as received or as something you can act on. It has no line and no body: why their date moved belongs in the payday flow, and their steps belong on their Home.

### Payday steps

Payday steps are the moves one person makes after their pay arrives. Moves of their own money don’t depend on each other, so each can be made now, in any order: someone working through their banking apps can make two transfers in one session. Only a step that needs someone else’s money waits. Each step has a 16px marker and either a word or its actions, so its state never relies on colour or weight:

- **To do:** an open Ink circle and text at 600, with a quiet **Copy** of the amount underneath in small type, and **Sent it**, a small outline button, at the row’s right edge across both lines. Every step still to make has them, so the amount for each transfer is in view and one tap from the clipboard, and the tap that records a move has its own form, well clear of Copy. **Sent it** is described by its step’s text.
- **Done:** a check in a circle, text in Moss, and “Done” after it, with a quiet **Undo** in small type at the row’s right edge, where **Sent it** was, described by its step’s text. Undo only removes the tick: the step goes back to do, the status says “Send £1,400 to Joint: back to do. No money was moved.”, and focus moves to its **Sent it**.
- **Waiting:** a dashed Pebble circle and what it waits for after its text, for a step that needs someone else first: **Joint pot moves** · “Waiting for Ben’s share”. Name the real trigger, the other person’s share arriving, not just their payday; their row below already shows the date. A waiting step stays in view. When someone else makes it, it becomes done with who made it as its word, **Joint pot moves** · “Made by Ben”, and has no **Undo**: it isn’t yours to untick. It folds with your done steps but isn’t counted in your progress.

Once the month is funded, the steps are a receipt: each is done with its word and nothing else, no **Copy**, **Sent it** or **Undo**, because unticking a move would quietly un-fund a month the card calls finished. Progress becomes a plain label, **Your 3 moves**, with no check, since the outcome above already says it.

**Sent it** ticks the step in place: it becomes done, the progress counts it, focus moves to its **Undo** and the status says “Send £1,400 to Joint: done”. A step ticked while done steps are folded stays in view, with its Undo, until the list is folded again, so a mistaken tick can be seen and undone straight away.

A step with no actions reads on one line, its word after its text, and wraps when the line is too narrow. Steps sit 12px apart in the body of your pay row, without hairlines, because they are one set of moves and part of your pay. Steps to make come before waiting ones, the one others wait for first, such as the send to Joint. There is no hint to start with it: the joint pot moves need every share, so nothing is late until the last one arrives.

- **Progress shows the done steps:** the list starts with its progress, such as “1 of 3 done”, as a quiet button in small type with a chevron. It counts only the person’s own moves. When they’re all done it reads **All 3 moves done**, led by a check in the marker column, so the moves are acknowledged while folded and the words line up with the steps under them; a waiting step stays in view beneath it. On Home, done steps fold behind it: they need nothing more from the bank, so folding them keeps the steps still to make on the phone’s first screen. It opens them in place at the top of the list, right under it, with its chevron turned up and `aria-expanded` set; its label stays the same, and focus stays on it. Being one control, progress and the way to the done steps take one line. Screen readers also hear it as the list’s description. The open state lasts for the session, so switching to a banking app and back doesn’t fold the list again.

### Navigation

**Current behaviour:** the app has three destinations, **Home, Spending and Plan**, with Settings under the person’s account. Spending shows a count of transactions to sort, such as “Spending, 3 to sort”. Phone uses a bottom bar and a header with the **north.** wordmark. Desktop uses a sidebar with the same destinations, which can collapse to icons. See [PlannerHeader](../../src/components/PlannerHeader.tsx).

**Proposal:** on the phone, the selected destination gains a Hedgerow raised shape behind its icon as well as a bolder label, so it doesn’t rely on weight alone. The desktop sidebar uses the same shape for its selected item.

## Product patterns

### Home: financial overview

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

Offer **dismiss** and **snooze**. Dismissing a review prompt should not hide a separate funding shortfall. If the renewal amount or date is uncertain, make that clear.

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
3. **Not yet received:** Return to the standard Home view with a quiet way to confirm when pay arrives. Don’t repeatedly interrupt. The payday card leaves Home for the rest of the day, and the way back is the first [task link](#task-link) in Things to do: **Confirm your pay** · “Due today · then your payday moves”, which opens the Payday flow. Confirming doesn’t make the moves; it lets you make them, so the line says what comes next rather than “starts”. It isn’t counted in Spending’s badge, which counts only transactions to sort. It sits with the admin because, until the pay arrives, confirming it is admin: nothing is late and no figure depends on it yet. Don’t make it louder that day with a badge, a header line or a coloured row: the person has just said “not yet”, and the next morning’s card is the reminder. **Not yet** says once where the prompt went: Home opens with focus on that task and a polite status, “Moved to Things to do”. If the pay still hasn’t been confirmed the next morning, the card leads Home again and asks once more.
4. **One person paid:** That person carries on with their own steps, in any order. Steps that need someone else’s money wait for it and say so.
5. **Your moves done:** the card keeps your pay, **All 3 moves done** with your done steps folded behind it, the waiting step and the other person’s date. It stays first on Home for the rest of that day. From the next day it follows the personal picture until the waiting step can be made, because there is nothing for you to do until then; while a picture is [not up to date](#explain-attention-and-uncertainty), it also follows Things to do below 1180px.
6. **Complete:** once the waiting step is made, the card leads with ✓ **January is funded** and how it happened, and becomes a receipt: **Your pay** · **£5,600** · Paid 15 December over **Your 3 moves**, folded, then **Ben’s pay** · Paid today. It stays first on Home for the rest of that day, so whoever didn’t make the last move sees it’s finished, and leaves Home the next morning. The Payday flow keeps the record.

On the days it leads, payday is the first section on Home, introduced by a [section heading](#section-heading) that names the month it funds, **Payday for January**, and links to the Payday flow. Say “for”: pay that arrives in December funds January, so “January payday” would read as a payday that happens in January. It is the name Plan already gives the same flow. It leads by position, not colour: it has no section status, because it is a journey rather than an assessment, and its progress lives in the card. The household and personal pictures follow unchanged. On the phone, the Household plan and Personal plan headings both stay on the first screen in both states.

**Proposals needing validation.** The rules below describe intended behaviour. Today the app counts pay as landed once its date passes, keeps a “live on” setting without using it, and doesn’t hold joint pot moves back until both shares are in.

- **Pay funds the following month.** Pay on 15 December or the 28th is January money, as the app already works it out.
- **Confirm pay separately.** Each person confirms their own pay, and confirming unlocks only their own steps. One person’s pay arriving says nothing about anyone else’s. Show someone else’s pay as a date, never as a status.
- **Fixed pay** is confirmed in one tap: the prompt shows the expected amount, with **It’s a different amount** as the way out.
- **Varying pay** asks what arrived, pre-filled with last month’s figure.
- **The amount someone lives on sets the split.** A person whose pay varies can set a monthly amount to live on. Their share of joint items and their steps use that amount, not what arrived. Pay above it becomes a step of its own into a savings pot, such as Contractor savings. Pay below it becomes a top-up step from a source they choose, with that pot as the default. The pot is part of the live-on setting, set with the amount, so North never assumes where money goes. A different amount changes only that step, never the split.
- **Joint pot moves wait for every share.** Each person sends their share to the joint account on their own payday and ticks it. The joint pot moves unlock once every share is ticked, not when pay is confirmed, and either owner makes them once. The journey accounts for steps already completed so that money isn’t moved twice.
- **Ring-fence next month’s money.** Money that arrives early for next month is left out of this month’s picture. A shortfall this month may offer it only as a named choice that says what it does to next month, such as “Use £45 of Ada’s January share. January’s bills will be £45 short until it’s topped up.”
- **The Payday flow is the full list.** The section heading on Home links to it. It shows every step with nothing folded: where the money comes from and goes, such as “From Monzo to Joint”, with **Copy** and **Sent it**. A waiting step says what it asks of the person, such as “Nothing to do until Ben sends his share”. Home shows the steps still to make; the flow is where to check an account or a reason.
- **Not yet** moves the prompt into Things to do as **Confirm your pay**, and Home returns to its usual order. It doesn’t ask again that day.

If delayed funding puts a commitment at risk, surface that financial consequence separately—even when the payday prompt itself is quiet.

Test the hierarchy and examples against real household and personal workflows on phone and desktop. The exact tracker presentation, payday timing, calculations and transfer flow still need design and validation.

## Applied examples

Applied examples test the hierarchy and visual foundations against realistic situations before they become component guidance. They are responsive HTML pages in [examples](examples/README.md), with synthetic data, checked at 375 × 812 and 1440 × 900.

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

### Layout being tested

- **Phone:** the page header, then the household picture, the personal picture and, after a full-width divider, Things to do. The quiet state fits on one screen without scrolling. Needs attention scrolls: its explanation, notes and card action push the second task below the bottom bar. On payday, the payday card comes first, and the Household plan and Personal plan headings stay above the bottom bar in both payday states; on one person paid, with two steps still to make, the personal heading clears it by 12px, so the card has no room to grow. On payday expected, an amount warning, the longest message, adds one line and the personal heading still clears the bar by 46px. After **Not yet**, Home fits on one screen at 375 × 812 with **Confirm your pay** first in Things to do; on a shorter phone, such as 320 × 568, Things to do scrolls below the bar, as it does for Needs attention.
- **From 768px:** the same content in the same order, with the sidebar. The household and personal pictures are stacked bands that share one card grid, so their headings and trackers align. Things to do follows them. The payday card spans that grid above them, and its amount label, field and buttons share one line.
- **From 1180px:** Things to do moves to a separate side panel: 48px from the cards, then a Lichen divider and 32px inside it. Its heading is centred on the first section heading’s line.
