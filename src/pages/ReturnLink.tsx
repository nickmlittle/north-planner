import { useState, type Dispatch, type SetStateAction } from 'react'
import { Check } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, localDate, type CardTransaction } from '../domain/cardTracker'
import { linkedOrder, linkRefund, ordersWithReturns, someGoingBack, type HeldPurchase } from '../domain/expectingBack'
import { dayDate, destinationNamer, shortDate } from './cardLabels'
import { FieldError } from '../components/ui/FieldError'
import { pounds } from './spendingFormat'
import { useFormEdit } from '../state/sharedEditing'
import { useSurprises } from '../state/surprises'
import type { EditBase } from '../state/useSharedHouseholdBudget'

/** "asos.com · 3 Nov". */
const orderName = (purchase: CardTransaction) => `${purchase.description} · ${shortDate(purchase.date)}`

/**
 * Is this a return? (health 9b): a refund's sort sheet lists the orders with returns still out, the same shop first.
 * Choosing one shows what was expected against what came back, then **That's everything back** (the order is settled,
 * any difference is spending) or **More to come** (the rest stays expecting back). A linked refund says which order
 * it's for, with Change. An order the other adult is keeping a surprise is never offered. Linking submits the order as it was shown when chosen: choose it again to see what's changed.
 */
export function ReturnLink({ document, setDocument, refund, today = localDate(), now = () => new Date(), onLinked }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; refund: CardTransaction; today?: string; now?: () => Date; onLinked: (message: string) => void }) {
  const tracker = cardTracker(document)
  const name = destinationNamer(document)
  const hidden = useSurprises()?.hidden
  const orders = refund.kind === 'refund' ? ordersWithReturns(tracker, refund, today, hidden) : []
  const linked = linkedOrder(tracker, refund)
  const [changing, setChanging] = useState(false)
  const [choice, setChoice] = useState<{ order: HeldPurchase; base: EditBase | null; kept?: string } | null>(null)
  const chosen = choice?.order
  const edit = useFormEdit(setDocument)
  if (refund.kind !== 'refund' || !orders.length && !linked) return null
  const back = -refund.amountPence

  const link = (everything: boolean) => {
    if (!choice) return
    const { order, base } = choice, at = edit.time(base, now)
    const gap = order.outPence - back
    const kept = edit.apply(base, latest => linkRefund(latest, refund.id, order.purchase.id, everything, at))
    if (kept) { setChoice({ order, base, kept }); return }
    const some = someGoingBack(order.purchase)
    onLinked(`Linked to ${orderName(order.purchase)}.${gap > 0 ? everything ? some ? ` ${pounds(gap)} net in ${pots(order)}.` : ` That’s everything back: ${pounds(gap)} counts as spending.` : ` ${pounds(gap)} still expecting back.` : ''}`)
  }
  const pots = (order: HeldPurchase) => order.byDestination.filter(part => part.outPence > 0).map(part => name(part.destination)).join(' and ')

  // Some was going back: once linked, the purchase less every refund linked to it is the net.
  const net = linked && someGoingBack(linked) ? linked.amountPence + tracker.transactions.filter(row => row.kind === 'refund' && row.refundOf?.transactionId === linked.id).reduce((sum, row) => sum + row.amountPence, 0) : undefined
  if (linked && !changing) return <section className="sort-return" aria-label="Return for an order">
    <p><strong>The return for {orderName(linked)}</strong>{net !== undefined ? ` · ${pounds(net)} net` : ''}{refund.sort?.lines.some(line => line.item) ? `: ${refund.sort.lines.filter(line => line.expectingBack).map(line => line.item).filter(Boolean).join(', ')}` : ''}.</p>
    {orders.length > 0 && <button type="button" className="button button--quiet" onClick={() => setChanging(true)}>Change</button>}
  </section>

  return <section className="sort-return" aria-labelledby="sort-return-heading">
    <h3 id="sort-return-heading">Is this a return?</h3>
    <p>Link it to the order it’s for. How much came back doesn’t have to match.</p>
    <ul className="sort-options" aria-label="Orders with returns out">{orders.map(order => <li key={order.purchase.id}>
      <button type="button" className="pot-option sort-option" aria-pressed={chosen?.purchase.id === order.purchase.id} onClick={() => setChoice({ order, base: edit.capture() })}>
        <span className="sort-option-text"><span className="sort-option-name">{order.purchase.description}</span><span className="sort-option-sub">{someGoingBack(order.purchase) ? 'Some going back' : `${pounds(order.outPence)} expected back`} · bought {dayDate(order.purchase.date)}</span></span>
        <span className="sort-option-amount">{pounds(order.purchase.amountPence)}</span>
        {chosen?.purchase.id === order.purchase.id && <Check aria-hidden="true"/>}
      </button>
    </li>)}</ul>
    {chosen && (() => {
      const gap = chosen.outPence - back
      const some = someGoingBack(chosen.purchase)
      return <div className="sort-return-link" aria-live="polite">
        {choice.kept && <FieldError alert>{choice.kept}</FieldError>}
        <p>{some ? `${pounds(chosen.purchase.amountPence)} bought · ${pounds(back)} came back · ${pounds(Math.max(0, gap))} net` : `${pounds(chosen.outPence)} expected · ${pounds(back)} came back`}</p>
        {gap > 0 ? <>
          <button type="button" className="button button--primary" onClick={() => link(true)}>That’s everything back</button>
          <p className="sort-return-hint">{some ? `${pounds(gap)} is the net, counted in ${pots(chosen)}, and the order is done.` : `${pounds(gap)} counts as spending in ${pots(chosen)}, and the order is done.`}</p>
          <button type="button" className="button button--outline" onClick={() => link(false)}>More to come</button>
          <p className="sort-return-hint">{pounds(gap)} stays expecting back.</p>
        </> : <>
          <button type="button" className="button button--primary" onClick={() => link(true)}>Link it</button>
          {gap < 0 && <p className="sort-return-hint">{pounds(-gap)} more than expected goes back as an ordinary refund.</p>}
        </>}
      </div>
    })()}
  </section>
}
