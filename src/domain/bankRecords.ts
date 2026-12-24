import { linkOf, readingOf, withoutUncounted, type AccountData, type BankMove, type PotLink } from './accountData'
import { allocateSetAside } from './bankAllocation'
import { settleBills } from './bankBills'
import { goneBefore, towardsExtra } from './bankExtra'
import { answerKey, answerMove, plannedKey, sameAnswer, type MoveAnswer } from './bankMoveAnswers'
import { isPotUnexplained, nameMoves, type NamedMove } from './bankMoveNames'
import { billsAlreadyOut } from './billPayments'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { SETTLE_PAY_KEY, setSettleTick } from './cardStatements'
import { cardTracker, destinationKey, emptyCardTracker, localDate, monthOf, parseStatementKey, type CardTracker, type PotCheck, type PotMove, type SetAsideMove, type StatementRecord } from './cardTracker'
import { extraPot } from './extraKeys'
import { extraNeeds } from './liveOn'
import { monthPaydayPlans } from './monthStages'
import { addMovedOut, potFlows } from './potBalances'
import { checkedSince, lastPayLanded } from './sectionsModel'
import { paydaySteps, setStepTick, type StepTick } from './transferTicks'

/**
 * What the bank says, as the records North already keeps. `applyBank` adds them to the budget in memory, so every money
 * rule reads them like a person's own, and `withoutBank` takes them off again before anything is saved.
 *
 * Two jobs, kept apart. A linked pot's balance is its latest reading and nothing else. The other records only change what's
 * done: a payday step, a purchase moved, the card's bill or the plan's paid, a carry-over lowered.
 */

/** Starts the `id` or `by` of every record made here; the provider follows. */
export const BANK_MARK = 'bank:'

export const isFromBank = (record: { id?: string; by?: string }): boolean => !!record.id?.startsWith(BANK_MARK) || !!record.by?.startsWith(BANK_MARK)

/** The `id` a record has once it's a person's own (`keepBankRecords`), so the same move doesn't make it again. */
const KEPT = 'kept:'
/** What had already reached the card's pot when it was linked. It's dated from then, because when it moved isn't kept. */
export const BEFORE_LINK = 'before:', HELD_AT_LINK = 'held:'
export const isFromBeforeLink = ({ id }: { id: string }): boolean => id.startsWith(BANK_MARK) && [BEFORE_LINK, HELD_AT_LINK].some(key => id.slice(id.indexOf(':', BANK_MARK.length) + 1).startsWith(key))
export const recordId = (provider: string, key: string) => `${BANK_MARK}${provider}:${key}`
const keptId = (id: string) => `${KEPT}${id.slice(BANK_MARK.length)}`
/** The `id` a kept record had, and has again while the bank still shows its move. Nothing for any other. */
export const bankIdOf = (record: { id: string }): string | undefined => record.id.startsWith(KEPT) ? `${BANK_MARK}${record.id.slice(KEPT.length)}` : undefined

/**
 * What the record a move makes is known by: the half on the Amex pot, or else the one that arrived. So it's the same whichever
 * half someone answered, and still is once only that half can be seen.
 */
export function recordKey(move: NamedMove, data: AccountData, hub: string | undefined): string {
  const source = hub && linkOf(data, hub)?.sourceId
  const half = move.moves.find(row => row.sourcePotId === source) ?? move.moves.find(row => row.pence > 0)
  return half ? half.pairId ?? half.providerId : move.key
}

/** Where a pot's check is kept: with its account when it's the main balance, otherwise with the pot. `checkedOf` reads it. */
function withCheck(card: CardTracker, pot: BudgetDocument['budget']['pots'][number], checkedBalance: PotCheck): CardTracker {
  return pot.main
    ? { ...card, accounts: { ...card.accounts, [pot.accountId]: { ...card.accounts?.[pot.accountId], checkedBalance } } }
    : { ...card, pots: { ...card.pots, [pot.id]: { ...card.pots[pot.id], checkedBalance } } }
}

