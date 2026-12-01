import { Check } from 'lucide-react'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { useToast } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate, shiftMonth } from '../domain/cardTracker'
import type { StartFrom } from '../domain/homeInbox'
import { resolveBudget, updateBudgetAtMonth, type BudgetItem } from '../domain/monthlyBudget'
import { checkPlan, planChanges, planCheckState, undoCheckPlan, type PlanChange } from '../domain/planChanges'
import { answerRenewal, monthBills, planRenewals, undoRenewalAnswer } from '../domain/recurringBills'
import { dayDate } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import type { PlanItemLabels } from './planRows'
import { RenewalSheet } from './RenewalSheet'
import { pounds } from './spendingFormat'
import './WhatsChanged.css'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!
const balanceText = (pence: number) => pence > 0 ? `${pounds(pence)} unassigned` : pence < 0 ? `${pounds(-pence)} over` : 'Balanced'
const joinNames = (names: string[]) => names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? ''
const KIND: Record<PlanChange['kind'], string> = { added: 'New', changed: 'Changed', removed: 'Gone' }
const monthly = (item: BudgetItem) => `${pounds(item.amountPence)} a month`

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  labels: PlanItemLabels
  today?: string
  /** Opened from Start <Month>: Looks right goes on to Payday, and Not now goes back. */
  from?: StartFrom | null
  onEdit: (item: BudgetItem) => void
  onAdd: () => void
  onEditIncome: () => void
  /** Looks right from the card: on to Month › Payday. */
  onNext?: () => void
  onBack?: () => void
}

/**
 * Plan's What's changed (audit 8, D6, board 2): the month against the month before, the renewals and the bills in its
 * first week, a prompt for anything new, and **Looks right**, which stores `planChecks[month]` (MP1).
 */
