import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { useMobilePresentation } from '../components/ui'
import type { HouseholdSpending, SpendingPot } from '../domain/householdState'
import { dayDate } from '../formatting/date'
import { pounds } from './spendingFormat'
import { figureText } from './spendingPageRows'
import './HomeSpending.css'

const percent = (share: number) => Math.round(Math.max(0, share) * 100)


/** "74% spent, 52% of the month gone": the bar in words. */
function barLabel(pot: SpendingPot) {
  if (pot.figure.kind === 'overlap') return 'Nothing spent yet'
  const spent = pot.plannedPence > 0 ? pot.spentPence / pot.plannedPence : 0
  return `${percent(spent)}% spent, ${percent(pot.markerShare)}% of the month gone${pot.through ? ` (to ${dayDate(pot.through)})` : ''}`
}

/**
 * Home's Pots: "Up to <date> · Upload ›", then the things we watch, beside the tasks. One block per Tracked pot of the now month:
 * its name and figure, a bar of spent against planned with a marker at today's share of the month, and a guidance line
 * coloured as the bar. Each opens the pot's transactions. Built by `householdState`; it never makes a task.
 */
export function HomeSpending({ spending, onOpenPot, onUpload, title = 'Pots', children }: { spending: HouseholdSpending; onOpenPot: (potId: string) => void
  /** Upload, beside how fresh the figures are: "Up to Mon 7 Dec · Upload ›". */
  onUpload?: () => void
  title?: string
  /** Spending's page: its other Tracked pots, as short rows under these. */
  children?: ReactNode }) {
  const mobile = useMobilePresentation()
  return <section className="home-spending" aria-labelledby="home-spending-title">
    <header className="home-spending-head">
      <h2 id="home-spending-title">{title}</h2>
      <span className="home-spending-fresh">
        <span className={`home-fresh${spending.fresh.stale ? ' is-stale' : ''}`}>{spending.fresh.text}</span>
        {onUpload && <> · <button type="button" className="text-button home-upload" onClick={onUpload}>Upload<ChevronRight aria-hidden="true"/></button></>}
      </span>
    </header>
    <ul className="home-pots" aria-label={title}>
      {spending.pots.map(pot => {
        const fill = pot.figure.kind === 'overlap' || pot.plannedPence <= 0 ? 0 : Math.min(1, pot.spentPence / pot.plannedPence)
        // The whole block opens the pot (the name's button, stretched over it); the bar stays an image with its words.
        return <li key={pot.potId} className={`home-pot is-${pot.tone}`}>
          <button type="button" className="home-pot-name" onClick={() => onOpenPot(pot.potId)} aria-label={`Open ${pot.name}`}>{pot.name}</button>
          <span className={`home-pot-figure${pot.figure.kind === 'over' ? ' is-over' : ''}`}>{figureText(pot)}</span>
          <span className="home-pot-bar" role="img" aria-label={barLabel(pot)}>
            <span className="home-pot-fill" style={{ width: `${fill * 100}%` }}/>
            {pot.figure.kind !== 'overlap' && <span className="home-pot-marker" style={{ left: `${pot.markerShare * 100}%` }}/>}
          </span>
          {pot.guidance && <span className="home-pot-guidance">{pot.guidance}</span>}
          {!mobile && pot.figure.kind !== 'overlap' && <span className="home-pot-spent">{pounds(pot.spentPence)} of {pounds(pot.plannedPence)} spent{pot.through ? `, to ${dayDate(pot.through)}` : ''}</span>}
        </li>
      })}
    </ul>
    {children}
  </section>
}
