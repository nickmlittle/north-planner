# Household foundation verification

18 December 2026 · Local verification

The production client still reads and writes user-owned budgets in `public.budgets`. The foundation adds candidate household budgets with membership-based reads. Backfill leaves the legacy store authoritative. The client has no switch to household storage, and the database exposes no client financial writes to the candidate store. No live migration or shared-persistence implementation occurred.

## Local migration rehearsal

The dedicated `north-household-test` stack ran on the loopback database port 55432 with Node 26.4.0, npm 11.17.0, Docker Engine 29.10.2, Supabase CLI 3.7.0, PostgreSQL 17.12 and the `pg` package 8.23.1.

The local runner validated the project and connection before resetting the empty fixture database. The migration history contained the two legacy migrations and all three foundation migrations. Both legacy tables, all five new tables and `auth.users` were empty after the reset.

- [202612180001_household_foundation.sql](../../../supabase/migrations/202612180001_household_foundation.sql) adds household spaces, candidate budgets, membership incarnations and read policies.
- [202612180002_household_backfill.sql](../../../supabase/migrations/202612180002_household_backfill.sql) adds service-role backfill and drift operations with private source provenance.
- [202612180003_household_membership_operations.sql](../../../supabase/migrations/202612180003_household_membership_operations.sql) adds role changes, revocation, adult-link confirmation and private auditing.

For the populated rehearsal, the pinned CLI reset the fixture stack with `supabase db reset --local --no-seed --version 202611010001`. Four synthetic accounts were created, and four rows were inserted and committed using the authenticated database role before deploying the new schema locally. One account had different documents in both tables. The remaining rows represented a budgets-only account and a households-only account. The fourth account was reserved for post-migration inserts.

| Legacy table | Synthetic account | Revision | Document contents |
| --- | --- | ---: | --- |
| `public.budgets` | Both sources | 7 | Version 3 with two transaction rows sharing an ID, at 520 and −10 pence |
| `public.households` | Both sources | 20 | Version 2 with a distinct marker |
| `public.budgets` | Budgets only | 3 | Version 1 with an array containing null, false and 1200 |
| `public.households` | Households only | 4 | Version 2 with an adult ID and name |

Running `supabase migration up --local` then applied the three pending migrations. All four pre-existing rows retained their exact user IDs, revisions and JSONB values. All five new tables were empty before explicit backfill.

As `service_role`, the rehearsal rejected an unspecified source and a request whose payload matched the wrong table. It then copied the revision-7 budget for the dual-source account and the revision-4 household for the households-only account. An identical retry returned the same destination. Both candidates matched their selected source revisions and JSONB values. Subsequent authenticated legacy reads, inserts and updates succeeded in both tables. The update with a stale budget revision and the cross-user update in each table affected zero rows. A revision-only edit to the selected budget and a content-only edit to the selected household each reported drift. Both candidate documents and revisions retained their copied values. A backfill retry with the new revision was rejected. Candidate insert, update and delete attempts by an authenticated owner returned SQLSTATE `42501`.

The catalog check covered all five new tables and all 12 new functions. All five tables have RLS, and the two private tables granted no direct access to the tested roles. The three public tables granted SELECT to authenticated and anonymous callers. Active-member read policies apply to authenticated callers, and anonymous queries returned zero rows. Authenticated callers can execute the two membership predicates and three membership operations. Only the service role can execute backfill and drift. Client and service roles lack execution grants on the five internal helper functions. None of the 12 functions grant execution to PUBLIC.

The catalog rehearsal initially caught missing RLS on the private audit table. The existing table ACL already denied direct access. RLS was added to the unreleased membership migration and covered by a pgTAP assertion. The audit suite also verifies that successful mutations still write audit records.

## Checks

| Command | Local result |
| --- | --- |
| `npm run test:db:runner` | Passed all five local runner safeguard tests, including an exact project-label check for a container name with a matching suffix. |
| `npm run test:db` | Passed 205 pgTAP assertions across three suites. |
| `npm run test:db:races` | Passed four scenarios covering two last-owner races, a fresh membership on rejoin and rechecking an owner revoked while waiting. |
| `npm run check` | Passed ESLint, 1,392 Vitest tests across 113 files, TypeScript and the production build. |

The full check emitted existing Vite native config-loader and test-DOM scroll warnings. No Vitest tests changed, so the recorded test timings did not require an update.

## Limits and handoff

- The rehearsal and role tests used synthetic identities and exercised real local PostgreSQL roles. The shape, revisions, source conflicts and migration readiness of production data remain unknown. The fixture tests show that malformed JSON objects, empty objects and duplicate transaction IDs are preserved as stored. Readiness decisions for real documents remain separate.
- Backfill requires a selected source, matching inputs and explicit timezone. Drift compares the current chosen row with the recorded snapshot. A change that restores both the same revision and JSONB is indistinguishable from that snapshot. Concurrent backfill under stricter isolation can require a fresh-transaction retry. The local membership race checks exercised PostgreSQL's default READ COMMITTED isolation. The race clients inherit local PostgreSQL startup options such as `PGOPTIONS` from the invoking environment.
- Membership identity links are optional. Backfill grants the selected account an owner membership without inferring an adult link. Revocation retains the previous membership ID and audit history. The account foreign key restricts deletion when active or historical memberships exist, leaving account-deletion handling to future work.
- Candidate finance writes, shared client persistence, invitations and cutover remain outside this work. Stop here for user review before starting shared persistence.
