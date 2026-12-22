// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, type TransactionSort } from '../domain/cardTracker'
import { SURPRISE_LABEL, type SurpriseMark } from '../domain/surprises'
import { SurprisesContext, type Surprises } from '../state/surprises'
import { rememberTransferPerson } from '../state/transferPerson'
import { SortSheet } from './SortSheet'
import { household, tx } from './Spending.testkit'

afterEach(() => { cleanup(); window.localStorage.clear() })

function withTrain(): BudgetDocument {
  const document = household()
  document.budget.pots.push({ id: 'going-out', name: 'Going out', accountId: 'joint' })
  document.card!.transactions = [tx('train', '2026-11-08', 'TRAIN TICKETS ONLINE', 11281)]
  return document
}

function Sheet({ initial, onChange = () => {}, onSorted = () => {}, onMarked, onSplit }: { initial: BudgetDocument; onChange?: (document: BudgetDocument) => void; onSorted?: (message: string) => void; onMarked?: (message: string, id: string) => void; onSplit?: () => void }) {
  const [document, setDocument] = useState(initial)
  return <SortSheet document={document} transaction={cardTracker(document).transactions[0]!} onClose={() => {}} onSorted={onSorted} onMarked={onMarked} onSplit={onSplit} today="2026-11-12"
    setDocument={update => setDocument(current => { const next = typeof update === 'function' ? update(current) : update; onChange(next); return next })}/>
}

it('offers Pots, All pots and accounts, Split across pots and Always put', () => {
  let saved: BudgetDocument | undefined
  const onSorted = vi.fn(), onSplit = vi.fn()
  render(<Sheet initial={withTrain()} onChange={next => { saved = next }} onSorted={onSorted} onSplit={onSplit}/>)
  const dialog = screen.getByRole('dialog', { name: 'Sort TRAIN TICKETS ONLINE' })
  expect(within(dialog).getByRole('heading', { name: 'Where did it go?' })).toBeInTheDocument()
  expect(within(dialog).getByRole('list', { name: 'Suggested pots and accounts' })).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: /^All pots and accounts/ })).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: /^Split across pots/ }))
  expect(onSplit).toHaveBeenCalled()
  // Always put, then a pot: one tap places it and makes the rule.
  fireEvent.click(within(dialog).getByLabelText('Always put TRAIN TICKETS ONLINE in the pot I pick'))
  fireEvent.click(within(within(dialog).getByRole('list', { name: 'Suggested pots and accounts' })).getByRole('button', { name: /^Going out · Joint/ }))
  expect(saved!.card!.transactions[0]!.sort?.lines[0]?.destination).toEqual({ kind: 'pot', potId: 'going-out' })
  expect(saved!.card!.rules.at(-1)).toMatchObject({ destination: { kind: 'pot', potId: 'going-out' } })
  expect(onSorted).toHaveBeenCalledWith(expect.stringContaining('Sorted to Going out · Joint.'), expect.anything())
})

it('on Ada’s device it offers Ask Ben and Talk it through, and either moves the row to Waiting', () => {
  rememberTransferPerson('ada')
  let saved: BudgetDocument | undefined
  const onMarked = vi.fn()
  const { unmount } = render(<Sheet initial={withTrain()} onChange={next => { saved = next }} onMarked={onMarked}/>)
  const notSure = screen.getByRole('region', { name: 'Not sure?' })
  expect(within(notSure).getAllByRole('button').map(button => button.textContent)).toEqual(['Ask Ben', 'Talk it through'])
  fireEvent.change(within(notSure).getByLabelText('Note (optional)'), { target: { value: 'Was this the Leeds trip?' } })
  fireEvent.click(within(notSure).getByRole('button', { name: 'Ask Ben' }))
  expect(saved!.card!.transactions[0]!.waiting).toMatchObject({ on: { kind: 'person', personId: 'ben' }, note: 'Was this the Leeds trip?' })
  expect(onMarked).toHaveBeenCalledWith('TRAIN TICKETS ONLINE is waiting: Ask Ben.', 'train', expect.anything())
  unmount()
  render(<Sheet initial={withTrain()} onChange={next => { saved = next }} onMarked={onMarked}/>)
  fireEvent.click(within(screen.getByRole('region', { name: 'Not sure?' })).getByRole('button', { name: 'Talk it through' }))
  expect(saved!.card!.transactions[0]!.waiting).toMatchObject({ on: { kind: 'discuss' } })
  expect(onMarked).toHaveBeenLastCalledWith('TRAIN TICKETS ONLINE is waiting: Talk it through.', 'train', expect.anything())
})

it('on a shared device it offers Ask Ada and Ask Ben', () => {
  rememberTransferPerson('both')
  render(<Sheet initial={withTrain()}/>)
  expect(within(screen.getByRole('region', { name: 'Not sure?' })).getAllByRole('button').map(button => button.textContent)).toEqual(['Ask Ada', 'Ask Ben', 'Talk it through'])
})

