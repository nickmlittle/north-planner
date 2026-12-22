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

export const phone=()=>vi.stubGlobal('matchMedia',vi.fn().mockReturnValue({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()}))
export const desktop=()=>vi.stubGlobal('matchMedia',vi.fn().mockReturnValue({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()}))

/** Opens every group: Expand all where there's room, else each heading. */
export const expandAll = () => { const all = screen.queryByRole('button', { name: 'Expand all' }); if (all) { fireEvent.click(all); return } document.querySelectorAll<HTMLElement>('.plan-group [aria-expanded="false"][data-group-control]').forEach(group => fireEvent.click(group)) }

/** Add item, the first item's button, or the find box, which is how a phone adds. */
export function openAdd(name = 'New item') {
  const direct = screen.queryAllByRole('button', { name: /^Add (item|your first item)$/ })[0]
  if (direct) { fireEvent.click(direct); return }
  fireEvent.change(screen.getByLabelText('Find or add an item'), { target: { value: name } })
  fireEvent.click(screen.getByRole('button', { name: `Add “${name}”` }))
}

/** Leaves the cover step, which follows when North doesn't know what the new item's pot holds. */
export const notNow = () => { const button = screen.queryByRole('button', { name: 'Not now' }); if (button) fireEvent.click(button) }

/** Income, accounts, pots and categories are edited in Settings; the budget only asks to go there. */
export const openSettings=vi.fn()

/** `view="month"` is Spending's page; anything else is Plan. */
export function Screen({document,setDocument,month,view='plan'}:{document:BudgetDocument;setDocument:React.Dispatch<React.SetStateAction<BudgetDocument>>;month?:string;view?:'plan'|'month'}){
  // The app keeps the month, and Plan's search, while you visit Spending.
  const thisMonth=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  const [picked,setPicked]=useState(()=>month??thisMonth)
  const [browse,setBrowse]=useState<PlanBrowse>()
  return view==='month'
    ?<SpendingScreen document={document} setDocument={setDocument} month={picked} onMonthChange={setPicked} onOpenPot={()=>{}} onSort={()=>{}}/>
    :<PlanScreen document={document} setDocument={setDocument} today={month&&`${month}-08`} month={picked} onMonthChange={next=>setPicked(next??thisMonth)} onOpenSettings={openSettings} browse={browse} onBrowse={setBrowse}/>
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
  openAdd()
  const dialog=screen.getByRole('dialog',{name:'Add item'})
  fireEvent.change(within(dialog).getByLabelText('Name'),{target:{value:name}})
  fireEvent.change(within(dialog).getByLabelText('Price'),{target:{value:amount}})
  fireEvent.change(within(dialog).getByLabelText('New category'),{target:{value:'Subscriptions'}})
  createAccountInPicker(dialog,'Nick','Monzo',nickname)
  fireEvent.click(within(dialog).getByRole('button',{name:'The account itself'}))
  if(funding)fireEvent.change(within(dialog).getByLabelText('Paid for by'),{target:{value:funding}})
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
  openAdd()
  const form = screen.getByRole('dialog', { name: 'Add item' })
  openOtherDestination(form);fireEvent.click(within(form).getByRole('button', { name: 'Nick' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Monzo · Current account' }))
  fireEvent.click(within(form).getByRole('button', { name: 'The account itself' }))
  return form
}

/** The editor holds one item: fill its name and amount. */
export function fillItem(form: HTMLElement, name: string, amount: string) {
  fireEvent.change(within(form).getByLabelText('Name'), { target: { value: name } })
  fireEvent.change(within(form).getByLabelText('Price'), { target: { value: amount } })
  return form
}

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
