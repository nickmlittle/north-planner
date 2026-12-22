import { shiftItemMonth } from '../domain/budgetItem'
import { nearMonth } from '../formatting/month'

/** How many months there are to choose from: now, and the next 23. */
const MONTHS = 24

/** The month a change starts from: now, or one of the next 23. A later `first` is where the choices begin, `taken` ones are left out, and the month it's on is always one of them. */
export function FromMonth({ label = 'From', now, first = now, taken, value, onChange }: { label?: string; now: string; first?: string; taken?: readonly string[]; value: string; onChange: (month: string) => void }) {
  const months = Array.from({ length: MONTHS }, (_, index) => shiftItemMonth(first, index)).filter(month => !taken?.includes(month))
  return <label className="spending-field">{label}<select value={value} onChange={event => onChange(event.target.value)}>
    {(months.includes(value) ? months : [...months, value].sort()).map(month => <option key={month} value={month}>{month === now ? 'Now' : nearMonth(month, now)}</option>)}
  </select></label>
}
