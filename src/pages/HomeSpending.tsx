import type { CSSProperties, ReactNode } from 'react'
import { Check, ChevronRight, CircleAlert, Clock } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { daysBetween, lastDayOf } from '../domain/cardTracker'
import type { HouseholdState, HomeTarget, SpendingPot } from '../domain/householdState'
import type { PotLine } from '../domain/sectionsModel'
import { longDay } from '../formatting/date'
import { figureText, potLineText } from './spendingPageRows'
import { pounds } from './spendingFormat'

type Props = {
  state: HouseholdState
  document: BudgetDocument
  person: string
  today: string
  onOpen: (target: HomeTarget) => void
}

type Status = 'attention' | 'incomplete' | 'on-track'
const plural = (count: number, word: string) => `${count} ${count === 1 ? word : `${word}s`}`

/**
 * Home's pictures: the household plan, then each personal plan. Each has one status, at most one sentence that says
 * what its trackers don't, and the trackers, with any that need attention first.
 */
export function HomeSpending({ state, document, person, today, onOpen }: Props) {
  const { spending, month } = state
  const accounts = new Map(document.budget.accounts.map(account => [account.id, account]))
  const pots = new Map(document.budget.pots.map(pot => [pot.id, pot]))
  const adults = document.household.adults
  const ownerOf = (id: string) => {
    const owners = accounts.get(pots.get(id)?.accountId ?? '')?.ownerPersonIds ?? []
    if (owners.length > 1) return 'joint'
    return adults.some(adult => adult.id === owners[0]) ? owners[0] : 'needs-owner'
  }
  const potName = (id: string) => pots.get(id)?.name ?? 'A pot'
  const sections = [
    { key: 'joint', title: 'Household plan' },
    ...adults.filter(adult => person === 'both' || person === adult.id).map(adult => ({
      key: adult.id, title: person === adult.id ? 'Personal plan' : adult.name + '’s plan',
    })),
    { key: 'needs-owner', title: 'Needs owner' },
  ].map(section => ({
    ...section,
    tracked: spending?.groups.find(group => group.key === section.key)?.pots ?? [],
    owner: section.key === 'needs-owner' ? undefined : spending?.groups.find(group => group.key === section.key)?.label,
    bills: state.pots.filter(line => line.kind === 'carry' && ownerOf(line.potId) === section.key),
  }))
  // The missing spending is explained once, in the first picture it touches.
  const explained = spending?.fresh.stale ? sections.find(section => section.tracked.length)?.key : undefined
  const plan = state.rows.plan
  const unplanned = plan.state === 'warn' && state.plan.fits
  const openPot = (potId: string) => onOpen({ view: 'month', month, potId })
  return <div className="pictures" role="region" aria-label="Pots">
    {sections.map(({ key, title, tracked, owner, bills }) => {
      const shared = key === 'joint', unassigned = key === 'needs-owner'
      if (!shared && !tracked.length && !bills.length) return null
      const short = bills.filter(line => (line.answer.spare ?? 0) < 0)
      const over = tracked.filter(pot => pot.tone === 'over'), ahead = tracked.filter(pot => pot.tone === 'ahead')
      const unchecked = bills.filter(line => line.answer.spare === undefined)
      const stale = !!spending?.fresh.stale && tracked.length > 0
      const shortfall = shared && !state.plan.fits
      // A plan that doesn't fit is certain whatever spending is missing; a pot's pace isn't.
      const status: Status = shortfall ? 'attention' : stale ? 'incomplete' : short.length || over.length || ahead.length ? 'attention' : unchecked.length ? 'incomplete' : 'on-track'
      const sentences = unassigned ? ['The accounts these pots are in have no owner'] : [
        ...shared && (shortfall || unplanned) ? [plan.short] : [],
        ...short.map(line => `${potName(line.potId)} is short`),
        ...over.map(pot => `${pot.name} is over plan`),
        ...ahead.map(pot => `${pot.name} is being spent faster than planned`),
        ...key === explained ? [missingSpending(spending!.fresh, today)] : [],
        ...status === 'incomplete' && !stale ? [`${unchecked.map(line => potName(line.potId)).join(' and ')} ${unchecked.length === 1 ? 'needs its' : 'need their'} balance checked`] : [],
      ]
      const openPlan = () => onOpen(unassigned ? { view: 'settings', section: 'accounts' } : { view: 'plan', month, ...shared ? {} : { reviewPersonId: key } })
      const action = unassigned ? { label: 'Set owner', open: openPlan } : shared && shortfall ? { label: 'Make the plan fit', open: () => onOpen(plan.target) } : shared && unplanned ? { label: 'Open plan', open: () => onOpen(plan.target) } : undefined
      const bill = (line: PotLine) => <BillEntry key={line.potId} name={potName(line.potId)} line={line} month={month} onOpen={() => openPot(line.potId)}/>
      const pot = (row: SpendingPot) => <PotEntry key={row.potId} pot={row} stale={stale} owner={owner} month={month} today={today} onOpen={openPot}/>
      return <section className="section" key={key} aria-labelledby={'home-pots-' + key}>
        <div className="section-head">
          <h2 className="section-title" id={'home-pots-' + key}><button type="button" onClick={openPlan}>{title}<ChevronRight className="chevron" {...contentIcon}/></button></h2>
          {!unassigned && (shortfall || tracked.length > 0 || bills.length > 0) && <SectionStatus status={status} fits={state.plan.fits}/>}
        </div>
        {sentences.length > 0 && <p className="section-note">{sentences.join('. ')}.</p>}
        {action && <button type="button" className="button button--quiet section-action" onClick={action.open}>{action.label}<ChevronRight className="chevron" {...contentIcon}/></button>}
        {tracked.length || bills.length ? <ul className="trackers card" aria-label={title}>
          {short.map(bill)}
          {[...over, ...ahead].map(pot)}
          {tracked.filter(row => row.tone !== 'over' && row.tone !== 'ahead').map(pot)}
          {bills.filter(line => !short.includes(line)).map(bill)}
        </ul> : <p className="supporting">No shared pots to show this month.</p>}
      </section>
    })}
  </div>
}

