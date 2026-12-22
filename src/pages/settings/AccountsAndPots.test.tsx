// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { decodeBudgetDocument, newBudgetDocument } from '../../domain/budgetDocument'
import { emptyCardTracker } from '../../domain/cardTracker'
import { budgetTransfers } from '../../domain/budgetTransfers'
import { potKind } from '../../domain/potKinds'
import { heldMessage, SharedEditingContext } from '../../state/sharedEditing'
import { accountOptionLabels, accountOwnerGroups } from '../budgetLabels'
import { useBudgetDocument, budgetStorageKey } from '../../state/useBudgetDocument'
import { AccountsAndPots } from './AccountsAndPots'
import { CategorySheet } from '../PlanCategory'

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks() })

function seed() {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'nick', name: 'Nick' }, { id: 'immy', name: 'Immy' }] }
  document.budget.accounts = [
    { id: 'mortgage', name: 'Mortgage', provider: 'Nationwide', accountTypeId: 'mortgage', ownerPersonIds: ['nick', 'immy'] },
    { id: 'current', name: 'Current account', provider: 'Monzo', accountTypeId: 'current-account', ownerPersonIds: ['nick'] },
    { id: 'isa', name: 'S&S ISA', provider: 'HL', accountTypeId: 'stocks-shares-isa', ownerPersonIds: ['immy'] },
  ]
  document.budget.pots = [{ id: 'bills', name: 'Bills', accountId: 'current' }]
  document.budget.categories = [{ id: 'financing', name: 'Financing' }]
  return document
}

function setup(initial = seed()) {
  let current = initial
  const status = { text: '' }
  function Harness() {
    const [document, setDocument] = useState(initial)
    const [message, setMessage] = useState('')
    status.text = message
    return <><p role="status">{message}</p><AccountsAndPots document={document} notify={setMessage} setDocument={update => setDocument(old => { current = typeof update === 'function' ? update(old) : update; return current })}/></>
  }
  render(<Harness/>)
  return { current: () => current }
}
const rows = () => within(screen.getByRole('list', { name: 'Accounts and pots' })).getAllByRole('listitem').map(item => item.querySelector('.list-row-text')?.textContent)
/** Each row is the button that edits it: its name starts with the row's title. */
const edit = (title: string) => fireEvent.click(within(screen.getByRole('list', { name: 'Accounts and pots' })).getByRole('button', { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }))
const change = (form: HTMLElement, label: string, value: string) => fireEvent.change(within(form).getByLabelText(label), { target: { value } })
const submit = (name: RegExp | string) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))

it('lists accounts by owner (Joint, then each adult), with their pots under them', () => {
  setup()
  expect(screen.getByText('Shared by every month.')).toBeInTheDocument()
  expect(rows()).toEqual([
    'Nationwide JointNationwide · Mortgage · Joint', 'Monzo NickMonzo · Current account · Nick', 'BillsTracked', 'HL ImmyHL · S&S ISA · Immy',
  ])
  expect(within(screen.getByRole('list')).getAllByText(/^\d+ pots?$/).map(node => node.textContent)).toEqual(['0 pots', '1 pot', '0 pots'])
})

it('requires account details, flags a missing owner, and adds a typed account with no nickname', () => {
  const initial = seed()
  initial.budget.accounts.push({ id: 'legacy', name: 'Old bank', ownerPersonIds: [] })
  const result = setup(initial)
  expect(screen.getByText('Needs owner')).toHaveClass('status-chip', 'is-warning')
  fireEvent.click(screen.getByRole('button', { name: 'Add account' }))
  const form = screen.getByRole('form', { name: 'Add account' })
  submit('Add account')
  expect(within(form).getByRole('alert')).toHaveTextContent('account type')
  expect(result.current().budget.accounts).toHaveLength(4)
  change(form, 'Bank / provider', 'Barclays'); change(form, 'Account type', 'cash-isa')
  fireEvent.click(within(form).getByLabelText('Nick'))
  submit('Add account')
  expect(result.current().budget.accounts[4]).toMatchObject({ name: 'Cash ISA', provider: 'Barclays', accountTypeId: 'cash-isa', ownerPersonIds: ['nick'] })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Account added.')
})

