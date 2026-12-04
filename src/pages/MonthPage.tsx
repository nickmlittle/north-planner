import { useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, localDate, monthOf, shiftMonth } from '../domain/cardTracker'
import { householdState } from '../domain/householdState'
import { closeMonthPlan } from '../domain/monthStages'
import { monthHappened, monthSummary } from '../domain/monthSummary'
import { budgetDateMarkers, incomeDateMarkers } from '../domain/monthlyBudget'
import { formatMonth } from '../formatting/month'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { MonthTitle, PageHeader, Sheet, useMobilePresentation } from '../components/ui'
import { BringInSheet } from './BringInSheet'
import { monthStart } from '../domain/monthStart'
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
import { TransferCalculationNotes } from './TransferCalculationNotes'
import './MonthPage.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  onMonthChange: (month: string) => void
  /**
   * The Payday section (PaydaySection), which MonthlyBudget renders so Plan and Month share their state. Month owns
   * whether it shows steps or the Funding by account table, since its ⋯ switches that on phones.
   */
  payday: ((view: { byAccount: boolean; onByAccount: (byAccount: boolean) => void; onCheckPots?: () => void }) => ReactNode) | null
  /** "Plan for this month", from ⋯. */
  onOpenPlan?: () => void
  /** A pot's page, or the Close <Month> flow, in place of the sections. */
  potId?: string | null
  closing?: boolean
  /** The Payday flow (sections plan PR 3): the month's payday steps alone, unchanged until PR 14. */
  only?: 'payday'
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
 * exception line, how each pot ended, What happened and its ledger), a pot's page, the Close flow (`CloseFlow`), and
 * for now the Payday flow.
 */
export function MonthPage({ document, setDocument, month, onMonthChange, payday, onOpenPlan, onOpenPotSettings, onOpenRules, onOpenTransactions, onOpenStatement, onOpenTarget, onOpenPaidBills, potId = null, closing = false, only, onOpenPot, onSort, today = localDate() }: Props) {
  // Check pots is its own flow (sections plan PR 11): the Spending menu, the payday's done card and a pot's Check › open it.
  const checkPots = (pot?: string) => onOpenTarget?.({ flow: 'check', ...pot ? { pot } : {} })
  const [bringingIn, setBringingIn] = useState(false)
  const [byAccount, setByAccount] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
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
  const spendingPage = !only && !closing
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
  const header = spendingPage ? <PageHeader title={`Spending · ${name}`} titleText={`Spending · ${name}`}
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
    // The Payday flow keeps Month's header for now (PR 14), without the stage chip.
    : <PageHeader titleText="Payday" monthLabel={label}
    title={<MonthTitle month={month} onChange={onMonthChange} budgetMarkers={budgetDateMarkers(document.budget)} incomeMarkers={incomeDateMarkers(document.budget)}/>}
    actions={<BudgetOptionsMenu label="More Month options" options={[
      ...mobile && payday ? [{ label: byAccount ? 'Payday steps' : 'Funding by account', onSelect: () => setByAccount(value => !value) }] : [],
      { label: 'How funding is worked out', onSelect: () => setNotesOpen(true) },
      ...onOpenPlan ? [{ label: 'Plan for this month', onSelect: onOpenPlan }] : [],
    ]}/>}/>
  // Pots match Monzo (audit 8): while Start <Month>'s pot line is open, the payday's done card leads to Check pots.
  const start = monthStart(document, today)
  const potsMonth = start && !start.lines.pots.locked && !start.lines.pots.done ? start.month : null
  const paydaySection = payday?.({ byAccount, onByAccount: setByAccount, ...potsMonth === month && onOpenTarget ? { onCheckPots: () => checkPots() } : {} })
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
    {only === 'payday' ? paydaySection
      : <>
        {summary && <MonthWent document={document} summary={summary}/>}
        {exception && <p className="spending-page-exception"><button type="button" className="text-button" onClick={openClose}>{exception}<ChevronRight aria-hidden="true"/></button></p>}
        {body}
      </>}
    {notesOpen && <Sheet title="How funding is worked out" onClose={() => setNotesOpen(false)} footer={<button type="button" className="primary-button" onClick={() => setNotesOpen(false)}>Done</button>}>
      <TransferCalculationNotes/>
    </Sheet>}
    {bringingIn && <BringInSheet document={document} setDocument={setDocument} onClose={() => setBringingIn(false)} onSort={() => { setBringingIn(false); onSort() }}/>}
  </div>
}
