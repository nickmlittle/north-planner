import type { AccountTypeId } from './accountTypes'

/** `automatic`: North asks the provider. `on-the-computer`: a file is uploaded. `typed`: someone types the balance. */
export type Way = 'automatic' | 'on-the-computer' | 'typed'

/** What a provider offers. Screens read this and never check which provider it is. */
export type ProviderInfo = {
  id: string
  name: string
  way: Way
  accountTypes: AccountTypeId[]
  pots: boolean
  transactions: boolean
  /** It says what an account is worth, not only what is in it. */
  valuations: boolean
  /** Its access would also let an app move money between the person's own account and its pots. North doesn't yet. */
  movesPots?: true
  /** How long its access lasts before the person has to approve it again. */
  approvalLastsDays?: number
}

const PROVIDERS: ProviderInfo[] = [
  { id: 'monzo', name: 'Monzo', way: 'automatic', accountTypes: ['current-account'], pots: true, transactions: true, valuations: false, movesPots: true, approvalLastsDays: 90 },
  { id: 'amex', name: 'Amex', way: 'on-the-computer', accountTypes: ['credit-card'], pots: false, transactions: true, valuations: false },
  // For rehearsing. The server knows it only when a secret turns it on, which production never sets.
  { id: 'made-up', name: 'Made-up bank', way: 'automatic', accountTypes: ['current-account', 'stocks-shares-isa'], pots: true, transactions: true, valuations: true, movesPots: true, approvalLastsDays: 90 },
]

/** By ID, or by the name an account has for its provider. One North doesn't know is kept up to date by typing. */
export function providerFor(value: string): ProviderInfo {
  const key = value.trim().toLowerCase()
  return PROVIDERS.find(row => row.id === key || row.name.toLowerCase() === key)
    ?? { id: 'typed', name: value.trim(), way: 'typed', accountTypes: [], pots: false, transactions: false, valuations: false }
}

/** The providers a build offers to connect, from a comma-separated setting. None unless it names some. */
export function connectable(setting: string | undefined): ProviderInfo[] {
  const named = (setting ?? '').split(',').map(row => row.trim())
  return PROVIDERS.filter(row => row.way === 'automatic' && named.includes(row.id))
}
