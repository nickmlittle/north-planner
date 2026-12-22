// @vitest-environment jsdom
// Two people, one budget: Ada has something open or has just pressed something, Ben saves, and Ada comes back to it.
// Whatever Ada does next, Ben's change stays unless Ada has seen it. All through the real shared editor.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { recordBillPayment } from '../domain/billPayments'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { addRule, clearWaiting, markWaiting, sortTransaction, updateRule } from '../domain/cardSorting'
import { pickRefundPurchase } from '../domain/cardRefunds'
import { SETTLE_PAY_KEY, setSettleTick } from '../domain/cardStatements'
import { emptyCardTracker } from '../domain/cardTracker'
import { monthPaydayPlans } from '../domain/monthStages'
import { monthlyContributionPence, resolveBudget, updateBudgetAtMonth } from '../domain/monthlyBudget'
import { confirmPay, setPayDate } from '../domain/payConfirmation'
import { removePot } from '../domain/potRemoval'
import { pot, sortHousehold, tx } from '../domain/sort.testkit'
import { potBalance } from '../domain/potBalances'
import { recordPotMove, removePotMove } from '../domain/topUp'
import { saveUsualCover, usualCover } from '../domain/usualCover'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import { Home } from './Home'
import { PayPage } from './PayPage'
import { PaydayFlow } from './PaydayFlow'
import { SettingsPage } from './SettingsPage'
import { renderShared } from './shared.testkit'
import { SortPage } from './SortPage'
import { SpendingRecordView } from './SpendingRecordView'
import { TransfersFlow } from './TransfersFlow'
import { itemsIn, setMonth, setMonths } from '../test/months'

const api = vi.hoisted(() => ({ getHouseholdBudgetRoute: vi.fn(), readHouseholdBudget: vi.fn(), submitHouseholdBudget: vi.fn() }))
vi.mock('../state/householdBudgetApi', async original => ({ ...await original<typeof import('../state/householdBudgetApi')>(), ...api }))

type SetDocument = Dispatch<SetStateAction<BudgetDocument>>
type Change = (document: BudgetDocument) => BudgetDocument
const CHANGED = 'Changed since, so it wasn’t undone'
const HELD = 'didn’t save it to the shared budget'
const LATER = new Date('2026-12-24T18:00:00Z')
const baseline = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!

let app: ReturnType<typeof renderShared>
/** Past the save's wait, and any guard against a double tap. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(1100))
async function show(initial: BudgetDocument, screen: (document: BudgetDocument, setDocument: SetDocument) => ReactNode) {
  app = renderShared(api, initial, screen)
  await settle()
}
const server = () => app.server.document
const rename: Change = document => ({ ...document, household: { ...document.household, name: 'Theirs' } })
const click = (name: string | RegExp, inside: HTMLElement = document.body) => fireEvent.click(within(inside).getByRole('button', { name }))
const dialog = () => screen.getByRole('dialog')
const undo = () => fireEvent.click(screen.getAllByRole('button', { name: 'Undo' }).at(-1)!)
/** Undo in the toast, or in the line above the rows: not one on a row of its own. */
const pageUndo = () => fireEvent.click([...document.querySelectorAll<HTMLElement>('.toast button, .placed-notice button')].find(button => button.textContent === 'Undo')!)

beforeEach(() => { vi.resetAllMocks(); vi.useFakeTimers(); localStorage.setItem('north.transferPerson', 'ada') })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear() })

// ——— Undo ———

const home = (today: string) => (document: BudgetDocument, setDocument: SetDocument) => <Home document={document} setDocument={setDocument} month={today.slice(0, 7)} today={today} onOpen={() => {}}/>
const bothPaid = (month: string) => (document: BudgetDocument) => ['ada', 'ben'].reduce((next, id) => confirmPay(next, month, id, new Date('2026-11-01T09:00:00Z')), document)
const itemOf = (document: BudgetDocument, name: string, month: string) => resolveBudget(document.budget, month).items.find(item => item.name === name)!
const editItem = (month: string, id: string, pence: number): Change => document => ({ ...document, budget: updateBudgetAtMonth(document.budget, month, items => items.map(item => item.id === id ? { ...item, entryAmountPence: pence, amountPence: monthlyContributionPence(pence, item.frequency) } : item)) })
const allTasks = () => { const list = screen.getByRole('region', { name: 'To do' }), more = within(list).queryByRole('button', { name: /^Show \d+ more/ }); if (more) fireEvent.click(more); return list }

const JANUARY = '2027-01'
const january = (): BudgetDocument => ({ ...baseline(), payDates: { [JANUARY]: { ada: '2026-12-23', ben: '2026-12-24' } } })
const januarySteps = (document: BudgetDocument) => paydaySteps(monthPaydayPlans(document, JANUARY).plans)
const tickBut = (document: BudgetDocument, left: (key: string) => boolean) =>
  januarySteps(document).filter(step => !left(step.key)).reduce((next, step) => setStepTick(next, JANUARY, step.key, step.amountPence, new Date('2026-12-23T09:00:00Z'), 'ada'), document)
const flow = (joint: boolean) => (document: BudgetDocument, setDocument: SetDocument) => <TransfersFlow document={document} setDocument={setDocument} month={JANUARY} today="2026-12-24" joint={joint} onClose={() => {}} onPayday={() => {}} onJoint={() => {}}/>
const payday = (document: BudgetDocument, setDocument: SetDocument) => <PaydayFlow document={document} setDocument={setDocument} month={JANUARY} person="ada" onMonthChange={() => {}} onOpenTarget={() => {}} onEditIncome={() => {}} today="2026-12-24"/>
const bothIn = () => bothPaid(JANUARY)(january())
const tick = (key: string) => (document: BudgetDocument) => document.ticks?.[JANUARY]?.[key]
const benTicks = (key: string): Change => document => setStepTick(document, JANUARY, key, 100, LATER, 'ben')
const stepRow = (key: string, state: 'Sent it' | 'Undo') => {
  // The rows are in the order of the steps they show, so find one by its amount.
  const step = januarySteps(app.editor.current.document!).find(row => row.key === key)!
  const amount = (step.amountPence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 })
  return within([...document.querySelectorAll<HTMLElement>('.step')].find(row => row.querySelector('.step__text')!.textContent!.includes(amount))!).getByRole('button', { name: state })
}

