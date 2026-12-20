# Home with a focal point

Status: approved 20 December 2026, with the dark card. Proof of concept: [focal.html](../../design/examples/home/focal.html) (`?state=attention|quiet|stale|payday`).

## Intent

Opening North feels flat: Home is a list of pots, and tapping things makes boxes appear. Home should say how things stand, offer the next thing to do, and respond visibly when something is done. It should stay calm, warm and clear.

**Success:** on opening, the answer and the next action are on the first phone screen, and finishing a task visibly changes the page.

**Not this:** a game-like look, one "money left" total that can hide a short pot, or motion that slows a routine task down.

## Approaches

| | Approach | Trade-off |
| --- | --- | --- |
| A | Add motion to today's Home | Cheapest; Home is still a list |
| **B (chosen)** | A focal point (headline and next task) above compact pots, plus motion | Changes what Home says first and replaces the Household and Personal plan sections |
| C | Make each pot a visual object | Most character; risks feeling like a toy |

## Scope

In: Home's layout and states, shared motion, and sheets that open from the thing tapped.

Out: choosing or pinning pots, other screens, new money calculations, pay confirmation on Home, and forecasts of spending not yet recorded.

**Where this is heading** (next change, not this one): people pin the pots they care about, such as spending and groceries. Home shows those plus any pot needing attention, with the rest behind **All pots**. The layout here must take that without being redrawn.

## Layout

Existing page header (month, date, what's recorded), then headline with one supporting line, the next-up card, the other tasks, and the pots. Below the side-panel breakpoint (1,180px) this is one column in that order. From 1,180px the next-up card and tasks sit left and pots right.

## Headline

A pure function in the domain layer, from the existing `householdState`, tested on its own. The first line that applies wins:

| Condition | Headline |
| --- | --- |
| Your pay has landed and you have moves left | "3 moves to go." |
| A bills pot is short | "Bills is short." (the pot and the card carry the amount) |
| The plan doesn't fit | "December is £1,141.87 more than your pay." |
| Spending isn't up to date | "December isn't up to date." |
| A pot is over, or being spent faster than planned | "Groceries is over plan." / "Groceries is running ahead." |
| A balance is unchecked | "Emergency needs its balance checked." |
| Nothing above | "You're on track, Ada." |

The supporting line names the next issue that applies, or says what's covered. It never says "on track" while any row above applies. It considers household pots and yours; on a shared device, everyone's, with no name in the headline.

## Next-up card

One task, on the dark green surface, with no label above its title and no shadow. In order: your payday moves once pay has landed; the upload when one is due; **Find £X** for a short bills pot; then the first task in the existing ranking. Another person's task never leads.

The other tasks are tappable rows underneath, keeping today's phone "Show more" and the renewal's **Same price**.

With nothing to do, the card turns light and says what's next, such as payday and how far off it is.

**Payday.** The card lists all your remaining moves, each with **Copy** and **Sent it** (Home shows only the next one today), with a progress mark per move. Ben's pay and the joint pot moves are rows underneath. When your last move funds the month, the card draws a check and says the month is funded, for the rest of that day. If your moves are done but the month isn't funded, the card says yours are done and what it's waiting for.

## Pots

One list without the two plan headings and their statuses. Pots needing attention come first, then household, then yours. All tracked pots show, as today. A pot is named with its owner where two would otherwise read the same. Each card keeps today's figures and meanings: **Up to £X left** with no pace marker when out of date, **Not checked**, **Covered**, **£X short**. Pots with no owner keep their **Set owner** action.

## After the first critique (20 December 2026)

Payday moves are compact: the amount copies, the destination sits under it, made moves fold, and the headline is "Payday, Ada." with the count on the card. "Make <Month> fit" is a link under the headline, not a card or a row. Home uses shorter task and pot wording, and three other tasks show before **Show N more** at every width.

## Home's states

Check a Home change against each of these, on phone and desktop. Where this differs from the text above, this is current.

| State | Headline | Card |
|---|---|---|
| Plan costs more than pay | November is £X more than your pay. | Make November fit (unless a bills pot is short, when it stays a link) |
| Quiet | You’re on track, Ada. | None; one line for what's next |
| Bills pot short | The Bills pot is short. | Find £X for Bills |
| Spending out of date | November isn’t up to date. | Upload |
| Pot over plan or running ahead | Groceries is over plan. | First task, else See Groceries |
| Balance unchecked | Emergency needs its balance checked. | First task, else Check the Emergency balance |
| Before pay lands | As the month stands | First task; your moves are a row |
| Payday | Payday, Ada. | Your moves; other tasks fold into one line |
| Your moves done | Your moves are done, Ada. | Last move with Undo; the line says who it waits for |
| Funded | December is funded. | Check seal, All moves ticked |
| Payday on a shared device | Payday. | The first person's moves |
| First run | Nothing planned for November. | Start your plan |

Each card adds a fact the headline doesn't: what's due, or what was spent. A task finished in a sheet closes it, so Home is seen to change.

## Visual rules

Changed on purpose: the dark green surface is for navigation **and Home's one next-up card**; a headline size (30/36px) above the 20px heading; Home leads with one headline instead of separate household and personal assessments; from 1,180px Home is two columns with no side panel.

Unchanged: figures stay Ink, with an icon and word for a shortfall; cards 8px and sheets 12px; 4px bars with the pace mark; no shadows on cards; the person chooses where money comes from.

## Motion

- One easing curve and a short set of durations (about 160, 300, 420 and 800ms), as CSS tokens.
- **First open** of a session: header block, card and pots rise in; bars fill. Returning to Home doesn't replay it.
- **A value changes:** the bar moves and the figure counts to it.
- **A task is done:** the card leaves, the next one arrives, the headline cross-fades. Existing Undo stays.
- **Sheets:** grow from what was tapped and fold back into it. With no visible origin they open as today. A pot opens as a sheet at every width, replacing the desktop side panel on Home. Its link, Back, focus and keyboard behaviour don't change.
- **Reduced motion:** all of it is off. Nothing waits for an animation before saving.
- CSS and the Web Animations API, with no new library.

## Constraints

Saved budgets, tick keys and deep links are unchanged. Colours, type and controls come from the existing tokens and shared components. Check at 375×812 and 1440×900 with synthetic data.

## Also changes

`design-system.md` (Home, Section heading, Pot panel, Payday card) and `DESIGN.md` gain these rules and a motion section. The older Home examples are replaced by the finished version of the proof of concept.

## In the proof of concept but not in this change

- **"How much arrived?"** Home has no pay confirmation. Payday starts at your moves.
- **The striped "likely about £70" bar.** North has no estimate of spending not yet uploaded.
- **"Could go £30 over".** North has no month-end forecast.

## Left to the builder

Exact spacing and timings, component boundaries, and how to split the work into pull requests.
