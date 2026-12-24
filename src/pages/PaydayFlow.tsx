import { useEffect, useId, useRef, useState, type Dispatch, type MouseEvent, type ReactNode, type SetStateAction } from 'react'
import { Check, ChevronDown, CircleAlert } from 'lucide-react'
import { bankMakesStep, isStaleStep, movedApart } from '../domain/bankMakes'
import { isFromBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetImpact } from '../domain/budgetImpact'
import { localDate, shiftMonth } from '../domain/cardTracker'
import { liveOn } from '../domain/liveOn'
import { householdState } from '../domain/householdState'
import { paydayArrivals } from '../domain/paydayCard'
import { alreadyCovered, copyPenceOf, fundedSummary, monthFundedState, nextStepOf, paydayChanges, paySitting, stepGroups, stepOpen, stepState, toMake, type PaydayChanges, type StepGroup } from '../domain/paydayFlow'
import { paydayMonths, planState, type PaydayPerson, type PaydayStepLine } from '../domain/sectionsModel'
import { canBeNorths } from '../domain/paydayMoves'
import { HOUSEHOLD } from '../domain/personTransfers'
import { restoreStepTick, setStepTick, tickedOnLinked } from '../domain/transferTicks'
import { tickSteps } from '../domain/transfersRun'
import { noting, undoing, type Press } from '../domain/undo'
import type { NeedsReviewReason } from '../domain/personTransfers'
import { contentIcon, EmptyState, MoveStep, PageHeader, useMobilePresentation, useStepCopy } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import { longDay, longDayDate } from '../formatting/date'
import { formatMonth, monthName, nearMonth } from '../formatting/month'
import { timeWhen } from '../formatting/time'
import { useBankCheck } from '../state/useBankCheck'
import { rememberPaydaySender, usePaydaySender, useViewerPerson } from '../state/transferPerson'
import type { AppTarget } from '../state/targets'
import { useMonthBudget } from './budget/useMonthBudget'
import { movedText, partMovedText, stepsLine } from './bankText'
import { ChangeRows } from './ChangeRows'
import { PayCameIn } from './PayCameIn'
import { MonthHeading } from './MonthHeading'
import { planChangeRows } from './planRows'
import { copyText } from './copyHint'
import { isNorths, useListSettled } from './moveListWords'
import { PaydayNorthRow } from './NorthPaydayParts'
import { CHANGED_SINCE, madeUndo } from './placing'
import { useAskedAgain, useOthersChanges } from './onePress'
import { movePence, nettingText, waitsText } from './paydayText'
import { plural, pounds } from './spendingFormat'
import { useSharedEditing } from '../state/sharedEditing'
import { useHeldMonth } from './useHeldMoves'
import { paydayMove, useMarksTicks, useNorthPayday } from './useNorthPayday'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  /** Whose steps to open on (Home's task names them); otherwise this device's person. */
  person?: string | null
  onMonthChange: (month: string) => void
  /** The exception line's Plan, and Next: check pots. */
  onOpenTarget?: (target: AppTarget) => void
  onEditIncome?: () => void
  /** A Plan edit's "View affected Payday steps". */
  affectedTransfers?: BudgetImpact | null
  today?: string
}

const list = (values: string[]) => values.length < 2 ? values.join('') : `${values.slice(0, -1).join(', ')} and ${values.at(-1)}`

function reviewReasonText(reason: NeedsReviewReason) {
  if (reason === 'unavailable') return 'Can’t work out this account. Check it before moving money.'
  if (reason === 'missing-pot-owner') return 'Assign an account owner to decide who moves money into its pots.'
  return 'Some items here can’t be funded yet.'
}

/**
 * Payday: one card with every move. Yours first, each with its own Copy and Sent it and the next amount already copied;
 * a move the bank shows is ticked by it, so it has only Copy, and one North has under way has neither (Do my transfers offers those);
 * the other person as one line; then the moves out of each joint account, dashed until the money they need has arrived.
 * Once every move is ticked the card is the month's receipt, with Check your pots and each person's moves folded.
 */
