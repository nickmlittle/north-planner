// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { markWaiting, unsortTransaction } from '../domain/cardSorting'
import { cardTracker } from '../domain/cardTracker'
import { expectingBack, someGoingBack } from '../domain/expectingBack'
import { Home } from './Home'

afterEach(() => { cleanup(); window.localStorage.clear() })

/** The baseline household (Ada and Ben, example figures), with two of Ada's Amex purchases asking Ada, newest first. */
function asking(): { document: BudgetDocument; ids: string[] } {
  let document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  const ids = cardTracker(document).transactions.filter(row => row.kind === 'purchase' && row.personId === 'ada' && row.date >= '2026-11-01').slice(0, 2)
    .sort((a, b) => b.date.localeCompare(a.date)).map(row => row.id)
  for (const id of ids) {
    document = unsortTransaction(document, id)
    document = markWaiting(document, id, { kind: 'person', personId: 'ada' }, id === ids[0] ? 'Which one was this?' : undefined, new Date('2026-11-09T09:00:00Z'))
  }
  return { document, ids }
}

let latest: BudgetDocument
function open(document: BudgetDocument) {
  latest = document
  const Live = () => {
    const [current, setCurrent] = useState(document)
    return <Home document={current} setDocument={update => setCurrent(value => { latest = typeof update === 'function' ? update(value) : update; return latest })} month="2026-11" today="2026-11-11" onOpen={vi.fn()}/>
  }
  render(<Live/>)
  // On a phone the task may sit under Show N more.
  const more = screen.queryByRole('button', { name: /^Show \d+ more/ })
  if (more) fireEvent.click(more)
  const task = screen.getAllByRole('listitem').find(row => /Amex question/.test(row.textContent ?? ''))
  if (!task) throw new Error(screen.getAllByRole('listitem').map(row => row.textContent).join(' | '))
  fireEvent.click(within(task).getAllByRole('button').at(-1)!)
}

it('on Ada’s device it’s Your Amex questions: the row, the note and the answer buttons, with none of Ben’s tools', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const { document, ids } = asking()
  open(document)
  const dialog = screen.getByRole('dialog', { name: 'Your Amex questions · 1 of 2' })
  const first = cardTracker(document).transactions.find(row => row.id === ids[0])!
  expect(dialog).toHaveTextContent(first.description)
  expect(dialog).toHaveTextContent(`your card ··${first.cardSuffix}`)
  expect(dialog).toHaveTextContent('“Which one was this?”')
  const answers = within(dialog).getByRole('group', { name: 'Your answer' })
  expect(within(answers).getAllByRole('button').map(button => button.textContent!.split(' Into')[0])).toEqual(['Mine', 'Mine · some is going back No amount needed', 'Not mine', 'Split it'])
  expect(within(dialog).queryByRole('button', { name: 'Change' })).toBeNull()
  expect(within(dialog).queryByRole('button', { name: 'Back to To sort' })).toBeNull()
  expect(within(dialog).queryByText(/^Always put/)).toBeNull()

  // Mine places it in the suggested pot, and the next question follows.
  fireEvent.click(within(answers).getByRole('button', { name: /^Mine Into/ }))
  expect(cardTracker(latest).transactions.find(row => row.id === ids[0])).toMatchObject({ sort: { by: 'person' } })
  expect(cardTracker(latest).transactions.find(row => row.id === ids[0])!.waiting).toBeUndefined()
  const second = screen.getByRole('dialog', { name: 'Your Amex questions · 2 of 2' })

  // Mine · some is going back: placed whole, held as expecting back, no amount asked for.
  fireEvent.click(within(second).getByRole('button', { name: /^Mine · some is going back/ }))
  const held = cardTracker(latest).transactions.find(row => row.id === ids[1])!
  expect(someGoingBack(held)).toBe(true)
  expect(expectingBack(cardTracker(latest)).map(row => [row.purchase.id, row.outPence])).toEqual([[ids[1], held.amountPence]])
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('Not mine: choose the pot, or talk it through', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const { document, ids } = asking()
  open(document)
  const dialog = screen.getByRole('dialog', { name: 'Your Amex questions · 1 of 2' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Not mine' }))
  // The Amex pot is never offered.
  expect(within(dialog).queryByRole('option', { name: /^Amex/ })).toBeNull()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Talk it through' }))
  expect(cardTracker(latest).transactions.find(row => row.id === ids[0])!.waiting?.on).toEqual({ kind: 'discuss' })
  const second = screen.getByRole('dialog', { name: 'Your Amex questions · 2 of 2' })
  fireEvent.click(within(second).getByRole('button', { name: 'Not mine' }))
  fireEvent.change(within(second).getByLabelText('Which pot is it?'), { target: { value: 'pot:groceries' } })
  fireEvent.click(within(second).getByRole('button', { name: /^Place in Groceries/ }))
  expect(cardTracker(latest).transactions.find(row => row.id === ids[1])!.sort!.lines[0]!.destination).toEqual({ kind: 'pot', potId: 'groceries' })
})

it('on Ben’s device the same group is Ben’s go-through, with his tools', () => {
  window.localStorage.setItem('north.transferPerson', 'ben')
  open(asking().document)
  const dialog = screen.getByRole('dialog', { name: 'Go through with Ada' })
  expect(within(dialog).getByRole('button', { name: 'Change' })).toBeInTheDocument()
  expect(within(dialog).queryByRole('group', { name: 'Your answer' })).toBeNull()
})