type Planned = Extract<MoveAnswer, { kind: 'planned' }>
type StepOrStatement = Exclude<Planned, { itemId: string }>
/** The step or statement a move is for, or the bill someone said it was. */
const plannedOf = (move: NamedMove): Planned | undefined => move.answer ? move.answer.kind === 'planned' ? move.answer : undefined
  : move.name === 'payday' || move.name === 'pay-card' ? move.planned : undefined

/** `upTo`: what they came to after each move. */
type PlannedTotal = { planned: StepOrStatement; pence: number; at: string; provider: string; upTo: Array<{ pence: number; at: string }> }
/** What the moves for each step or statement came to, and when the latest was made. */
export function plannedTotals(named: readonly NamedMove[]): Map<string, PlannedTotal> {
  const totals = new Map<string, PlannedTotal>()
  for (const move of named) {
    const planned = plannedOf(move)
    // The plan's bills are settled apart (`settleBills`).
    if (!planned || 'itemId' in planned) continue
    const key = plannedKey(planned), row = totals.get(key)
    // Money sent from another pot is counted into the step's.
    const pence = 'stepKey' in planned ? towardsExtra(planned.stepKey, move) ?? (planned.stepKey.endsWith(`:move:${move.otherPotId}`) ? -move.pence : move.pence) : move.pence
    const total = { pence: (row?.pence ?? 0) + pence, at: row && row.at > move.at ? row.at : move.at }
    totals.set(key, { planned, ...total, provider: move.provider, upTo: [...row?.upTo ?? [], total] })
  }
  return totals
}

/** Whether a saved tick stands. One kept from these very moves (`keepBankRecords`) doesn't: theirs may have come to more since. */
const stands = (tick: StepTick | undefined, { upTo }: PlannedTotal) => !!tick && !upTo.some(row => row.at === tick.at && Math.abs(row.pence) === tick.amountPence)

/**
 * Whether the plan now asks for more than a step was left at. Leaving it, with less moved by then than the tick says, accepts
 * the plan as it was. Once the plan asks for more, what the bank moved counts instead. A tick from before the pot was linked
 * is for money the bank's moves leave out, so it stands.
 */
function isRaisedSince(document: BudgetDocument, data: AccountData, { month, stepKey }: { month: string; stepKey: string }, tick: StepTick, { pence, upTo }: PlannedTotal): boolean {
  const step = paydaySteps(monthPaydayPlans(document, month).plans).find(row => row.key === stepKey), link = step?.potId ? linkOf(data, step.potId) : undefined
  if (!step || !link || Date.parse(tick.at) < Date.parse(link.countsFrom) || step.amountPence <= tick.amountPence) return false
  return pence >= step.amountPence || (upTo.filter(row => Date.parse(row.at) <= Date.parse(tick.at)).at(-1)?.pence ?? 0) < tick.amountPence
}

/** Marks money that makes pay up in part, when the pot still held some after it, so the rest can come out. Otherwise it gave all it had. */
function withPart(document: BudgetDocument, data: AccountData, { month, stepKey }: { month: string; stepKey: string }): BudgetDocument {
  const extra = extraPot(stepKey), steps = document.ticks?.[month], tick = steps?.[stepKey]
  if (extra?.way !== 'back' || !steps || !tick || !isFromBank(tick) && !tick.onLinked) return document
  const { personId, potId } = extra, reading = readingOf(data, potId), link = linkOf(data, potId)
  if (!reading || !link || (extraNeeds(document, month, personId)?.rest.get(potId) ?? 0) >= 0) return document
  const since = data.moves.filter(move => move.sourcePotId === link.sourceId && Date.parse(move.at) > Date.parse(tick.at)).reduce((sum, move) => sum + move.pence, 0)
  return reading.pence - since > 0 ? { ...document, ticks: { ...document.ticks, [month]: { ...steps, [stepKey]: { ...isFromBank(tick) ? tick : addedTo(tick, link), partMade: true } } } } : document
}

