// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { newBudgetDocument } from '../domain/budgetDocument'
import { PlanScreen } from './PlanScreen'
import { Harness, MonthRulesHarness, SeededHarness, addAnother, addItem, createAccountInPicker, desktop, expandAll, fillItem, filterBy, filterValue, monthRulesDocument, openOtherDestination, openSeededEditor, openSettings, savedBudget, seededDocument } from './PlanScreen.testkit'

// Small fixtures still drive search and filters; the threshold has its own test.
vi.mock('./planListConfig', () => ({ PLAN_FILTER_MIN_ITEMS: 0 }))
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();window.sessionStorage.clear();window.localStorage.clear()})

it('duplicates from the editor, confirming that unsaved changes are left behind',()=>{
  render(<Harness/>);addItem()
  fireEvent.click(screen.getByRole('button',{name:'Apple TV'}))
  let form=screen.getByRole('dialog',{name:'Edit item'})
  fireEvent.click(within(form).getByRole('button',{name:'Duplicate'}))
  expect(screen.getByRole('dialog',{name:'Add item'})).toBeVisible()
  expect(screen.getByLabelText('Name')).toHaveValue('Apple TV (copy)')
  fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
  fireEvent.click(screen.getByRole('button',{name:'Apple TV'}))
  form=screen.getByRole('dialog',{name:'Edit item'})
  fireEvent.change(within(form).getByLabelText('Name'),{target:{value:'Apple TV+'}})
  fireEvent.click(within(form).getByRole('button',{name:'Duplicate'}))
  const confirm=screen.getByRole('dialog',{name:'Discard changes to this item?'})
  expect(confirm).toHaveTextContent('The copy starts from the saved item.')
  fireEvent.click(within(confirm).getByRole('button',{name:'Discard'}))
  expect(screen.getByLabelText('Name')).toHaveValue('Apple TV (copy)')
})

it('creates an account and its pot with an item in one save',()=>{render(<Harness/>);fireEvent.click(screen.getAllByRole('button',{name:'Add item'})[0]!);const form=screen.getByRole('dialog',{name:'Add item'});fireEvent.change(within(form).getByLabelText('Name'),{target:{value:'Council tax'}});fireEvent.change(within(form).getByLabelText('Amount'),{target:{value:'150'}});fireEvent.change(within(form).getByLabelText('New category'),{target:{value:'Housing'}});createAccountInPicker(form);fireEvent.click(within(form).getByRole('button',{name:'+ Add pot'}));fireEvent.change(within(form).getByLabelText('Pot name'),{target:{value:'Bills'}});fireEvent.click(within(form).getByRole('button',{name:'Use new pot'}));fireEvent.click(within(form).getByRole('button',{name:'Add item'}));expect(screen.getByText('Council tax')).toBeVisible();expect(document.querySelector('.budget-v3-table')).toHaveTextContent('Bills · Monzo Nick')})

it('searches the account type when its stored name is a custom nickname',()=>{render(<Harness/>);addItem('Groceries','100','Everyday');fireEvent.change(screen.getByPlaceholderText('Search items'),{target:{value:'Current account'}});expect(screen.getByText('Groceries')).toBeVisible();expect(document.querySelector('.budget-v3-table')).toHaveTextContent('Everyday')})

it('gives Spending (Month’s content) and Plan one h1 each, naming the screen and the month they share',()=>{
  const initial=seededDocument()
  const {rerender}=render(<SeededHarness initial={initial}/>)
  const month=document.querySelector('.budget-v3-month>button:nth-child(2)')!.textContent!
  // Spending's page names its month in the title: "Spending · December", with no Pots table (PR 9).
  rerender(<SeededHarness initial={initial} view="month"/>)
  expect(screen.getAllByRole('heading',{level:1}).map(heading=>heading.textContent)).toEqual([`Spending · ${month.split(' ')[0]}`])
  expect(screen.queryByRole('heading',{level:2,name:'Pots'})).not.toBeInTheDocument()
  rerender(<SeededHarness initial={initial}/>)
  expect(screen.getAllByRole('heading',{level:1}).map(heading=>heading.textContent)).toEqual([`Plan, ${month}`])
  expect(document.querySelector('.budget-v3-date-selector')).toBeVisible()
})

it('navigates an existing account and pot and saves the selected stable pot ID', () => {
  render(<SeededHarness initial={seededDocument()}/>)
  fireEvent.click(screen.getAllByRole('button', { name: 'Add item' })[0]!)
  const form = screen.getByRole('dialog', { name: 'Add item' })
  fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Groceries' } })
  fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: '120' } })
  openOtherDestination(form);fireEvent.click(within(form).getByRole('button', { name: 'Nick' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Monzo · Current account' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Spending' }))
  expect(within(form).getByText(/Spending · Monzo Nick/)).toBeVisible()
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  const items = Object.values(savedBudget().snapshots).flatMap(snapshot => snapshot.items)
  expect(items).toHaveLength(1)
  expect(items[0]!.destination).toEqual({ kind: 'pot', potId: 'p1' })
  expect(items[0]).toMatchObject({ funding: 'single', singleFunderId: 'nick' })
  expect(savedBudget().pots).toHaveLength(1)
})

