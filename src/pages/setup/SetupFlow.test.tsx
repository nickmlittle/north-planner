// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import type { AccountConnection } from '../../state/accountsApi'
import { keepBankReturn } from '../../state/bankReturn'
import { bankRows, paydayMoves, potMove, PURCHASES, setupHousehold } from '../../test/guidedSetup'
import { SetupFlow } from './SetupFlow'
import { answer, CONNECTED, heading, press, renderNorth, scopeOf, setupServer, waitFor, type SetupServer } from './setup.testkit'

const api = vi.hoisted(() => Object.fromEntries(['readAccountRows', 'readSetup', 'saveSetupDraft', 'finishSetup', 'undoSetup', 'refresh', 'connect', 'approveAgain', 'checkConnection', 'finishSignIn'].map(name => [name, vi.fn()])))
vi.mock('../../state/accountsApi', () => api)
const budgetApi = vi.hoisted(() => ({ getHouseholdBudgetRoute: vi.fn(), readHouseholdBudget: vi.fn(), submitHouseholdBudget: vi.fn() }))
vi.mock('../../state/householdBudgetApi', async original => ({ ...await original<typeof import('../../state/householdBudgetApi')>(), ...budgetApi }))
vi.mock('../../state/bankSignal', () => ({ watchBank: () => () => {} }))
const goTo = vi.hoisted(() => vi.fn())
vi.mock('../../state/leaveNorth', () => ({ goTo }))

const NOW = new Date(2026, 11, 17, 9, 14)
const onHome = vi.fn(), onSettings = vi.fn()

beforeEach(() => {
  for (const mock of [...Object.values(api), ...Object.values(budgetApi), goTo, onHome, onSettings]) mock.mockReset()
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  vi.stubEnv('VITE_ACCOUNT_PROVIDERS', 'made-up')
  window.history.replaceState(null, '', '/?view=flow&flow=setup')
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllEnvs(); localStorage.clear(); sessionStorage.clear() })

/** One thing to ask on each step: a pot the bank has and North doesn't, and a balance that differs with nothing to say why. */
const EXTRA = { found: bankRows({ balances: { tax: 75000 }, moves: paydayMoves(['bills', 'holidays', 'ada-holidays']), extra: [['trip', 'Trip', false, 2500]] }) }
const serverWith = (more: Partial<Parameters<typeof setupServer>[2]> = {}) => setupServer(api, budgetApi, { document: setupHousehold(), found: bankRows(), ...more })
const show = (server: SetupServer, { as = 'ada', ...more }: { as?: string; approve?: string; from?: 'home' | 'settings'; provider?: string } = {}) =>
  renderNorth(server, (document, setDocument) => <SetupFlow document={document} setDocument={setDocument} onHome={onHome} onSettings={onSettings} {...more}/>, as)
const connection = (change: Partial<AccountConnection>): AccountConnection => ({ ...CONNECTED, ...change })
const WAITING = connection({ state: 'awaiting-approval', lastGoodUpdateAt: undefined, approvalEndsOn: undefined })
const count = () => document.querySelector('.funnel-top .count')?.textContent
/** A question's first answer. */
const FIRST = 0
/** From matching to Finish, with nothing to ask on the way. */
const toFinish = async () => { await heading('Match your pots'); await press('Confirm matches'); await heading('Check and finish') }

// ——— Connecting ———
it('says what connecting does, stores nothing before Continue, and goes to the bank', async () => {
  const server = serverWith({ connection: null })
  show(server)
  expect(await heading('Connect Made-up bank')).toBeInTheDocument()
  expect(count()).toBe('Set up Made-up bank · 1 of 5')
  expect(screen.getByText('Who can see it').nextSibling).toHaveTextContent('You and Ben both see the joint account and its pots.')
  await press('Not now')
  expect(onSettings).toHaveBeenCalledTimes(1)
  for (const name of ['connect', 'readSetup', 'saveSetupDraft', 'finishSetup'] as const) expect(api[name]).not.toHaveBeenCalled()
  api.connect!.mockResolvedValue({ kind: 'failed' })
  await press('Continue to Made-up bank')
  expect(screen.getByRole('alert')).toHaveTextContent('That didn’t go through. Try again.')
  api.connect!.mockResolvedValue({ kind: 'go', address: 'https://bank.example/approve' })
  await press('Continue to Made-up bank')
  expect(api.connect).toHaveBeenLastCalledWith(scopeOf('ada'), 'made-up')
  expect(goTo).toHaveBeenCalledWith('https://bank.example/approve')
})

