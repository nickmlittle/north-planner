import { useState, type Dispatch, type SetStateAction } from 'react'
import { flushSync } from 'react-dom'
import { ChevronRight, Copy } from 'lucide-react'
import { contentIcon, EmptyState, PageHeader } from '../components/ui'
import { useStepCopy, writeClipboard } from '../components/ui/useStepCopy'
import { useToast } from '../components/ui/useToast'
import { bankMakesMove, bankName, bankPays, paidAnotherWay } from '../domain/bankMakes'
import { isFromBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { billSum } from '../domain/billSum'
import { paidOutside, SETTLE_PAY_KEY, setSettleTick, statementKeys, statementSummary, wholeBillMissing } from '../domain/cardStatements'
import { transactionsWaiting } from '../domain/cardSorting'
import { lentToPaidBills } from '../domain/cardLoop'
import { cardTracker, parseStatementKey } from '../domain/cardTracker'
import { billOutstanding, floatParts, paidRecord, type FloatPart } from '../domain/payFloat'
import { recordPayTopUp, undoPayTopUp } from '../domain/payTopUp'
import { MAY_NEED_MOVING, movesAreStale } from '../domain/moves'
import { payCover } from '../domain/sectionsModel'
import { potPhrase } from '../domain/setAside'
import type { TopUpStep } from '../domain/topUp'
import { reviewFlow } from '../domain/reviewFlow'
import { dueDay, longDay, longDayDate } from '../formatting/date'
import { noting, undoing, type Press } from '../domain/undo'
import { formatMonth } from '../formatting/month'
import { useBank } from '../state/bank'
import { useSharedEditing } from '../state/sharedEditing'
import { useBankCheck } from '../state/useBankCheck'
import { useViewerPerson } from '../state/transferPerson'
import { shortAccountLabels } from './budgetLabels'
import { CHANGED_SINCE, madeUndo } from './placing'
import { dayOf, pounds, spendingBasis } from './spendingFormat'
import { TopUpPicker } from './TopUpPicker'
import { UploadSheet } from './UploadSheet'
import { useHeld } from './useHeldMoves'
import { useSettled } from './onePress'
import './PayPage.css'

const NONE: ReadonlyMap<string, number> = new Map()

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** The bill to pay. Null opens the oldest closed bill still to pay. */
  statementKey: string | null
  today: string
  now?: () => Date
  /** "£X to move first · Move" and its chevron. */
  onMove: () => void
  /** "Answer N" and its chevron: Your questions for that person. */
  onAnswer: (personId: string | null) => void
  /** After an upload, to Sort. */
  onSort: () => void
}

