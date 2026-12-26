import { FieldError } from '../components/ui/FieldError'
import { useEffect, useId, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Check, ChevronDown, ChevronRight, CircleAlert, Clock } from 'lucide-react'
import { contentIcon, Sheet, TrendChart, useAmountCopy } from '../components/ui'
import { bankMakesMove, bankName, isClosed, isLinked } from '../domain/bankMakes'
import { answerMove } from '../domain/bankMoveAnswers'
import type { NamedMove } from '../domain/bankMoveNames'
import { isFromBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { learnedMoves } from '../domain/moveQuestions'
import { recordBillPayment, removeBillPayment, updateBillPrice } from '../domain/billPayments'
import { cardTracker, daysBetween, destinationKey, localDate, monthOf, sameDestination, shiftMonth } from '../domain/cardTracker'
import { resolveBudget, type BudgetDestination } from '../domain/monthlyBudget'
import { renewalPriceEditable } from '../domain/recurringBills'
import { lowPot } from '../domain/potLeft'
import { potDetail, type DetailRow, type DueRow, type PotDetail } from '../domain/potDetail'
import { potTrend } from '../domain/spendingTrend'
import { potGroup } from '../domain/potKinds'
import { destinationNames, shortDestinationNames } from '../domain/accountNames'
import { holdsEnough, topUpSources } from '../domain/topUp'
import { saveUsualCover, usualCover } from '../domain/usualCover'
import { dueDay, longDay } from '../formatting/date'
import { timeWhen } from '../formatting/time'
import { potSentence } from '../formatting/trendWords'
import { trendChartProps } from './trendChartProps'
import { BillPaymentForm, type BillPaymentDraft } from './BillPaymentForm'
import { plural, pounds, shortPounds } from './spendingFormat'
import { TopUpPicker } from './TopUpPicker'
import { CopyMove, CoverForm, MovedButton } from './CoverForm'
import { coverView, type CoverChoice } from './coverChoice'
import { UsualCoverForm } from './UsualCoverForm'
import { usePotMoves } from './usePotMoves'
import './PotSheet.css'
import { potFocusTarget } from './potFocus'
import { useSettled } from './onePress'
import { noting, undoing, type Press } from '../domain/undo'
import { useBank } from '../state/bank'
import { useBankCheck } from '../state/useBankCheck'
import { useFormEdit } from '../state/sharedEditing'
import { CHANGED_SINCE, madeUndo } from './placing'
import type { EditBase } from '../state/useSharedHouseholdBudget'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  potId: string
  month: string
  today: string
  /** The last day with card spending, while the upload is behind. */
  staleThrough?: string
  onClose: () => void
  /** Home opens it as a sheet; elsewhere it takes the page's side panel. */
  placement?: 'sheet' | 'panel'
  onTransactions: () => void
  /** The link to the record: "See in Spending" unless the page is Spending. */
  linkLabel?: string
  /** Where an unchecked bills pot's Check balance goes. Spending opens only tracked pots, which never need one. */
  onCheck?: () => void
  /** Home's way to change what the pot is planned to have. */
  onPlan?: () => void
  /** A balance someone types, not typed for a while: what to say of it, and typing it again. */
  old?: { text: string; onCheck: () => void }
  /** Open on finding the shortfall, for a card that already said to. */
  find?: boolean
  /** Finding the card's whole shortfall is finished: the moves made and where from. The caller says so instead of a toast. */
  onFound?: (moveIds: string[], from: string[]) => void
  /** What keeps a pot that's running ahead on plan, when the sentence under its chart doesn't say it. */
  note?: string
  /** Home's pot is running ahead, so changing the plan is the step it offers. */
  ahead?: boolean
  onToast: (text: string, undo?: () => void) => void
  /** Home's pin control: whether this pot is pinned, and who sees that. Absent elsewhere. */
  pin?: { pinned: boolean; note: string; onToggle: () => void }
}

/**
 * Finding money, while it's open. `held` is the amount once it's been copied or a source taken: it doesn't change under
 * someone at their bank, and nor does where it's from. `changing` is the form for another usual cover, with the budget it
 * opened on.
 */
