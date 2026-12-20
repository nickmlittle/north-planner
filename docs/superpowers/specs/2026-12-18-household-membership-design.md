# Shared household and accounts

## Goal

Ada and Ben each sign in with their own account and open the same North budget. They can use Home, Plan, Payday, Spending and the other budget screens as usual. Either person can save a change. If their edits overlap, the saved budget stays intact and the other person's draft stays available to reapply.

The first release supports one shared household with two pre-linked adults. North keeps the existing v3 financial document, domain calculations, saved history, stable IDs, Payday tick keys and budget deep links. The household owns the budget.

## Accounts and access

- Reuse the existing sign-in flow. Provision the two memberships in a controlled administrative step after confirming each account's verified email and explicitly matching it to the existing adult record. Use the auth user ID and membership ID for access. Device preferences, email-name heuristics and financial account ownership carry no authority.
- Both members can read and edit the complete household budget. Keep the existing owner and member roles, administrative revocation and protection for the final owner. Revoking access preserves the adult record and its financial references. A renewed membership has a new ID. Shared Settings allows renaming a linked adult and leaves removal or relinking to explicit administrative recovery, including after revocation.
- The deployed client uses a server-side assignment to route the two enrolled accounts to the shared household. An active assignment identifies the destination independently of active membership, so a revoked or temporarily unavailable account stays on the access screen. Only a confirmed absence of an active assignment permits the per-user route. An uncertain assignment lookup shows a retryable loading error. Active membership and household activation are checked independently on every shared budget request. Local-only mode continues through its usual storage path.
- Keep adult views and existing device preferences available for navigating the budget. Show the signed-in adult separately in Settings. Authentication, membership checks and server save attribution use the signed-in account regardless of the current view. Where North records who ticked or confirmed an action, new shared entries use the adult linked to that account. The person responsible for a payment or transfer is still part of the financial record. Preserve historical attribution and tick keys.
- Self-serve invitations, household selection, membership management screens, automated identity preferences, surprise-purchase controls, changes to Amex import and a normalised financial schema are outside this release.

## Screen flow

**Sign in.** A signed-in member opens the shared budget at the requested route, or Home when no route was requested. Keep a validated North route through sign-in and resolve its IDs only after authorising the household. The account loading state stays visible until access and the budget have been checked.

**Budget screens.** Reuse the existing save-status area. Healthy states are “Saving…” and “Saved”. When offline with a durable pending draft, show “Changes saved on this device”. If a local draft could not be stored, show “Changes are only in this tab” and keep the draft in memory. A connection error offers “Try again”.

```text
Home                                      Ben ▾
                                           Saved

[Existing Home content]
```

**Settings → Sign-in and this device.** Reuse the existing Settings section. Show the linked adult and household members with “Refresh budget” and “Sign out”. Opening the app loads the current budget. Refresh first checks access and then loads the current revision. While an editor is holding input based on an earlier revision, preserve that input and its base. Defer applying a refresh until the editor closes, or treat a stale submission as a conflict. Apply the same rule to actions that use earlier displayed figures, such as correcting a balance in Check pots. Check the source revision and local edit version when the action runs. Apply an action to the current draft only when its inputs still match or the action can safely operate on the current state. Otherwise preserve the proposed change for review.

```text
Sign-in and this device

Signed in as Ben
Household members    Ada and Ben

[Refresh budget]   [Sign out]
```

**Save conflict.** When a save's base revision is stale, suspend saves of that draft and keep the draft and latest saved budget separate. “Open latest budget” resumes editing the shared version and leaves the draft available from Settings. “View my draft” opens a read-only preview of affected sections. Use the draft's original values to identify additions, removals and edits, including notes, allocations and ticks, so the person can refer to their work and reapply it. Label the preview clearly and keep editing actions out of it. A recovered draft stays available until explicitly discarded. Any reapplied changes are an ordinary save against the version the person opened. Show the saved-on-device message only after durable storage succeeds.

```text
The shared budget changed

Your draft is saved on this device.
Open the latest budget to continue editing.

[Open latest budget]   [View my draft]
```

**Access unavailable.** On denied access, clear the budget and recovery view. Show “This household is unavailable” with “Check access again” and “Sign out”. Checking again resolves a fresh membership. A temporary connection failure uses a separate message. Sign-out and account changes clear budget-derived title, page state and navigation payloads. A token refresh for the same session keeps the editor in place. Budget information used by Back navigation stays within the session that produced it.

## Saving and recovery

Use the household-owned v3 document as the unit of persistence. The signed-in member reads a consistent snapshot of the current document and revision, with the prior version retained by the backend for recovery. An authorised save sends the household ID, originating membership ID, expected revision and request ID. The server checks the originating membership under the household lock and compares the revision before saving. It writes the new revision, displaced version and retry receipt atomically. A stale save leaves the stored version unchanged.