/** A person's tick with something of the bank's added, which goes again before it's saved. */
const addedTo = (tick: StepTick, { provider }: Pick<PotLink, 'provider'>): StepTick => ({ ...tick, by: `${BANK_MARK}${provider}`, byHand: tick })
/**
 * What a tick made on a linked pot's step comes to with what the bank has moved since: the money it was for counts once,
 * whenever the bank shows it, and anything more adds to it. `gone`: from before the pot was linked.
 */
function withSince(tick: StepTick, { pence, upTo }: PlannedTotal, gone: number): number {
  if (upTo.some(row => row.pence + gone === tick.amountPence)) return Math.max(tick.amountPence, pence + gone)
  return tick.amountPence + Math.max(0, pence - (upTo.filter(row => Date.parse(row.at) <= Date.parse(tick.at)).at(-1)?.pence ?? 0))
}
/** The ticks made on linked pots' steps, each with what the bank has moved since. */
function withOnLinked(document: BudgetDocument, data: AccountData, totals: ReadonlyMap<string, PlannedTotal>): BudgetDocument {
  const rows = Object.entries(document.ticks ?? {}).flatMap(([month, steps]) => Object.entries(steps).flatMap(([stepKey, tick]) => tick.onLinked ? [{ month, stepKey, tick }] : []))
  return rows.reduce((next, { month, stepKey, tick }) => {
    const link = linkOf(data, extraPot(stepKey)?.potId ?? stepKey.slice(stepKey.lastIndexOf(':') + 1)), total = totals.get(plannedKey({ kind: 'planned', month, stepKey }))
    if (!link) return next
    const amountPence = total ? withSince(tick, total, goneBefore(tick, stepKey, data)) : tick.amountPence
    const added = amountPence === tick.amountPence ? next : { ...next, ticks: { ...next.ticks, [month]: { ...next.ticks![month], [stepKey]: { ...addedTo(tick, link), amountPence } } } }
    return withPart(added, data, { month, stepKey })
  }, document)
}

/** The payday steps and card payments these moves made, ticked: each at its moves' total and the latest one's time. A real tick stands. */
function withTicks(document: BudgetDocument, data: AccountData, named: readonly NamedMove[]): BudgetDocument {
  const byStep = plannedTotals(named), totals = [...byStep.values()], ticked = totals.reduce((next, total) => {
    const { planned, pence, at, provider } = total
    // Taken back out, it made no step.
    const amount = 'stepKey' in planned ? Math.max(0, pence) : Math.abs(pence), by = `${BANK_MARK}${provider}`
    if (!amount) return next
    if ('stepKey' in planned) {
      const tick = document.ticks?.[planned.month]?.[planned.stepKey]
      if (tick?.onLinked) return next
      if (extraPot(planned.stepKey)) {
        // Asked for by the difference, so the bank's add to what had gone before the pot was linked.
        const all = amount + goneBefore(tick, planned.stepKey, data)
        return tick && stands(tick, total) && all <= tick.amountPence ? next : setStepTick(next, planned.month, planned.stepKey, all, new Date(at), by)
      }
      return tick && stands(tick, total) && !isRaisedSince(document, data, planned, tick, total) ? next : setStepTick(next, planned.month, planned.stepKey, amount, new Date(at), by)
    }
    const tracker = cardTracker(document), cardId = parseStatementKey(planned.statementKey)?.cardId
    return !tracker.cards.some(card => card.id === cardId) || stands(tracker.statements[planned.statementKey]?.ticks?.[SETTLE_PAY_KEY], total) ? next
      : setSettleTick(next, planned.statementKey, SETTLE_PAY_KEY, amount, new Date(at), by)
  }, document)
  return totals.reduce((next, { planned }) => 'stepKey' in planned ? withPart(next, data, planned) : next, withOnLinked(ticked, data, byStep))
}

/** Adds these to rows kept oldest first, leaving those already there in the order they were saved. */
function inOrder<T extends { at: string }>(saved: readonly T[] | undefined, added: readonly T[]): T[] {
  const rows = [...saved ?? []]
  for (const row of added) {
    const later = rows.findIndex(other => other.at > row.at)
    rows.splice(later < 0 ? rows.length : later, 0, row)
  }
  return rows
}

