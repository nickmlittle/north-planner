import type { AccountData, BankMove, BankReading, PotLink, UncountedTick } from '../accountData'
import { isoTime } from '../bankMoveNames'
import type { MoveAnswer } from '../bankMoveAnswers'
import type { BudgetDocument } from '../budgetDocument'
import { loopMoveRows } from '../cardLoop'
import { addDays, cardTracker } from '../cardTracker'
import type { BudgetPot } from '../monthlyBudget'
import { startOfDay } from '../potBalances'

/**
 * What guided setup works from: everything one connection found, and the answers given so far. Setting up writes nothing to
 * the budget. It ends as links between pots here and pots at the bank, with what was agreed about the time before them.
 */

export type SourceAccount = { id: string; provider: string; kind: 'current' | 'investment'; currency: string; joint: boolean; closed: boolean; northAccountId?: string }
export type SourcePot = { id: string; accountId: string; name?: string; closed: boolean; northPotId?: string }

export type SetupData = {
  /** Whose connection it is, by person ID. */
  adultId: string
  /** When the refresh behind this started, exactly as the server gave it. Every link counts from here. */
  lookedBackAt: string
  /** ISO: the moves go back to here. */
  since: string
  accounts: SourceAccount[]
  pots: SourcePot[]
  readings: BankReading[]
  moves: BankMove[]
  /** What the household has linked already, by either adult. */
  existing: AccountData
}

/** Saved as someone goes, so setup can be closed and opened again, on any device. */
export type SetupDraft = {
  /** By North pot: the bank pot or account someone chose for it, or `null` to go on typing its balance. */
  matches: Record<string, string | null>
  /** By bank pot: the ID its North pot will have, or `null` to leave it out. */
  extras: Record<string, string | null>
  /** By conflict key. A conflict whose facts have changed has a new key, so it's asked again. */
  answers: Record<string, string>
  /** Alike payday moves are asked about one at a time. */
  oneAtATime?: true
  /** The day the first answer was given. */
  startedOn?: string
  /** The step it was left at. */
  reached?: 'match' | 'balances' | 'finish'
}
export const EMPTY_DRAFT: SetupDraft = { matches: {}, extras: {}, answers: {} }

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const entries = <T>(value: unknown, valid: (row: unknown) => row is T): Record<string, T> => record(value) ? Object.fromEntries(Object.entries(value).filter((row): row is [string, T] => valid(row[1]))) : {}
const text = (value: unknown): value is string => typeof value === 'string' && !!value
const textOrNone = (value: unknown): value is string | null => value === null || text(value)

/** A saved draft, without anything that can't be read. */
export function readDraft(value: unknown): SetupDraft {
  if (!record(value)) return EMPTY_DRAFT
  const reached = (['match', 'balances', 'finish'] as const).find(step => step === value.reached)
  return {
    matches: entries(value.matches, textOrNone), extras: entries(value.extras, textOrNone), answers: entries(value.answers, text),
    ...value.oneAtATime === true ? { oneAtATime: true } : {}, ...reached ? { reached } : {},
    ...text(value.startedOn) && /^\d{4}-\d{2}-\d{2}$/.test(value.startedOn) ? { startedOn: value.startedOn } : {},
  }
}

const LOOK_BACK_DAYS = 35, MOST_DAYS = 89

/** How far back setup reads: 35 days, or to the oldest purchase still to move if that's earlier, and never more than 89. */
export function lookBackFrom(document: BudgetDocument, today: string): string {
  const oldest = cardTracker(document).cards.filter(card => card.setAside).flatMap(card => loopMoveRows(document, card.id, today).map(row => row.transaction.date)).sort()[0]
  const usual = addDays(today, -LOOK_BACK_DAYS), most = addDays(today, -MOST_DAYS)
  return startOfDay(oldest && oldest < usual ? oldest < most ? most : oldest : usual)
}

/** A bank pot or account that stands for a North pot once setup finishes. */
export type SetupLink = { potId: string; sourceId: string; kind: 'account' | 'pot'; provider: string; /** The North ID the server links it to: an account's for a main balance. */ northId: string }

/** What setup settles about the time before the links. */
export type Agreed = {
  /** By `moveId`. */
  accepted: Map<string, MoveAnswer | true>
  uncounted: Array<UncountedTick & { potId: string }>
  /** By North pot. */
  movedBefore: Map<string, number>
  heldAtStart?: { potId: string; pence: number }
}
export const nothingAgreed = (): Agreed => ({ accepted: new Map(), uncounted: [], movedBefore: new Map() })
export const moveId = (move: Pick<BankMove, 'sourceAccountId' | 'providerId'>) => JSON.stringify([move.sourceAccountId, move.providerId])

