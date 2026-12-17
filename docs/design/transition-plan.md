# Design transition plan (temporary)

Moves North from the wireframes in `docs/design/examples/` to a design system and a working app. Delete this file when step 7 is done.

**Any agent or tool: read this first, do the first unticked step, then update Status and Log before you stop.** Step names are tool-neutral. Impeccable commands appear in brackets for tools that have them; others work from the written outcome.

## Sources of truth

| What | Where |
| --- | --- |
| Rationale, principles, voice, components, patterns | `docs/design/design-system.md` |
| Drawn states (Home 10, Sort 4) | `docs/design/examples/` and its README |
| Wireframe tokens | `docs/design/examples/tokens.css` (moves to the app in step 4) |
| Product truth | `PRODUCT.md` (step 1) |
| Design system as shipped | `DESIGN.md` (step 3) |
| App behaviour and working rules | `README.md`, `AGENTS.md`, tests beside the code |

Critique snapshots in `.impeccable/critique/` are local only and not committed. The Home critique (62 findings, 16 Dec 2026) is the extract checklist. Its reusable rules are recorded in [Components](design-system.md#components) and [Wireframe scales](design-system.md#wireframe-scales).

## Steps

- [x] **1. Product context.** Write `PRODUCT.md` from the design doc's Purpose, Principles and Voice. Product truth only, no visual decisions. [`/impeccable init`]
- [x] **2. Componentise.** Extract the repeated patterns from the examples (`.card`, shared tracker and pay row, `.supporting` / `.note`) into shared CSS, promote `tokens.css` to real tokens, and update `design-system.md`'s component rules to match. Use the Home critique as the checklist. [`/impeccable extract`]
- [x] **3. Record the system.** Generate `DESIGN.md` from the finished examples, not from intentions. [`/impeccable document`]
- [ ] **4. Foundation PR in the app.** Swap the token layer in `src/styles.css`, keeping old variable names as aliases. Add shared component styles and fonts. No layout changes. `npm run check`, token and contrast tests stay green.
- [ ] **5. Build Home, then Sort.** One PR per screen: brief from the example, build to it, critique, polish, audit at 375×812 and 1440×900. Domain code untouched; saved budgets, tick keys and deep links preserved. [`shape`, `critique`, `polish`, `audit`]
- [ ] **6. Remaining screens.** For each of Spending, Moves, Pay, Pots, Settings and Setup: draw one example, build it, review it. Order by how often they are opened. [`adapt`, `harden` for edge cases]
- [ ] **7. Final pass.** Audit and polish the whole app, remove the old CSS aliases and per-page leftovers, then delete this file and its pointer in `AGENTS.md`.

## Decisions

- 15 Dec 2026: page colour is Limewash `#F0EFEA` against hedgerow-green navigation (`design-system.md`, Colour).
- 16 Dec 2026: draw all states and one non-Home screen before componentising, to avoid abstracting from one workflow.
- 17 Dec 2026: Sort is the non-Home screen; desktop is where Upload → Sort → Moves happens until statement export is automated, but phone Sort is never cut down.
- 17 Dec 2026: this plan lives in the repo as a temporary file; critiques are not committed.

## Status and log

Current step: **4**. Newest entry first; one line each, with date, who or what tool, and the next action.

- 17 Dec 2026, Codex: corrected the remaining Amex row count in the Sort example and DESIGN.md. Next: step 4, foundation PR in the app.
- 17 Dec 2026, Codex: clarified tracker figures, Home actions, button emphasis, amount validation and move receipts in DESIGN.md. Next: step 4, foundation PR in the app.
- 17 Dec 2026, Codex: reviewed DESIGN.md against the examples. Next: clarify the reusable state and interaction rules before the foundation PR.
- 17 Dec 2026, Codex: recorded the system used by the finished Home and Sort examples in DESIGN.md, distinguishing proposals from current product behaviour. Next: step 4, foundation PR in the app.
- 17 Dec 2026, Codex: rechecked step 2 against the Home critique, shared the shell and controls across Home and Sort, and verified 34 matching phone and desktop renders. Next: step 3, record the system from the finished examples.
- 17 Dec 2026, Codex: extracted the existing wireframe components and tokens without changing their appearance. Next: step 3, record the system from the finished examples.
- 17 Dec 2026, Codex: clarified product boundaries and the longer-term planning and integration direction in PRODUCT.md. Next: step 2, componentise the examples.
- 17 Dec 2026, Codex: captured product context with both individuals and households as primary users. Next: step 2, componentise the examples.
- 17 Dec 2026, Claude: wrote this plan. Next: step 1.
