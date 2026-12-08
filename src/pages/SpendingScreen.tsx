import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, localDate, monthOf, shiftMonth } from '../domain/cardTracker'
import { householdState } from '../domain/householdState'
import { closeMonthPlan } from '../domain/monthStages'
import { monthHappened, monthSummary } from '../domain/monthSummary'
import { formatMonth } from '../formatting/month'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { PageHeader, useMobilePresentation } from '../components/ui'
import { BringInSheet } from './BringInSheet'
import { CloseFlow } from './CloseMonth'
import { changedText } from './closeText'
import { MonthHappenedSection, MonthWent } from './MonthSummaryCard'
import { PotDetail, type OpenTransactions } from './SpendingMonth'
import { SpendingBody } from './SpendingPage'
import type { AppTarget } from '../state/targets'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import { shortAccountLabels } from './budgetLabels'
import { destinationNamer } from './cardLabels'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import './SpendingScreen.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  onMonthChange: (month: string) => void
  /** "Plan for this month", from ⋯. */
  onOpenPlan?: () => void
  /** A pot's page, or the Close <Month> flow, in place of the sections. */
  potId?: string | null
  closing?: boolean
  /** A pot's page, for a month (the ledger's pot links name theirs). */
  onOpenPot: (potId: string | null, month?: string) => void
  /** Unused: the Close flow and Spending › <Month> open each other through `onOpenTarget`. */
  onOpenClose?: (open: boolean) => void
  /** Spending's exception line (K2): where Home's task lands (§2.6). */
  onOpenTarget?: (target: AppTarget) => void
  /** Spending › Amex's Paid bills, from the Amex on Spending's page. */
  onOpenPaidBills?: () => void
  /** Spending's To sort, from Close <Month> and Pots' empty state. */
  onSort: () => void
  /** Settings › Accounts & pots, from a pot page's ⋯. */
  onOpenPotSettings?: () => void
  /** Settings › Sorting rules, from a pot page's Sorts itself here (Spending ↔ Month link F6). */
  onOpenRules?: () => void
  /** Spending › Transactions, from a pot page or an account's one-offs (Spending ↔ Month link F1). */
  onOpenTransactions?: OpenTransactions
  /** A statement's page on Spending, from the Amex pot's page. */
  onOpenStatement?: (statementKey: string) => void
  /** Today, for pace and the month's stage; tests pass a fixed one. */
  today?: string
}

/** "Wednesday 2 December". */
const longDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

/**
 * Spending's page (sections plan §1.4, `SpendingBody`), Spending › <Month> for an earlier month (How it went, its one
 * exception line, how each pot ended, What happened and its ledger), a pot's page, and the Close flow (`CloseFlow`).
 * The Payday flow is its own page (`PaydayFlow`, PR 14).
 */
