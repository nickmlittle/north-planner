import { closingMove, isByNorth, linkedAdults, linkOf, readingOf, withoutUncounted, type AccountData, type BankMove, type PotLink } from './accountData'
import { settleBills, type CouldBe } from './bankBills'
import { extraLedger, towardsExtra, type ExtraLedger } from './bankExtra'
import { answerKey, sameAnswer, type MoveAnswer } from './bankMoveAnswers'
import { isPaydayOf, keyOf, matchPayday, paydayWindows, stillNeeds, type PaydayMove, type PaydayStepWindow } from './bankPayday'
import { isFromBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { statementKeys, statementTransactions, SETTLE_PAY_KEY } from './cardStatements'
import { addDays, cardTracker, daysBetween, dueDate, localDate, monthOf, parseStatementKey, shiftMonth, type CardAccount } from './cardTracker'
import { extraPot } from './extraKeys'
import { extraSteps } from './liveOn'
import { liveOnRules } from './monthlyBudget'
import { monthPaydayPlans } from './monthStages'
import { arrivalDate } from './payConfirmation'
import { HOUSEHOLD } from './personTransfers'
import { potGroup } from './potKinds'
import { potSum } from './potSum'
import { usesSetAside } from './setAside'
import { paydaySteps, stepStatus, type StepTick } from './transferTicks'

export type { MoveAnswer } from './bankMoveAnswers'

/**
 * What each of the bank's moves was. A move is known by where the money went first, and by its amount only where that isn't
 * enough. One the rules can't be sure of has no name, and is asked about. It reads what a person saved, and never the
 * records the names become, so it gives the same with or without them.
 */

export type MoveName = 'payday' | 'set-aside' | 'pay-card' | 'between-pots' | 'round-up' | 'bill' | 'covered-by-tick' | 'answered'

/**
 * One per bank move, or one for both halves of a pot-to-pot transfer. `key` is the pair's ID when there is one, else the
 * move's. `pence` is the change to `potId`; for a pair that's the pot the money left, and `otherPotId` the one it went to.
 * Money that went by way of a main balance, to another account or to the card's pot, is one too, under the ID of the move
 * that arrived.
 */
export type NamedMove = {
  key: string
  provider: string
  moves: BankMove[]
  potId?: string
  otherPotId?: string
  pence: number
  /** ISO, in the form North's own records use. */
  at: string
  name?: MoveName
  /** The step, statement or bill a 'payday', 'pay-card' or 'bill' move is for. */
  planned?: Extract<MoveAnswer, { kind: 'planned' }>
  /** The plan's bills a 'bill' could be, when it can't be told. It's asked about while one of them is due. */
  couldBe?: CouldBe[]
  /** What someone said it was. It decides over `name`. */
  answer?: MoveAnswer
  /** `answer` is what the last two like it were, and nobody has said so for this one. */
  learned?: true
}

/** A transfer between two accounts is seen on each side within this long. */
const ACROSS_MS = 10 * 60_000
/** Money that leaves a pot for a main balance and goes on to another pot takes up to this long. */
const ON_THE_WAY_MS = 24 * 60 * 60_000
/** Payday money that leaves the pot again within this long was moved back, or may have been. */
const RETURNED_MS = 24 * 60 * 60_000
/** The card's payment leaves within this many days of its due date, or of the day it was ticked. */
const PAID_DAYS = 5
/** Answers that make no record, so the next move like them can be given the same one. */
const LEARNED: readonly MoveAnswer['kind'][] = ['spent', 'other', 'untracked-pot']

/** The bank's times, in the form North's own records use, so they compare as text. */
export const isoTime = (at: string): string => new Date(at).toISOString()
const msBetween = (first: Pick<NamedMove, 'at'>, second: Pick<NamedMove, 'at'>) => Date.parse(second.at) - Date.parse(first.at)
const dateOf = (move: Pick<NamedMove, 'at'>) => localDate(new Date(move.at))
/** Both halves are in linked pots. */
const isWhole = (move: NamedMove) => !!move.otherPotId
const isPair = (move: NamedMove) => move.moves.some(row => row.pairId)
/** The pot the money went into, when it's one of ours. */
const intoPot = (move: NamedMove) => move.pence > 0 ? move.potId : move.otherPotId
/** North took it out for another pot, and it's still in the main balance as far as the bank shows. Nobody is asked what it was. */
const isNorthsHalf = (move: NamedMove) => !isWhole(move) && move.moves.every(row => row.northHalf)
const setAsideCard = (document: Pick<BudgetDocument, 'card'>): CardAccount | undefined => cardTracker(document).cards.find(card => card.setAside)

/** Whose account a pot is in. */
const ownersOf = ({ budget }: Pick<BudgetDocument, 'budget'>, potId: string): readonly string[] => budget.accounts.find(account => account.id === budget.pots.find(pot => pot.id === potId)?.accountId)?.ownerPersonIds ?? []

/** Whose money it was, when it came from another account: sent straight to the pot, or paid in just before and passed on. */
export const senderOf = (move: NamedMove): string | undefined => move.moves.map(row => row.afterPaymentIn ? row.paymentInBy : row.fromOtherAccount ? row.sentBy : undefined).find(id => id)

/**
 * The bank's moves that count, oldest first: those on a linked pot since it was linked, and earlier ones agreed then. Each
 * is counted once, however often it was read. Only what someone answered has a name. What emptied a pot as it was closed at
 * the bank isn't one: the balances say where that money is.
 */
export function listMoves(document: Pick<BudgetDocument, 'budget' | 'bankMoveAnswers'>, data: AccountData): NamedMove[] {
  const pots = new Set(document.budget.pots.map(pot => pot.id))
  const links = new Map<string, PotLink>(data.links.filter(link => pots.has(link.potId)).map(link => [link.sourceId, link]))
  const seen = new Set<string>(), groups = new Map<string, { link: PotLink; move: BankMove }[]>(), closing = new Set([...links.values()].map(link => closingMove(data, link)))
  for (const move of data.moves) {
    const link = links.get(move.sourcePotId), id = JSON.stringify([move.sourceAccountId, move.providerId])
    if (!link || seen.has(id) || closing.has(move) || !move.accepted && isoTime(move.at) < isoTime(link.countsFrom)) continue
    seen.add(id)
    const key = move.pairId ?? move.providerId, group = JSON.stringify([link.provider, key])
    groups.set(group, [...groups.get(group) ?? [], { link, move }])
  }
  return [...groups.values()].map((rows): NamedMove => {
    // Money out first, so a pair reads from one pot to the other.
    const [first, second] = [...rows].sort((a, b) => a.move.pence - b.move.pence) as [typeof rows[number], typeof rows[number] | undefined]
    const key = first.move.pairId ?? first.move.providerId, { provider } = first.link
    const answer = document.bankMoveAnswers?.[answerKey({ provider, key })] ?? rows.map(row => row.move.accepted).find(accepted => typeof accepted === 'object')
    return {
      key, provider, moves: second ? [first.move, second.move] : [first.move],
      potId: first.link.potId, ...second ? { otherPotId: second.link.potId } : {}, pence: first.move.pence,
      at: rows.map(row => isoTime(row.move.at)).reduce((latest, at) => at > latest ? at : latest),
      ...answer ? { ...answer.kind === 'ask' ? {} : { name: 'answered' as const }, answer } : {},
    }
  }).sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key))
}

