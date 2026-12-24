import { Fragment, useState } from 'react'
import { flushSync } from 'react-dom'
import { Check } from 'lucide-react'
import { bankMakesStep, bankName, isStaleStep, movedApart } from '../domain/bankMakes'
import { isFromBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { alreadyCovered, copyPenceOf, stepOpen } from '../domain/paydayFlow'
import type { PaydayPerson, PaydayStepLine } from '../domain/sectionsModel'
import { purposeOf } from '../domain/transfersRun'
import { contentIcon, useStepCopy } from '../components/ui'
import { motionAllowed } from '../components/ui/motion'
import { list } from '../formatting/list'
import { monthName } from '../formatting/month'
import { timeWhen } from '../formatting/time'
import type { BankCheck } from '../state/useBankCheck'
import { movedText, partMovedText, planOnlyText } from './bankText'
import { shortAccountLabels } from './budgetLabels'
import { movePence, moveTo, nettingText, waitsText } from './paydayText'
import { pounds } from './spendingFormat'

/** How long Sent it shows that it's sent before the next move arrives. */
export const SENT_MS = 450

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
  const when = timeWhen(ticked!.at, today)
  return ticked!.confirmedLater ? `Confirmed later · ${when}` : `${kind === 'send' ? 'Sent' : 'Moved'} ${when}`
}

/**
 * One of your moves, full screen: the amount, where it goes and what it's for, then Copy and Sent it, or when it was sent.
 * One the bank shows is ticked by it, so Copy is followed by Next.
 */
export function TransferMove({ document, month, today, step, people, last, check, onSent, onLeave, onUndo, onNext, onSkip, onBack }: {
  document: BudgetDocument
  month: string
  today: string
  step: PaydayStepLine
  /** Everyone's steps this month, for the amounts a move waits on. */
  people: readonly PaydayPerson[]
  last: boolean
  check: BankCheck
  /** Sent it, or Got it on a move already covered. */
  onSent: () => void
  /** Leaves it at what the bank shows was moved. */
  onLeave: () => void
  onUndo: () => void
  /** On from a sent move. */
  onNext: () => void
  /** On without recording anything. */
  onSkip: () => void
  /** None on the first move. */
  onBack?: () => void
}) {
  const { copy } = useStepCopy()
  // The button says it's sent for a moment, then the next move arrives. With reduced motion the press acts at once.
  const [sending, setSending] = useState(false)
  const pressSent = () => {
    if (!motionAllowed()) return onSent()
    if (sending) return
    setSending(true)
    // In one commit: outside a press React would paint the sent move for a frame before the next one.
    window.setTimeout(() => flushSync(() => { setSending(false); onSent() }), SENT_MS)
  }
  const [copied, setCopied] = useState('')
  const name = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Person'
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const open = stepOpen(step)
  // Sent, and the plan has since come down: it leads with what went, and nothing asks for it again.
  const covered = alreadyCovered(step)
  const byBank = open && !covered && bankMakesStep(document, step), planOnly = open && isStaleStep(document, step, check.stale)
  const part = byBank && step.changedFrom !== undefined, apart = movedApart(document, step, check.moved(month)), fromBank = !!step.ticked && isFromBank(step.ticked)
  const pence = planOnly ? step.amount : apart?.pence ?? movePence(step)
  const made = step.kind === 'send' ? 'sent' : 'moved'
  const lead = !open ? apart || fromBank ? movedText(timeWhen(apart?.at ?? step.ticked!.at, today), step, apart) : madeText(step, today) : planOnly ? 'Planned' : covered ? `Already ${made}` : step.kind === 'send' ? 'Send' : 'Move'
  const facts = [
    ['From', step.from ? labels.get(step.from) ?? 'Account' : 'Your pay account'],
    ['What it’s for', purposeText(document, month, step, name)],
    ['Waiting for', open && !covered ? list(waitsText(step, people, personId => `${name(personId)}’s`)) : ''],
    ['Changed', covered ? `${pounds(copyPenceOf(step))} less is needed now` : part ? partMovedText(step) : step.changedFrom !== undefined ? `${pounds(step.changedFrom)} already ${made}` : ''],
    ['Ticked', byBank ? `When ${bankName(document, step.to)} shows it` : ''],
  ].filter(([, value]) => value)
  return <>
    <div className="funnel-card card">
      <h1 tabIndex={-1}><span className="supporting">{lead}</span>{' '}<span className="funnel-amount">{pounds(pence)}</span>{' '}<span className="funnel-to">to {moveTo(document, step)}</span></h1>
      <dl className="funnel-route">{facts.map(([term, value]) => <Fragment key={term}><dt>{term}</dt><dd>{value}</dd></Fragment>)}</dl>
      {planOnly && <p className="supporting">{planOnlyText({ line: check.lineFor(step.to) ?? check.line }, 1)}</p>}
      {open && !covered && !planOnly && <>
        <button type="button" className="button button--outline" onClick={() => void copy(pence, false).then(done => setCopied(done ? `${pounds(pence)} copied` : 'Couldn’t copy'))}>Copy {pounds(pence)}</button>
        <p className="supporting" aria-live="polite">{copied}</p>
      </>}
    </div>
    <div className="funnel-actions">
      {open && !byBank ? <button type="button" className={sending ? 'button button--primary is-sent' : 'button button--primary'} onClick={pressSent}>{sending ? <><Check {...contentIcon}/>{step.kind === 'send' ? 'Sent' : 'Moved'}</> : covered ? 'Got it' : 'Sent it'}</button> : <button type="button" className="button button--primary" onClick={onNext}>Next</button>}
      {(onBack || part || !covered && !byBank && !fromBank) && <span className="row">
        {onBack ? <button type="button" className="button button--quiet" onClick={onBack}>Back</button> : <span/>}
        {part ? !planOnly && <button type="button" className="button button--quiet" onClick={onLeave}>Leave it at {pounds(step.changedFrom!)}</button> : covered || byBank || fromBank ? null : open ? <button type="button" className="button button--quiet" onClick={onSkip}>{last ? 'Skip to the end' : 'Skip for now'}</button> : <button type="button" className="button button--quiet" onClick={onUndo}>Undo</button>}
      </span>}
    </div>
  </>
}
