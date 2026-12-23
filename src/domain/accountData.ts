import type { MoveAnswer } from './bankMoveNames'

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
}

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
  /** From before `countsFrom`, and agreed when the pot was linked. */
  accepted?: MoveAnswer | true
}

export type AccountData = { links: PotLink[]; readings: BankReading[]; moves: BankMove[] }

export const NO_ACCOUNT_DATA: AccountData = { links: [], readings: [], moves: [] }

export const linkOf = (data: AccountData, potId: string): PotLink | undefined => data.links.find(link => link.potId === potId)

/** A linked pot's latest reading. */
export function readingOf(data: AccountData, potId: string): BankReading | undefined {
  const link = linkOf(data, potId)
  return link && data.readings.filter(row => row.sourceId === link.sourceId)
    .reduce<BankReading | undefined>((latest, row) => latest && Date.parse(latest.confirmedAt) >= Date.parse(row.confirmedAt) ? latest : row, undefined)
}
