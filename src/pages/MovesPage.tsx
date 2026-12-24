import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Check, ChevronRight, Circle, CircleCheck } from 'lucide-react'
import { contentIcon, EmptyState, PageHeader } from '../components/ui'
import { useStepCopy } from '../components/ui/useStepCopy'
import { bankMakesCardMove, bankName, bankPays } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, destinationKey, localDate } from '../domain/cardTracker'
import { freshness } from '../domain/householdState'
import { dismissedMoves, dismissMove, holdRows, isMade, movesModel, tickAllMoves, tickMove, undoDismissal, untickMove, type Dismissed, type HeldRows, type MoveItem, type MoveRow, type MovesModel } from '../domain/moves'
import { reviewFlow } from '../domain/reviewFlow'
import { sortPots } from '../domain/sortPreview'
import { longDayDate } from '../formatting/date'
import { monthName } from '../formatting/month'
import { timeWhen } from '../formatting/time'
import { useBankCheck } from '../state/useBankCheck'
import { useViewerPerson } from '../state/transferPerson'
import { ticksText } from './bankText'
import { shortAccountLabels } from './budgetLabels'
import { copyText } from './copyHint'
import { sortNames } from './sortDestinations'
import { SortPots } from './SortPots'
import { direction } from './sortText'
import { plural, pounds, sentAllLabel, spendingBasis } from './spendingFormat'
import './MovesPage.css'
import { useSharedEditing } from '../state/sharedEditing'
import { useAskedAgain } from './onePress'
import { useHeld } from './useHeldMoves'

const NONE: HeldRows = new Map()
/** The rows covered another way, as something to open and focus beside the steps. */
const COVERED = 'covered'

/** What sending the moves did, for the toast where Moves returns to: "Sorted 4 · moved £140.59", and its Undo. */
export type MovesDone = { text: string; undo?: (current: BudgetDocument) => BudgetDocument }

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** Every move is sent: back to whatever opened Moves, with the toast to show there. */
  onDone: (done: MovesDone) => void
  /** A pot's transactions on Spending, for a month. */
  onOpenMonth?: (potId: string | null, month: string) => void
  today?: string
  now?: () => Date
}

/** The amount the page is about and what's behind it: to move, or moved once every step is done. */
function lead({ totalPence, intoPence, backPence }: MovesModel, rows: number, done: boolean): { amount: string; why: string } {
  const amount = pounds(Math.abs(totalPence)), amex = plural(rows, 'Amex row')
  if (!totalPence) return { amount: done ? 'All moves made' : 'These moves cancel out', why: `${pounds(intoPence)} goes into the Amex pot and ${pounds(backPence)} comes back out` }
  return {
    amount: done ? `${amount} moved ${direction(totalPence)}` : `Move ${amount} ${direction(totalPence)}`,
    why: totalPence < 0 ? `What ${amex} gave back to your pots${intoPence ? `, less ${pounds(intoPence)} going in` : ''}`
      : `What ${amex} took from your pots${backPence ? `, less ${pounds(backPence)} going back` : ''}`,
  }
}

/**
 * Moves: the transfers behind Sort's one amount, as steps grouped by the account they leave, the Amex pot's own first,
 * then any money going back out of it. Sent it ticks one and records who and when; the last button ticks the rest and
 * returns to what opened Moves, with the toast. Both record the rows as first shown (`holdRows`). A row from a bill already
 * paid names it, and can be left out as covered another way. A row the bank shows has no Sent it: it's done when the bank
 * says so, and isn't asked for while the bank can't be checked.
 */
