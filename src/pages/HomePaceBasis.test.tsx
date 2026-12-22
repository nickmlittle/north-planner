// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, statementFor, type CardTransaction, type SplitLine } from '../domain/cardTracker'
import type { BudgetItem } from '../domain/monthlyBudget'
import { Home } from './Home'
import { setMonth } from '../test/months'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear() })

/** Groceries plans £300. Three sorted months, then December to the 19th. */
const TODAY = '2026-12-20'
const card = { id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [] }
let next = 0
const tx = (date: string, potId: string, pence: number): CardTransaction => ({
  id: `t${next++}`, cardId: 'amex', date, description: 'SHOP', merchant: 'SHOP', amountPence: pence, kind: 'purchase', cardSuffix: '41001', statementKey: statementFor(date, card), importedAt: 'x',
  sort: { lines: [{ amountPence: pence, destination: { kind: 'pot', potId } } as SplitLine], by: 'person', at: 'x' },
})
const item = (id: string, potId: string, pence: number): BudgetItem => ({ id, name: id, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination: { kind: 'pot', potId }, funding: 'equal' })

function household(early: number, late: number, spent: number, history = true): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.categories = [{ id: 'c', name: 'Spending' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'eating', name: 'Eating out', accountId: 'joint' }]
  setMonth(document.budget, '2026-08', [item('g', 'groceries', 30000), item('e', 'eating', 15000)])
  const past = ['09', '10', '11'].flatMap(month => [tx(`2026-${month}-06`, 'groceries', early), tx(`2026-${month}-25`, 'groceries', late)])
  document.card = { ...emptyCardTracker(), cards: [card], transactions: [...history ? past : [], tx('2026-12-10', 'groceries', spent), tx('2026-12-19', 'eating', 100)], upToDate: { amex: '2026-12-20T08:00:00.000Z' } }
  return document
}

const renderHome = (document: BudgetDocument) => render(<Home document={document} setDocument={vi.fn()} month="2026-12" today={TODAY} onOpen={vi.fn()}/>)
const potRow = (name: string) => screen.getByRole('button', { name: new RegExp(`^Open ${name}, `) }).closest('li')!

it('with three sorted months, a pot past an even pace but heading under plan shows On track', () => {
  renderHome(household(25000, 5000, 23000))
  const groceries = potRow('Groceries')
  expect(groceries).not.toHaveClass('is-ahead')
  expect(groceries).not.toHaveTextContent(/heading|ahead/i)
})

it('with three sorted months, a pot under an even pace but heading well over plan is heading over', () => {
  renderHome(household(5000, 25000, 14000))
  const groceries = potRow('Groceries')
  expect(groceries).toHaveClass('is-ahead')
  expect(within(groceries).getByText(/heading about £90 over/)).toBeInTheDocument()
})

it('with no sorted month, Home keeps the even pace and its words', () => {
  renderHome(household(0, 0, 23000, false))
  const groceries = potRow('Groceries')
  expect(groceries).toHaveClass('is-ahead')
  expect(groceries.querySelector('.tracker__meta')!.textContent).toMatch(/^of £300 · £[\d,]+ faster than an even pace$/)
  expect(screen.getByRole('button', { name: /^Open Groceries, .*£[\d,]+ faster than an even pace/ })).toBeInTheDocument()
  expect(screen.getByText(/Groceries is £[\d,]+ faster than an even pace\./)).toBeInTheDocument()
  expect(groceries).not.toHaveTextContent(/heading/i)
})