it('finishes the sign-in first, waits for the approval and the reading, and goes on by itself', async () => {
  vi.useFakeTimers({ now: NOW })
  const server = serverWith({ connection: connection({ ...WAITING, signedIn: false }) }), order: string[] = []
  api.finishSignIn!.mockImplementation(async () => { order.push('finish'); server.connection = WAITING; return { kind: 'done' } })
  window.history.replaceState(null, '', '/?view=flow&flow=setup#bank-return=ticket-1')
  keepBankReturn()
  show(server)
  await act(() => vi.advanceTimersByTimeAsync(50))
  expect(api.finishSignIn).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Approve in your Made-up bank app')
  expect(screen.getByText('Waiting for Made-up bank. This page goes on by itself.').closest('[role=status]')).toBeInTheDocument()
  server.connection = connection({ ...WAITING, state: 'catching-up' })
  await act(() => vi.advanceTimersByTimeAsync(5_050))
  expect(screen.getByRole('heading', { level: 1, name: 'Approved' })).toHaveFocus()
  expect(screen.getByText('North is reading the last 89 days.')).toBeInTheDocument()
  server.connection = CONNECTED
  await act(() => vi.advanceTimersByTimeAsync(5_100))
  expect(screen.getByRole('heading', { level: 1, name: 'Match your pots' })).toHaveFocus()
})

it('stops waiting after ten minutes, and can look or start again', async () => {
  vi.useFakeTimers({ now: NOW })
  const server = serverWith({ connection: WAITING })
  show(server)
  await act(() => vi.advanceTimersByTimeAsync(50))
  await act(() => vi.advanceTimersByTimeAsync(10 * 60_000 + 5_000))
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Not approved yet')
  await act(() => vi.advanceTimersByTimeAsync(600))
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  await act(() => vi.advanceTimersByTimeAsync(100))
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Approve in your Made-up bank app')
  expect(api.checkConnection!.mock.calls.length).toBeGreaterThan(1)
})

it.each([
  [{ kind: 'refused' }, 'Made-up bank wasn’t approved', 'Nothing was read, and nothing in North has changed.'],
  [{ kind: 'refused', reason: 'other-sign-in' }, 'That was a different Made-up bank sign-in', 'Nothing was saved. Sign in to Made-up bank as the person who connected it, Ada.'],
])('says what went wrong at the bank, and offers another go: %j', async (result, title, text) => {
  const server = serverWith({ connection: connection({ ...WAITING, signedIn: false }) })
  api.finishSignIn!.mockResolvedValue(result)
  window.history.replaceState(null, '', '/?view=flow&flow=setup#bank-return=ticket-1')
  keepBankReturn()
  show(server)
  expect(await heading(title)).toBeInTheDocument()
  expect(screen.getByText(text)).toBeInTheDocument()
  api.connect!.mockResolvedValue({ kind: 'go', address: 'https://bank.example/approve' })
  await press('Try again')
  expect(goTo).toHaveBeenCalledTimes(1)
  await press('Back to Settings')
  expect(onSettings).toHaveBeenCalledTimes(1)
})

it('looks again on coming back to North, as after signing in at the bank in another browser', async () => {
  const server = serverWith({ connection: connection({ ...WAITING, signedIn: false }) })
  show(server)
  await heading('Connect Made-up bank')
  server.connection = CONNECTED
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(await heading('Match your pots')).toBeInTheDocument()
})

