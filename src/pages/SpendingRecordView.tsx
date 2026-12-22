import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Check, FileText } from 'lucide-react'
import { contentIcon, EmptyState, PageLayout, useMobilePresentation } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { payments } from '../domain/cardRefunds'
import { allTransactions, sortTransaction } from '../domain/cardSorting'
import { noting, type Press } from '../domain/undo'
import { cardTracker, localDate, monthOf, type CardTransaction } from '../domain/cardTracker'
import { expectingBack } from '../domain/expectingBack'
import { freshness } from '../domain/householdState'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { reviewFlow } from '../domain/reviewFlow'
import { placesInOne } from '../domain/sortPreview'
import { paidFromAmexPot, recordMonths, recordPence } from '../domain/spendingRecord'
import { longDay, longDayDate } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import { useViewerPerson } from '../state/transferPerson'
import { useSurprises } from '../state/surprises'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import { HomeBack } from './HomeBack'
import { destinationNamer } from './cardLabels'
import { ExpectingBackRows } from './ExpectingBack'
import { ManualEntrySheet } from './ManualEntrySheet'
import { CHANGED_SINCE, madeUndo, restoring, undoable, unmarking, useOpenRow, withoutStop, type RowEvent } from './placing'
import { lastTimeSuggestion, sortNames } from './sortDestinations'
import { RowForm } from './SortRows'
import { Disclosure } from './SortSections'
import { SortSheet } from './SortSheet'
import { rowButton } from './sortText'
import { plural, pounds, signedPounds, spendingBasis } from './spendingFormat'
import { RecordFind, RecordRows } from './SpendingRecord'
import { SplitEditor } from './SplitEditor'
import { filterTransactions, ledgerMovedOf, NO_FILTERS, type TransactionFilters } from './transactionFilters'
import { fileFromDrop } from './uploadFiles'
import { UploadSheet } from './UploadSheet'
import './Spending.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  onMonthChange: (month: string) => void
  /** The pot the record is filtered to, from the route. */
  potId?: string | null
  /** Filter to a pot, for a month, or clear it. */
  onOpenPot: (potId: string | null, month?: string) => void
  /** A transaction an old link names: its row comes into view, marked and focused. */
  transactionId?: string | null
  /** The Sort page, which is also where Upload's sorting starts. */
  onSort: () => void
  /** Back to Spending's trend: the record's back link, which is left out without it. */
  onBack?: () => void
  /** Settings › Cards, and Settings › Sorting rules. */
  onOpenCardSettings?: () => void
  onOpenRules?: () => void
  /** Today, for pace; tests pass a fixed one. */
  today?: string
}

/**
 * Spending's record: one month's transactions, each with the pot it's in. A pot filters it. A purchase opens in place to
 * move it to another pot; a refund, a split or a waiting row has its full panel. So has a purchase the other adult is keeping
 * a surprise, and that panel only says so.
 */
