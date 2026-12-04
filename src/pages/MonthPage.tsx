import { useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate, monthOf, shiftMonth } from '../domain/cardTracker'
import { householdState } from '../domain/householdState'
import { closeMonth, closeMonthPlan, monthStage } from '../domain/monthStages'
import { monthSummary } from '../domain/monthSummary'
import { budgetDateMarkers, incomeDateMarkers } from '../domain/monthlyBudget'
import { formatMonth } from '../formatting/month'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { MonthTitle, PageHeader, Section, Sheet, useMobilePresentation } from '../components/ui'
import { BringInSheet } from './BringInSheet'
import { monthStart } from '../domain/monthStart'
import { CloseSections } from './CloseMonth'
import { MonthSummaryCard } from './MonthSummaryCard'
import { PotDetail, type OpenTransactions } from './SpendingMonth'
import { SpendingBody } from './SpendingPage'
import type { AppTarget } from '../state/targets'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import { shortAccountLabels } from './budgetLabels'
import { destinationNamer } from './cardLabels'
import { closeBlocker, dayOf, pounds } from './spendingFormat'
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
  /** A pot's page, or Close <Month>, in place of the sections. */
  potId?: string | null
  closing?: boolean
  /** The Payday flow (sections plan PR 3): the month's payday steps alone, unchanged until PR 14. */
  only?: 'payday'
  /** A pot's page, for a month (the ledger's pot links name theirs). */
  onOpenPot: (potId: string | null, month?: string) => void
  /** Unused since Close <Month> went inline (audit 3 PR 12); `closing` (close=1) now focuses it. */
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
 * Spending's page (sections plan §1.4, `SpendingBody`), and for now the Close and Payday flows and a pot's page, which
 * were Month's. An earlier month keeps How it went and Close <Month> above its pots until PR 12.
 */
