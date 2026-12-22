import { FieldError } from '../components/ui/FieldError'
import { isHeld, linkedOrder, ordersWithReturns } from '../domain/expectingBack'
import { ReturnLink } from './ReturnLink'
import './SpendingPanels.css'
import './SortRows.css'
import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Check, ChevronDown, ChevronRight, Split } from 'lucide-react'
import { ModalDialog } from '../components/ModalDialog'
import { useMobilePresentation } from '../components/ui'
import type { GoThrough, GoThroughStep } from '../domain/goThrough'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, collapseWhitespace, defaultRuleText, localDate, normaliseDescription, sameDestination, type CardTransaction, type WaitingOn } from '../domain/cardTracker'
import { addRule, clearWaiting, markWaiting, sortDestination, sortTransaction, suggestions, unsortTransaction, updateRule, waitingNetPence, type SuggestionReason } from '../domain/cardSorting'
import { cancelsOut, pickRefundPurchase, refundPlan, refundPurchase, returnedInFull, sortRefund, unlinkRefund, type RefundChoice } from '../domain/cardRefunds'
import { RefundPicker } from './RefundPicker'
import { formatMonth } from '../formatting/month'
import { shortDate } from './cardLabels'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { noting, type Press } from '../domain/undo'
import { sortDestinationGroups, destinationNamer } from './cardLabels'
import { goThroughTitle, pounds, sameReason, signedPounds, transactionMeta, waitedFor, waitingReason } from './spendingFormat'
import { WaitingFields } from './WaitingList'
import { useViewerPerson } from '../state/transferPerson'
import { WAITING_NOTE_MAX } from '../domain/cardTracker'
import { pickerPace, placeImpact } from './sortPace'
import { useFormEdit } from '../state/sharedEditing'
import { useSurprises } from '../state/surprises'
import { SURPRISE_LABEL } from '../domain/surprises'
import { totalsByDestination } from '../domain/cardSplits'
import { longDay } from '../formatting/date'
import { sortNames } from './sortDestinations'
import { cardOf } from './sortText'
import { SurpriseControl, surpriseState } from './SurpriseControl'
import type { EditBase } from '../state/useSharedHouseholdBudget'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  transaction: CardTransaction
  onClose: () => void
  /** After placing it: what to announce. */
  /** What was done, and for a placement what it did to the budget. */
  onSorted: (message: string, press?: Press) => void
  /** After marking it waiting from To sort: what to announce, and the row, for Undo. Changing a mark uses onSorted. */
  onMarked?: (message: string, id: string, press: Press) => void
  /** "Split across pots": open the split editor instead. */
  onSplit?: () => void
  now?: () => Date
  /** For Left and pace against the transaction's month. */
  today?: string
  /** A placed transaction's pot, on Month, for the transaction's month (Spending ↔ Month link F1). */
  onOpenMonth?: (potId: string, month: string) => void
  /**
   * Go through them: the sheet steps through a waiting group, one row at a time. Placing, a new reason or
   * note, Back to To sort and Skip each move on; the parent passes the next row as `transaction`.
   */
  goThrough?: { state: GoThrough; step: GoThroughStep; onSkip: () => void }
  /** Where focus goes on close when the opener has gone (a go-through that emptied its group). */
  returnFocusTo?: () => HTMLElement | null | undefined
  /** Open on "Which purchase is this a refund of?" (a refund's Not this purchase… or Choose, in Review). */
  pickPurchase?: boolean
}

/** How many suggestions show before "All pots and accounts". */
const SHOWN = 6

/**
 * Sort one transaction: tapping a pot places it; each pot shows its Left and pace. "Always put" makes a rule
 * from the tap. Not sure? asks the other person, or Talk it through, with an optional note: either moves the row to
 * Waiting. A split refund's parts place with one tap too. Whatever is pressed submits the row as the panel opened on it,
 * so someone else's change since is never replaced: the panel stays open and says so. A purchase the other adult is
 * keeping a surprise has a panel that only says so.
 */
export function SortSheet(props: Props) {
  const hidden = useSurprises()?.hidden.has(props.transaction.id)
  return hidden ? <SurpriseSheet document={props.document} transaction={props.transaction} onClose={props.onClose} returnFocusTo={props.returnFocusTo}/> : <SortPanel {...props}/>
}

