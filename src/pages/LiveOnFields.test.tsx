// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { extraSteps, liveOn } from '../domain/liveOn'
import { confirmPay } from '../domain/payConfirmation'
import { potBalance } from '../domain/potBalances'
import { setStepTick } from '../domain/transferTicks'
import { LIVE_ON_RULE, liveOnExample } from '../test/liveOnExample'
import { IncomeSheet } from './PlanIncome'

const NOW = new Date(2026, 11, 23, 9, 41)
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW) })
afterEach(() => { cleanup(); vi.useRealTimers() })

let saved: BudgetDocument
function open(start: BudgetDocument, who = 'Ada') {
  saved = start
  function Harness() {
    const [document, setDocument] = useState(start)
    return <IncomeSheet document={document} now="2027-01" onClose={() => {}} notify={() => {}} setDocument={update => setDocument(current => saved = typeof update === 'function' ? update(current) : update)}/>
  }
  render(<Harness/>)
  fireEvent.click(screen.getByRole('button', { name: `Edit ${who} · Salary` }))
}
const type = (label: string, value: string, index = 0) => fireEvent.change(screen.getAllByLabelText(label)[index]!, { target: { value } })
const tick = (label: string) => fireEvent.click(screen.getByLabelText(label))
const save = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save income' }))
const rule = () => liveOn(saved.budget, 'ada', '2027-01')

it('sets a goal and a new pot for the rest', () => {
  open(liveOnExample(null))
  expect(screen.getByLabelText('Amount')).toHaveValue('3,100.00')
  tick('Your pay varies')
  expect(screen.getByLabelText('Live on')).toHaveValue('3,100.00')
  tick('Save for something, then stop')
  type('Goes to', 'course'); type('Left to save', '2,000'); type('Each payday', '800')
  expect(screen.getByText('3 paydays, then it stops. The last is £400.00.')).toBeInTheDocument()
  type('Goes to', 'new', 1); type('Pot name', 'Rainy days'); type('In', 'monzo'); type('In it now', '1,250')
  save()
  const pot = saved.budget.pots.find(row => row.name === 'Rainy days')!
  expect(pot).toMatchObject({ accountId: 'monzo', kind: 'savings' })
  expect(rule()).toEqual({ liveOnPence: 310000, restPotId: pot.id, goal: { potId: 'course', leftPence: 200000, eachPence: 80000, from: '2027-01' } })
  expect(potBalance(saved, pot.id, '2026-12-23').balancePence).toBe(125000)
})

it('says what’s missing, and saves nothing until it’s there', () => {
  const start = liveOnExample(null)
  open(start)
  tick('Your pay varies'); tick('Save for something, then stop'); save()
  expect(screen.getAllByRole('alert').map(row => row.textContent!.replace('Error: ', ''))).toEqual(['Choose a pot.', 'Enter an amount above £0.', 'Enter an amount above £0.', 'Choose a pot.'])
  expect(saved).toBe(start)
  type('Goes to', 'course'); type('Goes to', 'course', 1); type('Left to save', '1'); type('Each payday', '1'); save()
  expect(screen.getByText('Choose a different pot from the goal’s.')).toBeInTheDocument()
  type('Goes to', 'new', 1); type('Pot name', 'contractor SAVINGS'); type('In', 'monzo'); save()
  expect(screen.getByText('That account already has a pot with this name.')).toBeInTheDocument()
  type('Goes to', 'contractor', 1); type('In it now', 'lots'); save()
  expect(screen.getByRole('alert')).toHaveTextContent('Enter what’s in the pot')
  expect(saved).toBe(start)
})

it('shows what’s set, and saves it unchanged', () => {
  const start = liveOnExample()
  open(start)
  expect(screen.getByLabelText('Your pay varies')).toBeChecked()
  expect(screen.getByLabelText('Left to save')).toHaveValue('2,400.00')
  expect(screen.getByLabelText('In it now')).toHaveValue('1,900.00')
  save()
  expect(rule()).toEqual(liveOn(start.budget, 'ada', '2027-01'))
  expect(saved.card).toEqual(start.card)
})

it('changes the amount, and the amount they live on with it', () => {
  open(liveOnExample())
  type('Live on', '3,000'); save()
  expect(rule()).toEqual({ liveOnPence: 300000, ...LIVE_ON_RULE })
})

it('shows a goal that’s reached as saved, and can start another', () => {
  const paid = confirmPay(liveOnExample({ ...LIVE_ON_RULE, goal: { ...LIVE_ON_RULE.goal!, leftPence: 80000 } }), '2027-01', 'ada', NOW, 'ada', 560000)
  const step = extraSteps(paid, '2027-01', 'ada', '2026-12-23').find(row => row.potId === 'course')!
  const start = setStepTick(paid, '2027-01', step.key, step.recordPence, NOW, 'ada')
  open(start)
  expect(screen.getByText('Course fees is saved')).toBeInTheDocument()
  expect(screen.queryByLabelText('Left to save')).not.toBeInTheDocument()
  expect(document.body).not.toHaveTextContent('£0.00')
  type('In it now', '2,000'); save()
  expect(rule()).toEqual(liveOn(start.budget, 'ada', '2027-01'))
  cleanup()
  open(saved)
  fireEvent.click(screen.getByRole('button', { name: 'Save for something else' }))
  expect(screen.getByLabelText('Left to save')).toHaveValue('')
  type('Goes to', 'course'); type('Left to save', '500'); type('Each payday', '250'); save()
  expect(rule()!.goal).toEqual({ potId: 'course', leftPence: 130000, eachPence: 25000, from: '2027-01' })
})

it('turns off, and isn’t there for other income', () => {
  open(liveOnExample())
  tick('Your pay varies'); save()
  expect(rule()).toBeUndefined()
  cleanup()
  const document = liveOnExample(null)
  document.budget.incomeSources.push({ id: 'gift', personId: 'ada', name: 'Gift', type: 'additional', baseAmountPence: 1000, changes: {} })
  saved = document
  render(<IncomeSheet document={document} now="2027-01" onClose={() => {}} notify={() => {}} setDocument={() => {}}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Edit Ada · Gift' }))
  expect(screen.queryByLabelText('Your pay varies')).not.toBeInTheDocument()
})
