import { Fragment, useState } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { copyPenceOf, needsLess, stepOpen } from '../domain/paydayFlow'
import type { PaydayPerson, PaydayStepLine } from '../domain/sectionsModel'
import { purposeOf } from '../domain/transfersRun'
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
export function TransferMove({ document, month, today, step, people, last, onSent, onUndo, onNext, onBack }: {
  document: BudgetDocument
  month: string
  today: string
  step: PaydayStepLine
  /** Everyone's steps this month, for the amounts a move waits on. */
  people: readonly PaydayPerson[]
  last: boolean
  onSent: () => void
  onUndo: () => void
  /** Next, or Skip: on without recording anything. */
  onNext: () => void
  /** None on the first move. */
  onBack?: () => void
}) {
  const { copy } = useStepCopy()
  const [copied, setCopied] = useState('')
  const name = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Person'
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const open = stepOpen(step)
  // Sent, and the plan has since come down: it leads with what went, and nothing asks for it again.
  const less = needsLess(step)
  const pence = less ? step.changedFrom! : copyPenceOf(step)
  const lead = !open ? madeText(step, today) : step.kind === 'send' ? less ? 'Already sent' : 'Send' : less ? 'Already moved' : 'Move'
  const to = step.kind === 'move' ? `your ${document.budget.pots.find(pot => pot.id === step.to)?.name ?? 'Pot'}` : step.netting ? name(step.netting.personId) : labels.get(step.to) ?? 'Account'
  const facts = [
    ['From', step.from ? labels.get(step.from) ?? 'Account' : 'Your pay account'],
    ['What it’s for', purposeText(document, month, step, name)],
    ['Waiting for', open && !less ? list(waitsText(step, people, personId => `${name(personId)}’s`)) : ''],
    ['Changed', less ? `${pounds(copyPenceOf(step))} less is needed now` : step.changedFrom !== undefined ? `${pounds(step.changedFrom)} already sent` : ''],
  ].filter(([, value]) => value)
  return <>
    <div className="funnel-card card">
      <h1 tabIndex={-1}><span className="supporting">{lead}</span>{' '}<span className="funnel-amount">{pounds(pence)}</span>{' '}<span className="funnel-to">to {to}</span></h1>
      <dl className="funnel-route">{facts.map(([term, value]) => <Fragment key={term}><dt>{term}</dt><dd>{value}</dd></Fragment>)}</dl>
      {open && !less && <>
        <button type="button" className="button button--outline" onClick={() => void copy(pence, false).then(done => setCopied(done ? `${pounds(pence)} copied` : 'Couldn’t copy'))}>Copy {pounds(pence)}</button>
        <p className="supporting" aria-live="polite">{copied}</p>
      </>}
    </div>
    <div className="funnel-actions">
      {open ? <button type="button" className="button button--primary" onClick={onSent}>Sent it</button> : <button type="button" className="button button--primary" onClick={onNext}>Next</button>}
      <span className="row">
        {onBack ? <button type="button" className="button button--quiet" onClick={onBack}>Back</button> : <span/>}
        {open ? <button type="button" className="button button--quiet" onClick={onNext}>{last ? 'Skip to the end' : 'Skip for now'}</button> : <button type="button" className="button button--quiet" onClick={onUndo}>Undo</button>}
      </span>
    </div>
  </>
}
