// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { SETTLE_PAY_KEY, setSettleTick } from '../domain/cardStatements'
import { savePotKind } from '../domain/potKinds'
import { checkPotBalance } from '../domain/potBalances'
import { recordMove } from '../domain/setAside'
import { pot, tx } from '../domain/sort.testkit'
import { potLines } from '../domain/sectionsModel'
import { potChecks } from '../domain/potChecks'
import { cardTracker, emptyCardTracker } from '../domain/cardTracker'
import { tickAllMoves } from '../domain/moves'
import { CheckPots } from './CheckPots'
import { Home } from './Home'
import { pounds } from './spendingFormat'
import { renderShared, sharedAs } from './shared.testkit'
import { SharedEditingContext } from '../state/sharedEditing'
import { itemsIn, setMonths } from '../test/months'

const api = vi.hoisted(() => ({ getHouseholdBudgetRoute: vi.fn(), readHouseholdBudget: vi.fn(), submitHouseholdBudget: vi.fn() }))
vi.mock('../state/householdBudgetApi', async original => ({ ...await original<typeof import('../state/householdBudgetApi')>(), ...api }))

afterEach(() => { cleanup(); localStorage.clear() })

// jsdom has no matchMedia, so this is the phone layout. Wed 11 Nov; the last pay landed Wed 28 Oct.
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-11-11'

function Harness({ initial, person, potId, today = TODAY, onMoves, onDone, onChange = () => {} }: { initial: BudgetDocument; person?: string; potId?: string; today?: string; onMoves?: () => void; onDone?: () => void; onChange?: (document: BudgetDocument) => void }) {
  const [document, setDocument] = useState(initial)
  return <CheckPots document={document} {...person ? { person } : {}} {...potId ? { potId } : {}} {...onMoves ? { onMoves } : {}} {...onDone ? { onDone } : {}} today={today} now={() => new Date(`${today}T09:00:00.000Z`)}
    setDocument={update => setDocument(current => { const next = typeof update === 'function' ? update(current) : update; onChange(next); return next })}/>
}

it('shows your own accounts, the other person’s as one line, and Everything matches closes an account', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={savePotKind(seed(), 'ben-spend', 'carries-over')} person="ben" onChange={next => { saved = next }}/>)
  expect(screen.getByRole('heading', { level: 2, name: 'Nationwide Ben' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 2, name: 'Monzo Joint' })).not.toBeInTheDocument()
  expect(screen.getByText(/^Ada’s pots · \d+ to check$/)).toBeInTheDocument()
  // A pot North has no figure for is typed first.
  const account = screen.getByRole('region', { name: 'Nationwide Ben' })
  expect(within(account).queryByRole('button', { name: /matches/ })).not.toBeInTheDocument()
  fireEvent.change(within(account).getByLabelText('Spending in Nationwide'), { target: { value: '42.50' } })
  expect(within(account).getByText('First check')).toBeInTheDocument()
  fireEvent.click(within(account).getByRole('button', { name: 'Save balance' }))
  expect(cardTracker(saved!).pots['ben-spend']!.checkedBalance).toEqual({ pence: 4250, at: '2026-11-11T09:00:00.000Z', by: 'ben' })
  // Ben's pots are all checked since payday: the page is the record.
  expect(screen.getByRole('region', { name: 'Checked' })).toHaveTextContent(/^Checked 11 November · all 1 match or are explained/)
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  expect(screen.getByRole('region', { name: 'Nationwide Ben' })).toHaveTextContent(/1 pot matches Nationwide · 11 November/)
})

it('follows the signed-in adult over a different device choice', () => {
  localStorage.setItem('north.transferPerson', 'ada')
  render(<SharedEditingContext.Provider value={sharedAs('ben')}><Harness initial={seed()}/></SharedEditingContext.Provider>)
  expect(screen.getByRole('heading', { level: 2, name: 'Nationwide Ben' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 2, name: 'Monzo Joint' })).not.toBeInTheDocument()
  expect(screen.getByText(/^Ada’s pots · \d+ to check$/)).toBeInTheDocument()
})

