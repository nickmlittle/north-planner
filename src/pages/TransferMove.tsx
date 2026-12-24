import { Fragment, useState, type ComponentProps } from 'react'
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
 * One move, full screen: the amount, where it goes and what's known about it, then Copy and Sent it, or when it was sent.
 * With no `onSent` there's nothing to tick, because the bank does it or can't be asked: the way on is Next.
 */
export function MoveScreen({ lead, pence, to, facts, kind, state, last, planOnly, leave, settled, onSent, onLeave, onUndo, onNext, onSkip, onBack }: {
  /** "Send", "Already sent", "Planned" or "Sent 09:41". */
  lead: string
  /** None while it rests on a bank that can't be asked. */
  pence?: number
  /** "Monzo Joint". */
  to: string
  /** Each with its term; the empty ones are left out. */
  facts: ReadonlyArray<readonly [term: string, value: string | undefined]>
  kind: 'send' | 'move'
  /** Still to make, sent with less needed now, or made. */
  state: 'open' | 'covered' | 'made'
  last: boolean
  /** Why there's no Copy: "Can’t reach Monzo, last checked 09:12." */
  planOnly?: string
  /** "Leave it at £630.00", on one the bank made part of. */
  leave?: string
  /** False while a press can only be meant for the screen before (`useScreenChange`). Copy never waits. */
  settled: () => boolean
  /** Sent it, or Got it on a move already covered. */
  onSent?: () => void
  /** Leaves it at what the bank shows was moved. */
  onLeave?: () => void
  /** None on one the bank made. */
  onUndo?: () => void
  /** On from a sent move, or one there's nothing to tick on. */
  onNext: () => void
  /** On without recording anything. */
  onSkip: () => void
  /** None on the first move. */
  onBack?: () => void
}) {
  const { copy } = useStepCopy()
  // The button says it's sent for a moment, then the next move arrives. With reduced motion the press acts at once.
  const [sending, setSending] = useState(false)
  /** Asked at the press: by the time Sent has shown, a double tap would pass for a press of its own. */
  const press = (run?: () => void) => () => { if (!sending && settled()) run?.() }
  const pressSent = press(() => {
    if (!motionAllowed()) return onSent?.()
    setSending(true)
    // In one commit: outside a press React would paint the sent move for a frame before the next one.
    // The screen can have changed meanwhile, on another device or at the bank: then it isn't what was pressed.
    window.setTimeout(() => flushSync(() => { setSending(false); if (settled()) onSent?.() }), SENT_MS)
  })
  const [copied, setCopied] = useState('')
  const verb = kind === 'send' ? 'Send' : 'Move', quiet = leave ? { label: leave, run: onLeave }
    : state === 'open' ? onSent && { label: last ? 'Skip to the end' : 'Skip for now', run: onSkip }
    : state === 'made' ? onUndo && { label: 'Undo', run: onUndo } : undefined
  return <>
    {/* Back is the way out of the move, so it sits above it; its space is kept on the first move, where there's none. */}
    <div className="funnel-back">{onBack && <button type="button" className="button button--quiet" onClick={press(onBack)}>Back</button>}</div>
    <div className="funnel-card card">
      <h1 tabIndex={-1}><span className="supporting">{lead}</span>{' '}{pence !== undefined && <><span className="funnel-amount">{pounds(pence)}</span>{' '}</>}<span className="funnel-to">{pence === undefined ? `${verb} to` : 'to'} {to}</span></h1>
      <dl className="funnel-route">{facts.filter(([, value]) => value).map(([term, value]) => <Fragment key={term}><dt>{term}</dt><dd>{value}</dd></Fragment>)}</dl>
      {planOnly && <p className="supporting">{planOnly}</p>}
      {state === 'open' && !planOnly && pence !== undefined && <>
        <button type="button" className="button button--outline" onClick={() => void copy(pence, false).then(done => setCopied(done ? `${pounds(pence)} copied` : 'Couldn’t copy'))}>Copy {pounds(pence)}</button>
        <p className="supporting" aria-live="polite">{copied}</p>
      </>}
    </div>
    <div className="funnel-actions">
      {state !== 'made' && onSent ? <button type="button" className={sending ? 'button button--primary is-sent' : 'button button--primary'} onClick={pressSent}>{sending ? <><Check {...contentIcon}/>{kind === 'send' ? 'Sent' : 'Moved'}</> : state === 'covered' ? 'Got it' : 'Sent it'}</button> : <button type="button" className="button button--primary" onClick={press(onNext)}>Next</button>}
      {quiet && <button type="button" className="button button--quiet" onClick={press(quiet.run)}>{quiet.label}</button>}
    </div>
  </>
}

/** One of your usual moves: what it's for and what it waits on. One the bank shows is ticked by it. */
export function TransferMove({ document, month, today, step, people, check, onSent, onLeave, onUndo, ...rest }: {
  document: BudgetDocument
  month: string
  today: string
  step: PaydayStepLine
  /** Everyone's steps this month, for the amounts a move waits on. */
  people: readonly PaydayPerson[]
  check: BankCheck
} & Pick<ComponentProps<typeof MoveScreen>, 'last' | 'settled' | 'onSent' | 'onLeave' | 'onUndo' | 'onNext' | 'onSkip' | 'onBack'>) {
  const name = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Person'
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const open = stepOpen(step)
  // Sent, and the plan has since come down: it leads with what went, and nothing asks for it again.
  const covered = alreadyCovered(step)
  const byBank = open && !covered && bankMakesStep(document, step), planOnly = open && isStaleStep(document, step, check.stale)
  const part = byBank && step.changedFrom !== undefined, apart = movedApart(document, step, check.moved(month)), fromBank = !!step.ticked && isFromBank(step.ticked)
  const made = step.kind === 'send' ? 'sent' : 'moved'
  return <MoveScreen {...rest} kind={step.kind} state={!open ? 'made' : covered ? 'covered' : 'open'} pence={planOnly ? step.amount : apart?.pence ?? movePence(step)} to={moveTo(document, step)}
    lead={!open ? apart || fromBank ? movedText(timeWhen(apart?.at ?? step.ticked!.at, today), step, apart) : madeText(step, today) : planOnly ? 'Planned' : covered ? `Already ${made}` : step.kind === 'send' ? 'Send' : 'Move'}
    facts={[
      ['From', step.from ? labels.get(step.from) ?? 'Account' : 'Your pay account'],
      ['What it’s for', purposeText(document, month, step, name)],
      ['Waiting for', open && !covered ? list(waitsText(step, people, personId => `${name(personId)}’s`)) : ''],
      ['Changed', covered ? `${pounds(copyPenceOf(step))} less is needed now` : part ? partMovedText(step) : step.changedFrom !== undefined ? `${pounds(step.changedFrom)} already ${made}` : ''],
      ['Ticked', byBank ? `When ${bankName(document, step.to)} shows it` : ''],
    ]}
    planOnly={planOnly ? planOnlyText({ line: check.lineFor(step.to) ?? check.line }, 1) : undefined}
    leave={part && !planOnly ? `Leave it at ${pounds(step.changedFrom!)}` : undefined}
    onSent={byBank ? undefined : onSent} onLeave={onLeave} onUndo={fromBank ? undefined : onUndo}/>
}
