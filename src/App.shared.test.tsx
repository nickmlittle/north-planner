// @vitest-environment jsdom
// Which budget a signed-in account opens, and what leaves the screen when the account or its access changes.
import { StrictMode, useState } from 'react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { planHeading, preloadScreens, savedTransferDocument } from './App.testkit'
import { openAdd } from './pages/PlanScreen.testkit'
import { readFileSync } from 'node:fs'
import { decodeBudgetDocument, type BudgetDocument } from './domain/budgetDocument'
import { accountRows, at as onTheDay, household } from './test/oneUpdate'
import { scopedHistory, historyScope, clearSignedInNavigation, rememberTurningOn } from './state/signedInNavigation'

type Session = { user: { id: string; email: string } } | null
const auth = vi.hoisted(() => ({
  emit: (() => {}) as (event: string, session: unknown) => void,
  bootstrap: undefined as unknown as Promise<unknown>,
  signOut: vi.fn(),
  signInWithOAuth: vi.fn(async () => ({ error: null })),
}))
vi.mock('./state/supabase', () => ({ supabase: { auth: {
  onAuthStateChange: (callback: (event: string, session: unknown) => void) => { auth.emit = callback; return { data: { subscription: { unsubscribe() {} } } } },
  getSession: () => auth.bootstrap,
  signOut: auth.signOut,
  signInWithOAuth: auth.signInWithOAuth,
} } }))
const api = vi.hoisted(() => ({ getHouseholdBudgetRoute: vi.fn(), readHouseholdBudget: vi.fn(), submitHouseholdBudget: vi.fn() }))
vi.mock('./state/householdBudgetApi', async original => ({ ...await original<typeof import('./state/householdBudgetApi')>(), ...api }))
const surprises = vi.hoisted(() => ({ readSurprises: vi.fn() }))
vi.mock('./state/surprisesApi', async original => ({ ...await original<typeof import('./state/surprisesApi')>(), ...surprises }))
const accounts = vi.hoisted(() => ({ readAccountRows: vi.fn(), refresh: vi.fn() }))
vi.mock('./state/accountsApi', async original => ({ ...await original<typeof import('./state/accountsApi')>(), ...accounts }))
const cloud = vi.hoisted(() => ({ use: vi.fn() }))
vi.mock('./state/useCloudBudget', () => ({ useCloudBudget: cloud.use }))

const named = (name: string): BudgetDocument => {
  const document = savedTransferDocument()
  document.household.name = name
  return document
}
const session = (id: string): Session => ({ user: { id, email: `${id}@example.com` } })
const sharedRoute = (userId: string, membershipId = 'membership-1') => ({
  kind: 'shared', scope: { userId, householdId: 'household-1', membershipId, adultId: 'alex' }, activeAdultIds: ['alex'], protectedAdultIds: ['alex'],
})
const budget = (name: string) => ({ kind: 'loaded', current: { revision: 1, document: named(name) }, previous: null })
const settings = '/?view=settings&section=household'
const householdName = () => screen.findByLabelText('Household name')
const signIn = (id: string, event = 'SIGNED_IN') => act(async () => auth.emit(event, session(id)))
const signOut = () => act(async () => auth.emit('SIGNED_OUT', null))
const signedOut = () => screen.findByRole('button', { name: 'Continue with Google' })

beforeAll(preloadScreens)
beforeEach(() => {
  window.history.replaceState(null, '', settings)
  auth.bootstrap = Promise.resolve({ data: { session: null }, error: null })
  auth.signOut.mockReset()
  api.getHouseholdBudgetRoute.mockReset().mockImplementation(async (userId: string) => sharedRoute(userId))
  api.readHouseholdBudget.mockReset().mockResolvedValue(budget('Shared home'))
  api.submitHouseholdBudget.mockReset()
  surprises.readSurprises.mockReset().mockResolvedValue({ kind: 'loaded', marks: [] })
  accounts.readAccountRows.mockReset().mockResolvedValue({ kind: 'failed' })
  accounts.refresh.mockReset().mockResolvedValue({ kind: 'failed' })
  cloud.use.mockReset().mockReturnValue({ document: named('My own'), setDocument: vi.fn(), status: 'Saved', error: '', conflict: null })
})
afterEach(() => { cleanup(); vi.unstubAllEnvs(); localStorage.clear(); sessionStorage.clear(); window.history.replaceState(null, '', '/') })

