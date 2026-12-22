// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, statementFor, type CardTransaction, type SplitLine } from '../domain/cardTracker'
import { potBalance } from '../domain/potBalances'
import { parseNavigation } from '../state/navigation'
import { Home } from './Home'
import { PotSheet } from './PotSheet'
import { itemsIn, setMonth, setMonths } from '../test/months'

afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })
const TODAY = '2026-12-18'

function household(checked: number | null = 15000, spare = 100000): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.categories = [{ id: 'c', name: 'Home' }]
  document.budget.pots = [{ id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'spare', name: 'Spare', accountId: 'joint' }]
  document.budget.incomeSources = [{ id: 'a', personId: 'ada', name: 'Job', type: 'employment', baseAmountPence: 300000, changes: {}, payday: { day: 31, ifNotWorkingDay: 'previous' } }]
  setMonths(document.budget, { '2026-11': [{ id: 'insurance', name: 'Car insurance', categoryId: 'c', funding: 'equal', frequency: 'annually', entryAmountPence: 42000, amountPence: 3500, destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 20, month: 12 } }] })
  const at = '2026-12-18T08:00:00.000Z'
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: { bills: { kind: 'carries-over', ...checked === null ? {} : { checkedBalance: { pence: checked, at } } }, spare: { kind: 'carries-over', checkedBalance: { pence: spare, at } } } }
  return document
}

function Live({ initial, onOpen = () => {}, onChange }: { initial: BudgetDocument; onOpen?: (target: unknown) => void; onChange?: (document: BudgetDocument) => void }) {
  const [document, setDocument] = useState(initial)
  onChange?.(document)
  return <Home document={document} setDocument={setDocument} today={TODAY} onOpen={onOpen}/>
}
const openBills = () => { fireEvent.click(screen.getByRole('button', { name: /^Open Bills, / })); return screen.getByRole('dialog', { name: 'Bills' }) }

