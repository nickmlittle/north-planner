import { linkOf, readingOf, type AccountData } from './accountData'
import { allocateSetAside } from './bankAllocation'
import type { MoveAnswer } from './bankMoveAnswers'
import { nameMoves, type NamedMove } from './bankMoveNames'
import { billsAlreadyOut } from './billPayments'
import type { BudgetDocument } from './budgetDocument'
import { SETTLE_PAY_KEY, setSettleTick } from './cardStatements'
import { cardTracker, emptyCardTracker, localDate, monthOf, parseStatementKey, type CardTracker, type PotCheck, type PotMove, type StatementRecord } from './cardTracker'
import { addMovedOut, potFlows } from './potBalances'
import { checkedSince, lastPayLanded } from './sectionsModel'
import { setStepTick, type StepTick } from './transferTicks'

/**
 * What the bank says, as the records North already keeps. `applyBank` adds them to the budget in memory, so every money
 * rule reads them like a person's own, and `withoutBank` takes them off again before anything is saved.
 *
 * Two jobs, kept apart. A linked pot's balance is its latest reading and nothing else. The other records only change what's
 * done: a payday step, a purchase moved, a bill paid, a carry-over lowered.
 */

/** Starts the `id` or `by` of every record made here; the provider follows. */
export const BANK_MARK = 'bank:'

export const isFromBank = (record: { id?: string; by?: string }): boolean => !!record.id?.startsWith(BANK_MARK) || !!record.by?.startsWith(BANK_MARK)

/** The `id` a record has once it's a person's own (`keepBankRecords`), so the same move doesn't make it again. */
const KEPT = 'kept:'
const recordId = (provider: string, key: string) => `${BANK_MARK}${provider}:${key}`
const keptId = (id: string) => `${KEPT}${id.slice(BANK_MARK.length)}`

/** Where a pot's check is kept: with its account when it's the main balance, otherwise with the pot. `checkedOf` reads it. */
function withCheck(card: CardTracker, pot: BudgetDocument['budget']['pots'][number], checkedBalance: PotCheck): CardTracker {
  return pot.main
    ? { ...card, accounts: { ...card.accounts, [pot.accountId]: { ...card.accounts?.[pot.accountId], checkedBalance } } }
    : { ...card, pots: { ...card.pots, [pot.id]: { ...card.pots[pot.id], checkedBalance } } }
}

type Planned = Extract<MoveAnswer, { kind: 'planned' }>
/** The step or statement a move is for. */
const plannedOf = (move: NamedMove): Planned | undefined => move.answer ? move.answer.kind === 'planned' ? move.answer : undefined
  : move.name === 'payday' || move.name === 'pay-card' ? move.planned : undefined

type PlannedTotal = { planned: Planned; pence: number; at: string; provider: string }
/** What the moves for each step or statement came to, and when the latest was made. */
export function plannedTotals(named: readonly NamedMove[]): Map<string, PlannedTotal> {
  const totals = new Map<string, PlannedTotal>()
  for (const move of named) {
    const planned = plannedOf(move)
    if (!planned) continue
    const key = 'stepKey' in planned ? `${planned.month} ${planned.stepKey}` : planned.statementKey, row = totals.get(key)
    // Money sent from another pot is counted into the step's.
    const pence = 'stepKey' in planned && planned.stepKey.endsWith(`:move:${move.otherPotId}`) ? -move.pence : move.pence
    totals.set(key, { planned, pence: (row?.pence ?? 0) + pence, at: row && row.at > move.at ? row.at : move.at, provider: move.provider })
  }
  return totals
}

