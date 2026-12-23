import type { BudgetDocument } from './budgetDocument'
import { cardTracker, localDate, monthOf, parseStatementKey, shiftMonth, type CardTracker, type PotCheck } from './cardTracker'
import { billsBeforePayday, monthBills } from './recurringBills'
import { SETTLE_PAY_KEY, settleIntoKey, settleOutKey, statementShares, statementTransactions } from './cardStatements'
import { dismissedByTransaction, moveTotal, usesSetAside } from './setAside'
import { isMainPot, type BudgetDestination, type MonthlyBudget } from './monthlyBudget'
import { extraParts, extraSign } from './extraKeys'
import { heldOut } from './expectingBack'
import { frontOf, frontPence, frontedRows, paidBackBy, paidBackInto } from './fronts'

/**
 * Every pot's balance, worked out: the balance last checked against the bank,
 * plus every move North knows about since. Card spend doesn't touch a pot until its money moves (to the Amex
 * pot, or at settle up), so what's free is the balance less the spend still waiting to move. Bills North assumes
 * are paid leave the pot on their day; the ones still due before the next payday aren't free either.
 */

export type BalanceFlow = 'payday' | 'bills' | 'covers' | 'moved-out' | 'settled' | 'set-aside' | 'paid' | 'gap' | 'front' | 'paid-back' | 'moved-between'
export type FlowEntry = { at: string; pence: number; flow: BalanceFlow }
export type WaitingShare = { statementKey: string; closeDate: string; pence: number }

export type PotBalance = {
  potId: string
  checked?: PotCheck
  /** Money in (+) and out (−) since the check, by what moved it; flows with nothing in them are left out. */
  since: Array<{ flow: BalanceFlow; pence: number }>
  /** Checked + everything since; absent until the balance has been checked. */
  balancePence?: number
  /** Card spend on the pot that hasn't moved out of it yet (to the Amex pot or at settle up), per statement. */
  waiting: WaitingShare[]
  waitingPence: number
  /** Bills still to leave the pot itself before the next payday's money lands (due, not on a tracked card). */
  billsDuePence: number
  /** Balance − waiting − bills due. */
  freePence?: number
  /** The card's set-aside pot (the Amex pot): it holds money for the bill, so nothing waits on it. */
  setAside: boolean
}

const FLOW_ORDER: BalanceFlow[] = ['payday', 'bills', 'covers', 'moved-out', 'settled', 'set-aside', 'paid', 'front', 'paid-back', 'gap', 'moved-between']

/** The card whose set-aside pot this is, if any. */
const setAsideCardFor = (tracker: Pick<CardTracker, 'cards'>, potId: string) => tracker.cards.find(card => card.setAside?.potId === potId)

/**
 * Whether a destination is this pot: its own, or for a pot flagged as its account's main balance, the account itself
 * (one balance, so what moves in or out of the account moves in or out of the pot).
 */
export function isPotHere(budget: Pick<MonthlyBudget, 'pots'>, potId: string): (destination: BudgetDestination) => boolean {
  const accountId = budget.pots.find(pot => pot.id === potId)?.main ? budget.pots.find(pot => pot.id === potId)!.accountId : undefined
  return destination => destination.kind === 'pot' ? destination.potId === potId : accountId !== undefined && destination.accountId === accountId
}

/**
 * A pot's last check: read it here, not from where it's kept. A main pot's is kept as its account's main balance check. If
 * it also has one of its own, from before it was flagged, the newer counts; the account's does when both have the same time.
 */
export function checkedOf(document: Pick<BudgetDocument, 'budget' | 'card'>, potId: string): PotCheck | undefined {
  const tracker = cardTracker(document)
  const pot = document.budget.pots.find(row => row.id === potId)
  const own = tracker.pots[potId]?.checkedBalance
  const main = pot?.main ? tracker.accounts?.[pot.accountId]?.checkedBalance : undefined
  return main && !(own && own.at > main.at) ? main : own
}

/** Local midnight at the start of a date, as an ISO string: when an assumed bill leaves the pot. */
export function startOfDay(date: string): string {
  return new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))).toISOString()
}

