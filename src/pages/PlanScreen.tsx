import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'
import { Plus } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetImpact } from '../domain/budgetImpact'
import { localDate, monthOf } from '../domain/cardTracker'
import { planAhead, planLines } from '../domain/planAhead'
import { longDayDate } from '../formatting/date'
import { formatMonth as monthLabel, nearMonth } from '../formatting/month'
import { nextChangeLine } from '../formatting/planAheadWords'
import { contentIcon, PageLayout, usePhoneLayout, useToast, type PageLayoutParts } from '../components/ui'
import { PANEL_SLOT_ID } from '../components/ui/Sheet'
import { useSidePanel } from '../components/ui/useSidePanel'
import { IncomeSheet } from './PlanIncome'
import { PlanFigure } from './PlanAnswer'
import { PlanAhead } from './PlanAhead'
import { statusTab } from './sectionStatus'
import { PlanPage, type PlanPageHandle } from './PlanPage'
import { paydayMonths, planFit } from '../domain/sectionsModel'
import { useMonthBudget } from './budget/useMonthBudget'
import { usePlanView, type PlanBrowse } from './budget/usePlanView'
import type { PlanDestination, SettingsSection } from '../state/navigation'
import { MOBILE_QUERY } from '../breakpoints'

type Props = { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; saveStatus?: string; accountBacked?: boolean; /** The month a link names. Later ones open Coming up there; earlier ones are read only. */ month?: string; today?: string; /** null: back to now. */ onMonthChange?: (month: string | null) => void; planDestination?: PlanDestination | null; onClearPlanDestination?: () => void; onViewPayday?: () => void; reviewPersonId?: string; onViewAffectedTransfers?: (impact: BudgetImpact) => void; planItemId?: string; onOpenSettings?: (section: SettingsSection) => void; onOpenPayday?: (month: string) => void; browse?: PlanBrowse; onBrowse?: (browse: PlanBrowse) => void }
const subscribeMobile = (callback: () => void) => { const media = window.matchMedia?.(MOBILE_QUERY); media?.addEventListener('change', callback); return () => media?.removeEventListener('change', callback) }
const getMobile = () => !window.matchMedia || window.matchMedia(MOBILE_QUERY).matches

/**
 * Plan: the plan as it is now, its items, and what's coming up beside them. Dates belong to changes, not to the page. Its
 * browsing state (search, chip, open groups) and its dialogs live here.
 */
