import { useEffect, useState, type Dispatch, type DragEvent as ReactDragEvent, type SetStateAction } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { EmptyState, PageHeader, useMobilePresentation, useToast } from '../components/ui'
import { PageFrameRegions } from '../components/PageFrame'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, localDate } from '../domain/cardTracker'
import { clearWaiting, transactionsToSort } from '../domain/cardSorting'
/** Spending › Amex (`transactions`: the record and its ledger), Paid bills and a bill's page (`statements`), and the Sort flow (`sort`). */
export type SpendingTab = 'sort' | 'transactions' | 'statements'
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
import { undoMove } from '../domain/setAside'
import { MoveToPotSheet } from './MoveToPotSheet'
import { startGoThrough, type GoThrough } from '../domain/goThrough'
import { GoThroughSheet } from './GoThroughSheet'
import { sortFlow, type SortSection } from '../domain/reviewFlow'
import { SortFlow } from './ReviewFlow'
import { sortHeadline } from './sortHeadline'

/** Home's `northStep` names a Sort section: placed, sort (To sort), questions, move. */
const stepSection = (step: unknown): SortSection | undefined => step === 'placed' ? 'placed' : step === 'sort' ? 'to-sort' : step === 'questions' ? 'questions' : step === 'move' ? 'move' : undefined

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  view: SpendingTab
  onSelectView: (view: SpendingTab) => void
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
  /** Sort: the section to open on (Home's task names it, as history state `northStep`); else the first with work. */
  sortSection?: SortSection
  /** Sort's All sorted · Done: back to where it was opened from. */
  onDone?: () => void
  /** Today, for pace; tests pass a fixed one. */
  today?: string
}

/**
 * Spending: the card's own workspace. One header (the card, the bill to settle or the open statement, Bring in) and three
 * tabs (Review, Transactions, Statements). Review is the Amex review's on-page steps (audit 7, `ReviewFlow`).
 */