it('edits an account in a sheet, and the list follows the new owner', () => {
  const result = setup()
  edit('Nationwide Joint')
  const form = screen.getByRole('form', { name: 'Edit account' })
  expect(within(form).getByLabelText('Nickname (optional)')).toHaveValue('')
  change(form, 'Nickname (optional)', 'Home loan')
  fireEvent.click(within(form).getByLabelText('Immy'))
  submit('Save account')
  expect(result.current().budget.accounts[0]).toMatchObject({ name: 'Home loan', ownerPersonIds: ['nick'] })
  // Nick's accounts sort by provider: Monzo, then Nationwide.
  expect(rows().slice(0, 3)).toEqual(['Monzo NickMonzo · Current account · Nick', 'BillsTracked', 'Home loanNationwide · Mortgage · Nick'])
})

it('closes the editor with Escape without saving', () => {
  const result = setup()
  edit('Nationwide Joint')
  change(screen.getByRole('form', { name: 'Edit account' }), 'Nickname (optional)', 'Home loan')
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(result.current().budget.accounts[0]!.name).toBe('Mortgage')
})

it('uses person IDs for owner groups even when people have the same name', () => {
  const initial = seed()
  initial.household.adults[1]!.name = 'Nick'
  initial.budget.accounts.push({ id: 'old', name: 'Old', ownerPersonIds: [] })
  expect(accountOwnerGroups(initial.budget.accounts, initial.household.adults).map(group => group.key)).toEqual(['joint', 'person:nick', 'person:immy', 'unassigned'])
  setup(initial)
  fireEvent.click(screen.getByRole('button', { name: 'Add pot' }))
  expect(within(screen.getByRole('form', { name: 'Add pot' })).getAllByRole('button', { name: 'Select all Nick accounts' })).toHaveLength(2)
})

it('creates pots on several accounts in one update and skips existing case-insensitive names', () => {
  const initial = seed()
  initial.budget.pots.push({ id: 'existing', name: ' spending ', accountId: 'isa' })
  const result = setup(initial)
  fireEvent.click(screen.getByRole('button', { name: 'Add pot' }))
  const form = screen.getByRole('form', { name: 'Add pot' })
  expect(within(form).getAllByRole('checkbox').every(box => !(box as HTMLInputElement).checked)).toBe(true)
  change(form, 'Pot name', ' Spending ')
  fireEvent.click(within(form).getByRole('button', { name: 'Select all accounts' }))
  expect(within(form).getByText(/Already exists — will be skipped/)).toBeVisible()
  submit('Create 2 pots')
  const pots = result.current().budget.pots
  expect(pots).toHaveLength(4)
  expect(new Set(pots.map(pot => pot.id)).size).toBe(4)
  expect(pots.find(pot => pot.id === 'existing')?.name).toBe(' spending ')
  expect(screen.getByRole('status')).toHaveTextContent('Created 2 pots. Skipped 1 existing pot.')
})

it('disables Create when every selected account already has the pot', () => {
  const result = setup()
  fireEvent.click(screen.getByRole('button', { name: 'Add pot' }))
  const form = screen.getByRole('form', { name: 'Add pot' })
  change(form, 'Pot name', ' bills ')
  fireEvent.click(within(form).getByRole('button', { name: 'Select all Nick accounts' }))
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create 0 pots' })).toBeDisabled()
  expect(within(form).getByText('All selected accounts already have this pot.')).toBeVisible()
  fireEvent.submit(form)
  expect(result.current().budget.pots).toHaveLength(1)
  fireEvent.click(within(form).getByRole('button', { name: 'Clear all Nick accounts' }))
  expect(within(form).getByText('Select at least one account.')).toBeVisible()
})

it('reassigns a pot without changing its ID or budget-item destinations across months', () => {
  const initial = seed()
  const item = { id: 'bill', name: 'Bill', categoryId: 'financing', entryAmountPence: 10000, amountPence: 10000, frequency: 'monthly' as const, destination: { kind: 'pot' as const, potId: 'bills' }, funding: 'fixed' as const, contributions: [{ personId: 'nick', amountPence: 10000 }] }
  initial.budget.snapshots = { '2026-11': { items: [item] }, '2026-12': { items: [item] } }
  const result = setup(initial)
  edit('Bills')
  const form = screen.getByRole('form', { name: 'Edit pot' })
  change(form, 'Parent account', 'mortgage')
  expect(within(form).getByText(/every month/)).toBeVisible()
  submit('Save pot')
  expect(rows().slice(0, 2)).toEqual(['Nationwide JointNationwide · Mortgage · Joint', 'BillsTracked'])
  for (const month of ['2026-11', '2026-12']) {
    const budget = result.current().budget
    expect(budget.snapshots[month]?.items[0]?.destination).toEqual({ kind: 'pot', potId: 'bills' })
    expect(budgetTransfers(budget, ['nick', 'immy'], month, budget.snapshots[month]!.items).accounts[0]?.accountId).toBe('mortgage')
  }
})

