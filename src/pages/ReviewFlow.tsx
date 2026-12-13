import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { EmptyState } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { checkRuleSorts, sortTransaction, type WaitingGroup } from '../domain/cardSorting'
import { destinationKey, parseDestinationValue, type CardTransaction } from '../domain/cardTracker'
import { cancelOut, sortRefund } from '../domain/cardRefunds'
import { splitLabel } from '../domain/cardSplits'
import { cardLoop } from '../domain/cardLoop'
import type { Placed, SortFlow as Flow, SortSection } from '../domain/reviewFlow'
import { dayDate, destinationNamer, shortDate, sortDestinationGroups } from './cardLabels'
import { SortTable } from './SortTable'
import { TransactionList, TransactionTable } from './TransactionTable'
import { lastTimeSuggestion } from './sortDestinations'
import type { Tipped } from './sortPace'
import { cardLabel, monthHeads, plural, pounds, waitingListText } from './spendingFormat'
import './PotPage.css'
import './ReviewFlow.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  flow: Flow
  today: string
  compact: boolean
  /** Open a transaction's sort sheet (the panel on desktop); `pick` opens a refund's on "Which purchase is it from?". */
  onOpen: (id: string, pick?: boolean) => void
  /** The row whose sort sheet is open in the panel: its row says so instead of offering a picker. */
  openId?: string | null
  onSorted: (message: string, tipped?: Tipped) => void
  /** Make the moves: the Moves page. */
  onMove: () => void
  /** The page's status line. */
  onMessage: (text: string) => void
  /** Go through a waiting group's rows one at a time, in the sort sheet. */
  onGoThrough: (group: WaitingGroup) => void
  /** The section to bring into view (Home's task names it). */
  initialSection?: SortSection
  now?: () => Date
}

/** How many Placed for you rows show before "+ N more". */
const PLACED_SHOWN = 3

/** Who a row is: the cardholder's name, else the card. */
const whoOf = (document: BudgetDocument, row: CardTransaction) => document.household.adults.find(person => person.id === row.personId)?.name ?? cardLabel(document, row)

/**
 * Sort (docs/card-tracker-rules.md, "Sort"): To sort, Waiting, Placed for you, then the Moves step. Every row is in one
 * state, read from the data. Placed for you already counts as sorted; Looks right is an optional check that folds it.
 * Sort everything, then move once: the Moves step offers Make the moves only when To sort is empty. On desktop the
 * Moves step is the panel's resting state (`MovesStep`), so the page leaves it out.
 */
export function SortFlow(props: Props) {
  const { flow, initialSection, compact } = props
  const waitingRef = useRef<HTMLElement>(null)
  const moveRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const target = initialSection === 'questions' ? waitingRef.current : initialSection === 'move' ? moveRef.current : null
    target?.scrollIntoView?.({ block: 'start' })
  }, [initialSection])
  if (!props.document.card?.transactions.some(row => row.cardId === flow.card.id)) return <EmptyState title="Nothing uploaded yet">Upload the Excel export from {flow.card.name} to start.</EmptyState>
  return <div className="sort-flow">
    <ToSortSection {...props}/>
    {flow.questions.length > 0 && <WaitingSection {...props} sectionRef={waitingRef}/>}
    <PlacedSection {...props}/>
    {compact && <MovesStep document={props.document} flow={flow} today={props.today} onMove={props.onMove} sectionRef={moveRef}/>}
  </div>
}

// ——— To sort ———

function ToSortSection({ document, setDocument, flow, today, compact, onOpen, openId, onSorted }: Props) {
  const rows = flow.toSort
  const heads = monthHeads(rows, today)
  const name = destinationNamer(document)
  const title = rows.length ? `To sort · ${rows.length}` : 'To sort'
  return <section className="sort-section" aria-labelledby="sort-to-sort">
    <h2 id="sort-to-sort" className="sort-section-title">{title}</h2>
    {!rows.length ? <p className="sort-section-done">✓ Nothing left to sort</p>
      : compact ? <TransactionList label="To sort" document={document} rows={rows} heads={heads} onOpen={onOpen}
        meta={row => {
          const suggestion = row.kind === 'refund' ? undefined : lastTimeSuggestion(document, row)
          return [dayDate(row.date), row.kind === 'refund' ? 'which order?' : whoOf(document, row), suggestion ? `Suggested: ${name(suggestion)}` : ''].filter(Boolean).join(' · ')
        }}/>
      : <SortTable document={document} setDocument={setDocument} transactions={rows} heads={heads} today={today} onSorted={onSorted} onOpen={onOpen} openId={openId}/>}
  </section>
}

// ——— Waiting ———

