import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate, monthOf, shiftMonth } from '../domain/cardTracker'
import { householdState } from '../domain/householdState'
import { formatMonth } from '../formatting/month'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { PageHeader, useMobilePresentation } from '../components/ui'
import { BringInSheet } from './BringInSheet'
import { AmexPotPage, type OpenTransactions } from './SpendingMonth'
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
  /** The Amex pot's page, in place of the sections. */
  potId?: string | null
  /** A pot's row: the Amex pot's page, or the pot's transactions (null: back to Spending). */
  onOpenPot: (potId: string | null, month?: string) => void
  /** Spending's exception line (K2): where Home's task lands (§2.6). */
  onOpenTarget?: (target: AppTarget) => void
  /** Spending › Amex's Paid bills, from the Amex on Spending's page. */
  onOpenPaidBills?: () => void
  /** Spending's To sort, from Bring in's result. */
  onSort: () => void
  /** Settings › Accounts & pots, from the Amex pot page's ⋯. */
  onOpenPotSettings?: () => void
  /** Spending › Transactions, from a ledger row. */
  onOpenTransactions?: OpenTransactions
  /** A statement's page on Spending, from the Amex pot's page. */
  onOpenStatement?: (statementKey: string) => void
  /** Today, for pace and the month's stage; tests pass a fixed one. */
  today?: string
}

/** "Wednesday 2 December". */
const longDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

/**
 * Spending's page (sections plan §1.4, `SpendingBody`), Spending › <Month> for an earlier month (how each pot ended and
 * its ledger), and the Amex pot's page. The Payday flow is its own page (`PaydayFlow`).
 */
export function SpendingScreen({ document, setDocument, month, onMonthChange, onOpenPlan, onOpenPotSettings, onOpenTransactions, onOpenStatement, onOpenTarget, onOpenPaidBills, potId = null, onOpenPot, onSort, today = localDate() }: Props) {
  // Check pots is its own flow (sections plan PR 11): the Spending menu, the payday's done card and a pot's Check › open it.
  const checkPots = (pot?: string) => onOpenTarget?.({ flow: 'check', ...pot ? { pot } : {} })
  const [bringingIn, setBringingIn] = useState(false)
  const mobile = useMobilePresentation()
  // Opening the Amex pot starts at the top; coming back lands on the pots. The page scrolls the window on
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
  const earlier = month < monthOf(today)
  // Spending's header (§1.4): "Spending · December", the date, ‹ November. No stage chip and no sum. An earlier month
  // steps forward too, up to the now month; on phones the months are chevrons, so the header keeps its ⋯.
  const compactNav = mobile
  const monthButton = (to: string, back: boolean) => <button type="button" className="secondary-button spending-page-header-nav" onClick={() => onMonthChange(to)} aria-label={`${formatMonth(to).split(' ')[0]} (${back ? 'previous' : 'next'} month)`}>
    {back && <ChevronLeft aria-hidden="true"/>}{!compactNav && formatMonth(to).split(' ')[0]}{!back && <ChevronRight aria-hidden="true"/>}
  </button>
  const header = <PageHeader title={`Spending · ${name}`} titleText={`Spending · ${name}`}
    context={month === state.month ? longDate(today) : undefined}
    actions={<>
      {monthButton(shiftMonth(month, -1), true)}
      {month < state.month && monthButton(shiftMonth(month, 1), false)}
      <BudgetOptionsMenu label="More Spending options" options={[
        ...onOpenTarget && !earlier ? [{ label: 'Check pots', onSelect: () => checkPots() }] : [],
        ...onOpenPlan ? [{ label: 'Plan for this month', onSelect: onOpenPlan }] : [],
      ]}/>
    </>}/>
  const body = <SpendingBody document={document} month={month} today={today} state={state} person={person} onOpenPot={onOpenPot}
    onOpenTarget={onOpenTarget} onOpenBill={onOpenStatement} onOpenPaidBills={onOpenPaidBills} onOpenTransaction={transactionId => onOpenTransactions?.({ transactionId })} onBringIn={() => setBringingIn(true)}/>
  if (potId) return <div ref={frame} className="page-frame monthly-budget-page month-page is-pot">
    <AmexPotPage document={document} setDocument={setDocument} potId={potId} month={month} today={today} onBack={() => onOpenPot(null)} onOpenSettings={onOpenPotSettings} onOpenStatement={onOpenStatement}/>
  </div>
  return <div ref={frame} className="page-frame monthly-budget-page budget-view-transfers month-page">
    {header}
    {body}
    {bringingIn && <BringInSheet document={document} setDocument={setDocument} onClose={() => setBringingIn(false)} onSort={() => { setBringingIn(false); onSort() }}/>}
  </div>
}
