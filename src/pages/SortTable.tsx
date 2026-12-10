import { Fragment, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Check, Clock, Split } from 'lucide-react'
import { StatusChip } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { refundPlan, refundPurchase, sortRefund } from '../domain/cardRefunds'
import { ordersWithReturns } from '../domain/expectingBack'
import { addRule, markWaiting, suggestions, sortTransaction } from '../domain/cardSorting'
import { cardTracker, defaultRuleText, destinationKey, localDate, monthOf, parseDestinationValue, type CardTransaction, type WaitingOn } from '../domain/cardTracker'
import { dayDate, sortDestinationGroups, destinationNamer, shortDate } from './cardLabels'
import { cardLabel, signedPounds, waitingReason } from './spendingFormat'
import { WaitMenu } from './WaitMenu'
import { pickerPace, placeImpact, type Tipped } from './sortPace'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  transactions: CardTransaction[]
  /** After placing one: what to announce, and the toast's content when it tipped a pot into ahead or over. */
  onSorted: (message: string, tipped?: Tipped) => void
  onSplit: (id: string) => void
  /** After marking one waiting (W7): what to announce, and the row, for Undo. */
  onMarked: (message: string, id: string) => void
  /** The full sort sheet, for anything the table can't do (a refund of a split). */
  onOpen: (id: string) => void
  /** The footer's right side: "Sorted by rules · 15 · Check". */
  /** A heading before the row that starts a month, when the rows span more than one (`monthHeads`). */
  heads?: ReadonlyMap<string, { month: string; name: string; earlier: boolean }>
  now?: () => Date
  /** For Left and pace in each option and the impact line (Spending ↔ Month link F5). */
  today?: string
}

