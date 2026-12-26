import type { BudgetDocument } from './budgetDocument'
import { onlyExtraPots } from './liveOn'
import { budgetTransfers } from './budgetTransfers'
import { bankMakesPlanStep, isClosed } from './bankMakes'
import { laterBills } from './billPayments'
import { billSum, potBills, potCard, type BillSum } from './billSum'
import { monthSpending } from './cardSpending'
import { SETTLE_PAY_KEY, statementSummary } from './cardStatements'
import { addDays, cardTracker, checkTime, daysBetween, localDate, monthOf, sameDestination, shiftMonth, type CheckShort } from './cardTracker'
import { detailsAt } from './datedItems'
import { monthPaydayPlans } from './monthStages'
import { floatTopUp } from './payFloat'
import { setAsideCheck, shouldHold } from './setAsideCheck'
import { resolveBudget, updateIncomeAtMonth } from './monthlyBudget'
import { paydayArrivals } from './paydayCard'
import { arrivalDate } from './payConfirmation'
import { readPaydayLists } from './paydayMoves'
import { HOUSEHOLD } from './personTransfers'
import { planChanges } from './planChanges'
import { checkedOf, potBalance } from './potBalances'
import { limitLeft } from './potLeft'
import { potSum, weeklyPace } from './potSum'
import { potGroup } from './potKinds'
import { nextPayLands } from './recurringBills'
import { sameValue } from './undo'
import { paydaySteps, stepStatus, waitingOn, type StepTick } from './transferTicks'
import type { HomeTarget, HouseholdTask } from './householdState'
import { dayDate } from '../formatting/date'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'

/**
 * The sections' model: pots, the Amex's bills in play, payday's one live month, the plan's
 * answer and the targets that name a step. Pure, it stores nothing, and `householdState` carries it so every section reads
 * the same answer Home gives.
 */

/** A dated task joins the status this many days before it's due (Home's rule, S2). */
const DUE_DAYS = 7
/** A payday whose moves have all been made once is behind us this many days after the pay landed. */
const OLDER_UNTICKED_DAYS = 7

const sum = <T>(rows: readonly T[], pick: (row: T) => number) => rows.reduce((total, row) => total + pick(row), 0)

// ——— Pots ———

export type PotLineKind = 'tracked' | 'carry'
export type PotTone = 'on-track' | 'ahead' | 'over' | 'not-started'
/** What Monzo should show for the pot, as named parts that add up to it. */
export type MonzoFigure = { expected: number; parts: { thisMonth?: number; lastMonthLeft?: number; carriedOver?: number; toMove?: number; /** Negative: already in the Amex pot, for purchases not sorted yet. */ movedAhead?: number; notExplained?: number } }
export type PotLine = {
  potId: string
  kind: PotLineKind
  /** Tracked: `left` (negative is over), with `budgetLeft` and `shortPence` as `PotLeft` has them. Carry: `spare` (and the bills due before payday). Save-up: `balance`. Funded: `inThisMonth`. */
  answer: { left?: number; budgetLeft?: number; shortPence?: number; spare?: number; billsDue?: number; balance?: number; inThisMonth?: number; onCard?: number }
  tone: PotTone
  /** K6, C9: "about £X a week", only for a Tracked pot with spending this month or last. */
  weekly?: number
  /** Tracked: what the last check found the bank short by, stored as spent outside the Amex (Check pots' default). */
  outsidePence?: number
  monzo?: MonzoFigure
  lastCheck?: { at: string; matched: boolean }
  /** Checked since the last payday's money landed. */
  checkedSincePayday: boolean
  owner: 'joint' | string
}

/** The last day any pay landed, on or before today: "since payday" starts there. */
export function lastPayLanded(document: Pick<BudgetDocument, 'budget' | 'payDates'>, today: string): string | undefined {
  // nextPayLands from a month back finds the pay dates after that day; the latest on or before today is the last payday.
  let day = addDays(today, -40), last: string | undefined
  for (let next = nextPayLands(document, day); next && next <= today; next = nextPayLands(document, day)) { last = next; day = next }
  return last
}

/** "Checked since payday": on or after the day the last pay landed, or this month when no pay date is set. */
export function checkedSince(at: string, payday: string | undefined, today: string): boolean {
  const day = localDate(new Date(at))
  return payday ? day >= payday : monthOf(day) === monthOf(today)
}

