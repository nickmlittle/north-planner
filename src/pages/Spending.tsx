import { useEffect, useState, type Dispatch, type DragEvent as ReactDragEvent, type SetStateAction } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { EmptyState, PageHeader, useMobilePresentation, useToast } from '../components/ui'
import { PageFrameRegions } from '../components/PageFrame'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, localDate } from '../domain/cardTracker'
import { clearWaiting, transactionsToSort } from '../domain/cardSorting'
/** Spending › Amex (`transactions`: the record and its ledger), and Paid bills and a bill's page (`statements`). */
export type SpendingTab = 'transactions' | 'statements'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import { UploadSheet } from './UploadSheet'
import { fileFromDrop } from './uploadFiles'
import { ManualEntrySheet } from './ManualEntrySheet'
import { SortSheet } from './SortSheet'
import { SplitEditor } from './SplitEditor'
import { StatementsPanel } from './StatementsPanel'
import { AmexLead } from './AmexLead'
import type { Tipped } from './sortPace'
import { TransactionsTable } from './TransactionsTable'
import { ledgerMovedOf } from './transactionFilters'
import { ExpectingBackList } from './ExpectingBack'
import './Spending.css'
import { sortFlow } from '../domain/reviewFlow'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  view: SpendingTab
  onSelectView: (view: SpendingTab) => void
  /** The Sort page. */
  onSort: () => void
  /** Settings › Cards, to add the card. */
  onOpenCardSettings: () => void
  /** Settings › Sorting rules. */
  onOpenRules?: () => void
  /** A pot, for a month: the Amex pot's page, or any other pot's transactions (null: Spending's page for the month). */
  onOpenMonth?: (potId: string | null, month: string) => void
  /** Transactions: the row to bring into view (from Spending's page). */
  transactionId?: string | null
  /** A statement's detail on Statements. */
  statementKey?: string | null
  onOpenStatement?: (key: string | null) => void
  /** Today, for pace; tests pass a fixed one. */
  today?: string
}

/**
 * Spending › Amex: the card's record. One header (the card, Sort while there is work, Upload), then its transactions
 * (`transactions`) or Paid bills and a bill's page (`statements`). Sort is its own page (`SortPage`).
 */
