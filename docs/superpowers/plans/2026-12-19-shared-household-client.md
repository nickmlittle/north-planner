# Shared household MVP Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Steps use checkboxes.

**Goal**

Get Ada and Ben into the same existing North budget through separate verified sign-ins. Keep ordinary editing and recover unsaved work when saves overlap.

**Architecture**

Extend the household database and save RPCs already on main. The app selects its storage using the signed-in account's server-side assignment, then mounts a shared editor tied to the active membership. The editor loads on open, refreshes on request, and keeps a stale draft for read-only review and manual reapplication. A separate administrative transaction reconciles and switches the authoritative budget.

**Tech stack**

React, TypeScript, Vite, Supabase JS, PostgreSQL, pgTAP and Vitest. Use the supported Node versions and pinned tools in [package.json](../../../package.json).

**Spec**

[Shared household and accounts](../specs/2026-12-18-household-membership-design.md)

## Execution order and status

This is the canonical plan for the first shared-household release in the linked design. Use its SH task IDs in instructions and handoffs. Earlier foundation and backend task numbers are historical. “Verify races with independent database sessions” is complete under the backend milestone below.

| Completed milestone | Evidence |
| --- | --- |
| Household schema, membership lifecycle, explicit backfill and drift checks | `2d80a81` in [#312](https://github.com/nickmlittle/north-planner/pull/312) |
| Gated snapshots, revision-checked saves, exact retry receipts and one retained prior version | `97bb433` in [#313](https://github.com/nickmlittle/north-planner/pull/313) |
| Independent-session persistence races, including revocation and rejoin | `97bb433`. All 10 race scenarios, 364 pgTAP assertions and 5 runner safeguards passed in CI. Verification recorded in `c5d2b7d`. [Backend report](../reports/2026-12-18-shared-persistence-backend.md) · [CI run](https://github.com/nickmlittle/north-planner/actions/runs/50417743815) |

| ID | Task | Requires | Status and evidence |
| --- | --- | --- | --- |
| SH1 | Bind shared access to membership and add account routing | Merged backend | Complete · `d688649` · 388 pgTAP assertions, 12 races, 5 runner safeguards, scoped ESLint and diff check passed · Independent Sol High review passed spec and quality. |
| SH2 | Validate the client boundary and persist recoverable drafts | SH1 | Complete · `82f5a3b`, `9ca61c5`, `50fb1af` · 28 tests, typecheck, scoped ESLint and diff checks passed · Independent Sol High review passed after two verified fixes. |
| SH3 | Implement the shared save and refresh lifecycle | SH2 | Complete · `5a27fe7`, `2559ac5` · 72 scoped tests, typecheck, ESLint and diff check passed · Opus 5.5 high review passed after four fixes. |
| SH4 | Connect account routing and protect normal editing paths | SH3 | Complete · `92f1fea` · 732 tests (app, components, state, pages, copy), typecheck, scoped ESLint and diff check passed |
| SH5 | Add save status, draft review and manual refresh | SH4 | Complete · `74f0449` · 759 tests (app, components, state, pages, copy), typecheck, scoped ESLint and diff check passed |
| SH6 | Build production validation and the atomic switchover | SH5 | Complete · `95e9686` · 460 pgTAP assertions, 18 race checks (SQL and real API), 12,324-document decoder parity plus 67 rejected saves, 5 runner safeguards, typecheck, lint and diff check passed |
| SH7 | Rehearse the release with two synthetic accounts | SH6 | Complete · `9f72d9a` · Two-account browser rehearsal at both widths passed after five fixes; `npm run check` 1,578 tests in 125 files, 5 runner safeguards and diff check passed · Opus review of SH3–SH7 pending |

“Implement the next two tasks” means take the first two pending rows in order. Verify prerequisites on the implementation branch and continue through both requested tasks. Stop at the requested boundary or a genuine blocker. A blocked prerequisite keeps its dependent tasks pending. If a task already exists on the implementation branch, verify its evidence and update its row before choosing the next work. Keep IDs stable.

Use an isolated branch from current `origin/main` for SH1 and carry the verified commits forward for dependent tasks. SH1 and SH2 were built and reviewed with GPT-6.2 Sol. SH3–SH7 follow the workflow below. A task request covers local implementation and verification. Publishing, merging, deployment and live activation each require separate authorisation.

### Workflow for SH3–SH7

This replaces the per-task review steps in the skills named above.

1. **Build.** A fresh Claude Sonnet 5.5 agent at medium effort takes each task, one at a time, coordinated by the main session. It runs the task's scoped checks, commits the named changes and updates the task row with one line: status, commit SHA and check results. No separate report files.
2. **Review twice.** A fresh Claude Opus 5.5 agent at high effort reviews after SH3, and again after SH7 across all of SH3–SH7. It gets the diff, this plan and the Review focus list. A Sonnet agent fixes material findings and the reviewer rechecks those fixes. SH4 starts once the SH3 review has passed.
3. **Front-end.** Build from [DESIGN.md](../../../DESIGN.md) with existing components. Visual polish can be rough. Keeping typed input and preserving drafts must be correct. An Impeccable review follows the owner's trial of the flows.
4. **Hand back.** Run `npm run check` once on the final commit and finish the two-account rehearsal. Hand back with everything committed locally and nothing pushed, merged or deployed.

**Final review (19 Dec 2026).** Opus 5.5 high passed SH3–SH7. Its four findings were fixed in `f725400` and passed recheck: 1,585 tests, 460 pgTAP assertions, 18 race checks and validator parity. The two-account browser rehearsal ran on `9f72d9a`, before those fixes. Nothing is pushed, merged or deployed.

The current app still uses local or per-user storage. Backfill creates a candidate and preserves the source. The database gate remains closed after migration and backfill. [Current behaviour](../../../README.md) · [Backend rehearsal](../reports/2026-12-18-shared-persistence-backend.md)

## Global constraints

- One administratively provisioned household with two verified accounts linked to distinct existing adults. Use the current v3 model and financial calculations. Preserve saved documents, original identifiers, tick keys, history and deep links.
- Load the financial snapshot on open or manual refresh. Resume and reconnect can recheck membership independently of a financial refresh. A verified lack of assignment permits the per-user path. An uncertain or denied shared route remains in its loading or unavailable state.
- Use read-only draft recovery and manual reapplication in the normal app. Invitations, switching households, automated device identity, surprise handling, an import redesign, and a normalised financial model are outside the work.
- Run development and acceptance against synthetic accounts on the dedicated loopback Supabase stack and isolated app origin. Run database reset suites sequentially and retain the required CI aggregation. Production activation requires separate authorisation.
- Stage named paths, inspect the diff and run `npm run check` before pushing. Refresh timings with `node scripts/record-test-durations.mjs` after adding or splitting slow tests.

## Files and interfaces

| Area | Files |
| --- | --- |
| Membership-bound RPCs and assignment | `supabase/migrations/202612190001_household_budget_access.sql`, `supabase/tests/household_budget_access.test.sql`, existing household pgTAP suites, `scripts/test-household-races.mjs` |
| Client contract, storage and editor | `src/state/householdBudgetApi.ts`, `src/state/householdBudgetDraft.ts`, `src/state/useSharedHouseholdBudget.ts`, tests beside each |
| App routing, identity and edits | `src/App.tsx`, `src/App.shared.test.tsx`, `src/components/AccountAccess.tsx`, `src/pages/SettingsPage.tsx`, `src/pages/AdultsFields.tsx`, editor and recording call sites in SH4 |
| Recovery and status | `src/components/SharedBudgetRecovery.tsx`, `src/components/saveStatus.ts`, existing account screen, notice and confirmation controls |
| Validation, cutover and rehearsal | `supabase/migrations/202612190002_validate_household_budget_v3.sql`, `supabase/migrations/202612190003_activate_household_budget.sql`, `supabase/tests/household_cutover.test.sql`, `scripts/test-household-validation.mjs`, `scripts/test-household-races.mjs`, `scripts/seed-household-browser.mjs`, `README.md`, recorded test timings when applicable |

## Review focus

- Revoke and rejoin while a save is waiting. The old membership cannot read, save or replay.
- Save a budget item from an open form after the other person changes its amount. Preserve the form's input and the newer saved amount.
- Lose a save response, edit again, and reload. Resolve the original attempt before treating later edits as current or stale.
- Recover a draft while another tab still owns and edits it. Resolving one draft cannot delete the other tab's work.
- Start a legacy write during cutover, or reopen an older build after activation. The final copy includes the write if it won the lock. Subsequent legacy access gets an upgrade error, and failure rolls everything back.

---

## Task SH1. Bind shared access to membership and add account routing

**Produces**

- `public.get_household_budget_route() returns jsonb` returns `{ kind: 'personal' }`, `{ kind: 'unavailable' }`, or `{ kind: 'shared', household_id, membership_id, adult_id, active_adult_ids, protected_adult_ids }` for the authenticated caller. Provisioned routing is inactive until activation. The active IDs support the Settings roster. The protected IDs include active and revoked links. Both arrays contain distinct adult IDs in deterministic order and expose no other users' auth metadata.
- `public.read_household_budget_snapshot(household_id uuid, expected_membership_id uuid) returns jsonb` keeps `{ revision, document, previous }`.
- `public.save_household_budget(household_id uuid, expected_membership_id uuid, expected_revision integer, request_id uuid, document jsonb) returns jsonb` keeps `{ status: 'saved' | 'conflict', revision }`. Read and save return the existing generic `42501` on unavailable access, including null or stale membership IDs.

- [x] Add cases in `supabase/tests/household_budget_access.test.sql` for personal routing, provisioning before activation, assigned but unavailable routing, and both linked members. Assert that the roster excludes revoked members and protected IDs retain their links. Test old and null membership IDs, anonymous and outsider calls, and direct candidate budget reads. In `scripts/test-household-races.mjs`, reuse the observed-lock barrier to queue an old save and an exact replay behind revocation and rejoin. Assert unchanged document, revision, prior row and receipts for the old incarnation and successful access for the new one.
- [x] Run `npm run test:db`, then `npm run test:db:races` against the current definitions. Expect the new assignment and incarnation assertions to fail before the migration.
- [x] Create private routing storage keyed by auth user ID, with a household ID and a sticky assignment after activation. Look up only the caller's assignment and require a linked active member of an enabled household for the shared route. Keep the assignment when membership is revoked. A missing active assignment is the sole personal result.
- [x] Replace the public RPC signatures. Bind read authorisation and the returned snapshot in one statement. Move the existing save body behind a restricted private helper, or preserve it in the replacement definition, and check the expected membership under the existing household lock before receipt lookup. Revoke client access to the helper, old signatures and direct candidate budget reads. Reuse the existing activation marker, receipt storage and displaced snapshot.
- [x] Update `private.validate_household_budget_save` to preserve adult IDs referenced by current or revoked linked memberships. Reserve removal or relinking for explicit administrative recovery. Update fixture callers and grant assertions.
- [x] Run `npm run test:db:runner`, `npm run test:db` and `npm run test:db:races` in order. Expect the runner safeguards, new access cases and all existing pgTAP and race cases to pass. Commit as `feat: bind shared budgets to membership incarnations`.

## Task SH2. Validate the client boundary and persist recoverable drafts

**Produces**

- `HouseholdBudgetScope = { userId, householdId, membershipId, adultId }`.
- `BudgetVersion = { revision: number; document: BudgetDocument }` and `HouseholdBudgetAttempt = { baseRevision: number; requestId: string; document: BudgetDocument }`.
- `getHouseholdBudgetRoute(userId)` in `householdBudgetApi.ts` resolves personal, unavailable, or shared with `scope`, `activeAdultIds` and `protectedAdultIds`. `readHouseholdBudget(scope)` resolves a decoded current `BudgetVersion` and nullable previous `BudgetVersion`. `submitHouseholdBudget(scope, attempt)` resolves saved or conflict with the server revision. Keep unavailable, transport failure, invalid data and uncertain save outcomes distinguishable. Use the SH1 RPC arguments verbatim at the transport boundary.
- `HouseholdBudgetDraft = { id, versionId, scope, base: BudgetVersion, document: BudgetDocument, attempt: HouseholdBudgetAttempt | null }`. Export `listHouseholdDrafts(storage, scope)`, `storeHouseholdDraft(storage, draft)` and `discardHouseholdDraft(storage, scope, id, versionId)` from `householdBudgetDraft.ts`.

- [x] Add adapter tests for exact RPC arguments, revision/document decoding, explicit unavailable vs transport failure, and malformed success acknowledgement after a save. Assert success revisions equal `baseRevision + 1`, including exact replay after a later save. A saved response with an invalid body remains an uncertain attempt. Confirm there is no fallback to a legacy table on denial or transport failure.
- [x] Add storage tests for different users, households, membership incarnations and concurrent editors. Use envelopes with the same user and household but distinct membership IDs. Assert that local storage failure and unreadable data are reported, a stored attempt's payload survives unchanged, and one editor's recovery leaves the other editor's key intact.
- [x] Run `npx vitest run src/state/householdBudgetApi.test.ts src/state/householdBudgetDraft.test.ts`. Expect failures for the missing adapter and store.
- [x] Implement the adapter. Use `decodeBudgetDocument` to validate incoming snapshots and new outgoing attempts. Preserve the exact submitted payload for retry. Retain the full original base so a preview can identify removals, notes, allocations and tick changes.
- [x] Implement versioned storage. Each editor owns its storage key and each persisted edit state has a unique version ID. When discarding a recovered version, record a dismissal for that exact version. Preserve the other editor's storage key and allow a subsequent version to be found. SH3 and SH5 consume recovered drafts for read-only review.
- [x] Rerun both suites and `npm run typecheck`. Expect access errors, uncertain outcomes and storage failures to remain distinguishable. Commit as `feat: add shared budget transport and durable drafts`.

## Task SH3. Implement the shared save and refresh lifecycle

**Produces**

`useSharedHouseholdBudget(scope)` exposes the current document, existing `setDocument` entry point, save/access state, `refresh()`, `retry()`, `reviewDraft(id)` and `openLatest()`. Deferred edits also use `captureEditBase()` and `applyFromBase(base, update)`; the captured base includes the source document, server revision and an editor-local version.

- [x] Add hook tests for ordinary acknowledgement, lost response then later edit and reload, a receipt replay overtaken by another save, server conflict plus failed snapshot read, and local storage unavailable. Assert that reopening review sends zero writes. Test that a late refresh cannot roll back a newer acknowledgement, a late result cannot revive an unavailable budget, and a stale captured form can produce a recoverable proposal without writing it against a newer base.
- [x] Run `npx vitest run src/state/useSharedHouseholdBudget.test.tsx` and confirm the new suite fails against the current code.
- [x] Load an authorised snapshot before opening the editor or recovery. Keep ordinary edits behind the existing domain edit boundary and 500 ms debounce. Write the latest draft and immutable attempt before submitting. Use one in-flight save per editor. If persistence fails, report “Changes are only in this tab”, keep memory state and retry local persistence before sending.
- [x] On uncertain outcome, hold later edits behind the original attempt. After reload, retry that attempt only on explicit action. Resolve its receipt, persist the new draft state, establish the latest shared revision, and then save or hold any later edits as appropriate. A definitive stale result holds the original draft for review and fetches the saved version. Retrying a failed conflict read must not issue another save.
- [x] Load financial data on open and manual refresh. Resume or reconnect checks the route and same active membership before retries, without replacing the open financial document. Use acknowledged revision and scope generation checks to ignore stale responses. `openLatest()` adopts the current saved version without writing and preserves the old draft for review.
- [x] Give the editor a new draft ID after a conflict or `openLatest()`. One ID stores one envelope, so reusing it would overwrite the held draft, and the next successful save would remove it. Test that the held draft survives a later edit and save.
- [x] Store each edit in the local draft without waiting for the 500 ms save debounce, outside React updaters. Test that a reload inside that window keeps the last edit.
- [x] Rerun the controller suite. Verify that stale proposals, later local edits and unrelated editor drafts all survive. Stage the controller and adjacent tests, inspect the diff and commit.

## Task SH4. Connect account routing and protect normal editing paths

- [x] In `src/App.shared.test.tsx` and `src/components/AccountAccess.test.tsx`, add cases for personal and local modes, assignment error, assigned account denied, deep-link sign-in and a late auth bootstrap after sign-out. Test account switch, true sign-out followed by the same account signing in again, token refresh, unavailable access and fresh membership lookup. Back navigation must never display a previous account's financial impact.
- [x] Add regressions beside the Plan, Check pots, Payday and Settings screens. In Plan, hold a complete item open, let the other revision change its amount, then save the name. In Check pots, capture a confirmation at an earlier displayed balance. Assert both inputs survive as conflicts. Assert that selecting another adult view preserves financial ownership and newly recorded confirmation fields identify the signed-in adult.
- [x] Run the targeted app, auth and screen suites and record expected failures. Wire storage selection in `App.tsx` using the confirmed route from SH2. Key the shared editor by user, household, membership and sign-in generation. Ignore stale session/bootstrap results. Keep a validated North return route through the existing auth flow and resolve its IDs after authorization. Scope financial history-state payloads and clear budget-derived page title or state on exit.
- [x] In `PlanPage.tsx` / `BudgetItemEditor.tsx` and `CheckPots.tsx`, capture the edit base at form or confirmation open and use `applyFromBase` on submit. Audit other deferred work that closes over financial values, including Settings edits and async uploads. Keep current-state updaters where their inputs remain valid and bind snapshot-based work to its origin. Retain pending input when the form is stale.
- [x] Pass the linked adult ID as the recorded actor for new shared confirmations in `PaydayFlow.tsx`, `MovesPage.tsx` and `CheckPots.tsx`. Keep existing sender/view filtering, ownership, historical attribution and tick keys. Use the signed-in adult and the authorised budget to resolve Settings labels for the active adult IDs. Use the separate protected IDs to hide removal, including records retained after revocation.
- [x] Run `npx vitest run src/App.shared.test.tsx src/App.links.test.tsx src/components/AccountAccess.test.tsx src/state/useCloudBudget.test.tsx src/pages/BudgetItemEditor.test.tsx src/pages/CheckPots.test.tsx src/pages/PaydayFlow.test.tsx src/pages/MovesPage.test.tsx src/pages/SettingsPage.test.tsx` and the tests beside any additional edited flow. Stage named paths, inspect the diff and commit.

## Task SH5. Add save status, draft review and manual refresh

- [x] Create `src/components/SharedBudgetRecovery.tsx` and adjacent tests. Cover a changed amount or note, a removed allocation and a changed tick. Assert “Open latest budget” makes no save and leaves review accessible from Settings. Assert that review is read-only and discarding that draft is explicit. Test distinct connection, durable draft, in-memory draft and unavailable states.
- [x] Run `npx vitest run src/components/SharedBudgetRecovery.test.tsx src/App.shared.test.tsx src/pages/SettingsPage.test.tsx` and verify the missing states. Use already established account screen, notice, save-status and confirmation components. Update `src/components/saveStatus.ts` to distinguish “Changes saved on this device” and “Changes are only in this tab”. Add “Refresh budget”, signed-in adult and household members to Settings. On denial, offer “Check access again” and “Sign out”.
- [x] Discarding a draft goes through the hook. It removes the stored payload once the owner's lock is free, refreshes the list and leaves conflict if it was the held draft.
- [x] Show a message when `openLatest()` cannot store the set-aside draft and stays put.
- [x] In the preview, show only affected sections and the person's changes from the original base to their draft. Use familiar amounts and labels for additions, removals and edits. Keep the latest budget and draft distinct. Reapplication goes through the ordinary editor and current saved revision.
- [x] Rerun the same component, app integration and Settings tests. Stage named paths, inspect the diff and commit.

## Task SH6. Build production validation and the atomic switchover

**Produces**

A private, administrative preflight and activation operation that accepts an explicit source mapping, expected final source revision and document, the candidate household, and the two verified account/adult links. Cutover returns the activated household and source revision. Browser roles can neither provision nor activate.

- [x] Add `scripts/test-household-validation.mjs` to run the same fixture corpus through North's v3 decoder and the private database validation entry point on the guarded loopback database. Cover supported historical optionals and nested budget, ticks, card, bills and scenarios data. Include invalid references, wrong record shapes, boundary integer values and valid documents that reference deleted entities where the decoder allows them. Add authenticated save tests showing that a rejected document changes neither receipts nor current or prior versions.
- [x] Implement complete v3 contract validation in the database before enabling live activation. Factor the checks by existing domain sections and exercise them in both replacement and activation. Treat decoding and transformations as separate concerns. Validate the original stored v3 payload without rewriting history during cutover. Keep explicit admin recovery for unsupported or ambiguous source records.
- [x] Add `supabase/tests/household_cutover.test.sql` and extend the PostgreSQL race runner. Cover both `public.budgets` and legacy `public.households`, ambiguous source inventory, both verified links, candidate drift, final copy equality and rollback after an induced validation failure. In real sessions prove a legacy write that commits first is included, a write racing on the other side fails, and unrelated accounts retain access. Exercise a cached old client's load and the late legacy draft path using the real API.
- [x] Implement cutover by taking writer-conflicting locks on both legacy tables in a fixed order, then reconciling the final authoritative row and activation under the household lock. Reuse the existing source mapping and keep a recoverable copy. In the same transaction change the affected accounts' legacy access, activate the candidate and make routing visible. Return an explicit upgrade error on subsequent legacy reads and writes. A legacy read must not return a successful empty result for an enrolled account. Ensure the write guard observes committed activation after waiting, including old API calls that began during cutover. Verify both SQL and PostgREST behaviour before considering the barrier complete.
- [x] Run `npm run test:db:runner`, `npm run test:db`, `npm run test:db:races` and `node scripts/test-household-validation.mjs`. Rehearse aborting before activation and document post-activation recovery that retains newer shared edits. Document the live order: apply the database migrations to production, then merge and publish the app (a push to `main` publishes it), then switch the data. An app published before its migrations cannot resolve routing and leaves cloud users on a loading error. Before the switch, both people confirm their old app shows no unsaved changes, then close it. The new app has no recovery screen for legacy pending drafts. Stage the named migrations, verification and tooling, inspect the diff and commit.

## Task SH7. Rehearse the release with two synthetic accounts

- [x] Add `scripts/seed-household-browser.mjs` using the guarded local runner, synthetic Ada and Ben accounts and `docs/fixtures/plan-transfers-baseline.json`. Use the real assignment, membership and activation path against synthetic legacy rows. Keep admin credentials out of the frontend and output. Document the runner's reset behaviour, a reproducible revoke/rejoin procedure and use of separate browser profiles.
- [x] Rehearse on loopback or HTTPS, because Web Locks need a secure context.
- [x] On the isolated origin at 1440×900 and 375×812, sign in independently through the normal entry point. Open a linked transaction cold through sign-in, land in the existing budget and confirm each adult sees the same history. Save an edit from each account, refresh manually and confirm amounts and ticks. Verify account metadata and the saved/draft status.
- [x] Rehearse a stale Plan form, a newer Check pots confirmation, a lost response plus reload, and two independent draft tabs. Confirm ordinary edits continue from the latest shared budget, read-only review preserves the losing draft, and no review action silently republishes it. Exercise revocation, fresh access check, account switching with Back and rejoining with a different membership ID.
- [x] Run the cutover rehearsal with older app sessions and both legacy source paths. Inventory unresolved drafts, capture final source and candidate revisions, verify IDs and calculations, and show the explicit upgrade error after activation. Force a rollback in a separate run and verify the legacy route stays authoritative. Record synthetic evidence and the precise tasks needed for the separately authorised live move.
- [x] Update README for implemented behaviour and rehearsal commands. Run `node scripts/record-test-durations.mjs` if slow suites were added or split, then `npm run check` and `git diff --check`. Stage named paths, inspect the diff and commit the rehearsal evidence.

Live move, each needing its own authorisation, in this order (SQL in the README runbook):

1. Apply the database migrations to production. Publish the app only after.
2. Both people confirm the old app shows no unsaved changes, then close it.
3. Backfill the chosen row once. Review every other legacy row of both accounts.
4. Run the preflight, check the two emails against the adults, then activate in one transaction.
5. Both people sign in and check amounts, ticks and one saved edit. To go back, use `private.reopen_legacy_budget` with the current shared revision.

## Completion criteria

| Design acceptance area | Evidence |
| --- | --- |
| Account access, routing and membership | SH1 verifies database permissions and incarnation checks. SH4 verifies app routing, deep links, sign-out and account switching. SH7 exercises separate sign-ins and revoked access. |
| Saving, refresh and recovery | SH2 verifies the transport and durable draft contract. SH3 verifies save, refresh and retry ordering. SH4 covers stale form and confirmation inputs. SH5 verifies draft review, manual refresh and save status. SH7 exercises the end-to-end flows. |
| Budget continuity and cutover | SH6 verifies v3 decoder parity, legacy writer exclusion, atomic reconciliation and rollback. SH7 verifies preserved history, IDs, ticks and links through the normal app. |
| Browser and repository checks | SH7 records both synthetic sign-ins at 1440×900 and 375×812 and the repository check results. |

Two synthetic sign-ins use the same household budget through normal North screens. A stale save preserves the winning budget and a reviewable local draft. Scope changes clear rendered data and old membership drafts stay isolated. The rehearsal proves that one authorised copy survives cutover with its history and links, old-client access is stopped explicitly, and rollback before activation leaves the legacy path usable. Production activation is a separate operation requiring approval.


## Design scope after this release

The broader [shared-household and surprise-purchase design on main](https://github.com/nickmlittle/north-planner/blob/c5d2b7d/docs/superpowers/specs/2026-12-18-household-membership-design.md) remains the reference for follow-on work. The first release uses administrative provisioning for two verified accounts and one existing budget. These follow-on areas require approved implementation scope before they enter the execution order.

| Follow-on area | Remaining design |
| --- | --- |
| Invitations and household management | Verified-email invitations, invite acceptance and expiry, owner/member management and a chooser for people with multiple households. |
| Identity and account lifecycle | Retire device identity preferences for shared identity and add the remaining self-serve account and membership recovery operations. |
| Surprise controls | Concealment and permanent disclosure, scheduling and timezone behaviour, purchaser transfer, former-member recovery, refund dependencies and coordinated financial/control snapshots. |
| Presentation | Apply one viewer-aware projection to all affected screens, search, reports, exports, accessibility labels, links and historical recovery. |
| Import publication | Publish reviewed imports and controls together, with atomic failure, concurrency and reimport checks. |