/** Moves between two pots, and out of what one carried over. The Amex pot's are shared out over its purchases instead. */
function withPotMoves(document: BudgetDocument, data: AccountData, named: readonly NamedMove[]): BudgetDocument {
  const tracker = cardTracker(document), hub = tracker.cards.find(card => card.setAside)?.setAside?.potId
  const potMoves: PotMove[] = []
  let next = document
  for (const move of named) {
    const { answer, name, potId, at, pence } = move, id = recordId(move.provider, recordKey(move, data, hub))
    const otherPotId = answer ? answer.kind === 'between-pots' ? move.otherPotId ?? answer.otherPotId : undefined : name === 'between-pots' ? move.otherPotId : undefined
    if (potId && otherPotId && pence && potId !== hub && otherPotId !== hub && !tracker.potMoves?.some(row => bankIdOf(row) === id)) {
      const [from, to] = pence < 0 ? [potId, otherPotId] : [otherPotId, potId]
      potMoves.push({ id, at, from: { kind: 'pot', potId: from }, to: { kind: 'pot', potId: to }, pence: Math.abs(pence) })
    }
    if (answer?.kind === 'from-carry-over' && potId && pence < 0 && !tracker.pots[potId]?.movedOut?.some(row => row.at === at && row.pence === -pence)) next = addMovedOut(next, potId, { pence: -pence, at, id })
  }
  return potMoves.length ? { ...next, card: { ...cardTracker(next), potMoves: inOrder(tracker.potMoves, potMoves) } } : next
}

/** What a pot's check says of money that left it: the newest answer since payday, with how much was spent outside the card. */
function explained(document: BudgetDocument, potId: string, named: readonly NamedMove[], payday: string | undefined, today: string): Pick<PotCheck, 'reason' | 'short'> {
  const answers = named.filter(move => move.potId === potId && move.pence < 0 && (move.answer?.kind === 'spent' || move.answer?.kind === 'other') && checkedSince(move.at, payday, today))
  const kind = answers.at(-1)?.answer?.kind
  if (!kind) return {}
  if (kind === 'other') return { reason: 'other' }
  const pence = answers.reduce((sum, move) => move.answer?.kind === 'spent' ? sum - move.pence : sum, 0)
  // Every bill paid from the pot is already out: the answer says what the money was, so none explains it as well.
  return { reason: 'spent-outside', short: { pence, alreadyOut: billsAlreadyOut(document, potId, new Date(`${today}T12:00:00`)) } }
}

/**
 * The budget with what the bank shows added to it. Each linked pot is checked at its latest reading, and the reading is
 * the balance: the check is dated no earlier than anything recorded for the pot, so nothing is added to it or taken off.
 * `confirmedAt` keeps the reading's own time. The bank's moves (`named`) become the records a person would have made. On a
 * day before a pot's reading, it stays as saved. The same object comes back when there's nothing to add. A move between two
 * pots, one of them no longer linked, makes nothing: it was kept when that link ended. One with the Amex pot goes on
 * counting, since that pot still shows all of it.
 */
