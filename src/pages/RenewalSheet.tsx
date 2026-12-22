import { useId, useState, type Dispatch, type SetStateAction } from 'react'
import { FieldError } from '../components/ui/FieldError'
import { Sheet } from '../components/ui/Sheet'
import { ImpactPreview } from '../components/ImpactPreview'
import type { BudgetDocument } from '../domain/budgetDocument'
import { budgetImpact } from '../domain/budgetImpact'
import { moneyPence } from '../domain/budgetItemDrafts'
import { editScopeOf, monthlyContributionPence, resolveBudget, type BillDay } from '../domain/monthlyBudget'
import { answerRenewal, billTracked, renewalAfter, renewalPriceEditable, undoRenewalAnswer } from '../domain/recurringBills'
import { noting, type Press } from '../domain/undo'
import { formatEditScope } from '../formatting/month'
import { MONTH_NAMES, paidByLabel } from './billLabels'
import { destinationNamer } from './cardLabels'
import { pounds } from './spendingFormat'
import { useFormEdit } from '../state/sharedEditing'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  itemId: string
  /** The renewal being answered (YYYY-MM-DD). */
  date: string
  today: string
  onClose: () => void
  /** "Switched provider? Edit the item": Plan at the renewal's month, with the item editor open. */
  onEditItem: (itemId: string, month: string) => void
  /** After Same price or Save new price: what happened, and how to undo it. */
  onAnswered: (text: string, undo: (current: BudgetDocument) => BudgetDocument) => void
}

const DAYS = Array.from({ length: 28 }, (_, index) => index + 1)
/** "6 December 2026". */
const longDate = (date: string) => `${Number(date.slice(8))}\u00a0${MONTH_NAMES[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`
const dayMonth = (date: string) => `${Number(date.slice(8))}\u00a0${MONTH_NAMES[Number(date.slice(5, 7)) - 1]}`

/**
 * The Renewal sheet: a yearly bill's planned price, the new price and
 * next renewal, and what the change does to the plan from the renewal's month. Same price records the answer;
 * Save new price also edits the item from that month.
 */
