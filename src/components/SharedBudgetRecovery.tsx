import { useContext, useState } from 'react'
import type { HouseholdBudgetDraft } from '../state/householdBudgetDraft'
import { SharedRecoveryContext, type SharedRecovery } from '../state/sharedRecovery'
import type { OpenLatestResult } from '../state/useSharedHouseholdBudget'
import { draftChanges } from './draftChanges'
import { ConfirmDialog } from './ConfirmDialog'
import { ModalDialog } from './ModalDialog'
import { Notice } from './ui'

const openFailures: Record<Exclude<OpenLatestResult, 'opened'>, string> = {
  'not-stored': 'North couldn’t store your draft on this device, so it’s still open here.',
  failed: 'North couldn’t load the latest budget. Check your connection, then try again.',
}

/** One draft, read only: what it changed from the budget it started on. */
function DraftPreview({ draft, onDiscard, onClose }: { draft: HouseholdBudgetDraft; onDiscard: () => void; onClose: () => void }) {
  const sections = draftChanges(draft.base.document, draft.document)
  return <ModalDialog title="Your draft" onClose={onClose} className="north-foundation" footer={<>
    <button type="button" className="button button--quiet" onClick={onDiscard}>Discard draft</button>
    <button type="button" className="button button--primary" data-autofocus onClick={onClose}>Close draft</button>
  </>}>
    <p className="note">Read only. These are the changes made in this draft, compared with the budget it started from. To use one, make it again in the latest budget.</p>
    {draft.attempt && <p className="note">North doesn’t know yet whether these changes reached the shared budget.</p>}
    {sections.length ? sections.map(section => <section key={section.title} aria-label={section.title}>
      <h3>{section.title}</h3>
      {section.changes.map((change, index) => <p key={index}><strong>{change.kind}: {change.label}</strong>{change.detail && <><br/>{change.detail}</>}</p>)}
    </section>) : <p>No changes to show.</p>}
  </ModalDialog>
}

/** Viewing and discarding drafts, shared by the notice and the Settings list. */
function useDraftDialogs(recovery: SharedRecovery | null) {
  const [viewing, setViewing] = useState<string | null>(null)
  const [discarding, setDiscarding] = useState<{ id: string; versionId: string; open: boolean } | null>(null)
  const [failed, setFailed] = useState(false)
  const draft = recovery?.drafts.find(row => row.id === viewing)
  const discard = (row: HouseholdBudgetDraft) => { setViewing(null); setFailed(false); setDiscarding({ id: row.id, versionId: row.versionId, open: row.id === recovery?.heldDraftId }) }
  const dialogs = <>
    {draft && <DraftPreview draft={draft} onDiscard={() => discard(draft)} onClose={() => setViewing(null)}/>}
    {discarding && <ConfirmDialog title="Discard this draft?" confirmLabel="Discard draft" cancelLabel="Keep draft" onCancel={() => setDiscarding(null)} onConfirm={() => {
      setDiscarding(null)
      void recovery?.discardDraft(discarding.id, discarding.versionId).then(done => setFailed(!done))
    }}><p>Its changes will be lost. The shared budget stays as it is.{discarding.open && ' North will show the latest budget.'}</p></ConfirmDialog>}
  </>
  return { view: setViewing, discard, dialogs, failed }
}

/** A save that hasn't happened, on every screen, with the ways out. */
export function SharedBudgetNotice() {
  const recovery = useContext(SharedRecoveryContext)
  const [outcome, setOutcome] = useState<OpenLatestResult>('opened')
  const { view, dialogs, failed } = useDraftDialogs(recovery)
  if (!recovery) return null
  const { save, localOnly, problem, heldDraftId } = recovery
  const conflict = save === 'conflict'
  const stuck = conflict || save === 'uncertain' || save === 'rejected' || localOnly || (!!problem && save !== 'saved')
  const where = localOnly ? 'Changes are only in this tab. Keep it open.' : 'Your changes are saved on this device, not yet in the shared budget. Check your connection, then try again.'
  const text = conflict ? `The shared budget changed, so your changes aren’t in it. ${localOnly ? 'Your draft is only in this tab. Keep it open.' : 'Your draft is saved on this device.'}`
    : save === 'rejected' && !localOnly ? 'North couldn’t accept this change, so it isn’t saved.' : where
  return <>
    {stuck && <div className="north-foundation"><Notice tone="critical" actions={<>
      {!conflict && (save !== 'rejected' || localOnly) && <button type="button" className="button button--outline" onClick={() => { setOutcome('opened'); void recovery.retry() }}>Try again</button>}
      {(conflict || save === 'uncertain' || save === 'rejected') && <button type="button" className={`button button--${save === 'uncertain' ? 'quiet' : 'outline'}`} onClick={() => { setOutcome('opened'); void recovery.openLatest().then(setOutcome) }}>Open latest budget</button>}
      {conflict && heldDraftId && <button type="button" className="button button--quiet" onClick={() => view(heldDraftId)}>View my draft</button>}
    </>}>
      {text}{outcome !== 'opened' && ` ${openFailures[outcome]}`}{failed && ' North couldn’t discard that draft. Try again.'}
    </Notice></div>}
    {dialogs}
  </>
}

/** Settings: ask for the latest budget, and the drafts kept on this device. */
export function SharedDrafts() {
  const recovery = useContext(SharedRecoveryContext)
  const [busy, setBusy] = useState(false)
  const { view, discard, dialogs, failed } = useDraftDialogs(recovery)
  if (!recovery) return null
  const { drafts, heldDraftId, draftsUnreadable, problem } = recovery
  const refresh = () => { setBusy(true); void recovery.refresh().finally(() => setBusy(false)) }
  return <div>
    <p><button type="button" className="button button--outline" disabled={busy} onClick={refresh}>Refresh budget</button></p>
    {problem && <p role="status">North couldn’t reach the shared budget. Check your connection, then try again.</p>}
    {drafts.length > 0 && <>
      <h3>Drafts</h3>
      <p className="note">Changes kept on this device that aren’t in the shared budget.</p>
      <ul>{drafts.map((draft, index) => <li key={draft.id}>
        <p>{draft.id === heldDraftId ? 'Open now' : `Draft ${index + 1}`}: {draftChanges(draft.base.document, draft.document).map(section => section.title).join(', ') || 'No changes'}</p>
        <button type="button" className="button button--quiet" aria-label={`View draft ${index + 1}`} onClick={() => view(draft.id)}>View</button>
        <button type="button" className="button button--quiet" aria-label={`Discard draft ${index + 1}`} onClick={() => discard(draft)}>Discard</button>
      </li>)}</ul>
    </>}
    {draftsUnreadable && <p role="status">North couldn’t read some drafts on this device.</p>}
    {failed && <p role="alert">North couldn’t discard that draft. Try again.</p>}
    {dialogs}
  </div>
}