export function applyBank(saved: BudgetDocument, data: AccountData, today: string, named: readonly NamedMove[] = nameMoves(saved, data)): BudgetDocument {
  const usable = new Set(saved.budget.pots.map(pot => pot.id).filter(potId => {
    const reading = readingOf(data, potId)
    return !!reading && today >= localDate(new Date(reading.confirmedAt))
  }))
  if (!usable.size) return saved
  const document = withoutUncounted(saved, data, usable)
  const hub = cardTracker(document).cards.find(card => card.setAside)?.setAside?.potId
  const moves = named.filter(({ potId, otherPotId, answer, at }) => {
    if (![potId, otherPotId].every(id => id === undefined || usable.has(id))) return false
    if (answer?.kind !== 'between-pots' || otherPotId) return true
    // Only this side can be seen: the other isn't linked now, or wasn't then.
    const link = linkOf(data, answer.otherPotId), isGone = !link || at < new Date(link.countsFrom).toISOString()
    return isGone ? potId === hub : usable.has(answer.otherPotId)
  })
  const ticked = withTicks(document, data, moves)
  // From the saved moves alone, so what this makes never feeds itself.
  const setAside = allocateSetAside(ticked, data, moves, today, usable, recordId)
  let next = withPotMoves(ticked, data, moves)
  // Nothing is asked of a pot closed at the bank.
  const asksOfHub = !!hub && !linkOf(data, hub)?.closedAt
  const isUnexplained = asksOfHub && named.some(move => move.potId === hub && move.pence < 0 && !move.name && (move.answer || !move.moves.some(row => row.accepted)))
  const hasQuestions = asksOfHub && named.some(move => isPotUnexplained(move, hub))
  if (isUnexplained || hasQuestions) setAside.movedAhead = { cardId: cardTracker(document).cards.find(card => card.setAside)!.id, from: [], people: [], ...setAside.movedAhead, ...isUnexplained ? { isUnexplained } : {}, ...hasQuestions ? { hasQuestions } : {} }
  if (setAside.moves.length || setAside.movedAhead) {
    const tracker = cardTracker(next)
    next = { ...next, card: { ...tracker, ...setAside.moves.length ? { moves: inOrder(tracker.moves, setAside.moves) } : {}, ...setAside.movedAhead ? { movedAhead: setAside.movedAhead } : {} } }
  }
  const { payments } = settleBills(document, moves, hub)
  if (payments.length) { const tracker = cardTracker(next); next = { ...next, card: { ...tracker, billPayments: [...tracker.billPayments ?? [], ...payments] } } }
  let card = cardTracker(next)
  const payday = lastPayLanded(document, today)
  for (const pot of document.budget.pots) {
    if (!usable.has(pot.id)) continue
    const reading = readingOf(data, pot.id)!
    // Times are compared as text, so the bank's has to be in the form North's own records use.
    const confirmed = new Date(reading.confirmedAt), confirmedAt = confirmed.toISOString()
    // Bills from the reading's own month: one from last month would otherwise have those since taken off it.
    const recorded = potFlows(next, pot.id, today, monthOf(localDate(confirmed))).map(flow => flow.at)
    // A main pot's own check, from before it was flagged, counts when it's newer than its account's.
    const own = card.pots[pot.id]?.checkedBalance
    if (pot.main && own) recorded.push(own.at)
    const at = recorded.reduce((latest, time) => time > latest ? time : latest, confirmedAt)
    card = withCheck(card, pot, { pence: reading.pence, at, by: `${BANK_MARK}${linkOf(data, pot.id)!.provider}`, confirmedAt, ...linkOf(data, pot.id)!.closedAt ? { closed: true } : {}, ...explained(next, pot.id, moves, payday, today) })
  }
  return { ...next, card }
}

type Ticks = Record<string, StepTick>
/** The ticks with the saved ones back in place of the bank's. The same object comes back when none are the bank's. */
const ownTicks = (ticks: Ticks, saved: Ticks | undefined): Ticks => Object.values(ticks).some(isFromBank)
  ? Object.fromEntries(Object.entries(ticks).flatMap(([key, tick]) => isFromBank(tick) ? saved?.[key] ? [[key, saved[key]]] : [] : [[key, tick]])) : ticks
const isEmpty = (value: object | undefined) => !!value && !Object.keys(value).length

/** An edited budget with the saved ticks setup was told not to go by back where they were, unless there's one in their place. */
function withUncounted(saved: BudgetDocument, edited: BudgetDocument): BudgetDocument {
  if (!edited.uncountedTicks) return edited
  const { uncountedTicks, ...next } = edited, ticks = { ...next.ticks }
  for (const month of new Set(uncountedTicks.map(row => row.month))) {
    const own = ticks[month] ?? {}, before = saved.ticks?.[month] ?? {}, isOff = (key: string) => uncountedTicks.some(row => row.month === month && row.stepKey === key)
    // In the order they were saved.
    ticks[month] = { ...Object.fromEntries(Object.keys(before).flatMap(key => own[key] ? [[key, own[key]]] : isOff(key) ? [[key, before[key]!]] : [])), ...own }
  }
  return { ...next, ticks }
}

