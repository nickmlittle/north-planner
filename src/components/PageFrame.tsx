import type { ReactNode, Ref, RefObject } from 'react'

/** Shared page shell: one centred column, at most --page-reading wide. Its named regions stay direct children so existing page layouts remain intact. */
export function PageFrame({ title, eyebrow, headerActions, summary, pageControls, headingRef, frameRef, headingClass = 'route-heading', hideHeading = false, className = '', beforeHeading, afterHeading, afterSummary, children }: {
  title: ReactNode
  eyebrow?: ReactNode
  headerActions?: ReactNode
  summary?: ReactNode
  /** Persistent page-level controls, placed with the heading and summary outside the scrolling body. */
  pageControls?: ReactNode
  headingRef?: RefObject<HTMLHeadingElement | null>
  /** The page's scroll container, when it needs to reset or restore its own position. */
  frameRef?: Ref<HTMLDivElement>
  headingClass?: string
  /** The page supplies its own shared PageHeader after the shell heading. */
  hideHeading?: boolean
  className?: string
  beforeHeading?: ReactNode
  afterHeading?: ReactNode
  afterSummary?: ReactNode
  children?: ReactNode
}) {
  return <div ref={frameRef} className={`page-frame page-frame--reading ${className}`.trim()}>
    {beforeHeading}
    {!hideHeading && <div className={`page-frame-heading ${headingClass}`}><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1 ref={headingRef} tabIndex={-1}>{title}</h1></div>{headerActions}</div>}
    {afterHeading}
    {summary && <div className="page-frame-summary">{summary}</div>}
    {pageControls && <div className="page-frame-controls">{pageControls}</div>}
    {afterSummary}
    {children !== undefined && <div className="page-frame-body">{children}</div>}
  </div>
}