// ——— Approving again ———
const LINKED = connection({ finishedSetup: { id: 'setup-0', finishedAt: '2026-12-16T21:00:00Z', canUndo: false }, lastGoodUpdateAt: new Date(2026, 11, 16, 21, 40).toISOString() })
it('says what approving again is for, then what has caught up', async () => {
  const server = serverWith({ connection: { ...LINKED, state: 'needs-approval' } })
  api.approveAgain!.mockResolvedValue({ kind: 'go', address: 'https://bank.example/again' })
  show(server)
  expect(await heading('Approve Made-up bank again')).toBeInTheDocument()
  expect(count()).toBeUndefined()
  expect(screen.getByText('Your pots stay linked, so there’s nothing to set up.')).toBeInTheDocument()
  await press('Continue to Made-up bank')
  expect(api.approveAgain).toHaveBeenCalledWith(scopeOf('ada'), 'c')
  await press('Close')
  expect(onHome).toHaveBeenCalledTimes(1)
  cleanup()
  vi.useFakeTimers({ now: NOW })
  server.connection = { ...LINKED, state: 'catching-up' }
  show(server)
  await act(() => vi.advanceTimersByTimeAsync(50))
  expect(screen.getByText('North is reading what it missed since 16 December.')).toBeInTheDocument()
  server.connection = { ...LINKED, lastGoodUpdateAt: NOW.toISOString() }
  await act(() => vi.advanceTimersByTimeAsync(5_100))
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Made-up bank is up to date')
  expect(screen.getByText('North has caught up since 16 December. Approve again by 17 March.')).toBeInTheDocument()
  expect(api.readSetup).not.toHaveBeenCalled()
})

it('can be done early, and asked for by name', async () => {
  show(serverWith({ connection: { ...LINKED, approvalEndsOn: '2026-12-29' } }), { approve: 'c', from: 'home' })
  await heading('Approve Made-up bank again')
  expect(screen.getByText(/Everything works until 29 December, and approving now saves doing it then\./)).toBeInTheDocument()
})

// ——— Matching to Finish ———
it('goes from matching to Finish, linking nothing until it’s pressed, and says what comes next', async () => {
  const server = serverWith(EXTRA)
  show(server)
  await heading('Match your pots')
  expect(count()).toBe('Set up Made-up bank · 3 of 5')
  await press('Confirm matches')
  expect(await heading('Sort out balances')).toHaveFocus()
  // Nothing goes on until it's answered, and the page goes to what's missing.
  await press('Continue')
  expect(screen.getByRole('group', { name: 'Tax savings, Made-up bank Ada' })).toHaveTextContent('Choose an answer to go on')
  expect(within(screen.getByRole('group', { name: /^Tax savings/ })).getAllByRole('radio')[0]).toHaveFocus()
  await answer(/^Tax savings/, FIRST)
  expect(screen.queryByText('Choose an answer to go on')).toBeNull()
  await press('Continue')
  await heading('Check and finish')
  expect(count()).toBe('Set up Made-up bank · 5 of 5')
  expect(screen.getByText('What North stops asking for')).toBeInTheDocument()
  expect(server.finished).toEqual([])
  await press('Change answer, Tax savings')
  expect(await heading('Sort out balances')).toBeInTheDocument()
  await waitFor(() => expect(within(screen.getByRole('group', { name: /^Tax savings/ })).getByRole('radio', { checked: true })).toHaveFocus())
  await press('Continue')
  await heading('Check and finish')
  await press('Finish')
  expect(await heading('Made-up bank is connected')).toHaveFocus()
  expect(server.finished).toHaveLength(1)
  expect(screen.getByText('Your 10 pots now follow Made-up bank.')).toBeInTheDocument()
  expect(screen.getByText('Move £900.00 to Tax savings')).toBeInTheDocument()
  await press('Back to Home')
  expect(onHome).toHaveBeenCalledTimes(1)
})

it('opens where it was left, on another device and a day later, with the answers', async () => {
  const server = serverWith(EXTRA)
  show(server)
  await heading('Match your pots')
  await answer(/^Trip/, /^Add it to North/)
  await press('Confirm matches')
  await heading('Sort out balances')
  await answer(/^Tax savings/, FIRST)
  await waitFor(() => expect(server.draft).toMatchObject({ reached: 'balances', startedOn: '2026-12-17' }))
  cleanup(); localStorage.clear(); sessionStorage.clear()
  vi.setSystemTime(new Date(2026, 11, 18, 9, 14))
  show(server)
  await heading('Sort out balances')
  expect(screen.getByText(/You started on 17 December, and your answers are still here\./)).toBeInTheDocument()
  expect(within(screen.getByRole('group', { name: /^Tax savings/ })).getAllByRole('radio')[0]).toBeChecked()
  await press('Back')
  await heading('Match your pots')
  expect(within(screen.getByRole('group', { name: /^Trip/ })).getByRole('radio', { name: /^Add it/ })).toBeChecked()
  expect(server.budget.budget.pots.some(pot => pot.name === 'Trip')).toBe(false)
})

