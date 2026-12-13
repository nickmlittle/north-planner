import { isHeld } from '../domain/expectingBack'
import { useEffect, useRef, useState } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import { EmptyState, FilterSheet, ListRow, StatusChip, useMobilePresentation, type FilterGroup } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { payments, returnedInFull } from '../domain/cardRefunds'
import { allTransactions, sortDestination } from '../domain/cardSorting'
import { splitLabel } from '../domain/cardSplits'
import { statementKeys } from '../domain/cardStatements'
import { cardTracker, monthOf, parseStatementKey, type CardTransaction } from '../domain/cardTracker'
import { colourOf, potColours, tintOf } from '../domain/potPalette'
import type { MoveState } from '../domain/setAside'
import { formatMonth } from '../formatting/month'
import { dayDate, destinationGroups, destinationNamer } from './cardLabels'
import { cardLabel, plural, signedPounds, billName, transactionLink, transactionMeta } from './spendingFormat'
import { activeCount, filterTransactions, groupByDay, groupByMonth, NO_FILTERS, STATUS_LABELS, type TransactionFilters, type TransactionStatus } from './transactionFilters'
import { transactionFilterFromState } from '../state/navigation'
import './TransactionsTable.css'

type Props = {
  document: BudgetDocument
  /** Opens the sort sheet: re-sort, split or move back to To sort. */
  onOpen: (transactionId: string) => void
  onBringIn: () => void
  movedOf: (transaction: CardTransaction) => MoveState | undefined
  /** A transaction to bring into view and focus: one opened from Spending's page (F1). */
  focusId?: string | null
  /** A pot's transactions, from the row's pot cell (F1). */
  onOpenMonth?: (potId: string, month: string) => void
  /** Today: which bills have gone out. Tests pass a fixed one. */
  today?: string
  /** One month's ledger (Spending › <Month>): only its rows, bills and payments. */
  month?: string
  quickFilters?: boolean
  initialPotId?: string | null
  onClearPot?: () => void
}

const MOVED_WORDS: Record<MoveState, string> = { 'not-moved': 'to move', moved: 'moved', 'part-moved': 'part moved', changed: 'changed since moved' }

/** The merchant's initial on its pot's colour at 14% (K11). */
function Avatar({ name, colour }: { name: string; colour: string }) {
  return <span className="ledger-avatar" aria-hidden="true" style={{ background: tintOf(colour), boxShadow: `inset 0 0 0 1.5px ${colour}` }}>{name.replace(/[^A-Za-z0-9]/g, '').charAt(0).toUpperCase() || '·'}</span>
}

/**
 * Spending › Amex's ledger (sections plan §1.3): full width, by month and then by day, each row an avatar in its pot's
 * colour (K11), the merchant, pot · who (and rule), the amount, and *moved* / *to move*. All accounts adds the bills that
 * on the card's rows. Search and filters narrow it. It scrolls
 * (K4), and any card row re-sorts.
 */
