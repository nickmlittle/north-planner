import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Check, ChevronRight, Circle, CircleCheck } from 'lucide-react'
import { contentIcon, EmptyState, PageHeader, Sheet } from '../components/ui'
import { useStepCopy } from '../components/ui/useStepCopy'
import { bankMakesCardMove, bankName, bankPays } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import { seeByHand } from '../domain/byHandSeen'
import { cardTracker, destinationKey, localDate } from '../domain/cardTracker'
import { freshness } from '../domain/householdState'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { cardByHand, type MovedByHand as ByHand } from '../domain/movedByHand'
import { movedByNorth, type ListedMove, type Transfer } from '../domain/northMoves'
import { dismissedMoves, dismissMove, holdRows, isMade, movesModel, tickAllMoves, tickMove, undoDismissal, untickMove, type Dismissed, type HeldRows, type MoveItem, type MoveRow, type MovesModel } from '../domain/moves'
import { reviewFlow } from '../domain/reviewFlow'
import { sortPots } from '../domain/sortPreview'
import { longDayDate } from '../formatting/date'
import { monthName } from '../formatting/month'
import { timeWhen } from '../formatting/time'
import { useBank } from '../state/bank'
import { placeAt } from '../state/bankRows'
import { askedCardMoves, cardMoveEnds, homeRows as rowsAtHome } from '../state/cardMoves'
import { useBankCheck } from '../state/useBankCheck'
import { useMoveList } from '../state/useMoveList'
import { useViewerPerson } from '../state/transferPerson'
import { ticksText } from './bankText'
import { shortAccountLabels } from './budgetLabels'
import { copyText } from './copyHint'
import { sortNames } from './sortDestinations'
import { SortPots } from './SortPots'
import { direction } from './sortText'
import { plural, pounds, sentAllLabel, spendingBasis } from './spendingFormat'
import './MovesPage.css'
import { providerFor } from '../domain/providers'
import { useSharedEditing } from '../state/sharedEditing'
import { DoneTick, MovedByHand, MoveListPress, MoveWhy, NorthMoveRow } from './MoveListParts'
import { isNorths, LOOKS, spokenText, TICK_DONE, useListFocus, useListSettled } from './moveListWords'
import { useAskedAgain } from './onePress'
import { TopUpPicker } from './TopUpPicker'
import { useHeld } from './useHeldMoves'
import { usePotMoves } from './usePotMoves'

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
  /** Settings, where moving money is turned on. */
  onSettings?: () => void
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

/** Where to take what a pot is short of, for a move it couldn't cover. */
function FindSheet({ document, setDocument, target, name, pence, today, now, onClose }: Pick<Props, 'document' | 'setDocument'> & { target: BudgetDestination; name: string; pence: number; today: string; now: () => Date; onClose: () => void }) {
  const moves = usePotMoves(setDocument, target.kind === 'pot' ? target.potId : target.accountId, 'moves')
  return <Sheet title={`Find ${pounds(pence)} for ${name}`} className="north-foundation" onClose={onClose}>
    <TopUpPicker document={document} target={target} shortPence={pence} today={today} now={now} onTick={moves.tick} onSteps={onClose}/>
  </Sheet>
}

/**
 * Moves: the transfers behind Sort's one amount, as steps grouped by the account they leave, the Amex pot's own first,
 * then any money going back out of it. Sent it ticks one and records who and when; the last button ticks the rest and
 * returns to what opened Moves, with the toast. Both record the rows as first shown (`holdRows`). A row from a bill already
 * paid names it, and can be left out as covered another way. A row the bank shows has no Sent it: it's done when the bank
 * says so, and isn't asked for while the bank can't be checked. With moving money on, North makes the ones inside the Amex
 * pot's own account (`useMoveList`), money in before money back out, and the rest are listed after them. What was moved by
 * hand is listed above them, and when some of it is new North asks what's already done before it offers to move any.
 */
