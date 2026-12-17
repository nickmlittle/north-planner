import { useEffect, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Check, ChevronRight, FileText } from 'lucide-react'
import { contentIcon, EmptyState, PageHeader, useMobilePresentation } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { payments } from '../domain/cardRefunds'
import { allTransactions, clearWaiting, sortTransaction } from '../domain/cardSorting'
import { cardTracker, localDate, monthOf, type CardTransaction } from '../domain/cardTracker'
import { expectingBack } from '../domain/expectingBack'
import { freshness, householdState } from '../domain/householdState'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { reviewFlow } from '../domain/reviewFlow'
import { placesInOne } from '../domain/sortPreview'
import { paidFromAmexPot, recordMonths, recordPence } from '../domain/spendingRecord'
import { longDay, longDayDate } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import type { AppTarget } from '../state/targets'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import { shortAccountLabels } from './budgetLabels'
import { destinationNamer } from './cardLabels'
import { ExpectingBackRows } from './ExpectingBack'
import { ManualEntrySheet } from './ManualEntrySheet'
import { restoring, undoable, withoutStop, type RowEvent } from './placing'
import { lastTimeSuggestion, sortNames } from './sortDestinations'
import { RowForm } from './SortRows'
import { Disclosure } from './SortSections'
import { SortSheet } from './SortSheet'
import { rowButton } from './sortText'
import { plural, pounds, signedPounds, spendingBasis } from './spendingFormat'
import { SpendingPots } from './SpendingPots'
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
  /** Check pots, and Settings for an account with no owner. */
  onOpenTarget?: (target: AppTarget) => void
  /** The Sort page, which is also where its move into the Amex pot starts. */
  onSort: () => void
  /** Settings › Cards, and Settings › Sorting rules. */
  onOpenCardSettings?: () => void
  onOpenRules?: () => void
  /** Today, for pace; tests pass a fixed one. */
  today?: string
}

/**
 * Spending: one month's transactions, each with the pot it's in, and beside them the card's one task and the pots. A pot
 * filters the record. A purchase opens in place to move it to another pot; a refund, a split or a waiting row has its
 * full panel.
 */