/** An edited budget's payday ticks without the bank's. What that empties goes, unless it was saved empty. */
function savedTicks(saved: BudgetDocument, edited: BudgetDocument): BudgetDocument {
  if (!edited.ticks || !Object.values(edited.ticks).some(steps => Object.values(steps).some(isFromBank))) return edited
  const ticks = Object.fromEntries(Object.entries(edited.ticks).flatMap(([month, steps]) => {
    const own = ownTicks(steps, saved.ticks?.[month])
    return own !== steps && isEmpty(own) && !isEmpty(saved.ticks?.[month]) ? [] : [[month, own]]
  }))
  const next: BudgetDocument = { ...edited, ticks }
  if (isEmpty(ticks) && !isEmpty(saved.ticks)) delete next.ticks
  return next
}

/** A list without the bank's rows. One that leaves empty goes, unless it was saved empty. */
function ownRows<T extends object, K extends keyof T>(from: T, key: K, saved: T | undefined): T {
  const rows = from[key] as ReadonlyArray<{ id?: string }> | undefined
  if (!rows?.some(isFromBank)) return from
  const own = rows.filter(row => !isFromBank(row)), next = { ...from, [key]: own }
  if (!own.length && (saved?.[key] as readonly unknown[] | undefined)?.length !== 0) delete next[key]
  return next
}

/** The statements without the bank's Pay ticks, or what they settled. */
function savedStatements(edited: CardTracker, saved: CardTracker | undefined): CardTracker {
  const marked = Object.entries(edited.statements).filter(([, record]) => Object.values(record.ticks ?? {}).some(isFromBank))
  if (!marked.length) return edited
  const statements = { ...edited.statements }
  for (const [key, record] of marked) {
    const before = saved?.statements[key], ticks = ownTicks(record.ticks!, before?.ticks), next: StatementRecord = { ...record, ticks }
    if (isEmpty(ticks) && !isEmpty(before?.ticks)) delete next.ticks
    if (before?.settledAt) next.settledAt = before.settledAt
    else delete next.settledAt
    if (!before && Object.keys(next).every(field => field === 'cardId' || field === 'closeDate')) delete statements[key]
    else statements[key] = next
  }
  return { ...edited, statements }
}

type Entries = Record<string, { checkedBalance?: PotCheck; movedOut?: Array<{ id?: string }> }>

/** The pots or accounts with their saved checks back in place of the bank's. An entry that held nothing else, and wasn't saved, goes. */
function savedEntries<T extends Entries>(edited: T, saved: Entries | undefined): T {
  const next: Entries = { ...edited }
  let changed = false
  for (const [id, entry] of Object.entries(edited)) {
    const before = saved?.[id]
    let own = ownRows(entry, 'movedOut', before)
    if (own.checkedBalance && isFromBank(own.checkedBalance)) {
      own = { ...own, ...before?.checkedBalance ? { checkedBalance: before.checkedBalance } : {} }
      if (!before?.checkedBalance) delete own.checkedBalance
    }
    if (own === entry) continue
    changed = true
    if (before || !isEmpty(own)) next[id] = own
    else delete next[id]
  }
  return changed ? next as T : edited
}

/**
 * An edited budget without the bank's records, ready to save. They're found by their mark alone, and `saved` gives back
 * the checks they stood in for. The same object comes back when nothing is marked.
 */
export function withoutBank(saved: BudgetDocument, edited: BudgetDocument): BudgetDocument {
  const ticked = savedTicks(saved, withUncounted(saved, edited)), { card } = ticked
  if (!card) return ticked
  let next = savedStatements(ownRows(ownRows(ownRows(ownRows(card, 'moves', saved.card), 'potMoves', saved.card), 'gapMoves', saved.card), 'billPayments', saved.card), saved.card)
  if ('movedAhead' in next) { next = { ...next }; delete next.movedAhead }
  const pots = savedEntries(next.pots, saved.card?.pots), accounts = next.accounts && savedEntries(next.accounts, saved.card?.accounts)
  if (pots !== next.pots || accounts !== next.accounts) {
    next = { ...next, pots, ...accounts ? { accounts } : {} }
    if (isEmpty(accounts) && !saved.card?.accounts) delete next.accounts
  }
  if (next === card) return ticked
  // A budget with no card section had one only to hold the bank's records.
  const back: BudgetDocument = { ...ticked, card: next }
  if (!saved.card && JSON.stringify(next) === JSON.stringify(emptyCardTracker())) delete back.card
  return back
}

