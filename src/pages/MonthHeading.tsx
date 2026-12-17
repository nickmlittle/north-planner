import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { contentIcon } from '../components/ui/contentIcon'

const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/**
 * The month a page is about, as its section heading ("January ⌄"). It opens a year of months, marking the chosen one, this
 * month, and months where the plan (dot) or income (ring) changed. When the month has its own plan, the picker's last line
 * offers going back to the one before.
 */
export function MonthHeading({ id, text, month, today, onChange, budgetMarkers = [], incomeMarkers = [], revertLabel, onRevert }: {
  id: string
  text: string
  month: string
  today: string
  onChange: (month: string) => void
  budgetMarkers?: string[]
  incomeMarkers?: string[]
  revertLabel?: string
  onRevert?: () => void
}) {
  const [open, setOpen] = useState(false), [year, setYear] = useState(Number(month.slice(0, 4)))
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    root.current?.querySelector<HTMLButtonElement>('.month-picker__grid [aria-current]')?.focus()
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  const close = () => { setOpen(false); trigger.current?.focus() }
  const marks = budgetMarkers.length > 0 || incomeMarkers.length > 0
  return <div ref={root} className="month-heading" onKeyDown={event => { if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() } }}>
    <h2 className="section-title" id={id}><button ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => { setYear(Number(month.slice(0, 4))); setOpen(!open) }}>{text}<ChevronDown className="chevron" {...contentIcon}/></button></h2>
    {open && <div className="month-picker" role="dialog" aria-label="Choose a month">
      <div className="month-picker__year">
        <button type="button" className="button button--quiet button--icon" aria-label="Previous year" onClick={() => setYear(year - 1)}><ChevronLeft {...contentIcon}/></button>
        <span aria-live="polite">{year}</span>
        <button type="button" className="button button--quiet button--icon" aria-label="Next year" onClick={() => setYear(year + 1)}><ChevronRight {...contentIcon}/></button>
      </div>
      <div className="month-picker__grid">{monthNames.map((name, index) => {
        const key = `${year}-${String(index + 1).padStart(2, '0')}`
        const plan = budgetMarkers.includes(key), income = incomeMarkers.includes(key), now = key === today.slice(0, 7)
        return <button key={key} type="button" aria-current={key === month ? 'true' : undefined} data-now={now || undefined} aria-label={`${name} ${year}${now ? ', this month' : ''}${plan ? ', plan changed' : ''}${income ? ', income changed' : ''}`} onClick={() => { onChange(key); close() }}>
          {name.slice(0, 3)}{(plan || income) && <span className="month-picker__marks" aria-hidden="true">{plan && <span className="mark mark--plan"/>}{income && <span className="mark"/>}</span>}
        </button>
      })}</div>
      {marks && <p className="month-picker__key supporting"><span><span className="mark mark--plan" aria-hidden="true"/>Plan changed</span><span><span className="mark" aria-hidden="true"/>Income changed</span></p>}
      {revertLabel && onRevert && <button type="button" className="button button--quiet month-picker__revert" onClick={() => { close(); onRevert() }}>{revertLabel}</button>}
    </div>}
  </div>
}