type CardBill = { key: string; closeDate: string; dueDate: string; pence: number; tick?: StepTick }
/** The bills paid from the card's pot, oldest first. The bank's own ticks don't count as ticked. */
function cardBills(document: Pick<BudgetDocument, 'card'>, card: CardAccount): CardBill[] {
  const tracker = cardTracker(document)
  return statementKeys(tracker).reverse().flatMap(key => {
    const parsed = parseStatementKey(key)
    if (parsed?.cardId !== card.id || !usesSetAside(card, key)) return []
    const pence = statementTransactions(tracker, key).filter(row => row.kind !== 'payment').reduce((sum, row) => sum + row.amountPence, 0)
    const tick = tracker.statements[key]?.ticks?.[SETTLE_PAY_KEY]
    return pence > 0 ? [{ key, closeDate: parsed.closeDate, dueDate: dueDate(parsed.closeDate, card), pence, ...tick && !isFromBank(tick) ? { tick } : {} }] : []
  })
}

/** Names the card's payments: money out of its pot for exactly what a closed bill came to. */
function namePayments(document: BudgetDocument, card: CardAccount, moves: readonly NamedMove[]): NamedMove[] {
  const isPayment = (move: NamedMove) => move.potId === card.setAside!.potId && move.pence < 0 && !move.answer && !isPair(move) && !move.moves.some(isByNorth)
  if (!moves.some(isPayment)) return [...moves]
  const paid = new Set(moves.flatMap(({ answer }) => answer?.kind === 'planned' && 'statementKey' in answer ? [answer.statementKey] : []))
  const bills = cardBills(document, card)
  return moves.map(move => {
    if (!isPayment(move)) return move
    const date = dateOf(move), about = (day: string) => Math.abs(daysBetween(day, date)) <= PAID_DAYS
    const bill = bills.find(row => !paid.has(row.key) && row.pence === -move.pence && row.closeDate < date && (!row.tick || about(row.dueDate) || about(localDate(new Date(row.tick.at)))))
    if (!bill) return move
    paid.add(bill.key)
    return { ...move, name: 'pay-card', planned: { kind: 'planned', statementKey: bill.key } }
  })
}

