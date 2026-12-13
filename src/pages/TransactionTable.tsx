import { Fragment, type ReactNode } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { CardTransaction } from '../domain/cardTracker'
import { ListRow } from '../components/ui'
import { dayDate } from './cardLabels'
import { cardLabel, signedPounds } from './spendingFormat'

/** A heading before the row that starts a month, when the rows span more than one (`monthHeads`). */
export type MonthHead = { month: string; name: string; earlier: boolean }
/** A header row for a group of rows: a label, a count/total summary and a slot for its actions ("Copy the list"). */
export type GroupHead = { label: string; summary?: string; actions?: ReactNode }
/** What sits before a row: keyed by the id of the row it comes before. */
export type TableHead = MonthHead | GroupHead
export type TableHeads = ReadonlyMap<string, TableHead>

const isGroup = (head: TableHead): head is GroupHead => 'label' in head

const whoOf = (document: BudgetDocument, row: CardTransaction) => document.household.adults.find(person => person.id === row.personId)?.name ?? cardLabel(document, row)

/** Date · person, the line under the vendor. A refund has no person to name. */
const transactionNote = (document: BudgetDocument, row: CardTransaction) =>
  [dayDate(row.date), row.kind === 'refund' ? '' : whoOf(document, row)].filter(Boolean).join(' · ')

type TableProps = {
  /** The table's accessible name ("To sort", "Placed for you"). */
  label: string
  document: BudgetDocument
  rows: CardTransaction[]
  heads?: TableHeads
  /** The row whose sort panel is open (it gets the open background). */
  openId?: string | null
  /** The vendor button: opens the sort panel for the row. */
  onOpen: (id: string, pick?: boolean) => void
  /** The line under the vendor. Defaults to date · person. */
  note?: (row: CardTransaction) => string
  /** The right-hand cell: each section's own (pot picker and Place, or the pot and Change). */
  renderAction: (row: CardTransaction, index: number) => ReactNode
  /** Focus entered (true) or left (false) the row with this id, for sections that react to the row in hand. */
  onRowFocus?: (id: string, focused: boolean) => void
  /** Name of the right-hand column for screen readers. */
  actionHeading?: string
}

/**
 * The shared desktop transaction table: transaction (vendor, then date · person) | amount | the section's own cell.
 * It owns the vendor button, the signed amount, the hover and open states, and the month and group header rows. Each
 * section supplies only what sits on the right.
 */
export function TransactionTable({ label, document, rows, heads, openId, onOpen, note = row => transactionNote(document, row), renderAction, onRowFocus, actionHeading = 'Pot' }: TableProps) {
  return <div className="sort-table-wrap">
    <table className="sort-table" aria-label={label}>
      <colgroup><col/><col className="sort-col-amount"/><col className="sort-col-pot"/></colgroup>
      <thead className="visually-hidden"><tr><th scope="col">Transaction</th><th scope="col">Amount</th><th scope="col">{actionHeading}</th></tr></thead>
      <tbody>{rows.map((row, index) => {
        const head = heads?.get(row.id)
        return <Fragment key={row.id}>
          {head && (isGroup(head)
            ? <tr className="sort-table-month sort-table-group"><th scope="colgroup" colSpan={3}><span className="sort-table-group-label">{head.label}</span>{head.summary && <span> · {head.summary}</span>}{head.actions && <span className="sort-table-group-actions">{head.actions}</span>}</th></tr>
            : <tr className="sort-table-month"><th scope="colgroup" colSpan={3}>{head.name}{head.earlier && <span> · earlier month</span>}</th></tr>)}
          <tr className={`sort-table-row${openId === row.id ? ' is-open' : ''}`} data-transaction={row.id}
            onFocus={onRowFocus && (() => onRowFocus(row.id, true))}
            onBlur={onRowFocus && (event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onRowFocus(row.id, false) })}>
            <td><button type="button" className="text-button sort-table-merchant" onClick={() => onOpen(row.id, row.kind === 'refund')}>{row.description}</button>
              <span className="sort-table-note">{note(row)}</span></td>
            <td className={`is-amount${row.amountPence < 0 ? ' is-credit' : ''}`}>{signedPounds(row.amountPence)}</td>
            <td>{renderAction(row, index)}</td>
          </tr>
        </Fragment>
      })}</tbody>
    </table>
  </div>
}

type ListProps = {
  label: string
  document: BudgetDocument
  rows: CardTransaction[]
  heads?: TableHeads
  /** The meta line under the vendor ("Tue 10 Nov · Ada · Suggested: Groceries"). */
  meta: (row: CardTransaction) => string
  /** The pot the row is in, when it is placed: it joins the row's accessible name. */
  pot?: (row: CardTransaction) => string | undefined
  /** The whole row is one tap target. */
  onOpen: (id: string) => void
}

/** The shared phone layout: one ListRow per transaction (vendor, meta, signed amount), month and group header rows between. */
export function TransactionList({ label, rows, heads, meta, pot, onOpen }: ListProps) {
  return <ul className="spending-sort-list" aria-label={label}>{rows.map(row => {
    const head = heads?.get(row.id)
    return <Fragment key={row.id}>
      {head && (isGroup(head)
        ? <li className="spending-month-head spending-group-head"><span>{head.label}</span>{head.summary && <span> · {head.summary}</span>}{head.actions && <span className="spending-group-actions">{head.actions}</span>}</li>
        : <li className="spending-month-head" aria-hidden="true">{head.name}{head.earlier && <span> · earlier month</span>}</li>)}
      <li><ListRow title={row.description} meta={meta(row)}
        label={[row.description, signedPounds(row.amountPence), dayDate(row.date), pot?.(row)].filter(Boolean).join(', ')}
        trailing={<span className={row.amountPence < 0 ? 'spending-credit' : undefined}>{signedPounds(row.amountPence)}</span>} onOpen={() => onOpen(row.id)}/></li>
    </Fragment>
  })}</ul>
}
