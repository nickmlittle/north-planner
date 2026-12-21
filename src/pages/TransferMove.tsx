import { Fragment, useState } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { copyPenceOf, stepOpen } from '../domain/paydayFlow'
import type { PaydayPerson, PaydayStepLine } from '../domain/sectionsModel'
import { alreadyCovered, purposeOf } from '../domain/transfersRun'
import { useStepCopy } from '../components/ui'
import { list } from '../formatting/list'
import { monthName } from '../formatting/month'
import { shortAccountLabels } from './budgetLabels'
import { nettingText, waitsText, whenOf } from './paydayText'
import { pounds } from './spendingFormat'

/** What the move is for: the netting, your share, or the items it pays for ("Charity, Road tax and 2 more"). */
function purposeText(document: BudgetDocument, month: string, step: PaydayStepLine, name: (personId: string) => string): string | undefined {
  const netted = nettingText(step, name, true)
  if (netted) return netted
  const purpose = purposeOf(document, month, step)
  if (!purpose) return undefined
  if (purpose.kind === 'share') return `Your share of the household’s ${monthName(month)}`
  const { names } = purpose
  return names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : list(names)
}

/** "Sent 09:41". A tick answered for later doesn't know when it was sent. */
function madeText({ kind, ticked }: PaydayStepLine, today: string) {
  const when = whenOf(ticked!.at, today)
  return ticked!.confirmedLater ? `Confirmed later · ${when}` : `${kind === 'send' ? 'Sent' : 'Moved'} ${when}`
}

/** One of your moves, full screen: the amount, where it goes and what it's for, then Copy and Sent it, or when it was sent. */
export function TransferMove({ document, month, today, step, people, last, onSent, onUndo, onNext, onSkip, onBack }: {
  document: BudgetDocument
  month: string
  today: string
  step: PaydayStepLine
  /** Everyone's steps this month, for the amounts a move waits on. */
  people: readonly PaydayPerson[]
  last: boolean
  /** Sent it, or Got it on a move already covered. */
  onSent: () => void
  onUndo: () => void
  /** On from a sent move. */
  onNext: () => void
  /** On without recording anything. */
  onSkip: () => void
  /** None on the first move. */
  onBack?: () => void
}) {
  const { copy } = useStepCopy()
  const [copied, setCopied] = useState('')
  const name = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Person'
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const open = stepOpen(step)
  // Sent, and the plan has since come down: it leads with what went, and nothing asks for it again.
  const covered = alreadyCovered(step)
  const pence = covered ? step.changedFrom! : copyPenceOf(step)
  const made = step.kind === 'send' ? 'sent' : 'moved'
  const lead = !open ? madeText(step, today) : covered ? `Already ${made}` : step.kind === 'send' ? 'Send' : 'Move'
  const to = step.kind === 'move' ? `your ${document.budget.pots.find(pot => pot.id === step.to)?.name ?? 'Pot'}` : step.netting ? name(step.netting.personId) : labels.get(step.to) ?? 'Account'
  const facts = [
    ['From', step.from ? labels.get(step.from) ?? 'Account' : 'Your pay account'],
    ['What it’s for', purposeText(document, month, step, name)],
    ['Waiting for', open && !covered ? list(waitsText(step, people, personId => `${name(personId)}’s`)) : ''],
    ['Changed', covered ? `${pounds(copyPenceOf(step))} less is needed now` : step.changedFrom !== undefined ? `${pounds(step.changedFrom)} already ${made}` : ''],
  ].filter(([, value]) => value)
  return <>
    <div className="funnel-card card">
      <h1 tabIndex={-1}><span className="supporting">{lead}</span>{' '}<span className="funnel-amount">{pounds(pence)}</span>{' '}<span className="funnel-to">to {to}</span></h1>
      <dl className="funnel-route">{facts.map(([term, value]) => <Fragment key={term}><dt>{term}</dt><dd>{value}</dd></Fragment>)}</dl>
      {open && !covered && <>
        <button type="button" className="button button--outline" onClick={() => void copy(pence, false).then(done => setCopied(done ? `${pounds(pence)} copied` : 'Couldn’t copy'))}>Copy {pounds(pence)}</button>
        <p className="supporting" aria-live="polite">{copied}</p>
      </>}
    </div>
    <div className="funnel-actions">
      {open ? <button type="button" className="button button--primary" onClick={onSent}>{covered ? 'Got it' : 'Sent it'}</button> : <button type="button" className="button button--primary" onClick={onNext}>Next</button>}
      {(onBack || !covered) && <span className="row">
        {onBack ? <button type="button" className="button button--quiet" onClick={onBack}>Back</button> : <span/>}
        {covered ? null : open ? <button type="button" className="button button--quiet" onClick={onSkip}>{last ? 'Skip to the end' : 'Skip for now'}</button> : <button type="button" className="button button--quiet" onClick={onUndo}>Undo</button>}
      </span>}
    </div>
  </>
}
