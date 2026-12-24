// @vitest-environment jsdom
import { StrictMode, useEffect, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../../domain/budgetDocument'
import type { AccountRows } from '../../state/accountsApi'
import { keepBankReturn } from '../../state/bankReturn'
import { BankContext } from '../../state/bank'
import { SharedEditingContext } from '../../state/sharedEditing'
import { SharedRecoveryContext, type SharedRecovery } from '../../state/sharedRecovery'
import { bankWith } from '../../test/bankContext'
import { sharedAs } from '../shared.testkit'
import { AccountsAndPots } from './AccountsAndPots'
import { Connections } from './Connections'

const api = vi.hoisted(() => ({
  readAccountRows: vi.fn(), connect: vi.fn(), approveAgain: vi.fn(), checkConnection: vi.fn(), refresh: vi.fn(), disconnect: vi.fn(), stopEverything: vi.fn(), resumeEverything: vi.fn(),
  readSetup: vi.fn(), finishSetup: vi.fn(), finishSignIn: vi.fn(), endLinks: vi.fn(), isHouseholdAdmin: vi.fn(),
}))
vi.mock('../../state/accountsApi', () => api)

const NOW = new Date(2027, 2, 10, 9, 30)
const at = (hour: number, minute: number, day = 10) => new Date(2027, 2, day, hour, minute).toISOString()
const scopeOf = (adultId: string) => ({ userId: `user-${adultId}`, householdId: 'household-1', membershipId: `membership-${adultId}`, adultId })
const nothing: AccountRows = { connections: [], accounts: [], pots: [], readings: [], moves: [] }
const active: AccountRows = {
  connections: [{ id: 'connection-1', membershipId: 'membership-ada', adultId: 'ada', provider: 'monzo', state: 'active', signedIn: true, approvalEndsOn: '2027-06-08', lastGoodUpdateAt: at(9, 12) }],
  accounts: [{ id: 'account-1', provider: 'monzo', connectionId: 'connection-1', kind: 'current', currency: 'GBP', joint: true, closed: false }],
  pots: [
    { id: 'pot-1', accountId: 'account-1', provider: 'monzo', name: 'Food', closed: false, spentFromDirectly: false, unexplainedPence: 0 },
    { id: 'pot-2', accountId: 'account-1', provider: 'monzo', name: 'Old trip', closed: true, spentFromDirectly: false, unexplainedPence: 0, northPotId: 'trip' },
  ],
  readings: [
    { kind: 'account', sourceId: 'account-1', pence: 120_050, currency: 'GBP', trueAt: at(9, 12), confirmedAt: at(9, 12) },
    { kind: 'pot', sourceId: 'pot-1', pence: 4_200, currency: 'GBP', trueAt: at(9, 12), confirmedAt: at(9, 12) },
  ],
  moves: [],
}
const setup = { kind: 'loaded', setup: { id: 'setup-1', run: 1, draft: {}, lookedBackAt: at(9, 12) }, accounts: active.accounts, pots: active.pots, readings: active.readings, moves: [] }
const withConnection = (change: Partial<AccountRows['connections'][number]>): AccountRows => ({ ...active, connections: [{ ...active.connections[0]!, ...change }] })

function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.accounts = [{ id: 'joint', name: 'Joint', ownerPersonIds: ['ada', 'ben'] }, { id: 'plain', name: 'No main pot', ownerPersonIds: ['ada'] }]
  document.budget.pots = [{ id: 'main', name: 'Main', accountId: 'joint', main: true }, { id: 'meals', name: 'Meals', accountId: 'joint' }, { id: 'trip', name: 'Trip', accountId: 'joint' }]
  return document
}

const go = vi.fn(), notify = vi.fn()
async function open(rows: AccountRows | { kind: 'failed' }, who = 'ada', providers = 'monzo') {
  api.readAccountRows.mockResolvedValue('kind' in rows ? rows : { kind: 'loaded', ...rows })
  render(<Connections document={household()} scope={scopeOf(who)} offered={providers} notify={notify} go={go}/>)
  await act(async () => {})
}
const press = async (name: string | RegExp, within_: ReturnType<typeof within> = screen as never) => { await act(async () => { fireEvent.click(within_.getByRole('button', { name })) }) }

