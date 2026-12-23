import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { contentIcon } from '../components/ui'
import { addDays, daysBetween, shiftMonth } from '../domain/cardTracker'
import type { CalendarRow, ComingUpRow, MonthCalendar } from '../domain/comingUp'
import { longDayDate } from '../formatting/date'
import { monthName } from '../formatting/month'
import { pounds } from './spendingFormat'
import './ComingCalendar.css'

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
/** Monday is 0. */
const weekday = (date: string) => (new Date(`${date}T12:00:00`).getDay() + 6) % 7

/**
 * The month day by day, in whole weeks from Monday: what has gone out, today, and what is coming. A day with something
 * on it is a tile holding its number and its mark, the total going out or Pay. Under the grid, the next three things;
 * pressing a day shows that day, and pressing it again goes back. `rows` are Coming up's own, which say whose pay date
 * can be changed. Your own pay, due today and not yet confirmed, carries **Yes, it’s in**.
 */
export function ComingCalendar({ calendar, rows, today, sideName, onEditPay, onPayIn }: { calendar: MonthCalendar; rows: ComingUpRow[]; today: string; sideName: (side: string) => string; onEditPay?: (row: ComingUpRow) => void; onPayIn?: (row: ComingUpRow) => void }) {
  const [day, setDay] = useState<string | null>(null)
  const start = addDays(calendar.from, -weekday(calendar.from))
  const days = Array.from({ length: Math.ceil((daysBetween(start, calendar.until) + 1) / 7) * 7 }, (_, index) => addDays(start, index))
  const on = (date: string) => calendar.rows.filter(row => row.date === date)
  const listed = day ? on(day) : calendar.rows.filter(row => !row.done).slice(0, 3)
  const yours = (row: CalendarRow) => row.kind === 'pay' ? rows.find(own => own.kind === 'pay' && own.editable && own.personId === row.personId && own.date === row.date) : undefined
  const when = (row: CalendarRow) => {
    const own = onEditPay && yours(row)
    if (own) return <button type="button" className="button button--quiet date-edit" aria-label={`Change your pay date for ${monthName(shiftMonth(own.month!, -1))}, now ${longDayDate(row.date)}`} onClick={() => onEditPay(own)}>{longDayDate(row.date)}<Pencil {...contentIcon}/></button>
    return day ? row.done ? row.kind === 'pay' ? 'Landed' : 'Gone out' : row.kind === 'pay' ? 'Expected' : sideName(row.side) : longDayDate(row.date)
  }
  return <>
    <div className="home-cal" role="group" aria-label="This month, day by day">
      {WEEKDAYS.map((letter, index) => <span key={index} className="home-cal__head" aria-hidden="true">{letter}</span>)}
      {days.map(date => {
        if (date < calendar.from || date > calendar.until) return <span key={date}/>
        const events = on(date), pay = events.some(row => row.kind === 'pay')
        const out = events.reduce((sum, row) => sum + (row.kind === 'pay' ? 0 : row.pence ?? 0), 0)
        const mark = pay ? 'Pay' : out ? pounds(out).replace(/\.\d\d$/, '') : ''
        const state = [date < today && 'is-past', date === today && 'is-today', pay && 'is-pay', events.some(row => row.short) && 'is-short', mark && 'has-mark'].filter(Boolean).join(' ')
        return <button key={date} type="button" className={`home-cal__day ${state}`.trim()} aria-pressed={date === day} aria-current={date === today ? 'date' : undefined}
          aria-label={[longDayDate(date), ...events.map(row => row.name)].join(', ')} onClick={() => setDay(date === day ? null : date)}>
          <span className="home-cal__num">{date.slice(8) === '01' && date !== calendar.from ? `1 ${monthName(date.slice(0, 7)).slice(0, 3)}` : Number(date.slice(8))}</span>
          <span className="home-cal__mark">{mark}</span>
        </button>
      })}
    </div>
    <h3 className="home-cal__title" aria-live="polite">{day ? day === today ? 'Today' : longDayDate(day) : 'Next'}</h3>
    {listed.length ? <ol className="home-events">{listed.map(row => <li key={row.key} className={row.done ? 'home-event is-done' : row.short ? 'home-event is-short' : 'home-event'}>
      <span><strong>{row.name}{row.pence !== undefined && ` ${pounds(row.pence).replace(/\.00$/, '')}`}</strong><span className="supporting">{when(row)}</span></span>
      {row.short && <span className="status status--item">Short</span>}
      {row.confirm && onPayIn && <button type="button" className="button button--outline button--small" onClick={() => onPayIn(row)}>Yes, it’s in</button>}
    </li>)}</ol> : <p className="supporting">Nothing {day && day < today ? 'went out' : 'is due'}</p>}
  </>
}
