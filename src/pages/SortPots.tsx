import { ChevronRight, CircleAlert, Check } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { MoveRound, SortMove, SortPot } from '../domain/sortPreview'
import type { BankCheck } from '../state/useBankCheck'
import { PotTracker } from './PotTracker'
import type { SortNames } from './sortDestinations'
import { direction, monthName, potFigure } from './sortText'
import { plural, pounds } from './spendingFormat'

const isOver = (pot: SortPot) => pot.kind === 'plan' ? pot.leftPence < 0 : pot.kind === 'held' && (pot.sparePence ?? 0) < 0

/** Who takes what: "Amazon takes £62.50", "2 rows take £80.50", "Amazon puts back £12.00". */
function takesText(pot: SortPot): string {
  if (!pot.takes.length) return ''
  const pence = pot.takes.reduce((sum, row) => sum + row.pence, 0)
  const one = pot.takes.length === 1
  return `${one ? pot.takes[0]!.description : `${pot.takes.length} rows`} ${pence < 0 ? `put${one ? 's' : ''} back` : `take${one ? 's' : ''}`} ${pounds(Math.abs(pence))}`
}

/** The pots the rows affect, by owner once there's more than one. A preview draws what its rows would take. */
export function SortPots({ pots, title, undecided, stale, names, onOpen }: {
  pots: SortPot[]
  title: string
  /** Rows with no pot yet: they could still change the watched pot. */
  undecided: string[]
  stale: boolean
  names: SortNames
  onOpen: (pot: SortPot) => void
}) {
  const owners = [...new Set(pots.map(pot => pot.owner))]
  const row = (pot: SortPot) => {
    const figure = potFigure(pot, stale), over = isOver(pot), takes = takesText(pot)
    const plan = pot.kind === 'plan', short = !!pot.shortPence
    const period = pot.gone === undefined ? monthName(pot.month) : `${plural(pot.daysLeft!, 'day')} left`
    // Only a pot that would go over names the row that takes it; the others keep their total and period.
    const meta = short ? takes || 'More has been spent than it holds' : plan ? `of ${pounds(pot.plannedPence)} · ${over && takes ? takes : period}` : takes || period
    const note = pot.watched && undecided.length ? `${undecided.length === 1 ? `${undecided[0]} isn’t` : `${undecided.length} rows aren’t`} placed yet, so this may change.` : undefined
    const left = Math.max(0, pot.leftPence), before = Math.max(0, pot.beforePence)
    const label = [`Open ${names.name({ kind: 'pot', potId: pot.potId })}`, figure, meta, plan && !over && !short ? takes : '', note?.replace(/\.$/, ''), plan && !short && !stale && pot.gone !== undefined ? `${Math.round(pot.gone * 100)}% of the month gone` : ''].filter(Boolean).join(', ')
    return <li key={pot.key}><PotTracker name={pot.name} icon={(over || short) && <CircleAlert {...contentIcon}/>} figure={figure} meta={meta} note={note} label={label} onOpen={() => onOpen(pot)}
      bar={plan && !short ? { left: left / pot.plannedPence, taking: Math.max(0, before - left) / pot.plannedPence, ...!stale && pot.gone !== undefined ? { pace: 1 - pot.gone } : {} } : undefined}/></li>
  }
  return <section aria-labelledby="sort-pots">
    <h2 className="quiet-heading" id="sort-pots">{title}</h2>
    {owners.map(owner => {
      const list = <ul key={owner} className="trackers card" aria-label={owners.length > 1 ? `${title}, ${names.ownerLabel(owner)}` : title}>{pots.filter(pot => pot.owner === owner).map(row)}</ul>
      return owners.length > 1 ? <div key={owner}><h3 className="pot-group">{names.ownerLabel(owner)}</h3>{list}</div> : list
    })}
  </section>
}

/** While rows are left: the move so far, and what it will be. Read-only, because it's made once, when they're all placed. */
export function MovesSoFar({ move, left, onSplit }: { move: SortMove; left: number; onSplit: () => void }) {
  const { nowPence, allPence, ids } = move
  return <section aria-labelledby="sort-moves">
    <h2 className="quiet-heading" id="sort-moves">Moves</h2>
    <div className="task-text moves">
      <p className="task-title moves__figure">{nowPence ? `${pounds(Math.abs(nowPence))} to move ${direction(nowPence)}` : 'Nothing to move yet'}</p>
      {allPence !== nowPence && <p className="task-meta supporting">{allPence ? `${pounds(Math.abs(allPence))}${allPence < 0 !== nowPence < 0 && nowPence ? ` ${direction(allPence)}` : ''}` : 'Nothing'} once {left === 1 ? 'the last row is' : `the ${left} rows are`} placed</p>}
    </div>
    {ids.length > 0 && <button type="button" className="button button--quiet steps-toggle" onClick={onSplit}>See the split by pot<ChevronRight className="chevron" {...contentIcon}/></button>}
  </section>
}

/** In place of either, while the bank can't be asked what's still to move. */
export function MovesLost({ check: { line = '' }, done = false }: { check: Pick<BankCheck, 'line'>; done?: boolean }) {
  const says = <p className="supporting">{line}{line.endsWith('…') ? '' : '.'}</p>
  return <section className={done ? 'section' : undefined} aria-labelledby="sort-moves">
    {done ? <div className="section-head"><h2 className="section-title" id="sort-moves">Moves</h2></div> : <h2 className="quiet-heading" id="sort-moves">Moves</h2>}
    {says}
  </section>
}

/** Everything placed: the move the page is for. Moves holds each transfer; here it's one amount and the way to it. */
export function MoveCard({ move, onMove }: { move: SortMove; onMove: () => void }) {
  const back = move.nowPence < 0
  return <section className="section" aria-labelledby="sort-moves">
    <div className="section-head"><h2 className="section-title" id="sort-moves">Moves</h2></div>
    <div className="move-card card">
      <p className="supporting">{back ? `What ${plural(move.ids.length, 'Amex row')} gave back to your pots` : `What ${plural(move.ids.length, 'Amex row')} took from your pots`}</p>
      <p className="move-card__amount">Move {pounds(Math.abs(move.nowPence))} {direction(move.nowPence)}</p>
      <button type="button" className="button button--primary" data-moves onClick={onMove}>Make the moves</button>
    </div>
  </section>
}

/** The move made today: a done step, whose Undo takes the ticks back. */
export function MovedCard({ round, onUndo }: { round: MoveRound; onUndo: () => void }) {
  const back = round.pence < 0
  return <section className="section" aria-labelledby="sort-moves">
    <div className="section-head"><h2 className="section-title" id="sort-moves">Moves</h2></div>
    <div className="move-card card">
      <p className="supporting" id="sort-moved-why">{back ? `What ${plural(round.ids.length, 'Amex row')} gave back to your pots` : `What ${plural(round.ids.length, 'Amex row')} took from your pots`}</p>
      <ol className="steps" aria-label="Your moves" aria-describedby="sort-moved-why"><li className="step step--done">
        <span className="step__marker"><Check {...contentIcon}/></span>
        <span className="step__line"><span className="step__text" id="sort-moved">Move {pounds(Math.abs(round.pence))} {direction(round.pence)}</span><span className="step__state supporting">Done</span></span>
        <button type="button" className="button button--quiet step__undo" aria-describedby="sort-moved" onClick={onUndo}>Undo</button>
      </li></ol>
    </div>
  </section>
}
