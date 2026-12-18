import { useId, useState } from 'react'
import { destinationNames } from '../domain/accountNames'
import { alreadyInBalance } from '../domain/billPayments'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, destinationKey, localDate, parsePence, type BillPayment } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { potBalance } from '../domain/potBalances'
import { topUpSources } from '../domain/topUp'
import { longDay } from '../formatting/date'
import { pounds } from './spendingFormat'

export type BillPaymentDraft = { date: string; pence: number; source: BudgetDestination; inBalance: boolean }

type Props = {
  id: string
  document: BudgetDocument
  potId: string
  today: string
  plannedPence: number
  payment?: BillPayment
  onSave: (draft: BillPaymentDraft) => void
  onRemove: () => void
}

/** What the source held when it was last entered. */
function entered(document: BudgetDocument, source: BudgetDestination, today: string) {
  return source.kind === 'pot' ? potBalance(document, source.potId, today).checked : cardTracker(document).accounts?.[source.accountId]?.checkedBalance
}

/** What really paid a bill: how much, when, from where, and whether the balance North has already allows for it. */
export function BillPaymentForm({ id, document, potId, today, plannedPence, payment, onSave, onRemove }: Props) {
  const own: BudgetDestination = { kind: 'pot', potId }
  const sources = [own, ...topUpSources(document, own, today).map(row => row.source)]
  const names = destinationNames(document.budget, document.household.adults)
  const [amount, setAmount] = useState(((payment?.pence ?? plannedPence) / 100).toFixed(2))
  const [date, setDate] = useState(payment?.date ?? today)
  const [from, setFrom] = useState(destinationKey(payment?.source ?? own))
  const [choice, setChoice] = useState<boolean>()
  const [tried, setTried] = useState(false)
  const errorId = useId()

  const source = sources.find(row => destinationKey(row) === from) ?? own
  const check = entered(document, source, today)
  const pence = parsePence(amount)
  // A record already made keeps its answer, unless the balance has been entered again since: that one allows for it.
  const kept = payment && payment.date === date && destinationKey(payment.source) === from
    ? payment.inBalance || !!check && check.at > payment.at : undefined
  const inBalance = choice ?? kept ?? (check ? alreadyInBalance(date, check.at) : false)
  const amountError = pence === null || pence <= 0 ? 'Enter an amount.' : ''
  const dateError = !date || date > today ? 'Choose a date up to today.' : ''
  const choiceError = inBalance === undefined ? 'Choose yes or no.' : ''

  return <form id={id} className="pot-payment" noValidate onSubmit={event => {
    event.preventDefault()
    setTried(true)
    if (amountError || dateError || choiceError) return
    onSave({ date, pence: pence!, source, inBalance: inBalance! })
  }}>
    <label className="spending-field">Amount<span className="budget-money-field"><input inputMode="decimal" value={amount} aria-invalid={tried && !!amountError || undefined} onChange={event => setAmount(event.target.value)}/></span></label>
    {tried && amountError && <p className="supporting" role="alert">{amountError}</p>}
    <label className="spending-field">Date paid<input type="date" value={date} max={today} aria-invalid={tried && !!dateError || undefined} onChange={event => { setDate(event.target.value); setChoice(undefined) }}/></label>
    {tried && dateError && <p className="supporting" role="alert">{dateError}</p>}
    <label className="spending-field">Paid from<select value={from} onChange={event => { setFrom(event.target.value); setChoice(undefined) }}>
      {sources.map(row => <option key={destinationKey(row)} value={destinationKey(row)}>{names(row)}</option>)}
    </select></label>
    {check && <fieldset className="pot-payment__question" aria-describedby={tried && choiceError ? errorId : undefined}>
      <legend>Is this already out of the {pounds(check.pence)} you entered on {longDay(localDate(new Date(check.at)))}?</legend>
      {([[true, 'Yes, don’t take it off again'], [false, 'No, take it off now']] as const).map(([value, label]) =>
        <label key={label}><input type="radio" name={`${id}-balance`} checked={inBalance === value} onChange={() => setChoice(value)}/>{label}</label>)}
      {tried && choiceError && <p id={errorId} className="supporting" role="alert">{choiceError}</p>}
    </fieldset>}
    {payment && <button type="button" className="button button--quiet form-start" onClick={onRemove}>Not paid after all</button>}
  </form>
}