export function RenewalSheet({ document, setDocument, itemId, date, today, onClose, onEditItem, onAnswered }: Props) {
  const id = useId()
  const month = date.slice(0, 7)
  const item = resolveBudget(document.budget, month).items.find(row => row.id === itemId)
  const [price, setPrice] = useState(() => item ? (item.entryAmountPence / 100).toFixed(2) : '')
  const [day, setDay] = useState(() => String(item?.bill?.day ?? 1))
  const [renewMonth, setRenewMonth] = useState(() => String(item?.bill?.month ?? Number(month.slice(5))))
  const [error, setError] = useState<string>()
  // The price shown is the one from when the sheet opened.
  const edit = useFormEdit(setDocument)
  const [base] = useState(() => edit.capture())
  const [kept, setKept] = useState<string>()
  if (!item?.bill || item.frequency !== 'annually') return null
  const bill = item.bill
  const tracked = billTracked(bill, document)
  const cards = document.card?.cards ?? []
  const cardName = tracked ? cards.find(row => row.id === bill.cardId)?.name : undefined
  const destination = destinationNamer(document)(item.destination).split(' · ')[0]!
  const editable = renewalPriceEditable(item)
  const monthName = MONTH_NAMES[Number(month.slice(5)) - 1]!

  const pence = moneyPence(price)
  const chosenDay: BillDay = day === 'last' ? 'last' : Number(day)
  const change = pence === undefined ? undefined : { entryAmountPence: pence, day: chosenDay, month: Number(renewMonth) }
  const after = change && editable ? answerRenewal(document, itemId, date, change) : undefined
  const changed = !!after && after.budget !== document.budget
  const impact = changed ? budgetImpact(document, after, month, [itemId]) : undefined
  const thisYear = pence ?? item.entryAmountPence
  const newMonthly = monthlyContributionPence(thisYear, 'annually')

  const sameText = `${item.name}: same price`
  const same = () => {
    const press: Press = {}, now = edit.time(base)
    const failed = edit.apply(base, noting(press, current => answerRenewal(current, itemId, date, undefined, now)))
    setKept(failed)
    if (failed) return
    onAnswered(sameText, undoRenewalAnswer(press, itemId, date))
  }
  const save = () => {
    if (!change) { setError('Enter the yearly price, like 104.00.'); return }
    const press: Press = {}, now = edit.time(base)
    const failed = edit.apply(base, noting(press, current => answerRenewal(current, itemId, date, change, now)))
    setKept(failed)
    if (failed) return
    onAnswered(changed ? `${item.name} saved from ${monthName}` : sameText, undoRenewalAnswer(press, itemId, date))
  }
  const what = tracked
    ? `This year’s ${pounds(thisYear)} comes from ${destination} when you sort it from the ${cardName} bill.`
    : item.destination.kind === 'account'
      ? `North lists ${pounds(thisYear)} from ${destination} on ${dayMonth(date)}.`
      : `North marks ${pounds(thisYear)} as paid from ${destination} on ${dayMonth(date)}.`

  const footer = <>
    <button type="button" className="button button--outline" onClick={same}>Same price</button>
    {editable && <button type="button" className="button button--primary" onClick={save}>Save new price</button>}
  </>
  return <Sheet title={`${item.name} ${date < today ? 'renewed' : 'renews'}`} description={`${longDate(date)} · ${paidByLabel({ ...bill, tracked }, cards)} · ${destination}`} size="sm" placement="panel" onClose={onClose} footer={footer} className="north-foundation renewal-sheet">
    <div className="spending-form">
      <div className="card figure-row pay-row"><span className="pay-row__name">Planned now</span><span className="pay-row__figure">{pounds(item.entryAmountPence)} a year</span><span className="pay-row__meta supporting">{pounds(item.amountPence)} a month</span></div>
      {editable ? <>
        <div className="spending-field-wrap">
          <label className="spending-field">New price
            <input data-autofocus inputMode="decimal" value={price} aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-error` : `${id}-price-hint`} onChange={event => { setPrice(event.target.value); setError(undefined) }}/>
          </label>
          {error ? <FieldError id={`${id}-error`} alert>{error}</FieldError> : <span id={`${id}-price-hint`} className="supporting">The yearly price on the renewal letter or email.</span>}
        </div>
        <div className="spending-field-wrap">
          <div className="form-pair">
            <label className="spending-field">Next renewal<select value={day} onChange={event => setDay(event.target.value)}>
              {DAYS.map(value => <option key={value} value={String(value)}>{value}</option>)}
              <option value="last">Last day</option>
            </select></label>
            <label className="spending-field"><span aria-hidden="true">&nbsp;</span><select aria-label="Renewal month" value={renewMonth} onChange={event => setRenewMonth(event.target.value)}>
              {MONTH_NAMES.map((name, index) => <option key={name} value={String(index + 1)}>{name}</option>)}
            </select></label>
          </div>
          <span className="supporting">{longDate(renewalAfter(date, chosenDay, Number(renewMonth)))}</span>
        </div>
      </> : <p className="supporting">{item.name} is split by fixed amounts, so change its price in the item editor.</p>}
      {changed && <section className="impact" aria-label={`From ${monthName}`}>
        <p><strong>From {monthName}</strong></p>
        <p>{destination} {item.destination.kind === 'pot' ? 'sets aside' : 'gets'} <s>{pounds(item.amountPence)}</s> → <strong>{pounds(newMonthly)} a month</strong></p>
        <ImpactPreview compact scopeText={`Changes apply: ${formatEditScope(editScopeOf(document.budget, after.budget, month))}.`} result={impact} document={after}/>
      </section>}
      {kept && <FieldError alert>{kept}</FieldError>}
      <p className="supporting">{what}</p>
      <button type="button" className="button button--quiet form-start" onClick={() => onEditItem(itemId, month)}>Switched provider? Edit the item</button>
    </div>
  </Sheet>
}
