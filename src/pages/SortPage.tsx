import { useEffect, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react'
import { Check, FileText } from 'lucide-react'
import { contentIcon, EmptyState, PageHeader } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cancelOut, returnedInFull } from '../domain/cardRefunds'
import { byNewest, checkRuleSorts, clearWaiting, restoreSort, sortTransaction } from '../domain/cardSorting'
import { cardTracker, localDate, monthOf, sameDestination, type CardTransaction } from '../domain/cardTracker'
import { startGoThrough, type GoThrough } from '../domain/goThrough'
import { freshness } from '../domain/householdState'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { placedWhy, reviewFlow, sortFlow, type SortSection } from '../domain/reviewFlow'
import { lastMoveRound, placesInOne, sortMove, sortPots, type Placement, type SortPot } from '../domain/sortPreview'
import { longDay, longDayDate } from '../formatting/date'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import { GoThroughSheet } from './GoThroughSheet'
import { lastTimeSuggestion, sortNames } from './sortDestinations'
import { MoveCard, MovedCard, MovesSoFar, SortPots } from './SortPots'
import { PotForm, TransactionRow } from './SortRows'
import { Disclosure, LooksRight, WaitingRows } from './SortSections'
import { SortSheet } from './SortSheet'
import { placedText, potEffect, potFigure, rowButton, type PlacedRow } from './sortText'
import { plural, pounds } from './spendingFormat'
import { SplitEditor } from './SplitEditor'
import { UploadSheet } from './UploadSheet'
import './Sort.css'

/** Home's `northStep` names a Sort section: placed, sort (To sort), questions, move. */
const stepSection = (step: unknown): SortSection | undefined => step === 'placed' ? 'placed' : step === 'sort' ? 'to-sort' : step === 'questions' ? 'questions' : step === 'move' ? 'move' : undefined

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** Settings › Cards, to add the card. */
  onOpenCardSettings: () => void
  /** A pot's transactions on Spending, for a month. */
  onOpenMonth?: (potId: string | null, month: string) => void
  /** The Moves page, with how many rows this visit sorted (for its toast: "Sorted 4 · moved £140.59"). */
  onMoves: (sorted: number) => void
  /** The section to open on; else Home's task names it (history state `northStep`). */
  sortSection?: SortSection
  /** Today, for pace; tests pass a fixed one. */
  today?: string
}

/** The newest thing that happened, above the rows. A placement has its Undo. */
type Event = {
  text: string
  undo?: (current: BudgetDocument) => BudgetDocument
  /** The row Undo puts back, to say so and to return to it. */
  row?: { id: string; undone: string }
  /** The rules when it happened: one made with the placement would outlive its Undo, so it has none. */
  rules?: string
}

/** A pot name longer than this needs more room in its row's button: "Eating out · Joint". */
const LONG_POT = 14

/** The local day a time falls on. */
const dayOf = (at: string | undefined) => at && localDate(new Date(at))

const without = (text: string) => text.replace(/\.$/, '')

/**
 * Sort: the card loop's second step, its own page. The rows to sort, what placing them does to the pots and to the move
 * into the Amex pot, then what's waiting and what's placed. Once nothing is left to sort, the page is about the move.
 * Opened from Spending, Home or Upload.
 */