/**
 * The document without what was recorded after a pot's check, for what the pot was expected to hold then. A bill paid from
 * the pot stays when the checked balance already had it taken off. Sorts stay as they are now (the one before isn't kept):
 * in an open month they move money between Left and Waiting to move, not the total. Paid ticks stay, so ticking one again
 * changes nothing. Payday moves and Amex pot top-ups stay too: Expected doesn't read them.
 */
function atCheck(document: BudgetDocument, potId: string, checkedAt: string): BudgetDocument {
  const tracker = cardTracker(document)
  const pot = tracker.pots[potId]
  const recorded = (row: { at: string }) => row.at <= checkedAt
  return { ...document, card: {
    ...tracker,
    transactions: tracker.transactions.filter(row => row.importedAt <= checkedAt),
    ...pot?.movedOut ? { pots: { ...tracker.pots, [potId]: { ...pot, movedOut: pot.movedOut.filter(recorded) } } } : {},
    moves: tracker.moves?.filter(recorded),
    dismissedMoves: tracker.dismissedMoves?.filter(recorded),
    fronts: tracker.fronts?.filter(recorded),
    potMoves: tracker.potMoves?.filter(recorded),
    billPayments: tracker.billPayments?.filter(row => recorded(row) || row.inBalance && sameDestination(row.source, { kind: 'pot', potId })),
  } }
}

/** The gap kept with a check, unless what's there can't be one. */
function keptGap(short: CheckShort | undefined): CheckShort | undefined {
  const whole = (value: unknown) => Number.isSafeInteger(value)
  if (!short || !whole(short.pence) || short.pence < 0) return undefined
  const { alreadyOut } = short
  return alreadyOut && typeof alreadyOut === 'object' && !Array.isArray(alreadyOut) && Object.values(alreadyOut).every(whole) ? short : undefined
}

/**
 * A Tracked pot's last check, when it was stored as spent outside the Amex: the gap kept with it, less the bills recorded
 * since that explain it. Nothing else recorded, changed or removed later moves it. A check with no gap kept is worked out:
 * Expected at the moment it was made, less what was checked.
 */
export function spentOutside(document: BudgetDocument, potId: string): number | undefined {
  const checked = checkedOf(document, potId)
  if (checked?.reason !== 'spent-outside') return undefined
  const kept = keptGap(checked.short)
  if (kept) return Math.max(0, kept.pence - laterBills(document, potId, checked.at, kept.alreadyOut))
  const day = localDate(new Date(checked.at))
  const { expectedPence } = potSum(atCheck(document, potId, checked.at), potId, monthOf(day), day)
  return expectedPence !== undefined ? Math.max(0, expectedPence - checked.pence) : undefined
}

/** Every pot but the Amex pot and those only pay above a set amount uses, in the plan's order, as one line each. */
export function potLines(document: BudgetDocument, month: string, today: string): PotLine[] {
  const figures = monthSpending(document, month, today)
  const previous = monthSpending(document, shiftMonth(month, -1), today)
  const payday = lastPayLanded(document, today), hidden = onlyExtraPots(document)
  return document.budget.pots.flatMap((pot): PotLine[] => {
    if (hidden.has(pot.id)) return []
    const group = potGroup(document, pot.id)
    if (!group) return []
    const lineKind: PotLineKind = group === 'tracked' ? 'tracked' : 'carry'
    const owners = document.budget.accounts.find(account => account.id === pot.accountId)?.ownerPersonIds ?? []
    const checked = checkedOf(document, pot.id)
    const base = {
      potId: pot.id, kind: lineKind, owner: owners.length === 1 ? owners[0]! : 'joint',
      ...checked ? { lastCheck: { at: checkTime(checked), matched: !checked.reason } } : {},
      checkedSincePayday: !!checked && checkedSince(checkTime(checked), payday, today),
    }
    const row = figures.rows.find(item => item.key === `pot:${pot.id}`)
    if (lineKind === 'tracked') {
      const total = potSum(document, pot.id, month, today)
      // The parts of what the pot holds add up with the budget's figure; the line shows no more than it holds.
      const budgeted = row?.leftPence ?? 0
      const { leftPence: left, ...why } = limitLeft(document, pot.id, budgeted, month, today)
      const spentNow = (row?.spentPence ?? 0) !== 0
      const spentLast = (previous.rows.find(item => item.key === `pot:${pot.id}`)?.spentPence ?? 0) !== 0
      const weekly = spentNow || spentLast ? weeklyPace(left, month, today) : undefined
      const tone: PotTone = row?.status === 'over' || budgeted < 0 ? 'over' : row?.status === 'ahead' ? 'ahead' : spentNow ? 'on-track' : 'not-started'
      const parts = { thisMonth: budgeted, ...total.carriedOverPence ? { carriedOver: total.carriedOverPence } : {}, ...total.waitingPence ? { toMove: total.waitingPence } : {}, ...total.movedAheadPence ? { movedAhead: -total.movedAheadPence } : {}, ...total.notExplainedPence ? { notExplained: total.notExplainedPence } : {} }
      const expected = total.inPotPence ?? total.expectedPence
      const knownParts = total.expectedPence !== undefined ? parts : { ...total.waitingPence ? { toMove: total.waitingPence } : {} }
      const outsidePence = spentOutside(document, pot.id)
      return [{ ...base, answer: { left, ...why }, tone, ...weekly !== undefined ? { weekly } : {}, ...outsidePence ? { outsidePence } : {}, ...expected !== undefined ? { monzo: { expected, parts: knownParts } } : {} }]
    }
    const balance = potBalance(document, pot.id, today)
    const monzo = balance.balancePence === undefined ? {} : { monzo: { expected: balance.balancePence, parts: { thisMonth: balance.balancePence - balance.waitingPence, ...balance.waitingPence ? { toMove: balance.waitingPence } : {} } } }
    return [{ ...base, answer: { ...balance.freePence !== undefined ? { spare: balance.freePence } : {}, billsDue: balance.billsDuePence }, tone: 'on-track' as const, ...monzo }]
  })
}

