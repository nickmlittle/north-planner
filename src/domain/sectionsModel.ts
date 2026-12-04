import type { BudgetDocument } from './budgetDocument'
import { budgetTransfers } from './budgetTransfers'
import { billSum, potBills, potCard, type BillSum } from './billSum'
import { bufferBalance } from './buffer'
import { monthSpending } from './cardSpending'
import { SETTLE_PAY_KEY, statementKeys, statementSummary } from './cardStatements'
import { addDays, cardTracker, daysBetween, localDate, monthOf, shiftMonth } from './cardTracker'
import { monthPaydayPlans } from './monthStages'
import { floatOutstanding, floatTopUp } from './payFloat'
import { resolveBudget, updateIncomeAtMonth } from './monthlyBudget'
import { paydayArrivals } from './paydayCard'
import { HOUSEHOLD } from './personTransfers'
import { planChanges } from './planChanges'
import { potBalance } from './potBalances'
import { moneyIn, potSum, weeklyPace } from './potSum'
import { potKind } from './potKinds'
import { usesSetAside } from './setAside'
import { nextPayLands } from './recurringBills'
import { paydaySteps, stepStatus, waitingOn, type StepTick } from './transferTicks'
import type { HomeTarget, HouseholdTask } from './householdState'
import { dayDate } from '../formatting/date'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'

/**
 * The sections' model (docs/sections-build-plan.md §2): pots, the Amex's bills in play, payday's one live month, the plan's
 * answer and the targets that name a step. Pure, it stores nothing, and `householdState` carries it so every section reads
 * the same answer Home gives (K1).
 */

/** A dated task joins the status this many days before it's due (Home's rule, S2). */
const DUE_DAYS = 7
/** A person's payday steps still open this many days after their pay landed are asked about once (C10). */
export const OLDER_UNTICKED_DAYS = 7

const sum = <T>(rows: readonly T[], pick: (row: T) => number) => rows.reduce((total, row) => total + pick(row), 0)

// ——— §2.1 Pots ———

export type PotLineKind = 'tracked' | 'carry' | 'saveup' | 'funded'
export type PotTone = 'on-track' | 'ahead' | 'over' | 'not-started'
/** What Monzo should show for the pot, as named parts that add up to it (K1, §2.1). */
export type MonzoFigure = { expected: number; parts: { thisMonth: number; lastMonthLeft?: number; carriedOver?: number; toMove?: number; notExplained?: number } }
export type PotLine = {
  potId: string
  kind: PotLineKind
  /** Tracked: `left` (negative is over). Carry: `spare` (and the bills due before payday). Save-up: `balance`. Funded: `inThisMonth`. */
  answer: { left?: number; spare?: number; billsDue?: number; balance?: number; inThisMonth?: number; onCard?: number }
  tone: PotTone
  /** K6, C9: "about £X a week", only for a Tracked pot with spending this month or last. */
  weekly?: number
  monzo?: MonzoFigure
  lastCheck?: { at: string; matched: boolean }
  /** Checked since the last payday's money landed (K10). */
  checkedSincePayday: boolean
  owner: 'joint' | string
}

const LINE_KIND = { tracked: 'tracked', 'carries-over': 'carry', saving: 'saveup', 'funded-only': 'funded' } as const

/** The last day any pay landed, on or before today: "since payday" starts there. */
export function lastPayLanded(document: Pick<BudgetDocument, 'budget'>, today: string): string | undefined {
  // nextPayLands from a month back finds the pay dates after that day; the latest on or before today is the last payday.
  let day = addDays(today, -40), last: string | undefined
  for (let next = nextPayLands(document, day); next && next <= today; next = nextPayLands(document, day)) { last = next; day = next }
  return last
}

/** "Checked since payday" (K10): on or after the day the last pay landed, or this month when no pay date is set. */
export function checkedSince(at: string, payday: string | undefined, today: string): boolean {
  const day = localDate(new Date(at))
  return payday ? day >= payday : monthOf(day) === monthOf(today)
}

