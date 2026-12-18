import type { BudgetDocument } from './budgetDocument'
import { bufferOf, cardTracker, localDate, sameDestination, type CardTracker } from './cardTracker'
import { checkPotBalance, potBalance } from './potBalances'
import { frontPence, paidBackInto } from './fronts'
import { mainPotOf, type BudgetDestination } from './monthlyBudget'

/**
 * Balance of the configured buffer, including recorded covers and gap moves.
 * It's checked against the bank like a pot. A buffer pot is just a pot, so its check and worked-out balance are the pot's.
 * A buffer that is an account's main balance keeps its own check in `CardTracker.accounts`, and North works it out from
 * there: the covers ticked since, the Amex pot's extra and top-ups since, what it covered for waiting rows at Pay, and what
 * has paid it back since.
 */
export type BufferBalance = {
  destination: BudgetDestination
  checked?: { pence: number; at: string }
  /** Checked + the covers and gap moves since; absent until the buffer has been checked. */
  balancePence?: number
}

/** The first card's buffer, with what it holds as far as North knows. Absent without a card. */
export function bufferBalance(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, today: string = localDate()): BufferBalance | undefined {
  const tracker = cardTracker(document)
  const card = tracker.cards[0]
  if (!card) return undefined
  const destination = bufferOf(card)
  const main = destination.kind === 'account' ? mainPotOf(document.budget, destination.accountId) : undefined
  if (destination.kind === 'pot' || main) {
    const potId = destination.kind === 'pot' ? destination.potId : main!.id
    const balance = potBalance(document, potId, today)
    return { destination, ...balance.checked ? { checked: balance.checked, balancePence: balance.balancePence! } : {} }
  }
  const checked = tracker.accounts?.[destination.accountId]?.checkedBalance
  if (!checked) return { destination }
  return { destination, checked, balancePence: accountBalance(document, destination.accountId)! }
}

/** An account's main balance as far as North knows: its last check and what has moved since. */
export function accountBalance(document: Pick<BudgetDocument, 'card'>, accountId: string): number | undefined {
  const tracker = cardTracker(document)
  const checked = tracker.accounts?.[accountId]?.checkedBalance
  return checked && checked.pence + movesSince(tracker, { kind: 'account', accountId }, checked.at)
}

/**
 * What moved through the buffer after `at`: covers ticked out of it (−), the Amex pot's extra (+) or top-ups (−), waiting
 * rows it covered at Pay (−), and their pots paying it back once they're sorted (+).
 */
function movesSince(tracker: CardTracker, buffer: BudgetDestination, at: string): number {
  let pence = 0
  for (const month of Object.values(tracker.months)) for (const cover of month.covers ?? []) {
    const tick = month.coverTicks?.[`cover:${cover.potId}`]
    if (tick && tick.at > at && cover.source.kind !== 'next-month' && sameDestination(cover.source, buffer)) pence -= tick.amountPence
  }
  for (const gap of tracker.gapMoves ?? []) if (gap.at > at && sameDestination(gap.destination, buffer)) pence += gap.pence
  for (const move of tracker.potMoves ?? []) if (move.at > at) pence += (sameDestination(move.to, buffer) ? move.pence : 0) - (sameDestination(move.from, buffer) ? move.pence : 0)
  for (const payment of tracker.billPayments ?? []) if (!payment.inBalance && payment.at > at && sameDestination(payment.source, buffer)) pence -= payment.pence
  for (const front of tracker.fronts ?? []) if (front.at > at && sameDestination(front.source, buffer)) pence -= frontPence(front)
  for (const row of paidBackInto(tracker, buffer, at)) pence += row.pence
  return pence
}

/** Record what the buffer shows in the bank now. */
export function checkBuffer<T extends Pick<BudgetDocument, 'budget' | 'card'>>(document: T, destination: BudgetDestination, pence: number, now: Date): T {
  if (destination.kind === 'pot') return checkPotBalance(document, destination.potId, pence, now)
  const main = mainPotOf(document.budget, destination.accountId)
  if (main) return checkPotBalance(document, main.id, pence, now)
  const tracker = cardTracker(document)
  return { ...document, card: { ...tracker, accounts: { ...tracker.accounts, [destination.accountId]: { ...tracker.accounts?.[destination.accountId], checkedBalance: { pence, at: now.toISOString() } } } } }
}
