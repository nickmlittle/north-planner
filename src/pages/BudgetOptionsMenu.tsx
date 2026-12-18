import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, Ellipsis } from 'lucide-react'
import { contentIcon } from '../components/ui/contentIcon'

export type BudgetOption = { label: string; onSelect: () => void; disabled?: boolean; /** The one it's on now. */ current?: boolean }

/**
 * A ⋯ menu: the budget's less frequent actions beside Add item, or a row's actions (Settings lists, `row`). With a
 * `heading` the words of a section heading open it instead (Spending's "December ⌄"). Items exist only while it is open.
 */
export function BudgetOptionsMenu({ options, label = 'More budget options', row = false, heading }: { options: BudgetOption[]; label?: string; row?: boolean; heading?: { id: string; text: string } }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  useEffect(() => {
    if (!open) return
    ;(root.current?.querySelector<HTMLButtonElement>('[role="menuitem"][aria-current]') ?? root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'))?.focus()
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  const close = () => { setOpen(false); trigger.current?.focus() }
  return <div ref={root} className={`budget-options-menu${row ? ' is-row' : ''}${heading ? ' is-heading' : ''}`} onKeyDown={event => {
    if (!open) return
    if (event.key === 'Escape') { event.preventDefault(); close(); return }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
  }}>
    {heading
      ? <h2 className="section-title" id={heading.id}><button ref={trigger} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen(value => !value)}>{heading.text}<ChevronDown className="chevron" {...contentIcon}/></button></h2>
      : <button ref={trigger} type="button" className={row ? 'button button--quiet button--icon budget-options-trigger' : 'button button--outline button--icon budget-options-trigger'} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen(value => !value)}><Ellipsis aria-hidden="true"/></button>}
    {open && <div id={menuId} className="budget-options-list" role="menu" aria-label={label}>
      {options.map(option => <button key={option.label} type="button" role="menuitem" disabled={option.disabled} aria-current={option.current || undefined} onClick={() => { setOpen(false); trigger.current?.focus(); option.onSelect() }}>{option.label}</button>)}
    </div>}
  </div>
}