it('asks for a first balance when a migrated plan has no reliable start', () => {
  const document = seed()
  setMonths(document.budget, {}, itemsIn(document.budget, '2026-10'))
  document.card!.pots['ben-spend'] = {}
  let saved: BudgetDocument | undefined
  render(<Harness initial={document} person="ben" onChange={next => { saved = next }}/>)
  const account = screen.getByRole('region', { name: 'Nationwide Ben' })
  expect(within(account).queryByRole('button', { name: /matches/ })).not.toBeInTheDocument()
  fireEvent.change(within(account).getByLabelText('Spending in Nationwide'), { target: { value: '42.50' } })
  expect(within(account).getByText('First check')).toBeInTheDocument()
  fireEvent.click(within(account).getByRole('button', { name: 'Save balance' }))
  expect(cardTracker(saved!).pots['ben-spend']!.checkedBalance?.pence).toBe(4250)
})

it('checks a newly tracked spending pot against North’s expected balance', () => {
  const document = seed()
  const expected = potLines(document, '2026-11', TODAY).find(line => line.potId === 'ben-spend')!.monzo!.expected
  let saved: BudgetDocument | undefined
  render(<Harness initial={document} person="ben" onChange={next => { saved = next }}/>)
  const account = screen.getByRole('region', { name: 'Nationwide Ben' })
  fireEvent.click(within(account).getByRole('button', { name: 'Everything matches · 1' }))
  expect(cardTracker(saved!).pots['ben-spend']!.checkedBalance).toEqual({ pence: expected, at: '2026-11-11T09:00:00.000Z', by: 'ben' })
})

it('North has includes the Amex’s share to move; a gap offers Top up, Explain and Leave it, and Explain is kept', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={seed()} person="ada" onChange={next => { saved = next }}/>)
  const joint = screen.getByRole('region', { name: 'Monzo Joint' })
  const groceries = within(joint).getByLabelText('Groceries in Monzo').closest<HTMLElement>('[role=row]')!
  expect(groceries.querySelector('.check-north')).toHaveTextContent(/^£[\d,.]+(£[\d,.]+ left \+ |with )£[\d,.]+ to move$/)
  // Bills isn't a spending pot: its gap is to answer.
  const bills = within(joint).getByLabelText('Bills in Monzo').closest<HTMLElement>('[role=row]')!
  fireEvent.change(within(bills).getByLabelText('Bills in Monzo'), { target: { value: '1' } })
  expect(within(bills).getByText(/^£[\d,.]+ less in Monzo$/)).toBeInTheDocument()
  expect(within(bills).getByRole('button', { name: 'Top up' })).toBeInTheDocument()
  expect(within(bills).getByRole('button', { name: 'Leave it' })).toBeInTheDocument()
  // Topping up a pot other than the Amex pot records nothing against the source, so no "after" is promised.
  fireEvent.click(within(bills).getByRole('button', { name: 'Top up' }))
  expect(within(bills).getAllByRole('radio', { name: / now/ }).length).toBeGreaterThan(0)
  expect(within(bills).queryByRole('radio', { name: / after/ })).not.toBeInTheDocument()
  fireEvent.click(within(bills).getByRole('button', { name: 'Cancel' }))
  // Everything else matches leaves the gap.
  expect(within(joint).getByRole('button', { name: /^Everything else matches · \d+$/ })).toBeInTheDocument()
  fireEvent.click(within(bills).getByRole('button', { name: 'Explain' }))
  fireEvent.click(within(bills).getByRole('button', { name: 'A transfer I haven’t made' }))
  fireEvent.click(within(bills).getByRole('button', { name: 'Save the reason' }))
  expect(cardTracker(saved!).pots.bills!.checkedBalance).toEqual({ pence: 100, at: '2026-11-11T09:00:00.000Z', reason: 'transfer-not-made', by: 'ada' })
  expect(within(screen.getByRole('region', { name: 'Monzo Joint' })).getByText(/Explained · A transfer I haven’t made/)).toBeInTheDocument()
})