async function open(id = 'user-1') {
  const view = render(<StrictMode><App/></StrictMode>)
  await signIn(id, 'INITIAL_SESSION')
  return view
}

it('opens the per-account budget only for an account with no household', async () => {
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'personal' })
  await open()
  expect(await householdName()).toHaveValue('My own')
  expect(api.readHouseholdBudget).not.toHaveBeenCalled()
})

it.each(['transport-error', 'invalid-data'])('offers a retry, and no budget, when the assignment lookup fails (%s)', async kind => {
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind })
  await open()
  const retry = await screen.findByRole('button', { name: 'Try again' })
  expect(cloud.use).not.toHaveBeenCalled()
  api.getHouseholdBudgetRoute.mockImplementation(async (userId: string) => sharedRoute(userId))
  fireEvent.click(retry)
  expect(await householdName()).toHaveValue('Shared home')
})

it('keeps a denied household account on the access screen', async () => {
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'unavailable' })
  await open()
  expect(await screen.findByRole('heading', { name: 'This household is unavailable' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  expect(cloud.use).not.toHaveBeenCalled()
  api.getHouseholdBudgetRoute.mockImplementation(async (userId: string) => sharedRoute(userId, 'membership-2'))
  fireEvent.click(screen.getByRole('button', { name: 'Check access again' }))
  expect(await householdName()).toHaveValue('Shared home')
})

it('opens the page asked for after signing in elsewhere', async () => {
  window.history.replaceState(null, '', '/?view=settings&section=account')
  render(<App/>)
  await act(async () => auth.emit('INITIAL_SESSION', null))
  fireEvent.click(await signedOut())
  await waitFor(() => expect(auth.signInWithOAuth).toHaveBeenCalled())
  window.history.replaceState(null, '', '/')
  await signIn('user-1')
  expect(await screen.findByText('user-1@example.com', { selector: 'p' })).toBeInTheDocument()
  expect(window.location.search).toBe('?view=settings&section=account')
})

it('stays signed out when the first session check answers after sign-out', async () => {
  let answer!: (value: unknown) => void
  auth.bootstrap = new Promise(resolve => { answer = resolve })
  render(<App/>)
  await signOut()
  await act(async () => answer({ data: { session: session('user-1') }, error: null }))
  expect(await signedOut()).toBeInTheDocument()
  expect(api.getHouseholdBudgetRoute).not.toHaveBeenCalled()
})

it('keeps the editor through a token refresh', async () => {
  await open()
  const input = await householdName()
  const lookups = api.getHouseholdBudgetRoute.mock.calls.length
  await signIn('user-1', 'TOKEN_REFRESHED')
  expect(screen.getByLabelText('Household name')).toBe(input)
  expect(api.getHouseholdBudgetRoute).toHaveBeenCalledTimes(lookups)
})

it('looks membership up again after signing out and back in', async () => {
  await open()
  await householdName()
  await signOut()
  expect(await signedOut()).toBeInTheDocument()
  expect(document.title).toBe('North')
  expect(window.location.search).toBe('')
  const lookups = api.getHouseholdBudgetRoute.mock.calls.length
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'unavailable' })
  await signIn('user-1')
  expect(await screen.findByRole('heading', { name: 'This household is unavailable' })).toBeInTheDocument()
  expect(api.getHouseholdBudgetRoute.mock.calls.length).toBeGreaterThan(lookups)
})

it('shows nothing from the previous account after switching', async () => {
  await open()
  await householdName()
  window.history.replaceState({ northAffectedTransfers: { month: '2026-02' } }, '')
  api.getHouseholdBudgetRoute.mockReturnValue(new Promise(() => {}))
  await signIn('user-2')
  expect(screen.queryByLabelText('Household name')).not.toBeInTheDocument()
  expect(screen.getByText('Checking your account…')).toBeInTheDocument()
  expect(document.title).toBe('North')
  expect(window.history.state).toBeNull()
})

