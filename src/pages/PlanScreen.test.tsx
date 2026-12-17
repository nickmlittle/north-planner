// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { PlanScreen } from './PlanScreen'
import { Harness, SeededHarness, goToMonth, desktop, addItem, filterBy, filterValue, seededDocument } from './PlanScreen.testkit'

// Small fixtures still drive search and filters; the threshold has its own test.
vi.mock('./planListConfig', () => ({ PLAN_FILTER_MIN_ITEMS: 0 }))
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();window.sessionStorage.clear();window.localStorage.clear()})

it('starts with no budget records and adds a categorized item with a staged account',()=>{render(<Harness/>);expect(screen.getByRole('heading',{name:'Start your plan'})).toBeVisible();addItem();expect(screen.getByRole('button',{name:'Apple TV'})).toBeVisible();expect(document.querySelector('.budget-v3-table')).toHaveTextContent('Nick');expect(document.querySelector('.budget-v3-table')).toHaveTextContent('Subscriptions');expect(document.querySelector('.budget-v3-table')).toHaveTextContent('Monzo Nick')})

it('prompts for the first item, and for income only while there is none',()=>{
  render(<Harness/>)
  const prompt=document.querySelector<HTMLElement>('.budget-first-run')!
  fireEvent.click(within(prompt).getByRole('button',{name:'Add income'}))
  fireEvent.click(within(screen.getByRole('dialog',{name:/^Income, /})).getByRole('button',{name:'Done'}))
  fireEvent.click(within(prompt).getByRole('button',{name:'Add your first item'}))
  expect(screen.getByRole('dialog',{name:'Add item'})).toBeVisible()
  cleanup()
  const withIncome=seededDocument()
  withIncome.budget.snapshots={}
  withIncome.budget.incomeSources=[{id:'pay',personId:'nick',name:'Pay',type:'employment',baseAmountPence:200000,changes:{}}]
  render(<SeededHarness initial={withIncome}/>)
  expect(screen.queryByRole('button',{name:'Add income'})).not.toBeInTheDocument()
})

it('keeps mobile Plan headings and funding context in a semantic two-column table, with no row menu',()=>{
  render(<Harness/>)
  addItem()
  const table=screen.getByRole('table',{name:'Budget items by category'})
  expect(within(table).getAllByRole('columnheader').map(header=>header.textContent)).toEqual(['Item','Amount'])
  expect(within(table).getByRole('rowheader',{name:/Apple TV/})).toHaveTextContent('Destination: Monzo Nick')
  expect(table.querySelector('.plan-group th')).toHaveAttribute('colspan','2')
  expect(screen.queryByLabelText('More actions for Apple TV')).not.toBeInTheDocument()
})

it('shows annual entry frequency and the monthly equivalent',()=>{render(<Harness/>);fireEvent.click(screen.getAllByRole('button',{name:'Add item'})[0]!);const dialog=screen.getByRole('dialog',{name:'Add item'});fireEvent.change(within(dialog).getByLabelText('Amount'),{target:{value:'720'}});fireEvent.change(within(dialog).getByLabelText('Every'),{target:{value:'annually'}});expect(within(dialog).getByText('£60.00 a month')).toBeVisible()})

it('searches destination details in flat results with owner and category context',()=>{render(<Harness/>);addItem();fireEvent.change(screen.getByLabelText('Search items'),{target:{value:'Monzo'}});expect(screen.getByRole('button',{name:'Apple TV'})).toBeVisible();expect(document.querySelector('.budget-v3-result-context')).toHaveTextContent('Nick · Subscriptions');expect(document.querySelector('.month-figure')).toHaveTextContent('1 item, £8.99 a month');expect(document.querySelector('.plan-group')).not.toBeInTheDocument()})

