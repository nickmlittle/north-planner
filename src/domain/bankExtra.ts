import { linkOf, type AccountData } from './accountData'
import { answerMove } from './bankMoveAnswers'
import { nameMoves, type NamedMove } from './bankMoveNames'
import { isFromBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { addDays, localDate } from './cardTracker'
import { extraParts, extraPot } from './extraKeys'
import { extraNeeds } from './liveOn'
import type { StepTick } from './transferTicks'

/**
 * The bank's moves for pay above, or below, the amount someone lives on. What each should come to is `liveOn`'s to say.
 * This counts what the bank has moved towards it, so a move is matched against the same figures the screens ask for.
 */

/** Money the bank agreed had already moved when a pot was linked, and a tick for the same money, are at most this far apart. */
const SAME_MONEY_DAYS = 31

/**
 * What had gone, by a tick made by hand, before its pot was linked: the bank's own moves leave that out, so theirs add to it.
 * Not what they do show, agreed when the pot was linked.
 */
export function goneBefore(tick: StepTick | undefined, key: string, data: AccountData): number {
  const extra = extraPot(key), link = extra && linkOf(data, extra.potId)
  if (!link || !tick || isFromBank(tick)) return 0
  const sign = extra.way === 'back' ? -1 : 1, shown = data.moves.filter(move => move.accepted && move.sourcePotId === link.sourceId && move.pence * sign > 0)
  return extraParts(tick).filter(part => Date.parse(part.at) < Date.parse(link.countsFrom)).reduce((sum, part) => {
    const from = addDays(localDate(new Date(part.at)), -SAME_MONEY_DAYS)
    const same = shown.filter(move => Date.parse(move.at) <= Date.parse(part.at) && localDate(new Date(move.at)) >= from).reduce((pence, move) => pence + Math.abs(move.pence), 0)
    return same >= part.pence ? sum : sum + part.pence
  }, 0)
}

/** What a move counts for towards an extra step: money back the other way takes it off. */
export function towardsExtra(key: string, move: Pick<NamedMove, 'potId' | 'otherPotId' | 'pence'>): number | undefined {
  const extra = extraPot(key)
  if (!extra) return undefined
  return (move.potId !== extra.potId && move.otherPotId === extra.potId ? -move.pence : move.pence) * (extra.way === 'back' ? -1 : 1)
}

export type ExtraLedger = {
  /** Counts money towards a step, by its key. */
  count: (month: string, key: string, pence: number) => void
  /** Still to go into the pot, or less than £0 to come out of it. */
  need: (month: string, personId: string, way: 'goal' | 'rest', potId: string) => number
}

/** What each pot has had and still needs, from the ticks no bank could have made and whatever is counted in since. */
export function extraLedger(document: BudgetDocument, data: AccountData): ExtraLedger {
  const ticks = Object.fromEntries(Object.entries(document.ticks ?? {}).map(([month, steps]) => [month, Object.fromEntries(Object.entries(steps).flatMap(([key, tick]): [string, StepTick][] => {
    const extra = extraPot(key)
    if (!extra || !linkOf(data, extra.potId)) return [[key, tick]]
    const pence = goneBefore(tick, key, data)
    return pence ? [[key, { amountPence: pence, at: tick.at }]] : []
  }))]))
  const known = new Map<string, ReturnType<typeof extraNeeds>>()
  return {
    count: (month, key, pence) => {
      const steps = ticks[month] ??= {}, before = steps[key]
      steps[key] = { amountPence: (before?.amountPence ?? 0) + pence, at: before?.at ?? '' }
      // A goal's months are added up, so what went in one can change another.
      known.clear()
    },
    need: (month, personId, way, potId) => {
      const id = `${month}:${personId}`
      if (!known.has(id)) known.set(id, extraNeeds({ ...document, ticks }, month, personId))
      return known.get(id)?.[way].get(potId) ?? 0
    },
  }
}

/**
 * Says what each of someone's moves for pay above or below a set amount was, from a month on, before how much came in or
 * where it goes changes. They'd be read by the new ones otherwise, and a payday that's finished could ask again.
 */
export function sayExtraMoves(document: BudgetDocument, data: AccountData | undefined, personId: string, from: string): BudgetDocument {
  if (!data?.moves.length) return document
  return nameMoves(document, data).reduce((next, move) => {
    const { name, answer, planned } = move
    return name === 'payday' && !answer && planned && 'stepKey' in planned && planned.month >= from && extraPot(planned.stepKey)?.personId === personId ? answerMove(next, move, planned) : next
  }, document)
}