export function PaydayFlow({ document, setDocument, month, person: routePerson, onMonthChange, onOpenTarget, onEditIncome, affectedTransfers, today = localDate() }: Props) {
  const budget = useMonthBudget(document, month)
  const { adults, shortLabels, transfers, unfundedItems, instructions, personPlans, transferAccounts } = budget
  const ids = adults.map(adult => adult.id)
  const signedIn = useSharedEditing()?.adultId
  const mobile = useMobilePresentation()
  const device = useViewerPerson(ids)
  // A desk with no device person asks "Who's sending?" and remembers it on this computer; "Not you?" asks again.
  const desk = device === 'both' && ids.length > 1
  const storedSender = usePaydaySender()
  const sender = desk && storedSender && ids.includes(storedSender) ? storedSender : undefined
  /** Whoever is at this device: its person, or the desk's sender. Their steps are "your", and their ticks are theirs. */
  const deviceId = device === 'both' ? sender : device
  const { state, hold } = useHeldMonth(document, month, today)
  const check = useBankCheck(document, today, { asks: true }), moved = check.moved(month)
  const apartOf = (step: PaydayStepLine) => movedApart(document, step, moved)
  const name = (personId: string) => adults.find(adult => adult.id === personId)?.name ?? 'Person'
  const label = (accountId: string) => shortLabels.get(accountId) ?? 'Account'
  const potName = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'Pot'
  // Whose sitting this is: at a desk, who's sending; else Home's task names them, else this device's person.
  const withSteps = state.people.filter(row => row.steps.length)
  const viewer = desk ? sender : [routePerson, deviceId].find(id => id && ids.includes(id)) ?? ids[0]
  const mine = state.people.find(row => row.person === viewer)
  const you = !!viewer && viewer === deviceId
  // One live month: steps behind us stay unticked, never offered as the next send.
  const behind = paydayMonths(document, today).older.filter(row => row.month === month && (row.person === viewer || row.person === HOUSEHOLD))
  const behindIds = new Set(behind.flatMap(row => row.steps.map(step => step.id)))
  const { copy, status: copyFailed } = useStepCopy()
  const { show: showToast, toast } = useToast()

  // The other person may be ticking these at the same time.
  const { own, waits } = useOthersChanges([...state.people.flatMap(row => row.steps), ...state.joint.steps].map(step => ({ id: step.id, state: stepState(step) })), month)
  const again = useAskedAgain()
  const guard = (event: MouseEvent) => { const button = (event.target as Element).closest('button'); if (button && waits(button, event.detail > 0)) event.stopPropagation() }

  const ownerOf = (step: PaydayStepLine) => step.id.split(':')[0]!
  /** "Send" only for sends: a move inside your own account is "Move to your Spending". */
  const potOf = (step: PaydayStepLine) => ownerOf(step) === HOUSEHOLD ? potName(step.to) : `${ownerOf(step) === deviceId ? 'your' : `${name(ownerOf(step))}’s`} ${potName(step.to)}`
  const stepName = (step: PaydayStepLine) => step.kind === 'move' ? `Move to ${potOf(step)}` : `Send to ${step.netting ? name(step.netting.personId) : label(step.to)}`
  const ownSteps = mine?.steps ?? []
  // Nothing is on screen until someone is sending.
  hold(viewer ? [...ownSteps, ...state.joint.steps].map(step => step.id) : [])
  // Only what North has under way is asked about here, so nobody makes one of them again by hand.
  const north = useNorthPayday(document, month, today, check, HOUSEHOLD, [...state.people.flatMap(row => row.steps), ...state.joint.steps].filter(step => canBeNorths(document, step)).map(step => paydayMove(document, step, check, true))), listSettled = useListSettled(north.list, []), marks = useMarksTicks()
  /** It may be on its way, or North can't say yet. */
  const isTaken = (step: PaydayStepLine) => isNorths(north.of(step.id)) || !!north.list.unread && toMake(step) && canBeNorths(document, step)
  // Nobody's run until someone is sending: Start never copies someone else's step, nor one with nothing left to send.
  const run = viewer ? [...ownSteps, ...state.joint.ready ? state.joint.steps : []].filter(step => !behindIds.has(step.id) && !isTaken(step) && !alreadyCovered(step) && !isStaleStep(document, step, check.stale)) : []
  const next = nextStepOf(run)
  /** What the clipboard holds, and the step it was copied for. */
  const [copied, setCopied] = useState<{ id: string; pence: number } | null>(null)
  const lastCopy = useRef(0)
  /** Says a step is copied once `write` has done it, unless another was asked for since. */
  const saidCopied = async (step: PaydayStepLine, write: Promise<boolean>) => {
    const asked = ++lastCopy.current
    const done = await write && asked === lastCopy.current
    if (done) own(() => setCopied({ id: step.id, pence: copyPenceOf(step) }))
    return done
  }
  const copyStep = (step: PaydayStepLine) => { setCopied(null); return saidCopied(step, copy(copyPenceOf(step), false)) }
  /** The press its toast is about, until that's undone. */
  const toasted = useRef<Press>(undefined)
  /** Sent it: ticks the step (recording who), copies the next in your run, and toasts with Undo. */
  const tick = (step: PaydayStepLine, amountPence: number | null) => {
    if (amountPence !== null && again.tail(step.id)) return
    const by = signedIn ?? deviceId ?? viewer ?? undefined
    const press: Press = {}, now = new Date()
    const tickIn = (current: BudgetDocument) => current.ticks?.[month]?.[step.id]
    own(() => setDocument(noting(press, current => amountPence === null ? setStepTick(current, month, step.id, null) : tickSteps(current, month, [{ id: step.id, amount: amountPence }], now, by).document)))
    // The plan dropped it in the same moment, so nothing was recorded.
    if (amountPence !== null && press.after && !tickIn(press.after)) return
    if (amountPence === null) again.undone()
    else again.sent(step.id)
    const takeBack = undoing(press, tickIn, (current, before) => restoreStepTick(current, month, step.id, tickIn(before)))
    const undo = { label: 'Undo', onClick: () => own(() => { toasted.current = undefined; again.undone(); if (!madeUndo(setDocument, takeBack)) showToast(CHANGED_SINCE) }) }
    toasted.current = press
    if (amountPence === null) { showToast(`${stepName(step)} unticked`, undo); return }
    showToast(`${stepName(step)} ticked`, undo)
    const following = nextStepOf(run, step.id)
    // Undo is there at once; that the next is copied is only said once it is.
    if (following) void copyStep(following).then(done => { if (done && toasted.current === press) showToast(`${stepName(step)} ticked. ${pounds(copyPenceOf(following))} copied for ${stepName(following)}`, undo) })
  }

  /** Leaves a move at what the bank shows: the step is done at the plan's amount, and no money is recorded. */
  const leave = (step: PaydayStepLine) => {
    if (again.tail(step.id)) return
    const press: Press = {}, now = new Date(), tickIn = (current: BudgetDocument) => current.ticks?.[month]?.[step.id]
    own(() => setDocument(noting(press, current => { const { document: next, ticked } = tickSteps(current, month, [{ id: step.id, amount: step.amount }], now, signedIn ?? deviceId ?? viewer ?? undefined); return marks ? tickedOnLinked(next, month, ticked) : next })))
    again.sent(step.id)
    const takeBack = undoing(press, tickIn, (current, before) => restoreStepTick(current, month, step.id, tickIn(before)))
    showToast(`${stepName(step)} left at ${pounds(step.changedFrom!)}`, { label: 'Undo', onClick: () => own(() => { again.undone(); if (!madeUndo(setDocument, takeBack)) showToast(CHANGED_SINCE) }) })
  }

  // The next amount is copied as the page opens, when the browser allows it; otherwise its Copy button is there. Only then:
  // someone else's change must never replace what's on the clipboard.
  const opened = useRef<string>(undefined)
  useEffect(() => {
    const opening = `${month}:${viewer ?? ''}`
    if (opened.current === opening) return
    opened.current = opening
    if (next && navigator.clipboard) void saidCopied(next, navigator.clipboard.writeText(copyText(copyPenceOf(next))).then(() => true, () => false))
  })

  const plan = planState(document, month, today)
  const hasSteps = transferAccounts.length > 0
  const funded = monthFundedState(state)
  const changes = paydayChanges(document, state, viewer)
  const sitting = ownSteps.some(step => step.ticked) && ownSteps.some(stepOpen)
  const changedFrom = new Map(changes.steps.map(row => [row.step.id, row.from]))
  const affected = affectedTransfers?.month === month ? affectedTransfers.accounts.map(account => account.accountId) : []

  const waitingText = (step: PaydayStepLine) => {
    const waits = waitsText(step, state.people, personId => personId === deviceId ? 'your' : `${name(personId)}’s`)
    return waits.length ? `Waiting for ${list(waits)}` : undefined
  }
  /** A ticked step's time, and who ticked a joint move. */
  const tickedText = (step: PaydayStepLine, joint: boolean) => {
    if (!step.ticked) return undefined
    const apart = apartOf(step)
    if (apart || isFromBank(step.ticked)) return movedText(timeWhen(apart?.at ?? step.ticked.at, today), step, apart)
    const when = timeWhen(step.ticked.at, today)
    if (step.ticked.confirmedLater) return `Confirmed later · ${step.ticked.by ? `${name(step.ticked.by)} · ` : ''}${when}`
    if (joint) return `${step.ticked.by ? name(step.ticked.by) : 'Ticked'} · ${when}`
    return `${step.kind === 'send' ? 'Sent' : 'Moved'} ${when}${step.ticked.by && step.ticked.by !== ownerOf(step) ? ` · ticked by ${name(step.ticked.by)}` : ''}`
  }
  /** The bank would tick it, and can't be asked: only the plan's amount is given. */
  const isPlanOnly = (step: PaydayStepLine) => stepOpen(step) && isStaleStep(document, step, check.stale)
  /** "Send £1,400.00 to Monzo Joint". One the plan has raised since asks for the rest, "Send £50.00 more to Monzo Joint"; one it has lowered asks for nothing, "Already sent £1,400.00 to Monzo Joint". */
  const stepText = (step: PaydayStepLine) => {
    const to = step.kind === 'move' ? potName(step.to) : step.netting ? name(step.netting.personId) : label(step.to)
    const verb = alreadyCovered(step) ? step.kind === 'send' ? 'Already sent' : 'Already moved' : step.kind === 'send' ? 'Send' : 'Move'
    if (isPlanOnly(step)) return `${pounds(step.amount)} to ${to}`
    return `${verb} ${pounds(apartOf(step)?.pence ?? movePence(step))}${step.changedFrom !== undefined && !alreadyCovered(step) ? ' more' : ''} to ${to}`
  }
  /** One move: Copy and Sent it until it's made, then when it was and Undo. Early is before the money it needs has arrived. */
  const stepRow = (step: PaydayStepLine, joint = false) => {
    const was = changedFrom.get(step.id), open = stepOpen(step), covered = alreadyCovered(step), early = open && !covered && !!step.waitingOn?.length
    const byBank = bankMakesStep(document, step), part = byBank && open && step.changedFrom !== undefined && !covered
    const notes = [nettingText(step, name, ownerOf(step) === deviceId), !joint && early ? waitingText(step) : undefined, affected.includes(step.to) && step.kind === 'send' ? 'Changed by recent edit' : undefined,
      covered ? `${pounds(copyPenceOf(step))} less is needed now` : part ? partMovedText(step) : step.changedFrom !== undefined ? `Changed, ${pounds(step.changedFrom)} already sent` : was !== undefined && sitting && open ? `Changed, was ${pounds(was)}` : undefined]
    const move = north.of(step.id)
    if (isNorths(move)) return <PaydayNorthRow key={step.id} {...{ document, north, move }} text={`Move ${pounds(move.pence)} to ${potName(step.to)}`} settled={listSettled} onDone={() => {}}/>
    return <MoveStep key={step.id} stepId={step.id} text={stepText(step)} notes={notes} copyPence={copyPenceOf(step)} done={!open} state={tickedText(step, joint)} early={early} covered={covered} copied={copied?.id === step.id && copied.pence === copyPenceOf(step)} onCopy={() => void copyStep(step)} planOnly={isPlanOnly(step) || isTaken(step)} onSent={byBank && !covered ? undefined : () => tick(step, step.amount)} onUndo={step.ticked && isFromBank(step.ticked) ? undefined : () => tick(step, null)}
      leave={part ? `Leave it at ${pounds(step.changedFrom!)}` : undefined} onLeave={() => leave(step)}/>
  }
  const doneOf = (steps: readonly PaydayStepLine[]) => steps.filter(step => !stepOpen(step)).length
  const groupTitle = (group: StepGroup) => `${group.source === 'from' ? 'From ' : group.source === 'in' ? 'In ' : ''}${label(group.accountId)}`
  /** A person's moves. Only when their money leaves from more than one account is each named. */
  const personSteps = (row: PaydayPerson) => {
    const groups = stepGroups(row.steps), whose = row.person === deviceId ? 'Your' : `${name(row.person)}’s`
    return groups.map(group => { const line = stepsLine(document, group.steps, check); return <div key={group.key}>
      {groups.length > 1 ? <p className="pot-group">{groupTitle(group)}{line && <span className="supporting pot-group__line">{line}</span>}</p> : line && <p className="supporting">{line}</p>}
      <ol className="steps" aria-label={groups.length > 1 ? `${whose} moves, ${groupTitle(group).toLowerCase()}` : `${whose} payday moves`}>{group.steps.map(step => stepRow(step))}</ol>
    </div> })
  }

  // ——— Whose pay each row is, and when it arrives ———
  const arrivals = paydayArrivals(document, transfers, month, today)
  const payOf = (personId: string) => transfers.people.find(row => row.personId === personId)?.availablePence ?? 0
  const payTitle = (personId: string) => personId === deviceId ? 'Your pay' : `${name(personId)}’s pay`
  const payDate = (personId: string, paid = 'Paid') => { const arrival = arrivals.find(item => item.personId === personId); return arrival ? `${arrival.landed ? paid : 'Due'} ${longDay(arrival.date)}` : '' }
  const row = (id: string, title: string, figure: ReactNode, meta: ReactNode, children?: ReactNode, other = false) => <li key={id}><div className={`pay-row figure-row${other ? ' pay-row--other' : ''}`} role="group" aria-labelledby={`payday-row-${id}`}>
    <p className="pay-row__name" id={`payday-row-${id}`}>{title}</p>
    {figure && <p className="pay-row__figure">{figure}</p>}
    {meta && <p className="pay-row__meta supporting">{meta}</p>}
    {children && <div className="pay-row__body">{children}</div>}
  </div></li>

  const pay = mine && viewer ? paySitting(mine, payOf(viewer)) : undefined
  const mineRow = viewer && (() => {
    const landed = arrivals.find(item => item.personId === viewer)?.landed
    return row(viewer, payTitle(viewer),
      landed ? <span className="status status--item"><Check {...contentIcon}/>{pounds(payOf(viewer))} {liveOn(document.budget, viewer, month) ? 'to live on' : 'in'}</span> : <span className="pay-row__date">{payDate(viewer)}</span>,
      pay && `${pounds(pay.sent)} to send${pay.stays > 0 ? ` · ${pounds(pay.stays)} stays${pay.from ? ` in ${label(pay.from)}` : ''}` : pay.stays < 0 ? ` · ${pounds(-pay.stays)} more than the pay` : ''}`,
      mine?.steps.length ? <><p className="note step-count">{doneOf(mine.steps)} of {mine.steps.length} done</p>{personSteps(mine)}</> : <p className="note">{you ? 'Nothing for you to send this month.' : `${name(viewer)} has nothing to send this month.`}</p>)
  })()
  const othersRows = withSteps.filter(item => item.person !== viewer).map(item => row(item.person, payTitle(item.person), payDate(item.person), `${doneOf(item.steps)} of ${plural(item.steps.length, 'move')} made`, undefined, true))

  /** "Ready once your £2,223.22 and Ben's £1,796.27 are sent": what an account's joint moves wait for, once. */
  const jointWaitText = (group: StepGroup) => {
    const keys = [...new Set(group.steps.filter(stepOpen).flatMap(step => step.waitingOn ?? []))]
    const waits = keys.flatMap(key => state.people.flatMap(row => row.steps.filter(item => item.id === key).map(item => `${row.person === deviceId ? 'your' : `${name(row.person)}’s`} ${pounds(item.amount)}`)))
    return waits.length ? `Ready once ${list(waits)} ${waits.length === 1 ? 'is' : 'are'} sent` : undefined
  }
  const totalOf = (steps: readonly PaydayStepLine[]) => steps.reduce((sum, step) => sum + (apartOf(step)?.pence ?? step.amount), 0)
  const jointRows = stepGroups(state.joint.steps).map(group => {
    const lost = group.steps.some(isPlanOnly), wait = lost ? undefined : jointWaitText(group), made = doneOf(group.steps)
    return row(`joint-${group.key}`, `From ${label(group.accountId)}`, pounds(totalOf(group.steps)), wait ?? stepsLine(document, group.steps, check), <>
      {(!wait || made > 0) && <p className="note step-count">{made} of {group.steps.length} done</p>}
      <ol className="steps" aria-label={`Moves from ${label(group.accountId)}`}>{group.steps.map(step => stepRow(step, true))}</ol>
    </>)
  })

  // Check your pots, until this device's person's pots are checked since payday (Home's own task reads `potChecks`).
  const home = funded ? householdState(document, today, device) : null
  const checkTask = home && [...home.tasks, ...home.upcoming].find(task => task.kind === 'check-pots' && (!deviceId || task.owner.kind === 'person' && task.owner.personId === deviceId))

  // ——— Once every move is made: the receipt ———
  const summary = fundedSummary(state)
  const receipt = () => <ul className="payday-card card">
    <li><div className="pay-row pay-row--outcome figure-row" role="group" aria-labelledby="payday-funded">
      <p className="pay-row__name status" id="payday-funded"><Check {...contentIcon}/>{monthName(month)} is funded</p>
      <p className="pay-row__meta supporting">{summary.count === 1 ? 'The one move is made' : `All ${summary.count} moves are made`}{summary.confirmedLater > 0 && ` · ${summary.confirmedLater} confirmed later`}</p>
      {checkTask && onOpenTarget && <div className="pay-row__body"><button type="button" className="button button--primary" onClick={() => onOpenTarget({ flow: 'check', ...checkTask.owner.kind === 'person' ? { person: checkTask.owner.personId } : {} })}>Check your pots</button></div>}
    </div></li>
    {[...withSteps].sort((a, b) => Number(b.person === viewer) - Number(a.person === viewer)).map(item => row(item.person, payTitle(item.person),
      item.person === deviceId ? <>{pounds(payOf(item.person))}{payDate(item.person) && <span className="pay-row__date"> · {payDate(item.person)}</span>}</> : <span className="pay-row__date">{payDate(item.person)}</span>, undefined,
      <Fold label={`${item.person === deviceId ? 'Your' : `${name(item.person)}’s`} ${plural(item.steps.length, 'move')}`}>{personSteps(item)}</Fold>))}
    {state.joint.steps.length > 0 && row('joint', 'Joint pot moves', pounds(totalOf(state.joint.steps)), undefined,
      <Fold label={plural(state.joint.steps.length, 'move')}><ol className="steps" aria-label="Joint pot moves">{state.joint.steps.map(step => stepRow(step, true))}</ol></Fold>)}
  </ul>

  /** At a desk with no device person: who's sending, before anything person-specific. Nothing is copied until then. */
  const whoCard = <section className="card payday-who" aria-labelledby="payday-who-title">
    <h3 id="payday-who-title">Who’s sending?</h3>
    <div className="form-actions">{withSteps.map(row => <button key={row.person} type="button" className="button button--outline" onClick={() => rememberPaydaySender(row.person)}>{name(row.person)}</button>)}</div>
    <p className="supporting">Remembered on this {mobile ? 'phone' : 'computer'}</p>
  </section>

  const warnings = <>
    {plan.over > 0 && onOpenTarget && <div className="payday-note"><p className="section-note">{monthName(month)}’s plan is {pounds(plan.over)} over your pay.</p><button type="button" className="button button--outline" onClick={() => onOpenTarget({ view: 'plan', month })}>Make the plan fit</button></div>}
    {affectedTransfers && affected.length > 0 && <div className="payday-note" role="status"><p className="section-note">Changed by recent edit</p><ul className="note">{affectedTransfers.accounts.map(account => <li key={account.accountId}>{label(account.accountId)}: {pounds(account.beforePence)} → {pounds(account.afterPence)}</li>)}</ul></div>}
    {unfundedItems.length > 0 && <div className="payday-note">
      <p className="section-note" role="status">{plural(unfundedItems.length, 'item')} can’t be funded yet.</p>
      <Fold label="Show items"><ul className="note">{unfundedItems.map(item => <li key={item.id}>{item.name}</li>)}</ul></Fold>
      {onEditIncome && <button type="button" className="button button--outline" onClick={onEditIncome}>Edit income</button>}
    </div>}
    {!instructions && <p className="section-note form-warning" role="alert"><CircleAlert {...contentIcon}/>Can’t work out funding. Check the plan before moving money.</p>}
  </>

  const needsReview = personPlans.needsReview.length > 0 && <section className="section" aria-labelledby="payday-review">
    <div className="section-head"><h2 className="section-title payday-review-title" id="payday-review">Check before moving money</h2></div>
    <ul className="payday-card card">{personPlans.needsReview.map(account => row(`review-${account.accountId}`, label(account.accountId), account.notCalculated ? <span className="status status--item"><CircleAlert {...contentIcon}/>Not calculated</span> : undefined,
      <>{!account.notCalculated && <>{account.byPerson.map(item => `${name(item.personId)} so far ${pounds(item.amountPence)}`).join(' · ')}<br/></>}{reviewReasonText(account.reason)}</>))}</ul>
  </section>

  const sending = hasSteps && !funded && !(desk && !viewer)
  return <div className="page-frame page-frame--reading payday-page north-foundation" onClickCapture={guard}>
    <PageHeader title={`Payday, ${formatMonth(month)}`} titleText="Payday" monthLabel={formatMonth(month)} date={longDayDate(today)}/>
    {copyFailed}
    <p className="visually-hidden" role="status">{copied ? `${pounds(copied.pence)} copied` : ''}</p>
    <div className="home-grid payday-grid">
      <section className="section" aria-labelledby="payday-month">
        <div className="section-head"><MonthHeading id="payday-month" text={`Payday for ${nearMonth(month, today)}`} month={month} today={today} onChange={onMonthChange}/></div>
        {warnings}
        {device !== 'both' && onOpenTarget && <PayCameIn document={document} month={month} person={device} today={today} onOpen={onOpenTarget}/>}
        {sending && desk && viewer && <p className="supporting payday-sender">{name(viewer)} is sending<button type="button" className="button button--quiet" onClick={() => rememberPaydaySender(null)}>Not you?</button></p>}
        {sending && <Changes changes={changes} month={month} name={name} stepName={stepName}/>}
        {!hasSteps ? <EmptyState heading="h3" title="Nothing to send yet" action={onOpenTarget && <button type="button" className="button button--outline" onClick={() => onOpenTarget({ view: 'plan', month })}>Open Plan</button>}>Add items to the plan and each person’s moves appear here.</EmptyState>
          : funded ? receipt()
          : !sending ? whoCard
          : <ul className="payday-card card">{mineRow}{othersRows}{jointRows}</ul>}
      </section>
      {needsReview}
    </div>
    {toast}
  </div>
}

/** A quiet button that shows and hides what it names, in place. */
function Fold({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return <>
    <button type="button" className="button button--quiet steps-toggle" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(value => !value)}>{label}<ChevronDown className="chevron" {...contentIcon}/></button>
    {open && <div id={id} className="payday-fold">{children}</div>}
  </>
}

/** "N changes since December ⌄": the plan's changes, then the moves' own. */
function Changes({ changes, month, name, stepName }: { changes: PaydayChanges; month: string; name: (personId: string) => string; stepName: (step: PaydayStepLine) => string }) {
  const previous = monthName(shiftMonth(month, -1))
  const planRows = planChangeRows(changes.plan, name)
  const count = planRows.length + changes.steps.length
  if (!count) return null
  return <div className="payday-changes"><Fold label={`${plural(count, 'change')} since ${previous}`}><section className="card" aria-label={`Changes since ${previous}`}>
    {planRows.length > 0 && <><h3 className="pot-group">In the plan</h3><ChangeRows rows={planRows}/></>}
    {changes.steps.length > 0 && <><h3 className="pot-group">In the moves</h3><ChangeRows rows={changes.steps.map(row => ({ key: row.step.id, name: stepName(row.step), from: row.from, to: row.to }))}/></>}
  </section></Fold></div>
}
