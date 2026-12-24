// @vitest-environment jsdom
// How fresh the accounts are, on Home: its line, the list it opens, the to-dos and what a balance that may be old says.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { linked } from '../test/bank'
import { bankData } from '../test/linkedHousehold'
import { accountRows, at, household, iso, TODAY } from '../test/oneUpdate'
import type { Bank } from '../state/bank'
import { Home } from './Home'
import { renderLinked } from './linkedBank.testkit'

const scope = { userId: 'user-1', householdId: 'household-1', membershipId: 'membership-1', adultId: 'ada' }
const PHONE = '(max-width: 767px)'
/** A real phone, or a computer: jsdom on its own is neither. */
const device = (phone: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: phone && query.includes(PHONE), media: query, addEventListener() {}, removeEventListener() {} }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: at('09:20'), shouldAdvanceTime: true })
  device(false)
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear() })

const POTS = ['bills', 'groceries', 'holidays', 'amex-pot', 'ada-spend']
function home(document: BudgetDocument = household(), { rows = accountRows(), as = 'ada', ...bank }: Partial<Bank> & { as?: string } = {}) {
  const onOpen = vi.fn()
  const now = renderLinked(document, bankData([], { at: iso('09:12'), pots: POTS }), TODAY, (current, setDocument) => <Home document={current} setDocument={setDocument} today={TODAY} onOpen={onOpen}/>,
    { as, scope: { ...scope, adultId: as, membershipId: as === 'ada' ? 'membership-1' : 'membership-2' }, bank: { rows, ...bank } })
  return { ...now, now, onOpen }
}
// With no app header here, a phone's date is drawn twice: the page's own is the one it shows.
const line = () => document.querySelector('.page-date .page-basis-linked') ?? document.querySelector('.page-basis-linked')!
const link = () => within(line() as HTMLElement).getByRole('button')
const openList = () => { fireEvent.click(link()); return screen.findByRole('dialog', { name: 'Accounts' }) }
const listed = (dialog: HTMLElement) => [...dialog.querySelectorAll('section')].map(group => [group.querySelector('h3')?.textContent, ...[...group.querySelectorAll('.task-text')].map(row => [...row.children].map(part => part.textContent).join(': '))])
const FRESH = () => household({ uploaded: '08:50', chase: '02/12 20:15' })

it('leaves Home as it is with nothing connected', () => {
  const draw = (rows: Bank['rows']) => renderLinked(household(), linked({}), TODAY, (current, setDocument) => <Home document={current} setDocument={setDocument} today={TODAY} onOpen={() => {}}/>, { bank: { rows } })
  draw(null)
  const before = document.body.innerHTML
  expect(before).toContain('Spending recorded to')
  expect(document.querySelector('.page-basis-linked')).toBeNull()
  expect(screen.queryByText(/Update \d accounts|may have changed|Upload Amex transactions/)).toBeNull()
  cleanup()
  // Nor does a household that offers a bank and hasn't linked one.
  draw({ ...accountRows(), pots: [], accounts: [] })
  const ids = (html: string) => html.replace(/_r_\w+_/g, 'id').replace(' home-page--rise', '')
  expect(ids(document.body.innerHTML)).toBe(ids(before))
})

it('says how fresh the accounts are on one line, whichever bank they’re with', () => {
  home()
  expect(line()).toHaveTextContent(/^Latest transaction \d+ \w+2 of 4 accounts out of date$/)
  cleanup()
  home(FRESH())
  expect(link()).toHaveTextContent('All up to date')
  cleanup()
  home(FRESH(), { rows: accountRows({ failing: true, lastGoodUpdateAt: iso('16/12 21:40') }), lastGoodAt: () => iso('16/12 21:40') })
  expect(link()).toHaveTextContent('Can’t reach Made-up bank, last checked 16/12 21:40')
  // One line says it, not two.
  expect(document.querySelectorAll('.page-header-basis')).toHaveLength(1)
  cleanup()
  home(FRESH(), { rows: accountRows({ approvalEndsOn: '2026-12-29' }) })
  expect(link()).toHaveTextContent('Approve Made-up bank again by 29 December')
})