function billHousehold(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.categories = [{ id: 'c', name: 'Home' }]
  document.budget.pots = [{ id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }]
  document.budget.incomeSources = [{ id: 'a', personId: 'ada', name: 'Job', type: 'employment', baseAmountPence: 300000, changes: {}, payday: { day: 31, ifNotWorkingDay: 'previous' } }]
  setMonths(document.budget, { '2026-11': [{ id: 'insurance', name: 'Car insurance', categoryId: 'c', funding: 'equal', frequency: 'annually', entryAmountPence: 42000, amountPence: 3500, destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 20, month: 12 } }] })
  document.card = { ...emptyCardTracker(), pots: { bills: { kind: 'carries-over', checkedBalance: { pence: 15000, at: '2026-12-17T08:00:00.000Z' } } } }
  return document
}
/** Bills £45 short, with House (£100) and Car (£500) to take it from. `houseOwes` leaves House short once £45 has gone. */
function findHousehold(houseOwes = false): BudgetDocument {
  const document = billHousehold(), checked = (pence: number) => ({ kind: 'carries-over' as const, checkedBalance: { pence, at: '2026-12-17T08:00:00.000Z' } })
  // No pay to ask about, so the short pot leads the card.
  document.budget.incomeSources = []
  document.budget.pots.push({ id: 'house', name: 'House', accountId: 'joint' }, { id: 'car', name: 'Car', accountId: 'joint' })
  document.card!.pots = { bills: checked(37500), house: checked(10000), car: checked(50000) }
  if (houseOwes) setMonth(document.budget, '2026-11', [...itemsIn(document.budget, '2026-11'), { id: 'water', name: 'Water', categoryId: 'c', funding: 'equal', frequency: 'monthly', entryAmountPence: 8000, amountPence: 8000, destination: pot('house'), bill: { paidBy: 'direct-debit', day: 22 } }])
  return document
}
const benMoves = (pence: number, id = 'ben'): Change => document => recordPotMove(document, { id, from: pot('car'), to: pot('bills'), pence }, new Date('2026-12-18T09:30:00Z'))
/** What North has in House. */
const houseHas = (pence: number): Change => document => ({ ...document, card: { ...document.card!, pots: { ...document.card!.pots, house: { ...document.card!.pots.house, checkedBalance: { pence, at: '2026-12-18T09:30:00.000Z' } } } } })
const choose = (value: string) => fireEvent.change(within(dialog()).getByLabelText('Take it from'), { target: { value } })
/** Find all of it in one source, past the wait for a double tap. */
const cover = (value: string) => { choose(value); act(() => vi.advanceTimersByTime(500)); click(/^I’ve moved/, dialog()) }
/** In the picker, take an amount, or all that's still to find, from a source. */
const takeFrom = (source: RegExp, amount?: string) => {
  if (amount) fireEvent.change(within(dialog()).getByLabelText('Amount'), { target: { value: amount } })
  fireEvent.click(within(dialog()).getByRole('radio', { name: source }))
  click('Take it from here', dialog())
}
const asks = (amount: string) => expect(within(dialog()).getByRole('group', { name: `Where do you want to take ${amount} from?` })).toBeInTheDocument()
const openFind = () => { click(/^Open Bills, /); click('Find £45.00 for Bills', dialog()) }
const potMoves = (document: BudgetDocument) => document.card!.potMoves
const movesGone: Change = document => potMoves(document)!.reduce((next, move) => removePotMove(next, move.id), document)
const NOVEMBER = 'amex:2026-11-24'
function closedBill(): BudgetDocument {
  const document = billHousehold()
  document.card = {
    ...document.card!,
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }, { suffix: '41009', personId: 'ben' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    transactions: [tx('tesco', '2026-11-03', 'TESCO', 5000, { statementKey: NOVEMBER, sort: { lines: [{ amountPence: 5000, destination: pot('bills') }], by: 'person', at: '2026-11-04T09:00:00.000Z' } })],
    upToDate: { amex: '2026-12-17T09:00:00Z' },
  }
  return document
}

const sort = (document: BudgetDocument, setDocument: SetDocument) => <SortPage document={document} setDocument={setDocument} today="2026-12-20" onOpenCardSettings={() => {}} onMoves={() => {}}/>
const record = (document: BudgetDocument, setDocument: SetDocument) => <SpendingRecordView document={document} setDocument={setDocument} month="2026-12" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today="2026-12-20"/>
const rowNamed = (name: string) => [...document.querySelectorAll<HTMLElement>('.txn')].find(row => row.querySelector('.txn__name')?.textContent === name)!
const transaction = (document: BudgetDocument, id: string) => { const { sort, waiting } = document.card!.transactions.find(row => row.id === id)!; return { sort, waiting } }
const sortTo = (id: string, amountPence: number, potId: string): Change => document => sortTransaction(document, id, [{ amountPence, destination: pot(potId) }], LATER)
const openForm = (name: string) => { fireEvent.click(within(rowNamed(name)).getAllByRole('button')[0]!); fireEvent.click(screen.getByText('More pots')) }
const openPanel = (name: string) => { openForm(name); click('Ask or make a rule') }
const choosePot = (name: RegExp) => { click('All pots and accounts', dialog()); click(name, within(dialog()).getByRole('region', { name: /Joint/ })) }
const returning = () => sortTransaction(sortHousehold(), 'amazon', [{ amountPence: 5299, destination: pot('groceries'), item: 'Coat', expectingBack: true }], new Date('2026-12-18T12:00:00Z'))

