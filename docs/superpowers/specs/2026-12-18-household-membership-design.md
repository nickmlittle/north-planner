# Shared households and surprise purchases

Status: approved by the user on 2026-12-18. Implementation planning is authorised; the execution approach remains to be agreed. No production deployment is authorised.

## Intent and scope

Let Nick invite Immy into their existing household using separate authenticated accounts, sharing the existing finances without losing budgets, identifiers, history or calculations. Preserve financial transparency while preventing accidental spoilers from surprise purchases. This specifies behaviour and architecture, not an implementation sequence.

Agreed product decisions: household-owned finances; owner and member roles can both view and edit finances; only owners manage access; accounts link to existing adult records; secure invitations; safe concurrent editing and recovery; retirement of device identity; separately stored surprise controls with presentation-level masking initially.

Non-goals: strict transaction secrecy from an authorised household member, financial-model normalisation, simultaneous live text editing, a separate import approval system, production migration deployment, or visual UI implementation. Losing historical data, silently overwriting another person's work, changing tick/deep-link identifiers or letting ordinary edits undo disclosure are unacceptable.

## Current repository evidence

- README documents one cloud budget per user. `src/state/useCloudBudget.ts` selects `budgets.user_id`, saves whole JSON documents with client-managed revision checks, and stores per-user pending drafts. It does not refresh remote changes proactively.
- Both migrations in `supabase/migrations` create user-keyed JSON tables with owner-only RLS and auth-user deletion cascades. The current app uses `budgets`; the older `households` table has no migration into it. Live data and deployed configuration have not been inspected.
- `src/domain/budgetDocument.ts` stores version-3 finances and adults with stable IDs. Adult IDs are not authenticated identities. Financial account ownership is not access control.
- `src/components/AccountAccess.tsx` implements Google, email-link and passkey sign-in; redirects go to the app root.
- `src/state/transferPerson.ts` stores `north.transferPerson` and `north.paydaySender`. Home, Payday, navigation and Settings use these preferences. Settings also has email-name presentation heuristics.
- `src/pages/UploadSheet.tsx` publishes as soon as parsing succeeds. `src/domain/amexImport.ts` already provides parsing, attribution from card suffixes and deduplication. Importer identity is not purchaser evidence.
- Imported transaction IDs can contain descriptions when no reference is present. IDs must remain stable, but must not be displayed or exported as supposedly harmless identifiers for masked rows.
- Existing cloud/auth tests mock Supabase and do not establish database isolation or membership security.

## Approaches and selection

1. Put surprise controls inside the financial JSON: smallest storage change, but exposes control state to ordinary whole-document replacement and conflict recovery.
2. Keep financial JSON and store surprise controls separately: preserves the domain while enforcing purchaser/disclosure rules independently. Selected by the user.
3. Separate identifying details and enforce server-side redaction now: stronger secrecy, but materially broadens persistence, search and import changes beyond the agreed initial purpose.

The selected approach sends financial details to authorised clients and masks them consistently at presentation/export boundaries. Future server-side protection can move identifying payloads behind the same transaction/control identities; it is not achieved by this design.

## Ownership, membership and identity

Use a household entity with a stable UUID and an IANA timezone; a household-owned budget row with the existing JSON and a server-managed revision; and memberships with household ID, auth user ID, role and linked adult ID. Keep access metadata outside the editable financial document. Use a distinct table name such as `household_spaces` to avoid confusing the legacy `households` table with the new entity. Exact names are left to the builder.

Membership is unique per household/user; an adult may link to at most one active account in that household. Adults may remain unlinked. Backfilled owners may temporarily have no link, requiring explicit confirmation before purchaser-specific actions. Never derive a security link from a name, email prefix or device preference. Owners select an unlinked existing adult for an invitation; acceptance confirms the link. An existing member's link cannot be reassigned through an ordinary financial edit or an unrestricted owner edit; account correction requires a dedicated recovery operation that checks affected surprise ownership.

Recommendation: storage supports multiple households per user, with a simple active-household choice when necessary. Joining never overwrites or merges an invitee's existing budget. No new household is silently created because a previously accessible household becomes inaccessible.

Both roles read/edit all financial data. Owners create/revoke invitations, remove members and promote/demote roles. Members may leave. Serialised membership operations preserve at least one owner; a final owner must transfer ownership before leaving or deleting their account. Auth-account deletion must not cascade into shared finances. Adult records and their financial references survive membership removal. Household deletion is outside this initial feature.