it('keeps trying to save an answer that didn’t reach the server, and says so', async () => {
  vi.useFakeTimers({ now: NOW })
  const server = serverWith(EXTRA), save = api.saveSetupDraft!.getMockImplementation()!
  show(server)
  await act(() => vi.advanceTimersByTimeAsync(100))
  api.saveSetupDraft!.mockResolvedValue({ kind: 'failed' })
  await act(() => vi.advanceTimersByTimeAsync(700))
  fireEvent.click(within(screen.getByRole('group', { name: /^Trip/ })).getByRole('radio', { name: /^Add it/ }))
  await act(() => vi.advanceTimersByTimeAsync(100))
  expect(screen.getByText('Your last answer isn’t saved yet. North keeps trying.')).toBeInTheDocument()
  api.saveSetupDraft!.mockImplementation(save)
  await act(() => vi.advanceTimersByTimeAsync(5_100))
  expect(screen.queryByText(/isn’t saved yet/)).toBeNull()
  expect(server.draft).toMatchObject({ extras: { 'source-trip': expect.any(String) } })
})

it('works it out again when the other adult edits the budget, and re-asks only what no longer fits', async () => {
  const server = serverWith(EXTRA), north = show(server)
  await heading('Match your pots')
  await press('Confirm matches')
  await heading('Sort out balances')
  await answer(/^Tax savings/, FIRST)
  await press('Continue')
  await heading('Check and finish')
  // A pot is renamed, so its match by name goes, and the answer about Tax savings stays.
  await north.otherSaves(document => ({ ...document, budget: { ...document.budget, pots: document.budget.pots.map(pot => pot.id === 'rent' ? { ...pot, name: 'Flat' } : pot) } }))
  await heading('Match your pots')
  await press('Confirm matches')
  expect(screen.getByRole('group', { name: /^Flat/ })).toHaveTextContent('Choose an answer to go on')
  await answer(/^Flat/, FIRST)
  await press('Confirm matches')
  await heading('Sort out balances')
  expect(within(screen.getByRole('group', { name: /^Tax savings/ })).getAllByRole('radio')[0]).toBeChecked()
})

it('asks the bank before it finishes, and shows only what’s new', async () => {
  const server = serverWith()
  show(server)
  await toFinish()
  server.onRefresh = () => {
    const at = '2026-12-17T09:13:30.000+00:00'
    server.found = bankRows({ balances: { bills: 26400 }, moves: [...paydayMoves(), potMove('bills', 5000, '2026-12-17T09:13:00Z')], at })
    server.connection = { ...server.connection!, lastGoodUpdateAt: at }
  }
  await press('Finish')
  expect(await heading('One more change')).toHaveFocus()
  expect(server.finished).toEqual([])
  const list = screen.getByRole('table')
  expect(within(list).getAllByRole('rowheader').map(row => row.textContent)[0]).toMatch(/^Bills/)
  expect(list).not.toHaveTextContent('Groceries')
  await press('Finish')
  await heading('Made-up bank is connected')
  expect(server.finished).toHaveLength(1)
})

it('sees what the other adult saved while this page stayed open, before it finishes', async () => {
  const server = serverWith()
  show(server)
  await toFinish()
  // Nothing has told this page yet.
  server.revision += 1
  server.budget = { ...server.budget, budget: { ...server.budget.budget, pots: server.budget.budget.pots.map(pot => pot.id === 'rent' ? { ...pot, name: 'Flat' } : pot) } }
  await press('Finish')
  await heading('Match your pots')
  expect(server.finished).toEqual([])
})

it('asks when what the bank brought needs an answer, and finishes only once it has one', async () => {
  const server = serverWith({ document: setupHousehold({ ticked: ['bills', 'holidays', 'ada-holidays'], balances: { tax: 75000 } }), found: bankRows({ balances: { tax: 75000 }, moves: paydayMoves(['bills', 'holidays', 'ada-holidays']) }) })
  show(server)
  await toFinish()
  server.onRefresh = () => {
    const at = '2026-12-17T09:13:30.000+00:00'
    server.found = bankRows({ balances: { tax: 125000 }, moves: [...paydayMoves(['bills', 'holidays', 'ada-holidays']), potMove('tax', 50000, '2026-12-17T09:13:00Z')], at })
  }
  await press('Finish')
  await heading('Sort out balances')
  expect(server.finished).toEqual([])
  await answer(/^Tax savings/, FIRST)
  await press('Continue')
  await press('Finish')
  await heading('Made-up bank is connected')
  expect(server.finished).toHaveLength(1)
})

