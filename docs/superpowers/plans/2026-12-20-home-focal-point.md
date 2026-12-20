# Home with a focal point: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Build inline; no sub-agents.

**Spec:** [design](../specs/2026-12-20-home-focal-point-design.md) · **Look:** [focal.html](../../design/examples/home/focal.html), dark card.

**Architecture:** a pure `homeFocus` in the domain reads the existing `HouseholdState` and picks the headline, the lead card and the remaining tasks. Home renders those three plus one pot list. Motion is CSS and the Web Animations API, off without `Element.animate` or with reduced motion.

## Global constraints

- No new money calculations, no new library, no change to saved data, tick keys or links.
- Figures stay Ink; no card shadows; dark surface only on navigation and the next-up card.

## Review focus

1. A shared device (`both`): no name in the headline, nobody's moves listed as "yours".
2. A tick whose amount has since changed: the move shows the difference.
3. Two pots with the same name are told apart.
4. No pots, no plan, first run: no claim of "on track".
5. Reduced motion, and a sheet opened from a control that has since gone.

## Tasks

- [ ] **1. `domain/homeFocus.ts` + test.** `homeFocus(state, document, person, today, naming): { headline, support, lead, rest }`, with `lead` one of `moves | task | short | fit | funded | quiet`. Test the headline order in the spec, review focus 1, 2 and 4.
- [ ] **2. Home layout.** `HomeNext.tsx` (dark card, `MoveStep` list, other tasks) and `HomePots.tsx` (one list, attention first) replace `HomePayday`, `HomeSpending` and `HomeStatus`. Home's pot opens as a sheet. Rewrite `Home.test.tsx` expectations that describe the old sections; keep every behaviour test (tick and Undo, renewal, go-through, pot opening).
- [ ] **3. Motion.** `components/ui/motion.ts`: first-open rise, bar growth, figure count, card arrival, sheet from its opener.
- [ ] **4. Verify.** `npm run check`; 375×812 and 1440×900 on synthetic data; serve for review.

`design-system.md`, `DESIGN.md` and the old Home examples are updated after the review, so they describe what was accepted.
