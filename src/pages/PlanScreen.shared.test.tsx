// @vitest-environment jsdom
// Plan's forms in a shared household: the other person saves while one is open.
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { savedMixedTransferDocument } from '../App.testkit'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { PlanDestination } from '../state/navigation'
import { updateBudgetAtMonth } from '../domain/monthlyBudget'
import { PlanScreen } from './PlanScreen'
import { renderShared } from './shared.testkit'
import { itemsIn } from '../test/months'

const api = vi.hoisted(() => ({ getHouseholdBudgetRoute: vi.fn(), readHouseholdBudget: vi.fn(), submitHouseholdBudget: vi.fn() }))
vi.mock('../state/householdBudgetApi', async original => ({ ...await original<typeof import('../state/householdBudgetApi')>(), ...api }))
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals() })

function paid() {
  const document = savedMixedTransferDocument()
  document.budget.incomeSources = [{ id: 'pay', personId: 'alex', name: 'Salary', type: 'employment', baseAmountPence: 300000, changes: {} }]
  return document
}
const plan = (planDestination: PlanDestination | null = { kind: 'pot', id: 'bills-pot' }) => renderShared(api, paid(), (document, setDocument) => <PlanScreen document={document} setDocument={setDocument} month="2026-02" today="2026-02-10" planDestination={planDestination}/>)
const items = (document: BudgetDocument) => itemsIn(document.budget, '2026-02')
const power = (document: BudgetDocument) => items(document).find(item => item.id === 'power')!
const theirAmount = (pence: number) => (document: BudgetDocument): BudgetDocument => ({ ...document, budget: updateBudgetAtMonth(document.budget, '2026-02', items => items.map(item => item.id === 'power' ? { ...item, entryAmountPence: pence, amountPence: pence } : item)) })

it('keeps a renamed item in its open editor when the other person changed its amount', async () => {
  const app = plan()
  fireEvent.click(await screen.findByRole('button', { name: 'Power' }))
  const form = screen.getByRole('dialog', { name: 'Edit item' })
  await app.otherSaves(theirAmount(9000))
  fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Electricity' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Save item' }))
  expect(screen.getByRole('dialog', { name: 'Edit item' })).toBeInTheDocument()
  expect(within(form).getByLabelText('Name')).toHaveValue('Electricity')
  expect(screen.getByRole('alert')).toHaveTextContent('didn’t save it to the shared budget')
  expect(power(app.editor.current.document!)).toMatchObject({ name: 'Power', amountPence: 9000 })
  expect(app.editor.current.drafts.map(draft => [power(draft.document).name, power(draft.document).amountPence])).toEqual([['Electricity', 5000]])
  // Pressing Save again keeps the one draft.
  fireEvent.click(within(form).getByRole('button', { name: 'Save item' }))
  expect(app.editor.current.drafts).toHaveLength(1)
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
})

it('saves an open form as usual when nothing changed underneath it', async () => {
  const app = plan()
  fireEvent.click(await screen.findByRole('button', { name: 'Power' }))
  const form = screen.getByRole('dialog', { name: 'Edit item' })
  fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: '75' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Save item' }))
  expect(form).not.toBeInTheDocument()
  expect(power(app.editor.current.document!).amountPence).toBe(7500)
})

it('keeps the item editor open when removing an item the other person changed', async () => {
  const app = plan()
  fireEvent.click(await screen.findByRole('button', { name: 'Power' }))
  const form = screen.getByRole('dialog', { name: 'Edit item' })
  await app.otherSaves(theirAmount(9000))
  fireEvent.click(within(form).getByRole('button', { name: 'Remove item' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Remove Power?' })).getByRole('button', { name: 'Remove item' }))
  expect(screen.getByRole('dialog', { name: 'Edit item' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('didn’t save it to the shared budget')
  expect(power(app.editor.current.document!).amountPence).toBe(9000)
})

it('keeps a typed quick amount when the item changed under it', async () => {
  const app = plan()
  fireEvent.click(await screen.findByRole('button', { name: 'Edit amount for Power' }))
  const input = screen.getByLabelText('Monthly amount for Power')
  fireEvent.change(input, { target: { value: '60' } })
  await app.otherSaves(theirAmount(9000))
  fireEvent.submit(screen.getByRole('form', { name: 'Quick edit amount for Power' }))
  expect(screen.getByLabelText('Monthly amount for Power')).toHaveValue('60')
  expect(screen.getByRole('alert')).toHaveTextContent('didn’t save it to the shared budget')
  expect(power(app.editor.current.document!).amountPence).toBe(9000)
})

it('keeps a typed income amount when the budget changed under it', async () => {
  const app = plan(null)
  fireEvent.click((await screen.findAllByRole('button', { name: /^Change/ }))[0]!)
  const sheet = screen.getByRole('dialog', { name: /^Income/ })
  fireEvent.click(within(sheet).getAllByRole('button', { name: /^Edit / })[0]!)
  fireEvent.change(screen.getByLabelText('Amount in February 2026'), { target: { value: '1234' } })
  await app.otherSaves(theirAmount(9000))
  fireEvent.click(screen.getByRole('button', { name: 'Save income' }))
  expect(screen.getByLabelText('Amount in February 2026')).toHaveValue('1234')
  expect(screen.getByRole('alert')).toHaveTextContent('didn’t save it to the shared budget')
  expect(app.editor.current.document!.budget.incomeSources.every(source => source.baseAmountPence !== 123400)).toBe(true)
})