export function SpendingScreen({ document, setDocument, month, onMonthChange, onOpenPlan, onOpenPotSettings, onOpenRules, onOpenTransactions, onOpenStatement, onOpenTarget, onOpenPaidBills, potId = null, closing = false, onOpenPot, onSort, today = localDate() }: Props) {
  // Check pots is its own flow (sections plan PR 11): the Spending menu, the payday's done card and a pot's Check › open it.
  const checkPots = (pot?: string) => onOpenTarget?.({ flow: 'check', ...pot ? { pot } : {} })
  const [bringingIn, setBringingIn] = useState(false)
  const mobile = useMobilePresentation()
  // Opening a pot or Close <Month> starts at the top; coming back lands on the pots. The page scrolls the window on
  // phones and its own frame on desktop.
  const frame = useRef<HTMLDivElement>(null), detail = potId ? `pot:${potId}` : null, previous = useRef(detail)
  useLayoutEffect(() => {
    if (previous.current === detail) return
    const wasOpen = previous.current
    previous.current = detail
    if (detail) { window.scrollTo?.({ top: 0 }); frame.current?.scrollTo?.({ top: 0 }) }
    else if (wasOpen) window.document.getElementById('month-pots')?.scrollIntoView?.({ block: 'start' })
  }, [detail])
  const label = formatMonth(month)
  const name = label.split(' ')[0]
  const destination = destinationNamer(document)
  // Home's answer (K1): Spending's page reads it, and its month is the now month.
  const names = shortAccountLabels(document.budget.accounts, document.household.adults)
  const person = devicePerson(useStoredTransferPerson(), document.household.adults.map(adult => adult.id))
  const state = householdState(document, today, person, { nameDestination: destination, nameAccount: id => names.get(id) ?? 'Account' })
  // Spending › <Month> (§1.4): an earlier month leads with How it went, then its one exception line.
  const earlier = month < monthOf(today)
  const closePlan = earlier ? closeMonthPlan(document, month, today) : null
  const summary = closePlan?.closedAt ? monthSummary(document, month, today) : null
  const openClose = () => onOpenTarget?.({ flow: 'close', month })
  const closeTask = state.tasks.find(task => task.kind === 'close' && task.key === `close:${month}`)
  const exception = !closePlan || !onOpenTarget ? null
    : closePlan.closedAt ? closePlan.changedSinceClosed.length ? `Changed since closed · ${changedText(document, closePlan)} · Close again` : null
    : closeTask ? `${closeTask.title}${closeTask.meta ? ` · ${closeTask.meta}` : ''}` : `Close ${name}`
  // Spending's header (§1.4): "Spending · December", the date, ‹ November, Trends ›. No stage chip and no sum. An earlier month
  // steps forward too, up to the now month; on phones the months are chevrons, so the header keeps Trends › and its ⋯.
  const compactNav = mobile
  const monthButton = (to: string, back: boolean) => <button type="button" className="secondary-button spending-page-header-nav" onClick={() => onMonthChange(to)} aria-label={`${formatMonth(to).split(' ')[0]} (${back ? 'previous' : 'next'} month)`}>
    {back && <ChevronLeft aria-hidden="true"/>}{!compactNav && formatMonth(to).split(' ')[0]}{!back && <ChevronRight aria-hidden="true"/>}
  </button>
  const header = <PageHeader title={`Spending · ${name}`} titleText={`Spending · ${name}`}
    context={month === state.month ? longDate(today) : undefined}
    actions={<>
      {monthButton(shiftMonth(month, -1), true)}
      {month < state.month && monthButton(shiftMonth(month, 1), false)}
      {onOpenTarget && <button type="button" className="secondary-button spending-page-header-nav" onClick={() => onOpenTarget({ view: 'trends' })}>Trends<ChevronRight aria-hidden="true"/></button>}
      <BudgetOptionsMenu label="More Spending options" options={[
        ...onOpenTarget && !earlier ? [{ label: 'Check pots', onSelect: () => checkPots() }] : [],
        ...onOpenPlan ? [{ label: 'Plan for this month', onSelect: onOpenPlan }] : [],
      ]}/>
    </>}/>
  const card = cardTracker(document).cards[0]
  const happened = earlier && card ? <MonthHappenedSection document={document} month={month} summary={summary} happened={monthHappened(document, month, today)}
    {...onOpenTarget ? { onOpenClose: openClose, onOpenPayday: () => onOpenTarget({ flow: 'payday', month }) } : {}} {...onOpenStatement ? { onOpenBill: onOpenStatement } : {}}/> : null
  const body = <SpendingBody document={document} month={month} today={today} state={state} person={person} onOpenPot={onOpenPot} onOpenWent={went => onMonthChange(went)}
    onOpenTarget={onOpenTarget} onOpenBill={onOpenStatement} onOpenPaidBills={onOpenPaidBills} onOpenTransaction={transactionId => onOpenTransactions?.({ transactionId })} onBringIn={() => setBringingIn(true)}>{happened}</SpendingBody>
  if (potId) return <div ref={frame} className="page-frame monthly-budget-page month-page is-pot">
    <PotDetail document={document} setDocument={setDocument} potId={potId} month={month} today={today} state={state} onBack={() => onOpenPot(null)} onOpenSettings={onOpenPotSettings} onOpenTransactions={onOpenTransactions} onSort={onSort} onOpenRules={onOpenRules} onOpenStatement={onOpenStatement} {...onOpenTarget ? { onCheck: () => checkPots(potId), onOpenTrends: () => onOpenTarget({ view: 'trends', pot: potId }) } : {}}/>
  </div>
  if (closing) return <div ref={frame} className="page-frame monthly-budget-page month-page close-page">
    <CloseFlow document={document} setDocument={setDocument} month={month} today={today} person={person} onSort={onSort} {...onOpenTarget ? { onOpenMonth: () => onOpenTarget({ view: 'spending', month }) } : {}}/>
  </div>
  return <div ref={frame} className="page-frame monthly-budget-page budget-view-transfers month-page">
    {header}
    {summary && <MonthWent document={document} summary={summary}/>}
    {exception && <p className="spending-page-exception"><button type="button" className="text-button" onClick={openClose}>{exception}<ChevronRight aria-hidden="true"/></button></p>}
    {body}
    {bringingIn && <BringInSheet document={document} setDocument={setDocument} onClose={() => setBringingIn(false)} onSort={() => { setBringingIn(false); onSort() }}/>}
  </div>
}