/**
 * Every move in or out of a pot that North knows about: payday Move ticks, the bills it assumes went out (from
 * `fromMonth` to today, at the start of each bill's day), stored Close records' covers into it or out of it, money
 * moved out of what it carried over, settle-up Out of / Into ticks, moves to the Amex pot (out of a spending pot, into the Amex pot),
 * paying the card from the Amex pot (less what the buffer covered for rows waiting), covering waiting rows out of a source
 * pot at Pay and the moves that pay it back once they're sorted, and evening the Amex pot up after a check (extra out to the buffer, or a top-up).
 */
export function potFlows(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, potId: string, today: string = localDate(), fromMonth: string = monthOf(today)): FlowEntry[] {
  const tracker = cardTracker(document)
  const here = isPotHere(document.budget, potId)
  const flows: FlowEntry[] = []
  for (let month = fromMonth; month <= monthOf(today); month = shiftMonth(month, 1)) {
    for (const bill of monthBills(document, month, today)) if (bill.state === 'paid' && !bill.tracked && !bill.payment && bill.destination.kind === 'pot' && bill.destination.potId === potId) flows.push({ at: startOfDay(bill.date), pence: -bill.amountPence, flow: 'bills' })
  }
  for (const payment of tracker.billPayments ?? []) if (!payment.inBalance && here(payment.source)) flows.push({ at: payment.at, pence: -payment.pence, flow: 'bills' })
  for (const steps of Object.values(document.ticks ?? {})) for (const [key, tick] of Object.entries(steps)) {
    if (key.endsWith(`:move:${potId}`)) flows.push({ at: tick.at, pence: tick.amountPence, flow: 'payday' })
    const sign = extraSign(key, potId)
    if (sign) for (const part of extraParts(tick)) flows.push({ at: part.at, pence: sign * part.pence, flow: 'payday' })
  }
  for (const month of Object.values(tracker.months)) for (const cover of month.covers ?? []) {
    // A stored Close record's cover steps are keyed `cover:<potId>`.
    const tick = month.coverTicks?.[`cover:${cover.potId}`]
    if (!tick || cover.source.kind === 'next-month') continue
    if (cover.potId === potId) flows.push({ at: tick.at, pence: tick.amountPence, flow: 'covers' })
    if (here(cover.source)) flows.push({ at: tick.at, pence: -tick.amountPence, flow: 'covers' })
  }
  for (const row of tracker.pots[potId]?.movedOut ?? []) flows.push({ at: row.at, pence: -row.pence, flow: 'moved-out' })
  const card = setAsideCardFor(tracker, potId)
  for (const [key, statement] of Object.entries(tracker.statements)) {
    const out = statement.ticks?.[settleOutKey(potId)], into = statement.ticks?.[settleIntoKey(potId)]
    if (out) flows.push({ at: out.at, pence: -out.amountPence, flow: 'settled' })
    if (into) flows.push({ at: into.at, pence: into.amountPence, flow: 'settled' })
    const pay = statement.ticks?.[SETTLE_PAY_KEY]
    if (card && pay && statement.cardId === card.id && usesSetAside(card, key)) flows.push({ at: pay.at, pence: -(pay.amountPence - frontPence(frontOf(tracker, key))), flow: 'paid' })
  }
  for (const front of tracker.fronts ?? []) if (here(front.source)) flows.push({ at: front.at, pence: -frontPence(front), flow: 'front' })
  for (const row of [{ kind: 'pot', potId } as const, ...isMainPot(document.budget, potId) ? [{ kind: 'account', accountId: document.budget.pots.find(pot => pot.id === potId)!.accountId } as const] : []].flatMap(destination => paidBackInto(tracker, destination))) flows.push({ at: row.at, pence: row.pence, flow: 'paid-back' })
  for (const move of tracker.potMoves ?? []) {
    if (here(move.to)) flows.push({ at: move.at, pence: move.pence, flow: 'moved-between' })
    if (here(move.from)) flows.push({ at: move.at, pence: -move.pence, flow: 'moved-between' })
  }
  for (const move of tracker.moves ?? []) {
    const moveCard = tracker.cards.find(row => row.id === move.cardId)
    if (moveCard?.setAside?.potId === potId) { const total = moveTotal(move, potId, tracker); if (total) flows.push({ at: move.at, pence: total, flow: 'set-aside' }); continue }
    const out = move.transactions.flatMap(row => row.lines).filter(line => here(line.destination)).reduce((sum, line) => sum + line.amountPence, 0)
    if (out) flows.push({ at: move.at, pence: -out, flow: 'set-aside' })
  }
  for (const gap of tracker.gapMoves ?? []) {
    if (tracker.cards.find(row => row.id === gap.cardId)?.setAside?.potId === potId) flows.push({ at: gap.at, pence: -gap.pence, flow: 'gap' })
    else if (here(gap.destination)) flows.push({ at: gap.at, pence: gap.pence, flow: 'gap' })
  }
  return flows
}

