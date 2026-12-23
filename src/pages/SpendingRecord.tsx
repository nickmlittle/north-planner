import { useState, type ReactNode } from 'react'
import { SlidersHorizontal, Search, X } from 'lucide-react'
import { contentIcon, FilterSheet, PageFind, usePhoneLayout, type FilterGroup } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { returnedInFull } from '../domain/cardRefunds'
import { totalsByDestination } from '../domain/cardSplits'
import { statementKeys } from '../domain/cardStatements'
import { cardTracker, parseStatementKey, type CardTransaction } from '../domain/cardTracker'
import { isHeld } from '../domain/expectingBack'
import { placedWhy } from '../domain/reviewFlow'
import { longDay } from '../formatting/date'
import { destinationGroups } from './cardLabels'
import { lastTimeSuggestion, type SortNames } from './sortDestinations'
import { cardOf } from './sortText'
import { TransactionRow } from './SortRows'
import { billName, signedPounds, transactionLink, waitingReason } from './spendingFormat'
import { activeCount, NO_FILTERS, STATUS_LABELS, type LedgerState, type TransactionFilters, type TransactionStatus } from './transactionFilters'

const MOVED: Record<LedgerState, string> = { covered: 'Covered another way', 'not-moved': 'Not moved yet', moved: 'Moved', 'part-moved': 'Part moved', changed: 'Changed since it was moved' }

/** Transactions with the pot each is in. A row opens in place: `form` is what's under the open one. */
export function RecordRows({ document, rows, person, names, today, movedOf, open, marked, labelledBy, onOpen }: {
  document: BudgetDocument
  rows: readonly CardTransaction[]
  person: string
  names: SortNames
  today: string
  movedOf: (row: CardTransaction) => LedgerState | undefined
  open?: { id: string; form: ReactNode }
  /** The row a link brought you to. */
  marked?: string | null
  labelledBy: string
  onOpen: (row: CardTransaction) => void
}) {
  const tracker = cardTracker(document)
  const potOf = (row: CardTransaction): NonNullable<Parameters<typeof TransactionRow>[0]['pot']> => {
    if (returnedInFull(tracker, row)) return { text: 'Returned in full' }
    if (!row.sort) return { text: row.waiting ? 'Waiting' : 'To sort', todo: true }
    const { lines } = row.sort
    if (lines.length === 1) return { text: names.name(lines[0]!.destination) }
    const places = totalsByDestination(lines)
    return {
      text: places.length === 1 ? names.name(places[0]!.destination) : `Split across ${places.length}`,
      lines: lines.map(line => ({ name: [names.name(line.destination), line.item, line.note, isHeld(line) && line.amountPence > 0 ? 'expecting back' : ''].filter(Boolean).join(' · '), pence: line.amountPence })),
    }
  }
  /** Open, a row also says why it's there and whether it has moved into the Amex pot. */
  const detail = (row: CardTransaction) => {
    const why = row.sort ? row.sort.by === 'rule' ? placedWhy(tracker, row).kind : undefined : lastTimeSuggestion(document, row) && 'last-time'
    const moved = row.sort && movedOf(row)
    return [why === 'rule' ? 'Your rule' : why === 'last-time' ? 'Same as last time' : '', moved ? MOVED[moved] : '', transactionLink(document, row)]
  }
  return <ul className="txns card record" aria-labelledby={labelledBy}>{rows.map(row => {
    const pot = potOf(row), isOpen = open?.id === row.id
    const date = row.date.slice(0, 4) === today.slice(0, 4) ? longDay(row.date) : `${longDay(row.date)} ${row.date.slice(0, 4)}`
    const refund = row.kind === 'refund' ? 'Refund' : ''
    return <TransactionRow key={row.id} document={document} transaction={row} person={person} date={date} pot={pot} marked={marked === row.id} onOpen={() => onOpen(row)}
      why={[refund, ...isOpen ? detail(row) : []].filter(Boolean).join(' · ')}
      label={[row.description, signedPounds(row.amountPence), date, cardOf(document, row, person), refund, row.waiting ? `Waiting, ${waitingReason(document, row.waiting.on)}` : pot.text].filter(Boolean).join(', ')}>
      {isOpen ? open.form : undefined}
    </TransactionRow>
  })}</ul>
}

/** Find a transaction: search, everything else behind Filter, and a chip for each thing that's on. */
export function RecordFind({ document, names, query, onQuery, filters, onFilters }: {
  document: BudgetDocument
  names: SortNames
  query: string
  onQuery: (query: string) => void
  filters: TransactionFilters
  onFilters: (filters: TransactionFilters) => void
}) {
  const phone = usePhoneLayout()
  const [filtering, setFiltering] = useState(false)
  const groups: FilterGroup[] = [
    { key: 'destinations', label: 'Pot or account', options: destinationGroups(document).flatMap(group => group.options.map(option => ({ value: option.value, label: option.label, group: group.label }))) },
    { key: 'people', label: 'Person', options: document.household.adults.map(adult => ({ value: adult.id, label: adult.name })) },
    { key: 'statements', label: 'Bill', options: statementKeys(cardTracker(document)).map(key => ({ value: key, label: billName(parseStatementKey(key)?.closeDate ?? '') })) },
    { key: 'statuses', label: 'Status', options: (Object.keys(STATUS_LABELS) as TransactionStatus[]).map(status => ({ value: status, label: STATUS_LABELS[status] })) },
  ]
  const destinations = new Map(destinationGroups(document).flatMap(group => group.options.map(option => [option.value, names.name(option.destination)])))
  const on = (Object.keys(NO_FILTERS) as Array<keyof TransactionFilters>).flatMap(key => (filters[key] as string[]).map(value => ({
    key, value, label: (key === 'destinations' ? destinations.get(value) : groups.find(group => group.key === key)?.options.find(option => option.value === value)?.label) ?? value,
  })))
  const count = activeCount(filters)
  const chips = on.length > 0 && <div className="find__on" role="group" aria-label="Showing only">{on.map(chip => <button key={`${chip.key}:${chip.value}`} type="button" className="button button--outline button--small" data-filter-on aria-label={`Remove filter: ${chip.label}`}
    onClick={() => onFilters({ ...filters, [chip.key]: (filters[chip.key] as string[]).filter(value => value !== chip.value) })}>{chip.label}<X {...contentIcon}/></button>)}</div>
  return <PageFind query={[query.trim(), ...on.map(chip => `${chip.key}:${chip.value}`)].filter(Boolean).join('\n')} chips={chips}>
    <label className="find__field"><Search {...contentIcon}/><span className="visually-hidden">Search transactions</span><input type="search" placeholder="Search" value={query} onChange={event => onQuery(event.target.value)}/></label>
    <button type="button" className="button button--outline" aria-label={count ? `Filter, ${count} on` : undefined} onClick={() => setFiltering(true)}><SlidersHorizontal {...contentIcon}/>Filter{phone && count > 0 && ` · ${count}`}</button>
    {filtering && <FilterSheet groups={groups} selected={filters as unknown as Record<string, string[]>} onChange={(key, values) => onFilters({ ...filters, [key]: values })} onClear={() => onFilters(NO_FILTERS)} onClose={() => setFiltering(false)}/>}
  </PageFind>
}
