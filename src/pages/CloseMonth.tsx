import { useId, useState, type Dispatch, type SetStateAction } from 'react'
import { ChevronRight } from 'lucide-react'
import { PageHeader, Section, Sheet } from '../components/ui'
import { useListNavigation } from '../state/useListNavigation'
import { StepRow } from '../components/ui/StepRow'
import { useStepCopy } from '../components/ui/useStepCopy'
import type { BudgetDocument } from '../domain/budgetDocument'
import { transactionsWaiting } from '../domain/cardSorting'
import { addDays, cardTracker, destinationKey, lastDayOf, monthOf, parseDestinationValue, parsePence, shiftMonth, type CoverSource } from '../domain/cardTracker'
import { closeMonth, closeMonthPlan, keepBuiltUp, moveBuiltUp, setCover, setCoverTick, type Leftover, type Overspend } from '../domain/monthStages'
import { monthSummary } from '../domain/monthSummary'
import { formatMonth } from '../formatting/month'
import { shortAccountLabels } from './budgetLabels'
import { dayDate, destinationNamer } from './cardLabels'
import { changedText } from './closeText'
import { MonthWent } from './MonthSummaryCard'
import { dayOf, plural, pounds, signedPounds } from './spendingFormat'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!
const sourceValue = (source: CoverSource) => source.kind === 'next-month' ? 'next-month' : destinationKey(source)

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  today: string
  /** The device's person (`north.transferPerson`), recorded as who closed it; `both` records nobody. */
  person: string
  /** To sort, when a row dated in the month still needs a pot. */
  onSort: () => void
  /** Spending › <Month>, the month's record. */
  onOpenMonth?: () => void
  now?: () => Date
}

/**
 * Close <Month> (sections plan §1.4, C7): one page in four parts. Cover what went over, money left stays in its pot,
 * what's still waiting (for information), then Close. It's available from the 1st: there's no late-posting wait, and a
 * row that posts after the close shows "Changed since closed · +£18.20 in Groceries" with Close again. Once closed, the
 * page is its record: How <Month> went, the same parts, and who closed it. There are no month tables and no payday here.
 */
