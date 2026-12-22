// @vitest-environment jsdom
import { act, useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { commitItemBatch } from '../domain/budgetItemDrafts'
import { addIncomeSource, resolveBudget, updateBudgetAtMonth, type BudgetItem } from '../domain/monthlyBudget'
import { setItemPrice } from '../domain/itemPrices'
import { planExample } from '../test/planExample'
import { BudgetItemEditor } from './BudgetItemEditor'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const pot = (potId: string) => ({ kind: 'pot' as const, potId })
const item = (id: string, name: string, pence: number, extra: Partial<BudgetItem> = {}): BudgetItem => ({ id, name, categoryId: 'home', destination: pot('bills'), entryAmountPence: pence, amountPence: pence, frequency: 'monthly', funding: 'proportional', ...extra })
const film = item('film', 'Film club', 1000, { categoryId: 'subs', destination: pot('subs'), bill: { paidBy: 'direct-debit', day: 3 } })

/** £3,000 in and £1,060 out: £1,940 to spare. */
function plan(items: BudgetItem[] = [item('rent', 'Rent', 100000), item('water', 'Water', 5000), film]): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  let budget: BudgetDocument['budget'] = { ...document.budget, categories: [{ id: 'home', name: 'Home' }, { id: 'subs', name: 'Subscriptions' }],
    accounts: [{ id: 'joint', name: 'Current account', provider: 'Monzo', accountTypeId: 'current-account' as const, ownerPersonIds: ['ada', 'ben'] }],
    pots: [{ id: 'subs', name: 'Subscriptions', accountId: 'joint' }, { id: 'bills', name: 'Bills', accountId: 'joint' }] }
  budget = addIncomeSource(budget, '2026-10', { personId: 'ada', name: 'Pay', type: 'employment', baseAmountPence: 200000 })
  budget = addIncomeSource(budget, '2026-10', { personId: 'ben', name: 'Pay', type: 'employment', baseAmountPence: 100000 })
  return { ...document, budget: updateBudgetAtMonth(budget, '2026-10', () => items) }
}

/** The form over a plan it really saves to. `at` reads an item back in a month. */
function open(options: { document?: BudgetDocument; edit?: string; month?: string; name?: string; from?: string; template?: BudgetItem } = {}) {
  const { document = plan(), edit, month = '2026-12', ...props } = options
  let saved = document
  const saves = vi.fn()
  function Page() {
    const [open, setOpen] = useState(true)
    return open ? <BudgetItemEditor document={document} month={month} today="2026-12-08" item={edit ? resolveBudget(document.budget, month).items.find(row => row.id === edit) : undefined} {...props}
      onClose={() => setOpen(false)} onSave={(batch, firstPayment) => {
        const result = commitItemBatch(document, firstPayment?.slice(0, 7) ?? month, batch)
        if ('error' in result) return result.error
        saves()
        saved = result.document
        setOpen(false)
        return undefined
      }}/> : null
  }
  render(<Page/>)
  const at = (when: string, find: string) => resolveBudget(saved.budget, when).items.find(row => row.id === find || row.name === find)
  return { dialog: screen.getByRole('dialog'), saves, at, reminders: () => saved.priceReminders, pence: (find: string, ...months: string[]) => months.map(when => at(when, find)?.entryAmountPence ?? null) }
}
const field = (label: string) => screen.getByLabelText(label)
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } })
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const guess = () => document.querySelector('.guess')?.textContent
const foot = () => document.querySelector('.sheet-footer [role="status"]')?.textContent

it('Now TV at £7.99 is added with a name, a price and one press', () => {
  const { at } = open()
  type('Name', 'Now TV')
  type('Price', '7.99')
  expect(guess()).toBe('Subscriptions · Monzo JointLike Film club · Subscriptions · Income ratioChange')
  expect(foot()).toBe('It fits: £1,940.00 to spare → £1,932.01 to spare this month')
  press('Add item')
  expect(at('2026-12', 'Now TV')).toMatchObject({ entryAmountPence: 799, categoryId: 'subs', destination: pot('subs'), funding: 'proportional', bill: { paidBy: 'direct-debit', day: 8 } })
  expect(at('2026-11', 'Now TV')).toBeUndefined()
})

it('the suggestion follows the name until Change', () => {
  open()
  // Nothing to say why until there's a name.
  expect(guess()).toBe('Bills · Monzo JointHome · Income ratioChange')
  type('Name', 'Pet food')
  expect(guess()).toBe('Bills · Monzo JointWhere most of your items go · Home · Income ratioChange')
  type('Name', 'Pet film')
  expect(guess()).toContain('Like Film club')
  press('Change')
  expect(screen.getByRole('button', { name: 'Subscriptions · Monzo Joint' })).toHaveAttribute('aria-pressed', 'true')
  type('Name', 'Water softener')
  expect(field('Category')).toHaveValue('subs')
})

