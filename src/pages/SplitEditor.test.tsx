// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker } from '../domain/cardTracker'
import { SplitEditor } from './SplitEditor'
import { splitHousehold } from './Spending.testkit'

/** TRAIN TICKETS ONLINE £112.81, with Ada on £3,500 and Ben on £1,500 a month: a 70/30 share. */
function household(): BudgetDocument {
  const document = splitHousehold()
  document.budget.incomeSources = [
    { id: 'a', personId: 'ada', name: 'Pay', type: 'employment', baseAmountPence: 350000, changes: {} },
    { id: 'b', personId: 'ben', name: 'Pay', type: 'employment', baseAmountPence: 150000, changes: {} },
  ]
  document.card!.transactions = document.card!.transactions.filter(row => row.id === 'new')
  return document
}

function Editor({ onChange, onSaved = () => {} }: { onChange: (document: BudgetDocument) => void; onSaved?: (message: string) => void }) {
  const [document, setDocument] = useState(household)
  return <SplitEditor document={document} transaction={cardTracker(document).transactions[0]!} onClose={() => {}} onSaved={onSaved}
    setDocument={update => setDocument(current => { const next = typeof update === 'function' ? update(current) : update; onChange(next); return next })}/>
}

afterEach(cleanup)

const lines = (document: BudgetDocument) => cardTracker(document).transactions[0]!.sort?.lines

it('by amount shows £X to place until the lines add up, then Save the split', () => {
  let saved: BudgetDocument | undefined
  render(<Editor onChange={next => { saved = next }}/>)
  const dialog = screen.getByRole('dialog', { name: 'Split TRAIN TICKETS ONLINE' })
  // Nothing to place: the line is hidden.
  expect(within(dialog).queryByText(/to place$/)).not.toBeInTheDocument()
  fireEvent.change(within(within(dialog).getByRole('listitem', { name: 'Line 1' })).getByLabelText('Amount'), { target: { value: '100' } })
  expect(within(dialog).getByText('£12.81 to place')).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'Save the split' })).toBeDisabled()
  fireEvent.click(within(dialog).getByRole('button', { name: '+ Add a line' }))
  fireEvent.change(within(within(dialog).getByRole('listitem', { name: 'Line 2' })).getByLabelText('Pot or account'), { target: { value: 'pot:groceries' } })
  expect(within(dialog).queryByText(/to place$/)).not.toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save the split' }))
  expect(lines(saved!)).toEqual([
    { amountPence: 10000, destination: { kind: 'pot', potId: 'treats' } },
    { amountPence: 1281, destination: { kind: 'pot', potId: 'groceries' } },
  ])
})

it('Half each and Split by your N/M share fill the lines, from the household’s own share', () => {
  let saved: BudgetDocument | undefined
  render(<Editor onChange={next => { saved = next }}/>)
  const dialog = screen.getByRole('dialog', { name: 'Split TRAIN TICKETS ONLINE' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Half each' }))
  expect(within(dialog).getAllByLabelText('Amount').map(input => (input as HTMLInputElement).value)).toEqual(['56.41', '56.40'])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Split by your 70/30 share' }))
  expect(within(dialog).getAllByLabelText('Amount').map(input => (input as HTMLInputElement).value)).toEqual(['78.97', '33.84'])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save the split' }))
  expect(lines(saved!)!.map(line => line.amountPence)).toEqual([7897, 3384])
})

it('by item adds items and saves N items, with Sending back', () => {
  let saved: BudgetDocument | undefined
  const onSaved = vi.fn()
  render(<Editor onChange={next => { saved = next }} onSaved={onSaved}/>)
  const dialog = screen.getByRole('dialog', { name: 'Split TRAIN TICKETS ONLINE' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'By item' }))
  for (const [index, name, amount] of [[1, 'Seat reservation', '12.81'], [2, 'Return ticket', '40.00']] as const) {
    fireEvent.click(within(dialog).getByRole('button', { name: '+ Add an item' }))
    const item = within(dialog).getByRole('listitem', { name: `Item ${index}` })
    fireEvent.change(within(item).getByLabelText('Item'), { target: { value: name } })
    fireEvent.change(within(item).getByLabelText('Amount'), { target: { value: amount } })
  }
  fireEvent.click(within(within(dialog).getByRole('listitem', { name: 'Item 2' })).getByRole('checkbox', { name: 'Sending back' }))
  expect(within(dialog).getByText(/£40\.00 expecting back/)).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save 2 items' }))
  expect(lines(saved!)!.find(line => line.item === 'Return ticket')).toMatchObject({ amountPence: 4000, expectingBack: true })
  expect(onSaved).toHaveBeenCalledWith(expect.stringContaining('£40.00 expecting back'), expect.anything())
})
