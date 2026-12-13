import type { ReactNode, Ref, RefObject } from 'react'
import { PANEL_SLOT_ID } from './ui/Sheet'

/**
 * The page's shape on desktop. **Reading**: one centred column, at most --page-reading wide. **Workspace**: at most
 * --page-workspace wide, a list with the panel beside it.
 */
export type PageShape = 'reading' | 'workspace'

/** Shared page shell. Its named regions stay direct children so existing page layouts remain intact. */
export function PageFrame({ title, eyebrow, headerActions, summary, pageControls, headingRef, frameRef, headingClass = 'route-heading', hideHeading = false, className = '', contentWidth = 'wide', shape = 'reading', panel, beforeHeading, afterHeading, afterSummary, regions, children }: {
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
  contentWidth?: 'wide' | 'narrow'
  shape?: PageShape
  /** Workspace only: the panel's summary at rest. A `placement="panel"` Sheet takes its place while it's open. */
  panel?: ReactNode
  beforeHeading?: ReactNode
  afterHeading?: ReactNode
  afterSummary?: ReactNode
  /** A page that switches its content under one heading renders its own regions (see PageFrameRegions) in place of summary…children. */
  regions?: ReactNode
  children?: ReactNode
}) {
  return <div ref={frameRef} className={`page-frame page-frame--${shape} ${className}`.trim()}>
    {beforeHeading}
    {!hideHeading && <div className={`page-frame-heading ${headingClass}`}><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1 ref={headingRef} tabIndex={-1}>{title}</h1></div>{headerActions}</div>}
    {afterHeading}
    {regions !== undefined && shape === 'workspace' ? <div className="page-frame-body page-frame-body--workspace">
      <div className="workspace">
        <div className="workspace-main">{regions}</div>
        <aside id={PANEL_SLOT_ID} className="workspace-panel" aria-label="Workspace panel"><div className="workspace-panel-rest">{panel}</div></aside>
      </div>
    </div> : regions ?? <PageFrameRegions summary={summary} pageControls={pageControls} afterSummary={afterSummary} contentWidth={contentWidth} panel={shape === 'workspace' ? panel : undefined}>{children}</PageFrameRegions>}
  </div>
}

/**
 * The frame's regions under the heading. The body is left out when there are no children. With a `panel`, the body is
 * the workspace: the list, and the panel pinned beside it while the body scrolls.
 */
export function PageFrameRegions({ summary, pageControls, afterSummary, contentWidth = 'wide', panel, children }: { summary?: ReactNode; pageControls?: ReactNode; afterSummary?: ReactNode; contentWidth?: 'wide' | 'narrow'; panel?: ReactNode; children?: ReactNode }) {
  return <>
    {summary && <div className="page-frame-summary">{summary}</div>}
    {pageControls && <div className="page-frame-controls">{pageControls}</div>}
    {afterSummary}
    {panel !== undefined
      ? <div className="page-frame-body page-frame-body--workspace">
        <div className="workspace">
          <div className="workspace-main">{children}</div>
          <aside id={PANEL_SLOT_ID} className="workspace-panel" aria-label="Workspace panel"><div className="workspace-panel-rest">{panel}</div></aside>
        </div>
      </div>
      : children !== undefined && <div className={`page-frame-body page-frame-body--${contentWidth}`}>{children}</div>}
  </>
}