type Finding = { held?: { pence: number }; choice: CoverChoice; changing?: { base: EditBase | null } }

const signed = (pence: number) => pence < 0 ? `−${pounds(-pence)}` : pounds(Math.abs(pence))

/** The figure the card shows, in words. With card spending missing, a short is a floor and what's left a ceiling. */
function answer({ state, pence, usesCard, kind, shortPence }: PotDetail, stale: boolean) {
  // A bills pot's card gives its figure plainly, so its panel does too; the line under it says what is missing.
  const behind = stale && usesCard && kind === 'paced'
  if (state === 'short') return `${pounds(pence)} short`
  if (state === 'left' && shortPence) return `${behind ? 'At least ' : ''}${pounds(shortPence)} short`
  if (state === 'over') return `${behind ? 'At least ' : ''}${pounds(pence)} over`
  if (state === 'unchecked') return 'Not checked'
  if (state === 'covered') return pence ? `Covered, with ${pounds(pence)} spare` : 'Covered'
  return `${behind ? 'Up to ' : ''}${pounds(pence)} ${state}`
}

const monthName = (month: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))

/** Why a linked pot shows less than its budget has over. `amexPot`: "the Amex pot". */
function lowReason({ pence, budgetLeft = 0, shortPence, waitingPence }: PotDetail, amexPot: string) {
  const holds = (shortPence ? -shortPence : pence) + waitingPence, owes = waitingPence > 0 ? `, with ${pounds(waitingPence)} to move to ${amexPot}` : ''
  return `${budgetLeft ? `${pounds(budgetLeft)} of the budget is left, but the` : 'The'} pot has ${pounds(holds)}${owes}.`
}

/** One sentence on why, for the states where the figure alone doesn't say. */
function reason(detail: PotDetail, today: string, low: ReturnType<typeof lowPot>, amexPot: string) {
  const { state, due, deadline, payday, name } = detail
  if (low) return lowReason(detail, amexPot)
  if (state === 'unchecked') return due.length ? `Check ${name}’s balance to see whether it covers what’s due.` : `Check ${name}’s balance to see what’s spare.`
  if (state !== 'short') return ''
  const bill = due.find(row => row.date === deadline)
  if (!bill) return `More has been spent from ${name} than it holds.`
  const when = dueDay(bill.date, today)
  return `${bill.name} is due ${when}${payday ? ', before payday' : ''}.`
}

/** A bill to come or gone, a card row: a name, when, and what it costs, with what can be done about it. */
function Row({ row, pence, note = '', action, onBill }: { row: DetailRow; pence: string; note?: string; action?: string; onBill?: (row: DetailRow) => void }) {
  return <li className="pot-row">
    <span className="pot-row__name">{row.name}
      <span className="supporting">{longDay(row.date)}{note}{row.bill && onBill && action && <>
        {' · '}<button type="button" className="pot-link" aria-label={action === 'Mark paid' ? `Mark ${row.name} as paid` : `${action} ${row.name}`} onClick={() => onBill(row)}>{action}</button>
      </>}</span>
    </span>
    <span className="pot-row__amount">{pence}</span>
  </li>
}

/** The bank shows this bill paid, so there's nothing here to change. */
const byBankBill = ({ bill }: DetailRow) => !!bill?.payment && isFromBank(bill.payment)