type Case = { name: string; now: string; start: () => BudgetDocument; screen: (document: BudgetDocument, setDocument: SetDocument) => ReactNode; press: () => void; undo?: () => void; theirs: Change; read: (document: BudgetDocument) => unknown }
const cases: Case[] = [
  { name: 'a renewal’s Same price', now: '2026-11-30', start: baseline, screen: home('2026-11-30'), press: () => { allTasks(); click('Same price: Breakdown cover’s price') },
    theirs: document => ({ ...document, bills: { ...document.bills!, renewals: { [itemOf(document, 'Breakdown cover', '2026-12').id]: '2027-12-06' } } }), read: document => document.bills?.renewals[itemOf(document, 'Breakdown cover', '2026-12').id] },
  { name: 'a renewal’s new price', now: '2027-01-06', start: baseline, screen: home('2027-01-06'), press: () => {
    fireEvent.click(within(allTasks()).getByText('Home insurance’s price').closest('button')!)
    fireEvent.change(within(dialog()).getByLabelText(/New price/), { target: { value: '1300.00' } })
    click('Save new price', dialog())
  }, theirs: document => editItem(JANUARY, itemOf(document, 'Home insurance', JANUARY).id, 7700)(document), read: document => [itemOf(document, 'Home insurance', JANUARY), document.bills?.renewals[itemOf(document, 'Home insurance', JANUARY).id]] },
  { name: 'Yes, it’s in', now: '2026-12-23', start: january, screen: home('2026-12-23'), press: () => click('Yes, it’s in'),
    theirs: document => confirmPay(document, JANUARY, 'ada', LATER, 'ben'), read: document => document.payConfirmations?.[JANUARY]?.ada },
  { name: 'a bill marked paid', now: '2026-12-18', start: billHousehold, screen: home('2026-12-18'), press: () => { click(/^Open Bills, /); click('Mark Car insurance as paid'); click('Mark as paid', dialog()) },
    theirs: document => recordBillPayment(document, { ...document.card!.billPayments![0]!, pence: 41000 }, LATER), read: document => document.card!.billPayments },
  { name: 'Find, in its toast', now: '2026-12-18', start: findHousehold, screen: home('2026-12-18'), press: () => { openFind(); cover('pot:house') }, theirs: movesGone, read: potMoves },
  { name: 'the card’s Find, once it has given way to another pot', now: '2026-12-18', start: () => findHousehold(true), screen: home('2026-12-18'), press: () => { click('Find £45'); cover('pot:house') }, undo: pageUndo, theirs: movesGone, read: potMoves },
  { name: 'Paid it', now: '2026-12-18', start: closedBill, screen: (document, setDocument) => <PayPage document={document} setDocument={setDocument} statementKey={NOVEMBER} today="2026-12-18" onMove={() => {}} onAnswer={() => {}} onSort={() => {}}/>, press: () => click(/^Paid it/), undo: pageUndo,
    theirs: document => setSettleTick(document, NOVEMBER, SETTLE_PAY_KEY, 5000, LATER), read: document => document.card!.statements[NOVEMBER]?.ticks?.[SETTLE_PAY_KEY] },
  { name: 'Payday’s Sent it', now: '2026-12-24', start: bothIn, screen: payday, press: () => fireEvent.click(stepRow('ada:fund:joint', 'Sent it')), undo: pageUndo, theirs: benTicks('ada:fund:joint'), read: tick('ada:fund:joint') },
  { name: 'Payday’s own Undo', now: '2026-12-24', start: () => tickBut(bothIn(), key => key !== 'ada:fund:joint'), screen: payday, press: () => fireEvent.click(stepRow('ada:fund:joint', 'Undo')), undo: pageUndo, theirs: benTicks('ada:fund:joint'), read: tick('ada:fund:joint') },
  { name: 'Do my transfers’ Sent it', now: '2026-12-24', start: bothIn, screen: flow(false), press: () => click('Sent it'), undo: pageUndo, theirs: benTicks('ada:fund:joint'), read: tick('ada:fund:joint') },
  { name: 'the last joint pot move', now: '2026-12-24', start: () => tickBut(bothIn(), key => key === 'household:move:emergency'), screen: flow(true), press: () => click('Sent it'), undo: pageUndo, theirs: benTicks('household:move:emergency'), read: tick('household:move:emergency') },
  { name: 'Sort’s placing', now: '2026-12-20', start: sortHousehold, screen: sort, press: () => fireEvent.click(within(rowNamed('Boots')).getByRole('button', { name: 'Place in Household' })), theirs: sortTo('boots', 1800, 'climbing'), read: document => transaction(document, 'boots') },
  { name: 'Sort’s panel', now: '2026-12-20', start: sortHousehold, screen: sort, press: () => { openPanel('Pret A Manger'); choosePot(/^Bills/) }, theirs: sortTo('pret', 480, 'climbing'), read: document => transaction(document, 'pret') },
  { name: 'Sort’s split', now: '2026-12-20', start: sortHousehold, screen: sort, press: () => { openForm('Pret A Manger'); click(/^Split/); click('Half each', dialog()); click('Save the split', dialog()) }, theirs: sortTo('pret', 480, 'climbing'), read: document => transaction(document, 'pret') },
  { name: 'Sort’s Ask Ben', now: '2026-12-20', start: sortHousehold, screen: sort, press: () => { openPanel('Pret A Manger'); click('Ask Ben', dialog()) }, theirs: document => markWaiting(document, 'pret', { kind: 'discuss' }, 'Ben’s note', LATER), read: document => transaction(document, 'pret') },
  { name: 'Spending’s placing', now: '2026-12-20', start: sortHousehold, screen: record, press: () => { openForm('Book Nook'); fireEvent.click(screen.getByRole('radio', { name: /Climbing/ })); click('Place in Climbing') }, theirs: sortTo('book', 4200, 'groceries'), read: document => transaction(document, 'book') },
  { name: 'Not coming back', now: '2026-12-20', start: returning, screen: record, press: () => { click(/^Expecting back/); click('Coat: not coming back') }, theirs: sortTo('amazon', 5299, 'climbing'), read: document => transaction(document, 'amazon') },
]
describe.each(cases)('Undo of $name', ({ now, start, screen: page, press, undo: pressUndo = undo, theirs, read }) => {
  beforeEach(() => { vi.setSystemTime(new Date(`${now}T10:00:00Z`)) })

  it('works straight after the press', async () => {
    await show(start(), page)
    const before = read(server())
    press()
    pressUndo()
    await settle()
    expect(read(server())).toEqual(before)
    expect(document.body).not.toHaveTextContent(CHANGED)
  })

  it('works once saved, and after something else of theirs arrives', async () => {
    await show(start(), page)
    const before = read(server())
    press()
    await settle()
    expect(read(server())).not.toEqual(before)
    await app.comesBack(rename)
    pressUndo()
    await settle()
    expect(read(server())).toEqual(before)
    expect(server().household.name).toBe('Theirs')
    expect(document.body).not.toHaveTextContent(CHANGED)
  })

  it('leaves their newer change, and says so', async () => {
    await show(start(), page)
    press()
    await settle()
    await app.comesBack(theirs)
    const saved = structuredClone(server())
    pressUndo()
    expect(document.body).toHaveTextContent(CHANGED)
    await settle()
    expect(server()).toEqual(saved)
    expect(app.editor.current).toMatchObject({ save: 'saved', drafts: [] })
  })
})

it('undoing a renewal’s new price leaves what they changed on another item that month', async () => {
  vi.setSystemTime(new Date('2027-01-06T10:00:00Z'))
  await show(baseline(), home('2027-01-06'))
  const { press, read } = cases[1]!, before = read(server())
  press()
  await settle()
  const water = itemOf(server(), 'Water', JANUARY).id
  await app.comesBack(editItem(JANUARY, water, 4321))
  undo()
  await settle()
  expect(read(server())).toEqual(before)
  expect(itemOf(server(), 'Water', JANUARY).entryAmountPence).toBe(4321)
})

it('undoing Same price leaves a new price they set since', async () => {
  vi.setSystemTime(new Date('2026-11-30T10:00:00Z'))
  await show(baseline(), home('2026-11-30'))
  const { press, read } = cases[0]!
  press()
  await settle()
  await app.comesBack(document => editItem('2026-12', itemOf(document, 'Breakdown cover', '2026-12').id, 9900)(document))
  undo()
  await settle()
  expect(read(server())).toBeUndefined()
  expect(itemOf(server(), 'Breakdown cover', '2026-12').entryAmountPence).toBe(9900)
})

