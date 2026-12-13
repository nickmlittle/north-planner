// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { PlanScreen } from './PlanScreen'
import { Harness, SeededHarness, desktop, addItem, filterBy, filterValue, seededDocument } from './PlanScreen.testkit'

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

it('the answer reads January is £X more than your pay with each person’s figure',()=>{
  showPlan()
  const answer=screen.getByRole('region',{name:'Plan’s answer'})
  expect(within(answer).getByText('January is £1,141.87 more than your pay')).toBeVisible()
  expect(answer).toHaveTextContent(/Ada £\d[\d,.]+ over/)
  expect(answer).toHaveTextContent(/Ben £\d[\d,.]+ over/)
})

it('Your items shows only when the plan is over',()=>{
  showPlan()
  expect(screen.getAllByRole('button',{name:/items$/}).filter(button=>/^(Your|Ada’s|Ben’s) items/.test(button.textContent??'')).length).toBeGreaterThan(0)
  cleanup()
  showPlan(2)
  expect(screen.getByText(/January fits/)).toBeVisible()
  expect(screen.queryByRole('button',{name:/items$/})).not.toBeInTheDocument()
})

it('the panel at rest has Income, N changes since December and Payday for January',()=>{
  desktop()
  const { onOpenPayday } = showPlan(1, vi.fn(), 10000)
  const panel=screen.getByRole('complementary',{name:'Workspace panel'})
  expect(within(panel).getByRole('region',{name:'Income'})).toHaveTextContent('Income £')
  expect(within(panel).getByRole('button',{name:/^\d+ changes? since December/})).toBeVisible()
  fireEvent.click(within(panel).getByRole('button',{name:'Payday for January'}))
  expect(onOpenPayday).toHaveBeenCalledWith('2027-01')
  expect(within(screen.getByRole('region',{name:'Plan’s answer'})).queryByRole('button',{name:/changes? since/})).not.toBeInTheDocument()
})

it('on a phone the same three lines sit under the answer',()=>{
  const { onOpenPayday } = showPlan(1, vi.fn(), 10000)
  const summary=screen.getByRole('region',{name:'Plan summary'})
  expect(within(summary).getByRole('region',{name:'Income'})).toBeVisible()
  expect(within(summary).getByRole('button',{name:/^\d+ changes? since December/})).toBeVisible()
  fireEvent.click(within(summary).getByRole('button',{name:'Payday for January'}))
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

it('⋯ on a row shows on hover or focus, and Remove asks first',()=>{
  desktop()
  showPlan()
  const css=readFileSync(resolve(process.cwd(),'src/pages/plan.css'),'utf8')
  expect(css).toMatch(/row-menu summary\{opacity:0\}/)
  expect(css).toMatch(/budget-v3-item:hover .budget-v3-row-menu summary[^{]*focus-visible/)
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

it('on desktop the workspace body scrolls (the answer band sticks to it), not clipped by the list’s own frame',()=>{
  const css=readFileSync(resolve(process.cwd(),'src/styles.css'),'utf8')
  expect(css).toMatch(/\.monthly-budget-page>\.page-frame-body:not\(\.page-frame-body--workspace\)\{[^}]*overflow:hidden/)
  expect(css).not.toMatch(/\.monthly-budget-page>\.page-frame-body\{[^}]*overflow:hidden/)
})

it('the answer band sticks as the frame’s summary slot, which is as tall as the list, and the list does not trap the wheel',()=>{
  const css=readFileSync(resolve(process.cwd(),'src/pages/PlanRest.css'),'utf8'),styles=readFileSync(resolve(process.cwd(),'src/styles.css'),'utf8')
  expect(css).toMatch(/budget-view-plan \.page-frame-summary\{position:sticky;top:0/)
  expect(css).not.toMatch(/\.plan-summary\{position:sticky/)
  expect(styles).toMatch(/\.workspace-main>\.page-frame-body\{overflow:visible\}/)
  expect(styles).toMatch(/\.monthly-budget-page \.budget-v3-table-wrap\{flex:1 1 auto;min-height:0;overflow:visible/)
})

it('on a phone the header has no Add item beside the month: the list’s + is the one, and the month row sits under the title',()=>{
  render(<Harness/>)
  expect(screen.getAllByRole('button',{name:'Add item'})).toHaveLength(1) // an empty plan has no list, so the header keeps its Add item
  addItem()
  const adds=screen.getAllByRole('button',{name:'Add item'})
  expect(adds).toHaveLength(1)
  expect(adds[0]).toHaveClass('plan-toolbar-add')
  const css=readFileSync(resolve(process.cwd(),'src/components/ui/PageHeader.css'),'utf8')
  expect(css).toMatch(/\.page-header-actions:has\(\.budget-v3-month\)\{grid-area:month/)
})

it('from 768 to 1099px Plan keeps the desktop frame: the page does not grow, so the workspace body scrolls and the panel has a height to pin to',()=>{
  const css=readFileSync(resolve(process.cwd(),'src/styles.css'),'utf8')
  expect(css).not.toMatch(/@media\(min-width:768px\) and \(max-width:1099px\)\{\s*html:has\(\.monthly-budget-page\)/)
})

it('on a tablet the flat list narrows its amount columns so the item names keep room',()=>{
  const css=readFileSync(resolve(process.cwd(),'src/styles.css'),'utf8')
  expect(css).toMatch(/@media\(min-width:768px\) and \(max-width:1099px\)\{\s*\.plan-card \.budget-v3-table-wrap\.is-flat thead th:nth-child\(2\)\{width:120px/)
})
