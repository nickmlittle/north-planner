# Household Ownership and Permissions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Establish and verify household-owned storage, authenticated memberships and roles without changing the running client's persistence or deploying to production.

**Architecture:** Add household entities, budgets and membership incarnations alongside the existing user-owned tables. Backfill through a privileged, explicit source-selection operation and enforce access through membership RLS and narrowly granted database operations. The new store remains a candidate copy until a separately authorised cutover.

**Tech Stack:** Existing React/TypeScript application, Supabase/Postgres SQL migrations, pgTAP tests against local Supabase, Node scripts for local test orchestration.

**Spec:** [Approved shared-household design](../specs/2026-12-18-household-membership-design.md).

## Global Constraints

- “Preserve the existing financial JSON and money calculations.”
- “Never derive a security link from a name, email prefix or device preference.”
- “No migration is to be deployed to production in the current work.”
- “Avoid dual independently writable copies.”
- “Adults may remain unlinked.”
- “Auth-account deletion must not cascade into shared finances.”
- Both owner and member roles can view/edit finances; owners alone manage access. The foundation stores those roles but does not yet expose financial writes in the new store.
- Preserve old tables and their current behaviour until an explicitly approved cutover. Do not add an application switch that accidentally activates candidate data.
- No shared-persistence implementation, invitation implementation, surprise feature implementation or visual UI work in this plan.
- Use the repository Node versions and named-path staging. Run `npm run check` before any push; refresh `scripts/test-durations.json` after adding/splitting slow Vitest tests. SQL tests run separately and are not Vitest timing inputs.
- Execution starts in an isolated worktree using the worktree skill. No push, merge or production command is implied by this plan.

## Review Focus

- Both legacy tables contain different data for one account: reject ambiguous migration rather than choose the newest-looking copy (Task 3).
- The source changes after backfill: flag revision/content drift without overwriting the candidate silently (Task 3).
- Two owners concurrently leave or demote each other: retain at least one active owner (Task 4).
- The same account leaves and returns: create a new membership incarnation rather than revive historical authority (Task 4).
- A caller supplies another household/adult ID or directly calls helper functions: deny access without leaking membership/financial data (Tasks 2 and 4).

---

## Scope, dependencies and file map

This is the first bounded plan, not a plan to implement the entire approved design at once. Tasks 1–5 deliver a database foundation that can be reviewed independently. The explicit stop before shared persistence is retained.

Create:

- `supabase/config.toml`: reproducible local project configuration; never links a remote project.
- `scripts/test-household-db.mjs`: local-only test runner and prerequisites check.
- `supabase/tests/household_helpers.sql`: synthetic auth users, JWT/role helpers and assertions shared by SQL tests.
- `supabase/migrations/202612180001_household_foundation.sql`: entities, constraints, indexes, RLS and read helpers.
- `supabase/migrations/202612180002_household_backfill.sql`: explicit, service-only backfill mapping and drift assessment.
- `supabase/migrations/202612180003_household_membership_operations.sql`: owner-managed role/removal/link functions and last-owner protection.
- `supabase/tests/household_schema.test.sql`, `household_backfill.test.sql`, `household_membership.test.sql`: database regression/security suites.
- `scripts/test-household-races.mjs`: two independent local database sessions exercising membership races.
- `docs/superpowers/reports/2026-12-18-household-foundation.md`: implementation evidence, limitations and handoff; not current-behaviour project guidance.

Modify `package.json`, lockfile if test dependencies are added, `.github/workflows/ci.yml`, and README's development section. No `src/` implementation changes in this plan.

### Task 1: Establish reproducible local database verification

**Files:** local configuration, runner, SQL helpers and schema test above; `package.json`, lockfile and CI.

**Interfaces:**
- Produce `npm run test:db`, which runs migrations and pgTAP tests only against a local Supabase instance.
- Produce SQL test helpers `tests.authenticate(user_id uuid)` and `tests.anonymous()` that set realistic role/JWT context. Helpers are test-only and must not ship as public application functions.
- Produce `npm run test:db:races` using `pg` as a development-only dependency and the same validated local connection.

