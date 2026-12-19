# Shared persistence backend verification

18 December 2026 · Local verification

The running client still reads and writes per-user budgets in `public.budgets`. The shared budget RPCs require an active membership and a private per-household activation marker. Both migrations and service-role backfill leave the gate empty. The rehearsal enabled one synthetic household on the dedicated local stack. The final local fixture count for activation was zero.

## Backend behavior

- `read_household_budget_snapshot` returns the current document and revision with the matching previous document and revision in one read. The previous version is null until the first shared save, and each successful save replaces the one retained previous version. A restore submits the previous document as an ordinary replacement against the current revision. The current document and replacement must pass the save checks. The snapshot covers the financial document. Separate surprise controls are outside its scope.
- `save_household_budget` resolves the caller’s active membership from `auth.uid()` under the household lock used by membership operations. Owners and members can save. The transaction writes the replacement, its incremented revision, the displaced snapshot and a receipt together. A stale base returns a conflict with the current revision.
- Receipts are scoped to household ID, membership ID and request ID. Each stores the expected revision, a SHA-256 hash of the submitted JSONB document and the committed revision. An exact retry from the still-active incarnation returns its original committed revision, even after a later save. A changed reuse of that request ID is rejected in the same scope. Receipts remain stored after later saves and revocation, with no expiry or pruning job in this backend. Revocation closes the RPCs for the revoked account’s session, and a rejoined account has a new receipt scope.
- The save checks enforce the v3 document shape and adult and transaction ID invariants covered by the tests, including exact IDs for active linked adults in a replacement. Full validation against the application document contract remains a production prerequisite. [Migrations](../../../supabase/migrations) · [Database tests](../../../supabase/tests)

## Clean migration and populated upgrade

The rehearsal used the dedicated `north-household-test` stack at `127.0.0.1:55432` with Node 26.4.0, npm 11.17.0, Docker Engine 29.10.2, Supabase CLI 3.7.0, PostgreSQL 17.12 and `pg` 8.23.1. The runner verified the project and loopback connection, then used `supabase db reset --local --no-seed` to recreate the local database and apply all seven migrations. It then ran `supabase test db` against the five pgTAP suites.

For the populated rehearsal, the pinned CLI ran these commands in order, with committed fixtures inserted between them.

```sh
./node_modules/.bin/supabase db reset --local --version 202612180003 --no-seed
./node_modules/.bin/supabase migration up --local
```

Three synthetic accounts were committed, with two rows in each legacy table, two household spaces and three memberships. Service-role backfill copied a selected `public.budgets` row into one candidate and a selected `public.households` row into the separate shared-test candidate. An authenticated legacy edit created drift in the first candidate before upgrade. The upgrade applied only `202612180004` and `202612180005`. A comparison across database connections verified exact equality of all legacy rows, household spaces, candidate budgets, membership rows and backfill source mappings. The new tables contained zero activation markers, zero prior snapshots and zero receipts. Drift still reported true for the selected `budgets` source and false for the selected `households` source.

Under the authenticated PostgreSQL role with the owner’s synthetic JWT identity, the disabled candidate’s owner read and updated its own rows in both legacy tables. The `budgets` row advanced from revision 8 to 9, and the `households` row from 5 to 6. Cross-user updates affected zero rows. The disabled candidate kept its exact revision-7 document, drift remained visible, and the shared read and save RPCs returned SQLSTATE `42501` with `Household budget unavailable`.

In the separate synthetic household, a privileged local fixture inserted one activation marker. A member and the owner then saved at revisions 7 and 8, receiving revisions 8 and 9. The read RPC returned the exact revision-9 current document and the exact revision-8 prior document. Retrying the member’s first save returned revision 8 while the pair remained at 9 and 8. The owner revoked the member through the membership RPC. Both the revoked user’s read and exact receipt replay were denied, as were read and save requests from the other household’s owner. Each denial returned the same `42501` response. The pair, one prior row and two receipts were preserved. Both legacy tables retained the activated household’s exact pre-save rows.

