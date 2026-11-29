import { Fragment, useId, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { ArrowRight, ArrowLeftRight, Check, ChevronDown, ChevronRight, FileSpreadsheet } from 'lucide-react'
import { EmptyState, ListRow, StatusChip } from '../components/ui'
import { useStepCopy } from '../components/ui/useStepCopy'
import type { BudgetDocument } from '../domain/budgetDocument'
import { checkRuleSorts, sortDestination, suggestions, transactionsWaiting, type WaitingGroup } from '../domain/cardSorting'
import { cardTracker, destinationKey, localDate, setUpToDate, type CardTransaction } from '../domain/cardTracker'
import { cancelOut, refundPlan, refundPurchase } from '../domain/cardRefunds'
import { splitLabel } from '../domain/cardSplits'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { nextStep, type ReviewFlow as Flow, type ReviewStepId } from '../domain/reviewFlow'
import { movedByTransaction, moveSteps, potPhrase, type ToMoveRow } from '../domain/setAside'
import { setAsideCheck } from '../domain/setAsideCheck'
import { bankOf } from './affordText'
import { dayDate, destinationNamer, frontSourceName, shortDate } from './cardLabels'
import { ExpectingBackList } from './ExpectingBack'
import { ordersWithReturns } from '../domain/expectingBack'
import { SetAsideSteps } from './MoveToPotSheet'
import { SetAsideCheckLead } from './SetAsideCheckLead'
import { markSetAsideMoved, payBackNotes } from './setAsideMove'
import { SortTable } from './SortTable'
import type { Tipped } from './sortPace'
import { cardLabel, dayOf, monthHeads, plural, pounds, signedPounds, statementName, waitedFor, waitingListText, waitingReason } from './spendingFormat'
import { WaitingList } from './WaitingList'
import './PotPage.css'
import './ReviewFlow.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  flow: Flow
  today: string
  compact: boolean
  /** Bring in's "Choose the Excel file": the Bring in sheet. */
  onBringIn: () => void
  /** A row in the sort sheet. */
  onOpen: (id: string) => void
  onSorted: (message: string, tipped?: Tipped) => void
  onSplit: (id: string) => void
  onMarked: (message: string, id: string) => void
  onGoThrough: (group: WaitingGroup) => void
  /** "Not all of it": the Move sheet. */
  onMoveSome: () => void
  /** After Moved: the message and the move's id, for Undo. */
  onMoved: (text: string, moveId: string) => void
  /** Check the pot's "Check against Monzo": Check balances. */
  onCheckBalances: () => void
  onOpenStatement?: (key: string) => void
  /** The page's status line. */
  onMessage: (text: string) => void
  /** The step to open on instead of the first with work. */
  initialStep?: ReviewStepId | 'done'
  now?: () => Date
}

const NAMES: Record<ReviewStepId, string> = { 'bring-in': 'Bring in', refunds: 'Refunds', sort: 'Sort', waiting: 'Waiting', 'set-aside': 'Set aside', 'check-pot': 'Check the pot' }

/**
 * Spending › Review (audit 7, G1–G4): the Amex review as steps on the page, one shown at a time, with a rail to jump to
 * any of them. The page opens on the first step with work; "Next" goes in order, Waiting included. Nothing is stored
 * about progress (B3): each step's ✓ comes from the data.
 */
export function ReviewFlow(props: Props) {
  const { document, flow, today, compact } = props
  const [picked, setPicked] = useState<ReviewStepId | 'done' | null>(props.initialStep ?? null)
  const current = picked ?? flow.landing
  const shown = current === 'done' || flow.steps.some(step => step.id === current) ? current : flow.landing
  const go = (id: ReviewStepId | 'done') => { setPicked(id); window.scrollTo?.({ top: 0 }) }
  const next = (id: ReviewStepId) => go(nextStep(flow, id))
  const index = shown === 'done' ? flow.steps.length : flow.steps.findIndex(step => step.id === shown) + 1
  const { bringIn } = flow
  const fresh = [bringIn.through && <>Up to date to <strong>{dayDate(bringIn.through)}</strong></>,
    bringIn.last && (bringIn.importedToday ? `brought in today, ${timeOf(bringIn.last.at)}` : `last brought in ${dayOf(bringIn.last.at)}`)].filter(Boolean)

  return <div className="review">
    <div className="review-where">
      <span>{fresh.map((part, at) => <span key={at}>{at > 0 && ' · '}{part}</span>)}</span>
      <span>{shown === 'done' ? 'Review done' : `Step ${index} of ${flow.steps.length}${compact ? ` · ${NAMES[shown]}` : ''}`}</span>
    </div>
    <ol className="review-rail" aria-label="Review steps">{flow.steps.map((step, at) => {
      const now = step.id === shown
      return <li key={step.id}><button type="button" className={`review-step is-${step.state}${now ? ' is-now' : ''}`} aria-current={now ? 'step' : undefined} onClick={() => go(step.id)}>
        <span className="review-step-n" aria-hidden="true">{step.state === 'done' ? <Check/> : at + 1}</span>
        <span className="review-step-text"><span className="review-step-name">{NAMES[step.id]}</span><span className="review-step-status">{stepStatus(document, flow, step.id, today)}</span></span>
        {step.state === 'done' && <span className="visually-hidden">, done</span>}
      </button></li>
    })}</ol>
    {shown === 'bring-in' ? <BringInStep {...props} onNext={() => next('bring-in')} onStay={() => setPicked('bring-in')}/>
      : shown === 'refunds' ? <RefundsStep {...props} onNext={() => next('refunds')}/>
      : shown === 'sort' ? <SortStep {...props} onNext={() => next('sort')}/>
      : shown === 'waiting' ? <WaitingStep {...props} onNext={() => next('waiting')}/>
      : shown === 'set-aside' ? <SetAsideStep {...props} onNext={() => next('set-aside')} onSort={() => go('sort')}/>
      : shown === 'check-pot' ? <CheckPotStep {...props} onNext={() => go('done')}/>
      : <DonePanel {...props}/>}
  </div>
}

