// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Harness, SeededHarness, addItem, expandAll, openAdd, seededDocument } from './PlanScreen.testkit'
import { setMonth } from '../test/months'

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
  openAdd()
  expect(within(screen.getByRole('dialog',{name:'Add item'})).queryByRole('button',{name:'Remove item'})).not.toBeInTheDocument()
})

it('opens the editor from anywhere on the row except its controls',()=>{
  render(<Harness/>);addItem()
  const row=screen.getByRole('button',{name:'Apple TV'}).closest('tr')!
  fireEvent.click(within(row).getByRole('button',{name:'Change Apple TV, £8.99 now'}))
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