it.each([['Sort', sort], ['Spending', record]] as const)('%s keeps Undo when they add a rule, but offers none for a rule made with the placement', async (_, page) => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  await show(sortHousehold(), page)
  const choose = () => choosePot(/^Bills/)
  openPanel('Pret A Manger')
  choose()
  await settle()
  await app.comesBack(document => addRule(document, { contains: 'SOMEWHERE', destination: pot('bills') }, LATER).document)
  undo()
  await settle()
  expect(transaction(server(), 'pret').sort).toBeUndefined()
  openPanel('Pret A Manger')
  fireEvent.click(within(dialog()).getByRole('checkbox', { name: /^Always put/ }))
  choose()
  expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
})

// ——— Forms and confirmations ———

it('keeps their pay date when an open pay date sheet is saved, and saves one opened afresh', async () => {
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
  await show(bothPaid('2026-11')(baseline()), home('2026-11-20'))
  click(/^Change your pay date/)
  await app.comesBack(document => setPayDate(document, '2026-12', 'ada', '2026-11-25'))
  // Saved untouched it asks for nothing, so there's nothing to keep.
  click('Save', dialog())
  await settle()
  expect(server().payDates).toEqual({ '2026-12': { ada: '2026-11-25' } })
  click(/^Change your pay date/)
  fireEvent.change(screen.getByLabelText('Pay date for November'), { target: { value: '2026-11-24' } })
  await app.comesBack(document => setPayDate(document, '2026-12', 'ada', '2026-11-26'))
  click('Save', dialog())
  expect(within(dialog()).getByRole('alert')).toHaveTextContent(HELD)
  await settle()
  expect(server().payDates).toEqual({ '2026-12': { ada: '2026-11-26' } })
  click('Cancel', dialog())
  click(/^Change your pay date/)
  fireEvent.change(screen.getByLabelText('Pay date for November'), { target: { value: '2026-11-24' } })
  click('Save', dialog())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await settle()
  expect(server().payDates).toEqual({ '2026-12': { ada: '2026-11-24' } })
})

it.each([['Sort', sort, 'Corner Bakery', 'bakery', 1200], ['Spending', record, 'Book Nook', 'book', 4200]] as const)('%s keeps their placing when a row open in place is placed', async (_, page, name, id, pence) => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  await show(sortHousehold(), page)
  const placed = screen.queryByRole('button', { name: /^Placed/ })
  if (placed) fireEvent.click(placed)
  const open = () => { openForm(name); fireEvent.click(screen.getByRole('radio', { name: /Climbing/ })) }
  open()
  await app.comesBack(sortTo(id, pence, 'transport'))
  // Pressed again it's the same draft, not another.
  for (let press = 0; press < 3; press++) {
    click('Place in Climbing')
    expect(screen.getByRole('alert')).toHaveTextContent(HELD)
    await settle()
  }
  expect(app.editor.current.drafts).toHaveLength(1)
  expect(transaction(server(), id).sort!.lines[0]!.destination).toEqual(pot('transport'))
  click('Cancel')
  open()
  click('Place in Climbing')
  await settle()
  expect(transaction(server(), id).sort!.lines[0]!.destination).toEqual(pot('climbing'))
})

/** Coat is going back; Hat isn't, yet. The refund came in for the coat. */
const items = (hatToo = false) => [{ amountPence: 2000, destination: pot('groceries'), item: 'Coat', expectingBack: true as const }, { amountPence: 3299, destination: pot('groceries'), item: 'Hat', ...hatToo ? { expectingBack: true as const } : {} }]
function withRefund() {
  const document = sortTransaction(sortHousehold(), 'amazon', items(), new Date('2026-12-18T12:00:00Z'))
  document.card!.transactions.push(tx('refund', '2026-12-19', 'AMAZON REFUND', -2000))
  return document
}
const linesOf = (document: BudgetDocument, id: string) => transaction(document, id).sort?.lines
const chooseOrder = () => fireEvent.click(within(within(dialog()).getByRole('list', { name: 'Orders with returns out' })).getByRole('button'))

it('does not link a return to an order they changed since it was chosen, however often it’s pressed', async () => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  await show(withRefund(), sort)
  fireEvent.click(within(rowNamed('AMAZON REFUND')).getAllByRole('button')[0]!)
  chooseOrder()
  expect(dialog()).toHaveTextContent('£20.00 expected · £20.00 came back')
  await app.comesBack(document => sortTransaction(document, 'amazon', items(true), LATER))
  for (let press = 0; press < 3; press++) {
    click('Link it', dialog())
    expect(within(dialog()).getByRole('alert')).toHaveTextContent(HELD)
    await settle()
  }
  expect(linesOf(server(), 'amazon')!.map(line => line.notComingBackAt)).toEqual([undefined, undefined])
  expect(transaction(server(), 'refund').sort).toBeUndefined()
  expect(app.editor.current.drafts).toHaveLength(1)
  // Chosen again, it shows both, and what's pressed is what's shown.
  chooseOrder()
  expect(within(dialog()).queryByRole('alert')).not.toBeInTheDocument()
  expect(dialog()).toHaveTextContent('£52.99 expected · £20.00 came back')
  click('More to come', dialog())
  await settle()
  expect(linesOf(server(), 'amazon')!.map(line => line.notComingBackAt)).toEqual([undefined, undefined])
  expect(transaction(server(), 'refund').sort).toBeDefined()
})

it('links a return to the order as it was shown', async () => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  await show(withRefund(), sort)
  fireEvent.click(within(rowNamed('AMAZON REFUND')).getAllByRole('button')[0]!)
  chooseOrder()
  click('Link it', dialog())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await settle()
  expect(linesOf(server(), 'amazon')!.map(line => !!line.notComingBackAt)).toEqual([true, false])
})

it('keeps the purchase they linked a refund to after “Not a return” was pressed here', async () => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  const start = sortHousehold()
  start.card!.transactions.push(tx('refund', '2026-12-19', 'Boots', -1000))
  const refundOf = (document: BudgetDocument) => document.card!.transactions.find(row => row.id === 'refund')!.refundOf
  await show(start, sort)
  fireEvent.click([...document.querySelectorAll<HTMLElement>('.txn')].find(row => row.textContent!.includes('10.00') && row.textContent!.includes('Boots'))!.querySelector('button')!)
  click('Not this purchase…', dialog())
  click(/^Not a return/, dialog())
  await app.comesBack(document => pickRefundPurchase(document, 'refund', 'boots-old', LATER)!.document)
  expect(refundOf(server())).toBeDefined()
  choosePot(/^Bills/)
  expect(within(dialog()).getByRole('alert')).toHaveTextContent(HELD)
  await settle()
  expect(refundOf(server())).toMatchObject({ transactionId: 'boots-old' })
})