export function SpendingRecordView({ document, setDocument, month, onMonthChange, potId = null, onOpenPot, transactionId = null, onSort, onBack, onOpenCardSettings = () => {}, onOpenRules = () => {}, today = localDate() }: Props) {
  const mobile = useMobilePresentation()
  const tracker = cardTracker(document)
  const card = tracker.cards[0]
  const person = useViewerPerson(document.household.adults.map(adult => adult.id))
  const surprises = useSurprises()
  const names = sortNames(document, person)
  const fullName = destinationNamer(document)

  const [sheet, setSheet] = useState<'upload' | 'manual' | null>(null)
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [query, setQuery] = useState('')
  const [others, setOthers] = useState<TransactionFilters>(NO_FILTERS)
  // The row open in place and the pot chosen for it so far; a row's full panel; and the split editor.
  const { open, openRow: openForm, choose, close, place: placeOpen, write } = useOpenRow(setDocument)
  const [panel, setPanel] = useState<string | null>(null)
  const [splitting, setSplitting] = useState<{ id: string; from: 'row' | 'panel' } | null>(null)
  // The trend's Expecting back and Payments links open the record on that group, unfolded and in view.
  const group = typeof window.history.state?.northRecordGroup === 'string' ? `spending-${window.history.state.northRecordGroup as string}` : undefined
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set(group ? [group] : []))
  const [event, setEvent] = useState<RowEvent | null>(null)
  const [said, setSaid] = useState('')
  const happened = (next: RowEvent) => { setEvent(next); setSaid(next.text) }

  // A statement dropped anywhere on the page opens Upload with it.
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = page.current
    if (!root) return
    const dragOver = (dragged: DragEvent) => { if (dragged.dataTransfer?.types.includes('Files')) dragged.preventDefault() }
    const drop = (dropped: DragEvent) => {
      const file = fileFromDrop(dropped)
      if (!file) return
      dropped.preventDefault()
      setUploadFile(file)
      setSheet('upload')
    }
    root.addEventListener('dragover', dragOver)
    root.addEventListener('drop', drop)
    return () => { root.removeEventListener('dragover', dragOver); root.removeEventListener('drop', drop) }
  }, [])
  useEffect(() => { if (group) page.current?.querySelector<HTMLElement>(`#${group}`)?.scrollIntoView?.({ block: 'start' }) }, [group])
  useEffect(() => {
    const row = transactionId ? rowButton(transactionId) : undefined
    row?.scrollIntoView?.({ block: 'center' })
    row?.focus({ preventScroll: true })
  }, [transactionId])
  // Where focus goes once a change has landed: a row, or the first filter that's on, else the record's heading.
  const focusNext = useRef<{ row?: string } | null>(null)
  useEffect(() => {
    const next = focusNext.current
    if (!next) return
    focusNext.current = null
    const target = (next.row ? rowButton(next.row) : page.current?.querySelector<HTMLElement>('[data-filter-on]')) ?? window.document.querySelector<HTMLElement>('#spending-month button')
    target?.focus()
  })

  const pot = potId ? `pot:${potId}` : undefined
  const filters: TransactionFilters = pot && !others.destinations.includes(pot) ? { ...others, destinations: [pot, ...others.destinations] } : others
  const setFilters = (next: TransactionFilters) => {
    setOthers({ ...next, destinations: next.destinations.filter(key => key !== pot) })
    if (pot && !next.destinations.includes(pot)) onOpenPot(null, month)
  }
  const nameOf = (row: CardTransaction) => row.sort ? row.sort.lines.map(line => [names.name(line.destination), fullName(line.destination), line.item, line.note].filter(Boolean).join(' ')).join(' ') : row.waiting ? 'Waiting' : 'To sort'
  const movedOf = ledgerMovedOf(document, today)
  const all = allTransactions(tracker)
  const inMonth = (row: CardTransaction) => monthOf(row.date) === month
  const found = filterTransactions(document, all, filters, query, nameOf, movedOf)
  const shown = found.filter(inMonth)
  // A pot is about its month. A search, or a filter from the sheet, is about the whole record, so it says what else it found.
  const everywhere = !!query.trim() || [...others.destinations, ...others.people, ...others.statements, ...others.statuses].length > 0
  const elsewhere = everywhere ? found.filter(row => !inMonth(row)) : []
  const narrowed = everywhere || !!pot
  const spent = recordPence(document, shown, today, filters.destinations)
  const paid = payments(tracker).filter(inMonth)
  const returns = month === monthOf(today) ? expectingBack(tracker, today) : []

  const review = reviewFlow(document, today)
  const stale = !!review && freshness(review).stale
  const canUndo = undoable(event)
  const undo = () => {
    if (!event?.undo) return
    const undone = madeUndo(write, event.undo)
    focusNext.current = { row: event.row?.id }
    if (!undone) happened({ text: CHANGED_SINCE })
    else if (event.row) happened({ text: event.row.undone })
    else { setEvent(null); setSaid('Undone') }
  }
  const rowOf = (id: string | undefined | null) => tracker.transactions.find(row => row.id === id)
  const openRow = (row: CardTransaction) => {
    if (surprises?.hidden.has(row.id) || row.waiting || !placesInOne(row)) { close(); setPanel(row.id); return }
    const destination = row.sort?.lines[0]?.destination ?? lastTimeSuggestion(document, row)
    openForm(row.id, destination)
  }
  const closeRow = () => { focusNext.current = { row: open?.id }; close() }
  const place = (row: CardTransaction, destination: BudgetDestination) => {
    const press: Press = {}
    if (!placeOpen((document, at) => noting(press, current => sortTransaction(current, row.id, [{ amountPence: row.amountPence, destination }], at))(document))) return
    focusNext.current = { row: row.id }
    happened({ text: `${row.description} placed in ${names.name(destination)}`, ...restoring(row, press) })
  }
  const opened = rowOf(open?.id), panelRow = rowOf(panel), splitRow = rowOf(splitting?.id)
  const form = opened && { id: opened.id, form: <RowForm key={opened.id} document={document} transaction={opened} names={names} person={person} today={today} stale={stale} chosen={open?.choice} kept={open?.kept}
    onChoose={choose} onPlace={destination => place(opened, destination)} onCancel={closeRow} onSplit={() => setSplitting({ id: opened.id, from: 'row' })} onMore={() => setPanel(opened.id)}/> }
  const rows = (list: readonly CardTransaction[], labelledBy: string) => <RecordRows document={document} rows={list} person={person} names={names} today={today} movedOf={movedOf} open={form} marked={transactionId} labelledBy={labelledBy} onOpen={openRow}/>
  const fold = (id: string, title: string, children: ReactNode, opens = false) => <Disclosure id={id} title={title} open={unfolded.has(id) !== opens} onToggle={() => setUnfolded(current => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next })}>{children}</Disclosure>

  const monthLabel = (value: string) => formatMonth(value).replace(` ${today.slice(0, 4)}`, '')
  const noneIn = !all.some(inMonth)
  const uploaded = all.length + payments(tracker).length > 0
  const header = {
    title: 'Spending', titleText: (potId && document.budget.pots.find(pot => pot.id === potId)?.name) || 'Spending', monthLabel: formatMonth(month), date: longDayDate(today), basis: spendingBasis(review?.bringIn.through),
    actions: card && <button type="button" className="button button--outline" onClick={() => setSheet('upload')}><FileText {...contentIcon}/>Upload</button>,
    menu: card && <BudgetOptionsMenu label="More Spending options" options={[
      ...mobile ? [{ label: 'Upload', onSelect: () => setSheet('upload') }] : [],
      { label: 'Add a transaction', onSelect: () => setSheet('manual') }, { label: 'Sorting rules', onSelect: onOpenRules }, { label: 'Card settings', onSelect: onOpenCardSettings },
    ]}/>,
  }
  // The record's heading: the month and what it came to. On a phone that's the page's title row, which sits outside the page.
  const listed = !!card && uploaded
  const monthMenu = <BudgetOptionsMenu label="Month" heading={{ id: 'spending-month', text: monthLabel(month) }} options={recordMonths(tracker, month, today).map(value => ({ label: formatMonth(value), current: value === month, onSelect: () => { close(); if (value !== month) onMonthChange(value) } }))}/>
  const figure = <p className="month-figure" aria-live="polite">{narrowed ? `${plural(shown.length, 'transaction')} · ${signedPounds(spent)}` : `${signedPounds(spent)} spent`}</p>
  const find = <RecordFind document={document} names={names} query={query} onQuery={setQuery} filters={filters} onFilters={setFilters}/>

  const record = (phone: boolean) => !card
    ? <EmptyState title="Add your card first" action={<button type="button" className="button button--primary" onClick={onOpenCardSettings}>Set up a card</button>}>Set up the Amex in Settings: when its bill closes and when it’s due. Then upload its transactions here.</EmptyState>
    : !uploaded ? <EmptyState title="Nothing uploaded yet" action={<button type="button" className="button button--primary" onClick={() => setSheet('upload')}>Upload a file</button>}>Upload the Excel export from {card.name} to see every transaction here.</EmptyState>
    : <>
      {!phone && <><div className="section-head">{monthMenu}{figure}</div>{find}</>}
      {event && <div className="placed-notice">
        <p className="status status--item"><Check {...contentIcon}/>{event.text}</p>
        {canUndo && <button type="button" className="button button--quiet" onClick={undo}>Undo</button>}
      </div>}
      {shown.length > 0 ? rows(shown, 'spending-month') : <p className="nothing">{noneIn && !narrowed ? `Nothing on ${card.name} in ${monthLabel(month)}.` : elsewhere.length ? `No transactions match in ${monthLabel(month)}.` : 'No transactions match. Try a shop, a pot or an amount.'}</p>}
    </>

  return <>
    {onBack && !window.history.state?.northFromHome && <HomeBack label="Spending" onBack={onBack}/>}
    <PageLayout frameRef={page} className="page-frame--reading spending-page north-foundation" bodyClassName="pictures" header={header}
      phoneTitle={listed ? <div className="north-foundation">{monthMenu}</div> : <p className="page-header-title" aria-hidden="true">{monthLabel(month)}</p>}
      figure={listed && <div className="north-foundation">{figure}</div>}
      after={<p className="visually-hidden" role="status">{said && `${withoutStop(said)}.`}</p>}>{({ phone }) => <>
        {phone && listed && find}
        <section className="section" aria-labelledby={listed ? 'spending-month' : undefined}>{record(phone)}</section>
        {elsewhere.length > 0 && fold('spending-other-months', `Other months · ${elsewhere.length}`, rows(elsewhere, 'spending-other-months'), !shown.length)}
        {returns.length > 0 && fold('spending-returns', `Expecting back · ${returns.length}`, <ExpectingBackRows document={document} setDocument={write} rows={returns} person={person} names={names} today={today} onHappened={happened}/>)}
        {paid.length > 0 && fold('spending-payments', `Payments to ${card?.name ?? 'the card'} · ${paid.length}`, <ul className="txns card fold-rows" aria-labelledby="spending-payments">{paid.map(row => <li key={row.id} className="txn">
          <p className="txn__name">{row.description}</p><p className="txn__amount">{pounds(Math.abs(row.amountPence))}</p>
          <p className="txn__meta supporting">{[longDay(row.date), paidFromAmexPot(tracker, row) ? 'From the Amex pot' : ''].filter(Boolean).join(' · ')}</p>
        </li>)}</ul>)}
    </>}</PageLayout>
    {panelRow && <SortSheet key={panelRow.id} document={document} setDocument={setDocument} transaction={panelRow} today={today} onOpenMonth={onOpenPot} onClose={() => setPanel(null)} returnFocusTo={() => rowButton(panelRow.id) ?? null}
      onSorted={(text, press) => { setPanel(null); close(); focusNext.current = { row: panelRow.id }; happened({ text: withoutStop(text), ...press && text.startsWith('Sorted to') ? restoring(panelRow, press) : {} }) }}
      onMarked={(text, id, press) => { setPanel(null); close(); focusNext.current = { row: id }; happened({ text: withoutStop(text), ...unmarking(panelRow, press) }) }}
      onSplit={() => { setPanel(null); setSplitting({ id: panelRow.id, from: 'panel' }) }}/>}
    {splitRow && <SplitEditor document={document} setDocument={setDocument} transaction={splitRow}
      // Cancel goes back to where it was opened: the row in place, or its full panel.
      onClose={() => { if (splitting?.from === 'panel') setPanel(splitRow.id); setSplitting(null) }}
      onSaved={(text, press) => { setSplitting(null); close(); focusNext.current = { row: splitRow.id }; happened({ text: withoutStop(text), ...restoring(splitRow, press) }) }}/>}
    {sheet === 'upload' && <UploadSheet document={document} setDocument={write} file={uploadFile} onClose={() => { setSheet(null); setUploadFile(null) }} onSort={() => { setSheet(null); setUploadFile(null); onSort() }}/>}
    {sheet === 'manual' && <ManualEntrySheet document={document} setDocument={write} today={today} onClose={() => setSheet(null)} onAdded={description => { setSheet(null); happened({ text: `Added ${description}` }) }}/>}
  </>
}
