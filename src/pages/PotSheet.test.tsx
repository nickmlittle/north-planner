// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { BANK_MARK } from '../domain/bankRecords'
import { emptyCardTracker, statementFor, type CardTransaction, type SplitLine } from '../domain/cardTracker'
import { settleOutKey } from '../domain/cardStatements'
import type { BudgetDestination } from '../domain/monthlyBudget'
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

/** Car insurance, recorded as paid from this source on 10 December, with its form open. */
function changePayment(source: BudgetDestination, prepare: (document: BudgetDocument) => void) {
  const initial = household(), payment = { itemId: 'insurance', month: '2026-12', date: '2026-12-10', pence: 42000, source, inBalance: false, at: '2026-12-10T09:00:00.000Z' }
  initial.card!.billPayments = [payment]
  prepare(initial)
  const page = { initial, payment, saved: initial, sheet: undefined as unknown as HTMLElement }
  render(<Live initial={initial} onChange={next => { page.saved = next }}/>)
  page.sheet = openBills()
  fireEvent.click(within(page.sheet).getByRole('button', { name: /^Gone out/ }))
  fireEvent.click(within(page.sheet).getByRole('button', { name: 'Change Car insurance' }))
  return page
}
const joint: BudgetDestination = { kind: 'account', accountId: 'joint' }
const addMain = (checkedAt: string) => (document: BudgetDocument) => {
  document.budget.pots.push({ id: 'main', name: 'Main', accountId: 'joint', main: true })
  document.card!.accounts = { joint: { checkedBalance: { pence: 80000, at: checkedAt } } }
}

it.each([['before', '2026-12-05T08:00:00.000Z'], ['after', '2026-12-18T08:00:00.000Z']])('keeps a payment from an account on its main pot when it’s saved untouched, with the balance entered %s it', (_, checkedAt) => {
  const page = changePayment(joint, addMain(checkedAt))
  expect(within(page.sheet).getByLabelText('Paid from')).toHaveValue('pot:main')
  fireEvent.click(within(page.sheet).getByRole('button', { name: 'Save' }))
  expect(page.saved.card!.billPayments).toMatchObject([{ date: page.payment.date, pence: page.payment.pence, source: { kind: 'pot', potId: 'main' }, at: page.payment.at }])
  for (const potId of ['main', 'bills', 'spare']) expect(potBalance(page.saved, potId, TODAY).balancePence).toBe(potBalance(page.initial, potId, TODAY).balancePence)
  // Undo puts back exactly what was there.
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(page.saved.card!.billPayments).toEqual([page.payment])
})

