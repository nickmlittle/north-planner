import { useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { sortTransaction } from '../domain/cardSorting'
import { destinationKey, localDate, monthOf, parseDestinationValue, type CardTransaction } from '../domain/cardTracker'
import { sortDestinationGroups, destinationNamer } from './cardLabels'
import { lastTimeSuggestion } from './sortDestinations'
import { TransactionTable, type TableHeads } from './TransactionTable'
import { pickerPace, placeImpact, type Tipped } from './sortPace'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  transactions: CardTransaction[]
  /** After placing one: what to announce, and the toast's content when it tipped a pot into ahead or over. */
  onSorted: (message: string, tipped?: Tipped) => void
  /** The sort panel, for everything else (split, ask, rule); `pick` opens a refund's "Which purchase is it from?". */
  onOpen: (id: string, pick?: boolean) => void
  /** The row whose sort panel is open: it shows "Open in the panel →". */
  openId?: string | null
  /** A heading before the row that starts a month, when the rows span more than one (`monthHeads`). */
  heads?: TableHeads
  now?: () => Date
  today?: string
}

/**
 * Desktop To sort: each row has a pot picker and Place. Last time's pot fills the picker, with "suggested" beside it; with none
 * it reads "Pot" and Place waits for a choice. A refund asks which order instead. The merchant opens the sort panel for
 * everything else. Placing a row moves focus on to the next. No keyboard shortcuts.
 */
export function SortTable({ document, setDocument, transactions, onSorted, onOpen, openId, heads, now = () => new Date(), today = localDate() }: Props) {
  const name = destinationNamer(document)
  const groups = sortDestinationGroups(document)
  const [choices, setChoices] = useState<Record<string, string>>({})
  const selects = useRef<Record<string, HTMLSelectElement | null>>({})
  // The row about to be placed: only it works out what placing would change (Left and pace, link F5).
  const [focused, setFocused] = useState<string | null>(null)
  // Left and pace per month, worked out once for the rows that share it.
  const paceByMonth = useMemo(() => new Map([...new Set(transactions.map(transaction => monthOf(transaction.date)))].map(month => [month, pickerPace(document, month, today)] as const)), [document, transactions, today])
  const choice = (transaction: CardTransaction) => {
    if (choices[transaction.id] !== undefined) return choices[transaction.id]!
    const suggested = lastTimeSuggestion(document, transaction)
    return suggested ? destinationKey(suggested) : ''
  }
  const place = (transaction: CardTransaction, index: number) => {
    const destination = parseDestinationValue(choice(transaction))
    if (!destination) return
    const at = now()
    const { tipped } = placeImpact(document, transaction, destination, today)
    setDocument(current => sortTransaction(current, transaction.id, [{ amountPence: transaction.amountPence, destination }], at))
    onSorted(`Sorted ${transaction.description} to ${name(destination)}.`, tipped)
    // The placed row leaves the list: focus moves on to the next one (or the one before it, at the end).
    const nextId = transactions[index + 1]?.id ?? transactions[index - 1]?.id
    requestAnimationFrame(() => { if (nextId) selects.current[nextId]?.focus() })
  }

  return <TransactionTable label="To sort" document={document} rows={transactions} heads={heads} openId={openId} onOpen={onOpen} onRowFocus={(id, focused) => setFocused(current => focused ? id : current === id ? null : current)}
    renderAction={(transaction, index) => {
      const suggested = transaction.kind === 'refund' ? undefined : lastTimeSuggestion(document, transaction)
      const value = choice(transaction)
      const chosen = parseDestinationValue(value)
      const open = openId === transaction.id
      const pace = paceByMonth.get(monthOf(transaction.date))!
      const impact = focused === transaction.id && chosen ? placeImpact(document, transaction, chosen, today) : undefined
      const impactId = `sort-impact-${transaction.id}`
      const isSuggested = !!suggested && value === destinationKey(suggested)
      return <>{open ? <span className="sort-table-open">Open in the panel →</span>
        : transaction.kind === 'refund' ? <button type="button" className="text-button" onClick={() => onOpen(transaction.id, true)}>Which order? ›</button>
        : <span className="sort-table-pot"><label className="visually-hidden" htmlFor={`sort-${transaction.id}`}>Pot for {transaction.description}{isSuggested ? ', suggested' : ''}</label>
          <select id={`sort-${transaction.id}`} aria-describedby={impact?.text ? impactId : undefined} ref={element => { selects.current[transaction.id] = element }} value={value} onChange={event => setChoices({ ...choices, [transaction.id]: event.target.value })}>
            {!value && <option value="">Pot</option>}
            {groups.map(group => <optgroup key={group.key} label={group.label}>{group.options.map(option => <option key={option.value} value={option.value}>{option.value === value ? option.label : [option.label, suggested && option.value === destinationKey(suggested) ? 'suggested' : '', pace(option.destination).text].filter(Boolean).join(' · ')}</option>)}</optgroup>)}
          </select>
          {isSuggested && <span className="sort-table-suggested" aria-hidden="true">suggested</span>}
          <button type="button" className="secondary-button sort-table-place" disabled={!chosen} aria-label={chosen ? `Place ${transaction.description} in ${name(chosen)}` : `Place ${transaction.description}`} onClick={() => place(transaction, index)}>Place</button>
        </span>}{impact?.text && <p id={impactId} className={`sort-impact sort-table-impact${impact.tone ? ` is-${impact.tone}` : ''}`}>{impact.text}</p>}</>
    }}/>
}