it('keeps the rule they changed after “Change the rule too” was ticked here', async () => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  await show(sortHousehold(), sort)
  fireEvent.click(screen.getByRole('button', { name: /^Placed/ }))
  openForm('Green Grocer')
  click('Change the rule')
  fireEvent.click(within(dialog()).getByRole('checkbox', { name: 'Change the rule too' }))
  await app.comesBack(document => updateRule(document, 'r-grocer', { contains: 'GREEN GROCER', destination: pot('climbing') }))
  const rules = server().card!.rules
  choosePot(/^Bills/)
  expect(within(dialog()).getByRole('alert')).toHaveTextContent(HELD)
  await settle()
  expect(server().card!.rules).toEqual(rules)
})

it.each(['the rule, then the purchase', 'the purchase, then the rule'])('keeps the rule they changed between two answers here: %s', async order => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  const start = sortHousehold()
  start.card!.transactions.push(tx('refund', '2026-12-19', 'ODD REFUND', -1000, { sort: { lines: [{ amountPence: -1000, destination: pot('groceries') }], by: 'rule', ruleId: 'r-grocer', at: '2026-12-19T12:00:00Z' } }))
  await show(start, sort)
  fireEvent.click(screen.getByRole('button', { name: /^Placed/ }))
  fireEvent.click(within(rowNamed('ODD REFUND')).getAllByRole('button')[0]!)
  const tickRule = () => fireEvent.click(within(dialog()).getByRole('checkbox', { name: 'Change the rule too' }))
  const notReturn = () => { click('Which purchase is it from?', dialog()); click(/^Not a return/, dialog()) }
  const [first, second] = order.startsWith('the rule') ? [tickRule, notReturn] : [notReturn, tickRule]
  first()
  await app.comesBack(document => updateRule(document, 'r-grocer', { contains: 'GREEN GROCER', destination: pot('climbing') }))
  const rules = server().card!.rules
  second()
  choosePot(/^Bills/)
  expect(within(dialog()).getByRole('alert')).toHaveTextContent(HELD)
  await settle()
  expect(server().card!.rules).toEqual(rules)
})

// ——— Find, open as they top up the pot ———

describe('Find, while they top up the pot', () => {
  beforeEach(async () => { vi.setSystemTime(new Date('2026-12-18T10:00:00Z')); await show(houseHas(2000)(findHousehold()), home('2026-12-18')) })
  /** House holds less than the £45, so choosing it opens the picker. */
  const openPicker = () => { openFind(); choose('pot:house') }
  const billsHas = () => potBalance(server(), 'bills', '2026-12-18').balancePence

  it('asks for what the pot still needs, and takes that', async () => {
    openPicker()
    await app.otherSaves(benMoves(2000))
    asks('£25.00')
    expect(within(dialog()).getByLabelText('Amount')).toHaveValue('25.00')
    takeFrom(/^House/)
    click('Sent it', dialog())
    expect(document.body).toHaveTextContent('£25.00 moved to Bills')
    await settle()
    expect(billsHas()).toBe(42000)
  })

  it('takes no more than the pot still needs, whatever was typed before', async () => {
    openPicker()
    fireEvent.change(within(dialog()).getByLabelText('Amount'), { target: { value: '40.00' } })
    await app.otherSaves(benMoves(2000))
    takeFrom(/^House/)
    expect(dialog()).toHaveTextContent('Move £25.00 from')
  })

  it.each([['the pot', openFind], ['the card', () => click('Find £45')]])('gives way to the pot’s answer once it’s covered, and stays there: from %s', async (_, open) => {
    open()
    await app.otherSaves(benMoves(4500))
    expect(document.activeElement).toHaveTextContent(/^Covered$/)
    expect(dialog()).toContainElement(document.activeElement as HTMLElement)
    expect(within(dialog()).queryByRole('group', { name: /^Find/ })).not.toBeInTheDocument()
    await app.otherSaves(document => removePotMove(document, 'ben'))
    expect(dialog()).toHaveTextContent('£45.00 short')
    expect(within(dialog()).queryByRole('group', { name: /^Find/ })).not.toBeInTheDocument()
    await settle()
    click('Find £45.00 for Bills', dialog())
    expect(dialog()).toHaveAccessibleName('Find £45 for Bills')
  })

  it.each([2000, 4500])('keeps the amount taken when they then move in %i', async pence => {
    openPicker()
    takeFrom(/^House/)
    await app.otherSaves(benMoves(pence))
    expect(dialog()).toHaveTextContent('Move £45.00 from')
    click('Sent it', dialog())
    expect(document.body).toHaveTextContent('£45.00 moved to Bills')
    await settle()
    expect(potMoves(server())!.filter(move => move.id !== 'ben').map(move => move.pence)).toEqual([4500])
    expect(billsHas()).toBe(42000 + pence)
  })

  it('counts a part already sent once, and keeps the rest as shown', async () => {
    openPicker()
    takeFrom(/^House/, '20.00')
    click('Sent it', dialog())
    asks('£25.00')
    await settle()
    await app.otherSaves(benMoves(1000))
    asks('£25.00')
    takeFrom(/^Car/)
    click('Sent it', dialog())
    expect(document.body).toHaveTextContent('£45.00 moved to Bills')
    await settle()
    expect(billsHas()).toBe(43000)
  })

  it('lets go of the amount on Cancel', async () => {
    openPicker()
    takeFrom(/^House/)
    await app.otherSaves(benMoves(2000))
    await settle()
    click('Cancel', dialog())
    await settle()
    click('Find £25.00 for Bills', dialog())
    expect(dialog()).toHaveAccessibleName('Find £25 for Bills')
    await app.otherSaves(benMoves(1000, 'ben-2'))
    expect(dialog()).toHaveAccessibleName('Find £15 for Bills')
  })
})