- [ ] Write a baseline SQL test that applies both existing migrations, inserts two synthetic auth users, writes one budget as its user and proves the other user cannot select/update it. Use transaction rollback and pgTAP `is`, `throws_ok` or row-count assertions as appropriate; do not assert errors for an RLS-filtered SELECT that correctly returns zero rows.
- [ ] Run the test before adding the runner; confirm the missing-command failure. Check for Supabase CLI, Docker and a supported Node runtime. If unavailable, report the prerequisite and request only necessary installation permission; never substitute mocks as database-security evidence.
- [ ] Implement the runner with a pinned Supabase CLI development version and local project configuration. Accept only a loopback database host and the expected local project; reject remote URLs before any reset. Start the dedicated local stack and run a local reset then `supabase test db`. Require an explicit reset flag if an existing non-test local project is detected. Never use `--linked`, remote credentials or production environment variables.
- [ ] Add a CI database job using the same local runner and make the final CI aggregator depend on it. Ensure SQL/script changes trigger it; docs-only changes may skip work safely. Pin dependencies in the lockfile.
- [ ] Run `npm run test:db`; expect all baseline assertions passing, real authenticated/anonymous role transitions, and no leaked test fixtures. Add a runner rejection test for a non-loopback connection string without attempting a connection.
- [ ] Inspect the named-path diff and commit only Task 1 files: `test: add local household database verification`.

### Task 2: Add household-owned schema and read isolation

**Files:** `202612180001_household_foundation.sql`, `household_schema.test.sql`.

**Interfaces:**
- `public.household_spaces(id uuid PK, timezone text, created_at timestamptz)`.
- `public.household_budgets(household_id uuid PK/FK, document jsonb, revision integer)`; JSON must be an object, revision positive. Preserve original document versions, not only v3.
- `public.household_memberships(id uuid PK, household_id uuid FK, user_id uuid, role text, adult_id text NULL, joined_at timestamptz, revoked_at timestamptz NULL)`; role is exactly `owner` or `member`. Membership ID is the immutable incarnation.
- Partial uniqueness on active `(household_id,user_id)` and active non-null `(household_id,adult_id)`. Index active lookups.
- Private read helpers `private.is_household_member(household_id uuid) returns boolean` and `private.is_household_owner(household_id uuid) returns boolean`, deriving caller identity from `auth.uid()`.

- [ ] Write SQL assertions for object/positive-revision constraints, duplicate active user/adult rejection, multiple historical revoked memberships, and accepted unlinked adults. Seed with privileged test fixtures; no client create-household RPC yet.
- [ ] Write a role matrix: member/owner can read their household and its memberships; outsider and anonymous see no rows. All clients fail direct insert/update/delete against new tables. Calling helpers for another household returns false. Explicitly test PUBLIC/default function grants.
- [ ] Run `npm run test:db`; expect missing-table/function failures for the new assertions.
- [ ] Implement the tables and RLS. Use fixed safe search paths, schema-qualified names, explicit grants and private helpers that avoid recursive membership policies. Do not reference `auth.users` with a cascade on finances. Use a restrictive user FK on memberships so unexpected privileged auth-user deletion fails safely rather than orphaning access; the eventual account-deletion workflow must explicitly revoke/unlink history under the last-owner rule. Do not expose user emails through membership reads.
- [ ] Validate household timezone against Postgres recognised timezone names. Use `Europe/London` in synthetic fixtures; do not silently infer a real household's timezone during migration.
- [ ] Run the role matrix as actual `authenticated`/`anon` roles and `npm run test:db`. Expect full PASS and unchanged old-table behaviour. Inspect grants and policies from system catalogs in tests.
- [ ] Inspect diff and commit the named migration/test paths: `feat: add household ownership and membership schema`.

### Task 3: Backfill with explicit provenance and drift detection