Retire both device identity keys, their events, sender prompts and identity switches. Ignore their values for membership migration, then remove them after the new identity flow succeeds. Replace personalisation in Home, Payday, navigation badges and Settings with authenticated membership identity; remove email-name heuristics. An adult filter/deep link remains a viewing choice only. Preserve tick keys and the ability to view/edit household finances; any action attribution records the authenticated actor separately from the financial person involved.

Local-only mode remains usable with a neutral household view and adult filters, without claiming an authenticated identity. New surprise concealment requires authenticated membership. Raw local documents remain recoverable; do not auto-upload them or infer links. Cloud sign-out/household switching clears rendered data and viewer-specific caches; retained unsaved recovery data is scoped to user and household and never shown to a different account.

## Invitations and authorisation

An invitation contains household, intended verified email, selected adult, member role, inviter, expiry, revocation/acceptance metadata and a hash of a high-entropy token. Recommendation: seven-day expiry; owner elevation is a separate explicit operation. A copyable link suffices initially; delivery automation is not required.

Acceptance requires authentication, a verified matching address, an active invitation, an available adult link and an inviter who still has owner authority. Validate these and insert membership/consume the invite in one database transaction. Concurrent acceptance is idempotent for the same intended account and cannot create duplicate links. Reissued invitations revoke the superseded token. Expired, revoked, mismatched and already-consumed links provide safe recovery without leaking household financial contents.

Preserve invitation context through Google/email authentication without putting tokens in analytics or general logs; remove the token from the URL after capture. Use an allowlisted return route. Tokens alone do not grant financial access. Existing-user sign-in and new-user sign-up use the same acceptance rules.

RLS on household metadata, budgets, membership and controls checks active membership; outsiders and anonymous users receive no data. Membership and invitation mutations, budget saves and surprise mutations go through constrained database operations, not unrestricted client writes. Revoke direct mutation grants that would bypass them. Security-definer functions use a fixed safe search path, schema-qualified objects, explicit caller checks and restricted execute grants; avoid recursively querying membership RLS. Service-role credentials never enter the browser.

Owner/member access tests must exercise actual Postgres roles and JWT claims, not only application mocks. Removal denies subsequent reads/writes immediately; already downloaded data cannot be recalled.

## Financial persistence and concurrency

Preserve the existing financial JSON and money calculations. Every save carries household ID, expected budget revision and an idempotency identifier. The server checks membership, locks the household budget, compares revisions, validates protected invariants, updates JSON and increments revision atomically. No blind retry may replace newer work. Direct JSON writes cannot bypass these checks.

Load finances and surprise controls as one consistent snapshot, carrying separate budget/control revisions. Refresh on focus/reconnect and optionally through notifications; notifications trigger a fresh authorised snapshot rather than acting as the source of truth. Refresh clean documents; retain dirty drafts and present a conflict when the base is stale. Masking fails closed while required control state is unavailable: do not briefly render raw details.

Keep a pending draft and its base revision per user/household. On conflict retain both local and remote versions and allow adopting the latest or explicitly retrying reviewed local financial changes against the latest revision. A whole-document replacement may remain as an explicitly destructive choice with recoverable versions, but must pass all protected-invariant checks. Recovery never restores separate surprise controls. Recommendation: retain the immediately displaced cloud financial snapshot for recovery, under the same household permissions; historical views and exports apply current surprise controls.

Budget saves validate that linked adults still exist; concealed transaction attribution and stable identity cannot be rewritten through the document; transaction kind cannot change to evade controls. Reject deletion of a concealed transaction until disclosed or recovered. Removal/reimport of a revealed transaction retains a control tombstone so the same ID cannot be concealed again. Control ownership is authoritative while concealed; ordinary JSON `personId` changes cannot transfer rights. Independent control mutations have their own revision checks and authenticated actor metadata. Lock ordering is consistent across budget, membership and control operations.

## Surprise controls and disclosure

Key controls by household and existing stable transaction ID, matching the current importer's document-wide ID semantics. Do not regenerate transaction IDs. Detect duplicate/ambiguous IDs as a validation failure rather than attach controls to an arbitrary row. Preserve legacy collision data for recovery; do not silently deduplicate during migration.