beforeEach(() => {
  vi.resetAllMocks(); vi.useFakeTimers({ now: NOW })
  api.readSetup.mockResolvedValue(setup); api.checkConnection.mockResolvedValue({ kind: 'loaded', state: 'awaiting-approval' })
  for (const name of ['finishSetup', 'endLinks', 'stopEverything', 'resumeEverything'] as const) api[name].mockResolvedValue({ kind: 'done' })
  window.history.replaceState(null, '', '/?view=settings&section=accounts')
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllEnvs() })

it('says what North reads, who sees it and what the access allows before going anywhere', async () => {
  await open(nothing)
  expect(screen.getByText(/so you don’t have to type them/)).toBeVisible()
  await press('Connect Monzo')
  const sheet = screen.getByRole('dialog')
  expect(sheet).toHaveTextContent('Your accounts and pots, their balances, and the last 89 days of transactions.')
  expect(sheet).toHaveTextContent('Only you see your own account and pots, until you link one to North.')
  expect(sheet).toHaveTextContent('move money between your own account and its pots, add items to your Monzo feed and manage the messages Monzo sends to apps. North never does any of these.')
  expect(api.connect).not.toHaveBeenCalled()
  api.connect.mockResolvedValue({ kind: 'go', address: 'https://bank.example/approve' })
  await press('Continue to Monzo')
  expect(api.connect).toHaveBeenCalledWith(scopeOf('ada'), 'monzo')
  expect(go).toHaveBeenCalledWith('https://bank.example/approve')
})

it('stays put and says so when connecting fails', async () => {
  await open(nothing)
  await press('Connect Monzo')
  api.connect.mockResolvedValue({ kind: 'failed' })
  await press('Continue to Monzo')
  expect(go).not.toHaveBeenCalled()
  expect(within(screen.getByRole('dialog')).getByRole('alert')).toBeVisible()
})

it('waits for approval by looking again, then shows what was found', async () => {
  await open(withConnection({ state: 'awaiting-approval', lastGoodUpdateAt: undefined }))
  expect(screen.getByText('Approve in your Monzo app. North carries on by itself once you have.')).toBeVisible()
  expect(api.checkConnection).toHaveBeenCalledTimes(1)
  api.readAccountRows.mockResolvedValue({ kind: 'loaded', ...withConnection({ state: 'catching-up', lastGoodUpdateAt: undefined }) })
  await act(() => vi.advanceTimersByTimeAsync(5_000))
  expect(screen.getByText('Approved. Reading the last 89 days.')).toBeVisible()
  api.readAccountRows.mockResolvedValue({ kind: 'loaded', ...active })
  await act(() => vi.advanceTimersByTimeAsync(5_000))
  expect(screen.getByText(/Last checked 09:12/)).toBeVisible()
  const reads = api.readAccountRows.mock.calls.length
  await act(() => vi.advanceTimersByTimeAsync(60_000))
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads)
})

it('stops waiting after ten minutes and offers to look or start again', async () => {
  await open(withConnection({ state: 'awaiting-approval', lastGoodUpdateAt: undefined }))
  await act(() => vi.advanceTimersByTimeAsync(10 * 60_000 + 5_000))
  expect(screen.getByText('Not approved yet.')).toBeVisible()
  await press('Check again')
  expect(api.checkConnection).toHaveBeenCalledTimes(2)
  expect(screen.getByText(/Approve in your Monzo app/)).toBeVisible()
})

