import { useId, useRef, useState } from 'react'
import { Sheet } from '../components/ui/Sheet'
import type { UsualPayDay } from '../domain/payConfirmation'

type Props = {
  /** The date it is set to now (YYYY-MM-DD). */
  current: string
  usual: UsualPayDay
  /** The dates the pay may take. */
  range?: { min: string; max: string }
  /** The new date, or `null` for the usual day. */
  onSave: (date: string | null) => void
  onClose: () => void
}

/** Change your pay date for one month: the usual day comes back the month after. */
export function PayDateSheet({ current, usual, range, onSave, onClose }: Props) {
  const formId = useId()
  const field = useRef<HTMLInputElement>(null)
  const [date, setDate] = useState(current)
  return <Sheet title="When is your pay this month?" size="sm" className="north-foundation pay-date-sheet" onClose={onClose} footer={<>
    <button type="button" className="button" onClick={onClose}>Cancel</button>
    <button type="submit" form={formId} className="button button--primary">Save</button>
  </>}>
    <form id={formId} className="pay-date-form" onSubmit={event => { event.preventDefault(); if (!field.current?.reportValidity()) return; onSave(!date || date === usual.date ? null : date); onClose() }}>
      <p className="supporting">{usual.text}</p>
      <label className="spending-field">Pay date for {usual.monthName}<input ref={field} type="date" value={date} min={range?.min} max={range?.max} onChange={event => setDate(event.target.value)}/></label>
      <p className="supporting">Only for {usual.monthName}. {usual.nextMonthName} goes back to the {usual.day}.</p>
    </form>
  </Sheet>
}
