/* eslint-disable react-refresh/only-export-components -- shared test harnesses, never hot-reloaded */
/** Helpers shared by Spending's test files. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { fireEvent, screen } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import type { SpendingTab as SpendingSection } from './Spending'
import { SpendingScreen } from './SpendingScreen'
import type { AppTarget } from '../state/targets'
import { Spending } from './Spending'
import type { SortSection } from '../domain/reviewFlow'

export const fixture = (name: string) => readFileSync(resolve(process.cwd(), 'docs/fixtures', name))

export function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' }]
  document.card = { ...emptyCardTracker(), cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }, { suffix: '41009', personId: 'ben' }] }] }
  return document
}

export const tx = (id: string, date: string, description: string, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description, merchant: description, amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: '2026-11-09T10:00:00Z', ...overrides,
})

export function Harness({ initial, onChange = () => {}, startView = 'sort', today = '2026-11-12', step = 'to-sort' }: { initial: BudgetDocument; onChange?: (document: BudgetDocument) => void; startView?: SpendingSection; today?: string; step?: SortSection }) {
  const [document, setDocument] = useState(initial)
  const [view, setView] = useState<SpendingSection>(startView)
  const [statement, setStatement] = useState<string | null>(null)
  // Sort is a flow with no tabs: the test's own link stands in for going to Spending › Amex's transactions.
  return <><button type="button" onClick={() => setView('transactions')}>Test: Transactions</button>
    <Spending sortSection={step} document={document} view={view} onSelectView={next => { setView(next); setStatement(null) }} onOpenCardSettings={() => {}} onOpenMonth={() => {}} statementKey={statement} onOpenStatement={key => { setStatement(key); setView('statements') }} today={today} setDocument={update => setDocument(current => { const next = typeof update === 'function' ? update(current) : update; onChange(next); return next })}/></>
}

export const toTransactions = () => fireEvent.click(screen.getByRole('button', { name: 'Test: Transactions' }))

/** Month's pots, a pot's page and Close <Month> (they moved from Spending's This month in audit 3 PR 06). */
export function MonthHarness({ initial, onChange = () => {}, today = '2026-11-12' }: { initial: BudgetDocument; onChange?: (document: BudgetDocument) => void; today?: string }) {
  const [document, setDocument] = useState(initial)
  const [month, setMonth] = useState(today.slice(0, 7))
  const [pot, setPot] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  // The Close flow and Spending › <Month> open each other (sections plan PR 12).
  const onOpenTarget = (target: AppTarget) => {
    if ('flow' in target && target.flow === 'close') { setMonth(target.month); setClosing(true) }
    if ('view' in target && target.view === 'spending' && target.month) { setMonth(target.month); setClosing(false) }
  }
  return <SpendingScreen document={document} month={month} onMonthChange={next => { setMonth(next); setPot(null); setClosing(false) }} potId={pot} onOpenPot={setPot} closing={closing} onOpenTarget={onOpenTarget} onSort={() => {}} today={today} setDocument={update => setDocument(current => { const next = typeof update === 'function' ? update(current) : update; onChange(next); return next })}/>
}

export function sortingHousehold(): BudgetDocument {
  const document = household()
  document.budget.accounts.push({ id: 'ada-own', name: 'Ada', provider: 'Starling', ownerPersonIds: ['ada'] })
  document.budget.pots.push({ id: 'treats', name: 'Treats', accountId: 'ada-own' }, { id: 'eating', name: 'Eating out', accountId: 'joint' })
  // A pot in one person's account defaults to Funded only; these tests are about pace, so Treats is Tracked.
  document.card!.pots = { ...document.card!.pots, treats: { kind: 'tracked' } }
  document.card!.transactions = [
    tx('old', '2026-10-02', 'TRAIN TICKETS ONLINE', 2000, { merchant: 'TRAIN TICKETS ONLINE', sort: { lines: [{ amountPence: 2000, destination: { kind: 'pot', potId: 'treats' } }], by: 'person', at: 'x' } }),
    tx('new', '2026-11-08', 'TRAIN TICKETS ONLINE', 11281, { merchant: 'TRAIN TICKETS ONLINE' }),
    tx('again', '2026-11-09', 'TRAIN TICKETS ONLINE', 900, { merchant: 'TRAIN TICKETS ONLINE' }),
    tx('grocer', '2026-11-07', 'GREEN GROCER LONDON', 4460, { merchant: 'GREEN GROCER', sort: { lines: [{ amountPence: 4460, destination: { kind: 'pot', potId: 'groceries' } }], by: 'rule', ruleId: 'r-grocer', at: 'x' } }),
  ]
  document.card!.rules = [{ id: 'r-grocer', contains: 'GREEN GROCER', destination: { kind: 'pot', potId: 'groceries' }, createdAt: 'x' }]
  return document
}