**Files:** `202612180002_household_backfill.sql`, `household_backfill.test.sql`.

**Interfaces:**
- Private source map keyed by `(source_table,source_user_id)`, recording destination household, exact source JSON/revision, chosen timezone and migration timestamp. Also prevent mapping both source tables for one user to separate households without an explicit later recovery design.
- `private.backfill_household(source_table text, source_user_id uuid, expected_revision integer, expected_document jsonb, timezone text) returns uuid`.
- `private.household_backfill_drift() returns table(household_id uuid, source_table text, source_user_id uuid, drifted boolean)`.
- These functions are executable only by the migration/service operator, never anon/authenticated. The backfill returns the same household on an identical retry; changed input/source produces an explicit error.

- [ ] Add fixtures for authoritative `budgets`, legacy-only `households`, both populated, v1/v2/v3 documents, malformed object contents, empty but valid documents and duplicate transaction IDs. Assert JSON/revision equality after copy and null owner adult link. Keep malformed/ambiguous input recoverable; copying is not permission to activate an unreadable document.
- [ ] Add assertions that wrong expected revision/content rejects the copy, unknown source names are rejected, no auth user yields no orphan household, and failure rolls back household/budget/member/map together. When both old tables exist, require the operator to supply the chosen source and exact expected content; record that choice, never merge automatically.
- [ ] Run `npm run test:db`; expect the new function assertions to fail.
- [ ] Implement the backfill with a strict source-name allowlist and locked source read. Atomically create the household, budget and initial owner membership with `adult_id = NULL`. Never convert document versions or generate new financial IDs. Keep originals intact. Migration SQL installs the operation; it does not automatically copy every live account.
- [ ] Test a repeated identical request yields one household and one owner; change the source through its existing authenticated client path and assert `drifted = true`, candidate JSON unchanged, and a repeated backfill rejected. Confirm private mapping cannot be read by ordinary members.
- [ ] Run `npm run test:db`; expect PASS. Inspect diff and commit Task 3 paths: `feat: add explicit household backfill and drift checks`.

### Task 4: Enforce membership lifecycle and owner boundaries

**Files:** `202612180003_household_membership_operations.sql`, `household_membership.test.sql`, `scripts/test-household-races.mjs`.

**Interfaces:**
- `public.set_household_member_role(membership_id uuid, expected_role text, new_role text) returns void`.
- `public.revoke_household_membership(membership_id uuid) returns void`; owner can remove another member, member can leave themselves.
- `public.confirm_household_adult_link(household_id uuid, adult_id text) returns void`; caller may confirm only their own currently null link to an existing unlinked adult. Reassignment is not supported by this operation.
- All mutations lock the household row first, then membership rows in deterministic order, and recheck caller authority after acquiring locks. Budget/surprise operations in later plans must follow the same household-first lock order.
- No general authenticated add-member function: invitations later create memberships through their own atomic acceptance. Service-only fixtures create a new membership incarnation to exercise return semantics.

- [ ] Write tests that members cannot promote/demote/remove others, owners can manage roles, last-owner demotion/removal fails, stale expected role fails, repeat revocation is safe without revealing outsiders' records, and revoked members lose read/mutation access.
- [ ] Write tests for explicit self-linking: unknown adult, occupied adult, other household, attempted relink and forged caller all fail; a valid existing adult succeeds without modifying financial JSON. Block link confirmation for malformed/legacy documents without a reliable adults array; require the later migration/recovery path first. Confirm privileged auth-user deletion cannot destroy budget data.
- [ ] Run `npm run test:db`; expect missing-operation failures.
- [ ] Implement narrow RPCs with revoked public execution, authenticated grants only where intended, actor/time audit records in a private table and caller-safe errors. Role/removal operations cannot delete adult financial records. Do not create an owner override for active links or future surprise controls.
- [ ] Add two-session race assertions: simultaneous last-owner leave/demotion requests yield one success and one rejection with an owner remaining; an owner revoked while waiting on a lock cannot subsequently mutate members. Use explicit SQL locks/barriers rather than timing sleeps. Add same-account rejoin fixture: new membership ID differs from the revoked ID, which remains immutable.
- [ ] Run `npm run test:db` and `npm run test:db:races`; expect all assertions PASS. Ensure race fixture teardown occurs even after assertion failure.
- [ ] Inspect named paths and commit: `feat: enforce household membership lifecycle`.

