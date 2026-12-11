import { ArrowLeft } from 'lucide-react'
import './HomeBack.css'

/** "← Home": above a page opened from a Home task or row (history state `northFromHome`); `label` names another opener. */
export function HomeBack({ onBack, label = 'Home' }: { onBack: () => void; label?: string }) {
  return <div className="home-back"><button type="button" className="text-button" onClick={onBack}><ArrowLeft aria-hidden="true"/>{label}</button></div>
}