// ——— The Amex ———

/** One bill in play: "November · £1,250.00 in the pot", "December · £349.90 in the pot · £62.40 to move". */
export type AmexBillRow = { key: string; month: string; open: boolean; billPence: number; inPot: number; toMove: number; due?: string; paid?: string }

/**
 * Covered, with the Amex pot as the float: the bill less what's in the pot for it and what's still to move is
 * waiting on answers (its Waiting, Expecting back and To sort, and what earlier bills still owe). The pot floats that from
 * whatever else it holds, extra money included; what it can't is short. No buffer is counted on.
 */
export type PayCover = { covered: boolean; toMovePence: number; waitingPence: number; shortPence: number }

export type AmexState = {
  cardName: string
  /** "nothing to do", or the most urgent Amex task's title. */
  status: string
  bills: AmexBillRow[]
  /** To move becomes a task only for a closed bill: due by its due date, in the status 7 days before. */
  move?: { statementKey: string; pence: number; due: string; inStatus: boolean }
}

const AMEX_TASKS = new Set<HouseholdTask['kind']>(['card-loop', 'upload', 'refunds', 'questions', 'discuss', 'pay-bill', 'amex-gap'])

const billMonth = (bill: Pick<BillSum, 'closeDate'>) => bill.closeDate.slice(0, 7)

/** Whether the Amex pot can pay a bill: `billPence` when a page is asking for an amount it showed earlier. */
export function payCover(document: BudgetDocument, statementKey: string, today: string, billPence?: number): PayCover | null {
  const bill = billSum(document, statementKey, today)
  if (!bill) return null
  const card = potCard(document)
  if (!card) return null
  const inPotPence = bill.inPotPence + floatTopUp(cardTracker(document), statementKey)
  // What the pot holds: its last check and every move since, or what the moves say it should hold until it's checked.
  const holds = setAsideCheck(document, card.id, today)?.holdsPence ?? shouldHold(document, card.id)
  const cover = coverWith({ ...bill, billPence: billPence ?? bill.billPence, inPotPence }, holds - inPotPence)
  // Money that left the pot and is still to explain may have paid this very bill, so nothing is asked for yet.
  // One closed at the bank is unlinked, not topped up.
  return cover.shortPence && (cardTracker(document).movedAhead?.isUnexplained || isClosed(document, card.setAside!.potId)) ? { ...cover, shortPence: 0 } : cover
}

/**
 * The float's arithmetic: what the bill needs beyond what's in the pot for it and still to move is waiting on
 * answers. The pot's other money floats it; the rest is short. Below zero, the pot holds less than this bill's own money.
 */