/** Every pot but the Amex pot, in the plan's order, as one line each (§2.1). */
export function potLines(document: BudgetDocument, month: string, today: string): PotLine[] {
  const tracker = cardTracker(document)
  const amex = new Set(tracker.cards.flatMap(card => card.setAside ? [card.setAside.potId] : []))
  const figures = monthSpending(document, month, today)
  const previous = monthSpending(document, shiftMonth(month, -1), today)
  const payday = lastPayLanded(document, today)
  return document.budget.pots.filter(pot => !amex.has(pot.id)).flatMap((pot): PotLine[] => {
    const kind = potKind(document, pot.id)
    if (!kind) return []
    const lineKind = LINE_KIND[kind]
    const owners = document.budget.accounts.find(account => account.id === pot.accountId)?.ownerPersonIds ?? []
    const checked = tracker.pots[pot.id]?.checkedBalance
    const base = {
      potId: pot.id, kind: lineKind, owner: owners.length === 1 ? owners[0]! : 'joint',
      ...checked ? { lastCheck: { at: checked.at, matched: !checked.reason } } : {},
      checkedSincePayday: !!checked && checkedSince(checked.at, payday, today),
    }
    const row = figures.rows.find(item => item.key === `pot:${pot.id}`)
    if (lineKind === 'tracked') {
      const total = potSum(document, pot.id, month, today)
      const left = row?.leftPence ?? 0
      const spentNow = (row?.spentPence ?? 0) !== 0
      const spentLast = (previous.rows.find(item => item.key === `pot:${pot.id}`)?.spentPence ?? 0) !== 0
      const weekly = spentNow || spentLast ? weeklyPace(left, month, today) : undefined
      const tone: PotTone = row?.status === 'over' || left < 0 ? 'over' : row?.status === 'ahead' ? 'ahead' : spentNow ? 'on-track' : 'not-started'
      const parts = { thisMonth: left, ...total.lastMonthLeftPence ? { lastMonthLeft: total.lastMonthLeftPence } : {}, ...total.carriedOverPence ? { carriedOver: total.carriedOverPence } : {}, ...total.waitingPence ? { toMove: total.waitingPence } : {}, ...total.notExplainedPence ? { notExplained: total.notExplainedPence } : {} }
      const expected = total.inPotPence ?? sum(Object.values(parts), value => value)
      return [{ ...base, answer: { left }, tone, ...weekly !== undefined ? { weekly } : {}, monzo: { expected, parts } }]
    }
    const balance = potBalance(document, pot.id, today)
    const monzo = balance.balancePence === undefined ? {} : { monzo: { expected: balance.balancePence, parts: { thisMonth: balance.balancePence - balance.waitingPence, ...balance.waitingPence ? { toMove: balance.waitingPence } : {} } } }
    if (lineKind === 'carry') return [{ ...base, answer: { ...balance.freePence !== undefined ? { spare: balance.freePence } : {}, billsDue: balance.billsDuePence }, tone: 'on-track' as const, ...monzo }]
    if (lineKind === 'saveup') {
      const into = moneyIn(document, pot.id, month, today)
      return [{ ...base, answer: { ...balance.balancePence !== undefined ? { balance: balance.balancePence } : {}, inThisMonth: into.movedInPence ?? into.plannedPence }, tone: 'on-track' as const, ...monzo }]
    }
    const into = moneyIn(document, pot.id, month, today)
    return [{ ...base, answer: { inThisMonth: into.movedInPence ?? into.plannedPence, onCard: into.onCardPence }, tone: 'on-track' as const, ...monzo }]
  })
}

// ——— §2.2 The Amex ———

/** One bill in play (C5): "November · £1,250.00 in the pot", "December · £349.90 in the pot · £62.40 to move". */
/** `beforePot`: a bill from before the Amex pot, paid once from the pay-from account, so it has no pot share. */
export type AmexBillRow = { key: string; month: string; open: boolean; billPence: number; inPot: number; toMove: number; due?: string; paid?: string; beforePot?: boolean }

/**
 * Covered, with the Amex pot as the float (F1): the bill less what's in the pot for it and what's still to move is its
 * Waiting, Expecting back and To sort. The pot floats that from the next bill's money; what it can't, the checked buffer
 * can; what neither can is short.
 */
export type PayCover = { covered: boolean; toMovePence: number; floatPence: number; bufferPence: number; shortPence: number }