/** Whether money that left a pot, and money that went into one, could be the same money. */
type Halves = (out: NamedMove, into: NamedMove) => boolean

/**
 * Money that left a pot for its main balance and then went into the card's pot in that account, or into a pot in another
 * account from the same person: by hand, and exactly the same amount. The bank shows the two halves apart. This goes by place,
 * amount and time alone, so it's the same whatever is sorted.
 */
function byMainBalance(document: BudgetDocument, data: AccountData, hub: string | undefined): Halves {
  const linked = linkedAdults(document, data)
  return (out, into) => {
    const [left, arrived] = [out.moves[0]!, into.moves[0]!], owners = ownersOf(document, out.potId!), sender = senderOf(into), isAcross = left.sourceAccountId !== arrived.sourceAccountId, ms = msBetween(out, into)
    if ([out, into].some(move => isWhole(move) || isPair(move) || move.moves.some(row => row.byNorth)) || out.pence >= 0 || into.pence !== -out.pence || left.label !== 'person' || !left.accepted !== !arrived.accepted || ms < 0) return false
    if (isAcross) return !!sender && linked.has(sender) && owners.includes(sender) && ms <= (owners.length === 1 ? ON_THE_WAY_MS : ACROSS_MS)
    return into.potId === hub && out.potId !== hub && arrived.label === 'person' && !arrived.fromOtherAccount && !arrived.afterPaymentIn && ms <= ON_THE_WAY_MS
  }
}
/** Money that went back into the pot it left from that account's main balance, so it didn't go on anywhere. */
const isBack: Halves = (out, into) => out.potId === into.potId && !isPair(into) && !into.moves[0]!.byNorth && out.pence < 0 && into.pence === -out.pence && into.moves[0]!.label === 'person' && !into.moves[0]!.fromOtherAccount && msBetween(out, into) >= 0 && msBetween(out, into) <= ON_THE_WAY_MS

/**
 * A move someone said was between two pots takes in the other pot's side of it, so that isn't asked about too. Of several the
 * same, the likeliest go together, as long as none is left without a side it could have had: its money would count twice.
 */
function takeInHalves(moves: readonly NamedMove[], halves: Halves): NamedMove[] {
  const options = new Map<NamedMove, OtherHalf[]>()
  for (const move of moves) {
    const { answer } = move
    if (answer?.kind !== 'between-pots' || isWhole(move)) continue
    // Someone may have said the same of the other side.
    const isOpen = (row: NamedMove) => row.answer ? row.answer.kind === 'between-pots' && row.answer.otherPotId === move.potId : !row.name
    for (const other of otherHalves(move, moves.filter(row => row.potId === answer.otherPotId && isOpen(row)), halves)) {
      const [out, half] = move.pence < 0 ? [move, other.half] : [other.half, move], known = options.get(out) ?? []
      if (!known.some(row => row.half === half)) options.set(out, [...known, { ...other, half }].sort(likelier))
    }
  }
  const outOf = new Map<NamedMove, NamedMove>()
  const match = (out: NamedMove, tried: Set<NamedMove>): boolean => options.get(out)!.some(({ half }) => {
    if (tried.has(half)) return false
    tried.add(half)
    const other = outOf.get(half)
    if (other && !match(other, tried)) return false
    outOf.set(half, out)
    return true
  })
  for (const [out] of [...options].sort(([, a], [, b]) => likelier(a[0]!, b[0]!))) match(out, new Set())
  const taken = new Set<NamedMove>(), joined = new Map<NamedMove, NamedMove>()
  for (const [into, out] of outOf) {
    // It's known by the first one that was answered.
    const [move, half] = into.answer && (!out.answer || moves.indexOf(into) < moves.indexOf(out)) ? [into, out] : [out, into]
    taken.add(half)
    joined.set(move, { ...move, moves: [...move.moves, ...half.moves], at: half.at > move.at ? half.at : move.at })
  }
  return moves.filter(move => !taken.has(move)).map(move => joined.get(move) ?? move)
}

/** The other side of a move: whether the one could have gone on to be the other by way of a main balance, and how far apart they were. */
type OtherHalf = { half: NamedMove; wentOn: boolean; apart: number }
const likelier = (a: OtherHalf, b: OtherHalf) => Number(b.wentOn) - Number(a.wentOn) || a.apart - b.apart
/** The same amount the other way in another pot that day, or either side of midnight, or by way of a main balance: the likeliest first. */
const otherHalves = (move: NamedMove, moves: readonly NamedMove[], halves: Halves): OtherHalf[] =>
  moves.filter(half => half.potId !== move.potId && !isWhole(half) && !half.moves.some(row => row.byNorth) && half.pence === -move.pence)
    .map(half => ({ half, wentOn: halves(move, half) || halves(half, move), apart: Math.abs(msBetween(half, move)) }))
    .filter(({ half, wentOn, apart }) => wentOn || dateOf(half) === dateOf(move) || apart <= ACROSS_MS).sort(likelier)