it('a split row shows no pot as chosen, and placing it again puts it all in one pot', () => {
  const document = withTrain()
  const split: TransactionSort = { lines: [{ amountPence: 6000, destination: { kind: 'pot' as const, potId: 'going-out' } }, { amountPence: 5281, destination: { kind: 'pot' as const, potId: 'groceries' }, item: 'Snacks', expectingBack: true }], by: 'person', at: '2026-11-09T10:00:00Z' }
  document.card!.transactions[0] = { ...document.card!.transactions[0]!, sort: split }
  let saved: BudgetDocument | undefined
  render(<Sheet initial={document} onChange={next => { saved = next }}/>)
  const dialog = screen.getByRole('dialog', { name: 'Sort TRAIN TICKETS ONLINE' })
  expect(within(dialog).queryAllByRole('button', { pressed: true })).toEqual([])
  fireEvent.click(within(within(dialog).getByRole('list', { name: 'Suggested pots and accounts' })).getAllByRole('button')[0]!)
  expect(saved!.card!.transactions[0]!.sort!.lines).toHaveLength(1)
})

it('forgets the order chosen for one refund when it goes on to the next', () => {
  const document = withTrain()
  document.card!.transactions = [
    tx('coat', '2026-11-02', 'ASOS', 5000, { sort: { lines: [{ amountPence: 5000, destination: { kind: 'pot', potId: 'going-out' }, item: 'Coat', expectingBack: true }], by: 'person', at: '2026-11-03T09:00:00.000Z' } }),
    tx('first', '2026-11-08', 'ASOS REFUND', -2000), tx('second', '2026-11-09', 'ASOS REFUND', -3000),
  ]
  const sheet = (id: string) => <SortSheet document={document} transaction={document.card!.transactions.find(row => row.id === id)!} setDocument={() => {}} onClose={() => {}} onSorted={() => {}} today="2026-11-12"/>
  const { rerender } = render(sheet('first'))
  const order = () => within(screen.getByRole('list', { name: 'Orders with returns out' })).getByRole('button')
  fireEvent.click(order())
  expect(screen.getByRole('button', { name: 'More to come' })).toBeInTheDocument()
  rerender(sheet('second'))
  expect(order()).toHaveAttribute('aria-pressed', 'false')
  expect(screen.queryByRole('button', { name: 'More to come' })).not.toBeInTheDocument()
})

/** A shared household as Ada's or Ben's screens see it: Ada's marks, and what's hidden from whoever is looking. */
const shared = (marks: SurpriseMark[] = [], hidden: string[] = []): Surprises => ({
  hidden: new Set(hidden), markOf: id => marks.find(mark => mark.transactionId === id), canMark: row => row.kind !== 'payment' && row.personId === 'ada' && !hidden.length,
  mark: vi.fn(async () => ({ kind: 'done' as const })), setDay: vi.fn(async () => ({ kind: 'done' as const })), reveal: vi.fn(async () => ({ kind: 'done' as const })),
})

it('gives the purchaser Keep this a surprise under Always put, and neither off a shared household', () => {
  const { unmount } = render(<Sheet initial={withTrain()}/>)
  expect(screen.queryByLabelText(/^Keep this a surprise/)).not.toBeInTheDocument()
  unmount()
  render(<SurprisesContext.Provider value={shared()}><Sheet initial={withTrain()}/></SurprisesContext.Provider>)
  expect(screen.getByLabelText('Always put TRAIN TICKETS ONLINE in the pot I pick')).toBeInTheDocument()
  expect(screen.getByLabelText(/^Keep this a surprise/)).not.toBeChecked()
})

it('doesn’t offer a rule while the purchase is a surprise, and offers it again once it’s shown', () => {
  let saved: BudgetDocument | undefined
  const { unmount } = render(<SurprisesContext.Provider value={shared([{ transactionId: 'train', purchaserId: 'ada' }])}><Sheet initial={withTrain()} onChange={next => { saved = next }}/></SurprisesContext.Provider>)
  expect(screen.getByLabelText(/^Keep this a surprise/)).toBeChecked()
  expect(screen.queryByLabelText(/^Always put/)).not.toBeInTheDocument()
  fireEvent.click(within(screen.getByRole('list', { name: 'Suggested pots and accounts' })).getByRole('button', { name: /^Going out · Joint/ }))
  expect(saved!.card!.transactions[0]!.sort?.lines[0]?.destination).toEqual({ kind: 'pot', potId: 'going-out' })
  expect(saved!.card!.rules).toEqual([])
  unmount()
  render(<SurprisesContext.Provider value={shared([{ transactionId: 'train', purchaserId: 'ada', revealedAt: '2026-11-10T09:00:00Z' }])}><Sheet initial={withTrain()}/></SurprisesContext.Provider>)
  expect(screen.getByLabelText(/^Always put/)).toBeInTheDocument()
  expect(screen.getByText('It was a surprise until 10 November. Ben can see it now.')).toBeInTheDocument()
})

