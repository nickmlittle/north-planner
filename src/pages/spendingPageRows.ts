import type { HouseholdState, HouseholdTask, SpendingPot } from '../domain/householdState'
import type { PotLine } from '../domain/sectionsModel'
import { formatMonth } from '../formatting/month'
import { pounds } from './spendingFormat'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/** Spending's tasks (K2): Close <Month> and Check pots. The first Home has is the page's one exception line. */
const EXCEPTIONS = new Set<HouseholdTask['kind']>(['close', 'check-pots'])

/** The one exception line, in the task's own sentence: "Close November · Groceries £97.32 over to cover". */
export function exceptionTask(state: Pick<HouseholdState, 'tasks'>): HouseholdTask | undefined {
  return state.tasks.find(task => EXCEPTIONS.has(task.kind))
}

/** A pot's line in words (§1.4); `ended` for a month that's over ("nothing spent", not "yet"): what's left, spare, built up, or moved in, read from `householdState`'s pots (K1). */
export function potLineText(line: PotLine, month: string, ended = false): string {
  const { answer } = line
  if (line.kind === 'tracked') {
    const left = answer.left ?? 0
    if (left < 0) return `${pounds(-left)} over`
    return line.tone === 'not-started' ? `${pounds(left)} left · nothing spent${ended ? '' : ' yet'}` : `${pounds(left)} left`
  }
  if (line.kind === 'carry') {
    const due = answer.billsDue ?? 0
    if (answer.spare === undefined) return due ? `${pounds(due)} due before payday · not checked yet` : 'Not checked yet'
    if (answer.spare < 0) return `${pounds(-answer.spare)} short of ${pounds(due)} due before payday`
    return due ? `${pounds(answer.spare)} spare after ${pounds(due)} due before payday` : `${pounds(answer.spare)} spare`
  }
  if (line.kind === 'saveup') {
    const parts = [answer.balance !== undefined ? pounds(answer.balance) : '', answer.inThisMonth ? `+${pounds(answer.inThisMonth)} in ${monthName(month)}` : '']
    return parts.filter(Boolean).join(' · ') || `Nothing in ${monthName(month)}`
  }
  return [`${pounds(answer.inThisMonth ?? 0)} in`, answer.onCard ? `${pounds(answer.onCard)} on the Amex` : ''].filter(Boolean).join(' · ')
}

/** Funded only pots by owner (K8): yours first, then joint, then the other person's. A shared desk keeps the adults' order. */
export function potGroups(lines: readonly PotLine[], person: string, adults: ReadonlyArray<{ id: string; name: string }>): Array<{ key: string; title: string; lines: PotLine[] }> {
  const owners = [...adults.some(adult => adult.id === person) ? [person] : [], 'joint', ...adults.map(adult => adult.id).filter(id => id !== person)]
  return owners.map(owner => ({
    key: owner,
    title: owner === person ? 'Your pots' : owner === 'joint' ? 'Joint pots' : `${adults.find(adult => adult.id === owner)?.name ?? 'Someone'}’s pots`,
    lines: lines.filter(line => line.owner === owner),
  })).filter(group => group.lines.length)
}

/** Home's pot figure (K1): "£109.60 left", "£12.83 over", or on the overlap the new month's plan, "£420.00". A pot page leads with it too. */
export const figureText = (pot: Pick<SpendingPot, 'figure'>) => pot.figure.kind === 'over' ? `${pounds(pot.figure.pence)} over` : pot.figure.kind === 'overlap' ? pounds(pot.figure.pence) : `${pounds(pot.figure.pence)} left`
