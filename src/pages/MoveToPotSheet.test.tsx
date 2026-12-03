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

describe('the Move sheet: one line per pot (sections plan §1.3, C4; part-moves from audit 8 F4)', () => {
  it('lists each pot the money comes from, with Copy, a tick, and bank transfer for another account', () => {
    render(<Harness initial={household()}/>)
    const dialog = screen.getByRole('dialog', { name: 'Move to the Amex pot' })
    const lines = within(within(dialog).getByRole('list', { name: 'Moves to make' })).getAllByRole('listitem').filter(item => item.classList.contains('move-pot'))
    // Ben's Treats is £32.00 (book £12.00 + his part of the theatre); Ada's is £30.00. Both are in their own Monzo, so both are transfers.
    expect(lines.map(line => line.querySelector('.move-pot-name')!.textContent)).toEqual(['Treats · Monzo BenBank transfer', 'Treats · Monzo AdaBank transfer'])
    expect(within(lines[0]!).getByRole('button', { name: 'Copy £32.00 for Treats · Monzo Ben' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Moved £62.00' })).toBeInTheDocument()
  })

  it('unticking a pot keeps its share to move, so a split row moves the ticked part only', () => {
    render(<Harness initial={household()}/>)
    const dialog = screen.getByRole('dialog', { name: 'Move to the Amex pot' })
    // Ben hasn't moved: untick his Treats. Ada's part of the theatre still moves.
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Treats · Monzo Ben/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Moved £30.00' }))
    expect(movedByTransaction(latest().card!).get('theatre')?.get('pot:ada-treats')?.pence).toBe(3000)
    expect(movedByTransaction(latest().card!).get('theatre')?.has('pot:ben-treats')).toBe(false)
    expect(toMove(latest(), 'amex', undefined, '2026-11-30').map(row => [row.transaction.id, row.pence, row.partMoved ?? false])).toEqual([['theatre', 2000, true], ['book', 1200, false]])
  })

  it('a pot in the Amex pot’s own account is a move between pots, and comes first', () => {
    const document = household()
    document.budget.pots.push({ id: 'groceries', name: 'Groceries', accountId: 'joint' })
    document.card!.transactions.push(tx('tesco', '2026-11-19', [['groceries', 500]]))
    render(<Harness initial={document}/>)
    const names = [...screen.getByRole('list', { name: 'Moves to make' }).querySelectorAll('.move-pot-name')].map(node => node.textContent)
    expect(names[0]).toBe('Groceries · Monzo Joint')
  })
})
