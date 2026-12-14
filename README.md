# North Planner

North helps a household answer three questions. What can we plan for each month? Who needs to send money where on payday? After card spending, how much is left in each pot? People make the transfers in their banking app and record them in North.

## Using North

Setup collects the household name and adults. Monthly pay and the account it lands in can be entered during setup or later. Finishing setup opens Home.

| Destination | What people do there |
| --- | --- |
| Home | See the household's next task, who can act, outstanding questions and how tracked pots are doing. Tasks come from the budget and today's date. |
| Plan | Select a month, compare planned costs with available income, edit income and items, and inspect the months and figures an edit affects. Open Payday to follow each person's sends and the joint pot moves. |
| Spending | Upload an Amex Excel export or enter a transaction. Sort purchases and refunds, ask the other adult about a row, then record the moves into the Amex pot. Selecting a spending pot filters the transactions. |
| Settings | Manage the household, accounts, pots, cards, sorting rules, sign-in and the person using this device. |

Sort, Moves, Your questions, Check pots, Pay and Payday open as task pages with a return path. Check pots compares North's figures with observed balances. Pay shows what the Amex bill needs and records payment. Month end is automatic. For edit scope, routing, refunds or reconciliation, read the relevant section of the [financial rules](docs/financial-rules.md).

## Code map

- [App.tsx](src/App.tsx) selects local or signed-in storage, gates setup and mounts the active page. [Navigation](src/state/navigation.ts) parses query parameters, browser history and older links. An explicit month in a link takes precedence over Home's default for that destination.
- [BudgetDocument](src/domain/budgetDocument.ts) validates the versioned household document. [Local storage](src/state/useBudgetDocument.ts) saves it under `north.budget.v3` and handles v2 migration and recovery. [Cloud storage](src/state/useCloudBudget.ts) saves one document per signed-in user to Supabase with revision checks, a user-specific pending draft and a choice of versions on conflict. Stored scenarios, close records, pot settings and payment history can outlive the screens that created them. The adult selected on a device is distinct from the signed-in account.
- [Domain modules](src/domain) calculate money and project it into views. Start with [householdState](src/domain/householdState.ts) for Home and [sectionsModel](src/domain/sectionsModel.ts) for shared page figures. Follow their domain dependencies for the underlying calculation. [Pages](src/pages) present the models and apply edits to the document.
- [AppLayout](src/components/AppLayout.tsx) provides navigation. [PageFrame](src/components/PageFrame.tsx) supports reading and workspace layouts. Reuse the [shared controls](src/components/ui) for headers, rows, sheets and feedback. Workspace editors can occupy the desktop side panel and open as sheets on phones. [Breakpoints](src/breakpoints.ts) define presentation queries. The development-only `?view=ui-gallery` shows the components.
- Use the semantic tokens in [styles.css](src/styles.css) for the pine navigation, cream canvas, typography, spacing and focus states. Keep the answer, amount, person and next action clear on both layouts. Use text alongside colour to explain status. Plan calls income **Available**, item costs **Planned** and a person's contribution to an account **Funding**. Payday uses **Send** between accounts and **Move** into a pot. A pot shows **Left** or **Spare**. The [vocabulary test](src/copy.vocabulary.test.ts), token tests and contrast tests guard these conventions.

## Development and deployment

Use a Node version supported by [package.json](package.json), for example Node 24.15 or later in the 24.x series. Install with `npm ci`, run Vite with `npm run dev`, and run `npm run check` for ESLint, Vitest and the production build. The build includes TypeScript and checks that the local review clock is absent. Behaviour tests sit beside their modules. The [baseline figures test](src/domain/baselineFigures.test.ts) pins financial projections against the synthetic household.

With both Supabase variables in [.env.example](.env.example) configured, apply the [SQL migrations](supabase/migrations) in order and sign in. Without the pair, North uses browser storage. For a synthetic browser check, start an isolated server:

```sh
VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run dev -- --port 5174 --strictPort --mode localonly
```

On that test origin, opening `/scripts/baseline-seed.html` **replaces the local budget** with the fixture and opens Plan. In localonly mode, `?today=2026-12-04` sets a persistent review date and `?today=` clears it.

[CI](.github/workflows/ci.yml) runs lint, build and eight balanced test shards behind the CI check. Pull requests confined to Markdown or non-fixture documentation skip those jobs' validation steps. [Pages deployment](.github/workflows/deploy-pages.yml) builds on pushes to main or manual dispatch, reads the Supabase repository variables and publishes `dist/`. Vite emits the asset manifest used by the service worker.

Project working instructions are in [AGENTS.md](AGENTS.md).