/** A line that opens to the rows behind it. */
function Fold({ label, amount, open, onToggle, children }: { label: string; amount: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return <>
    <button type="button" className="pot-fold" aria-expanded={open} onClick={onToggle}>
      <span>{label}{open ? <ChevronDown {...contentIcon}/> : <ChevronRight {...contentIcon}/>}</span>
      <span className="pot-row__amount">{amount}</span>
    </button>
    {open && <ul className="pot-rows pot-rows--within" aria-label={label}>{children}</ul>}
  </>
}

/** What North said a move was, as the last two like it were. */
const learnedWords = ({ answer, pence }: NamedMove, card: string) => answer!.kind === 'spent' ? `Spent outside the ${card}` : answer!.kind === 'untracked-pot' ? `${pence < 0 ? 'To' : 'From'} a pot that isn’t linked` : 'Something else'

// Why a yearly bill can be short: the plan was still saving for it.
const yearly = (row: DetailRow) => (row as DueRow).monthlyPence === undefined ? '' : ' · Yearly'

/** A pot, opened from its card on Home: why it shows what it shows, what is still to come, and what has been spent. */
export function PotSheet({ document, setDocument, potId, month, today, staleThrough, onClose, onTransactions, linkLabel = 'See in Spending', onCheck, old: oldBalance, onPlan, note: paceNote, ahead, find, onFound, onToast, pin, placement = 'panel' }: Props) {
  const detail = potDetail(document, potId, today, month)
  // A tracked pot's month as a line: where it's heading, and the sorted months to judge it by. Typing in a form doesn't redo it.
  const paced = detail?.kind === 'paced'
  const trend = useMemo(() => paced && potGroup(document, potId) === 'tracked' ? potTrend(document, potId, month, today) : undefined, [paced, document, potId, month, today])
  // Find asks for what the pot still needs until it's copied or a source is taken; from then it holds the amount that was shown.
  const [finding, setFinding] = useState<Finding | null>(() => find && detail?.state === 'short' ? { choice: {} } : null)
  const findPence = finding?.held?.pence ?? detail?.pence ?? 0
  const { stale: stalePots, lineFor } = useBankCheck(document, today)
  const sources = finding ? topUpSources(document, { kind: 'pot', potId }, today, stalePots) : []
  const usual = finding ? usualCover(document, potId) : undefined
  const view = coverView({ sources, usual, pence: findPence, choice: finding?.choice ?? {}, held: !!finding?.held })
  const choose = (choice: CoverChoice) => setFinding(current => current && { ...current, choice })
  const amountCopy = useAmountCopy(findPence)
  // Covered by someone else before a source was taken, or by a move the bank shows: there's nothing to find, so the pot
  // shows its answer. Nor is there while the bank can't be reached, unless someone may be at theirs with an amount.
  if (finding && !finding.changing && detail && (detail.state !== 'short' ? !finding.held || isLinked(document, potId) : !finding.held && stalePots.has(potId))) setFinding(null)
  const moves = usePotMoves(setDocument, potId, 'find')
  const found = useRef(false)
  // An overspent pot opens on what was spent.
  const [open, setOpen] = useState<Record<string, boolean>>((): Record<string, boolean> => onPlan && detail?.state === 'over' ? { spent: true } : {})
  const fold = (key: string) => ({ open: !!open[key], onToggle: () => setOpen(current => ({ ...current, [key]: !current[key] })) })
  // The bill being marked paid or changed, and a different price just paid, to offer to the plan.
  const [marking, setMarking] = useState<DetailRow | null>(null)
  const [price, setPrice] = useState<{ itemId: string; name: string; pence: number; plannedPence: number; from: string; base: EditBase | null } | null>(null)
  // A bill's form, and a price offered to the plan, submit what they showed.
  const budgetEdit = useFormEdit(setDocument)
  const [markingBase, setMarkingBase] = useState<EditBase | null>(null)
  const [kept, setKept] = useState<string>()
  const mark = (row: DetailRow) => { setKept(undefined); setMarkingBase(budgetEdit.capture()); setMarking(row) }
  const data = useBank()?.data, learned = useMemo(() => data ? learnedMoves(document, data, potId, month) : [], [document, data, potId, month])
  const formId = useId()
  // Swapping between the pot, Find and its forms takes the focused button with it: send focus to what replaced it.
  const answerRef = useRef<HTMLParagraphElement>(null), findRef = useRef<HTMLDivElement>(null)
  const wasAway = useRef(false)
  const away = marking ? 'marking' : !finding ? '' : finding.changing ? 'changing' : view.split ? 'picker' : 'one tap'
  useEffect(() => {
    if (away) findRef.current?.focus()
    else if (wasAway.current) answerRef.current?.focus()
    wasAway.current = !!away
  }, [away])
  // What swaps the sheet's contents waits half a second after they last did, as the next button can be under the same finger.
  const settled = useSettled(away, !!find)
  const cancelFind = () => { if (settled()) setFinding(null) }
  if (!detail) return null
  const lost = lineFor(potId), byBank = isLinked(document, potId)
  const { name, state, kind, sum, due, waiting, waitingPence, spent } = detail
  const stale = !!staleThrough
  const short = state === 'short'
  const tracked = cardTracker(document).cards[0], card = tracked?.name ?? 'card'
  // Below zero when more has moved out than is spent from here now: a purchase sorted elsewhere since, or a refund.
  const toComeBack = waitingPence < 0, waitingLabel = `${card}, ${toComeBack ? 'to come back' : 'not moved'}`
  const low = state === 'left' ? lowPot({ leftPence: detail.pence, budgetLeft: detail.budgetLeft, shortPence: detail.shortPence }) : undefined
  // With nothing in it, where spending is heading says nothing useful.
  const empty = low === 'empty' || low === 'short'
  const amexPot = document.budget.pots.find(pot => pot.id === tracked?.setAside?.potId)?.name
  const closed = isClosed(document, potId), closedAt = `Closed at ${bankName(document, potId)}`
  const why = closed ? `${lost}.` : reason(detail, today, low, amexPot ? `the ${amexPot} pot` : `the ${card}`)
  const missing = !closed && staleThrough && detail.usesCard ? `${plural(daysBetween(staleThrough, today), 'day')} of ${card} spending ${daysBetween(staleThrough, today) === 1 ? 'isn’t' : 'aren’t'} in yet, so ${name} may have less.` : ''
  const old = state === 'unchecked' ? undefined : oldBalance
  // A linked pot's balance is the bank's, moves and all, so it says when that was read.
  const checked = closed ? closedAt : lost ?? (old || !detail.checkedAt ? '' : byBank ? `Checked ${timeWhen(detail.checkedAt, today)}` : `Checked ${longDay(localDate(new Date(detail.checkedAt)))}${detail.movedSinceCheck ? ', with moves since' : ''}`)
  const names = destinationNames(document.budget, document.household.adults)
  // Two people can each have a "Spending" pot: then the title says whose this is.
  const title = document.budget.pots.filter(pot => pot.name === name).length > 1 ? names({ kind: 'pot', potId }) : name

  const sourceName = shortDestinationNames(document.budget, document.household.adults)

  /** Save the record, or (`null`) take it away, with Undo back to what was there. */
  const record = (row: DetailRow, draft: BillPaymentDraft | null) => {
    const { itemId, month: billMonth, plannedPence, payment: before } = row.bill!
    const press: Press = {}, now = budgetEdit.time(markingBase)
    const failed = budgetEdit.apply(markingBase, noting(press, current => draft ? recordBillPayment(current, { itemId, month: billMonth, ...draft }, now) : removeBillPayment(current, itemId, billMonth)))
    setKept(failed)
    if (failed) return
    setMarking(null)
    const item = resolveBudget(document.budget, billMonth).items.find(entry => entry.id === itemId)
    setPrice(draft && draft.pence !== plannedPence && item && renewalPriceEditable(item)
      ? { itemId, name: row.name, pence: draft.pence, plannedPence, from: shiftMonth(billMonth > monthOf(today) ? billMonth : monthOf(today), 1), base: budgetEdit.capture() } : null)
    onToast(draft ? `${row.name} marked paid` : `${row.name} no longer marked paid`,
      () => {
        setPrice(null)
        const paymentIn = (current: BudgetDocument) => current.card?.billPayments?.find(payment => payment.itemId === itemId && payment.month === billMonth)
        if (!madeUndo(setDocument, undoing(press, paymentIn, current => before ? recordBillPayment(current, before, new Date(before.at)) : removeBillPayment(current, itemId, billMonth)))) onToast(CHANGED_SINCE)
      })
  }
  /** The shortfall is found: say what was moved since the last time it was, some of it perhaps before a Cancel, with Undo for all of that. */
  const finish = () => {
    const { ids, from, pence, undo } = moves.finish()
    setFinding(null)
    if (find && onFound) { found.current = true; onFound(ids, [...new Set(from.map(sourceName))]) }
    else onToast(`${pounds(pence)} moved to ${name}`, () => { if (!undo()) onToast(CHANGED_SINCE) })
    // Home opened this to fix the pot: done, so show Home.
    if (find) onClose()
  }
  const changeCover = () => {
    if (!settled()) return
    setKept(undefined)
    setFinding(current => current && ({ ...current, changing: { base: budgetEdit.capture() } }))
  }
  const closeCoverForm = () => { if (!settled()) return; setKept(undefined); setFinding(current => current && { ...current, changing: undefined }) }
  const saveCover = (next: BudgetDestination | undefined) => {
    if (!settled()) return
    const failed = budgetEdit.apply(finding!.changing!.base, current => saveUsualCover(current, potId, next))
    setKept(failed)
    // The new one starts afresh: suggested, or the picker when it holds too little.
    const row = sources.find(source => sameDestination(source.source, next))
    if (!failed) setFinding(current => current && { held: current.held, choice: row && !holdsEnough(row, findPence) ? { split: true } : {} })
  }
  /** North said what it was by itself; it wasn't that, so ask after all. */
  const askAgain = (move: NamedMove) => {
    setDocument(current => answerMove(current, move, { kind: 'ask' }))
    onToast(`${pounds(Math.abs(move.pence))} is back in moves to explain`)
    answerRef.current?.focus()
  }
  const footer = marking ? <>
      <button type="button" className="button button--quiet" onClick={() => setMarking(null)}>Cancel</button>
      <button type="submit" form={formId} className="button button--primary">{marking.bill!.payment ? 'Save' : 'Mark as paid'}</button>
    </> : finding?.changing ? undefined
    : finding !== null ? <>
      <button type="button" className="button button--quiet" onClick={cancelFind}>Cancel</button>
      {!view.split && (view.selected && bankMakesMove(document, view.selected.source, { kind: 'pot', potId }) ? <CopyMove pence={findPence}/> : <MovedButton pence={findPence} selected={view.selected} usual={usual} onMoved={(source, pence) => { moves.move(source, pence, new Date()); finish() }}/>)}
    </>
    : short && lost ? undefined
    : short || state === 'unchecked' && onCheck
      ? <button type="button" className="button button--primary" onClick={short ? () => { if (settled()) setFinding({ choice: {} }) } : onCheck}>{short ? `Find ${pounds(detail.pence)} for ${name}` : 'Check balance'}</button>
      // Nothing covers an overspend, so what there is to do is see what went and change the plan.
      : onPlan && kind === 'paced' && (state === 'over' || ahead) ? <button type="button" className="button button--primary" onClick={onPlan}>Change the plan</button>
      : undefined
  const spentHere = spent.filter(row => !row.elsewhere)
  const sentence = trend && !empty ? potSentence(trend) : ''

  return <Sheet title={marking ? marking.name : finding?.changing ? `Usual cover for ${title}` : finding && !view.split ? `Find ${shortPounds(findPence)} for ${title}` : title} placement={placement} dismissOnScrim className="north-foundation pot-sheet" onClose={onClose} footer={footer}
    returnFocusTo={() => found.current ? window.document.querySelector<HTMLElement>('.home-todo') : potFocusTarget(potId)}>
    {marking
      ? <div ref={findRef} tabIndex={-1} role="group" aria-label={`${marking.bill!.payment ? 'Change' : 'Mark'} ${marking.name}${marking.bill!.payment ? '' : ' as paid'}`}>
        {kept && <FieldError alert>{kept}</FieldError>}
        <BillPaymentForm id={formId} document={document} potId={potId} today={today} plannedPence={marking.bill!.plannedPence} payment={marking.bill!.payment}
          onSave={draft => record(marking, draft)} onRemove={() => record(marking, null)}/>
      </div>
      : finding?.changing
      ? <div ref={findRef} tabIndex={-1} role="group" aria-label={`Usual cover for ${name}`} className="usual-cover">
        {kept && <FieldError alert>{kept}</FieldError>}
        <UsualCoverForm id={formId} document={document} potId={potId} onSave={saveCover}/>
        <div className="usual-cover__actions">
          <button type="submit" form={formId} className="button button--primary">Save</button>
          <button type="button" className="button button--quiet" onClick={closeCoverForm}>Cancel</button>
        </div>
      </div>
      : finding && !view.split
      ? <div ref={findRef} tabIndex={-1} role="group" aria-label={`Find ${shortPounds(findPence)} for ${name}`} className="usual-cover">
        <p className="supporting">Move it in your banking app, then record it here.</p>
        <span className="step__actions">
          <button type="button" className="button button--quiet" onClick={() => {
            setFinding(current => current && { ...current, held: { pence: findPence }, choice: { ...current.choice, ...view.selected ? { pick: destinationKey(view.selected.source) } : {} } })
            void amountCopy.copyAmount()
          }}>Copy {shortPounds(findPence)}</button>
          <span className="step__copy-state" role="status">{finding.held && amountCopy.result && <>{amountCopy.result === 'Copied' && <Check {...contentIcon}/>}{amountCopy.result}</>}</span>
        </span>
        <CoverForm document={document} potId={potId} sources={sources} {...view} onChoose={choose}/>
        {view.usually && <button type="button" className="button button--quiet form-start" onClick={changeCover}>Change the usual cover</button>}
      </div>
      : finding !== null
      ? <div ref={findRef} tabIndex={-1} aria-label={`Find ${pounds(findPence)} for ${name}`} role="group">
        <TopUpPicker document={document} target={{ kind: 'pot', potId }} shortPence={findPence} today={today} usual={usual} picked={finding.choice.pick} onPick={pick => choose({ pick, split: true })} onStart={() => setFinding({ held: { pence: findPence }, choice: { split: true } })}
          onTick={moves.tick} onSteps={finish}/>
      </div>
      : <div className="pot-detail">
        <div className="pot-answer">
          <p ref={answerRef} tabIndex={-1} className="status status--item">{(closed || short || low === 'short' || state === 'over') && <CircleAlert {...contentIcon}/>}{!closed && state === 'unchecked' && <Clock {...contentIcon}/>}{closed ? closedAt : answer(detail, stale)}</p>
          {old && <p className="supporting">{old.text}</p>}
          {why && <p>{why}</p>}
          {paceNote && !empty && !closed && <p>{paceNote}</p>}
          {kind === 'bills' && sum.length > 0 && sum[0]!.pence < 0 && <p className="supporting">North works out less than nothing in {name}. Check its balance.</p>}
        </div>
        {old && <p><button type="button" className="button button--outline" onClick={old.onCheck}>Check balance</button></p>}
        {trend && <div className="pot-trend">
          {sentence && <p>{sentence}</p>}
          <TrendChart size="panel" {...trendChartProps(trend, name, month, empty)}/>
        </div>}
        {price && kept && <FieldError alert>{kept}</FieldError>}
        {price && <div className="pot-price">
          <p>You paid {pounds(price.pence)} for {price.name}. Your plan says {pounds(price.plannedPence)}.</p>
          <div className="pot-price__actions">
            <button type="button" className="button button--outline" onClick={() => { const failed = budgetEdit.apply(price.base, current => updateBillPrice(current, price.itemId, price.from, price.pence)); setKept(failed); if (!failed) setPrice(null) }}>Update from {monthName(price.from)}</button>
            <button type="button" className="button button--quiet" onClick={() => setPrice(null)}>Keep</button>
          </div>
        </div>}
        {/* The parts of the answer, each with what's behind it: the headline is their total, so there's no total row. */}
        {sum.length > 0 && <ul className="pot-rows pot-sum" aria-label="How this adds up">
          {kind === 'bills' ? <>
            <li className="pot-row">
              <span className="pot-row__name">In {name}{checked && <span className="supporting">{checked}</span>}</span>
              <span className="pot-row__amount">{signed(sum[0]!.pence)}</span>
            </li>
            {due.map(row => <Row key={row.key} row={row} pence={signed(-row.pence)} note={yearly(row)} action="Mark paid" onBill={mark}/>)}
            {waitingPence !== 0 && <li className="pot-more">
              {waiting.length > 0
                ? <Fold label={waitingLabel} amount={signed(-waitingPence)} {...fold('waiting')}>{waiting.map(row => <Row key={row.key} row={row} pence={signed(toComeBack ? -row.pence : row.pence)}/>)}</Fold>
                : <div className="pot-row"><span className="pot-row__name">{waitingLabel}</span><span className="pot-row__amount">{signed(-waitingPence)}</span></div>}
            </li>}
          </> : sum.map(part => part.label === 'Spent' && spent.length > 0
            ? <li key={part.label} className="pot-more"><Fold label="Spent" amount={signed(part.pence)} {...fold('spent')}>
              {spent.map(row => <Row key={row.key} row={row} pence={signed(row.pence)} note={row.elsewhere ? ` · Paid from ${row.elsewhere}` : row.byCard ? ` · ${card}` : ''} action={byBankBill(row) ? undefined : 'Change'} onBill={mark}/>)}
            </Fold></li>
            : <li key={part.label} className="pot-row"><span className="pot-row__name">{part.label}</span><span className="pot-row__amount">{signed(part.pence)}</span></li>)}
        </ul>}
        {/* Bills the sum doesn't hold: before a first balance, or on a spending pot. */}
        {due.length > 0 && (kind === 'paced' || sum.length === 0) && <section aria-labelledby="pot-due">
          <h3 id="pot-due">Still to come</h3>
          <ul className="pot-rows" aria-label="Still to come">{due.map(row => <Row key={row.key} row={row} pence={pounds(row.pence)} note={yearly(row)} action="Mark paid" onBill={mark}/>)}</ul>
        </section>}
        {kind === 'paced' && waitingPence > 0 && <div className="pot-more">
          {waiting.length > 0
            ? <Fold label="Not moved yet" amount={pounds(waitingPence)} {...fold('waiting')}>{waiting.map(row => <Row key={row.key} row={row} pence={signed(row.pence)}/>)}</Fold>
            : <p className="supporting">{pounds(waitingPence)} of {card} spending is still in the pot, waiting to move.</p>}
        </div>}
        {kind === 'bills' && spent.length > 0 && <div className="pot-more">
          <Fold label="Gone out" amount={pounds(spentHere.reduce((all, row) => all + row.pence, 0))} {...fold('spent')}>
            {spent.map(row => <Row key={row.key} row={row} pence={signed(row.pence)} note={row.elsewhere ? ` · Paid from ${row.elsewhere}` : row.bill?.payment && !byBankBill(row) ? ' · Marked paid' : row.byCard ? ` · ${card}` : ''} action={byBankBill(row) ? undefined : 'Change'} onBill={mark}/>)}
          </Fold>
        </div>}
        {learned.length > 0 && <div className="pot-more">
          <Fold label="Moves explained" amount={pounds(learned.reduce((all, move) => all + Math.abs(move.pence), 0))} {...fold('explained')}>
            {learned.map(move => { const moved = longDay(localDate(new Date(move.at))); return <li key={move.key} className="pot-row">
              <span className="pot-row__name">{learnedWords(move, card)}<span className="supporting">{moved} · same as before · <button type="button" className="pot-link" aria-label={`Undo ${pounds(Math.abs(move.pence))} on ${moved}`} onClick={() => askAgain(move)}>Undo</button></span></span>
              <span className="pot-row__amount">{signed(move.pence)}</span>
            </li> })}
          </Fold>
        </div>}
        {pin && <div className="pot-end">
          <button type="button" className="button button--outline" onClick={pin.onToggle}>{pin.pinned ? 'Unpin from Home' : 'Pin to Home'}</button>
          <p className="supporting">{pin.note}</p>
        </div>}
        {(missing || detail.inSpending || lost && !closed && kind === 'paced') && <div className="pot-end">
          {lost && !closed && kind === 'paced' && <p className="supporting">{lost}{lost.endsWith('…') ? '' : `, so ${name} may have less.`}</p>}
          {missing && <p className="supporting">{missing}</p>}
          {detail.inSpending && <button type="button" className="pot-link" onClick={onTransactions}>{linkLabel}</button>}
        </div>}
      </div>}
  </Sheet>
}
