// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Harness, SeededHarness, addItem, filterBy, filterValue, seededDocument } from './PlanScreen.testkit'

// Small fixtures still drive search and filters; the threshold has its own test.
vi.mock('./planListConfig', () => ({ PLAN_FILTER_MIN_ITEMS: 0 }))
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();window.sessionStorage.clear();window.localStorage.clear()})

it('starts with no budget records and adds a categorized item with a staged account',()=>{render(<Harness/>);expect(screen.getByRole('heading',{name:'Start your plan'})).toBeVisible();addItem();expect(screen.getByText('Apple TV')).toBeVisible();expect(document.querySelector('.budget-v3-table')).toHaveTextContent('Nick');expect(document.querySelector('.budget-v3-table')).toHaveTextContent('Subscriptions');expect(document.querySelector('.budget-v3-table')).toHaveTextContent('Monzo Nick')})

it('prompts for the first item, and for income only while there is none',()=>{
  render(<Harness/>)
  const prompt=document.querySelector<HTMLElement>('.budget-first-run')!
  expect(within(prompt).getByText('No income yet, so there’s nothing to split.')).toBeVisible()
  fireEvent.click(within(prompt).getByRole('button',{name:'Add income'}))
  fireEvent.click(within(screen.getByRole('dialog',{name:/^Income, /})).getByRole('button',{name:'Done'}))
  fireEvent.click(within(prompt).getByRole('button',{name:'Add your first budget item'}))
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

it('shows annual entry frequency and the monthly equivalent',()=>{render(<Harness/>);fireEvent.click(screen.getAllByRole('button',{name:'Add item'})[0]!);const dialog=screen.getByRole('dialog',{name:'Add item'});fireEvent.change(within(dialog).getByLabelText('Amount'),{target:{value:'720'}});fireEvent.change(within(dialog).getByLabelText('Every'),{target:{value:'annually'}});expect(within(dialog).getByText(/Monthly equivalent:/)).toHaveTextContent('£60.00')})

it('searches destination details in flat results with owner and category context',()=>{render(<Harness/>);addItem();fireEvent.change(screen.getByPlaceholderText('Search items'),{target:{value:'Monzo'}});expect(screen.getByRole('button',{name:'Apple TV'})).toBeVisible();expect(document.querySelector('.budget-v3-result-context')).toHaveTextContent('Nick · Subscriptions');expect(screen.getByText('1 item · £8.99')).toBeVisible();expect(document.querySelector('.plan-group')).not.toBeInTheDocument()})

it('filters by owner and expands or collapses category groups',()=>{render(<Harness/>);addItem();expect(screen.getByText('Apple TV')).toBeVisible();fireEvent.click(screen.getByRole('button',{name:/^Subscriptions,/}));expect(screen.queryByText('Apple TV')).not.toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:/^Subscriptions,/}));filterBy('Owner','Immy');expect(screen.queryByText('Apple TV')).not.toBeInTheDocument();expect(screen.getByText(/No items match/)).toBeVisible()})

it('starts groups closed and keeps the open ones across filters, months and remounts',()=>{
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  initial.budget.snapshots[month]={items:[{id:'hierarchy-item',name:'Groceries',categoryId:'bills',destination:{kind:'pot',potId:'p1'},entryAmountPence:12000,amountPence:12000,frequency:'monthly',funding:'equal'}]}
  const {unmount}=render(<SeededHarness initial={initial}/>)
  const category=screen.getByRole('button',{name:/^Bills,/})
  expect(category).toHaveAttribute('aria-expanded','false')
  expect(screen.queryByText('Groceries')).not.toBeInTheDocument()
  fireEvent.click(category)
  expect(screen.getByText('Groceries')).toBeVisible()
  filterBy('Owner','Immy')
  filterBy('Owner','All')
  fireEvent.click(screen.getByRole('button',{name:/Next month/}))
  fireEvent.click(screen.getByRole('button',{name:/Previous month/}))
  expect(screen.getByRole('button',{name:/^Bills,/})).toHaveAttribute('aria-expanded','true')
  unmount()
  render(<SeededHarness initial={initial}/>)
  expect(screen.getByRole('button',{name:/^Bills,/})).toHaveAttribute('aria-expanded','true')
  fireEvent.click(screen.getByRole('button',{name:/^Bills,/}))
  expect(screen.queryByText('Groceries')).not.toBeInTheDocument()
})

it('shows direct search matches and restores the saved group state when cleared',()=>{
  render(<Harness/>);addItem()
  fireEvent.click(screen.getByRole('button',{name:/^Subscriptions,/}))
  expect(screen.queryByText('Apple TV')).not.toBeInTheDocument()
  const search=screen.getByPlaceholderText('Search items')
  fireEvent.change(search,{target:{value:'Apple TV'}})
  expect(screen.getByText('Apple TV')).toBeVisible()
  expect(screen.queryByRole('button',{name:/^Subscriptions,/})).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Clear search'}))
  expect(screen.queryByText('Apple TV')).not.toBeInTheDocument()
  expect(screen.getByRole('button',{name:/^Subscriptions,/})).toHaveAttribute('aria-expanded','false')
})

it('clears the search with Escape while it has text, and leaves Escape alone when empty',()=>{
  render(<Harness/>);addItem()
  const search=screen.getByPlaceholderText('Search items')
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
  const search=screen.getByPlaceholderText('Search items')
  fireEvent.pointerDown(search)
  fireEvent.change(search,{target:{value:'  Apple TV  '}})
  expect(screen.getByRole('button',{name:'Apple TV'})).toBeVisible()
  filterBy('Owner','Nick')
  fireEvent.click(screen.getByRole('button',{name:'Clear search'}))
  expect(search).toHaveValue('')
  expect(filterValue('Owner')).toBe('Nick')
  expect(scrollTo).toHaveBeenCalledWith(0,420)
})

it('shows the balance and people and transfers summary',()=>{render(<Harness/>);addItem('Deficit item','10');expect(screen.getByRole('region',{name:'Plan’s answer'})).toHaveTextContent(/is £10\.00 more than your pay/);expect(screen.queryByText('Monthly plan by person')).not.toBeInTheDocument()})

it('omits the page subtitle and places the page heading before the month selector',()=>{render(<Harness/>);const heading=screen.getByRole('heading',{level:1,name:/^Plan, /}),month=screen.getByRole('button',{name:/November|December|January|February|March|April|May|June|July|August|September|October/});expect(screen.queryByText('Plan the items you want to fund and where the money goes.')).not.toBeInTheDocument();expect(heading.compareDocumentPosition(month)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()})
