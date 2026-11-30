// @vitest-environment jsdom
import { useEffect, useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { movedByTransaction, toMove } from '../domain/setAside'
import { MoveToPotSheet } from './MoveToPotSheet'

afterEach(cleanup)

const NOV = 'amex:2026-11-24'
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const tx = (id: string, date: string, lines: Array<[string, number]>): CardTransaction => ({
  id, cardId: 'amex', date, description: id.toUpperCase(), merchant: id.toUpperCase(), amountPence: lines.reduce((sum, [, pence]) => sum + pence, 0), kind: 'purchase', cardSuffix: '41001', personId: 'ada', statementKey: NOV, importedAt: 'x',
  sort: { lines: lines.map(([potId, amountPence]) => ({ amountPence, destination: pot(potId) })), by: 'person', at: 'x' },
})

/**
 * Ada and Ben (audit 8 F4, the Move sheet): the Amex pot sits in Monzo Joint; each has Treats in their own Monzo. The
 * theatre is split, Ada £30.00 and Ben £20.00; Ben's book (£12.00) is his alone. Ada has moved her part; Ben hasn't.
 */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.accounts = [
    { id: 'joint', name: 'Monzo Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] },
    { id: 'ada-own', name: 'Monzo Ada', provider: 'Monzo', ownerPersonIds: ['ada'] },
    { id: 'ben-own', name: 'Monzo Ben', provider: 'Monzo', ownerPersonIds: ['ben'] },
  ]
  document.budget.pots = [{ id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'ada-treats', name: 'Treats', accountId: 'ada-own' }, { id: 'ben-treats', name: 'Treats', accountId: 'ben-own' }]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    transactions: [tx('theatre', '2026-11-20', [['ada-treats', 3000], ['ben-treats', 2000]]), tx('book', '2026-11-18', [['ben-treats', 1200]])],
  }
  return document
}

const seen: BudgetDocument[] = []
const latest = () => seen.at(-1)!
function Harness({ initial }: { initial: BudgetDocument }) {
  const [document, setDocument] = useState(initial)
  useEffect(() => { seen.push(document) }, [document])
  return <MoveToPotSheet document={document} setDocument={setDocument} cardId="amex" onClose={() => {}} onMoved={() => {}} now={() => new Date('2026-11-30T12:00:00Z')}/>
}

describe('the Move sheet with a split row (audit 8, F4)', () => {
  it('records the ticked part of a split and keeps the other part to move', () => {
    render(<Harness initial={household()}/>)
    const dialog = screen.getByRole('dialog', { name: 'Move to the Amex pot' })
    const parts = within(dialog).getByRole('list', { name: 'THEATRE: parts' })
    // Ben hasn't moved: untick his book and his part of the theatre. Ada's part still moves.
    fireEvent.click(within(parts).getByRole('checkbox', { name: /Treats · Monzo Ben/ }))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /BOOK/ }))
    const theatre = within(dialog).getByRole('checkbox', { name: /THEATRE/ }) as HTMLInputElement
    expect(theatre.checked).toBe(true)
    expect(theatre.indeterminate).toBe(true)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Moved £30.00' }))

    expect(movedByTransaction(latest().card!).get('theatre')?.get('pot:ada-treats')?.pence).toBe(3000)
    expect(movedByTransaction(latest().card!).get('theatre')?.has('pot:ben-treats')).toBe(false)
    expect(toMove(latest(), 'amex', undefined, '2026-11-30').map(row => [row.transaction.id, row.pence, row.partMoved ?? false])).toEqual([['theatre', 2000, true], ['book', 1200, false]])
  })

  it('unticking a split row leaves both parts; ticking one part brings back that part only', () => {
    render(<Harness initial={household()}/>)
    const dialog = screen.getByRole('dialog', { name: 'Move to the Amex pot' })
    const parts = within(dialog).getByRole('list', { name: 'THEATRE: parts' })
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /THEATRE/ }))
    expect(within(parts).getAllByRole('checkbox').map(box => (box as HTMLInputElement).checked)).toEqual([false, false])
    expect(within(dialog).getByRole('button', { name: 'Moved £12.00' })).toBeInTheDocument()
    fireEvent.click(within(parts).getByRole('checkbox', { name: /Treats · Monzo Ada/ }))
    expect(within(parts).getAllByRole('checkbox').map(box => (box as HTMLInputElement).checked)).toEqual([true, false])
    expect(within(dialog).getByRole('button', { name: 'Moved £42.00' })).toBeInTheDocument()
  })

  it('a row from one pot has no parts list', () => {
    render(<Harness initial={household()}/>)
    expect(screen.queryByRole('list', { name: 'BOOK: parts' })).not.toBeInTheDocument()
  })
})
