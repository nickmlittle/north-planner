# North Planner

A household budget planner: React + TypeScript + Vite, Vitest, optional Supabase. See [README.md](README.md) for what it does and how to run it.

## Where things are

- `src/domain/`: pure money logic. Screens read its models (`householdState`, `sectionsModel`) and never recompute figures.
- `src/pages/`, `src/components/`: screens and shared UI. `src/state/`: navigation, shortcuts, list keys.
- `docs/`: the spec and the four rules docs. They describe the app **as it is now**. Update the relevant one in the same PR as a behaviour change, and write it as current state: no PR numbers, audit or decision codes, dates or "was / used to / retired" notes. Git history holds the history.
- `docs/fixtures/`: test fixtures (the baseline household, synthetic Amex exports). Never commit a real export or real figures: the repo is public.

## Rules

- `npm run check` (lint, tests, build) must pass before a PR. Locally, `npx eslint src scripts` is the meaningful lint if untracked files under `docs/` break `eslint .`.
- `src/copy.vocabulary.test.ts` fails on retired UI words; the glossary in the spec lists the words to use.
- Design tokens live in `:root` in `src/styles.css`; `styles.tokens.test.ts` keeps raw values out of other rules.
- **Stage named paths only.** Never `git add .` or `git add docs`: `docs/` holds untracked local working files. Check `git status --short` before committing, and `git diff --stat` after any scripted doc edit.
- **Merge only on a real pass.** Merge (squash) only when every row of `gh pr checks <n>` says `pass`. Always pass the PR number, and wait until a check row is listed before `--watch`: right after `gh pr create` it can report "no checks" and exit. Then confirm main's CI run passes.

## Checking changes in the browser

- `.claude/launch.json` has two dev servers. Use **local storage, no sign-in** (port 5174, `--mode localonly`) for checks.
- Seed the baseline household by opening `http://localhost:5174/scripts/baseline-seed.html` (writes `north.budget.v3`, opens Plan).
- Stage a day with `?today=2026-12-04` (localonly only; it persists, `?today=` clears it).
- Check desktop (1440×900) and phone (375×812). The desktop shell scrolls inside its content region, so scroll with the wheel, not `scrollIntoView` (which also scrolls `overflow:hidden` boxes and hides clipping).
- jsdom has no `matchMedia`, so tests render the phone layout.
