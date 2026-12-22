import { describe, expect, it } from 'vitest'
import { addIncomeSource, changeBudgetThrough, defaultMonthlyBudget, resolveBudget, resolveIncomeSources, updateBudgetAtMonth, updateIncomeAtMonth, type BudgetItem, type MonthlyBudget } from './monthlyBudget'
import { plannedMonths, setMonths } from '../test/months'
const item=(id:string,amount=10000):BudgetItem=>({id,name:id,categoryId:'c',entryAmountPence:amount,frequency:'monthly',amountPence:amount,destination:{kind:'account',accountId:'a'},funding:'proportional'})
it('carries items on by month, and keeps one added in January when others change in May',()=>{let b=defaultMonthlyBudget();b.categories=[{id:'c',name:'Bills'}];b.accounts=[{id:'a',name:'Bank',ownerPersonIds:['nick']}];b=updateBudgetAtMonth(b,'2026-11',()=>[item('nov',10000)]);b=updateBudgetAtMonth(b,'2027-05',()=>[item('may',30000)]);expect(resolveBudget(b,'2027-01').items[0]?.id).toBe('nov');expect(resolveBudget(b,'2027-01').sourceMonth).toBe('2026-11');b=updateBudgetAtMonth(b,'2027-01',xs=>[...xs,item('jan',5000)]);expect(resolveBudget(b,'2027-02').items.map(x=>x.id)).toEqual(['nov','jan']);expect(resolveBudget(b,'2027-05').items.map(x=>x.id)).toEqual(['may','jan'])})
it('leaves a month empty when every item stops',()=>{let b=defaultMonthlyBudget();b.categories=[{id:'c',name:'Bills'}];b.accounts=[{id:'a',name:'Bank',ownerPersonIds:[]}];b=updateBudgetAtMonth(b,'2026-11',()=>[item('x')]);b=updateBudgetAtMonth(b,'2027-01',()=>[]);expect(resolveBudget(b,'2027-01').items).toEqual([]);expect(resolveBudget(b,'2026-12').items[0]?.id).toBe('x')})
it('resolves independent income changes without changing budgets',()=>{let b=defaultMonthlyBudget();b.incomeSources=[{id:'job',personId:'nick',name:'Job',type:'employment',baseAmountPence:400000,changes:{}},{id:'parents',personId:'nick',name:'Parents',type:'additional',baseAmountPence:0,changes:{}}];b=updateIncomeAtMonth(b,'2027-01','parents',40000);expect(resolveIncomeSources(b,'2026-12').map(x=>x.amountPence)).toEqual([400000,0]);expect(resolveIncomeSources(b,'2027-01').map(x=>x.amountPence)).toEqual([400000,40000]);expect(b.items).toEqual([])})

it('tells apart months that changed, carried over, came before the plan and have always applied', () => {
  let budget = defaultMonthlyBudget()
  expect(resolveBudget(budget, '2026-10')).toMatchObject({ sourceMonth: null, hasExplicitBudget: false, importedBaseline: false, items: [] })
  setMonths(budget, {}, [item('legacy')])
  budget = updateBudgetAtMonth(budget, '2026-11', () => [])
  expect(resolveBudget(budget, '2026-10')).toMatchObject({ sourceMonth: null, hasExplicitBudget: false, importedBaseline: true, items: [item('legacy')] })
  expect(resolveBudget(budget, '2026-11')).toMatchObject({ sourceMonth: '2026-11', hasExplicitBudget: true, importedBaseline: false, items: [] })
  expect(resolveBudget(budget, '2026-12')).toMatchObject({ sourceMonth: '2026-11', hasExplicitBudget: false, importedBaseline: false, items: [] })
})

it('runs an edit on through a later month where only another item changes', () => {
  let budget = defaultMonthlyBudget()
  budget = updateBudgetAtMonth(budget, '2026-11', () => [item('rent')])
  budget = updateBudgetAtMonth(budget, '2027-03', items => [...items, item('holiday')])
  budget = updateBudgetAtMonth(budget, '2026-12', items => items.map(row => ({ ...row, name: 'New rent', entryAmountPence: 12000, amountPence: 12000, funding: 'single', singleFunderId: 'nick', destination: { kind: 'account', accountId: 'new-bank' } })))
  expect(resolveBudget(budget, '2026-11').items).toEqual([item('rent')])
  expect(resolveBudget(budget, '2027-02').items[0]).toMatchObject({ name: 'New rent', amountPence: 12000, singleFunderId: 'nick', destination: { kind: 'account', accountId: 'new-bank' } })
  expect(resolveBudget(budget, '2027-03').items).toMatchObject([{ id: 'rent', name: 'New rent', amountPence: 12000 }, item('holiday')])
})

