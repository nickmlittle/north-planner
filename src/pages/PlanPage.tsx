import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type Ref, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { updateBudgetAtMonth, type BudgetItem } from '../domain/monthlyBudget'
import { budgetImpact, type BudgetImpact } from '../domain/budgetImpact'
import { commitItemBatch, type BudgetItemBatch } from '../domain/budgetItemDrafts'
import { PageFrameRegions } from '../components/PageFrame'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ImpactPreview } from '../components/ImpactPreview'
import { EmptyState, useToast } from '../components/ui'
import { PLAN_FILTER_MIN_ITEMS } from './planListConfig'
import { BudgetItemEditor } from './BudgetItemEditor'
import { PlanToolbar } from './PlanToolbar'
import { PlanTable } from './PlanTable'
import { PlanDates } from './PlanDates'
import { localDate } from '../domain/cardTracker'
import { groupPlanItems, planDestinationLabel as destinationFilterLabel, planGroupKey, planItemLabels } from './planRows'
import { shortAccountLabels } from './budgetLabels'
import type { MonthBudget } from './budget/useMonthBudget'
import type { PlanView } from './budget/usePlanView'
import { formatMonth as monthLabel } from '../formatting/month'
import type { PlanDestination } from '../state/navigation'
import { useShortcut } from '../state/shortcuts'
import { Segmented } from '../components/ui/Segmented'
import { shiftMonth } from '../domain/cardTracker'
import { monthStartWindow } from '../domain/monthStart'
import { planChanges } from '../domain/planChanges'
import { WhatsChanged } from './WhatsChanged'
import { PlanAnswer } from './PlanAnswer'
import { PlanIncome } from './PlanIncome'
import { CategorySheet } from './PlanCategory'
import { itemPeopleAmounts } from '../domain/budgetTransfers'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import type { BudgetCategory } from '../domain/monthlyBudget'

/** What the shared title bar can ask of Plan. */
export type PlanPageHandle = { addItem: () => void; editIncome: () => void }

type Props = { ref?: Ref<PlanPageHandle>; document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; month: string; budget: MonthBudget; planView: PlanView; mobilePresentation: boolean; scoped: boolean; planDestination?: PlanDestination | null; planItemId?: string; onClearPlanDestination?: () => void; onReturnToTransfers?: () => void; hasTransfersOrigin?: boolean; onViewAffectedTransfers?: (impact: BudgetImpact) => void; today?: string }