describe('the usual cover’s Find, while they change the budget', () => {
  const today = '2026-12-18'
  const open = async (initial: BudgetDocument = saveUsualCover(findHousehold(), 'bills', pot('house'))) => {
    vi.setSystemTime(new Date('2026-12-18T10:00:00Z'))
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as Navigator, { clipboard: { writeText: () => Promise.resolve() } }))
    await show(initial, home(today))
    openFind()
    await settle()
  }
  const mine = () => potMoves(server())?.filter(move => !move.id.startsWith('ben')).map(move => [move.from, move.pence])
  const setCover = (cover: Parameters<typeof saveUsualCover>[2]): Change => document => saveUsualCover(document, 'bills', cover)

  it('says and records what the pot still needs when nothing was copied', async () => {
    await open()
    click('Change', dialog())
    choose('pot:car')
    await app.otherSaves(benMoves(2000))
    expect(dialog()).toHaveAccessibleName('Find £25 for Bills')
    expect(within(dialog()).getByLabelText('Take it from')).toHaveValue('pot:car')
    // Changed just as it's pressed: not recorded.
    click('I’ve moved £25', dialog())
    expect(dialog()).toHaveAccessibleName('Find £25 for Bills')
    await settle()
    click('I’ve moved £25', dialog())
    expect(document.body).toHaveTextContent('£25.00 moved to Bills')
    await settle()
    expect(mine()).toEqual([[pot('car'), 2500]])
  })

  it.each([2000, 4500])('keeps and records a copied amount when they then move in %i', async pence => {
    await open()
    click('Copy £45', dialog())
    await act(async () => {})
    expect(dialog()).toHaveTextContent('Copied')
    await app.otherSaves(benMoves(pence))
    expect(dialog()).toHaveAccessibleName('Find £45 for Bills')
    expect(dialog()).toHaveTextContent('Copied')
    click('I’ve moved £45', dialog())
    await settle()
    expect(mine()).toEqual([[pot('house'), 4500]])
  })

  it('lets go of a copied amount on Cancel, and no longer says it was copied', async () => {
    await open()
    click('Copy £45', dialog())
    await act(async () => {})
    click('Cancel', dialog())
    await settle()
    click('Find £45.00 for Bills', dialog())
    expect(dialog()).not.toHaveTextContent('Copied')
    await app.otherSaves(benMoves(2000))
    expect(dialog()).toHaveAccessibleName('Find £25 for Bills')
  })

  it('gives way to the pot’s answer once they have covered it', async () => {
    await open()
    await app.otherSaves(benMoves(4500))
    expect(dialog()).toHaveAccessibleName('Bills')
    expect(document.activeElement).toHaveTextContent(/^Covered$/)
  })

  it('turns to the picker when the usual cover no longer holds enough, but not once the amount is copied', async () => {
    await open()
    await app.otherSaves(houseHas(1000))
    asks('£45.00')
    expect(dialog()).toContainElement(document.activeElement as HTMLElement)
    await app.otherSaves(houseHas(10000))
    click('Copy £45', dialog())
    await app.otherSaves(houseHas(1000))
    expect(dialog()).toHaveTextContent('From House£10.00 there')
    await app.otherSaves(setCover(undefined))
    expect(within(dialog()).getByLabelText('Take it from')).toHaveValue('pot:house')
    await settle()
    click('I’ve moved £45', dialog())
    await settle()
    expect(mine()).toEqual([[pot('house'), 4500]])
  })

  it('keeps the picker once a source is taken, though the usual cover now holds enough', async () => {
    await open(houseHas(1000)(saveUsualCover(findHousehold(), 'bills', pot('house'))))
    takeFrom(/^Car/, '20.00')
    await app.otherSaves(houseHas(10000))
    asks('£25.00')
    expect(dialog()).toHaveTextContent('Move £20.00 from')
  })

  it('keeps the form and its choice when they have saved since it opened', async () => {
    await open()
    click('Change the usual cover', dialog())
    fireEvent.change(within(dialog()).getByLabelText('Take it from'), { target: { value: 'pot:car' } })
    await app.otherSaves(rename)
    await settle()
    click('Save', dialog())
    expect(within(dialog()).getByRole('alert')).toHaveTextContent(HELD)
    expect(within(dialog()).getByLabelText('Take it from')).toHaveValue('pot:car')
    await settle()
    expect(usualCover(server(), 'bills')).toEqual(pot('house'))
    click('Cancel', dialog())
    expect(dialog()).toHaveAccessibleName('Find £45 for Bills')
    expect(within(dialog()).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps the choice, and doesn’t save, when they delete the chosen pot while the form is open', async () => {
    await open()
    click('Change the usual cover', dialog())
    fireEvent.change(within(dialog()).getByLabelText('Take it from'), { target: { value: 'pot:car' } })
    await app.otherSaves(document => { const gone = removePot(document, 'car'); return gone.removed ? gone.document : document })
    await settle()
    expect(within(dialog()).getByLabelText('Take it from')).toHaveValue('pot:car')
    click('Save', dialog())
    expect(within(dialog()).getByRole('alert')).toHaveTextContent(HELD)
    expect(within(dialog()).getByLabelText('Take it from')).toHaveValue('pot:car')
    await settle()
    expect(usualCover(server(), 'bills')).toEqual(pot('house'))
    expect(server().budget.pots.some(row => row.id === 'car')).toBe(false)
  })

  it('keeps the form open when they cover the pot, then shows the pot’s answer', async () => {
    await open()
    click('Change the usual cover', dialog())
    await app.otherSaves(benMoves(4500))
    await settle()
    expect(dialog()).toHaveAccessibleName('Usual cover for Bills')
    click('Cancel', dialog())
    expect(dialog()).toHaveAccessibleName('Bills')
    expect(dialog()).toHaveTextContent('Covered')
  })

  it('keeps a copied amount when Cancel on the form is double-tapped', async () => {
    await open()
    click('Copy £45', dialog())
    await act(async () => {})
    click('Change the usual cover', dialog())
    await settle()
    click('Cancel', dialog())
    click('Cancel', dialog())
    await app.otherSaves(benMoves(2000))
    expect(dialog()).toHaveAccessibleName('Find £45 for Bills')
    expect(dialog()).toHaveTextContent('Copied')
  })

  it('keeps the source chosen, and turns to the picker when that one no longer holds enough', async () => {
    await open()
    click('Change', dialog())
    choose('pot:car')
    await app.otherSaves(houseHas(1000))
    expect(within(dialog()).getByLabelText('Take it from')).toHaveValue('pot:car')
    await app.otherSaves(document => ({ ...document, card: { ...document.card!, pots: { ...document.card!.pots, car: { ...document.card!.pots.car, checkedBalance: { pence: 1000, at: '2026-12-18T09:30:00.000Z' } } } } }))
    asks('£45.00')
    expect(within(dialog()).getByRole('radio', { name: /^Car/ })).toBeChecked()
  })

  it('keeps a copied amount through a change of usual cover', async () => {
    await open()
    click('Copy £45', dialog())
    await act(async () => {})
    click('Change the usual cover', dialog())
    fireEvent.change(within(dialog()).getByLabelText('Take it from'), { target: { value: 'pot:car' } })
    await settle()
    click('Save', dialog())
    await settle()
    await app.otherSaves(benMoves(2000))
    expect(dialog()).toHaveTextContent('Copied')
    click('I’ve moved £45', dialog())
    await settle()
    expect(mine()).toEqual([[pot('car'), 4500]])
  })
})

// ——— The sort panel, open on a row as they change it ———

