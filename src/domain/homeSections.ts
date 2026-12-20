import type { BudgetDocument } from './budgetDocument'
import { daysBetween, daysInMonth, firstDayOf, monthOf } from './cardTracker'
import { homePots, missingSpending, type HomeFocus } from './homeFocus'
import type { HouseholdState, HouseholdTask, SpendingPot } from './householdState'
import { accountSide, potSide, taskSide, type Side } from './ownership'
import type { PotLine } from './sectionsModel'
import { dueDay } from '../formatting/date'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'

/**
 * Home split into the household's and each person's own: pots, status with its reasons, and to-dos. It reads
 * `householdState` and `homeFocus`, and works out no balances of its own.
 */

export type SectionStatus = 'attention' | 'stale' | 'unchecked' | 'on-track'
/** `attention`: short, over or ahead. */
export type SectionPot = { potId: string; name: string; attention: boolean }
  & ({ kind: 'tracked'; pot: SpendingPot; pace?: string } | { kind: 'bills'; line: PotLine })
export type HomeSection = {
  side: Side
  title: string
  /** Absent when there are no pots and nothing needs attention. */
  status?: SectionStatus
  /** Why it has that status: everything that applies, most pressing first. */
  reasons: string[]
  /** Said on the section itself: card spending is missing. */
  note?: string
  pots: SectionPot[]
  tasks: HouseholdTask[]
  /** One of its pots is on an account with no owner. */
  unowned: boolean
  planLink?: string
}

/** A task due this soon, or overdue, needs attention. */
const URGENT_DAYS = 3

const pounds = (pence: number) => formatGBP(pence / 100).replace(/\.00$/, '')
const list = (names: string[]) => names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/**
 * A tracked pot's pace in words: what's left over the days left, or how far it is ahead of an even pace. Nothing
 * for a pot that's over, stale or not started on its month.
 */
export function paceWords(pot: SpendingPot, month: string, today: string): string | undefined {
  if (pot.tone === 'over' || pot.tone === 'stale' || pot.figure.kind !== 'left') return undefined
  if (pot.tone === 'ahead') {
    const faster = Math.floor((Math.round(pot.plannedPence * (1 - pot.markerShare)) - pot.figure.pence) / 100)
    return faster > 0 ? `${pounds(faster * 100)} faster than an even pace` : undefined
  }
  if (monthOf(today) > month) return undefined
  const from = monthOf(today) === month ? today : firstDayOf(month)
  const days = daysInMonth(month) - Number(from.slice(8)) + 1
  return `about ${pounds(Math.floor(pot.figure.pence / days / 100) * 100)} a day`
}

/** The household's section, then yours (one per adult on a shared device). A section with nothing in it is left out. */
export function homeSections(state: HouseholdState, document: BudgetDocument, focus: HomeFocus, today: string, person: string): HomeSection[] {
  const adults = document.household.adults
  const viewers = adults.filter(adult => person === 'both' || adult.id === person)
  const { tracked, bills } = homePots(state, document, person)
  const stale = !!state.spending?.fresh.stale
  const potName = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'A pot'
  const sideOf = (owner: string): Side => owner === 'joint' || owner === 'needs-owner' ? 'household' : owner

  // One adult with nothing joint or unowned has no household: it's all theirs.
  const solo = adults.length === 1 && viewers.length === 1
    && !document.budget.accounts.some(account => accountSide(document, account.id) === 'household')
    && ![...tracked.map(row => row.pot.potId), ...bills.map(row => row.line.potId)].some(potId => potSide(document, potId) === 'household')
  const sides: Side[] = solo ? [viewers[0]!.id] : ['household', ...viewers.map(adult => adult.id)]
  const place = (side: Side) => sides.includes(side) ? side : sides[0]!

  const pots: { owner: string; row: SectionPot }[] = [
    ...tracked.map(({ owner, pot }) => {
      const pace = stale ? undefined : paceWords(pot, state.month, today)
      return { owner, row: { kind: 'tracked' as const, potId: pot.potId, name: pot.name,
        attention: pot.tone === 'over' || pot.tone === 'ahead', pot, ...pace ? { pace } : {} } }
    }),
    ...bills.map(({ owner, line }) => ({ owner, row: { kind: 'bills' as const, potId: line.potId,
      name: potName(line.potId), attention: (line.answer.spare ?? 0) < 0, line } })),
  ]
  /** Short bills pots, then anything else to look at, then the rest. */
  const rank = (row: SectionPot) => row.kind === 'bills' && row.attention ? 0
    : row.attention || (row.kind === 'bills' && row.line.answer.spare === undefined) ? 1 : 2

  return sides.flatMap((side): HomeSection[] => {
    const household = side === 'household' || solo
    const mine = pots.filter(pot => place(sideOf(pot.owner)) === side).sort((a, b) => rank(a.row) - rank(b.row))
    const rows = mine.map(pot => pot.row)
    const tasks = focus.rest.filter(task => place(taskSide(document, task, person)) === side)
    const planLink = household ? focus.plan : undefined
    if (!rows.length && !tasks.length && !planLink) return []

    const short = rows.flatMap(row => row.kind === 'bills' && row.attention ? [`${row.name} is ${pounds(-row.line.answer.spare!)} short.`] : [])
    const over = rows.flatMap(row => row.kind === 'tracked' && row.pot.tone === 'over'
      ? [`${row.name} is ${stale ? 'at least ' : ''}${pounds(row.pot.figure.pence)} over plan.`] : [])
    const ahead = rows.flatMap(row => row.kind === 'tracked' && row.pot.tone === 'ahead'
      ? [row.pace ? `${row.name} is ${row.pace}.` : `${row.name} is running ahead.`] : [])
    // Every task on this side counts, the one on the card too.
    const due = state.tasks.flatMap(task => {
      if (!task.due || daysBetween(today, task.due) > URGENT_DAYS || place(taskSide(document, task, person)) !== side) return []
      return [task.due < today ? `Overdue: ${task.title}.` : `Due ${dueDay(task.due, today)}: ${task.title}.`]
    })
    const plan = household && !state.plan.fits
      ? [`${formatMonth(state.plan.month).split(' ')[0]} is ${formatGBP(state.plan.over / 100)} more than your pay.`] : []
    const missing = stale && rows.some(row => row.kind === 'tracked')
    const unchecked = rows.flatMap(row => row.kind === 'bills' && row.line.answer.spare === undefined ? [row.name] : [])

    const attention = [...short, ...over, ...ahead, ...due, ...plan]
    const reasons = [...attention,
      ...missing ? [missingSpending(state.spending!.fresh)] : [],
      ...unchecked.length ? [`${list(unchecked)} ${unchecked.length === 1 ? 'needs its' : 'need their'} balance checked.`] : []]
    const status: SectionStatus | undefined = attention.length ? 'attention' : missing ? 'stale' : unchecked.length ? 'unchecked' : rows.length ? 'on-track' : undefined
    if (status === 'on-track') {
      const kinds = new Set(rows.map(row => row.kind))
      reasons.push(!kinds.has('bills') ? 'Spending is on pace.' : !kinds.has('tracked') ? 'Bills before payday are covered.' : 'Bills before payday are covered and spending is on pace.')
    }

    return [{
      side,
      title: side === 'household' ? 'Household' : person === 'both' ? adults.find(adult => adult.id === side)!.name : 'Yours',
      ...status ? { status } : {},
      reasons,
      ...missing ? { note: 'Pots may be lower.' } : {},
      pots: rows,
      tasks,
      unowned: mine.some(pot => pot.owner === 'needs-owner'),
      ...planLink ? { planLink } : {},
    }]
  })
}