it('keeps a payment on a pot that has since closed at the bank, and offers that pot for no other payment', () => {
  const close = (document: BudgetDocument) => { document.card!.pots.spare!.checkedBalance = { pence: 0, at: '2026-12-18T08:00:00.000Z', by: BANK_MARK, closed: true } }
  const page = changePayment({ kind: 'pot', potId: 'spare' }, close)
  expect(within(page.sheet).getByLabelText('Paid from')).toHaveValue('pot:spare')
  fireEvent.click(within(page.sheet).getByRole('button', { name: 'Save' }))
  expect(page.saved.card!.billPayments).toMatchObject([{ source: { kind: 'pot', potId: 'spare' }, at: page.payment.at }])
  cleanup()
  const other = household()
  close(other)
  render(<Live initial={other}/>)
  expect(within(within(startMarking()).getByLabelText('Paid from')).queryByRole('option', { name: /Spare/ })).not.toBeInTheDocument()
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

// ——— A purchase sorted to another pot after its money moved: that money is still to come back ———
const pence = (text: string | null | undefined) => { const [, minus, amount] = text!.match(/(−?)£([\d,.]+)/)!; return Math.round(Number(amount!.replaceAll(',', '')) * 100) * (minus ? -1 : 1) }
/** The amounts on a list's own lines, leaving out the rows opened inside one. */
const amountsOn = (list: HTMLElement) => [...list.children].map(line => pence(line.querySelector('.pot-row__amount')!.textContent))
const total = (amounts: number[]) => amounts.reduce((all, amount) => all + amount, 0)

/** £150 in Bills, with £30 of shopping that moved out of it before being sorted to Spare. */
function sortedElsewhere(...more: CardTransaction[]): BudgetDocument {
  const document = household()
  document.card = { ...document.card!, cards: [amex], transactions: [{ ...buy('moved', '2026-12-10', 'spare', 3000), merchant: 'Hardware shop' }, ...more],
    moves: [{ id: 'm', cardId: 'amex', at: '2026-12-12T08:00:00.000Z', transactions: [{ transactionId: 'moved', lines: [{ amountPence: 3000, destination: { kind: 'pot', potId: 'bills' } }] }] }] }
  return document
}

it('shows money still to come back to a bills pot, so its lines add up to the figure', () => {
  sheetFor('bills', undefined, sortedElsewhere(), '2026-12', TODAY)
  const sheet = screen.getByRole('dialog', { name: 'Bills' }), sum = within(sheet).getByRole('list', { name: 'How this adds up' })
  // £150 in the pot and £30 to come back, less the £420 bill.
  expect(sheet).toHaveTextContent('£240.00 short')
  expect(amountsOn(sum)).toEqual([15000, -42000, 3000])
  expect(sum).not.toHaveTextContent('not moved')
  fireEvent.click(within(sum).getByRole('button', { name: /^Amex, to come back/ }))
  const rows = within(sum).getByRole('list', { name: 'Amex, to come back' })
  expect(rows).toHaveTextContent('Hardware shop')
  expect(amountsOn(rows)).toEqual([3000])
})

it('opens money to come back on rows that add up to it, with spending still to move taken off', () => {
  sheetFor('bills', undefined, sortedElsewhere(buy('new', '2026-12-14', 'bills', 1000)), '2026-12', TODAY)
  const sheet = screen.getByRole('dialog', { name: 'Bills' }), sum = within(sheet).getByRole('list', { name: 'How this adds up' })
  expect(sheet).toHaveTextContent('£250.00 short')
  expect(total(amountsOn(sum))).toBe(-25000)
  fireEvent.click(within(sum).getByRole('button', { name: /^Amex, to come back/ }))
  expect(amountsOn(within(sum).getByRole('list', { name: 'Amex, to come back' }))).toEqual([-1000, 3000])
})

it('still shows money to come back when no purchases account for it', () => {
  // Moved at settle up, once for the whole bill, so North can't say which purchase it was.
  const document = sortedElsewhere(buy('kept', '2026-12-14', 'bills', 1000))
  document.card!.moves = []
  document.card!.statements = { [statementFor('2026-12-10', amex)]: { cardId: 'amex', closeDate: '2026-12-24', ticks: { [settleOutKey('bills')]: { amountPence: 4000, at: '2026-12-15T08:00:00.000Z' } } } }
  sheetFor('bills', undefined, document, '2026-12', TODAY)
  const sheet = screen.getByRole('dialog', { name: 'Bills' }), sum = within(sheet).getByRole('list', { name: 'How this adds up' })
  expect(sheet).toHaveTextContent('£240.00 short')
  expect(amountsOn(sum)).toEqual([15000, -42000, 3000])
  expect(sum).toHaveTextContent('Amex, to come back')
  expect(within(sum).queryByRole('button', { name: /to come back/ })).not.toBeInTheDocument()
})

it('keeps calling spending still in a bills pot not moved', () => {
  sheetFor('bills', undefined, sortedElsewhere(buy('new', '2026-12-14', 'bills', 5000)), '2026-12', TODAY)
  const sum = screen.getByRole('list', { name: 'How this adds up' })
  expect(screen.getByRole('dialog', { name: 'Bills' })).toHaveTextContent('£290.00 short')
  expect(amountsOn(sum)).toEqual([15000, -42000, -2000])
  fireEvent.click(within(sum).getByRole('button', { name: /^Amex, not moved/ }))
  expect(amountsOn(within(sum).getByRole('list', { name: 'Amex, not moved' }))).toEqual([5000, -3000])
})