export type AmexState = {
  cardName: string
  /** "nothing to do", or the most urgent Amex task's title. */
  status: string
  bills: AmexBillRow[]
  /** To move becomes a task only for a closed bill (C4): due by its due date, in the status 7 days before. */
  move?: { statementKey: string; pence: number; due: string; inStatus: boolean }
}

const AMEX_TASKS = new Set<HouseholdTask['kind']>(['review', 'bring-in', 'questions', 'discuss', 'final-export', 'pay-bill', 'amex-gap'])

const billMonth = (bill: Pick<BillSum, 'closeDate'>) => bill.closeDate.slice(0, 7)

/** Whether the Amex pot can pay a bill (§2.2, F1). */
export function payCover(document: BudgetDocument, statementKey: string, today: string): PayCover | null {
  const bill = billSum(document, statementKey, today)
  if (!bill) return null
  const card = potCard(document)
  if (!card) return null
  // The pot's other money: what's in it for the other bills, less what paid bills still owe it (their float).
  const others = sum(potBills(document, card.id, today).filter(row => row.statementKey !== statementKey), row => row.inPotPence) - floatOutstanding(document, card.id)
  return coverWith({ ...bill, inPotPence: bill.inPotPence + floatTopUp(cardTracker(document), statementKey) }, others, bufferBalance(document, today)?.balancePence)
}

/**
 * The float's arithmetic (F1): what the bill needs beyond what's in the pot for it and still to move is floated from the
 * pot's other money first, then the checked buffer; the rest is short. The three always add up to that gap.
 */
export function coverWith(bill: Pick<BillSum, 'billPence' | 'inPotPence' | 'toMovePence'>, othersInPotPence: number, bufferPence: number | undefined): PayCover {
  const gap = Math.max(0, bill.billPence - bill.inPotPence - bill.toMovePence)
  const floatPence = Math.min(gap, Math.max(0, othersInPotPence))
  const fromBuffer = Math.min(gap - floatPence, Math.max(0, bufferPence ?? 0))
  const shortPence = gap - floatPence - fromBuffer
  return { covered: bill.toMovePence === 0 && shortPence === 0, toMovePence: bill.toMovePence, floatPence, bufferPence: fromBuffer, shortPence }
}

export function amexState(document: BudgetDocument, today: string, tasks: readonly HouseholdTask[]): AmexState | undefined {
  const card = potCard(document)
  if (!card) return undefined
  const tracker = cardTracker(document)
  const bills: AmexBillRow[] = potBills(document, card.id, today).map(bill => {
    const due = !bill.open ? statementSummary(document, bill.statementKey, today)?.dueDate : undefined
    return { key: bill.statementKey, month: billMonth(bill), open: bill.open, billPence: bill.billPence, inPot: bill.inPotPence, toMove: bill.toMovePence, ...due ? { due } : {} }
  })
  // A closed bill from before the Amex pot, still to pay, is in play too (it settles once).
  const older = statementKeys(tracker).filter(key => key.startsWith(`${card.id}:`) && !usesSetAside(card, key)).sort().flatMap(key => {
    const summary = statementSummary(document, key, today)
    return summary && !summary.open && !summary.settled && summary.transactions > 0 ? [{ key, month: billMonth(summary), open: false, billPence: summary.totalPence, inPot: 0, toMove: 0, due: summary.dueDate, beforePot: true }] : []
  })
  bills.unshift(...older)
  // A bill paid in the last 7 days stays as its record line.
  for (const [key, record] of Object.entries(tracker.statements)) {
    const at = record.ticks?.[SETTLE_PAY_KEY]?.at
    if (record.cardId !== card.id || !at) continue
    const day = localDate(new Date(at))
    if (day > today || daysBetween(day, today) > DUE_DAYS) continue
    const paid = billSum(document, key, today)
    if (paid) bills.unshift({ key, month: billMonth(paid), open: false, billPence: paid.billPence, inPot: paid.inPotPence, toMove: 0, paid: day })
  }
  const closed = bills.find(row => !row.open && !row.paid && row.toMove > 0 && row.due)
  const move = closed ? { statementKey: closed.key, pence: closed.toMove, due: closed.due!, inStatus: daysBetween(today, closed.due!) <= DUE_DAYS } : undefined
  const task = tasks.find(row => AMEX_TASKS.has(row.kind))
  return { cardName: card.name, status: task ? task.title : 'nothing to do', bills, ...move ? { move } : {} }
}