export function Spending({ document, setDocument, view, onSelectView, onOpenCardSettings, onOpenRules = () => {}, onOpenMonth, transactionId = null, statementKey = null, onOpenStatement = () => {}, sortSection, onDone, today = localDate() }: Props) {
  const compact = useMobilePresentation()
  const tracker = cardTracker(document)
  // Home's "Bring in Amex transactions" opens the import sheet via history state.
  const [sheet, setSheet] = useState<'upload' | 'manual' | null>(() => window.history.state?.northBringIn ? 'upload' : null)
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  useEffect(() => { if (window.history.state?.northBringIn) { const rest = { ...window.history.state }; delete rest.northBringIn; window.history.replaceState(rest, '') } }, [])
  const [sorting, setSorting] = useState<string | null>(null)
  // A refund's sheet opened on "Which purchase is this a refund of?" (audit 7).
  const [picking, setPicking] = useState(false)
  const [splitting, setSplitting] = useState<string | null>(null)
  // Go through them (W9): a waiting group, one row at a time, in GoThroughSheet.
  const [going, setGoing] = useState<GoThrough | null>(null)
  const [message, setMessageText] = useState('')
  // After marking a row waiting (W7): the row, for Undo, which puts it back in To sort.
  const [undoWaiting, setUndoWaiting] = useState<{ id: string; description: string } | null>(null)
  const [moving, setMoving] = useState(false)
  // Home's task names the Sort section it lands on (history state northStep, sections plan §2.6).
  const [section] = useState<SortSection | undefined>(() => sortSection ?? stepSection(window.history.state?.northStep))
  const setMessage = (text: string) => { setMessageText(text); setUndoWaiting(null) }
  // A placing that tips a pot into ahead or over gets a toast: Open the pot's transactions, or Undo (link F5).
  const { show: showToast, toast } = useToast()
  // Mounted from the first tip on, so the page keeps one status line until then.
  const [tipShown, setTipShown] = useState(false)
  const sorted = (text: string, tipped?: Tipped) => {
    setMessage(text)
    if (tipped) setTipShown(true)
    if (tipped) showToast(tipped.text, [
      ...onOpenMonth ? [{ label: `Open ${tipped.potName}`, onClick: () => onOpenMonth(tipped.potId, tipped.month) }] : [],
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
  // The set-aside pot (the Amex pot): what's sorted but not moved into it yet, and each row's state.
  const setAsideCard = tracker.cards.find(card => card.setAside)
  const movedOf = ledgerMovedOf(document, today)

  if (!hasCard) return <div className="page-frame page-frame--workspace spending-page">
    <PageHeader title="Spending" titleText="Spending"/>
    <EmptyState title="Add your card first" action={<button type="button" className="primary-button" onClick={onOpenCardSettings}>Set up a card</button>}>Set up the Amex in Settings: when its bill closes and when it’s due. Then upload its transactions here.</EmptyState>
  </div>

  const card = tracker.cards[0]!
  const flow = sortFlow(document, today)
  const sortPanel = flow && <SortFlow document={document} setDocument={setDocument} flow={flow} today={today} compact={compact} onOpen={(id, pick) => { setSorting(id); setPicking(!!pick) }}
    onSorted={sorted} onSplit={setSplitting} onMarked={marked} onGoThrough={group => setGoing(startGoThrough(group))} onMove={() => setMoving(true)} onDone={onDone} onMessage={setMessage} initialSection={section}/>
  const allPanel = <TransactionsTable document={document} onOpen={id => { setSorting(id); setPicking(false) }} onBringIn={() => setSheet('upload')} movedOf={movedOf} focusId={transactionId} onOpenMonth={onOpenMonth} today={today}/>

  const messageLine = <p className="budget-manage-message spending-message" role="status">{message}{undoWaiting && <> <button type="button" className="text-button" onClick={() => { setDocument(current => clearWaiting(current, undoWaiting.id)); setMessage(`${undoWaiting.description} is back in To sort.`) }}>Undo</button></>}</p>
  // Moved (C4): the message and Undo in a toast. No check follows a move: the Amex pot is checked once, at Pay.
  const moved = (text: string, id: string) => {
    setMessage(text)
    setTipShown(true)
    showToast(text, [{ label: 'Undo', onClick: () => { setDocument(current => undoMove(current, id)); setMessage('Move undone. Those transactions are back to move.') } }])
  }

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
    <PageFrameRegions panel={view !== 'statements' && (view === 'sort' || sortingTransaction || splittingTransaction || going) ? <p className="workspace-panel-rest-note">Select a transaction to review it here.</p> : undefined}>
    {view === 'sort' ? <>
      {/* Sort is a flow (sections plan §1.3): its header is the task's sentence, and there are no tabs. */}
      <PageHeader title="Sort" titleText="Sort" context={flow ? sortHeadline(flow) : undefined} actions={<>{options}{upload}</>}/>
      {messageLine}
      {sortPanel}
    </> : <>
      {/* Spending › Amex (C5): Home's Amex row word for word, then the ledger. Paid bills is its own page. */}
      <PageHeader title={card.name} titleText="Spending" actions={<>
        {options}
        {toSort.length + toCheck > 0 && <button type="button" className="secondary-button" onClick={() => onSelectView('sort')}>Sort · {toSort.length + toCheck}</button>}
        {upload}
      </>}/>
      {messageLine}
      {view === 'transactions' ? <>
        <AmexLead document={document} today={today} onOpenBill={key => onOpenStatement(key)} onOpenPaidBills={() => onSelectView('statements')} onOpenPot={onOpenMonth}/>
        {/* Expecting back lives with the record, out of Sort's end (sections plan §9, PR 9). */}
        <ExpectingBackList document={document} setDocument={setDocument} today={today}/>
        {allPanel}
      </> : <StatementsPanel document={document} setDocument={setDocument} today={today} statementKey={statementKey} onOpenStatement={onOpenStatement} onOpenRecord={() => onSelectView('transactions')} onSort={() => onSelectView('sort')} onBringIn={() => setSheet('upload')}/>}
    </>}
    {sortingTransaction && !going && <SortSheet document={document} setDocument={setDocument} transaction={sortingTransaction} pickPurchase={picking} today={today} onOpenMonth={onOpenMonth} onClose={() => setSorting(null)} onSorted={(text, tipped) => { setSorting(null); sorted(text, tipped) }} onMarked={(text, id) => { setSorting(null); marked(text, id) }} onSplit={() => { setSorting(null); setSplitting(sortingTransaction.id) }}/>}
    {/* Each row's own message shows until the go-through ends. */}
    {going && <GoThroughSheet document={document} setDocument={setDocument} start={going} today={today} onStep={setMessage}
      onEnd={text => { setGoing(null); if (text) setMessage(text) }}
      returnFocusTo={() => window.document.querySelector<HTMLElement>('.waiting-go') ?? window.document.querySelector<HTMLElement>('.spending-page [role="tab"][aria-selected="true"]')}/>}
    {splittingTransaction && <SplitEditor document={document} setDocument={setDocument} transaction={splittingTransaction} onClose={() => setSplitting(null)}
      onSaved={text => { setSplitting(null); setMessage(text) }}/>}
    {sheet === 'upload' && <UploadSheet document={document} setDocument={setDocument} file={uploadFile} onClose={() => { setSheet(null); setUploadFile(null) }} onSort={() => { setSheet(null); setUploadFile(null); onSelectView('sort') }}/>}
    {moving && setAsideCard && <MoveToPotSheet document={document} setDocument={setDocument} cardId={setAsideCard.id} onClose={() => setMoving(false)} onMoved={(text, id) => { setMoving(false); moved(text, id) }}/>}
    {tipShown && toast}
    {sheet === 'manual' && <ManualEntrySheet document={document} setDocument={setDocument} onClose={() => setSheet(null)} onAdded={description => { setSheet(null); setMessage(`Added ${description}.`) }}/>}
    </PageFrameRegions>
  </div>
}