export function SortPage({ document, setDocument, onOpenCardSettings, onOpenMonth, onMoves, sortSection, today = localDate() }: Props) {
  const tracker = cardTracker(document)
  const person = devicePerson(useStoredTransferPerson(), document.household.adults.map(adult => adult.id))
  const names = sortNames(document, person)
  const [uploading, setUploading] = useState(() => !!window.history.state?.northBringIn)
  useEffect(() => { if (window.history.state?.northBringIn) { const rest = { ...window.history.state }; delete rest.northBringIn; window.history.replaceState(rest, '') } }, [])
  const [section] = useState<SortSection | undefined>(() => sortSection ?? stepSection(window.history.state?.northStep))
  const [waitingOpen, setWaitingOpen] = useState(section === 'questions')
  const [placedOpen, setPlacedOpen] = useState(section === 'placed')
  const [looked, setLooked] = useState(false)
  // The row open in place, and the pot chosen for it so far.
  const [open, setOpen] = useState<{ id: string; choice?: BudgetDestination } | null>(null)
  // The full panel, for a refund, a question or a rule; the split editor; and a waiting group being gone through.
  const [sheet, setSheet] = useState<{ id: string; pick?: boolean } | null>(null)
  const [splitting, setSplitting] = useState<{ id: string; from: 'row' | 'sheet' } | null>(null)
  const [going, setGoing] = useState<GoThrough | null>(null)
  const [event, setEvent] = useState<Event | null>(null)
  const [said, setSaid] = useState('')
  const happened = (next: Event) => { setEvent(next); setSaid(next.text) }

  const flow = sortFlow(document, today)
  const toSort = flow?.toSort ?? []
  // The rows To sort when the page opened: those sorted since (not waiting) are what this visit sorted.
  const [atOpen] = useState(() => new Set(toSort.map(row => row.id)))
  // Every row this visit has seen with work in it, so Placed keeps the ones placed here and its count holds.
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set())
  const work = [...toSort, ...(flow?.questions ?? []).flatMap(group => group.rows), ...(flow?.placed ?? []).map(row => row.transaction)]
  if (work.some(row => !seen.has(row.id))) setSeen(new Set([...seen, ...work.map(row => row.id)]))

  // Where focus goes once a change has landed: the first of these rows still to sort, else the page's status.
  const focusNext = useRef<string[] | null>(null)
  const status = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const ids = focusNext.current
    if (!ids) return
    focusNext.current = null
    const target = ids.map(rowButton).find(Boolean) ?? status.current
    target?.focus()
  })
  /** The row after `id`, then the ones before it: placing a row goes on to the next. */
  const nextAfter = (id: string) => {
    const ids = toSort.map(row => row.id), index = ids.indexOf(id)
    return index < 0 ? [id] : [...ids.slice(index + 1), ...ids.slice(0, index).reverse()]
  }
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const heading = section === 'questions' ? 'sort-waiting' : section === 'placed' ? 'sort-placed' : section === 'move' ? 'sort-moves' : undefined
    if (heading) page.current?.querySelector(`#${heading}`)?.scrollIntoView?.({ block: 'start' })
  }, [section])

  const review = flow && reviewFlow(document, today)
  const bringIn = review?.bringIn
  const header = (actions = true) => <PageHeader title="Sort" titleText="Sort" date={longDayDate(today)} basis={bringIn?.through ? `Spending recorded to ${longDay(bringIn.through)}` : 'No spending recorded yet'}
    actions={actions ? <button type="button" className="button button--outline" onClick={() => setUploading(true)}><FileText {...contentIcon}/>Upload</button> : undefined}/>
  // Keyed, so the sheet keeps its result when the first upload swaps the empty page for the rows.
  const upload = uploading && <UploadSheet key="upload" document={document} setDocument={setDocument} onClose={() => { setUploading(false); setEvent(null) }} onSort={() => { setUploading(false); setEvent(null) }}/>
  const frame = 'page-frame page-frame--reading sort-page north-foundation'

  if (!flow || !review) return <div className={frame}>
    {header(false)}
    <EmptyState title="Add your card first" action={<button type="button" className="button button--primary" onClick={onOpenCardSettings}>Set up a card</button>}>Set up the Amex in Settings: when its bill closes and when it’s due. Then upload its transactions here.</EmptyState>
  </div>
  if (!tracker.transactions.some(row => row.cardId === flow.card.id)) return <>
    <div className={frame}>
      {header()}
      <EmptyState title="Nothing uploaded yet" action={<button type="button" className="button button--primary" onClick={() => setUploading(true)}>Upload a file</button>}>Upload the Excel export from {flow.card.name} to start.</EmptyState>
    </div>
    {upload}
  </>

  const stale = freshness(review).stale
  const order = new Map(tracker.transactions.map((row, index) => [row.id, index]))
  const rowOf = (id: string | undefined) => tracker.transactions.find(row => row.id === id)
  const purchaseOf = (row: CardTransaction) => row.refundOf && rowOf(row.refundOf.transactionId)
  const suggestionFor = (row: CardTransaction) => row.kind === 'purchase' ? lastTimeSuggestion(document, row) : undefined

  // What North placed and nobody has looked at, then what was placed or looked at on this visit or earlier today:
  // going to Moves and back keeps the list and its count.
  const unchecked = new Map(flow.placed.map(row => [row.transaction.id, row]))
  const settled = tracker.transactions.filter(row => row.sort && !unchecked.has(row.id) && (seen.has(row.id) || today === dayOf(row.sort.by === 'person' ? row.sort.at : row.sort.checkedAt))).map((transaction): PlacedRow => {
    const purchase = purchaseOf(transaction)
    return { transaction, why: returnedInFull(tracker, transaction) ? { kind: 'cancels' } : transaction.sort!.by === 'person' ? { kind: 'person' } : placedWhy(tracker, transaction), ...purchase ? { purchase } : {} }
  })
  const placed: PlacedRow[] = [...flow.placed, ...settled].sort((a, b) => byNewest(a.transaction, b.transaction, order))
  const openRow = rowOf(open?.id)

  const placements: Placement[] = toSort.flatMap(row => {
    const destination = open?.id === row.id ? open.choice : suggestionFor(row)
    return destination ? [{ id: row.id, destination }] : []
  })
  if (open?.choice && openRow?.sort) placements.push({ id: open.id, destination: open.choice })
  // One action column for every list, so their amounts line up; set by the rows To sort had, so placing one never moves it.
  const wide = tracker.transactions.some(row => { const to = atOpen.has(row.id) && suggestionFor(row); return to && names.name(to).length > LONG_POT })
  const undecided = toSort.filter(row => !placements.some(item => item.id === row.id)).map(row => row.description)
  const move = sortMove(document, today)
  const round = !toSort.length && move?.nowPence === 0 ? lastMoveRound(document, today) : undefined
  const moved = round?.pence ? round : undefined
  const pots = sortPots(document, { placements, placed: settled.filter(row => atOpen.has(row.transaction.id) || row.why.kind === 'person').map(row => row.transaction.id), moving: toSort.length ? [] : moved?.ids ?? move?.ids, person, today })
  const waitingCount = flow.questions.reduce((sum, group) => sum + group.rows.length, 0)

  const rulesNow = JSON.stringify(tracker.rules)
  const canUndo = !!event?.undo && (event.rules === undefined || event.rules === rulesNow)
  const undo = () => {
    if (!event?.undo) return
    setDocument(event.undo)
    focusNext.current = event.row ? [event.row.id] : []
    if (event.row) happened({ text: event.row.undone })
    else setEvent(null)
  }
  /** Undo for a row as it is now: back where it was, in To sort or still waiting. */
  const restoring = (row: CardTransaction): Pick<Event, 'undo' | 'row' | 'rules'> => row.kind !== 'purchase' ? {} : {
    undo: current => restoreSort(current, row.id, row.sort, row.waiting),
    row: { id: row.id, undone: `${row.description} is back ${row.sort ? 'where it was' : row.waiting ? 'in Waiting' : 'in To sort'}` }, rules: rulesNow,
  }
  const place = (row: CardTransaction, destination: BudgetDestination) => {
    const at = new Date()
    setDocument(current => sortTransaction(current, row.id, [{ amountPence: row.amountPence, destination }], at))
    setOpen(null)
    focusNext.current = nextAfter(row.id)
    happened({ text: `${row.description} placed in ${names.name(destination)}`, ...restoring(row) })
  }
  const closeRow = () => { if (open) focusNext.current = [open.id]; setOpen(null) }
  /** A row's name or its Choose a pot: in place for a purchase in one pot; a refund or a split needs the full panel. */
  const openInPlace = (row: CardTransaction) => {
    if (!placesInOne(row)) { setOpen(null); setSheet({ id: row.id, pick: unchecked.get(row.id)?.why.kind === 'cancels' }); return }
    const destination = row.sort?.lines[0]?.destination ?? suggestionFor(row)
    setOpen({ id: row.id, ...destination ? { choice: destination } : {} })
  }
  const form = (row: CardTransaction) => {
    const choice = open?.choice, current = row.sort?.lines[0]?.destination
    const effect = choice?.kind === 'pot' && !sameDestination(choice, current) ? sortPots(document, { placements: [{ id: row.id, destination: choice }], person, today }).find(pot => pot.potId === choice.potId && pot.month === monthOf(row.date)) : undefined
    return <PotForm key={row.id} document={document} transaction={row} names={names} chosen={choice} current={current} effect={effect && potEffect(effect, names.name(choice!), stale)}
      more={!row.sort ? 'Ask or make a rule' : row.sort.ruleId ? 'Change the rule' : 'Make a rule'}
      onChoose={destination => setOpen({ id: row.id, choice: destination })} onPlace={destination => place(row, destination)} onCancel={closeRow}
      onSplit={() => setSplitting({ id: row.id, from: 'row' })} onMore={() => setSheet({ id: row.id })}/>
  }

  const looksRight = () => {
    const at = new Date()
    const checks = flow.placed.filter(row => row.why.kind !== 'cancels').map(row => row.transaction.id)
    const cancels = flow.placed.filter(row => row.why.kind === 'cancels' && row.purchase)
    setDocument(current => cancels.reduce((next, row) => cancelOut(next, row.transaction.id, row.purchase!.id, at), checkRuleSorts(current, checks, at)))
    setSaid(`${plural(flow.placed.length, 'placement')} confirmed`)
    setLooked(true)
    setPlacedOpen(false)
    page.current?.querySelector<HTMLElement>('#sort-placed button')?.focus()
  }
  const openPot = (pot: SortPot) => onOpenMonth?.(pot.potId, pot.month)
  const makeMoves = () => onMoves(tracker.transactions.filter(row => atOpen.has(row.id) && row.sort && !row.waiting).length)

  // One status above the rows. The newest event replaces the upload's result; with nothing left to sort it's the page's answer.
  const watched = pots.find(pot => pot.watched)
  const over = pots.filter(pot => pot.kind === 'plan' && pot.leftPence < 0 && pot.gone !== undefined)
  const lower = (text: string) => `${text[0]!.toLocaleLowerCase('en-GB')}${text.slice(1)}`
  const facts = [
    event && !canUndo ? event.text : '',
    ...moved ? ['The Amex pot is up to date'] : [
      watched && watched.leftPence >= 0 ? `${watched.name} has ${lower(potFigure(watched, stale))}` : '',
      ...over.map(pot => `${names.name({ kind: 'pot', potId: pot.potId })} is ${lower(potFigure(pot, stale))}`),
      move && move.nowPence === 0 && !waitingCount ? 'The Amex pot is up to date' : '',
    ],
  ].filter(Boolean).map(without)
  const added = bringIn?.importedToday && !event ? bringIn.last : undefined
  const done = !toSort.length
  const result = done ? moved ? `${pounds(Math.abs(moved.pence))} moved ${moved.pence < 0 ? 'back out of' : 'into'} the Amex pot` : waitingCount ? 'Nothing left to sort' : 'All sorted' : added ? `${flow.card.name} statement added` : ''
  const resultLine = done ? facts.length ? `${facts.join('. ')}.` : '' : added ? [added.added ? plural(added.added, 'new row') : 'Nothing new', added.skipped ? `${added.skipped} ${added.skipped === 1 ? 'was' : 'were'} already in` : ''].filter(Boolean).join(' · ') : ''

  const sheetRow = rowOf(sheet?.id), splitRow = rowOf(splitting?.id)
  const firstButton = () => toSort.map(row => rowButton(row.id)).find(Boolean) ?? status.current
  const sections = Number(!done || !!moved || !!move?.nowPence) + Number(!!result) + Number(waitingCount > 0) + Number(placed.length > 0)
  return <>
    <div ref={page} className={frame}>
      {header()}
      <p className="visually-hidden" role="status">{said && `${without(said)}.${done && event?.undo ? ' All sorted.' : ''}`}</p>
      <div className={`home-grid sort-grid${wide ? ' sort-grid--wide' : ''}`} style={{ '--sections': sections, '--rows': `${'auto '.repeat(Math.max(0, sections - 1))}1fr` } as CSSProperties}>
        {result && <div className="upload-result" ref={status} tabIndex={-1}>
          <div className="placed-notice">
            <p className="status status--item"><Check {...contentIcon}/>{result}</p>
            {done && canUndo && !moved && <button type="button" className="button button--quiet" aria-describedby="sort-undo" onClick={undo}>Undo</button>}
          </div>
          {resultLine && <p className="supporting">{resultLine}</p>}
          {done && canUndo && !moved && <p className="visually-hidden" id="sort-undo">{event!.text}</p>}
        </div>}

        {!done && <section className="section" aria-labelledby="sort-to-sort">
          <div className="section-head"><h2 className="section-title" id="sort-to-sort">To sort · {toSort.length}</h2></div>
          {event && <div className="placed-notice">
            <p className="status status--item">{canUndo && <Check {...contentIcon}/>}{event.text}</p>
            {canUndo && <button type="button" className="button button--quiet" onClick={undo}>Undo</button>}
          </div>}
          <ul className="txns card" aria-label="To sort">{toSort.map(row => {
            const suggestion = suggestionFor(row)
            return <TransactionRow key={row.id} document={document} transaction={row} person={person} why={suggestion && 'Same as last time'} onOpen={() => openInPlace(row)}
              action={suggestion ? { label: `Place in ${names.name(suggestion)}`, onClick: () => place(row, suggestion) } : { label: row.kind === 'refund' ? 'Choose a purchase' : 'Choose a pot', onClick: () => openInPlace(row) }}>
              {open?.id === row.id ? form(row) : undefined}
            </TransactionRow>
          })}</ul>
        </section>}
        {done && (moved ? <MovedCard round={moved} onUndo={() => { setDocument(moved.undo); setEvent(null); setSaid('The move is undone. It’s to move again'); focusNext.current = [] }}/>
          : move && move.nowPence !== 0 ? <MoveCard move={move} onMove={makeMoves}/> : null)}

        {(pots.length > 0 || !done && move) && <aside className="tasks" aria-label={done ? 'Pots and where they stand' : 'Pots and moves'}>
          {pots.length > 0 && <SortPots pots={pots} title={placements.length || !done ? 'Pots after placing' : 'Pots'} undecided={undecided} stale={stale} names={names} onOpen={openPot}/>}
          {!done && move && <MovesSoFar move={move} left={toSort.length} onSplit={makeMoves}/>}
        </aside>}

        {waitingCount > 0 && <Disclosure id="sort-waiting" title={`Waiting · ${waitingCount}`} open={waitingOpen} onToggle={() => setWaitingOpen(!waitingOpen)}>
          <WaitingRows document={document} groups={flow.questions} person={person} cardName={flow.card.name} onOpen={id => { setOpen(null); setSheet({ id }) }} onSay={setSaid}
            onGoThrough={group => { setOpen(null); setSheet(null); setGoing(startGoThrough(group)) }}/>
        </Disclosure>}
        {placed.length > 0 && <Disclosure id="sort-placed" title={`Placed · ${placed.length}`} open={placedOpen} onToggle={() => setPlacedOpen(!placedOpen)} status={looked && !flow.placed.length ? <LooksRight/> : undefined}>
          <ul className="txns card" aria-label="Placed">{placed.map(row => <TransactionRow key={row.transaction.id} document={document} transaction={row.transaction} person={person} why={placedText(row, names)}
            onOpen={() => openInPlace(row.transaction)} action={{ label: 'Change', quiet: true, onClick: () => openInPlace(row.transaction) }}>
            {open?.id === row.transaction.id ? form(row.transaction) : undefined}
          </TransactionRow>)}</ul>
          {flow.placed.length > 0 && <button type="button" className="button button--outline sort-looks-right" onClick={looksRight}>Looks right</button>}
        </Disclosure>}
      </div>
    </div>
    {going && <GoThroughSheet document={document} setDocument={setDocument} start={going} today={today} onOpenMonth={onOpenMonth} onStep={setSaid}
      onEnd={text => { setGoing(null); if (text) happened({ text: without(text) }) }}/>}
    {sheetRow && !going && <SortSheet key={sheetRow.id} document={document} setDocument={setDocument} transaction={sheetRow} pickPurchase={sheet?.pick} today={today} onOpenMonth={onOpenMonth} onClose={() => setSheet(null)} returnFocusTo={firstButton}
      onSorted={text => { setSheet(null); setOpen(null); focusNext.current = nextAfter(sheetRow.id); happened({ text: without(text), ...text.startsWith('Sorted to') ? restoring(sheetRow) : {} }) }}
      onMarked={(text, id) => { setSheet(null); setOpen(null); focusNext.current = nextAfter(id); happened({ text: without(text), undo: current => clearWaiting(current, id), row: { id, undone: `${rowOf(id)?.description ?? 'It'} is back in To sort` } }) }}
      onSplit={() => { setSheet(null); setSplitting({ id: sheetRow.id, from: 'sheet' }) }}/>}
    {splitRow && <SplitEditor document={document} setDocument={setDocument} transaction={splitRow}
      // Cancel goes back to where it was opened: the row in place, or its full panel.
      onClose={() => { if (splitting?.from === 'sheet') setSheet({ id: splitRow.id }); setSplitting(null) }}
      onSaved={text => { setSplitting(null); setOpen(null); focusNext.current = nextAfter(splitRow.id); happened({ text: without(text), ...restoring(splitRow) }) }}/>}
    {upload}
  </>
}
