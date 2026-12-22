import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type Ref, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { updateBudgetAtMonth, type BudgetItem } from '../domain/monthlyBudget'
import { itemFrom } from '../domain/planAhead'
import { budgetImpact, type BudgetImpact } from '../domain/budgetImpact'
import { commitItemBatch, type BudgetItemBatch } from '../domain/budgetItemDrafts'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { EmptyState, type PageLayoutParts } from '../components/ui'
import { PLAN_FILTER_MIN_ITEMS } from './planListConfig'
import { BudgetItemEditor } from './BudgetItemEditor'
import { PlanToolbar } from './PlanToolbar'
import { PlanTable } from './PlanTable'
import { groupPlanItems, planDestinationLabel as destinationFilterLabel, planGroupKey, planItemLabels } from './planRows'
import { shortAccountLabels } from './budgetLabels'
import { RemovalImpact } from './budget/RemovalImpact'
import type { MonthBudget } from './budget/useMonthBudget'
import type { PlanView } from './budget/usePlanView'
import { formatMonth as monthLabel } from '../formatting/month'
import type { PlanDestination } from '../state/navigation'
import { PlanAnswer } from './PlanAnswer'
import { CategorySheet } from './PlanCategory'
import { itemPeopleAmounts } from '../domain/budgetTransfers'
import { useViewerPerson } from '../state/transferPerson'
import type { BudgetCategory } from '../domain/monthlyBudget'
import { useFormEdit } from '../state/sharedEditing'
import type { EditBase } from '../state/useSharedHouseholdBudget'

/** What the page's header and links can ask of the list. */
export type PlanPageHandle = { addItem: () => void; openItem: (itemId: string) => void }

type Props = { ref?: Ref<PlanPageHandle>; document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; /** The plan's month: this one, or an earlier one, read only. */ month: string; past: boolean; budget: MonthBudget; planView: PlanView; mobilePresentation: boolean; /** The phone's layout: Items, Coming up and Pay as its sections. */ parts: PageLayoutParts; onNow: () => void; onEditIncome: () => void; notify: (text: string, action?: { label: string; onClick: () => void }) => void; scoped: boolean; planDestination?: PlanDestination | null; planItemId?: string; onClearPlanDestination?: () => void; onViewPayday?: () => void; onViewAffectedTransfers?: (impact: BudgetImpact) => void; today: string }

