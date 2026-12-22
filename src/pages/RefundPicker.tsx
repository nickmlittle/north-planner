import { useId, useState } from 'react'
import { Check, ChevronDown, ChevronRight } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, merchantOf, type CardTransaction } from '../domain/cardTracker'
import { sortDestination } from '../domain/cardSorting'
import { pickRefundPurchase, refundChoices } from '../domain/cardRefunds'
import { dayDate, destinationNamer } from './cardLabels'
import { pounds, waitingReason } from './spendingFormat'
import { useSurprises } from '../state/surprises'

type Props = {
  document: BudgetDocument
  refund: CardTransaction
  /** The purchase it's linked or matched to now, marked as such in the list. */
  current?: CardTransaction
  /** Link it: the parent runs `pickRefundPurchase`. */
  onPick: (purchaseId: string) => void
  /** Not a return: sort it to a pot like any other, with no purchase. */
  onNone: () => void
  onCancel: () => void
  now?: () => Date
}

/**
 * Which purchase is it from?: up to three purchases from the refund's own shop on the same card, closest
 * amount first, with each one's pot or Waiting reason. "See everything" adds every other purchase it could be, with a
 * search. Choosing one says what linking it does (cancels out, goes back to a pot, or which part of a split) before
 * **Link to this purchase**. "Not a return" sorts it like any other row. A purchase the other adult is keeping a
 * surprise is never offered.
 */
export function RefundPicker({ document, refund, current, onPick, onNone, onCancel, now = () => new Date() }: Props) {
  const id = useId()
  const tracker = cardTracker(document)
  const name = destinationNamer(document)
  const [showAll, setShowAll] = useState(false)
  const [filter, setFilter] = useState('')
  const [chosen, setChosen] = useState<string | undefined>()
  const query = filter.trim().toLocaleLowerCase('en-GB')
  const choices = refundChoices(tracker, refund, useSurprises()?.hidden)
  const rows = showAll ? [...choices.closest, ...choices.rest].filter(row => !query || row.description.toLocaleLowerCase('en-GB').includes(query)) : choices.closest
  const where = (row: CardTransaction) => row.waiting ? `Waiting · ${waitingReason(document, row.waiting.on)}` : row.sort ? (one => one ? name(one) : 'Split')(sortDestination(row.sort)) : 'To sort'
  const outcome = (purchaseId: string) => {
    const picked = pickRefundPurchase(document, refund.id, purchaseId, now())
    if (!picked) return ''
    if (picked.result === 'cancelled') return 'Returned in full · they cancel out. No pot, and neither counts as spending.'
    if (picked.result === 'sorted') { const back = sortDestination(cardTracker(picked.document).transactions.find(row => row.id === refund.id)?.sort); return back ? `Goes back to ${name(back)}.` : '' }
    return 'It was split: choose which part came back next.'
  }

  return <section className="sort-return sort-refund-pick" aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`}>Which purchase is it from?</h3>
    <p>{showAll ? 'Every purchase on this card in the last 180 days that’s big enough.' : `${merchantOf(refund)} only, closest amount first`}</p>
    {showAll && <label className="spending-field">Find a purchase<input type="search" value={filter} onChange={event => setFilter(event.target.value)}/></label>}
    {rows.length ? <ul className="sort-options" aria-label="Purchases it could be">{rows.map(row => <li key={row.id}>
      <button type="button" className="pot-option sort-option" aria-pressed={chosen === row.id} onClick={() => setChosen(row.id)}>
        <span className="sort-option-text"><span className="sort-option-name">{row.description}</span>
          <span className="sort-option-sub">{[`Bought ${dayDate(row.date)}`, where(row), row.amountPence === -refund.amountPence ? 'Exact amount' : '', row.id === current?.id ? 'Matched now' : ''].filter(Boolean).join(' · ')}</span></span>
        <span className="sort-option-amount">{pounds(row.amountPence)}</span>
        {chosen === row.id && <Check aria-hidden="true"/>}
      </button>
    </li>)}</ul> : <p className="sort-return-hint">{showAll && query ? `No purchase matches “${filter.trim()}”.` : 'No purchase it could be.'}</p>}
    {chosen && <div className="sort-return-link" aria-live="polite">
      <p>{outcome(chosen)}</p>
      <button type="button" className="button button--primary" onClick={() => onPick(chosen)}>Link to this purchase</button>
    </div>}
    {(choices.rest.length > 0 || showAll) && <button type="button" className="button button--quiet" aria-expanded={showAll} onClick={() => { setShowAll(value => !value); setChosen(undefined) }}>{showAll ? <ChevronDown aria-hidden="true"/> : <ChevronRight aria-hidden="true"/>}{showAll ? `Only ${merchantOf(refund)}` : 'See everything'}</button>}
    <div className="sort-refund-pick-actions">
      <button type="button" className="button button--quiet" onClick={onNone}>Not a return: sort it like any other</button>
      <button type="button" className="button button--quiet" onClick={onCancel}>Cancel</button>
    </div>
  </section>
}
