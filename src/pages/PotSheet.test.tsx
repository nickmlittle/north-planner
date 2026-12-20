// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { potBalance } from '../domain/potBalances'
import { parseNavigation } from '../state/navigation'
import { Home } from './Home'

afterEach(() => { cleanup(); window.localStorage.clear() })
const TODAY = '2026-12-18'

function household(checked: number | null = 15000): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.categories = [{ id: 'c', name: 'Home' }]
  document.budget.pots = [{ id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'spare', name: 'Spare', accountId: 'joint' }]
  document.budget.incomeSources = [{ id: 'a', personId: 'ada', name: 'Job', type: 'employment', baseAmountPence: 300000, changes: {}, payday: { day: 31, ifNotWorkingDay: 'previous' } }]
  document.budget.snapshots = { '2026-11': { items: [{ id: 'insurance', name: 'Car insurance', categoryId: 'c', funding: 'equal', frequency: 'annually', entryAmountPence: 42000, amountPence: 3500, destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 20, month: 12 } }] } }
  const at = '2026-12-18T08:00:00.000Z'
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: { bills: { kind: 'carries-over', ...checked === null ? {} : { checkedBalance: { pence: checked, at } } }, spare: { kind: 'carries-over', checkedBalance: { pence: 100000, at } } } }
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
  let saved: BudgetDocument | undefined
  render(<Live initial={household()} onChange={next => { saved = next }}/>)
  const sheet = openBills()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Find £270.00 for Bills' }))
  fireEvent.click(within(sheet).getByRole('radio', { name: /^Spare/ }))
  chooseFirst(within(sheet))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Take it from here' }))
  fireEvent.click(within(sheet).getByRole('button', { name: /Sent it/ }))
  expect(potBalance(saved!, 'bills', TODAY).freePence).toBe(0)
  expect(potBalance(saved!, 'spare', TODAY).balancePence).toBe(73000)
  expect(sheet).toHaveTextContent('Covered')
  expect(sheet).not.toHaveTextContent('£0.00 spare')
  // It's a move, not a balance check, and focus lands on the answer.
  expect(saved!.card!.potMoves).toHaveLength(1)
  expect(saved!.card!.pots.spare!.checkedBalance!.pence).toBe(100000)
  expect(window.document.activeElement).toHaveTextContent('Covered')
})

it('keeps a step already sent when the panel is closed part way', () => {
  let saved: BudgetDocument | undefined
  render(<Live initial={household()} onChange={next => { saved = next }}/>)
  const sheet = openBills()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Find £270.00 for Bills' }))
  fireEvent.click(within(sheet).getByRole('radio', { name: /^Spare/ }))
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
  expect(saved!.budget.snapshots['2027-01']!.items[0]!.entryAmountPence).toBe(39500)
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
