import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { tabElementId } from './tabIds'
import './Tabs.css'

/**
 * `name` is the tab's accessible name when it says more than its label ("Household, Needs attention"); `mark` follows
 * the label, such as a status icon. `panelId` points the tab at its own panel when the page draws the panels.
 */
export type TabItem = { id: string; label: string; count?: ReactNode; badge?: ReactNode; mark?: ReactNode; name?: string; panelId?: string }

/**
 * ARIA tabs with an underline: ← → move between tabs (and select them), Home and End jump to the ends.
 * With children, they're the selected tab's panel; without, each tab's `panelId` names its panel.
 */
export function Tabs({ tabs, current, onSelect, label, children, idPrefix, className = '' }: { tabs: TabItem[]; current: string; onSelect: (id: string) => void; label: string; children?: ReactNode; idPrefix?: string; className?: string }) {
  const ownPrefix = useId()
  const prefix = idPrefix ?? ownPrefix
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const tabId = (id: string) => tabElementId(prefix, id), panelId = `${prefix}-panel`
  const onKeyDown = (event: KeyboardEvent) => {
    const ids = tabs.map(tab => tab.id), index = ids.indexOf(current)
    const next = { ArrowRight: ids[(index + 1) % ids.length], ArrowLeft: ids[(index + ids.length - 1) % ids.length], Home: ids[0], End: ids[ids.length - 1] }[event.key]
    if (!next) return
    event.preventDefault()
    onSelect(next)
    refs.current[next]?.focus()
  }
  return <>
    <div className={('tabs ' + className).trim()} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map(tab => <button key={tab.id} ref={element => { refs.current[tab.id] = element }} type="button" role="tab" id={tabId(tab.id)} aria-selected={tab.id === current} aria-label={tab.name} aria-controls={tab.panelId ?? (children === undefined ? undefined : panelId)} tabIndex={tab.id === current ? 0 : -1} className="tab" onClick={() => onSelect(tab.id)}>
        {tab.label}{tab.mark}{tab.count !== undefined && <span className="tab-count">{tab.count}</span>}{tab.badge}
      </button>)}
    </div>
    {children !== undefined && <div role="tabpanel" id={panelId} aria-labelledby={tabId(current)} className="tab-panel">{children}</div>}
  </>
}
