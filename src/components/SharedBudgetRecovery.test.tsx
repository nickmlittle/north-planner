// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { HouseholdBudgetDraft } from '../state/householdBudgetDraft'
import { changed, startingBudget } from './sharedDraft.testkit'
import { SharedRecoveryContext, sharedStatusLabel, type SharedRecovery } from '../state/sharedRecovery'
import { SharedBudgetNotice, SharedDrafts } from './SharedBudgetRecovery'
import { saveStatusLabel } from './saveStatus'
import { itemsIn, setMonth } from '../test/months'

const scope = { userId: 'u', householdId: 'h', membershipId: 'm', adultId: 'alex' }
const draft = (id: string, document = changed(next => { next.household.name = 'New name' })): HouseholdBudgetDraft =>
  ({ id, versionId: `${id}-v`, scope, base: { revision: 1, document: startingBudget() }, document, attempt: null })
const recovery = (state: Partial<SharedRecovery> = {}): SharedRecovery => ({
  save: 'saved', localOnly: false, problem: null, drafts: [], heldDraftId: null, draftsUnreadable: false,
  refresh: vi.fn(async () => {}), retry: vi.fn(async () => {}), openLatest: vi.fn(async () => 'opened' as const), discardDraft: vi.fn(async () => true), ...state,
})
const show = (value: SharedRecovery) => render(<SharedRecoveryContext.Provider value={value}><SharedBudgetNotice/><SharedDrafts/></SharedRecoveryContext.Provider>)
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })) })
afterEach(cleanup)

it('shows nothing outside a shared household', () => {
  const { container } = render(<><SharedBudgetNotice/><SharedDrafts/></>)
  expect(container).toBeEmptyDOMElement()
})

it('words each save state, and never calls unsent work saved', () => {
  const words = (save: SharedRecovery['save'], localOnly = false, problem: SharedRecovery['problem'] = null) => saveStatusLabel(sharedStatusLabel({ save, localOnly, problem }))
  expect(words('saved')).toBe('Saved')
  expect(words('saving')).toBe('Saving…')
  expect(words('unsaved')).toBe('Unsaved changes')
  expect(words('unsaved', false, 'transport-error')).toBe('Changes saved on this device')
  for (const save of ['uncertain', 'conflict', 'rejected'] as const) expect(words(save)).toBe('Changes saved on this device')
  expect(words('uncertain', true)).toBe('Changes are only in this tab')
  expect(words('saved', true)).toBe('Changes are only in this tab')
})

it('offers a retry for a connection problem', async () => {
  const value = recovery({ save: 'uncertain', problem: 'transport-error' })
  show(value)
  expect(screen.getByRole('alert')).toHaveTextContent('Your changes are saved on this device, not yet in the shared budget.')
  await click('Try again')
  expect(value.retry).toHaveBeenCalled()
})

it.each(['rejected', 'uncertain'] as const)('offers the latest budget when a save is %s', async save => {
  const value = recovery({ save })
  show(value)
  const alert = within(screen.getByRole('alert'))
  expect(!!alert.queryByRole('button', { name: 'Try again' })).toBe(save === 'uncertain')
  await click('Open latest budget')
  expect(value.openLatest).toHaveBeenCalledOnce()
  expect(value.retry).not.toHaveBeenCalled()
  expect(value.discardDraft).not.toHaveBeenCalled()
})

it('says why the latest budget did not open over a rejected save', async () => {
  show(recovery({ save: 'rejected', openLatest: vi.fn(async () => 'failed' as const) }))
  await click('Open latest budget')
  expect(screen.getByRole('alert')).toHaveTextContent('North couldn’t load the latest budget.')
})

it('says when work is only in this tab', () => {
  show(recovery({ save: 'unsaved', localOnly: true }))
  expect(screen.getByRole('alert')).toHaveTextContent('Changes are only in this tab. Keep it open.')
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
})

it('gives a conflict a way out and a read-only preview of the draft', async () => {
  const value = recovery({ save: 'conflict', heldDraftId: 'held', drafts: [draft('held')] })
  show(value)
  expect(screen.getByRole('alert')).toHaveTextContent('The shared budget changed, so your changes aren’t in it. Your draft is saved on this device.')
  await click('View my draft')
  const dialog = screen.getByRole('dialog', { name: 'Your draft' })
  expect(dialog).toHaveTextContent('Read only')
  expect(dialog).toHaveTextContent('Name Alex household → New name')
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
  await click('Close draft')
  await click('Open latest budget')
  expect(value.openLatest).toHaveBeenCalledOnce()
  expect(value.discardDraft).not.toHaveBeenCalled()
})

it('says the conflicting draft is only in this tab when it could not be stored', () => {
  show(recovery({ save: 'conflict', localOnly: true, heldDraftId: 'held', drafts: [draft('held')] }))
  expect(screen.getByRole('alert')).toHaveTextContent('Your draft is only in this tab. Keep it open.')
})

it.each([
  ['not-stored', 'North couldn’t store your draft on this device, so it’s still open here.'],
  ['failed', 'North couldn’t load the latest budget. Check your connection, then try again.'],
] as const)('says why the latest budget did not open (%s)', async (outcome, message) => {
  show(recovery({ save: 'conflict', openLatest: vi.fn(async () => outcome) }))
  await click('Open latest budget')
  expect(screen.getByText(message, { exact: false })).toBeInTheDocument()
})

it('refreshes on request', async () => {
  const value = recovery()
  show(value)
  await click('Refresh budget')
  expect(value.refresh).toHaveBeenCalled()
})

it('lists drafts and discards one only after it is confirmed', async () => {
  const value = recovery({ drafts: [draft('one'), draft('two', changed(next => { setMonth(next.budget, '2026-02', itemsIn(next.budget, '2026-02').slice(0, -1)) }))] })
  show(value)
  const rows = screen.getAllByRole('listitem')
  expect(rows).toHaveLength(2)
  expect(rows[1]).toHaveTextContent('Plan · February 2026')
  await act(async () => { fireEvent.click(within(rows[1]!).getByRole('button', { name: /^Discard/ })) })
  expect(value.discardDraft).not.toHaveBeenCalled()
  await click('Keep draft')
  expect(value.discardDraft).not.toHaveBeenCalled()
  await act(async () => { fireEvent.click(within(rows[1]!).getByRole('button', { name: /^Discard/ })) })
  await click('Discard draft')
  expect(value.discardDraft).toHaveBeenCalledWith('two', 'two-v')
})

it('says when a draft could not be discarded or read', async () => {
  show(recovery({ drafts: [draft('one')], draftsUnreadable: true, discardDraft: vi.fn(async () => false) }))
  expect(screen.getByText('North couldn’t read some drafts on this device.')).toBeInTheDocument()
  await click('Discard draft 1')
  await click('Discard draft')
  expect(screen.getByText('North couldn’t discard that draft. Try again.')).toBeInTheDocument()
})
