/* eslint-disable react-refresh/only-export-components -- shared test harnesses, never hot-reloaded */
/** Helpers shared by PlanScreen's test files. */
import { vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { PlanScreen } from './PlanScreen'
import { SpendingScreen } from './SpendingScreen'
import type { PlanBrowse } from './budget/usePlanView'
import { setMonths } from '../test/months'

/** Phones keep Owner and Category in the Filter sheet: open it, choose, close. */
export function filterBy(label: 'Owner' | 'Category', value: string) {
  fireEvent.click(screen.getByRole('button', { name: /^Filter/ }))
  const sheet = screen.getByRole('dialog', { name: 'Filter' })
  fireEvent.change(within(sheet).getByLabelText(label), { target: { value } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
}

/** The month heading's picker: choose a month of the year it shows, or `years` after it. */
export function goToMonth(name: string, years = 0) {
  fireEvent.click(within(document.querySelector<HTMLElement>('.month-heading')!).getByRole('button'))
  const picker = screen.getByRole('dialog', { name: 'Choose a month' })
  for (let step = 0; step < Math.abs(years); step++) fireEvent.click(within(picker).getByRole('button', { name: years > 0 ? 'Next year' : 'Previous year' }))
  fireEvent.click(within(picker).getByRole('button', { name: new RegExp(`^${name} `) }))
}

export function filterValue(label: 'Owner' | 'Category') {
  fireEvent.click(screen.getByRole('button', { name: /^Filter/ }))
  const sheet = screen.getByRole('dialog', { name: 'Filter' })
  const value = (within(sheet).getByLabelText(label) as HTMLSelectElement).value
  fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
  return value
}

export const desktop=()=>vi.stubGlobal('matchMedia',vi.fn().mockReturnValue({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()}))

/** Desktop has Expand all in the toolbar; phones keep it in the Filter sheet. */
export const expandAll = () => { const direct = screen.queryByRole('button', { name: 'Expand all' }); if (direct) { fireEvent.click(direct); return } fireEvent.click(screen.getByRole('button', { name: /^Filter/ })); fireEvent.click(within(screen.getByRole('dialog', { name: 'Filter' })).getByRole('button', { name: 'Expand all' })) }

/** Income, accounts, pots and categories are edited in Settings; the budget only asks to go there. */
export const openSettings=vi.fn()

/** `view="month"` is Spending's page; anything else is Plan. */
export function Screen({document,setDocument,month,view='plan'}:{document:BudgetDocument;setDocument:React.Dispatch<React.SetStateAction<BudgetDocument>>;month?:string;view?:'plan'|'month'}){
  // The app keeps the month, and Plan's search and filters, while you visit Spending.
  const [picked,setPicked]=useState(()=>month??`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`)
  const [browse,setBrowse]=useState<PlanBrowse>()
  return view==='month'
    ?<SpendingScreen document={document} setDocument={setDocument} month={picked} onMonthChange={setPicked} onOpenPot={()=>{}} onSort={()=>{}}/>
    :<PlanScreen document={document} setDocument={setDocument} month={picked} onMonthChange={setPicked} onOpenSettings={openSettings} browse={browse} onBrowse={setBrowse}/>
}

export function Harness({ view }: { view?: 'plan' | 'month' } = {}){const [document,setDocument]=useState<BudgetDocument>(()=>{const d=newBudgetDocument();d.household={name:'Home',adults:[{id:'nick',name:'Nick'},{id:'immy',name:'Immy'}]};return d});return <Screen document={document} setDocument={setDocument} view={view}/>}

/** Goes to › Somewhere else (or Add an account on a first run), then a new account for the owner. */
export function openOtherDestination(form: HTMLElement) {
  const other = within(form).queryAllByRole('button',{name:/^(Somewhere else|Add an account)$/})[0]
  if (other && other.getAttribute('aria-expanded') !== 'true') fireEvent.click(other)
}

export function createAccountInPicker(form: HTMLElement, owner='Nick', provider='Monzo', nickname='') {
  openOtherDestination(form)
  fireEvent.click(within(form).getByRole('button',{name:owner}))
  // On a first run the choice that opened the picker says the same.
  fireEvent.click(within(form).getAllByRole('button',{name:'Add an account'}).at(-1)!)
  fireEvent.change(within(form).getByLabelText('Account type'),{target:{value:'current-account'}})
  fireEvent.change(within(form).getByLabelText('Nickname (optional)'),{target:{value:nickname}})
  fireEvent.change(within(form).getByLabelText('Bank / provider'),{target:{value:provider}})
  fireEvent.click(within(form).getByRole('button',{name:'Continue'}))
}

export function addItem(name='Apple TV',amount='8.99',nickname='',funding?:string) {
  fireEvent.click(screen.getAllByRole('button',{name:'Add item'})[0]!)
  const dialog=screen.getByRole('dialog',{name:'Add item'})
  fireEvent.change(within(dialog).getByLabelText('Name'),{target:{value:name}})
  fireEvent.change(within(dialog).getByLabelText('Amount'),{target:{value:amount}})
  fireEvent.change(within(dialog).getByLabelText('New category'),{target:{value:'Subscriptions'}})
  createAccountInPicker(dialog,'Nick','Monzo',nickname)
  fireEvent.click(within(dialog).getByRole('button',{name:'The account itself'}))
  if(funding)fireEvent.change(within(dialog).getByLabelText('Funding'),{target:{value:funding}})
  fireEvent.click(within(dialog).getByRole('button',{name:'Add item'}))
}

export function seededDocument() {
  const d = newBudgetDocument()
  d.household = { name: 'Home', adults: [{ id: 'nick', name: 'Nick' }, { id: 'immy', name: 'Immy' }] }
  d.budget.categories = [{ id: 'bills', name: 'Bills' }]
  d.budget.accounts = [
    { id: 'a1', name: 'Current account', provider: 'Monzo', accountTypeId: 'current-account', ownerPersonIds: ['nick'] },
    { id: 'a2', name: 'Mortgage', provider: 'Nationwide', accountTypeId: 'mortgage', ownerPersonIds: ['immy'] },
  ]
  d.budget.pots = [{ id: 'p1', name: 'Spending', accountId: 'a1' }]
  return d
}

/** `view="month"` is Spending's page; the Payday flow is its own page (PaydayFlow.test.tsx). */
export function SeededHarness({ initial, view = 'plan' }: { initial: BudgetDocument; view?: 'month' | 'plan' }) {
  const [document, setDocument] = useState(initial)
  return <><Screen document={document} setDocument={setDocument} view={view}/><output data-testid="saved-budget">{JSON.stringify(document.budget)}</output></>
}

export function savedBudget() { return JSON.parse(screen.getByTestId('saved-budget').textContent!) as BudgetDocument['budget'] }

export function openSeededEditor() {
  fireEvent.click(screen.getAllByRole('button', { name: 'Add item' })[0]!)
  const form = screen.getByRole('dialog', { name: 'Add item' })
  openOtherDestination(form);fireEvent.click(within(form).getByRole('button', { name: 'Nick' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Monzo · Current account' }))
  fireEvent.click(within(form).getByRole('button', { name: 'The account itself' }))
  return form
}

/** The editor holds one item: fill its name and amount. */
export function fillItem(form: HTMLElement, name: string, amount: string) {
  fireEvent.change(within(form).getByLabelText('Name'), { target: { value: name } })
  fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: amount } })
  return form
}

/** Add this one and start another. */
export const addAnother = (form: HTMLElement) => fireEvent.click(within(form.closest('[role="dialog"]') ?? form).getByRole('button', { name: 'Add and start another' }))

export function monthRulesDocument() {
  const initial = seededDocument()
  const item = { id: 'rent', name: 'Rent', categoryId: 'bills', destination: { kind: 'pot' as const, potId: 'p1' }, entryAmountPence: 10000, amountPence: 10000, frequency: 'monthly' as const, funding: 'proportional' as const }
  setMonths(initial.budget, { '2026-11': [item], '2027-03': [{ ...item, entryAmountPence: 11000, amountPence: 11000 }] })
  initial.budget.incomeSources = [
    { id: 'pay', personId: 'nick', name: 'Salary', type: 'employment', baseAmountPence: 200000, changes: { '2027-02': 300000 } },
    { id: 'gift', personId: 'immy', name: 'Gift', type: 'additional', baseAmountPence: 10000, changes: { '2027-01': 20000 } },
  ]
  return initial
}

export function MonthRulesHarness({ initial = monthRulesDocument(), month = '2026-12', view = 'plan' }: { initial?: BudgetDocument; month?: string; view?: 'plan' | 'month' }) {
  const [document, setDocument] = useState(initial)
  return <><Screen document={document} setDocument={setDocument} month={month} view={view}/><output data-testid="saved-budget">{JSON.stringify(document.budget)}</output></>
}
