import { useEffect, useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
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

/** Where the chosen section is kept: each history entry, so Back returns to it and links keep their meaning. It names its
 *  page, because two pages can have a section of the same name. */
const KEY = 'northSection'
const stored = (page: string) => {
  const value = window.history.state?.[KEY] as { page?: unknown; id?: unknown } | undefined
  return value?.page === page && typeof value.id === 'string' ? value.id : undefined
}
const keepSection = (page: string, id: string) => {
  if (stored(page) === id) return
  try { window.history.replaceState({ ...window.history.state, [KEY]: { page, id } }, '') } catch { /* A sandboxed frame: the choice lasts as long as the page. */ }
}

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
  const [chosen, setChosen] = useState(() => stored(label) ?? initial)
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
  }
  /** Shows a section from inside the page. `focus` takes the focus there, when what was pressed goes with the old one. */
  const focusNext = useRef(false)
  const show = (id: string, { focus = false } = {}) => {
    if (!on || !ids.includes(id)) return
    if (focus && id === current) document.getElementById(`${prefix}-panel-${id}`)?.focus({ preventScroll: true })
    else focusNext.current = focus
    select(id)
  }
  // Every entry shown keeps its section. A new entry on the same page (another month) starts with the one showing.
  useEffect(() => {
    if (!on || !current) return
    keepSection(label, current)
    const moved = () => { const kept = stored(label); if (kept) setChosen(kept); else keepSection(label, current) }
    window.addEventListener('popstate', moved)
    return () => window.removeEventListener('popstate', moved)
  }, [on, current, label])
  useLayoutEffect(() => {
    if (keep.current === null) return
    window.scrollTo(0, Math.min(window.scrollY, keep.current))
    keep.current = null
  }, [current])
  useLayoutEffect(() => {
    if (!focusNext.current || !current) return
    focusNext.current = false
    document.getElementById(`${prefix}-panel-${current}`)?.focus({ preventScroll: true })
  }, [current, prefix])

  const tablist = on && current ? <Tabs className="section-tabs" label={label} idPrefix={prefix} current={current} onSelect={select}
    tabs={tabs.map(tab => ({ id: tab.id, label: tab.label, name: tab.status ? `${tab.label}, ${tab.status}` : undefined, mark: tab.mark, panelId: `${prefix}-panel-${tab.id}` }))}/> : null

  const panel = (id: string): HTMLAttributes<HTMLElement> & { 'data-section-panel'?: '' } => on ? {
    role: 'tabpanel', id: `${prefix}-panel-${id}`, 'aria-labelledby': tabElementId(prefix, id), hidden: id !== current,
    // Focusable, so Tab reaches a section that starts with words rather than a control.
    tabIndex: 0, 'data-section-panel': '',
  } : {}

  return { tablist, panel, show, current: on ? current : undefined }
}
