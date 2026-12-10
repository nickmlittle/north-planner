import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, localDate } from '../domain/cardTracker'
import { householdState } from '../domain/householdState'
import { formatMonth } from '../formatting/month'
import { PageHeader, MonthTitle } from '../components/ui'
import { PageFrame } from '../components/PageFrame'
import { UploadSheet } from './UploadSheet'
import { fileFromDrop } from './uploadFiles'
import { ManualEntrySheet } from './ManualEntrySheet'
import { AmexPotPage, type OpenTransactions } from './SpendingMonth'
import { SpendingBody, SpendingPots } from './SpendingPage'
import type { AppTarget } from '../state/targets'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import { shortAccountLabels } from './budgetLabels'
import { destinationNamer } from './cardLabels'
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
  /** Spending's To sort, from Upload's result. */
  onSort: () => void
  /** Settings › Accounts & pots, from the Amex pot page's ⋯. */
  onOpenPotSettings?: () => void
  onOpenCardSettings?: () => void
  /** Spending › Transactions, from a ledger row. */
  onOpenTransactions?: OpenTransactions
  /** A statement's page on Spending, from the Amex pot's page. */
  onOpenStatement?: (statementKey: string) => void
  /** Today, for pace and the month's stage; tests pass a fixed one. */
  today?: string
}

/**
 * Spending's page (sections plan §1.4, `SpendingBody`), Spending › <Month> for an earlier month (how each pot ended and
 * its ledger), and the Amex pot's page. The Payday flow is its own page (`PaydayFlow`).
 */
export function SpendingScreen({ document, setDocument, month, onMonthChange, onOpenPotSettings, onOpenCardSettings, onOpenTransactions, onOpenStatement, onOpenTarget, potId = null, onOpenPot, onSort, today = localDate() }: Props) {
  const [bringingIn, setBringingIn] = useState(false)
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [addingManual, setAddingManual] = useState(false)
  const [potSelection, setPotSelection] = useState<{ routePot: string | null; value: string | null }>({ routePot: potId, value: potId })
  const selectedPot = potSelection.routePot === potId ? potSelection.value : potId
  const selectPot = (value: string | null) => { setPotSelection({ routePot: potId, value }); onOpenPot(value, month) }
  // Opening the Amex pot starts at the top; coming back lands on the pots. The page scrolls the window on
  // phones and its own frame on desktop.
  const frame = useRef<HTMLDivElement>(null), detail = potId ? `pot:${potId}` : null, previous = useRef(detail)
  useEffect(() => {
    const root = frame.current
    if (!root) return
    const dragOver = (event: DragEvent) => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault() }
    const drop = (event: DragEvent) => {
      const file = fileFromDrop(event)
      if (!file) return
      event.preventDefault()
      setUploadFile(file)
      setBringingIn(true)
    }
    root.addEventListener('dragover', dragOver)
    root.addEventListener('drop', drop)
    return () => { root.removeEventListener('dragover', dragOver); root.removeEventListener('drop', drop) }
  }, [])
  useLayoutEffect(() => {
    if (previous.current === detail) return
    const wasOpen = previous.current
    previous.current = detail
    if (detail) { window.scrollTo?.({ top: 0 }); frame.current?.scrollTo?.({ top: 0 }) }
    else if (wasOpen) window.document.getElementById('month-pots')?.scrollIntoView?.({ block: 'start' })
  }, [detail])
  const label = formatMonth(month)
  const destination = destinationNamer(document)
  // Home's answer (K1): Spending's page reads it, and its month is the now month.
  const names = shortAccountLabels(document.budget.accounts, document.household.adults)
  const person = devicePerson(useStoredTransferPerson(), document.household.adults.map(adult => adult.id))
  const state = householdState(document, today, person, { nameDestination: destination, nameAccount: id => names.get(id) ?? 'Account' })
  // The page title and month control share one header; page-level overflow actions live on their destination sections.
  const hasCard = cardTracker(document).cards.length > 0
  const header = <PageHeader title="Spending" titleText="Spending" monthLabel={label}
    context={month === state.month && state.spending?.fresh ? <span className={`spending-freshness${state.spending.fresh.stale ? ' is-stale' : ''}`}>{state.spending.fresh.text}</span> : undefined}
    actions={<><MonthTitle month={month} onChange={onMonthChange}/>{hasCard && <button type="button" className="primary-button spending-bring-in" onClick={() => setBringingIn(true)}>Upload</button>}</>}/>
  const body = <SpendingBody document={document} month={month} today={today} state={state} person={person} selectedPot={selectedPot} onOpenPot={onOpenPot} onOpenTarget={onOpenTarget}
    onOpenTransaction={transactionId => onOpenTransactions?.({ transactionId })} onAddTransaction={() => setAddingManual(true)} onUpload={() => setBringingIn(true)} onClearPot={() => selectPot(null)} onSort={onSort} hasCard={hasCard} onOpenCardSettings={onOpenCardSettings}/>
  const panel = <SpendingPots document={document} month={month} today={today} state={state} person={person} selectedPot={selectedPot} onSelectPot={id => selectPot(selectedPot === id ? null : id)} onOpenTarget={onOpenTarget}/>
  const isAmexPot = !!potId && cardTracker(document).cards.some(card => card.setAside?.potId === potId)
  if (isAmexPot) return <>
    <div ref={frame} className="page-frame page-frame--workspace monthly-budget-page month-page is-pot">
      <AmexPotPage document={document} setDocument={setDocument} potId={potId} month={month} today={today} onBack={() => onOpenPot(null)} onOpenSettings={onOpenPotSettings} onOpenStatement={onOpenStatement}/>
    </div>
    {bringingIn && <UploadSheet document={document} setDocument={setDocument} file={uploadFile} onClose={() => { setBringingIn(false); setUploadFile(null) }} onSort={() => { setBringingIn(false); setUploadFile(null); onSort()}}/>}
  </>
  return <PageFrame frameRef={frame} shape="workspace" title="Spending" hideHeading className="monthly-budget-page budget-view-transfers month-page" afterHeading={<>{header}{bringingIn && <UploadSheet document={document} setDocument={setDocument} file={uploadFile} onClose={() => { setBringingIn(false); setUploadFile(null) }} onSort={() => { setBringingIn(false); setUploadFile(null); onSort()}}/>}{addingManual && <ManualEntrySheet document={document} setDocument={setDocument} onClose={() => setAddingManual(false)} onAdded={() => setAddingManual(false)} placement="panel" today={today}/>}</>} regions={body} panel={panel}>
  </PageFrame>
}