/** One move, with what both of these came to for each purchase. A purchase that comes to nothing goes, and so does a move with none left. */
function merged(first: SetAsideMove, second: SetAsideMove): SetAsideMove[] {
  const transactions = new Map<string, Map<string, SetAsideMove['transactions'][number]['lines'][number]>>()
  for (const { transactionId, lines } of [...first.transactions, ...second.transactions]) for (const line of lines) {
    const row = transactions.get(transactionId) ?? new Map(), key = destinationKey(line.destination)
    row.set(key, { ...line, amountPence: (row.get(key)?.amountPence ?? 0) + line.amountPence })
    transactions.set(transactionId, row)
  }
  const kept = [...transactions].map(([transactionId, lines]) => ({ transactionId, lines: [...lines.values()].filter(line => line.amountPence) })).filter(row => row.lines.length)
  return kept.length ? [{ ...first, transactions: kept }] : []
}

/**
 * Says what each move between a link that's ending and one that stays was, for the half the bank goes on showing: nothing
 * could tell from that alone, and it would be asked about, or taken for something else. Money out that nobody could name goes
 * on being asked about, though with fewer pots left it might now look like only one thing.
 */
function withHalvesSaid(document: BudgetDocument, data: AccountData, left: AccountData, named: readonly NamedMove[], name: typeof nameMoves): BudgetDocument {
  const staying = new Set(left.links.map(link => link.sourceId)), alone = new Map(name(document, left).map(move => [answerKey(move), move]))
  let next = document
  for (const move of named) {
    const stays = (row: BankMove) => staying.has(row.sourcePotId), gone = move.moves.find(row => !stays(row)), still = alone.get(answerKey(move))
    if (!move.name && !move.answer && move.pence < 0 && !gone && (!still || still.name)) next = answerMove(next, move, { kind: 'ask' })
    if (!move.name || !gone) continue
    const goneTo = data.links.find(link => link.sourceId === gone.sourcePotId)!.potId
    const isBetween = move.answer ? move.answer.kind === 'between-pots' : !!move.otherPotId && (move.name === 'between-pots' || move.name === 'set-aside'), planned = plannedOf(move)
    for (const row of move.moves.filter(stays)) {
      const half = { provider: move.provider, key: row.pairId ?? row.providerId }, now = alone.get(answerKey(half))
      // Said when the other half was the one ending, it names this pot.
      const isOther = now?.answer?.kind === 'between-pots' && now.answer.otherPotId === now.potId
      if (now?.answer && !now.learned && now.answer.kind !== 'ask' && !isOther) continue
      // Money that arrived is known by where it came from. Money that left has to be said.
      if (row.pence > 0 && now?.name && !isBetween && (!planned || now.planned && sameAnswer(now.planned, planned))) continue
      next = answerMove(next, half, isBetween ? { kind: 'between-pots', otherPotId: goneTo } : planned && row.pence > 0 ? planned : { kind: 'outside' })
    }
  }
  return next
}

/**
 * Ending links: the budget with what rests on them kept as `by`'s own records, ready to save. `left` is what the bank will
 * still show. Whatever that goes on making isn't kept, so a pot that stays linked carries on as it was. Each pot whose link
 * ends has its last reading as a typed check, and nothing already done there is asked for again. Money held ahead has nowhere
 * to be kept, so it shows once as extra. Doing it again, or not ending the links after all, changes nothing: a kept record
 * gives way to the bank's own while the bank shows its move, and is added to when it's kept again.
 *
 * Nothing comes back when the result couldn't be saved.
 */
