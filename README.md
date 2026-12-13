# North Planner

North is a household budget planner. Set up a household, add recurring income, then plan budget items by category, funding rule and destination account or pot. North works out each person's payday transfers and pot moves, tracks Amex card spending against the plan's pots, and walks the household through each month: sorting, payday, checking pots and paying the card. A month ends by itself, and each pot keeps what's left.

## Documentation

- [Product and design specification](docs/product-design-spec.md): purpose, visual identity, every screen and flow, language and glossary.
- [Recurring and monthly budget rules](docs/recurring-monthly-budget-rules.md): how the plan and income change from month to month.
- [Transfer calculation rules](docs/transfer-calculation-rules.md): how payday transfers and pot moves are worked out and ticked off.
- [Card tracker rules](docs/card-tracker-rules.md): bringing in, sorting and paying the Amex, and the pots' figures (Spending).
- [Recurring bills rules](docs/recurring-bills-rules.md): plan items that come out on a set date.

## Run locally

Requires Node 22.22.2 or later. Run `npm install`, then `npm run dev`. Run `npm run check` for lint, tests and a production build.

Without Supabase environment variables, budgets save in this browser under `north.budget.v3`. With `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (see `.env.example`), the app uses sign-in and the `public.budgets` table; apply the SQL migrations in `supabase/migrations` first. Cloud saves use revision checks to detect edits from another device, with a browser pending copy when a save fails.
