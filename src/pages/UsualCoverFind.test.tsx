// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { topUpSources } from '../domain/topUp'
import { saveUsualCover } from '../domain/usualCover'
import { usualCoverOptions } from './cardLabels'
import { UsualCoverFind, UsualCoverForm } from './UsualCoverFind'

beforeEach(() => { vi.useFakeTimers({ toFake: ['performance'] }) })
afterEach(() => { cleanup(); vi.useRealTimers() })
const TODAY = '2026-12-18', at = '2026-12-18T08:00:00.000Z'
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })

/** Bills with House (£100), Car (£20), the Amex pot, and a savings account that is its main pot. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household.adults = [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', ownerPersonIds: ['ada', 'ben'] }, { id: 'savings', name: 'Savings', ownerPersonIds: ['ada'] }]
  document.budget.pots = [...['Bills', 'House', 'Car', 'Amex'].map(name => ({ id: name.toLowerCase(), name, accountId: 'joint' })), { id: 'saved', name: 'Saved', accountId: 'savings', main: true }]
  const checked = (pence: number) => ({ kind: 'carries-over' as const, checkedBalance: { pence, at } })
  document.card = { ...emptyCardTracker(), pots: { house: checked(10000), car: checked(2000) },
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [], setAside: { potId: 'amex', fromCloseDate: '2026-02-28' } }] }
  return document
}

function show(props: Partial<Parameters<typeof UsualCoverFind>[0]> = {}) {
  const document = household(), onMoved = vi.fn()
  const all = { document, potId: 'bills', potName: 'Bills', sources: topUpSources(document, pot('bills'), TODAY), cover: pot('house'), pence: 4500, onChoose: () => {}, copied: '' as const, onCopy: () => {}, onMoved, onChangeCover: () => {}, onCancel: () => {}, ...props }
  const view = render(<UsualCoverFind {...all}/>)
  return { onMoved, again: (next: typeof props) => view.rerender(<UsualCoverFind {...all} {...next}/>) }
}
const moved = (amount: string) => screen.getByRole('button', { name: `I’ve moved ${amount}` })

it('lists the usual cover first, chosen and tagged, and every other source once', () => {
  show()
  const radios = screen.getAllByRole('radio')
  expect(radios[0]).toHaveAccessibleName(/^House.*£100\.00 now, £55\.00 after Usual cover for Bills$/)
  expect(radios[0]).toBeChecked()
  expect(radios.filter(radio => (radio as HTMLInputElement).checked)).toHaveLength(1)
  expect(screen.getAllByText('Usual cover for Bills')).toHaveLength(1)
  expect(screen.getAllByRole('radio', { name: /^House/ })).toHaveLength(1)
  expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual(['Copy £45', 'I’ve moved £45', 'Change the usual cover', 'Cancel'])
})

it('keeps the pence when there are some', () => {
  show({ pence: 3755 })
  expect(screen.getByRole('button', { name: 'Copy £37.55' })).toBeInTheDocument()
  expect(moved('£37.55')).toBeInTheDocument()
})

it('says when the chosen source holds less, and still records it', () => {
  const { onMoved } = show({ chosen: 'pot:car' })
  expect(screen.getByRole('radio', { name: /^Car/ })).toBeChecked()
  expect(screen.getByText('North has only £20.00 there.')).toBeInTheDocument()
  vi.advanceTimersByTime(500)
  fireEvent.click(moved('£45'))
  expect(onMoved).toHaveBeenCalledExactlyOnceWith(pot('car'), 4500)
})

it('ignores a press in the half second after it opens, and after its amount changes', () => {
  const { onMoved, again } = show()
  vi.advanceTimersByTime(499)
  fireEvent.click(moved('£45'))
  vi.advanceTimersByTime(1)
  again({ pence: 2500 })
  fireEvent.click(moved('£25'))
  expect(onMoved).not.toHaveBeenCalled()
  vi.advanceTimersByTime(500)
  fireEvent.click(moved('£25'))
  expect(onMoved).toHaveBeenCalledExactlyOnceWith(pot('house'), 2500)
})

it('ignores a press just after what it would take from changes under it', () => {
  const { onMoved, again } = show()
  vi.advanceTimersByTime(500)
  again({ cover: pot('car') })
  fireEvent.click(moved('£45'))
  expect(onMoved).not.toHaveBeenCalled()
})

it('waits for a choice when the chosen source has gone', () => {
  show({ chosen: 'pot:gone' })
  expect(moved('£45')).toBeDisabled()
})

it('offers every pot and account but the pot itself, the Amex pot and an account that is its main pot', () => {
  expect(usualCoverOptions(household(), 'bills').flatMap(group => group.options.map(option => option.value))).toEqual(['account:joint', 'pot:car', 'pot:house', 'pot:saved'])
})

it('starts the form on the saved cover, and hands back the choice or none', () => {
  const onSave = vi.fn()
  render(<UsualCoverForm id="cover" document={saveUsualCover(household(), 'bills', pot('house'))} potId="bills" onSave={onSave}/>)
  const select = screen.getByLabelText('Take it from')
  expect(select).toHaveValue('pot:house')
  expect(within(select).getAllByRole('option').at(-1)).toHaveTextContent('No usual cover')
  fireEvent.change(select, { target: { value: 'pot:car' } })
  fireEvent.submit(document.getElementById('cover')!)
  fireEvent.change(select, { target: { value: '' } })
  fireEvent.submit(document.getElementById('cover')!)
  expect(onSave.mock.calls).toEqual([[pot('car')], [undefined]])
})
