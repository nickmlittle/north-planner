import type { Dispatch, SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, daysBetween, localDate, parseStatementKey } from '../domain/cardTracker'
import { comingBackAgain, notComingBack, someGoingBack, type HeldPurchase } from '../domain/expectingBack'
import { frontOf } from '../domain/fronts'
import { longDay } from '../formatting/date'
import type { RowEvent } from './placing'
import type { SortNames } from './sortDestinations'
import { TransactionRow } from './SortRows'
import { billName, pounds } from './spendingFormat'

/** "Held in Going out until the refund", or where it went once its bill closed. */
function heldWhere(document: BudgetDocument, names: SortNames, row: HeldPurchase): string {
  const pots = row.byDestination.filter(part => part.outPence > 0).map(part => names.name(part.destination))
  // Paid with it still out, a Front from before the float covered it and it stays held until the refund (or Not coming back).
  const front = frontOf(cardTracker(document), row.purchase.statementKey)
  if (row.open && front?.transactions.some(item => item.transactionId === row.purchase.id)) return `Held in ${pots.join(' and ')}, covered at Pay`
  if (row.open) return `Held in ${pots.join(' and ')} until the refund`
  const close = parseStatementKey(row.purchase.statementKey)?.closeDate
  return `Paid with the ${close ? billName(close) : 'bill'}, so a refund moves it back`
}

/**
 * Expecting back: each purchase with items on their way back, what's still out, where it's held and how long ago it was
 * marked. Each item has **Not coming back**, which turns it into spending; an order marked "sending some back" with no
 * items has one for the whole of it.
 */
export function ExpectingBackRows({ document, setDocument, rows, person, names, today = localDate(), now = () => new Date(), onHappened }: {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  rows: HeldPurchase[]
  person: string
  names: SortNames
  today?: string
  now?: () => Date
  /** What happened, with its Undo, for the page to say. */
  onHappened: (event: RowEvent) => void
}) {
  const ago = (iso: string) => { const days = daysBetween(localDate(new Date(iso)), today); return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago` }
  const giveUp = (row: HeldPurchase, item?: { index: number; name: string; pence: number }) => {
    const at = now()
    setDocument(current => notComingBack(current, row.purchase.id, at, item?.index))
    onHappened({ text: `${row.purchase.description}${item ? ` · ${item.name}` : ''}: ${pounds(item?.pence ?? row.outPence)} now counts as spending`, undo: current => comingBackAgain(current, row.purchase.id, at.toISOString()) })
  }
  return <>
    <p className="supporting">When the refund comes in, open it and link it to its order.</p>
    <ul className="txns card fold-rows" aria-label="Expecting back">{rows.map(row => {
      const some = someGoingBack(row.purchase)
      const meta = [`Marked ${ago(row.markedAt)}`, some ? 'Some is going back, and the net shows once the refund is linked' : row.backPence > 0 ? `${pounds(row.backPence)} refunded` : '', heldWhere(document, names, row)].filter(Boolean).join(' · ')
      return <TransactionRow key={row.purchase.id} document={document} transaction={row.purchase} amountPence={row.outPence} person={person} date={`Bought ${longDay(row.purchase.date)}`} why={meta}>
        {some
          ? <button type="button" className="button button--quiet" aria-label={`${row.purchase.description}: not coming back`} onClick={() => giveUp(row)}>Not coming back</button>
          : <ul className="returns supporting" aria-label={`${row.purchase.description} items`}>{row.items.map(({ index, line, outPence }) => {
            const name = line.item ?? 'Item'
            return <li key={index}><span>{name}</span><span>{pounds(outPence)}</span><button type="button" className="button button--quiet" aria-label={`${name}: not coming back`} onClick={() => giveUp(row, { index, name, pence: outPence })}>Not coming back</button></li>
          })}</ul>}
      </TransactionRow>
    })}</ul>
  </>
}
