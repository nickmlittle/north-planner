import { useState, type Dispatch, type SetStateAction } from 'react'
import { FieldError } from '../components/ui/FieldError'
import { Sheet } from '../components/ui/Sheet'
import type { BudgetDocument } from '../domain/budgetDocument'
import { monthOf } from '../domain/cardTracker'
import { riseTitle } from '../domain/householdState'
import { answerPriceRise, cancelledFrom, priceRisesInView, undoPriceRiseAnswer } from '../domain/priceReminders'
import { billTracked } from '../domain/recurringBills'
import { noting, type Press } from '../domain/undo'
import { dayDate } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import { MONTH_NAMES, paidByLabel } from './billLabels'
import { destinationNamer } from './cardLabels'
import { pounds } from './spendingFormat'
import { useFormEdit } from '../state/sharedEditing'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  itemId: string
  /** The month it goes up (YYYY-MM). */
  rise: string
  today: string
  onClose: () => void
  /** "Different price? Edit the item": Plan with the item's form open on that price. */
  onEditItem: (itemId: string, month: string) => void
  /** After either answer: what happened, and how to undo it. */
  onAnswered: (text: string, undo: (current: BudgetDocument) => BudgetDocument) => void
}
type Answer = 'keep' | 'cancelled'

const monthName = (month: string) => MONTH_NAMES[Number(month.slice(5)) - 1]!
const inView = (document: BudgetDocument, itemId: string, rise: string, today: string) => priceRisesInView(document, today).find(row => row.item.id === itemId && row.rise === rise)

/** What an answer did: "Film club: keeping it at £8.99", "Film club stops from June". */
// eslint-disable-next-line react-refresh/only-export-components
export function riseAnswered(document: BudgetDocument, itemId: string, rise: string, answer: Answer, today: string): string {
  const row = inView(document, itemId, rise, today)
  if (!row) return 'Saved'
  return answer === 'keep' ? `${row.item.name}: keeping it at ${pounds(row.pence)}` : `${row.item.name} stops from ${monthName(cancelledFrom(document, itemId, rise, today))}`
}

/** A price about to go up, or just gone up: what it goes to, the date to cancel by, and whether to keep it. */
export function PriceRiseSheet({ document, setDocument, itemId, rise, today, onClose, onEditItem, onAnswered }: Props) {
  const edit = useFormEdit(setDocument)
  // The price shown is the one from when the sheet opened.
  const [base] = useState(() => edit.capture())
  const [kept, setKept] = useState<string>()
  const row = inView(document, itemId, rise, today)
  if (!row) return null
  const { item, late, cancelBy } = row, { bill } = item
  const stops = monthName(cancelledFrom(document, itemId, rise, today))
  const answer = (value: Answer) => {
    const press: Press = {}, now = edit.time(base), text = riseAnswered(document, itemId, rise, value, today)
    const failed = edit.apply(base, noting(press, current => answerPriceRise(current, itemId, rise, value, today, now)))
    setKept(failed)
    if (!failed) onAnswered(text, undoPriceRiseAnswer(press, itemId))
  }
  const about = [
    row.dayKnown ? `${dayDate(row.date)} ${rise.slice(0, 4)}` : formatMonth(rise),
    ...bill ? [paidByLabel({ ...bill, tracked: billTracked(bill, document) }, document.card?.cards ?? [])] : [],
    destinationNamer(document)(item.destination).split(' · ')[0]!,
  ].join(' · ')
  const price = (name: string, pence: number) => <div className="figure-row pay-row"><span className="pay-row__name">{name}</span><span className="pay-row__figure">{pounds(pence)} a month</span></div>

  return <Sheet title={riseTitle(row)} description={about} size="sm" placement="panel" onClose={onClose} className="north-foundation renewal-sheet" footer={<>
    <button type="button" className="button button--outline" onClick={() => answer('cancelled')}>I’ve cancelled it</button>
    <button type="button" className="button button--primary" onClick={() => answer('keep')}>Keep it</button>
  </>}>
    <div className="spending-form">
      <div className="card">{price(late ? 'Before' : 'Now', row.wasPence)}{price(`${late ? 'Since' : 'From'} ${monthName(rise)}`, row.pence)}</div>
      {!late && cancelBy >= today
        ? <p><strong>Cancel by {dayDate(cancelBy)}</strong> if you don’t want it. Cancel with {item.name} first, then record it here.</p>
        : <p>{!late && `The date to cancel by was ${dayDate(cancelBy)}. `}If you’ve cancelled with {item.name}, record it here and it stops from {stops}.</p>}
      {kept && <FieldError alert>{kept}</FieldError>}
      <button type="button" className="button button--quiet form-start" onClick={() => onEditItem(itemId, rise > monthOf(today) ? rise : monthOf(today))}>Different price? Edit the item</button>
    </div>
  </Sheet>
}
