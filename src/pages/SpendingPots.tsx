import { useState } from 'react'
import { ChevronRight, CircleAlert } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { monthSpending } from '../domain/cardSpending'
import type { HouseholdState } from '../domain/householdState'
import { potLines } from '../domain/sectionsModel'
import { accountOwner } from '../domain/sortPreview'
import type { AppTarget } from '../state/targets'
import { PotEntry } from './PotEntry'
import { PotTracker } from './PotTracker'
import type { SortNames } from './sortDestinations'
import { endedPot } from './spendingPageRows'

/**
 * The tracked pots beside the record, by owner. Pressing one shows its transactions; pressing it again shows them all.
 * Below the side panel's width they fold under their heading, so the list stays within reach.
 */
export function SpendingPots({ document, month, today, state, person, names, selected, onSelect, onOpenTarget }: {
  document: BudgetDocument
  month: string
  today: string
  state: HouseholdState
  person: string
  names: SortNames
  selected: string | null
  onSelect: (potId: string | null) => void
  onOpenTarget?: (target: AppTarget) => void
}) {
  const [open, setOpen] = useState(false)
  const now = state.spending?.month === month ? state.spending : undefined
  const figures = monthSpending(document, month, today)
  const select = (potId: string) => { setOpen(false); onSelect(selected === potId ? null : potId) }
  const potOf = (potId: string) => document.budget.pots.find(pot => pot.id === potId)
  // This month's pots have a pace; another month's say how they ended.
  const rows: Array<{ potId: string; owner: string }> = (now ? now.groups.flatMap(group => group.pots) : potLines(document, month, today).filter(line => line.kind === 'tracked'))
    .map(pot => ({ potId: pot.potId, owner: accountOwner(document, potOf(pot.potId)?.accountId) }))
  if (!rows.length) return null
  const rank = (owner: string) => owner === 'joint' ? 0 : owner === person ? 1 : owner === 'needs-owner' ? Infinity : 2 + document.household.adults.findIndex(adult => adult.id === owner)
  const owners = [...new Set(rows.map(row => row.owner))].sort((a, b) => rank(a) === rank(b) ? 0 : rank(a) - rank(b))
  const headed = owners.length > 1 || owners[0] === 'needs-owner'
  const entry = ({ potId, owner }: { potId: string; owner: string }) => {
    const whose = owner === 'needs-owner' ? undefined : names.ownerLabel(owner)
    const pot = now?.pots.find(row => row.potId === potId)
    if (pot) return <PotEntry key={potId} pot={pot} owner={whose} stale={now!.fresh.stale} month={month} today={today} selected={selected === potId} onOpen={select}/>
    const name = potOf(potId)?.name ?? 'Pot', ended = endedPot(figures.rows.find(row => row.key === `pot:${potId}`))
    return <li key={potId}><PotTracker name={name} icon={ended.over && <CircleAlert {...contentIcon}/>} figure={ended.figure} meta={ended.meta} bar={ended.bar} pressed={selected === potId}
      label={[name, whose, ended.figure, ended.meta].filter(Boolean).join(', ')} onOpen={() => select(potId)}/></li>
  }
  return <section className="pots-panel" aria-label="Pots">
    <h2 className="section-title pots-fold"><button type="button" aria-expanded={open} aria-controls="spending-pots" onClick={() => setOpen(!open)}>Pots<ChevronRight className="chevron" {...contentIcon}/></button></h2>
    <div className={`pots-body${open ? ' is-open' : ''}`} id="spending-pots">
      <h2 className="quiet-heading">Pots</h2>
      {owners.map(owner => {
        const label = names.ownerLabel(owner)
        const list = <ul key={owner} className="trackers card" aria-label={headed ? label : 'Pots'}>{rows.filter(row => row.owner === owner).map(entry)}</ul>
        if (!headed) return list
        return <div key={owner}>
          {owner === 'needs-owner' && onOpenTarget
            ? <div className="pots-owner"><h3 className="pot-group">{label}</h3><button type="button" className="button button--quiet" onClick={() => onOpenTarget({ view: 'settings', section: 'accounts' })}>Set owner<ChevronRight className="chevron" {...contentIcon}/></button></div>
            : <h3 className="pot-group">{label}</h3>}
          {list}
        </div>
      })}
      {onOpenTarget && <button type="button" className="button button--quiet" onClick={() => onOpenTarget({ flow: 'check', person })}>Check against Monzo<ChevronRight className="chevron" {...contentIcon}/></button>}
    </div>
  </section>
}