/** Plan's two sections, the month's answer and its items, and adding and editing them. Rendered in PlanScreen's grid. */
export function PlanPage({ref,document,setDocument,month,past,budget,planView,mobilePresentation,parts,onNow,onEditIncome,notify,scoped:scopedPlan,planDestination,planItemId,onClearPlanDestination,onViewPayday,onViewAffectedTransfers,today}:Props) {
 const {resolved,items,adults,incomes,labels,shortLabels,transferAccounts,ownerOrder,transfers}=budget
 const person=useViewerPerson(adults.map(adult=>adult.id))
 const [categorySheet,setCategorySheet]=useState<{category?:BudgetCategory}|null>(null)
 const edit=useFormEdit(setDocument)
 const itemPeople=itemPeopleAmounts(transfers)
 const people=transfers.people.map(row=>({personId:row.personId,name:adults.find(adult=>adult.id===row.personId)?.name??'Person'}))
 const {query,updateSearch,captureBrowseScroll,ownerFilter,setOwnerFilter,categoryFilter,setCategoryFilter,openGroups,setOpenGroups,groupsOpenByDefault,grouping,chooseGrouping,destinationItems,reviewPerson}=planView
 // Home's renewal sheet can open the item's editor (northEditItem).
 const [arrivingItem]=useState(()=>{const id=window.history.state?.northEditItem;return typeof id==='string'&&!past?itemFrom(document.budget,id,month):undefined})
 const [editor,setEditor]=useState(()=>!!arrivingItem),[editingItem,setEditingItem]=useState<BudgetItem|undefined>(arrivingItem?.item),[editorMonth,setEditorMonth]=useState(arrivingItem?.month??month),[editorTemplate,setEditorTemplate]=useState<BudgetItem>(),[editorSession,setEditorSession]=useState(0)
 // Shared: what the budget said when the editor opened.
 const [editorBase,setEditorBase]=useState<EditBase|null>(()=>arrivingItem?edit.capture():null)
 const planFocusItem=useRef<string|null>(planItemId??null)
 useEffect(()=>{const state=window.history.state;if(state?.northEditItem||state?.northEditIncome){const rest={...state};delete rest.northEditItem;delete rest.northEditIncome;window.history.replaceState(rest,'')}},[])
 useLayoutEffect(()=>{if(planItemId)planFocusItem.current=planItemId},[planItemId])
 const planDestinationHeading=useRef<HTMLDivElement>(null),previousPlanDestination=useRef<string|null>(null)
 const [confirm,setConfirm]=useState<{title:string;body:ReactNode;confirmLabel:string;onConfirm:()=>void;returnFocusTo:()=>HTMLElement|null|undefined}|null>(null)
 const planDestinationLabel=destinationFilterLabel(document,planDestination,shortLabels)
 const start=(item?:BudgetItem,template?:BudgetItem,from=month)=>{setEditingItem(item);setEditorMonth(from);setEditorTemplate(template);setEditorSession(session=>session+1);setEditorBase(edit.capture());setEditor(true)}
 const duplicate=(item:BudgetItem)=>start(undefined,item)
 // An item that hasn't started is edited from the month it does.
 const openItem=(itemId:string)=>{const found=itemFrom(document.budget,itemId,month);if(found)start(found.item,undefined,found.month)}
 useImperativeHandle(ref,()=>({addItem:()=>start(),openItem}))
 /** "Groceries saved", with View affected Payday steps when the change moves money. */
 const saved=(text:string,impact:BudgetImpact|null)=>notify(text,impact&&onViewAffectedTransfers?{label:'View affected Payday steps',onClick:()=>onViewAffectedTransfers(impact)}:undefined)
 const saveBatch=(batch:BudgetItemBatch,{another}:{another:boolean}={another:false})=>{
  // An edit is checked against what the editor was opened on; adding is safe on the budget as it is now.
  const result=commitItemBatch(batch.editingId&&editorBase?editorBase.document:document,editorMonth,batch)
  if('error' in result)return result.error
  const financial=result.items.some(updated=>{const old=itemFrom(document.budget,updated.id,editorMonth)?.item;return !old||old.entryAmountPence!==updated.entryAmountPence||old.frequency!==updated.frequency||old.funding!==updated.funding||old.singleFunderId!==updated.singleFunderId||JSON.stringify(old.destination)!==JSON.stringify(updated.destination)||JSON.stringify(old.contributions)!==JSON.stringify(updated.contributions)||JSON.stringify(old.customShares)!==JSON.stringify(updated.customShares)})
  const preview=financial?budgetImpact(document,result.document,editorMonth,result.items.map(item=>item.id)):undefined
  if(preview&&'error' in preview)return {field:'rows' as const,message:preview.error}
  const update=(current:BudgetDocument)=>{const latest=commitItemBatch(current,editorMonth,batch);return 'error' in latest?current:latest.document}
  if(batch.editingId){const kept=edit.apply(editorBase,update);if(kept)return {kept}}
  else setDocument(update)
  // Open the groups the saved items sit in, so they are on screen.
  const savedLabels=planItemLabels(result.document,shortAccountLabels(result.document.budget.accounts,adults))
  setOpenGroups(open=>({...open,...Object.fromEntries(result.items.map(row=>[planGroupKey(row,grouping,savedLabels),true]))}))
  const impact=preview&&'impact' in preview&&(preview.impact.accounts.length||preview.impact.beforeBalancePence!==preview.impact.afterBalancePence)?preview.impact:null
  saved(`${result.items[0]?.name??'Item'} ${batch.editingId?'saved':'added'}`,impact)
  // Adding another item keeps the editor open.
  if(!another)setEditor(false)
 }
 const removeItem=(item:BudgetItem,menu?:HTMLElement|null)=>{const base=edit.capture();const next={...document,budget:updateBudgetAtMonth(document.budget,month,old=>old.filter(i=>i.id!==item.id))};setConfirm({title:`Remove ${item.name}?`,body:<RemovalImpact document={document} next={next} month={month} item={item}/>,confirmLabel:'Remove item',returnFocusTo:()=>menu?.isConnected?menu:window.document.querySelector<HTMLElement>('.budget-v3-table-wrap'),onConfirm:()=>{const kept=edit.apply(base,current=>({...current,budget:updateBudgetAtMonth(current.budget,month,old=>old.filter(i=>i.id!==item.id))}));if(kept)notify(kept)}})}
 const searchMode=!!query.trim()
 const filtered=ownerFilter!=='All'||categoryFilter!=='All'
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
 const destination=planDestination?{label:planDestinationLabel,onClear:onClearPlanDestination,onBack:onViewPayday,backLabel:'View Payday'}:undefined
 const renderToolbar=items.length||planDestination?({count,total,expand}:{count:string;total:string;expand?:{anyOpen:boolean;toggle:()=>void}})=><PlanToolbar query={query} onQueryChange={updateSearch} onSearchStart={captureBrowseScroll} inputRef={searchRef} showFilters={showPlanFilters} owner={ownerFilter} onOwnerChange={setOwnerFilter} ownerOrder={ownerOrder} category={categoryFilter} onCategoryChange={setCategoryFilter} categories={document.budget.categories} grouping={searchMode?undefined:{value:grouping,onChange:chooseGrouping}} count={count} total={total} expand={expand} destination={destination} destinationRef={planDestinationHeading} compact={mobilePresentation}/>:undefined
 const firstRun=!document.budget.items.length
 const payShown=!scopedPlan&&(!firstRun||incomes.length>0)
 const clearAll=()=>{updateSearch('');setOwnerFilter('All');setCategoryFilter('All')}
 const firstRunEmpty=<div className="budget-first-run"><EmptyState heading="h2" title="Start your plan" action={<><button type="button" className="button button--primary" onClick={()=>start()}>Add your first item</button>{!incomes.length&&<button type="button" className="button button--quiet" onClick={onEditIncome}>Add income</button>}</>}>Add what you pay each month: rent, bills, savings.{!incomes.length&&' Add each person’s pay too, so North can split it.'}</EmptyState></div>
 const planEmpty=!items.length&&!planDestination&&firstRun?firstRunEmpty
  :!items.length&&!planDestination?<EmptyState title={resolved.sourceMonth||resolved.importedBaseline?`No items for ${monthLabel(month)} yet`:`No plan for ${monthLabel(month)} yet`} action={past?undefined:<button type="button" className="button button--outline" onClick={()=>start()}>Add item</button>}>{past?undefined:'Add what you pay each month.'}</EmptyState>
  :!matchingItems.length?planDestination&&!destinationItems.length?<EmptyState title={`No items go to ${planDestinationLabel} for ${monthLabel(month)}`}/>
   :<EmptyState title={searchMode?`No items match “${query.trim()}”`:'No items match these filters'} action={filtered?<button type="button" className="button button--quiet" onClick={clearAll}>Clear filters</button>:undefined}>{filtered?searchMode?'Within the current filters.':'Within this destination and the Owner and Category filters.':undefined}</EmptyState>:null
 return <>
 {(!parts.phone||payShown)&&<PlanAnswer document={document} month={month} today={today} past={past} person={person} mobile={mobilePresentation} headed={!parts.phone} figures={payShown} onNow={onNow} onItems={personId=>{reviewPerson(personId);parts.show('items',{focus:true})}} onIncome={onEditIncome} panel={parts.panel('pay')}/>}
 <section className="section plan-items" id="budget-plan-panel" aria-label="Plan items" {...parts.panel('items')}>
 {planItemId&&!items.some(item=>item.id===planItemId)&&<p className="note" role="status">That item is no longer in the plan for {monthLabel(month)}.</p>}
 <PlanTable document={document} setDocument={setDocument} month={month} groups={planGroups} labels={labels} query={query} planDestination={planDestination} view="plan" mobilePresentation={mobilePresentation} scoped={scopedPlan} openGroups={openGroups} onOpenGroupsChange={setOpenGroups} groupsOpenByDefault={groupsOpenByDefault} grouping={grouping} renderToolbar={renderToolbar} filterKey={`${ownerFilter}\u0000${categoryFilter}\u0000${grouping}`} editorOpen={editor} readOnly={past} empty={planEmpty}
  onEdit={(item,amountPence)=>start(amountPence===undefined?item:{...item,entryAmountPence:amountPence,amountPence})} onRemove={removeItem} onDuplicate={duplicate} onQuickEditOpen={()=>{}} onAmountSaved={(name,impact)=>saved(`${name} saved`,impact)} focusFallback={()=>searchRef.current?.focus({preventScroll:true})}
  people={people} itemPeople={itemPeople} onRenameCategory={id=>{const category=document.budget.categories.find(row=>row.id===id);if(category)setCategorySheet({category})}} onAddCategory={()=>setCategorySheet({})}/>
</section>
 {confirm&&<ConfirmDialog title={confirm.title} confirmLabel={confirm.confirmLabel} returnFocusTo={confirm.returnFocusTo} onCancel={()=>setConfirm(null)} onConfirm={()=>{confirm.onConfirm();setConfirm(null)}}>{confirm.body}</ConfirmDialog>}
 {categorySheet&&<CategorySheet document={document} setDocument={setDocument} category={categorySheet.category} notify={text=>notify(text)} onClose={()=>setCategorySheet(null)}/>}
 {editor&&<BudgetItemEditor key={editorSession} document={document} month={editorMonth} item={editingItem} template={editorTemplate} onDuplicate={editingItem&&(()=>duplicate(editingItem))} onSave={saveBatch} onClose={()=>setEditor(false)} onRemove={editingItem&&(()=>{const id=editingItem.id;const kept=edit.apply(editorBase,current=>({...current,budget:updateBudgetAtMonth(current.budget,editorMonth,old=>old.filter(i=>i.id!==id))}));if(!kept)setEditor(false);return kept})}/>}
 </>
}
