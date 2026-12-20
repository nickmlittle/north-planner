import { CircleAlert } from 'lucide-react'
import { contentIcon } from '../components/ui'
import { daysBetween, lastDayOf } from '../domain/cardTracker'
import type { SpendingPot } from '../domain/householdState'
import { longDay } from '../formatting/date'
import { PotTracker } from './PotTracker'
import { figureText } from './spendingPageRows'
import { plural, pounds } from './spendingFormat'

/**
 * A tracked pot this month, on Home and Spending: what's left of its plan, against an even pace. Home opens the pot;
 * on Spending, where `selected` says whether it's the one filtering the record, it doesn't open anything.
 */
export function PotEntry({ pot, owner, stale, month, today, selected, dialog, brief, onOpen }: { pot: SpendingPot; owner?: string; stale: boolean; month: string; today: string; selected?: boolean; dialog?: boolean; /** Home leaves the days left off each pot. */ brief?: boolean; onOpen: (id: string) => void }) {
  const remaining = pot.plannedPence > 0 ? Math.max(0, Math.min(1, 1 - pot.spentPence / pot.plannedPence)) : 0
  const over = pot.tone === 'over'
  // With spending missing, what's left is a ceiling and what's over is a floor.
  const figure = stale && pot.figure.kind === 'over' ? `At least ${figureText(pot)}` : stale && pot.figure.kind === 'left' ? `Up to ${figureText(pot)}` : figureText(pot)
  const marker = !stale && pot.showMarker
  const meta = pot.figure.kind === 'overlap' ? pot.stateText : `of ${pounds(pot.plannedPence)}${brief ? '' : ` · ${plural(daysBetween(today, lastDayOf(month)) + 1, 'day')} left`}`
  const pace = pot.tone !== 'ahead' ? '' : pot.weeklyPence === undefined ? 'Ahead of an even pace' : `About ${pounds(pot.weeklyPence).replace(/\.00$/, '')} a week keeps it on plan`
  // Spending answers for its transactions, so it says what the list beside it can't show.
  const outside = selected !== undefined && pot.outsidePence ? `Includes ${pounds(pot.outsidePence)} spent outside the Amex` : ''
  const note = [pace, outside].filter(Boolean).join('. ')
  const name = [selected === undefined ? `Open ${pot.name}` : pot.name, owner, figure, meta, note, stale && pot.through ? `recorded to ${longDay(pot.through)}` : '', marker ? `${Math.round(pot.markerShare * 100)}% of the month gone` : ''].filter(Boolean).join(', ')
  return <li className={'is-' + pot.tone} data-pot={pot.potId}><PotTracker dialog={dialog} name={pot.name} icon={over && <CircleAlert {...contentIcon}/>} figure={figure} meta={meta} note={note} label={name} pressed={selected} onOpen={() => onOpen(pot.potId)}
    bar={{ left: remaining, ...marker ? { pace: 1 - pot.markerShare } : {} }}/></li>
}
