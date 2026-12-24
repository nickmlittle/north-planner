import { bankName, isClosed } from './bankMakes'
import type { BudgetDocument } from './budgetDocument'
import { daysBetween, daysInMonth, firstDayOf, monthOf } from './cardTracker'
import { homePots, list, missingSpending, type HomeFocus } from './homeFocus'
import { URGENT_DAYS, type HouseholdState, type HouseholdTask, type SpendingPot } from './householdState'
import { owes, type Owes } from './owes'
import { accountSide, potSide, taskSide, type Side } from './ownership'
import { reviewFlow } from './reviewFlow'
import { lowPot } from './potLeft'
import type { PotLine } from './sectionsModel'
import { dueDay } from '../formatting/date'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'
import { sideOverWords, unplannedWords } from '../formatting/trendWords'
import { sideTrend } from './spendingTrend'

/**
 * Home split into the household's and each person's own: pots, status with its reasons, and to-dos. It reads
 * `householdState`, `homeFocus` and `owes`, and works out no balances of its own.
 */

export type SectionStatus = 'attention' | 'stale' | 'unchecked' | 'on-track'
/** `attention`: short, over or ahead. */
export type SectionPot = { potId: string; name: string; attention: boolean; /** A person's id, `'joint'` or `'needs-owner'`. */ owner: string; /** The bank that closed it. */ closedAt?: string }
  & ({ kind: 'tracked'; pot: SpendingPot; pace?: string } | { kind: 'bills'; line: PotLine })
/** A bills pot whose balance has never been checked. */
export const neverChecked = (pot: SectionPot) => pot.kind === 'bills' && pot.line.answer.spare === undefined
export type HomeSection = {
  side: Side
  title: string
  /** Absent when there are no pots and nothing needs attention. */
  status?: SectionStatus
  /** Why it has that status: everything that applies, most pressing first. */
  reasons: string[]
  /** Said on the section itself: card spending is missing, or why it offers the plan when nothing is planned. */
  note?: string
  pots: SectionPot[]
  tasks: HouseholdTask[]
  /** Rows waiting on someone's pay: shown greyed, never counted. */
  waiting: HouseholdTask[]
  /** One of its pots is on an account with no owner. */
  unowned: boolean
  planLink?: string
  /** What this adult still has to send for the card. Never the household's, and no part of the status. */
  owes?: Owes
}

/** Whether a section has anything besides what its adult owes for the card. */
export const holdsMore = ({ pots, tasks, waiting, planLink }: Pick<HomeSection, 'pots' | 'tasks' | 'waiting' | 'planLink'>) => !!(pots.length || tasks.length || waiting.length || planLink)

/** What a tracked pot holds, against its budget's figure (`lowPot`). */
export const holdsLess = ({ figure, budgetLeft, shortPence }: SpendingPot) => figure.kind === 'left' ? lowPot({ leftPence: figure.pence, budgetLeft, shortPence }) : undefined

const pounds = (pence: number) => formatGBP(pence / 100).replace(/\.00$/, '')

/**
 * A tracked pot's pace in words: what's left over the days left, how far it is heading over plan (judged on the
 * month's estimate) or how far it is ahead of an even pace. Nothing
 * for a pot that's over, stale or not started on its month. One with nothing in it has nothing left to spend, whatever its pace.
 */
export function paceWords(pot: SpendingPot, month: string, today: string): string | undefined {
  if (pot.tone === 'over' || pot.tone === 'stale' || pot.figure.kind !== 'left') return undefined
  const low = holdsLess(pot)
  if (low === 'short') return undefined
  if (low === 'empty') return 'nothing left to spend'
  if (pot.tone === 'ahead') {
    if (pot.paceBasis === 'estimate') return `heading about ${pounds(Math.round((pot.aheadPence ?? 0) / 100) * 100)} over`
    // How fast it's being spent is the budget's to say, whatever the pot holds.
    const faster = Math.floor((Math.round(pot.plannedPence * (1 - pot.markerShare)) - (pot.budgetLeft ?? pot.figure.pence)) / 100)
    return faster > 0 ? `${pounds(faster * 100)} faster than an even pace` : undefined
  }
  if (monthOf(today) > month) return undefined
  const from = monthOf(today) === month ? today : firstDayOf(month)
  const days = daysInMonth(month) - Number(from.slice(8)) + 1
  const daily = Math.floor(pot.figure.pence / days / 100)
  return daily > 0 ? `about ${pounds(daily * 100)} a day` : undefined
}

