import { Fragment, useEffect, useId, useRef, useState, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { EmptyState, ListRow } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { checkRuleSorts, sortTransaction, suggestions, type WaitingGroup } from '../domain/cardSorting'
import { cardTracker, destinationKey, parseDestinationValue, type CardTransaction } from '../domain/cardTracker'
import { cancelOut, sortRefund } from '../domain/cardRefunds'
import { splitLabel } from '../domain/cardSplits'
import type { Placed, PlacedWhy, SortFlow as Flow, SortSection } from '../domain/reviewFlow'
import { potPhrase } from '../domain/setAside'
import { dayDate, destinationNamer, sortDestinationGroups } from './cardLabels'
import { ExpectingBackList } from './ExpectingBack'
import { SortTable } from './SortTable'
import type { Tipped } from './sortPace'
import { toMoveText } from './sortHeadline'
import { cardLabel, dayOf, monthHeads, plural, pounds, signedPounds, waitingListText, waitingReason } from './spendingFormat'
import './PotPage.css'
import './ReviewFlow.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  flow: Flow
  today: string
  compact: boolean
  /** Open a transaction's sort sheet; `pick` opens a refund's sheet on "Which purchase is this a refund of?". */
  onOpen: (id: string, pick?: boolean) => void
  onSorted: (message: string, tipped?: Tipped) => void
  onSplit: (id: string) => void
  onMarked: (message: string, id: string) => void
  onGoThrough: (group: WaitingGroup) => void
  /** To move's "Move it": the move sheet. */
  onMove: () => void
  /** All sorted's Done: back to where Sort was opened from. */
  onDone?: () => void
  /** The page's status line. */
  onMessage: (text: string) => void
  /** The section to open on (Home's task names it); else Placed for you while there's any, then To sort. */
  initialSection?: SortSection
  now?: () => Date
}

const whyText = (why: PlacedWhy) => why.kind === 'rule' ? `Rule ${why.contains}` : why.kind === 'last-time' ? 'Same as last time' : why.kind === 'exact' ? 'Exact match' : 'Returned in full'

/**
 * Sort (sections plan §1.3): the flow after a bring-in. Four sections in a guided order: Placed for you, To sort,
 * Questions and To move. Placed for you opens first; Looks right folds it and opens To sort. Any section can be opened
 * early, and Questions and To move never block. Nothing about progress is stored: it all comes from the data.
 */
export function SortFlow(props: Props) {
  const { flow, initialSection } = props
  const [open, setOpen] = useState<'placed' | 'to-sort'>(initialSection === 'placed' || initialSection === 'to-sort' ? initialSection : flow.opens)
  const shown = open === 'placed' && !flow.placed.length ? 'to-sort' : open
  const questionsRef = useRef<HTMLElement>(null)
  const moveRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const target = initialSection === 'questions' ? questionsRef.current : initialSection === 'move' ? moveRef.current : null
    target?.scrollIntoView?.({ block: 'start' })
  }, [initialSection])
  return <div className="sort-flow">
    {flow.placed.length > 0 && <PlacedSection {...props} expanded={shown === 'placed'} onToggle={() => setOpen(shown === 'placed' ? 'to-sort' : 'placed')} onConfirmed={() => setOpen('to-sort')}/>}
    {flow.toSort.length > 0 && <ToSortSection {...props} expanded={shown === 'to-sort'} onToggle={() => setOpen(shown === 'to-sort' ? 'placed' : 'to-sort')}/>}
    {flow.allSorted && !cardTracker(props.document).transactions.some(row => row.cardId === flow.card.id) ? <EmptyState title="Nothing to sort">Bring in the Excel export from {flow.card.name} to start.</EmptyState>
      : flow.allSorted && <div className="sort-flow-done">
      <strong>All sorted</strong>{toMoveText(flow) && <span>{toMoveText(flow)}</span>}
      <span className="sort-flow-gap"/>
      {props.onDone && <button type="button" className="primary-button" onClick={props.onDone}>Done</button>}
    </div>}
    {flow.questions.length > 0 && <Questions {...props} sectionRef={questionsRef}/>}
    {flow.toMovePence !== null && flow.toMovePence !== 0 && <ToMove {...props} sectionRef={moveRef}/>}
    {/* What's expecting back keeps its Not coming back here until PR 7 makes it an answer (F2). */}
    <ExpectingBackList document={props.document} setDocument={props.setDocument} today={props.today}/>
  </div>
}

/** A section: its heading is the toggle, with the count; the body shows while it's open. */
function Fold({ title, hint, expanded, onToggle, action, children }: { title: string; hint?: string; expanded: boolean; onToggle: () => void; action?: ReactNode; children: ReactNode }) {
  const id = useId()
  return <section className={`sort-fold${expanded ? ' is-open' : ''}`} aria-labelledby={id}>
    <div className="sort-fold-head">
      <h2 className="sort-fold-title"><button type="button" id={id} aria-expanded={expanded} aria-controls={`${id}-body`} onClick={onToggle}>
        {expanded ? <ChevronDown aria-hidden="true"/> : <ChevronRight aria-hidden="true"/>}{title}</button></h2>
      {hint && <span className="sort-fold-hint">{hint}</span>}
      {expanded && action}
    </div>
    {expanded && <div className="sort-fold-body" id={`${id}-body`}>{children}</div>}
  </section>
}

