// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { cardLoop } from '../domain/cardLoop'
import { markWaiting, unsortTransaction } from '../domain/cardSorting'
import { cardTracker } from '../domain/cardTracker'
import { someGoingBack } from '../domain/expectingBack'
import { pounds } from './spendingFormat'
import { QuestionsPage } from './QuestionsPage'

afterEach(() => { cleanup(); window.localStorage.clear() })

const TODAY = '2026-11-11'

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
function open(document: BudgetDocument, onMoves = vi.fn()) {
  latest = document
  const Live = () => {
    const [current, setCurrent] = useState(document)
    return <QuestionsPage document={current} setDocument={update => setCurrent(value => { latest = typeof update === 'function' ? update(value) : update; return latest })}
      person="ada" today={TODAY} onMoves={onMoves}/>
  }
  render(<Live/>)
  return onMoves
}
const row = (id: string) => cardTracker(latest).transactions.find(transaction => transaction.id === id)!
const answers = () => screen.getByRole('group', { name: 'Your answer' })

it('shows 1 of N', () => {
  const { document, ids } = asking()
  open(document)
  expect(screen.getByRole('heading', { level: 1, name: 'Your questions · 1 of 2' })).toBeInTheDocument()
  const first = row(ids[0]!)
  expect(screen.getByText(first.description)).toBeInTheDocument()
  expect(screen.getByText(new RegExp(`your card ··${first.cardSuffix}`))).toBeInTheDocument()
  // The note in quotes, with who asked.
  expect(screen.getByText('“Which one was this?” · Ben')).toBeInTheDocument()
  // A page, not a sheet.
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(within(answers()).getByRole('button', { name: /^Mine Into/ }))
  expect(screen.getByRole('heading', { level: 1, name: 'Your questions · 2 of 2' })).toBeInTheDocument()
})

it('offers Mine, Mine · sending some back, Not mine, Split it and Skip for now', () => {
  const { document, ids } = asking()
  const onMoves = open(document)
  expect(within(answers()).getAllByRole('button').map(button => button.textContent)).toEqual([
    'Mine Into your Spending', 'Mine · sending some back No amount needed', 'Not mine Pick a pot, or talk it through', 'Split it'])
  expect(screen.getByRole('button', { name: 'Skip for now' })).toBeInTheDocument()

  // Skip for now: the next question, and the row still waits.
  fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  expect(row(ids[0]!).waiting).toBeDefined()
  expect(screen.getByRole('heading', { level: 1, name: 'Your questions · 2 of 2' })).toBeInTheDocument()

  // Split it opens the split editor over the page.
  fireEvent.click(within(answers()).getByRole('button', { name: 'Split it' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))

  // Mine · sending some back: placed whole in your own pot, held as expecting back.
  fireEvent.click(within(answers()).getByRole('button', { name: /^Mine · sending some back/ }))
  expect(someGoingBack(row(ids[1]!))).toBe(true)
  expect(row(ids[1]!).sort!.lines[0]!.destination).toEqual({ kind: 'pot', potId: 'ada-spend' })

  // The end: one skipped is still to answer; the moves are offered.
  const toMove = cardLoop(latest, TODAY)!.toMovePence
  expect(screen.getByRole('heading', { level: 1, name: 'Your questions' })).toBeInTheDocument()
  expect(screen.getByText(`1 still to answer · ${pounds(toMove)} to move`)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Make the moves' }))
  expect(onMoves).toHaveBeenCalledOnce()
})

it('ends with All answered · £X to move · Make the moves', () => {
  const { document, ids } = asking()
  open(document)
  fireEvent.click(within(answers()).getByRole('button', { name: /^Mine Into/ }))
  fireEvent.click(within(answers()).getByRole('button', { name: /^Mine Into/ }))
  expect(row(ids[0]!).sort!.lines[0]!.destination).toEqual({ kind: 'pot', potId: 'ada-spend' })
  expect(row(ids[1]!).waiting).toBeUndefined()
  expect(screen.getByText(`All answered · ${pounds(cardLoop(latest, TODAY)!.toMovePence)} to move`)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Make the moves' })).toBeInTheDocument()
})

it('Not mine shows the joint pots, the other person\'s Spending and One-offs, then Talk it through', () => {
  const { document, ids } = asking()
  open(document)
  fireEvent.click(within(answers()).getByRole('button', { name: /^Not mine/ }))
  const list = screen.getByRole('group', { name: 'Whose is it?' })
  // Not the full sort sheet: no Amex pot, none of your own pots.
  expect(within(list).getAllByRole('button').map(button => button.textContent)).toEqual(['Bills', 'Groceries', 'Holidays', 'Emergency', 'Ben’s Spending', 'Ben’s One-offs', 'Talk it through', 'Back'])
  fireEvent.click(within(list).getByRole('button', { name: 'Talk it through' }))
  expect(row(ids[0]!).waiting?.on).toEqual({ kind: 'discuss' })

  fireEvent.click(within(answers()).getByRole('button', { name: /^Not mine/ }))
  fireEvent.click(within(screen.getByRole('group', { name: 'Whose is it?' })).getByRole('button', { name: 'Ben’s One-offs' }))
  expect(row(ids[1]!).sort!.lines[0]!.destination).toEqual({ kind: 'account', accountId: 'ben' })
})

it('says so when there is nothing to answer', () => {
  open(asking().document)
  cleanup()
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  open(document)
  expect(screen.getByRole('heading', { level: 1, name: 'Your questions' })).toBeInTheDocument()
  expect(screen.getByText('No questions for you.')).toBeInTheDocument()
})