it('keeps the saved destination while changing branches and asks to finish or keep it before saving', () => {
  const initial = seededDocument()
  const month = `${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  initial.budget.snapshots[month] = { items: [{ id: 'item1', name: 'Groceries', categoryId: 'bills', destination: { kind: 'pot', potId: 'p1' }, entryAmountPence: 12000, amountPence: 12000, frequency: 'monthly', funding: 'equal' }] }
  render(<SeededHarness initial={initial}/>)
  expandAll()
  fireEvent.click(screen.getByRole('button', { name: 'Groceries' }))
  const form = screen.getByRole('dialog', { name: 'Edit item' })
  expect(within(form).getByRole('button', { name: 'Spending · Monzo Nick' })).toHaveAttribute('aria-pressed', 'true')
  openOtherDestination(form)
  fireEvent.click(within(form).getByRole('button', { name: 'Owners' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Immy' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Nationwide · Mortgage' }))
  expect(within(form).getAllByText('Spending · Monzo Nick')[0]).toBeVisible()
  fireEvent.click(within(form).getByRole('button', { name: 'Save item' }))
  expect(within(form).getByRole('alert')).toHaveTextContent('Finish choosing a destination, or keep the current one.')
  expect(within(form).getByLabelText('Name')).toHaveValue('Groceries')
  expect(within(form).getByLabelText('Amount')).toHaveValue('120.00')
  expect(within(form).getByLabelText('Funding')).toHaveValue('equal')
  fireEvent.click(within(form).getByRole('button', { name: 'Use account directly' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Save item' }))
  expect(savedBudget().snapshots[month]!.items[0]!.destination).toEqual({ kind: 'account', accountId: 'a2' })
  expect(savedBudget().snapshots[month]!.items[0]!.funding).toBe('equal')
})

it('does not persist a staged account or pot when the item is cancelled', () => {
  render(<SeededHarness initial={seededDocument()}/>)
  fireEvent.click(screen.getAllByRole('button', { name: 'Add item' })[0]!)
  const form = screen.getByRole('dialog', { name: 'Add item' })
  createAccountInPicker(form, 'Nick', 'Starling')
  fireEvent.click(within(form).getByRole('button', { name: '+ Add pot' }))
  fireEvent.change(within(form).getByLabelText('Pot name'), { target: { value: 'Holiday' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Use new pot' }))
  expect(savedBudget().accounts).toHaveLength(2)
  expect(savedBudget().pots).toHaveLength(1)
  fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Discard this item?' })).getByRole('button', { name: 'Discard' }))
  expect(form).not.toBeInTheDocument()
  expect(savedBudget().accounts).toHaveLength(2)
  expect(savedBudget().pots).toHaveLength(1)
})

it('creates a pot under an existing account only when the item is saved', () => {
  render(<SeededHarness initial={seededDocument()}/>)
  fireEvent.click(screen.getAllByRole('button', { name: 'Add item' })[0]!)
  const form = screen.getByRole('dialog', { name: 'Add item' })
  fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Fuel' } })
  fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: '50' } })
  openOtherDestination(form);fireEvent.click(within(form).getByRole('button', { name: 'Nick' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Monzo · Current account' }))
  fireEvent.click(within(form).getByRole('button', { name: '+ Add pot' }))
  fireEvent.change(within(form).getByLabelText('Pot name'), { target: { value: ' Fuel ' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Use new pot' }))
  expect(savedBudget().pots).toHaveLength(1)
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  expect(savedBudget().pots).toHaveLength(2)
  expect(savedBudget().pots[1]!.name).toBe('Fuel')
  expect(savedBudget().pots[1]!.accountId).toBe('a1')
  expect(Object.values(savedBudget().snapshots).flatMap(snapshot => snapshot.items)[0]!.destination).toEqual({ kind: 'pot', potId: savedBudget().pots[1]!.id })
})

it('prioritises name, amount, where it goes, then category and funding in the single-item editor', () => {
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  initial.budget.snapshots[month]={items:[{id:'item1',name:'Groceries',categoryId:'bills',destination:{kind:'account',accountId:'a1'},entryAmountPence:12000,amountPence:12000,frequency:'monthly',funding:'equal'}]}
  render(<SeededHarness initial={initial}/>)
  fireEvent.change(screen.getByPlaceholderText('Search items'),{target:{value:'Groceries'}})
  fireEvent.click(screen.getByRole('button',{name:'Groceries'}))
  const form=screen.getByRole('dialog',{name:'Edit item'})
  expect(within(form).getByLabelText('Name')).toHaveValue('Groceries')
  expect(within(form).getByLabelText('Amount')).toHaveValue('120.00')
  expect(within(form).getByLabelText('Every')).toHaveValue('monthly')
  // The item's own destination is the pressed chip; Other… opens the full picker.
  expect(within(form).getByRole('button',{name:'Monzo Nick'})).toHaveAttribute('aria-pressed','true')
  expect(within(form).getByRole('button',{name:'Other…'})).toHaveAttribute('aria-expanded','false')
  expect(within(form).getByLabelText('Category')).toHaveValue('bills')
  expect(within(form).getByLabelText('Funding')).toHaveValue('equal')
  const order=[...form.querySelectorAll('input,select,button.item-editor-chip')].map(element=>element.getAttribute('aria-label')??element.closest('label')?.firstChild?.textContent??element.textContent)
  expect(order.slice(0,6)).toEqual(['Name','Amount','Every','Monzo Nick','Other…','Category'])
  expect(form).not.toHaveTextContent('Destination')
})

it('adds one item and starts another with ⌘↵, keeping where it goes, the category and the funding', () => {
  const initial = newBudgetDocument()
  initial.household = seededDocument().household
  render(<SeededHarness initial={initial}/>)
  fireEvent.click(screen.getAllByRole('button', { name: 'Add item' })[0]!)
  const form = screen.getByRole('dialog', { name: 'Add item' })
  // A first run has no accounts: Goes to offers only Add an account….
  expect(within(form).getAllByRole('button').filter(button => button.classList.contains('item-editor-chip')).map(button => button.textContent)).toEqual(['Add an account…'])
  fireEvent.change(within(form).getByLabelText('New category'), { target: { value: 'Subscriptions' } })
  createAccountInPicker(form)
  fireEvent.click(within(form).getByRole('button', { name: '+ Add pot' }))
  fireEvent.change(within(form).getByLabelText('Pot name'), { target: { value: 'Bills' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Use new pot' }))
  expect(within(form).getByRole('button', { name: 'Bills · Monzo Nick' })).toHaveAttribute('aria-pressed', 'true')
  fillItem(form, 'Subscription', '10.01')
  addAnother(form)
  expect(screen.getByText('Subscription added')).toBeVisible()
  expect(within(form).getByLabelText('Name')).toHaveValue('')
  expect(within(form).getByLabelText('Name')).toHaveFocus()
  expect(within(form).getByLabelText('Amount')).toHaveValue('')
  expect(within(form).getByRole('button', { name: 'Bills · Monzo Nick' })).toHaveAttribute('aria-pressed', 'true')
  expect(within(form).getByLabelText('Funding')).toHaveValue('single')
  expect(within(form).getByLabelText('Person')).toHaveValue('nick')
  fillItem(form, 'Annual subscription', '120')
  fireEvent.change(within(form).getByLabelText('Every'), { target: { value: 'annually' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  expect(screen.queryByRole('dialog', { name: 'Add item' })).not.toBeInTheDocument()
  const budget = savedBudget()
  const items = Object.values(budget.snapshots).flatMap(snapshot => snapshot.items)
  expect(items.map(item => [item.name, item.amountPence])).toEqual([['Subscription', 1001], ['Annual subscription', 1000]])
  expect(new Set(items.map(item => item.categoryId)).size).toBe(1)
  expect(budget.categories).toHaveLength(1)
  expect(budget.accounts).toHaveLength(1)
  expect(budget.pots).toHaveLength(1)
  expect(items.every(item => item.destination.kind === 'pot' && item.destination.potId === budget.pots[0]!.id)).toBe(true)
  expect(screen.getByText('Annual subscription added')).toBeVisible()
})

it('blocks an invalid item and focuses its first invalid field', () => {
  render(<SeededHarness initial={seededDocument()}/>)
  const form = openSeededEditor()
  fillItem(form, 'Invalid', '-1')
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  expect(within(form).getByRole('alert')).toHaveTextContent('Enter a non-negative amount')
  expect(within(form).getByLabelText('Amount')).toHaveFocus()
  expect(savedBudget().snapshots).toEqual({})
  fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: '20' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  expect(Object.values(savedBudget().snapshots).flatMap(snapshot => snapshot.items)).toHaveLength(1)
})

it('shows monthly funding previews for every funding type and validates annual fixed contributions', () => {
  const initial = seededDocument()
  initial.budget.incomeSources = [
    { id: 'nick-income', personId: 'nick', name: 'Salary', type: 'employment', baseAmountPence: 200000, changes: {} },
    { id: 'immy-income', personId: 'immy', name: 'Salary', type: 'employment', baseAmountPence: 100000, changes: {} },
  ]
  render(<SeededHarness initial={initial}/>)
  const form = openSeededEditor()
  const row = fillItem(form, 'Preview', '10.01')
  fireEvent.change(within(row).getByLabelText('Funding'), { target: { value: 'proportional' } })
  expect(within(row).getByText('£6.67')).toBeVisible()
  expect(within(row).getByText('£3.34')).toBeVisible()
  fireEvent.change(within(row).getByLabelText('Funding'), { target: { value: 'equal' } })
  expect(within(row).getByText('£5.01')).toBeVisible()
  expect(within(row).getByText('£5.00')).toBeVisible()
  fireEvent.change(within(row).getByLabelText('Funding'), { target: { value: 'single' } })
  fireEvent.change(within(row).getByLabelText('Person'), { target: { value: 'immy' } })
  expect(within(row).getByText('£10.01')).toBeVisible()
  fireEvent.change(within(row).getByLabelText('Funding'), { target: { value: 'fixed' } })
  fireEvent.change(within(row).getByLabelText('Amount'), { target: { value: '120' } })
  fireEvent.change(within(row).getByLabelText('Every'), { target: { value: 'annually' } })
  expect(within(row).getByLabelText('Amount')).toHaveValue('120')
  fireEvent.change(within(row).getByLabelText('Nick fixed amount'), { target: { value: '3' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  expect(within(row).getByRole('alert')).toHaveTextContent('Fixed amounts must total £10.00.')
  expect(within(row).getByText('£7.00 unassigned')).toBeVisible()
  fireEvent.change(within(row).getByLabelText('Immy fixed amount'), { target: { value: '7' } })
  expect(within(row).getByText('£0.00 unassigned')).toBeVisible()
  fireEvent.change(within(row).getByLabelText('Every'), { target: { value: 'monthly' } })
  fireEvent.change(within(row).getByLabelText('Amount'), { target: { value: '10.01' } })
  fireEvent.change(within(row).getByLabelText('Funding'), { target: { value: 'custom' } })
  fireEvent.change(within(row).getByLabelText('Nick relative weight'), { target: { value: '1' } })
  fireEvent.change(within(row).getByLabelText('Immy relative weight'), { target: { value: '2' } })
  expect(within(row).getByText('£3.34')).toBeVisible()
  expect(within(row).getByText('£6.67')).toBeVisible()
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  expect(Object.values(savedBudget().snapshots).flatMap(snapshot => snapshot.items)[0]).toMatchObject({ funding: 'custom', customShares: { nick: 1, immy: 2 } })
})

it('shows missing income without blocking an income-ratio item from saving', () => {
  const initial = seededDocument()
  render(<SeededHarness initial={initial}/>)
  const form = openSeededEditor()
  const row = fillItem(form, 'No income yet', '10')
  fireEvent.change(within(row).getByLabelText('Funding'), { target: { value: 'proportional' } })
  expect(within(row).getByText('Add employment income to work out funding.')).toBeVisible()
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  expect(within(document.querySelector<HTMLElement>('.budget-v3-table')!).getByText('No income yet')).toBeVisible()
})

it('protects changed drafts through Cancel, backdrop and Escape, then restores focus on discard', () => {
  render(<SeededHarness initial={seededDocument()}/>)
  const trigger = screen.getAllByRole('button', { name: 'Add item' })[0]!
  trigger.focus()
  fireEvent.click(trigger)
  const form = screen.getByRole('dialog', { name: 'Add item' })
  expect(within(form).getByRole('button', { name: 'Add item' })).toBeDisabled()
  expect(within(form).getByLabelText('Name')).toHaveFocus()
  fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Draft' } })
  expect(within(form).getByRole('button', { name: 'Add item' })).toBeEnabled()
  const keepEditing = () => {
    const dialog = screen.getByRole('dialog', { name: 'Discard this item?' })
    expect(within(dialog).getByRole('button', { name: 'Keep editing' })).toHaveFocus()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect(form).toBeInTheDocument()
  }
  fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }))
  keepEditing()
  fireEvent.click(within(form).getByRole('button', { name: 'Close' }))
  keepEditing()
  fireEvent.mouseDown(document.querySelector('.sheet-overlay')!)
  keepEditing()
  fireEvent.keyDown(within(form).getByLabelText('Name'), { key: 'Escape' })
  const dialog = screen.getByRole('dialog', { name: 'Discard this item?' })
  fireEvent.keyDown(dialog, { key: 'Escape' })
  expect(screen.queryByRole('dialog', { name: 'Discard this item?' })).not.toBeInTheDocument()
  expect(form).toBeInTheDocument()
  fireEvent.keyDown(within(form).getByLabelText('Name'), { key: 'Escape' })
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Discard this item?' })).getByRole('button', { name: 'Discard' }))
  expect(form).not.toBeInTheDocument()
  expect(trigger).toHaveFocus()
  expect(savedBudget().snapshots).toEqual({})
})

it('protects unfinished inline destination details and traps Tab within the dialog', () => {
  render(<SeededHarness initial={seededDocument()}/>)
  fireEvent.click(screen.getAllByRole('button', { name: 'Add item' })[0]!)
  const form = screen.getByRole('dialog', { name: 'Add item' })
  openOtherDestination(form);fireEvent.click(within(form).getByRole('button', { name: 'Nick' }))
  fireEvent.click(within(form).getByRole('button', { name: '+ Add account' }))
  fireEvent.change(within(form).getByLabelText('Bank / provider'), { target: { value: 'Unfinished bank' } })
  fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Draft' } })
  const save = within(form).getByRole('button', { name: 'Add item' })
  save.focus()
  fireEvent.keyDown(save, { key: 'Tab' })
  expect(within(form).getByRole('button', { name: 'Close' })).toHaveFocus()
  fireEvent.keyDown(within(form).getByRole('button', { name: 'Close' }), { key: 'Tab', shiftKey: true })
  expect(save).toHaveFocus()
  fireEvent.keyDown(save, { key: 'Escape' })
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Discard this item?' })).getByRole('button', { name: 'Keep editing' }))
  expect(form).toBeInTheDocument()
  expect(savedBudget().accounts).toHaveLength(2)
})

it('changes the category and destination without losing what was entered', () => {
  const initial = seededDocument()
  initial.budget.categories.push({ id: 'subscriptions', name: 'Subscriptions' })
  render(<SeededHarness initial={initial}/>)
  const form = openSeededEditor()
  fillItem(form, 'First', '12')
  fireEvent.change(within(form).getByLabelText('Category'), { target: { value: 'subscriptions' } })
  openOtherDestination(form)
  fireEvent.click(within(form).getByRole('button', { name: 'Owners' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Immy' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Nationwide · Mortgage' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  expect(within(form).getByRole('alert')).toHaveTextContent('Finish choosing a destination, or keep the current one.')
  expect(within(form).getByLabelText('Amount')).toHaveValue('12')
  fireEvent.click(within(form).getByRole('button', { name: 'Use account directly' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  const items = Object.values(savedBudget().snapshots).flatMap(snapshot => snapshot.items)
  expect(items.map(item => item.name)).toEqual(['First'])
  expect(items.every(item => item.categoryId === 'subscriptions' && item.destination.kind === 'account' && item.destination.accountId === 'a2')).toBe(true)
})

it('defaults a personal account, and the next item, to its owner rather than the first household member', () => {
  render(<SeededHarness initial={seededDocument()}/>)
  fireEvent.click(screen.getAllByRole('button', { name: 'Add item' })[0]!)
  const form = screen.getByRole('dialog', { name: 'Add item' })
  fillItem(form, 'Personal bill', '20')
  openOtherDestination(form);fireEvent.click(within(form).getByRole('button', { name: 'Immy' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Nationwide · Mortgage' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Use account directly' }))
  expect(within(form).getByLabelText('Funding')).toHaveValue('single')
  expect(within(form).getByLabelText('Person')).toHaveValue('immy')
  addAnother(form)
  fillItem(form, 'Another personal bill', '10')
  expect(within(form).getByLabelText('Funding')).toHaveValue('single')
  expect(within(form).getByLabelText('Person')).toHaveValue('immy')
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  const items = Object.values(savedBudget().snapshots).flatMap(snapshot => snapshot.items)
  expect(items).toHaveLength(2)
  expect(items.every(item => item.funding === 'single' && item.singleFunderId === 'immy')).toBe(true)
})

it('updates automatic defaults between personal and Joint destinations while preserving an explicit funding choice', () => {
  const initial = seededDocument()
  initial.budget.accounts.push({ id: 'joint', name: 'Current account', provider: 'Joint bank', accountTypeId: 'current-account', ownerPersonIds: ['nick', 'immy'] })
  render(<SeededHarness initial={initial}/>)
  const form = openSeededEditor()
  fillItem(form, 'Default funding', '10')
  expect(within(form).getByLabelText('Person')).toHaveValue('nick')
  const toJoint = () => {
    openOtherDestination(form)
    fireEvent.click(within(form).getByRole('button', { name: 'Owners' }))
    fireEvent.click(within(form).getByRole('button', { name: 'Joint' }))
    fireEvent.click(within(form).getByRole('button', { name: 'Joint bank · Current account' }))
    fireEvent.click(within(form).getByRole('button', { name: 'Use account directly' }))
  }
  const toNick = () => {
    openOtherDestination(form)
    fireEvent.click(within(form).getByRole('button', { name: 'Owners' }))
    fireEvent.click(within(form).getByRole('button', { name: 'Nick' }))
    fireEvent.click(within(form).getByRole('button', { name: 'Monzo · Current account' }))
    fireEvent.click(within(form).getByRole('button', { name: 'Use account directly' }))
  }
  toJoint()
  expect(within(form).getByLabelText('Funding')).toHaveValue('proportional')
  toNick()
  expect(within(form).getByLabelText('Funding')).toHaveValue('single')
  expect(within(form).getByLabelText('Person')).toHaveValue('nick')
  // An explicit choice sticks through later destination changes.
  fireEvent.change(within(form).getByLabelText('Funding'), { target: { value: 'equal' } })
  toJoint()
  expect(within(form).getByLabelText('Funding')).toHaveValue('equal')
  toNick()
  expect(within(form).getByLabelText('Funding')).toHaveValue('equal')
})

it('keeps an open group heading in view, operable, as boundaries cross and results change', async () => {
  const initial=seededDocument()
  const month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  initial.budget.categories.push({id:'other',name:'Other'})
  initial.budget.snapshots[month]={items:[
    {id:'sticky-item',name:'Groceries',categoryId:'bills',destination:{kind:'pot',potId:'p1'},entryAmountPence:12000,amountPence:12000,frequency:'monthly',funding:'equal'},
    {id:'other-item',name:'Gifts',categoryId:'other',destination:{kind:'pot',potId:'p1'},entryAmountPence:3000,amountPence:3000,frequency:'monthly',funding:'equal'},
  ]}
  render(<SeededHarness initial={initial}/>)
  fireEvent.click(screen.getByRole('button',{name:/^Bills,/}))
  const wrap=document.querySelector<HTMLDivElement>('.budget-v3-table-wrap')!
  wrap.style.overflowY='auto'
  const rect=(top:number,bottom:number,height=bottom-top)=>({top,bottom,height,left:0,right:800,width:800,x:0,y:top,toJSON:()=>({})})
  vi.spyOn(wrap,'getBoundingClientRect').mockImplementation(()=>rect(100,500))
  vi.spyOn(wrap.querySelector('thead')!,'getBoundingClientRect').mockImplementation(()=>rect(100,130))
  const [bills,other]=[...wrap.querySelectorAll<HTMLElement>('[data-budget-group="category"]')]
  let billsTop=140,otherTop=240
  vi.spyOn(bills!,'getBoundingClientRect').mockImplementation(()=>rect(billsTop,billsTop+44))
  vi.spyOn(other!,'getBoundingClientRect').mockImplementation(()=>rect(otherTop,otherTop+44))
  billsTop=120
  fireEvent.scroll(wrap)
  await waitFor(()=>expect(wrap.querySelector('.plan-sticky-band')).toHaveTextContent('Bills'))
  expect(screen.getAllByRole('button',{name:/^Bills, 1 item\b/})).toHaveLength(1)
  const sticky=within(wrap.querySelector<HTMLElement>('.plan-sticky-band')!).getByRole('button')
  sticky.focus()
  billsTop=140
  fireEvent.scroll(wrap)
  await waitFor(()=>expect(sticky).not.toBeInTheDocument())
  expect(within(bills!).getByRole('button',{name:/^Bills,/})).toHaveFocus()
  // A closed group is one row: its heading does not stick.
  billsTop=40;otherTop=120
  fireEvent.scroll(wrap)
  await waitFor(()=>expect(wrap.querySelector('.plan-sticky-band')).not.toBeInTheDocument())
  fireEvent.change(screen.getByPlaceholderText('Search items'),{target:{value:'Groceries'}})
  expect(screen.getByText('1 item · £120.00')).toBeVisible()
  fireEvent.change(screen.getByPlaceholderText('Search items'),{target:{value:'no match'}})
  expect(screen.getByText(/No items match/)).toBeVisible()
  expect(document.querySelector('.budget-v3-sticky-context')).not.toBeInTheDocument()
})

it.each([
  {income:2000,text:'fits · £10.00 to spare'},
  {income:1000,text:'fits · £0.00 to spare'},
  {income:0,text:'is £10.00 more than your pay'},
])('leads Plan with its answer: $text (§1.6 row 2)',({income,text})=>{
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  initial.budget.incomeSources=[{id:'job',personId:'nick',name:'Job',type:'employment',baseAmountPence:income,changes:{}}]
  initial.budget.snapshots[month]={items:[{id:'bill',name:'Bill',categoryId:'bills',destination:{kind:'account',accountId:'a1'},entryAmountPence:1000,amountPence:1000,frequency:'monthly',funding:'single',singleFunderId:'nick'}]}
  render(<SeededHarness initial={initial}/>)
  const answer=screen.getByRole('region',{name:'Plan’s answer'})
  expect(answer.querySelector('.plan-answer-headline')).toHaveTextContent(text)
  // Red only when over.
  expect(answer.classList.contains('is-over')).toBe(income===0)
  fireEvent.click(within(screen.getByRole('region',{name:'Income'})).getByRole('button',{name:'Edit income'}))
  expect(screen.getByRole('dialog',{name:/^Income, /})).toBeInTheDocument()
})

it('shows mobile items under category groups and filters them by owner',()=>{
  vi.stubGlobal('matchMedia',vi.fn().mockReturnValue({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()}))
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  initial.budget.categories.push({id:'other',name:'Other'})
  initial.budget.snapshots[month]={items:[
    {id:'food',name:'Groceries',categoryId:'bills',destination:{kind:'pot',potId:'p1'},entryAmountPence:12000,amountPence:12000,frequency:'monthly',funding:'equal'},
    {id:'home',name:'Mortgage',categoryId:'bills',destination:{kind:'account',accountId:'a2'},entryAmountPence:80000,amountPence:80000,frequency:'monthly',funding:'equal'},
  ]}
  render(<SeededHarness initial={initial}/>)
  const table=screen.getByRole('table',{name:'Budget items by category'})
  expect(table.querySelectorAll('.plan-group')).toHaveLength(1)
  expect(within(table).getByRole('button',{name:'Bills, 2 items, £920.00, 100.0% of plan'})).toBeVisible()
  expandAll()
  expect(within(table).getByRole('button',{name:'Groceries'})).toBeVisible()
  expect(within(table).getByRole('button',{name:'Mortgage'})).toBeVisible()
  filterBy('Owner','Immy')
  expect(within(table).queryByRole('button',{name:'Groceries'})).not.toBeInTheDocument()
  expect(within(table).getByRole('button',{name:'Mortgage'})).toBeVisible()
  filterBy('Category','other')
  expect(screen.getByText(/No items match/)).toBeVisible()
})

it('keeps month options keyboard focus contained and preserves a budget when removal is cancelled',()=>{
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  initial.budget.snapshots[month]={items:[]}
  render(<SeededHarness initial={initial}/>)
  const trigger=screen.getByRole('button',{name:'Plan options'})
  trigger.focus();fireEvent.click(trigger)
  const dialog=screen.getByRole('dialog',{name:'Plan options'})
  const close=within(dialog).getByRole('button',{name:'Close'}),remove=within(dialog).getByRole('button',{name:/^(Go back to|Clear) the .* budget$/})
  expect(close).toHaveFocus()
  fireEvent.keyDown(close,{key:'Tab',shiftKey:true})
  expect(remove).toHaveFocus()
  fireEvent.keyDown(remove,{key:'Tab'})
  expect(close).toHaveFocus()
  fireEvent.click(remove)
  fireEvent.click(within(screen.getByRole('dialog',{name:/budget\?$/})).getByRole('button',{name:'Cancel'}))
  expect(savedBudget().snapshots[month]).toBeDefined()
  expect(screen.queryByRole('dialog',{name:'Plan options'})).not.toBeInTheDocument()
  expect(trigger).toHaveFocus()
})

it('sends Plan options’ income and accounts entries to Settings',()=>{
  render(<SeededHarness initial={seededDocument()}/>)
  openSettings.mockClear()
  const trigger=screen.getByRole('button',{name:'Plan options'})
  fireEvent.click(trigger)
  let dialog=screen.getByRole('dialog',{name:'Plan options'})
  expect(within(dialog).queryByRole('button',{name:/^(Go back to|Clear) the/})).not.toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button',{name:'Edit income'}))
  expect(screen.queryByRole('dialog',{name:'Plan options'})).not.toBeInTheDocument()
  // Income is on Plan now (C3): its sheet opens here, not Settings.
  fireEvent.click(within(screen.getByRole('dialog',{name:/^Income, /})).getByRole('button',{name:'Done'}))
  expect(openSettings).not.toHaveBeenCalledWith('income')
  fireEvent.click(trigger)
  dialog=screen.getByRole('dialog',{name:'Plan options'})
  fireEvent.click(within(dialog).getByRole('button',{name:'Accounts & pots'}))
  expect(openSettings).toHaveBeenLastCalledWith('accounts')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('preserves month, search and owner when switching views',()=>{
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  initial.budget.snapshots[month]={items:[{id:'bill',name:'Bill',categoryId:'bills',destination:{kind:'pot',potId:'p1'},entryAmountPence:1000,amountPence:1000,frequency:'monthly',funding:'equal'}]}
  const {rerender}=render(<SeededHarness initial={initial}/>)
  fireEvent.click(screen.getByRole('button',{name:'Next month'}))
  const selectedMonth=document.querySelector('.budget-v3-month>button:nth-child(2)')!.textContent
  fireEvent.change(screen.getByPlaceholderText('Search items'),{target:{value:'Bill'}})
  filterBy('Owner','Nick')
  rerender(<SeededHarness initial={initial} view="month"/>)
  expect(screen.getAllByRole('heading',{level:1})[0]).toHaveTextContent(/^Spending · /)
  rerender(<SeededHarness initial={initial}/>)
  expect(screen.getByPlaceholderText('Search items')).toHaveValue('Bill')
  expect(filterValue('Owner')).toBe('Nick')
  expect(document.querySelector('.budget-v3-month>button:nth-child(2)')).toHaveTextContent(selectedMonth!)
})

it('identifies inherited months and hides going back in Plan', () => {
  render(<MonthRulesHarness/>)
  expect(screen.getByText('Carried over from November')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^(Go back to|Clear) the/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'December 2026' }))
  expect(within(screen.getByRole('dialog', { name: 'Choose budget month' })).queryByRole('button', { name: /^(Go back to|Clear) the/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getAllByRole('button', { name: 'December 2026' })[0]!)
  fireEvent.click(screen.getByRole('button', { name: 'Plan options' }))
  const dialog = screen.getByRole('dialog', { name: 'Plan options' })
  expect(dialog).not.toHaveTextContent('Budget edits apply')
  expect(within(dialog).queryByRole('button', { name: /^(Go back to|Clear) the/ })).not.toBeInTheDocument()
})

it('says nothing under the month when it has its own budget, and offers going back from the month picker', () => {
  render(<MonthRulesHarness month="2027-03"/>)
  expect(screen.queryByText(/^Carried over from/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Budget set|Income updated/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'March 2027' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Choose budget month' })).getByRole('button', { name: 'Go back to the November 2026 budget' }))
  expect(screen.queryByRole('dialog', { name: 'Choose budget month' })).not.toBeInTheDocument()
  const dialog = screen.getByRole('dialog', { name: 'Go back to the November 2026 budget?' })
  expect(dialog).toHaveTextContent('will use the budget from November 2026.')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Go back to the November 2026 budget' }))
  expect(savedBudget().snapshots['2027-03']).toBeUndefined()
  expect(savedBudget().snapshots['2026-11']).toBeDefined()
})

it('shows scope before full and inline edits and preserves later saved budgets', () => {
  render(<MonthRulesHarness/>)
  fireEvent.change(screen.getByPlaceholderText('Search items'), { target: { value: 'Rent' } })
  fireEvent.click(screen.getByRole('button', { name: 'Rent' }))
  const form = screen.getByRole('dialog', { name: 'Edit item' })
  expect(form).toHaveTextContent('Changes apply: December 2026–February 2027.')
  fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit amount for Rent' }))
  const amount = screen.getByRole('textbox', { name: 'Monthly amount for Rent' })
  expect(amount).toHaveAccessibleDescription('Changes December 2026–February 2027')
  fireEvent.change(amount, { target: { value: '120' } })
  fireEvent.click(within(screen.getByRole('form', { name: 'Quick edit amount for Rent' })).getByRole('button', { name: 'Save' }))
  expect(savedBudget().snapshots['2026-12']?.items[0]?.amountPence).toBe(12000)
  expect(savedBudget().snapshots['2026-11']?.items[0]?.amountPence).toBe(10000)
  expect(savedBudget().snapshots['2027-03']?.items[0]?.amountPence).toBe(10000)
})

it('confirms the exact item-removal range', () => {
  desktop()
  render(<MonthRulesHarness/>)
  fireEvent.change(screen.getByPlaceholderText('Search items'), { target: { value: 'Rent' } })
  fireEvent.click(screen.getByLabelText('More actions for Rent'))
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
  const dialog = screen.getByRole('dialog', { name: 'Remove Rent?' })
  expect(dialog).toHaveTextContent('Changes apply: December 2026–February 2027.')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove item' }))
  expect(savedBudget().snapshots['2026-12']?.items).toEqual([])
  expect(savedBudget().snapshots['2027-03']?.items).toHaveLength(1)
})

it('explains what replaces a cleared budget, including when there is no previous budget', () => {
  render(<MonthRulesHarness month="2026-11"/>)
  fireEvent.click(screen.getByRole('button', { name: 'Plan options' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Plan options' })).getByRole('button', { name: 'Clear the November 2026 budget' }))
  const dialog = screen.getByRole('dialog', { name: 'Clear the November 2026 budget?' })
  expect(dialog).toHaveTextContent('November 2026–February 2027 will use no budget.')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Clear the November 2026 budget' }))
  expect(savedBudget().snapshots['2026-11']).toBeUndefined()
  expect(savedBudget().snapshots['2027-03']?.items).toHaveLength(1)
})

it('shows the balance change of a removal directly above its confirm button', () => {
  desktop()
  render(<MonthRulesHarness/>)
  fireEvent.change(screen.getByPlaceholderText('Search items'), { target: { value: 'Rent' } })
  fireEvent.click(screen.getByLabelText('More actions for Rent'))
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
  const dialog = screen.getByRole('dialog', { name: 'Remove Rent?' })
  const impact = within(dialog).getByRole('region', { name: 'Impact preview' })
  expect(impact).toHaveTextContent('Before removing')
  expect(impact).toHaveTextContent('Changes apply: December 2026–February 2027.')
  expect(impact).toHaveTextContent('£2,000.00 unassigned → £2,100.00 unassigned')
  expect(impact.compareDocumentPosition(within(dialog).getByRole('button', { name: 'Remove item' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('shows the balance change of clearing a month budget', () => {
  render(<MonthRulesHarness month="2026-11"/>)
  fireEvent.click(screen.getByRole('button', { name: 'Plan options' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Plan options' })).getByRole('button', { name: 'Clear the November 2026 budget' }))
  const dialog = screen.getByRole('dialog', { name: 'Clear the November 2026 budget?' })
  const impact = within(dialog).getByRole('region', { name: 'Impact preview' })
  expect(impact).toHaveTextContent('November 2026–February 2027 will use no budget.')
  expect(impact).toHaveTextContent('£2,000.00 unassigned → £2,100.00 unassigned')
})

it('puts the full editor’s scope and impact in the footer, directly above Save', () => {
  render(<MonthRulesHarness/>)
  fireEvent.change(screen.getByPlaceholderText('Search items'), { target: { value: 'Rent' } })
  fireEvent.click(screen.getByRole('button', { name: 'Rent' }))
  const form = screen.getByRole('dialog', { name: 'Edit item' })
  const body = form.querySelector<HTMLElement>('.sheet-body')!, footer = form.querySelector<HTMLElement>('.sheet-footer')!
  expect(body).not.toHaveTextContent('Changes apply')
  expect(footer).toHaveTextContent('Changes apply: December 2026–February 2027.')
  expect(footer).not.toHaveTextContent('1 item')
  fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: '150' } })
  const impact = within(footer).getByRole('region', { name: 'Impact preview' })
  expect(impact).toHaveTextContent('£2,000.00 unassigned → £1,950.00 unassigned')
  expect(within(body).queryByRole('region', { name: 'Impact preview' })).not.toBeInTheDocument()
  expect(impact.compareDocumentPosition(within(footer).getByRole('button', { name: 'Save item' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('distinguishes an inherited empty snapshot from a missing budget', () => {
  const initial = monthRulesDocument()
  initial.budget.snapshots['2026-11'] = { items: [] }
  render(<MonthRulesHarness initial={initial}/>)
  expect(screen.getByText(/This budget has no items yet\./)).toBeVisible()
  expect(screen.queryByText('There is no budget for this month yet.')).not.toBeInTheDocument()
})

it('does not create a new budget boundary when an inherited amount is left unchanged', () => {
  render(<MonthRulesHarness/>)
  fireEvent.change(screen.getByPlaceholderText('Search items'), { target: { value: 'Rent' } })
  fireEvent.click(screen.getByRole('button', { name: 'Edit amount for Rent' }))
  fireEvent.blur(screen.getByRole('textbox', { name: 'Monthly amount for Rent' }))
  expect(Object.keys(savedBudget().snapshots)).toEqual(['2026-11', '2027-03'])
})

it('keeps the budget actions in the ⋯ menu, and Month gets neither the meter, the ⋯ nor Add item', () => {
  const { unmount } = render(<SeededHarness initial={seededDocument()}/>)
  const toolbar = document.querySelector<HTMLElement>('.budget-page-titlebar .budget-desktop-toolbar')!
  expect(within(toolbar).getByRole('button', { name: 'Add item' })).toBeInTheDocument()
  expect(within(toolbar).queryByRole('menuitem')).not.toBeInTheDocument()
  fireEvent.click(within(toolbar).getByRole('button', { name: 'More budget options' }))
  expect(within(toolbar).getByRole('menu').textContent).toBe('Edit incomeAccounts & pots')
  fireEvent.keyDown(within(toolbar).getByRole('menu'), { key: 'Escape' })
  expect(within(toolbar).queryByRole('menu')).not.toBeInTheDocument()
  expect(within(toolbar).getByRole('button', { name: 'More budget options' })).toHaveFocus()
  fireEvent.click(within(toolbar).getByRole('button', { name: 'More budget options' }))
  openSettings.mockClear()
  fireEvent.click(within(toolbar).getByRole('menuitem', { name: 'Accounts & pots' }))
  expect(openSettings).toHaveBeenCalledWith('accounts')
  expect(screen.getByRole('region', { name: 'Plan summary' })).toBeInTheDocument()
  unmount()
  render(<SeededHarness initial={seededDocument()} view="month"/>)
  expect(document.querySelector('.budget-page-titlebar')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Add item' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'More budget options' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'More Spending options' }))
  expect(screen.getByRole('menuitem', { name: 'Check pots' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Plan summary' })).not.toBeInTheDocument()
})

it('puts the budget actions in Plan’s ⋯ sheet on phones; save status and the account are on the app header’s account button', () => {
  render(<PlanScreen document={seededDocument()} setDocument={vi.fn()} saveStatus="Saving…"/>)
  const trigger = screen.getByRole('button', { name: 'Plan options' })
  expect(trigger.textContent).toBe('')
  fireEvent.click(trigger)
  const sheet = screen.getByRole('dialog', { name: 'Plan options' })
  expect(within(sheet).getAllByRole('button').map(button => button.textContent).filter(Boolean)).toEqual(['Edit income', 'Accounts & pots'])
  expect(within(sheet).queryByText('Saving…')).not.toBeInTheDocument()
})

it('moves the month and ⋯ into the app header on phones', () => {
  const slot = document.createElement('div')
  slot.id = 'mobile-header-page-slot'
  document.body.append(slot)
  try {
    render(<SeededHarness initial={seededDocument()}/>)
    expect(within(slot).getByRole('button', { name: 'Previous month' })).toBeInTheDocument()
    expect(within(slot).getByRole('button', { name: 'Plan options' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Previous month' })).toHaveLength(1)
  } finally { slot.remove() }
})

it('says each person’s spare or over, and opens your own items on a phone, never another person’s (§1.6)',()=>{
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  const other=initial.household.adults[1]!
  initial.budget.incomeSources=[{id:'nick-job',personId:'nick',name:'Job',type:'employment',baseAmountPence:300000,changes:{}},{id:'other-job',personId:other.id,name:'Job',type:'employment',baseAmountPence:100000,changes:{}}]
  initial.budget.snapshots[month]={items:[{id:'bill',name:'Bill',categoryId:'bills',destination:{kind:'account',accountId:'a1'},entryAmountPence:150000,amountPence:150000,frequency:'monthly',funding:'single',singleFunderId:'nick'},{id:'treat',name:'Treats',categoryId:'bills',destination:{kind:'account',accountId:'a1'},entryAmountPence:400000,amountPence:400000,frequency:'monthly',funding:'single',singleFunderId:'nick'}]}
  localStorage.setItem('north.transferPerson',other.id)
  const view=render(<SeededHarness initial={initial}/>)
  let answer=screen.getByRole('region',{name:'Plan’s answer'})
  expect(answer).toHaveTextContent(`is £1,500.00 more than your pay${other.name} £1,000.00 to spare · Nick £2,500.00 over`)
  // On the other person's phone: no "Nick's items".
  expect(within(answer).queryByRole('button',{name:/items/})).not.toBeInTheDocument()
  view.unmount()
  localStorage.setItem('north.transferPerson','nick')
  render(<SeededHarness initial={initial}/>)
  answer=screen.getByRole('region',{name:'Plan’s answer'})
  fireEvent.click(within(answer).getByRole('button',{name:'Your items'}))
  expect(screen.getByRole('button',{name:/^Remove filter: /})).toBeInTheDocument()
  localStorage.removeItem('north.transferPerson')
})

describe('keyboard lists', () => {
  it('moves through Plan items with J and K, edits the amount with E, and duplicates with D', () => {
    desktop()
    const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
    const item=(id:string,name:string,pence:number)=>({id,name,categoryId:'bills',destination:{kind:'account' as const,accountId:'a1'},entryAmountPence:pence,amountPence:pence,frequency:'monthly' as const,funding:'equal' as const})
    initial.budget.snapshots[month]={items:[item('rent','Rent',10000),item('gas','Gas',5000)]}
    render(<SeededHarness initial={initial}/>)
    const table=screen.getByRole('region',{name:'Budget items'})
    const rows=[...table.querySelectorAll<HTMLElement>('tr[data-list-row]')]
    expect(rows.map(row=>row.tabIndex)).toEqual([0,-1])
    expect(within(rows[0]!).getByRole('button',{name:'Edit amount for Rent'}).tabIndex).toBe(-1)
    rows[0]!.focus()
    fireEvent.keyDown(rows[0]!,{key:'j'})
    expect(rows[1]).toHaveFocus()
    fireEvent.keyDown(rows[1]!,{key:'e'})
    const amount=screen.getByRole('textbox',{name:'Monthly amount for Gas'})
    fireEvent.change(amount,{target:{value:'60'}})
    fireEvent.submit(screen.getByRole('form',{name:'Quick edit amount for Gas'}))
    expect(screen.getByRole('button',{name:'Edit amount for Gas'})).toHaveTextContent('£60.00')
    fireEvent.keyDown(screen.getByRole('button',{name:'Edit amount for Gas'}),{key:'k'})
    expect(table.querySelector('tr[data-list-row]')).toHaveFocus()
    fireEvent.keyDown(document.activeElement!,{key:'d'})
    expect(within(screen.getByRole('dialog',{name:'Add item'})).getByLabelText('Name')).toHaveValue('Rent (copy)')
  })

})