A control records purchaser adult and controlling account, concealed/revealed lifecycle, optional disclosure calendar date, timezone used to resolve it, fixed disclosure instant, permanent revealed timestamp when materialised, revision and actor metadata. No control means normal, never-concealed visibility. Revealed controls/tombstones are permanent. Controls contain no merchant text.

Only the authenticated linked purchaser can conceal their purchase, manually reveal it, or change/cancel a future schedule. Imports by someone else confer no rights. Unknown attribution must be explicitly resolved before concealment; either member may correct an ordinary transaction's purchaser. Only the current purchaser may reattribute a concealed purchase, with explicit confirmation that visibility and disclosure control transfer to the target purchaser's active linked account. No correction-request workflow. Reject transfer to an unknown or unlinked adult while concealed.

Manual disclosure is permanent. Scheduled disclosure uses a calendar date at midnight in the household's timezone. Resolve the date to an absolute instant when the schedule is set, retaining the date/zone for display. A later household timezone change does not shift existing schedules. Before that instant the purchaser may modify/cancel; at or after it effective visibility is permanently revealed. Server operations use server time and check the old deadline before allowing any mutation, materialising the revealed state as needed. No midnight job or app opening is required. Choose an explicit library policy for unusual timezone midnight transitions; use the earliest valid instant belonging to the selected local date. Past/current-day schedules disclose immediately with confirmation.

The client updates effective visibility at the deadline and refreshes on resume; offline views use the last confirmed schedule and clock, with no authoritative offline disclosure/schedule edits. Server state decides on reconnect. Clock manipulation is outside accidental-spoiler protection.

Owner-assisted recovery is available only when the controlling purchaser membership is no longer active, checked atomically under the membership lock. Bind control authority to an immutable membership incarnation as well as account/adult; revocation ends that incarnation. Recommendation: recovery reveals the orphaned purchase permanently with explicit confirmation and an audit record; it does not permit an owner to inspect or assume an active member's surprise. Removing oneself and rejoining does not reset lifecycle state. A returning account receives a new membership incarnation and cannot automatically regain old control privileges; orphaned controls remain eligible for explicit permanent-reveal recovery. This also prevents relinking an account/adult from bypassing disclosure permissions. Owners can remove members, so this is a guard against accidental administrative disclosure, not protection against a determined owner who removes someone to invoke recovery; that limitation follows the agreed threat model.

Only purchases may start concealment. Related refunds retain their financial effect; when linked to a concealed purchase, their identifying presentation inherits its masking so refund descriptions/previews do not reveal the purchase. Persist this dependency in the separate control store atomically when a purchase is concealed or a refund is linked/imported. Ordinary refund unlinking, relinking, deletion/reintroduction and financial snapshot recovery cannot remove it. The dependency lasts until the parent is effectively revealed; there is no separate detach workflow initially. A refund with multiple retained dependencies stays masked until all are revealed; full identifying visibility requires the viewer to control every still-concealed dependency. They cannot independently reveal the parent. Ambiguous/unlinked refunds remain normal unless reliably linked; explain this limitation. No controls for card payments.

## Presentation, search and exports

Other members see “Surprise purchase”, amount, date, purchaser and assigned pot, including split allocations. The purchaser sees full details. Hide merchant, description, references, notes, imported category text and other identifying text across lists, previews, search snippets/results, reports, exports, notices, accessibility labels and historical recovery views. Search must not match concealed identifying text for another viewer. Related rules/suggestions must not surface identifying merchant text derived from the hidden purchase.

Use one viewer-aware projection for these surfaces; calculations consume the unchanged financial model. Never blank source fields to implement masking. Financial totals, balances, budgets, imports, sorting amounts and deduplication remain unchanged. A pot name, amount or date may itself give a clue; this is accepted financial transparency.

Exports for another viewer use the masked projection, including identifiers that embed descriptions. Assign a persisted opaque route/export alias alongside control metadata, without replacing the transaction's existing ID. Generate links and UI identifiers for masked transactions using that alias; resolve it within an authorised household. Accept historical raw-ID deep links for compatibility, then replace the URL with the safe alias before rendering. Previously shared URLs and browser history cannot be recalled. Do not expose raw document backup/download as an ordinary export that bypasses this rule. The purchaser's export may show their own purchase details, while masking other purchasers' surprises. Source Amex files, previously downloaded exports and information already seen cannot be recalled. Browser/network inspection can access raw financial JSON in this initial architecture; document that limitation plainly. General client logs and telemetry should not capture financial payloads or invite tokens.