it('preserves later income changes and start dates when correcting an earlier month', () => {
  let budget = defaultMonthlyBudget()
  budget.incomeSources = [{ id: 'pay', personId: 'nick', name: 'Pay', type: 'employment', baseAmountPence: 100000, baseEffectiveFrom: '2026-11', changes: { '2027-03': 200000 } }]
  budget = updateIncomeAtMonth(budget, '2026-12', 'pay', 0)
  expect(resolveIncomeSources(budget, '2026-10')).toEqual([])
  expect(resolveIncomeSources(budget, '2026-11')[0]?.amountPence).toBe(100000)
  expect(resolveIncomeSources(budget, '2027-02')[0]?.amountPence).toBe(0)
  expect(resolveIncomeSources(budget, '2027-03')[0]?.amountPence).toBe(200000)
  expect(budget.items).toEqual([])
})

it('adds a recurring income source that starts at its month', () => {
  const b = addIncomeSource(defaultMonthlyBudget(), '2026-11', { personId: 'nick', name: 'Pay', type: 'employment', baseAmountPence: 250000 })
  expect(b.incomeSources).toMatchObject([{ personId: 'nick', name: 'Pay', type: 'employment', baseAmountPence: 250000, baseEffectiveFrom: '2026-11', changes: {} }])
  expect(resolveIncomeSources(b, '2026-10')).toEqual([])
  expect(resolveIncomeSources(b, '2027-01').map(x => x.amountPence)).toEqual([250000])
})

describe('changeBudgetThrough', () => {
  const item = (pence: number): BudgetItem => ({ id: 'a', name: 'Going out', categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', funding: 'equal', destination: { kind: 'account', accountId: 'x' } })
  const budget = { ...defaultMonthlyBudget(), ...plannedMonths({ '2027-01': [item(40000)], '2027-03': [item(42000)] }) }
  const cut = (items: BudgetItem[]) => items.map(row => ({ ...row, amountPence: row.amountPence - 10000, entryAmountPence: row.entryAmountPence - 10000 }))
  const at = (b: MonthlyBudget, month: string) => resolveBudget(b, month).items[0]!.amountPence

  it('makes one change for the whole range and gives the old amounts back after it', () => {
    const next = changeBudgetThrough(budget, '2027-02', '2027-07', cut)
    expect([at(next, '2027-01'), at(next, '2027-02'), at(next, '2027-03'), at(next, '2027-07'), at(next, '2027-08')]).toEqual([40000, 30000, 30000, 30000, 42000])
  })
  it('keeps a change just after the end as it is', () => {
    const next = changeBudgetThrough(budget, '2027-02', '2027-02', cut)
    expect(at(next, '2027-03')).toBe(42000)
  })
})

describe('an edit runs until that item’s own next change', () => {
  const start = () => updateBudgetAtMonth({ ...defaultMonthlyBudget(), categories: [{ id: 'c', name: 'Bills' }], accounts: [{ id: 'a', name: 'Bank', ownerPersonIds: [] }], pots: [{ id: 'fun', name: 'Fun', accountId: 'a' }] }, '2026-10', () => [item('energy', 14800), item('film', 299)])
  const price = (id: string, pence: number) => (items: BudgetItem[]) => items.map(row => row.id === id ? { ...row, entryAmountPence: pence, amountPence: pence } : row)
  const amounts = (budget: MonthlyBudget, month: string) => Object.fromEntries(resolveBudget(budget, month).items.map(row => [row.id, row.amountPence]))
  /** Film club goes up in June, before anything else is edited. */
  const filmInJune = () => updateBudgetAtMonth(start(), '2027-06', price('film', 899))

  it('keeps energy at £165.00 when Film club changes in June', () => {
    const budget = updateBudgetAtMonth(filmInJune(), '2027-01', price('energy', 16500))
    expect(amounts(budget, '2026-12')).toEqual({ energy: 14800, film: 299 })
    expect(amounts(budget, '2027-01')).toEqual({ energy: 16500, film: 299 })
    expect(amounts(budget, '2027-06')).toEqual({ energy: 16500, film: 899 })
  })
  it('keeps an item added in January when Film club changes in June', () => {
    const budget = updateBudgetAtMonth(filmInJune(), '2027-01', items => [...items, item('gym', 2500)])
    expect(amounts(budget, '2027-06')).toEqual({ energy: 14800, film: 899, gym: 2500 })
  })
  it('keeps an item removed in January gone when Film club changes in June', () => {
    const budget = updateBudgetAtMonth(filmInJune(), '2027-01', items => items.filter(row => row.id !== 'energy'))
    expect(amounts(budget, '2027-06')).toEqual({ film: 899 })
  })
  it('keeps Film club in the pot it moved to in January when its price changes in June', () => {
    const budget = updateBudgetAtMonth(filmInJune(), '2027-01', items => items.map(row => row.id === 'film' ? { ...row, destination: { kind: 'pot', potId: 'fun' } } : row))
    expect(resolveBudget(budget, '2027-06').items.find(row => row.id === 'film')).toMatchObject({ amountPence: 899, destination: { kind: 'pot', potId: 'fun' } })
  })
})
