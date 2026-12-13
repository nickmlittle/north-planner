import { useMemo } from 'react'
import type { BudgetDocument } from '../../domain/budgetDocument'
import { budgetTransfers } from '../../domain/budgetTransfers'
import { buildTransferInstructions, type TransferInstructions } from '../../domain/transferInstructions'
import { budgetEditScope, resolveBudget, resolveIncomeSources } from '../../domain/monthlyBudget'
import { orderTransferAccounts, paydayPlans } from '../../domain/personTransfers'
import { accountOptionLabels, shortAccountLabels } from '../budgetLabels'
import { planItemLabels, planOwnerOrder } from '../planRows'
import { editScopeLead as editScopeLeadText, formatEditScope, formatMonth as monthLabel } from '../../formatting/month'


/** Everything Plan and Transfers both read from the document for one month. Pure: no state. */
function monthBudget(document: BudgetDocument, month: string) {
 const resolved=resolveBudget(document.budget,month), items=resolved.items, adults=document.household.adults
 const editScope=budgetEditScope(document.budget,month),editScopeLabel=formatEditScope(editScope),editScopeLead=editScopeLeadText(editScope)
 const incomes=resolveIncomeSources(document.budget,month), transfers=budgetTransfers(document.budget,adults.map(p=>p.id),month,items)
 let instructions:TransferInstructions|undefined
 try{instructions=buildTransferInstructions(document,month)}catch{/* Keep the comparison view available; unavailable instructions are labelled below. */}
 const unfundedItems=items.filter(item=>transfers.unresolvedItemIds.includes(item.id))
 const accountLabels=accountOptionLabels(document.budget.accounts,adults)
 // One short account name wherever a destination is shown; the long labels only order Transfers.
 const shortLabels=shortAccountLabels(document.budget.accounts,adults)
 const labels=planItemLabels(document,shortLabels)
 const total=items.reduce((sum,item)=>sum+item.amountPence,0)
 const transferAccounts=orderTransferAccounts(transfers.accounts,instructions,document.budget.accounts,adults.map(person=>person.id),accountLabels)
 const personPlans=paydayPlans(document,month,transferAccounts,instructions)
 const snapshotsWithoutMonth=()=>{const snapshots={...document.budget.snapshots};delete snapshots[month];return snapshots}
 const previousBudget=resolved.hasExplicitBudget?resolveBudget({...document.budget,snapshots:snapshotsWithoutMonth()},month):null
 const revertLabel=!previousBudget?undefined:previousBudget.sourceMonth?`Go back to the ${monthLabel(previousBudget.sourceMonth)} budget`:previousBudget.importedBaseline?'Go back to the imported budget':`Clear the ${monthLabel(month)} budget`
 const revertReplacement=!previousBudget?undefined:previousBudget.sourceMonth?`the budget from ${monthLabel(previousBudget.sourceMonth)}`:previousBudget.importedBaseline?'the imported legacy budget':'no budget'
 const available=transfers.availablePence
 const ownerOrder=planOwnerOrder(adults)
 // Only a carried-over budget needs a note: the month button already names the month, and the picker marks budget and income changes.
 const carriedOverNote=resolved.hasExplicitBudget?null:resolved.sourceMonth?`Carried over from ${resolved.sourceMonth.slice(0,4)===month.slice(0,4)?monthLabel(resolved.sourceMonth).split(' ')[0]:monthLabel(resolved.sourceMonth)}`:resolved.importedBaseline?'Carried over from the imported budget':null
 return {resolved,items,adults,editScopeLabel,editScopeLead,incomes,transfers,instructions,unfundedItems,shortLabels,labels,total,transferAccounts,personPlans,snapshotsWithoutMonth,revertLabel,revertReplacement,available,ownerOrder,carriedOverNote}
}

export type MonthBudget = ReturnType<typeof monthBudget>

/** monthBudget, worked out once per document and month. */
export function useMonthBudget(document: BudgetDocument, month: string) {
 return useMemo(()=>monthBudget(document,month),[document,month])
}