it('reads a financial history payload only in the sign-in that made it', () => {
  const impact = { month: '2026-02', accounts: [] }
  const mine = historyScope('user-1')
  const state = { northAffectedTransfers: impact, northScope: mine }
  expect(scopedHistory(state, mine)).toBe(state)
  expect(historyScope('user-1')).toBe(mine)
  clearSignedInNavigation()
  expect(scopedHistory(state, historyScope('user-1'))).toBeNull()
  expect(scopedHistory(state, historyScope('user-2'))).toBeNull()
  // Local mode has no sign-in, so it writes and reads unscoped payloads.
  expect(scopedHistory({ northAffectedTransfers: impact }, undefined)).not.toBeNull()
})

it('clears the budget when access ends, and checks the membership afresh', async () => {
  await open()
  await householdName()
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'unavailable' })
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(await screen.findByRole('heading', { name: 'This household is unavailable' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Household name')).not.toBeInTheDocument()
  expect(document.title).toBe('North')
  api.getHouseholdBudgetRoute.mockImplementation(async (userId: string) => sharedRoute(userId, 'membership-2'))
  api.readHouseholdBudget.mockResolvedValue(budget('Rejoined home'))
  fireEvent.click(screen.getByRole('button', { name: 'Check access again' }))
  expect(await householdName()).toHaveValue('Rejoined home')
  expect(api.readHouseholdBudget).toHaveBeenLastCalledWith(expect.objectContaining({ membershipId: 'membership-2' }))
})

it('says a shared edit isn’t saved when the connection drops, and retries it', async () => {
  await open()
  const input = await householdName()
  api.submitHouseholdBudget.mockResolvedValueOnce({ kind: 'uncertain', reason: 'transport-error' }).mockResolvedValue({ kind: 'saved', revision: 2 })
  fireEvent.change(input, { target: { value: 'Our place' } })
  fireEvent.blur(input)
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }, { timeout: 3000 }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument())
  expect(api.submitHouseholdBudget.mock.calls[1]![1]).toEqual(api.submitHouseholdBudget.mock.calls[0]![1])
})

it('says a changed shared budget isn’t saved', async () => {
  await open()
  const input = await householdName()
  api.submitHouseholdBudget.mockResolvedValue({ kind: 'conflict', revision: 2 })
  api.readHouseholdBudget.mockResolvedValue({ kind: 'loaded', current: { revision: 2, document: named('Theirs') }, previous: null })
  fireEvent.change(input, { target: { value: 'Mine' } })
  fireEvent.blur(input)
  expect(await screen.findByText(/The shared budget changed, so your changes aren’t in it/, {}, { timeout: 3000 })).toBeInTheDocument()
  expect(screen.getByLabelText('Household name')).toHaveValue('Mine')
})

/** A rename that another person's save beats. */
async function conflict() {
  await open()
  const input = await householdName()
  api.submitHouseholdBudget.mockResolvedValue({ kind: 'conflict', revision: 2 })
  api.readHouseholdBudget.mockResolvedValue({ kind: 'loaded', current: { revision: 2, document: named('Theirs') }, previous: null })
  fireEvent.change(input, { target: { value: 'Mine' } })
  fireEvent.blur(input)
  await screen.findByRole('button', { name: 'Open latest budget' }, { timeout: 3000 })
}
const goTo = (search: string) => act(async () => { window.history.pushState(null, '', search); window.dispatchEvent(new PopStateEvent('popstate')) })

