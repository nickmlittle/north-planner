import type { BudgetDocument } from '../domain/budgetDocument'
import { parseStatementKey } from '../domain/cardTracker'
import { HOUSEHOLD } from '../domain/personTransfers'
import { formatMonth } from '../formatting/month'
import { currentMonth, type NavigationState } from './navigation'

/**
 * The browser tab's title: "<Screen> · <Month> · North" where the screen follows the selected month,
 * "<Screen> · North" where it doesn't. Plan names a month only when it's an earlier one. A pot or bill page names itself: "Groceries · November 2026 · North".
 */
export function documentTitle(navigation: NavigationState, document: Pick<BudgetDocument, 'budget'>, setupComplete = true, thisMonth = currentMonth()): string {
  if (!setupComplete) return 'Set up · North'
  const month = formatMonth(navigation.month)
  if (navigation.view === 'flow') {
    const name = month.split(' ')[0]
    if (navigation.flow === 'pay') {
      const closeDate = navigation.statement ? parseStatementKey(navigation.statement)?.closeDate : undefined
      return closeDate ? `${formatMonth(closeDate.slice(0, 7)).split(' ')[0]} bill · North` : 'Pay · North'
    }
    if (navigation.flow === 'transfers') return navigation.person === HOUSEHOLD ? 'Joint pot moves · North' : 'Do my transfers · North'
    if (navigation.flow === 'update') return 'Update · North'
    if (navigation.flow === 'setup') return 'Connect a bank · North'
    return navigation.flow === 'payday' ? `Payday · ${name} · North` : navigation.flow === 'check' ? 'Check pots · North' : navigation.flow === 'questions' ? 'Your questions · North' : navigation.flow === 'explain' ? 'Moves to explain · North' : 'Sort · North'
  }
  if (navigation.view === 'plan') return navigation.month < thisMonth ? `Plan · ${month} · North` : 'Plan · North'
  if (navigation.view === 'spending') {
    const pot = navigation.pot ? document.budget.pots.find(row => row.id === navigation.pot)?.name : undefined
    return `${pot ?? 'Spending'} · ${month} · North`
  }
  return navigation.view === 'settings' ? 'Settings · North' : 'Home · North'
}