/** Whose heading something comes under. */
export const sideName = (document: Pick<BudgetDocument, 'household'>, side: Side, person: string) =>
  side === 'household' ? 'Household' : person === 'both' ? document.household.adults.find(adult => adult.id === side)?.name ?? 'Someone' : 'Yours'

/** The one adult who has everything: a household of one with nothing joint or unowned has no household section. */
export function soloAdult(state: HouseholdState, document: BudgetDocument, person: string): string | undefined {
  const [adult, ...others] = document.household.adults
  if (!adult || others.length || (person !== 'both' && person !== adult.id)) return undefined
  const { tracked, bills } = homePots(state, document, person)
  const shared = document.budget.accounts.some(account => accountSide(document, account.id) === 'household')
    || [...tracked.map(row => row.pot.potId), ...bills.map(row => row.line.potId)].some(potId => potSide(document, potId) === 'household')
  return shared ? undefined : adult.id
}

/** The household's section, then yours (one per adult on a shared device). A section with nothing in it, and nothing to send or come back, is left out. */
export function homeSections(state: HouseholdState, document: BudgetDocument, focus: HomeFocus, today: string, person: string): HomeSection[] {
  const adults = document.household.adults
  const viewers = adults.filter(adult => person === 'both' || adult.id === person)
  const { tracked, bills } = homePots(state, document, person)
  const stale = !!state.spending?.fresh.stale
  // With nothing planned there's no spending state, but an upload can still be due.
  const uploadDue = state.spending ? stale : reviewFlow(document, today)?.bringIn.fresh === false
  const potName = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'A pot'
  const closed = (potId: string) => isClosed(document, potId) ? { attention: true, closedAt: bankName(document, potId) } : {}
  const sideOf = (owner: string): Side => owner === 'joint' || owner === 'needs-owner' ? 'household' : owner

  const solo = soloAdult(state, document, person)
  const sides: Side[] = solo ? [solo] : ['household', ...viewers.map(adult => adult.id)]
  const place = (side: Side) => sides.includes(side) ? side : sides[0]!

  const pots: { owner: string; row: SectionPot }[] = [
    ...tracked.map(({ owner, pot }) => {
      const pace = stale ? undefined : paceWords(pot, state.month, today)
      return { owner, row: { kind: 'tracked' as const, potId: pot.potId, name: pot.name, owner,
        attention: pot.tone === 'over' || pot.tone === 'ahead' || holdsLess(pot) === 'short', pot, ...pace ? { pace } : {}, ...closed(pot.potId) } }
    }),
    ...bills.map(({ owner, line }) => ({ owner, row: { kind: 'bills' as const, potId: line.potId, owner,
      name: potName(line.potId), attention: (line.answer.spare ?? 0) < 0, line, ...closed(line.potId) } })),
  ]
  /** Short pots, then anything else to look at, then the rest. */
  const rank = (row: SectionPot) => row.attention && (row.kind === 'bills' || holdsLess(row.pot) === 'short') ? 0
    : row.attention || neverChecked(row) ? 1 : 2

  return sides.flatMap((side): HomeSection[] => {
    const household = side === 'household' || !!solo
    const mine = pots.filter(pot => place(sideOf(pot.owner)) === side).sort((a, b) => rank(a.row) - rank(b.row))
    const rows = mine.map(pot => pot.row)
    const tasks = focus.rest.filter(task => place(taskSide(document, task, person)) === side)
    const waiting = (focus.waiting ?? []).filter(task => place(taskSide(document, task, person)) === side)
    const planLink = household ? focus.plan : undefined
    const owed = side === 'household' ? undefined : owes(document, side, today, uploadDue, state.stalePots)
    if (!holdsMore({ pots: rows, tasks, waiting, planLink }) && !owed?.sendPence && !owed?.backPence) return []

    // One closed at the bank holds nothing, so what it's short by isn't for anyone to find.
    const open = rows.filter(row => !row.closedAt), gone = rows.flatMap(row => row.closedAt ? [`${row.name} is closed at ${row.closedAt}.`] : [])
    const short = open.flatMap(row => row.kind === 'bills' && row.attention ? [`${row.name} is ${pounds(-row.line.answer.spare!)} short.`]
      : row.kind === 'tracked' && holdsLess(row.pot) === 'short' ? [`${row.name} is ${stale ? 'at least ' : ''}${pounds(row.pot.shortPence!)} short.`] : [])
    const over = rows.flatMap(row => row.kind === 'tracked' && row.pot.tone === 'over'
      ? [`${row.name} is ${stale ? 'at least ' : ''}${pounds(row.pot.figure.pence)} over plan.`] : [])
    const ahead = open.flatMap(row => row.kind === 'tracked' && row.pot.tone === 'ahead' && holdsLess(row.pot) !== 'short'
      ? [row.pace && holdsLess(row.pot) !== 'empty' ? `${row.name} is ${row.pace}.` : `${row.name} is running ahead.`] : [])
    const plan = household && !state.plan.fits
      ? [`${formatMonth(state.plan.month).split(' ')[0]} is ${formatGBP(state.plan.over / 100)} more than your pay.`] : []
    // Every task on this side counts, the one on the card too. "Make it fit" would only repeat the plan's reason.
    const due = state.tasks.flatMap(task => {
      // The pay question is the dark card's to ask: it isn't a reason for Yours to need attention.
      if (task.waitingFor || task.kind === 'confirm-pay' || task.kind === 'make-fit' && plan.length) return []
      if (!task.due || daysBetween(today, task.due) > URGENT_DAYS || place(taskSide(document, task, person)) !== side) return []
      return [task.due < today ? `Overdue: ${task.title}.` : `Due ${dueDay(task.due, today)}: ${task.title}.`]
    })
    // Spending's verdict on the side, so the two pages agree: money in pots with no plan counts, and so do pots that are
    // each under the line but over it together.
    const trend = rows.some(row => row.kind === 'tracked') ? sideTrend(document, side, state.month, today) : undefined
    const unplanned = trend?.heavy && trend.unplanned.pence > 0
      ? [unplannedWords(list(trend.unplanned.potIds.map(potName)), trend.unplanned.potIds.length, trend.unplanned.pence)]
      : trend?.heavy && !over.length && !ahead.length ? [sideOverWords(trend)] : []
    const missing = stale && rows.some(row => row.kind === 'tracked')
    const unchecked = rows.flatMap(row => neverChecked(row) ? [row.name] : [])

    const attention = [...gone, ...short, ...over, ...ahead, ...unplanned, ...due, ...plan]
    const reasons = [...attention,
      ...missing ? [missingSpending(state.spending!.fresh)] : [],
      ...unchecked.length ? [`${list(unchecked)} ${unchecked.length === 1 ? 'needs its' : 'need their'} balance checked.`] : []]
    const status: SectionStatus | undefined = attention.length ? 'attention' : missing ? 'stale' : unchecked.length ? 'unchecked' : rows.length ? 'on-track' : undefined
    if (status === 'on-track') {
      const kinds = new Set(rows.map(row => row.kind))
      reasons.push(!kinds.has('bills') ? 'Spending is on pace.' : !kinds.has('tracked') ? 'Bills before payday are covered.' : 'Bills before payday are covered and spending is on pace.')
    }

    // "Make it fit" has the plan's reason behind the status; a bare "Open plan" says its own here.
    const note = [planLink && state.plan.fits ? `${state.rows.plan.short}.` : '', missing ? 'Pots may be lower.' : ''].filter(Boolean).join(' ')

    return [{
      side,
      title: sideName(document, side, person),
      ...status ? { status } : {},
      reasons,
      ...note ? { note } : {},
      pots: rows,
      tasks,
      waiting,
      unowned: mine.some(pot => pot.owner === 'needs-owner'),
      ...planLink ? { planLink } : {},
      ...owed ? { owes: owed } : {},
    }]
  })
}
