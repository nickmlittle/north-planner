// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../../domain/budgetDocument'
import type { AccountConnection, AccountRows, AccountRowsRead } from '../../state/accountsApi'
import { BankContext } from '../../state/bank'
import { SharedEditingContext } from '../../state/sharedEditing'
import { rememberTurningOn, restoreReturnRoute } from '../../state/signedInNavigation'
import { bankWith } from '../../test/bankContext'
import { transfers } from '../../test/northMoves'
import { sharedAs } from '../shared.testkit'
import { Connections } from './Connections'

const api = vi.hoisted(() => ({
  readAccountRows: vi.fn(), refresh: vi.fn(), disconnect: vi.fn(), stopEverything: vi.fn(), resumeEverything: vi.fn(), readSetup: vi.fn(), undoSetup: vi.fn(), finishSignIn: vi.fn(), endLinks: vi.fn(), isHouseholdAdmin: vi.fn(),
  turnOnMoves: vi.fn(), turnOffMoves: vi.fn(), stopMoves: vi.fn(),
}))
vi.mock('../../state/accountsApi', () => api)
const auth = vi.hoisted(() => ({ signInWithOAuth: vi.fn(), signInWithOtp: vi.fn(), getSession: vi.fn() }))
vi.mock('../../state/supabase', () => ({ supabase: { auth } }))

const scopeOf = (adultId: string) => ({ userId: `user-${adultId}`, householdId: 'household-1', membershipId: `membership-${adultId}`, adultId })
const connection = (adultId: string, more: Partial<AccountConnection> = {}): AccountConnection => ({ id: `of-${adultId}`, membershipId: `membership-${adultId}`, adultId, provider: 'monzo', state: 'active', signedIn: true, lastGoodUpdateAt: '2027-03-10T09:12:00Z', ...more })
const rowsWith = (on: string[], more: Partial<AccountRows> = {}): AccountRows => ({
  connections: [connection('ada'), connection('ben')],
  accounts: [{ id: 'account-1', provider: 'monzo', connectionId: 'of-ada', kind: 'current', currency: 'GBP', joint: true, closed: false }],
  pots: [{ id: 'pot-1', accountId: 'account-1', provider: 'monzo', name: 'Food', closed: false, spentFromDirectly: false, unexplainedPence: 0, northPotId: 'meals', countsFrom: '2027-03-01T09:00:00Z', movedBeforePence: 0, heldAtStartPence: 0 }],
  readings: [], moves: [], transfers: transfers([], { onAdultIds: on }), ...more,
})
const loaded = (rows: AccountRows): AccountRowsRead => ({ kind: 'loaded', ...rows })
const household = (adults = ['Ada', 'Ben']): BudgetDocument => {
  const document = newBudgetDocument()
  return { ...document, household: { ...document.household, adults: adults.map(name => ({ ...document.household.adults[0]!, id: name.toLowerCase(), name })) } }
}
const notify = vi.fn()

async function open(rows: AccountRows | AccountRowsRead, { who = 'ada', here = ['ada', 'ben'], arrive = false, email = 'ada@example.com' }: { who?: string; here?: string[]; arrive?: boolean; email?: string } = {}) {
  api.readAccountRows.mockResolvedValue('kind' in rows ? rows : loaded(rows))
  // The same one each time, as the app gives it: a new one would read again by itself.
  const scope = scopeOf(who)
  const page = (elsewhere: AccountRows | null = null) => <SharedEditingContext.Provider value={{ ...sharedAs(who), activeAdultIds: here }}>
    <BankContext.Provider value={bankWith({ links: [], readings: [], moves: [] }, { rows: elsewhere, reload: async () => true })}>
      <Connections document={household(here.length > 1 ? undefined : ['Ada'])} scope={scope} offered="monzo" notify={notify} onSetup={() => {}} email={email} toMovingMoney={arrive}/>
    </BankContext.Provider>
  </SharedEditingContext.Provider>
  const { rerender } = render(page())
  await act(async () => {})
  return { show: (rows: AccountRows) => rerender(page(rows)), hears: async (rows: AccountRows) => { api.readAccountRows.mockResolvedValue(loaded(rows)); rerender(page(rows)); await act(async () => {}) } }
}
type Within = ReturnType<typeof within>
const press = async (name: string, where: Within | typeof screen = screen) => { await act(async () => { fireEvent.click(where.getByRole('button', { name })) }) }
const section = () => within(screen.getByRole('region', { name: 'Moving money' }))
const adults = () => section().getAllByRole('listitem').map(row => row.textContent)
const sheet = () => within(screen.getByRole('dialog'))
const nowOn = (...on: string[]) => api.readAccountRows.mockResolvedValue(loaded(rowsWith(on)))
const DONE = { kind: 'done' }, SIGN_IN = { kind: 'refused', reason: 'sign-in-again' }

