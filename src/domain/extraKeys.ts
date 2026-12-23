import type { StepTick } from './transferTicks'

/**
 * Tick keys for the moves pay above, or below, the amount someone lives on needs. They follow the ordinary keys' form,
 * with `extra` where the pot or account would be, so one never stands for a planned move into the same pot.
 */
export const extraKey = {
  /** Sent from where the pay lands to the account that holds the pots, and back again. */
  out: (personId: string, accountId: string) => `${personId}:fund:extra:out:${accountId}`,
  back: (personId: string, accountId: string) => `${personId}:fund:extra:back:${accountId}`,
  goal: (personId: string, potId: string) => `${personId}:move:extra:goal:${potId}`,
  rest: (personId: string, potId: string) => `${personId}:move:extra:rest:${potId}`,
  /** Out of the pot for the rest, to make pay up. */
  topUp: (personId: string, potId: string) => `${personId}:move:extra:back:${potId}`,
}

/** Whether a tick moved money into this pot (1), out of it (−1) or neither (0). */
export function extraSign(key: string, potId: string): -1 | 0 | 1 {
  return key.endsWith(`:move:extra:goal:${potId}`) || key.endsWith(`:move:extra:rest:${potId}`) ? 1 : key.endsWith(`:move:extra:back:${potId}`) ? -1 : 0
}

/** Which way a person's extra move went, by its key: the kind and the pot or account. */
export function extraMove(key: string, personId: string): { kind: 'out' | 'back' | 'goal' | 'rest' | 'topUp'; id: string } | undefined {
  const [, step, way, id] = key.startsWith(`${personId}:`) ? /^:(fund|move):extra:(out|back|goal|rest):(.+)$/s.exec(key.slice(personId.length)) ?? [] : []
  return way && id ? { kind: step === 'move' && way === 'back' ? 'topUp' : way as 'out' | 'back' | 'goal' | 'rest', id } : undefined
}

export type ExtraPot = { personId: string; way: 'goal' | 'rest' | 'back'; potId: string }
/** The person, way and pot of a move into or out of a pot. Nothing for any other step. */
export function extraPot(key: string): ExtraPot | undefined {
  const [, personId, way, potId] = /^([^:]+):move:extra:(goal|rest|back):(.+)$/s.exec(key) ?? []
  return personId && potId ? { personId, way: way as ExtraPot['way'], potId } : undefined
}

/** A tick's money by when each part went, so a pot checked between two parts counts only what came after. */
export function extraParts(tick: StepTick): Array<{ at: string; pence: number }> {
  // The database takes any `earlier`, so one that can't be read counts as none.
  const saved: unknown = tick.earlier
  const earlier = Array.isArray(saved) && saved.every(part => !!part && Number.isSafeInteger(part.amountPence) && typeof part.at === 'string') ? tick.earlier! : []
  return [...earlier.map(part => ({ at: part.at, pence: part.amountPence })), { at: tick.at, pence: tick.amountPence - earlier.reduce((sum, part) => sum + part.amountPence, 0) }]
}