/** The Amex's status line (C5): "Nothing to do", or the most urgent Amex task's title. The same on Home and Spending › Amex (K1). */
export const amexStatusLine = (state: Pick<AmexState, 'status'>) => state.status.charAt(0).toUpperCase() + state.status.slice(1)

/**
 * A bill in play as one row (C5), word for word on Home and Spending › Amex: "November · £1,250.00 in the pot",
 * "December · £349.90 in the pot · £62.40 to move", or a bill paid this week, "November · paid Fri 18 Dec".
 */
export function billRowText(row: AmexBillRow): string {
  const month = formatMonth(row.month).split(' ')[0]!
  if (row.paid) return `${month} · paid ${dayDate(row.paid)}`
  if (row.beforePot) return `${month} · ${formatGBP(row.billPence / 100)} to pay · due ${dayDate(row.due!)}`
  return [month, `${formatGBP(row.inPot / 100)} in the pot`, ...row.toMove > 0 ? [`${formatGBP(row.toMove / 100)} to move`] : []].join(' · ')
}

// ——— §2.3 Payday ———

export type PaydayStepLine = {
  id: string
  kind: 'send' | 'move'
  /** The account the money leaves (a send) or the account it moves within (a move). */
  from: string
  /** The account (send) or pot (move) it goes to. */
  to: string
  amount: number
  /** The amount it was ticked at, when the plan has changed since. */
  changedFrom?: number
  /** A netted send, explained once: the person's own amount and the other's. */
  netting?: { ownPence: number; otherPence: number; personId: string }
  /** Who ticked it and when: the tick's own `by`, or the person whose step it is. A joint move's tick names whoever made it. */
  ticked?: { by?: string; at: string; confirmedLater?: boolean }
  /** Steps it waits for (another person's sends) that aren't ticked yet (P6). Said, never enforced. */
  waitingOn?: string[]
}
export type PaydayPerson = { person: string; payLanded?: string; steps: PaydayStepLine[]; done: number }
export type PaydayState = {
  month: string
  people: PaydayPerson[]
  joint: { ready: boolean; steps: PaydayStepLine[]; done: number }
  /** Steps whose amount differs from the month before's. */
  changed: Array<{ stepId: string; from: number; to: number }>
  /** C10: an older month's steps still open 7 days after the pay landed, or once the next month's pay has landed. */
  olderUnticked?: OlderUnticked
}

function paydayLines(document: BudgetDocument, month: string) {
  const { plans } = monthPaydayPlans(document, month)
  const ticks = document.ticks?.[month]
  const steps = paydaySteps(plans)
  const netOf = new Map<string, { row: (typeof plans.people)[number]['rows'][number]; personId: string }>(plans.people.flatMap(plan => plan.rows.filter(row => row.net).map(row => [`${plan.personId}:fund:${row.accountId}`, { row, personId: plan.personId }] as const)))
  const line = (step: (typeof steps)[number]): PaydayStepLine & { personId: string; waitsFor: readonly string[] } => {
    const status = stepStatus(ticks, step.key, step.amountPence)
    const tick: StepTick | undefined = ticks?.[step.key]
    const net = netOf.get(step.key)
    return {
      id: step.key, personId: step.personId, waitsFor: step.waitsFor, kind: step.kind === 'fund' ? 'send' : 'move', amount: step.amountPence,
      from: step.kind === 'fund' ? step.from ?? '' : step.accountId, to: step.kind === 'fund' ? step.accountId : step.potId!,
      ...status.state === 'changed' && status.tickedPence !== undefined ? { changedFrom: status.tickedPence } : {},
      ...net?.row.net ? { netting: { ownPence: net.row.fundingPence, otherPence: net.row.net.otherPence, personId: net.row.net.personId } } : {},
      ...tick ? { ticked: { ...tick.by ? { by: tick.by } : step.personId !== HOUSEHOLD ? { by: step.personId } : {}, at: tick.at, ...tick.confirmedLater ? { confirmedLater: true } : {} } } : {},
      ...waitingOn(step, ticks).length ? { waitingOn: waitingOn(step, ticks) } : {},
    }
  }
  return { plans, ticks, lines: steps.map(line) }
}

