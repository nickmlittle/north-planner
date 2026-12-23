import type { AccountData, BankMove, BankReading } from '../domain/accountData'
import { listMoves, type NamedMove } from '../domain/bankMoveNames'
import type { BudgetDocument } from '../domain/budgetDocument'

/** A made-up bank's reading. `trueAt` is when the balance last changed. */
export const reading = (pence: number, confirmedAt: string, trueAt = confirmedAt): Omit<BankReading, 'sourceId'> => ({ pence, trueAt, confirmedAt })

/** Pots linked to a made-up bank, each with its reading, or linked with none yet. */
export const linked = (readings: Record<string, Omit<BankReading, 'sourceId'> | undefined>): AccountData => ({
  links: Object.keys(readings).map(potId => ({ potId, provider: 'made-up', sourceId: `source-${potId}`, countsFrom: '2026-11-01T09:00:00.000Z', movedBeforePence: 0, heldAtStartPence: 0, unexplainedPence: 0 })),
  readings: Object.entries(readings).flatMap(([potId, row]) => row ? [{ sourceId: `source-${potId}`, ...row }] : []),
  moves: [],
})

/** One change to a linked pot at the made-up bank: positive into it. `id` is its ID there. */
export const bankMove = (id: string, potId: string, pence: number, at: string, more: Partial<BankMove> = {}): BankMove => ({ sourceAccountId: 'account', providerId: id, sourcePotId: `source-${potId}`, pence, at, label: 'person', fromOtherAccount: false, ...more })

/** Both halves of a transfer between two linked pots. */
export const bankPair = (id: string, from: string, to: string, pence: number, at: string): BankMove[] => [bankMove(`${id}-out`, from, -pence, at, { pairId: id }), bankMove(`${id}-in`, to, pence, at, { pairId: id })]

/** The bank's moves with what each one was, by key, in place of the rules. */
export const named = (document: BudgetDocument, data: AccountData, names: Record<string, Pick<NamedMove, 'name' | 'planned' | 'answer'>>): NamedMove[] => listMoves(document, data).map(move => ({ ...move, ...names[move.key] }))

/** What the bank still shows once these pots' links have ended. Of a transfer between two pots, the half on one still linked stays. */
export function without(data: AccountData, pots: readonly string[]): AccountData {
  const links = data.links.filter(link => !pots.includes(link.potId)), ids = new Set(links.map(link => link.sourceId))
  return { links, readings: data.readings.filter(row => ids.has(row.sourceId)), moves: data.moves.filter(row => ids.has(row.sourcePotId)) }
}
