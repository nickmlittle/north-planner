// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { markWaiting, unsortTransaction } from '../domain/cardSorting'
import { cardTracker } from '../domain/cardTracker'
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

function open(document: BudgetDocument) {
  const onOpen = vi.fn()
  const Live = () => {
    const [current, setCurrent] = useState(document)
    return <Home document={current} setDocument={setCurrent} month="2026-11" today="2026-11-11" onOpen={onOpen}/>
  }
  render(<Live/>)
  // On a phone the task may sit under Show N more.
  const more = screen.queryByRole('button', { name: /^Show \d+ more/ })
  if (more) fireEvent.click(more)
  const task = screen.getAllByRole('listitem').find(row => /Amex question/.test(row.textContent ?? ''))
  if (!task) throw new Error(screen.getAllByRole('listitem').map(row => row.textContent).join(' | '))
  fireEvent.click(within(task).getAllByRole('button').at(-1)!)
  return onOpen
}

it('on Ada’s device Answer them opens Your questions, a page, not a sheet', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const onOpen = open(asking().document)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onOpen).toHaveBeenCalledWith({ view: 'questions', person: 'ada' })
})

it('on Ben’s device the same group is Ben’s go-through, with his tools', () => {
  window.localStorage.setItem('north.transferPerson', 'ben')
  open(asking().document)
  const dialog = screen.getByRole('dialog', { name: 'Go through with Ada' })
  expect(within(dialog).getByRole('button', { name: 'Change' })).toBeInTheDocument()
  expect(within(dialog).queryByRole('group', { name: 'Your answer' })).toBeNull()
})