/**
 * Card spend on a pot still to move out of it, per statement: its share, less settle-up ticks, moves to the Amex pot and
 * what was covered another way.
 * Held money (expecting back) isn't waiting: it stays in the pot until its bill closes.
 */
function waitingShares(document: Pick<BudgetDocument, 'budget' | 'card'>, potId: string, today: string = localDate(), here: (destination: BudgetDestination) => boolean = destination => destination.kind === 'pot' && destination.potId === potId): WaitingShare[] {
  const tracker = cardTracker(document)
  const held = heldOut(tracker, today)
  const movedByTransaction = new Map<string, number>()
  for (const move of tracker.moves ?? []) for (const row of move.transactions) for (const line of row.lines) if (here(line.destination)) movedByTransaction.set(row.transactionId, (movedByTransaction.get(row.transactionId) ?? 0) + line.amountPence)
  for (const [id, totals] of dismissedByTransaction(document, today)) for (const row of totals.values()) if (here(row.destination)) movedByTransaction.set(id, (movedByTransaction.get(id) ?? 0) + row.pence)
  const keys = new Set(tracker.transactions.filter(row => row.sort?.lines.some(line => here(line.destination)) || movedByTransaction.has(row.id)).map(row => row.statementKey))
  const waiting: WaitingShare[] = []
  for (const statementKey of [...keys].sort()) {
    const share = statementShares(tracker, statementKey, held).get(`pot:${potId}`)?.pence ?? 0
    const ticks = tracker.statements[statementKey]?.ticks
    const settled = (ticks?.[settleOutKey(potId)]?.amountPence ?? 0) - (ticks?.[settleIntoKey(potId)]?.amountPence ?? 0)
    const moved = statementTransactions(tracker, statementKey).reduce((sum, row) => sum + (movedByTransaction.get(row.id) ?? 0), 0)
    const pence = share - settled - moved
    if (pence !== 0) waiting.push({ statementKey, closeDate: parseStatementKey(statementKey)?.closeDate ?? '', pence })
  }
  return waiting
}

/**
 * A pot's balance: checked + every move since, and what's free once the spend waiting to move and this month's
 * bills still due are taken off.
 */
export function potBalance(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, potId: string, today: string = localDate()): PotBalance {
  const tracker = cardTracker(document)
  const checked = checkedOf(document, potId)
  const setAside = !!setAsideCardFor(tracker, potId)
  const totals = new Map<BalanceFlow, number>()
  // Bills from the month of the check: a bill on the check's own day went out before it (direct debits leave early).
  if (checked) for (const entry of potFlows(document, potId, today, monthOf(localDate(new Date(checked.at))))) if (entry.at > checked.at) totals.set(entry.flow, (totals.get(entry.flow) ?? 0) + entry.pence)
  const since = FLOW_ORDER.filter(flow => totals.get(flow)).map(flow => ({ flow, pence: totals.get(flow)! }))
  const waiting = setAside ? [] : waitingShares(document, potId, today, isPotHere(document.budget, potId))
  const waitingPence = waiting.reduce((sum, row) => sum + row.pence, 0)
  // Spare runs to the next payday, not the month's end.
  const billsDuePence = billsBeforePayday(document, potId, today).pence
  const balancePence = checked ? checked.pence + since.reduce((sum, row) => sum + row.pence, 0) : undefined
  return { potId, ...checked ? { checked, balancePence, freePence: balancePence! - waitingPence - billsDuePence } : {}, since, waiting, waitingPence, billsDuePence, setAside }
}

