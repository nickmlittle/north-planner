import { ArrowLeft } from 'lucide-react'
import './HomeBack.css'

/** "← Home": above a page opened from a Home task or row (history state `northFromHome`); `label` names another opener. */
export function HomeBack({ onBack, label = 'Home' }: { onBack: () => void; label?: string }) {
  return <div className="home-back north-foundation"><button type="button" className="button button--quiet" onClick={onBack}><ArrowLeft aria-hidden="true"/>{label}</button></div>
}
