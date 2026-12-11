import { useEffect, useRef, useState, useSyncExternalStore, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetImpact } from '../domain/budgetImpact'
import { budgetImpact } from '../domain/budgetImpact'
import { PageFrame } from '../components/PageFrame'
import { formatMonth as monthLabel } from '../formatting/month'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ImpactPreview } from '../components/ImpactPreview'
import { useToast } from '../components/ui'
import { PlanRest } from './PlanRest'
import { PlanPage, type PlanPageHandle } from './PlanPage'
import { BudgetPageHeader } from './budget/BudgetPageHeader'
import { useMonthBudget } from './budget/useMonthBudget'
import { usePlanView, type PlanBrowse } from './budget/usePlanView'
import type { PlanDestination, SettingsSection } from '../state/navigation'
import { MOBILE_QUERY } from '../breakpoints'

type Props = { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; saveStatus?: string; accountBacked?: boolean; month?: string; today?: string; onMonthChange?: (month: string) => void; planDestination?: PlanDestination | null; onClearPlanDestination?: () => void; onReturnToTransfers?: () => void; reviewPersonId?: string; onViewAffectedTransfers?: (impact: BudgetImpact) => void; hasTransfersOrigin?: boolean; planItemId?: string; onOpenSettings?: (section: SettingsSection) => void; onOpenPayday?: (month: string) => void; browse?: PlanBrowse; onBrowse?: (browse: PlanBrowse) => void }
const subscribeMobile = (callback: () => void) => { const media = window.matchMedia?.(MOBILE_QUERY); media?.addEventListener('change', callback); return () => media?.removeEventListener('change', callback) }
const getMobile = () => !window.matchMedia || window.matchMedia(MOBILE_QUERY).matches

/**
 * Plan: the budget for one month. Its browsing state (search, filters, open groups) and its dialogs live here.
 */
export function PlanScreen({document,setDocument,month:sharedMonth,onMonthChange,planDestination,onClearPlanDestination,onReturnToTransfers,reviewPersonId,onViewAffectedTransfers,hasTransfersOrigin,planItemId,today,onOpenPayday,browse,onBrowse}:Props) {
 const mobilePresentation=useSyncExternalStore(subscribeMobile,getMobile,()=>false)
 const [localMonth,setLocalMonth]=useState(()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`})
 const month=sharedMonth??localMonth
 const setMonth=onMonthChange??setLocalMonth
 const budget=useMonthBudget(document,month)
 const planView=usePlanView({budget,month,view:'plan',planDestination,planItemId,reviewPersonId,mobilePresentation,initialBrowse:browse})
 const {query,ownerFilter,categoryFilter}=planView
 useEffect(()=>{onBrowse?.({query,owner:ownerFilter,category:categoryFilter})},[onBrowse,query,ownerFilter,categoryFilter])
 const plan=useRef<PlanPageHandle>(null)
 const [confirm,setConfirm]=useState<{title:string;body:ReactNode;confirmLabel:string;onConfirm:()=>void;returnFocusTo:()=>HTMLElement|null|undefined}|null>(null)
 const {revertLabel,revertReplacement,editScopeLabel,snapshotsWithoutMonth}=budget
 const removeDate=()=>{
  if(!revertLabel)return
  const next={...document,budget:{...document.budget,snapshots:snapshotsWithoutMonth()}}
  setConfirm({title:`${revertLabel}?`,body:<ImpactPreview label="Before removing" scopeText={`${editScopeLabel} will use ${revertReplacement}.`} result={budgetImpact(document,next,month,[])} document={next}/>,confirmLabel:revertLabel,returnFocusTo:()=>window.document.querySelector<HTMLElement>('.budget-v3-month button[aria-haspopup]'),onConfirm:()=>setDocument(current=>{const snapshots={...current.budget.snapshots};delete snapshots[month];return {...current,budget:{...current.budget,snapshots}}})})
 }
 // Income in Plan: its sheet opens from the line, the title bar's options, or a link that arrives with northEditIncome.
 const [incomeOpen,setIncomeOpen]=useState(()=>!!window.history.state?.northEditIncome)
 const {show:notify,toast}=useToast()
 const rest=<PlanRest document={document} setDocument={setDocument} month={month} incomeOpen={incomeOpen} onIncomeOpenChange={setIncomeOpen} onOpenPayday={onOpenPayday} notify={notify}/>
 const scopedPlan=mobilePresentation&&!!planDestination
 const header=<BudgetPageHeader document={document} month={month} onMonthChange={setMonth} carriedOverNote={budget.carriedOverNote} revertLabel={revertLabel} onRevert={removeDate} onAddItem={()=>plan.current?.addItem()}/>
 const page=<PageFrame shape="workspace" afterHeading={header} hideHeading panel={mobilePresentation?undefined:rest} title={`Plan, ${monthLabel(month)}`} className={`monthly-budget-page budget-view-plan${scopedPlan?' scoped-plan':''}`} contentWidth="wide" regions={<PlanPage ref={plan} today={today} document={document} setDocument={setDocument} month={month} budget={budget} planView={planView} mobilePresentation={mobilePresentation} rest={rest} onEditIncome={()=>setIncomeOpen(true)} notify={notify} scoped={scopedPlan} planDestination={planDestination} planItemId={planItemId} onClearPlanDestination={onClearPlanDestination} onReturnToTransfers={onReturnToTransfers} hasTransfersOrigin={hasTransfersOrigin} onViewAffectedTransfers={onViewAffectedTransfers}/>}/>
 return <>{page}
 {toast}
 {confirm&&<ConfirmDialog title={confirm.title} confirmLabel={confirm.confirmLabel} danger returnFocusTo={confirm.returnFocusTo} onCancel={()=>setConfirm(null)} onConfirm={()=>{confirm.onConfirm();setConfirm(null)}}>{confirm.body}</ConfirmDialog>}
 </>
}