export function SpendingScreen({ document, setDocument, month, onMonthChange, potId = null, onOpenPot, transactionId = null, onOpenTarget, onSort, onOpenCardSettings = () => {}, onOpenRules = () => {}, today = localDate() }: Props) {
  const mobile = useMobilePresentation()
  const tracker = cardTracker(document)
  const card = tracker.cards[0]
  const person = devicePerson(useStoredTransferPerson(), document.household.adults.map(adult => adult.id))
  const names = sortNames(document, person)
  const accounts = shortAccountLabels(document.budget.accounts, document.household.adults)
  const fullName = destinationNamer(document)
  const state = householdState(document, today, person, { nameDestination: fullName, nameAccount: id => accounts.get(id) ?? 'Account' })

  const [sheet, setSheet] = useState<'upload' | 'manual' | null>(null)
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [query, setQuery] = useState('')
  const [others, setOthers] = useState<TransactionFilters>(NO_FILTERS)
  // The row open in place and the pot chosen for it so far; a row's full panel; and the split editor.
  const [open, setOpen] = useState<{ id: string; choice?: BudgetDestination } | null>(null)
  const [panel, setPanel] = useState<string | null>(null)
  const [splitting, setSplitting] = useState<{ id: string; from: 'row' | 'panel' } | null>(null)
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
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
    const target = (next.row ? rowButton(next.row) : page.current?.querySelector<HTMLElement>('[data-filter-on]')) ?? page.current?.querySelector<HTMLElement>('#spending-month button')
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
  const returns = month === state.month ? expectingBack(tracker, today) : []

  const review = reviewFlow(document, today)
  const stale = !!review && freshness(review).stale
  const rulesNow = JSON.stringify(tracker.rules)
  const canUndo = undoable(event, rulesNow)
  const undo = () => {
    if (!event?.undo) return
    setDocument(event.undo)
    focusNext.current = { row: event.row?.id }
    if (event.row) happened({ text: event.row.undone })
    else { setEvent(null); setSaid('Undone') }
  }
  const rowOf = (id: string | undefined | null) => tracker.transactions.find(row => row.id === id)
  const openRow = (row: CardTransaction) => {
    if (row.waiting || !placesInOne(row)) { setOpen(null); setPanel(row.id); return }
    const destination = row.sort?.lines[0]?.destination ?? lastTimeSuggestion(document, row)
    setOpen({ id: row.id, ...destination ? { choice: destination } : {} })
  }
  const closeRow = () => { focusNext.current = { row: open?.id }; setOpen(null) }
  const place = (row: CardTransaction, destination: BudgetDestination) => {
    const at = new Date()
    setDocument(current => sortTransaction(current, row.id, [{ amountPence: row.amountPence, destination }], at))
    setOpen(null)
    focusNext.current = { row: row.id }
    happened({ text: `${row.description} placed in ${names.name(destination)}`, ...restoring(row, rulesNow) })
  }
  const opened = rowOf(open?.id), panelRow = rowOf(panel), splitRow = rowOf(splitting?.id)
  const form = opened && { id: opened.id, form: <RowForm key={opened.id} document={document} transaction={opened} names={names} person={person} today={today} stale={stale} chosen={open?.choice}
    onChoose={choice => setOpen({ id: opened.id, choice })} onPlace={destination => place(opened, destination)} onCancel={closeRow} onSplit={() => setSplitting({ id: opened.id, from: 'row' })} onMore={() => setPanel(opened.id)}/> }
  const rows = (list: readonly CardTransaction[], labelledBy: string) => <RecordRows document={document} rows={list} person={person} names={names} today={today} movedOf={movedOf} open={form} marked={transactionId} labelledBy={labelledBy} onOpen={openRow}/>
  const fold = (id: string, title: string, children: ReactNode, opens = false) => <Disclosure id={id} title={title} open={unfolded.has(id) !== opens} onToggle={() => setUnfolded(current => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next })}>{children}</Disclosure>

  const selectPot = (next: string | null) => {
    // On the phone the list is under the pots, which fold, so focus goes on to what's showing.
    if (next && mobile) focusNext.current = {}
    onOpenPot(next, month)
  }
  const task = state.tasks.find(item => item.kind === 'card-loop')
  const monthLabel = (value: string) => formatMonth(value).replace(` ${today.slice(0, 4)}`, '')
  const noneIn = !all.some(inMonth)
  const uploaded = all.length + payments(tracker).length > 0
  const header = <PageHeader title="Spending" titleText={(potId && document.budget.pots.find(pot => pot.id === potId)?.name) || 'Spending'} monthLabel={formatMonth(month)} date={longDayDate(today)} basis={spendingBasis(review?.bringIn.through)} 
    actions={card && <button type="button" className="button button--outline" onClick={() => setSheet('upload')}><FileText {...contentIcon}/>Upload</button>}
    menu={card && <BudgetOptionsMenu label="More Spending options" options={[
      ...mobile ? [{ label: 'Upload', onSelect: () => setSheet('upload') }] : [],
      { label: 'Add a transaction', onSelect: () => setSheet('manual') }, { label: 'Sorting rules', onSelect: onOpenRules }, { label: 'Card settings', onSelect: onOpenCardSettings },
    ]}/>}/>

  const pots = <SpendingPots document={document} month={month} today={today} state={state} person={person} names={names} selected={potId} onSelect={selectPot} onOpenTarget={onOpenTarget}/>
  const sections = 1 + Number(elsewhere.length > 0) + Number(returns.length > 0) + Number(paid.length > 0)
  const record = !card
    ? <EmptyState title="Add your card first" action={<button type="button" className="button button--primary" onClick={onOpenCardSettings}>Set up a card</button>}>Set up the Amex in Settings: when its bill closes and when it’s due. Then upload its transactions here.</EmptyState>
    : !uploaded ? <EmptyState title="Nothing uploaded yet" action={<button type="button" className="button button--primary" onClick={() => setSheet('upload')}>Upload a file</button>}>Upload the Excel export from {card.name} to see every transaction here.</EmptyState>
    : <>
      <div className="section-head">
        <BudgetOptionsMenu label="Month" heading={{ id: 'spending-month', text: monthLabel(month) }} options={recordMonths(tracker, [month, state.month]).map(value => ({ label: formatMonth(value), current: value === month, onSelect: () => { setOpen(null); if (value !== month) onMonthChange(value) } }))}/>
        <p className="month-figure" aria-live="polite">{narrowed ? `${plural(shown.length, 'transaction')} · ${signedPounds(spent)}` : `${signedPounds(spent)} spent`}</p>
      </div>
      <RecordFind document={document} names={names} query={query} onQuery={setQuery} filters={filters} onFilters={setFilters}/>
      {event && <div className="placed-notice">
        <p className="status status--item"><Check {...contentIcon}/>{event.text}</p>
        {canUndo && <button type="button" className="button button--quiet" onClick={undo}>Undo</button>}
      </div>}
      {shown.length > 0 ? rows(shown, 'spending-month') : <p className="nothing">{noneIn && !narrowed ? `Nothing on ${card.name} in ${monthLabel(month)}.` : elsewhere.length ? `No transactions match in ${monthLabel(month)}.` : 'No transactions match. Try a shop, a pot or an amount.'}</p>}
    </>

  return <>
    <div ref={page} className="page-frame page-frame--reading spending-page north-foundation">
      {header}
      <p className="visually-hidden" role="status">{said && `${withoutStop(said)}.`}</p>
      <div className="home-grid spending-grid" style={{ '--sections': sections, '--rows': `${'auto '.repeat(sections - 1)}1fr` } as CSSProperties}>
        <aside className="tasks" aria-label="Things to do and pots">
          {task && <section aria-labelledby="spending-todo">
            <h2 className="quiet-heading" id="spending-todo">Things to do</h2>
            <button type="button" className="task-link" onClick={onSort}><span className="task-text"><span className="task-title">{task.title}</span><span className="task-meta supporting">{task.meta}</span></span><ChevronRight className="chevron" {...contentIcon}/></button>
          </section>}
          {pots}
        </aside>
        <section className="section" aria-labelledby={card && uploaded ? 'spending-month' : undefined}>{record}</section>
        {elsewhere.length > 0 && fold('spending-other-months', `Other months · ${elsewhere.length}`, rows(elsewhere, 'spending-other-months'), !shown.length)}
        {returns.length > 0 && fold('spending-returns', `Expecting back · ${returns.length}`, <ExpectingBackRows document={document} setDocument={setDocument} rows={returns} person={person} names={names} today={today} onHappened={happened}/>)}
        {paid.length > 0 && fold('spending-payments', `Payments to ${card?.name ?? 'the card'} · ${paid.length}`, <ul className="txns card fold-rows" aria-labelledby="spending-payments">{paid.map(row => <li key={row.id} className="txn">
          <p className="txn__name">{row.description}</p><p className="txn__amount">{pounds(Math.abs(row.amountPence))}</p>
          <p className="txn__meta supporting">{[longDay(row.date), paidFromAmexPot(tracker, row) ? 'From the Amex pot' : ''].filter(Boolean).join(' · ')}</p>
        </li>)}</ul>)}
      </div>
    </div>
    {panelRow && <SortSheet key={panelRow.id} document={document} setDocument={setDocument} transaction={panelRow} today={today} onOpenMonth={onOpenPot} onClose={() => setPanel(null)} returnFocusTo={() => rowButton(panelRow.id) ?? null}
      onSorted={text => { setPanel(null); setOpen(null); focusNext.current = { row: panelRow.id }; happened({ text: withoutStop(text), ...text.startsWith('Sorted to') ? restoring(panelRow, rulesNow) : {} }) }}
      onMarked={(text, id) => { setPanel(null); setOpen(null); focusNext.current = { row: id }; happened({ text: withoutStop(text), undo: current => clearWaiting(current, id), row: { id, undone: `${rowOf(id)?.description ?? 'It'} is back in To sort` } }) }}
      onSplit={() => { setPanel(null); setSplitting({ id: panelRow.id, from: 'panel' }) }}/>}
    {splitRow && <SplitEditor document={document} setDocument={setDocument} transaction={splitRow}
      // Cancel goes back to where it was opened: the row in place, or its full panel.
      onClose={() => { if (splitting?.from === 'panel') setPanel(splitRow.id); setSplitting(null) }}
      onSaved={text => { setSplitting(null); setOpen(null); focusNext.current = { row: splitRow.id }; happened({ text: withoutStop(text), ...restoring(splitRow, rulesNow) }) }}/>}
    {sheet === 'upload' && <UploadSheet document={document} setDocument={setDocument} file={uploadFile} onClose={() => { setSheet(null); setUploadFile(null) }} onSort={() => { setSheet(null); setUploadFile(null); onSort() }}/>}
    {sheet === 'manual' && <ManualEntrySheet document={document} setDocument={setDocument} today={today} onClose={() => setSheet(null)} onAdded={description => { setSheet(null); happened({ text: `Added ${description}` }) }}/>}
  </>
}