beforeEach(() => {
  vi.clearAllMocks()
  for (const call of [api.turnOnMoves, api.turnOffMoves, api.stopMoves, api.stopEverything]) call.mockResolvedValue(DONE)
  auth.signInWithOAuth.mockResolvedValue({ error: null }); auth.signInWithOtp.mockResolvedValue({ error: null })
  auth.getSession.mockResolvedValue({ data: { session: { user: { last_sign_in_at: 'first' } } } })
})
afterEach(() => { cleanup(); localStorage.clear() })

it('shows each adult as off, with Turn on for this one alone', async () => {
  await open(rowsWith([]))
  expect(adults()).toEqual(['AdaOffTurn on', 'BenOff'])
  expect(section().getAllByRole('button').map(row => row.textContent)).toEqual(['Turn on'])
  expect(api.turnOnMoves).not.toHaveBeenCalled()
})

it('says what it allows and never does before turning it on, and turns it on with that press', async () => {
  await open(rowsWith([]))
  await press('Turn on', section())
  expect(api.turnOnMoves).not.toHaveBeenCalled()
  const words = screen.getByRole('dialog', { name: 'Turn on moving money?' }).textContent
  for (const said of ['When you press Move, North asks Monzo', 'It never pays anyone', 'never moves anything by itself', '£10,000 for one move, and £50,000 a day', 'You or Ben can also turn it off for both of you']) expect(words).toContain(said)
  nowOn('ada')
  await press('Turn on', sheet())
  expect(api.turnOnMoves).toHaveBeenCalledExactlyOnceWith(scopeOf('ada'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(adults()).toEqual(['AdaOn · up to £10,000 a move and £50,000 a dayTurn off', 'BenOff'])
  expect(notify).toHaveBeenCalledWith('Moving money is on for you.')
})

it('asks for a new sign-in with Google first, then an email link, and no passkey even where the browser has them', async () => {
  vi.stubGlobal('PublicKeyCredential', class {})
  await open(rowsWith([]))
  api.turnOnMoves.mockResolvedValue(SIGN_IN)
  await press('Turn on', section()); await press('Turn on', sheet())
  expect(screen.getByRole('dialog', { name: 'Sign in again to turn it on' })).toBeVisible()
  expect(sheet().getAllByRole('button').map(button => button.textContent).filter(Boolean)).toEqual(['Continue with Google', 'Use an email sign-in link'])
  expect(sheet().getByRole('button', { name: 'Continue with Google' })).toHaveClass('button--primary')
  vi.unstubAllGlobals()
})

it('turns it on only with the press after signing in again', async () => {
  await open(rowsWith([]))
  api.turnOnMoves.mockResolvedValue(SIGN_IN)
  await press('Turn on', section()); await press('Turn on', sheet())
  await backFromGoogle()
  expect(sheet().getByText('You’ve signed in again, so you can turn it on now.')).toBeVisible()
  expect(api.turnOnMoves).toHaveBeenCalledTimes(1)
  api.turnOnMoves.mockResolvedValue(DONE); nowOn('ada')
  await press('Turn on', sheet())
  expect(api.turnOnMoves).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('says so when Google didn’t start, and when the sign-in was too long ago', async () => {
  await open(rowsWith([]))
  api.turnOnMoves.mockResolvedValue(SIGN_IN)
  await press('Turn on', section()); await press('Turn on', sheet())
  auth.signInWithOAuth.mockResolvedValue({ error: { message: 'offline' } })
  await press('Continue with Google', sheet())
  expect(sheet().getByRole('alert')).toHaveTextContent('Google sign-in didn’t start. Try again, or choose another way.')
  auth.signInWithOAuth.mockResolvedValue({ error: null })
  await backFromGoogle()
  await press('Turn on', sheet())
  expect(sheet().getByRole('alert')).toHaveTextContent('You signed in more than 10 minutes ago. Sign in again.')
})

it('comes back from Google to the sheet, and still waits for a press', async () => {
  await open(rowsWith([]))
  api.turnOnMoves.mockResolvedValue(SIGN_IN)
  await press('Turn on', section()); await press('Turn on', sheet())
  await press('Continue with Google', sheet())
  expect(auth.signInWithOAuth).toHaveBeenCalledOnce()
  expect(JSON.parse(localStorage.getItem('north.returnRoute')!)).toMatchObject({ route: '?view=settings&section=moving-money' })
  cleanup(); api.turnOnMoves.mockClear()
  auth.getSession.mockResolvedValue({ data: { session: { user: { last_sign_in_at: 'second' } } } })
  await open(rowsWith([]), { arrive: true })
  expect(sheet().getByText('You’ve signed in again, so you can turn it on now.')).toBeVisible()
  expect(api.turnOnMoves).not.toHaveBeenCalled()
  // Once only.
  cleanup(); await open(rowsWith([]), { arrive: true })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it.each([['nobody signed in again', 'user-ada', 'first'], ['someone else did', 'user-ben', 'second']])('opens nothing on coming back when %s', async (_, userId, lastSignIn) => {
  rememberTurningOn(userId, 'first')
  auth.getSession.mockResolvedValue({ data: { session: { user: { last_sign_in_at: lastSignIn } } } })
  await open(rowsWith([]), { arrive: true })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.turnOnMoves).not.toHaveBeenCalled()
})

it('opens nothing on coming back over an hour later', async () => {
  const asked = Date.now()
  rememberTurningOn('user-ada', 'first')
  auth.getSession.mockResolvedValue({ data: { session: { user: { last_sign_in_at: 'second' } } } })
  const clock = vi.spyOn(Date, 'now').mockReturnValue(asked + 61 * 60_000)
  await open(rowsWith([]), { arrive: true })
  expect(screen.queryByRole('dialog')).toBeNull()
  clock.mockRestore()
})

it('has nothing to come back for once it was turned on elsewhere, even when it’s off again', async () => {
  rememberTurningOn('user-ada', 'first')
  await open(rowsWith(['ada']))
  nowOn(); await press('Turn off', section())
  cleanup()
  auth.getSession.mockResolvedValue({ data: { session: { user: { last_sign_in_at: 'second' } } } })
  await open(rowsWith([]), { arrive: true })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it.each<[string, AccountRows]>([['it’s already on', rowsWith(['ada'])], ['bank updates are stopped', rowsWith([], { stopped: { at: '2027-03-10T09:20:00Z' } })], ['their own bank isn’t connected', rowsWith([], { connections: [connection('ben')] })]])('opens nothing on coming back when %s', async (_, rows) => {
  rememberTurningOn('user-ada', 'first')
  auth.getSession.mockResolvedValue({ data: { session: { user: { last_sign_in_at: 'second' } } } })
  await open(rows, { arrive: true })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('emails the link to the address they’re signed in with', async () => {
  await open(rowsWith([]))
  api.turnOnMoves.mockResolvedValue(SIGN_IN)
  await press('Turn on', section()); await press('Turn on', sheet())
  await press('Use an email sign-in link', sheet())
  expect(auth.signInWithOtp).toHaveBeenCalledWith(expect.objectContaining({ email: 'ada@example.com' }))
  expect(screen.getByRole('dialog', { name: 'Check your email' })).toHaveTextContent('North sent a sign-in link to ada@example.com. Open it in this browser, and you’ll come back here to turn it on.')
})

it('says to finish in Safari from the app on an iPhone’s home screen, and shows it’s on after coming back', async () => {
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: true })
  try {
    await open(rowsWith([]))
    api.turnOnMoves.mockResolvedValue(SIGN_IN)
    await press('Turn on', section()); await press('Turn on', sheet())
    await press('Use an email sign-in link', sheet())
    expect(screen.getByRole('dialog', { name: 'Check your email' })).toHaveTextContent('North sent a sign-in link to ada@example.com. It opens in Safari, not in this app.In Safari, go to Settings › Accounts & pots › Moving money and turn it on there. Then come back here, and it will be on in the app too.')
    api.turnOnMoves.mockClear(); nowOn('ada')
    await act(async () => { window.document.dispatchEvent(new Event('visibilitychange')) })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(adults()[0]).toMatch(/^AdaOn/)
    expect(api.turnOnMoves).not.toHaveBeenCalled()
  } finally { delete (navigator as Navigator & { standalone?: boolean }).standalone }
})

it('turns off this adult’s own in one press, and leaves the other’s on', async () => {
  await open(rowsWith(['ada', 'ben']))
  nowOn('ben')
  await press('Turn off', section())
  expect(api.turnOffMoves).toHaveBeenCalledExactlyOnceWith(scopeOf('ada'))
  expect(api.stopMoves).not.toHaveBeenCalled()
  expect(adults()).toEqual(['AdaOffTurn on', 'BenOn · up to £10,000 a move and £50,000 a day'])
  expect(notify).toHaveBeenCalledWith('Moving money is off for you.')
})

it('turns it off for both after asking, also for an adult who hasn’t it on', async () => {
  await open(rowsWith(['ada']), { who: 'ben' })
  await press('Turn off for both')
  expect(api.stopMoves).not.toHaveBeenCalled()
  expect(screen.getByRole('dialog', { name: 'Turn off moving money for both of you?' })).toHaveTextContent('If a move is half made, its money waits in the account’s main balance.')
  nowOn()
  await press('Turn off for both', sheet())
  expect(api.stopMoves).toHaveBeenCalledExactlyOnceWith(scopeOf('ben'))
  expect(adults()).toEqual(['AdaOff', 'BenOffTurn on'])
  expect(notify).toHaveBeenCalledWith('Moving money is off for both of you.')
})

it('says it’s still on when turning it off didn’t go through', async () => {
  await open(rowsWith(['ada']))
  api.turnOffMoves.mockResolvedValue({ kind: 'failed' })
  await press('Turn off', section())
  expect(section().getByRole('alert')).toHaveTextContent('That didn’t go through, so moving money is still on. Try again, or remove North in the Monzo app.')
  expect(notify).not.toHaveBeenCalled()
  api.turnOffMoves.mockResolvedValue(DONE); nowOn()
  await press('Turn off', section())
  expect(section().queryByRole('alert')).toBeNull()
})

it('doesn’t bring an old failure back when the other adult turns theirs on again', async () => {
  const { hears } = await open(rowsWith(['ben']))
  api.stopMoves.mockResolvedValue({ kind: 'failed' })
  await press('Turn off for both', section()); await press('Turn off for both', sheet())
  expect(section().getByRole('alert')).toBeVisible()
  await hears(rowsWith([])); expect(section().queryByRole('alert')).toBeNull()
  await hears(rowsWith(['ben']))
  expect(adults()[1]).toMatch(/^BenOn/)
  expect(section().queryByRole('alert')).toBeNull()
})

it('claims neither on nor off when it can’t read which, and can still turn it off', async () => {
  await open(rowsWith(['ada']))
  api.turnOffMoves.mockResolvedValue({ kind: 'failed' }); api.readAccountRows.mockResolvedValue({ kind: 'failed' })
  await press('Turn off', section())
  expect(section().getByRole('alert')).toHaveTextContent('North couldn’t be reached, so moving money may still be on. Try again, or remove North in the Monzo app.')
  expect(section().queryByRole('list')).toBeNull()
  api.turnOffMoves.mockResolvedValue(DONE); nowOn()
  await press('Try again', section())
  expect(api.turnOffMoves).toHaveBeenCalledTimes(2)
  expect(section().queryByRole('alert')).toBeNull()
  expect(adults()).toEqual(['AdaOffTurn on', 'BenOff'])
})

it('says it can’t tell when the rows can’t be read', async () => {
  await open({ kind: 'failed' }, { arrive: true })
  expect(section().getByText('North can’t tell whether moving money is on right now.')).toBeVisible()
  expect(section().queryByRole('list')).toBeNull()
  expect(section().queryByRole('button', { name: /Turn/ })).toBeNull()
})

it('stops saying on when a later read fails', async () => {
  await open(rowsWith(['ada']))
  api.readAccountRows.mockResolvedValue({ kind: 'failed' })
  await act(async () => { window.document.dispatchEvent(new Event('visibilitychange')) })
  expect(section().queryByText(/On ·/)).toBeNull()
  expect(section().getByText('North can’t tell whether moving money is on right now.')).toBeVisible()
})

it('doesn’t let an older answer replace a newer one', async () => {
  await open(rowsWith(['ada']))
  let late = (_: AccountRowsRead) => { void _ }
  api.readAccountRows.mockReturnValueOnce(new Promise<AccountRowsRead>(resolve => { late = resolve }))
  await act(async () => { window.document.dispatchEvent(new Event('visibilitychange')) })
  nowOn()
  await press('Turn off', section())
  await act(async () => { late(loaded(rowsWith(['ada']))) })
  expect(adults()).toEqual(['AdaOffTurn on', 'BenOff'])
})

it('shows it off when the other adult turns it off on their own screen', async () => {
  const page = await open(rowsWith(['ada']))
  await page.hears(rowsWith([]))
  expect(adults()).toEqual(['AdaOffTurn on', 'BenOff'])
})

it('says why it’s still off when the server refused, or can’t say', async () => {
  await open(rowsWith([]))
  await press('Turn on', section())
  api.turnOnMoves.mockResolvedValue({ kind: 'refused', reason: 'stopped' })
  await press('Turn on', sheet())
  expect(sheet().getByRole('alert')).toHaveTextContent('Bank updates are stopped. Start them again first.')
  api.turnOnMoves.mockResolvedValue({ kind: 'refused', reason: 'not-connected' })
  await press('Turn on', sheet())
  expect(sheet().getByRole('alert')).toHaveTextContent('You need your own Monzo connection first.')
  api.turnOnMoves.mockResolvedValue({ kind: 'failed' })
  await press('Turn on', sheet())
  expect(sheet().getByRole('alert')).toHaveTextContent('That didn’t go through. Try again.')
  api.readAccountRows.mockResolvedValue({ kind: 'failed' })
  await press('Turn on', sheet())
  expect(sheet().getByRole('alert')).toHaveTextContent('North couldn’t be reached, so it can’t say whether moving money is on. Try again.')
})

it('takes it as on when the answer was lost and the rows say so', async () => {
  await open(rowsWith([]))
  await press('Turn on', section())
  api.turnOnMoves.mockResolvedValue({ kind: 'failed' }); nowOn('ada')
  await press('Turn on', sheet())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(notify).toHaveBeenCalledWith('Moving money is on for you.')
})

it('offers Turn on only to an adult with their own bank connected, who can still be stopped by the other', async () => {
  await open(rowsWith(['ada'], { connections: [connection('ada'), connection('ben', { state: 'ended' })] }), { who: 'ben' })
  expect(adults()).toEqual(['AdaOn · up to £10,000 a move and £50,000 a day', 'BenOff · only Ada’s Monzo is connected'])
  expect(section().getAllByRole('button').map(row => row.textContent)).toEqual(['Turn off for both'])
})

it('doesn’t offer it while bank updates are stopped', async () => {
  await open(rowsWith([], { stopped: { at: '2027-03-10T09:20:00Z', byAdultId: 'ben' } }))
  expect(adults()).toEqual(['AdaOff · start bank updates again first', 'BenOff · start bank updates again first'])
  expect(section().queryByRole('button')).toBeNull()
})

it('says nothing moves while the bank needs approving again', async () => {
  await open(rowsWith(['ada'], { connections: [connection('ada', { state: 'needs-approval' }), connection('ben')] }))
  expect(adults()[0]).toBe('AdaOn · nothing moves until Monzo is approved againTurn off')
})

it('asks for a linked pot first, but always shows one that’s on', async () => {
  const pots = [{ ...rowsWith([]).pots[0]!, northPotId: undefined }], connections = [connection('ada', { finishedSetup: { id: 's', finishedAt: '2027-03-01T09:00:00Z', canUndo: false } })]
  await open(rowsWith([], { pots, connections }))
  expect(section().getByText('Link a Monzo pot first. Then you can have North move money between your pots.')).toBeVisible()
  expect(section().queryByRole('button')).toBeNull()
  cleanup()
  await open(rowsWith(['ada'], { pots, connections }))
  await press('Turn off', section())
  expect(api.turnOffMoves).toHaveBeenCalledOnce()
})

it('isn’t there with no bank connected', async () => {
  await open(rowsWith([], { connections: [], accounts: [], pots: [] }))
  expect(screen.queryByRole('region', { name: 'Moving money' })).toBeNull()
})

it.each([[false, 'opened as usual'], [true, 'opened at Moving money']])('isn’t there when the server can’t move money, %s: %s', async arrive => {
  await open(rowsWith([], { transfers: undefined }), { arrive })
  expect(screen.getByRole('region', { name: 'Connections' })).toBeVisible()
  expect(screen.queryByRole('region', { name: 'Moving money' })).toBeNull()
  expect(document.body).not.toHaveTextContent(/moving money/i)
  api.readAccountRows.mockResolvedValue({ kind: 'failed' })
  await press('Stop everything'); expect(sheet().queryByText(/moving money/)).toBeNull()
})

it('says nothing of anyone else for one adult', async () => {
  await open(rowsWith(['ada'], { connections: [connection('ada')] }), { here: ['ada'] })
  expect(adults()).toHaveLength(1)
  expect(section().queryByText(/both|Each of you/)).toBeNull()
})

it('says Stop everything and Disconnect turn it off too, only when it’s on', async () => {
  await open(rowsWith(['ben']))
  await press('Stop everything')
  expect(screen.getByRole('dialog')).toHaveTextContent('It also turns off moving money for both of you. Starting updates again doesn’t turn it back on.')
  await press('Cancel', sheet())
  await press('Disconnect')
  expect(screen.getByRole('dialog')).not.toHaveTextContent('moving money')
  cleanup()
  await open(rowsWith(['ada']))
  await press('Disconnect')
  expect(screen.getByRole('dialog')).toHaveTextContent('It also turns off moving money for you.')
  cleanup()
  await open(rowsWith([]))
  await press('Stop everything')
  expect(screen.getByRole('dialog')).not.toHaveTextContent('moving money')
})

it('goes to Moving money once, when the address names it', async () => {
  const scroll = vi.fn(); Element.prototype.scrollIntoView = scroll
  await open(rowsWith([]))
  expect(scroll).not.toHaveBeenCalled()
  cleanup()
  await open(rowsWith([]), { arrive: true })
  expect(scroll).toHaveBeenCalledOnce()
  await act(async () => { window.document.dispatchEvent(new Event('visibilitychange')) })
  expect(scroll).toHaveBeenCalledOnce()
})

// ——— What's shown keeps up with what's so ———

const wait = <Answer,>() => { let answer = (_: Answer) => { void _ }; const asked = new Promise<Answer>(resolve => { answer = resolve }); return { asked, answer: (value: Answer) => act(async () => { answer(value) }) } }
/** Google takes over the page, and comes back to a new one signed in just now. */
const backFromGoogle = async (rows = rowsWith([])) => {
  await press('Continue with Google', sheet())
  cleanup()
  auth.getSession.mockResolvedValue({ data: { session: { user: { last_sign_in_at: 'second' } } } })
  return open(rows, { arrive: true })
}
const signingIn = async () => { api.turnOnMoves.mockResolvedValue(SIGN_IN); await press('Turn on', section()); await press('Turn on', sheet()) }

it('closes the sheet once it’s on, wherever it was turned on', async () => {
  const page = await open(rowsWith([]))
  await signingIn()
  await press('Use an email sign-in link', sheet())
  await page.hears(rowsWith(['ada']))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(adults()[0]).toMatch(/^AdaOn/)
})

it('says nothing in the sheet about on or off, which only the latest read knows', async () => {
  await open(rowsWith([]))
  await signingIn()
  auth.signInWithOAuth.mockResolvedValue({ error: { message: 'offline' } })
  await press('Continue with Google', sheet())
  api.readAccountRows.mockResolvedValue({ kind: 'failed' })
  await act(async () => { window.document.dispatchEvent(new Event('visibilitychange')) })
  expect(section().getByText('North can’t tell whether moving money is on right now.')).toBeInTheDocument()
  expect(screen.getByRole('dialog')).not.toHaveTextContent(/still off|is off|is on/)
})

it.each<[string, 'signInWithOAuth' | 'signInWithOtp', string]>([['Google', 'signInWithOAuth', 'Continue with Google'], ['an email link', 'signInWithOtp', 'Use an email sign-in link']])('stays closed when %s answers after they closed it', async (_, way, label) => {
  await open(rowsWith([]))
  await signingIn()
  const late = wait<{ error: null }>()
  auth[way].mockReturnValue(late.asked)
  await press(label, sheet())
  await press('Close', sheet())
  await late.answer({ error: null })
  expect(screen.queryByRole('dialog')).toBeNull()
  // Nor does it change one they opened since.
  await press('Turn on', section())
  expect(screen.getByRole('dialog', { name: 'Turn on moving money?' })).toBeVisible()
})

it('reads again when the rest of North hears of a change while this page is still reading', async () => {
  const page = await open(rowsWith([]))
  const slow = wait<AccountRowsRead>()
  api.readAccountRows.mockReturnValueOnce(slow.asked)
  page.show(rowsWith(['ben'])); await act(async () => {})
  await page.hears(rowsWith([]))
  await slow.answer(loaded(rowsWith(['ben'])))
  expect(adults()).toEqual(['AdaOffTurn on', 'BenOff'])
})

it('goes by the rows, not the answer, when they were turned off again in between', async () => {
  await open(rowsWith([]))
  await press('Turn on', section()); await press('Turn on', sheet())
  expect(notify).not.toHaveBeenCalled()
  expect(sheet().getByRole('alert')).toHaveTextContent('It was turned off again straight after. Try again.')
  cleanup()
  await open(rowsWith(['ada']))
  await press('Turn off', section())
  expect(notify).not.toHaveBeenCalled()
  expect(section().getByRole('alert')).toHaveTextContent('moving money is still on')
})

it('still comes back from the link after looking too early, and not once it has been turned on', async () => {
  await open(rowsWith([]))
  await signingIn(); await press('Use an email sign-in link', sheet())
  cleanup(); await open(rowsWith([]), { arrive: true })
  expect(screen.queryByRole('dialog')).toBeNull()
  auth.getSession.mockResolvedValue({ data: { session: { user: { last_sign_in_at: 'second' } } } })
  cleanup(); await open(rowsWith([]), { arrive: true })
  expect(sheet().getByText('You’ve signed in again, so you can turn it on now.')).toBeVisible()
  // One left over from another way of signing in opens nothing after turning it off.
  rememberTurningOn('user-ada', 'first')
  api.turnOnMoves.mockResolvedValue(DONE); nowOn('ada')
  await press('Turn on', sheet())
  nowOn()
  await press('Turn off', section())
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('opens Home as usual after giving up on signing in, and the section once they have', () => {
  const start = (lastSignIn: string) => { window.history.replaceState(null, '', '/'); restoreReturnRoute(lastSignIn); return window.location.search }
  rememberTurningOn('user-ada', 'first')
  expect(start('first')).toBe('')
  expect(start('second')).toBe('?view=settings&section=moving-money')
  expect(start('second')).toBe('')
  window.history.replaceState(null, '', '/')
})

it('comes back to the section after cancelling at Google, still signed in as before', () => {
  rememberTurningOn('user-ada', 'first')
  window.history.replaceState(null, '', '/?error=access_denied&error_code=access_denied#error=access_denied')
  restoreReturnRoute('first')
  expect(`${window.location.search}${window.location.hash}`).toBe('?view=settings&section=moving-money')
  window.history.replaceState(null, '', '/')
})

it('puts what went wrong, and that they’ve signed in, before the terms', async () => {
  await open(rowsWith([]))
  await press('Turn on', section())
  api.turnOnMoves.mockResolvedValue({ kind: 'failed' })
  await press('Turn on', sheet())
  const before = (one: Element) => one.compareDocumentPosition(sheet().getByText('What it allows')) & Node.DOCUMENT_POSITION_FOLLOWING
  expect(before(sheet().getByRole('alert'))).toBeTruthy()
  await press('Cancel', sheet())
  await signingIn(); await backFromGoogle()
  expect(before(sheet().getByText(/You’ve signed in again/))).toBeTruthy()
})

it('keeps the focus in the section when the button pressed has gone', async () => {
  await open(rowsWith(['ben']))
  const isHere = () => !!document.activeElement?.closest('.settings-moving')
  const pressFocused = async (name: string, where: Within) => { where.getByRole('button', { name }).focus(); await press(name, where) }
  await pressFocused('Turn off for both', section()); nowOn()
  await pressFocused('Turn off for both', sheet())
  expect(isHere()).toBe(true)
  cleanup(); await open(rowsWith(['ada']))
  api.turnOffMoves.mockResolvedValue({ kind: 'failed' }); api.readAccountRows.mockResolvedValue({ kind: 'failed' })
  await pressFocused('Turn off', section())
  expect(isHere()).toBe(true)
  api.turnOffMoves.mockResolvedValue(DONE); nowOn()
  await pressFocused('Try again', section())
  expect(isHere()).toBe(true)
})

it('says nothing of anyone else in Stop everything for one adult', async () => {
  await open(rowsWith(['ada'], { connections: [connection('ada')] }), { here: ['ada'] })
  await press('Stop everything')
  expect(screen.getByRole('dialog')).toHaveTextContent('Stops all bank updates. Links and balances already read are kept.It also turns off moving money. Starting updates again doesn’t turn it back on.')
})

it('shows a good read even when a newer one never answers', async () => {
  await open(rowsWith(['ada']))
  const good = wait<AccountRowsRead>()
  api.readAccountRows.mockReturnValueOnce(good.asked)
  await press('Turn off', section())
  api.readAccountRows.mockReturnValue(new Promise(() => {}))
  await act(async () => { window.document.dispatchEvent(new Event('visibilitychange')) })
  await good.answer(loaded(rowsWith([])))
  expect(adults()).toEqual(['AdaOffTurn on', 'BenOff'])
})

it('hears that it’s on from a real read, even when rows kept on the device said so already', async () => {
  const { show } = await open(rowsWith([]))
  const on = rowsWith(['ada'])
  await act(async () => { show({ ...on, transfers: { ...on.transfers!, kept: true } }) })
  expect(adults()[0]).toMatch(/^AdaOff/)
  nowOn('ada')
  await act(async () => { show(on) })
  expect(adults()[0]).toMatch(/^AdaOn/)
})

it('reads again when a change is heard before the first read has answered', async () => {
  const first = wait<AccountRowsRead>()
  api.readAccountRows.mockReturnValueOnce(first.asked)
  const page = await open(rowsWith(['ada']))
  await page.hears(rowsWith([]))
  await first.answer(loaded(rowsWith(['ada'])))
  expect(adults()).toEqual(['AdaOffTurn on', 'BenOff'])
})