export function MovesPage({ document, setDocument, onDone, onOpenMonth, today = localDate(), now = () => new Date() }: Props) {
  const { held, hold } = useHeld(NONE)
  const check = useBankCheck(document, today, { asks: true })
  const model = movesModel(document, today, held, check.stale)
  hold(holdRows(held, model))
  const again = useAskedAgain()
  const { copy } = useStepCopy()
  const me = useViewerPerson(document.household.adults.map(adult => adult.id))
  const signedIn = useSharedEditing()?.adultId
  const by = signedIn ?? (me === 'both' ? '' : me)
  const names = sortNames(document, me)
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  // Read once: how many rows were sorted on the way (Sort passes it).
  const [sorted] = useState(() => Number(window.history.state?.northSorted) || 0)
  const [said, setSaid] = useState('')
  // Whether the last copy worked stays beside its button until another, or until that's no longer the amount to send, so
  // it's still there after a trip to the bank.
  const [copied, setCopied] = useState<{ key: string; pence: number; worked: boolean } | null>(null)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  // A ticked step swaps Sent it for Undo, so focus follows to the button in its place.
  const steps = useRef(new Map<string, HTMLElement>())
  const focusStep = useRef<string | null>(null)
  useEffect(() => {
    if (!focusStep.current) return
    steps.current.get(focusStep.current)?.querySelector<HTMLElement>('.step__sent, .step__undo, .moves-covered__toggle')?.focus()
    focusStep.current = null
  })

  const review = reviewFlow(document, today)
  const hub = cardTracker(document).cards.find(card => card.setAside)?.setAside?.potId, hubBank = hub && bankPays(document) ? bankName(document, hub) : ''
  const rows = [...model.accounts.flatMap(account => account.rows), ...model.backTo]
  const unmade = rows.filter(row => !isMade(row)), left = unmade.length, byBank = (row: MoveRow) => bankMakesCardMove(document, row.destination)
  // With the bank ticking some, only yours are sent together, and a lone one has its own Sent it.
  const shared = rows.some(byBank), toSend = shared ? unmade.filter(row => !byBank(row)) : unmade
  const ids = [...new Set((model.leftOnly ? unmade : rows).flatMap(row => row.items.map(item => item.transaction.id)))]
  const { amount, why } = lead(model, ids.length, !left)
  // Only the pots the moves come from or go back to: Sort's watched pot isn't part of them unless it is one.
  const moving = new Set(rows.map(row => row.destination.kind === 'pot' ? row.destination.potId : ''))
  const pots = sortPots(document, { placements: [], placed: [], moving: ids, person: me, today }).filter(pot => moving.has(pot.potId))

  const tick = (move: MoveRow, text: string) => {
    if (!move.tickId && again.tail(move.key)) return
    setDocument(current => move.tickId ? untickMove(current, move.tickId) : tickMove(current, move.key, by, now(), today, move))
    if (move.tickId) again.undone()
    else again.sent(move.key)
    setSaid(move.tickId ? `${text}: back to do. No money was moved.` : `${text}: done`)
    focusStep.current = move.key
  }
  const dismiss = (move: MoveRow, { transaction }: MoveItem) => {
    const at = now(), id = crypto.randomUUID()
    if (dismissMove(document, transaction.id, move.key, by, at, today, id) === document) {
      // The row was held on screen, and someone has re-sorted it since: show the step as it is now.
      hold(new Map([...held].filter(([key]) => key !== move.key)))
      setSaid(`${transaction.description} was sorted somewhere else since. The moves are up to date now.`)
      return
    }
    setDocument(current => dismissMove(current, transaction.id, move.key, by, at, today, id))
    setSaid(`${transaction.description}: covered another way. No money was moved.`)
    focusStep.current = COVERED
  }
  const undismiss = (row: Dismissed) => {
    setDocument(current => undoDismissal(current, row.id))
    setSaid(`${row.transaction.description}: back to do. No money was moved.`)
    focusStep.current = destinationKey(row.destination)
  }
  const copyAmount = async (move: MoveRow) => {
    const worked = await copy(move.pence, false)
    setCopied({ key: move.key, pence: move.pence, worked })
    setSaid(worked ? `${pounds(move.pence)} copied` : `Couldn’t copy ${pounds(move.pence)}. Type ${copyText(move.pence)} in your banking app.`)
  }
  const finish = () => {
    const at = now(), id = crypto.randomUUID()
    const result = tickAllMoves(document, by, at, today, rows, id)
    // Recorded on the latest budget: someone else can have moved one in the same moment.
    setDocument(current => tickAllMoves(current, by, at, today, rows, id).document)
    const back = new Set(model.backTo)
    const text = pounds(Math.abs(shared && left ? toSend.reduce((sum, row) => sum + (back.has(row) ? -row.pence : row.pence), 0) : model.totalPence))
    // Every step already done: this records nothing, so there's nothing to undo.
    onDone({ text: sorted ? `Sorted ${sorted} · moved ${text}` : `Moved ${text}`, ...result.document !== document ? { undo: result.undo } : {} })
  }

  const toggle = (key: string) => setOpen(current => { const next = new Set(current); if (!next.delete(key)) next.add(key); return next })
  const rowName = ({ transaction, paidBill }: MoveItem) => `${transaction.description}${paidBill ? ` · from ${monthName(paidBill)}’s bill` : ''}`
  const coveredButton = (move: MoveRow, item: MoveItem) => item.paidBill && <button type="button" className="button button--quiet" aria-label={`Covered another way: ${item.transaction.description}`} onClick={() => dismiss(move, item)}>Covered another way</button>
  const step = (move: MoveRow, text: string) => {
    const id = `move-${move.key.replace(/[^\w-]/g, '-')}`, shown = open.has(move.key), made = isMade(move)
    const name = document.household.adults.find(adult => adult.id === move.tickedBy)?.name
    return <li key={move.key} className={`step step--${made ? 'done' : 'todo'}`} ref={node => { if (node) steps.current.set(move.key, node); else steps.current.delete(move.key) }}>
      <span className="step__marker">{made ? <CircleCheck {...contentIcon}/> : <Circle {...contentIcon}/>}</span>
      <span className="step__line"><span className="step__text" id={id}>{text}</span>{move.moved && <span className="step__note supporting">{pounds(move.moved.pence)} moved {timeWhen(move.moved.at, today)}</span>}{move.fromBank && <span className="step__state supporting">Moved {timeWhen(move.tickedAt!, today)}{move.ahead && ' · waiting for purchases to be sorted'}</span>}{move.tickId && <span className="step__state supporting">{name && move.tickedBy !== me ? `Made by ${name}` : 'Done'}</span>}</span>
      {made ? move.tickId && <button type="button" className="button button--quiet step__undo" aria-describedby={id} onClick={() => tick(move, text)}>Undo</button> : <>
        <span className="step__actions">
          <button type="button" className="button button--quiet" onClick={() => void copyAmount(move)}>Copy {pounds(move.pence)}</button>
          {copied?.key === move.key && copied.pence === move.pence && <span className="step__copy-state">{copied.worked ? <><Check {...contentIcon}/>Copied</> : 'Couldn’t copy'}</span>}
          {move.items.length === 1 ? <><span className="step__row supporting">{rowName(move.items[0]!)}</span>{coveredButton(move, move.items[0]!)}</>
            : <button type="button" className="button button--quiet step__covers" aria-expanded={shown} aria-describedby={id} onClick={() => toggle(move.key)}>{plural(move.items.length, 'row')}<ChevronRight className="chevron" {...contentIcon}/></button>}
        </span>
        {!byBank(move) && <button type="button" className="button button--outline button--small step__sent" aria-describedby={id} onClick={() => tick(move, text)}>Sent it</button>}
        {shown && move.items.length > 1 && <ul className="step__rows supporting" aria-label={`Rows in ${text}`}>{move.items.map(item => <li key={item.transaction.id}><span>{rowName(item)}{coveredButton(move, item)}</span><span>{pounds(item.pence)}</span></li>)}</ul>}
      </>}
    </li>
  }
  const ticks = (moves: MoveRow[]) => { const count = moves.filter(row => !isMade(row) && byBank(row)).length; return count ? `. ${ticksText(hubBank, count)}` : '' }
  const group = (id: string, name: string, meta: string, moves: MoveRow[], text: (move: MoveRow) => string) => <li key={id}>
    <div className="pay-row figure-row" role="group" aria-labelledby={`moves-${id}`}>
      <h3 className="pay-row__name" id={`moves-${id}`}>{name}</h3>
      <p className="pay-row__meta supporting">{meta}{ticks(moves)}</p>
      <ol className="steps pay-row__body" aria-labelledby={`moves-${id}`}>{moves.map(move => step(move, text(move)))}</ol>
    </div>
  </li>
  // Under its account a pot is its plain name; on its own, the owner follows when two pots share it.
  const from = (move: MoveRow) => `${pounds(move.pence)}${move.moved ? ' more' : ''} from ${move.destination.kind === 'pot' ? move.label : names.name(move.destination)}`
  const back = (move: MoveRow) => `${pounds(move.pence)}${move.moved ? ' more' : ''} back to ${names.name(move.destination).replace(' ·', '\u00a0·')}`

  const covered = dismissedMoves(document, today), showCovered = open.has(COVERED)
  const coveredRows = covered.length > 0 && <div className="moves-covered" ref={node => { if (node) steps.current.set(COVERED, node); else steps.current.delete(COVERED) }}>
    <button type="button" className="button button--quiet step__covers moves-covered__toggle" aria-expanded={showCovered} onClick={() => toggle(COVERED)}>{covered.length} covered another way<ChevronRight className="chevron" {...contentIcon}/></button>
    {showCovered && <ul className="step__rows supporting" aria-label="Covered another way">{covered.map(row => <li key={row.id}>
      <span>{rowName(row)}<button type="button" className="button button--quiet" aria-label={`Undo: ${row.transaction.description}`} onClick={() => undismiss(row)}>Undo</button></span><span>{pounds(row.pence)}</span></li>)}</ul>}
  </div>

  return <div className="page-frame page-frame--reading moves-page north-foundation">
    <PageHeader title="Moves" titleText="Moves" date={longDayDate(today)} basis={spendingBasis(review?.bringIn.through)}/>
    <p className="visually-hidden" role="status">{said}</p>
    {!rows.length ? <>{model.isStale ? <EmptyState title={check.line ?? ''}>What’s left to move shows once {check.allClosed ? check.stale.size > 1 ? 'they’re unlinked' : 'it’s unlinked' : 'it can be checked'}.</EmptyState> : <EmptyState title="Nothing to move">Everything sorted is already in the Amex pot.</EmptyState>}{coveredRows}</> : <div className="home-grid">
      <section className="section" aria-labelledby="moves-title">
        <div className="section-head"><h2 className="section-title" id="moves-title">Moves</h2></div>
        <ul className="moves-card card">
          <li className="moves-lead">
            <p className={`move-card__amount${left ? '' : ' status status--item'}`}>{!left && <Check {...contentIcon}/>}{amount}</p>
            <p className="supporting">{why}</p>
            {model.isStale && <p className="supporting">{check.line}{check.checking ? '' : '.'}</p>}
          </li>
          {model.accounts.map(account => group(account.accountId, labels.get(account.accountId) ?? account.name,
            account.accountId === model.homeAccountId ? 'Same account as the Amex pot' : hubBank ? 'By bank transfer, straight into the Amex pot' : `By bank transfer${model.homeAccountId ? ` to ${labels.get(model.homeAccountId)}` : ''}`, account.rows, from))}
          {model.backTo.length > 0 && group('back', 'Back out of the Amex pot', 'What it no longer needs', model.backTo, back)}
          {coveredRows && <li>{coveredRows}</li>}
          {/* A lone step has its own Sent it, so there's nothing to send together. */}
          {(!left ? !model.isStale : shared ? toSend.length > 1 : rows.length > 1) && <li className="moves-all"><button type="button" className="button button--primary" onClick={finish}>{left ? sentAllLabel(toSend.length, shared ? toSend.length : rows.length) : 'Done'}</button></li>}
        </ul>
      </section>
      {pots.length > 0 && <aside className="tasks" aria-label="Pots and where they stand">
        <SortPots pots={pots} title="Pots" undecided={[]} stale={!!review && freshness(review).stale} names={names} onOpen={pot => onOpenMonth?.(pot.potId, pot.month)}/>
      </aside>}
    </div>}
  </div>
}
