/** The household and bank the one-update drawings show, on Thursday 17 December 2026. */
import type { AccountRows, AccountConnection } from '../state/accountsApi'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { ImportRecord } from '../domain/cardTracker'
import { baselineDocument } from './baseline'

export const TODAY = '2026-12-17'
/** A time on the device's clock, "09:12" today or "16/12 21:05". */
export const at = (when: string, seconds = 0) => {
  const [, day, month, hour, minute] = /^(?:(\d\d)\/(\d\d) )?(\d\d):(\d\d)$/.exec(when)!
  return new Date(2026, Number(month ?? 12) - 1, Number(day ?? 17), Number(hour), Number(minute), seconds)
}
export const iso = (when: string) => at(when).toISOString()
export const upload = (when: string, added = 3): ImportRecord => ({ at: iso(when), cardId: 'amex', fileName: 'activity.xlsx', statementKey: 'amex:2026-12-24', rows: added, added, skipped: 0, sortedByRules: 0, latestDate: '2026-11-08', matchesSummary: true })

/** The drawings' household: a joint Amex, Monzo for both and for Ada, Ada's savings at Chase, and what Ben spends at Nationwide. */
export function household({ uploaded = '16/12 21:05', chase = '09/11 18:40', nationwide = '28/11 10:05', added = 3 }: { uploaded?: string; chase?: string; nationwide?: string; added?: number } = {}): BudgetDocument {
  const document = baselineDocument()
  const account = (id: string, provider: string, ownerPersonIds: string[]) => Object.assign(document.budget.accounts.find(row => row.id === id)!, { provider, ownerPersonIds })
  account('ada', 'Monzo', ['ada'])
  account('saving', 'Chase', ['ada']).accountTypeId = 'savings-account'
  const { pots } = document.card!
  pots.emergency = { ...pots.emergency, checkedBalance: { pence: 240000, at: iso(chase) } }
  pots['ben-spend'] = { ...pots['ben-spend'], checkedBalance: { pence: 24640, at: iso(nationwide) } }
  document.card!.imports = [upload(uploaded, added)]
  return document
}

/** What the server has: the joint pots and Ada's, linked through one connection of Ada's. No code names the provider. */
export function accountRows(more: Partial<AccountConnection> = {}, provider = 'made-up'): AccountRows {
  const pot = (potId: string, accountId: string) => ({ id: `source-${potId}`, accountId, provider, ownerAdultId: 'ada', closed: false, spentFromDirectly: false, unexplainedPence: 0, northPotId: potId, countsFrom: '2026-11-01T09:00:00.000Z', movedBeforePence: 0, heldAtStartPence: 0 })
  const account = (id: string, joint: boolean) => ({ id, provider, connectionId: 'of-ada', kind: 'current' as const, currency: 'GBP', joint, closed: false, ownerAdultId: 'ada' })
  return {
    connections: [{ id: 'of-ada', membershipId: 'membership-1', adultId: 'ada', provider, state: 'active', signedIn: true, lastGoodUpdateAt: iso('09:12'), ...more }],
    accounts: [account('joint', true), account('own', false)],
    pots: [...['bills', 'groceries', 'holidays', 'amex-pot'].map(id => pot(id, 'joint')), pot('ada-spend', 'own')], readings: [], moves: [],
  }
}
