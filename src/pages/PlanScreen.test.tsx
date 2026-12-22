// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { PlanScreen } from './PlanScreen'
import { Harness, SeededHarness, desktop, addItem, openAdd, seededDocument } from './PlanScreen.testkit'
import { setMonth, setMonths } from '../test/months'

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
  setMonths(withIncome.budget, {})
  withIncome.budget.incomeSources=[{id:'pay',personId:'nick',name:'Pay',type:'employment',baseAmountPence:200000,changes:{}}]
  render(<SeededHarness initial={withIncome}/>)
  expect(screen.queryByRole('button',{name:'Add income'})).not.toBeInTheDocument()
})

it('keeps mobile Plan headings and funding context in a semantic two-column table, with no row menu',()=>{
  render(<Harness/>)
  addItem()
  const table=screen.getByRole('table',{name:'Budget items by category'})
  expect(within(table).getAllByRole('columnheader').map(header=>header.textContent)).toEqual(['Item','Now'])
  expect(within(table).getByRole('rowheader',{name:/Apple TV/})).toHaveTextContent('Destination: Monzo Nick')
  expect(table.querySelector('.plan-group th')).toHaveAttribute('colspan','2')
  expect(screen.queryByLabelText('More actions for Apple TV')).not.toBeInTheDocument()
})

it('shows annual entry frequency and the monthly equivalent',()=>{render(<Harness/>);openAdd();const dialog=screen.getByRole('dialog',{name:'Add item'});fireEvent.change(within(dialog).getByLabelText('Amount'),{target:{value:'720'}});fireEvent.change(within(dialog).getByLabelText('Every'),{target:{value:'annually'}});expect(within(dialog).getByText('£60.00 a month')).toBeVisible()})

it('searches destination details in flat results',()=>{render(<Harness/>);addItem();fireEvent.change(screen.getByLabelText('Find or add an item'),{target:{value:'Monzo'}});expect(screen.getByRole('button',{name:'Apple TV'})).toBeVisible();expect(document.querySelector('.month-figure')).toHaveTextContent('1 item, £8.99 a month');expect(document.querySelector('.plan-group')).not.toBeInTheDocument()})

it('starts groups closed and keeps the open ones across a search and remounts',()=>{
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  setMonth(initial.budget, month, [{id:'hierarchy-item',name:'Groceries',categoryId:'bills',destination:{kind:'pot',potId:'p1'},entryAmountPence:12000,amountPence:12000,frequency:'monthly',funding:'equal'}])
  const {unmount}=render(<SeededHarness initial={initial}/>)
  const category=screen.getByRole('button',{name:/^Bills,/})
  expect(category).toHaveAttribute('aria-expanded','false')
  expect(screen.queryByRole('button',{name:'Groceries'})).not.toBeInTheDocument()
  fireEvent.click(category)
  expect(screen.getByRole('button',{name:'Groceries'})).toBeVisible()
  fireEvent.change(screen.getByLabelText('Find or add an item'),{target:{value:'groceries'}})
  fireEvent.change(screen.getByLabelText('Find or add an item'),{target:{value:''}})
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
  const search=screen.getByLabelText('Find or add an item')
  fireEvent.change(search,{target:{value:'Apple TV'}})
  expect(screen.getByRole('button',{name:'Apple TV'})).toBeVisible()
  expect(screen.queryByRole('button',{name:/^Subscriptions,/})).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Clear search'}))
  expect(screen.queryByRole('button',{name:'Apple TV'})).not.toBeInTheDocument()
  expect(screen.getByRole('button',{name:/^Subscriptions,/})).toHaveAttribute('aria-expanded','false')
})

it('clears the search with Escape while it has text, and leaves Escape alone when empty',()=>{
  render(<Harness/>);addItem()
  const search=screen.getByLabelText('Find or add an item')
  fireEvent.change(search,{target:{value:'Apple TV'}})
  expect(fireEvent.keyDown(search,{key:'Escape'})).toBe(false)
  expect(search).toHaveValue('')
  expect(fireEvent.keyDown(search,{key:'Escape'})).toBe(true)
})