// ——— 1 Placed for you ———

function PlacedSection({ document, setDocument, flow, compact, onOpen, onMessage, expanded, onToggle, onConfirmed, now = () => new Date() }: Props & { expanded: boolean; onToggle: () => void; onConfirmed: () => void }) {
  const name = destinationNamer(document)
  const groups = sortDestinationGroups(document)
  const rows = flow.placed
  const confirm = () => {
    const at = now()
    const checks = rows.filter(row => row.why.kind !== 'cancels').map(row => row.transaction.id)
    const cancels = rows.filter(row => row.why.kind === 'cancels' && row.purchase)
    setDocument(current => cancels.reduce((next, row) => cancelOut(next, row.transaction.id, row.purchase!.id, at), checkRuleSorts(current, checks, at)))
    onMessage(`${plural(rows.length, 'placement')} confirmed.`)
    onConfirmed()
  }
  /** A new pot for one placement: it's now placed by a person, so it leaves Placed for you. */
  const change = (row: Placed, value: string) => {
    const destination = parseDestinationValue(value)
    if (!destination) return
    const at = now()
    const { transaction, purchase } = row
    if (transaction.refundOf && purchase) setDocument(current => sortRefund(current, transaction.id, purchase.id, { destination }, at))
    else setDocument(current => sortTransaction(current, transaction.id, [{ amountPence: transaction.amountPence, destination }], at))
    onMessage(`${transaction.description} moved to ${name(destination)}.`)
  }
  const current = (row: Placed) => row.transaction.sort?.lines.length === 1 ? row.transaction.sort.lines[0]!.destination : undefined
  const pot = (row: Placed) => {
    const { transaction } = row
    if (row.why.kind === 'cancels') return <span className="sort-placed-note">Cancels out {row.purchase?.description} · no pot <button type="button" className="text-button" aria-label={`Not this purchase: ${transaction.description} ${signedPounds(transaction.amountPence)}`} onClick={() => onOpen(transaction.id, true)}>Not this purchase…</button></span>
    const destination = current(row)
    if (!destination) return <span className="sort-placed-note">{transaction.sort ? splitLabel(transaction.sort.lines) : 'To sort'} <button type="button" className="text-button" onClick={() => onOpen(transaction.id)}>Change…</button></span>
    const selected = destinationKey(destination)
    const known = groups.some(group => group.options.some(option => option.value === selected))
    return <><label className="visually-hidden" htmlFor={`placed-${transaction.id}`}>Pot for {transaction.description}</label>
      <select id={`placed-${transaction.id}`} className="sort-placed-select" value={selected} onChange={event => change(row, event.target.value)}>
        {!known && <option value={selected}>{name(destination)}</option>}
        {groups.map(group => <optgroup key={group.key} label={group.label}>{group.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>)}
      </select></>
  }
  /** The merchant opens its sort sheet: a rule's row can change the rule there too. */
  const merchant = (row: Placed) => <button type="button" className="text-button sort-placed-name" aria-label={[row.transaction.description, signedPounds(row.transaction.amountPence), dayDate(row.transaction.date), current(row) ? name(current(row)!) : '', whyText(row.why)].filter(Boolean).join(', ')}
    onClick={() => onOpen(row.transaction.id, row.why.kind === 'cancels')}>{row.transaction.description}</button>
  const amount = (row: CardTransaction) => <span className={row.amountPence < 0 ? 'spending-credit' : undefined}>{signedPounds(row.amountPence)}</span>
  return <Fold title={`Placed for you · ${rows.length}`} hint="They already count. Change any pot that’s wrong." expanded={expanded} onToggle={onToggle}
    action={<button type="button" className="primary-button sort-fold-action" onClick={confirm}>Looks right · {rows.length}</button>}>
    {compact ? <ul className="sort-placed-list" aria-label="Placed for you">{rows.map(row => <li key={row.transaction.id} className="sort-placed-item">
      <span className="sort-placed-main">{merchant(row)}{amount(row.transaction)}</span>
      <span className="sort-placed-meta">{dayDate(row.transaction.date)} · {whyText(row.why)}</span>
      <span className="sort-placed-pot">{pot(row)}</span>
    </li>)}</ul>
      : <div className="sort-table-wrap"><table className="sort-table sort-placed-table" aria-label={`Placed for you, ${plural(rows.length, 'transaction')}`}>
        <colgroup><col className="sort-col-date"/><col/><col className="sort-col-card"/><col className="sort-col-amount"/><col className="sort-placed-col-pot"/><col className="sort-placed-col-why"/></colgroup>
        <thead><tr><th scope="col">Date</th><th scope="col">Merchant</th><th scope="col">Card</th><th scope="col" className="is-amount">Amount</th><th scope="col">Pot or account</th><th scope="col">Why</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.transaction.id} data-transaction={row.transaction.id}>
          <td>{dayDate(row.transaction.date)}</td><td>{merchant(row)}</td><td>{cardLabel(document, row.transaction)}</td>
          <td className={`is-amount${row.transaction.amountPence < 0 ? ' is-credit' : ''}`}>{signedPounds(row.transaction.amountPence)}</td>
          <td>{pot(row)}</td><td className="sort-placed-why">{whyText(row.why)}</td>
        </tr>)}</tbody>
      </table></div>}
  </Fold>
}

