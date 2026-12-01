import { ArrowLeft } from 'lucide-react'
import type { StartFrom } from '../domain/homeInbox'
import { formatMonth } from '../formatting/month'
import './StartMonthBack.css'

/** "← Start December · 2 of 4": back to Home's checklist (audit 8). */
export function StartMonthBack({ from, onBack }: { from: StartFrom; onBack: () => void }) {
  return <div className="start-back"><button type="button" className="text-button" onClick={onBack}><ArrowLeft aria-hidden="true"/>Start {formatMonth(from.month).split(' ')[0]} · {from.line} of {from.of}</button></div>
}
