// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { newBudgetDocument } from '../domain/budgetDocument'
import { budgetDateMarkers } from '../domain/monthlyBudget'
import { Harness, MonthRulesHarness, SeededHarness, addAnother, addItem, createAccountInPicker, desktop, expandAll, goToMonth, fillItem, filterBy, filterValue, monthRulesDocument, openOtherDestination, openSeededEditor, openSettings, savedBudget, seededDocument } from './PlanScreen.testkit'
import { everyItem, itemsIn, setMonth, setMonths } from '../test/months'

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

it('creates an account and its pot with an item in one save',()=>{render(<Harness/>);fireEvent.click(screen.getAllByRole('button',{name:'Add item'})[0]!);const form=screen.getByRole('dialog',{name:'Add item'});fireEvent.change(within(form).getByLabelText('Name'),{target:{value:'Council tax'}});fireEvent.change(within(form).getByLabelText('Amount'),{target:{value:'150'}});fireEvent.change(within(form).getByLabelText('New category'),{target:{value:'Housing'}});createAccountInPicker(form);fireEvent.click(within(form).getByRole('button',{name:'Add a pot'}));fireEvent.change(within(form).getByLabelText('Pot name'),{target:{value:'Bills'}});fireEvent.click(within(form).getByRole('button',{name:'Use new pot'}));fireEvent.click(within(form).getByRole('button',{name:'Add item'}));expect(screen.getByRole('button',{name:'Council tax'})).toBeVisible();expect(document.querySelector('.budget-v3-table')).toHaveTextContent('Bills · Monzo Nick')})

it('searches the account type when its stored name is a custom nickname',()=>{render(<Harness/>);addItem('Groceries','100','Everyday');fireEvent.change(screen.getByLabelText('Search items'),{target:{value:'Current account'}});expect(screen.getByRole('button',{name:'Groceries'})).toBeVisible();expect(document.querySelector('.budget-v3-table')).toHaveTextContent('Everyday')})

it('gives Spending (Month’s content) and Plan one h1 each, naming the screen and the month they share',()=>{
  const initial=seededDocument()
  const {rerender}=render(<SeededHarness initial={initial}/>)
  const month=new Date().toLocaleString('en-GB',{month:'long',year:'numeric'})
  // Spending names the screen, under the shared h1.
  rerender(<SeededHarness initial={initial} view="month"/>)
  expect(screen.getAllByRole('heading',{level:1}).map(heading=>heading.textContent)).toEqual(['Spending'])
  expect(screen.queryByRole('region',{name:'Pots'})).toBeNull()
  rerender(<SeededHarness initial={initial}/>)
  expect(screen.getAllByRole('heading',{level:1}).map(heading=>heading.textContent)).toEqual([`Plan, ${month}`])
  expect(document.querySelector('.page-header')).toBeVisible()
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
  const items = everyItem(savedBudget())
  expect(items).toHaveLength(1)
  expect(items[0]!.destination).toEqual({ kind: 'pot', potId: 'p1' })
  expect(items[0]).toMatchObject({ funding: 'single', singleFunderId: 'nick' })
  expect(savedBudget().pots).toHaveLength(1)
})

