import { Check, ChevronRight, Clock, TriangleAlert } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { HouseholdState, HomeTarget, SpendingPot } from '../domain/householdState'
import { dayDate } from '../formatting/date'
import { figureText, potLineText } from './spendingPageRows'
import { pounds } from './spendingFormat'
import './HomeSpending.css'

type Props = {
  state: HouseholdState
  document: BudgetDocument
  person: string
  onOpen: (target: HomeTarget) => void
}

export function HomeSpending({ state, document, person, onOpen }: Props) {
  const { spending, month } = state
  const accounts = new Map(document.budget.accounts.map(account => [account.id, account]))
  const pots = new Map(document.budget.pots.map(pot => [pot.id, pot]))
  const adults = document.household.adults
  const ownerOf = (id: string) => {
    const owners = accounts.get(pots.get(id)?.accountId ?? '')?.ownerPersonIds ?? []
    if (owners.length > 1) return 'joint'
    return adults.some(adult => adult.id === owners[0]) ? owners[0] : 'needs-owner'
  }
  const sections = [
    { key: 'joint', title: 'Household plan' },
    ...adults.filter(adult => person === 'both' || person === adult.id).map(adult => ({
      key: adult.id, title: person === adult.id ? 'Personal plan' : adult.name + '’s plan',
    })),
    { key: 'needs-owner', title: 'Needs owner' },
  ]
  const firstStaleGroup = spending?.fresh.stale ? sections.find(section => spending.groups.some(group => group.key === section.key && group.pots.some(pot => pot.tone === 'stale' || pot.through)))?.key : undefined
  const openPot = (potId: string) => onOpen({ view: 'month', month, potId })
  return <div className="home-spending" role="region" aria-label="Pots">
    {sections.map(({ key, title }) => {
      const group = spending?.groups.find(row => row.key === key)
      const tracked = group?.pots ?? []
      const bills = state.pots.filter(line => line.kind === 'carry' && ownerOf(line.potId) === key)
      const shared = key === 'joint'
      const unassigned = key === 'needs-owner'
      if (!shared && !tracked.length && !bills.length) return null
      const attention = tracked.some(pot => pot.tone === 'ahead' || pot.tone === 'over') || bills.some(line => (line.answer.spare ?? 0) < 0)
      const stale = tracked.some(pot => pot.tone === 'stale' || !!pot.through)
      const unknown = stale || bills.some(line => line.answer.spare === undefined)
      const Icon = stale ? Clock : attention ? TriangleAlert : unknown ? Clock : Check
      const openPlan = () => onOpen(unassigned ? { view: 'settings', section: 'accounts' } : { view: 'plan', month, ...shared ? {} : { reviewPersonId: key } })
      return <section className="section" key={key} aria-labelledby={'home-pots-' + key}>
        <div className="section-head">
          <h2 className="section-title" id={'home-pots-' + key}><button className="home-section-link" onClick={openPlan}>{title}<ChevronRight size={16}/></button></h2>
          {(tracked.length > 0 || bills.length > 0) && !unassigned && <span className={'status ' + (stale ? 'status--incomplete' : attention ? 'status--attention' : unknown ? 'status--incomplete' : '')}><Icon size={16}/>{stale ? 'Not up to date' : attention ? 'Needs attention' : unknown ? 'Balance unknown' : 'Pots on track'}</span>}
        </div>
        {stale && key === firstStaleGroup && <div className="home-stale-note">
          <p className="section-note">Some card spending may be missing. {spending?.fresh.text}. Figures may change when it is added.</p>
          <button className="text-button home-upload" onClick={() => onOpen({ view: 'spending', section: 'sort', bringIn: true })}>Upload<ChevronRight size={16}/></button>
        </div>}
        {attention && <p className="section-note">{[
          ...bills.filter(line => (line.answer.spare ?? 0) < 0).map(line => `${pots.get(line.potId)?.name ?? 'A pot'} is short`),
          ...tracked.filter(pot => pot.tone === 'over').map(pot => `${pot.name} is over`),
          ...tracked.filter(pot => pot.tone === 'ahead').map(pot => `${pot.name} is ahead of pace`),
        ].join('. ')}.</p>}
        {tracked.length || bills.length ? <ul className="trackers card" aria-label={title}>
          {tracked.map(pot => <PotEntry key={pot.potId} pot={pot} stale={stale} owner={unassigned ? undefined : group?.label} onOpen={openPot}/>)}
          {bills.map(line => <li key={line.potId}><button className="tracker tracker--status figure-row" onClick={() => openPot(line.potId)}>
            <span className="tracker__name">{pots.get(line.potId)?.name}</span>
            <span className="tracker__figure">{line.answer.spare === undefined ? 'Check balance' : line.answer.spare < 0 ? 'Short' : line.answer.billsDue ? 'Covered' : 'Balance'}</span>
            <span className="tracker__meta supporting">{potLineText(line, month)}</span>
          </button></li>)}
        </ul> : <p className="supporting">No shared pots to show this month.</p>}
        {unassigned && <button className="text-button home-upload" onClick={openPlan}>Set owner<ChevronRight size={16}/></button>}
      </section>
    })}
    {spending && !firstStaleGroup && <div className="home-spending-fresh supporting"><span className={'home-fresh' + (spending.fresh.stale ? ' is-stale' : '')}>{spending.fresh.text}</span>
      <button className="text-button home-upload" onClick={() => onOpen({ view: 'spending', section: 'sort', bringIn: true })}>Upload<ChevronRight size={16}/></button></div>}
  </div>
}

function PotEntry({ pot, owner, stale, onOpen }: { pot: SpendingPot; owner?: string; stale: boolean; onOpen: (id: string) => void }) {
  const remaining = pot.plannedPence > 0 ? Math.max(0, Math.min(1, 1 - pot.spentPence / pot.plannedPence)) : 0
  const figure = figureText(pot)
  const staleNote = stale ? pot.through ? `Recorded to ${dayDate(pot.through)}; may change` : 'Recorded spending may be incomplete' : ''
  const pace = !stale && pot.showMarker ? `${Math.round(pot.markerShare * 100)}% of the month gone` : ''
  const name = ['Open ' + pot.name, owner, figure, `of ${pounds(pot.plannedPence)}`, stale ? '' : pot.stateText, staleNote, pace].filter(Boolean).join(', ')
  return <li className={'home-pot is-' + pot.tone}><button className="tracker figure-row" onClick={() => onOpen(pot.potId)} aria-label={name}>
    <span className="tracker__name home-pot-name">{pot.name}</span>
    <span className={'tracker__figure home-pot-figure' + (pot.tone === 'over' ? ' is-over' : '')}>{figure}{stale && <span className="home-recorded">Recorded</span>}</span>
    <span className="tracker__bar" aria-hidden="true"><span className="tracker__fill" style={{ width: remaining * 100 + '%' }}/>
      {!stale && pot.showMarker && <span className="tracker__pace home-pot-marker" style={{ left: (1 - pot.markerShare) * 100 + '%' }}/>}
    </span>
    <span className="tracker__meta supporting">of {pounds(pot.plannedPence)}{!stale && pot.stateText && <> · <span className="home-pot-state">{pot.stateText}</span></>}{stale && <> · <span className="home-pot-state">{staleNote}</span></>}</span>
  </button></li>
}