/** The payday steps and card payments these moves made, ticked: each at its moves' total and the latest one's time. A real tick stands. */
function withTicks(document: BudgetDocument, named: readonly NamedMove[]): BudgetDocument {
  return [...plannedTotals(named).values()].reduce((next, { planned, pence, at, provider }) => {
    const amount = Math.abs(pence), by = `${BANK_MARK}${provider}`
    if (!amount) return next
    if ('stepKey' in planned) return document.ticks?.[planned.month]?.[planned.stepKey] ? next : setStepTick(next, planned.month, planned.stepKey, amount, new Date(at), by)
    const tracker = cardTracker(document), cardId = parseStatementKey(planned.statementKey)?.cardId
    return !tracker.cards.some(card => card.id === cardId) || tracker.statements[planned.statementKey]?.ticks?.[SETTLE_PAY_KEY] ? next
      : setSettleTick(next, planned.statementKey, SETTLE_PAY_KEY, amount, new Date(at), by)
  }, document)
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
function withPotMoves(document: BudgetDocument, named: readonly NamedMove[]): BudgetDocument {
  const tracker = cardTracker(document), hub = tracker.cards.find(card => card.setAside)?.setAside?.potId
  const potMoves: PotMove[] = []
  let next = document
  for (const { answer, name, potId, provider, key, at, pence, ...move } of named) {
    const otherPotId = answer ? answer.kind === 'between-pots' ? answer.otherPotId : undefined : name === 'between-pots' ? move.otherPotId : undefined
    const id = recordId(provider, key)
    if (potId && otherPotId && pence && potId !== hub && otherPotId !== hub && !tracker.potMoves?.some(row => row.id === keptId(id))) {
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
 * day before a pot's reading, it stays as saved. The same object comes back when there's nothing to add.
 */
export function applyBank(document: BudgetDocument, data: AccountData, today: string, named: readonly NamedMove[] = nameMoves(document, data)): BudgetDocument {
  const usable = new Set(document.budget.pots.map(pot => pot.id).filter(potId => {
    const reading = readingOf(data, potId)
    return !!reading && today >= localDate(new Date(reading.confirmedAt))
  }))
  if (!usable.size) return document
  const moves = named.filter(({ potId, otherPotId, answer }) => [potId, otherPotId, answer?.kind === 'between-pots' ? answer.otherPotId : undefined].every(id => id === undefined || usable.has(id)))
  const ticked = withTicks(document, moves)
  // From the saved moves alone, so what this makes never feeds itself.
  const setAside = allocateSetAside(ticked, data, moves, today, usable, recordId)
  let next = withPotMoves(ticked, moves)
  if (setAside.moves.length || setAside.movedAhead) {
    const tracker = cardTracker(next)
    next = { ...next, card: { ...tracker, ...setAside.moves.length ? { moves: inOrder(tracker.moves, setAside.moves) } : {}, ...setAside.movedAhead ? { movedAhead: setAside.movedAhead } : {} } }
  }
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
    card = withCheck(card, pot, { pence: reading.pence, at, by: `${BANK_MARK}${linkOf(data, pot.id)!.provider}`, confirmedAt, ...explained(next, pot.id, moves, payday, today) })
  }
  return { ...next, card }
}

type Ticks = Record<string, StepTick>
/** The ticks without the bank's. The same object comes back when there are none. */
const ownTicks = (ticks: Ticks): Ticks => Object.values(ticks).some(isFromBank) ? Object.fromEntries(Object.entries(ticks).filter(([, tick]) => !isFromBank(tick))) : ticks
const isEmpty = (value: object | undefined) => !!value && !Object.keys(value).length

/** An edited budget's payday ticks without the bank's. What that empties goes, unless it was saved empty. */
function savedTicks(saved: BudgetDocument, edited: BudgetDocument): BudgetDocument {
  if (!edited.ticks || !Object.values(edited.ticks).some(steps => Object.values(steps).some(isFromBank))) return edited
  const ticks = Object.fromEntries(Object.entries(edited.ticks).flatMap(([month, steps]) => {
    const own = ownTicks(steps)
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
    const before = saved?.statements[key], ticks = ownTicks(record.ticks!), next: StatementRecord = { ...record, ticks }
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
  const ticked = savedTicks(saved, edited), { card } = ticked
  if (!card) return ticked
  let next = savedStatements(ownRows(ownRows(ownRows(card, 'moves', saved.card), 'potMoves', saved.card), 'gapMoves', saved.card), saved.card)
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

/**
 * Leaving the bank: the budget with what the bank shows now kept as `by`'s own records, ready to save. Nothing already done
 * is asked for again, and each linked pot has its last reading as a typed check. Money held ahead has nowhere to be kept,
 * so it shows once as extra. Doing it again, or applying the same moves to the result, adds nothing.
 */
export function keepBankRecords(document: BudgetDocument, data: AccountData, by: string, now: Date, named?: readonly NamedMove[]): BudgetDocument {
  const applied = applyBank(document, data, localDate(now), named)
  if (applied === document) return document
  const row = <T extends { id: string }>(record: T): T => isFromBank(record) ? { ...record, id: keptId(record.id) } : record
  const ticks = (from: Ticks): Ticks => Object.fromEntries(Object.entries(from).map(([key, tick]) => [key, isFromBank(tick) ? { ...tick, by } : tick]))
  const entries = <T extends Entries>(from: T): T => Object.fromEntries(Object.entries(from).map(([id, entry]) => {
    const next = { ...entry }
    if (entry.movedOut) next.movedOut = entry.movedOut.map(moved => { const own = { ...moved }; if (isFromBank(moved)) delete own.id; return own })
    if (entry.checkedBalance && isFromBank(entry.checkedBalance)) { next.checkedBalance = { ...entry.checkedBalance, by }; delete next.checkedBalance.confirmedAt }
    return [id, next]
  })) as T
  const { movedAhead, ...card } = applied.card!
  void movedAhead
  return {
    ...applied,
    ...applied.ticks ? { ticks: Object.fromEntries(Object.entries(applied.ticks).map(([month, steps]) => [month, ticks(steps)])) } : {},
    card: {
      ...card,
      ...card.moves ? { moves: card.moves.map(move => isFromBank(move) ? { ...row(move), by } : move) } : {},
      ...card.potMoves ? { potMoves: card.potMoves.map(row) } : {},
      statements: Object.fromEntries(Object.entries(card.statements).map(([key, record]) => [key, record.ticks ? { ...record, ticks: ticks(record.ticks) } : record])),
      pots: entries(card.pots), ...card.accounts ? { accounts: entries(card.accounts) } : {},
    },
  }
}