it('restores browsing scroll after clearing search',()=>{
  vi.spyOn(window,'scrollY','get').mockReturnValue(420)
  const scrollTo=vi.spyOn(window,'scrollTo').mockImplementation(()=>{})
  vi.spyOn(window,'requestAnimationFrame').mockImplementation(callback=>{callback(0);return 1})
  render(<Harness/>);addItem()
  const search=screen.getByLabelText('Find or add an item')
  fireEvent.pointerDown(search)
  fireEvent.change(search,{target:{value:'  Apple TV  '}})
  expect(screen.getByRole('button',{name:'Apple TV'})).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'Clear search'}))
  expect(search).toHaveValue('')
  expect(scrollTo).toHaveBeenCalledWith(0,420)
})

it('shows the balance and people and transfers summary',()=>{render(<Harness/>);addItem('Deficit item','10');expect(screen.getByText(/£10\.00 over this month/)).toBeVisible();expect(screen.queryByText('Monthly plan by person')).not.toBeInTheDocument()})

/** The baseline household in January 2027: £1,141.87 more than its pay, Ben £570.94 over and Ada £570.93 over, before the pay scale. */
const baseline = (payScale = 1) => {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  for (const source of document.budget.incomeSources) source.baseAmountPence *= payScale
  return document
}
const showPlan = (payScale?: number, onOpenPayday = vi.fn()) => {
  const view = render(<PlanScreen document={baseline(payScale)} setDocument={vi.fn()} month="2027-01" today="2027-01-08" onMonthChange={vi.fn()} onOpenPayday={onOpenPayday}/>)
  return { ...view, onOpenPayday }
}

it('the answer says how far over this month is, then each person’s part and pay',()=>{
  showPlan()
  expect(screen.getByRole('heading',{level:2,name:'Household plan'})).toBeVisible()
  expect(screen.getByText('£1,141.87 over this month')).toBeVisible()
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

it('coming up sits beside the list, after the items, with the next payday and a look back',()=>{
  desktop()
  const { onOpenPayday } = showPlan()
  const panel=screen.getByRole('complementary',{name:'Coming up in the plan'}),items=screen.getByRole('region',{name:'Budget items'})
  expect(items.compareDocumentPosition(panel)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button',{name:/^Payday for February/}))
  expect(onOpenPayday).toHaveBeenCalledWith('2027-02')
  expect(within(panel).getByRole('button',{name:/^Look back/})).toBeVisible()
})

it('has no share column',()=>{
  desktop()
  showPlan()
  const card=screen.getByRole('region',{name:'Budget items'})
  expect(within(card).queryByRole('columnheader',{name:'Share of plan'})).not.toBeInTheDocument()
  expect(card.querySelector('.plan-share, .plan-share-cell, .plan-share-bar')).toBeNull()
})

it('Plan has one toast host, shared by the page and the panel',()=>{
  desktop()
  showPlan()
  expect(document.querySelectorAll('.toast')).toHaveLength(1)
})

it('on a phone the find box adds, so the title row has no + once there’s a plan',()=>{
  render(<Harness/>)
  expect(screen.queryByRole('button',{name:'Add item'})).toBeNull()
  addItem()
  expect(screen.queryByRole('button',{name:'Add item'})).toBeNull()
  openAdd('Now TV')
  const form=screen.getByRole('dialog',{name:'Add item'})
  fireEvent.change(within(form).getByLabelText('Amount'),{target:{value:'7.99'}})
  fireEvent.click(within(form).getByRole('button',{name:/Monzo Nick/}))
  fireEvent.click(within(form).getByRole('button',{name:'Add item'}))
  expect(screen.getByRole('button',{name:'Now TV'})).toBeVisible()
  expect(screen.getByLabelText('Find or add an item')).toHaveValue('')
})

it('keeps Plan’s styles where every page loads them, so a direct link is never missing any',()=>{
  const css=readFileSync(resolve(process.cwd(),'src/foundation-components.css'),'utf8')
  for(const part of ['.plan-grid','.month-picker','.pot-option','.plan-next']) expect(css).toContain(part)
})