it('asks about a card bill the bank paid that nobody ticked as it does any other question', async () => {
  show(serverWith({ document: setupHousehold({ purchases: PURCHASES.filter(row => row.id !== 'meal') }), found: bankRows({ balances: { 'amex-pot': 0 }, moves: [...paydayMoves(), potMove('amex-pot', -48630, '2026-12-16T07:00:00Z')] }) }))
  await heading('Match your pots')
  await press('Confirm matches')
  await heading('Sort out balances')
  const ask = screen.getByText('£486.30 left the Amex pot on 16 December, the same as the November Amex bill.').closest<HTMLElement>('fieldset')!
  expect(within(ask).getAllByRole('radio')).toHaveLength(2)
  expect(within(ask).getAllByRole('radio')[0]).toBeChecked()
})

it('waits when the bank can’t be reached, and keeps the answers', async () => {
  const server = serverWith()
  show(server)
  await toFinish()
  server.outcome = 'failed'
  await press('Finish')
  expect(await screen.findByText(/^Can’t reach Made-up bank, last checked/)).toBeInTheDocument()
  expect(server.finished).toEqual([])
  expect(api.finishSetup).not.toHaveBeenCalled()
  server.outcome = 'good'
  await press('Try again')
  await heading('Made-up bank is connected')
})

it('finishes once however often it’s pressed', async () => {
  const server = serverWith()
  show(server)
  await toFinish()
  api.refresh!.mockClear()
  let go = () => {}
  const refresh = api.refresh!.getMockImplementation()!
  api.refresh!.mockImplementation(async (...given: unknown[]) => { await new Promise<void>(resolve => { go = resolve }); return refresh(...given) as unknown })
  await press('Finish')
  const checking = screen.getByRole('button', { name: 'Checking Made-up bank…' })
  expect(checking).toHaveAttribute('aria-disabled', 'true')
  await press('Checking Made-up bank…'); await press('Checking Made-up bank…')
  await act(async () => { go() })
  await heading('Made-up bank is connected')
  expect(api.refresh).toHaveBeenCalledTimes(1)
  expect(api.finishSetup).toHaveBeenCalledTimes(1)
})

it('saves an added pot to the budget before it links it, and adds it once however often it’s tried', async () => {
  const server = serverWith({ found: bankRows({ extra: [['trip', 'Trip', false, 2500]] }) }), order: string[] = []
  const save = budgetApi.submitHouseholdBudget.getMockImplementation()!, finish = api.finishSetup!.getMockImplementation()!
  budgetApi.submitHouseholdBudget.mockImplementation(async (...given: unknown[]) => { order.push('save'); return save(...given) as unknown })
  // The answer is lost the first time, and nothing was done.
  api.finishSetup!.mockImplementationOnce(async () => { order.push('finish'); return { kind: 'failed' } })
    .mockImplementation(async (...given: unknown[]) => { order.push('finish'); return finish(...given) as unknown })
  show(server)
  await heading('Match your pots')
  await answer(/^Trip/, /^Add it to North/)
  await toFinish()
  await press('Finish')
  expect(await screen.findByText('That didn’t go through. Try again.')).toBeInTheDocument()
  expect(order).toEqual(['save', 'finish'])
  expect(server.budget.budget.pots.filter(pot => pot.name === 'Trip')).toHaveLength(1)
  expect(server.linked.pots).toEqual([])
  await press('Finish')
  await heading('Made-up bank is connected')
  expect(order).toEqual(['save', 'finish', 'finish'])
  expect(server.budget.budget.pots.filter(pot => pot.name === 'Trip')).toHaveLength(1)
  expect(server.linked.pots.find(pot => pot.name === 'Trip')?.northPotId).toBe(server.budget.budget.pots.find(pot => pot.name === 'Trip')!.id)
})