it('makes no rule when Always put was ticked before the purchase became a surprise', () => {
  let saved: BudgetDocument | undefined
  const sheet = (marks: SurpriseMark[]) => <SurprisesContext.Provider value={shared(marks)}><Sheet initial={withTrain()} onChange={next => { saved = next }}/></SurprisesContext.Provider>
  const { rerender } = render(sheet([]))
  fireEvent.click(screen.getByLabelText(/^Always put/))
  rerender(sheet([{ transactionId: 'train', purchaserId: 'ada' }]))
  fireEvent.click(within(screen.getByRole('list', { name: 'Suggested pots and accounts' })).getByRole('button', { name: /^Going out · Joint/ }))
  expect(saved!.card!.transactions[0]!.sort).toBeDefined()
  expect(saved!.card!.rules).toEqual([])
})

it('shows the other adult a surprise read-only: the amount, the day, whose card and the pot, and nothing to press but Close', () => {
  rememberTransferPerson('ben')
  const document = withTrain()
  document.card!.transactions = [tx('gift', '2026-11-08', SURPRISE_LABEL, 4000, { sort: { lines: [{ amountPence: 4000, destination: { kind: 'pot', potId: 'going-out' } }], by: 'person', at: '2026-11-09T09:00:00.000Z' } })]
  const onChange = vi.fn()
  render(<SurprisesContext.Provider value={shared([], ['gift'])}><Sheet initial={document} onChange={onChange} onSplit={() => {}}/></SurprisesContext.Provider>)
  const dialog = screen.getByRole('dialog', { name: 'Surprise purchase' })
  expect(within(dialog).getByText('£40.00')).toBeInTheDocument()
  expect(within(dialog).getByText('8 November · Ada’s card · Going out')).toBeInTheDocument()
  expect(within(dialog).getByText('Ada is keeping this a surprise, so that’s all North shows you.')).toBeInTheDocument()
  expect(within(dialog).getAllByRole('button').map(button => button.getAttribute('aria-label') ?? button.textContent)).toEqual(['Close'])
  expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument()
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
  expect(onChange).not.toHaveBeenCalled()
})

it('shows a hidden row that nobody has placed read-only too, with no pot', () => {
  rememberTransferPerson('ben')
  const document = withTrain()
  document.card!.transactions = [tx('gift', '2026-11-08', SURPRISE_LABEL, 4000, { waiting: { on: { kind: 'person', personId: 'ada' }, at: '2026-11-09T10:00:00Z' } })]
  render(<SurprisesContext.Provider value={shared([], ['gift'])}><Sheet initial={document}/></SurprisesContext.Provider>)
  const dialog = screen.getByRole('dialog', { name: 'Surprise purchase' })
  expect(within(dialog).getByText('8 November · Ada’s card')).toBeInTheDocument()
  expect(within(dialog).getAllByRole('button')).toHaveLength(1)
})

it('never offers a purchase kept as a surprise as the one a refund or a return is for', () => {
  rememberTransferPerson('ben')
  const kept = () => {
    const document = withTrain()
    const at = '2026-11-09T09:00:00.000Z'
    document.card!.transactions = [
      tx('refund', '2026-11-10', 'SHOE SHOP', -3000),
      tx('gift', '2026-11-08', SURPRISE_LABEL, 12000, { sort: { lines: [{ amountPence: 9000, destination: { kind: 'pot', potId: 'going-out' } }, { amountPence: 3000, destination: { kind: 'pot', potId: 'going-out' }, expectingBack: true }], by: 'person', at } }),
    ]
    return document
  }
  // Off a shared household nothing is hidden, so a row of that name is an order like any other.
  const { unmount } = render(<Sheet initial={kept()}/>)
  expect(within(screen.getByRole('list', { name: 'Orders with returns out' })).getByRole('button', { name: /^Surprise purchase/ })).toBeInTheDocument()
  unmount()

  const onChange = vi.fn()
  render(<SurprisesContext.Provider value={shared([], ['gift'])}><Sheet initial={kept()} onChange={onChange}/></SurprisesContext.Provider>)
  const dialog = screen.getByRole('dialog', { name: 'Sort SHOE SHOP' })
  expect(within(dialog).queryByRole('heading', { name: 'Is this a return?' })).not.toBeInTheDocument()
  if (!within(dialog).queryByRole('heading', { name: 'Which purchase is it from?' })) fireEvent.click(within(dialog).getByRole('button', { name: 'Which purchase is it from?' }))
  expect(within(dialog).getByText('No purchase it could be.')).toBeInTheDocument()
  expect(within(dialog).queryByRole('button', { name: 'See everything' })).not.toBeInTheDocument()
  expect(dialog).not.toHaveTextContent(SURPRISE_LABEL)
  expect(onChange).not.toHaveBeenCalled()
})