/** What the server will give for the household once setup finishes with these links and answers. The preview is `applyBank` run on it. */
export function dataAfter(setup: SetupData, links: readonly SetupLink[], agreed: Agreed): AccountData {
  const countsFrom = isoTime(setup.lookedBackAt), sources = new Set(links.map(link => link.sourceId))
  // In the order the server gives them: accounts, then pots.
  const place = new Map([...setup.accounts, ...setup.pots].map((row, index) => [row.id, index]))
  const made = [...links].sort((a, b) => place.get(a.sourceId)! - place.get(b.sourceId)!).map((link): PotLink => {
    const uncountedTicks = agreed.uncounted.filter(row => row.potId === link.potId).map(({ month, stepKey }) => ({ month, stepKey }))
    return {
      potId: link.potId, provider: link.provider, sourceId: link.sourceId, countsFrom, movedBeforePence: agreed.movedBefore.get(link.potId) ?? 0,
      heldAtStartPence: agreed.heldAtStart?.potId === link.potId ? agreed.heldAtStart.pence : 0, unexplainedPence: 0, ...uncountedTicks.length ? { uncountedTicks } : {},
    }
  })
  return {
    links: [...setup.existing.links, ...made],
    readings: [...setup.existing.readings, ...setup.readings.filter(row => sources.has(row.sourceId))],
    moves: [...setup.existing.moves, ...setup.moves.filter(move => sources.has(move.sourcePotId)).flatMap((move): BankMove[] => {
      const accepted = agreed.accepted.get(moveId(move))
      return accepted ? [{ ...move, accepted }] : isoTime(move.at) >= countsFrom ? [move] : []
    })],
  }
}

/** Everything the bank showed for these pots, and those linked already, since `since`, as if they had been linked all along, to work out what each move was. */
export function dataThroughout(setup: SetupData, links: readonly SetupLink[]): AccountData {
  const data = dataAfter({ ...setup, lookedBackAt: setup.since }, links, nothingAgreed()), since = isoTime(setup.since)
  // What this connection shows of a pot from before it was linked, which its own rows leave out.
  const linked = new Set(setup.existing.links.map(link => link.sourceId)), known = new Set(setup.existing.moves.map(moveId))
  const earlier = setup.moves.filter(move => linked.has(move.sourcePotId) && !known.has(moveId(move)))
  return { ...data, links: data.links.map(link => isoTime(link.countsFrom) > since ? { ...link, countsFrom: since } : link), moves: [...data.moves, ...earlier] }
}

/** What `finish_setup` is sent. */
export type SetupAnswers = {
  /** The look-back this was worked out from. The server refuses if there has been a newer one. */
  lookedBackAt: string
  links: { kind: 'account' | 'pot'; sourceId: string; northId: string }[]
  acceptedMoves: { accountId: string; providerId: string; answer?: MoveAnswer }[]
  movedBefore: { kind: 'account' | 'pot'; sourceId: string; pence: number }[]
  heldAtStart: { sourceId: string; pence: number }[]
  /** Steps ticked by hand that the bank's moves are to say instead. The budget keeps the ticks. */
  uncountedTicks: { sourceId: string; month: string; stepKey: string }[]
}

export function answersFrom(setup: SetupData, links: readonly SetupLink[], agreed: Agreed): SetupAnswers {
  const linkFor = (potId: string) => links.filter(link => link.potId === potId)
  return {
    lookedBackAt: setup.lookedBackAt,
    links: links.map(({ kind, sourceId, northId }) => ({ kind, sourceId, northId })),
    acceptedMoves: setup.moves.flatMap(move => {
      const answer = agreed.accepted.get(moveId(move))
      return answer ? [{ accountId: move.sourceAccountId, providerId: move.providerId, ...answer === true ? {} : { answer } }] : []
    }),
    movedBefore: [...agreed.movedBefore].flatMap(([potId, pence]) => linkFor(potId).map(({ kind, sourceId }) => ({ kind, sourceId, pence }))),
    heldAtStart: agreed.heldAtStart ? linkFor(agreed.heldAtStart.potId).map(({ sourceId }) => ({ sourceId, pence: agreed.heldAtStart!.pence })) : [],
    uncountedTicks: agreed.uncounted.flatMap(({ potId, month, stepKey }) => linkFor(potId).map(({ sourceId }) => ({ sourceId, month, stepKey }))),
  }
}

/**
 * The budget with the bank pots someone chose to add, which is the one part of setup that is saved to the budget. The person
 * saves it before Finish, because only a pot North has can be linked. Adding again changes nothing, and a pot whose link is
 * never made, or is undone, stays as an ordinary empty one.
 */
export function withAddedPots(document: BudgetDocument, added: readonly BudgetPot[]): BudgetDocument {
  const missing = added.filter(pot => !document.budget.pots.some(row => row.id === pot.id))
  return missing.length ? { ...document, budget: { ...document.budget, pots: [...document.budget.pots, ...missing] } } : document
}