const open = (step: PaydayStepLine) => !step.ticked || step.changedFrom !== undefined

/** One month's payday as people and the joint moves; counts are the same on every device. The Payday flow reads it for its month. */
export function paydayMonth(document: BudgetDocument, month: string, today: string): Omit<PaydayState, 'olderUnticked'> {
  const { lines } = paydayLines(document, month)
  const { transfers } = monthPaydayPlans(document, month)
  const arrivals = paydayArrivals(document, transfers, month, today)
  const strip = (step: (typeof lines)[number]): PaydayStepLine => { const { personId, waitsFor, ...rest } = step; void personId; void waitsFor; return rest }
  const people = document.household.adults.flatMap(adult => {
    const steps = lines.filter(step => step.personId === adult.id)
    if (!steps.length) return []
    const landed = arrivals.find(row => row.personId === adult.id && row.landed)?.date
    return [{ person: adult.id, ...landed ? { payLanded: landed } : {}, steps: steps.map(strip), done: steps.filter(step => !open(step)).length }]
  })
  const jointSteps = lines.filter(step => step.personId === HOUSEHOLD)
  // The joint moves are ready once both people have sent to Monzo Joint (§7: what they wait on is ticked).
  const ticked = new Set(lines.filter(step => !open(step)).map(step => step.id))
  const ready = jointSteps.length > 0 && jointSteps.every(step => step.waitsFor.every(key => ticked.has(key)))
  const before = paydayLines(document, shiftMonth(month, -1)).lines
  const changed = lines.flatMap(step => { const was = before.find(row => row.id === step.id); return was && was.amount !== step.amount ? [{ stepId: step.id, from: was.amount, to: step.amount }] : [] })
  return { month, people, joint: { ready, steps: jointSteps.map(strip), done: jointSteps.filter(step => !open(step)).length }, changed }
}

const funded = (state: Omit<PaydayState, 'olderUnticked'>) => {
  const all = [...state.people.flatMap(row => row.steps), ...state.joint.steps]
  return all.length > 0 && all.every(step => !open(step))
}

/** A person's open steps are behind us 7 days after their pay landed, or once their next month's pay has landed (C10). */
export function stepsBehind(payLanded: string | undefined, nextPayLanded: string | undefined, today: string): boolean {
  if (!payLanded) return false
  return daysBetween(payLanded, today) >= OLDER_UNTICKED_DAYS || !!nextPayLanded && nextPayLanded <= today
}

/** A month's open steps that are behind us (C10): one person's, or the joint moves (`person` is `household`). */
export type OlderUnticked = { month: string; person: string; steps: PaydayStepLine[] }

/**
 * Payday's one live month and what's behind it (C10, §2.3). The live month is the earliest that isn't funded and isn't
 * behind us. A person's open steps are behind 7 days after their pay landed, or once their next month's pay has landed;
 * the joint moves, 7 days after the last pay landed, or once anyone's next month's pay has landed. What's behind in the
 * month before the live one is asked about once ("Did these go?"), and never becomes a send.
 */