/** Plan (§1.6): the answer, the changes line, Income, then search and filters, the grouped items, and adding and editing them. Rendered inside MonthlyBudget's frame. */
export function PlanPage({ref,document,setDocument,month,budget,planView,mobilePresentation,scoped:scopedPlan,planDestination,planItemId,onClearPlanDestination,onReturnToTransfers,hasTransfersOrigin,onViewAffectedTransfers,today=localDate()}:Props) {
 const {resolved,items,adults,incomes,editScopeLabel,labels,shortLabels,total,transferAccounts,ownerOrder,transfers}=budget
 const person=devicePerson(useStoredTransferPerson(),adults.map(adult=>adult.id))
 // Income in Plan (C3): its sheet opens from the line, the title bar's options, or a link that arrives with northEditIncome.
 const [incomeOpen,setIncomeOpen]=useState(()=>!!window.history.state?.northEditIncome)
 const openIncome=()=>setIncomeOpen(true)
 const [categorySheet,setCategorySheet]=useState<{category?:BudgetCategory}|null>(null)
 const itemPeople=itemPeopleAmounts(transfers)
 const people=transfers.people.map(row=>({personId:row.personId,name:adults.find(adult=>adult.id===row.personId)?.name??'Person'}))
 const {query,updateSearch,captureBrowseScroll,ownerFilter,setOwnerFilter,categoryFilter,setCategoryFilter,openGroups,setOpenGroups,groupsOpenByDefault,grouping,chooseGrouping,destinationItems,reviewPerson}=planView
 // ⌘K's "Add item" from another screen arrives with the editor open (history state northAddItem), and Home's
 // Renewal sheet's "Edit the item" with that item's editor open (northEditItem).
 const [arrivingItem]=useState(()=>{const id=window.history.state?.northEditItem;return typeof id==='string'?items.find(row=>row.id===id):undefined})
 const [editor,setEditor]=useState(()=>!!window.history.state?.northAddItem||!!arrivingItem),[editingItem,setEditingItem]=useState<BudgetItem|undefined>(arrivingItem),[editorTemplate,setEditorTemplate]=useState<BudgetItem>(),[editorSession,setEditorSession]=useState(0)
 const {show:showToast,toast}=useToast()
 // What's changed's check view (audit 8, D6) only for Home's "Check <Month>'s plan" task (history state northWhatsChanged),
 // until PR 17 retires it; otherwise the answer's "N changes since <Month> ›" opens the change rows.
 const [checking]=useState(()=>!!window.history.state?.northWhatsChanged)
 const [fromHome]=useState(()=>!!window.history.state?.northFromHome&&checking)
 const changeCount=(()=>{const changes=planChanges(document,shiftMonth(month,-1),month);return changes.items.length+changes.income.length})()
 const showChanges=checking&&(changeCount>0||monthStartWindow(document,today)?.month===month||fromHome)
 const [planMode,setPlanMode]=useState<'changes'|'all'>(()=>checking?'changes':'all')
 const planFocusItem=useRef<string|null>(planItemId??null)
 useEffect(()=>{const state=window.history.state;if(state?.northAddItem||state?.northEditItem||state?.northEditIncome){const rest={...state};delete rest.northAddItem;delete rest.northEditItem;delete rest.northEditIncome;window.history.replaceState(rest,'')}},[])
 // A later jump to an item (⌘K while on Plan) focuses it too.
 useLayoutEffect(()=>{if(planItemId)planFocusItem.current=planItemId},[planItemId])
 const planDestinationHeading=useRef<HTMLDivElement>(null),previousPlanDestination=useRef<string|null>(null)
 const [confirm,setConfirm]=useState<{title:string;body:ReactNode;confirmLabel:string;onConfirm:()=>void;returnFocusTo:()=>HTMLElement|null|undefined}|null>(null)
 const planDestinationLabel=destinationFilterLabel(document,planDestination,shortLabels)
 const start=(item?:BudgetItem,template?:BudgetItem)=>{setEditingItem(item);setEditorTemplate(template);setEditorSession(session=>session+1);setEditor(true)}
 const duplicate=(item:BudgetItem)=>start(undefined,item)
 useImperativeHandle(ref,()=>({addItem:()=>start(),editIncome:openIncome}))
 useShortcut({keys:'n',description:'Add item',group:'This page',run:()=>start()})
 /** "Groceries saved", with View affected Payday steps when the change moves money. */
 const saved=(text:string,impact:BudgetImpact|null)=>showToast(text,impact&&onViewAffectedTransfers?{label:'View affected Payday steps',onClick:()=>onViewAffectedTransfers(impact)}:undefined)
 const saveBatch=(batch:BudgetItemBatch,{another}:{another:boolean}={another:false})=>{
  const result=commitItemBatch(document,month,batch)
  if('error' in result)return result.error
  const financial=result.items.some(updated=>{const old=items.find(row=>row.id===updated.id);return !old||old.entryAmountPence!==updated.entryAmountPence||old.frequency!==updated.frequency||old.funding!==updated.funding||old.singleFunderId!==updated.singleFunderId||JSON.stringify(old.destination)!==JSON.stringify(updated.destination)||JSON.stringify(old.contributions)!==JSON.stringify(updated.contributions)||JSON.stringify(old.customShares)!==JSON.stringify(updated.customShares)})
  const preview=financial?budgetImpact(document,result.document,month,result.items.map(item=>item.id)):undefined
  if(preview&&'error' in preview)return {field:'rows' as const,message:preview.error}
  setDocument(current=>{const latest=commitItemBatch(current,month,batch);return 'error' in latest?current:latest.document})
  // Open the groups the saved items sit in, so they are on screen.
  const savedLabels=planItemLabels(result.document,shortAccountLabels(result.document.budget.accounts,adults))
  setOpenGroups(open=>({...open,...Object.fromEntries(result.items.map(row=>[planGroupKey(row,grouping,savedLabels),true]))}))
  const impact=preview&&'impact' in preview&&(preview.impact.accounts.length||preview.impact.beforeBalancePence!==preview.impact.afterBalancePence)?preview.impact:null
  saved(`${result.items[0]?.name??'Item'} ${batch.editingId?'saved':'added'}`,impact)
  // ⌘↵ "Add and start another" keeps the editor open for the next item.
  if(!another)setEditor(false)
 }
 const removeItem=(item:BudgetItem,menu?:HTMLElement|null)=>{const next={...document,budget:updateBudgetAtMonth(document.budget,month,old=>old.filter(i=>i.id!==item.id))};setConfirm({title:`Remove ${item.name}?`,body:<ImpactPreview label="Before removing" scopeText={`Changes apply: ${editScopeLabel}.`} result={budgetImpact(document,next,month,[])} document={next}/>,confirmLabel:'Remove item',returnFocusTo:()=>menu?.isConnected?menu:window.document.querySelector<HTMLElement>('.budget-v3-table-wrap'),onConfirm:()=>setDocument(current=>({...current,budget:updateBudgetAtMonth(current.budget,month,old=>old.filter(i=>i.id!==item.id))}))})}
 const searchMode=!!query.trim()
 const {groups:planGroups,matching:matchingItems}=groupPlanItems(destinationItems,{query,owner:ownerFilter,category:categoryFilter},labels,grouping,transferAccounts.map(account=>account.accountId),ownerOrder)
 const searchRef=useRef<HTMLInputElement>(null)
 const planDestinationSignature=planDestination?`${month}:${planDestination.kind}:${planDestination.id}`:null
 useLayoutEffect(()=>{
  if(planDestinationSignature===previousPlanDestination.current)return
  previousPlanDestination.current=planDestinationSignature
  if(planDestinationSignature){if(mobilePresentation)window.scrollTo({top:0});planDestinationHeading.current?.focus({preventScroll:true})}
 },[planDestinationSignature,mobilePresentation])
 // An item opened from Month's payday steps: focus its row once it renders (usePlanView opens its group), or the search if it's gone.
 useLayoutEffect(()=>{
  if(!planFocusItem.current)return
  const target=Array.from(window.document.querySelectorAll<HTMLButtonElement>('[data-budget-item-id]')).find(button=>button.dataset.budgetItemId===planFocusItem.current)
  if(target){target.focus({preventScroll:true});target.scrollIntoView?.({block:'center'});planFocusItem.current=null}
  else if(!items.some(row=>row.id===planFocusItem.current)){searchRef.current?.focus({preventScroll:true});planFocusItem.current=null}
 })
 const showPlanFilters=items.length>=PLAN_FILTER_MIN_ITEMS||searchMode||ownerFilter!=='All'||categoryFilter!=='All'
 const destination=planDestination?{label:planDestinationLabel,onClear:onClearPlanDestination,onBack:onReturnToTransfers,backLabel:hasTransfersOrigin?'Back to Payday':'View Payday'}:undefined
 const renderToolbar=items.length||planDestination?({count,keys,expand}:{count:string;keys?:ReactNode;expand?:{anyOpen:boolean;toggle:()=>void}})=><PlanToolbar query={query} onQueryChange={updateSearch} onSearchStart={captureBrowseScroll} inputRef={searchRef} showFilters={showPlanFilters} owner={ownerFilter} onOwnerChange={setOwnerFilter} ownerOrder={ownerOrder} category={categoryFilter} onCategoryChange={setCategoryFilter} categories={document.budget.categories} grouping={searchMode?undefined:{value:grouping,onChange:chooseGrouping}} count={count} keys={keys} expand={expand} destination={destination} destinationRef={planDestinationHeading} compact={mobilePresentation} onAdd={mobilePresentation&&!scopedPlan?()=>start():undefined}/>:undefined
 const datesCount=(()=>{const n=matchingItems.filter(item=>item.bill).length;return `${n} ${n===1?'bill':'bills'}`})()
 const firstRun=!Object.keys(document.budget.snapshots).length&&document.budget.importedBaseline===undefined
 const clearAll=()=>{updateSearch('');setOwnerFilter('All');setCategoryFilter('All')}
 const firstRunEmpty=<div className="budget-first-run"><EmptyState heading="h2" title="Start your plan" action={<><button type="button" className="primary-button" onClick={()=>start()}>Add your first budget item</button>{!incomes.length&&<button type="button" className="secondary-button" onClick={openIncome}>Add income</button>}</>}>Add rent, bills, savings: anything you pay each month.{!incomes.length&&<> <span className="budget-first-run-income">No income yet, so there’s nothing to split.</span></>}</EmptyState></div>
 const planEmpty=!items.length&&!planDestination&&firstRun?firstRunEmpty
  :!items.length&&!planDestination?<EmptyState title={resolved.sourceMonth||resolved.importedBaseline?`No items for ${monthLabel(month)} yet`:`No budget for ${monthLabel(month)} yet`} action={<button type="button" className="primary-button" onClick={()=>start()}>Add item</button>}>{resolved.sourceMonth||resolved.importedBaseline?'This budget has no items yet.':'There is no budget for this month yet.'} Add what you pay each month.</EmptyState>
  :!matchingItems.length?planDestination&&!destinationItems.length?<EmptyState title={`No items go to ${planDestinationLabel} for ${monthLabel(month)}`}/>
   :<EmptyState title={searchMode?`No items match “${query.trim()}”`:'No items match these filters'} action={<button type="button" className="secondary-button" onClick={clearAll}>Clear filters</button>}>{searchMode?'Within the current filters.':'Within this destination and the Owner and Category filters.'}</EmptyState>:null
 return <>
 <PageFrameRegions contentWidth="wide" summary={<div className="plan-summary" role="region" aria-label="Plan summary">
  <PlanAnswer document={document} month={month} person={person} mobile={mobilePresentation} onItems={reviewPerson}/>
  <PlanIncome document={document} setDocument={setDocument} month={month} notify={text=>showToast(text)} open={incomeOpen} onOpenChange={setIncomeOpen}/>
 </div>}>
 <section className="budget-v3-workspace" id="budget-plan-panel" aria-label="Budget planning">
 {showChanges&&!planDestination&&items.length>0&&<div className="plan-view-switch"><Segmented label="Plan view" value={planMode} onChange={value=>setPlanMode(value as 'changes'|'all')} options={[{value:'changes',label:`What’s changed · ${changeCount}`},{value:'all',label:`All ${items.length} items`}]}/></div>}
 {showChanges&&!planDestination&&items.length>0&&planMode==='changes'?<WhatsChanged document={document} setDocument={setDocument} month={month} labels={labels} today={today} fromHome={fromHome} onEdit={item=>start(item)} onAdd={()=>start()} onEditIncome={openIncome} onBack={()=>window.history.back()}/>:<>{planItemId&&!items.some(item=>item.id===planItemId)&&<p role="status">That budget item is no longer available for {monthLabel(month)}.</p>}
 {grouping==='dates'&&!searchMode&&items.length>0?<>{renderToolbar?.({count:datesCount})}<PlanDates document={document} month={month} items={matchingItems} labels={labels} today={today} onEdit={item=>start(item)}/></>:<PlanTable document={document} setDocument={setDocument} month={month} editScopeLabel={editScopeLabel} groups={planGroups} labels={labels} query={query} planDestination={planDestination} view="plan" mobilePresentation={mobilePresentation} scoped={scopedPlan} openGroups={openGroups} onOpenGroupsChange={setOpenGroups} groupsOpenByDefault={groupsOpenByDefault} grouping={grouping} renderToolbar={renderToolbar} planTotalPence={total} filterKey={`${ownerFilter}\u0000${categoryFilter}\u0000${grouping}`} editorOpen={editor} empty={planEmpty}
  onEdit={(item,amountPence)=>start(amountPence===undefined?item:{...item,entryAmountPence:amountPence,amountPence})} onRemove={removeItem} onDuplicate={duplicate} onQuickEditOpen={()=>{}} onAmountSaved={(name,impact)=>saved(`${name} saved`,impact)} focusFallback={()=>searchRef.current?.focus({preventScroll:true})}
  people={people} itemPeople={itemPeople} onRenameCategory={id=>{const category=document.budget.categories.find(row=>row.id===id);if(category)setCategorySheet({category})}} onAddCategory={()=>setCategorySheet({})}/>}
 </>}
 {toast}</section>
 </PageFrameRegions>
 {confirm&&<ConfirmDialog title={confirm.title} confirmLabel={confirm.confirmLabel} danger returnFocusTo={confirm.returnFocusTo} onCancel={()=>setConfirm(null)} onConfirm={()=>{confirm.onConfirm();setConfirm(null)}}>{confirm.body}</ConfirmDialog>}
 {categorySheet&&<CategorySheet document={document} setDocument={setDocument} category={categorySheet.category} notify={text=>showToast(text)} onClose={()=>setCategorySheet(null)}/>}
 {editor&&<BudgetItemEditor key={editorSession} document={document} month={month} item={editingItem} template={editorTemplate} onDuplicate={editingItem&&(()=>duplicate(editingItem))} onSave={saveBatch} onClose={()=>setEditor(false)} onRemove={editingItem&&(()=>{const id=editingItem.id;setEditor(false);setDocument(current=>({...current,budget:updateBudgetAtMonth(current.budget,month,old=>old.filter(i=>i.id!==id))}))})}/>}
 </>
}
