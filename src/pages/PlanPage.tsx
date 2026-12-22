import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Dispatch, type Ref, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { updateBudgetAtMonth, type BudgetItem } from '../domain/monthlyBudget'
import { itemFrom, type PlanLine } from '../domain/planAhead'
import { budgetImpact, type BudgetImpact } from '../domain/budgetImpact'
import { commitItemBatch, type BudgetItemBatch } from '../domain/budgetItemDrafts'
import { EmptyState, type PageLayoutParts } from '../components/ui'
import { coverNeed } from '../domain/coverNeed'
import { useCoverStep } from './useCoverStep'
import { BudgetItemEditor } from './BudgetItemEditor'
import { PlanToolbar } from './PlanToolbar'
import { PlanTable } from './PlanTable'
import { groupPlanItems, matchesPlanDestination, ownerAccountsLabel, planDestinationLabel as destinationFilterLabel, planGroupKey, planItemLabels } from './planRows'
import { shortAccountLabels } from './budgetLabels'
import type { MonthBudget } from './budget/useMonthBudget'
import type { PlanView } from './budget/usePlanView'
import { formatMonth as monthLabel } from '../formatting/month'
import type { PlanDestination } from '../state/navigation'
import { PlanAnswer } from './PlanAnswer'
import { CategorySheet } from './PlanCategory'
import { useViewerPerson } from '../state/transferPerson'
import type { BudgetCategory } from '../domain/monthlyBudget'
import { useFormEdit } from '../state/sharedEditing'
import type { EditBase } from '../state/useSharedHouseholdBudget'

/** What the page's header and links can ask of the list. */
export type PlanPageHandle = { addItem: () => void; openItem: (itemId: string) => void }

type Props = { ref?: Ref<PlanPageHandle>; document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; /** The plan's month: this one, or an earlier one, read only. */ month: string; /** A later month the link named: an item it opens starts a price change there. */ linked?: string; past: boolean; budget: MonthBudget; /** What the list holds: each item now and its next change. */ lines: PlanLine[]; planView: PlanView; mobilePresentation: boolean; /** The phone's layout: Items, Coming up and Pay as its sections. */ parts: PageLayoutParts; onNow: () => void; onEditIncome: () => void; notify: (text: string, action?: { label: string; onClick: () => void }) => void; scoped: boolean; planDestination?: PlanDestination | null; planItemId?: string; onClearPlanDestination?: () => void; onViewPayday?: () => void; onViewAffectedTransfers?: (impact: BudgetImpact) => void; today: string }