it('opens a short pot on why: the sum, what is still to come and when it runs out', () => {
  const onOpen = vi.fn()
  render(<Live initial={household()} onOpen={onOpen}/>)
  const sheet = openBills()
  expect(sheet).toHaveTextContent('£270.00 short')
  expect(sheet).toHaveTextContent('Car insurance is due Sunday')
  // The bills are the sum's own lines: nothing is listed twice, and the headline is the total.
  const sum = within(sheet).getByRole('list', { name: 'How this adds up' })
  expect(within(sum).getAllByRole('listitem').map(row => row.textContent)).toEqual([expect.stringContaining('In Bills'), expect.stringContaining('Car insurance')])
  expect(sum).toHaveTextContent('−£420.00')
  expect(sum).toHaveTextContent('20 December · Yearly')
  expect(within(sheet).queryByRole('list', { name: 'Still to come' })).not.toBeInTheDocument()
  // Nothing was spent on a card, so there is nothing to see in Spending.
  expect(within(sheet).queryByRole('button', { name: 'See in Spending' })).not.toBeInTheDocument()
  expect(onOpen).not.toHaveBeenCalled()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('finds the money from another pot and covers the bill', () => {
  vi.useFakeTimers({ toFake: ['performance'] })
  let saved: BudgetDocument | undefined
  render(<Live initial={household()} onChange={next => { saved = next }}/>)
  const sheet = openBills()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Find £270.00 for Bills' }))
  fireEvent.change(within(sheet).getByLabelText('Take it from'), { target: { value: 'pot:spare' } })
  vi.advanceTimersByTime(500)
  fireEvent.click(within(sheet).getByRole('button', { name: 'I’ve moved £270' }))
  expect(potBalance(saved!, 'bills', TODAY).freePence).toBe(0)
  expect(potBalance(saved!, 'spare', TODAY).balancePence).toBe(73000)
  expect(sheet).toHaveTextContent('Covered')
  expect(sheet).not.toHaveTextContent('£0.00 spare')
  // It's a move, not a balance check, and focus lands on the answer.
  expect(saved!.card!.potMoves).toHaveLength(1)
  expect(saved!.card!.pots.spare!.checkedBalance!.pence).toBe(100000)
  expect(window.document.activeElement).toHaveTextContent('Covered')
})

it('goes to the step once a source is taken, so it can be sent from the keyboard', () => {
  render(<Live initial={household(15000, 10000)}/>)
  const sheet = openBills()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Find £270.00 for Bills' }))
  expect(within(sheet).getByRole('group', { name: 'Find £270 for Bills' })).toHaveFocus()
  fireEvent.change(within(sheet).getByLabelText('Take it from'), { target: { value: 'pot:spare' } })
  chooseFirst(within(sheet))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Take it from here' }))
  expect(within(sheet).getByRole('list', { name: 'Moves for the top-up' })).toContainElement(window.document.activeElement as HTMLElement)
})

it('keeps a step already sent when the panel is closed part way', () => {
  let saved: BudgetDocument | undefined
  render(<Live initial={household(15000, 10000)} onChange={next => { saved = next }}/>)
  const sheet = openBills()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Find £270.00 for Bills' }))
  fireEvent.change(within(sheet).getByLabelText('Take it from'), { target: { value: 'pot:spare' } })
  fireEvent.change(within(sheet).getByLabelText('Amount'), { target: { value: '100.00' } })
  chooseFirst(within(sheet))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Take it from here' }))
  fireEvent.click(within(sheet).getByRole('button', { name: /Sent it/ }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
  expect(potBalance(saved!, 'bills', TODAY).freePence).toBe(-17000)
  expect(openBills()).toHaveTextContent('£170.00 short')
})

it('asks for a balance check instead of claiming a figure', async () => {
  const onOpen = vi.fn()
  render(<Live initial={household(null)} onOpen={onOpen}/>)
  const sheet = openBills()
  expect(sheet).toHaveTextContent('Not checked')
  expect(sheet).not.toHaveTextContent('£0.00 short')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Check balance' }))
  // The check opens over Home, on that pot.
  expect(await within(screen.getByRole('dialog', { name: 'Check pots' })).findByText(/^Just Bills/)).toBeInTheDocument()
  expect(onOpen).not.toHaveBeenCalled()
})

it('keeps the open pot in the link, so Back closes it', () => {
  expect(parseNavigation('?view=home&pot=bills')).toMatchObject({ view: 'home', pot: 'bills' })
})

const startMarking = () => {
  const sheet = openBills()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Mark Car insurance as paid' }))
  return sheet
}

it('marks a bill paid without taking it off a balance that already had it, and asks on the day of the check', () => {
  let saved: BudgetDocument | undefined
  render(<Live initial={household()} onChange={next => { saved = next }}/>)
  const sheet = startMarking()
  expect(within(sheet).getByLabelText('Amount')).toHaveValue('420.00')
  expect(within(sheet).getByLabelText('Date paid')).toHaveValue(TODAY)
  const question = within(sheet).getByRole('group', { name: 'Is this already out of the £150.00 you entered on 18 December?' })
  // Same day as the check: nothing is picked for them.
  fireEvent.click(within(sheet).getByRole('button', { name: 'Mark as paid' }))
  expect(sheet).toHaveTextContent('Choose yes or no.')
  expect(saved!.card!.billPayments).toBeUndefined()
  fireEvent.click(within(question).getByRole('radio', { name: 'Yes, don’t take it off again' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Mark as paid' }))
  expect(potBalance(saved!, 'bills', TODAY).balancePence).toBe(15000)
  expect(sheet).toHaveTextContent('£150.00 spare')
  expect(within(sheet).queryByRole('list', { name: 'Still to come' })).not.toBeInTheDocument()
  expect(window.document.activeElement).toHaveTextContent('£150.00 spare')
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(saved!.card!.billPayments).toBeUndefined()
})

it('picks the answer from the date, takes another source, and offers a changed price to the plan', () => {
  let saved: BudgetDocument | undefined
  render(<Live initial={household()} onChange={next => { saved = next }}/>)
  const sheet = startMarking()
  fireEvent.change(within(sheet).getByLabelText('Date paid'), { target: { value: '2026-12-17' } })
  expect(within(sheet).getByRole('radio', { name: 'Yes, don’t take it off again' })).toBeChecked()
  fireEvent.change(within(sheet).getByLabelText('Paid from'), { target: { value: 'pot:spare' } })
  fireEvent.click(within(sheet).getByRole('radio', { name: 'No, take it off now' }))
  fireEvent.change(within(sheet).getByLabelText('Amount'), { target: { value: '395' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Mark as paid' }))
  expect(potBalance(saved!, 'spare', TODAY).balancePence).toBe(60500)
  expect(potBalance(saved!, 'bills', TODAY).balancePence).toBe(15000)
  expect(sheet).toHaveTextContent('You paid £395.00 for Car insurance. Your plan says £420.00.')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Update from January' }))
  expect(itemsIn(saved!.budget, '2027-01')[0]!.entryAmountPence).toBe(39500)
  expect(sheet).not.toHaveTextContent('Your plan says')
  // It can be changed or taken back later, from what has gone out.
  fireEvent.click(within(sheet).getByRole('button', { name: /^Gone out/ }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Change Car insurance' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Not paid after all' }))
  expect(saved!.card!.billPayments).toBeUndefined()
  expect(sheet).toHaveTextContent('£270.00 short')
})

/** Nothing is chosen for you: take the first source unless one already is. */
function chooseFirst(within_: { queryAllByRole: (role: 'radio') => HTMLElement[] }) {
  const radios = within_.queryAllByRole('radio') as HTMLInputElement[]
  if (radios.length && !radios.some(radio => radio.checked)) fireEvent.click(radios[0]!)
}

// ——— The month trend ———
const amex = { id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [] }
const buy = (id: string, date: string, potId: string, pence: number): CardTransaction => ({
  id, cardId: 'amex', date, description: 'SHOP', merchant: 'SHOP', amountPence: pence, kind: 'purchase', cardSuffix: '41001', statementKey: statementFor(date, amex), importedAt: 'x',
  sort: { lines: [{ amountPence: pence, destination: { kind: 'pot', potId } } as SplitLine], by: 'person', at: 'x' },
})
function tracked(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.categories = [{ id: 'c', name: 'Spending' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'rent', name: 'Rent', accountId: 'joint' }]
  const item = (id: string, potId: string, pence: number, extra = {}) => ({ id, name: id, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly' as const, destination: { kind: 'pot' as const, potId }, funding: 'equal' as const, ...extra })
  setMonth(document.budget, '2026-08', [item('g', 'groceries', 30000), item('r', 'rent', 100000, { bill: { paidBy: 'direct-debit', day: 1 } })])
  const rows = [
    ...['09', '10', '11'].flatMap(m => [buy(`a${m}`, `2026-${m}-05`, 'groceries', 20000), buy(`b${m}`, `2026-${m}-25`, 'groceries', 10000)]),
    buy('d1', '2026-12-03', 'groceries', 8000), buy('d2', '2026-12-19', 'groceries', 6000),
  ]
  document.card = { ...emptyCardTracker(), cards: [amex], pots: { rent: { kind: 'carries-over' } }, transactions: rows }
  return document
}
const sheetFor = (potId: string, linkLabel?: string, document = tracked(), month = '2026-12', today = '2026-12-20') => render(<PotSheet document={document} setDocument={() => {}} potId={potId} month={month} today={today} onClose={() => {}} onTransactions={() => {}} onCheck={() => {}} onToast={() => {}} linkLabel={linkLabel}/>)

it('shows a tracked pot its sentence and its chart under the figure', () => {
  sheetFor('groceries')
  const sheet = screen.getByRole('dialog', { name: 'Groceries' })
  expect(sheet).toHaveTextContent(/Heading for about £\d+\. Usually about £300, from September to November\./)
  expect(within(sheet).getByRole('img', { name: /Groceries, December/ })).toBeInTheDocument()
})

it('shows a bills pot neither the sentence nor the chart', () => {
  sheetFor('rent')
  const sheet = screen.getByRole('dialog', { name: 'Rent' })
  expect(within(sheet).queryByRole('img')).not.toBeInTheDocument()
  expect(sheet).not.toHaveTextContent('Heading for')
})

it('names the link to the record as it is told to, and as Spending by default', () => {
  const { unmount } = sheetFor('groceries')
  expect(screen.getByRole('button', { name: 'See in Spending' })).toBeInTheDocument()
  unmount()
  sheetFor('groceries', 'All Groceries transactions')
  expect(screen.getByRole('button', { name: 'All Groceries transactions' })).toBeInTheDocument()
})

it('draws a past month that is not recorded to its end like the current one, and says nothing of pace for a pot with no plan', () => {
  // November seen on 2 December, recorded to 28 November: the dot and the estimate stay.
  const document = tracked()
  document.card!.transactions = document.card!.transactions.filter(row => row.date <= '2026-11-28' && row.date >= '2026-09-01')
  const { container, unmount } = sheetFor('groceries', undefined, document, '2026-11', '2026-12-02')
  expect(screen.getByRole('dialog')).not.toHaveTextContent('Ended')
  expect(container.ownerDocument.querySelector('.trend-ahead')).not.toBeNull()
  unmount()
  const unplanned = tracked()
  setMonth(unplanned.budget, '2026-08', itemsIn(unplanned.budget, '2026-08').filter(item => item.id !== 'g'))
  sheetFor('groceries', undefined, unplanned)
  expect(screen.getByRole('dialog')).not.toHaveTextContent(/even pace|Heading for/)
})