Catalog checks confirmed RLS and owner-only ACLs on activation, prior snapshots and receipts. Expanding function ACLs with the PostgreSQL default fallback showed that the two public persistence RPCs grant execution to `authenticated` alone beyond the function owner, and both private validators have owner-only ACLs. The rehearsal executed 15 direct access attempts as each of `anon`, `authenticated` and `service_role`. All 45 failed with `42501`. These attempts covered insert, update and delete on the candidate budget table and select, insert, update and delete on the three private relations. Both RPCs also rejected execution by `anon` and `service_role`.

## Local checks

| Command | Observed result |
| --- | --- |
| `npm run test:db:runner` | Exit 0. All 5 local runner safeguard tests passed. |
| `npm run test:db` | Exit 0. `Files=5, Tests=364`, `Result: PASS`. The save suite ran 128 assertions and the snapshot suite ran 31. |
| `npm run test:db:races` | Exit 0. 10 PASS lines covering 4 membership and 6 persistence scenarios. |
| `npm run check` | Exit 0. ESLint, 1,392 Vitest tests in 113 files, TypeScript and the Vite production build passed. |

The persistence races used two independent authenticated PostgreSQL sessions at `READ COMMITTED`. They covered competing saves from one base revision, concurrent exact retries, a save and a replay each waiting behind revocation, the receipt scope after rejoin and an atomic current/prior read during a save. The race runner reset the dedicated stack after the populated rehearsal. A final count query found zero rows in all 11 fixture tables, including both legacy stores, activation, prior snapshots and receipts.

The Supabase CLI warned that `--local` is now the default. The full app check emitted existing Vite config-loader and test-DOM scroll warnings. All migration and access checks used the dedicated local PostgreSQL stack and synthetic data. Production data and hosted API behavior were outside the rehearsal.

On 19 December 2026, GitHub Actions passed on the merged backend commit `97bb433`. Its database job ran the runner safeguards, pgTAP and race suites in order, and the required `CI` job passed. A local rerun on the same commit passed all 5 runner safeguards, 364 pgTAP assertions and 10 race scenarios. The post-race count returned zero rows in all 11 fixture tables. `npm run check` also passed locally, including 1,439 Vitest tests in 118 files. `git diff --exit-code 2d80a81 97bb433 -- src/` confirmed that the backend commit made no application source changes. [GitHub Actions run](https://github.com/nickmlittle/north-planner/actions/runs/50417743815)

## Later client and surprise controls work

The shared client must key a draft by authenticated user ID, household ID and the immutable membership ID. It must store the base revision and request ID with that draft. On conflict it keeps the draft, fetches the latest snapshot and requires explicit reconciliation before submitting a fresh attempt. A rejoined account must never auto-load, rebase or submit a draft from a revoked membership incarnation.

The future submission API must accept the draft’s original membership ID as a precondition and check it against the active incarnation under the household lock. The current save RPC resolves the active incarnation for authorization and receipt scope. Draft storage, the submission precondition, conflict UI and refresh belong to the later shared client work.

The later surprise-controls work owns consistent snapshots of finances and controls, rules for protected transactions and safe presentation of historical versions.

## Production activation prerequisites

Both gates below must be met before any household accepts production shared writes.

1. **Full server-side application validation.** Validate the final reconciled document against North’s complete supported application document contract before enabling a household. Every production path accepting a replacement, including a restore, must enforce the same contract before committing. Prove parity with North’s decoder using representative valid fixtures and malformed nested fields and references. Direct authenticated API tests must prove that decoder-invalid submissions preserve the stored document, revision, prior snapshot and receipts.
2. **Atomic reconciliation, legacy write exclusion and activation.** Inventory the authoritative source row and every applicable legacy write path. A single transaction must serialize with those writers, reconcile and validate the candidate against the final locked legacy revision and JSON, make the database reject subsequent legacy writes for the affected accounts and enable shared persistence. Exercise two sessions through the real legacy and shared write paths. Include a legacy write that commits first in the final reconciliation and reject one that loses the race. Force a reconciliation or validation failure and verify that rollback leaves the activation gate closed and legacy writes available.
