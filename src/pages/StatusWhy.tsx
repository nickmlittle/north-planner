import { useEffect, useId, useRef, useState } from 'react'
import { Check, CircleAlert, Clock } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { SectionStatus } from '../domain/homeSections'

const STATUS = {
  attention: ['Needs attention', 'status--attention', CircleAlert],
  stale: ['Not up to date', 'status--incomplete', Clock],
  unchecked: ['Needs a balance', 'status--incomplete', Clock],
  'on-track': ['On track', '', Check],
} as const

/** A section's status as it is worded and marked everywhere: its icon and word. Home's presses to say why; Spending's only says it. */
export function StatusMark({ status }: { status: SectionStatus }) {
  const [word, tone, Icon] = STATUS[status]
  return <p className={`status ${tone}`.trim()}><Icon {...contentIcon}/>{word}</p>
}

/** A section's status. Pressing it says why, over the page; Escape or a press elsewhere closes it. */
export function StatusWhy({ status, reasons }: { status: SectionStatus; reasons: string[] }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [word, tone, Icon] = STATUS[status]

  useEffect(() => {
    if (!open) return
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); button.current?.focus() } }
    const elsewhere = (event: Event) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('keydown', escape)
    document.addEventListener('pointerdown', elsewhere)
    return () => { document.removeEventListener('keydown', escape); document.removeEventListener('pointerdown', elsewhere) }
  }, [open])

  // Tabbing away closes it too.
  return <div className="home-status" ref={wrap} onBlur={event => { if (event.relatedTarget && !wrap.current?.contains(event.relatedTarget)) setOpen(false) }}>
    <button type="button" ref={button} className={`home-why-button status ${tone}`.trim()} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}><Icon {...contentIcon}/>{word}</button>
    <div className="home-why card" id={id} hidden={!open}>{reasons.map((reason, index) => <p key={index}>{reason}</p>)}</div>
  </div>
}