it('a pot page’s Check › opens just that pot', () => {
  render(<Harness initial={seed()} person="ada" potId="holidays"/>)
  expect(screen.getByText(/^Just Holidays ·/)).toBeInTheDocument()
  expect(screen.getAllByRole('row').filter(row => row.querySelector('input'))).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'All your pots' }))
  expect(screen.getByRole('heading', { level: 2, name: 'Starling Ada' })).toBeInTheDocument()
})

// Wed 9 Dec: payday was Mon 30 Nov, and £140.59 of the Amex's spending is still to move into the Amex pot.
const DEC = '2026-12-09'
const northOf = (document: BudgetDocument, potId: string) => potChecks(document, potLines(document, '2026-12', DEC), DEC).accounts.flatMap(account => account.rows).find(row => row.potId === potId)!.north!
const typeIn = (region: HTMLElement, label: string, pence: number) => fireEvent.change(within(region).getByLabelText(label), { target: { value: (pence / 100).toFixed(2) } })

it('one count under the title', () => {
  render(<Harness initial={seed()} person="ada" today={DEC}/>)
  expect(screen.getByText(/^Since payday, 30 November · \d+ of \d+ checked$/)).toBeInTheDocument()
  expect(screen.getAllByText(/\d+ of \d+ checked/)).toHaveLength(1)
  expect(screen.getByText(/^Ben’s pots · \d+ to check$/)).toBeInTheDocument()
})