it('opens the latest budget without saving, and keeps the draft in Settings until discarded', async () => {
  await conflict()
  fireEvent.click(screen.getByRole('button', { name: 'Open latest budget' }))
  await waitFor(() => expect(screen.getByLabelText('Household name')).toHaveValue('Theirs'))
  await goTo('/?view=settings&section=account')
  expect(await screen.findByRole('button', { name: 'Refresh budget' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'View draft 1' }))
  expect(screen.getByRole('dialog', { name: 'Your draft' })).toHaveTextContent('Name Shared home → Mine')
  fireEvent.click(screen.getByRole('button', { name: 'Close draft' }))
  fireEvent.click(screen.getByRole('button', { name: 'Discard draft 1' }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Discard draft' })) })
  await waitFor(() => expect(screen.queryByRole('button', { name: 'View draft 1' })).not.toBeInTheDocument())
  expect(api.submitHouseholdBudget).toHaveBeenCalledTimes(1)
})

it('tells an app still on the per-account budget that it moved, and offers a reload instead of a retry', async () => {
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'personal' })
  cloud.use.mockReturnValue({ document: named('My own'), setDocument: vi.fn(), status: 'Not saved', error: 'refused', conflict: null, moved: true })
  await open()
  expect(await screen.findByText(/This budget has moved to a shared household, so your last change isn’t saved/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
})

it('keeps an open form’s input, out of reach, when the budget moves', async () => {
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'personal' })
  const document = named('My own'), setDocument = vi.fn()
  let move = () => {}
  cloud.use.mockImplementation(function useMoving() {
    const [moved, setMoved] = useState(false)
    move = () => setMoved(true)
    return { document, setDocument, status: moved ? 'Not saved' : 'Saved', error: '', conflict: null, moved }
  })
  await open()
  await goTo('/?view=plan')
  await planHeading()
  openAdd()
  const form = screen.getByRole('dialog', { name: 'Add item' })
  const name = within(form).getByLabelText('Name')
  fireEvent.change(name, { target: { value: 'Internet' } })
  act(() => move())
  const blocked = screen.getByRole('dialog', { name: 'This budget has moved' })
  expect(blocked).toHaveTextContent('This budget has moved to a shared household, so your last change isn’t saved.')
  expect(within(blocked).getByRole('button', { name: 'Reload' })).toHaveFocus()
  fireEvent.keyDown(blocked, { key: 'Escape' })
  expect(blocked).toBeInTheDocument()
  expect(name).toHaveValue('Internet')
  expect(name.closest('[inert]')).not.toBeNull()
  expect(blocked.closest('[inert]')).toBeNull()
  expect(setDocument).not.toHaveBeenCalled()
})

it('qualifies a "Saved" toast still up when the budget moves', async () => {
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'personal' })
  const document = named('My own')
  let move = () => {}
  cloud.use.mockImplementation(function useMoving() {
    const [moved, setMoved] = useState(false)
    move = () => setMoved(true)
    return { document, setDocument: () => {}, status: moved ? 'Not saved' : 'Saved', error: '', conflict: null, moved }
  })
  await open()
  const input = await householdName()
  fireEvent.change(input, { target: { value: 'Mine' } })
  fireEvent.blur(input)
  expect(await screen.findByText('Saved', { selector: '.toast, .toast *' })).toBeInTheDocument()
  act(() => move())
  expect(screen.getByText('Saved · not in the shared budget')).toBeInTheDocument()
})