export function splitHousehold(): BudgetDocument {
  const document = sortingHousehold()
  document.budget.accounts.push({ id: 'ben-own', name: 'Ben', provider: 'Nationwide', ownerPersonIds: ['ben'] })
  document.budget.pots.push({ id: 'ben-treats', name: 'Treats', accountId: 'ben-own' })
  document.card!.pots = { ...document.card!.pots, 'ben-treats': { kind: 'tracked' } }
  document.budget.incomeSources = [
    { id: 'a', personId: 'ada', name: 'Pay', type: 'employment', baseAmountPence: 300000, changes: {} },
    { id: 'b', personId: 'ben', name: 'Pay', type: 'employment', baseAmountPence: 200000, changes: {} },
  ]
  return document
}

export function refundHousehold(): BudgetDocument {
  const document = splitHousehold()
  document.card!.transactions.push(
    tx('costco', '2026-10-24', 'COSTCO', 18640, { merchant: 'COSTCO', sort: { lines: [
      { amountPence: 12179, destination: { kind: 'pot', potId: 'groceries' } }, { amountPence: 3250, destination: { kind: 'pot', potId: 'treats' }, item: 'Skincare' },
      { amountPence: 1712, destination: { kind: 'pot', potId: 'eating' }, item: 'Screenwash' }, { amountPence: 1499, destination: { kind: 'pot', potId: 'ben-treats' }, item: 'Running socks' },
    ], by: 'person', at: 'x' } }),
    tx('costco-refund', '2026-11-06', 'COSTCO', -1000, { merchant: 'COSTCO', refundOf: { transactionId: 'costco' } }),
    tx('shop', '2026-10-20', 'BOOK NOOK', 3000, { merchant: 'BOOK NOOK', sort: { lines: [{ amountPence: 3000, destination: { kind: 'pot', potId: 'treats' } }], by: 'person', at: 'x' } }),
    tx('shop-refund', '2026-11-05', 'BOOK NOOK', -1250, { merchant: 'BOOK NOOK' }),
    tx('paid', '2026-11-08', 'PAYMENT RECEIVED - THANK YOU', -35000, { kind: 'payment' }),
  )
  return document
}