it('the suggestion names who pays when it’s one person', () => {
  open({ document: plan([item('gym', 'Running club', 2000, { funding: 'single', singleFunderId: 'ben' })]), name: 'Running shoes' })
  expect(guess()).toContain('Like Running club · Home · Ben pays')
})

it('Change offers a new pot, a new category, all five splits and bill details', () => {
  open({ name: 'Now TV' })
  press('Change')
  expect(field('Name').closest('[role="dialog"]')).toContainElement(document.activeElement as HTMLElement)
  press('Somewhere else')
  expect(screen.getByRole('button', { name: 'Add a pot' })).toBeVisible()
  expect(within(field('Category')).getByRole('option', { name: 'Create a category…' })).toBeInTheDocument()
  expect(within(field('Paid for by')).getAllByRole('option').map(option => option.textContent)).toEqual(['Income ratio', 'Equal split', 'One person', 'Fixed amounts', 'Custom split'])
  expect(field('Recurring bill')).toBeChecked()
  expect(field('Comes out on')).toHaveValue('8')
})

it('with nothing to copy, the details are open', () => {
  open({ document: plan([]) })
  expect(guess()).toBeUndefined()
  expect(field('Category')).toBeVisible()
})

it('a yearly bill the pot can’t hold on to opens the details, where it says so', () => {
  const document = plan()
  document.budget.pots = document.budget.pots.map(row => ({ ...row, kind: 'spending' as const }))
  open({ document, name: 'Now TV' })
  expect(guess()).toBeDefined()
  fireEvent.change(field('Every'), { target: { value: 'annually' } })
  expect(guess()).toBeUndefined()
  expect(screen.getByText(/^Bills that renew yearly need/)).toBeVisible()
  expect(field('Renews on')).toHaveValue('8')
  expect(field('Renewal month')).toHaveValue('12')
})

it('a first payment in January starts it in January', () => {
  const { at } = open({ name: 'Now TV' })
  type('Price', '7.99')
  expect(field('First payment')).toHaveValue('2026-12-08')
  type('First payment', '2027-01-31')
  expect(foot()).toBe('It fits: £1,940.00 to spare → £1,932.01 to spare in January')
  press('Add item')
  expect(at('2026-12', 'Now TV')).toBeUndefined()
  expect(at('2027-01', 'Now TV')).toMatchObject({ bill: { day: 'last' } })
})

it('asks for a first payment from this month on', () => {
  const { saves } = open({ name: 'Now TV' })
  type('Price', '7.99')
  for (const [value, says] of [['', 'Choose a date.'], ['2026-11-30', 'Choose a date from 1 December on.']] as const) {
    type('First payment', value)
    press('Add item')
    expect(screen.getByRole('alert')).toHaveTextContent(says)
    expect(field('First payment')).toHaveFocus()
  }
  expect(saves).not.toHaveBeenCalled()
})

it('£7.99, then £2.99 from January, saves both', () => {
  const { pence } = open({ name: 'Now TV' })
  type('Price', '7.99')
  press('Price changes later')
  expect(field('Then')).toHaveFocus()
  type('Then', '2.99')
  expect(field('From')).toHaveValue('2027-01')
  expect(screen.getByText('£7.99 for 1 month, then £2.99.')).toBeVisible()
  press('Add item')
  expect(pence('Now TV', '2026-12', '2027-01', '2028-01')).toEqual([799, 299, 299])
})

it('moving the first payment moves what follows it', () => {
  const { pence } = open({ name: 'Now TV' })
  type('Price', '7.99')
  press('Price changes later')
  type('Then', '2.99')
  type('First payment', '2027-02-10')
  expect(field('From')).toHaveValue('2027-03')
  press('Add item')
  expect(pence('Now TV', '2027-01', '2027-02', '2027-03')).toEqual([null, 799, 299])
})

it('It stops saves an end', () => {
  const { pence } = open({ edit: 'film' })
  press('It stops')
  expect(screen.queryByRole('button', { name: 'It stops' })).not.toBeInTheDocument()
  fireEvent.change(field('From'), { target: { value: '2027-03' } })
  press('Save item')
  expect(pence('film', '2027-02', '2027-03')).toEqual([1000, null])
})

it('a later price can be changed, moved or removed', () => {
  const start = plan(), document = { ...start, budget: setItemPrice(start.budget, 'film', { from: '2027-02', pence: 1200 }) }
  let form = open({ document, edit: 'film' })
  expect(field('Then')).toHaveValue('12.00')
  type('Then', '13')
  fireEvent.change(field('From'), { target: { value: '2027-04' } })
  press('Save item')
  expect(form.pence('film', '2027-02', '2027-04')).toEqual([1000, 1300])
  cleanup()
  form = open({ document, edit: 'film' })
  press('Remove this change')
  expect(screen.getByRole('button', { name: 'Price changes later' })).toHaveFocus()
  press('Save item')
  expect(form.pence('film', '2027-02')).toEqual([1000])
})

