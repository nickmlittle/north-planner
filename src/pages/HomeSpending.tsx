import { ChevronRight } from 'lucide-react'
import type { HouseholdSpending, SpendingGroup, SpendingPot } from '../domain/householdState'
import { dayDate } from '../formatting/date'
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
 * Home's Pots: "Up to <date> · Upload ›", then the things we watch, beside the tasks. The model's owner groups ("You", "Joint",
 * the other person), each a labelled list with a heading when there is more than one. One entry per Tracked pot of the now
 * month: its name, a short state slot in the bar's tone, its figure, and a bar of spent against planned with a marker at
 * today's share of the month when the model says it means something. Each opens the pot's transactions. Built by
 * `householdState`; it never groups, words or makes a task.
 */
export function HomeSpending({ spending, onOpenPot, onUpload, onSetOwner, title = 'Pots' }: { spending: HouseholdSpending; onOpenPot: (potId: string) => void
  /** Upload, beside how fresh the figures are: "Up to Mon 7 Dec · Upload ›". */
  onUpload?: () => void
  /** Pots whose account has no owner sit under "Needs owner", with this link to the accounts. */
  onSetOwner?: () => void
  title?: string }) {
  const headed = spending.groups.length > 1 || spending.groups[0]?.key === 'needs-owner'
  const entries = (group: SpendingGroup) => group.pots.map(pot => <PotEntry key={pot.potId} pot={pot} owner={group.key === 'needs-owner' ? undefined : group.label} onOpen={onOpenPot}/>)
  return <section className="home-spending" aria-labelledby="home-spending-title">
    <header className="home-spending-head">
      <h2 id="home-spending-title">{title}</h2>
      <span className="home-spending-fresh">
        <span className={`home-fresh${spending.fresh.stale ? ' is-stale' : ''}`}>{spending.fresh.text}</span>
        {onUpload && <> · <button type="button" className="text-button home-upload" onClick={onUpload}>Upload<ChevronRight aria-hidden="true"/></button></>}
      </span>
    </header>
    {headed
      ? spending.groups.map(group => <div key={group.key} className="home-pot-group">
        <div className="home-pot-group-head">
          <h3 id={`home-pots-${group.key}`}>{group.label}</h3>
          {group.key === 'needs-owner' && onSetOwner && <button type="button" className="text-button home-upload" onClick={onSetOwner}>Set owner<ChevronRight aria-hidden="true"/></button>}
        </div>
        <ul className="home-pots" aria-labelledby={`home-pots-${group.key}`}>{entries(group)}</ul>
      </div>)
      : <ul className="home-pots" aria-label={title}>{spending.groups.flatMap(group => entries(group))}</ul>}
  </section>
}

function PotEntry({ pot, owner, onOpen }: { pot: SpendingPot; owner?: string; onOpen: (potId: string) => void }) {
  const fill = pot.figure.kind === 'overlap' || pot.plannedPence <= 0 ? 0 : Math.min(1, pot.spentPence / pot.plannedPence)
  const figure = figureText(pot)
  // The whole entry opens the pot (the name's button, stretched over it); the bar stays an image with its words.
  const name = ['Open ' + pot.name, owner, figure, pot.stateText].filter(Boolean).join(', ')
  return <li className={`home-pot is-${pot.tone}`}>
    <div className="home-pot-line">
      <span className="home-pot-text">
        <button type="button" className="home-pot-name" onClick={() => onOpen(pot.potId)} aria-label={name}>{pot.name}</button>
        {pot.stateText && <span className="home-pot-state" aria-hidden="true">{pot.stateText}</span>}
      </span>
      <span className={`home-pot-figure${pot.figure.kind === 'over' ? ' is-over' : ''}`} aria-hidden="true">{figure}</span>
    </div>
    <span className="home-pot-bar" role="img" aria-label={barLabel(pot)}>
      <span className="home-pot-fill" style={{ width: `${fill * 100}%` }}/>
      {pot.showMarker && <span className="home-pot-marker" style={{ left: `${pot.markerShare * 100}%` }}/>}
    </span>
  </li>
}
