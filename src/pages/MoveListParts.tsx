import { useState, type ReactNode, type Ref } from 'react'
import { CircleAlert, CircleDashed, LoaderCircle } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { HandMove } from '../domain/movedByHand'
import type { ListedMove, Transfer } from '../domain/northMoves'
import type { AccountConnection } from '../state/accountsApi'
import type { HouseholdBudgetScope } from '../state/householdBudgetApi'
import { useApprove } from '../state/useApprove'
import { LEAVE, STOP, type MoveListControls } from '../state/useMoveList'
import { longDay } from '../formatting/date'
import { localDate } from '../domain/cardTracker'
import { buttonText, handText, LOOKS, noticeText, outcomeText, whyText, type MoveNames, type NorthIs } from './moveListWords'
import { pounds } from './spendingFormat'

/**
 * The parts of a list of moves North makes, for any page with one: what was moved by hand, a row and what has come of it,
 * and the button under the list with the line over it. The first needs neither of the others. `useMoveList` says what each is; the page says what a move is called.
 */

/** What the bank shows was moved by hand. Only facts: North doesn't say what any of it was for. */
export function MovedByHand({ since, moves, nameOf }: { /** A day, YYYY-MM-DD. */ since: string; moves: readonly HandMove[]; nameOf: (potId: string) => string }) {
  return <>
    <h3 className="moved-by-hand__title" id="moved-by-hand">Moved {moves.some(move => move.whole) ? '' : 'by hand '}since {longDay(since)}</h3>
    <ul className="moved-by-hand" aria-labelledby="moved-by-hand">{moves.map(move => <li key={move.key}>
      <span className="moved-by-hand__what"><span>{handText(move, nameOf)}</span><span className="supporting">{longDay(localDate(new Date(move.at)))}{move.byNorth && (move.whole ? ', not counted in these moves' : ', not seen to arrive')}</span></span><span>{pounds(move.pence)}</span></li>)}</ul>
  </>
}

/** The person's own tick, that a move is done. A circle only says where one stands. */
export function DoneTick({ row, text, done, disabled, onChange }: { /** Its move, so the keyboard can stay on it (`focusTick`). */ row?: string; text: string; done: boolean; disabled?: boolean; onChange: () => void }) {
  return <label className="step__marker step__tick"><input type="checkbox" data-tick={row} aria-label={`Already done: ${text}`} checked={done} disabled={disabled} onChange={onChange}/></label>
}

export function MoveWhy({ move, names, list, ...words }: { move: ListedMove; names: MoveNames; list: Pick<MoveListControls, 'viewer'>; perMovePence: number; nameOf: (adultId: string) => string; textOf: (transfer: Transfer) => string }) {
  const why = whyText(move, names, { viewer: list.viewer, ...words })
  return why ? <span className="step__why">{why}</span> : null
}

function Marker({ is }: { is: NorthIs }) {
  if (is === 'held') return <CircleDashed {...contentIcon}/>
  return LOOKS[is] === 'stuck' ? <CircleAlert {...contentIcon}/> : <LoaderCircle {...contentIcon} className="turning"/>
}