const timeOf = (iso: string) => { const at = new Date(iso); return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` }

/** Each step's line on the rail: "Last Wed 25 Nov", "3 to check · 5 to sort", "£849.50 to move", "After Sort". */
function stepStatus(document: BudgetDocument, flow: Flow, id: ReviewStepId, today: string): string {
  const parts = (check: number, sort: number) => [check && `${check} to check`, sort && `${sort} to sort`].filter(Boolean).join(' · ')
  if (id === 'bring-in') return flow.bringIn.importedToday ? `${flow.bringIn.last!.added} new · today` : flow.bringIn.upToDateToday ? 'Up to date · today' : flow.bringIn.last ? `Last ${dayOf(flow.bringIn.last.at)}` : 'Nothing yet'
  if (id === 'refunds') return parts(flow.refunds.toCheck.length + flow.refunds.toCancel.length, flow.refunds.toSort.length) || 'Nothing to check'
  if (id === 'sort') return parts(flow.sort.toCheck.length, flow.sort.toSort.length) || 'All sorted'
  if (id === 'waiting') {
    if (!flow.waiting.length) return 'None waiting'
    const groups = transactionsWaiting(document)
    return groups.length === 1 ? `${flow.waiting.length} · ${waitingReason(document, groups[0]!.on)}` : `${flow.waiting.length} · oldest ${waitedFor(flow.waiting.reduce((min, row) => row.waiting!.at < min ? row.waiting!.at : min, flow.waiting[0]!.waiting!.at), today)}`
  }
  if (id === 'set-aside') {
    if (!flow.setAside || flow.setAside.locked) return 'After Sort'
    const pence = flow.setAside.rows.reduce((sum, row) => sum + row.pence, 0)
    return flow.setAside.rows.length ? pence < 0 ? `${pounds(-pence)} back out` : `${pounds(pence)} to move` : 'Nothing to move'
  }
  return flow.checkPot?.done ? 'Matches' : flow.setAside && (flow.setAside.locked || flow.setAside.rows.length) ? 'After Set aside' : 'To check'
}

/** A step's panel: heading, lead, body and the footer with Next. */
function Panel({ title, lead, aside, children, foot }: { title: string; lead?: ReactNode; aside?: ReactNode; children?: ReactNode; foot?: ReactNode }) {
  const id = useId()
  return <section className="review-panel" aria-labelledby={id}>
    <div className="review-panel-head">
      <div><h2 id={id} className="review-panel-title">{title}</h2>{lead && <p className="review-panel-lead">{lead}</p>}</div>
      {aside}
    </div>
    {children && <div className="review-panel-body">{children}</div>}
    {foot && <div className="review-panel-foot">{foot}</div>}
  </section>
}

/** The footer: a hint on the left, then Skip (work left) or Next (done), and any primary action. */
function Foot({ hint, done, next, onNext, action }: { hint?: ReactNode; done: boolean; next: string; onNext: () => void; action?: ReactNode }) {
  return <>
    {hint && <span className="review-foot-hint">{hint}</span>}
    <span className="review-foot-gap"/>
    {done ? <button type="button" className="primary-button" onClick={onNext}>Next: {next}<ArrowRight aria-hidden="true"/></button>
      : <button type="button" className="secondary-button" onClick={onNext}>Skip for now</button>}
    {action}
  </>
}

const nextName = (flow: Flow, id: ReviewStepId) => { const to = nextStep(flow, id); return to === 'done' ? 'Finish' : NAMES[to] }

// ——— 1 Bring in ———

function BringInStep({ document, setDocument, flow, onBringIn, onNext, onStay, now = () => new Date() }: Props & { onNext: () => void; onStay: () => void }) {
  const { last, importedToday, upToDateToday } = flow.bringIn
  const tracker = cardTracker(document)
  const done = importedToday || upToDateToday
  const choose = () => { onStay(); onBringIn() }
  const tick = <label className="review-tick"><input type="checkbox" checked={upToDateToday} onChange={event => { onStay(); const at = event.target.checked ? now() : null; setDocument(current => setUpToDate(current, flow.card.id, at)) }}/>Nothing new: {flow.card.name} is up to date</label>
  if (importedToday && last) {
    const rows = tracker.transactions.filter(row => row.importedAt === last.at)
    const refunds = rows.filter(row => row.kind === 'refund' && (row.sort?.by === 'rule' && !row.sort.checkedAt || !row.sort && !!row.refundOf)).length
    const rules = rows.filter(row => row.kind !== 'refund' && row.sort?.by === 'rule' && !row.sort.checkedAt).length
    const toSort = rows.filter(row => row.kind !== 'payment' && !row.sort && !row.waiting && !(row.kind === 'refund' && row.refundOf)).length
    const before = flow.sort.toSort.length + flow.refunds.toSort.length + flow.refunds.toCancel.length - toSort
    return <Panel title="Bring in what’s new" aside={<StatusChip>{last.fileName} · brought in {timeOf(last.at)}</StatusChip>}
      foot={<Foot done next={nextName(flow, 'bring-in')} onNext={onNext} action={<button type="button" className="secondary-button review-foot-first" onClick={choose}>Bring in another file</button>}/>}>
      <p className="review-ok"><Check aria-hidden="true"/><span>{plural(last.added, 'new transaction')} to {dayDate(last.latestDate)}, on the {statementName(last.statementKey.slice(-10))}. {last.matchesSummary ? 'They match Amex’s summary.' : 'They don’t match Amex’s summary yet.'}</span></p>
      <div className="review-counts">
        <Count value={last.added} label="New" hint={`${last.skipped} already here`}/>
        <Count value={refunds} label="Refunds matched" hint="Check them next, in Refunds"/>
        <Count value={rules} label="Filled in by your rules" hint="Already counted · check them in Sort" warn={rules > 0}/>
        <Count value={toSort} label="To sort" hint={before > 0 ? `Plus ${before} from before, in Sort` : 'In Sort'}/>
      </div>
    </Panel>
  }
  return <Panel title="Bring in what’s new" lead={last ? `Spending since ${dayOf(last.at)} isn’t in North yet. Download the Excel export from ${flow.card.name} online and choose it here.` : `Download the Excel export from ${flow.card.name} online and choose it here.`}
    foot={<Foot done={done} next={nextName(flow, 'bring-in')} onNext={onNext}/>}>
    <p><button type="button" className="primary-button" onClick={choose}><FileSpreadsheet aria-hidden="true"/>Choose the Excel file</button></p>
    {tick}
    {upToDateToday && <p className="review-ok"><Check aria-hidden="true"/><span>Up to date today. Bring in again in a few days, or after a big shop.</span></p>}
  </Panel>
}

function Count({ value, label, hint, warn = false }: { value: number; label: string; hint: string; warn?: boolean }) {
  return <div className={`review-count${warn ? ' is-warn' : ''}`}><span className="review-count-value">{value}</span><span className="review-count-label">{label}</span><span className="review-count-hint">{hint}</span></div>
}

// ——— 2 Refunds ———

function RefundsStep({ document, setDocument, flow, today, compact, onOpen, onMessage, onNext, now = () => new Date() }: Props & { onNext: () => void }) {
  const tracker = cardTracker(document)
  const name = destinationNamer(document)
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())
  const { toCheck, toCancel, toSort } = flow.refunds
  const ticked = toCheck.filter(row => !unticked.has(row.id))
  const cancelling = toCancel.filter(pair => !unticked.has(pair.refund.id))
  const toggle = (id: string) => setUnticked(current => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const where = (row: CardTransaction) => row.waiting ? <StatusChip tone="warning">Waiting · {waitingReason(document, row.waiting.on)}</StatusChip> : row.sort ? <span>{destinationOf(document, row)}</span> : <span>To sort</span>
  const moved = movedByTransaction(tracker)
  const confirm = () => {
    const at = now()
    setDocument(current => cancelling.reduce((next, pair) => cancelOut(next, pair.refund.id, pair.purchase.id, at), checkRuleSorts(current, ticked.map(row => row.id), at)))
    const fromWaiting = cancelling.filter(pair => pair.purchase.waiting).length
    onMessage([ticked.length && `${plural(ticked.length, 'refund')} checked.`, cancelling.length && `${plural(cancelling.length, 'refund')} cancelled out${fromWaiting ? `, ${fromWaiting} off Waiting` : ''}.`].filter(Boolean).join(' '))
    if (ticked.length === toCheck.length && cancelling.length === toCancel.length && !toSort.length) onNext()
  }
  const box = (refund: CardTransaction) => <input type="checkbox" className="review-pair-box" checked={!unticked.has(refund.id)} onChange={() => toggle(refund.id)} aria-label={`Confirm ${refund.description} ${signedPounds(refund.amountPence)}`}/>
  const row = (refund: CardTransaction, purchase: CardTransaction | undefined, lead: ReactNode, outcome: ReactNode) => <li key={refund.id} className={`review-pair${compact ? ' is-compact' : ''}`}>
    {lead}
    <span className="review-tx"><span className="review-tx-name">{refund.description}</span><span className="review-tx-meta">Refund · {dayDate(refund.date)} · {cardLabel(document, refund)}</span><span className="review-tx-amount is-credit">{signedPounds(refund.amountPence)}</span></span>
    <span className="review-pair-link" aria-hidden="true"><ArrowLeftRight/></span>
    {purchase ? <span className="review-tx"><span className="review-tx-name">{purchase.description}</span><span className="review-tx-meta">Bought {dayDate(purchase.date)} · {where(purchase)}</span><span className="review-tx-amount">{signedPounds(purchase.amountPence)}</span></span>
      : <span className="review-tx"><span className="review-tx-meta">No purchase matched</span></span>}
    <span className="review-pair-out">{outcome}</span>
  </li>
  const notThis = (refund: CardTransaction) => <button type="button" className="text-button" aria-label={`Not this purchase: ${refund.description} ${signedPounds(refund.amountPence)}`} onClick={() => onOpen(refund.id)}>Not this purchase…</button>
  // Returned in full (R-a): no pot. Money already set aside for the purchase goes back to its pots, in Set aside.
  const cancelPair = ({ refund, purchase }: { refund: CardTransaction; purchase: CardTransaction }) => {
    const back = [...moved.get(purchase.id)?.values() ?? []].filter(part => part.pence > 0)
    const backPence = back.reduce((sum, part) => sum + part.pence, 0)
    const detail = purchase.waiting ? 'The purchase leaves Waiting. No pot.' : backPence ? `${pounds(backPence)} was set aside for it, so it goes back to ${back.map(part => name(part.destination)).join(' and ')} (in Set aside).` : 'Neither counts as spending. No pot.'
    return row(refund, purchase, box(refund), <><span className="review-outcome">Returned in full · cancels out</span><span className="review-tx-meta">{detail}</span>{notThis(refund)}</>)
  }
  const pair = (refund: CardTransaction) => {
    // A shop with returns still out (health 9b): North never guesses which order, so it asks.
    const order = !refund.sort ? ordersWithReturns(tracker, refund, today)[0] : undefined
    const purchase = order?.purchase ?? refundPurchase(tracker, refund)
    const checking = toCheck.includes(refund)
    const back = refund.sort && sortDestination(refund.sort)
    const plan = purchase && !checking ? refundPlan(purchase, refund) : undefined
    const outcome = checking ? <><span className="review-outcome">Back to {back ? name(back) : splitLabel(refund.sort!.lines)}</span><button type="button" className="text-button" onClick={() => onOpen(refund.id)}>Change…</button></>
      : <><span className="review-outcome">{order ? `Link to an order? ${order.purchase.description} ${pounds(order.purchase.amountPence)} · ${dayDate(order.purchase.date)}` : purchase ? plan?.kind === 'single' ? `Back to ${name(plan.destination)}?` : 'Sort it against its purchase' : 'Which purchase is this a refund of?'}</span><button type="button" className="secondary-button" aria-label={`Sort it: ${refund.description} ${signedPounds(refund.amountPence)}`} onClick={() => onOpen(refund.id)}>Sort it</button></>
    return row(refund, purchase, checking ? box(refund) : <span className="review-pair-box" aria-hidden="true"/>, outcome)
  }
  const toConfirm = toCheck.length + toCancel.length
  const confirming = ticked.length + cancelling.length
  const count = toConfirm + toSort.length
  const waitingDrop = cancelling.filter(pair => pair.purchase.waiting).length
  return <Panel title={count ? `Refunds · ${toConfirm ? `${toConfirm} to check` : `${toSort.length} to sort`}` : 'Refunds'}
    lead={count ? 'North matches each refund to the purchase it pays back. A refund that matches in full cancels its purchase out: no pot, nothing to move, and it isn’t counted as spending. Check each one, or sort it yourself.' : 'No refunds to check.'}
    foot={<Foot done={!count} hint={[waitingDrop && `Waiting drops from ${flow.waiting.length} to ${flow.waiting.length - waitingDrop} when you confirm.`, toSort.length && toConfirm && `${plural(toSort.length, 'refund')} still to sort.`].filter(Boolean).join(' ') || undefined} next={nextName(flow, 'refunds')} onNext={onNext}
      action={toConfirm > 0 && <button type="button" className="primary-button" disabled={!confirming} onClick={confirm}>Looks right · confirm {confirming}</button>}/>}>
    {count > 0 && <ul className="review-pairs">{[...toCheck.map(pair), ...toCancel.map(cancelPair), ...toSort.map(pair)]}</ul>}
    <ExpectingBackList document={document} setDocument={setDocument} today={today}/>
  </Panel>
}

const destinationOf = (document: BudgetDocument, row: CardTransaction) => { const one = sortDestination(row.sort); return one ? destinationNamer(document)(one) : row.sort ? splitLabel(row.sort.lines) : 'To sort' }

// ——— 3 Sort ———

function SortStep({ document, setDocument, flow, today, compact, onOpen, onSorted, onSplit, onMarked, onMessage, onNext, now = () => new Date() }: Props & { onNext: () => void }) {
  const tracker = cardTracker(document)
  const { toCheck, toSort } = flow.sort
  const heads = monthHeads(toSort, today)
  const why = (row: CardTransaction) => { const rule = tracker.rules.find(item => item.id === row.sort?.ruleId); return rule ? `Rule “${rule.contains}”` : 'Your rules' }
  const confirm = () => { setDocument(current => checkRuleSorts(current, toCheck.map(row => row.id), now())); onMessage(`${plural(toCheck.length, 'rule sort')} checked.`) }
  const people = document.household.adults.map(adult => `Ask ${adult.name}`)
  const reasons = [...people, 'To discuss'].join(', ').replace(/, ([^,]*)$/, ' or $1')
  const done = !toCheck.length && !toSort.length
  const suggested = (row: CardTransaction) => { const top = suggestions(document, row)[0]?.destination; return top ? `Suggested: ${destinationNamer(document)(top)}` : '' }
  const hint = [toCheck.length && `confirm ${toCheck.length}`, toSort.length && `sort or mark waiting ${toSort.length}`].filter(Boolean).join(' · ')
  return <Panel title={done ? 'Sort' : `Sort · ${toCheck.length + toSort.length}`}
    lead={done ? undefined : `Give each transaction a pot. If you can’t yet, ${compact ? 'mark it waiting' : 'press W to mark it waiting'} (${reasons}) and come back to it in the next step.`}
    foot={<Foot done={done} hint={hint && `To finish: ${hint}`} next={`${nextName(flow, 'sort')}${nextStep(flow, 'sort') === 'waiting' && flow.waiting.length ? ` (${flow.waiting.length})` : ''}`} onNext={onNext}/>}>
    {toCheck.length > 0 && <div className="review-group is-check">
      <div className="review-group-head">
        <h3 className="review-group-title">North filled in {toCheck.length} · check them</h3>
        <span className="review-group-hint">Your rules sorted these. They already count in your balances.</span>
        <button type="button" className="primary-button review-group-action" onClick={confirm}>Looks right · confirm {toCheck.length}</button>
      </div>
      {compact ? <ul className="spending-sort-list" aria-label="North filled in">{toCheck.map(row => <li key={row.id}><ListRow title={row.description}
        meta={[dayDate(row.date), destinationOf(document, row)].join(' · ')} label={[row.description, signedPounds(row.amountPence), dayDate(row.date), destinationOf(document, row), why(row)].join(', ')}
        trailing={<span className={row.amountPence < 0 ? 'spending-credit' : undefined}>{signedPounds(row.amountPence)}</span>} onOpen={() => onOpen(row.id)}/></li>)}</ul>
        : <div className="sort-table-wrap"><table className="sort-table review-check-table" aria-label={`North filled in, ${plural(toCheck.length, 'transaction')}`}>
          <colgroup><col className="sort-col-date"/><col/><col className="sort-col-card"/><col className="sort-col-amount"/><col className="review-col-pot"/><col className="review-col-why"/><col className="waiting-col-open"/></colgroup>
          <thead><tr><th scope="col">Date</th><th scope="col">Merchant</th><th scope="col">Card</th><th scope="col" className="is-amount">Amount</th><th scope="col">Pot or account</th><th scope="col">Why</th><th scope="col"><span className="visually-hidden">Change</span></th></tr></thead>
          <tbody>{toCheck.map(row => <tr key={row.id} className="sort-table-row" data-transaction={row.id} onClick={() => onOpen(row.id)}>
            <td>{dayDate(row.date)}</td><td><span className="sort-table-merchant">{row.description}</span></td><td>{cardLabel(document, row)}</td>
            <td className={`is-amount${row.amountPence < 0 ? ' is-credit' : ''}`}>{signedPounds(row.amountPence)}</td><td>{destinationOf(document, row)}</td><td className="review-why">{why(row)}</td>
            <td><button type="button" className="icon-button" aria-label={`Change ${row.description}`} onClick={event => { event.stopPropagation(); onOpen(row.id) }}><ChevronRight aria-hidden="true"/></button></td>
          </tr>)}</tbody>
        </table></div>}
    </div>}
    {toSort.length > 0 && <div className="review-group">
      <div className="review-group-head"><h3 className="review-group-title">To sort · {toSort.length}</h3><span className="review-group-hint">Suggested pots don’t count until you place them.</span></div>
      {compact ? <ul className="spending-sort-list" aria-label="To sort">{toSort.map(row => <Fragment key={row.id}>{heads.has(row.id) && <li className="spending-month-head" aria-hidden="true">{heads.get(row.id)!.name}{heads.get(row.id)!.earlier && <span> · earlier month</span>}</li>}<li><ListRow title={row.description}
        meta={[dayDate(row.date), document.household.adults.find(person => person.id === row.personId)?.name ?? cardLabel(document, row), suggested(row)].filter(Boolean).join(' · ')}
        label={[row.description, signedPounds(row.amountPence), `${dayDate(row.date)} · ${cardLabel(document, row)}`, suggested(row)].filter(Boolean).join(', ')}
        trailing={<span className={row.amountPence < 0 ? 'spending-credit' : undefined}>{signedPounds(row.amountPence)}</span>} onOpen={() => onOpen(row.id)}/></li></Fragment>)}</ul>
        : <SortTable document={document} setDocument={setDocument} transactions={toSort} heads={heads} today={today} onSorted={onSorted} onSplit={onSplit} onMarked={onMarked} onOpen={onOpen}/>}
    </div>}
    {done && !tracker.transactions.some(row => row.cardId === flow.card.id) ? <EmptyState title="Nothing to sort">Bring in the Excel export from {flow.card.name} to start.</EmptyState>
      : done && <EmptyState title="Everything is sorted">{flow.waiting.length ? `${plural(flow.waiting.length, 'transaction')} ${flow.waiting.length === 1 ? 'is' : 'are'} waiting: that’s the next step.` : undefined}</EmptyState>}
  </Panel>
}

// ——— 4 Waiting ———

function WaitingStep({ document, flow, today, onOpen, onGoThrough, onMessage, onNext }: Props & { onNext: () => void }) {
  const rows = flow.waiting
  const total = rows.reduce((sum, row) => sum + row.amountPence, 0)
  const copyList = async (group: WaitingGroup) => {
    const person = waitingReason(document, group.on).replace(/^Ask /, '')
    try { await navigator.clipboard.writeText(waitingListText(group.rows, flow.card.name)); onMessage(`Copied the list for ${person}. Paste it into WhatsApp or Messages.`) } catch { onMessage('Couldn’t copy the list.') }
  }
  const oldest = rows.reduce<string | undefined>((min, row) => !min || row.waiting!.at < min ? row.waiting!.at : min, undefined)
  return <Panel title={rows.length ? `Waiting · ${rows.length} · ${signedPounds(total)}` : 'Waiting'}
    lead={rows.length ? 'These stay out of every pot until they’re sorted. Sort any you can answer now. The rest can wait: they don’t hold up Set aside, but the month can’t close until they’re done.' : 'Nothing is waiting.'}
    aside={oldest && <StatusChip tone="warning">Oldest waited {waitedFor(oldest, today)}</StatusChip>}
    foot={rows.length ? <><span className="review-foot-hint">Leaving them is fine for today. Home keeps them on its list until they’re sorted.</span><span className="review-foot-gap"/>
      <button type="button" className="primary-button" onClick={onNext}>Leave {rows.length} for later · next: {nextName(flow, 'waiting')}<ArrowRight aria-hidden="true"/></button></>
      : <Foot done next={nextName(flow, 'waiting')} onNext={onNext}/>}>
    {rows.length > 0 && <WaitingList document={document} today={today} onOpen={onOpen} onGoThrough={onGoThrough} onCopyList={group => void copyList(group)} embedded/>}
  </Panel>
}

// ——— 5 Set aside ———

type PotGroup = { key: string; destination: BudgetDestination; pence: number; items: Array<{ transaction: CardTransaction; pence: number }> }

/** What moves, one group per pot or account it comes from (refunds go back to theirs), biggest first. */
function potGroups(rows: readonly ToMoveRow[], setAsidePotId: string): PotGroup[] {
  const groups = new Map<string, PotGroup>()
  for (const row of rows) for (const line of row.lines) {
    if (line.destination.kind === 'pot' && line.destination.potId === setAsidePotId) continue
    const key = destinationKey(line.destination)
    const group = groups.get(key) ?? { key, destination: line.destination, pence: 0, items: [] }
    group.pence += line.amountPence
    const item = group.items.find(row2 => row2.transaction.id === row.transaction.id)
    if (item) item.pence += line.amountPence
    else group.items.push({ transaction: row.transaction, pence: line.amountPence })
    groups.set(key, group)
  }
  return [...groups.values()].filter(group => group.pence !== 0).sort((a, b) => Number(a.pence < 0) - Number(b.pence < 0) || Math.abs(b.pence) - Math.abs(a.pence))
}

function SetAsideStep({ document, setDocument, flow, today, onMoveSome, onMoved, onNext, onSort, now = () => new Date() }: Props & { onNext: () => void; onSort: () => void }) {
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())
  const [showSteps, setShowSteps] = useState(false)
  const { copy, status: copiedStatus } = useStepCopy()
  const name = destinationNamer(document)
  const card = flow.card
  const pot = document.budget.pots.find(row => row.id === card.setAside?.potId)
  if (!flow.setAside || !pot) return null
  const phrase = potPhrase(pot.name)
  const nextLabel = nextName(flow, 'set-aside')
  const waitingPence = flow.waiting.reduce((sum, row) => sum + row.amountPence, 0)
  if (flow.setAside.locked) {
    const unchecked = flow.sort.toCheck.length + flow.refunds.toCheck.length
    return <Panel title="Set aside comes after Sort" lead={`Your rules filled in ${plural(unchecked, 'transaction')} that nobody has checked yet. Check them first, so no money moves on a guess.`}
      foot={<Foot done={false} next={nextLabel} onNext={onNext} action={<button type="button" className="primary-button" onClick={onSort}>Go to Sort</button>}/>}/>
  }
  const rows = flow.setAside.rows
  if (!rows.length) return <Panel title={`Nothing to move into ${phrase}`} lead={`Everything sorted is already in ${phrase}.`} foot={<Foot done next={nextLabel} onNext={onNext}/>}/>
  const groups = potGroups(rows.filter(row => !row.front), pot.id)
  // A row moves only when every pot it comes from is ticked; rows paying the buffer back (W11) always go.
  const selected = rows.filter(row => row.front || row.lines.every(line => line.destination.kind === 'pot' && line.destination.potId === pot.id || !unticked.has(destinationKey(line.destination))))
  const plan = moveSteps(document, card.id, selected)
  const total = plan?.totalPence ?? 0
  const payBack = plan?.payBackPence ?? 0
  const into = groups.filter(group => group.pence > 0 && !unticked.has(group.key)).reduce((sum, group) => sum + group.pence, 0)
  const out = groups.filter(group => group.pence < 0 && !unticked.has(group.key)).reduce((sum, group) => sum - group.pence, 0)
  const check = setAsideCheck(document, card.id, today)
  const inPot = check ? check.holdsPence ?? check.shouldHoldPence : 0
  const notes = plan ? payBackNotes(document, card, plan, selected, today) : []
  const toggle = (key: string) => setUnticked(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const moved = () => { const { text, id } = markSetAsideMoved(document, setDocument, card.id, selected, now()); onMoved(text, id); setUnticked(new Set()) }
  const movedPence = Math.abs(total + payBack)
  // Only pay-backs to move (W11): the step is named for them.
  const payingBack = !groups.length ? rows.find(row => row.front)?.front : undefined
  return <Panel title={payingBack ? `Pay ${frontSourceName(document, card, payingBack.source)} back · ${pounds(payBack)}` : !total && !payBack ? `Nothing to move into ${phrase}` : total < 0 ? `Move ${pounds(-total)} back out of ${phrase}` : `Move ${pounds(total)} into ${phrase}`}
    lead={`These are the moves to make in ${bankOf(document, pot.id)}, one per pot, so ${phrase} can pay the bill. Make them, then press Moved. Untick any you don’t make today.`}
    foot={<><span className="review-foot-hint">{flow.waiting.length ? `${plural(flow.waiting.length, 'waiting row')} (${signedPounds(waitingPence)}) aren’t in these moves yet.` : ''}</span><span className="review-foot-gap"/>
      <button type="button" className="secondary-button" onClick={onMoveSome}>Not all of it</button>
      <button type="button" className="secondary-button" onClick={onNext}>Skip for now</button>
      <button type="button" className="primary-button" disabled={!selected.length} onClick={moved}>{!selected.length ? 'Tick what you moved' : movedPence ? `Moved ${pounds(movedPence)}` : 'Mark them moved'}</button></>}>
    <dl className="review-sums">
      <div><dt>In {phrase}</dt><dd>{signedPounds(inPot)}</dd><dd className="review-sum-hint">As North has it</dd></div>
      <div><dt>To move today</dt><dd>{signedPounds(total)}</dd><dd className="review-sum-hint">{[into && `${pounds(into)} in`, out && `${pounds(out)} back out`].filter(Boolean).join(' · ') || 'Nothing ticked'}</dd></div>
      <div><dt>After the moves</dt><dd>{signedPounds(inPot + total)}</dd><dd className="review-sum-hint">You’ll check it next</dd></div>
    </dl>
    <ul className="review-moves">{groups.map(group => <li key={group.key} className={`review-move${group.pence < 0 ? ' is-back' : ''}`}>
      <input type="checkbox" className="review-move-box" checked={!unticked.has(group.key)} onChange={() => toggle(group.key)} aria-label={`Moved ${group.pence < 0 ? 'back to' : 'from'} ${name(group.destination)}`}/>
      <details className="review-move-details">
        <summary><span className="review-move-pot"><span className="review-move-name">{name(group.destination)}</span><span className="review-move-dir">{group.pence < 0 ? `out of ${phrase}, back to the pot` : `into ${phrase}`}</span></span>
          <span className="review-move-count">{plural(group.items.length, group.pence < 0 ? 'refund' : 'transaction')}</span><span className="review-move-amount">{signedPounds(group.pence)}</span><ChevronDown aria-hidden="true" className="review-move-chevron"/></summary>
        <ul className="review-move-items">{group.items.map(item => <li key={item.transaction.id}><span>{dayDate(item.transaction.date)} · {item.transaction.description}</span><span>{signedPounds(item.pence)}</span></li>)}</ul>
      </details>
    </li>)}</ul>
    {notes.map(line => <p key={line.key} className="set-aside-band-note"><strong>{line.lead}.</strong> {line.detail}</p>)}
    <button type="button" className="text-button review-see-steps" aria-expanded={showSteps} onClick={() => setShowSteps(value => !value)}>{showSteps ? <ChevronDown aria-hidden="true"/> : <ChevronRight aria-hidden="true"/>}See the moves step by step</button>
    {showSteps && <div className="set-aside-band-moves">{copiedStatus}<div className="set-aside-steps"><SetAsideSteps document={document} cardId={card.id} rows={selected} onCopy={pence => void copy(pence)}/></div></div>}
  </Panel>
}

// ——— 6 Check the pot ———

function CheckPotStep({ document, setDocument, flow, today, onCheckBalances, onOpenStatement, onNext }: Props & { onNext: () => void }) {
  const potId = flow.card.setAside?.potId
  const pot = document.budget.pots.find(row => row.id === potId)
  if (!pot) return null
  const bank = bankOf(document, pot.id)
  const phrase = potPhrase(pot.name)
  const done = !!flow.checkPot?.done
  return <Panel title={`Check ${phrase} against ${bank}`} lead={`Open ${bank} and look at ${phrase}. If it matches, everything sorted so far is paid for.`}
    foot={<><span className="review-foot-hint">{done ? 'Checked since the last move.' : 'Saves the balance with today’s date.'}</span><span className="review-foot-gap"/>
      {done ? <button type="button" className="primary-button" onClick={onNext}>Finish the review<ArrowRight aria-hidden="true"/></button> : <button type="button" className="secondary-button" onClick={onNext}>Skip for now</button>}</>}>
    {flow.setAside && flow.setAside.rows.length > 0 && !flow.setAside.locked && <p className="review-note">{plural(flow.setAside.rows.length, 'transaction')} still to move. Check after Set aside, or the pot won’t match yet.</p>}
    <SetAsideCheckLead document={document} setDocument={setDocument} cardId={flow.card.id} today={today} bank={bank} onCheck={onCheckBalances} onOpenStatement={onOpenStatement}/>
  </Panel>
}

// ——— Done ———

function DonePanel({ document, flow, today, onGoThrough }: Props) {
  const tracker = cardTracker(document)
  const pot = document.budget.pots.find(row => row.id === flow.card.setAside?.potId)
  const movedToday = (tracker.moves ?? []).filter(move => move.cardId === flow.card.id && localDate(new Date(move.at)) === today)
  const checkedToday = tracker.transactions.filter(row => row.cardId === flow.card.id && row.sort?.checkedAt && localDate(new Date(row.sort.checkedAt)) === today).length
  const left = flow.steps.filter(step => step.state !== 'done' && step.id !== 'waiting')
  const groups = transactionsWaiting(document)
  const items = [
    flow.bringIn.last && { title: flow.bringIn.importedToday ? `${plural(flow.bringIn.last.added, 'transaction')} brought in` : flow.bringIn.upToDateToday ? 'Nothing new to bring in' : `Last brought in ${dayOf(flow.bringIn.last.at)}`, detail: flow.bringIn.last.matchesSummary ? 'Matches Amex’s summary' : 'Doesn’t match Amex’s summary yet' },
    !flow.refunds.toCheck.length && !flow.refunds.toCancel.length && !flow.refunds.toSort.length && { title: 'Refunds checked', detail: 'None left to check' },
    !flow.sort.toCheck.length && !flow.sort.toSort.length && { title: checkedToday ? `Sorted, ${checkedToday} checked` : 'All sorted', detail: 'Nothing left to sort' },
    flow.setAside && !flow.setAside.rows.length && !flow.setAside.locked && { title: movedToday.length ? `Moved ${plural(movedToday.length, 'time')} today` : 'Nothing to move', detail: pot ? `Everything sorted is in ${potPhrase(pot.name)}` : '' },
    flow.checkPot?.done && pot && { title: `${potPhrase(pot.name).replace(/^the /, 'The ')} checked`, detail: 'Matches since the last move' },
  ].filter(Boolean) as Array<{ title: string; detail: string }>
  return <section className="review-panel review-done" aria-labelledby="review-done-title">
    <div className="review-panel-head"><div>
      <h2 id="review-done-title" className="review-panel-title">{left.length ? 'Nearly there' : `${flow.card.name} is up to date${flow.bringIn.through ? ` to ${dayDate(flow.bringIn.through)}` : ''}`}</h2>
      <p className="review-panel-lead">{left.length ? `Still to do: ${left.map(step => NAMES[step.id]).join(', ')}.` : pot ? `Everything sorted is paid for in ${potPhrase(pot.name)}. Bring in again in a few days, or after a big shop.` : 'Bring in again in a few days, or after a big shop.'}</p>
    </div></div>
    <div className="review-panel-body">
      <ul className="review-done-list">{items.map(item => <li key={item.title}><span className="review-done-tick" aria-hidden="true"><Check/></span><span><strong>{item.title}</strong><br/><span className="review-tx-meta">{item.detail}</span></span></li>)}</ul>
      {groups.map(group => <div key={group.key} className="review-open">
        <strong>Still open: {group.rows.length} waiting{group.on.kind === 'person' ? ` on ${waitingReason(document, group.on).replace(/^Ask /, '')}` : ' to discuss'} · {signedPounds(group.totalPence)}</strong>
        <span>The month can’t close until they’re sorted.</span>
        <span className="review-foot-gap"/>
        <button type="button" className="secondary-button" onClick={() => onGoThrough(group)}>Go through them</button>
      </div>)}
      {flow.bringIn.last && <p className="review-tx-meta">Brought in to {shortDate(flow.bringIn.last.latestDate)}.</p>}
    </div>
  </section>
}
