import type { BudgetDocument } from '../domain/budgetDocument'
import { leftByDestination, monthSpending, paceIfPlaced, potName, potSettings } from '../domain/cardSpending'
import { destinationKey, type CardTransaction } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { potBalance } from '../domain/potBalances'
import { potKind } from '../domain/potKinds'
import { impactText, impactTone, optionPaceText } from '../formatting/paceLabels'

/**
 * Pace where you sort: each option's "£130.00 left · £110 ahead" and the impact line before
 * placing, in a transaction's full panel.
 */

export type PickerPace = { text: string; tone?: 'warning' | 'critical' }

/** Each pot's suffix in the picker, against the transaction's month, toned when ahead or over. Accounts have none. */
export function pickerPace(document: BudgetDocument, month: string, today: string): (destination: BudgetDestination) => PickerPace {
  const rows = new Map(monthSpending(document, month, today).rows.map(row => [row.key, row]))
  const left = leftByDestination(document, month)
  return destination => {
    if (destination.kind === 'account') return { text: '' }
    const key = destinationKey(destination)
    const row = rows.get(key)
    const kind = potKind(document, destination.potId)
    if (kind === 'saving') return { text: 'Saving' }
    if (potSettings(document, destination.potId).carriesOver) return { text: optionPaceText(row, potBalance(document, destination.potId, today).freePence) }
    if (row) return { text: optionPaceText(row), ...row.status === 'over' ? { tone: 'critical' } : row.status === 'ahead' ? { tone: 'warning' } : {} }
    // Not on the month's list: nothing spent yet and no pace, so Left is what's planned.
    const pence = left.get(key)
    return { text: pence ? optionPaceText({ destination, status: 'left', leftPence: pence, carriesOver: false }) : 'nothing planned' }
  }
}

/**
 * What placing `transaction` in `destination` would do: the impact line and its tone.
 * They name the pot alone ("Groceries: On track → £110 ahead"), as Month does: the picker already shows whose it is.
 */
export function placeImpact(document: BudgetDocument, transaction: CardTransaction, destination: BudgetDestination, today: string): { text: string; tone?: 'warning' | 'critical' } {
  const impact = paceIfPlaced(document, transaction, destination, today)
  const name = potName(document.budget.pots, destination) ?? ''
  const tone = impactTone(impact)
  const text = impactText(name, impact)
  return { text, ...tone && text ? { tone } : {} }
}
