import { Check, CircleAlert, Clock } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { homePots } from '../domain/homeFocus'
import type { HouseholdState } from '../domain/householdState'
import type { PotLine } from '../domain/sectionsModel'
import { PotEntry } from './PotEntry'
import { PotTracker } from './PotTracker'
import { pounds } from './spendingFormat'

type Props = {
  state: HouseholdState
  document: BudgetDocument
  person: string
  today: string
  onOpenPot: (potId: string) => void
  onSetOwner: () => void
}

/** Home's pots in one list: any needing attention, then the household's, then yours, then those with no owner. */
export function HomePots({ state, document, person, today, onOpenPot, onSetOwner }: Props) {
  const { month } = state
  const { tracked, bills } = homePots(state, document, person)
  const stale = !!state.spending?.fresh.stale
  const nameOf = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'A pot'
  const ownerName = (owner: string) => owner === 'joint' ? 'Joint' : owner === person ? 'Yours' : owner === 'needs-owner' ? 'No owner' : document.household.adults.find(adult => adult.id === owner)?.name ?? 'Someone'
  const names = [...tracked.map(row => row.pot.name), ...bills.map(row => nameOf(row.line.potId))]
  const titled = (name: string, owner: string) => names.filter(other => other === name).length > 1 ? `${owner === person || owner === 'needs-owner' ? ownerName(owner) : `${ownerName(owner)}’s`} ${name}` : name
  const place = (owner: string) => owner === 'joint' ? 1 : owner === 'needs-owner' ? 4 : owner === person ? 2 : 3
  const rows = [
    ...tracked.map(({ owner, pot }) => ({ key: pot.potId, rank: pot.tone === 'over' || pot.tone === 'ahead' ? 0 : place(owner), row:
      <PotEntry key={pot.potId} pot={{ ...pot, name: titled(pot.name, owner) }} stale={stale} owner={owner === 'needs-owner' ? undefined : ownerName(owner)} month={month} today={today} onOpen={onOpenPot} dialog brief/> })),
    ...bills.map(({ owner, line }) => ({ key: line.potId, rank: (line.answer.spare ?? 0) < 0 ? -1 : place(owner), row:
      <BillEntry key={line.potId} name={titled(nameOf(line.potId), owner)} line={line} onOpen={() => onOpenPot(line.potId)}/> })),
  ].sort((a, b) => a.rank - b.rank)
  const orphaned = [...tracked, ...bills].some(row => row.owner === 'needs-owner')

  return <section className="home-pots" aria-label="Pots">
    <h2 className="visually-hidden">Pots</h2>
    {rows.length ? <ul className="trackers card">{rows.map(row => row.row)}</ul> : <p className="supporting">No pots to show this month.</p>}
    {orphaned && <button type="button" className="button button--quiet home-pots__owner" onClick={onSetOwner}>Set owner</button>}
  </section>
}

/** A pot that holds money for bills: covered, short, or what it has spare when nothing is due before payday. */
function BillEntry({ name, line, onOpen }: { name: string; line: PotLine; onOpen: () => void }) {
  const { spare, billsDue = 0 } = line.answer
  const due = `${pounds(billsDue)} due before payday`
  const [icon, figure, meta] = spare === undefined ? [<Clock key="icon" {...contentIcon}/>, 'Not checked', billsDue ? due : 'Add its balance']
    : spare < 0 ? [<CircleAlert key="icon" {...contentIcon}/>, `${pounds(-spare)} short`, due]
    : billsDue ? [<Check key="icon" {...contentIcon}/>, 'Covered', `${pounds(spare)} spare · ${pounds(billsDue)} still due`]
    : [undefined, `${pounds(spare)} spare`, 'Nothing due before payday']
  return <li data-pot={line.potId}><PotTracker dialog name={name} icon={icon} figure={figure} meta={meta} label={`Open ${name}, ${figure}, ${meta}`} onOpen={onOpen}/></li>
}
