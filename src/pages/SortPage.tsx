import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { EmptyState, PageHeader, useMobilePresentation, useToast } from '../components/ui'
import { PageFrameRegions } from '../components/PageFrame'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, localDate } from '../domain/cardTracker'
import { clearWaiting } from '../domain/cardSorting'
import { startGoThrough, type GoThrough } from '../domain/goThrough'
import { freshness } from '../domain/householdState'
import { reviewFlow, sortFlow, type SortSection } from '../domain/reviewFlow'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import { GoThroughSheet } from './GoThroughSheet'
import { ManualEntrySheet } from './ManualEntrySheet'
import { MovesStep, SortFlow } from './ReviewFlow'
import { SortSheet } from './SortSheet'
import { SplitEditor } from './SplitEditor'
import { UploadSheet } from './UploadSheet'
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
  /** The Moves page, with how many rows this visit sorted (for its toast: "Sorted 4 · moved £140.59"). */
  onMoves: (sorted: number) => void
  /** The section to open on; else Home's task names it (history state `northStep`). */
  sortSection?: SortSection
  /** Today, for pace; tests pass a fixed one. */
  today?: string
}

/**
 * Sort (docs/card-tracker-rules.md, "Sort"): the card loop's second step, its own page. What's left to sort, what's waiting,
 * what North placed for you, then the Moves step (the panel's resting state on desktop). A row opens the sort sheet (the
 * panel on desktop); placing it, or asking about it, opens the next row. Opened from Spending, Home or Upload.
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
      ...onOpenMonth && tipped.potId && tipped.month ? [{ label: `Open ${tipped.potName}`, onClick: () => onOpenMonth(tipped.potId!, tipped.month!) }] : [],
      { label: 'Undo', onClick: () => { setDocument(tipped.undo); setMessage(tipped.undone) } },
    ])
  }
  const marked = (text: string, id: string) => {
    setMessage(text)
    setUndoWaiting({ id, description: tracker.transactions.find(row => row.id === id)?.description ?? 'It' })
  }
  const flow = sortFlow(document, today)
  // The rows To sort when the page opened: those sorted since (not waiting) are what this visit sorted.
  const [atOpen] = useState(() => new Set(flow?.toSort.map(row => row.id) ?? []))
  const makeMoves = () => onMoves(tracker.transactions.filter(row => atOpen.has(row.id) && row.sort && !row.waiting).length)
  /**
   * Placing or asking about a To sort row opens the next one, so sorting is one row after another. The next row is chosen
   * once the change has landed, from the rows still to sort: a new rule may have placed the ones after it.
   */
  const [advance, setAdvance] = useState<{ from: string; order: string[] } | null>(null)
  const nextAfter = (id: string) => { setAdvance({ from: id, order: flow?.toSort.map(row => row.id) ?? [] }); return null }
  if (advance) {
    const still = new Set(flow?.toSort.map(row => row.id) ?? [])
    const index = advance.order.indexOf(advance.from)
    const next = index < 0 ? null : [...advance.order.slice(index + 1), ...advance.order.slice(0, index).reverse()].find(id => still.has(id)) ?? null
    setAdvance(null)
    setSorting(next)
  }
  const sortingTransaction = tracker.transactions.find(row => row.id === sorting)
  const splittingTransaction = tracker.transactions.find(row => row.id === splitting)

  if (!tracker.cards.length) return <div className="page-frame page-frame--workspace spending-page">
    <PageHeader title="Sort" titleText="Sort"/>
    <EmptyState title="Add your card first" action={<button type="button" className="primary-button" onClick={onOpenCardSettings}>Set up a card</button>}>Set up the Amex in Settings: when its bill closes and when it’s due. Then upload its transactions here.</EmptyState>
  </div>

  const review = reviewFlow(document, today)
  const fresh = review?.bringIn.through ? freshness(review) : undefined
  const options = <BudgetOptionsMenu label="More Sort options" options={[
    { label: 'Add a transaction', onSelect: () => setSheet('manual') },
    { label: 'Sorting rules', onSelect: onOpenRules },
    { label: 'Card settings', onSelect: onOpenCardSettings },
  ]}/>
  const upload = <button type="button" className="secondary-button spending-bring-in" aria-label={compact ? 'Upload' : undefined} title="Upload" onClick={() => setSheet('upload')}><FileSpreadsheet aria-hidden="true"/>{!compact && 'Upload'}</button>
  return <div className="page-frame page-frame--workspace spending-page sort-page">
    <PageFrameRegions panel={compact ? null : flow ? <MovesStep document={document} flow={flow} today={today} onMove={makeMoves}/> : undefined}>
      <PageHeader title="Sort" titleText="Sort" context={fresh ? <span className={`spending-freshness${fresh.stale ? ' is-stale' : ''}`}>{fresh.text}</span> : undefined} actions={<>{options}{upload}</>}/>
      <p className="budget-manage-message spending-message" role="status">{message}{undoWaiting && <> <button type="button" className="text-button" onClick={() => { setDocument(current => clearWaiting(current, undoWaiting.id)); setMessage(`${undoWaiting.description} is back in To sort.`) }}>Undo</button></>}</p>
      {flow && <SortFlow document={document} setDocument={setDocument} flow={flow} today={today} compact={compact} openId={sorting} onOpen={(id, pick) => { setSorting(id); setPicking(!!pick) }}
        onSorted={sorted} onMove={makeMoves} onGoThrough={group => { setSorting(null); setGoing(startGoThrough(group)) }} onMessage={setMessage} initialSection={section}/>}
      {going && <GoThroughSheet document={document} setDocument={setDocument} start={going} today={today} onOpenMonth={onOpenMonth} onStep={setMessage}
        onEnd={text => { setGoing(null); if (text) setMessage(text) }}/>}
      {sortingTransaction && !going && <SortSheet key={sortingTransaction.id} document={document} setDocument={setDocument} transaction={sortingTransaction} pickPurchase={picking} today={today} onOpenMonth={onOpenMonth} onClose={() => setSorting(null)}
        onSorted={(text, tipped) => { setSorting(nextAfter(sortingTransaction.id)); setPicking(false); sorted(text, tipped) }}
        onMarked={(text, id) => { setSorting(nextAfter(id)); setPicking(false); marked(text, id) }} onSplit={() => { setSorting(null); setSplitting(sortingTransaction.id) }}/>}
      {splittingTransaction && <SplitEditor document={document} setDocument={setDocument} transaction={splittingTransaction}
        // Cancel goes back to its sort sheet; saving moves on to the next row, as placing does.
        onClose={() => { setSorting(splittingTransaction.id); setSplitting(null) }}
        onSaved={text => { setSplitting(null); setSorting(nextAfter(splittingTransaction.id)); setMessage(text) }}/>}
      {sheet === 'upload' && <UploadSheet document={document} setDocument={setDocument} onClose={() => setSheet(null)} onSort={() => setSheet(null)}/>}
      {sheet === 'manual' && <ManualEntrySheet document={document} setDocument={setDocument} onClose={() => setSheet(null)} onAdded={description => { setSheet(null); setMessage(`Added ${description}.`) }}/>}
      {tipShown && toast}
    </PageFrameRegions>
  </div>
}
