import type { MouseEventHandler, ReactNode } from 'react'
import './TransfersFlow.css'

/** The page every screen sits in: Close and the count, a segment for each move, then the screen itself. */
export function TransfersFrame({ count, segments, ended = false, onClose, onClickCapture, children, toast }: {
  count: string
  segments: readonly ('done' | 'now' | 'todo')[]
  /** Past your last move: a list that can fill a phone, so the toast goes at the top. */
  ended?: boolean
  onClose: () => void
  /** Sees every press on the page first. */
  onClickCapture?: MouseEventHandler
  children: ReactNode
  toast: ReactNode
}) {
  return <div className={`north-foundation funnel-page${ended ? ' funnel-page--end' : ''}`} onClickCapture={onClickCapture}>
    <header className="funnel-top">
      <button type="button" className="button button--quiet" onClick={onClose}>Close</button>
      <p className="count">{count}</p>
    </header>
    <div className="funnel-progress" aria-hidden="true">{segments.map((segment, index) => <span key={index} className={segment === 'todo' ? undefined : `is-${segment}`}/>)}</div>
    <div className="funnel-body">{children}</div>
    <p className="visually-hidden" role="status">{count}</p>
    {toast}
  </div>
}
