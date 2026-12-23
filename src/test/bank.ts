import type { AccountData, BankReading } from '../domain/accountData'

/** A made-up bank's reading. `trueAt` is when the balance last changed. */
export const reading = (pence: number, confirmedAt: string, trueAt = confirmedAt): Omit<BankReading, 'sourceId'> => ({ pence, trueAt, confirmedAt })

/** Pots linked to a made-up bank, each with its reading, or linked with none yet. */
export const linked = (readings: Record<string, Omit<BankReading, 'sourceId'> | undefined>): AccountData => ({
  links: Object.keys(readings).map(potId => ({ potId, provider: 'made-up', sourceId: `source-${potId}`, countsFrom: '2026-11-01T09:00:00.000Z', movedBeforePence: 0, heldAtStartPence: 0, unexplainedPence: 0 })),
  readings: Object.entries(readings).flatMap(([potId, row]) => row ? [{ sourceId: `source-${potId}`, ...row }] : []),
  moves: [],
})