/** Whether what's been said of the money that arrived still leaves it to have come from this pot. Into the card's pot, any other answer stands. */
function couldBeFrom(out: NamedMove, into: NamedMove, hub: string | undefined): boolean {
  const { answer } = into
  if (into.name && !answer) return false
  if (answer?.kind === 'between-pots') return [out.potId, into.potId].includes(answer.otherPotId)
  return !answer || answer.kind === 'ask' || into.potId !== hub
}

/** The two halves of money that went by way of a main balance are one move, when each could only be the other's. */
function joinHalves(document: BudgetDocument, data: AccountData, moves: readonly NamedMove[], hub: string | undefined, halves: Halves): NamedMove[] {
  const linked = linkedAdults(document, data)
  const used = new Set<NamedMove>(), joined = new Map<NamedMove, NamedMove>()
  const outs = moves.filter(move => move.pence < 0 && !move.name && !isPair(move) && !isWhole(move)), arrivals = moves.filter(move => move.pence > 0 && !isPair(move))
  // Once it's gone back to its pot, what arrives later is other money.
  const ends = new Map(outs.map(out => {
    const back = arrivals.find(into => !into.name && isBack(out, into))
    return [out, arrivals.filter(into => halves(out, into) && couldBeFrom(out, into, hub) && !(back && back.at <= into.at))]
  }))
  for (const arrival of arrivals) {
    const from = outs.filter(out => ends.get(out)!.includes(arrival)), out = from[0]
    if (!out || from.length > 1 || out.answer || ends.get(out)!.length > 1) continue
    used.add(out)
    joined.set(arrival, { ...arrival, moves: [...out.moves, ...arrival.moves], potId: out.potId!, otherPotId: arrival.potId!, pence: -arrival.pence })
  }
  for (const arrival of arrivals) {
    const sender = senderOf(arrival)
    if (joined.has(arrival) || !sender || !linked.has(sender)) continue
    // Sent as one from several of a person's own pots, and what their main balance held.
    const from = outs.filter(out => !used.has(out) && !out.answer && !ends.get(out)!.length && out.moves[0]!.label === 'person' && out.moves[0]!.sourceAccountId !== arrival.moves[0]!.sourceAccountId
      && ownersOf(document, out.potId!).every(id => id === sender) && msBetween(out, arrival) >= 0 && msBetween(out, arrival) <= ACROSS_MS)
    if (!from.length || from.reduce((sum, row) => sum - row.pence, 0) > arrival.pence) continue
    for (const row of from) used.add(row)
    joined.set(arrival, { ...arrival, moves: [...arrival.moves, ...from.flatMap(row => row.moves)] })
  }
  return moves.filter(move => !used.has(move)).map(move => joined.get(move) ?? move)
}

/**
 * The payday steps the moves could have made, and what each has had. Moves out of the card's pot, and between two pots, never
 * are, but for money from someone's own pot into another account, and money out that makes someone's pay up. `returned` ones
 * went back.
 */