/** One move North makes. `onDone` is the person's tick on one still to make, `children` the page's own actions under it, and `short` those under one its place can't cover. */
export function NorthMoveRow({ id, move, text, why, list, settled, short, onDone, children, below, ref }: {
  id: string; move: ListedMove & { is: NorthIs }; text: string; why: ReactNode; list: MoveListControls; settled: () => boolean; short?: ReactNode; onDone: () => void; children?: ReactNode; below?: ReactNode; ref?: Ref<HTMLLIElement>
}) {
  const busy = list.button?.kind === 'moving'
  const press = () => { if (!busy && settled()) { if (move.is === 'todo') list.move([move]); else list.again(move) } }
  const actions = move.is === 'todo' ? children : move.is === 'short' ? short
    : (move.is === 'failed' || move.is === 'unsure' || move.is === 'half-made') && move.transfer?.canLeave && <button type="button" className="button button--quiet" aria-describedby={id} disabled={busy} onClick={() => { if (settled()) list.leave(move) }}>{LEAVE}</button>
  return <li className={`step step--${LOOKS[move.is]}`} ref={ref}>
    {move.is === 'todo' ? <DoneTick row={move.key} text={text} done={false} disabled={busy} onChange={onDone}/> : <span className="step__marker"><Marker is={move.is}/></span>}
    <span className="step__line"><span className="step__text" id={id}>{text}</span>{move.is === 'moving' && <span className="supporting">Moving…</span>}{why}</span>
    {actions && <span className="step__actions">{actions}</span>}
    {move.ownButton && <button type="button" className="button button--outline button--small step__sent" aria-describedby={id} disabled={busy} onClick={press}>{move.is === 'todo' ? 'Move' : move.is === 'half-made' ? 'Finish' : 'Try again'}</button>}
    {move.is === 'todo' && below}
  </li>
}

function ApproveAgain({ scope, connection }: { scope: HouseholdBudgetScope; connection: AccountConnection }) {
  const { approve, leaving } = useApprove(scope), [problem, setProblem] = useState('')
  return <><button type="button" className="button button--primary" aria-disabled={leaving || undefined} onClick={() => { setProblem(''); void approve(connection).then(text => setProblem(text ?? '')) }}>Approve again</button>
    {problem && <span role="alert">{problem}</span>}</>
}

/** The line over the button and the button for the list. Nothing when there's neither. `left` counts the moves still to make, and `done` says some have been made. */
export function MoveListPress({ list, bank, total, left, done, couple, scope, nameOf, settled, onAnswer, onSettings }: {
  list: MoveListControls; bank: string; total: boolean; left: number; done: boolean; couple: boolean; scope?: HouseholdBudgetScope; nameOf: (adultId: string) => string; settled: () => boolean; /** Someone has ticked what's done, and says the rest isn't. */ onAnswer: () => void; onSettings?: () => void
}) {
  const { button, notice, outcome, stopping } = list
  // The server turns it on only for someone with their own way in to the bank.
  const turnOn = list.connection ? onSettings : undefined
  const blocks = notice?.kind === 'approve-again' || notice?.kind === 'off' || outcome?.kind === 'over-day' && notice?.kind === 'over-day'
  const line = button?.kind === 'moving' && !outcome ? undefined : notice && (blocks || !outcome) ? noticeText(notice, bank, { left, done, couple, canTurnOn: !!turnOn, nameOf }) : outcome && outcomeText(outcome, bank, { viewer: list.viewer, left, nameOf })
  const press = () => {
    if (!button || button.kind === 'moving' || !settled()) return
    if (button.kind === 'answer') onAnswer()
    else if (button.kind === 'all') list.move(button.moves)
    else list.again(button.move)
  }
  const isOff = notice?.kind === 'off' || outcome?.kind === 'off'
  const approving = notice?.kind === 'approve-again' && !notice.by && scope && list.connection
  if (!button && !line) return null
  return <div className="move-press">
    {line && <p className="move-press__why" role="status"><CircleAlert {...contentIcon}/><span>{line}</span></p>}
    {(button || approving || isOff && turnOn) && <div className="move-press__buttons">
      {button && <button type="button" className="button button--primary" aria-disabled={button.kind === 'moving' || undefined} onClick={press}>{buttonText(list, total, nameOf)}</button>}
      {button?.kind === 'moving' && button.canStop && <button type="button" className="button button--quiet" aria-disabled={stopping || undefined} onClick={list.stop}>{STOP}</button>}
      {!button && approving && <ApproveAgain scope={scope} connection={approving}/>}
      {!button && isOff && turnOn && <button type="button" className={`button button--${notice?.kind === 'off' && notice.halfPence ? 'primary' : 'outline'}`} onClick={turnOn}>Turn on again</button>}
    </div>}
  </div>
}