export function monthHousehold(): BudgetDocument {
  const document = splitHousehold()
  document.card!.pots = { ...document.card!.pots, treats: { kind: 'tracked' } }
  document.budget.categories = [{ id: 'c', name: 'Spending' }]
  const item = (id: string, potId: string, pence: number) => ({ id, name: id, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly' as const, destination: { kind: 'pot' as const, potId }, funding: 'equal' as const })
  document.budget.snapshots['2026-11'] = { items: [item('g', 'groceries', 52000), item('e', 'eating', 15000), item('t', 'treats', 20000)] }
  const sorted = (potId: string, pence: number) => ({ lines: [{ amountPence: pence, destination: { kind: 'pot' as const, potId } }], by: 'person' as const, at: 'x' })
  document.card!.transactions = [
    tx('g1', '2026-11-01', 'MARKET HALL DELI', 7490, { sort: sorted('groceries', 7490) }), tx('g2', '2026-11-03', 'GREEN GROCER', 8835, { sort: sorted('groceries', 8835) }),
    tx('g3', '2026-11-05', 'GREEN GROCER', 4460, { sort: sorted('groceries', 4460) }), tx('g4', '2026-11-07', 'GREEN GROCER', 4120, { sort: sorted('groceries', 4120) }),
    tx('g5', '2026-11-08', 'GREEN GROCER', 2715, { sort: sorted('groceries', 2715) }), tx('g6', '2026-11-10', 'GREEN GROCER', 6240, { sort: sorted('groceries', 6240) }),
    tx('g0', '2026-10-30', 'GREEN GROCER', 1000, { sort: sorted('groceries', 1000), statementKey: 'amex:2026-11-24' }),
    tx('g7', '2026-11-26', 'GREEN GROCER', 1, { sort: sorted('groceries', 1), statementKey: 'amex:2026-12-24' }),
    tx('e1', '2026-11-06', 'CORNER CAFE', 6400, { sort: sorted('eating', 6400) }),
    tx('t1', '2026-11-04', 'BOOK NOOK', 21250, { sort: sorted('treats', 21250) }),
    tx('j1', '2026-11-09', 'TRAIN TICKETS', 11281, { sort: { lines: [{ amountPence: 11281, destination: { kind: 'account', accountId: 'joint' } }], by: 'person', at: 'x' } }),
    tx('u1', '2026-11-09', 'UNSORTED', 900),
  ]
  return document
}

export function statementHousehold(): BudgetDocument {
  const document = monthHousehold()
  document.card!.transactions = document.card!.transactions.filter(row => row.id !== 'u1' && row.id !== 'g7')
  document.card!.transactions.push(
    tx('oct', '2026-10-20', 'GREEN GROCER', 4000, { statementKey: 'amex:2026-10-24', sort: { lines: [{ amountPence: 4000, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: 'x' } }),
    tx('pay', '2026-11-08', 'PAYMENT RECEIVED - THANK YOU', -4000, { kind: 'payment' }),
  )
  document.card!.statements = {
    'amex:2026-10-24': { cardId: 'amex', closeDate: '2026-10-24', finalImportAt: '2026-10-27T08:00:00Z', amexSummary: { previousPence: 0, paymentsAndCreditsPence: 0, chargesPence: 4000, totalPence: 4000, at: 'x' } },
  }
  return document
}

export function closingHousehold(): BudgetDocument {
  const document = monthHousehold()
  document.budget.pots.push({ id: 'car', name: 'Car', accountId: 'joint' })
  document.budget.snapshots['2026-10'] = { items: [...document.budget.snapshots['2026-11']!.items, { id: 'c', name: 'c', categoryId: 'c', entryAmountPence: 8000, amountPence: 8000, frequency: 'monthly', destination: { kind: 'pot', potId: 'car' }, funding: 'equal' }] }
  const sorted = (potId: string, pence: number) => ({ lines: [{ amountPence: pence, destination: { kind: 'pot' as const, potId } }], by: 'person' as const, at: 'x' })
  document.card!.transactions = [
    tx('o1', '2026-10-05', 'GREEN GROCER', 51180, { statementKey: 'amex:2026-10-24', sort: sorted('groceries', 51180) }),
    tx('o2', '2026-10-10', 'CORNER CAFE', 18500, { statementKey: 'amex:2026-10-24', sort: sorted('eating', 18500) }),
    tx('o3', '2026-10-12', 'GARAGE', 3500, { statementKey: 'amex:2026-10-24', sort: sorted('car', 3500) }),
  ]
  document.card!.months = { '2026-07': { closedAt: 'x', leftovers: { car: 4500 } }, '2026-08': { closedAt: 'x', leftovers: { car: 4500 } }, '2026-09': { closedAt: 'x', leftovers: { car: 4500 } } }
  document.card!.imports = [{ at: '2026-11-04T08:00:00.000Z', cardId: 'amex', fileName: 'a.xlsx', statementKey: 'amex:2026-11-24', rows: 1, added: 1, skipped: 0, sortedByRules: 0, latestDate: '2026-11-02', matchesSummary: true }]
  return document
}
