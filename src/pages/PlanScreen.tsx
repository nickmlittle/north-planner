import { useEffect, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'
import { Plus } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetImpact } from '../domain/budgetImpact'
import { localDate } from '../domain/cardTracker'
import { budgetDateMarkers, incomeDateMarkers } from '../domain/monthlyBudget'
import { longDayDate } from '../formatting/date'
import { formatMonth as monthLabel, monthName, nearMonth } from '../formatting/month'
import { contentIcon, PageLayout, usePhoneLayout, useToast } from '../components/ui'
import { PANEL_SLOT_ID } from '../components/ui/Sheet'
import { useSidePanel } from '../components/ui/useSidePanel'
import { MonthHeading } from './MonthHeading'
import { IncomeSheet } from './PlanIncome'
import { PlanFigure } from './PlanAnswer'
import { PlanRest } from './PlanRest'
import { statusTab } from './sectionStatus'
import { PlanPage, type PlanPageHandle } from './PlanPage'
import { planState } from '../domain/sectionsModel'
import { useMonthBudget } from './budget/useMonthBudget'
import { usePlanView, type PlanBrowse } from './budget/usePlanView'
import type { PlanDestination, SettingsSection } from '../state/navigation'
import { MOBILE_QUERY } from '../breakpoints'

type Props = { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; saveStatus?: string; accountBacked?: boolean; month?: string; today?: string; onMonthChange?: (month: string) => void; planDestination?: PlanDestination | null; onClearPlanDestination?: () => void; onViewPayday?: () => void; reviewPersonId?: string; onViewAffectedTransfers?: (impact: BudgetImpact) => void; planItemId?: string; onOpenSettings?: (section: SettingsSection) => void; onOpenPayday?: (month: string) => void; browse?: PlanBrowse; onBrowse?: (browse: PlanBrowse) => void }
const subscribeMobile = (callback: () => void) => { const media = window.matchMedia?.(MOBILE_QUERY); media?.addEventListener('change', callback); return () => media?.removeEventListener('change', callback) }
const getMobile = () => !window.matchMedia || window.matchMedia(MOBILE_QUERY).matches

/**
 * Plan: one month's answer, its items, and what else there is to do with the month beside them. Its browsing state
 * (search, filters, open groups) and its dialogs live here.
 */
export function PlanScreen({document,setDocument,month:sharedMonth,onMonthChange,planDestination,onClearPlanDestination,onViewPayday,reviewPersonId,onViewAffectedTransfers,planItemId,today=localDate(),onOpenPayday,browse,onBrowse}:Props) {
 const mobilePresentation=useSyncExternalStore(subscribeMobile,getMobile,()=>false)
 const [localMonth,setLocalMonth]=useState(()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`})
 const month=sharedMonth??localMonth
 const setMonth=onMonthChange??setLocalMonth
 const budget=useMonthBudget(document,month)
 const planView=usePlanView({budget,month,view:'plan',planDestination,planItemId,reviewPersonId,mobilePresentation,initialBrowse:browse})
 const {query,ownerFilter,categoryFilter}=planView
 useEffect(()=>{onBrowse?.({query,owner:ownerFilter,category:categoryFilter})},[onBrowse,query,ownerFilter,categoryFilter])
 const plan=useRef<PlanPageHandle>(null)
 // Income opens from a person's Change, the empty plan, or a link that arrives with northEditIncome.
 const [incomeOpen,setIncomeOpen]=useState(()=>!!window.history.state?.northEditIncome)
 const [startsOnPay]=useState(incomeOpen)
 const {show:notify,toast}=useToast()
 const scopedPlan=mobilePresentation&&!!planDestination
 const addItem=()=>plan.current?.addItem()
 // The links' place beside the list, which the item and income sheets take while they're open. Below two columns the links follow the list.
 const beside=useSidePanel()
 const started=document.budget.items.length>0
 const heading=<MonthHeading id="plan-month" text={nearMonth(month,today)} month={month} today={today} onChange={setMonth} budgetMarkers={budgetDateMarkers(document.budget)} incomeMarkers={incomeDateMarkers(document.budget)}/>
 const rest=started&&<PlanRest document={document} month={month} today={today} onAdd={addItem} onOpenPayday={onOpenPayday}/>
 // Phones show Items or Pay, once there's a plan or pay to say something about. One destination is its items alone.
 const phone=usePhoneLayout()
 const answered=!scopedPlan&&(started||budget.incomes.length>0)
 const over=phone&&answered&&planState(document,month,today).perPerson.some(row=>row.spare<0)
 return <>
 <PageLayout className="page-frame--reading plan-page north-foundation" bodyClassName="home-grid plan-grid"
  header={{title:`Plan, ${monthLabel(month)}`,titleText:'Plan',monthLabel:monthLabel(month),date:longDayDate(today),basis:budget.carriedOverNote?`Plan ${budget.carriedOverNote[0]!.toLowerCase()}${budget.carriedOverNote.slice(1)}`:undefined,
   actions:<button type="button" className="button button--outline" onClick={addItem}><Plus {...contentIcon}/>Add item</button>,
   menu:mobilePresentation?<button type="button" className="page-header-icon" aria-label="Add item" onClick={addItem}><Plus {...contentIcon}/></button>:undefined}}
  phoneTitle={<div className="north-foundation">{heading}</div>} figure={answered&&<div className="north-foundation"><PlanFigure document={document} month={month} today={today}/></div>}
  sections={{label:'Plan sections',initial:startsOnPay?'pay':undefined,tabs:answered?[{id:'items',label:'Items'},{id:'pay',label:'Pay',...over?statusTab('attention'):{}}]:[]}}>{parts=><>
   <PlanPage ref={plan} parts={parts} rest={rest} today={today} document={document} setDocument={setDocument} month={month} budget={budget} planView={planView} mobilePresentation={mobilePresentation} heading={heading} onEditIncome={()=>setIncomeOpen(true)} notify={notify} scoped={scopedPlan} planDestination={planDestination} planItemId={planItemId} onClearPlanDestination={onClearPlanDestination} onViewPayday={onViewPayday} onViewAffectedTransfers={onViewAffectedTransfers}/>
   {!parts.phone&&!scopedPlan&&(started||beside)&&<aside id={beside?PANEL_SLOT_ID:undefined} className="tasks plan-panel" aria-label={`More for ${monthName(month)}`}>
    {rest&&<div className="plan-panel__rest">{rest}</div>}
   </aside>}
 </>}</PageLayout>
 {incomeOpen&&<IncomeSheet document={document} setDocument={setDocument} month={month} notify={notify} onClose={()=>setIncomeOpen(false)}/>}
 {toast}
 </>
}
