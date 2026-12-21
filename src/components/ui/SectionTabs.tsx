import { useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
import { Tabs } from './Tabs'
import { tabElementId } from './tabIds'
import { useMobilePresentation } from './useMobilePresentation'

/** A section a page can show on its own: its name, and its status when it has one. */
export type SectionTab = {
  id: string
  label: string
  /** The status word, in the tab's accessible name ("Household, Needs attention"). */
  status?: string
  /** The status icon shown after the name: only for a status that asks for a look (attention, not up to date). */
  mark?: ReactNode
}

/** Where the chosen section is kept: the history entry, so Back returns to it and links keep their meaning. */
const KEY = 'northSection'
const stored = () => { const value: unknown = window.history.state?.[KEY]; return typeof value === 'string' ? value : undefined }

/**
 * Phones show a page one section at a time: a row of the sections' names under the pinned header, each carrying its
 * status, and the chosen one shown in place of the others. With fewer than two sections, or from 768px, there's no
 * row and every section shows. The page opens on `initial` (else the first) unless Back returns to a chosen one.
 * Spread `panel(id)` on each section's own element: empty without a row, so wide layouts are untouched.
 */
export function useSectionTabs({ label, tabs, initial }: { label: string; tabs: SectionTab[]; initial?: string }) {
  const mobile = useMobilePresentation()
  const prefix = useId()
  const ids = tabs.map(tab => tab.id)
  const [chosen, setChosen] = useState(() => stored() ?? initial)
  // Only on a screen known to be a phone: where the width can't be read (jsdom included), every section shows.
  const on = mobile && typeof window.matchMedia === 'function' && tabs.length > 1
  const current = chosen !== undefined && ids.includes(chosen) ? chosen : ids[0]
  // A row pinned under the header stays put, and the new section starts under it.
  const keep = useRef<number | null>(null)

  const select = (id: string) => {
    const bar = current ? document.getElementById(tabElementId(prefix, current))?.parentElement : undefined
    if (bar && window.scrollY > 0) {
      const top = parseFloat(getComputedStyle(bar).top) || 0
      if (bar.getBoundingClientRect().top <= top + 1) {
        bar.style.position = 'static'
        keep.current = bar.getBoundingClientRect().top + window.scrollY - top
        bar.style.position = ''
      }
    }
    setChosen(id)
    try { window.history.replaceState({ ...window.history.state, [KEY]: id }, '') } catch { /* A sandboxed frame: the choice lasts as long as the page. */ }
  }
  useLayoutEffect(() => {
    if (keep.current === null) return
    window.scrollTo(0, Math.min(window.scrollY, keep.current))
    keep.current = null
  }, [current])

  const tablist = on && current ? <Tabs className="section-tabs" label={label} idPrefix={prefix} current={current} onSelect={select}
    tabs={tabs.map(tab => ({ id: tab.id, label: tab.label, name: tab.status ? `${tab.label}, ${tab.status}` : undefined, mark: tab.mark, panelId: `${prefix}-panel-${tab.id}` }))}/> : null

  const panel = (id: string): HTMLAttributes<HTMLElement> & { 'data-section-panel'?: '' } => on ? {
    role: 'tabpanel', id: `${prefix}-panel-${id}`, 'aria-labelledby': tabElementId(prefix, id), hidden: id !== current,
    // Focusable, so Tab reaches a section that starts with words rather than a control.
    tabIndex: 0, 'data-section-panel': '',
  } : {}

  return { tablist, panel, current: on ? current : undefined }
}