export function paydayMonths(document: BudgetDocument, today: string): { live: Omit<PaydayState, 'olderUnticked'>; older: OlderUnticked[] } {
  const calendar = monthOf(today)
  const memo = new Map<string, Omit<PaydayState, 'olderUnticked'>>()
  const of = (month: string) => memo.get(month) ?? memo.set(month, paydayMonth(document, month, today)).get(month)!
  const months = [shiftMonth(calendar, -1), calendar, shiftMonth(calendar, 1)].map(of)
  const behind = (state: Omit<PaydayState, 'olderUnticked'>, row: PaydayPerson) => {
    const next = of(shiftMonth(state.month, 1)).people.find(item => item.person === row.person)
    return stepsBehind(row.payLanded, next?.payLanded && next.payLanded <= today ? next.payLanded : undefined, today)
  }
  const jointBehind = (state: Omit<PaydayState, 'olderUnticked'>) => {
    const landed = state.people.map(row => row.payLanded)
    const last = landed.length && landed.every(Boolean) ? (landed as string[]).sort().at(-1) : undefined
    const next = of(shiftMonth(state.month, 1)).people.map(row => row.payLanded).filter((date): date is string => !!date && date <= today).sort()[0]
    return stepsBehind(last, next, today) || !last && !!next
  }
  // Every part of a month with open steps, and whether it's behind us.
  const parts = (state: Omit<PaydayState, 'olderUnticked'>) => [
    ...state.people.filter(row => row.steps.some(open)).map(row => ({ person: row.person, steps: row.steps.filter(open), behind: behind(state, row) })),
    ...state.joint.steps.some(open) ? [{ person: HOUSEHOLD, steps: state.joint.steps.filter(open), behind: jointBehind(state) }] : [],
  ]
  const live = months.find(state => !funded(state) && state.people.some(row => row.steps.length) && !parts(state).every(part => part.behind))
    ?? months.find(state => !funded(state) && state.month >= calendar) ?? months[2]!
  // Asked once: only the month just before the live one. A month further back is never asked about again.
  const older = months.filter(state => state.month === shiftMonth(live.month, -1) && !funded(state))
    .flatMap(state => parts(state).filter(part => part.behind).map(({ person, steps }) => ({ month: state.month, person, steps })))
  return { live, older }
}

/** Payday's live month for a person (C10, §2.3), with their older open steps (or the first, on a shared device). */
export function paydayState(document: BudgetDocument, today: string, person = 'both'): PaydayState {
  const { live, older } = paydayMonths(document, today)
  const olderUnticked = older.find(row => row.person === person) ?? (person === 'both' ? older[0] : undefined)
  return { ...live, ...olderUnticked ? { olderUnticked } : {} }
}

// ——— §2.4 Plan ———

export type PlanPerson = { person: string; pay: number; planned: number; /** Negative is over. */ spare: number }
export type PlanState = {
  month: string
  fits: boolean
  spare: number
  over: number
  perPerson: PlanPerson[]
  /** Item and income changes since the month before. */
  changesSince: number
  /** When the month's first pay lands. */
  nextPayLands?: string
  /** Payday week: "anything new or one-off for <Month>?" (7 days before the first pay lands). */
  anythingNewDue: boolean
}

/** Each person's pay against their side of a month's plan: the answer's figures, with no dates. */
export type PlanFit = Pick<PlanState, 'month' | 'fits' | 'spare' | 'over' | 'perPerson'>

export function planFit(document: Pick<BudgetDocument, 'budget' | 'household'>, month: string): PlanFit {
  const items = resolveBudget(document.budget, month).items
  const transfers = budgetTransfers(document.budget, document.household.adults.map(adult => adult.id), month, items)
  const perPerson = transfers.people.map(row => ({ person: row.personId, pay: row.availablePence, planned: row.plannedPence, spare: row.availablePence - row.plannedPence }))
  const spare = sum(perPerson, row => row.spare)
  return { month, fits: spare >= 0, spare: Math.max(spare, 0), over: Math.max(-spare, 0), perPerson }
}

/** The plan's answer for a month (§2.4): whether it fits the household's pay, and each person's spare or over. */
export function planState(document: BudgetDocument, month: string, today: string): PlanState {
  const fit = planFit(document, month)
  const changes = planChanges(document, shiftMonth(month, -1), month)
  const { transfers: forPay } = monthPaydayPlans(document, month)
  const lands = paydayArrivals(document, forPay, month, today).map(row => row.date).sort()[0]
  return {
    ...fit, changesSince: changes.items.length + changes.income.length,
    ...lands ? { nextPayLands: lands } : {}, anythingNewDue: !!lands && today < lands && daysBetween(today, lands) <= DUE_DAYS,
  }
}

/**
 * The answer in words (§1.6 row 2), as Home's Plan row says it: "January fits · £16.00 to spare" with "Ben £9.11 · Ada
 * £6.89 to spare", or "January is £118.00 more than your pay" with "Ben £67.21 over · Ada £50.79 over". `first` is this
 * device's person, named first (K8).
 */
