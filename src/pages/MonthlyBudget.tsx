import { useRef, useState, useSyncExternalStore, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetImpact } from '../domain/budgetImpact'
import { budgetImpact } from '../domain/budgetImpact'
import { PageFrame } from '../components/PageFrame'
import { formatMonth as monthLabel } from '../formatting/month'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ImpactPreview } from '../components/ImpactPreview'
import { MonthPage } from './MonthPage'
import type { OpenTransactions } from './SpendingMonth'
import { BudgetInfoDialog } from './MobileBudgetViews'
import { PlanPage, type PlanPageHandle } from './PlanPage'
import { BudgetPageHeader } from './budget/BudgetPageHeader'
import { useMonthBudget } from './budget/useMonthBudget'
import { usePlanView } from './budget/usePlanView'
import type { PlanDestination, SettingsSection } from '../state/navigation'
import { MOBILE_QUERY } from '../breakpoints'
import type { AppTarget } from '../state/targets'

type Props = { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; saveStatus?: string; accountBacked?: boolean; view?: 'month' | 'plan'; month?: string; potId?: string | null; closing?: boolean; onOpenPot?: (potId: string | null, month?: string) => void; onOpenTarget?: (target: AppTarget) => void; onOpenPaidBills?: () => void; onOpenClose?: (open: boolean) => void; onOpenSort?: () => void; onOpenTransactions?: OpenTransactions; onOpenStatement?: (statementKey: string) => void; today?: string; onMonthChange?: (month: string) => void; planDestination?: PlanDestination | null; onClearPlanDestination?: () => void; onReturnToTransfers?: () => void; onOpenPlan?: () => void; reviewPersonId?: string; onViewAffectedTransfers?: (impact: BudgetImpact) => void; hasTransfersOrigin?: boolean; planItemId?: string; onOpenSettings?: (section: SettingsSection) => void; onTryIt?: (want?: number) => void }
const subscribeMobile = (callback: () => void) => { const media = window.matchMedia?.(MOBILE_QUERY); media?.addEventListener('change', callback); return () => media?.removeEventListener('change', callback) }
const getMobile = () => !window.matchMedia || window.matchMedia(MOBILE_QUERY).matches

/**
 * The budget for one month, as Plan or Month. Plan's browsing state (search, filters, open groups) and the dialogs
 * both screens open live here, so a trip from Plan to Month and back keeps them; only the active screen renders.
 */