### Task 5: Verify the foundation and record the stop point

**Files:** README development section, `docs/superpowers/reports/2026-12-18-household-foundation.md`; CI changes only if required by final evidence.

**Interfaces:** handoff evidence identifies migration files, local tool versions, test commands/results, fixture preservation checks, known limitations and the shared-persistence boundary.

- [ ] Rehearse empty-database migration and migration from both pre-existing tables using the local runner. Confirm old-client reads/writes still work, candidate drift is observable and the new client-write surface remains closed. Confirm every new table has RLS and every function has the intended execution grants.
- [ ] Run `npm run test:db`, `npm run test:db:races`, then `npm run check`. Record actual results; blocked prerequisites are recorded as unverified, never as passes. Refresh Vitest timings only if slow Vitest tests were added or split.
- [ ] Update README to document current behaviour accurately: production client remains user-owned, new migrations create a foundation only, and backfill is not cutover. Document local test commands and prerequisites without embedding this plan/review history into project guidance.
- [ ] Write the implementation report with exact preservation evidence, actual checks, remaining production-data uncertainty and any decisions changed during execution. State that no live migration or shared-persistence implementation occurred. Stop for user review before the next subsystem.
- [ ] Inspect final diff and commit only the report/README and any necessary named verification fixes: `docs: record household foundation verification`.

## Deferred design coverage and next-plan boundaries

These are explicit follow-on scopes, not executable tasks in this plan:

| Approved design area | Next plan must deliver | Foundation dependency |
| --- | --- | --- |
| Shared persistence/concurrency | Guarded revision/idempotency save RPC, snapshot reads, per-user/household drafts, recoverable conflicts, prior-version retention and protected-ID validation | Household ID, memberships and lock order |
| Migration cutover | Source inventory, final locked reconciliation/write freeze, old-client write rejection, production rollback rehearsal | Source mapping and drift checks; separate production approval |
| Invitations/account lifecycle | Verified-email seven-day token acceptance, redirects, revoke/reissue, active-household selection, account deletion/recovery | Membership incarnation and last-owner invariants |
| Device identity retirement | Remove both stored identities and email heuristics; authenticated personalisation with independent adult filters and neutral local-only view | Auth-to-adult links and shared persistence |
| Surprise controls | Independent state/version/RPCs, permanent disclosure deadlines, purchaser transfer, former-member recovery, sticky refund dependencies and opaque aliases | Membership incarnation, stable IDs and guarded writes |
| Import and projection | Atomic document/control publish, review before publication, safe search/export/recovery projection and deadline refresh | Shared save operation and surprise controls |
| Release evidence | Synthetic two-account desktop/phone flows, deployed-config verification, complete security and concurrency regression | All preceding plans; no production deployment implied |

No future plan may reopen direct JSON writes that bypass protected invariants. Future controls are not implemented prematurely here; the unexposed write boundary allows the shared-persistence and surprise plans to add them coherently.

## Self-review and execution handoff

Coverage checked against the approved design: ownership, role enforcement, explicit adult links, source preservation and real database verification are assigned above; all remaining sections are deliberately deferred in the table. Review Focus conditions have assertions in Tasks 2–4. Function names, membership identity and lock order are consistent across tasks. No schema/UI implementation was performed while writing this plan.

Recommended execution: **subagent-driven**, with fresh implementation and review contexts per task, because RLS, migration preservation and membership races each merit an independent gate. Native execution with one final independent review remains an option. The user must choose the execution approach before work begins. After Task 5, pause again before shared persistence, regardless of execution method.