it('says a budget that moved before it loaded needs a reload', async () => {
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'personal' })
  cloud.use.mockReturnValue({ document: null, setDocument: vi.fn(), status: 'Not saved', error: 'refused', conflict: null, moved: true })
  await open()
  expect(await screen.findByRole('heading', { name: 'This budget has moved' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
})

it('does not say a change is saved while the shared budget does not have it', async () => {
  await open()
  const input = await householdName()
  api.submitHouseholdBudget.mockResolvedValue({ kind: 'uncertain', reason: 'transport-error' })
  fireEvent.change(input, { target: { value: 'Mine' } })
  fireEvent.blur(input)
  await screen.findByRole('button', { name: 'Try again' }, { timeout: 3000 })
  fireEvent.change(input, { target: { value: 'Mine again' } })
  fireEvent.blur(input)
  expect(await screen.findByText('Saved · not yet in the shared budget')).toBeInTheDocument()
})

it('does not say an item added during a conflict is in the shared budget', async () => {
  await conflict()
  await goTo('/?view=plan')
  await planHeading()
  openAdd()
  const form = within(screen.getByRole('dialog', { name: 'Add item' }))
  fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Internet' } })
  fireEvent.change(form.getByLabelText('Price'), { target: { value: '30' } })
  fireEvent.click(form.getByRole('button', { name: 'Add item' }))
  expect(await screen.findByText('Internet added · only in your draft, not the shared budget')).toBeInTheDocument()
})

it('shows a failed save above Do my transfers, which has no navigation to say so', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync('docs/fixtures/plan-transfers-baseline.json', 'utf8')))!
  const at = new Date().toISOString()
  seeded.payConfirmations = { '2099-01': { ada: { at, by: 'ada' } } }
  api.getHouseholdBudgetRoute.mockImplementation(async (userId: string) => ({ ...sharedRoute(userId), scope: { ...sharedRoute(userId).scope, adultId: 'ada' } }))
  api.readHouseholdBudget.mockResolvedValue({ kind: 'loaded', current: { revision: 1, document: seeded }, previous: null })
  api.submitHouseholdBudget.mockResolvedValue({ kind: 'uncertain', reason: 'transport-error' })
  window.history.replaceState(null, '', '/?view=flow&month=2099-01&flow=transfers')
  await open()
  const sent = await screen.findByRole('button', { name: 'Sent it' }, { timeout: 5000 })
  // A press this soon after the page opens is taken for a double tap.
  await act(() => new Promise(done => setTimeout(done, 550)))
  fireEvent.click(sent)
  const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 3000 })
  expect(retry.compareDocumentPosition(screen.getByRole('button', { name: 'Close' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
})

it('shows the joint move Ben has made when Ada comes back to the list', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync('docs/fixtures/plan-transfers-baseline.json', 'utf8')))!
  const at = new Date().toISOString()
  seeded.payConfirmations = { '2099-01': { ada: { at, by: 'ada' }, ben: { at, by: 'ben' } } }
  api.getHouseholdBudgetRoute.mockImplementation(async (userId: string) => ({ ...sharedRoute(userId), scope: { ...sharedRoute(userId).scope, adultId: 'ada' } }))
  api.readHouseholdBudget.mockResolvedValue({ kind: 'loaded', current: { revision: 1, document: seeded }, previous: null })
  window.history.replaceState(null, '', '/?view=flow&month=2099-01&flow=transfers&person=household')
  await open()
  await screen.findByRole('heading', { name: 'Joint pot moves' }, { timeout: 5000 })
  const row = (pot: string) => within([...document.querySelectorAll<HTMLElement>('.funnel-list .step')].find(step => step.textContent.includes(` to ${pot}`))!)
  const amountPence = Math.round(Number(row('Bills').getByRole('button', { name: /^Copy/ }).textContent.replace(/[^\d.]/g, '')) * 100)
  const next = row('Groceries').getByRole('button', { name: 'Sent it' })
  next.focus()

  const pot = seeded.budget.pots.find(({ name }) => name === 'Bills')!
  const ticked = { ...seeded, ticks: { ...seeded.ticks, '2099-01': { [`household:move:${pot.id}`]: { amountPence, at, by: 'ben' } } } }
  api.readHouseholdBudget.mockResolvedValue({ kind: 'loaded', current: { revision: 2, document: ticked }, previous: null })
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(row('Bills').getByText('Made by Ben')).toBeInTheDocument()
  expect(row('Bills').queryByRole('button', { name: /^Copy/ })).not.toBeInTheDocument()
  expect(row('Bills').queryByRole('button', { name: 'Sent it' })).not.toBeInTheDocument()
  expect(next).toHaveFocus()
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
})

it('hides a purchase Ada has marked as a surprise from Ben, on screen and in the page behind it', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync('docs/fixtures/plan-transfers-baseline.json', 'utf8')))!
  api.getHouseholdBudgetRoute.mockImplementation(async (userId: string) => ({ ...sharedRoute(userId), scope: { ...sharedRoute(userId).scope, adultId: 'ben' }, activeAdultIds: ['ada', 'ben'], protectedAdultIds: ['ada', 'ben'] }))
  api.readHouseholdBudget.mockResolvedValue({ kind: 'loaded', current: { revision: 1, document: seeded }, previous: null })
  surprises.readSurprises.mockResolvedValue({ kind: 'loaded', marks: [{ transactionId: 'AT268000000000000000027', purchaserId: 'ada' }] })
  window.history.replaceState(null, '', '/?view=flow&flow=sort')
  await open()
  expect(await screen.findByText(/CORNER CAFE/, undefined, { timeout: 5000 })).toBeInTheDocument()
  expect(document.body.textContent).not.toContain('TRAIN TICKETS')
  expect(surprises.readSurprises).toHaveBeenCalledWith(expect.objectContaining({ householdId: 'household-1', adultId: 'ben' }))
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
})