it('leads with the moves while any are waiting', () => {
  const onMoves = vi.fn()
  render(<Harness initial={seed()} person="ada" today={DEC} onMoves={onMoves}/>)
  const lead = screen.getByText(/^Make the £140\.59 moves first, so Monzo’s figures line up/)
  expect(lead.compareDocumentPosition(screen.getByRole('region', { name: 'Monzo Joint' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(within(lead).getByRole('button', { name: 'Move' }))
  expect(onMoves).toHaveBeenCalled()
  cleanup()
  // No card, so nothing to move: no lead line.
  const none = seed()
  delete none.card
  render(<Harness initial={none} person="ada" today={DEC}/>)
  expect(screen.queryByText(/moves first/)).not.toBeInTheDocument()
})

it('Everything else matches checks the rest of the account', () => {
  let saved: BudgetDocument | undefined
  const document = seed()
  render(<Harness initial={document} person="ada" today={DEC} onChange={next => { saved = next }}/>)
  const joint = screen.getByRole('region', { name: 'Monzo Joint' })
  typeIn(joint, 'Holidays in Monzo', northOf(document, 'holidays') + 2500)
  expect(within(joint).getByText('£25.00 more in Monzo')).toBeInTheDocument()
  const rest = within(joint).getByRole('button', { name: /^Everything else matches · \d+$/ })
  fireEvent.click(rest)
  const pots = cardTracker(saved!).pots
  for (const potId of ['bills', 'groceries', 'amex-pot']) expect(pots[potId]!.checkedBalance).toMatchObject({ pence: northOf(document, potId), at: '2026-12-09T09:00:00.000Z' })
  expect(pots.holidays?.checkedBalance?.at).not.toBe('2026-12-09T09:00:00.000Z')
  // The gap is still there to answer.
  expect(within(screen.getByRole('region', { name: 'Monzo Joint' })).getByRole('button', { name: 'Leave it' })).toBeInTheDocument()
})

it('a short spending pot reads counted as spent outside the Amex, and It’s something else changes it', () => {
  let saved: BudgetDocument | undefined
  const document = seed()
  render(<Harness initial={document} person="ada" today={DEC} onChange={next => { saved = next }}/>)
  const starling = () => screen.getByRole('region', { name: 'Starling Ada' })
  typeIn(starling(), 'Spending in Starling', northOf(document, 'ada-spend') - 1200)
  expect(within(starling()).getByText('Starling has £12.00 less · counted as spent outside the Amex')).toBeInTheDocument()
  expect(within(starling()).queryByRole('button', { name: 'Top up' })).not.toBeInTheDocument()
  fireEvent.click(within(starling()).getByRole('button', { name: 'Everything matches · 1' }))
  expect(cardTracker(saved!).pots['ada-spend']!.checkedBalance).toMatchObject({ reason: 'spent-outside' })
  fireEvent.click(within(starling()).getByRole('button', { name: 'Check again' }))
  expect(within(starling()).getByText('Starling has £12.00 less · counted as spent outside the Amex')).toBeInTheDocument()
  fireEvent.click(within(starling()).getByRole('button', { name: 'It’s something else' }))
  expect(cardTracker(saved!).pots['ada-spend']!.checkedBalance).toMatchObject({ reason: 'other', pence: northOf(document, 'ada-spend') - 1200 })
  expect(within(starling()).getByText(/Explained · Something else/)).toBeInTheDocument()
})

it('ends with Checked <day> · all N match or are explained', () => {
  render(<Harness initial={seed()} person="ada" today={DEC}/>)
  // Emergency has no figure in North yet: typed first.
  fireEvent.change(screen.getByLabelText('Emergency in Monzo'), { target: { value: '1000.00' } })
  for (const name of ['Monzo Joint', 'Starling Ada', 'Monzo Joint Savings']) fireEvent.click(within(screen.getByRole('region', { name })).getByRole('button', { name: /^(Everything matches · \d+|Save balance)$/ }))
  expect(screen.getByRole('region', { name: 'Checked' })).toHaveTextContent(/^Checked 9 December · all 6 match or are explained/)
})

it('the Amex pot short opens the top-up picker, and its extra offers Move £X back to Monzo Joint', () => {
  let saved: BudgetDocument | undefined
  const document = seed()
  const north = northOf(document, 'amex-pot')
  render(<Harness initial={document} person="ada" today={DEC} onChange={next => { saved = next }}/>)
  const joint = () => screen.getByRole('region', { name: 'Monzo Joint' })
  typeIn(joint(), 'Amex in Monzo', north - 580)
  expect(within(joint()).getByText('£5.80 short')).toBeInTheDocument()
  fireEvent.click(within(joint()).getByRole('button', { name: 'Top up' }))
  expect(within(joint()).getByRole('group', { name: 'Where do you want to take £5.80 from?' })).toBeInTheDocument()
  expect(within(joint()).getAllByRole('radio', { name: / now, .* after/ }).length).toBeGreaterThan(0)
  chooseFirst(within(joint()))
  fireEvent.click(within(joint()).getByRole('button', { name: 'Take it from here' }))
  fireEvent.click(within(joint()).getByRole('button', { name: 'Sent it' }))
  expect(cardTracker(saved!).pots['amex-pot']!.checkedBalance).toMatchObject({ pence: north })
  // The move is recorded against its source.
  expect(cardTracker(saved!).gapMoves?.at(-1)).toMatchObject({ pence: -580, destination: { kind: 'account', accountId: 'joint' } })
  // November's closed bill has £195.79 to sort and nothing else to cover it, so that much extra stays.
  typeIn(joint(), 'Amex in Monzo', north + 1000)
  expect(within(joint()).getByText('£10.00 more in Monzo')).toBeInTheDocument()
  expect(within(joint()).queryByRole('button', { name: /back to Monzo Joint/ })).toBeNull()
  typeIn(joint(), 'Amex in Monzo', north + 19579 + 1000)
  fireEvent.click(within(joint()).getByRole('button', { name: 'Move £10.00 back to Monzo Joint' }))
  fireEvent.click(within(joint()).getByRole('button', { name: 'Sent it' }))
  expect(cardTracker(saved!).pots['amex-pot']!.checkedBalance).toMatchObject({ pence: north + 19579 })
  expect(screen.getByText('Amex: moved £10.00 back.')).toBeInTheDocument()
  cleanup()
  // Before the bill closes, all of it goes back.
  render(<Harness initial={document} person="ada" onChange={next => { saved = next }}/>)
  typeIn(joint(), 'Amex in Monzo', north + 1000)
  fireEvent.click(within(joint()).getByRole('button', { name: 'Move £10.00 back to Monzo Joint' }))
  fireEvent.click(within(joint()).getByRole('button', { name: 'Sent it' }))
  expect(cardTracker(saved!).pots['amex-pot']!.checkedBalance).toMatchObject({ pence: north })
})

it('offers back what comes in after extra money paid a bill', () => {
  // November's £649.23 is paid with £195.79 still to sort and £140.59 to move, from a pot checked to hold enough.
  let document = seed()
  document = checkPotBalance(document, 'amex-pot', 64923, new Date(`${DEC}T08:00:00Z`))
  document = setSettleTick(document, 'amex:2026-11-24', SETTLE_PAY_KEY, 64923, new Date(`${DEC}T08:30:00Z`))
  render(<Harness initial={document} person="ada" today={DEC}/>)
  const joint = screen.getByRole('region', { name: 'Monzo Joint' })
  expect(northOf(document, 'amex-pot')).toBe(0)
  typeIn(joint, 'Amex in Monzo', 4000)
  expect(within(joint).getByRole('button', { name: 'Move £40.00 back to Monzo Joint' })).toBeInTheDocument()
})

it('ends with Done, which returns to whatever opened the page, and the other person’s pots open with a chevron', () => {
  const onDone = vi.fn()
  render(<Harness initial={seed()} person="ben" onDone={onDone}/>)
  expect(screen.getByRole('button', { name: 'Check them here' }).querySelector('svg')).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(onDone).toHaveBeenCalledOnce()
})

const shared = () => renderShared(api, seed(), (document, setDocument) => <CheckPots document={document} setDocument={setDocument} person="ada" today={TODAY} now={() => new Date(`${TODAY}T09:00:00.000Z`)}/>)
const bank = (name: string) => screen.getByLabelText(`${name} in Monzo`)
const potRow = (name: string) => bank(name).closest<HTMLElement>('[role=row]')!
const checked = (document: BudgetDocument, potId: string) => cardTracker(document).pots[potId]?.checkedBalance

it('keeps a typed balance when the figure it was typed against changed', async () => {
  const app = shared()
  await screen.findByRole('region', { name: 'Monzo Joint' })
  fireEvent.change(bank('Bills'), { target: { value: '1' } })
  await app.otherSaves(document => ({ ...document, card: { ...document.card!, pots: { ...document.card!.pots, bills: { ...document.card!.pots.bills, checkedBalance: { pence: 7700, at: `${TODAY}T08:00:00.000Z`, by: 'ben' } } } } }))
  fireEvent.click(within(potRow('Bills')).getByRole('button', { name: 'Leave it' }))
  expect(bank('Bills')).toHaveValue('1')
  expect(screen.getByRole('alert')).toHaveTextContent('type the figure again')
  expect(checked(app.editor.current.document!, 'bills')).toMatchObject({ pence: 7700, by: 'ben' })
  expect(app.editor.current.drafts.map(draft => checked(draft.document, 'bills')?.pence)).toEqual([100])
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
  // Typed again, it's checked against what's on screen now.
  fireEvent.change(bank('Bills'), { target: { value: '2' } })
  fireEvent.click(within(potRow('Bills')).getByRole('button', { name: 'Leave it' }))
  expect(checked(app.editor.current.document!, 'bills')).toMatchObject({ pence: 200, by: 'ada' })
})

it('keeps a top-up’s move as it was shown when the figures change, and saves neither it nor the check until the bank’s figure is typed again', async () => {
  const start = seed(), north = potChecks(start, potLines(start, TODAY.slice(0, 7), TODAY), TODAY).accounts.flatMap(account => account.rows).find(row => row.potId === 'amex-pot')!.north!
  const app = shared()
  await screen.findByRole('region', { name: 'Monzo Joint' })
  fireEvent.change(bank('Amex'), { target: { value: String((north - 580) / 100) } })
  fireEvent.click(within(potRow('Amex')).getByRole('button', { name: 'Top up' }))
  chooseFirst(within(potRow('Amex')))
  fireEvent.click(within(potRow('Amex')).getByRole('button', { name: 'Take it from here' }))
  // Ben makes the moves: the pot should hold more.
  await app.otherSaves(document => tickAllMoves(document, 'ben', new Date(`${TODAY}T08:00:00.000Z`), TODAY).document)
  expect(potRow('Amex').querySelector('.check-north')).not.toHaveTextContent(new RegExp(`^${pounds(north)}`))
  expect(potRow('Amex').querySelector('.step__text')).toHaveTextContent('Move £5.80 from Monzo Joint into the Amex pot')
  fireEvent.click(within(potRow('Amex')).getByRole('button', { name: 'Sent it' }))
  expect(cardTracker(app.editor.current.document!).gapMoves).toBeUndefined()
  expect(checked(app.editor.current.document!, 'amex-pot')).toEqual(checked(start, 'amex-pot'))
  expect(screen.getByRole('alert')).toHaveTextContent('type the figure again')
})

describe('a top-up of the Amex pot in two moves', () => {
  const DAY = '2026-12-18', NOV = 'amex:2026-11-24', NOW = new Date(`${DAY}T10:00:00Z`)
  const bought = (id: string, amountPence: number) => tx(id, '2026-11-20', id, amountPence, { statementKey: NOV, sort: { lines: [{ amountPence, destination: pot('bills') }], by: 'person', at: '2026-11-21T09:00:00.000Z' } })
  /** The Amex pot was checked when it held the £136.00 it should. */
  const household = () => {
    const document = newBudgetDocument(), at = new Date('2026-11-30T09:00:00Z')
    document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
    document.workflow.setupComplete = true
    document.budget.accounts = [{ id: 'joint', name: 'Monzo Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
    document.budget.pots = [{ id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'holidays', name: 'Holidays', accountId: 'joint' }]
    document.card = { ...emptyCardTracker(), cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }], transactions: [bought('tesco', 13600)] }
    return ([['amex-pot', 13600], ['bills', 50000], ['holidays', 30000]] as const).reduce((next, [potId, pence]) => checkPotBalance(next, potId, pence, at), recordMove(document, 'amex', ['tesco'], new Date('2026-11-29T09:00:00Z'), 'm1'))
  }
  const press = (name: string) => fireEvent.click(within(potRow('Amex')).getByRole('button', { name }))
  const take = (source: RegExp, amount?: string) => {
    if (amount) fireEvent.change(screen.getByLabelText('Amount'), { target: { value: amount } })
    fireEvent.click(within(potRow('Amex')).getByRole('radio', { name: source }))
    press('Take it from here')
  }
  /** Home says nothing is wrong with the Amex pot, to either person. */
  const homeIsQuiet = (document: BudgetDocument) => {
    for (const person of ['ada', 'ben']) {
      localStorage.setItem('north.transferPerson', person)
      const home = render(<Home document={document} setDocument={() => {}} month="2026-12" today={DAY} onOpen={() => {}}/>)
      expect(home.container).toHaveTextContent('December')
      expect(home.container).not.toHaveTextContent(/extra out of|Amex pot is/)
      home.unmount()
    }
  }
  const start = async () => {
    const app = renderShared(api, household(), (document, setDocument) => <CheckPots document={document} setDocument={setDocument} person="ada" today={DAY} now={() => NOW}/>)
    await screen.findByRole('region', { name: 'Monzo Joint' })
    homeIsQuiet(app.editor.current.document!)
    fireEvent.change(bank('Amex'), { target: { value: '100' } })
    press('Top up')
    take(/^Bills/, '20.00')
    press('Sent it')
    return app
  }

  it('says nothing on Home after the first, or after Cancel', async () => {
    const app = await start()
    expect(screen.getByText('£16.00 still to find')).toBeInTheDocument()
    homeIsQuiet(app.editor.current.document!)
    press('Cancel')
    homeIsQuiet(app.editor.current.document!)
    expect(cardTracker(app.editor.current.document!).gapMoves).toBeUndefined()
  })

  it('saves both with the check', async () => {
    const app = await start()
    take(/^Holidays/)
    press('Sent it')
    const saved = app.editor.current.document!
    expect(cardTracker(saved).gapMoves?.map(move => move.pence)).toEqual([-2000, -1600])
    expect(checked(saved, 'amex-pot')).toMatchObject({ pence: 13600, at: NOW.toISOString() })
    homeIsQuiet(saved)
  })

  it('says nothing on Home when the check is out of date', async () => {
    const app = await start()
    take(/^Holidays/)
    await app.otherSaves(document => recordMove({ ...document, card: { ...document.card!, transactions: [...document.card!.transactions, bought('late', 700)] } }, 'amex', ['late'], new Date(`${DAY}T09:00:00Z`), 'm2'))
    homeIsQuiet(app.editor.current.document!)
    press('Sent it')
    expect(screen.getByRole('alert')).toHaveTextContent('type the figure again')
    homeIsQuiet(app.editor.current.document!)
    press('Cancel')
    homeIsQuiet(app.editor.current.document!)
    expect(cardTracker(app.editor.current.document!).gapMoves).toBeUndefined()
  })
})

it('in a conflict, says to open the latest budget first, and drops that message once it is open', async () => {
  const app = shared()
  await screen.findByRole('region', { name: 'Monzo Joint' })
  api.submitHouseholdBudget.mockResolvedValue({ kind: 'conflict', revision: 2 })
  fireEvent.change(bank('Bills'), { target: { value: '1' } })
  fireEvent.click(within(potRow('Bills')).getByRole('button', { name: 'Leave it' }))
  await waitFor(() => expect(app.editor.current.save).toBe('conflict'), { timeout: 3000 })
  fireEvent.change(bank('Holidays'), { target: { value: '999999' } })
  fireEvent.click(within(potRow('Holidays')).getByRole('button', { name: 'Leave it' }))
  expect(screen.getByRole('alert')).toHaveTextContent('choose Open latest budget')
  expect(screen.getByRole('alert')).not.toHaveTextContent('type the figure again')
  await act(async () => { await app.editor.current.openLatest() })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('saves a second typed balance after your own first one', async () => {
  const app = shared()
  await screen.findByRole('region', { name: 'Monzo Joint' })
  fireEvent.change(bank('Bills'), { target: { value: '1' } })
  fireEvent.change(bank('Holidays'), { target: { value: '999999' } })
  fireEvent.click(within(potRow('Bills')).getByRole('button', { name: 'Leave it' }))
  fireEvent.click(within(potRow('Holidays')).getByRole('button', { name: 'Leave it' }))
  expect(checked(app.editor.current.document!, 'holidays')?.pence).toBe(99999900)
  expect(app.editor.current.drafts).toEqual([])
})

it('records the signed-in adult, whoever’s pots are showing', async () => {
  const app = renderShared(api, savePotKind(seed(), 'ben-spend', 'carries-over'), (document, setDocument) => <CheckPots document={document} setDocument={setDocument} person="ben" today={TODAY} now={() => new Date(`${TODAY}T09:00:00.000Z`)}/>)
  const account = await screen.findByRole('region', { name: 'Nationwide Ben' })
  fireEvent.change(within(account).getByLabelText('Spending in Nationwide'), { target: { value: '42.50' } })
  fireEvent.click(within(account).getByRole('button', { name: 'Save balance' }))
  expect(checked(app.editor.current.document!, 'ben-spend')?.by).toBe('ada')
})

/** Nothing is chosen for you: take the first source unless one already is. */
function chooseFirst(within_: { queryAllByRole: (role: 'radio') => HTMLElement[] }) {
  const radios = within_.queryAllByRole('radio') as HTMLInputElement[]
  if (radios.length && !radios.some(radio => radio.checked)) fireEvent.click(radios[0]!)
}
