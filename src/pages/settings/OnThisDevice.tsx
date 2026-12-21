import type { BudgetDocument } from '../../domain/budgetDocument'
import { Segmented } from '../../components/ui'
import { useSharedEditing } from '../../state/sharedEditing'
import { devicePerson, rememberTransferPerson, useStoredTransferPerson } from '../../state/transferPerson'

/**
 * Settings › Sign-in and this device › On this device: whose this device is, for local-only use (`north.transferPerson`).
 * Home shows "You" and your tasks first, the nav badge counts yours, and Payday shows your moves. Unset is Both of us
 * (Payday asks who's sending). Signed in, the account decides, so this isn't shown; with one adult there's nothing to choose.
 */
export function OnThisDevice({ document }: { document: Pick<BudgetDocument, 'household'> }) {
  const adults = document.household.adults
  const stored = useStoredTransferPerson()
  const signedIn = useSharedEditing()?.adultId
  // Signed in, Home follows the account, so there's no device choice to make.
  if (adults.length < 2 || signedIn) return null
  const value = devicePerson(stored, adults.map(adult => adult.id))
  return <section className="settings-on-device" aria-labelledby="on-device-heading">
    <h2 id="on-device-heading">On this device</h2>
    <p>Home shows your tasks first, marked You, and its badge counts yours. Payday shows your moves.</p>
    <Segmented label="On this device" value={value} onChange={rememberTransferPerson}
      options={[...adults.map(adult => ({ value: adult.id, label: adult.name })), { value: 'both', label: 'Both of us' }]}/>
  </section>
}
