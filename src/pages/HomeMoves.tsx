import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Circle, CircleCheck, Copy } from 'lucide-react'
import { contentIcon, useStepCopy } from '../components/ui'
import type { HomeMove } from '../domain/homeFocus'
import { formatMonth } from '../formatting/month'
import { pounds } from './spendingFormat'

type Props = {
  month: string
  moves: HomeMove[]
  side: string
  /** Once your moves are done: who is still to make theirs. */
  waiting?: string
  onSent: (move: HomeMove) => void
  onUndo: (move: HomeMove) => void
}

/**
 * Your payday moves, compact: the amount copies, where it goes sits under it, and Sent it records it. Made moves fold
 * behind a count, except the last one, which keeps its Undo in reach.
 */
export function HomeMoves({ month, moves, side, waiting, onSent, onUndo }: Props) {
  const { copy, status } = useStepCopy()
  const [copied, setCopied] = useState<string>()
  const [last, setLast] = useState<string>()
  const [open, setOpen] = useState(false)
  const list = useRef<HTMLOListElement>(null)
  const focus = useRef<string>(undefined)
  // The pressed button goes with its row's Sent it, so focus moves to the row's Undo (or back to Sent it).
  useEffect(() => {
    if (!focus.current) return
    list.current?.querySelector<HTMLButtonElement>(`[data-move="${CSS.escape(focus.current)}"] [data-after]`)?.focus({ preventScroll: true })
    focus.current = undefined
  }, [moves])

  const done = moves.filter(move => move.done)
  const kept = last && done.some(move => move.key === last) ? last : done.at(-1)?.key
  const earlier = done.filter(move => move.key !== kept)
  const folded = open ? [] : earlier
  const act = (move: HomeMove, run: (move: HomeMove) => void) => () => { focus.current = move.key; setLast(move.key); run(move) }

  return <>
    <div className="home-moves__head">
      <h2 className="home-next__title">{formatMonth(month).split(' ')[0]} moves</h2>
      {earlier.length ? <button type="button" className="button button--quiet home-moves__count" aria-expanded={open} aria-label={`${done.length} of ${moves.length}, ${open ? 'hide' : 'show all'} sent`} onClick={() => setOpen(!open)}>{done.length} of {moves.length}<ChevronDown {...contentIcon}/></button>
        : <p className="home-moves__count">{done.length} of {moves.length}</p>}
    </div>
    <p className="home-next__meta">{[side, done.length === moves.length ? ['Your moves are done.', waiting].filter(Boolean).join(' ') : ''].filter(Boolean).join(' · ')}</p>
    <div className="home-next__progress" aria-hidden="true">{moves.map((move, index) => <span key={move.key} className={index < done.length ? 'is-on' : undefined}/>)}</div>
    <ol className="home-moves" aria-label="Your payday moves" ref={list}>
      {moves.filter(move => !folded.includes(move)).map(move => {
        const id = `home-move-${move.key.replace(/[^\w-]/g, '-')}`
        return <li key={move.key} data-move={move.key} className={'home-move' + (move.done ? ' home-move--done' : '')}>
          <span className="home-move__marker">{move.done ? <CircleCheck {...contentIcon}/> : <Circle {...contentIcon}/>}</span>
          <span id={id} className="visually-hidden">{move.text}</span>
          <span className="home-move__body">
            {move.done ? <span className="home-move__amount">{pounds(move.pence)} sent</span>
              : <button type="button" className="home-move__amount" aria-label={`Copy ${pounds(move.pence)} for ${move.to}`} onClick={() => void copy(move.pence).then(worked => setCopied(worked ? move.key : undefined))}>
                {pounds(move.pence)}{copied === move.key ? <Check {...contentIcon}/> : <Copy {...contentIcon}/>}
              </button>}
            <span className="home-move__to">{move.to}</span>
          </span>
          {move.done ? <button type="button" data-after className="button button--quiet" aria-describedby={id} onClick={act(move, onUndo)}>Undo</button>
            : <button type="button" data-after className="button button--small home-move__sent" aria-describedby={id} onClick={act(move, onSent)}>Sent it</button>}
        </li>
      })}
    </ol>
    {status}
  </>
}
