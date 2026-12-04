import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetImpact } from '../domain/budgetImpact'
import { localDate, shiftMonth } from '../domain/cardTracker'
import { householdState, paydayRowFor } from '../domain/householdState'
import { paydayArrivals, paydayWent } from '../domain/paydayCard'
import { copyPenceOf, fundedSummary, lastTickAt, monthFundedState, nextStepOf, paydayChanges, paySitting, stepGroups, stepOpen, type PaydayChanges, type StepGroup as Group } from '../domain/paydayFlow'
import { paydayMonth, paydayMonths, planState, type PaydayStepLine } from '../domain/sectionsModel'
import { HOUSEHOLD } from '../domain/personTransfers'
import { confirmStepsLater, restoreStepTick, restoreStepTicks, setStepTick } from '../domain/transferTicks'
import type { NeedsReviewReason } from '../domain/personTransfers'
import { EmptyState, Kbd, PageHeader, Sheet, useMobilePresentation, useStepCopy } from '../components/ui'
import { StepGroup, StepRow } from '../components/ui/StepRow'
import { useToast } from '../components/ui/useToast'
import { dayDate } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import { devicePerson, rememberPaydaySender, usePaydaySender, useStoredTransferPerson } from '../state/transferPerson'
import type { StepsReturn } from '../state/navigation'
import type { AppTarget } from '../state/targets'
import { useMonthBudget } from './budget/useMonthBudget'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import { copyText } from './copyHint'
import { dayOf, plural, pounds } from './spendingFormat'
import { TransferCalculationNotes } from './TransferCalculationNotes'
import './PaydayFlow.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  /** Whose steps to open on (Home's task names them); otherwise this device's person. */
  person?: string | null
  onMonthChange: (month: string) => void
  /** The exception line's Plan, and Next: check pots. */
  onOpenTarget?: (target: AppTarget) => void
  /** "N items ›" on a send: Plan filtered to the account it funds, with Back to Payday. */
  onSeeItems?: (accountId: string) => void
  onEditIncome?: () => void
  /** A Plan edit's "View affected Payday steps". */
  affectedTransfers?: BudgetImpact | null
  /** Back from "N items": the same account's link gets focus. */
  stepsReturn?: StepsReturn | null
  today?: string
}

const monthName = (month: string) => formatMonth(month).split(' ')[0]!
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
/** "09:41" today, "Wed 23 Dec 09:41" another day. */
const whenOf = (iso: string, today: string) => localDate(new Date(iso)) === today ? timeOf(iso) : `${dayOf(iso)} ${timeOf(iso)}`
const list = (values: string[]) => values.length < 2 ? values.join('') : `${values.slice(0, -1).join(', ')} and ${values.at(-1)}`

function reviewReasonText(reason: NeedsReviewReason) {
  if (reason === 'unavailable') return 'Can’t work out this account. Check it before moving money.'
  if (reason === 'missing-pot-owner') return 'Assign an account owner to decide who moves money into its pots.'
  return 'Some items here can’t be funded yet.'
}

/**
 * Payday as a flow (sections plan §1.5, PR 14): one person's sitting, then the month's record (K3). Home's Payday row
 * word for word (K1), at most one exception line (C11), what changes from last month, your steps by the account the
 * money leaves with the next one large and copied, the other person as one line, the joint moves with who and when, and
 * what your pay leaves. Once every step is ticked the page is the record: who sent what, and what each account got.
 */