const openPlaced = (name: string) => { fireEvent.click(screen.getByRole('button', { name: /^Placed/ })); openForm(name); click('Change the rule') }
const refundRow = () => [...document.querySelectorAll<HTMLElement>('.txn')].find(row => row.textContent!.includes('10.00') && row.textContent!.includes('Boots'))!
/** A £10 refund from Boots, which matches their £40 purchase. */
const withBootsRefund = () => { const document = sortHousehold(); document.card!.transactions.push(tx('refund', '2026-12-19', 'Boots', -1000)); return document }
const openWaiting = () => { fireEvent.click(screen.getByRole('button', { name: /^Waiting/ })); fireEvent.click(within(rowNamed('John Lewis')).getAllByRole('button')[0]!) }
const panel: { name: string; start: () => BudgetDocument; open: () => void; act: () => void; id: string; theirs: Change }[] = [
  { name: 'a pot', start: sortHousehold, open: () => openPanel('Pret A Manger'), act: () => choosePot(/^Bills/), id: 'pret', theirs: sortTo('pret', 480, 'climbing') },
  { name: 'a pot and a rule', start: sortHousehold, open: () => openPanel('Pret A Manger'), act: () => { fireEvent.click(within(dialog()).getByLabelText(/^Always put/)); choosePot(/^Bills/) }, id: 'pret', theirs: sortTo('pret', 480, 'climbing') },
  { name: 'Ask Ben', start: sortHousehold, open: () => openPanel('Pret A Manger'), act: () => click('Ask Ben', dialog()), id: 'pret', theirs: rename },
  { name: 'Back to To sort', start: () => sortHousehold({ waiting: true }), open: openWaiting, act: () => click('Back to To sort', dialog()), id: 'lewis', theirs: document => markWaiting(clearWaiting(document, 'lewis'), 'lewis', { kind: 'person', personId: 'ada' }, 'Ben’s note', LATER) },
  { name: 'the purchase’s pot, on a refund', start: withBootsRefund, open: () => fireEvent.click(within(refundRow()).getAllByRole('button')[0]!), act: () => fireEvent.click(within(within(dialog()).getByRole('list', { name: 'Suggested pots and accounts' })).getAllByRole('button')[0]!), id: 'refund', theirs: document => sortTransaction(document, 'refund', [{ amountPence: -1000, destination: pot('climbing') }], LATER) },
  { name: 'another purchase, for a refund', start: withBootsRefund, open: () => fireEvent.click(within(refundRow()).getAllByRole('button')[0]!), act: () => {
    const change = within(dialog()).queryByRole('button', { name: /^(Not this purchase…|Which purchase is it from\?)$/ })
    if (change) fireEvent.click(change)
    fireEvent.click(within(within(dialog()).getByRole('list', { name: 'Purchases it could be' })).getAllByRole('button')[0]!)
    click('Link to this purchase', dialog())
  }, id: 'refund', theirs: document => sortTransaction(document, 'refund', [{ amountPence: -1000, destination: pot('climbing') }], LATER) },
  { name: 'Move back to To sort', start: sortHousehold, open: () => openPlaced('Green Grocer'), act: () => click('Move back to To sort', dialog()), id: 'grocer', theirs: sortTo('grocer', 8560, 'climbing') },
]
describe.each(panel)('$name, in the sort panel', ({ start, open, act: choose, id, theirs }) => {
  const rowOf = (document: BudgetDocument) => { const { sort, waiting, refundOf } = document.card!.transactions.find(row => row.id === id)!; return { sort, waiting, refundOf } }
  beforeEach(() => { vi.setSystemTime(new Date('2026-12-20T10:00:00Z')) })

  it('goes through when nothing has changed', async () => {
    await show(start(), sort)
    open()
    const before = rowOf(server())
    choose()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await settle()
    expect(rowOf(server())).not.toEqual(before)
  })

  it('never replaces what they did with the row since it opened, and says so', async () => {
    await show(start(), sort)
    open()
    await app.comesBack(theirs)
    const after = rowOf(server())
    choose()
    expect(within(dialog()).getByRole('alert')).toHaveTextContent(HELD)
    await settle()
    expect(rowOf(server())).toEqual(after)
    expect(server().card!.rules).toEqual(start().card!.rules)
  })
})

it('sorts from a panel opened again after it was held', async () => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  await show(sortHousehold(), sort)
  openPanel('Pret A Manger')
  await app.comesBack(rename)
  choosePot(/^Bills/)
  expect(within(dialog()).getByRole('alert')).toHaveTextContent(HELD)
  click('Close', dialog())
  await settle()
  click('Ask or make a rule')
  choosePot(/^Bills/)
  await settle()
  expect(transaction(server(), 'pret').sort!.lines[0]!.destination).toEqual(pot('bills'))
  expect(server().household.name).toBe('Theirs')
})

it('goes through one waiting row after another from the budget each opened on', async () => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  const start = markWaiting(markWaiting(sortHousehold(), 'pret', { kind: 'discuss' }, undefined, LATER), 'boots', { kind: 'discuss' }, undefined, LATER)
  await show(start, sort)
  fireEvent.click(screen.getByRole('button', { name: /^Waiting/ }))
  click(/^Go through/)
  await app.comesBack(rename)
  // The first is held; skipped, the next was opened on the budget as it is.
  choosePot(/^Bills/)
  expect(within(dialog()).getByRole('alert')).toHaveTextContent(HELD)
  click(/^Skip/, dialog())
  expect(within(dialog()).queryByRole('alert')).not.toBeInTheDocument()
  choosePot(/^Bills/)
  await settle()
  const sorted = ['pret', 'boots'].filter(id => transaction(server(), id).sort)
  expect(sorted).toHaveLength(1)
})

it('places a refund after linking it to a split purchase, in the same panel', async () => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  const start = sortTransaction(withBootsRefund(), 'boots-old', [{ amountPence: 1500, destination: pot('groceries') }, { amountPence: 2500, destination: pot('household') }], new Date('2026-12-05T10:00:00Z'))
  await show(start, sort)
  fireEvent.click(within(refundRow()).getAllByRole('button')[0]!)
  const change = within(dialog()).queryByRole('button', { name: 'Not this purchase…' })
  if (change) fireEvent.click(change)
  fireEvent.click(within(within(dialog()).getByRole('list', { name: 'Purchases it could be' })).getByRole('button', { name: /Boots.*40\.00/ }))
  click('Link to this purchase', dialog())
  // Its own link isn't someone else's change.
  fireEvent.click(within(within(dialog()).getByRole('list', { name: 'Parts of the purchase' })).getAllByRole('button')[0]!)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await settle()
  expect(transaction(server(), 'refund').sort!.lines[0]!.destination).toEqual(pot('groceries'))
})