export function CloseFlow({ document, setDocument, month, today, person, onSort, onOpenMonth, now = () => new Date() }: Props) {
  const coverKeys = useListNavigation({ label: 'Cover what went over', keys: { x: 'Tick or untick', c: 'Copy the amount' } })
  const plan = closeMonthPlan(document, month, today)
  const [moving, setMoving] = useState<Leftover | null>(null)
  const { copy, status: copiedStatus } = useStepCopy()
  const name = monthName(month)
  if (!plan) return <div className="close-flow"><PageHeader title={`Close ${name}`} titleText={`Close ${name}`}/><p className="close-none">Add a card in Settings to close a month.</p></div>
  const nextName = monthName(shiftMonth(month, 1))
  const destination = destinationNamer(document)
  const potName = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'Pot'
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const record = cardTracker(document).months[month]
  const { readiness } = plan
  const ended = today > lastDayOf(month)
  const changed = plan.closedAt ? plan.changedSinceClosed : []
  const by = document.household.adults.some(adult => adult.id === person) ? person : undefined
  const close = () => setDocument(current => closeMonth(current, month, today, now(), by))
  const summary = plan.closedAt ? monthSummary(document, month, today) : null

  /** "Move from Monzo Joint into Groceries", or "Out of Treats, then into Groceries". The amount is the step's own chip. */
  const stepText = (overspend: Overspend) => {
    const source = overspend.cover.source
    if (source.kind === 'account') return `Move from ${labels.get(source.accountId) ?? 'the account'} into ${potName(overspend.potId)}`
    if (source.kind === 'pot') return `Out of ${potName(source.potId)}, then into ${potName(overspend.potId)}`
    return `Cover from ${nextName}’s ${potName(overspend.potId)}`
  }
  const sourceLabel = (source: Exclude<CoverSource, { kind: 'next-month' }>, leftPence?: number) => `${destination(source)}${leftPence !== undefined ? ` · ${pounds(Math.max(0, leftPence))} left` : ''}`
  /** The cover's source: a compact select in the caption. The sources are as before, "moves no money" included. */
  const coverFrom = (overspend: Overspend) => <select className="close-cover-from" aria-label={`Cover ${potName(overspend.potId)} from`} value={sourceValue(overspend.cover.source)} onChange={event => {
    const value = event.target.value
    const source: CoverSource | undefined = value === 'next-month' ? { kind: 'next-month' } : parseDestinationValue(value)
    if (source) setDocument(current => setCover(current, month, { potId: overspend.potId, amountPence: overspend.overPence, source }))
  }}>{overspend.options.map(option => <option key={sourceValue(option.source)} value={sourceValue(option.source)}>{option.source.kind === 'next-month' ? `${nextName}’s ${potName(overspend.potId)} (moves no money)` : sourceLabel(option.source, option.leftPence)}</option>)}</select>

  // Still waiting, for information only: the month's rows that count once they're sorted.
  const waitingRows = transactionsWaiting(document).flatMap(group => group.rows.filter(row => monthOf(row.date) === month))
  const waitingPence = waitingRows.reduce((sum, row) => sum + row.amountPence, 0)
  const closedBy = record?.closedBy && document.household.adults.find(adult => adult.id === record.closedBy)?.name

  // The one line under the header: why it can't close yet, or what changed since it did.
  const notice = !ended ? <p className="close-notice">{name} ends on {dayDate(lastDayOf(month))}. You can close it from {dayDate(addDays(lastDayOf(month), 1))}.</p>
    : !plan.closedAt && readiness.toSort > 0 ? <p className="close-notice is-todo"><button type="button" className="text-button" onClick={onSort}>{plural(readiness.toSort, 'transaction')} to sort first<ChevronRight aria-hidden="true"/></button></p>
    : changed.length > 0 ? <p className="close-notice is-todo">Changed since closed · {changedText(document, plan)}</p>
    : null
  const action = !plan.closedAt ? <button type="button" className="primary-button" disabled={!readiness.canClose} onClick={close}>Close {name}</button>
    : changed.length > 0 ? <button type="button" className="primary-button" onClick={close}>Close again</button>
    : null

  return <div className="close-flow" id="month-close">
    <PageHeader title={`Close ${name}`} titleText={`Close ${name}`} monthLabel={formatMonth(month)}
      context={plan.closedAt ? `Closed ${dayOf(plan.closedAt)}${closedBy ? ` by ${closedBy}` : ''}` : undefined}
      actions={onOpenMonth && <button type="button" className="secondary-button" onClick={onOpenMonth}>Spending · {name}</button>}/>
    {copiedStatus}
    {notice}
    {summary && <MonthWent document={document} summary={summary}/>}

    {plan.overspends.length > 0 && <Section title="Cover what went over" count={plan.overspends.length}>
      <ol className="step-list close-covers" {...coverKeys.listProps}>{plan.overspends.map(overspend => {
        const caption = <>{potName(overspend.potId)} · {pounds(overspend.overPence)} over · cover from {coverFrom(overspend)}{overspend.cover.source.kind === 'next-month' && <> · Leaves {potName(overspend.potId)} {pounds(overspend.overPence)} short in {nextName}.</>}</>
        return overspend.cover.source.kind === 'next-month'
          ? <StepRow key={overspend.potId} stepKey={overspend.stepKey} mode="status" done name={stepText(overspend)} amountText={pounds(overspend.overPence)} caption={caption}/>
          : <StepRow key={overspend.potId} stepKey={overspend.stepKey} name={stepText(overspend)} amountPence={overspend.cover.amountPence} ticks={record?.coverTicks} onCopy={pence => void copy(pence)} caption={caption}
            onTick={(_, amountPence) => setDocument(current => setCoverTick(current, month, overspend.potId, amountPence, now()))} changedNote={tickedPence => <>Changed since moved: it was {pounds(tickedPence)}, it’s now {pounds(overspend.cover.amountPence)}.</>}/>
      })}</ol>
    </Section>}

    {plan.leftovers.length > 0 && <Section title="Money left stays in its pot">
      <ul className="close-left-lines" aria-label="Money left">{plan.leftovers.map(row => <li key={row.potId}>
        <span>{potName(row.potId)} {pounds(row.leftPence)} stays in {potName(row.potId)}</span>
        <button type="button" className="text-button" aria-label={`Change: move money out of ${potName(row.potId)}`} onClick={() => setMoving(row)}>Change</button>
        {row.flag && <p className="close-flag">{potName(row.potId)} has built up {pounds(row.builtUpPence)}, more than {pounds(row.flag.limitPence)} ({row.flag.limitPence / row.plannedPence}× its {pounds(row.plannedPence)} monthly plan). <button type="button" className="text-button" onClick={() => setMoving(row)}>Move {pounds(row.flag.movePence)}…</button> <button type="button" className="text-button" onClick={() => setDocument(current => keepBuiltUp(current, row.potId, row.builtUpPence))}>Keep it</button></p>}
      </li>)}</ul>
    </Section>}

    {!plan.overspends.length && !plan.leftovers.length && <p className="close-none">No pot went over in {name}, and none has money left.</p>}

    {waitingRows.length > 0 && <p className="close-waiting">{waitingRows.length} waiting · {signedPounds(waitingPence)} · counts in {name} once {waitingRows.length === 1 ? 'it’s' : 'they’re'} sorted</p>}

    {action && <div className="close-action">{action}</div>}
    {moving && <MoveBuiltUp potName={potName(moving.potId)} suggested={moving.flag?.movePence ?? moving.leftPence} onClose={() => setMoving(null)} onSave={pence => { setDocument(current => moveBuiltUp(current, moving.potId, pence, now())); setMoving(null) }}/>}
  </div>
}

/** "Change" on money left: record money moved out of the pot; the move itself happens in the bank. */
function MoveBuiltUp({ potName, suggested, onSave, onClose }: { potName: string; suggested: number; onSave: (pence: number) => void; onClose: () => void }) {
  const formId = useId()
  const [value, setValue] = useState((suggested / 100).toFixed(2))
  const [error, setError] = useState('')
  return <Sheet title={`Move money out of ${potName}`} size="sm" onClose={onClose} footer={<>
    <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
    <button type="submit" form={formId} className="primary-button">Record the move</button>
  </>}>
    <form id={formId} className="spending-form" noValidate onSubmit={event => { event.preventDefault(); const pence = parsePence(value); if (pence === null || pence <= 0) { setError('Enter an amount, like 100.00.'); return } onSave(pence) }}>
      <p className="spending-facts">Money left stays in {potName} unless you move it. Move it in your banking app, then record it here.</p>
      <div className="spending-field-wrap"><label className="spending-field">Amount moved<input inputMode="decimal" value={value} data-autofocus onChange={event => setValue(event.target.value)} aria-invalid={!!error || undefined} aria-describedby={error ? 'move-built-up-error' : undefined}/></label>{error && <span id="move-built-up-error" className="input-error spending-field-error">{error}</span>}</div>
    </form>
  </Sheet>
}