## Atomic import review

Extend the existing upload flow: parse and preview locally without calling shared `setDocument`; confirm attribution, let the signed-in purchaser select their own surprises/schedules, then publish the resulting financial document and new controls in one server transaction. No shared staging table, second approval process or separate import system. Cancellation discards the unpublished review. Retrying uses the same idempotency identifier.

The server validates every control against the submitted transaction, authenticated adult link and existing permanent state. Any financial/control failure rolls back the entire import. Duplicate rows retain existing controls unchanged. A stale budget revision returns a conflict; recompute the import against current data, retain review choices only for matching stable IDs and revalidate before confirmation. No transient unmasked publication. Concurrent importers cannot overwrite each other's controls.

If someone imports another adult's purchases, those purchases are normally visible; only that adult can conceal them later. Previously published purchases may be concealed with a warning that others may already have seen them. Later disclosure can never be undone by reimport, draft replay or snapshot recovery.

## Migration and cutover safety

Inventory actual schema and data before deployment: establish whether `budgets`, legacy `households`, or local documents hold authoritative information. Never merge same-user rows automatically or treat a legacy version as an empty replacement. Unreadable/ambiguous records require recovery and explicit resolution before cutover.

Use additive new ownership/membership structures and a new household-owned budget storage boundary. Backfill one household/owner per authoritative user budget with an auditable source-to-household mapping and exact document/revision preservation. Source rows remain preserved and read-only at cutover. Existing adult links require explicit confirmation, independently of financial ownership. Default timezone is proposed as Europe/London for this household, confirmed before scheduling surprises.

Backfill alone is not a live cutover: the current client continues writing user-owned rows. Deployment must establish a write freeze or equivalent locked final reconciliation, verify copied revisions/content, then switch the client and disable legacy writes before inviting members. Reject old-client writes with an upgrade message. Avoid dual independently writable copies. No migration is to be deployed to production in the current work.

Reconcile old per-user pending drafts explicitly into the mapped household; do not blindly replay them. Preserve originals until successful adoption. Existing local-only data is not automatically imported. Preserve all adult/account/pot/transaction IDs, ticks, month history and deep links. New household context must not invalidate old transaction links; resolve within the selected authorised household and prompt only if ambiguous.

Before shared writes, rollback can return to the preserved legacy source. After shared writes, an old user-only application is not a safe rollback target: retain the shared store, restore compatible code or use a separately rehearsed recovery/export process that preserves memberships, controls and permanent disclosure. Never restore an older control snapshot over a disclosure that has already taken effect.

## Acceptance evidence required before release

- Database migration fixtures: current/legacy versions, both old tables populated, malformed data, empty documents, unlinked adults and pending drafts; exact preservation and repeat-safe backfill.
- Real database security tests: anonymous/outsider denial, owner/member capabilities, direct-write denial, role escalation, final-owner races, revoked membership, account deletion, invitation replay/wrong email/expiry/concurrent acceptance and adult-link uniqueness.
- Surprise tests: wrong purchaser/importer, unknown attribution, reattribution transfer, former-member-only recovery, manual/scheduled permanence, deadline races, timezone changes, reimports, deleted/reintroduced IDs and conflict restoration.
- Atomicity/concurrency tests: failed controls roll back imports, duplicate retries, two imports, stale financial/control revisions, membership removal during writes, dirty refresh and reconnect.
- Projection tests: search, reports, exports, raw-ID leakage, linked refunds, accessibility and historical views; amount/date/purchaser/pot and all domain calculations remain unchanged.
- Identity tests: old device values cannot change authenticated identity or reveal surprises; adult viewing filters and existing deep links still work.
- Synthetic two-account browser checks at 1440×900 and 375×812, plus repository checks, when implementation is authorised. These are design acceptance requirements, not tests run for this document.

## Recommendations requiring approval with this design

The user has agreed the core product behaviour and selected approach. Additional recommendations here are multiple-household-safe storage with a minimal chooser, seven-day member invitations, explicit account/adult linking, fixed schedule instants across timezone changes, permanent reveal for former-member recovery, linked-refund masking, authenticated-only new concealment, and immediate prior financial-version recovery. These keep exceptional cases explicit without introducing a general approval workflow. Detailed SQL names, error wording and library choices are left to implementation planning after approval.