it('links nothing when the budget couldn’t be saved', async () => {
  const server = serverWith({ found: bankRows({ extra: [['trip', 'Trip', false, 2500]] }) })
  show(server)
  await heading('Match your pots')
  await answer(/^Trip/, /^Add it to North/)
  await toFinish()
  budgetApi.submitHouseholdBudget.mockResolvedValue({ kind: 'uncertain', reason: 'transport-error' })
  await press('Finish')
  expect(await screen.findByText('North couldn’t save your budget first, so nothing has changed. Try again.')).toBeInTheDocument()
  expect(api.finishSetup).not.toHaveBeenCalled()
})

it('takes a finish whose answer was lost as done', async () => {
  const server = serverWith(), finish = api.finishSetup!.getMockImplementation()!
  api.finishSetup!.mockImplementation(async (...given: unknown[]) => { await finish(...given); return { kind: 'failed' } })
  show(server)
  await toFinish()
  await press('Finish')
  await heading('Made-up bank is connected')
  expect(server.finished).toHaveLength(1)
})

// ——— Undo ———
it('undoes it while the server allows it, and can set up again', async () => {
  const server = serverWith()
  show(server)
  await toFinish()
  await press('Finish')
  await heading('Made-up bank is connected')
  await press('Undo setup')
  const dialog = screen.getByRole('dialog', { name: 'Undo setup?' })
  expect(dialog).toHaveTextContent('All 10 pots go back to the figures they had before you pressed Finish')
  await press('Undo setup', within(dialog))
  expect(onSettings).toHaveBeenCalledTimes(1)
  expect(server.linked.pots.some(pot => pot.northPotId)).toBe(false)
  cleanup()
  show(server)
  await toFinish()
  await press('Finish')
  await heading('Made-up bank is connected')
  expect(server.finished).toHaveLength(2)
})

it('says why once money has moved, and offers undo no more', async () => {
  const server = serverWith()
  show(server)
  await toFinish()
  await press('Finish')
  await heading('Made-up bank is connected')
  await press('Undo setup')
  // It moves while the question is open.
  server.connection = { ...server.connection!, finishedSetup: { ...server.connection!.finishedSetup!, canUndo: false } }
  await press('Undo setup', within(screen.getByRole('dialog')))
  expect(await screen.findByRole('dialog', { name: 'Setup can’t be undone now' })).toHaveTextContent('You can still disconnect.')
  await press('Close', within(within(screen.getByRole('dialog')).getByRole('button', { name: 'Disconnect' }).parentElement!))
  expect(screen.queryByRole('button', { name: 'Undo setup' })).toBeNull()
})

// ——— Later ———
it('opens at a pot made at the bank since, and at nothing else', async () => {
  const server = serverWith()
  show(server)
  await toFinish()
  await press('Finish')
  await heading('Made-up bank is connected')
  cleanup()
  server.found = bankRows({ extra: [['trip', 'Trip', false, 2500]] })
  show(server)
  await heading('Match your pots')
  expect(count()).toBe('Set up Made-up bank · 1 of 3')
  expect(screen.getAllByRole('group').map(row => row.querySelector('strong')!.textContent)).toEqual(['Trip'])
  expect(document.querySelectorAll('.setup-rows li')).toHaveLength(0)
})

it('has nothing to go through once everything is linked', async () => {
  const server = serverWith()
  show(server)
  await toFinish()
  await press('Finish')
  await heading('Made-up bank is connected')
  cleanup(); onSettings.mockReset()
  show(server)
  await waitFor(() => expect(onSettings).toHaveBeenCalledTimes(1))
})

// ——— Who, and which builds ———
it('closes for the other adult, whose bank it isn’t', async () => {
  show(serverWith(), { as: 'ben' })
  await waitFor(() => expect(onSettings).toHaveBeenCalledTimes(1))
  expect(api.readSetup).not.toHaveBeenCalled()
})

it('closes, asking the server for nothing, in a build that names no provider', async () => {
  vi.stubEnv('VITE_ACCOUNT_PROVIDERS', '')
  show(serverWith())
  await waitFor(() => expect(onSettings).toHaveBeenCalledTimes(1))
  for (const mock of Object.values(api)) expect(mock).not.toHaveBeenCalled()
  expect(document.querySelector('#content')).toBeEmptyDOMElement()
})