it('hides every purchase of Ada\'s from Ben while the surprise marks can\'t be read', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync('docs/fixtures/plan-transfers-baseline.json', 'utf8')))!
  api.getHouseholdBudgetRoute.mockImplementation(async (userId: string) => ({ ...sharedRoute(userId), scope: { ...sharedRoute(userId).scope, adultId: 'ben' }, activeAdultIds: ['ada', 'ben'], protectedAdultIds: ['ada', 'ben'] }))
  api.readHouseholdBudget.mockResolvedValue({ kind: 'loaded', current: { revision: 1, document: seeded }, previous: null })
  surprises.readSurprises.mockResolvedValue({ kind: 'failed' })
  window.history.replaceState(null, '', '/?view=flow&flow=sort')
  await open()
  expect(await screen.findByText(/CORNER CAFE/, undefined, { timeout: 5000 })).toBeInTheDocument()
  expect(document.body.textContent).not.toContain('TRAIN TICKETS')
})

const noBank = { kind: 'loaded', connections: [], accounts: [], pots: [], readings: [], moves: [] }
const keptKeys = () => Object.keys(localStorage).filter(key => key.startsWith('north.account-rows.'))

it('never asks for bank rows in a build that offers no bank', async () => {
  await open()
  expect(await householdName()).toHaveValue('Shared home')
  expect(accounts.readAccountRows).not.toHaveBeenCalled()
})

