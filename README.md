# North Planner

North helps a household plan its monthly budget, work out who sends money where on payday, and track Amex spending against bank pots. People move money in their banking apps and record it in North.

## Using North

Setup collects the household name, adults and optional pay. **Home** shows what needs doing and how pots are doing; a pot opens over it with the sum behind its figure, what is still to come and what has gone, and a short bills pot offers to find the money. **Plan** holds income, budget items and the Payday steps. **Spending** lists a month’s card transactions with the pot each is in, and takes an Amex Excel upload or a manual entry. Sort shows what placing each row would do to its pot and to the move into the Amex pot, keeps questions under Waiting and what's done under Placed, then leads to Moves, where each transfer into the Amex pot is recorded. **Check pots** reconciles balances and **Pay** records bill payment. **Settings** holds household members, accounts, pots, cards, sorting rules and device identity.

Home groups tracked pots and bills and savings pots under the household and personal plans, with a separate named personal plan for each adult on a shared device. The header says how far spending is recorded. A plan that costs more than the household’s pay, or a pot that’s short or ahead of pace, marks its picture as needing attention. A stale card upload marks pictures as not up to date and shows what’s left as a ceiling. Payday shows the current transfer tasks and lets a person copy or tick their own next step. Dates are scheduled pay dates, and the existing Payday flow holds the full transfer list.

Spending shows one month at a time. Its total leaves out payments to the card and anything still expected back. Choosing a tracked pot shows only its transactions, and counts only its share of a split. A search or filter covers every month and puts matches from other months under their own heading. A purchase opens in place to move it to another pot. A refund, a split or a waiting transaction opens its full panel. Earlier months show how each pot ended. Old links to a transaction open Spending on its month with that row marked.

Plan leads with what each adult has to spare or is over by, with **Change** for their income, payday and landing account. Items are listed by category or destination, can be searched and filtered, and open in an editor beside the list. The month in the heading opens a year of months. Payday lists your moves, how many the other adult has made, and the joint pot moves, and copies the next amount as each is ticked.

## How the figures work

- **Plan.** Each saved month holds a complete item list, including an intentionally empty one. It applies until the next saved month. Income changes have separate effective dates for each source. An edit with an end month restores the prior plan after that month. Shared accounts and pots apply across months. [Monthly budgets](src/domain/monthlyBudget.ts)
- **Funding.** Calculate shares per item in integer pence. Income ratios use employment pay. Other income adds to available money. Weighted splits distribute spare pennies by largest remainder, with ties in adult order. Annual costs contribute one twelfth each month, rounded to a penny. [Allocations](src/domain/budgetTransfers.ts)
- **Payday.** Account funding includes the money for its pots. A pot move allocates that money inside the account. Funding already in the pay account needs no send. Mutual sends between two sole-owned pay accounts net to one transfer. Joint pot moves appear once. Incomplete accounts withhold their steps. Ticks record amounts actually confirmed, so a changed plan can show the difference. [Routing](src/domain/personTransfers.ts) · [Instructions](src/domain/transferInstructions.ts)
- **Bills and pots.** A direct debit or untracked-card bill counts as spent on its date. It can be marked paid from the pot’s panel on Home, with the real amount, date and source, and whether the source’s entered balance already allows for it. [Bill payments](src/domain/billPayments.ts) A tracked-card bill counts through its sorted charge. A tracked pot carries the month's leftover or overspend forward automatically. A bills pot's spare balance allows for waiting moves and bills due before the next pay lands. [Bills](src/domain/recurringBills.ts) · [Pot figures](src/domain/potSum.ts)
- **Main balance.** A pot flagged `main` in Settings is its account's own balance, the money its cards spend from, not a pot inside it. At most one per account. Its check, balance and flows are the account's main balance, so there is one balance. It has no pot move at payday: its money arrives with the account's funding step, and settle-up and Amex moves treat it as the account itself. Spend sorted to the account itself counts as spending on its main pot: sorts, rules and plan items that name such an account are rewritten to name the pot whenever a document is read or saved, and the picker no longer offers "The account itself" for it. The pot keeps its id, so ticks, sorts and deep links still work; rename it in Settings (for example "Spending"). [Folding](src/domain/mainBalance.ts) · [Balances](src/domain/potBalances.ts)
- **Deleting a pot.** A pot’s edit form in Settings has Delete, apart from Cancel and Save. A pot can be deleted only when nothing refers to it: no plan item or income surplus goes to it, no sorted card transaction, sort rule, set-aside card, buffer, Amex pot move, front or cover names it, no saved scenario cuts or funds it, and no saved tick is for a move into it (`<person>:move:<potId>`), or for its cover or settle steps. Otherwise Delete shows what is still using it and nothing changes. For a main-balance pot, a plan item or sort naming the account itself counts. Deleting removes the pot’s own tracking and month leftovers, which clears a main-balance flag, and leaves every other pot, account and check record as it was. [Removal](src/domain/potRemoval.ts)
- **Amex.** Repeat uploads deduplicate rows. Sorting assigns spending to destinations. Moves account for amounts already transferred. A late refund credits the pot in the month it arrives. Pay can use money already in the Amex pot for other unpaid bills to cover waiting amounts. A shortfall needs an explicit top-up. A matching uploaded payment can mark a bill paid. [Import](src/domain/amexImport.ts) · [Refunds](src/domain/cardRefunds.ts) · [Moves](src/domain/moves.ts) · [Pay](src/domain/sectionsModel.ts)