it('two later prices can’t share a month, and a blank one is asked for', () => {
  const { saves } = open({ edit: 'film' })
  press('Price changes later')
  type('Then', '12')
  press('Another change')
  const [first, second] = screen.getAllByLabelText('From')
  expect([first, second].map(select => (select as HTMLSelectElement).value)).toEqual(['2027-01', '2027-02'])
  expect(within(second!).queryByRole('option', { name: 'January' })).not.toBeInTheDocument()
  press('Save item')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter £0 or more, like 12.50.')
  expect(screen.getAllByLabelText('Then')[1]).toHaveFocus()
  expect(saves).not.toHaveBeenCalled()
})

it('fixed amounts have one price, so none is offered later', () => {
  open({ document: plan([item('gym', 'Gym', 1000, { funding: 'fixed', contributions: [{ personId: 'ada', amountPence: 1000 }] })]), edit: 'gym' })
  expect(screen.queryByRole('button', { name: 'Price changes later' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'It stops' })).toBeVisible()
})

it('an edit starts now and keeps a later pot change', () => {
  const start = plan(), document = { ...start, budget: updateBudgetAtMonth(start.budget, '2027-02', rows => rows.map(row => row.id === 'film' ? { ...row, destination: pot('bills') } : row)) }
  const { at } = open({ document, edit: 'film' })
  expect(screen.queryByLabelText('First payment')).not.toBeInTheDocument()
  type('Name', 'Film night')
  type('Price', '12')
  press('Save item')
  expect(at('2026-11', 'film')).toMatchObject({ name: 'Film club', entryAmountPence: 1000 })
  expect(at('2026-12', 'film')).toMatchObject({ name: 'Film night', entryAmountPence: 1200, destination: pot('subs') })
  expect(at('2027-02', 'film')).toMatchObject({ name: 'Film night', entryAmountPence: 1200, destination: pot('bills') })
})

it('an item that hasn’t started is edited from its start', () => {
  const start = plan(), document = { ...start, budget: updateBudgetAtMonth(start.budget, '2027-03', rows => [...rows, item('gym', 'Gym', 2000)]) }
  const { pence } = open({ document, edit: 'gym', month: '2027-03' })
  type('Price', '25')
  expect(foot()).toBe('It fits: £1,920.00 to spare → £1,915.00 to spare in March')
  press('Save item')
  expect(pence('gym', '2026-12', '2027-03')).toEqual([null, 2500])
})

it('a link from a later month starts a price change there', () => {
  const { pence } = open({ edit: 'film', from: '2027-03' })
  expect(field('Then')).toHaveValue('10.00')
  expect(field('From')).toHaveValue('2027-03')
  type('Then', '12')
  press('Save item')
  expect(pence('film', '2026-12', '2027-02', '2027-03')).toEqual([1000, 1000, 1200])
})

it('a link from a later month that already has a price change shows that one', () => {
  const start = plan(), document = { ...start, budget: setItemPrice(start.budget, 'film', { from: '2027-03', pence: 1200 }) }
  open({ document, edit: 'film', from: '2027-03' })
  expect(screen.getAllByLabelText('Then')).toHaveLength(1)
})

it('the foot says It fits or Doesn’t fit, before and after', () => {
  open({ edit: 'rent' })
  expect(foot()).toBe('£1,940.00 to spare this month, no change')
  type('Price', '3000')
  expect(foot()).toBe('Doesn’t fit: £1,940.00 to spare → £60.00 over this month')
  type('Price', '')
  expect(foot()).toBe('')
})

it('pressing Add item twice adds one item', () => {
  const { saves } = open({ name: 'Now TV' })
  type('Price', '7.99')
  const button = screen.getByRole('button', { name: 'Add item' })
  act(() => { button.click(); button.click() })
  expect(saves).toHaveBeenCalledTimes(1)
})

it('a problem in the details opens them', () => {
  const document = plan([item('gym', 'Running club', 2000, { funding: 'single', singleFunderId: 'gone' })])
  open({ document, name: 'Running shoes' })
  type('Price', '40')
  press('Add item')
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a household member')
  expect(field('Person')).toHaveFocus()
})