export function keepBankRecords(document: BudgetDocument, data: AccountData, left: AccountData, by: string, now: Date, name: typeof nameMoves = nameMoves): BudgetDocument | null {
  const today = localDate(now), named = name(document, data), applied = applyBank(document, data, today, named)
  if (applied === document) return document
  const said = withHalvesSaid(document, data, left, named, name), after = applyBank(said, left, today, name(said, left))
  const card = applied.card!, later = cardTracker(after)
  const goes = (record: { id?: string; by?: string }, still: unknown) => isFromBank(record) && JSON.stringify(record) !== JSON.stringify(still)
  const byId = <T extends { id: string }>(rows: readonly T[] | undefined) => new Map(rows?.map(row => [row.id, row]))
  const row = <T extends { id: string }>(record: T, still: ReadonlyMap<string, T>): T => goes(record, still.get(record.id)) ? { ...record, id: keptId(record.id) } : record
  const ticks = (from: Ticks, still: Ticks | undefined): Ticks => Object.fromEntries(Object.entries(from).map(([key, tick]) => [key, goes(tick, still?.[key]) ? { ...tick, by, byHand: undefined } : tick]))
  const entries = <T extends Entries>(from: T, still: Entries | undefined): T => Object.fromEntries(Object.entries(from).map(([id, entry]) => {
    const next = { ...entry }, { movedOut, checkedBalance } = still?.[id] ?? {}
    if (entry.movedOut) next.movedOut = entry.movedOut.map(moved => { const own = { ...moved }; if (goes(moved, movedOut?.find(other => other.id === moved.id))) delete own.id; return own })
    // A pot that stays linked goes on being checked by the bank, whatever else has changed.
    if (entry.checkedBalance && isFromBank(entry.checkedBalance) && !(checkedBalance && isFromBank(checkedBalance))) { next.checkedBalance = { ...entry.checkedBalance, by }; delete next.checkedBalance.confirmedAt; delete next.checkedBalance.closed }
    return [id, next]
  })) as T
  const moves = byId(later.moves), potMoves = byId(later.potMoves), added = new Map<string, SetAsideMove>()
  const own = (card.moves ?? []).map(move => goes(move, moves.get(move.id)) ? { ...row(move, moves), by } : move)
  for (const move of own) if (bankIdOf(move) && !card.moves!.includes(move)) added.set(move.id, move)
  const saved = byId(document.card?.moves)
  // A tick setup was told not to go by is gone for good once its pot's link has ended.
  const uncountedTicks = applied.uncountedTicks?.filter(row => after.uncountedTicks?.some(other => other.month === row.month && other.stepKey === row.stepKey))
  const kept: BudgetDocument = withoutBank(document, {
    ...applied,
    ...uncountedTicks ? { uncountedTicks } : {},
    ...applied.ticks ? { ticks: Object.fromEntries(Object.entries(applied.ticks).map(([month, steps]) => [month, ticks(steps, after.ticks?.[month])])) } : {},
    card: {
      ...card,
      ...card.moves ? { moves: own.flatMap(move => {
        if (!saved.has(move.id)) return [move]
        const more = added.get(move.id)
        return more === move ? [] : more ? merged(move, more) : [move]
      }) } : {},
      ...card.potMoves ? { potMoves: card.potMoves.map(move => row(move, potMoves)) } : {},
      ...card.billPayments ? { billPayments: card.billPayments.map(payment => { const own = { ...payment }; if (goes(payment, later.billPayments?.find(other => other.itemId === payment.itemId && other.month === payment.month))) delete own.by; return own }) } : {},
      statements: Object.fromEntries(Object.entries(card.statements).map(([key, record]) => [key, record.ticks ? { ...record, ticks: ticks(record.ticks, later.statements[key]?.ticks) } : record])),
      pots: entries(card.pots, later.pots), ...card.accounts ? { accounts: entries(card.accounts, later.accounts) } : {},
    },
  })
  if (kept.card?.moves && !kept.card.moves.length) delete kept.card.moves
  if (said.bankMoveAnswers) kept.bankMoveAnswers = said.bankMoveAnswers
  return decodeBudgetDocument(JSON.parse(JSON.stringify(kept))) && kept
}
