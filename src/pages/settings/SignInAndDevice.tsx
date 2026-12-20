import { Check } from 'lucide-react'
import type { BudgetDocument } from '../../domain/budgetDocument'
import { statusMark } from '../../components/saveStatus'
import { OnThisDevice } from './OnThisDevice'
import { savedWords } from './signedIn'
import { useSharedEditing } from '../../state/sharedEditing'
import { SharedDrafts } from '../../components/SharedBudgetRecovery'

/**
 * Settings › Sign-in and this device: the save status, the account with Sign out, and whose this device is.
 * Signing in, and choosing a version after a conflict, happen before the app opens (App).
 */
export function SignInAndDevice({ document, status, warning, email, onSignOut }: {
  document: Pick<BudgetDocument, 'household'>
  status: string
  warning: string
  email?: string
  onSignOut?: () => void
}) {
  const saved = savedWords(status, warning, !!onSignOut)
  const shared = useSharedEditing()
  const name = (id: string) => document.household.adults.find(adult => adult.id === id)?.name.trim() || 'Unnamed adult'
  return <div className="settings-sign-in">
    <p className="settings-save-status">{saved === 'Saved' || saved === 'Saved on this device' ? <Check aria-hidden="true"/> : <span aria-hidden="true">{statusMark(saved)}</span>}{saved}</p>
    {warning && <p role="alert" className="settings-save-warning">{warning}</p>}
    {onSignOut && <div className="settings-signed-in"><p>{email ?? 'Signed in'}</p><button type="button" className="button button--outline" onClick={onSignOut}>Sign out</button></div>}
    {shared && <div className="settings-signed-in"><p>Signed in as {name(shared.adultId)}</p><p>Household members: {new Intl.ListFormat('en-GB').format(shared.activeAdultIds.map(name))}</p></div>}
    <SharedDrafts/>
    <OnThisDevice document={document}/>
  </div>
}