export function planAnswer(plan: PlanFit, name: (personId: string) => string, first?: string): { headline: string; people: string } {
  const month = formatMonth(plan.month).split(' ')[0]!
  const pounds = (pence: number) => formatGBP(pence / 100)
  const headline = plan.fits ? `${month} fits · ${pounds(plan.spare)} to spare` : `${month} is ${pounds(plan.over)} more than your pay`
  if (plan.perPerson.length < 2) return { headline, people: '' }
  const rows = [...plan.perPerson].sort((a, b) => Number(b.person === first) - Number(a.person === first))
  const allSpare = rows.every(row => row.spare >= 0)
  const people = rows.map((row, index) => row.spare < 0 ? `${name(row.person)} ${pounds(-row.spare)} over`
    : `${name(row.person)} ${pounds(row.spare)}${!allSpare || index === rows.length - 1 ? ' to spare' : ''}`).join(' · ')
  return { headline, people }
}

/** How a change to one income source lands on a month (§1.6 row 5): each person's fit before and after, and the joint items' re-split. */
export type IncomeImpact = {
  before: PlanFit
  after: PlanFit
  /** Items split by income: their total, and each person's share (a fraction) and pence before and after. */
  joint: { totalPence: number; people: Array<{ person: string; beforeShare: number; afterShare: number; beforePence: number; afterPence: number }> }
}

export function incomeImpact(document: Pick<BudgetDocument, 'budget' | 'household'>, month: string, sourceId: string, amountPence: number): IncomeImpact {
  const after = { ...document, budget: updateIncomeAtMonth(document.budget, month, sourceId, amountPence) }
  const ids = document.household.adults.map(adult => adult.id)
  const items = resolveBudget(document.budget, month).items
  const joint = items.filter(item => item.funding === 'proportional')
  const split = (budget: BudgetDocument['budget']) => {
    const transfers = budgetTransfers(budget, ids, month, resolveBudget(budget, month).items)
    const employment = sum(transfers.people, row => row.employmentPence)
    const rows = transfers.accounts.flatMap(account => account.items).filter(item => joint.some(row => row.id === item.id))
    return new Map(transfers.people.map(row => [row.personId, {
      share: employment ? row.employmentPence / employment : 0,
      pence: sum(rows, item => item.byPerson.find(person => person.personId === row.personId)?.amountPence ?? 0),
    }]))
  }
  const was = split(document.budget), now = split(after.budget)
  return {
    before: planFit(document, month), after: planFit(after, month),
    joint: { totalPence: sum(joint, item => item.amountPence), people: ids.map(person => ({ person, beforeShare: was.get(person)?.share ?? 0, afterShare: now.get(person)?.share ?? 0, beforePence: was.get(person)?.pence ?? 0, afterPence: now.get(person)?.pence ?? 0 })) },
  }
}

/** C12: "Make <Month> fit" is the only plan task: 7 days before the first pay lands, only when the month is over. */
export function makeFitTask(plan: PlanState, today: string): { month: string; over: number; availableFrom: string; due: string; inStatus: boolean } | undefined {
  if (plan.fits || !plan.nextPayLands || today > plan.nextPayLands) return undefined
  const availableFrom = addDays(plan.nextPayLands, -DUE_DAYS)
  return { month: plan.month, over: plan.over, availableFrom, due: plan.nextPayLands, inStatus: today >= availableFrom }
}

// ——— §2.6 Targets that name a step (K12) ———

export type SectionTarget =
  | { view: 'review'; step: 'placed' | 'sort' | 'questions' | 'move'; bringIn?: boolean }
  | { view: 'bill'; key: string; step?: 'pay' }
  | { view: 'move' }
  | { view: 'questions'; person: string }
  /** `summary`: an earlier month's "How <Month> went", open. `section: 'amex'`: Spending › Amex. */
  | { view: 'spending'; pot?: string; month?: string; section?: 'amex'; summary?: boolean }
  | { view: 'trends'; pot?: string }
  | { flow: 'check'; person?: string; pot?: string }
  | { flow: 'close'; month: string }
  | { flow: 'payday'; month: string; person?: string }
  /** `whatsChanged`, `editItemId`, `reviewPersonId`: what Plan opens with, until PRs 16–17 replace them. */
  | { view: 'plan'; month: string; tryIt?: { want?: number }; whatsChanged?: boolean; editItemId?: string; reviewPersonId?: string; income?: boolean }
  | { view: 'settings'; section: string }
  /** Home's own sheets: a renewal's, and talking Amex rows through. */
  | { view: 'renewal'; itemId: string; date: string }
  | { view: 'talk-through'; key: string }

