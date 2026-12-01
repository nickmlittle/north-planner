import { ArrowLeft } from 'lucide-react'
import './HomeBack.css'

/** "← Home": above a page opened from a Home task or row (audit 9, history state `northFromHome`). */
export function HomeBack({ onBack }: { onBack: () => void }) {
  return <div className="home-back"><button type="button" className="text-button" onClick={onBack}><ArrowLeft aria-hidden="true"/>Home</button></div>
}