export function PaydayFlow({ document, setDocument, month, person: routePerson, onMonthChange, onOpenTarget, onSeeItems, onEditIncome, affectedTransfers, stepsReturn, today = localDate() }: Props) {
  const mobile = useMobilePresentation()
  const budget = useMonthBudget(document, month)
  const { adults, shortLabels, transfers, unfundedItems, instructions, personPlans, transferAccounts } = budget
  const ids = adults.map(adult => adult.id)
  const device = devicePerson(useStoredTransferPerson(), ids)
  // A desk with no device person asks "Who's sending?" and remembers it on this computer (K8); "Not you?" asks again.
  const desk = device === 'both' && ids.length > 1
  const storedSender = usePaydaySender()
  const sender = desk && storedSender && ids.includes(storedSender) ? storedSender : undefined
  /** Whoever is at this device: its person, or the desk's sender. Their steps are "your", and their ticks are theirs. */
  const deviceId = device === 'both' ? sender : device
  const state = paydayMonth(document, month, today)
  const ticks = document.ticks?.[month]
  const name = (personId: string) => adults.find(adult => adult.id === personId)?.name ?? 'Person'
  const label = (accountId: string) => shortLabels.get(accountId) ?? 'Account'
  const potName = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'Pot'
  // Whose sitting this is: at a desk, who's sending; else Home's task names them, else this device's person.
  const withSteps = state.people.filter(row => row.steps.length)
  const viewer = desk ? sender : [routePerson, deviceId].find(id => id && ids.includes(id)) ?? ids[0]
  const mine = state.people.find(row => row.person === viewer)
  const you = !!viewer && viewer === deviceId
  // One live month (C10): steps behind us are asked about ("Did these go?"), never offered as the next send.
  const behind = paydayMonths(document, today).older.filter(row => row.month === month && (row.person === viewer || row.person === HOUSEHOLD))
  const behindIds = new Set(behind.flatMap(row => row.steps.map(step => step.id)))
  const { copy, status: copied } = useStepCopy()
  const { show: showToast, toast } = useToast()
  const [notesOpen, setNotesOpen] = useState(false)

  const ownerOf = (step: PaydayStepLine) => step.id.split(':')[0]!
  /** "Send" only for sends: a move inside your own account is "Move to your Spending" (§1.5, K9). */
  const potOf = (step: PaydayStepLine) => ownerOf(step) === HOUSEHOLD ? potName(step.to) : `${ownerOf(step) === deviceId ? 'your' : `${name(ownerOf(step))}’s`} ${potName(step.to)}`
  const stepName = (step: PaydayStepLine) => step.kind === 'move' ? `Move to ${potOf(step)}` : `Send to ${step.netting ? name(step.netting.personId) : label(step.to)}`
  const ownSteps = mine?.steps ?? []
  // Nobody's run until someone is sending: Start never copies someone else's step.
  const run = viewer ? [...ownSteps, ...state.joint.ready ? state.joint.steps : []].filter(step => !behindIds.has(step.id)) : []
  const next = nextStepOf(run)
  /** Sent it: ticks the step (recording who), copies the next in your run, and toasts with Undo. */
  const tick = (step: PaydayStepLine, amountPence: number | null) => {
    const before = ticks?.[step.id]
    const by = deviceId ?? viewer ?? undefined
    setDocument(current => setStepTick(current, month, step.id, amountPence, new Date(), by))
    const undo = { label: 'Undo', onClick: () => setDocument(current => restoreStepTick(current, month, step.id, before)) }
    if (amountPence === null) { showToast(`${stepName(step)} unticked`, undo); return }
    const following = nextStepOf(run, step.id)
    if (!following) { showToast(`${stepName(step)} ticked`, undo); return }
    void copy(copyPenceOf(following), false)
    setCopiedId(following.id)
    showToast(`${stepName(step)} ticked. ${pounds(copyPenceOf(following))} copied for ${stepName(following)}`, undo)
  }
  const onRowTick = (key: string, amountPence: number | null) => {
    const step = [...state.people.flatMap(row => row.steps), ...state.joint.steps].find(row => row.id === key)
    if (step) tick(step, amountPence)
  }

  // The next amount is copied as the page opens, when the browser allows it; otherwise its Copy button is there.
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const firstCopy = useRef<string | null>(null)
  useEffect(() => {
    if (!next || firstCopy.current === `${month}:${next.id}` || copiedId) return
    firstCopy.current = `${month}:${next.id}`
    navigator.clipboard?.writeText(copyText(copyPenceOf(next))).then(() => setCopiedId(next.id), () => {})
  }, [month, next, copiedId])

  // Space on desktop is Sent it, unless a control has focus.
  const sentIt = useRef<() => void>(() => {})
  useEffect(() => { sentIt.current = () => { if (next) tick(next, next.amount) } })
  useEffect(() => {
    if (mobile) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== ' ' || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target
      if (target instanceof Element && target.closest('button, a, input, select, textarea, [contenteditable="true"], [role="dialog"]')) return
      event.preventDefault()
      sentIt.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobile])

  // Back from "N items": land on the same account's link, once per visit.
  const restored = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!stepsReturn || restored.current === stepsReturn.key) return
    restored.current = stepsReturn.key
    const target = [...window.document.querySelectorAll<HTMLButtonElement>('[data-see-items]')].find(button => button.dataset.seeItems === stepsReturn.accountId)
    target?.focus({ preventScroll: true }); target?.scrollIntoView?.({ block: 'center' })
  }, [stepsReturn])

  // ——— The header: Home's Payday row, word for word (K1) ———
  const row = paydayRowFor(document, month, today)
  const header = <PageHeader title={`Payday · ${monthName(month)}`} titleText={`Payday · ${monthName(month)}`} context={row.lines.join(' · ')}
    actions={<>
      <button type="button" className="secondary-button payday-month-nav" onClick={() => onMonthChange(shiftMonth(month, -1))} aria-label={`${monthName(shiftMonth(month, -1))} (previous month)`}><ChevronLeft aria-hidden="true"/>{!mobile && monthName(shiftMonth(month, -1))}</button>
      <button type="button" className="secondary-button payday-month-nav" onClick={() => onMonthChange(shiftMonth(month, 1))} aria-label={`${monthName(shiftMonth(month, 1))} (next month)`}>{!mobile && monthName(shiftMonth(month, 1))}<ChevronRight aria-hidden="true"/></button>
      <BudgetOptionsMenu label="More Payday options" options={[
        { label: 'How funding is worked out', onSelect: () => setNotesOpen(true) },
        ...onOpenTarget ? [{ label: 'Plan for this month', onSelect: () => onOpenTarget({ view: 'plan', month }) }] : [],
      ]}/>
    </>}/>

  // ——— At most one exception line (C11) ———
  const plan = planState(document, month, today)
  const behindCount = behind.reduce((total, row) => total + row.steps.length, 0)
  /** "Did these go?" on the page itself: the same answer as Home's, for every step behind us here. */
  const confirmBehind = () => {
    const steps = behind.flatMap(row => row.steps.map(step => ({ key: step.id, amountPence: step.amount })))
    const before = ticks
    setDocument(current => confirmStepsLater(current, month, steps, deviceId ?? viewer ?? undefined))
    showToast(`${plural(steps.length, `${monthName(month)} step`)} confirmed`, { label: 'Undo', onClick: () => setDocument(current => restoreStepTicks(current, month, before, steps.map(step => step.key))) })
  }
  const exception = behindCount > 0 ? <p className="payday-exception payday-behind"><span>Did these go? · {plural(behindCount, `${monthName(month)} step`)} {behindCount === 1 ? 'isn’t' : 'aren’t'} ticked</span>
    <button type="button" className="secondary-button" onClick={confirmBehind}>{behindCount === 1 ? 'It went' : behindCount === 2 ? 'Both went' : 'All went'}</button></p>
    : plan.over > 0 && onOpenTarget ? <p className="payday-exception"><button type="button" className="text-button" onClick={() => onOpenTarget({ view: 'plan', month })}>{monthName(month)}’s plan is {pounds(plan.over)} more than your pay · Plan<ChevronRight aria-hidden="true"/></button></p> : null

  const hasSteps = transferAccounts.length > 0
  const funded = monthFundedState(state)
  const itemCount = (accountId: string) => transferAccounts.find(account => account.accountId === accountId)?.items.length ?? 0
  const seeItems = (accountId: string) => onSeeItems && <button type="button" className="text-button payday-see-items" data-see-items={accountId} aria-label={`See ${plural(itemCount(accountId), 'item')} for ${label(accountId)}`} onClick={() => onSeeItems(accountId)}>{plural(itemCount(accountId), 'item')}<ChevronRight aria-hidden="true"/></button>
  const changes = paydayChanges(document, state, viewer)
  const sitting = ownSteps.some(step => step.ticked) && ownSteps.some(stepOpen)
  const changedFrom = new Map(changes.steps.map(row => [row.step.id, row.from]))
  const affected = affectedTransfers?.month === month ? affectedTransfers.accounts.map(account => account.accountId) : []

  /** "£310.00 = your £350.00 to Ada, less Ada's £40.00 to you", once, on the netted send (§1.5). */
  const nettingText = (step: PaydayStepLine) => {
    if (!step.netting) return undefined
    const owner = ownerOf(step), own = owner === deviceId, other = name(step.netting.personId)
    return `${pounds(step.amount)} = ${own ? 'your' : `${name(owner)}’s`} ${pounds(step.netting.ownPence)} to ${other}, less ${other}’s ${pounds(step.netting.otherPence)} to ${own ? 'you' : name(owner)}`
  }
  const waitingText = (step: PaydayStepLine) => {
    const waits = (step.waitingOn ?? []).flatMap(key => state.people.flatMap(row => row.steps.filter(item => item.id === key).map(item => `${row.person === deviceId ? 'your' : `${name(row.person)}’s`} ${pounds(item.amount)}`)))
    return waits.length ? `Waiting for ${list(waits)}` : undefined
  }
  /** A ticked step's time, and who ticked a joint move. */
  const tickedText = (step: PaydayStepLine, joint: boolean) => {
    if (!step.ticked) return undefined
    const when = whenOf(step.ticked.at, today)
    if (step.ticked.confirmedLater) return `Confirmed later · ${step.ticked.by ? `${name(step.ticked.by)} · ` : ''}${when}`
    if (joint) return `${step.ticked.by ? name(step.ticked.by) : 'Ticked'} · ${when}`
    return `${step.kind === 'send' ? 'Sent' : 'Moved'} ${when}${step.ticked.by && step.ticked.by !== ownerOf(step) ? ` · ticked by ${name(step.ticked.by)}` : ''}`
  }
  const stepRow = (step: PaydayStepLine, joint = false) => {
    const was = changedFrom.get(step.id)
    const captions = [nettingText(step), was !== undefined && sitting && stepOpen(step) ? `changed · was ${pounds(was)}` : undefined, tickedText(step, joint)].filter(Boolean)
    return <StepRow key={step.id} stepKey={step.id} name={stepName(step)} amountPence={step.amount} ticks={ticks} onTick={onRowTick} onCopy={pence => void copy(pence)} account={step.kind === 'send' ? step.to : step.from}
      caption={captions.length ? captions.join(' · ') : undefined} waiting={!joint ? waitingText(step) : undefined}>
      {step.kind === 'send' && affected.includes(step.to) && <span className="budget-affected-label">Changed by recent edit</span>}
      {step.kind === 'send' && seeItems(step.to)}
    </StepRow>
  }
  const groupTitle = (group: Group) => `${group.source === 'from' ? 'From ' : group.source === 'in' ? 'In ' : ''}${label(group.accountId)}`
  const groupCount = (group: Group) => [group.sends ? plural(group.sends, 'send') : '', group.moves ? plural(group.moves, 'move') : ''].filter(Boolean).join(' · ')

  /** The next step, large, its amount already copied: Sent it ticks it and copies the one after (§1.5). */
  const nextCard = next && <section className="payday-next" aria-label="Next step">
    <p className="payday-next-what">
      {next.kind === 'send' ? 'Send' : 'Move'} <strong className="payday-next-amount">{pounds(copyPenceOf(next))}</strong>{next.changedFrom !== undefined && next.amount > next.changedFrom ? ' more' : ''} to {next.kind === 'send' ? next.netting ? name(next.netting.personId) : label(next.to) : potOf(next)}
    </p>
    <p className="payday-next-meta">{[next.kind === 'send' ? next.from ? `from ${label(next.from)}` : '' : `in ${label(next.from)}`, state.joint.steps.includes(next) ? 'Either of you' : '', changedFrom.has(next.id) ? `changed · was ${pounds(changedFrom.get(next.id)!)}` : '', copiedId === next.id ? 'copied' : ''].filter(Boolean).join(' · ')}</p>
    {nettingText(next) && <p className="payday-next-meta">{nettingText(next)}</p>}
    <div className="payday-next-actions">
      <button type="button" className="primary-button" onClick={() => tick(next, next.amount)}>{!mobile && <Kbd>Space</Kbd>}{next.kind === 'send' ? 'Sent it' : 'Moved it'}</button>
      {copiedId !== next.id && <button type="button" className="secondary-button" onClick={() => { void copy(copyPenceOf(next)); setCopiedId(next.id) }}>Copy {pounds(copyPenceOf(next))}</button>}
    </div>
  </section>

  // ——— The other person, as one line (K8) ———
  const arrivals = paydayArrivals(document, transfers, month, today)
  const otherLine = (personId: string) => {
    const person = state.people.find(row => row.person === personId)!
    const at = person.done === person.steps.length ? lastTickAt(person.steps) : undefined
    const arrival = arrivals.find(item => item.personId === personId)
    const pay = at ? dayOf(at) : arrival ? `pay ${arrival.landed ? 'landed' : 'lands'} ${dayDate(arrival.date)}` : ''
    return <p key={personId} className="payday-other">{[name(personId), `${person.done} of ${person.steps.length}`, pay].filter(Boolean).join(' · ')}</p>
  }
  const others = withSteps.filter(row => row.person !== viewer).map(row => row.person)

  // ——— Either of you: the joint moves, ready once both have sent to the joint account ———
  const jointGroups = stepGroups(state.joint.steps)
  /** "Ready once your £2,223.22 and Ben's £1,796.27 are sent": what an account's joint moves wait for, once (P6). */
  const jointWaitText = (group: Group) => {
    const keys = [...new Set(group.steps.filter(stepOpen).flatMap(step => step.waitingOn ?? []))]
    const waits = keys.flatMap(key => state.people.flatMap(row => row.steps.filter(item => item.id === key).map(item => `${row.person === deviceId ? 'your' : `${name(row.person)}’s`} ${pounds(item.amount)}`)))
    return waits.length ? `Ready once ${list(waits)} ${waits.length === 1 ? 'is' : 'are'} sent` : undefined
  }
  const joint = state.joint.steps.length > 0 && <section className="payday-card payday-joint" aria-label="Either of you steps">
    {jointGroups.map(group => <StepGroup key={group.key} heading="h3" title={`Either of you · ${plural(group.moves, 'move')} in ${label(group.accountId)}`} aside={`${group.steps.filter(step => !stepOpen(step)).length} of ${group.steps.length}`}
      footer={jointWaitText(group) ? <span className="step-waiting">{jointWaitText(group)}</span> : undefined}>
      {group.steps.map(step => stepRow(step, true))}
    </StepGroup>)}
  </section>

  const pay = mine && viewer ? paySitting(mine, transfers.people.find(row => row.personId === viewer)?.availablePence ?? 0) : undefined
  const payLine = pay && <p className="payday-pay">{pounds(pay.sent)} of {you ? 'your' : `${name(viewer!)}’s`} {pounds(pay.pay)} pay{pay.stays > 0 ? ` · ${pounds(pay.stays)} stays${pay.from ? ` in ${label(pay.from)}` : ''}` : pay.stays < 0 ? ` · ${pounds(-pay.stays)} more than the pay` : ''}</p>

  const warnings = <>
    {affectedTransfers && affected.length > 0 && <div className="budget-affected-banner" role="status"><strong>Changed by recent edit</strong>{affectedTransfers.accounts.map(account => <p key={account.accountId}>{label(account.accountId)}: {pounds(account.beforePence)} → {pounds(account.afterPence)}</p>)}</div>}
    {unfundedItems.length > 0 && <div className="budget-v3-transfer-warning" role="status"><p><strong>{plural(unfundedItems.length, 'item')} can’t be funded yet.</strong> {onEditIncome && <button type="button" onClick={onEditIncome}>Edit income</button>}</p><details><summary>Show items</summary><ul>{unfundedItems.map(item => <li key={item.id}>{item.name}</li>)}</ul></details></div>}
    {!instructions && <p className="budget-v3-transfer-warning" role="alert">Can’t work out funding. Check the plan before moving money.</p>}
  </>

  const needsReview = personPlans.needsReview.length > 0 && <section className="payday-card payday-review" aria-label="Needs review">
    <StepGroup heading="h3" title="Needs a look before moving money" aside={plural(personPlans.needsReview.length, 'account')}>
      {personPlans.needsReview.map(account => <li key={account.accountId} className="payday-review-account" data-payday-account={account.accountId}>
        <p className="payday-review-name"><strong>{label(account.accountId)}</strong>{account.notCalculated ? <span className="budget-not-calculated">Not calculated</span>
          : <span>{account.byPerson.map(row => `${name(row.personId)} so far ${pounds(row.amountPence)}`).join(' · ')}</span>}</p>
        <p className="step-caption budget-allocation-incomplete">{reviewReasonText(account.reason)}</p>
        {seeItems(account.accountId)}
      </li>)}
    </StepGroup>
  </section>

  // Next: check pots, until this device's person's pots are checked since payday (Home's own task reads `potChecks`).
  const home = funded ? householdState(document, today, device) : null
  const checkTask = home && [...home.tasks, ...home.upcoming].find(task => task.kind === 'check-pots' && (!deviceId || task.owner.kind === 'person' && task.owner.personId === deviceId))

  /** At a desk with no device person: who's sending, before anything person-specific (K8). Start copies nothing until then. */
  const whoCard = <section className="payday-card payday-who" aria-labelledby="payday-who-title">
    <h2 id="payday-who-title" className="payday-card-title">Who’s sending?</h2>
    <div className="payday-who-choices">{withSteps.map(row => <button key={row.person} type="button" className="secondary-button" onClick={() => rememberPaydaySender(row.person)}>{name(row.person)}</button>)}</div>
    <p className="payday-who-note">Remembered on this computer</p>
  </section>
  const senderLine = desk && viewer && <p className="payday-sender">{name(viewer)} is sending<button type="button" className="text-button" onClick={() => rememberPaydaySender(null)}>Not you?</button></p>

  const body = !hasSteps ? <EmptyState title="Nothing to fund yet" action={onOpenTarget && <button type="button" className="secondary-button" onClick={() => onOpenTarget({ view: 'plan', month })}>Open Plan</button>}>Add items on the Plan and each person’s payday steps appear here.</EmptyState>
    : funded ? <Record month={month} state={state} changes={changes} names={{ name, label, potName, stepName }} went={paydayWent(transferAccounts, transfers)} stepRow={stepRow}
      next={checkTask && onOpenTarget ? () => onOpenTarget({ flow: 'check', ...checkTask.owner.kind === 'person' ? { person: checkTask.owner.personId } : {} }) : undefined}/>
    : desk && !viewer ? <>
      {whoCard}
      {withSteps.map(row => otherLine(row.person))}
    </>
    : <>
      {senderLine}
      <Changes changes={changes} sitting={sitting} month={month} names={{ name, label, potName, stepName }}/>
      <section className="payday-card payday-mine" aria-label={viewer ? `${name(viewer)} steps` : 'Your steps'}>
        <h2 className="payday-card-title">{you ? 'Your steps' : `${viewer ? name(viewer) : 'Your'}’s steps`}<span>{mine ? `${mine.done} of ${mine.steps.length}` : ''}</span></h2>
        {nextCard}
        {!mine?.steps.length ? <p className="payday-none">{you ? 'Nothing for you to send this month.' : `${viewer ? name(viewer) : 'Nobody'} has nothing to send this month.`}</p>
          : <>{stepGroups(mine.steps).map(group => <StepGroup key={group.key} heading="h3" title={groupTitle(group)} aside={groupCount(group)}>{group.steps.map(step => stepRow(step))}</StepGroup>)}</>}
      </section>
      {others.map(otherLine)}
      {joint}
      {payLine}
    </>

  return <div className="page-frame payday-page">
    {header}
    {copied}
    {exception}
    {warnings}
    {body}
    {needsReview}
    {notesOpen && <Sheet title="How funding is worked out" onClose={() => setNotesOpen(false)} footer={<button type="button" className="primary-button" onClick={() => setNotesOpen(false)}>Done</button>}>
      <TransferCalculationNotes/>
    </Sheet>}
    {toast}
  </div>
}