export function MovesPage({ document, setDocument, onDone, onOpenMonth, onSettings, today = localDate(), now = () => new Date() }: Props) {
  const { held, hold } = useHeld(NONE)
  const check = useBankCheck(document, today, { asks: true })
  const model = movesModel(document, today, held, check.stale)
  const again = useAskedAgain()
  const { copy } = useStepCopy()
  const me = useViewerPerson(document.household.adults.map(adult => adult.id))
  const editing = useSharedEditing(), signedIn = editing?.adultId, theBank = useBank(), bankRows = theBank?.rows
  const by = signedIn ?? (me === 'both' ? '' : me)
  const names = sortNames(document, me)
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  // Read once: how many rows were sorted on the way (Sort passes it).
  const [sorted] = useState(() => Number(window.history.state?.northSorted) || 0)
  const [lastSaid, setLastSaid] = useState({ text: '', over: '' })
  // Whether the last copy worked stays beside its button until another, or until that's no longer the amount to send, so
  // it's still there after a trip to the bank.
  const [copied, setCopied] = useState<{ key: string; pence: number; worked: boolean } | null>(null)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  // A ticked step swaps Sent it for Undo, so focus follows to the button in its place.
  const steps = useRef(new Map<string, HTMLElement>())
  const focusStep = useRef<string | null>(null)
  useEffect(() => {
    if (!focusStep.current) return
    steps.current.get(focusStep.current)?.querySelector<HTMLElement>('.step__tick input, .step__sent, .step__undo, .moves-covered__toggle')?.focus()
    focusStep.current = null
  })

  const review = reviewFlow(document, today)
  const hub = cardTracker(document).cards.find(card => card.setAside)?.setAside?.potId, hubBank = hub && bankPays(document) ? bankName(document, hub) : ''
  const rows = [...model.accounts.flatMap(account => account.rows), ...model.backTo]
  const unmade = rows.filter(row => !isMade(row)), left = unmade.length, byBank = (row: MoveRow) => bankMakesCardMove(document, row.destination)
  // With the bank ticking some, only yours are sent together, and a lone one has its own Sent it.
  const shared = rows.some(byBank), toSend = shared ? unmade.filter(row => !byBank(row)) : unmade
  const ids = [...new Set((model.leftOnly ? unmade : rows).flatMap(row => row.items.map(item => item.transaction.id)))]
  const nowLeads = lead(model, ids.length, !left)
  // Only the pots the moves come from or go back to: Sort's watched pot isn't part of them unless it is one.
  const moving = new Set(rows.map(row => row.destination.kind === 'pot' ? row.destination.potId : ''))
  const pots = sortPots(document, { placements: [], placed: [], moving: ids, person: me, today }).filter(pot => moving.has(pot.potId))

  // What North could make: the moves inside the Amex pot's own account, with that pot linked.
  const home = rowsAtHome(model), isHome = (row: MoveRow) => home.includes(row), back = new Set(model.backTo), scope = hub && hubBank ? editing?.scope : undefined
  const endsOf = (row: MoveRow) => bankRows && scope && cardMoveEnds(document, model, row, bankRows, scope)
  const asked = bankRows && theBank && scope ? askedCardMoves(document, model, bankRows, scope) : []
  const byHand = theBank && scope ? cardByHand(document, theBank.data, model, bankRows?.transfers?.list ?? []) : { moves: [], isNew: false }
  const list = useMoveList('amex', asked, today, { made: home.some(isMade), asks: byHand.isNew, listed: byHand.moves.map(move => move.key).join(' '), ticked: home.filter(row => row.tickId).length }), settled = useListSettled(list, byHand.moves)
  // Ticking changes none of what's over the boxes, or a second tap could land on another one. It holds until an answer, North's next move, something new by hand or another amount to move.
  const [kept, setKept] = useState<{ leads: typeof nowLeads; byHand: ByHand; isAsking: boolean; basis: string } | null>(null), basis = [rows.reduce((sum, row) => row.ahead ? sum : sum + row.pence, 0), ...bankRows?.transfers?.list.map(row => `${row.id} ${row.state}`) ?? []].join()
  const holds = list.on && kept?.basis === basis && byHand.moves.every(move => kept.byHand.moves.some(row => row.key === move.key)) ? kept : undefined
  const shownByHand = holds?.byHand ?? byHand, isAsking = holds?.isAsking || list.button?.kind === 'answer', { amount, why } = left && holds ? holds.leads : nowLeads
  const listed = new Map(list.shown ? list.moves.map(move => [move.key, move]) : [])
  // A pot can have sent some today and be due some back: two rows with one key, and only the open one is on the list.
  const listedFor = (row: MoveRow) => isMade(row) ? undefined : listed.get(row.key), openRow = (key: string) => home.find(row => row.key === key && !isMade(row))
  // An amount someone may be typing into their bank stays as it was shown. North's is always what's due now.
  hold(holdRows(held, model, row => !isNorths(listedFor(row))))
  const [finding, setFinding] = useState<{ target: BudgetDestination; name: string; pence: number } | null>(null)
  const card = useRef<HTMLUListElement>(null)
  useListFocus(card)

  const tick = (move: MoveRow, text: string) => {
    if (!move.tickId && again.tail(move.key)) return
    // The last one leaves nothing to ask about.
    const isLast = list.button?.kind === 'answer' && list.moves.every(row => row.key === move.key || row.is === 'yours' || row.is === 'plain')
    if (isHome(move) && list.shown) setKept(holds ?? { leads: nowLeads, byHand, isAsking, basis })
    setDocument(current => { const next = move.tickId ? untickMove(current, move.tickId) : tickMove(current, move.key, by, now(), today, move); return isLast ? seeByHand(next, 'amex', byHand.moves) : next })
    if (move.tickId) again.undone()
    else again.sent(move.key)
    setSaid(move.tickId ? `${text}: back to do. No money was moved.` : `${text}: done`)
    focusStep.current = move.key
  }
  const answer = () => {
    setKept(null)
    setDocument(current => seeByHand(current, 'amex', byHand.moves))
    setSaid('North can move the rest now.')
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
    const text = pounds(Math.abs(shared && left ? toSend.reduce((sum, row) => sum + (back.has(row) ? -row.pence : row.pence), 0) : model.totalPence))
    // Every step already done: this records nothing, so there's nothing to undo.
    onDone({ text: sorted ? `Sorted ${sorted} · moved ${text}` : `Moved ${text}`, ...result.document !== document ? { undo: result.undo } : {} })
  }

  const toggle = (key: string) => setOpen(current => { const next = new Set(current); if (!next.delete(key)) next.add(key); return next })
  const rowName = ({ transaction, paidBill }: MoveItem) => `${transaction.description}${paidBill ? ` · from ${monthName(paidBill)}’s bill` : ''}`
  const coveredButton = (move: MoveRow, item: MoveItem) => item.paidBill && <button type="button" className="button button--quiet" aria-label={`Covered another way: ${item.transaction.description}`} onClick={() => dismiss(move, item)}>Covered another way</button>
  const covers = (move: MoveRow, id: string) => move.items.length === 1 ? <><span className="step__row supporting">{rowName(move.items[0]!)}</span>{coveredButton(move, move.items[0]!)}</>
    : <button type="button" className="button button--quiet step__covers" aria-expanded={open.has(move.key)} aria-describedby={id} onClick={() => toggle(move.key)}>{plural(move.items.length, 'row')}<ChevronRight className="chevron" {...contentIcon}/></button>
  const coveredRowsOf = (move: MoveRow, text: string) => open.has(move.key) && move.items.length > 1 && <ul className="step__rows supporting" aria-label={`Rows in ${text}`}>{move.items.map(item => <li key={item.transaction.id}><span>{rowName(item)}{coveredButton(move, item)}</span><span>{pounds(item.pence)}</span></li>)}</ul>
  const idOf = (key: string) => `move-${key.replace(/[^\w-]/g, '-')}`
  const adultName = (id: string) => document.household.adults.find(adult => adult.id === id)?.name ?? 'Someone'
  /** "by Ben ", when he had North make it. */
  const byNorth = (move: MoveRow) => {
    const ends = isHome(move) && endsOf(move), who = ends && movedByNorth(bankRows?.transfers, ends, move.tickedAt!)
    return who && who !== signedIn ? `by ${adultName(who)} ` : ''
  }
  const step = (move: MoveRow, text: string, why?: ReactNode) => {
    const made = isMade(move), id = idOf(made ? `${move.key}-made` : move.key), isWaiting = isHome(move) && list.unread
    const name = document.household.adults.find(adult => adult.id === move.tickedBy)?.name, hasTick = !!move.tickId && list.shown && list.on && isHome(move)
    return <li key={move.key} className={`step step--${made ? 'done' : 'todo'}`} ref={node => { if (node) steps.current.set(move.key, node); else steps.current.delete(move.key) }}>
      {hasTick ? <DoneTick text={text} done disabled={list.button?.kind === 'moving'} onChange={() => tick(move, text)}/> : <span className="step__marker">{made ? <CircleCheck {...contentIcon}/> : <Circle {...contentIcon}/>}</span>}
      <span className="step__line"><span className="step__text" id={id}>{text}</span>{move.moved && <span className="step__note supporting">{pounds(move.moved.pence)} moved {timeWhen(move.moved.at, today)}</span>}{move.fromBank && <span className="step__state supporting">Moved {byNorth(move)}{timeWhen(move.tickedAt!, today)}{move.ahead && ' · waiting for purchases to be sorted'}</span>}{move.tickId && <span className="step__state supporting">{name && move.tickedBy !== me ? `Made by ${name}` : hasTick ? 'Already done' : 'Done'}</span>}{why}</span>
      {made ? move.tickId && !hasTick && <button type="button" className="button button--quiet step__undo" aria-describedby={id} onClick={() => tick(move, text)}>Undo</button> : <>
        <span className="step__actions">
          {!isWaiting && <button type="button" className="button button--quiet" onClick={() => void copyAmount(move)}>Copy {pounds(move.pence)}</button>}
          {copied?.key === move.key && copied.pence === move.pence && <span className="step__copy-state">{copied.worked ? <><Check {...contentIcon}/>Copied</> : 'Couldn’t copy'}</span>}
          {covers(move, id)}
        </span>
        {!byBank(move) && !isWaiting && <button type="button" className="button button--outline button--small step__sent" aria-describedby={id} onClick={() => tick(move, text)}>Sent it</button>}
        {coveredRowsOf(move, text)}
      </>}
    </li>
  }
  const ticks = (moves: MoveRow[]) => { const count = moves.filter(row => !isMade(row) && byBank(row)).length; return count ? ticksText(hubBank, count) : '' }
  const part = (id: string, name: string, meta: string, steps: ReactNode) => <li key={id}>
    <div className="pay-row figure-row" role="group" aria-labelledby={`moves-${id}`}>
      <h3 className="pay-row__name" id={`moves-${id}`}>{name}</h3>
      {meta && <p className="pay-row__meta supporting">{meta}</p>}
      <ol className="steps pay-row__body" aria-labelledby={`moves-${id}`}>{steps}</ol>
    </div>
  </li>
  // One North tried earlier keeps its own amount, which isn't what's still to go.
  const more = (move: MoveRow, pence: number) => move.moved && pence === move.pence ? ' more' : ''
  // Under its account a pot is its plain name; on its own, the owner follows when two pots share it.
  const from = (move: MoveRow, pence = move.pence) => `${pounds(pence)}${more(move, pence)} from ${move.destination.kind === 'pot' ? move.label : names.name(move.destination)}`
  const backText = (move: MoveRow, pence = move.pence) => `${pounds(pence)}${more(move, pence)} back to ${names.name(move.destination).replace(' ·', '\u00a0·')}`
  const textOf = (move: MoveRow, pence?: number) => (back.has(move) ? backText : from)(move, pence)

  // One of North's: on the page's own row, or, once nothing asks for it, by where the money was going.
  const HUB = 'the Amex pot', account = labels.get(model.homeAccountId ?? '') ?? '', perMovePence = bankRows?.transfers?.perMovePence ?? 0
  // A pot unlinked part-way has no name here, and nor does its bank.
  const provider = [...bankRows?.pots ?? [], ...bankRows?.accounts ?? []].find(row => list.extra.some(move => move.transfer!.from.sourceId === row.id || move.transfer!.to.sourceId === row.id))?.provider
  const bank = hubBank || (provider ? providerFor(provider).name : 'The bank')
  /** Where one of North's took money from, or put it back to, on the Amex pot's other side. */
  const endOf = ({ from, to }: Transfer) => { const [a, b] = [from, to].map(end => bankRows && placeAt(bankRows, document, end)), isBack = a?.kind === 'pot' && a.potId === hub; return { place: isBack ? b : a, isBack } }
  const placeOf = (move: ListedMove) => { const row = openRow(move.key); return row ? { row, place: row.destination, isBack: back.has(row) } : { row, ...endOf(move.transfer!) } }
  const nameOf = (place: BudgetDestination | null | undefined) => place ? names.name(place) : 'A pot'
  const transferText = (transfer: Transfer) => { const { place, isBack } = endOf(transfer); return `${pounds(transfer.pence)} ${isBack ? 'back to' : 'from'} ${nameOf(place)}` }
  const northText = (move: ListedMove) => { const { row } = placeOf(move); return row ? textOf(row, move.pence) : transferText(move.transfer!) }
  // Whichever is newer: how North's moves are going, or what the person has just done here.
  const spoken = spokenText(list, northText), setSaid = (text: string) => setLastSaid({ text, over: spoken })
  const namesOf = (move: ListedMove) => {
    const { row, place, isBack } = placeOf(move), pot = row?.destination.kind === 'pot' ? row.label : nameOf(place)
    return { from: isBack ? HUB : pot, to: isBack ? pot : HUB, account, bank }
  }
  const whyOf = (move: ListedMove) => <MoveWhy move={move} list={list} perMovePence={perMovePence} nameOf={adultName} textOf={transferText} names={namesOf(move)}/>
  const north = (move: ListedMove) => {
    if (!isNorths(move)) return null
    const { row, place, isBack } = placeOf(move), id = idOf(move.key), text = northText(move), target = isBack ? { kind: 'pot' as const, potId: hub! } : place
    return <NorthMoveRow key={move.key} id={id} move={move} text={text} why={whyOf(move)} list={list} settled={settled} onDone={() => { if (row && settled()) tick(row, text) }} ref={node => { if (node) steps.current.set(move.key, node); else steps.current.delete(move.key) }}
      short={move.short && target && <button type="button" className="button button--quiet" aria-describedby={id} onClick={() => setFinding({ target, name: isBack ? HUB : nameOf(place), pence: move.short!.shortPence })}>Find {pounds(move.short.shortPence)}</button>}
      below={row && coveredRowsOf(row, text)}>{row && covers(row, id)}</NorthMoveRow>
  }
  const stepOf = (move: MoveRow) => { const now = listedFor(move); return isNorths(now) ? north(now) : step(move, textOf(move)) }
  const yours = home.filter(move => listedFor(move)?.is === 'yours')
  const extra = (goesBack: boolean) => list.shown ? list.extra.filter(move => placeOf(move).isBack === goesBack).map(north) : []

  /** How a group's money gets there, and who ticks it. */
  const metaOf = (id: string, moves: MoveRow[]) => {
    if (id === model.homeAccountId) {
      if (isAsking) return TICK_DONE
      // Said of the whole part, so not over a row that's stuck, or that nobody should touch yet.
      const is = [...moves.map(listedFor), ...list.shown ? list.extra.filter(move => !placeOf(move).isBack) : []].map(move => move?.is), canMove = is.filter(each => each === 'todo').length
      if (canMove && !list.notice && !is.some(each => each && !['todo', 'plain', 'yours'].includes(each))) return `North can move ${canMove === 1 ? 'this' : 'these'} for you`
      if (list.shown && !moves.some(row => listedFor(row)?.is === 'plain')) return ''
    }
    const owners = document.budget.accounts.find(row => row.id === id)?.ownerPersonIds ?? [], owner = owners.length === 1 ? owners[0]! : ''
    const how = id === model.homeAccountId ? 'Same account as the Amex pot' : list.shown && list.on && owner ? owner === signedIn ? 'Yours to send, as it’s from your own account' : `${adultName(owner)}’s to send, straight into the Amex pot`
      : hubBank ? 'By bank transfer, straight into the Amex pot' : `By bank transfer${model.homeAccountId ? ` to ${labels.get(model.homeAccountId)}` : ''}`
    // One North has under way isn't waiting for anyone to make it.
    const isStuck = moves.some(move => { const now = listedFor(move); return isNorths(now) && LOOKS[now.is] === 'stuck' })
    return [how, isStuck ? '' : ticks(moves.filter(move => !isNorths(listedFor(move))))].filter(Boolean).join('. ')
  }
  const isYours = (move: MoveRow) => yours.includes(move)
  const group = (id: string, name: string, moves: MoveRow[]) => {
    const mine = moves.filter(move => !isYours(move)), more = id === model.homeAccountId ? extra(false) : []
    return mine.length + more.length > 0 && part(id, name, metaOf(id, mine), <>{mine.map(stepOf)}{more}</>)
  }
  const homeRows = model.accounts.find(row => row.accountId === model.homeAccountId)?.rows ?? []
  const backRows = model.backTo.filter(move => !isYours(move)), backExtra = extra(true)
  const backPart = backRows.length + backExtra.length > 0 && part('back', 'Back out of the Amex pot', isAsking && !homeRows.some(move => isNorths(listedFor(move))) ? TICK_DONE : ['What it no longer needs', list.shown && !backRows.some(move => !isMade(move) && !isNorths(listedFor(move))) ? '' : ticks(backRows)].filter(Boolean).join('. '), <>{backRows.map(stepOf)}{backExtra}</>)
  const yoursPart = yours.length > 0 && part('yours', `Yours to move in ${hubBank}`, ticks(yours), yours.map(move => step(move, textOf(move), whyOf(listedFor(move)!))))
  const norths = [...list.moves, ...list.extra].filter(isNorths), bothWays = list.button?.kind === 'all' && new Set(list.button.moves.map(move => placeOf(move).isBack)).size > 1
  const press = list.shown && <MoveListPress list={list} bank={bank} total={!bothWays} left={list.moves.filter(move => move.is === 'todo' || move.is === 'plain').length} done={home.some(isMade)} couple={document.household.adults.length > 1}
    {...editing?.scope ? { scope: editing.scope } : {}} nameOf={adultName} settled={settled} onAnswer={answer} {...onSettings ? { onSettings } : {}}/>
  const hasPress = !!press && !!(list.button || list.notice || list.outcome)

  const showByHand = list.shown && list.on && shownByHand.since && shownByHand.moves.length > 0

  const covered = dismissedMoves(document, today), showCovered = open.has(COVERED)
  const coveredRows = covered.length > 0 && <div className="moves-covered" ref={node => { if (node) steps.current.set(COVERED, node); else steps.current.delete(COVERED) }}>
    <button type="button" className="button button--quiet step__covers moves-covered__toggle" aria-expanded={showCovered} onClick={() => toggle(COVERED)}>{covered.length} covered another way<ChevronRight className="chevron" {...contentIcon}/></button>
    {showCovered && <ul className="step__rows supporting" aria-label="Covered another way">{covered.map(row => <li key={row.id}>
      <span>{rowName(row)}<button type="button" className="button button--quiet" aria-label={`Undo: ${row.transaction.description}`} onClick={() => undismiss(row)}>Undo</button></span><span>{pounds(row.pence)}</span></li>)}</ul>}
  </div>

  return <div className="page-frame page-frame--reading moves-page north-foundation">
    <PageHeader title="Moves" titleText="Moves" date={longDayDate(today)} basis={spendingBasis(review?.bringIn.through)}/>
    <p className="visually-hidden" role="status">{lastSaid.text && lastSaid.over === spoken ? lastSaid.text : spoken}</p>
    {!rows.length && !norths.length && !hasPress ? <>{model.isStale ? <EmptyState title={check.line ?? ''}>What’s left to move shows once {check.allClosed ? check.stale.size > 1 ? 'they’re unlinked' : 'it’s unlinked' : 'it can be checked'}.</EmptyState> : <EmptyState title="Nothing to move">Everything sorted is already in the Amex pot.</EmptyState>}{coveredRows}</> : <div className="home-grid">
      <section className="section" aria-labelledby="moves-title">
        <div className="section-head"><h2 className="section-title" id="moves-title">Moves</h2></div>
        <ul className="moves-card card" ref={card} tabIndex={-1}>
          {(rows.length > 0 || model.isStale) && <li className="moves-lead">
            {rows.length > 0 && <><p className={`move-card__amount${left ? '' : ' status status--item'}`}>{!left && <Check {...contentIcon}/>}{amount}</p>
            <p className="supporting">{why}</p></>}
            {model.isStale && <p className="supporting">{check.line}{check.checking ? '' : '.'}</p>}
          </li>}
          {showByHand && <li className="moves-by-hand"><MovedByHand since={shownByHand.since!} moves={shownByHand.moves} nameOf={potId => potId === hub ? HUB : names.name({ kind: 'pot', potId })}/></li>}
          {model.homeAccountId && group(model.homeAccountId, account, homeRows)}
          {list.shown && backPart}
          {hasPress && <li className={`moves-press${backPart ? ' moves-press--both' : ''}`}>{press}</li>}
          {yoursPart}
          {model.accounts.filter(row => row.accountId !== model.homeAccountId).map(row => group(row.accountId, labels.get(row.accountId) ?? row.name, row.rows))}
          {!list.shown && backPart}
          {coveredRows && <li>{coveredRows}</li>}
          {/* A lone step has its own Sent it, so there's nothing to send together. */}
          {(!left ? rows.length > 0 && !model.isStale && !list.extra.length : !list.button && (shared ? toSend.length > 1 : rows.length > 1)) && <li className="moves-all"><button type="button" className="button button--primary" onClick={finish}>{left ? sentAllLabel(toSend.length, shared ? toSend.length : rows.length) : 'Done'}</button></li>}
        </ul>
      </section>
      {pots.length > 0 && <aside className="tasks" aria-label="Pots and where they stand">
        <SortPots pots={pots} title="Pots" undecided={[]} stale={!!review && freshness(review).stale} names={names} onOpen={pot => onOpenMonth?.(pot.potId, pot.month)}/>
      </aside>}
    </div>}
    {finding && <FindSheet document={document} setDocument={setDocument} {...finding} today={today} now={now} onClose={() => setFinding(null)}/>}
  </div>
}