export function WhatsChanged({ document, setDocument, month, labels, today = localDate(), from, onEdit, onAdd, onEditIncome, onNext, onBack }: Props) {
  const previous = shiftMonth(month, -1)
  const changes = planChanges(document, previous, month)
  const check = planCheckState(document, month)
  const renewals = planRenewals(document, month)
  // Bills due in the month's first week, less the renewals asked about above.
  const early = monthBills(document, month, today).filter(bill => bill.date <= `${month}-07` && !renewals.some(row => row.itemId === bill.itemId))
  const [renewal, setRenewal] = useState<{ itemId: string; date: string }>()
  const { show: showToast, toast } = useToast()
  const people = document.household.adults
  const name = (personId: string) => people.find(person => person.id === personId)?.name ?? 'Someone'
  const was = (change: PlanChange) => change.kind === 'changed' ? change.before : change.item

  /** MP2: Undo puts the item back into this month, as it was the month before. */
  const restore = (item: BudgetItem) => {
    setDocument(current => ({ ...current, budget: updateBudgetAtMonth(current.budget, month, items => items.some(row => row.id === item.id) ? items : [...items, item]) }))
    showToast(`${item.name} is back in ${monthName(month)}`)
  }
  /** Undo a replacement (a tidy-up): November's item back in place of December's. */
  const revert = (before: BudgetItem, item: BudgetItem) => {
    setDocument(current => ({ ...current, budget: updateBudgetAtMonth(current.budget, month, items => items.map(row => row.id === item.id ? before : row)) }))
    showToast(`${before.name} is back in ${monthName(month)} as it was`)
  }
  /**
   * What a tidy-up changed, with one "Was": "Was Spending · Monzo Joint" (a pot move, or a rename and a move when the old
   * name was the old pot's), "Was Spending" (a rename), "Was Treats · Spending · Monzo Joint" (a rename and a move).
   */
  const tidyWas = (change: (typeof changes.tidyUps)[number]) => {
    const where = change.fields.includes('destination') ? labels.destinationLabel(change.before) : ''
    const named = change.fields.includes('name') && !(where === change.before.name || where.startsWith(`${change.before.name} · `)) ? change.before.name : ''
    const parts = [named, where].filter(Boolean)
    return parts.length ? `Was ${parts.join(' · ')}` : 'Same as before'
  }
  const looksRight = () => {
    const undo = undoCheckPlan(document, month)
    const answered = renewals.filter(row => !row.answered)
    setDocument(current => checkPlan(current, month, new Date()))
    const same = answered.length === 1 ? ` · ${answered[0]!.name}: same price` : answered.length ? ` · ${answered.length} renewals: same price` : ''
    showToast(`${monthName(month)}’s plan checked${same}`, { label: 'Undo', onClick: () => setDocument(undo) })
    if (from) onNext?.()
  }
  const samePrice = (itemId: string, date: string, itemName: string) => {
    setDocument(current => answerRenewal(current, itemId, date))
    showToast(`${itemName}: same price`, { label: 'Undo', onClick: () => setDocument(undoRenewalAnswer(document, itemId, date)) })
  }

  return <div className="whats-changed">
    <section className="changed-balance" aria-label="Before and after">
      <div><span>{monthName(previous)}</span><strong className={changes.balance.beforePence < 0 ? 'is-over' : ''}>{balanceText(changes.balance.beforePence)}</strong></div>
      <span aria-hidden="true" className="changed-arrow">→</span>
      <div><span>{monthName(month)}</span><strong className={changes.balance.afterPence < 0 ? 'is-over' : ''}>{balanceText(changes.balance.afterPence)}</strong></div>
      <p>{pounds(changes.plannedPence)} planned of {pounds(changes.availablePence)}</p>
    </section>

    <section className="changed-card" aria-labelledby="changed-heading">
      <h2 id="changed-heading">What’s changed since {monthName(previous)}</h2>
      {changes.items.length + changes.income.length === 0 && <p className="changed-none">{changes.tidyUps.length ? `No changes to amounts: ${monthName(month)} runs on from ${monthName(previous)}’s plan.` : `Nothing: ${monthName(month)} runs on from ${monthName(previous)}’s plan.`}</p>}
      <ul className="changed-rows">
        {changes.items.map(change => <li key={`${change.kind}:${change.item.id}`} className={`is-${change.kind}`}>
          <span className="changed-kind">{KIND[change.kind]}</span>
          <span className="changed-what"><strong>{change.item.name}</strong><small>{change.kind === 'removed' ? `Was in ${monthName(previous)} · ${labels.destinationLabel(change.item)}` : [labels.categoryName(change.item), labels.destinationLabel(change.item), labels.fundingLabel(change.item)].filter(Boolean).join(' · ')}</small></span>
          <span className="changed-amount">{change.kind === 'added' ? monthly(change.item) : change.kind === 'removed' ? `${pounds(change.item.amountPence)} → —`
            : change.fields.includes('amount') ? `${pounds(was(change).amountPence)} → ${pounds(change.item.amountPence)}` : change.fields.includes('destination') ? `Was ${labels.destinationLabel(was(change))}` : `Was ${labels.fundingLabel(was(change))}`}</span>
          {change.kind === 'removed'
            ? <button type="button" className="text-button" aria-label={`Undo: put ${change.item.name} back`} onClick={() => restore(change.item)}>Undo</button>
            : <button type="button" className="text-button" aria-label={`Edit ${change.item.name}`} onClick={() => onEdit(change.item)}>Edit</button>}
        </li>)}
        {changes.income.map(row => <li key={`income:${row.sourceId}`} className="is-changed">
          <span className="changed-kind">Pay</span>
          <span className="changed-what"><strong>{name(row.personId)}’s {row.name}</strong><small>Income</small></span>
          <span className="changed-amount">{pounds(row.beforePence)} → {pounds(row.afterPence)}</span>
          <button type="button" className="text-button" aria-label={`Edit ${name(row.personId)}’s ${row.name}`} onClick={onEditIncome}>Edit</button>
        </li>)}
      </ul>
      {changes.tidyUps.length > 0 && <details className="changed-tidy">
        <summary>{changes.tidyUps.length === 1 ? '1 tidy-up' : `${changes.tidyUps.length} tidy-ups`} · no change to amounts</summary>
        <ul className="changed-rows" aria-label="Tidy-ups">{changes.tidyUps.map(change => <li key={`tidy:${change.item.id}`} className="is-tidy">
          <span className="changed-kind">{change.fields.includes('destination') ? 'Moved' : 'Renamed'}</span>
          <span className="changed-what"><strong>{change.item.name}</strong><small>{[labels.categoryName(change.item), labels.destinationLabel(change.item)].filter(Boolean).join(' · ')}</small></span>
          <span className="changed-amount">{tidyWas(change)}</span>
          {change.replaced
            ? <button type="button" className="text-button" aria-label={`Undo: put ${change.before.name} back`} onClick={() => revert(change.before, change.item)}>Undo</button>
            : <button type="button" className="text-button" aria-label={`Edit ${change.item.name}`} onClick={() => onEdit(change.item)}>Edit</button>}
        </li>)}</ul>
      </details>}
    </section>

    {(renewals.length > 0 || early.length > 0) && <section className="changed-card" aria-labelledby="coming-heading">
      <h2 id="coming-heading">Coming up in {monthName(month)}</h2>
      <ul className="changed-rows">
        {renewals.map(row => <li key={row.itemId}>
            <span className="changed-kind is-renews">Renews {dayDate(row.date).slice(4)}</span>
            <span className="changed-what"><strong>{row.name}</strong><small>{row.answered ? 'Price checked' : 'Has the price changed?'}</small></span>
            <span className="changed-amount"/>
            {row.answered ? <span className="changed-done"><Check aria-hidden="true"/>Checked</span> : <span className="changed-actions">
              <button type="button" className="secondary-button" onClick={() => samePrice(row.itemId, row.date, row.name)}>Same price</button>
              <button type="button" className="text-button" onClick={() => setRenewal({ itemId: row.itemId, date: row.date })}>New price</button>
            </span>}
          </li>)}
        {early.length > 0 && <li>
          <span className="changed-kind">1–7 {monthName(month).slice(0, 3)}</span>
          <span className="changed-what"><strong>{joinNames([...new Set(early.map(bill => bill.name))])}</strong><small>Bills due in the first week · {pounds(early.reduce((sum, bill) => sum + bill.amountPence, 0))}</small></span>
          <span className="changed-amount">Funded by payday</span>
          <span/>
        </li>}
      </ul>
    </section>}

    <section className="changed-prompt">
      <div><strong>Anything new or one-off for {monthName(month)}?</strong><span>Presents, a trip, something that’s started. Add it now so payday includes it.</span></div>
      <button type="button" className="secondary-button" onClick={onAdd}>Add item</button>
    </section>

    <footer className="changed-foot">
      <span>{check.state === 'checked' ? `Looks right · checked ${dayDate(localDate(new Date(check.at!)))}. Change the plan and this asks again.` : check.state === 'changed' ? `Changed since you checked on ${dayDate(localDate(new Date(check.at!)))}.` : `Looks right is saved for ${monthName(month)}. Change the plan after and Start ${monthName(month)} asks again.`}</span>
      {from && onBack && <button type="button" className="text-button" onClick={onBack}>Not now</button>}
      {check.state !== 'checked' || from ? <button type="button" className="primary-button" onClick={check.state === 'checked' ? onNext : looksRight}>{check.state === 'checked' ? 'Next: payday' : from ? 'Looks right · next: payday' : 'Looks right'}</button> : null}
    </footer>
    {toast}
    {renewal && <RenewalSheet document={document} setDocument={setDocument} itemId={renewal.itemId} date={renewal.date} today={today} onClose={() => setRenewal(undefined)}
      onAnswered={(text, undo) => { setRenewal(undefined); showToast(text, { label: 'Undo', onClick: () => setDocument(undo) }) }}
      onEditItem={itemId => { setRenewal(undefined); const item = resolveBudget(document.budget, month).items.find(row => row.id === itemId); if (item) onEdit(item) }}/>}
  </div>
}
