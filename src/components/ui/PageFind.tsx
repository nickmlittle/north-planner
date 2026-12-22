import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { pinnedFrom } from './pinned'
import { usePhoneLayout } from './usePhoneLayout'

/** Notes where a pinned row pins, before its list changes: a shorter page would scroll back at once and carry the row down
 *  with it. PageLayout.css keeps the page tall enough for that place while the list is narrowed. */
function keepRoom(row: HTMLElement | null) {
  const from = row ? pinnedFrom(row) : undefined
  const root = document.documentElement.style
  if (from === undefined) root.removeProperty('--find-room')
  else root.setProperty('--find-room', `${from}px`)
}

/**
 * The find box over a page's or a section's list, with its Filter. On a phone it pins under the title row and tabs for as
 * long as its parent is on screen, so put it beside everything it searches. `chips`, what's on, are under the row there
 * and scroll away, so the row never grows; on a wide page they're part of it.
 */
export function PageFind({ query, className = '', chips, children }: {
  /** What the list is narrowed to, search and filters together; empty for the whole list. */
  query: string
  className?: string
  chips?: ReactNode
  children: ReactNode
}) {
  const phone = usePhoneLayout()
  const row = useRef<HTMLDivElement>(null)
  const last = useRef(query)
  // New results start under the pinned row, wherever the longer list had been scrolled to.
  useLayoutEffect(() => {
    if (last.current === query) return
    last.current = query
    const from = query && phone && row.current ? pinnedFrom(row.current) : undefined
    if (from !== undefined && from < window.scrollY) window.scrollTo(0, from)
  }, [query, phone])
  useEffect(() => phone ? () => keepRoom(null) : undefined, [phone])
  // Typing changes the list as it goes; a press may open Filter, which changes it from a sheet.
  const note = phone ? () => keepRoom(row.current) : undefined
  return <>
    <div ref={row} className={`find${phone ? ' page-find' : ''}${className && ` ${className}`}`} data-narrowed={phone && query ? '' : undefined}
      onInputCapture={note} onPointerDownCapture={note} onFocusCapture={note}>{children}{!phone && chips}</div>
    {phone && chips && <div className="page-find-on">{chips}</div>}
  </>
}