it('sorts after “Change the rule too” is unticked again, with “Not a return” pressed between', async () => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  const start = sortHousehold()
  start.card!.transactions.push(tx('refund', '2026-12-19', 'ODD REFUND', -1000, { sort: { lines: [{ amountPence: -1000, destination: pot('groceries') }], by: 'rule', ruleId: 'r-grocer', at: '2026-12-19T12:00:00Z' } }))
  await show(start, sort)
  fireEvent.click(screen.getByRole('button', { name: /^Placed/ }))
  fireEvent.click(within(rowNamed('ODD REFUND')).getAllByRole('button')[0]!)
  const tickRule = () => fireEvent.click(within(dialog()).getByRole('checkbox', { name: 'Change the rule too' }))
  tickRule()
  click('Which purchase is it from?', dialog())
  click(/^Not a return/, dialog())
  tickRule()
  choosePot(/^Bills/)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await settle()
  expect(transaction(server(), 'refund').sort!.lines[0]!.destination).toEqual(pot('bills'))
  expect(server().card!.rules).toEqual(start.card!.rules)
})

it('keeps one draft of a split they got in ahead of, however often it’s saved', async () => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  await show(sortHousehold(), sort)
  openForm('Pret A Manger')
  click(/^Split/)
  click('Half each', dialog())
  await app.comesBack(sortTo('pret', 480, 'climbing'))
  for (let press = 0; press < 3; press++) {
    click('Save the split', dialog())
    expect(within(dialog()).getByRole('alert')).toHaveTextContent(HELD)
    await settle()
  }
  expect(app.editor.current.drafts).toHaveLength(1)
})

it('places a row left open while another is placed and undone on the page', async () => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  await show(sortHousehold(), sort)
  fireEvent.click(within(rowNamed('Boots')).getByRole('button', { name: 'Place in Household' }))
  openForm('Pret A Manger')
  fireEvent.click(screen.getByRole('radio', { name: /Climbing/ }))
  undo()
  click('Place in Climbing')
  await settle()
  expect(transaction(server(), 'pret').sort!.lines[0]!.destination).toEqual(pot('climbing'))
  expect(app.editor.current.drafts).toEqual([])
})

it('still keeps their placing when something else on the page is undone first', async () => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  await show(sortHousehold(), sort)
  fireEvent.click(within(rowNamed('Boots')).getByRole('button', { name: 'Place in Household' }))
  await settle()
  openForm('Pret A Manger')
  fireEvent.click(screen.getByRole('radio', { name: /Climbing/ }))
  await app.comesBack(document => markWaiting(document, 'amazon', { kind: 'discuss' }, 'Ben’s note', LATER))
  undo()
  click('Place in Climbing')
  expect(screen.getByRole('alert')).toHaveTextContent(HELD)
})

it('changes a waiting row’s reason from the note they left, not the one it opened on', async () => {
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
  await show(sortHousehold({ waiting: true }), sort)
  fireEvent.click(screen.getByRole('button', { name: /^Waiting/ }))
  fireEvent.click(within(rowNamed('John Lewis')).getAllByRole('button')[0]!)
  await app.comesBack(document => markWaiting(clearWaiting(document, 'lewis'), 'lewis', { kind: 'discuss' }, 'Ben’s note', LATER))
  click('Change', dialog())
  click('Ask Ben', within(dialog()).getByRole('group', { name: 'Waiting on' }))
  click(/^Mark waiting/, dialog())
  await settle()
  expect(transaction(server(), 'lewis').waiting).toMatchObject({ on: { kind: 'person', personId: 'ben' }, note: 'Ben’s note' })
})

function settingsHousehold(): BudgetDocument {
  const document = closedBill()
  document.card!.transactions = []
  delete document.card!.upToDate
  document.budget.pots.push({ id: 'spare', name: 'Spare', accountId: 'joint' })
  document.card!.rules = [{ id: 'cafe', contains: 'CORNER CAFE', destination: pot('bills'), createdAt: '2026-11-01T09:00:00.000Z' }]
  document.household.adults.push({ id: 'cy', name: 'Cy' })
  return document
}
const settings = (section: 'rules' | 'cards' | 'accounts' | 'household') => (document: BudgetDocument, setDocument: SetDocument) => <SettingsPage document={document} setDocument={setDocument} section={section} setupComplete status="Saved" warning=""/>
const confirmations: { name: string; section: Parameters<typeof settings>[0]; ask: () => void; confirm: string; theirs: Change; there: (document: BudgetDocument) => unknown }[] = [
  { name: 'a sorting rule', section: 'rules', ask: () => { click('More actions for the rule for CORNER CAFE'); fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' })) }, confirm: 'Delete rule',
    theirs: document => ({ ...document, card: { ...document.card!, rules: document.card!.rules.map(rule => ({ ...rule, contains: 'CAFE' })) } }), there: document => document.card!.rules[0]?.contains },
  { name: 'a card', section: 'cards', ask: () => { click(/^Amex/); click('Remove card', dialog()) }, confirm: 'Remove card',
    theirs: document => ({ ...document, card: { ...document.card!, cards: document.card!.cards.map(card => ({ ...card, name: 'Gold' })) } }), there: document => document.card!.cards[0]?.name },
  { name: 'a pot', section: 'accounts', ask: () => { click(/^Spare/); click('Delete', dialog()) }, confirm: 'Delete pot',
    theirs: document => ({ ...document, budget: { ...document.budget, pots: document.budget.pots.map(row => row.id === 'spare' ? { ...row, name: 'Holiday' } : row) } }), there: document => document.budget.pots.find(row => row.id === 'spare')?.name },
  { name: 'an adult', section: 'household', ask: () => click('Remove Cy'), confirm: 'Remove adult',
    theirs: document => ({ ...document, household: { ...document.household, adults: document.household.adults.map(adult => adult.id === 'cy' ? { ...adult, name: 'Dee' } : adult) } }), there: document => document.household.adults.find(adult => adult.id === 'cy')?.name },
]
it.each(confirmations)('does not remove $name they changed while it was being confirmed', async ({ section, ask, confirm, theirs, there }) => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }))
  vi.setSystemTime(new Date('2026-12-18T10:00:00Z'))
  await show(settingsHousehold(), settings(section))
  ask()
  await app.comesBack(theirs)
  const theirName = there(server())
  click(confirm, dialog())
  expect(document.body).toHaveTextContent(HELD)
  await settle()
  expect(there(server())).toBe(theirName)
})
it.each(confirmations)('removes $name when nothing changed', async ({ section, ask, confirm, there }) => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }))
  vi.setSystemTime(new Date('2026-12-18T10:00:00Z'))
  await show(settingsHousehold(), settings(section))
  ask()
  click(confirm, dialog())
  await settle()
  expect(there(server())).toBeUndefined()
})