export function coverWith(bill: Pick<BillSum, 'billPence' | 'inPotPence' | 'toMovePence'>, othersInPotPence: number): PayCover {
  const needed = bill.billPence - bill.inPotPence - bill.toMovePence
  const waitingPence = Math.max(0, needed), shortPence = Math.max(0, needed - othersInPotPence)
  return { covered: bill.toMovePence === 0 && shortPence === 0, toMovePence: bill.toMovePence, waitingPence, shortPence }
}

export function amexState(document: BudgetDocument, today: string, tasks: readonly HouseholdTask[]): AmexState | undefined {
  const card = potCard(document)
  if (!card) return undefined
  const tracker = cardTracker(document)
  const bills: AmexBillRow[] = potBills(document, card.id, today).map(bill => {
    const due = !bill.open ? statementSummary(document, bill.statementKey, today)?.dueDate : undefined
    return { key: bill.statementKey, month: billMonth(bill), open: bill.open, billPence: bill.billPence, inPot: bill.inPotPence, toMove: bill.toMovePence, ...due ? { due } : {} }
  })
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

/** The Amex's status line: "Nothing to do", or the most urgent Amex task's title. The same on Home and Spending › Amex. */
export const amexStatusLine = (state: Pick<AmexState, 'status'>) => state.status.charAt(0).toUpperCase() + state.status.slice(1)

/**
 * A bill in play as one row, word for word on Home and Spending › Amex: "November · £1,250.00 in the pot",
 * "December · £349.90 in the pot · £62.40 to move", or a bill paid this week, "November · paid Fri 18 Dec".
 */
export function billRowText(row: AmexBillRow): string {
  const month = formatMonth(row.month).split(' ')[0]!
  if (row.paid) return `${month} · paid ${dayDate(row.paid)}`
  return [month, `${formatGBP(row.inPot / 100)} in the pot`, ...row.toMove > 0 ? [`${formatGBP(row.toMove / 100)} to move`] : []].join(' · ')
}

// ——— Payday ———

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
  /** What the bank shows was moved, when it's more than this. The step is done. */
  movedPence?: number
  /** A netted send, explained once: the person's own amount and the other's. */
  netting?: { ownPence: number; otherPence: number; personId: string }
  /** Who ticked it and when: the tick's own `by`, or the person whose step it is. A joint move's tick names whoever made it. */
  ticked?: { by?: string; at: string; confirmedLater?: boolean }
  /** Steps it waits for (another person's sends) that aren't ticked yet. Said, never enforced. */
  waitingOn?: string[]
}
export type PaydayPerson = { person: string; payLanded?: string; steps: PaydayStepLine[]; done: number }
export type PaydayState = {
  month: string
  people: PaydayPerson[]
  joint: { ready: boolean; steps: PaydayStepLine[]; done: number }
  /** Steps whose amount differs from the month before's. */
  changed: Array<{ stepId: string; from: number; to: number }>
  /** An older month's steps still open once its payday is behind us (`paydayPassed`). */
  olderUnticked?: OlderUnticked
}