it('offers a pot two kinds and saves the selected group', () => {
  const result = setup()
  edit('Bills')
  const form = screen.getByRole('form', { name: 'Edit pot' })
  const options = within(form).getAllByRole('radio')
  expect(options).toHaveLength(2)
  expect(within(form).getByRole('radio', { name: 'Tracked' })).toBeChecked()
  fireEvent.click(within(form).getByRole('radio', { name: 'Bills and savings' }))
  submit('Save pot')
  expect(potKind(result.current(), 'bills')).toBe('carries-over')
  expect(decodeBudgetDocument(JSON.parse(JSON.stringify(result.current())))).toEqual(result.current())
  expect(rows()).toContain('BillsBills and savings')
})

it('stores a kind only when one is picked, so a pot follows its account until then', () => {
  const result = setup()
  edit('Bills')
  change(screen.getByRole('form', { name: 'Edit pot' }), 'Pot name', 'Bills 2')
  submit('Save pot')
  expect(result.current().card?.pots.bills?.kind).toBeUndefined()
  expect(potKind(result.current(), 'bills')).toBe('funded-only')
})

it('persists typed accounts and nicknames after reopening', () => {
  localStorage.setItem(budgetStorageKey, JSON.stringify(seed()))
  function PersistentHarness() {
    const { document, setDocument } = useBudgetDocument()
    return <AccountsAndPots document={document} setDocument={setDocument} notify={() => {}}/>
  }
  const view = render(<PersistentHarness/>)
  edit('Nationwide Joint')
  change(screen.getByRole('form', { name: 'Edit account' }), 'Nickname (optional)', 'Home loan')
  submit('Save account')
  view.unmount(); render(<PersistentHarness/>)
  expect(screen.getByText('Home loan')).toBeVisible()
})