it('keeps the saved destination while changing branches and asks to finish or keep it before saving', () => {
  const initial = seededDocument()
  const month = `${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  setMonth(initial.budget, month, [{ id: 'item1', name: 'Groceries', categoryId: 'bills', destination: { kind: 'pot', potId: 'p1' }, entryAmountPence: 12000, amountPence: 12000, frequency: 'monthly', funding: 'equal' }])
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
  fireEvent.click(within(form).getByRole('button', { name: 'The account itself' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Save item' }))
  expect(itemsIn(savedBudget(), month)[0]!.destination).toEqual({ kind: 'account', accountId: 'a2' })
  expect(itemsIn(savedBudget(), month)[0]!.funding).toBe('equal')
})

it('does not persist a staged account or pot when the item is cancelled', () => {
  render(<SeededHarness initial={seededDocument()}/>)
  fireEvent.click(screen.getAllByRole('button', { name: 'Add item' })[0]!)
  const form = screen.getByRole('dialog', { name: 'Add item' })
  createAccountInPicker(form, 'Nick', 'Starling')
  fireEvent.click(within(form).getByRole('button', { name: 'Add a pot' }))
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
  fireEvent.click(within(form).getByRole('button', { name: 'Add a pot' }))
  fireEvent.change(within(form).getByLabelText('Pot name'), { target: { value: ' Fuel ' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Use new pot' }))
  expect(savedBudget().pots).toHaveLength(1)
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  expect(savedBudget().pots).toHaveLength(2)
  expect(savedBudget().pots[1]!.name).toBe('Fuel')
  expect(savedBudget().pots[1]!.accountId).toBe('a1')
  expect(everyItem(savedBudget())[0]!.destination).toEqual({ kind: 'pot', potId: savedBudget().pots[1]!.id })
})

it('prioritises name, amount, where it goes, then category and funding in the single-item editor', () => {
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  setMonth(initial.budget, month, [{id:'item1',name:'Groceries',categoryId:'bills',destination:{kind:'account',accountId:'a1'},entryAmountPence:12000,amountPence:12000,frequency:'monthly',funding:'equal'}])
  render(<SeededHarness initial={initial}/>)
  fireEvent.change(screen.getByLabelText('Search items'),{target:{value:'Groceries'}})
  fireEvent.click(screen.getByRole('button',{name:'Groceries'}))
  const form=screen.getByRole('dialog',{name:'Edit item'})
  expect(within(form).getByLabelText('Name')).toHaveValue('Groceries')
  expect(within(form).getByLabelText('Amount')).toHaveValue('120.00')
  expect(within(form).getByLabelText('Every')).toHaveValue('monthly')
  // The item's own destination is the pressed choice; Somewhere else opens the full picker.
  expect(within(form).getByRole('button',{name:'Monzo Nick'})).toHaveAttribute('aria-pressed','true')
  expect(within(form).getByRole('button',{name:'Somewhere else'})).toHaveAttribute('aria-expanded','false')
  expect(within(form).getByLabelText('Category')).toHaveValue('bills')
  expect(within(form).getByLabelText('Funding')).toHaveValue('equal')
  const order=[...form.querySelectorAll('input,select,button.pot-option')].map(element=>element.getAttribute('aria-label')??element.closest('label')?.firstChild?.textContent??element.textContent)
  expect(order.slice(0,6)).toEqual(['Name','Amount','Every','Monzo Nick','Category','Funding'])
  expect(form).not.toHaveTextContent('Destination')
})

it('adds one item and starts another, keeping where it goes, the category and the funding', () => {
  const initial = newBudgetDocument()
  initial.household = seededDocument().household
  render(<SeededHarness initial={initial}/>)
  fireEvent.click(screen.getAllByRole('button', { name: 'Add item' })[0]!)
  const form = screen.getByRole('dialog', { name: 'Add item' })
  // A first run has no accounts: Goes to offers only Add an account.
  expect(form.querySelector('.pot-option')).toBeNull()
  expect(within(form).getByRole('button', { name: 'Add an account' })).toHaveAttribute('aria-expanded', 'false')
  fireEvent.change(within(form).getByLabelText('New category'), { target: { value: 'Subscriptions' } })
  createAccountInPicker(form)
  fireEvent.click(within(form).getByRole('button', { name: 'Add a pot' }))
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
  const items = everyItem(budget)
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
  expect(everyItem(savedBudget())).toEqual([])
  fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: '20' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  expect(everyItem(savedBudget())).toHaveLength(1)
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
  expect(everyItem(savedBudget())[0]).toMatchObject({ funding: 'custom', customShares: { nick: 1, immy: 2 } })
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
  expect(everyItem(savedBudget())).toEqual([])
})

it('protects unfinished inline destination details and traps Tab within the dialog', () => {
  render(<SeededHarness initial={seededDocument()}/>)
  fireEvent.click(screen.getAllByRole('button', { name: 'Add item' })[0]!)
  const form = screen.getByRole('dialog', { name: 'Add item' })
  openOtherDestination(form);fireEvent.click(within(form).getByRole('button', { name: 'Nick' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Add an account' }))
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
  fireEvent.click(within(form).getByRole('button', { name: 'The account itself' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  const items = everyItem(savedBudget())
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
  fireEvent.click(within(form).getByRole('button', { name: 'The account itself' }))
  expect(within(form).getByLabelText('Funding')).toHaveValue('single')
  expect(within(form).getByLabelText('Person')).toHaveValue('immy')
  addAnother(form)
  fillItem(form, 'Another personal bill', '10')
  expect(within(form).getByLabelText('Funding')).toHaveValue('single')
  expect(within(form).getByLabelText('Person')).toHaveValue('immy')
  fireEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  const items = everyItem(savedBudget())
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
    fireEvent.click(within(form).getByRole('button', { name: 'The account itself' }))
  }
  const toNick = () => {
    openOtherDestination(form)
    fireEvent.click(within(form).getByRole('button', { name: 'Owners' }))
    fireEvent.click(within(form).getByRole('button', { name: 'Nick' }))
    fireEvent.click(within(form).getByRole('button', { name: 'Monzo · Current account' }))
    fireEvent.click(within(form).getByRole('button', { name: 'The account itself' }))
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
  // A phone pins no group heading (PlanPhone.test.tsx).
  desktop()
  const initial=seededDocument()
  const month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  initial.budget.categories.push({id:'other',name:'Other'})
  setMonth(initial.budget, month, [
    {id:'sticky-item',name:'Groceries',categoryId:'bills',destination:{kind:'pot',potId:'p1'},entryAmountPence:12000,amountPence:12000,frequency:'monthly',funding:'equal'},
    {id:'other-item',name:'Gifts',categoryId:'other',destination:{kind:'pot',potId:'p1'},entryAmountPence:3000,amountPence:3000,frequency:'monthly',funding:'equal'},
  ])
  render(<SeededHarness initial={initial}/>)
  // Gifts' group starts closed, as a phone's would.
  fireEvent.click(screen.getByRole('button',{name:/^Other,/}))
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
  const sticky=within(wrap.querySelector<HTMLElement>('.plan-sticky-band')!).getByRole('button',{name:/^Bills,/})
  sticky.focus()
  billsTop=140
  fireEvent.scroll(wrap)
  await waitFor(()=>expect(sticky).not.toBeInTheDocument())
  expect(within(bills!).getByRole('button',{name:/^Bills,/})).toHaveFocus()
  // A closed group is one row: its heading does not stick.
  billsTop=40;otherTop=120
  fireEvent.scroll(wrap)
  await waitFor(()=>expect(wrap.querySelector('.plan-sticky-band')).not.toBeInTheDocument())
  fireEvent.change(screen.getByLabelText('Search items'),{target:{value:'Groceries'}})
  expect(document.querySelector('.month-figure')).toHaveTextContent('1 item, £120.00 a month')
  fireEvent.change(screen.getByLabelText('Search items'),{target:{value:'no match'}})
  expect(screen.getByText(/No items match/)).toBeVisible()
  // No filter is set, so the empty state doesn't talk about filters.
  expect(screen.queryByText(/Within the current filters/)).not.toBeInTheDocument()
  // The search field's own Clear search is the way out.
  expect(screen.getByRole('button',{name:'Clear search'})).toBeVisible()
  expect(screen.queryByRole('button',{name:'Clear filters'})).not.toBeInTheDocument()
  expect(document.querySelector('.budget-v3-sticky-context')).not.toBeInTheDocument()
})

it.each([
  {income:2000,text:'£10.00 to spare'},
  {income:1000,text:'£0.00 to spare'},
  {income:0,text:'£10.00 over your pay'},
])('leads Plan with its answer: $text',({income,text})=>{
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  initial.budget.incomeSources=[{id:'job',personId:'nick',name:'Job',type:'employment',baseAmountPence:income,changes:{}}]
  setMonth(initial.budget, month, [{id:'bill',name:'Bill',categoryId:'bills',destination:{kind:'account',accountId:'a1'},entryAmountPence:1000,amountPence:1000,frequency:'monthly',funding:'single',singleFunderId:'nick'}])
  render(<SeededHarness initial={initial}/>)
  const status=document.querySelector('.section-head .status')!
  expect(status).toHaveTextContent(text)
  // The attention colour only when over.
  expect(status.classList.contains('status--attention')).toBe(income===0)
  fireEvent.click(screen.getAllByRole('button',{name:'Change'})[0]!)
  expect(screen.getByRole('dialog',{name:/^Income, /})).toBeInTheDocument()
})

it('shows mobile items under category groups and filters them by owner',()=>{
  vi.stubGlobal('matchMedia',vi.fn().mockReturnValue({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()}))
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  initial.budget.categories.push({id:'other',name:'Other'})
  setMonth(initial.budget, month, [
    {id:'food',name:'Groceries',categoryId:'bills',destination:{kind:'pot',potId:'p1'},entryAmountPence:12000,amountPence:12000,frequency:'monthly',funding:'equal'},
    {id:'home',name:'Mortgage',categoryId:'bills',destination:{kind:'account',accountId:'a2'},entryAmountPence:80000,amountPence:80000,frequency:'monthly',funding:'equal'},
  ])
  render(<SeededHarness initial={initial}/>)
  const table=screen.getByRole('table',{name:'Budget items by category'})
  expect(table.querySelectorAll('.plan-group')).toHaveLength(1)
  expect(within(table).getByRole('button',{name:'Bills, 2 items, £920.00'})).toBeVisible()
  expandAll()
  expect(within(table).getByRole('button',{name:'Groceries'})).toBeVisible()
  expect(within(table).getByRole('button',{name:'Mortgage'})).toBeVisible()
  filterBy('Owner','Immy')
  expect(within(table).queryByRole('button',{name:'Groceries'})).not.toBeInTheDocument()
  expect(within(table).getByRole('button',{name:'Mortgage'})).toBeVisible()
  filterBy('Category','other')
  expect(screen.getByText(/No items match/)).toBeVisible()
  expect(screen.getByText(/Within this destination and the Owner and Category filters/)).toBeVisible()
  expect(screen.getByRole('button',{name:'Clear filters'})).toBeVisible()
})

it('keeps income editing on Plan without a page overflow menu',()=>{
  render(<SeededHarness initial={seededDocument()}/>)
  openSettings.mockClear()
  expect(screen.queryByRole('button',{name:/more|⋯/i})).not.toBeInTheDocument()
  fireEvent.click(screen.getAllByRole('button',{name:'Add income'})[0]!)
  fireEvent.click(within(screen.getByRole('dialog',{name:/^Income, /})).getByRole('button',{name:'Done'}))
  expect(openSettings).not.toHaveBeenCalledWith('income')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('preserves month, search and owner when switching views',()=>{
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  setMonth(initial.budget, month, [{id:'bill',name:'Bill',categoryId:'bills',destination:{kind:'pot',potId:'p1'},entryAmountPence:1000,amountPence:1000,frequency:'monthly',funding:'equal'}])
  const {rerender}=render(<SeededHarness initial={initial}/>)
  goToMonth('March',1)
  const selectedMonth=document.querySelector('.month-heading')!.textContent
  fireEvent.change(screen.getByLabelText('Search items'),{target:{value:'Bill'}})
  filterBy('Owner','Nick')
  rerender(<SeededHarness initial={initial} view="month"/>)
  expect(screen.getAllByRole('heading',{level:1})[0]).toHaveTextContent(/^Spending$/)
  rerender(<SeededHarness initial={initial}/>)
  expect(screen.getByLabelText('Search items')).toHaveValue('Bill')
  expect(filterValue('Owner')).toBe('Nick')
  expect(document.querySelector('.month-heading')).toHaveTextContent(selectedMonth!)
})

it('says which month a plan is carried over from', () => {
  render(<MonthRulesHarness/>)
  expect(screen.getByText('Plan carried over from November')).toBeInTheDocument()
})

it('offers no way back to an earlier budget, in a month with changes or without', () => {
  render(<MonthRulesHarness month="2027-03"/>)
  expect(screen.queryByText(/carried over from/i)).not.toBeInTheDocument()
  expect(screen.queryByText(/Budget set|Income updated/)).not.toBeInTheDocument()
  fireEvent.click(document.querySelector<HTMLElement>('.month-heading button')!)
  const picker = screen.getByRole('dialog', { name: 'Choose a month' })
  expect(within(picker).getByRole('button', { name: /^March 2027.*plan changed/ })).toBeInTheDocument()
  expect(within(picker).queryByRole('button', { name: /^(Go back to|Clear) the/ })).not.toBeInTheDocument()
})

it('shows scope before full and inline edits and keeps the item’s own later price', () => {
  render(<MonthRulesHarness/>)
  fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'Rent' } })
  fireEvent.click(screen.getByRole('button', { name: 'Rent' }))
  const form = screen.getByRole('dialog', { name: 'Edit item' })
  expect(form).toHaveTextContent('From December 2026 · no change to December')
  fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: '120' } })
  expect(form).toHaveTextContent('Changes apply: December 2026–February 2027.')
  fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit amount for Rent' }))
  const amount = screen.getByRole('textbox', { name: 'Monthly amount for Rent' })
  expect(amount).toHaveAccessibleDescription('Changes December 2026–February 2027')
  fireEvent.change(amount, { target: { value: '120' } })
  fireEvent.click(within(screen.getByRole('form', { name: 'Quick edit amount for Rent' })).getByRole('button', { name: 'Save' }))
  expect(itemsIn(savedBudget(), '2026-12')[0]?.amountPence).toBe(12000)
  expect(itemsIn(savedBudget(), '2026-11')[0]?.amountPence).toBe(10000)
  expect(itemsIn(savedBudget(), '2027-03')[0]?.amountPence).toBe(11000)
})

describe('how long an edit lasts', () => {
  /** Energy never changes. Film club goes up in June. */
  function energyAndFilm() {
    const initial = monthRulesDocument()
    const energy = { ...itemsIn(initial.budget, '2026-12')[0]!, id: 'energy', name: 'Energy' }
    const film = { ...energy, id: 'film', name: 'Film club', entryAmountPence: 299, amountPence: 299 }
    initial.budget.pots.push({ id: 'p2', name: 'Fun', accountId: 'a1' })
    setMonths(initial.budget, { '2026-11': [energy, film], '2027-06': [energy, { ...film, entryAmountPence: 899, amountPence: 899 }] })
    return initial
  }
  const open = (name: string) => {
    render(<MonthRulesHarness initial={energyAndFilm()} month="2027-01"/>)
    expandAll()
    fireEvent.click(screen.getByRole('button', { name }))
    return screen.getByRole('dialog', { name: 'Edit item' })
  }
  const footer = (form: HTMLElement) => form.querySelector('.sheet-footer')!
  const quickEdit = (name: string, amount: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Edit amount for ${name}` }))
    const input = screen.getByRole('textbox', { name: `Monthly amount for ${name}` })
    fireEvent.change(input, { target: { value: amount } })
    return input
  }

  it('runs energy’s price on past a month where only Film club changes', () => {
    const form = open('Energy')
    fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: '165' } })
    expect(footer(form)).toHaveTextContent('From January 2027')
    expect(footer(form)).not.toHaveTextContent('Changes apply')
  })
  it('stops Film club’s price at its own next price', () => {
    const form = open('Film club')
    fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: '3.99' } })
    expect(footer(form)).toHaveTextContent('Changes apply: January 2027–May 2027.')
  })
  it('runs Film club’s new name on past its next price', () => {
    const form = open('Film club')
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Film night' } })
    expect(footer(form)).toHaveTextContent('From January 2027')
    expect(footer(form)).not.toHaveTextContent('Changes apply')
  })
  it('says the same beside the amount in the list', () => {
    render(<MonthRulesHarness initial={energyAndFilm()} month="2027-01"/>)
    expandAll()
    expect(quickEdit('Energy', '165')).toHaveAccessibleDescription('Changes January 2027 onward')
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Monthly amount for Energy' }), { key: 'Escape' })
    expect(quickEdit('Film club', '3.99')).toHaveAccessibleDescription('Changes January 2027–May 2027')
  })
  it('names the later price a removal takes with it, from the editor too', () => {
    const form = open('Film club')
    fireEvent.click(within(form).getByRole('button', { name: 'Remove item' }))
    const dialog = screen.getByRole('dialog', { name: 'Remove Film club?' })
    expect(dialog).toHaveTextContent('From January 2027: ')
    expect(dialog).toHaveTextContent('This also removes the change to £8.99 in June 2027.')
  })
})

