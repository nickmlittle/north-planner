import type { BudgetDocument } from './budgetDocument'
import { statementSummary } from './cardStatements'
import { addDays, cardTracker, closeDateFor, firstDayOf, monthOf, shiftMonth, statementKey } from './cardTracker'
import type { HomeTarget } from './householdState'
import { resolveBudget, type BudgetDestination } from './monthlyBudget'
import { planChanges } from './planChanges'
import { billsAhead, renewalsInView } from './recurringBills'
import { moneyArrives } from './workingDays'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'

/**
 * Home's Coming up sheet (audit 9, D8): the next 45 days by date. Statement close dates ("£649.23 so far", or
 * "Tomorrow"), each salary's payday ("Ada's pay arrives · December's money"), due dates of statements, next month's
 * plan only when it changes (counted as What's changed counts it), and the recurring bills in the next 7 days, less a
 * renewal Home is already asking about.
 */

export type Upcoming = { key: string; date: string; title: string; meta?: string; target?: HomeTarget }

/** How far ahead Coming up looks. */
export const COMING_UP_DAYS = 45

const pounds = (pence: number) => formatGBP(pence / 100)
const monthName = (month: string) => formatMonth(month).split(' ')[0]!
const plural = (count: number, word: string) => `${count} ${count === 1 ? word : `${word}s`}`
const statementName = (closeDate: string) => `${monthName(closeDate.slice(0, 7))} statement`

export function comingUp(document: BudgetDocument, today: string, nameDestination: (destination: BudgetDestination) => string = () => 'Pot'): Upcoming[] {
  const tracker = cardTracker(document)
  const adults = document.household.adults
  const name = (personId: string) => adults.find(person => person.id === personId)?.name ?? 'Someone'
  const shortName = (destination: BudgetDestination) => nameDestination(destination).split(' · ')[0]!
  const rows: Upcoming[] = []
  const until = addDays(today, COMING_UP_DAYS)
  const within = (date: string) => date >= today && date <= until
  for (const card of tracker.cards) {
    const close = closeDateFor(today, card.closeDay)
    const key = statementKey(card.id, close)
    const summary = statementSummary(document, key, today)
    const soFar = summary?.totalPence ? `${pounds(summary.totalPence)} so far` : undefined
    if (within(close)) rows.push({ key: `closes:${key}`, date: close, title: `${statementName(close)} closes`, meta: close === addDays(today, 1) ? ['Tomorrow', soFar].filter(Boolean).join(' · ') : soFar, target: { view: 'spending', section: 'sort' } })
    const due = addDays(close, card.dueDaysAfterClose)
    if (within(due)) rows.push({ key: `due:${key}`, date: due, title: `${statementName(close)} due`, target: { view: 'spending', section: 'statements', statementKey: key } })
  }
  for (const source of document.budget.incomeSources) {
    if (source.type !== 'employment' || !source.payday || !adults.some(person => person.id === source.personId)) continue
    for (const forMonth of [monthOf(today), shiftMonth(monthOf(today), 1), shiftMonth(monthOf(today), 2)]) {
      const date = moneyArrives(forMonth, source.payday)
      if (!within(date) || rows.some(row => row.key === `pay:${source.personId}:${forMonth}`)) continue
      rows.push({ key: `pay:${source.personId}:${forMonth}`, date, title: `${name(source.personId)}’s pay arrives`, meta: `${monthName(forMonth)}’s money`, target: { view: 'payday', month: forMonth } })
    }
  }
  // Next month's plan, counted as What's changed counts it (audit 9, §2.7): replaced items pair up and tidy-ups fold away.
  const next = shiftMonth(monthOf(today), 1)
  if (resolveBudget(document.budget, next).hasExplicitBudget && within(firstDayOf(next))) {
    const changes = planChanges(document, shiftMonth(next, -1), next)
    const names = [...changes.items.map(change => change.item.name), ...changes.income.map(row => `${name(row.personId)}’s ${row.name}`)]
    if (names.length) rows.push({ key: `budget:${next}`, date: firstDayOf(next), title: `${monthName(next)} plan: ${plural(names.length, 'change')}`,
      meta: [...names.slice(0, 3), ...names.length > 3 ? [`${names.length - 3} more`] : []].join(', '), target: { view: 'plan', month: next, whatsChanged: true } })
  }
  // Bills in the next 7 days, less a renewal already asking on Home.
  const paidBy = (bill: { paidBy: 'direct-debit' | 'card'; cardId?: string }, tracked: boolean) => bill.paidBy === 'direct-debit' ? 'Direct debit'
    : tracked ? `Card · ${tracker.cards.find(row => row.id === bill.cardId)?.name ?? 'card'}` : 'Card'
  const asking = new Set(renewalsInView(document, today).filter(row => !row.answered).map(row => `${row.item.id}:${row.date}`))
  for (const bill of billsAhead(document, today)) {
    if (asking.has(`${bill.itemId}:${bill.date}`)) continue
    rows.push({ key: `bill:${bill.itemId}:${bill.date}`, date: bill.date, title: `${bill.name} · ${pounds(bill.amountPence)}`, meta: `${paidBy(bill, bill.tracked)} · ${shortName(bill.destination)}`,
      ...bill.destination.kind === 'pot' ? { target: { view: 'month' as const, month: monthOf(bill.date), potId: bill.destination.potId } } : {} })
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key))
}