/**
 * Record what's in the pot now (Check pots). `why` is Explain: the figure differs from North's
 * and that's explained, so the check counts as matching; `by` is who checked; `short` is the gap, kept only when it was
 * spent outside the Amex.
 */
export function checkPotBalance<T extends Pick<BudgetDocument, 'budget' | 'card'>>(document: T, potId: string, pence: number, now: Date, why?: Pick<PotCheck, 'reason' | 'note' | 'by' | 'short'>): T {
  const tracker = cardTracker(document)
  const checkedBalance: PotCheck = { pence, at: now.toISOString(), ...why?.reason ? { reason: why.reason } : {}, ...why?.reason && why.note?.trim() ? { note: why.note.trim() } : {}, ...why?.by ? { by: why.by } : {}, ...why?.reason === 'spent-outside' && why.short ? { short: why.short } : {} }
  const main = document.budget.pots.find(pot => pot.id === potId && pot.main)
  if (main) return { ...document, card: { ...tracker, accounts: { ...tracker.accounts, [main.accountId]: { ...tracker.accounts?.[main.accountId], checkedBalance } } } }
  return { ...document, card: { ...tracker, pots: { ...tracker.pots, [potId]: { ...tracker.pots[potId], checkedBalance } } } }
}

/** Money moved out of what a pot carried over. */
export function addMovedOut<T extends Pick<BudgetDocument, 'card'>>(document: T, potId: string, row: { pence: number; at: string; id?: string }): T {
  const tracker = cardTracker(document), pot = tracker.pots[potId]
  return { ...document, card: { ...tracker, pots: { ...tracker.pots, [potId]: { ...pot, movedOut: [...pot?.movedOut ?? [], row] } } } }
}

/** Check several pots at once: pot id → pence. */
export function checkPotBalances<T extends Pick<BudgetDocument, 'budget' | 'card'>>(document: T, balances: ReadonlyMap<string, number>, now: Date): T {
  let next = document
  for (const [potId, pence] of balances) next = checkPotBalance(next, potId, pence, now)
  return next
}

export type SetAsideStatement = {
  statementKey: string
  closeDate: string
  /** What the statement will cost: Σ its purchases and refunds. */
  totalPence: number
  /** Moved to the pot for its transactions (lines sorted to the pot itself count as there already). */
  movedPence: number
  /** Total − moved: sorted or not, still to go into the pot. */
  toMovePence: number
  /** Paid to the card from the pot: its Pay tick, less what the buffer covered for rows waiting. */
  paidPence: number
}

/** The statements paid from a card's set-aside pot, newest first: what each costs, what's in the pot for it, and what's paid. */
export function setAsideStatements(document: Pick<BudgetDocument, 'card'>, cardId: string): SetAsideStatement[] {
  const tracker = cardTracker(document)
  const card = tracker.cards.find(row => row.id === cardId)
  if (!card?.setAside) return []
  const moved = new Map<string, number>()
  const fronted = frontedRows(tracker)
  // Rows paying the buffer back moved their money to the Front's source, not into the pot.
  for (const move of tracker.moves ?? []) if (move.cardId === cardId) for (const row of move.transactions) if (!paidBackBy(fronted, row.transactionId, move.at)) moved.set(row.transactionId, (moved.get(row.transactionId) ?? 0) + row.lines.reduce((sum, line) => sum + line.amountPence, 0))
  const keys = new Set([...tracker.transactions.filter(row => row.cardId === cardId).map(row => row.statementKey), ...Object.keys(tracker.statements).filter(key => tracker.statements[key]!.cardId === cardId)])
  return [...keys].filter(key => usesSetAside(card, key)).sort().reverse().map(statementKey => {
    const rows = statementTransactions(tracker, statementKey).filter(row => row.kind !== 'payment')
    const totalPence = rows.reduce((sum, row) => sum + row.amountPence, 0)
    const movedPence = rows.reduce((sum, row) => sum + (moved.get(row.id) ?? 0), 0)
    return { statementKey, closeDate: parseStatementKey(statementKey)?.closeDate ?? '', totalPence, movedPence, toMovePence: totalPence - movedPence, paidPence: (tracker.statements[statementKey]?.ticks?.[SETTLE_PAY_KEY]?.amountPence ?? 0) - frontPence(frontOf(tracker, statementKey)) }
  })
}