function paydayLines(document: BudgetDocument, month: string) {
  const { plans } = monthPaydayPlans(document, month)
  const ticks = document.ticks?.[month], byBank = bankMakesPlanStep(document)
  const steps = paydaySteps(plans)
  const netOf = new Map<string, { row: (typeof plans.people)[number]['rows'][number]; personId: string }>(plans.people.flatMap(plan => plan.rows.filter(row => row.net).map(row => [`${plan.personId}:fund:${row.accountId}`, { row, personId: plan.personId }] as const)))
  const line = (step: (typeof steps)[number]): PaydayStepLine & { personId: string; waitsFor: readonly string[] } => {
    const status = stepStatus(ticks, step.key, step.amountPence, byBank(step))
    const tick: StepTick | undefined = ticks?.[step.key]
    const net = netOf.get(step.key)
    return {
      id: step.key, personId: step.personId, waitsFor: step.waitsFor, kind: step.kind === 'fund' ? 'send' : 'move', amount: step.amountPence,
      from: step.kind === 'fund' ? step.from ?? '' : step.accountId, to: step.kind === 'fund' ? step.accountId : step.potId!,
      ...status.state === 'changed' && status.tickedPence !== undefined ? { changedFrom: status.tickedPence } : {},
      ...status.state === 'done' && status.tickedPence !== step.amountPence ? { movedPence: status.tickedPence! } : {},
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
  // The joint moves are ready once both people have sent to Monzo Joint.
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

/**
 * Whether a payday has a move never made that was already one of its moves when the pay came. North doesn't save when an
 * item was added or changed, and one changed part-way through a month changes from that month, so it counts only what it
 * can be sure of: a move the month before had too, both in its whole plan and for items paid into the same place in both,
 * or one in a list North saved. Changing the plan then doesn't open a finished payday again, but for a change made to
 * this month before its moves were and put back after: nothing saved tells that from a month like the one before.
 */
function hasNeverMade(document: BudgetDocument, { month, people, joint }: Omit<PaydayState, 'olderUnticked'>): boolean {
  const never = [...people.flatMap(row => row.steps), ...joint.steps].filter(step => !step.ticked).map(step => step.id)
  if (!never.length) return false
  const saved = Object.values(readPaydayLists(document)?.[month] ?? {}).flatMap(list => list.map(row => row.key))
  if (never.some(key => saved.includes(key))) return true
  const before = shiftMonth(month, -1), items = document.budget.items.filter(item => {
    const was = detailsAt(item, before), is = detailsAt(item, month)
    return !!was && !!is && sameValue(was.destination, is.destination)
  })
  // Ticks say whether a month's joint moves are the household's or each person's own, so both are worked out with this month's.
  const own = document.ticks?.[month] ?? {}, ticks = { [before]: own, [month]: own }
  const keysOf = (row: string, of: typeof items) => new Set(paydaySteps(monthPaydayPlans({ ...document, ticks, budget: { ...document.budget, items: of } }, row).plans).map(step => step.key))
  const sure = [keysOf(before, document.budget.items), keysOf(before, items), keysOf(month, items)]
  return never.some(key => sure.every(keys => keys.has(key)))
}

/** Whether the payday after a month's has begun: the first day the next pay lands for anyone with moves in either. */
export function nextPaydayBegan(document: BudgetDocument, month: string, today: string, of = (row: string) => paydayMonth(document, row, today)): boolean {
  const following = shiftMonth(month, 1)
  return [...of(month).people, ...of(following).people].some(row => hasLanded(arrivalDate(document, following, row.person), today))
}
const hasLanded = (date: string | undefined, today: string) => !!date && date <= today

/**
 * Whether a month's payday is behind one person, or behind the joint moves (`person` is `household`). While any of its
 * moves has never been made (`hasNeverMade`), the payday stays until the next one begins: the first day anyone's next pay
 * lands. A pay that landed less than 7 days before then has its 7 days, unless that next pay is the person's own.
 * Otherwise it's behind 7 days after the pay landed, so a plan changed later in the month doesn't bring it back.
 */
export function paydayPassed(document: BudgetDocument, month: string, person: string, today: string, of = (row: string) => paydayMonth(document, row, today)): boolean {
  const isJoint = person === HOUSEHOLD, nextBegan = () => nextPaydayBegan(document, month, today, of)
  if (isJoint ? nextBegan() : hasLanded(arrivalDate(document, shiftMonth(month, 1), person), today)) return true
  // The joint moves count from the last pay, once everyone's is known.
  const dates = isJoint ? of(month).people.map(row => arrivalDate(document, month, row.person)) : [arrivalDate(document, month, person)]
  const landed = dates.every(Boolean) ? (dates as string[]).sort().at(-1) : undefined
  if (!landed || daysBetween(landed, today) < OLDER_UNTICKED_DAYS) return false
  // Someone with no moves of their own has nothing to keep it for.
  if (!isJoint && !of(month).people.some(row => row.person === person)) return true
  return nextBegan() || !hasNeverMade(document, of(month))
}

/** A month's open steps that are behind us: one person's, or the joint moves (`person` is `household`). */
export type OlderUnticked = { month: string; person: string; steps: PaydayStepLine[] }

/**
 * Payday's one live month and what's behind it. The live month is the earliest that isn't funded and isn't
 * behind us (`paydayPassed`). What's behind in the month before the live one stays unticked: nothing asks about it, and
 * it never becomes a send.
 */
export function paydayMonths(document: BudgetDocument, today: string): { live: Omit<PaydayState, 'olderUnticked'>; older: OlderUnticked[] } {
  const calendar = monthOf(today)
  const memo = new Map<string, Omit<PaydayState, 'olderUnticked'>>()
  const of = (month: string) => memo.get(month) ?? memo.set(month, paydayMonth(document, month, today)).get(month)!
  const months = [shiftMonth(calendar, -1), calendar, shiftMonth(calendar, 1)].map(of)
  const behind = (state: Omit<PaydayState, 'olderUnticked'>, person: string) => paydayPassed(document, state.month, person, today, of)
  // Every part of a month with open steps, and whether it's behind us.
  const parts = (state: Omit<PaydayState, 'olderUnticked'>) => [
    ...state.people.filter(row => row.steps.some(open)).map(row => ({ person: row.person, steps: row.steps.filter(open), behind: behind(state, row.person) })),
    ...state.joint.steps.some(open) ? [{ person: HOUSEHOLD, steps: state.joint.steps.filter(open), behind: behind(state, HOUSEHOLD) }] : [],
  ]
  const live = months.find(state => !funded(state) && state.people.some(row => row.steps.length) && !parts(state).every(part => part.behind))
    ?? months.find(state => !funded(state) && state.month >= calendar) ?? months[2]!
  // Asked once: only the month just before the live one. A month further back is never asked about again.
  const older = months.filter(state => state.month === shiftMonth(live.month, -1) && !funded(state))
    .flatMap(state => parts(state).filter(part => part.behind).map(({ person, steps }) => ({ month: state.month, person, steps })))
  return { live, older }
}

/**
 * The live month, and any month's open steps that are behind us. `older` only weighs the month just before the live
 * one (and nothing before last month): anything earlier is behind us whole.
 */
export function paydayBehind(document: BudgetDocument, today: string): { live: string; of: (month: string) => OlderUnticked[] } {
  const { live, older } = paydayMonths(document, today)
  const weighed = (month: string) => month === shiftMonth(live.month, -1) && month >= shiftMonth(monthOf(today), -1)
  const of = (month: string): OlderUnticked[] => {
    if (month >= live.month) return []
    if (weighed(month)) return older
    const state = paydayMonth(document, month, today)
    return [...state.people, { person: HOUSEHOLD, steps: state.joint.steps }]
      .flatMap(({ person, steps }) => steps.some(open) ? [{ month, person, steps: steps.filter(open) }] : [])
  }
  return { live: live.month, of }
}

/** Payday's live month for a person, with their older open steps (or the first, on a shared device). */
export function paydayState(document: BudgetDocument, today: string, person = 'both'): PaydayState {
  const { live, older } = paydayMonths(document, today)
  const olderUnticked = older.find(row => row.person === person) ?? (person === 'both' ? older[0] : undefined)
  return { ...live, ...olderUnticked ? { olderUnticked } : {} }
}

// ——— Plan ———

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

export function planFit(document: Pick<BudgetDocument, 'budget' | 'household' | 'payDates'>, month: string): PlanFit {
  const items = resolveBudget(document.budget, month).items
  const transfers = budgetTransfers(document.budget, document.household.adults.map(adult => adult.id), month, items)
  const perPerson = transfers.people.map(row => ({ person: row.personId, pay: row.availablePence, planned: row.plannedPence, spare: row.availablePence - row.plannedPence }))
  const spare = sum(perPerson, row => row.spare)
  return { month, fits: spare >= 0, spare: Math.max(spare, 0), over: Math.max(-spare, 0), perPerson }
}

/** The plan's answer for a month: whether it fits the household's pay, and each person's spare or over. */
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
 * The answer in words, as Home's Plan row says it: "January fits · £16.00 to spare" with "Ben £9.11 · Ada
 * £6.89 to spare", or "January is £118.00 more than your pay" with "Ben £67.21 over · Ada £50.79 over". `first` is this
 * device's person, named first.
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

/** How a change to one income source lands on a month: each person's fit before and after, and the joint items' re-split. */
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

// ——— Targets that name a step ———

export type SectionTarget =
  | { view: 'review'; step: 'placed' | 'sort' | 'questions' | 'move'; bringIn?: boolean }
  | { view: 'bill'; key: string; step?: 'pay' }
  | { view: 'move' }
  | { view: 'questions'; person: string }
  | { view: 'spending'; pot?: string; month?: string }
  | { flow: 'check'; person?: string; pot?: string }
  | { flow: 'payday'; month: string; person?: string }
  /** Do my transfers; `joint` opens the joint pot moves, and `person` how much of their pay came in and where it goes. */
  | { flow: 'transfers'; month: string; joint?: true; person?: string }
  /** Update: what's due, or only this account's (or card's) step. */
  | { flow: 'update'; account?: string }
  /** Setting up a bank, wherever it was left; `approve` is a connection to approve again. */
  | { flow: 'setup'; approve?: string }
  /** `editItemId`, `reviewPersonId`, `income`: what Plan opens with. */
  | { view: 'plan'; month: string; editItemId?: string; reviewPersonId?: string; income?: boolean }
  | { view: 'settings'; section: string }
  /** Home's own sheets: a renewal's, a price going up, and talking Amex rows through. */
  | { view: 'renewal'; itemId: string; date: string }
  | { view: 'price-rise'; itemId: string; rise: string }
  | { view: 'talk-through'; key: string }
  /** Moves to explain; one that's named, on its row, is Home's own sheet. */
  | { view: 'explain' }

/** Where a Home task lands: always on the step it names, never just a section. */
export function sectionTarget(task: Pick<HouseholdTask, 'kind' | 'key' | 'title' | 'meta' | 'owner' | 'target'>, month: string): SectionTarget {
  const target = task.target
  const statementKey = target.view === 'spending' ? target.statementKey : undefined
  switch (task.kind) {
    case 'card-loop': return /^Move /.test(task.title) ? { view: 'move' } : { view: 'review', step: 'sort' }
    case 'upload': return { view: 'review', step: 'placed', bringIn: true }
    case 'refunds': return { view: 'review', step: 'placed' }
    case 'questions': return { view: 'questions', person: task.owner.kind === 'person' ? task.owner.personId : '' }
    case 'discuss': return { view: 'talk-through', key: task.key.replace(/^discuss:/, '') }
    case 'pay-bill': return { view: 'bill', key: statementKey ?? '', step: 'pay' }
    // The Amex pot's checked extra or short is settled in Check pots: Top up, or Move back to Monzo Joint.
    case 'amex-gap': return { flow: 'check', ...target.view === 'month' && target.potId ? { pot: target.potId } : {} }
    case 'make-fit': return fromHomeTarget(target, month) as SectionTarget
    case 'set-pay-dates': return { view: 'plan', month, income: true }
    case 'confirm-pay':
    case 'send': { const [, sendMonth, person] = task.key.split(':'); return { flow: 'payday', month: sendMonth!, person: person! } }
    case 'extra-moves': { const [, extraMonth, person] = task.key.split(':'); return { flow: 'transfers', month: extraMonth!, person: person! } }
    case 'joint-moves': return { flow: 'transfers', month: task.key.split(':')[1]!, joint: true }
    case 'check-pots': return { flow: 'check', ...task.owner.kind === 'person' ? { person: task.owner.personId } : {} }
    case 'renewal': return target.view === 'renewal' ? target : { view: 'plan', month }
    case 'price-rise': return target.view === 'price-rise' ? target : { view: 'plan', month }
    case 'unlink-pots':
    case 'review-accounts': return { view: 'settings', section: 'accounts' }
    case 'explain': return { view: 'explain' }
  }
}

/** Payday's live steps, counted the same on every device. */
export function paydayCounts(state: Pick<PaydayState, 'people' | 'joint'>) {
  const total = sum(state.people, row => row.steps.length) + state.joint.steps.length
  const done = sum(state.people, row => row.done) + state.joint.done
  return { total, done }
}

/**
 * Resolve Home rows and spending pots to their task destinations. Home opens the
 * renewal, price rise and go-through sheets itself, so those come back as they are.
 */
export function fromHomeTarget(target: HomeTarget, month: string): SectionTarget | HomeTarget {
  switch (target.view) {
    case 'plan': return { view: 'plan', month: target.month ?? month, ...target.income ? { income: true } : {}, ...target.editItemId ? { editItemId: target.editItemId } : {}, ...target.reviewPersonId ? { reviewPersonId: target.reviewPersonId } : {} }
    case 'month':
      if (target.checkBalances) return { flow: 'check' }
      return { view: 'spending', month: target.month, ...target.potId ? { pot: target.potId } : {} }
    case 'spending':
      if (target.section === 'statements') return target.statementKey ? { view: 'bill', key: target.statementKey } : { view: 'spending' }
      return { view: 'review', step: 'placed', ...target.bringIn ? { bringIn: true } : {} }
    case 'settings': return { view: 'settings', section: target.section }
    case 'payday': return { flow: 'payday', month: target.month, ...target.person ? { person: target.person } : {} }
    default: return target
  }
}