it('offers only to start again when the sign-in was never finished', async () => {
  await open(withConnection({ state: 'awaiting-approval', signedIn: false, lastGoodUpdateAt: undefined }))
  expect(screen.getByText('Not approved yet.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
  expect(api.checkConnection).not.toHaveBeenCalled()
  api.connect.mockResolvedValue({ kind: 'go', address: 'https://bank.example/approve' })
  await press('Start again')
  expect(go).toHaveBeenCalledWith('https://bank.example/approve')
})

it('shows each account and pot with its balance, and a closed pot as closed with its link kept', async () => {
  await open(active)
  expect(screen.getByText('Ada’s Monzo · Last checked 09:12 · Approve again by 8 June')).toBeVisible()
  const rows = within(screen.getByRole('list', { name: 'Ada’s Monzo' })).getAllByRole('listitem').map(row => row.textContent)
  expect(rows).toEqual(['Joint account£1,200.50', 'Food£42.00', 'Old tripClosed at Monzo · Linked to Trip'])
})

it('gives the day when the last check wasn’t today', async () => {
  await open(withConnection({ lastGoodUpdateAt: at(18, 5, 8) }))
  expect(screen.getByText(/Last checked 08\/03 18:05/)).toBeVisible()
})

it.each([
  ['good', undefined], ['failed', 'Can’t reach Monzo. Last checked 09:12.'], ['limited', 'Monzo asked North to slow down. Try again in 5 minutes.'],
])('checks now, and says what came of it: %s', async (outcome, words) => {
  await open(active)
  api.refresh.mockResolvedValue({ kind: 'done', outcomes: [{ connectionId: 'connection-1', outcome }] })
  await press('Check now')
  expect(api.readAccountRows).toHaveBeenCalledTimes(2)
  if (words) expect(screen.getByText(words)).toBeVisible()
  else expect(screen.queryByText(/Can’t reach/)).toBeNull()
})

it('asks for approval again without losing links', async () => {
  await open(withConnection({ state: 'needs-approval' }))
  expect(screen.getByText('Monzo needs your approval again. Your links are kept.')).toBeVisible()
  api.approveAgain.mockResolvedValue({ kind: 'go', address: 'https://bank.example/again' })
  await press('Approve again')
  expect(api.approveAgain).toHaveBeenCalledWith(scopeOf('ada'), 'connection-1')
  expect(go).toHaveBeenCalledWith('https://bank.example/again')
})

it('says which transactions are missing', async () => {
  await open({ ...active, accounts: [{ ...active.accounts[0]!, missingFrom: at(12, 0, 3), missingTo: new Date(2027, 3, 2, 12).toISOString() }] })
  expect(screen.getByText('Transactions from 3 March to 2 April are missing. North asks for them when you next approve.')).toBeVisible()
})

const backFromBank = () => { window.history.replaceState(null, '', '/?view=settings&section=accounts#bank-return=ticket-1'); keepBankReturn() }

it('finishes a sign-in as the person signed in here, then shows how far it has got', async () => {
  const order: string[] = []
  api.finishSignIn.mockImplementation(async () => { order.push('finish'); return { kind: 'done' } })
  api.readAccountRows.mockImplementation(async () => { order.push('read'); return { kind: 'loaded', ...withConnection({ state: 'awaiting-approval', lastGoodUpdateAt: undefined }) } })
  backFromBank()
  render(<StrictMode><Connections document={household()} scope={scopeOf('ada')} offered="monzo" notify={notify} go={go}/></StrictMode>)
  await act(async () => {})
  expect(api.finishSignIn.mock.calls).toEqual([[scopeOf('ada'), 'ticket-1']])
  expect(order).toEqual(['finish', 'read'])
  expect(screen.getByText('Approve in your Monzo app. North carries on by itself once you have.')).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('says when someone else signed in at the bank', async () => {
  api.finishSignIn.mockResolvedValue({ kind: 'refused', reason: 'other-sign-in' })
  backFromBank()
  await open(withConnection({ state: 'needs-approval' }))
  expect(screen.getByText('That was a different Monzo sign-in, so nothing was saved.')).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('says a sign-in didn’t go through when it was late, or somebody else’s, and lets its owner start again', async () => {
  api.finishSignIn.mockResolvedValue({ kind: 'failed' })
  backFromBank()
  await open(withConnection({ state: 'awaiting-approval', signedIn: false, lastGoodUpdateAt: undefined }))
  expect(screen.getByRole('alert')).toHaveTextContent('That didn’t go through. Try again.')
  expect(screen.getByRole('button', { name: 'Start again' })).toBeEnabled()
  cleanup()
  backFromBank()
  await open(withConnection({ state: 'awaiting-approval', signedIn: false, lastGoodUpdateAt: undefined }), 'ben')
  expect(api.finishSignIn).toHaveBeenLastCalledWith(scopeOf('ben'), 'ticket-1')
  expect(screen.getByRole('alert')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Start again' })).toBeNull()
})

it('looks again on coming back to North, as after signing in at the bank in another browser', async () => {
  await open(withConnection({ state: 'awaiting-approval', signedIn: false, lastGoodUpdateAt: undefined }))
  expect(screen.getByText('Not approved yet.')).toBeVisible()
  api.readAccountRows.mockResolvedValue({ kind: 'loaded', ...active })
  await act(async () => { window.document.dispatchEvent(new Event('visibilitychange')) })
  expect(screen.getByText(/Last checked 09:12/)).toBeVisible()
  expect(api.finishSignIn).not.toHaveBeenCalled()
})

it('links nothing until Finish is pressed, and offers only pots that can be linked', async () => {
  await open(active)
  const joint = screen.getByRole('combobox', { name: 'Joint account' }), food = screen.getByRole('combobox', { name: 'Food' })
  expect(joint).toHaveValue('')
  expect(within(joint).getAllByRole('option').map(row => row.textContent)).toEqual(['Not linked', 'Joint'])
  // Trip is linked already and Main is the account's own balance.
  expect(within(food).getAllByRole('option').map(row => row.textContent)).toEqual(['Not linked', 'Meals'])
  // Two pots can share a name, so each sits under its account.
  expect(within(food).getByRole('group', { name: 'Joint' })).toContainElement(within(food).getByRole('option', { name: 'Meals' }))
  expect(screen.getByRole('button', { name: 'Finish' })).toBeDisabled()
  fireEvent.change(food, { target: { value: 'meals' } })
  expect(api.finishSetup).not.toHaveBeenCalled()
  await press('Finish')
  expect(api.finishSetup).toHaveBeenCalledWith(scopeOf('ada'), 'setup-1', { lookedBackAt: at(9, 12), links: [{ kind: 'pot', sourceId: 'pot-1', northId: 'meals' }], acceptedMoves: [], movedBefore: [], heldAtStart: [], uncountedTicks: [] })
})

it('keeps the choices when the server has moved on, and reads it again', async () => {
  await open(active)
  fireEvent.change(screen.getByRole('combobox', { name: 'Food' }), { target: { value: 'meals' } })
  api.finishSetup.mockResolvedValue({ kind: 'refused' })
  await press('Finish')
  expect(screen.getByRole('combobox', { name: 'Food' })).toHaveValue('meals')
  expect(screen.getByRole('alert')).toBeVisible()
  expect(api.readSetup).toHaveBeenCalledTimes(2)
})

it('keeps the choices through a check, and works from the newest look', async () => {
  await open(active)
  fireEvent.change(screen.getByRole('combobox', { name: 'Food' }), { target: { value: 'meals' } })
  api.refresh.mockResolvedValue({ kind: 'done', outcomes: [] })
  api.readAccountRows.mockResolvedValue({ kind: 'loaded', ...withConnection({ lastGoodUpdateAt: at(9, 30) }) })
  api.readSetup.mockResolvedValue({ ...setup, setup: { ...setup.setup, lookedBackAt: at(9, 30) } })
  await press('Check now')
  expect(screen.getByRole('combobox', { name: 'Food' })).toHaveValue('meals')
  await press('Finish')
  expect(api.finishSetup.mock.calls[0]![2]).toMatchObject({ lookedBackAt: at(9, 30) })
})

it('ends the links before the access, and keeps what was read unless told otherwise', async () => {
  await open(active)
  const order: string[] = []
  api.endLinks.mockImplementation(async () => { order.push('links'); return { kind: 'done' } })
  api.disconnect.mockImplementation(async () => { order.push('access'); return { kind: 'done', accessEnded: true, dataDeleted: false } })
  await press('Disconnect')
  const dialog = within(screen.getByRole('dialog', { name: 'Disconnect Monzo?' }))
  expect(dialog.getByRole('radio', { name: 'Keep what North has read' })).toBeChecked()
  await press('Disconnect', dialog)
  expect(order).toEqual(['links', 'access'])
  expect(api.endLinks).toHaveBeenCalledWith(scopeOf('ada'), [{ kind: 'pot', sourceId: 'pot-2' }])
  expect(api.disconnect).toHaveBeenCalledWith(scopeOf('ada'), 'connection-1', false)
})

it('leaves the connection alone when its links can’t be ended', async () => {
  await open(active)
  api.endLinks.mockResolvedValue({ kind: 'failed' })
  await press('Disconnect')
  await press('Disconnect', within(screen.getByRole('dialog')))
  expect(api.disconnect).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toBeVisible()
})

it('deletes when told to, and says when Monzo didn’t confirm', async () => {
  await open(active)
  api.disconnect.mockResolvedValue({ kind: 'done', accessEnded: false, dataDeleted: true })
  await press('Disconnect')
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.click(dialog.getByRole('radio', { name: 'Delete it' }))
  api.readAccountRows.mockResolvedValue({ kind: 'loaded', ...nothing })
  await press('Disconnect', dialog)
  expect(api.disconnect).toHaveBeenCalledWith(scopeOf('ada'), 'connection-1', true)
  expect(screen.getByText('Disconnected here, but Monzo didn’t confirm. You can also remove North in the Monzo app.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Connect Monzo' })).toBeVisible()
})

it('lets the other adult see what is shared, check it and stop it, and nothing else', async () => {
  await open(active, 'ben')
  expect(screen.getByText(/^Ada’s Monzo/)).toBeVisible()
  expect(screen.getAllByRole('button').map(row => row.textContent)).toEqual(['Check now', 'Stop everything'])
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(api.readSetup).not.toHaveBeenCalled()
})

it('names the other adult’s linked pot as North does, because its own name isn’t shared', async () => {
  await open({ ...active, accounts: [], pots: [{ id: 'pot-9', accountId: 'hidden', provider: 'monzo', ownerAdultId: 'ada', closed: false, spentFromDirectly: false, unexplainedPence: 0, northPotId: 'meals' }], readings: [] }, 'ben')
  expect(within(screen.getByRole('list', { name: 'Ada’s Monzo' })).getByText('Meals')).toBeVisible()
})

it('stops only after asking, and says who stopped it', async () => {
  await open(active, 'ben')
  await press('Stop everything')
  expect(api.stopEverything).not.toHaveBeenCalled()
  const dialog = within(screen.getByRole('dialog'))
  expect(screen.getByRole('dialog')).toHaveTextContent('Stops all bank updates for both of you. Links and balances already read are kept.')
  api.readAccountRows.mockResolvedValue({ kind: 'loaded', ...active, stopped: { at: at(9, 20), byAdultId: 'ben' } })
  await press('Stop everything', dialog)
  expect(screen.getByText('Ben stopped bank updates on 10 March.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull()
  await press('Start again')
  expect(api.resumeEverything).toHaveBeenCalledWith(scopeOf('ben'))
})

it('says when the list can’t be read, and tries again', async () => {
  await open({ kind: 'failed' })
  expect(screen.getByRole('alert')).toBeVisible()
  api.readAccountRows.mockResolvedValue({ kind: 'loaded', ...nothing })
  await press('Try again')
  expect(screen.getByRole('button', { name: 'Connect Monzo' })).toBeVisible()
})

it('is in Accounts & pots only for a shared budget, in a build that offers a provider', async () => {
  api.readAccountRows.mockResolvedValue({ kind: 'loaded', ...nothing })
  const show = async (shared: boolean, providers: string) => {
    vi.stubEnv('VITE_ACCOUNT_PROVIDERS', providers)
    const page = <AccountsAndPots document={household()} setDocument={() => {}} notify={notify}/>
    render(shared ? <SharedEditingContext.Provider value={{ ...sharedAs('ada'), scope: scopeOf('ada') }}>{page}</SharedEditingContext.Provider> : page)
    await act(async () => {})
    const shown = !!screen.queryByRole('heading', { name: 'Connections' })
    cleanup()
    return shown
  }
  expect([await show(false, 'monzo'), await show(true, ''), await show(true, 'monzo')]).toEqual([false, false, true])
  expect(api.readAccountRows).toHaveBeenCalledTimes(1)
})

// ——— With the bank over the budget: what ending a link leaves behind ———

const LINKED: AccountRows = { ...active, pots: [{ ...active.pots[0]!, northPotId: 'meals', countsFrom: at(9, 0, 1), movedBeforePence: 0, heldAtStartPence: 0 }] }
/** The shared editor's save state, as Settings sees it, and the order things were asked for in. */
async function openLinked(rows: AccountRows, { who = 'ada', active: here = ['ada', 'ben'], reload = true }: { who?: string; active?: string[]; reload?: boolean } = {}) {
  api.readAccountRows.mockResolvedValue({ kind: 'loaded', ...rows })
  const order: string[] = []
  api.endLinks.mockImplementation(async () => { order.push('links'); return { kind: 'done' } })
  api.disconnect.mockImplementation(async () => { order.push('access'); return { kind: 'done', accessEnded: true, dataDeleted: false } })
  const page = { save: (_: Partial<SharedRecovery>) => { void _ }, order, keep: vi.fn<(by: string, links: readonly unknown[]) => boolean>(() => true) }
  const bank = bankWith({ links: [], readings: [], moves: [] }, { reload: async () => { order.push('reload'); return reload }, keep: (by, links) => { order.push('keep'); const kept = page.keep(by, links); if (kept) page.save({ save: 'unsaved' }); return kept } })
  function Settings() {
    const [recovery, setRecovery] = useState({ save: 'saved', localOnly: false, problem: null, drafts: [], heldDraftId: null, draftsUnreadable: false } as unknown as SharedRecovery)
    useEffect(() => { page.save = next => setRecovery(current => ({ ...current, ...next })) }, [])
    return <SharedRecoveryContext.Provider value={recovery}><SharedEditingContext.Provider value={{ ...sharedAs(who), activeAdultIds: here, protectedAdultIds: ['ada', 'ben'] }}><BankContext.Provider value={bank}>
      <Connections document={household()} scope={scopeOf(who)} offered="monzo" notify={notify} go={go}/>
    </BankContext.Provider></SharedEditingContext.Provider></SharedRecoveryContext.Provider>
  }
  render(<Settings/>)
  await act(async () => {})
  return page
}
const disconnectNow = async () => { await press('Disconnect'); await press('Disconnect', within(screen.getByRole('dialog', { name: 'Disconnect Monzo?' }))) }

it('saves what the bank shows as the person’s own before ending the link, and reads the rows again after', async () => {
  const page = await openLinked(LINKED)
  await press('Disconnect')
  expect(screen.getByRole('dialog')).toHaveTextContent('North’s access ends now, your pots go back to balances you type and moves you tick, and nothing already done is lost.')
  await press('Disconnect', within(screen.getByRole('dialog')))
  // The newest rows first, then the save, and nothing ends until it has landed.
  expect(page.order).toEqual(['reload', 'keep'])
  expect(page.keep).toHaveBeenCalledWith('ada', [{ kind: 'pot', sourceId: 'pot-1' }])
  await act(async () => page.save({ save: 'saving' }))
  expect(page.order).toEqual(['reload', 'keep'])
  await act(async () => page.save({ save: 'saved' }))
  expect(page.order).toEqual(['reload', 'keep', 'links', 'access', 'reload'])
  expect(notify).toHaveBeenCalledWith('Monzo disconnected.')
})

it.each<[string, Partial<SharedRecovery>]>([
  ['this device’s storage is full', { save: 'unsaved', localOnly: true }], ['someone else’s change got there first', { save: 'conflict', heldDraftId: 'draft' }], ['it was refused', { save: 'rejected' }], ['it didn’t arrive', { save: 'uncertain', problem: 'transport-error' }],
])('leaves the link in place when the save doesn’t land: %s', async (_, state) => {
  const page = await openLinked(LINKED)
  await disconnectNow()
  await act(async () => page.save(state))
  expect(page.order).toEqual(['reload', 'keep'])
  expect(api.endLinks).not.toHaveBeenCalled()
  expect(api.disconnect).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toHaveTextContent('North couldn’t save your balances first, so Monzo is still connected. Try again.')
  // A save that lands later ends nothing by itself.
  await act(async () => page.save({ save: 'saved', localOnly: false, heldDraftId: null, problem: null }))
  expect(api.disconnect).not.toHaveBeenCalled()
})

it('says so when no answer comes at all, and when what the bank shows can’t be saved', async () => {
  vi.useFakeTimers()
  try {
    const page = await openLinked(LINKED)
    await disconnectNow()
    await act(async () => { await vi.advanceTimersByTimeAsync(29_000) })
    expect(screen.queryByRole('alert')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(screen.getByRole('alert')).toHaveTextContent('North couldn’t save your balances first, so Monzo is still connected. Try again.')
    page.keep.mockReturnValue(false)
    await disconnectNow()
    expect(screen.getByRole('alert')).toHaveTextContent('North couldn’t save your balances first')
    expect(api.endLinks).not.toHaveBeenCalled()
  } finally { vi.useRealTimers() }
})

it('ends nothing when the newest rows can’t be read', async () => {
  const page = await openLinked(LINKED, { reload: false })
  await disconnectNow()
  expect(page.order).toEqual(['reload'])
  expect(screen.getByRole('alert')).toBeVisible()
})

it('has nothing to save first with nothing linked', async () => {
  const page = await openLinked({ ...active, pots: [active.pots[0]!] })
  await disconnectNow()
  expect(page.order).toEqual(['access', 'reload'])
})

it('reads the bank again once a pot is linked', async () => {
  const page = await openLinked(active)
  expect(screen.queryByText(/No figure in North changes/)).toBeNull()
  expect(screen.getByText('Choose the North pot for each one. Its balance and moves then come from Monzo.')).toBeVisible()
  fireEvent.change(screen.getByRole('combobox', { name: 'Food' }), { target: { value: 'meals' } })
  await press('Finish')
  expect(page.order).toEqual(['reload'])
})

const LEFT_BEHIND: AccountRows = { ...LINKED, connections: [{ ...LINKED.connections[0]!, membershipId: 'membership-ben', adultId: 'ben', state: 'ended' }],
  accounts: [{ ...LINKED.accounts[0]!, joint: false, ownerAdultId: 'ben' }], pots: [{ ...LINKED.pots[0]!, name: undefined, ownerAdultId: 'ben' }] }
it('lets a household admin unlink the pots of someone who has left, saving what they show first', async () => {
  api.isHouseholdAdmin.mockResolvedValue(true)
  const page = await openLinked(LEFT_BEHIND, { active: ['ada'] })
  expect(within(screen.getByRole('list', { name: 'Ben’s Monzo' })).getByText('Meals')).toBeVisible()
  await press('Unlink')
  await press('Unlink', within(screen.getByRole('dialog', { name: 'Unlink Ben’s pots?' })))
  await act(async () => page.save({ save: 'saved' }))
  expect(page.order).toEqual(['reload', 'keep', 'links', 'reload'])
  expect(api.endLinks).toHaveBeenCalledWith(scopeOf('ada'), [{ kind: 'pot', sourceId: 'pot-1' }])
  expect(api.disconnect).not.toHaveBeenCalled()
})
it('offers that to nobody else, and not while they’re still here', async () => {
  api.isHouseholdAdmin.mockResolvedValue(false)
  await openLinked(LEFT_BEHIND, { active: ['ada'] })
  expect(screen.queryByRole('button', { name: 'Unlink' })).toBeNull()
  cleanup()
  api.isHouseholdAdmin.mockResolvedValue(true)
  await openLinked(LEFT_BEHIND)
  expect(screen.queryByRole('button', { name: 'Unlink' })).toBeNull()
})
