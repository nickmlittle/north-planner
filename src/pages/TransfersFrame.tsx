import type { DOMAttributes, ReactNode } from 'react'
import './TransfersFlow.css'

/** The page every screen sits in: Close and the count, a segment for each move, then the screen itself. */
export function TransfersFrame({ count, segments, note, ended = false, onClose, guard, said, children, toast }: {
  count: string
  /** None where there's nothing to count, and no bar. */
  segments: readonly ('done' | 'now' | 'todo')[]
  /** Under the bar, on every step. */
  note?: ReactNode
  /** Past your last move: a list that can fill a phone, so the toast goes at the top. */
  ended?: boolean
  onClose: () => void
  /** Sees every press on the page first. */
  guard?: Pick<DOMAttributes<HTMLElement>, 'onClickCapture' | 'onKeyDownCapture' | 'onFocusCapture' | 'onBlurCapture'>
  /** What the last press did, for the status line in place of the count; empty when the toast says it. */
  said?: string
  children: ReactNode
  toast: ReactNode
}) {
  return <div className={`north-foundation funnel-page${ended ? ' funnel-page--end' : ''}`} {...guard}>
    <header className="funnel-top">
      <button type="button" className="button button--quiet" onClick={onClose}>Close</button>
      {count && <p className="count">{count}</p>}
    </header>
    {segments.length > 0 && <div className="funnel-progress" aria-hidden="true">{segments.map((segment, index) => <span key={index} className={segment === 'todo' ? undefined : `is-${segment}`}/>)}</div>}
    {note}
    <div className="funnel-body">{children}</div>
    <p className="visually-hidden" role="status">{said ?? count}</p>
    {toast}
  </div>
}