// ——— 2 To sort ———

function ToSortSection({ document, setDocument, flow, today, compact, onOpen, onSorted, onSplit, onMarked, expanded, onToggle }: Props & { expanded: boolean; onToggle: () => void }) {
  const rows = flow.toSort
  const heads = monthHeads(rows, today)
  const name = destinationNamer(document)
  const suggested = (row: CardTransaction) => { const top = row.kind === 'refund' ? undefined : suggestions(document, row)[0]?.destination; return top ? `Suggested: ${name(top)}` : '' }
  return <Fold title={`To sort · ${rows.length}`} hint={compact ? 'Tap one to give it a pot, or ask about it.' : 'The suggested pot is chosen: ↵ places it.'} expanded={expanded} onToggle={onToggle}>
    {compact ? <ul className="spending-sort-list" aria-label="To sort">{rows.map(row => <Fragment key={row.id}>{heads.has(row.id) && <li className="spending-month-head" aria-hidden="true">{heads.get(row.id)!.name}{heads.get(row.id)!.earlier && <span> · earlier month</span>}</li>}<li><ListRow title={row.description}
      meta={[dayDate(row.date), document.household.adults.find(person => person.id === row.personId)?.name ?? cardLabel(document, row), row.kind === 'refund' ? 'refund' : '', suggested(row)].filter(Boolean).join(' · ')}
      label={[row.description, signedPounds(row.amountPence), `${dayDate(row.date)} · ${cardLabel(document, row)}`].join(', ')}
      trailing={<span className={row.amountPence < 0 ? 'spending-credit' : undefined}>{signedPounds(row.amountPence)}</span>} onOpen={() => onOpen(row.id)}/></li></Fragment>)}</ul>
      : <SortTable document={document} setDocument={setDocument} transactions={rows} heads={heads} today={today} onSorted={onSorted} onSplit={onSplit} onMarked={onMarked} onOpen={onOpen}/>}
  </Fold>
}

// ——— 3 Questions ———

function Questions({ document, flow, onGoThrough, onMessage, sectionRef }: Props & { sectionRef: RefObject<HTMLElement | null> }) {
  const copy = async (group: WaitingGroup, person: string) => {
    try { await navigator.clipboard.writeText(waitingListText(group.rows, flow.card.name)); onMessage(`Copied the list for ${person}. Paste it into WhatsApp or Messages.`) } catch { onMessage('Couldn’t copy the list.') }
  }
  return <section ref={sectionRef} className="sort-line-section" aria-labelledby="sort-questions">
    <h2 id="sort-questions" className="sort-line-title">Questions</h2>
    <ul className="sort-lines">{flow.questions.map(group => {
      const person = group.on.kind === 'person' ? waitingReason(document, group.on).replace(/^Ask /, '') : null
      const since = group.rows.reduce((min, row) => !min || row.waiting!.at < min ? row.waiting!.at : min, '')
      return <li key={group.key} className="sort-line">
        <span>{[person ?? 'To discuss', String(group.rows.length), pounds(group.totalPence), since && `since ${dayOf(since)}`].filter(Boolean).join(' · ')}</span>
        <span className="sort-flow-gap"/>
        {person && <button type="button" className="secondary-button" onClick={() => void copy(group, person)}>Copy the list</button>}
        <button type="button" className="secondary-button" aria-label={`Go through them: ${waitingReason(document, group.on)}`} onClick={() => onGoThrough(group)}>Go through them</button>
      </li>
    })}</ul>
  </section>
}

// ——— 4 To move ———

function ToMove({ document, flow, onMove, sectionRef }: Props & { sectionRef: RefObject<HTMLElement | null> }) {
  const pot = document.budget.pots.find(row => row.id === flow.card.setAside?.potId)
  const pence = flow.toMovePence ?? 0
  const phrase = potPhrase(pot?.name ?? 'Amex')
  return <section ref={sectionRef} className="sort-line-section" aria-labelledby="sort-move">
    <h2 id="sort-move" className="sort-line-title">To move</h2>
    <div className="sort-line">
      <span>{pence > 0 ? `${pounds(pence)} is sorted and not in ${phrase} yet · whenever suits` : `${pounds(-pence)} can come back out of ${phrase} · whenever suits`}</span>
      <span className="sort-flow-gap"/>
      <button type="button" className="secondary-button" onClick={onMove}>Move it</button>
    </div>
  </section>
}