const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/** The bill Pay opens on when none is named: the oldest closed bill with something on it that isn't paid, in North or outside. */
function billToPay(document: BudgetDocument, today: string): string | null {
  return statementKeys(cardTracker(document)).find(key => {
    const summary = statementSummary(document, key, today)
    return !!summary && !summary.open && summary.transactions > 0 && !paidOutside(document, key) && !paidRecord(document, key)
  }) ?? null
}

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
 * Pay, a page of its own: the bill's amount (tap to copy) and whether the Amex pot covers it, what's still to move or
 * waiting on answers (an earlier bill's too, while the pot is lending to it), a short pot's top-up, Upload again when the bill isn't all in, then Paid it (Undo in a toast). A
 * payment row in a later upload ticks Paid by itself. Afterwards it's the record. No pot check here: that's Check pots.
 * What's shown is what someone pays at their bank, so an unpaid bill's amount holds from when it's first shown until it's
 * paid, or an upload here changes it, and it's what Paid it records. A payment already recorded is never replaced.
 * With the Amex pot linked, the bank marks the bill paid: there's no Paid it, and one it doesn't show by its due date can be
 * marked as paid another way.
 */
export function PayPage({ document, setDocument, statementKey, today, now = () => new Date(), onMove, onAnswer, onSort }: Props) {
  const { show, toast } = useToast()
  const { copy, status: copied } = useStepCopy()
  const [uploading, setUploading] = useState(false)
  // The bill being topped up, and what's been sent for it since it was opened.
  const [topping, setTopping] = useState<{ key: string; sentPence: number } | null>(null)
  const adultIds = document.household.adults.map(adult => adult.id)
  const person = useViewerPerson(adultIds)
  const signedIn = useSharedEditing()?.adultId, bank = useBank(), check = useBankCheck(document, today, { asks: true })
  // A bill paid outside North (an old link) isn't Pay's to do: fall back to the bill that is.
  const key = statementKey && !paidOutside(document, statementKey) ? statementKey : billToPay(document, today)
  const summary = key ? statementSummary(document, key, today) : null
  const tracker = cardTracker(document)
  const card = tracker.cards.find(row => row.id === summary?.cardId)
  const pot = document.budget.pots.find(row => row.id === card?.setAside?.potId)
  const bill = key ? billSum(document, key, today) : null
  const record = key ? paidRecord(document, key) : null
  const { held, hold } = useHeld(NONE, key ?? '')
  const billPence = (key && !record ? held.get(key) : undefined) ?? bill?.billPence ?? 0
  if (topping && (record || topping.key !== key)) setTopping(null)
  // With no bill named, paying one turns the page to the next, with Paid it in the same place. A top-up made moves it up.
  const settled = useSettled(`${key}:${!!topping}`)
  hold(!key || !bill || record ? NONE : held.has(key) ? held : new Map([[key, billPence]]))
  const cover = key ? payCover(document, key, today, billPence) : null
  const header = (title: string) => <PageHeader title={title} titleText={title} showTitle date={longDayDate(today)} basis={spendingBasis(reviewFlow(document, today)?.bringIn.through)}/>
  if (!key || !summary || !card || !pot || !bill || !cover) {
    return <div className="page-frame page-frame--reading pay-page north-foundation">
      {header('Pay')}
      <EmptyState title="Nothing to pay">No bill is waiting to be paid.</EmptyState>
      {toast}
    </div>
  }
  const phrase = potPhrase(pot.name)
  const month = monthName(bill.closeDate.slice(0, 7))
  const linked = bankPays(document), bankIs = linked ? bankName(document, pot.id) : ''
  // Nothing is said of what the pot holds or needs, or of the payment, until the bank can be asked.
  const lost = check.stale.has(pot.id), late = linked && summary.dueDate < today, shortPence = lost ? 0 : cover.shortPence
  // The bank has shown the top-up, so there's nothing left to find.
  if (topping && linked && !topping.sentPence && !shortPence) setTopping(null)
  const title = `Pay the ${month} bill`
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const payFrom = labels.get(pot.accountId) ?? 'the account'

  const untick = (current: BudgetDocument) => setSettleTick(current, key, SETTLE_PAY_KEY, null, now())
  /** `by`: someone says it was paid another way, though the bank doesn't show it. */
  const paidIt = (by?: string) => {
    if (!settled()) return
    const press: Press = {}, at = now()
    const payment = (current: BudgetDocument) => cardTracker(current).statements[key]?.ticks?.[SETTLE_PAY_KEY]
    flushSync(() => setDocument(noting(press, current => payment(current) ? current : setSettleTick(current, key, SETTLE_PAY_KEY, billPence, at, by))))
    // Someone else's got there first: the page shows it.
    if (press.before && payment(press.before)) return
    const undo = undoing(press, payment, (current, before) => payment(before) ? current : untick(current))
    show(`Paid the ${month} bill.`, { label: 'Undo', onClick: () => { if (!madeUndo(setDocument, undo)) show(CHANGED_SINCE) } })
  }
  // Each step is saved as it's sent, so money already moved isn't forgotten if the page is left.
  const topUpTick = (step: TopUpStep, at: Date | null, id: string) => {
    if (at && bankMakesMove(document, step.source, { kind: 'pot', potId: pot.id })) return
    setDocument(current => at ? recordPayTopUp(current, key, step.pence, at, id, step.source, today) : undoPayTopUp(current, id))
    setTopping(open => open && { ...open, sentPence: open.sentPence + (at ? step.pence : -step.pence) })
  }
  const toppedUp = (steps: TopUpStep[]) => {
    setTopping(null)
    const total = steps.reduce((sum, step) => sum + step.pence, 0)
    show(`Moved ${pounds(total)} into ${phrase} for the ${month} bill.`)
  }

  const head = <>
    {header(title)}
    <div className="pay-body section">
      <p className="pay-amount-line">
        <button type="button" className="pay-amount button button--quiet" aria-label={`Copy ${pounds(billPence)}`} onClick={() => void copy(billPence)}><span>{pounds(billPence)}</span><Copy aria-hidden="true"/></button>
        <span className="supporting"> · {late ? 'was due' : 'due'} {dueDay(summary.dueDate, today)}</span>
      </p>
      {copied}
    </div>
  </>

  if (record) {
    const outstanding = billOutstanding(document, key)
    const still = outstanding > 0 ? floatParts(document, key) : []
    const otherWay = !!bank && paidAnotherWay(document, key, bank.data), tick = tracker.statements[key]?.ticks?.[SETTLE_PAY_KEY]
    const parts = otherWay ? ['Paid another way', pounds(record.pence), dayOf(record.at)] : [`Paid ${dayOf(record.at)}`, `${pounds(record.pence)} from ${phrase}`, record.floatedPence ? `${pounds(record.floatedPence)} floated` : '',
      record.topUpPence ? `${pounds(record.topUpPence)} topped up` : ''].filter(Boolean)
    return <div className="page-frame page-frame--reading pay-page north-foundation is-paid">
      {head}
      <div className="pay-body section">
        <p className="pay-record">{parts.join(' · ')}</p>
        {outstanding > 0 && still.length > 0 && <p className="note">{pounds(outstanding)} still floated: {still.map(part => part.kind === 'waiting' && part.on?.kind === 'person' ? partName(document, part) : partName(document, part).toLowerCase()).join(', ')}. It moves into {phrase} once {until(document, still)}.</p>}
        {!(tick && isFromBank(tick)) && <p><button type="button" className="button button--quiet" onClick={() => setDocument(untick)}>Untick Paid</button></p>}
      </div>
      {toast}
    </div>
  }

  // What the bill waits on, then what earlier paid bills still owe the pot: the device person's own questions, each other
  // person's, what's to sort and what's on its way back, as lines of their own.
  const asked = (part: FloatPart) => part.kind === 'waiting' && part.on?.kind === 'person' ? part.on.personId : null
  // On a shared device Your questions opens on the first person asked, so that's who "your answers" are.
  const answering = person === 'both' ? transactionsWaiting(document).find(group => group.on.kind === 'person')?.on : null
  const answerer = answering?.kind === 'person' ? answering.personId : person === 'both' ? null : person
  const askFor = (statement: string, personId: string, name: string) => {
    const rows = tracker.transactions.filter(row => row.statementKey === statement && !row.sort && row.waiting?.on.kind === 'person' && row.waiting.on.personId === personId)
    const text = [`${name}, a few ${card.name} rows need your answer:`, ...rows.map(row => `${longDay(row.date)} · ${row.merchant || row.description} · ${pounds(row.amountPence)}${row.waiting?.note ? ` · ${row.waiting.note}` : ''}`)].join('\n')
    void writeClipboard(text).then(() => show(`Copied the list for ${name}.`), () => show('Couldn’t copy'))
  }
  const action = (label: string, onClick: () => void) => <> · <button type="button" className="button button--quiet" onClick={onClick}>{label}<ChevronRight className="chevron" {...contentIcon}/></button></>
  const waitsOn = (statement: string, parts: readonly FloatPart[]) => {
    const from = statement === key ? '' : ` from ${monthName(parseStatementKey(statement)!.closeDate.slice(0, 7))}’s bill`
    const total = (list: readonly FloatPart[]) => pounds(list.reduce((sum, part) => sum + part.pence, 0)) + from
    const mine = parts.filter(part => part.kind === 'waiting' && (asked(part) === null || asked(part) === answerer))
    const theirs = parts.filter(part => asked(part) !== null && asked(part) !== answerer)
    const returning = parts.filter(part => part.kind === 'return'), unsorted = parts.filter(part => part.kind === 'to-sort')
    return [
      mine.length > 0 && <p key={`${statement}:mine`}>{total(mine)} is waiting on your answers{action(`Answer ${mine.reduce((sum, part) => sum + part.count, 0)}`, () => onAnswer(answerer))}</p>,
      ...theirs.map(part => { const id = asked(part)!, name = document.household.adults.find(adult => adult.id === id)?.name ?? 'them'
        return <p key={`${statement}:${part.key}`}>{total([part])} is waiting on {name}{action(`Ask ${name}`, () => askFor(statement, id, name))}</p> }),
      unsorted.length > 0 && <p key={`${statement}:to-sort`}>{total(unsorted)} {from ? 'is still to sort' : 'to sort'}{action('Sort', onSort)}</p>,
      returning.length > 0 && <p key={`${statement}:return`}>{total(returning)} is on its way back as a refund</p>,
    ]
  }
  const answers = [
    cover.toMovePence > 0 && !lost && <p key="move">{movesAreStale(document, today, check.stale) ? MAY_NEED_MOVING : `${pounds(cover.toMovePence)} to move first`}{action('Move', onMove)}</p>,
    ...waitsOn(key, floatParts(document, key)),
    ...lentToPaidBills(document, card, today).flatMap(row => waitsOn(row.statementKey, row.parts)),
    wholeBillMissing(document, key) && <p key="upload">Upload again to see the whole bill{action('Upload', () => setUploading(true))}</p>,
  ].filter(Boolean)
  const payment = summary.payments[0]

  return <div className="page-frame page-frame--reading pay-page north-foundation">
    {head}
    <div className="pay-body section">
      {lost ? null : cover.covered ? <p className="status">✓ {capitalFirst(phrase)} covers it</p>
        : shortPence > 0 ? <p className="status status--attention pay-short">{capitalFirst(phrase)} is {pounds(cover.shortPence)} short · <button type="button" className="button button--quiet" aria-expanded={!!topping} onClick={() => setTopping(open => open ? null : { key, sentPence: 0 })}>Top up<ChevronRight className="chevron" {...contentIcon}/></button></p> : null}
      {topping && !lost && <TopUpPicker document={document} target={{ kind: 'pot', potId: pot.id }} shortPence={cover.shortPence + topping.sentPence} today={today} now={now} onTick={topUpTick} onSteps={toppedUp}/>}

      <div className="pay-step card">
        <p className="pay-step-name">Pay {card.name}</p>
        <p className="supporting">from {phrase} · {payFrom}</p>
        {!linked ? <button type="button" className="button button--primary" onClick={() => paidIt()}>Paid it</button>
          : late && !lost && <><p>{bankIs} doesn’t show this payment.</p><button type="button" className="button button--outline" onClick={() => paidIt(signedIn ?? (person === 'both' ? adultIds[0] : person))}>Paid another way</button></>}
        {(!late || lost) && linked ? <p className="supporting">{lost ? `${check.lineFor(pot.id)}${check.checking ? '' : '.'} Check the bill isn’t already paid.` : `North marks this Paid when ${bankIs} shows it.`}</p>
          : !linked && <p className="supporting">{payment ? `${card.name} shows a payment of ${pounds(-payment.amountPence)} on ${longDay(payment.date)}.` : 'The next Amex upload marks this Paid by itself.'}</p>}
      </div>

      {answers.length > 0 && <section className="section" aria-label="The other answers">
        <div className="section-head"><h2 className="section-title">The other answers</h2></div>
        {answers}
      </section>}
    </div>
    {uploading && <UploadSheet document={document} setDocument={update => { setDocument(update); hold(NONE) }} file={null} onClose={() => setUploading(false)} onSort={() => { setUploading(false); onSort() }}/>}
    {toast}
  </div>
}

const capitalFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
