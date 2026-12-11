import { useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { Copy } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { amexPotKnown, billSum, potBills } from '../domain/billSum'
import { SETTLE_PAY_KEY, setSettleTick, type StatementSummary } from '../domain/cardStatements'
import { cardTracker, parsePence } from '../domain/cardTracker'
import { billOutstanding, floatOutstanding, floatParts, floatTopUp, floatTopUpId, paidRecord, type FloatPart } from '../domain/payFloat'
import { checkPotBalance } from '../domain/potBalances'
import { payCover } from '../domain/sectionsModel'
import { potPhrase } from '../domain/setAside'
import { gapDestination, recordGapMove, setAsideCheck, undoGapMove } from '../domain/setAsideCheck'
import { formatMonth } from '../formatting/month'
import { capitalise } from '../formatting/paceLabels'
import { useStepCopy } from '../components/ui/useStepCopy'
import { useToast } from '../components/ui/useToast'
import { shortAccountLabels } from './budgetLabels'
import { dayDate, destinationNamer, frontSourceName, shortDate } from './cardLabels'
import { dayOf, pounds } from './spendingFormat'
import './PayBill.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  summary: StatementSummary
  today: string
  /** A payment row on the card that matches the bill. */
  payment?: StatementSummary['payments'][number]
  onMove: () => void
  now: () => Date
}

const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/** "Ada’s question", "Talk it through · 2", "a return on its way", "2 to sort". */
function partName(document: BudgetDocument, part: FloatPart): string {
  if (part.kind === 'return') return part.count === 1 ? 'A return on its way' : `${part.count} returns on their way`
  if (part.kind === 'to-sort') return `${part.count} to sort`
  if (part.on?.kind === 'person') {
    const name = document.household.adults.find(person => person.id === (part.on as { personId: string }).personId)?.name ?? 'Their'
    return `${name}’s ${part.count === 1 ? 'question' : `${part.count} questions`}`
  }
  return part.count === 1 ? 'Talk it through' : `Talk it through · ${part.count}`
}

/** "until Ada answers and the refund lands". */
function until(document: BudgetDocument, parts: readonly FloatPart[]): string {
  const words = parts.map(part => part.kind === 'return' ? (part.count === 1 ? 'the refund lands' : 'the refunds land') : part.kind === 'to-sort' ? 'they’re sorted'
    : part.on?.kind === 'person' ? `${document.household.adults.find(person => person.id === (part.on as { personId: string }).personId)?.name ?? 'they'} answers` : 'you talk it through')
  const unique = [...new Set(words)]
  return unique.length > 1 ? `${unique.slice(0, -1).join(', ')} and ${unique.at(-1)}` : unique[0] ?? ''
}

/**
 * Pay, with the Amex pot as the float (sections §1.3, F1). When Pay is due, the bill's page shows, in order: the answer,
 * the sum with the floated parts named, the month's one Amex pot check, Pay (Copy, then Paid it), and what Pay leaves for
 * the next bill. Afterwards it's the record: "Paid Fri 18 Dec · £1,250.00 from the Amex pot · £90.00 floated".
 */