export function MonthlyBudget({document,setDocument,view:sharedView,month:sharedMonth,onMonthChange,planDestination,onClearPlanDestination,onReturnToTransfers,onOpenPlan,reviewPersonId,onViewAffectedTransfers,hasTransfersOrigin,planItemId,potId,closing,onOpenPot=()=>{},onOpenTarget,onOpenPaidBills,onOpenClose=()=>{},onOpenSort=()=>{},onOpenTransactions,onOpenStatement,onOpenSettings=()=>{},today,onTryIt}:Props) {
 const mobilePresentation=useSyncExternalStore(subscribeMobile,getMobile,()=>false)
 const [localMonth,setLocalMonth]=useState(()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`})
 const month=sharedMonth??localMonth
 const setMonth=onMonthChange??setLocalMonth
 const view=sharedView??'plan'
 const budget=useMonthBudget(document,month)
 const planView=usePlanView({budget,month,view,planDestination,planItemId,reviewPersonId,mobilePresentation})
 const plan=useRef<PlanPageHandle>(null)
 const [optionsOpen,setOptionsOpen]=useState(false)
 const monthOptionsRef=useRef<HTMLButtonElement>(null)
 const [confirm,setConfirm]=useState<{title:string;body:ReactNode;confirmLabel:string;onConfirm:()=>void;returnFocusTo:()=>HTMLElement|null|undefined}|null>(null)
 const {revertLabel,revertReplacement,editScopeLabel,snapshotsWithoutMonth}=budget
 // Income is edited on Plan (C3); accounts and pots in Settings, where Back returns here.
 const openIncome=()=>plan.current?.editIncome()
 const openAccounts=()=>onOpenSettings('accounts')
 const removeDate=()=>{
  if(!revertLabel)return
  const next={...document,budget:{...document.budget,snapshots:snapshotsWithoutMonth()}}
  setConfirm({title:`${revertLabel}?`,body:<ImpactPreview label="Before removing" scopeText={`${editScopeLabel} will use ${revertReplacement}.`} result={budgetImpact(document,next,month,[])} document={next}/>,confirmLabel:revertLabel,returnFocusTo:()=>monthOptionsRef.current?.offsetParent?monthOptionsRef.current:window.document.querySelector<HTMLElement>('.budget-v3-month button[aria-haspopup]'),onConfirm:()=>setDocument(current=>{const snapshots={...current.budget.snapshots};delete snapshots[month];return {...current,budget:{...current.budget,snapshots}}})})
 }
 const scopedPlan=mobilePresentation&&view==='plan'&&!!planDestination
 const header=<BudgetPageHeader document={document} month={month} onMonthChange={setMonth} carriedOverNote={budget.carriedOverNote} revertLabel={revertLabel} onRevert={removeDate} mobilePresentation={mobilePresentation} optionsRef={monthOptionsRef} onOpenOptions={()=>setOptionsOpen(true)}
  options={[{label:'Edit income',onSelect:openIncome},{label:'Accounts & pots',onSelect:openAccounts}]} onAddItem={()=>plan.current?.addItem()} onTryIt={onTryIt&&(()=>onTryIt())}/>
 const page=view==='month'
  ?<MonthPage document={document} setDocument={setDocument} month={month} onMonthChange={setMonth} onOpenPlan={onOpenPlan} onOpenPotSettings={()=>onOpenSettings('accounts')} onOpenRules={()=>onOpenSettings('rules')} potId={potId} closing={closing} onOpenPot={onOpenPot} onOpenTarget={onOpenTarget} onOpenPaidBills={onOpenPaidBills} onOpenClose={onOpenClose} onSort={onOpenSort} onOpenTransactions={onOpenTransactions} onOpenStatement={onOpenStatement} today={today}/>
  :<PageFrame afterHeading={header} title={`Plan, ${monthLabel(month)}`} headingClass="route-heading visually-hidden" className={`monthly-budget-page budget-view-plan${scopedPlan?' scoped-plan':''}`} contentWidth="wide" regions={<PlanPage ref={plan} today={today} document={document} setDocument={setDocument} month={month} budget={budget} planView={planView} mobilePresentation={mobilePresentation} scoped={scopedPlan} planDestination={planDestination} planItemId={planItemId} onClearPlanDestination={onClearPlanDestination} onReturnToTransfers={onReturnToTransfers} hasTransfersOrigin={hasTransfersOrigin} onViewAffectedTransfers={onViewAffectedTransfers} onTryIt={onTryIt}/>}/>
 return <>{page}
 {confirm&&<ConfirmDialog title={confirm.title} confirmLabel={confirm.confirmLabel} danger returnFocusTo={confirm.returnFocusTo} onCancel={()=>setConfirm(null)} onConfirm={()=>{confirm.onConfirm();setConfirm(null)}}>{confirm.body}</ConfirmDialog>}
 {optionsOpen&&<BudgetInfoDialog title="Plan options" onClose={()=>setOptionsOpen(false)}>
  <div className="budget-month-actions"><button type="button" className="secondary-button" onClick={()=>{setOptionsOpen(false);openIncome()}}>Edit income</button><button type="button" className="secondary-button" onClick={()=>{setOptionsOpen(false);openAccounts()}}>Accounts &amp; pots</button>{revertLabel&&<button type="button" className="text-button budget-remove-action" onClick={()=>{removeDate();setOptionsOpen(false)}}>{revertLabel}</button>}</div>
 </BudgetInfoDialog>}
 </>
}
