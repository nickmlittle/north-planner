import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { EmptyState, PageHeader, useMobilePresentation, useToast } from '../components/ui'
import { PageFrameRegions } from '../components/PageFrame'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, localDate } from '../domain/cardTracker'
import { clearWaiting } from '../domain/cardSorting'
import { startGoThrough, type GoThrough } from '../domain/goThrough'
import { sortFlow, type SortSection } from '../domain/reviewFlow'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import { GoThroughSheet } from './GoThroughSheet'
import { ManualEntrySheet } from './ManualEntrySheet'
import { SortFlow } from './ReviewFlow'
import { SortSheet } from './SortSheet'
import { SplitEditor } from './SplitEditor'
import { UploadSheet } from './UploadSheet'
import { sortHeadline } from './sortHeadline'
import type { Tipped } from './sortPace'
import './Spending.css'

/** Home's `northStep` names a Sort section: placed, sort (To sort), questions, move. */
const stepSection = (step: unknown): SortSection | undefined => step === 'placed' ? 'placed' : step === 'sort' ? 'to-sort' : step === 'questions' ? 'questions' : step === 'move' ? 'move' : undefined

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** Settings › Cards, to add the card. */
  onOpenCardSettings: () => void
  /** Settings › Sorting rules. */
  onOpenRules?: () => void
  /** A pot's transactions on Spending, for a month. */
  onOpenMonth?: (potId: string | null, month: string) => void
  /** The Moves page. */
  onMoves: () => void
  /** The section to open on; else Home's task names it (history state `northStep`). */
  sortSection?: SortSection
  /** Today, for pace; tests pass a fixed one. */
  today?: string
}

/**
 * Sort (docs/card-tracker-rules.md, "Sort"): the card loop's second step, its own page. What's left to sort, what's waiting,
 * what North placed for you, then the Moves step. Opened from Spending, Home's card-loop task or the Upload result.
 */
export function SortPage({ document, setDocument, onOpenCardSettings, onOpenRules = () => {}, onOpenMonth, onMoves, sortSection, today = localDate() }: Props) {
  const compact = useMobilePresentation()
  const tracker = cardTracker(document)
  const [sheet, setSheet] = useState<'upload' | 'manual' | null>(() => window.history.state?.northBringIn ? 'upload' : null)
  useEffect(() => { if (window.history.state?.northBringIn) { const rest = { ...window.history.state }; delete rest.northBringIn; window.history.replaceState(rest, '') } }, [])
  const [sorting, setSorting] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [splitting, setSplitting] = useState<string | null>(null)
  const [going, setGoing] = useState<GoThrough | null>(null)
  const [message, setMessageText] = useState('')
  const [undoWaiting, setUndoWaiting] = useState<{ id: string; description: string } | null>(null)
  const [section] = useState<SortSection | undefined>(() => sortSection ?? stepSection(window.history.state?.northStep))
  const setMessage = (text: string) => { setMessageText(text); setUndoWaiting(null) }
  const { show: showToast, toast } = useToast()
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
  const sortingTransaction = tracker.transactions.find(row => row.id === sorting)
  const splittingTransaction = tracker.transactions.find(row => row.id === splitting)

  if (!tracker.cards.length) return <div className="page-frame page-frame--workspace spending-page">
    <PageHeader title="Sort" titleText="Sort"/>
    <EmptyState title="Add your card first" action={<button type="button" className="primary-button" onClick={onOpenCardSettings}>Set up a card</button>}>Set up the Amex in Settings: when its bill closes and when it’s due. Then upload its transactions here.</EmptyState>
  </div>

  const flow = sortFlow(document, today)
  const options = <BudgetOptionsMenu label="More Sort options" options={[
    { label: 'Add a transaction', onSelect: () => setSheet('manual') },
    { label: 'Sorting rules', onSelect: onOpenRules },
    { label: 'Card settings', onSelect: onOpenCardSettings },
  ]}/>
  const upload = <button type="button" className="secondary-button spending-bring-in" aria-label={compact ? 'Upload' : undefined} title="Upload" onClick={() => setSheet('upload')}><FileSpreadsheet aria-hidden="true"/>{!compact && 'Upload'}</button>
  return <div className="page-frame page-frame--workspace spending-page sort-page">
    <PageFrameRegions panel={<p className="workspace-panel-rest-note">Select a transaction to sort it here.</p>}>
      <PageHeader title="Sort" titleText="Sort" context={flow ? sortHeadline(flow) : undefined} actions={<>{options}{upload}</>}/>
      <p className="budget-manage-message spending-message" role="status">{message}{undoWaiting && <> <button type="button" className="text-button" onClick={() => { setDocument(current => clearWaiting(current, undoWaiting.id)); setMessage(`${undoWaiting.description} is back in To sort.`) }}>Undo</button></>}</p>
      {flow && <SortFlow document={document} setDocument={setDocument} flow={flow} today={today} compact={compact} onOpen={(id, pick) => { setSorting(id); setPicking(!!pick) }}
        onSorted={sorted} onSplit={setSplitting} onMarked={marked} onGoThrough={group => setGoing(startGoThrough(group))} onMove={onMoves} onMessage={setMessage} initialSection={section}/>}
      {sortingTransaction && !going && <SortSheet document={document} setDocument={setDocument} transaction={sortingTransaction} pickPurchase={picking} today={today} onOpenMonth={onOpenMonth} onClose={() => setSorting(null)} onSorted={(text, tipped) => { setSorting(null); sorted(text, tipped) }} onMarked={(text, id) => { setSorting(null); marked(text, id) }} onSplit={() => { setSorting(null); setSplitting(sortingTransaction.id) }}/>}
      {going && <GoThroughSheet document={document} setDocument={setDocument} start={going} today={today} onStep={setMessage}
        onEnd={text => { setGoing(null); if (text) setMessage(text) }}
        returnFocusTo={() => window.document.querySelector<HTMLElement>('.waiting-go')}/>}
      {splittingTransaction && <SplitEditor document={document} setDocument={setDocument} transaction={splittingTransaction} onClose={() => setSplitting(null)}
        onSaved={text => { setSplitting(null); setMessage(text) }}/>}
      {sheet === 'upload' && <UploadSheet document={document} setDocument={setDocument} onClose={() => setSheet(null)} onSort={() => setSheet(null)}/>}
      {sheet === 'manual' && <ManualEntrySheet document={document} setDocument={setDocument} onClose={() => setSheet(null)} onAdded={description => { setSheet(null); setMessage(`Added ${description}.`) }}/>}
      {tipShown && toast}
    </PageFrameRegions>
  </div>
}