function WaitingSection({ document, flow, onOpen, onGoThrough, onMessage, sectionRef }: Props & { sectionRef: RefObject<HTMLElement | null> }) {
  const count = flow.questions.reduce((sum, group) => sum + group.rows.length, 0)
  const copy = async (group: WaitingGroup, person: string) => {
    try { await navigator.clipboard.writeText(waitingListText(group.rows, flow.card.name)); onMessage(`Copied the list for ${person}. Paste it into WhatsApp or Messages.`) } catch { onMessage('Couldn’t copy the list.') }
  }
  return <section ref={sectionRef} className="sort-section" aria-labelledby="sort-waiting">
    <h2 id="sort-waiting" className="sort-section-title">Waiting · {count}</h2>
    <ul className="sort-wait-groups">{flow.questions.map(group => {
      if (group.on.kind === 'discuss') return <li key={group.key} className="sort-wait-group">
        <p className="sort-wait-head">Talk it through · {group.rows.length}</p>
        <ul className="sort-wait-rows">{group.rows.map(row => <li key={row.id}><button type="button" className="text-button sort-wait-row" onClick={() => onOpen(row.id)}>{row.description} · {pounds(row.amountPence)} ›</button></li>)}</ul>
        {group.rows.length > 1 && <button type="button" className="text-button" aria-label="Go through them: Talk it through" onClick={() => onGoThrough(group)}>Go through them</button>}
      </li>
      const personId = group.on.personId
      const person = document.household.adults.find(adult => adult.id === personId)?.name ?? 'them'
      return <li key={group.key} className="sort-wait-group">
        <p className="sort-wait-head">Ask {person} · {group.rows.length} · {pounds(group.totalPence)}</p>
        <p className="sort-wait-merchants">{group.rows.map(row => row.description).join(', ')}</p>
        <span className="sort-wait-actions">
          <button type="button" className="secondary-button" onClick={() => void copy(group, person)}>Copy the list</button>
          <button type="button" className="text-button" aria-label={`Go through them: Ask ${person}`} onClick={() => onGoThrough(group)}>Go through them</button>
        </span>
      </li>
    })}</ul>
  </section>
}

// ——— Placed for you ———

const whyText = (row: Placed) => row.why.kind === 'rule' ? 'rule' : row.why.kind === 'last-time' ? 'same as last time'
  : row.purchase ? `Matches ${pounds(row.purchase.amountPence)} on ${shortDate(row.purchase.date)}` : 'exact match'