it('shows no budget while the bank’s rows have never been read here, and opens it once they are', async () => {
  vi.stubEnv('VITE_ACCOUNT_PROVIDERS', 'monzo')
  await open()
  expect(await screen.findByRole('heading', { name: 'Can’t load Monzo' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Household name')).not.toBeInTheDocument()
  accounts.readAccountRows.mockResolvedValue(noBank)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await householdName()).toHaveValue('Shared home')
})

/** The drawings' household on 17 December, with Ada's bank connected, signed in as Ada. */
async function openLinked(address: string) {
  // A computer: without this jsdom is a phone, which never offers the upload.
  vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.useFakeTimers({ toFake: ['Date'], now: onTheDay('09:14') })
  vi.stubEnv('VITE_ACCOUNT_PROVIDERS', 'made-up')
  api.getHouseholdBudgetRoute.mockImplementation(async (userId: string) => ({ ...sharedRoute(userId), scope: { ...sharedRoute(userId).scope, adultId: 'ada' }, activeAdultIds: ['ada'], protectedAdultIds: ['ada'] }))
  api.readHouseholdBudget.mockResolvedValue({ kind: 'loaded', current: { revision: 1, document: household() }, previous: null })
  api.submitHouseholdBudget.mockResolvedValue({ kind: 'transport-error' })
  accounts.readAccountRows.mockResolvedValue({ kind: 'loaded', ...accountRows() })
  window.history.replaceState(null, '', address)
  await open()
}

it('opens Update over the whole page from Home, and goes back there', async () => {
  try {
    await openLinked('/?view=home')
    fireEvent.click(await screen.findByRole('button', { name: /^Update 2 accounts/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Amex' })).toHaveFocus()
    expect(window.location.search).toBe('?view=flow&flow=update')
    expect(screen.queryByRole('navigation')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(await screen.findByRole('button', { name: /^Update 2 accounts/ })).toBeInTheDocument()
    expect(window.location.search).toBe('?view=home')
  } finally { vi.useRealTimers(); vi.unstubAllGlobals() }
})

it('takes one account’s step from Home’s list of accounts, goes back with what was done, and can undo it', async () => {
  try {
    await openLinked('/?view=home')
    await screen.findByRole('button', { name: /^Update 2 accounts/ })
    fireEvent.click(document.querySelector('.page-basis-link')!)
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Accounts' })).getByRole('button', { name: /^Amex/ }))
    const nothingNew = await screen.findByRole('button', { name: /nothing new/ })
    // A press this soon after the page changed could be the tail of a double tap, so the clock it's timed by moves on.
    const now = performance.now.bind(performance)
    vi.spyOn(performance, 'now').mockImplementation(() => now() + 1000)
    await waitFor(() => { fireEvent.click(nothingNew); expect(nothingNew).not.toBeInTheDocument() })
    expect(await screen.findByText('Nothing new. Amex is up to date.')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /^Update Chase Ada/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('button', { name: /^Update 2 accounts/ })).toBeInTheDocument()
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() }
})

it('opens Update from its address, and Home when there’s nothing connected to update', async () => {
  try {
    await openLinked('/?view=flow&flow=update')
    expect(await screen.findByRole('heading', { level: 1, name: 'Amex' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(window.location.search).toBe('?view=home'))
    cleanup()
    accounts.readAccountRows.mockResolvedValue(noBank)
    window.history.replaceState(null, '', '/?view=flow&flow=update')
    await open()
    await waitFor(() => expect(window.location.search).toBe('?view=home'))
  } finally { vi.useRealTimers(); vi.unstubAllGlobals() }
})

it('opens setting up a bank over the whole page from Home, and goes back there', async () => {
  try {
    await openLinked('/?view=home')
    accounts.readAccountRows.mockResolvedValue({ kind: 'loaded', ...accountRows({ state: 'needs-approval' }) })
    cleanup()
    window.history.replaceState(null, '', '/?view=home')
    await open()
    fireEvent.click(await screen.findByRole('button', { name: /^Approve Made-up bank again.*until you do/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Approve Made-up bank again' })).toHaveFocus()
    expect(window.location.search).toBe('?view=flow&flow=setup')
    expect(document.title).toBe('Connect a bank · North')
    expect(screen.queryByRole('navigation')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(window.location.search).toBe('?view=home'))
  } finally { vi.useRealTimers(); vi.unstubAllGlobals() }
})

it('has nothing at setup’s address, on Home or in Settings in a build that offers no bank', async () => {
  window.history.replaceState(null, '', '/?view=flow&flow=setup')
  await open()
  await waitFor(() => expect(window.location.search).toBe('?view=settings&section=accounts'))
  expect(await screen.findByRole('list', { name: 'Accounts and pots' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Connections' })).toBeNull()
  cleanup()
  window.history.replaceState(null, '', '/?view=home')
  await open()
  expect(await screen.findByRole('heading', { level: 1, name: /^Home/ })).toBeInTheDocument()
  expect(screen.queryByText(/setting up|Approve .* again/)).toBeNull()
  expect(accounts.readAccountRows).not.toHaveBeenCalled()
})

it('clears the bank’s rows from the device at sign-out, and when the household is no longer theirs', async () => {
  vi.stubEnv('VITE_ACCOUNT_PROVIDERS', 'monzo')
  accounts.readAccountRows.mockResolvedValue(noBank)
  await open()
  await householdName()
  expect(keptKeys()).toHaveLength(1)
  await signOut()
  expect(keptKeys()).toHaveLength(0)

  // Another adult's copy, and one from a session that ended while North was closed.
  localStorage.setItem(`north.account-rows.v1.${JSON.stringify(['user-2', 'household-1', 'membership-2', 'ada'])}`, '{}')
  localStorage.setItem(`north.account-rows.v1.${JSON.stringify(['user-1', 'household-0', 'membership-0', 'alex'])}`, '{}')
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'transport-error' })
  await signIn('user-1')
  await screen.findByRole('button', { name: 'Try again' })
  expect(keptKeys()).toHaveLength(1)
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'unavailable' })
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByRole('heading', { name: 'This household is unavailable' })
  expect(keptKeys()).toHaveLength(0)
})

it('leaves the way back to the tab an email link opens, when this one hears of the sign-in first', async () => {
  const at = (last_sign_in_at: string, event: string) => act(async () => auth.emit(event, { user: { ...session('user-1')!.user, last_sign_in_at } }))
  render(<StrictMode><App/></StrictMode>)
  await at('first', 'INITIAL_SESSION')
  await householdName()
  rememberTurningOn('user-1', 'first')
  await at('second', 'SIGNED_IN')
  expect(localStorage.getItem('north.returnRoute')).toContain('section=moving-money')
  // The link's own tab opens at North's plain address.
  cleanup()
  window.history.replaceState(null, '', '/')
  render(<StrictMode><App/></StrictMode>)
  await at('second', 'INITIAL_SESSION')
  expect(window.location.search).toBe('?view=settings&section=moving-money')
})