type Names = { name: (personId: string) => string; label: (accountId: string) => string; potName: (potId: string) => string; stepName: (step: PaydayStepLine) => string }

/** What changes from last month, as rows (K5): the plan, then the transfers. During the sitting, one line. */
function Changes({ changes, sitting, month, names }: { changes: PaydayChanges; sitting: boolean; month: string; names: Names }) {
  const previous = monthName(shiftMonth(month, -1))
  const planRows = [
    ...changes.plan.items.map(change => ({ key: `${change.kind}:${change.item.id}`, name: change.item.name,
      from: change.kind === 'added' ? undefined : (change.kind === 'changed' ? change.before : change.item).amountPence,
      to: change.kind === 'removed' ? undefined : change.item.amountPence })),
    ...changes.plan.income.map(row => ({ key: `income:${row.sourceId}`, name: `${names.name(row.personId)}’s ${row.name}`, from: row.beforePence, to: row.afterPence })),
  ]
  if (!planRows.length && !changes.steps.length) return null
  if (sitting) return changes.steps.length ? <p className="payday-changes-line">{changes.steps.length} of these {changes.of} transfers changed</p> : null
  const diff = (from: number | undefined, to: number | undefined) => { const pence = (to ?? 0) - (from ?? 0); return pence === 0 ? '' : `${pence > 0 ? '+' : '−'}${pounds(Math.abs(pence))}` }
  const rowOf = (key: string, label: string, from: number | undefined, to: number | undefined) => <li key={key}>
    <span className="payday-change-name">{label}</span>
    <span className="payday-change-amounts">{from === undefined ? 'new' : pounds(from)} → {to === undefined ? 'gone' : pounds(to)}</span>
    <span className="payday-change-diff">{diff(from, to)}</span>
  </li>
  return <section className="payday-card payday-changes" aria-label={`What changes from ${previous}`}>
    <h2 className="payday-card-title">What changes from {previous}</h2>
    {planRows.length > 0 && <><h3 className="payday-changes-head">In the plan</h3>
      <ul className="payday-change-rows">{planRows.map(row => rowOf(row.key, row.name, row.from, row.to))}</ul></>}
    {changes.steps.length > 0 && <><h3 className="payday-changes-head">In the transfers · {changes.steps.length} of {changes.of}</h3>
      <ul className="payday-change-rows">{changes.steps.map(row => rowOf(row.step.id, names.stepName(row.step), row.from, row.to))}</ul></>}
  </section>
}