function nameSteps(document: BudgetDocument, data: AccountData, moves: readonly NamedMove[], hub: string | undefined, halves: Halves, returned: ReadonlySet<NamedMove>): Steps {
  const candidates = moves.flatMap((move): Array<PaydayMove & { move: NamedMove }> => {
    if (move.pence < 0 && !isWhole(move)) return move.potId === hub || isPair(move) || move.name || move.answer || !livesOn(document) ? []
      : [{ move, potId: move.potId!, date: dateOf(move), pence: move.pence, label: move.moves[0]!.label, goesOn: moves.some(row => halves(move, row)) }]
    const potId = intoPot(move), owners = isWhole(move) ? ownersOf(document, move.potId!) : undefined
    return potId && potId !== hub && move.potId !== hub && !isPair(move) && !move.name && !move.answer && !returned.has(move) && (!owners || owners.length === 1)
      ? [{ move, potId, date: dateOf(move), pence: Math.abs(move.pence), label: move.moves.find(row => row.pence > 0)!.label, ...move.moves.every(row => row.byNorth) ? { byNorth: true } : {}, ...owners ? { ownerId: owners[0]! } : {} }] : []
  })
  const done = new Map<PaydayStepWindow, number>(), ledger = extraLedger(document, data), said = new Map<string, string[]>()
  for (const move of moves) {
    const step = stepOf(move), pence = step && towardsExtra(step.stepKey, move)
    // Money back out of its own pot goes with what went in, and neither counts.
    if (!step || pence === undefined || returned.has(move) || pence < 0 && extraPot(step.stepKey)!.way !== 'back') continue
    ledger.count(step.month, step.stepKey, pence)
    said.set(step.month, [...said.get(step.month) ?? [], step.stepKey])
  }
  if (!candidates.length) return { moves: [...moves], steps: [], done, ledger }
  const dates = candidates.map(row => row.date)
  const steps = paydayWindows(document, new Set(candidates.map(row => row.potId)), shiftMonth(monthOf(dates[0]!), -1), shiftMonth(monthOf(dates.at(-1)!), 2), said)
  for (const move of moves) for (const step of steps) {
    // Money back out of the step's own pot goes with what went in, and neither counts.
    if (returned.has(move) || move.pence < 0 && step.potId === move.potId) continue
    if (move.answer?.kind === 'planned' && 'stepKey' in move.answer && move.answer.month === step.month && move.answer.stepKey === step.stepKey) done.set(step, (done.get(step) ?? 0) + (step.potId === move.otherPotId ? -move.pence : move.pence))
  }
  const made = new Map([...matchPayday(steps, candidates, done, ledger)].map(([{ move, pence }, step]) => [move, { month: step.month, stepKey: keyOf(step, pence) }]))
  return { moves: moves.map(move => made.has(move) ? { ...move, name: 'payday', planned: { kind: 'planned', ...made.get(move)! } } : move), steps, done, ledger }
}

type StepAnswer = Extract<MoveAnswer, { stepKey: string }>
const stepOf = ({ name, planned, answer }: NamedMove): StepAnswer | undefined => {
  const of = answer ?? (name === 'payday' ? planned : undefined)
  return of?.kind === 'planned' && 'stepKey' in of ? of : undefined
}
type Steps = { moves: NamedMove[]; steps: PaydayStepWindow[]; done: Map<PaydayStepWindow, number>; ledger: ExtraLedger }
type Returned = Steps & { returns: Map<string, StepAnswer>; doubted: Set<string> }

/**
 * Names the payday steps, less money that went straight back out: all one move brought, or all the step had by then. Sent
 * back to the pot it came from, it made no step. Otherwise it could have been spent, so until someone says, the step isn't
 * done and the money out is what's asked about. `returns` is the step each could have been taken from, and `doubted` what
 * went in, by their keys.
 */
function nameReturned(document: BudgetDocument, data: AccountData, moves: readonly NamedMove[], hub: string | undefined, halves: Halves): Returned {
  const returned = new Set<NamedMove>(), returns = new Map<string, StepAnswer>(), doubted = new Set<string>(), back = new Map<NamedMove, NamedMove>()
  let named = nameSteps(document, data, moves, hub, halves, returned)
  for (const out of moves) {
    const { potId, answer } = out, other = out.otherPotId ?? (answer?.kind === 'between-pots' ? answer.otherPotId : undefined)
    if (out.pence >= 0 || potId === hub || out.name && !answer || !other && isPair(out) || out.moves.some(row => row.accepted)) continue
    const before = moves.flatMap((move, index) => {
      const step = stepOf(named.moves[index]!)
      return step && !returned.has(move) && intoPot(move) === potId && move.at < out.at && Date.parse(out.at) - Date.parse(move.at) <= RETURNED_MS && (!other || move.potId === other) ? [{ move, step }] : []
    })
    const whole = before.filter(({ move }) => Math.abs(move.pence) === -out.pence).at(-1), last = before.at(-1)
    const had = last ? before.filter(({ step }) => sameAnswer(step, last.step)) : []
    const went = whole ? [whole] : had.reduce((sum, { move }) => sum + Math.abs(move.pence), 0) === -out.pence ? had : []
    if (!went.length) continue
    const { step } = went[0]!, isSaid = answer ? sameAnswer(answer, step) : false
    if (!other) returns.set(answerKey(out), step)
    if (!isSaid && !other && (answer ? answer.kind !== 'ask' : learnedAnswer(out, moves))) continue
    for (const { move } of went) {
      returned.add(move)
      if (!isSaid && !other) doubted.add(answerKey(move))
      back.set(move, isSaid ? { ...move, ...move.answer ? {} : { name: 'payday' as const, planned: step } } : { ...move, name: undefined, planned: undefined, answer: undefined })
    }
    named = nameSteps(document, data, moves, hub, halves, returned)
  }
  return { ...named, moves: named.moves.map((move, index) => back.get(moves[index]!) ?? move), returns, doubted }
}