it('shows an empty state with no accounts', () => {
  const initial = seed()
  initial.budget.accounts = []; initial.budget.pots = []
  setup(initial)
  expect(screen.getByText('No accounts yet')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add pot' })).toBeDisabled()
})

it('renames and adds categories from Plan’s sheet, rejecting duplicates; labels keep stable suffixes', () => {
  const initial = seed()
  let current = initial
  function Harness({ rename }: { rename?: boolean }) {
    const [document, setDocument] = useState(initial)
    const [open, setOpen] = useState(true)
    return open ? <CategorySheet document={document} category={rename ? document.budget.categories[0] : undefined} notify={() => {}} onClose={() => setOpen(false)} setDocument={update => setDocument(old => { current = typeof update === 'function' ? update(old) : update; return current })}/> : null
  }
  const view = render(<Harness/>)
  change(screen.getByRole('form', { name: 'Add category' }), 'Category name', ' financing ')
  submit('Add category')
  expect(screen.getByRole('alert')).toHaveTextContent('already exists')
  change(screen.getByRole('form', { name: 'Add category' }), 'Category name', 'Food')
  submit('Add category')
  expect(current.budget.categories.map(row => row.name)).toEqual(['Financing', 'Food'])
  view.unmount()
  render(<Harness rename/>)
  change(screen.getByRole('form', { name: 'Rename category' }), 'Category name', 'Bills')
  submit('Save category')
  expect(current.budget.categories[0]).toEqual({ id: 'financing', name: 'Bills' })

  const labels = seed()
  labels.budget.accounts.push({ ...labels.budget.accounts[1]!, id: 'duplicate' })
  const names = accountOptionLabels(labels.budget.accounts, labels.household.adults)
  expect(names.get('current')).toBe('Nick · Monzo · Current account (Account 1)')
  expect(names.get('duplicate')).toBe('Nick · Monzo · Current account (Account 2)')
})

it('puts Delete at the start of a pot’s footer, with Cancel and Save, and not on an account', () => {
  setup()
  edit('Bills')
  const buttons = within(screen.getByRole('dialog')).getAllByRole('button').map(button => button.textContent)
  expect(buttons.filter(name => ['Delete', 'Cancel', 'Save pot'].includes(name!))).toEqual(['Delete', 'Cancel', 'Save pot'])
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' })).toHaveClass('card-settings-remove-card')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  edit('Monzo Nick')
  expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
})

it('deletes an unused pot after a confirmation, then returns to the list with a message', () => {
  const result = setup()
  edit('Bills')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
  const confirm = screen.getByRole('dialog')
  expect(confirm).toHaveTextContent('Delete Bills?')
  expect(confirm).toHaveTextContent('can’t be undone')
  fireEvent.click(within(confirm).getByRole('button', { name: 'Keep pot' }))
  expect(result.current().budget.pots).toHaveLength(1)
  edit('Bills')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete pot' }))
  expect(result.current().budget.pots).toHaveLength(0)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Bills deleted.')
  expect(rows()).not.toContain('BillsTracked')
})

it('refuses to delete a pot that is still used, and says what uses it', () => {
  const initial = seed()
  initial.budget.snapshots = { '2026-12': { items: [{ id: 'bill', name: 'Bill', categoryId: 'financing', entryAmountPence: 10000, amountPence: 10000, frequency: 'monthly', destination: { kind: 'pot', potId: 'bills' }, funding: 'fixed', contributions: [{ personId: 'nick', amountPence: 10000 }] }] } }
  const result = setup(initial)
  edit('Bills')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
  const notice = screen.getByRole('dialog')
  expect(notice).toHaveTextContent('Bills is still in use')
  expect(notice).toHaveTextContent('1 plan item')
  expect(notice).toHaveTextContent('Move or remove those first')
  expect(within(notice).queryByRole('button', { name: 'Delete pot' })).not.toBeInTheDocument()
  fireEvent.click(within(notice).getByRole('button', { name: 'Keep pot' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(result.current().budget.pots).toHaveLength(1)
})

it.each([
  [['Subscriptions'], 'It’s the usual cover for Subscriptions, which will have none.'],
  [['Fun', 'Subscriptions'], 'It’s the usual cover for Fun and Subscriptions, which will have none.'],
])('says which pots lose their usual cover when one is deleted: %s', (covered, sentence) => {
  const initial = seed()
  initial.budget.pots.push(...covered.map(name => ({ id: name, name, accountId: 'current' })))
  initial.card = { ...emptyCardTracker(), pots: Object.fromEntries(covered.map(name => [name, { usualCover: { kind: 'pot' as const, potId: 'bills' } }])) }
  const result = setup(initial)
  edit('Bills')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
  const confirm = screen.getByRole('dialog')
  expect(confirm).toHaveTextContent(`along with its balance check. ${sentence} It can’t be undone.`)
  expect(confirm).not.toHaveTextContent('Nothing else uses it.')
  submit('Delete pot')
  expect(result.current().budget.pots.map(pot => pot.id)).toEqual(covered)
  expect(covered.map(name => result.current().card!.pots[name])).toEqual(covered.map(() => ({})))
})

/** Bills carries over beside a Rainy day pot, and the Amex pot holds what the card owes. */
function covering(tracking: Record<string, object> = { bills: { kind: 'carries-over' } }) {
  const initial = seed()
  initial.budget.pots.push({ id: 'rainy', name: 'Rainy day', accountId: 'current' }, { id: 'amex-pot', name: 'Amex pot', accountId: 'current' })
  initial.card = { ...emptyCardTracker(), cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'current', cardholders: [], setAside: { potId: 'amex-pot', fromCloseDate: '2026-02-28' } }], pots: tracking }
  return initial
}
const potForm = () => screen.getByRole('form', { name: 'Edit pot' })
const coverSelect = () => within(potForm()).queryByRole('combobox', { name: 'Usual cover' })
const chosen = () => (coverSelect() as HTMLSelectElement).selectedOptions[0]?.textContent
const pickKind = (name: string) => fireEvent.click(within(potForm()).getByRole('radio', { name }))

it('offers a Bills and savings pot a usual cover, and saves it beside its kind, pace and check', () => {
  const tracking = { kind: 'saving' as const, pace: 'none' as const, checkedBalance: { pence: 500, at: '2026-12-01T09:00:00.000Z' } }
  const result = setup(covering({ bills: tracking }))
  edit('Bills')
  expect(chosen()).toBe('No usual cover')
  expect(within(potForm()).getByText('Find offers this first when Bills is short.')).toBeVisible()
  const options = within(coverSelect()!).getAllByRole('option').map(option => (option as HTMLOptionElement).value)
  expect(options).toContain('pot:rainy')
  expect(options).not.toContain('pot:bills')
  expect(options).not.toContain('pot:amex-pot')
  change(potForm(), 'Usual cover', 'pot:rainy')
  submit('Save pot')
  expect(result.current().card!.pots.bills).toEqual({ ...tracking, usualCover: { kind: 'pot', potId: 'rainy' } })
  expect(decodeBudgetDocument(JSON.parse(JSON.stringify(result.current())))).toEqual(result.current())
  edit('Bills')
  expect(chosen()).toBe('Rainy day · Monzo Nick')
})

it('names the pot in the note as typed, or as saved while the name is empty', () => {
  setup(covering())
  edit('Bills')
  change(potForm(), 'Pot name', ' Household ')
  expect(within(potForm()).getByText('Find offers this first when Household is short.')).toBeVisible()
  change(potForm(), 'Pot name', ' ')
  expect(within(potForm()).getByText('Find offers this first when Bills is short.')).toBeVisible()
})

it.each([
  ['no tracking', {}, 'No usual cover'],
  ['a cover that was removed', { bills: { kind: 'carries-over', usualCover: { kind: 'pot', potId: 'gone' } } }, 'No usual cover'],
  ['an account with a main pot', { bills: { kind: 'carries-over', usualCover: { kind: 'account', accountId: 'current' } } }, 'Rainy day · Monzo Joint'],
])('leaves a pot’s tracking alone when only its name is saved: %s', (_, tracking, shown) => {
  const initial = covering(tracking)
  initial.budget.pots.find(pot => pot.id === 'rainy')!.main = true
  initial.budget.accounts[1]!.ownerPersonIds = ['nick', 'immy']
  initial.budget.pots[0]!.kind = 'savings'
  const result = setup(initial)
  edit('Bills')
  expect(chosen()).toBe(shown)
  change(potForm(), 'Pot name', 'Bills 2')
  submit('Save pot')
  expect(result.current().card!.pots).toEqual(tracking)
})

it('removes a saved cover when No usual cover is chosen', () => {
  const result = setup(covering({ bills: { kind: 'carries-over', usualCover: { kind: 'pot', potId: 'rainy' } } }))
  edit('Bills')
  change(potForm(), 'Usual cover', '')
  submit('Save pot')
  expect(result.current().card!.pots.bills).toStrictEqual({ kind: 'carries-over' })
})

it('hides the usual cover for a Tracked pot and keeps the saved one', () => {
  const cover = { kind: 'pot' as const, potId: 'rainy' }
  const result = setup(covering({ bills: { kind: 'carries-over', usualCover: cover } }))
  edit('Bills')
  change(potForm(), 'Usual cover', '')
  pickKind('Tracked')
  expect(coverSelect()).not.toBeInTheDocument()
  expect(within(potForm()).queryByText(/Find offers this first/)).not.toBeInTheDocument()
  submit('Save pot')
  expect(potKind(result.current(), 'bills')).toBe('tracked')
  expect(result.current().card!.pots.bills!.usualCover).toEqual(cover)
})

it('offers the cover as soon as a Tracked pot is changed to Bills and savings, and none for the Amex pot', () => {
  const result = setup(covering({}))
  edit('Bills')
  expect(coverSelect()).not.toBeInTheDocument()
  pickKind('Bills and savings')
  change(potForm(), 'Usual cover', 'pot:rainy')
  submit('Save pot')
  expect(result.current().card!.pots.bills).toMatchObject({ kind: 'carries-over', usualCover: { kind: 'pot', potId: 'rainy' } })
  edit('Amex pot')
  expect(coverSelect()).not.toBeInTheDocument()
})

it('keeps the form and its choice when the save is held by someone else’s change', () => {
  const initial = covering()
  const setDocument = vi.fn()
  render(<SharedEditingContext.Provider value={{ adultId: 'nick', activeAdultIds: ['nick', 'immy'], protectedAdultIds: [], capture: () => ({ document: initial, revision: 1, editVersion: 0 }), apply: () => ({ kind: 'held', draftId: 'draft' }) }}>
    <AccountsAndPots document={initial} setDocument={setDocument} notify={() => {}}/>
  </SharedEditingContext.Provider>)
  edit('Bills')
  change(potForm(), 'Usual cover', 'pot:rainy')
  submit('Save pot')
  expect(screen.getByRole('alert')).toHaveTextContent(heldMessage)
  expect(chosen()).toBe('Rainy day · Monzo Nick')
  expect(setDocument).not.toHaveBeenCalled()
})