/** Where a Home task lands (K12): always on the step it names, never just a section. */
export function sectionTarget(task: Pick<HouseholdTask, 'kind' | 'key' | 'title' | 'meta' | 'owner' | 'target'>, month: string): SectionTarget {
  const target = task.target
  const statementKey = target.view === 'spending' ? target.statementKey : undefined
  switch (task.kind) {
    case 'review': return { view: 'review', step: /^Move /.test(task.title) ? 'move' : /to sort/.test(task.meta) ? 'sort' : 'placed' }
    case 'bring-in': return { view: 'review', step: 'placed', bringIn: true }
    case 'questions': return { view: 'questions', person: task.owner.kind === 'person' ? task.owner.personId : '' }
    case 'discuss': return { view: 'talk-through', key: task.key.replace(/^discuss:/, '') }
    case 'final-export': return { view: 'bill', key: statementKey ?? '' }
    case 'pay-bill': return { view: 'bill', key: statementKey ?? '', step: 'pay' }
    case 'amex-gap': return { view: 'move' }
    case 'buffer-short': return { view: 'spending', pot: target.view === 'month' ? target.potId : undefined }
    case 'plan': case 'check-plan': return fromHomeTarget(target, month) as SectionTarget
    case 'set-pay-dates': return { view: 'plan', month, income: true }
    case 'send': { const [, sendMonth, person] = task.key.split(':'); return { flow: 'payday', month: sendMonth!, person: person! } }
    case 'joint-moves': return { flow: 'payday', month: task.key.split(':')[1]! }
    case 'did-these-go': { const [, wentMonth, person] = task.key.split(':'); return { flow: 'payday', month: wentMonth!, ...person !== HOUSEHOLD ? { person: person! } : {} } }
    case 'check-pots': return { flow: 'check', ...task.owner.kind === 'person' ? { person: task.owner.personId } : {} }
    case 'close': return { flow: 'close', month: task.key.split(':')[1]! }
    case 'renewal': return target.view === 'renewal' ? target : { view: 'plan', month }
    case 'review-accounts': return { view: 'settings', section: 'accounts' }
  }
}

/** Payday's live steps, counted the same on every device (§2.3). */
export function paydayCounts(state: Pick<PaydayState, 'people' | 'joint'>) {
  const total = sum(state.people, row => row.steps.length) + state.joint.steps.length
  const done = sum(state.people, row => row.done) + state.joint.done
  return { total, done }
}

/**
 * A Home target from before §2.6 (the rows, Coming up, Spending's pots), as the step it names (K12). Home opens the
 * renewal and go-through sheets itself, so those come back as they are.
 */
export function fromHomeTarget(target: HomeTarget, month: string): SectionTarget | HomeTarget {
  switch (target.view) {
    case 'plan': return { view: 'plan', month: target.month ?? month, ...target.income ? { income: true } : {}, ...target.whatsChanged ? { whatsChanged: true } : {}, ...target.editItemId ? { editItemId: target.editItemId } : {}, ...target.reviewPersonId ? { reviewPersonId: target.reviewPersonId } : {} }
    case 'month':
      if (target.close) return { flow: 'close', month: target.month }
      if (target.checkBalances) return { flow: 'check' }
      return { view: 'spending', month: target.month, ...target.potId ? { pot: target.potId } : {}, ...target.summary ? { summary: true } : {} }
    case 'spending':
      if (target.section === 'statements') return target.statementKey ? { view: 'bill', key: target.statementKey } : { view: 'spending', section: 'amex' }
      return { view: 'review', step: 'placed', ...target.bringIn ? { bringIn: true } : {} }
    case 'settings': return { view: 'settings', section: target.section }
    case 'payday': return { flow: 'payday', month: target.month, ...target.person ? { person: target.person } : {} }
    default: return target
  }
}