/** A surprise, as the adult it's kept from sees it: what it cost, when, on whose card and in which pot. Nothing to change. */
function SurpriseSheet({ document, transaction, onClose, returnFocusTo }: Pick<Props, 'document' | 'transaction' | 'onClose' | 'returnFocusTo'>) {
  const me = useViewerPerson(document.household.adults.map(adult => adult.id))
  const purchaser = document.household.adults.find(adult => adult.id === transaction.personId)?.name
  const places = totalsByDestination(transaction.sort?.lines ?? [])
  const pot = places.length > 1 ? `Split across ${places.length}` : places[0] && sortNames(document, me).name(places[0].destination)
  return <ModalDialog title={SURPRISE_LABEL} placement="panel" onClose={onClose} returnFocusTo={returnFocusTo} className="north-foundation sort-sheet">
    <p className="sort-sheet-summary"><strong>{signedPounds(transaction.amountPence)}</strong><span>{[longDay(transaction.date), cardOf(document, transaction, me), pot].filter(Boolean).join(' · ')}</span></p>
    <p className="surprise__kept">{purchaser ? `${purchaser} is keeping this a surprise` : 'This is being kept a surprise'}, so that’s all North shows you.</p>
  </ModalDialog>
}

function SortPanel({ document, setDocument, transaction, onClose, onSorted, onMarked, onSplit, now = () => new Date(), today = localDate(), onOpenMonth, goThrough, returnFocusTo, pickPurchase = false }: Props) {
  const compact = useMobilePresentation()
  // Who's viewing: Not sure? offers only the other person (Ada's phone: Ask Ben); a shared device offers everyone.
  const me = useViewerPerson(document.household.adults.map(adult => adult.id))
  // Left and pace for each pot in the transaction's month, so the choice shows its consequence.
  const pace = pickerPace(document, transaction.date.slice(0, 7), today)
  const id = useId()
  const name = destinationNamer(document)
  const tracker = cardTracker(document)
  const person = document.household.adults.find(adult => adult.id === transaction.personId)?.name
  const rule = transaction.sort?.by === 'rule' ? tracker.rules.find(row => row.id === transaction.sort?.ruleId) : undefined
  const current = sortDestination(transaction.sort)
  const placedPot = current?.kind === 'pot' ? document.budget.pots.find(pot => pot.id === current.potId) : undefined
  const [ticked, setAlways] = useState(false)
  // The purchaser's own surprise, not shown yet: no rule is offered for its shop, and none is made.
  const surprises = useSurprises()
  const surprise = surpriseState(surprises, transaction, now())
  // A purchase kept from whoever is looking is never one a refund can be linked to.
  const hidden = surprises?.hidden
  const always = ticked && surprise !== 'on'
  const [ruleText, setRuleText] = useState(defaultRuleText(transaction.merchant))
  const [onlyThisCard, setOnlyThisCard] = useState(false)
  const [changeRule, setChangeRule] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [filter, setFilter] = useState('')
  const [picked, setPicked] = useState<BudgetDestination | undefined>()
  // Which purchase is this a refund of?: the picker is open, or "None of these" was chosen, so it's sorted
  // to a pot by hand with no purchase.
  // A refund leads with its purchase: with no sure match, the sheet opens on Which purchase is it from?
  const leadsWithPurchase = (row: CardTransaction) => row.kind === 'refund' && (pickPurchase || (!row.sort && !row.waiting && !refundPurchase(tracker, row)))
  const [picking, setPicking] = useState(() => leadsWithPurchase(transaction))
  const [unlinked, setUnlinked] = useState(false)
  // Change on a waiting row, or Not sure? on a row in To sort: the reason
  // being chosen. Choosing one swaps the footer to Mark waiting; a pot is placed by tapping it.
  const waiting = transaction.waiting
  const canWait = !waiting && !transaction.sort && transaction.kind !== 'payment'
  const [waitOn, setWaitOn] = useState<WaitingOn | null>(null)
  const [waitNote, setWaitNote] = useState(waiting?.note ?? '')
  const edit = useFormEdit(setDocument)
  /** The budget the panel opened on this row with. */
  const [base, setBase] = useState<EditBase | null>(() => edit.capture())
  // Changing a reason already there writes over what was shown when Change was pressed.
  const [waitBase, setWaitBase] = useState<EditBase | null>(null)
  /** Why the last press wasn't saved, said beside what was pressed. */
  const [kept, setKept] = useState<{ by: 'waiting' | 'purchase' | 'pot' | 'ask' | 'unsort'; text: string }>()
  // A go-through keeps one sheet open (so a phone's sheet doesn't slide up again for every row) and starts each row
  // afresh: its suggestion chosen, nothing ticked, the lists closed.
  const [rowId, setRowId] = useState(transaction.id)
  if (rowId !== transaction.id) {
    setRowId(transaction.id); setAlways(false); setRuleText(defaultRuleText(transaction.merchant)); setOnlyThisCard(false); setChangeRule(false)
    setShowAll(false); setFilter(''); setPicked(undefined); setWaitOn(null); setWaitNote(waiting?.note ?? ''); setKept(undefined); setBase(edit.capture()); setPicking(leadsWithPurchase(transaction)); setUnlinked(false)
  }
  const skipRef = useRef<HTMLButtonElement>(null)
  const firstRow = useRef(true)
  // On to the next row: back to the top, with focus on its suggested pot (or Skip), so Enter walks the group.
  useEffect(() => {
    if (firstRow.current) { firstRow.current = false; return }
    const body = skipRef.current?.closest('.sheet')?.querySelector('.sheet-body') ?? window.document.querySelector('.sort-sheet .sheet-body')
    if (body) body.scrollTop = 0
    ;(body?.querySelector<HTMLButtonElement>('.sort-option[aria-pressed="true"]') ?? skipRef.current)?.focus()
  }, [transaction.id])
  /** Submits a change to the row, and says whether it was saved. */
  const submit = (by: NonNullable<typeof kept>['by'], change: (latest: BudgetDocument) => BudgetDocument, from = base) => {
    const text = edit.apply(from, change)
    setKept(text ? { by, text } : undefined)
    return !text
  }
  const whyKept = (by: NonNullable<typeof kept>['by']) => kept?.by === by && <FieldError alert>{kept.text}</FieldError>
  const waitUnchanged = !!waiting && sameReason(waitOn ?? undefined, waiting.on) && collapseWhitespace(waitNote) === (waiting.note ?? '')
  const saveWaiting = () => {
    if (!waitOn || waitUnchanged) return
    const from = waiting ? waitBase : base, at = edit.time(from, now), press: Press = {}
    if (!submit('waiting', noting(press, latest => markWaiting(latest, transaction.id, waitOn, waitNote, at)), from)) return
    const message = `${transaction.description} is waiting: ${waitingReason(document, waitOn)}.`
    if (!waiting && onMarked) onMarked(message, transaction.id, press)
    else onSorted(message)
  }
  const backToSort = () => { if (submit('waiting', latest => clearWaiting(latest, transaction.id))) onSorted(`${transaction.description} is back in To sort.`) }
  const reason = (value: SuggestionReason) => value === 'last-used' ? 'Used last time' : value === 'own' ? `${person ?? 'Their'}’s card` : value === 'joint' ? 'Joint' : value === 'joint-account' ? 'One-offs' : 'Buffer'
  const merchant = transaction.merchant || normaliseDescription(transaction.description)
  // A refund goes back against its purchase: the same pot, the matching line of a split, or spread across it.
  const purchase = transaction.kind === 'refund' && !unlinked ? refundPurchase(tracker, transaction) : undefined
  const pickable = transaction.kind === 'refund' && !returnedInFull(tracker, transaction)
  const plan = purchase ? refundPlan(purchase, transaction) : undefined
  const refundBack = plan?.kind === 'single' ? plan.destination : undefined
  // A return for an order with items ticked Back is linked to it instead (health 9b); the plain refund match steps aside.
  const isReturn = transaction.kind === 'refund' && (ordersWithReturns(tracker, transaction, today, hidden).length > 0 || !!linkedOrder(tracker, transaction))
  const placeRefund = (choice: RefundChoice, label: string, by: 'purchase' | 'pot' = 'purchase') => {
    if (!purchase) return
    const at = edit.time(base, now)
    if (submit(by, latest => sortRefund(latest, transaction.id, purchase.id, choice, at))) onSorted(`Sorted to ${label}.`)
  }
  const pick = (purchaseId: string) => {
    const at = edit.time(base, now)
    const picked = pickRefundPurchase(document, transaction.id, purchaseId, at)
    if (!picked || !submit('purchase', latest => pickRefundPurchase(latest, transaction.id, purchaseId, at)?.document ?? latest)) return
    const bought = tracker.transactions.find(row => row.id === purchaseId)
    if (picked.result === 'cancelled') onSorted(`Returned in full: ${transaction.description} cancels out ${bought?.description ?? 'the purchase'}${bought?.waiting ? ', which leaves Waiting' : ''}.`)
    else if (picked.result === 'sorted') { const back = sortDestination(cardTracker(picked.document).transactions.find(row => row.id === transaction.id)?.sort); onSorted(`Sorted back to ${back ? name(back) : 'its purchase'}.`) }
    // Still open, to choose the part: its own link isn't a change to look out for.
    else { setPicking(false); setUnlinked(false); setBase(edit.capture()) }
  }
  // While choosing a purchase, the pots and Place step aside: linking is the one action.
  const choosingPurchase = picking && pickable && !isReturn
  // Placed by hand after "None of these": the refund loses its link first.
  const plain = <D extends BudgetDocument>(latest: D) => unlinked ? unlinkRefund(latest, transaction.id) : latest
  const askable = document.household.adults.filter(adult => adult.id !== me)
  const ask = (on: WaitingOn) => {
    const at = edit.time(base, now), press: Press = {}
    if (!submit('ask', noting(press, latest => markWaiting(latest, transaction.id, on, waitNote, at)))) return
    const message = `${transaction.description} is waiting: ${waitingReason(document, on)}.`
    if (onMarked) onMarked(message, transaction.id, press)
    else onSorted(message)
  }
  const options = suggestions(document, transaction).filter(row => !sameDestination(row.destination, refundBack)).slice(0, refundBack ? SHOWN - 1 : SHOWN)
  // The pot ticked: where it is now, else, on a row not sorted yet, the suggestion. A split row ticks none.
  const chosen = picked ?? current ?? (transaction.sort ? undefined : refundBack ?? options[0]?.destination)
  // What placing the suggestion would change, under the pots; every pot shows its Left and pace too.
  const impact = chosen && !sameDestination(chosen, current) ? placeImpact(document, transaction, chosen, today) : undefined

  const place = (destination: BudgetDestination) => {
    if (purchase && !always) { placeRefund(plan?.kind === 'single' && plan.lineIndex !== undefined && sameDestination(destination, plan.destination) ? { lineIndex: plan.lineIndex } : { destination }, name(destination), 'pot'); return }
    const at = edit.time(base, now), press: Press = {}
    const placed = (change: (latest: BudgetDocument) => BudgetDocument) => submit('pot', noting(press, change))
    const lines = [{ amountPence: transaction.amountPence, destination }]
    let message = `Sorted to ${name(destination)}.`
    if (always && ruleText.trim()) {
      const draft = { contains: ruleText, destination, ...(onlyThisCard ? { cardSuffix: transaction.cardSuffix } : {}) }
      const { alsoSorted } = addRule(sortTransaction(plain(document), transaction.id, lines, at), draft, at)
      if (!placed(latest => addRule(sortTransaction(plain(latest), transaction.id, lines, at), draft, at).document)) return
      message += ` New rule for “${normaliseDescription(ruleText)}”${alsoSorted ? `, which sorted ${alsoSorted} more` : ''}.`
    } else if (rule && changeRule && rule.destination) {
      if (!placed(latest => updateRule(sortTransaction(plain(latest), transaction.id, lines, at), rule.id, { contains: rule.contains, ...(rule.cardSuffix ? { cardSuffix: rule.cardSuffix } : {}), destination }))) return
      message += ` The rule for “${rule.contains}” now sorts to it too.`
    } else if (!placed(latest => sortTransaction(plain(latest), transaction.id, lines, at))) return
    onSorted(message, press)
  }
  const option = (destination: BudgetDestination, sub?: string) => {
    const selected = sameDestination(destination, chosen)
    // One tap places it; the pot it's in now does nothing unless a rule is being made or changed.
    const tap = () => { if (waitOn) setWaitOn(null); if (!(sameDestination(destination, current) && transaction.sort?.lines.length === 1 && !always && !(rule && changeRule))) place(destination); else setPicked(destination) }
    return <li key={`${destination.kind}:${destination.kind === 'pot' ? destination.potId : destination.accountId}`}><button type="button" className="pot-option sort-option" aria-pressed={selected && !waitOn} onClick={tap} data-autofocus={goThrough && selected ? true : undefined}>
      <span className="sort-option-text"><span className="sort-option-name">{name(destination)}</span>{sub && <span className="sort-option-sub">{sub}</span>}</span>
      {(() => { const { text, tone } = pace(destination); return text && <span className={`sort-option-left${tone ? ` is-${tone}` : ''}`}>{text}</span> })()}
      {selected && !waitOn && <Check aria-hidden="true"/>}
    </button></li>
  }
  // Always put is offered on a row no rule placed, unless it's a surprise still. The surprise tick box shares its block.
  const offerRule = !purchase && !choosingPurchase && !rule && surprise !== 'on'
  const canSurprise = surprise !== 'none' && document.household.adults.length > 1
  const groups = sortDestinationGroups(document).map(group => ({ ...group, options: group.options.filter(row => !filter.trim() || row.label.toLocaleLowerCase('en-GB').includes(filter.trim().toLocaleLowerCase('en-GB'))) })).filter(group => group.options.length)

  const next = goThrough?.step.next
  const footer = waitOn ? <button type="button" className="button button--primary sort-place" disabled={waitUnchanged} onClick={saveWaiting}>{waitUnchanged ? `Already waiting · ${waitingReason(document, waitOn)}` : `Mark waiting · ${waitingReason(document, waitOn)}`}</button>
    // Go through them: tapping a pot places the row; Skip and the next row sit under them. Back to To sort stays by Change.
    : goThrough ? <div className="sort-go-footer">
      <div className="sort-go-actions">
        <button ref={skipRef} type="button" className="button button--outline sort-go-skip" aria-label="Skip, still waiting" onClick={goThrough.onSkip}>{compact ? 'Skip' : 'Skip · still waiting'}</button>
      </div>
      {next && <p className="sort-go-next">Next: {[next.description, signedPounds(next.amountPence), !compact && next.waiting?.note ? `“${next.waiting.note}”` : ''].filter(Boolean).join(' · ')}</p>}
    </div>
    : undefined

  const count = goThrough?.state.ids.length ?? 0
  const position = goThrough?.step.position ?? 0
  return <ModalDialog title={goThrough ? goThroughTitle(document, goThrough.state.scope) : `Sort ${transaction.description}`} placement="panel" onClose={onClose} returnFocusTo={returnFocusTo} className={`north-foundation sort-sheet${goThrough ? ' sort-go-sheet' : ''}`} footer={choosingPurchase ? undefined : footer}
    description={goThrough && `${position} of ${count}${compact ? '' : ` · ${pounds(goThrough.state.totalPence)}`}`}>
    {goThrough && <div className={`sort-go-progress${count > 12 ? ' is-continuous' : ''}`} aria-hidden="true">
      {count > 12 ? <span className="is-on" style={{ width: `${(position / count) * 100}%` }}/> : goThrough.state.ids.map((row, index) => <span key={row} className={index < position ? 'is-on' : undefined}/>)}
    </div>}
    <p className="sort-sheet-summary">{goThrough && <span className="sort-go-name">{transaction.description}</span>}<strong>{signedPounds(transaction.amountPence)}</strong><span>{transactionMeta(document, transaction)}{transaction.kind === 'refund' ? ' · refund' : ''}</span></p>
    {waiting && <section className="sort-waiting card" aria-label="Waiting">
      <p className="sort-waiting-head"><strong>Waiting · {waitingReason(document, waiting.on)}</strong><span>{(waited => waited === 'today' ? 'Marked today' : `For ${waited}`)(waitedFor(waiting.at, today))}</span></p>
      {waiting.note && !waitOn && <p className="sort-waiting-note">“{waiting.note}”</p>}
      {!waitOn && waitingNetPence(tracker, transaction) !== transaction.amountPence && <p className="sort-waiting-note">{pounds(transaction.amountPence)} bought · {pounds(transaction.amountPence - waitingNetPence(tracker, transaction))} came back · {pounds(waitingNetPence(tracker, transaction))} net</p>}
      {whyKept('waiting')}
      {waitOn ? <>
        <WaitingFields document={document} transaction={transaction} on={waitOn} note={waitNote} onChangeOn={setWaitOn} onChangeNote={setWaitNote} onSubmit={saveWaiting}/>
        <button type="button" className="button button--quiet sort-waiting-cancel" onClick={() => { setWaitOn(null); setWaitNote(waiting.note ?? ''); setKept(undefined) }}>Cancel</button>
      </> : <div className="sort-waiting-actions">
        <button type="button" className="button button--outline" onClick={() => { setKept(undefined); setWaitBase(edit.capture()); setWaitOn(waiting.on); setWaitNote(waiting.note ?? '') }} data-autofocus={goThrough ? undefined : true}>Change</button>
        <button type="button" className="button button--quiet" onClick={backToSort}>Back to To sort</button>
      </div>}
    </section>}
    {placedPot && onOpenMonth && <button type="button" className="button button--quiet sort-open-month" onClick={() => onOpenMonth(placedPot.id, transaction.date.slice(0, 7))}>{placedPot.name} transactions<ChevronRight aria-hidden="true"/></button>}
    {!purchase && !choosingPurchase && rule && <div className="sort-rule-note">
      <p>Sorted by your rule “{rule.contains}”{rule.cardSuffix ? ` on ${person ?? 'this'}’s card` : ''}.</p>
      {rule.destination && <label className="spending-check"><input type="checkbox" checked={changeRule} onChange={event => setChangeRule(event.target.checked)}/>Change the rule too</label>}
    </div>}
    {(offerRule || canSurprise) && <div className="sort-always">
      {offerRule && <label className="spending-check"><input type="checkbox" checked={always} onChange={event => setAlways(event.target.checked)}/>Always put {merchant} in the pot I pick</label>}
      {offerRule && always && <div className="sort-always-fields">
        <label className="spending-field">Matching text<input value={ruleText} onChange={event => setRuleText(event.target.value)} aria-describedby={`${id}-match`}/></label>
        <span id={`${id}-match`} className="sort-always-hint">Any transaction whose description contains this.</span>
        {person && <label className="spending-check"><input type="checkbox" checked={onlyThisCard} onChange={event => setOnlyThisCard(event.target.checked)}/>Only on {person}’s card</label>}
      </div>}
      {canSurprise && <SurpriseControl document={document} transaction={transaction} today={today}/>}
    </div>}
    <ReturnLink key={transaction.id} document={document} setDocument={setDocument} refund={transaction} today={today} now={now} onLinked={message => onSorted(message)}/>
    {whyKept('purchase')}
    {picking && pickable && !isReturn && <RefundPicker document={document} refund={transaction} current={purchase} now={now} onPick={pick}
      onNone={() => { setUnlinked(true); setPicking(false) }} onCancel={() => setPicking(false)}/>}
    {!picking && pickable && !isReturn && !purchase && !unlinked && <div className="sort-refund">
      <p>No purchase matched this refund for sure. Link it to the one it’s for, or put it in a pot below.</p>
      <button type="button" className="button button--outline sort-refund-choose" onClick={() => setPicking(true)}>Which purchase is it from?</button>
    </div>}
    {!picking && purchase && !isReturn && <div className="sort-refund">
      <p>{plan?.kind === 'split' ? `Matches the ${purchase.description} purchase on ${shortDate(purchase.date)}, which was split. Which part came back?`
        : `Matches ${purchase.description} ${pounds(purchase.amountPence)} on ${shortDate(purchase.date)}${plan?.kind === 'unsorted' ? ', which isn’t sorted yet' : ''}.`} It counts in {formatMonth(transaction.date.slice(0, 7)).split(' ')[0]}, the month it arrived.</p>
      {!transaction.sort && cancelsOut(tracker, purchase, transaction) && <>
        <p>It’s the whole amount, so they cancel out: no pot, and neither counts as spending.</p>
        <button type="button" className="button button--primary sort-refund-cancel" onClick={() => pick(purchase.id)}>Returned in full · cancel them out</button>
      </>}
      {pickable && <button type="button" className="button button--quiet sort-refund-change" onClick={() => setPicking(true)}>Not this purchase…</button>}
      {plan?.kind === 'split' && <ul className="sort-options" aria-label="Parts of the purchase">
        {purchase.sort!.lines.map((line, index) => <li key={index}><button type="button" className="pot-option sort-option" onClick={() => placeRefund({ lineIndex: index }, name(line.destination))}>
          <span className="sort-option-text"><span className="sort-option-name">{line.item ?? line.note ?? name(line.destination)}</span>{(() => { const sub = [line.amountPence === -transaction.amountPence ? 'Exact match' : '', line.item ?? line.note ? name(line.destination) : '', isHeld(line) ? 'Expecting back' : ''].filter(Boolean).join(' · '); return sub && <span className="sort-option-sub">{sub}</span> })()}</span><span className="sort-option-amount">{pounds(line.amountPence)}</span>
        </button></li>)}
        <li><button type="button" className="pot-option sort-option" onClick={() => placeRefund({ spread: true }, 'each part of the split')}><span className="sort-option-text"><span className="sort-option-name">Spread across the split</span><span className="sort-option-sub">In proportion to each line</span></span></button></li>
      </ul>}
    </div>}
    {!choosingPurchase && <>
    <h3 className="sort-sheet-question section-title">Where did it go?</h3>
    {whyKept('pot')}
    <ul className="sort-options" aria-label="Suggested pots and accounts">{refundBack && option(refundBack, 'Suggested · Where the purchase went')}{options.map((row, index) => option(row.destination, `${index === 0 && !refundBack ? 'Suggested · ' : ''}${reason(row.reason)}`))}</ul>
    {impact?.text && <p className={`sort-impact${impact.tone ? ` is-${impact.tone}` : ''}`}>{impact.text}</p>}
    <button type="button" className="button button--quiet sort-all-toggle" aria-expanded={showAll} aria-controls={`${id}-all`} onClick={() => setShowAll(value => !value)}>{showAll ? <ChevronDown aria-hidden="true"/> : <ChevronRight aria-hidden="true"/>}All pots and accounts</button>
    {showAll && <div id={`${id}-all`} className="sort-all">
      <label className="spending-field">Find a pot or account<input type="search" value={filter} onChange={event => setFilter(event.target.value)}/></label>
      {groups.map(group => <section key={group.key} aria-label={group.label}><h3 className="sort-group-heading">{group.label}</h3><ul className="sort-options">{group.options.map(row => option(row.destination))}</ul></section>)}
      {!groups.length && <p className="spending-none">No pot or account matches “{filter.trim()}”.</p>}
    </div>}
    {onSplit && <button type="button" className="button button--outline sort-split" onClick={onSplit}><Split aria-hidden="true"/>{transaction.sort && transaction.sort.lines.length > 1 ? 'Change the split' : 'Split across pots'}</button>}
    {canWait && <section className="sort-not-ready" aria-labelledby={`${id}-not-ready`}>
      <h3 className="sort-not-ready-title" id={`${id}-not-ready`}>Not sure?</h3>
      <label className="spending-field">Note (optional)<input className="waiting-note-input" value={waitNote} maxLength={WAITING_NOTE_MAX} onChange={event => setWaitNote(event.target.value)}/></label>
      {whyKept('ask')}
      <div className="sort-not-ready-actions">
        {askable.map(adult => <button key={adult.id} type="button" className="button button--outline" onClick={() => ask({ kind: 'person', personId: adult.id })}>Ask {adult.name}</button>)}
        <button type="button" className="button button--outline" onClick={() => ask({ kind: 'discuss' })}>Talk it through</button>
      </div>
    </section>}
    </>}
    {whyKept('unsort')}
    {transaction.sort && <button type="button" className="button button--quiet sort-unsort" onClick={() => { if (submit('unsort', latest => unsortTransaction(latest, transaction.id))) onSorted(`${transaction.description} is back in To sort.`) }}>Move back to To sort</button>}
  </ModalDialog>
}
