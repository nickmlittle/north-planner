import { answerKey, type MoveAnswer } from './bankMoveAnswers'
import type { NamedMove } from './bankMoveNames'
import { BANK_MARK, isFromBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { daysBetween, localDate, monthOf, shiftMonth, type BillPayment } from './cardTracker'
import { potFirst, resolveBudget } from './monthlyBudget'
import { monthBills } from './recurringBills'

/**
 * Which of the plan's bills the bank's moves paid. One payment settles one bill, in one month. A bill is known by the pot it
 * leaves, its amount and its date. Where more than one would do, it's asked about.
 */

export type BillAnswer = Extract<MoveAnswer, { itemId: string }>
/** A bill a payment could have been, and when the plan has it. */
export type CouldBe = { answer: BillAnswer; date: string }

/** Leaves its pot within this long of its date, and comes back within this long of leaving. */
const NEAR_DAYS = 14
/** Beside its date, as after a weekend, and well away from it. */
const BESIDE_DAYS = 3, AWAY_DAYS = 7
/** Whole pounds in the plan, or a price that rose a little: the same bill. */
const isClose = (pence: number, planned: number) => Math.abs(pence - planned) <= Math.min(500, planned * 0.05)
/** A price that changed, or was paid by hand: worth asking about. */
const isLike = (pence: number, planned: number) => Math.abs(pence - planned) * 3 <= planned
/** Shown at most, for money someone moved by hand. */
const MOST_OFFERED = 3

type Bill = { answer: BillAnswer; key: string; name: string; potId: string; date: string; pence: number; /** Marked paid by hand. */ isRecorded: boolean }

const dateOf = (move: NamedMove) => localDate(new Date(move.at))
const isBillAnswer = (answer: MoveAnswer | undefined): answer is BillAnswer => answer?.kind === 'planned' && 'itemId' in answer
const apart = (bill: Bill, date: string) => Math.abs(daysBetween(bill.date, date))

/** The bills that leave pots, from the plan and what a person marked paid. The bank's own records are left out. */
function planBills({ budget, card }: Pick<BudgetDocument, 'budget' | 'card'>) {
  const months = new Map<string, Bill[]>(), { billPayments, ...rest } = card ?? {}
  const plan = { budget, ...card ? { card: rest as typeof card } : {} }, recorded = billPayments?.filter(row => !isFromBank(row)) ?? []
  const inMonth = (month: string): Bill[] => {
    const known = months.get(month)
    if (known) return known
    const bills = monthBills(plan, month, '').flatMap((bill): Bill[] => {
      const own = recorded.find(row => row.itemId === bill.itemId && row.month === month), { kind, ...source } = potFirst(budget, own?.source ?? bill.destination)
      if (bill.tracked || kind !== 'pot') return []
      return [{ answer: { kind: 'planned', month, itemId: bill.itemId }, key: `${bill.itemId}:${month}`, name: bill.name, potId: (source as { potId: string }).potId, date: own?.date ?? bill.date, pence: own?.pence ?? bill.amountPence, isRecorded: !!own }]
    })
    months.set(month, bills)
    return bills
  }
  /** A pot's bills in the months either side of a day. */
  const around = (potId: string, date: string) => [-1, 0, 1].flatMap(step => inMonth(shiftMonth(monthOf(date), step))).filter(bill => bill.potId === potId)
  /** The bill an answer names. A yearly one is still the same bill when its month has since been put right. */
  const find = ({ month, itemId }: BillAnswer): Bill | undefined => {
    for (let step = 0; step <= 6; step++) for (const other of step ? [shiftMonth(month, step), shiftMonth(month, -step)] : [month]) {
      const bill = inMonth(other).find(row => row.answer.itemId === itemId)
      if (bill && (!step || resolveBudget(budget, other).items.find(item => item.id === itemId)?.frequency === 'annually')) return bill
    }
    return undefined
  }
  return { around, find }
}

/** The bill a payment was, or with none it's sure of, those it could as well be. */
function likely(move: NamedMove, bills: readonly Bill[]): { bill?: Bill; either: Bill[] } {
  const date = dateOf(move), pence = Math.abs(move.pence)
  const near = bills.map(bill => ({ bill, days: apart(bill, date) })).filter(({ bill, days }) => days <= NEAR_DAYS && isClose(pence, bill.pence)).sort((a, b) => a.days - b.days)
  const exact = near.filter(({ bill }) => bill.pence === pence), isBeside = ({ days }: { days: number }) => days <= BESIDE_DAYS
  const pool = exact.length && (exact.some(isBeside) || !near.some(isBeside)) ? exact : near, first = pool[0]
  if (!first) return { either: [] }
  // Two for the same amount on the same day come to the same, whichever it was.
  const isOwnMonth = isBeside(first) && monthOf(first.bill.date) === monthOf(date)
  const rivals = pool.filter(({ bill }) => (bill.date !== first.bill.date || bill.pence !== first.bill.pence)
    // The plan can move a bill's day, so last month's comes just before this month's. Beside this month's, it's this month's.
    && !(isOwnMonth && bill.answer.itemId === first.bill.answer.itemId))
  return !rivals.length || isBeside(first) && rivals.every(({ days }) => days > AWAY_DAYS) ? { bill: first.bill, either: [] } : { either: pool.map(row => row.bill) }
}

/** Later ones it doesn't fit, but could be: another amount, or a date the plan has moved since. */
const unlike = (move: NamedMove, bills: readonly Bill[]) => {
  const date = dateOf(move), pence = Math.abs(move.pence)
  return bills.filter(bill => bill.date > date && (apart(bill, date) <= NEAR_DAYS ? isLike(pence, bill.pence) : monthOf(bill.date) === monthOf(date) && isClose(pence, bill.pence)))
}

/**
 * What the moves come to as bills. `moves` have the bill each payment was (`planned`), or could have been (`couldBe`).
 * `payments` are the records they make: for every bill someone named, and for one the bank took before its date, since from
 * then on North counts it as gone anyway. One that came back paid nothing. Back by hand, it could be other money, so it's
 * due again until someone says.
 */
export function settleBills(document: Pick<BudgetDocument, 'budget' | 'card'>, moves: readonly NamedMove[], hub: string | undefined) {
  const { around, find } = planBills(document)
  const isAlone = (move: NamedMove) => move.moves.length === 1 && !move.moves[0]!.pairId && !!move.potId && move.potId !== hub
  const sent = moves.filter(move => move.pence < 0 && isAlone(move) && (move.answer ? isBillAnswer(move.answer) : move.name === 'bill'))
  /** By the move that brought it back. */
  const returned = new Map<string, NamedMove>(), broughtBack = new Set<NamedMove>()
  for (const into of moves) {
    if (into.pence <= 0 || !isAlone(into) || into.moves[0]!.fromOtherAccount || into.moves[0]!.afterPaymentIn || into.name && !isBillAnswer(into.answer)) continue
    const payment = sent.filter(move => !broughtBack.has(move) && move.potId === into.potId && move.pence === -into.pence && move.at < into.at && daysBetween(dateOf(move), dateOf(into)) <= NEAR_DAYS).at(-1)
    if (payment) { returned.set(answerKey(into), payment); broughtBack.add(payment) }
  }

  type Total = { bill: Bill; pence: number; last: NamedMove; isEarly: boolean }
  const totals = new Map<string, Total>()
  const count = (bill: Bill | undefined, move: NamedMove, isEarly: boolean) => {
    if (!bill) return
    const row = totals.get(bill.key)
    totals.set(bill.key, { bill, pence: (row?.pence ?? 0) - move.pence, last: move.pence > 0 && row ? row.last : move, isEarly: isEarly || !!row?.isEarly })
  }
  for (const move of sent) if (isBillAnswer(move.answer) && !broughtBack.has(move)) count(find(move.answer), move, true)

  const open = (move: NamedMove) => around(move.potId!, dateOf(move)).filter(bill => !totals.has(bill.key))
  const given = new Map<NamedMove, Bill>(), waiting = sent.filter(move => !move.answer && !broughtBack.has(move))
  // Each bill goes to the payment nearest its date, and that can leave only one for another.
  for (let more = true; more;) {
    more = false
    const picks = waiting.flatMap(move => { const bill = given.has(move) ? undefined : likely(move, open(move)).bill; return bill ? [{ move, bill, days: apart(bill, dateOf(move)) }] : [] }).sort((a, b) => a.days - b.days)
    for (const { move, bill } of picks) {
      if (totals.has(bill.key)) continue
      given.set(move, bill)
      count(bill, move, dateOf(move) < bill.date)
      more = true
    }
  }
  for (const into of moves) if (into.pence > 0 && isAlone(into) && isBillAnswer(into.answer) && !returned.has(answerKey(into))) {
    const bill = find(into.answer)
    if (bill && totals.has(bill.key)) count(bill, into, false)
  }

  const unsettled = (move: NamedMove) => open(move).filter(bill => !bill.isRecorded)
  const couldBe = new Map(waiting.filter(move => !given.has(move)).map(move => {
    const bills = unsettled(move), { either } = likely(move, bills)
    return [answerKey(move), either.length ? either : unlike(move, bills)] as const
  }))
  /** The bills to offer for a move someone is asked about, the likeliest first. */
  const offers = (move: NamedMove): BillAnswer[] => {
    if (!isAlone(move)) return []
    if (move.pence > 0) {
      const payment = returned.get(answerKey(move)), bill = payment && (isBillAnswer(payment.answer) ? find(payment.answer) : likely(payment, open(payment)).bill)
      return bill ? [bill.answer] : []
    }
    const date = dateOf(move), pence = -move.pence, first = couldBe.get(answerKey(move)) ?? []
    // One for the same amount, even if its date has come, then one still to come soon.
    const isOffered = (bill: Bill) => { const ahead = daysBetween(date, bill.date); return isClose(pence, bill.pence) ? ahead >= -NEAR_DAYS && ahead <= 31 : ahead > 0 && ahead <= NEAR_DAYS && isLike(pence, bill.pence) }
    const others = unsettled(move).filter(bill => !first.includes(bill) && isOffered(bill))
      .sort((a, b) => Number(isClose(pence, b.pence)) - Number(isClose(pence, a.pence)) || Math.abs(pence - a.pence) - Math.abs(pence - b.pence) || apart(a, date) - apart(b, date))
    return [...first, ...others].slice(0, MOST_OFFERED).map(bill => bill.answer)
  }

  const payments = [...totals.values()].filter(({ bill, pence, isEarly }) => isEarly && pence > 0 && !bill.isRecorded).map(({ bill, pence, last }): BillPayment => ({
    itemId: bill.answer.itemId, month: bill.answer.month, date: dateOf(last), pence, source: { kind: 'pot', potId: last.potId! }, inBalance: true, at: last.at, by: `${BANK_MARK}${last.provider}`,
  })).sort((a, b) => a.at.localeCompare(b.at) || a.itemId.localeCompare(b.itemId))
  return {
    payments, offers,
    moves: moves.map((move): NamedMove => {
      const bill = given.get(move), others = couldBe.get(answerKey(move))
      return bill ? { ...move, planned: bill.answer } : others?.length ? { ...move, couldBe: others.map(({ answer, date }) => ({ answer, date })) } : move
    }),
  }
}
