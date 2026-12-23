import { linkOf, readingOf, type AccountData } from './accountData'
import type { BudgetDocument } from './budgetDocument'
import { cardTracker, emptyCardTracker, localDate, monthOf, type CardTracker, type PotCheck } from './cardTracker'
import { potFlows } from './potBalances'

/**
 * What the bank says, as the records North already keeps. `applyBank` adds them to the budget in memory, so every money
 * rule reads them like a person's own, and `withoutBank` takes them off again before anything is saved.
 */

/** Starts the `id` or `by` of every record made here; the provider follows. */
export const BANK_MARK = 'bank:'

export const isFromBank = (record: { id?: string; by?: string }): boolean => !!record.id?.startsWith(BANK_MARK) || !!record.by?.startsWith(BANK_MARK)

/** Where a pot's check is kept: with its account when it's the main balance, otherwise with the pot. `checkedOf` reads it. */
function withCheck(card: CardTracker, pot: BudgetDocument['budget']['pots'][number], checkedBalance: PotCheck): CardTracker {
  return pot.main
    ? { ...card, accounts: { ...card.accounts, [pot.accountId]: { ...card.accounts?.[pot.accountId], checkedBalance } } }
    : { ...card, pots: { ...card.pots, [pot.id]: { ...card.pots[pot.id], checkedBalance } } }
}

/**
 * The budget with each linked pot checked at the bank's latest reading. The reading is the balance: the check is dated no
 * earlier than anything recorded for the pot, so nothing is added to it or taken off. `confirmedAt` keeps the reading's
 * own time. On a day before the reading, the pot stays as saved. The same object comes back when there's nothing to add.
 */
export function applyBank(document: BudgetDocument, data: AccountData, today: string): BudgetDocument {
  let card = cardTracker(document), changed = false
  for (const pot of document.budget.pots) {
    const link = linkOf(data, pot.id), reading = readingOf(data, pot.id)
    if (!link || !reading) continue
    // Times are compared as text, so the bank's has to be in the form North's own records use.
    const confirmed = new Date(reading.confirmedAt), confirmedAt = confirmed.toISOString(), day = localDate(confirmed)
    if (today < day) continue
    // Bills from the reading's own month: one from last month would otherwise have those since taken off it.
    const recorded = potFlows(document, pot.id, today, monthOf(day)).map(flow => flow.at)
    // A main pot's own check, from before it was flagged, counts when it's newer than its account's.
    const own = card.pots[pot.id]?.checkedBalance
    if (pot.main && own) recorded.push(own.at)
    const at = recorded.reduce((latest, time) => time > latest ? time : latest, confirmedAt)
    card = withCheck(card, pot, { pence: reading.pence, at, by: `${BANK_MARK}${link.provider}`, confirmedAt })
    changed = true
  }
  return changed ? { ...document, card } : document
}

type Checks = Record<string, { checkedBalance?: PotCheck }>

/** The saved checks back in place of the bank's. An entry that held nothing else, and wasn't saved, goes. */
function savedChecks<T extends Checks>(edited: T, saved: Checks | undefined): T {
  const next: Checks = { ...edited }
  for (const [id, entry] of Object.entries(edited)) {
    if (!entry.checkedBalance || !isFromBank(entry.checkedBalance)) continue
    const before = saved?.[id]
    if (before?.checkedBalance) { next[id] = { ...entry, checkedBalance: before.checkedBalance }; continue }
    const rest = { ...entry }
    delete rest.checkedBalance
    if (before || Object.keys(rest).length) next[id] = rest
    else delete next[id]
  }
  return next as T
}

/**
 * An edited budget without the bank's records, ready to save. They're found by their mark alone, and `saved` gives back
 * the checks they stood in for. The same object comes back when nothing is marked.
 */
export function withoutBank(saved: BudgetDocument, edited: BudgetDocument): BudgetDocument {
  const { card } = edited
  if (!card || ![...Object.values(card.pots), ...Object.values(card.accounts ?? {})].some(row => row.checkedBalance && isFromBank(row.checkedBalance))) return edited
  const next: CardTracker = { ...card, pots: savedChecks(card.pots, saved.card?.pots) }
  if (card.accounts) {
    next.accounts = savedChecks(card.accounts, saved.card?.accounts)
    if (!Object.keys(next.accounts).length && !saved.card?.accounts) delete next.accounts
  }
  // A budget with no card section had one only to hold the checks.
  const back: BudgetDocument = { ...edited, card: next }
  if (!saved.card && JSON.stringify(next) === JSON.stringify(emptyCardTracker())) delete back.card
  return back
}