export function MonthPage({ document, setDocument, month, onMonthChange, payday, onOpenPlan, onOpenPotSettings, onOpenRules, onOpenTransactions, onOpenStatement, onOpenTarget, onOpenPaidBills, potId = null, closing = false, only, onOpenPot, onSort, today = localDate() }: Props) {
  // Check pots is its own flow (sections plan PR 11): the Spending menu, the payday's done card and a pot's Check › open it.
  const checkPots = (pot?: string) => onOpenTarget?.({ flow: 'check', ...pot ? { pot } : {} })
  const [bringingIn, setBringingIn] = useState(false)
  const [message, setMessage] = useState('')
  const [byAccount, setByAccount] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  // A finished payday folds after Pots; opening it keeps it open for this month.
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null)
  // Home's "How November went ›" opens Month with the closed month's summary open (history state northMonthSummary).
  const [summaryFor, setSummaryFor] = useState<string | null>(() => window.history.state?.northMonthSummary ? month : null)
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
  // close=1 (Home's "Close October"): bring the Close sections into view and focus them.
  useLayoutEffect(() => {
    if (!closing || potId) return
    const target = window.document.getElementById('month-close')
    target?.scrollIntoView?.({ block: 'start' }); target?.focus({ preventScroll: true })
  }, [closing, potId, month])
  const stage = monthStage(document, month, today)
  const label = formatMonth(month)
  // An ended month: Close <Month> is the header's primary, disabled with a reason while anything is waiting.
  const closePlan = stage.stage === 'closing' || stage.closedAt ? closeMonthPlan(document, month, today) : null
  const name = label.split(' ')[0]
  const blocker = closePlan && stage.stage === 'closing' ? closeBlocker(closePlan, month, today) : null
  const close = () => setDocument(current => closeMonth(current, month, today, new Date()))
  const changed = closePlan && stage.closedAt ? closePlan.changedSinceClosed : []
  const destination = destinationNamer(document)
  // Home's answer (K1): Spending's page reads it, and its month is the now month.
  const names = shortAccountLabels(document.budget.accounts, document.household.adults)
  const person = devicePerson(useStoredTransferPerson(), document.household.adults.map(adult => adult.id))
  const state = householdState(document, today, person, { nameDestination: destination, nameAccount: id => names.get(id) ?? 'Account' })
  const spendingPage = !only && !closing
  const closeButton = closePlan && stage.stage === 'closing' && <button type="button" className="primary-button" disabled={!!blocker} title={blocker ?? undefined} onClick={close}>Close {name}</button>
  const closeAgain = changed.length > 0 && <button type="button" className="secondary-button" onClick={close}>Close again</button>
  // Spending's header (§1.4): "Spending · December", the date, ‹ November. No stage chip and no sum. An earlier month
  // steps forward too, up to the now month; on phones the two are chevrons, so the header keeps its ⋯.
  const compactNav = mobile && month < state.month
  const monthButton = (to: string, back: boolean) => <button type="button" className="secondary-button spending-page-header-nav" onClick={() => onMonthChange(to)} aria-label={`${formatMonth(to).split(' ')[0]} (${back ? 'previous' : 'next'} month)`}>
    {back && <ChevronLeft aria-hidden="true"/>}{!compactNav && formatMonth(to).split(' ')[0]}{!back && <ChevronRight aria-hidden="true"/>}
  </button>
  const header = spendingPage ? <PageHeader title={`Spending · ${name}`} titleText={`Spending · ${name}`}
    context={month === state.month ? longDate(today) : undefined}
    actions={<>
      {monthButton(shiftMonth(month, -1), true)}
      {month < state.month && monthButton(shiftMonth(month, 1), false)}
      {closeAgain}
      <BudgetOptionsMenu label="More Spending options" options={[
        ...onOpenTarget ? [{ label: 'Check pots', onSelect: () => checkPots() }] : [],
        ...onOpenPlan ? [{ label: 'Plan for this month', onSelect: onOpenPlan }] : [],
      ]}/>
      {closeButton}
    </>}/>
    // The Close and Payday flows keep Month's header for now (PRs 12, 14), without the stage chip.
    : <PageHeader titleText={only === 'payday' ? 'Payday' : `Close ${name}`} monthLabel={label}
    title={<MonthTitle month={month} onChange={onMonthChange} budgetMarkers={budgetDateMarkers(document.budget)} incomeMarkers={incomeDateMarkers(document.budget)}/>}
    actions={<>
      {closeAgain}
      <BudgetOptionsMenu label="More Month options" options={[
        ...mobile && payday ? [{ label: byAccount ? 'Payday steps' : 'Funding by account', onSelect: () => setByAccount(value => !value) }] : [],
        { label: 'How funding is worked out', onSelect: () => setNotesOpen(true) },
        ...onOpenPlan ? [{ label: 'Plan for this month', onSelect: onOpenPlan }] : [],
      ]}/>
      {closeButton}
    </>}/>
  // Payday folds once every step is ticked.
  const funding = stage.funding
  const ticked = Object.values(document.ticks?.[month] ?? {}).map(tick => tick.at).sort().at(-1)
  const folded = !!payday && funding.total > 0 && funding.done === funding.total && month <= monthOf(today) && expandedMonth !== month
  // Pots match Monzo (audit 8): while Start <Month>'s pot line is open, the payday's done card leads to Check pots.
  const start = monthStart(document, today)
  const potsMonth = start && !start.lines.pots.locked && !start.lines.pots.done ? start.month : null
  const paydaySection = payday?.({ byAccount, onByAccount: setByAccount, ...potsMonth === month && onOpenTarget ? { onCheckPots: () => checkPots() } : {} })
  const paydayFolded = <Section title="Payday" id="month-payday" collapsed={{ summary: `${funding.done} of ${funding.total} done${ticked ? ` · last ticked ${dayOf(ticked)}` : ''}`, onExpand: () => setExpandedMonth(month) }}/>
  // A closed month's summary (PR 11): one line until opened, then the same card Home leads with.
  const summary = closePlan?.closedAt ? monthSummary(document, month, today) : null
  const summarySection = summary && (summaryFor === month
    ? <MonthSummaryCard document={document} summary={summary} onOpenPot={onOpenPot}/>
    : <Section title={`How did ${name} go?`} id="month-summary" collapsed={{ summary: summary.verdict ?? `Closed ${dayOf(summary.closedAt)}`, onExpand: () => setSummaryFor(month) }}/>)
  const closeSections = closePlan && <CloseSections document={document} setDocument={setDocument} month={month} today={today} onSort={onSort} onBringIn={() => setBringingIn(true)} onMessage={setMessage}/>
  const body = <SpendingBody document={document} month={month} today={today} state={state} person={person} onOpenPot={onOpenPot} onOpenWent={went => { setSummaryFor(went); onMonthChange(went) }}
    onOpenTarget={onOpenTarget} onOpenBill={onOpenStatement} onOpenPaidBills={onOpenPaidBills} onOpenTransaction={transactionId => onOpenTransactions?.({ transactionId })} onBringIn={() => setBringingIn(true)}/>
  if (potId) return <div ref={frame} className="page-frame monthly-budget-page month-page is-pot">
    <PotDetail document={document} setDocument={setDocument} potId={potId} month={month} today={today} state={state} onBack={() => onOpenPot(null)} onOpenSettings={onOpenPotSettings} onOpenTransactions={onOpenTransactions} onSort={onSort} onOpenRules={onOpenRules} onOpenStatement={onOpenStatement} {...onOpenTarget ? { onCheck: () => checkPots(potId) } : {}}/>
  </div>
  return <div ref={frame} className="page-frame monthly-budget-page budget-view-transfers month-page">
    {header}
    {message && <p className="budget-manage-message month-message" role="status">{message}</p>}
    {blocker && <p className="month-close-blocker">{blocker}</p>}
    {changed.length > 0 && <p className="month-changed">Changed since closed: {changed.map(row => `${destination(row.destination)} ${pounds(row.closedPence)} → ${pounds(row.nowPence)}`).join(', ')}.</p>}
    {only === 'payday' ? paydaySection
      : closing && closeSections ? <>
        {summarySection}
        {closeSections}
        {payday && (folded ? paydayFolded : paydaySection)}
      </>
      // Spending's page. An earlier month keeps How it went and Close above its pots until PR 12.
      : <>
        {summarySection}
        {closeSections}
        {body}
      </>}
    {notesOpen && <Sheet title="How funding is worked out" onClose={() => setNotesOpen(false)} footer={<button type="button" className="primary-button" onClick={() => setNotesOpen(false)}>Done</button>}>
      <TransferCalculationNotes/>
    </Sheet>}
    {bringingIn && <BringInSheet document={document} setDocument={setDocument} onClose={() => setBringingIn(false)} onSort={() => { setBringingIn(false); onSort() }}/>}
  </div>
}