it('says a removal runs on, and what it takes with it', () => {
  desktop()
  render(<MonthRulesHarness/>)
  fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'Rent' } })
  fireEvent.click(screen.getByLabelText('More actions for Rent'))
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
  const dialog = screen.getByRole('dialog', { name: 'Remove Rent?' })
  expect(dialog).toHaveTextContent('From December 2026: ')
  expect(dialog).toHaveTextContent('This also removes the change to £110.00 in March 2027.')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove item' }))
  expect(itemsIn(savedBudget(), '2026-12')).toEqual([])
  expect(itemsIn(savedBudget(), '2027-03')).toEqual([])
})

it('shows the balance change of a removal directly above its confirm button', () => {
  desktop()
  render(<MonthRulesHarness/>)
  fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'Rent' } })
  fireEvent.click(screen.getByLabelText('More actions for Rent'))
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
  const dialog = screen.getByRole('dialog', { name: 'Remove Rent?' })
  const impact = within(dialog).getByRole('region', { name: 'Impact preview' })
  expect(impact).toHaveTextContent('From December 2026: ')
  expect(impact).toHaveTextContent('£2,000.00 to spare → £2,100.00 to spare')
  expect(impact.compareDocumentPosition(within(dialog).getByRole('button', { name: 'Remove item' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('puts the full editor’s scope and impact in the footer, directly above Save', () => {
  render(<MonthRulesHarness/>)
  fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'Rent' } })
  fireEvent.click(screen.getByRole('button', { name: 'Rent' }))
  const form = screen.getByRole('dialog', { name: 'Edit item' })
  const body = form.querySelector<HTMLElement>('.sheet-body')!, footer = form.querySelector<HTMLElement>('.sheet-footer')!
  expect(body).not.toHaveTextContent('Changes apply')
  expect(footer).toHaveTextContent('From December 2026 · no change to December')
  expect(footer).not.toHaveTextContent('1 item')
  fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: '150' } })
  expect(footer).toHaveTextContent('Changes apply: December 2026–February 2027.')
  const impact = within(footer).getByRole('region', { name: 'Impact preview' })
  expect(impact).toHaveTextContent('£2,000.00 to spare → £1,950.00 to spare')
  expect(within(body).queryByRole('region', { name: 'Impact preview' })).not.toBeInTheDocument()
  expect(impact.compareDocumentPosition(within(footer).getByRole('button', { name: 'Save item' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('tells a month whose items have all stopped from one with no plan', () => {
  const initial = monthRulesDocument()
  setMonth(initial.budget, '2026-12', [])
  render(<MonthRulesHarness initial={initial}/>)
  expect(screen.getByText('No items for December 2026 yet')).toBeVisible()
  expect(screen.queryByText('No plan for December 2026 yet')).not.toBeInTheDocument()
})

it('adds no date to the plan when an inherited amount is left unchanged', () => {
  render(<MonthRulesHarness/>)
  fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'Rent' } })
  fireEvent.click(screen.getByRole('button', { name: 'Edit amount for Rent' }))
  fireEvent.blur(screen.getByRole('textbox', { name: 'Monthly amount for Rent' }))
  expect(budgetDateMarkers(savedBudget())).toEqual(['2026-11', '2027-03'])
})

it('keeps Plan actions in their sections and has no page header overflow menu', () => {
  render(<SeededHarness initial={seededDocument()}/> )
  const header = document.querySelector<HTMLElement>('.page-header')!
  expect(within(header).getByRole('button', { name: 'Add item' })).toBeInTheDocument()
  expect(within(header).queryByRole('button', { name: /more|⋯/i })).not.toBeInTheDocument()
  const monthName = new Date().toLocaleString('en-GB', { month: 'long' })
  expect(within(screen.getByRole('heading', { level: 2, name: monthName })).getByRole('button')).toHaveAttribute('aria-haspopup', 'dialog')
})

it('says each person’s spare or over, and opens your own items on a phone, never another person’s',()=>{
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  const other=initial.household.adults[1]!
  initial.budget.incomeSources=[{id:'nick-job',personId:'nick',name:'Job',type:'employment',baseAmountPence:300000,changes:{}},{id:'other-job',personId:other.id,name:'Job',type:'employment',baseAmountPence:100000,changes:{}}]
  setMonth(initial.budget, month, [{id:'bill',name:'Bill',categoryId:'bills',destination:{kind:'account',accountId:'a1'},entryAmountPence:150000,amountPence:150000,frequency:'monthly',funding:'single',singleFunderId:'nick'},{id:'treat',name:'Treats',categoryId:'bills',destination:{kind:'account',accountId:'a1'},entryAmountPence:400000,amountPence:400000,frequency:'monthly',funding:'single',singleFunderId:'nick'}])
  localStorage.setItem('north.transferPerson',other.id)
  const view=render(<SeededHarness initial={initial}/>)
  expect(screen.getByText('£1,500.00 over your pay')).toBeVisible()
  // Your own row comes first.
  expect([...document.querySelectorAll('.payday-card .pay-row')].map(row=>`${row.querySelector('.pay-row__name')!.textContent} ${row.querySelector('.pay-row__figure')!.textContent}`)).toEqual([`${other.name} £1,000.00 to spare`,'Nick £2,500.00 over'])
  // On the other person's phone: no "Show Nick's items".
  expect(screen.queryByRole('button',{name:/items$/})).not.toBeInTheDocument()
  view.unmount()
  localStorage.setItem('north.transferPerson','nick')
  render(<SeededHarness initial={initial}/>)
  fireEvent.click(screen.getByRole('button',{name:'Show Nick’s items'}))
  expect(screen.getByRole('button',{name:/^Remove filter: /})).toBeInTheDocument()
  localStorage.removeItem('north.transferPerson')
})
