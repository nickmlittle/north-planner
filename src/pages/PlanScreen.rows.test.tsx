// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Harness, SeededHarness, addItem, desktop, expandAll, seededDocument } from './PlanScreen.testkit'
import { setMonth } from '../test/months'

// Small fixtures still drive search and filters; the threshold has its own test.
vi.mock('./planListConfig', () => ({ PLAN_FILTER_MIN_ITEMS: 0 }))
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();window.sessionStorage.clear();window.localStorage.clear()})

it('removes an item from inside its editor after the same confirm, and keeps the edit open on cancel',()=>{
  const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`
  const item=(id:string,name:string)=>({id,name,categoryId:'bills',destination:{kind:'account' as const,accountId:'a1'},entryAmountPence:899,amountPence:899,frequency:'monthly' as const,funding:'single' as const,singleFunderId:'nick'})
  setMonth(initial.budget, month, [item('tv','Apple TV'),item('nf','Netflix')])
  render(<SeededHarness initial={initial}/>)
  expandAll()
  const name=screen.getByRole('button',{name:'Apple TV'})
  name.focus();fireEvent.click(name)
  const form=screen.getByRole('dialog',{name:'Edit item'})
  fireEvent.change(within(form).getByLabelText('Name'),{target:{value:'Apple TV+'}})
  fireEvent.click(within(form).getByRole('button',{name:'Remove item'}))
  const dialog=screen.getByRole('dialog',{name:'Remove Apple TV?'})
  expect(within(dialog).getByRole('region',{name:'Impact preview'})).toBeVisible()
  fireEvent.click(within(dialog).getByRole('button',{name:'Cancel'}))
  expect(form).toBeInTheDocument()
  expect(within(form).getByLabelText('Name')).toHaveValue('Apple TV+')
  const remove=within(form).getByRole('button',{name:'Remove item'})
  remove.focus();fireEvent.click(remove)
  fireEvent.click(within(screen.getByRole('dialog',{name:'Remove Apple TV?'})).getByRole('button',{name:'Remove item'}))
  expect(screen.queryByRole('dialog',{name:'Edit item'})).not.toBeInTheDocument()
  expect(screen.queryByRole('button',{name:'Apple TV'})).not.toBeInTheDocument()
  expect(document.querySelector('.budget-v3-table-wrap')).toHaveFocus()
})

it('offers Remove only when editing, not when adding',()=>{
  render(<Harness/>)
  fireEvent.click(screen.getAllByRole('button',{name:'Add item'})[0]!)
  expect(within(screen.getByRole('dialog',{name:'Add item'})).queryByRole('button',{name:'Remove item'})).not.toBeInTheDocument()
})

it('confirms removal from the selected budget month and returns focus to the row menu on cancel',()=>{
  desktop()
  render(<Harness/>);addItem()
  const menu=screen.getByLabelText('More actions for Apple TV')
  // A real click focuses Remove; it then hides with its menu, so focus returns to the menu's button.
  fireEvent.click(menu);const removeButton=screen.getByRole('button',{name:'Remove'});removeButton.focus();fireEvent.click(removeButton)
  const dialog=screen.getByRole('dialog',{name:'Remove Apple TV?'})
  expect(within(dialog).getByRole('region',{name:'Impact preview'})).toBeVisible()
  expect(within(dialog).getByRole('button',{name:'Cancel'})).toHaveFocus()
  fireEvent.keyDown(dialog,{key:'Escape'})
  expect(screen.queryByRole('dialog',{name:'Remove Apple TV?'})).not.toBeInTheDocument()
  expect(screen.getByRole('button',{name:'Apple TV'})).toBeVisible()
  expect(menu).toHaveFocus()
  fireEvent.click(menu);fireEvent.click(screen.getByRole('button',{name:'Remove'}))
  fireEvent.click(within(screen.getByRole('dialog',{name:'Remove Apple TV?'})).getByRole('button',{name:'Remove item'}))
  expect(screen.queryByRole('button',{name:'Apple TV'})).not.toBeInTheDocument()
})

it('shows explicit budget and income change markers in the month picker',()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-15T12:00:00Z'));render(<Harness/>);addItem('Bill');fireEvent.click(screen.getByRole('button',{name:'November'}));const picker=screen.getByRole('dialog',{name:'Choose a month'});expect(picker).toBeVisible();const current=within(picker).getByRole('button',{current:true});expect(current).toHaveAccessibleName(/^November 2026/);expect(within(picker).getByRole('button',{name:/November 2026, this month, plan changed/})).toBe(current);fireEvent.keyDown(picker,{key:'Escape'});expect(screen.queryByRole('dialog',{name:'Choose a month'})).not.toBeInTheDocument()})

it('saves a quick amount only after explicit confirmation',()=>{render(<Harness/>);addItem('Phone', '10', '', 'proportional');fireEvent.click(screen.getByRole('button',{name:'Edit amount for Phone'}));let form=screen.getByRole('form',{name:'Quick edit amount for Phone'}),input=screen.getByRole('textbox',{name:'Monthly amount for Phone'});expect(input).toHaveValue('10.00');fireEvent.change(input,{target:{value:'15'}});
  // Moving to Save keeps the edit; leaving the row without Enter cancels it.
  fireEvent.blur(input,{relatedTarget:within(form).getByRole('button',{name:'Save'})});expect(screen.queryByRole('button',{name:'Edit amount for Phone'})).not.toBeInTheDocument()
  fireEvent.blur(input,{relatedTarget:document.body});expect(screen.getByRole('button',{name:'Edit amount for Phone'})).toHaveTextContent('£10.00')
  fireEvent.click(screen.getByRole('button',{name:'Edit amount for Phone'}));form=screen.getByRole('form',{name:'Quick edit amount for Phone'});input=screen.getByRole('textbox',{name:'Monthly amount for Phone'});fireEvent.change(input,{target:{value:'15'}})
  fireEvent.submit(form);expect(screen.getByRole('button',{name:'Edit amount for Phone'})).toHaveTextContent('£15.00');expect(screen.getByText('Phone saved')).toBeVisible()})

it('cancels and validates quick edits without changing the amount',()=>{render(<Harness/>);addItem('Phone','10','','equal');fireEvent.click(screen.getByRole('button',{name:'Edit amount for Phone'}));let form=screen.getByRole('form',{name:'Quick edit amount for Phone'});fireEvent.change(screen.getByRole('textbox',{name:'Monthly amount for Phone'}),{target:{value:'-1'}});fireEvent.click(within(form).getByRole('button',{name:'Save'}));expect(within(form).getByRole('alert')).toHaveTextContent('£0 or more');fireEvent.click(within(form).getByRole('button',{name:'Cancel'}));expect(screen.getByRole('button',{name:'Edit amount for Phone'})).toHaveTextContent('£10.00');fireEvent.click(screen.getByRole('button',{name:'Edit amount for Phone'}));form=screen.getByRole('form',{name:'Quick edit amount for Phone'});fireEvent.change(screen.getByRole('textbox',{name:'Monthly amount for Phone'}),{target:{value:'0'}});fireEvent.click(within(form).getByRole('button',{name:'Save'}));expect(screen.getByRole('button',{name:'Edit amount for Phone'})).toHaveTextContent('£0.00')})

it('uses the full editor for annual amounts and fixed contributions',()=>{const initial=seededDocument(),month=`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`;setMonth(initial.budget, month, [{id:'annual',name:'Annual bill',categoryId:'bills',destination:{kind:'account',accountId:'a1'},entryAmountPence:12000,amountPence:1000,frequency:'annually',funding:'equal'},{id:'fixed',name:'Fixed bill',categoryId:'bills',destination:{kind:'account',accountId:'a1'},entryAmountPence:1000,amountPence:1000,frequency:'monthly',funding:'fixed',contributions:[{personId:'nick',amountPence:1000}]}]);render(<SeededHarness initial={initial}/>);fireEvent.change(screen.getByLabelText('Search items'),{target:{value:'bill'}});expect(screen.queryByRole('button',{name:'Edit amount for Annual bill'})).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:'Edit amount for Fixed bill'})).not.toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Annual bill'}));expect(screen.getByRole('dialog',{name:'Edit item'})).toBeVisible()})

it('opens item editing from the name and dismisses the actions menu with Escape',()=>{
  desktop()
  render(<Harness/>);addItem()
  const menu=screen.getByLabelText('More actions for Apple TV')
  fireEvent.click(menu)
  expect(menu.closest('details')).toHaveAttribute('open')
  fireEvent.keyDown(menu,{key:'Escape'})
  expect(menu.closest('details')).not.toHaveAttribute('open')
  expect(menu).toHaveFocus()
  fireEvent.click(screen.getByRole('button',{name:'Apple TV'}))
  expect(screen.getByRole('dialog',{name:'Edit item'})).toBeVisible()
})

it('opens the editor from anywhere on the row except its controls',()=>{
  render(<Harness/>);addItem()
  const row=screen.getByRole('button',{name:'Apple TV'}).closest('tr')!
  fireEvent.click(within(row).getByRole('button',{name:'Edit amount for Apple TV'}))
  expect(screen.queryByRole('dialog',{name:'Edit item'})).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
  fireEvent.click(row.querySelector<HTMLElement>('.budget-v3-item-meta')!)
  expect(screen.getByRole('dialog',{name:'Edit item'})).toBeVisible()
})

it('keeps compact destination details on phones and removes from the editor the row opens',()=>{
  render(<Harness/>);addItem()
  const row=screen.getByRole('button',{name:'Apple TV'}).closest('tr')!
  expect(row.querySelector('.budget-v3-item-meta')).toHaveTextContent(/Destination: Monzo Nick$/)
  fireEvent.click(row.querySelector<HTMLElement>('.budget-v3-item-meta')!)
  const form=screen.getByRole('dialog',{name:'Edit item'})
  fireEvent.click(within(form).getByRole('button',{name:'Remove item'}))
  fireEvent.click(within(screen.getByRole('dialog',{name:'Remove Apple TV?'})).getByRole('button',{name:'Remove item'}))
  expect(screen.queryByRole('button',{name:'Apple TV'})).not.toBeInTheDocument()
})

it('duplicates from the desktop row menu into a prefilled new item',()=>{
  desktop()
  render(<Harness/>);addItem('Apple TV','8.99','','equal')
  fireEvent.click(screen.getByLabelText('More actions for Apple TV'))
  expect(screen.queryByRole('button',{name:'Edit'})).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Duplicate'}))
  const form=screen.getByRole('dialog',{name:'Add item'})
  expect(within(form).getByRole('heading',{name:'Add item'})).toBeInTheDocument()
  expect(within(form).getByLabelText('Name')).toHaveValue('Apple TV (copy)')
  expect(within(form).getByLabelText('Amount')).toHaveValue('8.99')
  expect(within(form).getByLabelText('Funding')).toHaveValue('equal')
  fireEvent.click(within(form).getByRole('button',{name:'Add item'}))
  expect(screen.getByRole('button',{name:'Apple TV'})).toBeVisible()
  expect(screen.getByRole('button',{name:'Apple TV (copy)'})).toBeVisible()
})