/** The record (K3): "January funded · Thu 24 Dec · all 26 · £7,378.00 to 6 accounts", who sent what, and what each account got. */
function Record({ month, state, changes, names, went, stepRow, next }: {
  month: string; state: ReturnType<typeof paydayMonth>; changes: PaydayChanges; names: Names
  went: ReturnType<typeof paydayWent>; stepRow: (step: PaydayStepLine, joint?: boolean) => ReactNode; next?: () => void
}) {
  const summary = fundedSummary(state)
  const total = went.rows.reduce((sum, row) => sum + row.amountPence, 0)
  const people = state.people.filter(row => row.steps.length)
  return <>
    <section className="payday-card payday-record" aria-label={`${monthName(month)} funded`}>
      <p className="payday-record-line"><Check aria-hidden="true"/>{[`${monthName(month)} funded`, summary.at ? dayOf(summary.at) : '', `all ${summary.count}`, `${pounds(total)} to ${plural(went.rows.length, 'account')}`].filter(Boolean).join(' · ')}</p>
      {summary.confirmedLater > 0 && <p className="payday-record-later">{plural(summary.confirmedLater, 'step')} confirmed later</p>}
      {next && <p className="payday-record-next"><button type="button" className="primary-button" onClick={next}>Next: check pots against Monzo</button></p>}
    </section>
    <section className="payday-card" aria-label="Who sent what">
      <h2 className="payday-card-title">Who sent what</h2>
      {people.map(row => { const at = lastTickAt(row.steps); return <StepGroup key={row.person} heading="h3" title={names.name(row.person)} aside={[plural(row.steps.length, 'step'), at ? dayOf(at) : ''].filter(Boolean).join(' · ')}>{row.steps.map(step => stepRow(step))}</StepGroup> })}
      {stepGroups(state.joint.steps).map(group => <StepGroup key={group.key} heading="h3" title={`Either of you · ${plural(group.moves, 'move')} in ${names.label(group.accountId)}`}>{group.steps.map(step => stepRow(step, true))}</StepGroup>)}
    </section>
    <section className="payday-card payday-went" aria-label="What each account got">
      <h2 className="payday-card-title">What each account got</h2>
      <ul className="payday-went-list">{went.rows.map(row => <li key={row.accountId}>
        <p className="payday-went-account"><span>{names.label(row.accountId)} got</span><strong>{pounds(row.amountPence)}</strong></p>
        <p className="payday-went-parts">{row.parts.map(part => `${part.potId ? names.potName(part.potId) : 'Direct to account'} ${pounds(part.amountPence)}`).join(' · ')}</p>
      </li>)}</ul>
    </section>
    <Changes changes={changes} sitting={false} month={month} names={names}/>
  </>
}