## Development

Use a supported Node version from [package.json](package.json). Run `npm ci`, then `npm run dev`. Run `npm run check` for lint, Vitest and the production build.

Database verification uses the supported Node version and the pinned Supabase CLI installed by `npm ci`. The database and race suites require Docker running locally and ports 55430–55432 available.

- `npm run test:db` to apply the migrations and run transactional pgTAP tests with synthetic users.
- `npm run test:db:races` to check concurrent membership operations, shared saves, receipt replay and snapshot consistency using two independent database sessions.
- `npm run test:db:runner` to check the local connection safeguards without Docker.

The first two commands start and reset the dedicated local `north-household-test` stack. If another local Supabase project exists, review it before appending `-- --allow-local-reset` to either command to permit the dedicated stack reset.

[App.tsx](src/App.tsx) handles setup, storage selection and [query-string navigation](src/state/navigation.ts). Pages read models from [src/domain](src/domain) and use [shared UI controls](src/components/ui), [PageFrame](src/components/PageFrame.tsx) and [CSS tokens](src/styles.css). Page and domain tests sit alongside the implementation. The app uses self-hosted Onest and the agreed colour foundation; existing screen layouts remain in place during the transition.

Local budgets save under `north.budget.v3`. The production client still uses one user-owned cloud budget per signed-in account in `public.budgets`, with revision checks, pending local drafts and conflict resolution. Cloud client configuration uses both variables in [.env.example](.env.example).

The household migrations add separate storage for candidate household budgets, membership roles and access controls. An explicit service-role backfill copies a chosen legacy row and records its revision and JSON for drift checks. The legacy store remains authoritative after backfill.

Shared budget reads and saves through the authenticated RPCs require a private per-household activation marker. The migrations and backfill leave the gate empty. The database suites enable synthetic households on the dedicated local stack. Active owners and members of an enabled household can read the current budget and its one retained previous version, or save against a matching revision. An exact retry in the same membership incarnation returns the recorded revision. The running client uses its per-user budget. [Supabase migrations](supabase/migrations) · [Backend rehearsal](docs/superpowers/reports/2026-12-18-shared-persistence-backend.md)

On iPhone, North opens in standalone mode when added to the Home Screen as a web app. On a phone held upright, the date and account header stays pinned on a solid page-coloured background, which also keeps iOS from blurring the top of the installed app; on Plan the date gives way to the month as the page scrolls.

For browser checks, use an isolated origin with synthetic data:

```sh
VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run dev -- --port 5174 --strictPort --mode localonly
```

On that origin, `/scripts/baseline-seed.html` replaces the local budget with the test household. Set a date with `?today=2026-12-04` and clear it with `?today=`. [CI](.github/workflows/ci.yml) runs lint, build and sharded tests. [GitHub Pages](.github/workflows/deploy-pages.yml) publishes the build on pushes to main or manual dispatch.