it('moves on while the page stays open', () => {
  home(household({ uploaded: '08:50', chase: '17/11 09:30' }))
  expect(link()).toHaveTextContent('All up to date')
  act(() => { vi.advanceTimersByTime(11 * 60_000) })
  expect(link()).toHaveTextContent('1 of 4 accounts out of date')
})

it('lists every account with what it was last updated by', async () => {
  home()
  expect(listed(await openList())).toEqual([
    ['Out of date', 'Amex: Uploaded · 16/12 21:05', 'Chase Ada: Typed · 09/11 18:40'],
    ['Up to date', 'Monzo Joint: From Made-up bank · 09:12', 'Monzo Ada: From Made-up bank · 09:12'],
    ['Ben’s', 'Nationwide Ben: Typed · 28/11 10:05'],
  ])
  // Only what a person brings in, and is theirs, can be pressed.
  expect([...screen.getByRole('dialog').querySelectorAll('li button')].map(row => row.querySelector('.task-title')!.textContent)).toEqual(['Amex', 'Chase Ada'])
})

it('starts Update, or one account’s step, from the list on a computer', async () => {
  const { onOpen } = home()
  fireEvent.click(within(await openList()).getByRole('button', { name: 'Update' }))
  expect(onOpen).toHaveBeenLastCalledWith({ flow: 'update' })
  fireEvent.click(within(await openList()).getByRole('button', { name: /^Amex/ }))
  expect(onOpen).toHaveBeenLastCalledWith({ flow: 'update', account: 'amex' })
})

it('only asks the banks when there’s nothing to bring in', async () => {
  const update = vi.fn(async () => 'good' as const), { now } = home(FRESH(), { update })
  update.mockClear()
  const dialog = await openList()
  expect(within(dialog).queryByRole('button', { name: 'Update' })).toBeNull()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Check now' }))
  expect(update).toHaveBeenCalledTimes(1)
  now.set({ bank: { refresh: 'running' } })
  expect(within(dialog).getByRole('button', { name: 'Checking…' })).toBeDisabled()
  expect(listed(dialog)[0]).toContain('Monzo Joint: Checking…')
})

it('never offers the upload on a phone, which checks and types', async () => {
  device(true)
  // Four days behind: a computer leads with the upload.
  const { onOpen } = home(household({ uploaded: '11/12 20:05' }))
  expect(screen.queryByText(/Upload/)).toBeNull()
  expect(screen.queryByText(/Update \d/)).toBeNull()
  expect(link()).toHaveTextContent('2 of 4 out of date')
  expect(line()).toHaveTextContent(/^Latest \d+ \w+2 of/)
  const dialog = await openList()
  expect(listed(dialog)[0]).toContain('Amex: Uploaded · 11/12 20:05 · needs a computer')
  expect(within(dialog).queryByRole('button', { name: /Amex/ })).toBeNull()
  expect(within(dialog).queryByRole('button', { name: 'Update' })).toBeNull()
  expect(within(dialog).getByRole('button', { name: 'Check now' })).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: /^Chase Ada/ }))
  expect(await screen.findByRole('dialog', { name: 'Chase Ada' })).toBeInTheDocument()
  expect(onOpen).not.toHaveBeenCalled()
})

it('gives a date to approve by the phone’s whole line', () => {
  device(true)
  home(FRESH(), { rows: accountRows({ approvalEndsOn: '2026-12-29' }) })
  expect(line()).toHaveTextContent(/^Approve Made-up bank again by 29 December$/)
})

it('saves a typed balance over Home, and the account is up to date', async () => {
  const { now } = home()
  fireEvent.click(within(await openList()).getByRole('button', { name: /^Chase Ada/ }))
  const dialog = await screen.findByRole('dialog', { name: 'Chase Ada' })
  expect(within(dialog).getByText('Type what Chase shows. North asks once a month.')).toBeInTheDocument()
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Still £2,400.00' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(now.saved.card!.pots.emergency!.checkedBalance).toMatchObject({ pence: 240000, by: 'ada' })
  expect(link()).toHaveTextContent('1 of 4 accounts out of date')
})

it('nudges the computer last, without taking the card', () => {
  const { onOpen } = home()
  const rows = [...document.querySelectorAll('.home-owner--household .task-title')].map(row => row.textContent)
  expect(rows.at(-1)).toBe('Update 2 accounts')
  fireEvent.click(screen.getByRole('button', { name: /Update 2 accounts/ }))
  expect(onOpen).toHaveBeenLastCalledWith({ flow: 'update' })
  cleanup()
  home(FRESH())
  expect(screen.queryByText(/^Update|Upload Amex/)).toBeNull()
})