it('filters by owner and expands or collapses category groups',()=>{render(<Harness/>);addItem();expect(screen.getByRole('button',{name:'Apple TV'})).toBeVisible();fireEvent.click(screen.getByRole('button',{name:/^Subscriptions,/}));expect(screen.queryByRole('button',{name:'Apple TV'})).not.toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:/^Subscriptions,/}));filterBy('Owner','Immy');expect(screen.queryByRole('button',{name:'Apple TV'})).not.toBeInTheDocument();expect(screen.getByText(/No items match/)).toBeVisible()})

it('starts groups closed and keeps the open ones across filters, months and remounts',()=>{
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  initial.budget.snapshots[month]={items:[{id:'hierarchy-item',name:'Groceries',categoryId:'bills',destination:{kind:'pot',potId:'p1'},entryAmountPence:12000,amountPence:12000,frequency:'monthly',funding:'equal'}]}
  const {unmount}=render(<SeededHarness initial={initial}/>)
  const category=screen.getByRole('button',{name:/^Bills,/})
  expect(category).toHaveAttribute('aria-expanded','false')
  expect(screen.queryByRole('button',{name:'Groceries'})).not.toBeInTheDocument()
  fireEvent.click(category)
  expect(screen.getByRole('button',{name:'Groceries'})).toBeVisible()
  filterBy('Owner','Immy')
  filterBy('Owner','All')
  goToMonth('March',1)
  goToMonth(new Date().toLocaleString('en-GB',{month:'long'}),-1)
  expect(screen.getByRole('button',{name:/^Bills,/})).toHaveAttribute('aria-expanded','true')
  unmount()
  render(<SeededHarness initial={initial}/>)
  expect(screen.getByRole('button',{name:/^Bills,/})).toHaveAttribute('aria-expanded','true')
  fireEvent.click(screen.getByRole('button',{name:/^Bills,/}))
  expect(screen.queryByRole('button',{name:'Groceries'})).not.toBeInTheDocument()
})

it('shows direct search matches and restores the saved group state when cleared',()=>{
  render(<Harness/>);addItem()
  fireEvent.click(screen.getByRole('button',{name:/^Subscriptions,/}))
  expect(screen.queryByRole('button',{name:'Apple TV'})).not.toBeInTheDocument()
  const search=screen.getByLabelText('Search items')
  fireEvent.change(search,{target:{value:'Apple TV'}})
  expect(screen.getByRole('button',{name:'Apple TV'})).toBeVisible()
  expect(screen.queryByRole('button',{name:/^Subscriptions,/})).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Clear search'}))
  expect(screen.queryByRole('button',{name:'Apple TV'})).not.toBeInTheDocument()
  expect(screen.getByRole('button',{name:/^Subscriptions,/})).toHaveAttribute('aria-expanded','false')
})

it('clears the search with Escape while it has text, and leaves Escape alone when empty',()=>{
  render(<Harness/>);addItem()
  const search=screen.getByLabelText('Search items')
  fireEvent.change(search,{target:{value:'Apple TV'}})
  expect(fireEvent.keyDown(search,{key:'Escape'})).toBe(false)
  expect(search).toHaveValue('')
  expect(fireEvent.keyDown(search,{key:'Escape'})).toBe(true)
})

it('restores browsing scroll and keeps changed filters after clearing search',()=>{
  vi.spyOn(window,'scrollY','get').mockReturnValue(420)
  const scrollTo=vi.spyOn(window,'scrollTo').mockImplementation(()=>{})
  vi.spyOn(window,'requestAnimationFrame').mockImplementation(callback=>{callback(0);return 1})
  render(<Harness/>);addItem()
  const search=screen.getByLabelText('Search items')
  fireEvent.pointerDown(search)
  fireEvent.change(search,{target:{value:'  Apple TV  '}})
  expect(screen.getByRole('button',{name:'Apple TV'})).toBeVisible()
  filterBy('Owner','Nick')
  fireEvent.click(screen.getByRole('button',{name:'Clear search'}))
  expect(search).toHaveValue('')
  expect(filterValue('Owner')).toBe('Nick')
  expect(scrollTo).toHaveBeenCalledWith(0,420)
})