/** What a move is by where the money went, once it isn't the card's payment or a payday step. */
function nameByPlace(document: BudgetDocument, linked: ReadonlyMap<string, unknown>, move: NamedMove, hub: string | undefined): MoveName | undefined {
  if (isWhole(move)) return move.potId === hub || move.otherPotId === hub ? 'set-aside' : 'between-pots'
  if (move.potId === hub && move.moves[0]!.byNorth) return 'set-aside'
  if (move.pence < 0) return undefined
  const sender = senderOf(move)
  // The other half is in a pot that isn't linked: theirs to tick, when they have nothing linked.
  if (isPair(move) && (!sender || linked.has(sender))) return undefined
  if (sender) return linked.has(sender) ? move.potId === hub ? 'set-aside' : undefined : document.household.adults.some(adult => adult.id === sender) ? 'covered-by-tick' : undefined
  // Someone else's money passing through, with nothing to say whose, is asked about.
  return move.potId === hub && !move.moves.some(row => row.fromOtherAccount || row.afterPaymentIn) ? 'set-aside' : undefined
}

const isLike = (move: NamedMove, other: NamedMove) => move.potId === other.potId && move.pence === other.pence && !isWhole(move) && !isWhole(other) && isPair(move) === isPair(other)
/** What moves like this one were said to be before it, latest first. */
const answersBefore = (move: NamedMove, moves: readonly NamedMove[]) => moves.filter(other => other !== move && other.answer && !other.learned && other.at < move.at && isLike(move, other)).map(other => other.answer!).reverse()
/** What the last two like it both were, when that needs no record. */
const learnedAnswer = (move: NamedMove, moves: readonly NamedMove[]): MoveAnswer | undefined => {
  const [last, before] = answersBefore(move, moves)
  return last && before && last.kind === before.kind && LEARNED.includes(last.kind) ? last : undefined
}

/** Names money out of a pot that made someone's pay up, before what arrives elsewhere can be taken for the same money. */
function nameTopUps(document: BudgetDocument, data: AccountData, moves: readonly NamedMove[], hub: string | undefined, halves: Halves): NamedMove[] {
  if (!livesOn(document) || !moves.some(move => move.pence < 0 && !move.name)) return [...moves]
  const named = nameSteps(document, data, moves, hub, halves, new Set()).moves
  return moves.map((move, index) => move.pence < 0 && !isWhole(move) ? named[index]! : move)
}

function work(saved: BudgetDocument, data: AccountData) {
  const document = withoutUncounted(saved, data)
  const card = setAsideCard(document), hub = card?.setAside?.potId, linked = linkedAdults(document, data), halves = byMainBalance(document, data, hub)
  const listed = listMoves(document, data), paid = card ? namePayments(document, card, listed) : listed
  const labelled = joinHalves(document, data, nameTopUps(document, data, takeInHalves(paid, halves), hub, halves), hub, halves).map((move): NamedMove => {
    const { label } = move.moves[0]!
    if (move.name || move.answer || isWhole(move)) return move
    return label === 'round-up' || label === 'bill' && move.pence < 0 && move.potId !== hub ? { ...move, name: label } : move
  })
  const { moves, ...rest } = nameReturned(document, data, labelled, hub, halves)
  const placed = moves.map(move => {
    const name = move.name || move.answer ? undefined : nameByPlace(document, linked, move, hub)
    return name ? { ...move, name } : move
  })
  const learned = placed.map((move): NamedMove => {
    if (move.name || move.answer) return move
    const last = learnedAnswer(move, placed)
    return last ? { ...move, name: 'answered', answer: last, learned: true } : move
  })
  const { moves: known, offers } = settleBills(document, learned, hub)
  return { ...rest, hub, halves, offers, moves: known }
}

/** The bank's moves that count, oldest first, each with what it was. One the rules can't be sure of has no `name`, and makes no record. */
export const nameMoves = (document: BudgetDocument, data: AccountData): NamedMove[] => work(document, data).moves

/**
 * The moves to ask about, oldest first. Money that came before payday waits until the step's is wanted. Money that could be
 * for either of two steps waits until three days after payday, in case what follows says which. A move just made waits for
 * the bank's next reading, in case its other side is on the way, and money that could go on by way of a main balance waits
 * a day. A bill that can't be told from another is asked about while one of them is due. Money that went in and straight back out is asked about once, by the way out. Nothing from before a pot was linked
 * is asked about, nor anything of a pot closed at the bank.
 */