it('asks the owner to approve once access has ended, on a phone too, and opens the page that does it', async () => {
  const ended = () => ({ rows: accountRows({ state: 'needs-approval', lastGoodUpdateAt: iso('16/12 21:40') }) })
  for (const phone of [false, true]) {
    device(phone)
    const { onOpen } = home(FRESH(), ended())
    expect(link()).toHaveTextContent('Approve Made-up bank again')
    const row = [...document.querySelectorAll<HTMLElement>('button.task-link')].find(button => button.textContent!.startsWith('Approve Made-up bank again'))!
    expect(row).toHaveTextContent('North can’t say what to move until you do')
    fireEvent.click(row)
    expect(onOpen).toHaveBeenLastCalledWith({ flow: 'setup', approve: 'of-ada' })
    const dialog = await openList()
    expect(dialog).toHaveTextContent('Ada’s Made-up bankNorth can’t check Made-up bank until you approve it again')
    fireEvent.click(within(dialog).getByRole('button', { name: /Approve again/ }))
    expect(onOpen).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('dialog')).toBeNull()
    cleanup()
  }
})

it('offers to finish setting a bank up, after everything that asks for money to be moved', () => {
  const unlinked = (more: Parameters<typeof accountRows>[0] = {}) => ({ rows: { ...accountRows(more), pots: accountRows().pots.map(pot => ({ ...pot, northPotId: undefined })) } })
  for (const phone of [false, true]) {
    device(phone)
    const { onOpen } = home(FRESH(), unlinked())
    // Behind the rest of them, when a phone shows only the first few.
    const more = document.querySelector<HTMLElement>('.home-task-more')
    if (phone && more) { expect(screen.queryByText(/^Finish setting up/)).toBeNull(); fireEvent.click(more) }
    const rows = [...document.querySelectorAll<HTMLElement>(phone ? '#home-task-list .task-link' : '.home-owner--household .task-link')]
    expect(rows.length).toBeGreaterThan(1)
    expect(rows.at(-1)).toHaveTextContent('Finish setting up Made-up bankYour answers so far are kept')
    fireEvent.click(rows.at(-1)!)
    expect(onOpen).toHaveBeenLastCalledWith({ flow: 'setup' })
    cleanup()
  }
  // Not the other adult's to finish, nor one that was undone, isn't read yet or is finished.
  for (const [as, more] of [['ben', {}], ['ada', { setupUndone: true }], ['ada', { state: 'awaiting-approval' }], ['ada', { finishedSetup: { id: 's', finishedAt: iso('09:12'), canUndo: true } }]] as const) {
    home(household(), { as, ...unlinked(more) })
    expect(screen.queryByText(/^Finish setting up/)).toBeNull()
    cleanup()
  }
})

it('tells the other adult who needs to approve, with nothing to press', async () => {
  home(FRESH(), { as: 'ben', rows: accountRows({ state: 'needs-approval', lastGoodUpdateAt: iso('16/12 21:40') }) })
  expect(link()).toHaveTextContent('1 of 3 accounts out of date')
  expect(screen.queryByText('Approve Made-up bank again')).toBeNull()
  const dialog = await openList()
  expect(within(dialog).getByText('Ada needs to approve Made-up bank again')).toBeInTheDocument()
  expect(within(dialog).queryByRole('button', { name: /Approve/ })).toBeNull()
})

it('says a typed balance may have changed, on its tracker and in its panel', async () => {
  home()
  const tracker = document.querySelector('[data-pot="emergency"]') as HTMLElement
  expect(tracker).toHaveTextContent('Typed 09/11 18:40, so it may have changed')
  fireEvent.click(within(tracker).getByRole('button'))
  const panel = screen.getByRole('dialog', { name: 'Emergency' })
  expect(panel).toHaveTextContent('Typed 09/11 18:40, so it may have changed')
  fireEvent.click(within(panel).getByRole('button', { name: 'Check balance' }))
  expect(await screen.findByRole('dialog', { name: 'Chase Ada' })).toBeInTheDocument()
})