export function TransactionsTable({ document, onOpen, onBringIn, movedOf, focusId = null, onOpenMonth, month, quickFilters = false, initialPotId = null, onClearPot }: Props) {
  const mobile = useMobilePresentation()
  const tracker = cardTracker(document)
  const name = destinationNamer(document)
  const [query, setQuery] = useState('')
  // Month's "See in Spending" arrives filtered to that pot or account (history state northTransactionFilter).
  const [filters, setFilters] = useState<TransactionFilters>(() => { const destinations = initialPotId ? [`pot:${initialPotId}`] : transactionFilterFromState(); return destinations.length ? { ...NO_FILTERS, destinations } : NO_FILTERS })
  const previousPot = useRef(initialPotId)
  useEffect(() => {
    if (previousPot.current === initialPotId) return
    previousPot.current = initialPotId
    setFilters(current => ({ ...current, destinations: initialPotId ? [`pot:${initialPotId}`] : [] }))
  }, [initialPotId])
  const [filtering, setFiltering] = useState(false)
  // Bring the linked transaction into view and focus its open button.
  useEffect(() => {
    if (!focusId) return
    const target = [...window.document.querySelectorAll<HTMLElement>('[data-transaction]')].find(element => element.dataset.transaction === focusId)
    const row = target?.querySelector<HTMLButtonElement>('button')
    row?.scrollIntoView?.({ block: 'center' })
    row?.focus({ preventScroll: true })
  }, [focusId])
  const inMonth = (row: CardTransaction) => !month || monthOf(row.date) === month
  const all = allTransactions(tracker).filter(inMonth)
  const paid = payments(tracker).filter(inMonth)
  const where = (transaction: CardTransaction) => { const destination = sortDestination(transaction.sort); return returnedInFull(tracker, transaction) ? 'Returned in full' : transaction.sort ? destination ? name(destination) : splitLabel(transaction.sort.lines) : 'To sort' }
  const nameOf = (transaction: CardTransaction) => transaction.sort ? transaction.sort.lines.map(line => name(line.destination)).join(' ') : 'To sort'
  const shown = filterTransactions(document, all, filters, query, nameOf, movedOf)
  const colours = potColours(document)
  const filtered = activeCount(filters) > 0 || !!query.trim()
  const groups = groupByMonth(shown).map(group => ({ ...group, entries: group.rows.map(row => ({ kind: 'card' as const, date: row.date, row })) }))
  const person = (transaction: CardTransaction) => document.household.adults.find(adult => adult.id === transaction.personId)?.name ?? cardLabel(document, transaction)
  const link = (transaction: CardTransaction) => transactionLink(document, transaction)
  /** Rule (or Refund, when a refund followed its purchase), Moved, Part moved or Changed since moved, Refund. */
  const tagsOf = (transaction: CardTransaction): Array<{ text: string; tone?: 'warning' }> => {
    const moved = movedOf(transaction)
    return [
      ...transaction.sort?.by === 'rule' ? [{ text: transaction.refundOf && !transaction.sort.ruleId ? 'Refund' : 'Rule' }] : [],
      ...moved === 'moved' ? [{ text: 'Moved' }] : moved === 'changed' ? [{ text: 'Changed since moved', tone: 'warning' as const }] : moved === 'part-moved' ? [{ text: 'Part moved' }] : [],
      ...transaction.kind === 'refund' && transaction.sort?.by !== 'rule' ? [{ text: 'Refund' }] : [],
    ]
  }
  /** Read as one phrase: "TESCO, £62.40, Tue 10 Nov · Ada ··41001, Groceries · Monzo Joint, rule". */
  const label = (transaction: CardTransaction) => [transaction.description, signedPounds(transaction.amountPence), transactionMeta(document, transaction), link(transaction), where(transaction), ...tagsOf(transaction).map(tag => tag.text.toLowerCase())].filter(Boolean).join(', ')
  const splitLines = (transaction: CardTransaction) => transaction.sort && transaction.sort.lines.length > 1 ? transaction.sort.lines : []
  const lineName = (line: NonNullable<CardTransaction['sort']>['lines'][number]) => `${name(line.destination)}${line.item ? ` · ${line.item}` : ''}${line.note ? ` · ${line.note}` : ''}${isHeld(line) && line.amountPence > 0 ? ' · expecting back' : ''}`
  /** The Pot or account cell: a pot links to its page on Month (F1); the row's own click still opens the sort sheet. */
  const pot = (transaction: CardTransaction) => {
    if (!transaction.sort) return <StatusChip tone="warning">To sort</StatusChip>
    const destination = sortDestination(transaction.sort)
    const potName = destination?.kind === 'pot' ? document.budget.pots.find(row => row.id === destination.potId)?.name : undefined
    if (destination?.kind !== 'pot' || !potName || !onOpenMonth) return where(transaction)
    return <button type="button" className="text-button transactions-pot-link" aria-label={`${potName} transactions`} onClick={event => { event.stopPropagation(); onOpenMonth(destination.potId, monthOf(transaction.date)) }}>{where(transaction)}</button>
  }
  const arrivedClass = (transaction: CardTransaction) => transaction.id === focusId ? ' is-arrived' : ''

  // Filters: pot or account (grouped like the sort sheet), person, statement, status.
  const filterGroups: FilterGroup[] = [
    { key: 'destinations', label: 'Pot or account', options: destinationGroups(document).flatMap(group => group.options.map(option => ({ value: option.value, label: option.label, group: group.label }))) },
    { key: 'people', label: 'Person', options: document.household.adults.map(adult => ({ value: adult.id, label: adult.name })) },
    { key: 'statements', label: 'Bill', options: statementKeys(tracker).map(key => ({ value: key, label: billName(parseStatementKey(key)?.closeDate ?? '') })) },
    { key: 'statuses', label: 'Status', options: (Object.keys(STATUS_LABELS) as TransactionStatus[]).map(status => ({ value: status, label: STATUS_LABELS[status] })) },
  ]
  const optionLabel = (key: string, value: string) => key === 'destinations' && value.startsWith('pot:')
    ? document.budget.pots.find(row => row.id === value.slice(4))?.name ?? value
    : filterGroups.find(group => group.key === key)?.options.find(option => option.value === value)?.label ?? value
  const chips = (Object.keys(NO_FILTERS) as Array<keyof TransactionFilters>).flatMap(key => (filters[key] as string[]).map(value => ({ key, value })))
  const clear = () => { setFilters(NO_FILTERS); setQuery(''); onClearPot?.() }
  const total = shown.reduce((sum, row) => sum + row.amountPence, 0)

  const toolbar = <div className="transactions-toolbar">
    <label className="transactions-search"><span className="visually-hidden">Search transactions</span><input type="search" value={query} placeholder="Search transactions" onChange={event => setQuery(event.target.value)}/></label>
    <button type="button" className={mobile ? 'icon-button transactions-filter' : 'secondary-button transactions-filter'} aria-label={mobile ? `Filter${activeCount(filters) ? `, ${activeCount(filters)} on` : ''}` : undefined} onClick={() => setFiltering(true)}>
      <SlidersHorizontal aria-hidden="true"/>{!mobile && <>Filter{activeCount(filters) > 0 && <span className="transactions-filter-count">{activeCount(filters)}</span>}</>}
    </button>
    <p className="transactions-count" aria-live="polite">{plural(shown.length, 'transaction')} · {signedPounds(total)}</p>
    {filtered && <button type="button" className="text-button" onClick={clear}>Clear</button>}
  </div>
  const chipRow = chips.length > 0 && <ul className="transactions-chips" aria-label="Active filters">{chips.map(chip => <li key={`${chip.key}:${chip.value}`}>
    <button type="button" className="transactions-chip" aria-label={`Remove filter: ${optionLabel(chip.key, chip.value)}`} onClick={() => { setFilters({ ...filters, [chip.key]: (filters[chip.key] as string[]).filter(value => value !== chip.value) }); if (chip.key === 'destinations' && chip.value === `pot:${initialPotId}`) onClearPot?.() }}>{optionLabel(chip.key, chip.value)}<X aria-hidden="true"/></button>
  </li>)}</ul>
  const sheet = filtering && <FilterSheet groups={filterGroups} selected={filters as unknown as Record<string, string[]>} onChange={(key, values) => setFilters({ ...filters, [key]: values })} onClear={clear} onClose={() => setFiltering(false)}/>

  const emptyTitle = !all.length && !paid.length
    ? month ? `Nothing on ${tracker.cards[0]?.name ?? 'the card'} in ${formatMonth(month)}` : 'Nothing uploaded yet'
    : query.trim() ? `No transactions match “${query.trim()}”${activeCount(filters) ? ' with these filters' : ''}` : 'No transactions match these filters'
  const empty = !shown.length && <EmptyState title={emptyTitle} action={<button type="button" className="secondary-button" onClick={!all.length && !paid.length ? onBringIn : clear}>{!all.length && !paid.length ? 'Upload' : 'Clear filters'}</button>}>{!all.length && !paid.length ? `Upload the Excel export from ${tracker.cards[0]?.name ?? 'the card'} to see every transaction here.` : undefined}</EmptyState>
  const paymentsBand = paid.length > 0 && <section aria-label={`Payments to ${tracker.cards[0]!.name}`}><details className="transactions-payments">
    <summary>Payments to {tracker.cards[0]!.name} · never sorted <span>{plural(paid.length, 'payment')}</span></summary>
    <ul>{paid.map(row => <li key={row.id}><span>{row.description}<small>{transactionMeta(document, row)}</small></span><span>{signedPounds(row.amountPence)}</span></li>)}</ul>
  </details></section>

  // Each card row: pot · who (and rule, refund), and the Amex pot's word for it.
  const colourFor = (transaction: CardTransaction) => colourOf(colours, sortDestination(transaction.sort) ?? transaction.sort?.lines[0]?.destination)
  // Who, unless the pot already names them ("Treats · Ada", "Spending · Nationwide Ben").
  const named = (transaction: CardTransaction) => where(transaction).split(/[\s·]+/).at(-1) === person(transaction)
  const extra = (transaction: CardTransaction) => `${person(transaction) && !named(transaction) ? ` · ${person(transaction)}` : ''}${transaction.sort?.by === 'rule' ? ' · rule' : ''}${transaction.kind === 'refund' ? ' · refund' : ''}`
  const moved = (transaction: CardTransaction) => { const state = movedOf(transaction); return state ? <span className={`ledger-moved is-${state}`}>{MOVED_WORDS[state]}</span> : null }
  const quickBar = quickFilters && <div className="transactions-quick-filters" role="group" aria-label="Quick filters">{(['to-sort', 'waiting', 'expecting-back'] as TransactionStatus[]).map(status => <button type="button" key={status} className={`secondary-button${filters.statuses.includes(status) ? ' is-selected' : ''}`} aria-pressed={filters.statuses.includes(status)} onClick={() => setFilters(current => ({ ...current, statuses: current.statuses.includes(status) ? current.statuses.filter(row => row !== status) : [...current.statuses.filter(row => !['to-sort', 'waiting', 'expecting-back'].includes(row)), status] }))}>{STATUS_LABELS[status]}</button>)}</div>

  if (mobile) return <div className="transactions ledger">
    {toolbar}{quickBar}{chipRow}{empty}
    {groups.map(group => <section key={group.month} className="transactions-month" aria-label={formatMonth(group.month)}>
      <h3 className="transactions-month-title">{formatMonth(group.month)}</h3>
      {groupByDay(group.entries).map(day => <div key={day.date} className="ledger-day-group">
        <h4 className="ledger-day">{dayDate(day.date)}</h4>
        <ul className="transactions-list" aria-label={dayDate(day.date)}>{day.entries.map(entry => <li key={entry.row.id} data-transaction={entry.row.id} className={arrivedClass(entry.row).trim() || undefined}><ListRow icon={<Avatar name={entry.row.description} colour={colourFor(entry.row)}/>} title={entry.row.description} label={label(entry.row)}
            meta={<>{where(entry.row)}{extra(entry.row)}{link(entry.row) && <span className="transactions-link">{link(entry.row)}</span>}</>} trailing={signedPounds(entry.row.amountPence)} trailingMeta={moved(entry.row) ?? undefined} onOpen={() => onOpen(entry.row.id)}/>
            {splitLines(entry.row).length > 0 && <ul className="transactions-split" aria-label={`${entry.row.description} split`}>{splitLines(entry.row).map((line, index) => <li key={index}><span>{lineName(line)}</span><span>{signedPounds(line.amountPence)}</span></li>)}</ul>}
          </li>)}</ul>
      </div>)}
    </section>)}
    {paymentsBand}{sheet}
  </div>

  return <div className="transactions ledger">
    {toolbar}{quickBar}{chipRow}{empty}
    {groups.length > 0 && <div className="transactions-table-wrap"><table className="transactions-table" aria-label="Transactions">
      <colgroup><col/><col className="tx-col-pot"/><col className="tx-col-amount"/><col className="tx-col-moved"/></colgroup>
      <thead><tr><th scope="col">Merchant</th><th scope="col">Pot · who</th><th scope="col" className="is-num">Amount</th><th scope="col"><span className="visually-hidden">Amex pot</span></th></tr></thead>
      {groups.map(group => <tbody key={group.month}>
        <tr className="transactions-band"><th scope="rowgroup" colSpan={4}>{formatMonth(group.month)} <span>· {plural(group.rows.length, 'transaction')} · {signedPounds(group.totalPence)}</span></th></tr>
        {groupByDay(group.entries).flatMap(day => [<tr key={day.date} className="ledger-day-row"><td colSpan={4}>{dayDate(day.date)}</td></tr>, ...day.entries.flatMap(entry => {
          const row = entry.row
          const lines = splitLines(row)
          return [<tr key={row.id} data-transaction={row.id} className={`transactions-row${arrivedClass(row)}`}
            onClick={() => onOpen(row.id)}>
            <td><span className="ledger-merchant"><Avatar name={row.description} colour={colourFor(row)}/><span><button type="button" className="transactions-merchant" aria-label={label(row)} onClick={event => { event.stopPropagation(); onOpen(row.id) }}>{row.description}</button>{link(row) && <span className="transactions-link">{link(row)}</span>}</span></span></td>
            <td>{pot(row)}{row.sort && extra(row)}</td>
            <td className={`is-num${row.amountPence < 0 ? ' is-credit' : ''}`}>{signedPounds(row.amountPence)}</td>
            <td>{moved(row)}</td>
          </tr>, ...lines.map((line, lineIndex) => <tr key={`${row.id}:${lineIndex}`} className="transactions-line" aria-hidden="true">
            <td>{lineName(line)}</td><td/><td className="is-num">{signedPounds(line.amountPence)}</td><td/>
          </tr>)]
        })])}
      </tbody>)}
    </table></div>}
    {paymentsBand}{sheet}
  </div>
}
