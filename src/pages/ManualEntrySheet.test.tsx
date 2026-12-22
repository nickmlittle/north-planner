// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { SurprisesContext, type Surprises } from '../state/surprises'
import type { SurpriseChange } from '../state/surprisesApi'
import { ManualEntrySheet } from './ManualEntrySheet'
import { household } from './Spending.testkit'

afterEach(() => { cleanup(); window.localStorage.clear() })

/** Ada adding a transaction on a shared household. `order` is what happened, in the order it happened. */
function open(answer: SurpriseChange = { kind: 'done' }) {
  const order: string[] = []
  let document = household()
  const mark = vi.fn<Surprises['mark']>(async id => { order.push(`mark ${id}`); return answer })
  const surprises: Surprises = {
    hidden: new Set(), markOf: () => undefined, canMark: row => row.kind !== 'payment' && row.personId === 'ada', mark,
    setDay: vi.fn(async () => ({ kind: 'done' as const })), reveal: vi.fn(async () => ({ kind: 'done' as const })),
  }
  const setDocument = vi.fn((update: SetStateAction<BudgetDocument>) => { document = typeof update === 'function' ? update(document) : update; order.push(`save ${document.card!.transactions.at(-1)!.id}`) })
  const onAdded = vi.fn()
  render(<SurprisesContext.Provider value={surprises}><ManualEntrySheet document={document} setDocument={setDocument} onClose={() => {}} onAdded={onAdded} today="2026-12-22"/></SurprisesContext.Provider>)
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-14' } })
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Fernley & Daughters' } })
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '40.00' } })
  return { order, mark, setDocument, onAdded, saved: () => document }
}
const box = () => screen.queryByRole('checkbox', { name: /^Keep this a surprise/ })
const add = () => fireEvent.click(screen.getByRole('button', { name: 'Add transaction' }))

it('has no surprise control off a shared household', () => {
  render(<ManualEntrySheet document={household()} setDocument={() => {}} onClose={() => {}} onAdded={() => {}} today="2026-12-22"/>)
  expect(box()).not.toBeInTheDocument()
})

it('offers Keep this a surprise only on the signed-in adult’s own card', () => {
  open()
  expect(box()).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Whose card'), { target: { value: '41009' } })
  expect(box()).not.toBeInTheDocument()
})

it('marks the surprise before it saves, under the ID it then saves with', async () => {
  const { order, mark, onAdded, saved } = open()
  fireEvent.click(box()!)
  expect(screen.queryByRole('button', { name: 'Show it now' })).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Show it to Ben on'), { target: { value: '2026-12-25' } })
  add()
  await vi.waitFor(() => expect(onAdded).toHaveBeenCalledWith('Fernley & Daughters'))
  const id = saved().card!.transactions.at(-1)!.id
  expect(id).toMatch(/^manual:/)
  expect(mark).toHaveBeenCalledExactlyOnceWith(id, '2026-12-25')
  expect(order).toEqual([`mark ${id}`, `save ${id}`])
  expect(saved().card!.transactions.at(-1)).toMatchObject({ description: 'Fernley & Daughters', amountPence: 4000, personId: 'ada' })
})

it.each([
  [{ kind: 'failed' } as const, 'North couldn’t keep this a surprise, so it hasn’t been added. Check your connection, then try again.'],
  [{ kind: 'refused' } as const, 'North can’t keep this one a surprise, so it hasn’t been added.'],
])('adds nothing when the surprise is %o, and keeps the form open to say so', async (answer, message) => {
  const { mark, setDocument, onAdded } = open(answer)
  fireEvent.click(box()!)
  add()
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(mark).toHaveBeenCalledTimes(1)
  expect(setDocument).not.toHaveBeenCalled()
  expect(onAdded).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Description')).toHaveValue('Fernley & Daughters')
})

it('won’t add it with a day that isn’t after today', () => {
  const { mark, setDocument } = open()
  fireEvent.click(box()!)
  fireEvent.change(screen.getByLabelText('Show it to Ben on'), { target: { value: '2026-12-22' } })
  add()
  expect(screen.getByLabelText('Show it to Ben on')).toHaveAccessibleDescription('Error: Choose a day from tomorrow on.')
  expect(mark).not.toHaveBeenCalled()
  expect(setDocument).not.toHaveBeenCalled()
})

it('saves at once, with no mark, when the box is left unticked or the card is the other adult’s', () => {
  const first = open()
  add()
  expect(first.setDocument).toHaveBeenCalledTimes(1)
  expect(first.mark).not.toHaveBeenCalled()
  cleanup()
  const second = open()
  fireEvent.click(box()!)
  fireEvent.change(screen.getByLabelText('Whose card'), { target: { value: '41009' } })
  add()
  expect(second.setDocument).toHaveBeenCalledTimes(1)
  expect(second.mark).not.toHaveBeenCalled()
  expect(second.saved().card!.transactions.at(-1)).toMatchObject({ personId: 'ben' })
})
