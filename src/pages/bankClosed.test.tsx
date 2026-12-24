// @vitest-environment jsdom
// A linked pot closed at the bank while a screen is open: it holds nothing, nothing is asked of it, and each screen says to unlink it.
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import type { AccountData } from '../domain/accountData'
import type { BudgetDocument } from '../domain/budgetDocument'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import { bankMove } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, paidIn } from '../test/linkedHousehold'
import { CheckPots } from './CheckPots'
import { Home } from './Home'
import { renderLinked } from './linkedBank.testkit'
import { MovesPage } from './MovesPage'
import { PaydayFlow } from './PaydayFlow'
import { PayPage } from './PayPage'
import { PotSheet } from './PotSheet'
import { TransfersFlow } from './TransfersFlow'

const noop = () => {}
let today = '2026-12-15'
const at = (time: string) => new Date(`${today}T${time}:00`).toISOString()
const start = (day: string) => { today = day; vi.setSystemTime(new Date(at('09:41'))) }
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }) })
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })

const read = (): AccountData => bankData([], { at: at('09:12') })
/** The same, with this pot emptied and closed since. */
const without = (potId: string): AccountData => { const data = read(); return { ...data, links: data.links.map(link => link.potId === potId ? { ...link, closedAt: at('09:38') } : link), moves: [bankMove('closing', potId, -400000, at('09:35'))] } }
const sorted = (): BudgetDocument => { const document = baselineDocument(); document.card!.transactions = document.card!.transactions.filter(row => row.sort); return document }
const show = (document: BudgetDocument, draw: (document: BudgetDocument, setDocument: never) => ReactNode, as = 'ada') => renderLinked(document, read(), today, (shown, set) => draw(shown, set as never), { as, bank: { lastGoodAt: () => at('09:38') } })
const said = (name: string) => `${name} is closed at Made-up bank, so unlink it in Settings`

it('is a to-do on Home that opens Settings, with nothing else asked of the pot', () => {
  start('2026-12-15')
  const onOpen = vi.fn(), page = show(sorted(), (document, setDocument) => <Home document={document} setDocument={setDocument} today={today} onOpen={onOpen}/>)
  expect(screen.queryByText('Unlink Bills')).toBeNull()
  page.set({ data: without('bills') })
  fireEvent.click(screen.queryByRole('button', { name: /^Show \d+ more$/ }) ?? document.body)
  const row = screen.getByText('Unlink Bills').closest('button')!
  expect(row).toHaveTextContent('Closed at Made-up bank')
  expect(document.querySelector('[data-pot=bills]')).toHaveTextContent('Bills£0.00Closed at Made-up bank')
  fireEvent.click(row)
  expect(onOpen).toHaveBeenCalledWith({ view: 'settings', section: 'accounts' })
  expect(document.body).not.toHaveTextContent(/Bills is £[\d,.]+ short|£4,000.00 left Bills/)
})

it('says so in the pot, with nothing to find', () => {
  start('2026-12-09')
  const page = show(baselineDocument(), (document, setDocument) => <PotSheet document={document} setDocument={setDocument} potId="bills" month="2026-12" today={today} onClose={noop} onTransactions={noop} onToast={noop} onCheck={noop}/>)
  page.set({ data: without('bills') })
  expect(screen.getByRole('list', { name: 'How this adds up' })).toHaveTextContent('In BillsClosed at Made-up bank£0.00')
  expect(screen.getByText(`${said('Bills')}.`)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Find/ })).toBeNull()
  expect(document.body).not.toHaveTextContent(/short/)
})

it('says so in a spending pot, and in Check pots', () => {
  start('2026-12-15')
  const sheet = show(baselineDocument(), (document, setDocument) => <PotSheet document={document} setDocument={setDocument} potId="groceries" month="2026-12" today={today} onClose={noop} onTransactions={noop} onToast={noop} onCheck={noop}/>)
  sheet.set({ data: without('groceries') })
  expect(screen.getByText(`${said('Groceries')}.`)).toBeInTheDocument()
  expect(document.body).not.toHaveTextContent('£0.00 left')
  expect(document.body).not.toHaveTextContent('may have less')
  cleanup()
  const check = show(baselineDocument(), (document, setDocument) => <CheckPots document={document} setDocument={setDocument} today={today} now={() => new Date()} onMoves={noop} onDone={noop}/>)
  check.set({ data: without('groceries') })
  const row = within(screen.getByRole('region', { name: 'Monzo Joint' })).getByText('Groceries').closest('[role=row]')!
  expect(row).toHaveTextContent('Groceries£0.00Closed at Made-up bank · unlink it in Settings')
})

it('leaves its payday move out of what is asked for, and keeps the rest', () => {
  start('2026-11-30')
  const month = '2026-12', joint = ['bills', 'groceries', 'holidays', 'emergency'].map(id => `household:move:${id}`)
  const document = paydaySteps(monthPaydayPlans(paidIn(), month).plans).filter(step => !joint.includes(step.key)).reduce((next, step) => setStepTick(next, month, step.key, step.amountPence, new Date(at('09:00')), 'ada'), paidIn())
  const page = show(document, (current, setDocument) => <PaydayFlow document={current} setDocument={setDocument} month={month} onMonthChange={noop} today={today}/>)
  page.set({ data: without('bills') })
  const card = screen.getByRole('group', { name: 'From Monzo Joint' })
  expect(card).toHaveTextContent(`${said('Bills')}. North ticks these when Made-up bank shows them.`)
  expect(within(card).queryByText(/^Move £[\d,.]+ to Bills/)).toBeNull()
  expect(within(card).getByText(/^Move £[\d,.]+ to Groceries/)).toBeInTheDocument()
  cleanup()
  const alone = show(document, (current, setDocument) => <TransfersFlow document={current} setDocument={setDocument} month={month} joint today={today} onClose={noop} onPayday={noop} onJoint={noop}/>)
  alone.set({ data: without('bills') })
  expect(screen.queryByText(/^Move £[\d,.]+ to Bills/)).toBeNull()
})

it('asks for no money into the card’s pot once that is closed, and says to check the bill', () => {
  start('2026-12-15')
  const page = show(sorted(), (document, setDocument) => <MovesPage document={document} setDocument={setDocument} today={today} onDone={noop}/>)
  expect(document.body).toHaveTextContent('£140.59')
  page.set({ data: without('amex-pot') })
  expect(document.body).not.toHaveTextContent('£140.59')
  expect(document.body).toHaveTextContent(`${said('Amex')}What’s left to move shows once it’s unlinked.`)
  cleanup()
  const pay = show(sorted(), (document, setDocument) => <PayPage document={document} setDocument={setDocument} statementKey="amex:2026-11-24" today={today} now={() => new Date()} onMove={noop} onAnswer={noop} onSort={noop}/>)
  pay.set({ data: without('amex-pot') })
  expect(document.body).toHaveTextContent(`${said('Amex')}. Check the bill isn’t already paid.`)
  expect(screen.queryByRole('button', { name: /Top up/ })).toBeNull()
  expect(document.body).not.toHaveTextContent(/short/)
})