/** Plan's two sections, the month's answer and its items, and adding and editing them. Rendered in PlanScreen's grid. */
export function PlanPage({ref,document,setDocument,month,linked,past,budget,lines,planView,mobilePresentation,parts,onNow,onEditIncome,notify,scoped:scopedPlan,planDestination,planItemId,onClearPlanDestination,onViewPayday,onViewAffectedTransfers,today}:Props) {
 const {resolved,adults,incomes,labels,shortLabels,transferAccounts}=budget
 const person=useViewerPerson(adults.map(adult=>adult.id))
 const [categorySheet,setCategorySheet]=useState<{category?:BudgetCategory}|null>(null)
 const edit=useFormEdit(setDocument)
 const {query,updateSearch,endSearch,captureBrowseScroll,ownerFilter,setOwnerFilter,openGroups,setOpenGroups,grouping,chooseGrouping,destinationItems,reviewPerson}=planView
 // Home's renewal sheet can open the item's editor (northEditItem).
 const [arrivingItem]=useState(()=>{const id=window.history.state?.northEditItem;return typeof id==='string'&&!past?itemFrom(document.budget,id,month):undefined})
 const [editor,setEditor]=useState(()=>!!arrivingItem),[editingItem,setEditingItem]=useState<BudgetItem|undefined>(arrivingItem?.item),[openedMonth,setEditorMonth]=useState(arrivingItem?.month??month),[editorTemplate,setEditorTemplate]=useState<BudgetItem>(),[editorName,setEditorName]=useState<string>(),[editorFrom,setEditorFrom]=useState(linked),[editorSession,setEditorSession]=useState(0)
 // Left open into a new month, the form changes that one.
 const editorMonth=openedMonth<month?month:openedMonth
 // Shared: what the budget said when the editor opened.
 const [editorBase,setEditorBase]=useState<EditBase|null>(()=>arrivingItem?edit.capture():null)
 const planFocusItem=useRef<string|null>(planItemId??null),addedItem=useRef<string|null>(null)
 /** A new item in view: its sheet closes on it. */
 const showNew=()=>{setEditor(false);planFocusItem.current=addedItem.current;parts.show('items')}
 const cover=useCoverStep({document,setDocument,today,say:(text,undo)=>notify(text,undo&&{label:'Undo',onClick:undo}),onDone:showNew})
 useEffect(()=>{const state=window.history.state;if(state?.northEditItem||state?.northEditIncome){const rest={...state};delete rest.northEditItem;delete rest.northEditIncome;window.history.replaceState(rest,'')}},[])
 useLayoutEffect(()=>{if(planItemId)planFocusItem.current=planItemId},[planItemId])
 const planDestinationHeading=useRef<HTMLDivElement>(null),previousPlanDestination=useRef<string|null>(null)
 const planDestinationLabel=destinationFilterLabel(document,planDestination,shortLabels)
 const start=(item?:BudgetItem,template?:BudgetItem,from=month,name?:string)=>{cover.end();setEditorName(name);setEditorFrom(undefined);setEditingItem(item);setEditorMonth(from);setEditorTemplate(template);setEditorSession(session=>session+1);setEditorBase(edit.capture());setEditor(true)}
 const duplicate=(item:BudgetItem)=>start(undefined,item)
 // An item that hasn't started is edited from the month it does.
 const openItem=(itemId:string)=>{const found=itemFrom(document.budget,itemId,month);if(found)start(found.item,undefined,found.month)}
 useImperativeHandle(ref,()=>({addItem:()=>start(),openItem}))
 /** "Groceries saved", with View affected Payday steps when the change moves money. */
 const saved=(text:string,impact:BudgetImpact|null)=>notify(text,impact&&onViewAffectedTransfers?{label:'View affected Payday steps',onClick:()=>onViewAffectedTransfers(impact)}:undefined)
 const saveBatch=(batch:BudgetItemBatch,firstPayment?:string)=>{
  // A new item starts in its first payment's month.
  const from=firstPayment?.slice(0,7)??editorMonth
  // An edit is checked against what the editor was opened on; adding is safe on the budget as it is now.
  const result=commitItemBatch(batch.editingId&&editorBase?editorBase.document:document,from,batch)
  if('error' in result)return result.error
  const financial=result.items.some(updated=>{const old=itemFrom(document.budget,updated.id,from)?.item;return !old||old.entryAmountPence!==updated.entryAmountPence||old.frequency!==updated.frequency||old.funding!==updated.funding||old.singleFunderId!==updated.singleFunderId||JSON.stringify(old.destination)!==JSON.stringify(updated.destination)||JSON.stringify(old.contributions)!==JSON.stringify(updated.contributions)||JSON.stringify(old.customShares)!==JSON.stringify(updated.customShares)})
  const preview=financial?budgetImpact(document,result.document,from,result.items.map(item=>item.id)):undefined
  if(preview&&'error' in preview)return {field:'rows' as const,message:preview.error}
  const update=(current:BudgetDocument)=>{const latest=commitItemBatch(current,from,batch);return 'error' in latest?current:latest.document}
  if(batch.editingId){const kept=edit.apply(editorBase,update);if(kept)return {kept}}
  else setDocument(update)
  // Open the groups the saved items sit in, so they are on screen.
  const savedLabels=planItemLabels(result.document,shortAccountLabels(result.document.budget.accounts,adults))
  setOpenGroups(open=>({...open,...Object.fromEntries(result.items.map(row=>[planGroupKey(row,grouping,savedLabels),true]))}))
  const impact=preview&&'impact' in preview&&(preview.impact.accounts.length||preview.impact.beforeBalancePence!==preview.impact.afterBalancePence)?preview.impact:null
  const item=result.items[0]!,done=()=>saved(`${item.name} ${batch.editingId?'saved':'added'}`,impact)
  if(batch.editingId){done();setEditor(false);return}
  // What was typed to add it is in the plan now, so the list shows it among the rest, and nothing else hides it.
  endSearch()
  if(ownerFilter!=='All'&&result.items.some(row=>savedLabels.ownerGroup(row)!==ownerFilter))setOwnerFilter('All')
  if(planDestination&&!result.items.some(row=>matchesPlanDestination(row,planDestination,savedLabels)))onClearPlanDestination?.()
  addedItem.current=item.id
  // Its pot was filled before it was in the plan, so the sheet asks for what it's short by before it closes.
  const need=coverNeed(document,result.document,item,firstPayment!,today)
  if(need&&cover.start(need,item.name,done))return
  done()
  showNew()
 }
 const searchMode=!!query.trim()
 const {groups:planGroups,matching:matchingItems}=groupPlanItems(destinationItems,{query,owner:ownerFilter},labels,grouping,transferAccounts.map(account=>account.accountId))
 const typed=query.trim(),named=typed.toLocaleLowerCase()
 // Every item counts here, not only what's showing, so a hidden one isn't added twice.
 const add=searchMode&&!past&&!lines.some(line=>line.item.name.trim().toLocaleLowerCase()===named)?typed:undefined
 // Matches the chip or the destination hides, so the plan isn't said to lack them.
 const hidden=!matchingItems.length&&(ownerFilter!=='All'||!!planDestination)&&(!searchMode||lines.some(line=>labels.matchesSearch(line.item,query)))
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
  if(target){target.focus({preventScroll:true});target.scrollIntoView?.({block:'center'});planFocusItem.current=null;
   // Changing section puts the page to that section's top after this, so it's asked again once that's done.
   window.requestAnimationFrame(()=>{if(target.isConnected)target.scrollIntoView?.({block:'center'})})}
  else if(!lines.some(line=>line.item.id===planFocusItem.current)){searchRef.current?.focus({preventScroll:true});planFocusItem.current=null}
 })
 const destination=planDestination?{label:planDestinationLabel,onClear:onClearPlanDestination,onBack:onViewPayday,backLabel:'View Payday'}:undefined
 const renderToolbar=lines.length||planDestination?({count,total,onGo}:{count:string;total?:string;onGo:()=>void})=><PlanToolbar query={query} onQueryChange={updateSearch} onSearchStart={captureBrowseScroll} onGo={onGo} inputRef={searchRef} owner={ownerFilter} onOwnerChange={setOwnerFilter} grouping={mobilePresentation?undefined:{value:grouping,onChange:chooseGrouping}} count={count} total={total} destination={destination} destinationRef={planDestinationHeading}/>:undefined
 const firstRun=!document.budget.items.length
 const payShown=!scopedPlan&&(!firstRun||incomes.length>0)
 const firstRunEmpty=<div className="budget-first-run"><EmptyState heading="h2" title="Start your plan" action={<><button type="button" className="button button--primary" onClick={()=>start()}>Add your first item</button>{!incomes.length&&<button type="button" className="button button--quiet" onClick={onEditIncome}>Add income</button>}</>}>Add what you pay each month: rent, bills, savings.{!incomes.length&&' Add each person’s pay too, so North can split it.'}</EmptyState></div>
 const planEmpty=!lines.length&&!planDestination&&firstRun?firstRunEmpty
  :!lines.length&&!planDestination?<EmptyState title={resolved.sourceMonth||resolved.importedBaseline?`No items for ${monthLabel(month)} yet`:`No plan for ${monthLabel(month)} yet`} action={past?undefined:<button type="button" className="button button--outline" onClick={()=>start()}>Add item</button>}>{past?undefined:'Add what you pay each month.'}</EmptyState>
  :planDestination&&!destinationItems.length?<EmptyState title={`No items go to ${planDestinationLabel} for ${monthLabel(month)}`}/>
  :hidden?<EmptyState title={`No items${searchMode?` match “${typed}”`:''} in ${ownerFilter==='All'?planDestinationLabel:ownerAccountsLabel(ownerFilter)}`}/>
  // An earlier month has nothing to add, so the heading alone says it isn't there.
  :!matchingItems.length&&!add?<EmptyState title={`No items match “${typed}”`}/>:null
 return <>
 {(!parts.phone||payShown)&&<PlanAnswer document={document} month={month} today={today} past={past} person={person} mobile={mobilePresentation} headed={!parts.phone} figures={payShown} onNow={onNow} onItems={personId=>{reviewPerson(personId);parts.show('items',{focus:true})}} onIncome={onEditIncome} panel={parts.panel('pay')}/>}
 <section className="section plan-items" id="budget-plan-panel" aria-label="Plan items" {...parts.panel('items')}>
 {planItemId&&!lines.some(line=>line.item.id===planItemId)&&<p className="note" role="status">That item is no longer in the plan for {monthLabel(month)}.</p>}
 <PlanTable document={document} setDocument={setDocument} month={month} today={today} groups={planGroups} lines={new Map(lines.map(line=>[line.item.id,line]))} labels={labels} query={query} planDestination={planDestination} mobilePresentation={mobilePresentation} scoped={scopedPlan} openGroups={openGroups} onOpenGroupsChange={setOpenGroups} grouping={grouping} renderToolbar={renderToolbar} filterKey={`${ownerFilter}\u0000${grouping}`} editorOpen={editor} readOnly={past} empty={planEmpty} add={add}
  onAdd={name=>start(undefined,undefined,month,name)} onOpen={item=>openItem(item.id)} onPriceSaved={saved} focusFallback={()=>searchRef.current?.focus({preventScroll:true})}
  onRenameCategory={id=>{const category=document.budget.categories.find(row=>row.id===id);if(category)setCategorySheet({category})}} onAddCategory={()=>setCategorySheet({})}/>
</section>
 {categorySheet&&<CategorySheet document={document} setDocument={setDocument} category={categorySheet.category} notify={text=>notify(text)} onClose={()=>setCategorySheet(null)}/>}
 {editor&&<BudgetItemEditor key={editorSession} document={document} month={editorMonth} today={today} item={editingItem} template={editorTemplate} name={editorName} from={editorFrom} step={cover.step} onDuplicate={editingItem&&(()=>duplicate(editingItem))} onSave={saveBatch} onClose={()=>setEditor(false)} onRemove={editingItem&&(()=>{const id=editingItem.id;const kept=edit.apply(editorBase,current=>({...current,budget:updateBudgetAtMonth(current.budget,editorMonth,old=>old.filter(i=>i.id!==id))}));if(!kept)setEditor(false);return kept})}/>}
 </>
}