/** Desktop sorting with a pot picker and actions on each row. */
export function SortTable({ document, setDocument, transactions, onSorted, onSplit, onMarked, onOpen, heads, now = () => new Date(), today = localDate() }: Props) {
  const name = destinationNamer(document)
  const groups = sortDestinationGroups(document)
  const tracker = cardTracker(document)
  const [choices, setChoices] = useState<Record<string, string>>({})
  const [always, setAlways] = useState<Record<string, boolean>>({})
  const [focused, setFocused] = useState<string | null>(null)
  // Left and pace per month: most rows share one, so each month's figures are worked out once.
  const paceByMonth = new Map<string, ReturnType<typeof pickerPace>>()
  const paceFor = (month: string) => { if (!paceByMonth.has(month)) paceByMonth.set(month, pickerPace(document, month, today)); return paceByMonth.get(month)! }
  const selects = useRef<Record<string, HTMLSelectElement | null>>({})
  // The Wait menu's row, and the clock icons it opens beside.
  const [waitingFor, setWaitingFor] = useState<string | null>(null)
  const clocks = useRef<Record<string, HTMLButtonElement | null>>({})

  const suggested = (transaction: CardTransaction) => {
    const purchase = transaction.kind === 'refund' ? refundPurchase(tracker, transaction) : undefined
    const plan = purchase ? refundPlan(purchase, transaction) : undefined
    return plan?.kind === 'single' ? plan.destination : suggestions(document, transaction)[0]?.destination
  }
  const choice = (transaction: CardTransaction) => choices[transaction.id] ?? (suggested(transaction) ? destinationKey(suggested(transaction)!) : '')

  /** The order a refund is most likely the return for: the first with returns out (same shop first). */
  const returnOrder = (transaction: CardTransaction) => transaction.kind === 'refund' ? ordersWithReturns(tracker, transaction, today)[0] : undefined
  const place = (transaction: CardTransaction, index: number) => {
    const destination = parseDestinationValue(choice(transaction))
    if (!destination) { selects.current[transaction.id]?.focus(); return }
    const at = now()
    const purchase = transaction.kind === 'refund' ? refundPurchase(tracker, transaction) : undefined
    // A split purchase asks which part came back, and a return is linked to its order (health 9b): both in the sheet.
    if (purchase && refundPlan(purchase, transaction).kind === 'split' || returnOrder(transaction)) { onOpen(transaction.id); return }
    const { tipped } = purchase ? {} : placeImpact(document, transaction, destination, today)
    let message = `Sorted ${transaction.description} to ${name(destination)}.`
    if (purchase) setDocument(current => sortRefund(current, transaction.id, purchase.id, { destination }, at))
    else if (always[transaction.id]) {
      const draft = { contains: defaultRuleText(transaction.merchant), destination }
      const { alsoSorted } = addRule(sortTransaction(document, transaction.id, [{ amountPence: transaction.amountPence, destination }], at), draft, at)
      setDocument(current => addRule(sortTransaction(current, transaction.id, [{ amountPence: transaction.amountPence, destination }], at), draft, at).document)
      message += ` New rule for “${draft.contains}”${alsoSorted ? `, which sorted ${alsoSorted} more` : ''}.`
    } else setDocument(current => sortTransaction(current, transaction.id, [{ amountPence: transaction.amountPence, destination }], at))
    onSorted(message, tipped)
    // The placed row leaves the list: focus moves to the one after it (or before it, at the end).
    const nextId = transactions[index + 1]?.id ?? transactions[index - 1]?.id
    requestAnimationFrame(() => { if (nextId) selects.current[nextId]?.focus() })
  }

  /** Mark a row waiting: it leaves the table, so focus moves on as it does after placing one. */
  const markRow = (transaction: CardTransaction, index: number, on: WaitingOn, note: string) => {
    const at = now()
    setDocument(current => markWaiting(current, transaction.id, on, note, at))
    setWaitingFor(null)
    onMarked(`${transaction.description} is waiting: ${waitingReason(document, on)}.`, transaction.id)
    const nextId = transactions[index + 1]?.id ?? transactions[index - 1]?.id
    requestAnimationFrame(() => { if (nextId) selects.current[nextId]?.focus() })
  }
  const cancelWait = (transaction: CardTransaction, refocus: boolean) => { setWaitingFor(null); if (refocus) clocks.current[transaction.id]?.focus() }

  return <div className="sort-table-wrap">
    <table className="sort-table" aria-label="To sort">
      <colgroup><col className="sort-col-date"/><col/><col className="sort-col-card"/><col className="sort-col-amount"/><col className="sort-col-pot"/><col className="sort-col-always"/><col className="sort-col-split"/></colgroup>
      <thead><tr><th scope="col">Date</th><th scope="col">Merchant</th><th scope="col">Card</th><th scope="col" className="is-amount">Amount</th><th scope="col">Pot or account</th><th scope="col">Always</th><th scope="col"><span className="visually-hidden">Split or wait</span></th></tr></thead>
      <tbody>{transactions.map((transaction, index) => {
        const purchase = transaction.kind === 'refund' ? refundPurchase(tracker, transaction) : undefined
        const order = returnOrder(transaction)
        const top = suggested(transaction)
        const chosen = parseDestinationValue(choice(transaction))
        const pace = paceFor(monthOf(transaction.date))
        // Only the focused row works out its impact: it's the one about to be placed.
        const impact = focused === transaction.id && chosen ? placeImpact(document, transaction, chosen, today) : undefined
        const impactId = `sort-impact-${transaction.id}`
        const head = heads?.get(transaction.id)
        return <Fragment key={transaction.id}>{head && <tr className="sort-table-month"><th scope="colgroup" colSpan={7}>{head.name}{head.earlier && <span> · earlier month</span>}</th></tr>}<tr className="sort-table-row" data-transaction={transaction.id}
          aria-label={`${transaction.description}, ${signedPounds(transaction.amountPence)}, ${dayDate(transaction.date)}`}
          onFocus={() => setFocused(transaction.id)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(current => current === transaction.id ? null : current) }}>
          <td>{dayDate(transaction.date)}</td>
          <td><span className="sort-table-merchant">{transaction.description}</span>{order ? <span className="sort-table-note">Link to an order? {order.purchase.description} {signedPounds(order.purchase.amountPence)}, {shortDate(order.purchase.date)} · <button type="button" className="text-button" onClick={() => onOpen(transaction.id)}>Link it</button></span>
            : purchase && <span className="sort-table-note">Matches {purchase.description} {signedPounds(purchase.amountPence)}, {shortDate(purchase.date)}</span>}</td>
          <td>{cardLabel(document, transaction)}</td>
          <td className={`is-amount${transaction.amountPence < 0 ? ' is-credit' : ''}`}>{signedPounds(transaction.amountPence)}</td>
          <td><span className="sort-table-pot"><label className="visually-hidden" htmlFor={`sort-${transaction.id}`}>Pot for {transaction.description}</label>
            <select id={`sort-${transaction.id}`} aria-describedby={impact?.text ? impactId : undefined} ref={element => { selects.current[transaction.id] = element }} value={choice(transaction)} onChange={event => setChoices({ ...choices, [transaction.id]: event.target.value })}>
              <option value="">Choose…</option>
              {groups.map(group => <optgroup key={group.key} label={group.label}>{group.options.map(option => { const suffix = pace(option.destination).text; return <option key={option.value} value={option.value}>{suffix ? `${option.label} · ${suffix}` : option.label}</option> })}</optgroup>)}
            </select>
            {top && !order && choice(transaction) === destinationKey(top) && <StatusChip>{purchase ? 'Same as purchase' : 'Suggested'}</StatusChip>}
            <button type="button" className="icon-button sort-table-place" aria-label={chosen ? `Place ${transaction.description} in ${name(chosen)}` : `Place ${transaction.description}`} title="Place" onClick={() => place(transaction, index)}><Check aria-hidden="true"/></button>
          </span>{impact?.text && <p id={impactId} className={`sort-impact sort-table-impact${impact.tone ? ` is-${impact.tone}` : ''}`}>{impact.text}</p>}</td>
          <td>{transaction.kind !== 'refund' && <label className="sort-table-always"><input type="checkbox" checked={!!always[transaction.id]} onChange={event => setAlways({ ...always, [transaction.id]: event.target.checked })}/><span className="visually-hidden">Always put {transaction.merchant} in this pot</span></label>}</td>
          <td><span className="sort-table-icons">
            <button type="button" className="icon-button" aria-label={`Split ${transaction.description}`} title="Split" onClick={() => onSplit(transaction.id)}><Split aria-hidden="true"/></button>
            <button type="button" ref={element => { clocks.current[transaction.id] = element }} className={`icon-button sort-table-wait${waitingFor === transaction.id ? ' is-open' : ''}`} aria-label={`Not ready to sort ${transaction.description}`} title="Not ready to sort"
              aria-haspopup="dialog" aria-expanded={waitingFor === transaction.id} onClick={() => setWaitingFor(current => current === transaction.id ? null : transaction.id)}><Clock aria-hidden="true"/></button>
          </span>
            {waitingFor === transaction.id && <WaitMenu document={document} transaction={transaction} anchor={() => clocks.current[transaction.id] ?? null} onMark={(on, note) => markRow(transaction, index, on, note)} onCancel={refocus => cancelWait(transaction, refocus)}/>}
          </td>
        </tr></Fragment>
      })}</tbody>
    </table>
  </div>
}