export function Spending({ document, setDocument, view, onSelectView, onOpenCardSettings, onOpenRules = () => {}, onOpenMonth, transactionId = null, statementKey = null, onOpenStatement = () => {}, onSort, today = localDate() }: Props) {
  const compact = useMobilePresentation()
  const tracker = cardTracker(document)
  // Home's "Upload Amex transactions" opens the import sheet via history state.
  const [sheet, setSheet] = useState<'upload' | 'manual' | null>(() => window.history.state?.northBringIn ? 'upload' : null)
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  useEffect(() => { if (window.history.state?.northBringIn) { const rest = { ...window.history.state }; delete rest.northBringIn; window.history.replaceState(rest, '') } }, [])
  const [sorting, setSorting] = useState<string | null>(null)
  // A refund's sheet opened on "Which purchase is this a refund of?" (audit 7).
  const [picking, setPicking] = useState(false)
  const [splitting, setSplitting] = useState<string | null>(null)
  const [message, setMessageText] = useState('')
  // After marking a row waiting (W7): the row, for Undo, which puts it back in To sort.
  const [undoWaiting, setUndoWaiting] = useState<{ id: string; description: string } | null>(null)
  const setMessage = (text: string) => { setMessageText(text); setUndoWaiting(null) }
  // A placing that tips a pot into ahead or over gets a toast: Open the pot's transactions, or Undo (link F5).
  const { show: showToast, toast } = useToast()
  // Mounted from the first tip on, so the page keeps one status line until then.
  const [tipShown, setTipShown] = useState(false)
  const sorted = (text: string, tipped?: Tipped) => {
    setMessage(text)
    if (tipped) setTipShown(true)
    if (tipped) showToast(tipped.text, [
      ...onOpenMonth && tipped.potId && tipped.month ? [{ label: `Open ${tipped.potName}`, onClick: () => onOpenMonth(tipped.potId!, tipped.month!) }] : [],
      { label: 'Undo', onClick: () => { setDocument(tipped.undo); setMessage(tipped.undone) } },
    ])
  }
  const marked = (text: string, id: string) => {
    setMessage(text)
    setUndoWaiting({ id, description: tracker.transactions.find(row => row.id === id)?.description ?? 'It' })
  }
  const hasCard = tracker.cards.length > 0
  const toSort = transactionsToSort(tracker)
  const sortingTransaction = tracker.transactions.find(row => row.id === sorting)
  const splittingTransaction = tracker.transactions.find(row => row.id === splitting)
  // Each row's state against the set-aside pot (the Amex pot).
  const movedOf = ledgerMovedOf(document, today)

  if (!hasCard) return <div className="page-frame page-frame--workspace spending-page">
    <PageHeader title="Spending" titleText="Spending"/>
    <EmptyState title="Add your card first" action={<button type="button" className="primary-button" onClick={onOpenCardSettings}>Set up a card</button>}>Set up the Amex in Settings: when its bill closes and when it’s due. Then upload its transactions here.</EmptyState>
  </div>

  const card = tracker.cards[0]!
  const flow = sortFlow(document, today)
  const allPanel = <TransactionsTable document={document} onOpen={id => { setSorting(id); setPicking(false) }} onBringIn={() => setSheet('upload')} movedOf={movedOf} focusId={transactionId} onOpenMonth={onOpenMonth} today={today}/>

  const messageLine = <p className="budget-manage-message spending-message" role="status">{message}{undoWaiting && <> <button type="button" className="text-button" onClick={() => { setDocument(current => clearWaiting(current, undoWaiting.id)); setMessage(`${undoWaiting.description} is back in To sort.`) }}>Undo</button></>}</p>

  const options = <BudgetOptionsMenu label="More Spending options" options={[
    { label: 'Add a transaction', onSelect: () => setSheet('manual') },
    { label: 'Sorting rules', onSelect: onOpenRules },
    { label: 'Card settings', onSelect: onOpenCardSettings },
  ]}/>
  const upload = <button type="button" className="primary-button spending-bring-in" aria-label={compact ? 'Upload' : undefined} title="Upload" onClick={() => setSheet('upload')}><FileSpreadsheet aria-hidden="true"/>{!compact && 'Upload'}</button>
  const onDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    const file = fileFromDrop(event.nativeEvent)
    if (!file) return
    event.preventDefault()
    setUploadFile(file)
    setSheet('upload')
  }
  const toCheck = flow?.placed.length ?? 0
  return <div className="page-frame page-frame--workspace spending-page" onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }} onDrop={onDrop}>
    <PageFrameRegions panel={view !== 'statements' && (sortingTransaction || splittingTransaction) ? <p className="workspace-panel-rest-note">Select a transaction to review it here.</p> : undefined}>
      {/* Spending › Amex (C5): Home's Amex row word for word, then the ledger. Paid bills is its own page. */}
      <PageHeader title={card.name} titleText="Spending" actions={<>
        {options}
        {toSort.length + toCheck > 0 && <button type="button" className="secondary-button" onClick={onSort}>Sort · {toSort.length + toCheck}</button>}
        {upload}
      </>}/>
      {messageLine}
      {view === 'transactions' ? <>
        <AmexLead document={document} today={today} onOpenBill={key => onOpenStatement(key)} onOpenPaidBills={() => onSelectView('statements')} onOpenPot={onOpenMonth}/>
        {/* Expecting back lives with the record, out of Sort's end (sections plan §9, PR 9). */}
        <ExpectingBackList document={document} setDocument={setDocument} today={today}/>
        {allPanel}
      </> : <StatementsPanel document={document} setDocument={setDocument} today={today} statementKey={statementKey} onOpenStatement={onOpenStatement} onOpenRecord={() => onSelectView('transactions')} onSort={onSort} onBringIn={() => setSheet('upload')}/>}
    {sortingTransaction && <SortSheet document={document} setDocument={setDocument} transaction={sortingTransaction} pickPurchase={picking} today={today} onOpenMonth={onOpenMonth} onClose={() => setSorting(null)} onSorted={(text, tipped) => { setSorting(null); sorted(text, tipped) }} onMarked={(text, id) => { setSorting(null); marked(text, id) }} onSplit={() => { setSorting(null); setSplitting(sortingTransaction.id) }}/>}
    {splittingTransaction && <SplitEditor document={document} setDocument={setDocument} transaction={splittingTransaction} onClose={() => { setSorting(splittingTransaction.id); setSplitting(null) }}
      onSaved={text => { setSplitting(null); setMessage(text) }}/>}
    {sheet === 'upload' && <UploadSheet document={document} setDocument={setDocument} file={uploadFile} onClose={() => { setSheet(null); setUploadFile(null) }} onSort={() => { setSheet(null); setUploadFile(null); onSort() }}/>}
    {tipShown && toast}
    {sheet === 'manual' && <ManualEntrySheet document={document} setDocument={setDocument} onClose={() => setSheet(null)} onAdded={description => { setSheet(null); setMessage(`Added ${description}.`) }}/>}
    </PageFrameRegions>
  </div>
}