export function PlanScreen({document,setDocument,month:linkedMonth,onMonthChange,planDestination,onClearPlanDestination,onViewPayday,reviewPersonId,onViewAffectedTransfers,planItemId,today=localDate(),onOpenPayday,browse,onBrowse}:Props) {
 const mobilePresentation=useSyncExternalStore(subscribeMobile,getMobile,()=>false)
 // Worked out from today each time, so an open page follows it into a new month: a link to the month it was then meant now.
 const now=monthOf(today),[arrivedIn,setArrivedIn]=useState({month:linkedMonth,now})
 if(arrivedIn.month!==linkedMonth)setArrivedIn({month:linkedMonth,now})
 const sharedMonth=linkedMonth===arrivedIn.now?undefined:linkedMonth
 const linked=sharedMonth&&sharedMonth>now?sharedMonth:undefined,past=!!sharedMonth&&sharedMonth<now
 const month=past?sharedMonth:now
 const budget=useMonthBudget(document,month)
 // An earlier month lists only what it had, with nothing after it.
 const lines=useMemo(()=>past?budget.items.map(item=>({item,now:item})):planLines(document.budget,month),[document,month,past,budget.items])
 const planView=usePlanView({budget,items:lines.map(line=>line.item),month,view:'plan',planDestination,planItemId,reviewPersonId,mobilePresentation,initialBrowse:browse})
 const {query,ownerFilter}=planView
 useEffect(()=>{onBrowse?.({query,owner:ownerFilter})},[onBrowse,query,ownerFilter])
 const plan=useRef<PlanPageHandle>(null)
 // Income opens from a person's Change, the empty plan, a pay change coming up, or a link that arrives with northEditIncome. It holds the month to change it from.
 const [income,setIncome]=useState<string|null>(()=>!past&&window.history.state?.northEditIncome?linked??now:null)
 // A later month's link opens Coming up there, unless it asks for something of its own.
 const [arrival]=useState(()=>({section:income?'pay':linked&&!window.history.state?.northEditItem&&!planDestination&&!reviewPersonId&&!planItemId?'coming':undefined,month:linked}))
 const {show:notify,toast}=useToast()
 const scopedPlan=mobilePresentation&&!!planDestination
 const addItem=()=>plan.current?.addItem()
 // The links' place beside the list, which the item and income sheets take while they're open. Below two columns the links follow the list.
 const beside=useSidePanel()
 const started=document.budget.items.length>0
 const months=useMemo(()=>past?null:planAhead(document,now,linked),[document,now,linked,past])
 const payday=useMemo(()=>paydayMonths(document,today).live.month,[document,today])
 const goNow=()=>onMonthChange?.(null)
 const ahead=(parts?:PageLayoutParts)=>started&&<PlanAhead document={document} now={now} today={today} shown={month} months={months} arrive={arrival.section==='coming'?arrival.month:undefined} payday={payday} onItem={id=>plan.current?.openItem(id)} onPay={(_,from)=>setIncome(from)} onOpenPayday={onOpenPayday} onLookBack={mobilePresentation?undefined:onMonthChange} panel={parts?.panel('coming')}/>
 // Phones show Items, Coming up or Pay, once there's a plan or pay to say something about. One destination is its items alone.
 const phone=usePhoneLayout()
 const answered=!scopedPlan&&(started||budget.incomes.length>0)
 const over=phone&&answered&&planFit(document,month).perPerson.some(row=>row.spare<0),aheadOver=phone&&!!months?.some(row=>!row.fit.fits)
 return <>
 <PageLayout className="page-frame--reading plan-page north-foundation" bodyClassName="home-grid plan-grid"
  header={{title:past?`Plan, ${monthLabel(month)}`:'Plan',titleText:'Plan',monthLabel:past?monthLabel(month):undefined,date:longDayDate(today),basis:answered&&months?nextChangeLine(months,today):undefined,
   actions:past?undefined:<button type="button" className="button button--outline" onClick={addItem}><Plus {...contentIcon}/>Add item</button>}}
  phoneTitle={<p className="page-header-title" aria-hidden="true">Plan</p>} figure={answered&&<div className="north-foundation"><PlanFigure document={document} month={month}/></div>}
  card={phone&&past&&<p className="plan-past"><span>The plan in {nearMonth(month,today)}</span><button type="button" className="button button--quiet" onClick={goNow}>Back to now</button></p>}
  sections={{label:'Plan sections',initial:arrival.section,tabs:answered?[{id:'items',label:'Items'},...started&&!past?[{id:'coming',label:'Coming up',...aheadOver?statusTab('attention'):{}}]:[],{id:'pay',label:'Pay',...over?statusTab('attention'):{}}]:[]}}>{parts=><>
   <PlanPage ref={plan} parts={parts} past={past} onNow={goNow} today={today} document={document} setDocument={setDocument} month={month} linked={linked} budget={budget} lines={lines} planView={planView} mobilePresentation={mobilePresentation} onEditIncome={()=>setIncome(now)} notify={notify} scoped={scopedPlan} planDestination={planDestination} planItemId={planItemId} onClearPlanDestination={onClearPlanDestination} onViewPayday={onViewPayday} onViewAffectedTransfers={onViewAffectedTransfers}/>
   {parts.phone?answered&&!past&&ahead(parts):!scopedPlan&&(started||beside)&&<aside id={beside?PANEL_SLOT_ID:undefined} className="tasks plan-panel" aria-label="Coming up in the plan">
    <div className="plan-panel__rest">{ahead()}</div>
   </aside>}
 </>}</PageLayout>
 {income&&<IncomeSheet document={document} setDocument={setDocument} now={now} from={income} notify={notify} onClose={()=>setIncome(null)}/>}
 {toast}
 </>
}