/** "9 days of Amex spending aren’t in yet, so pots may have less left". */
function missingSpending(fresh: { through?: string; source: string }, today: string) {
  if (!fresh.through) return `No ${fresh.source} spending is in yet, so pots may have less left`
  const days = daysBetween(fresh.through, today)
  return `${plural(days, 'day')} of ${fresh.source} spending ${days === 1 ? 'isn’t' : 'aren’t'} in yet, so pots may have less left`
}

/** "On track" only when the plan fits too; otherwise it claims no more than the pots it can see. */
function SectionStatus({ status, fits }: { status: Status; fits: boolean }) {
  if (status === 'attention') return <p className="status status--attention"><CircleAlert {...contentIcon}/>Needs attention</p>
  if (status === 'incomplete') return <p className="status status--incomplete"><Clock {...contentIcon}/>Not up to date</p>
  return <p className="status"><Check {...contentIcon}/>{fits ? 'On track' : 'Pots on track'}</p>
}

/** An item's figure: a status with its icon, or the plain amount. */
const Figure = ({ icon, children }: { icon?: ReactNode; children: ReactNode }) => <span className={'tracker__figure' + (icon ? ' status status--item' : '')}>{icon}{children}</span>

function PotEntry({ pot, owner, stale, month, today, onOpen }: { pot: SpendingPot; owner?: string; stale: boolean; month: string; today: string; onOpen: (id: string) => void }) {
  const remaining = pot.plannedPence > 0 ? Math.max(0, Math.min(1, 1 - pot.spentPence / pot.plannedPence)) : 0
  const over = pot.tone === 'over'
  // With spending missing, what's left is a ceiling and what's over is a floor.
  const figure = stale && pot.figure.kind === 'over' ? `At least ${figureText(pot)}` : stale && pot.figure.kind === 'left' ? `Up to ${figureText(pot)}` : figureText(pot)
  const marker = !stale && pot.showMarker
  const meta = pot.figure.kind === 'overlap' ? pot.stateText : `of ${pounds(pot.plannedPence)} · ${plural(daysBetween(today, lastDayOf(month)) + 1, 'day')} left`
  const note = pot.tone !== 'ahead' ? '' : pot.weeklyPence === undefined ? 'Ahead of an even pace' : `About ${pounds(pot.weeklyPence).replace(/\.00$/, '')} a week keeps it on plan`
  const name = ['Open ' + pot.name, owner, figure, meta, note, stale && pot.through ? `recorded to ${longDay(pot.through)}` : '', marker ? `${Math.round(pot.markerShare * 100)}% of the month gone` : ''].filter(Boolean).join(', ')
  return <li className={'is-' + pot.tone}><button type="button" className="tracker figure-row" onClick={() => onOpen(pot.potId)} aria-label={name}>
    <span className="tracker__name">{pot.name}</span>
    <Figure icon={over && <CircleAlert {...contentIcon}/>}>{figure}</Figure>
    <span className="tracker__bar" aria-hidden="true" style={{ '--value': `${remaining * 100}%`, '--pace': `${(1 - pot.markerShare) * 100}%` } as CSSProperties}>
      <span className="tracker__fill"/>{marker && <span className="tracker__pace"/>}
    </span>
    <span className="tracker__meta supporting">{meta}</span>
    {note && <span className="tracker__note note">{note}</span>}
  </button></li>
}

/** A pot that holds money for bills: covered, short, or what it has spare when nothing is due before payday. */
function BillEntry({ name, line, month, onOpen }: { name: string; line: PotLine; month: string; onOpen: () => void }) {
  const { spare, billsDue = 0 } = line.answer
  const due = `${pounds(billsDue)} due before payday`
  const [icon, figure, meta] = spare === undefined ? [<Clock key="icon" {...contentIcon}/>, 'Not checked', billsDue ? due : 'Check its balance to see what’s spare']
    : spare < 0 ? [<CircleAlert key="icon" {...contentIcon}/>, `${pounds(-spare)} short`, due]
    : billsDue ? [<Check key="icon" {...contentIcon}/>, 'Covered', potLineText(line, month)]
    : [undefined, `${pounds(spare)} spare`, 'Nothing due before payday']
  return <li><button type="button" className="tracker tracker--status figure-row" onClick={onOpen} aria-label={`Open ${name}, ${figure}, ${meta}`}>
    <span className="tracker__name">{name}</span>
    <Figure icon={icon}>{figure}</Figure>
    <span className="tracker__meta supporting">{meta}</span>
  </button></li>
}