The client reads and writes financial documents through the authorised household operations. Direct candidate-budget access is closed to browser roles. Reads check the active membership identity and activation within the snapshot. Writes and receipt replay check both under the existing lock. The server validates the financial document against the full supported application contract, including existing IDs and links to household adults. Administrative credentials stay outside the browser.

Store durable drafts per authenticated user, household, membership and editor. Preserve the base revision, enough original values to describe the person's edits, and the exact submitted attempt. Store the attempt before sending it. If local storage fails, keep the draft in memory and offer retry of local storage before sending. A second tab gets its own draft. Opening a recovered draft is a review action. Other editor drafts stay available when one editor saves or discards its own copy. A previous membership's draft remains inaccessible from a new membership.

If a response is lost, preserve the request ID, base revision and submitted document. Retry that exact attempt before attempting a later edit. On reload, require an explicit retry when the last result is uncertain. After a receipt resolves the attempt, load the latest budget and compare it to any later local edit. An exact retry can acknowledge an older revision, so that acknowledgement alone cannot establish the current budget. Preserve a later edit as a conflict if another save has moved the budget since its base. A malformed acknowledgement is an uncertain result.

Recheck access on app resume or reconnect before retrying a shared operation. The access check can run independently of loading new financial data into an open form. A late refresh cannot roll back an acknowledged save or replace a dirty draft. Ignore deferred responses after sign-out, loss of access or a session change. Conflict recovery uses the saved draft preview and ordinary editing. Whole-budget replacement, automatic merging, background financial refresh and a previous-version restore screen are outside this release.

## Production cutover

1. Inventory the live stores and identify the one authoritative source, including any pending legacy drafts. Resolve ambiguous copies and review outstanding drafts with their owner before cutover. Provision the household and verified account links. Keep an exact recoverable copy of the source document, revision and mapping.
2. Before activation, verify that the candidate passes the same supported v3 validation as North's decoder, and that every shared write enforces that contract. Have both members update and close older app sessions before the switch. Rehearse with a cached old build and a preloaded session, including recovery of a last-moment draft.
3. In one database transaction, serialise with all applicable legacy writers, reconcile the candidate to the final locked source revision, verify its document and revision, block legacy reads and writes for the affected accounts, and activate the shared budget and client routing assignment together. Legacy calls must return an explicit upgrade error so an old client cannot reopen the frozen budget or treat it as empty. A failure rolls back the switch and leaves the legacy path available. Source data stays available to authorised operators for recovery.
4. With both sign-ins, verify the same budget, a normal save from each account, and the preserved history, links and Payday ticks. Rehearse recovery before release. An already open offline copy may continue to show the last loaded data until that session reconnects or closes. Its writes must fail after cutover. Before the switch, both members confirm their old app shows no unsaved changes. A rejected legacy draft stays in that browser's storage. The new app has no recovery screen for it. Once shared edits exist, recovery must preserve those newer edits before reopening any legacy path.

Production cutover requires separate approval. Development and acceptance use synthetic accounts and data on the isolated North origin and dedicated local Supabase stack.

## Release checks

| Area | Evidence |
| --- | --- |
| Account and access | Separate verified sign-ins open the same existing budget. Unenrolled users use their usual storage. Anonymous users, outsiders, disabled households and revoked memberships cannot read or write shared data. An old draft cannot be submitted under a renewed membership. Access loss and account changes clear previously rendered data, including after Back. |
| Editing and recovery | Two saves from the same revision preserve the winning save and the other draft. A form opened before someone else's save cannot overwrite that newer change. Reload, lost acknowledgements and two tabs preserve unsaved edits. Manual refresh and retry have distinct outcomes for connection failure and denied access. Switching adult views leaves new confirmation attribution tied to the signed-in adult. |
| Budget continuity | Document content, revision, history, stable identifiers, month links, Payday ticks and financial calculations survive cutover. Existing local-only and per-user paths keep working. |
| Production rehearsal | Real PostgreSQL access and race checks cover activation, validation, revocation, stale saves and exact retries. The cutover rehearsal covers a legacy write that lands before reconciliation, a write rejected after the switch, and rollback on failure. |
| Browser and repository | Exercise both synthetic sign-ins at 1440×900 and 375×812 through normal sign-in and budget routes. Confirm the save, conflict preview and unavailable states fit both viewports. Run the repository checks. |

[North development and browser setup](../../../README.md) · [Household database foundation](../reports/2026-12-18-household-foundation.md) · [Shared persistence contract](../reports/2026-12-18-shared-persistence-backend.md)
