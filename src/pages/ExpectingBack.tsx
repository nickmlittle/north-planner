import { useState, type Dispatch, type SetStateAction } from 'react'
import { Section, useToast } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, daysBetween, localDate, parseStatementKey } from '../domain/cardTracker'
import { comingBackAgain, expectingBack, isHeld, notComingBack, someGoingBack, type HeldPurchase } from '../domain/expectingBack'
import { frontOf } from '../domain/fronts'
import { dayDate, destinationNamer } from './cardLabels'
import { billName, pounds } from './spendingFormat'
import './ExpectingBack.css'

/** "Held in Going out", or where it went once its bill closed. */
function heldWhere(document: BudgetDocument, row: HeldPurchase): string {
  const name = destinationNamer(document)
  const pots = row.byDestination.filter(part => part.outPence > 0).map(part => name(part.destination))
  // D5: paid with it still out, a Front from before the float covered it and it stays held until the refund (or Not coming back).
  const front = frontOf(cardTracker(document), row.purchase.statementKey)
  if (row.open && front?.transactions.some(item => item.transactionId === row.purchase.id)) return `Held in ${pots.join(' and ')} · the buffer covered it at Pay`
  if (row.open) return `Held in ${pots.join(' and ')} until the refund (or Not coming back)`
  const close = parseStatementKey(row.purchase.statementKey)?.closeDate
  return `Paid with the ${close ? billName(close) : 'bill'}: a refund moves it back`
}

/**
 * Spending › Expecting back (D11): each purchase with items on their way back, what's still out, where it's held and how
 * long ago it was marked. Each item has **Not coming back**, which turns it into spending (P7), with Undo; an order marked
 * "some is going back" with no items has one for the whole of it.
 */
export function ExpectingBackList({ document, setDocument, today = localDate(), now = () => new Date(), statementKey, note }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; today?: string; now?: () => Date; /** One bill's returns only (the statement page, D5). */ statementKey?: string; note?: string }) {
  const { show, toast } = useToast()
  // Mounted from the first Not coming back on, so the page keeps one status line until then.
  const [toastShown, setToastShown] = useState(false)
  const rows = expectingBack(cardTracker(document), today).filter(row => !statementKey || row.purchase.statementKey === statementKey)
  const total = rows.reduce((sum, row) => sum + row.outPence, 0)
  const ago = (iso: string) => { const days = daysBetween(localDate(new Date(iso)), today); return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago` }
  const giveUp = (row: HeldPurchase, item?: { index: number; name: string; pence: number }) => {
    const at = now()
    setDocument(current => notComingBack(current, row.purchase.id, at, item?.index))
    setToastShown(true)
    show(`${row.purchase.description}${item ? ` · ${item.name}` : ''}: ${pounds(item?.pence ?? row.outPence)} now counts as spending.`, [{ label: 'Undo', onClick: () => setDocument(current => comingBackAgain(current, row.purchase.id, at.toISOString())) }])
  }
  return <>
    {rows.length > 0 && <Section title="Expecting back" count={pounds(total)}>
      <p className="expecting-hint">{note ?? 'When the refund comes in, open it and link it to its order.'}</p>
      <ul className="expecting-list" aria-label="Expecting back">{rows.map(row => <li key={row.purchase.id} className="expecting-row">
        <p className="expecting-main"><span className="expecting-title">{row.purchase.description}</span><span className="expecting-amount">{pounds(row.outPence)}</span></p>
        {(someGoingBack(row.purchase) || row.backPence > 0) && <p className="expecting-items">{someGoingBack(row.purchase) ? 'Some is going back · the net shows once the refund is linked' : `${pounds(row.backPence)} refunded`}</p>}
        <p className="expecting-meta">Bought {dayDate(row.purchase.date)} · marked Back {ago(row.markedAt)}</p>
        <p className="expecting-meta">{heldWhere(document, row)}</p>
        {someGoingBack(row.purchase)
          ? <button type="button" className="text-button expecting-action" aria-label={`${row.purchase.description}: not coming back`} onClick={() => giveUp(row)}>Not coming back</button>
          : <ul className="expecting-items-list" aria-label={`${row.purchase.description} items`}>{row.lines.filter(({ line }) => isHeld(line)).map(({ index, line }) => { const name = line.item ?? 'Item'; return <li key={index} className="expecting-item">
            <span className="expecting-item-name">{name}</span><span className="expecting-amount">{pounds(line.amountPence)}</span>
            <button type="button" className="text-button expecting-action" aria-label={`${name}: not coming back`} onClick={() => giveUp(row, { index, name, pence: line.amountPence })}>Not coming back</button>
          </li> })}</ul>}
      </li>)}</ul>
    </Section>}
    {toastShown && toast}
  </>
}