export function unnamedMoves(document: BudgetDocument, data: AccountData, today: string): NamedMove[] {
  const { moves, steps, done, ledger, doubted, hub, halves } = work(document, data)
  const readings = data.links.flatMap(link => readingOf(data, link.potId) ?? []).map(row => Date.parse(row.confirmedAt))
  const accountOf = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.accountId
  const linkedPots = data.links.map(link => link.potId)
  /** It could go on from the main balance to the card's pot, or from someone's own account to another, and hasn't come back. */
  const couldGoOn = (move: NamedMove) => move.pence < 0 && !isPair(move) && !isWhole(move) && move.potId !== hub && move.moves[0]!.label === 'person'
    && (!!hub && linkedPots.includes(hub) && accountOf(hub) === accountOf(move.potId!) || ownersOf(document, move.potId!).length === 1 && linkedPots.some(potId => accountOf(potId) !== accountOf(move.potId!)))
    && !moves.some(row => halves(move, row) || isBack(move, row))
  const waits = (move: NamedMove) => {
    const date = dateOf(move), potId = intoPot(move), { label } = move.moves.find(row => row.pence > 0) ?? move.moves[0]!
    if (date >= today && readings.some(time => time < Date.parse(move.at) + ACROSS_MS)) return true
    // Two days on, a day has passed however long ago the bank was read.
    if (couldGoOn(move) && today < addDays(date, 2) && readings.some(time => time < Date.parse(move.at) + ON_THE_WAY_MS)) return true
    // The next month's exact amount waits too, however early it is.
    return !isPair(move) && (label === 'person' || label === 'salary-sorter') && steps.some(step => {
      // Until someone says how much came in, nobody can tell what this was for.
      if (step.extra?.unsaid) return step.potId === (potId ?? move.potId) && (!!potId || !!step.extra.backKey) && date >= step.from && date <= step.settledAfter && today <= step.settledAfter
      const needs = stillNeeds(step, done, ledger)
      if (step.potId !== potId || needs <= 0 || date > step.settledAfter) return false
      if (isPaydayOf(step, date)) return today <= step.settledAfter
      return today < step.opens && (date >= step.from || needs === Math.abs(move.pence) && !steps.some(other => other.potId === potId && date < other.from && other.from < step.from))
    })
  }
  const isClosed = (move: NamedMove) => [move.potId, move.otherPotId].some(potId => potId && linkOf(data, potId)?.closedAt)
  return moves.filter(move => !isClosed(move) && !isNorthsHalf(move) && (!move.name || move.couldBe?.some(({ date }) => date > today)) && !doubted.has(answerKey(move)) && (move.answer || !move.moves.some(row => row.accepted) && !waits(move)))
}

/** The bank's own word for these says enough, so nobody is asked about one, but for a bill that could be more than one of the plan's, or isn't what the plan has. */
const SAYS_ENOUGH: ReadonlySet<string> = new Set(['bill', 'round-up', 'salary-sorter'])

/** A bill out of the card's own pot is the card's payment, asked about when it isn't for exactly what a bill came to. */
export const saysEnough = (move: NamedMove, cardPots: ReadonlySet<string | undefined>) => !move.couldBe && move.moves.some(({ label }) => SAYS_ENOUGH.has(label) && !(label === 'bill' && move.pence < 0 && cardPots.has(move.potId)))

/** Money in or out of the Amex pot that nobody has explained, and that someone is asked about. */
export const isPotUnexplained = (move: NamedMove, hub: string | undefined) => !!hub && !isNorthsHalf(move) && [move.potId, move.otherPotId].includes(hub) && !move.name && (!!move.answer || !move.moves.some(row => row.accepted)) && !saysEnough(move, new Set([hub]))

/** The adults a move is asked of: a personal account's owner alone, or for a joint one, either. Money sent across is asked about where it arrived. */
export function askedOf(document: Pick<BudgetDocument, 'budget' | 'household'>, move: NamedMove): string[] {
  const owners = ownersOf(document, (isPair(move) ? undefined : intoPot(move)) ?? move.potId!)
  return owners.length ? [...owners] : document.household.adults.map(adult => adult.id)
}

const sidesOf = (move: NamedMove, moves: readonly NamedMove[], halves: Halves) => otherHalves(move, moves.filter(row => (!row.name || row.name === 'set-aside') && row.key !== move.key), halves).map(({ half }) => half)
/** The moves in other pots that could be the other side of this one, the likeliest first. */
export function otherSides(move: NamedMove, document: BudgetDocument, data: AccountData): NamedMove[] {
  const { moves, halves } = work(document, data)
  return sidesOf(move, moves, halves)
}

