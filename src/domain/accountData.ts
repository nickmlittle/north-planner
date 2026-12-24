import type { MoveAnswer } from './bankMoveAnswers'
import type { BudgetDocument } from './budgetDocument'

/**
 * What North has from the bank for one household: which pots are linked, what each held, and the moves between them.
 * Plain arrays and records, so it can be stored and compared as JSON. Money rules read it only through `applyBank`.
 */

/** A pot linked to one at the bank. A main pot is linked to its account there. */
export type PotLink = {
  potId: string
  provider: string
  sourceId: string
  /** ISO: the bank's moves count from here. */
  countsFrom: string
  /** From before then, agreed when it was linked: already moved for purchases, held in the card's pot, and not explained. */
  movedBeforePence: number
  heldAtStartPence: number
  unexplainedPence: number
  /** Some of its moves couldn't be read back, so it can't be known what's missing. */
  hasGap?: true
  /** Payday steps ticked by hand before then that setup was told not to go by. The bank's moves say instead. */
  uncountedTicks?: UncountedTick[]
  /** ISO: it was closed at the bank, as last seen then. Its last reading, from before, is kept. */
  closedAt?: string
}
export type UncountedTick = { month: string; stepKey: string }

/** `trueAt` is when the balance last changed; `confirmedAt` is when the bank last gave it. */
export type BankReading = { sourceId: string; pence: number; trueAt: string; confirmedAt: string }

/** `pence` is the change to the pot: positive into it. `pairId` joins the two halves of a pot-to-pot transfer. */
export type BankMove = {
  sourceAccountId: string
  providerId: string
  sourcePotId: string
  pence: number
  at: string
  label: 'person' | 'round-up' | 'bill' | 'salary-sorter' | 'other'
  pairId?: string
  /** Money that came into the pot from another account, not from this account's main balance. */
  fromOtherAccount: boolean
  /** The adult who sent it, by person ID. */
  sentBy?: string
  /** The same amount had just come into the main balance from another account, and who paid it, when that's known. */
  afterPaymentIn?: boolean
  paymentInBy?: string
  /** North made it, between this pot and its account's main balance. */
  byNorth?: true
  /** North took it out for another pot, and the bank doesn't show it arriving. */
  northHalf?: true
  /** The payday step someone pressed for it to make. */
  madeFor?: MoveAnswer
  /** From before `countsFrom`, and agreed when the pot was linked. */
  accepted?: MoveAnswer | true
}

export type AccountData = { links: PotLink[]; readings: BankReading[]; moves: BankMove[] }

/** North made it. The server names the two halves of one between pots after the move it saved. */
export const isByNorth = (move: Pick<BankMove, 'byNorth' | 'northHalf' | 'pairId'>): boolean => !!move.byNorth || !!move.northHalf || !!move.pairId?.startsWith('north-')

export const NO_ACCOUNT_DATA: AccountData = { links: [], readings: [], moves: [] }

export const linkOf = (data: AccountData, potId: string): PotLink | undefined => data.links.find(link => link.potId === potId)

const lastReading = (data: AccountData, { sourceId }: PotLink): BankReading | undefined => data.readings.filter(row => row.sourceId === sourceId)
  .reduce<BankReading | undefined>((latest, row) => latest && Date.parse(latest.confirmedAt) >= Date.parse(row.confirmedAt) ? latest : row, undefined)

/** A linked pot's latest reading. One closed at the bank holds nothing: what it held is wherever the bank put it. */
export function readingOf(data: AccountData, potId: string): BankReading | undefined {
  const link = linkOf(data, potId)
  if (!link?.closedAt) return link && lastReading(data, link)
  return { sourceId: link.sourceId, pence: 0, trueAt: link.closedAt, confirmedAt: link.closedAt }
}

/**
 * The move that emptied a pot as it was closed, which nobody made for a reason of its own: the last money out since the
 * bank last gave a balance. A pot that was empty by then had none, and a bill the bank names is a bill.
 */
export function closingMove(data: AccountData, link: PotLink): BankMove | undefined {
  const last = link.closedAt ? lastReading(data, link) : undefined
  if (!last) return undefined
  const since = data.moves.filter(move => move.sourcePotId === link.sourceId && Date.parse(move.at) > Date.parse(last.confirmedAt)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const out = since.at(-1)
  return out && out.pence < 0 && !out.pairId && out.label !== 'bill' && last.pence + since.reduce((sum, move) => sum + move.pence, 0) === 0 ? out : undefined
}

/** The adults whose own accounts have a linked pot, each with those accounts. */
export function linkedAdults(document: BudgetDocument, data: AccountData): Map<string, string[]> {
  const adults = new Map<string, string[]>()
  for (const pot of document.budget.pots) {
    const owners = document.budget.accounts.find(account => account.id === pot.accountId)?.ownerPersonIds ?? []
    if (owners.length !== 1 || !linkOf(data, pot.id)) continue
    adults.set(owners[0]!, [...new Set([...adults.get(owners[0]!) ?? [], pot.accountId])])
  }
  return adults
}

/**
 * The budget without the ticks setup was told not to go by, for the pots in `usable`. They're noted, so `withoutBank` can put
 * them back. One made since the pot was linked is a person's later word, and stands. The same object comes back when there are none.
 */
export function withoutUncounted(document: BudgetDocument, data: AccountData, usable?: ReadonlySet<string>): BudgetDocument {
  const off = data.links.filter(link => !usable || usable.has(link.potId)).flatMap(link => (link.uncountedTicks ?? []).filter(({ month, stepKey }) => {
    const tick = document.ticks?.[month]?.[stepKey]
    return !!tick && Date.parse(tick.at) < Date.parse(link.countsFrom)
  }))
  if (!off.length) return document
  const ticks = { ...document.ticks }
  for (const { month, stepKey } of off) { const steps = { ...ticks[month] }; delete steps[stepKey]; ticks[month] = steps }
  return { ...document, ticks, uncountedTicks: [...document.uncountedTicks ?? [], ...off] }
}
