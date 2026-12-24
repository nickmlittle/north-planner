import { CircleAlert } from 'lucide-react'
import { contentIcon } from '../components/ui'
import { daysBetween, lastDayOf } from '../domain/cardTracker'
import { holdsLess } from '../domain/homeSections'
import type { SpendingPot } from '../domain/householdState'
import { longDay } from '../formatting/date'
import { PotTracker } from './PotTracker'
import { figureText } from './spendingPageRows'
import { plural, paceLine, pounds } from './spendingFormat'

/** A tracked pot this month, on Home: what's left of its plan, against an even pace. It opens the pot. */
export function PotEntry({ pot, owner, stale, month, today, dialog, brief, meta: ownMeta, old, onOpen }: { pot: SpendingPot; owner?: string; stale: boolean; month: string; today: string; dialog?: boolean; /** Home leaves the days left off each pot. */ brief?: boolean; /** Home's own supporting line, which says the pace itself. */ meta?: string; /** What to say when its balance may be. */ old?: string; onOpen: (id: string) => void }) {
  // The bar draws the figure beside it, which can be less than the plan less what's spent.
  const gone = pot.figure.kind === 'left' ? pot.plannedPence - pot.figure.pence : pot.spentPence
  const remaining = pot.plannedPence > 0 ? Math.max(0, Math.min(1, 1 - gone / pot.plannedPence)) : 0
  const over = pot.tone === 'over'
  if (holdsLess(pot) === 'short') {
    const short = `${stale ? 'At least ' : ''}${pounds(pot.shortPence!)} short`, why = 'More has been spent than it holds'
    return <li className={'is-' + pot.tone} data-pot={pot.potId}><PotTracker dialog={dialog} name={pot.name} icon={<CircleAlert {...contentIcon}/>} figure={short} meta={why} note={old} label={[`Open ${pot.name}`, owner, short, why, old].filter(Boolean).join(', ')} onOpen={() => onOpen(pot.potId)}/></li>
  }
  // With spending missing, what's left is a ceiling and what's over is a floor.
  const figure = stale && pot.figure.kind === 'over' ? `At least ${figureText(pot)}` : stale && pot.figure.kind === 'left' ? `Up to ${figureText(pot)}` : figureText(pot)
  const marker = !stale && pot.showMarker
  const meta = ownMeta ?? (pot.figure.kind === 'overlap' ? pot.stateText : `of ${pounds(pot.plannedPence)}${brief ? '' : ` · ${plural(daysBetween(today, lastDayOf(month)) + 1, 'day')} left`}`)
  const note = ownMeta === undefined ? paceLine(pot) : old
  const name = [`Open ${pot.name}`, owner, figure, meta, note, stale && pot.through ? `recorded to ${longDay(pot.through)}` : '', marker ? `${Math.round(pot.markerShare * 100)}% of the month gone` : ''].filter(Boolean).join(', ')
  return <li className={'is-' + pot.tone} data-pot={pot.potId}><PotTracker dialog={dialog} name={pot.name} icon={over && <CircleAlert {...contentIcon}/>} figure={figure} meta={meta} note={note} label={name} onOpen={() => onOpen(pot.potId)}
    bar={{ left: remaining, ...marker ? { pace: 1 - pot.markerShare } : {} }}/></li>
}