function PlacedSection({ document, setDocument, flow, compact, onOpen, onMessage, now = () => new Date() }: Props) {
  const name = destinationNamer(document)
  const groups = sortDestinationGroups(document)
  const rows = flow.placed
  const [all, setAll] = useState(false)
  const [changing, setChanging] = useState<string | null>(null)
  // Looked at this visit: the section stays folded with its count, rather than vanishing.
  const [folded, setFolded] = useState(0)
  if (!rows.length && !folded) return null
  if (!rows.length) return <section className="sort-section" aria-labelledby="sort-placed">
    <h2 id="sort-placed" className="sort-section-title">Placed for you · {folded}</h2>
    <p className="sort-section-done">✓ Looks right</p>
  </section>
  const confirm = () => {
    const at = now()
    const checks = rows.filter(row => row.why.kind !== 'cancels').map(row => row.transaction.id)
    const cancels = rows.filter(row => row.why.kind === 'cancels' && row.purchase)
    setDocument(current => cancels.reduce((next, row) => cancelOut(next, row.transaction.id, row.purchase!.id, at), checkRuleSorts(current, checks, at)))
    onMessage(`${plural(rows.length, 'placement')} confirmed.`)
    setFolded(rows.length)
  }
  /** A new pot for one placement: it's now placed by a person, so it leaves Placed for you. */
  const change = (row: Placed, value: string) => {
    const destination = parseDestinationValue(value)
    if (!destination) return
    const at = now()
    const { transaction, purchase } = row
    if (transaction.refundOf && purchase) setDocument(current => sortRefund(current, transaction.id, purchase.id, { destination }, at))
    else setDocument(current => sortTransaction(current, transaction.id, [{ amountPence: transaction.amountPence, destination }], at))
    setChanging(null)
    onMessage(`${transaction.description} moved to ${name(destination)}.`)
  }
  const current = (row: Placed) => row.transaction.sort?.lines.length === 1 ? row.transaction.sort.lines[0]!.destination : undefined
  const pot = (row: Placed) => {
    const { transaction } = row
    if (row.why.kind === 'cancels') return <span className="sort-placed-note">Cancels out {row.purchase?.description} · no pot <button type="button" className="text-button" aria-label={`Change ${transaction.description}`} onClick={() => onOpen(transaction.id, true)}>Change</button></span>
    const destination = current(row)
    if (!destination) return <span className="sort-placed-note">{transaction.sort ? splitLabel(transaction.sort.lines) : 'To sort'} <button type="button" className="text-button" aria-label={`Change ${transaction.description}`} onClick={() => onOpen(transaction.id)}>Change</button></span>
    const label = transaction.amountPence < 0 ? `Back to ${name(destination)}` : name(destination)
    if (changing !== transaction.id) return <span className="sort-placed-pot"><span>{label}</span>{transaction.amountPence > 0 && <button type="button" className="text-button" aria-label={`Change ${transaction.description}`} onClick={() => setChanging(transaction.id)}>Change</button>}</span>
    const selected = destinationKey(destination)
    const known = groups.some(group => group.options.some(option => option.value === selected))
    return <span className="sort-placed-pot"><label className="visually-hidden" htmlFor={`placed-${transaction.id}`}>Pot for {transaction.description}</label>
      <select id={`placed-${transaction.id}`} className="sort-placed-select" value={selected} autoFocus onChange={event => change(row, event.target.value)}>
        {!known && <option value={selected}>{name(destination)}</option>}
        {groups.map(group => <optgroup key={group.key} label={group.label}>{group.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>)}
      </select></span>
  }
  const shown = all ? rows : rows.slice(0, PLACED_SHOWN)
  const byId = new Map(shown.map(row => [row.transaction.id, row]))
  const transactions = shown.map(row => row.transaction)
  /** The pot a row is in, as it reads in the row's name. */
  const potText = (row: Placed) => {
    const destination = current(row)
    return row.why.kind === 'cancels' ? `Cancels out ${row.purchase?.description} · no pot` : destination ? (row.transaction.amountPence < 0 ? `Back to ${name(destination)}` : name(destination)) : row.transaction.sort ? splitLabel(row.transaction.sort.lines) : 'To sort'
  }
  // A refund that cancels its purchase opens on "Which purchase is it from?"; any other row opens as it is.
  const open = (id: string) => onOpen(id, byId.get(id)?.why.kind === 'cancels')
  return <section className="sort-section" aria-labelledby="sort-placed">
    <h2 id="sort-placed" className="sort-section-title">Placed for you · {rows.length}</h2>
    {compact
      ? <TransactionList label="Placed for you" document={document} rows={transactions} onOpen={open} pot={row => potText(byId.get(row.id)!)}
        meta={row => {
          const placed = byId.get(row.id)!
          const destination = current(placed)
          const where = placed.why.kind === 'cancels' || !destination ? potText(placed) : `${row.amountPence < 0 ? 'Back to' : 'In'} ${name(destination)}`
          return [where, whyText(placed), dayDate(row.date), row.kind === 'refund' ? '' : whoOf(document, row)].filter(Boolean).join(' · ')
        }}/>
      : <TransactionTable label="Placed for you" document={document} rows={transactions} onOpen={open}
        renderAction={row => <span className="sort-placed-cell">{pot(byId.get(row.id)!)}<span className="sort-placed-why">{whyText(byId.get(row.id)!)}</span></span>}/>}
    <div className="sort-placed-actions">
      {rows.length > PLACED_SHOWN && !all && <button type="button" className="text-button" onClick={() => setAll(true)}>+ {rows.length - PLACED_SHOWN} more</button>}
      <button type="button" className="secondary-button" onClick={confirm}>Looks right · {rows.length}</button>
    </div>
  </section>
}

// ——— The Moves step ———

/**
 * The Moves step: what's to move so far. While rows are left to sort it has no button (sort everything, then move once);
 * once To sort is empty, Make the moves is the page's main button. Desktop shows it in the panel.
 */
export function MovesStep({ document, flow, today, onMove, sectionRef }: { document: BudgetDocument; flow: Flow; today: string; onMove: () => void; sectionRef?: RefObject<HTMLElement | null> }) {
  if (!flow.card.setAside) return null
  // What's still to move: rows ticked as you go on Moves have moved (the loop line's figure).
  const total = cardLoop(document, today)?.toMovePence ?? 0
  const left = flow.toSort.length
  const amount = total >= 0 ? `${pounds(total)} to move into the Amex pot` : `${pounds(-total)} to move back out of the Amex pot`
  return <section ref={sectionRef} className="sort-section sort-moves-step" aria-labelledby="sort-moves">
    <h2 id="sort-moves" className="sort-section-title">Moves</h2>
    {left > 0 ? <p>{amount} so far. Sort the last {left}, then move it once.</p>
      : total === 0 ? <p className="sort-section-done">✓ Nothing to move</p>
      : <><p>{amount}</p><button type="button" className="primary-button" onClick={onMove}>Make the moves</button></>}
  </section>
}
