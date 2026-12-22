import { expect, it } from 'vitest'
import { decodeBudgetDocument, migrateV2BudgetDocument, newBudgetDocument, removeAdult, renameAdult, type Scenario } from './budgetDocument'
import { resolveBudget } from './monthlyBudget'
it('loads legacy accounts and round-trips typed accounts while rejecting unknown types',()=>{const d=newBudgetDocument();d.budget.accounts=[{id:'legacy',name:'Old name',ownerPersonIds:[]},{id:'typed',name:'Everyday',ownerPersonIds:[],provider:'Monzo',accountTypeId:'current-account'}];expect(decodeBudgetDocument(JSON.parse(JSON.stringify(d)))).toEqual(d);expect(decodeBudgetDocument({...d,budget:{...d.budget,accounts:[{...d.budget.accounts[1],accountTypeId:'unknown'}]}})).toBeNull()})
it('starts empty at document version 4',()=>{const d=newBudgetDocument();expect(d.version).toBe(4);expect(d.budget).toMatchObject({accounts:[],pots:[],categories:[],items:[],incomeSources:[]});expect(decodeBudgetDocument(JSON.parse(JSON.stringify(d)))).toEqual(d)})
it('migrates legacy item and income values deterministically',()=>{const old={version:2,household:{name:'Home',adults:[{id:'nick',name:'Nick'},{id:'immy',name:'Immy'}]},workflow:{setupComplete:true},budget:{accounts:[{id:'hl',name:'HL',ownerName:'Immy'}],pots:[{id:'pot',name:'ISA',accountId:'hl'}],categories:['Savings'],incomes:[{personId:'nick',monthlyNetPence:400000,mode:'all-income',liveOnPence:0,surplusPotId:''}],lines:[{id:'item',category:'Savings',ownerName:'Immy',name:'ISA',entryAmountPence:50000,frequency:'monthly',amountPence:50000,potId:'pot',funding:'proportional'}],monthOverrides:{'2026-11':{lines:[]}}}};const migrated=migrateV2BudgetDocument(old)!;expect(migrated.version).toBe(4);expect(resolveBudget(migrated.budget,'2026-11').items).toEqual([]);expect(resolveBudget(migrated.budget,'2026-12').items[0]).toMatchObject({id:'item',categoryId:'legacy-category:0',destination:{kind:'pot',potId:'pot'}});expect(migrated.budget.accounts[0]?.ownerPersonIds).toEqual(['immy']);expect(migrateV2BudgetDocument(old)).toEqual(migrated)})
it('rejects broken references and protects referenced adults from removal',()=>{const d=newBudgetDocument();d.household.adults=[{id:'nick',name:'Nick'}];d.budget.accounts=[{id:'a',name:'Bank',ownerPersonIds:['nick']}];expect(removeAdult(d,'nick')).toEqual(d);expect(decodeBudgetDocument({...d,budget:{...d.budget,accounts:[{id:'a',name:'Bank',ownerPersonIds:['missing']}]}})).toBeNull()})
it('renames stable person records without changing ownership references',()=>{const d=newBudgetDocument();d.household.adults=[{id:'nick',name:'Nick'}];d.budget.accounts=[{id:'a',name:'Bank',ownerPersonIds:['nick']}];const next=renameAdult(d,'nick','Nicholas');expect(next.household.adults[0]?.name).toBe('Nicholas');expect(next.budget.accounts[0]?.ownerPersonIds).toEqual(['nick'])})
it('migrates the production v2 object-category and pot-categoryId shape',()=>{const old={version:2,household:{name:'Home',adults:[{id:'nick',name:'Nick'}]},workflow:{setupComplete:true},budget:{accounts:[{id:'account',name:'Joint Nationwide'}],pots:[{id:'pot',name:'Joint Monzo Bills',accountId:'account',categoryId:'cat',kind:'spending'}],categories:[{id:'cat',name:'Financing'}],incomes:[],lines:[],incomeChanges:{'2026-11':[{personId:'nick',monthlyNetPence:425000,mode:'all-income',liveOnPence:0,surplusPotId:''}]}}};const migrated=migrateV2BudgetDocument(old);expect(migrated).not.toBeNull();expect(migrated?.budget.categories).toEqual([{id:'cat',name:'Financing'}]);expect(migrated?.budget.pots[0]).toMatchObject({id:'pot',accountId:'account'});expect(migrated?.budget.accounts[0]).toMatchObject({legacyOwner:'Unassigned',ownerPersonIds:[]});expect(migrated?.budget.incomeSources[0]?.changes['2026-11']).toBe(425000)})

const wedding: Scenario = { id: 's1', name: 'Wedding', savedAt: '2026-12-14T09:00:00.000Z', kind: 'cut', cuts: [{ potId: 'going-out', pence: 10000 }], months: 6, from: '2027-02', into: { newPot: { name: 'Wedding', accountId: 'joint' } } }
const car: Scenario = { id: 's2', name: 'Car', savedAt: '2026-12-15T09:00:00.000Z', kind: 'want', goal: { amount: 300000, potId: 'car', by: '2027-08', pots: ['going-out'] } }

it('decodes saved scenarios even when the pot no longer exists', () => {
  const document = newBudgetDocument()
  const gone: Scenario = { ...car, goal: { amount: 300000, potId: 'deleted-pot', by: '2027-08', pots: ['also-gone'] } }
  expect(decodeBudgetDocument({ ...document, scenarios: [gone, wedding] })?.scenarios).toStrictEqual([gone, wedding])
  expect(decodeBudgetDocument({ ...document, scenarios: [{ id: 1 }] })).toBeNull()
  expect(decodeBudgetDocument({ ...document, scenarios: [{ ...wedding, cuts: [{ potId: 'going-out' }] }] })).toBeNull()
})

it('keeps pinned pots through a round trip', () => {
  const pinned = { ...newBudgetDocument(), pins: ['holiday', 'deleted-pot'] }
  expect(decodeBudgetDocument(JSON.parse(JSON.stringify(pinned)))).toStrictEqual(pinned)
})

it('drops anything in the pins that is not a pot id, rather than refusing the budget', () => {
  const document = newBudgetDocument()
  expect(decodeBudgetDocument({ ...document, pins: ['holiday', 1, null] })).toStrictEqual({ ...document, pins: ['holiday'] })
  for (const pins of ['x', null, {}, [], [1]]) expect(decodeBudgetDocument({ ...document, pins })).toStrictEqual(document)
})