/** Someone lives on a set amount, in some month. */
const livesOn = ({ budget }: Pick<BudgetDocument, 'budget'>) => liveOnRules(budget).length > 0
/** The open moves for pay above, or below, a set amount that this could be, in any month it's still to make. Money put back takes one off. */
function openExtras(document: BudgetDocument, move: NamedMove, today: string): Array<{ month: string; personId: string; stepKey: string; needs: number }> {
  if (isPair(move) || isWhole(move) && !intoPot(move) || !livesOn(document)) return []
  const potId = intoPot(move) ?? move.potId, isOut = !intoPot(move), last = shiftMonth(monthOf(dateOf(move)), 1)
  return Object.keys(document.payConfirmations ?? {}).filter(month => month <= last).flatMap(month => document.household.adults.flatMap(({ id: personId }) =>
    extraSteps(document, month, personId, today).flatMap(step => {
      if (step.kind !== 'move' || step.potId !== potId) return []
      const isBack = !isOut && step.back && (step.done?.amountPence ?? step.sentPence) === move.pence
      return isBack || step.amountPence && step.back === isOut ? [{ month, personId, stepKey: step.key, needs: isBack ? move.pence : step.amountPence }] : []
    })))
}

/** The open payday steps a move could be, the nearest payday first, then the nearest amount. */
function openSteps(document: BudgetDocument, move: NamedMove, hub: string | undefined, today: string): MoveAnswer[] {
  const potId = intoPot(move), date = dateOf(move)
  if (hub && [potId, move.potId].includes(hub)) return []
  const row = (month: string, stepKey: string, needs: number, payers: readonly string[]) => {
    const paydays = payers.flatMap(id => arrivalDate(document, month, id) ?? [])
    return { answer: { kind: 'planned' as const, month, stepKey }, days: Math.min(...paydays.map(day => Math.abs(daysBetween(day, date)))), off: Math.abs(needs - Math.abs(move.pence)) }
  }
  const extras = openExtras(document, move, today).map(step => row(step.month, step.stepKey, step.needs, [step.personId]))
  const planned = !potId ? [] : [monthOf(date), shiftMonth(monthOf(date), 1)].flatMap(month => paydaySteps(monthPaydayPlans(document, month).plans).flatMap(step => {
    if (step.kind !== 'move' || step.potId !== potId) return []
    const status = stepStatus(document.ticks?.[month], step.key, step.amountPence)
    const needs = status.state === 'todo' ? step.amountPence : status.differencePence
    if (needs <= 0) return []
    return [row(month, step.key, needs, step.personId === HOUSEHOLD ? document.household.adults.map(adult => adult.id) : [step.personId])]
  }))
  return [...planned, ...extras].sort((a, b) => a.days === b.days ? a.off - b.off : a.days - b.days).map(row => row.answer)
}

/**
 * What a move could be said to have been, the likeliest first: an unpaid bill, the card's or the plan's, what the last one like it was, then the open
 * steps it fits. `document` is the budget as the screens have it, with the bank applied. "Something else" always fits.
 */
export function answersFor(move: NamedMove, document: BudgetDocument, data: AccountData, today: string): MoveAnswer[] {
  const card = setAsideCard(document), hub = card?.setAside?.potId, { potId } = move
  const { moves, returns, halves, offers } = work(document, data), step = returns.get(answerKey(move)), whole = isWhole(move), pair = isPair(move), out = move.pence < 0, fromHub = potId === hub
  const fits: MoveAnswer[] = []
  if (card && fromHub && out && !whole && !pair) {
    const paid = cardTracker(document).statements, date = dateOf(move)
    fits.push(...cardBills(document, card).filter(bill => bill.closeDate < date && !paid[bill.key]?.ticks?.[SETTLE_PAY_KEY])
      .sort((a, b) => Math.abs(a.pence + move.pence) - Math.abs(b.pence + move.pence)).map(bill => ({ kind: 'planned' as const, statementKey: bill.key })))
    fits.push({ kind: 'refund-back' }, { kind: 'extra-out' })
  } else fits.push(...step ? [step] : [], ...offers(move), ...step ? [] : openSteps(document, move, hub, today))
  if (out && !fromHub && !whole && !pair) fits.push({ kind: 'spent' })
  if (pair && !whole) fits.push({ kind: 'untracked-pot' })
  if (whole) fits.push({ kind: 'between-pots', otherPotId: move.otherPotId! })
  else if (!pair) fits.push(...[...new Set(sidesOf(move, moves, halves).map(row => row.potId!))].map(otherPotId => ({ kind: 'between-pots' as const, otherPotId })))
  if (out && !fromHub && !whole && !pair && potGroup(document, potId!) === 'tracked' && (potSum(document, potId!, monthOf(today), today).carriedOverPence ?? 0) > 0) fits.push({ kind: 'from-carry-over' })
  if (!whole && !pair) fits.push({ kind: 'outside' })
  fits.push({ kind: 'other' })
  const [last] = answersBefore(move, moves), first = last && fits.find(answer => sameAnswer(answer, last))
  const isBill = (answer: MoveAnswer) => answer.kind === 'planned' && 'statementKey' in answer
  return first ? [...new Set([...fits.filter(isBill), first, ...fits])] : fits
}