export function PayBill({ document, setDocument, summary, today, payment, onMove, now }: Props) {
  const { show, toast } = useToast()
  const { copy, status: copied } = useStepCopy()
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const key = summary.key
  const tracker = cardTracker(document)
  const card = tracker.cards.find(row => row.id === summary.cardId)!
  const pot = document.budget.pots.find(row => row.id === card.setAside?.potId)
  const bill = billSum(document, key, today)
  const cover = payCover(document, key, today)
  const check = setAsideCheck(document, card.id, today)
  if (!pot || !bill || !cover || !check) return null
  const phrase = potPhrase(pot.name)
  const bank = document.budget.accounts.find(account => account.id === pot.accountId)?.provider?.trim() || 'the bank'
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const buffer = destinationNamer(document)(gapDestination(card)).split(' · ')[0]!
  const month = monthName(bill.closeDate.slice(0, 7))
  const record = paidRecord(document, key)

  if (record) {
    const outstanding = billOutstanding(document, key)
    const still = outstanding > 0 ? floatParts(document, key) : []
    const front = tracker.fronts?.find(row => row.statementKey === key)
    const parts = [`Paid ${dayOf(record.at)}`, `${pounds(record.pence)} from ${phrase}`, record.floatedPence ? `${pounds(record.floatedPence)} floated` : '',
      record.topUpPence ? `${pounds(record.topUpPence)} from ${buffer}` : '', record.front && front ? `${pounds(record.front.pence)} from ${frontSourceName(document, card, front.source)}` : ''].filter(Boolean)
    return <section className="pay-bill is-paid" aria-label={`Paid the ${month} bill`}>
      <p className="pay-record">{parts.join(' · ')}</p>
      {outstanding > 0 && still.length > 0 && <p className="pay-note">{pounds(outstanding)} still floated: {still.map(part => part.kind === 'waiting' && part.on?.kind === 'person' ? partName(document, part) : partName(document, part).toLowerCase()).join(', ')}. It moves into {phrase} once {until(document, still)}.</p>}
      <p className="pay-undo"><button type="button" className="text-button" onClick={() => setDocument(current => setSettleTick(current, key, SETTLE_PAY_KEY, null, now()))}>Untick Paid</button></p>
    </section>
  }

  const parts = floatParts(document, key)
  const topUp = floatTopUp(tracker, key)
  const need = cover.bufferPence + cover.shortPence
  const answer = cover.toMovePence > 0 ? `${pounds(cover.toMovePence)} to move first`
    : cover.shortPence > 0 ? `${pounds(cover.shortPence)} short · move it into ${phrase} first`
    : cover.bufferPence > 0 ? `${pounds(cover.bufferPence)} from ${buffer} · move it into ${phrase} first`
    : cover.floatPence > 0 ? `Covered · ${pounds(cover.floatPence)} floated by ${phrase}` : topUp > 0 ? `Covered · ${pounds(topUp)} moved in from ${buffer}` : `Covered · all in ${phrase}`
  const tone = cover.toMovePence > 0 || cover.shortPence > 0 ? 'is-short' : cover.bufferPence > 0 ? 'is-warning' : 'is-covered'
  const toppedUp = () => {
    const id = floatTopUpId(key, crypto.randomUUID())
    setDocument(current => recordGapMove(current, card.id, -need, now(), id))
    show(`Moved ${pounds(need)} into ${phrase} for the ${month} bill.`, { label: 'Undo', onClick: () => setDocument(current => undoGapMove(current, id)) })
  }

  // The check: North's figure is what's in the pot for each bill, less what paid bills still owe it (their float).
  const others = potBills(document, card.id, today).filter(row => row.inPotPence !== 0 || row.statementKey === key)
  const owed = floatOutstanding(document, card.id)
  const breakdown = [...others.map(row => `${pounds(row.inPotPence + (row.statementKey === key ? topUp : 0))} for ${monthName(row.closeDate.slice(0, 7))}${row.open ? ' so far' : ''}`), owed ? `less ${pounds(owed)} floated before` : ''].filter(Boolean)
  const known = amexPotKnown(document, card.id, today)
  const gap = check.gapPence ?? 0
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const pence = parsePence(typed)
    if (pence === null || pence < 0) { setError('Type what Monzo shows, like 1572.30.'.replace('Monzo', bank)); return }
    setDocument(current => checkPotBalance(current, pot.id, pence, now()))
    setTyped('')
  }
  const recordGap = () => {
    const id = crypto.randomUUID()
    setDocument(current => recordGapMove(current, card.id, gap, now(), id))
    show(gap > 0 ? `Moved ${pounds(gap)} to ${buffer}.` : `Topped up ${phrase} with ${pounds(-gap)}.`, { label: 'Undo', onClick: () => setDocument(current => undoGapMove(current, id)) })
  }

  // What Pay leaves: the pot once what's to move (and any top-up) is in, less the bill, for the next bill, and how far
  // under it that is while the float is out.
  const next = potBills(document, card.id, today).find(row => row.statementKey !== key)
  const leaves = check.shouldHoldPence + cover.toMovePence + need - bill.billPence
  const under = next ? next.inPotPence - leaves : 0
  const payFrom = labels.get(pot.accountId) ?? 'the account'

  return <section className="pay-bill" aria-labelledby="pay-answer">
    <div className={`pay-answer ${tone}`}>
      <p id="pay-answer">{answer}</p>
      {cover.toMovePence > 0 ? <button type="button" className="secondary-button" onClick={onMove}>Move it</button>
        : need > 0 ? <button type="button" className="secondary-button" onClick={toppedUp}>Moved {pounds(need)}</button> : null}
    </div>

    <dl className="pay-sum" aria-label={`The ${month} bill`}>
      <div><dt>In {phrase}</dt><dd>{pounds(bill.inPotPence + topUp)}</dd></div>
      {cover.toMovePence > 0 && <div><dt>To move</dt><dd>{pounds(cover.toMovePence)}</dd></div>}
      {cover.floatPence > 0 && <div className="pay-float"><dt>{capitalise(phrase)} floats</dt><dd>{pounds(cover.floatPence)}</dd></div>}
      {cover.bufferPence > 0 && <div><dt>From {buffer}</dt><dd>{pounds(cover.bufferPence)}</dd></div>}
      {cover.shortPence > 0 && <div className="is-short"><dt>Short</dt><dd>{pounds(cover.shortPence)}</dd></div>}
      {parts.length > 0 && <div className="pay-parts"><dt className="visually-hidden">Floated</dt><dd><ul aria-label="What it floats">{parts.map(part => <li key={part.key}><span>{partName(document, part)}</span><span>{pounds(part.pence)}</span></li>)}</ul></dd></div>}
      <div className="is-total"><dt>The {month} bill</dt><dd>{pounds(bill.billPence)}</dd></div>
    </dl>

    <div className="pay-check" role="group" aria-labelledby="pay-check-title">
      <h3 id="pay-check-title">Check {phrase}</h3>
      <p className="pay-expects">North expects {pounds(check.shouldHoldPence)}{breakdown.length > 1 ? `: ${breakdown.join(' + ').replace(' + less', ' less')}` : ''}.</p>
      {known === 'checked' ? <p className="pay-check-result is-covered">✓ Matches · checked {dayOf(check.checkedAt!)}</p>
        : (check.state === 'extra' || check.state === 'short') ? <div className="pay-check-result is-short">
          <p>{pounds(Math.abs(gap))} {gap > 0 ? 'more' : 'less'} in {bank} · {gap > 0 ? `move it to ${buffer}` : `top it up from ${buffer}`}</p>
          <button type="button" className="secondary-button" onClick={recordGap}>{gap > 0 ? `Moved ${pounds(gap)}` : `Topped up ${pounds(-gap)}`}</button>
        </div>
        : <form className="pay-check-form" onSubmit={submit}>
          <label htmlFor="pay-check-input">{bank} shows</label>
          <span className="pay-check-field"><span aria-hidden="true">£</span><input id="pay-check-input" inputMode="decimal" value={typed} aria-invalid={!!error || undefined} aria-describedby="pay-check-error" onChange={event => { setTyped(event.target.value); setError('') }}/></span>
          <button type="submit" className="secondary-button">Check</button>
          <span id="pay-check-error" className="pay-check-error" aria-live="polite">{error}</span>
        </form>}
    </div>

    <div className="pay-step">
      {copied}
      <p className="pay-step-name">Pay {card.name} from {payFrom}</p>
      <button type="button" className="pay-step-amount" aria-label={`Copy ${pounds(bill.billPence)}`} onClick={() => void copy(bill.billPence)}><span>{pounds(bill.billPence)}</span><Copy aria-hidden="true"/></button>
      <button type="button" className="primary-button" onClick={() => setDocument(current => setSettleTick(current, key, SETTLE_PAY_KEY, bill.billPence, now()))}>Paid it</button>
      <p className="pay-step-note">{payment ? `${card.name} shows a payment of ${pounds(-payment.amountPence)} on ${shortDate(payment.date)}.` : `Due ${dayDate(summary.dueDate)}. The next Amex upload marks this Paid automatically.`}</p>
    </div>

    {next && <p className="pay-leaves">After Pay, {phrase} holds {pounds(Math.max(0, leaves))} for {monthName(next.closeDate.slice(0, 7))}{under > 0 && parts.length ? `: ${pounds(under)} under ${monthName(next.closeDate.slice(0, 7))}’s ${pounds(next.inPotPence)} until ${until(document, parts)}` : ''}.</p>}
    {!next && <p className="pay-leaves">After Pay, {phrase} {leaves > 0 ? `holds ${pounds(leaves)}` : 'is empty'}.</p>}
    {toast}
  </section>
}