it('shows the balance and people and transfers summary',()=>{render(<Harness/>);addItem('Deficit item','10');expect(screen.getByText(/£10\.00 over your pay/)).toBeVisible();expect(screen.queryByText('Monthly plan by person')).not.toBeInTheDocument()})

it('omits the page subtitle and places the page heading before the month selector',()=>{render(<Harness/>);const heading=screen.getByRole('heading',{level:1,name:/^Plan, /}),month=screen.getByRole('button',{name:/November|December|January|February|March|April|May|June|July|August|September|October/});expect(screen.queryByText('Plan the items you want to fund and where the money goes.')).not.toBeInTheDocument();expect(heading.compareDocumentPosition(month)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()})

/** The baseline household in January 2027: £1,141.87 more than its pay, Ben £570.94 over and Ada £570.93 over, before the pay scale. */
const baseline = (payScale = 1, raise = 0) => {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  for (const source of document.budget.incomeSources) source.baseAmountPence *= payScale
  const pay = document.budget.incomeSources[0]!
  if (raise) pay.changes = { ...pay.changes, '2027-01': pay.baseAmountPence + raise }
  return document
}
const showPlan = (payScale?: number, onOpenPayday = vi.fn(), raise = 0) => {
  const view = render(<PlanScreen document={baseline(payScale, raise)} setDocument={vi.fn()} month="2027-01" today="2026-12-08" onOpenPayday={onOpenPayday}/>)
  return { ...view, onOpenPayday }
}

it('the answer says how far over January is, then each person’s part and pay',()=>{
  showPlan()
  expect(screen.getByRole('heading',{level:2,name:'January'})).toBeVisible()
  expect(screen.getByText('£1,141.87 over your pay')).toBeVisible()
  for(const name of ['Ada','Ben']){
    const row=screen.getByRole('group',{name})
    expect(row).toHaveTextContent(/£\d[\d,.]+ over/)
    expect(row).toHaveTextContent(/£[\d,.]+ planned of £[\d,.]+ pay/)
  }
})

it('Change opens the month’s income',()=>{
  showPlan()
  fireEvent.click(within(screen.getByRole('group',{name:'Ada'})).getByRole('button',{name:'Change'}))
  expect(screen.getByRole('dialog',{name:/^Income, January 2027/})).toBeVisible()
})

it('Show someone’s items shows only when the plan is over',()=>{
  showPlan()
  expect(screen.getAllByRole('button',{name:/^Show (Ada|Ben)’s items$/}).length).toBeGreaterThan(0)
  cleanup()
  showPlan(2)
  expect(screen.getAllByText(/to spare$/).length).toBeGreaterThan(0)
  expect(screen.queryByRole('button',{name:/items$/})).not.toBeInTheDocument()
})

it('the links beside the list have the changes since December and Payday for January',()=>{
  desktop()
  const { onOpenPayday } = showPlan(1, vi.fn(), 10000)
  const panel=screen.getByRole('complementary',{name:'More for January'})
  fireEvent.click(within(panel).getByRole('button',{name:/^\d+ changes? since December/}))
  fireEvent.click(within(screen.getByRole('dialog',{name:'Changes since December'})).getByRole('button',{name:'Done'}))
  fireEvent.click(within(panel).getByRole('button',{name:/^Payday for January/}))
  expect(onOpenPayday).toHaveBeenCalledWith('2027-01')
})

it('on a phone the same links come after the items',()=>{
  const { onOpenPayday } = showPlan(1, vi.fn(), 10000)
  const links=screen.getByRole('complementary',{name:'More for January'}),items=screen.getByRole('region',{name:'Budget items'})
  expect(items.compareDocumentPosition(links)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(within(links).getByRole('button',{name:/^\d+ changes? since December/})).toBeVisible()
  fireEvent.click(within(links).getByRole('button',{name:/^Payday for January/}))
  expect(onOpenPayday).toHaveBeenCalledWith('2027-01')
})

it('one amount column, and each person’s columns only in the Destination view',()=>{
  desktop()
  showPlan()
  const card=screen.getByRole('region',{name:'Budget items'})
  expect(within(card).getAllByRole('columnheader').map(cell=>cell.textContent)).toEqual(['Item','Monthly','Actions'])
  fireEvent.click(within(screen.getByRole('group',{name:'Group items by'})).getByRole('button',{name:'Destination'}))
  const headers=within(card).getAllByRole('columnheader').map(cell=>cell.textContent)
  expect(headers).toEqual(expect.arrayContaining(['Ada','Ben','Total']))
  expect(headers).not.toContain('Monthly')
})

it('has no share column',()=>{
  desktop()
  showPlan()
  const card=screen.getByRole('region',{name:'Budget items'})
  expect(within(card).queryByRole('columnheader',{name:'Share of plan'})).not.toBeInTheDocument()
  expect(card.querySelector('.plan-share, .plan-share-cell, .plan-share-bar')).toBeNull()
})

it('editing an amount in place shows the months it covers · £X over → £Y over',async()=>{
  desktop()
  showPlan()
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,20))})
  fireEvent.click(screen.getAllByRole('button',{name:/^Edit amount for /})[0]!)
  fireEvent.change(screen.getByRole('textbox',{name:/^Monthly amount for /}),{target:{value:'777.77'}})
  // The line follows the typed amount after a short pause.
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,250))})
  const line=screen.getByRole('form',{name:/^Quick edit amount for /}).querySelector('.plan-inline-impact')!
  expect(line.textContent).toMatch(/January–February · £1,141\.87 over → £[\d,.]+ over/)
})

