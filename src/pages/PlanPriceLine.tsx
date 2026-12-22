import { useEffect, useId, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { budgetImpact, type BudgetImpact } from '../domain/budgetImpact'
import { moneyPence } from '../domain/budgetItemDrafts'
import { detailsAt } from '../domain/datedItems'
import { laterPrices, moreThanAPrice, removePriceChange, setItemPrice } from '../domain/itemPrices'
import { shiftItemMonth } from '../domain/budgetItem'
import type { BudgetItem, MonthlyBudget } from '../domain/monthlyBudget'
import { planFit } from '../domain/sectionsModel'
import { FieldError } from '../components/ui'
import { balanceLabel, formatGBP } from '../formatting/money'
import { nearMonth } from '../formatting/month'
import { removalNote } from '../formatting/removalNote'
import { FromMonth } from './FromMonth'
import { useFormEdit } from '../state/sharedEditing'

const pounds = (pence: number) => formatGBP(pence / 100)
const typed = (pence: number) => (pence / 100).toFixed(2)
const left = (document: BudgetDocument, month: string) => { const { spare, over } = planFit(document, month); return balanceLabel(spare - over) }

/**
 * The line under an item's row that changes its price, or stops it, from a month. It opens on now, on a change already
 * planned, or on next month for a new one. Yearly items and fixed amounts need more than one number, so they open the form.
 */
export function PlanPriceLine({ document, setDocument, item, now, from: opened, onSaved, onClose }: {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  item: BudgetItem
  now: string
  from: string
  onSaved: (text: string, impact: BudgetImpact | null) => void
  onClose: () => void
}) {
  const edit = useFormEdit(setDocument)
  const [base] = useState(() => edit.capture())
  const row = document.budget.items.find(candidate => candidate.id === item.id)
  const priceAt = (month: string) => (row && detailsAt(row, month))?.price.entryAmountPence ?? null
  const planned = !!row && opened > now && laterPrices(row, now).some(change => change.from === opened)
  const [amount, setAmount] = useState(() => typed(priceAt(opened) ?? item.entryAmountPence))
  const [stops, setStops] = useState(() => priceAt(opened) === null)
  const [from, setFrom] = useState(opened)
  const [error, setError] = useState<{ text: string; amount?: boolean }>()
  const form = useRef<HTMLFormElement>(null), field = useRef<HTMLInputElement>(null), errorId = useId()
  useEffect(() => {
    if (field.current) { field.current.focus({ preventScroll: true }); field.current.select() } else form.current?.querySelector('select')?.focus({ preventScroll: true })
    form.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])

  const pence = stops ? null : moneyPence(amount)
  const change = (budget: MonthlyBudget, value: number | null) => setItemPrice(budget, item.id, { from, pence: value }, planned ? opened : undefined)
  /** The item then, when a price isn't all it would take to change it. */
  const then = row && pence !== null ? detailsAt(row, from) : null
  const elsewhere = then && moreThanAPrice(then) ? `It’s ${then.split.funding === 'fixed' ? 'split by fixed amounts' : 'paid yearly'} then. Press ${item.name} to change it.` : ''
  const month = (value: string) => nearMonth(value, now)
  const says = () => {
    if (pence === undefined || elsewhere) return elsewhere && !error ? elsewhere : ''
    const next = { ...document, budget: change(document.budget, pence) }
    const before = left(document, from), after = left(next, from)
    const saved = next.budget.items.find(candidate => candidate.id === item.id), following = saved && laterPrices(saved, from)[0]
    const runs = pence === null
      ? ['Gone from then on.', removalNote(planned ? removePriceChange(document.budget, item.id, opened) : document.budget, item, from)].filter(Boolean).join(' ')
      : following ? `Runs until ${month(following.from)}, when it ${following.pence === null ? 'stops' : `goes to ${pounds(following.pence)}`}.` : 'Stays at this until you change it.'
    return `${from === now ? 'Now' : month(from)}: ${before === after ? `${after}, no change` : `${before} → ${after}`}. ${runs}`
  }
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (pence === undefined) { setError({ text: 'Enter £0 or more, like 12.50.', amount: true }); field.current?.focus(); return }
    if (elsewhere) { setError({ text: elsewhere }); return }
    // The price it already has then, so there's nothing to save.
    if (pence === priceAt(from) && (!planned || from === opened)) { onClose(); return }
    const impact = budgetImpact(document, { ...document, budget: change(document.budget, pence) }, from, [item.id])
    if ('error' in impact) { setError({ text: impact.error }); return }
    const kept = edit.apply(base, current => ({ ...current, budget: change(current.budget, pence) }))
    if (kept) { setError({ text: kept }); return }
    onSaved(`${item.name}: ${pence === null ? 'stops' : pounds(pence)} from ${month(from)}`, impact.impact)
    onClose()
  }
  const undo = () => {
    const kept = edit.apply(base, current => ({ ...current, budget: removePriceChange(current.budget, item.id, opened) }))
    if (kept) { setError({ text: kept }); return }
    onSaved(`${item.name}: change removed`, null)
    onClose()
  }
  const toggle = () => {
    setStops(!stops)
    setError(undefined)
    // A stop is from a later month: this month's part is already in the plan.
    if (!stops && from === now) setFrom(shiftItemMonth(now, 1))
  }
  return <form ref={form} className="price-line" aria-label={`Change ${item.name}`} noValidate onSubmit={save}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() } }}>
    <div className="price-line__fields">
      {!stops && <label className="spending-field">New amount<span className="budget-money-field"><input ref={field} inputMode="decimal" autoComplete="off" value={amount} aria-invalid={error?.amount || undefined} aria-describedby={error?.amount ? errorId : undefined} onChange={event => { setAmount(event.target.value); setError(undefined) }}/></span></label>}
      <FromMonth now={now} value={from} onChange={value => { setFrom(value); setError(undefined) }}/>
    </div>
    <p className="note" role="status">{says()}</p>
    {error && <FieldError id={errorId} alert>{error.text}</FieldError>}
    <div className="price-line__actions">
      <button type="submit" className="button button--primary">Save</button>
      <button type="button" className="button button--quiet" onClick={onClose}>Cancel</button>
      <button type="button" className="button button--quiet" onClick={toggle}>{stops ? 'Set an amount instead' : 'It stops instead'}</button>
      {planned && <button type="button" className="button button--quiet" onClick={undo}>Remove this change</button>}
    </div>
  </form>
}