it('the form opens in the panel on desktop and as a dialog on a phone', () => {
  const document = planExample()
  const groceries = resolveBudget(document.budget, '2027-02').items.find(row => row.id === 'groceries')!
  const ui = <><div id="workspace-panel"/><BudgetItemEditor document={document} month="2027-02" today="2027-02-08" item={groceries} onSave={() => undefined} onClose={vi.fn()}/></>
  const { unmount } = render(ui)
  expect(window.document.getElementById('workspace-panel')).not.toContainElement(screen.getByRole('dialog', { name: 'Edit item' }))
  unmount()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }))
  render(ui)
  expect(window.document.getElementById('workspace-panel')).toContainElement(screen.getByRole('dialog', { name: 'Edit item' }))
})

it('a copy of a bill is due on its own first payment’s day, not the copied one’s', () => {
  const { at } = open({ template: film })
  expect(field('First payment')).toHaveValue('2026-12-08')
  press('Add item')
  expect(at('2026-12', 'Film club (copy)')?.bill).toEqual({ paidBy: 'direct-debit', day: 8 })
})

/** Film club, taken on the 3rd, going up in June. */
const rising = () => { const document = plan(); return { ...document, budget: setItemPrice(document.budget, 'film', { from: '2027-06', pence: 1500 }) } }
const tick = () => screen.queryByLabelText('Tell me before it goes up')

it('a new item with a higher price later is ticked, with the day before its payment to cancel by', () => {
  const { reminders, at } = open({ name: 'Now TV' })
  type('Price', '2.99')
  expect(tick()).toBeNull()
  type('First payment', '2026-12-14')
  press('Price changes later')
  type('Then', '1.99')
  expect(tick()).toBeNull()
  type('Then', '8.99')
  expect(tick()).toBeChecked()
  expect(field('Cancel by')).toHaveValue('2027-01-13')
  type('From', '2027-06')
  expect(field('Cancel by')).toHaveValue('2027-06-13')
  press('Add item')
  expect(reminders()).toEqual({ [at('2026-12', 'Now TV')!.id]: {} })
})

it('keeps the first payment’s day for an item that isn’t a bill, and is never late for the 29th to 31st', () => {
  const { reminders, at } = open({ name: 'Now TV' })
  type('Price', '2.99')
  type('First payment', '2026-12-29')
  press('Price changes later')
  type('Then', '8.99')
  expect(field('Cancel by')).toHaveValue('2027-01-28')
  type('From', '2027-02')
  expect(field('Cancel by')).toHaveValue('2027-02-27')
  type('From', '2027-06')
  press('Change')
  fireEvent.click(field('Recurring bill'))
  expect(field('Cancel by')).toHaveValue('2027-06-28')
  press('Add item')
  expect(reminders()).toEqual({ [at('2026-12', 'Now TV')!.id]: { cancelBy: { rise: '2027-06', date: '2027-06-28' } } })
})

it('an item already in the plan is ticked only when asked, and unticking takes it off', () => {
  const first = open({ document: rising(), edit: 'film' })
  expect(tick()).not.toBeChecked()
  expect(screen.queryByLabelText('Cancel by')).toBeNull()
  fireEvent.click(tick()!)
  expect(field('Cancel by')).toHaveValue('2027-06-02')
  press('Save item')
  expect(first.reminders()).toEqual({ film: {} })
  cleanup()
  const answered = { rise: '2027-03', at: '2027-03-01T09:00:00.000Z' }
  const second = open({ document: { ...rising(), priceReminders: { film: { answered } } }, edit: 'film' })
  expect(tick()).toBeChecked()
  type('Cancel by', '2027-05-04')
  press('Save item')
  expect(second.reminders()).toEqual({ film: { cancelBy: { rise: '2027-06', date: '2027-05-04' }, answered } })
  cleanup()
  const third = open({ document: { ...rising(), priceReminders: { film: {} } }, edit: 'film' })
  fireEvent.click(tick()!)
  press('Save item')
  expect(third.reminders()).toBeUndefined()
})

it('a date to cancel by is asked for when it’s cleared or too late, and worked out again when the rise moves', () => {
  const { saves } = open({ document: { ...rising(), priceReminders: { film: {} } }, edit: 'film' })
  type('Cancel by', '')
  expect(field('Cancel by')).toHaveValue('')
  press('Save item')
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a date.')
  expect(field('Cancel by')).toHaveFocus()
  type('Cancel by', '2027-06-03')
  press('Save item')
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a date up to 2 June, before it goes up.')
  expect(saves).not.toHaveBeenCalled()
  type('From', '2027-08')
  expect(field('Cancel by')).toHaveValue('2027-08-02')
})

it('a yearly item has no reminder of its own here', () => {
  open({ name: 'Now TV' })
  type('Price', '20')
  press('Price changes later')
  type('Then', '40')
  expect(tick()).toBeChecked()
  fireEvent.change(field('Every'), { target: { value: 'annually' } })
  expect(tick()).toBeNull()
})