it('⋯ on a row offers Remove, which asks first',()=>{
  desktop()
  showPlan()
  const menu=screen.getAllByLabelText(/^More actions for /).find(button=>button.closest('.budget-v3-item'))!
  const name=menu.getAttribute('aria-label')!.replace('More actions for ','')
  fireEvent.click(menu)
  fireEvent.click(within(menu.closest('details')!).getByRole('button',{name:'Remove'}))
  expect(screen.getByRole('dialog',{name:`Remove ${name}?`})).toBeVisible()
})

it('an edit that runs on says From January, and one that stops at the next budget date says the months',async()=>{
  desktop()
  const document=baseline()
  document.budget={...document.budget,snapshots:Object.fromEntries(Object.entries(document.budget.snapshots).filter(([key])=>key<='2027-01'))}
  render(<PlanScreen document={document} setDocument={vi.fn()} month="2027-01" today="2026-12-08"/>)
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,20))})
  fireEvent.click(screen.getAllByRole('button',{name:/^Edit amount for /})[0]!)
  fireEvent.change(screen.getByRole('textbox',{name:/^Monthly amount for /}),{target:{value:'777.77'}})
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,250))})
  const line=screen.getByRole('form',{name:/^Quick edit amount for /}).querySelector('.plan-inline-impact')!
  expect(line.textContent).toMatch(/^Changes January 2027 onwardFrom January · /)
})

it('Plan has one toast host, shared by the page and the panel',()=>{
  desktop()
  showPlan()
  expect(document.querySelectorAll('.toast')).toHaveLength(1)
})

it('on a phone + in the header is the one Add item',()=>{
  render(<Harness/>)
  expect(screen.getAllByRole('button',{name:'Add item'})).toHaveLength(1)
  addItem()
  const adds=screen.getAllByRole('button',{name:'Add item'})
  expect(adds).toHaveLength(1)
  expect(adds[0]).toHaveClass('page-header-icon')
})

it('keeps Plan’s styles where every page loads them, so a direct link is never missing any',()=>{
  const css=readFileSync(resolve(process.cwd(),'src/foundation-components.css'),'utf8')
  for(const part of ['.plan-grid','.month-picker','.pot-option','.budget-v3-row-menu']) expect(css).toContain(part)
})
