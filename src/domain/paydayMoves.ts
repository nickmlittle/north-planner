import { bankMakesStep } from './bankMakes'
import type { MoveAnswer } from './bankMoveAnswers'
import type { BudgetDocument } from './budgetDocument'
import { cardTracker } from './cardTracker'
import { extraSteps, type ExtraStep } from './liveOn'
import type { BudgetDestination } from './monthlyBudget'
import type { AskedMove, MoveEnd, Transfer, Transfers } from './northMoves'
import { payState } from './payConfirmation'
import { stepOpen, toMake, copyPenceOf } from './paydayFlow'
import { HOUSEHOLD } from './personTransfers'
import type { PaydayStepLine } from './sectionsModel'
import { monthMoves, transfersEnd } from './transfersRun'

/**
 * Payday's moves in the order they're made, and which of them North may make. What each comes to is `liveOn`'s and the
 * plan's to say. A press saves its moves before any is sent, each with the ID the server knows it by, and only a saved one
 * is ever sent. Each account has one list for each part, and never a second: what the plan asks for later is made by hand.
 */

/** Pay made up from a pot, sends to other accounts, money into your own pots, then the joint pots. */
export const PARTS = ['out', 'send', 'in', 'joint'] as const
export type PaydayPart = typeof PARTS[number]
/** `pence` is what's still to move, or what was. `extra` or `line` is the step it is. */
export type PaydayMoveStep = { key: string; part: PaydayPart; accountId: string; potId?: string; pence: number; open: boolean; extra?: ExtraStep; line?: PaydayStepLine }

/** One person's moves for a month and the joint ones, each once the pay it needs is in. Whether the month can still be opened is the page's to say (`DoTransfers`). */
export function paydayParts(document: BudgetDocument, month: string, personId: string, today: string): PaydayMoveStep[] {
  const { yours, joint } = monthMoves(document, month, personId, today)
  const step = (part: PaydayPart, line: PaydayStepLine): PaydayMoveStep => ({ key: line.id, part, accountId: line.kind === 'move' ? line.from : line.to, ...line.kind === 'move' ? { potId: line.to } : {}, pence: copyPenceOf(line), open: toMake(line), line })
  const steps = [
    ...payState(document, month, personId, today) !== 'confirmed' ? [] : [
      ...extraSteps(document, month, personId, today).map((extra): PaydayMoveStep => ({ key: extra.key, part: extra.kind === 'send' ? 'send' : extra.back ? 'out' : 'in', accountId: extra.accountId, ...extra.potId ? { potId: extra.potId } : {}, pence: extra.amountPence || extra.done!.amountPence, open: extra.amountPence > 0, extra })),
      ...yours.map(line => step(line.kind === 'send' ? 'send' : 'in', line)),
    ],
    ...['ready', 'made'].includes(transfersEnd(document, month, personId, today).joint) ? joint.map(line => step('joint', line)) : [],
  ]
  return PARTS.flatMap(part => steps.filter(row => row.part === part))
}

/** The two places a pot move is between. */
export const endsOf = ({ part, accountId, potId }: PaydayMoveStep): { from: BudgetDestination; to: BudgetDestination } => {
  const pot = { kind: 'pot' as const, potId: potId! }, account = { kind: 'account' as const, accountId }
  return part === 'out' ? { from: pot, to: account } : { from: account, to: pot }
}

export type SavedMove = { id: string; key: string; from: MoveEnd; to: MoveEnd; pence: number }
/** By month, then by whose, which part and which account (`listOf`). */
export type PaydayLists = Record<string, Record<string, SavedMove[]>>

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const isEnd = (value: unknown) => isRecord(value) && (value.kind === 'account' || value.kind === 'pot') && typeof value.sourceId === 'string'
const isSaved = (value: unknown) => isRecord(value) && typeof value.id === 'string' && typeof value.key === 'string' && isEnd(value.from) && isEnd(value.to) && Number.isSafeInteger(value.pence)
/** What's saved, or nothing when any of it can't be read: North then moves nothing for payday, as it can't tell what it has. */
export function readPaydayLists({ paydayMoves: saved = {} }: Pick<BudgetDocument, 'paydayMoves'>): PaydayLists | undefined {
  return isRecord(saved) && Object.values(saved).every(lists => isRecord(lists) && Object.values(lists).every(list => Array.isArray(list) && list.every(isSaved))) ? saved : undefined
}
const listOf = ({ key, part, accountId }: PaydayMoveStep, personId: string) => `${part === 'joint' ? HOUSEHOLD : key.slice(0, key.indexOf(':')) || personId}:${part}:${accountId}`

/** What the bank's moves that North made were for, by the bank's account and ID for each. */
export function madeForSteps(document: Pick<BudgetDocument, 'paydayMoves'>, transfers: readonly Transfer[]): Map<string, MoveAnswer> {
  const lists = Object.entries(readPaydayLists(document) ?? {}).flatMap(([month, saved]) => Object.values(saved).flat().map(({ id, key }) => [id, { kind: 'planned' as const, month, stepKey: key }] as const)), byId = new Map(lists)
  return new Map(transfers.flatMap(({ id, bankMoves }) => { const answer = byId.get(id); return answer ? bankMoves.map(move => [`${move.sourceAccountId}:${move.providerId}`, answer] as const) : [] }))
}

/** Money may still be on its way, so nobody should move it by hand. */
export const isOnItsWay = ({ state, canLeave }: Transfer): boolean => state === 'moving' || state === 'confirming' || state === 'unsure' || state === 'failed' && !canLeave

/** `todo`: not sent, or never started. `refused`: the bank said no, and it can be tried again. `yours`: made by hand. */
export type NorthsMove = { step: PaydayMoveStep; list: string; is: 'todo' | 'moving' | 'waiting' | 'refused' | 'yours'; saved?: SavedMove; transfer?: Transfer; from?: MoveEnd; to?: MoveEnd; held?: number }

/** Payday moves of North's that no saved list has: the budget here is an older one, or a list has been lost, and what it was for with it. */
export function unlisted(document: Pick<BudgetDocument, 'paydayMoves'>, transfers: readonly Transfer[]): string[] {
  const ids = new Set(Object.values(readPaydayLists(document) ?? {}).flatMap(saved => Object.values(saved).flat().map(row => row.id)))
  return transfers.flatMap(({ id, process, state }) => process === 'payday' && state !== 'not-moved' && !ids.has(id) ? [id] : [])
}

const same = (a: MoveEnd | undefined, b: MoveEnd) => a?.kind === b.kind && a.sourceId === b.sourceId
/** The open pot moves, with what North has done about each. `endsAt` is where the server has the two places. */
export function northsMoves({ document, month, personId, steps, transfers, isOn, endsAt }: {
  document: BudgetDocument; month: string; personId: string; steps: readonly PaydayMoveStep[]; transfers: Transfers | undefined; /** This viewer can have North move money. */ isOn: boolean
  endsAt: (step: PaydayMoveStep) => Pick<AskedMove, 'from' | 'to' | 'way' | 'held'>
}): NorthsMove[] {
  const lists = readPaydayLists(document), payday = (transfers?.list ?? []).filter(row => row.process === 'payday'), isKnown = !!lists && !unlisted(document, payday).length
  const hub = cardTracker(document).cards.map(card => card.setAside?.potId)
  return steps.filter(step => step.potId && step.open && bankMakesStep(document, { kind: 'move', to: step.potId }) && !hub.includes(step.potId)).map((step): NorthsMove => {
    const list = listOf(step, personId), rows = lists?.[month]?.[list], saved = rows?.find(row => row.key === step.key), transfer = saved && payday.find(row => row.id === saved.id)
    const { from, to, way, held } = endsAt(step), move = { step, list, ...saved ? { saved } : {}, ...transfer ? { transfer } : {}, ...from ? { from } : {}, ...to ? { to } : {}, ...held ? { held: held.pence } : {} }
    if (transfer?.state === 'moving' || transfer?.state === 'confirming') return { ...move, is: 'moving' }
    const canGo = isOn && isKnown && way === 'open' && step.pence <= transfers!.perMovePence && (!rows || !!saved && saved.pence === step.pence && same(from, saved.from) && same(to, saved.to))
    if (transfer?.state === 'failed' && transfer.canRetry && canGo) return { ...move, is: 'refused' }
    if (transfer && isOnItsWay(transfer)) return { ...move, is: 'waiting' }
    return { ...move, is: canGo && (!transfer || transfer.state === 'not-moved') ? 'todo' : 'yours' }
  })
}

/** What one press would move, all of a part but for the accounts that hold too little for theirs. */
export type PaydayOffer = { moves: NorthsMove[]; pence: number; short: { from: BudgetDestination; /** Nothing when the bank hasn't said what it holds. */ pence?: number }[] }
export function offerFor(moves: readonly NorthsMove[]): PaydayOffer {
  const ready = moves.filter(move => move.is === 'todo' || move.is === 'refused'), sum = (rows: readonly NorthsMove[]) => rows.reduce((total, row) => total + row.step.pence, 0)
  const byPlace = new Map<string, NorthsMove[]>()
  for (const move of ready) byPlace.set(move.from!.sourceId, [...byPlace.get(move.from!.sourceId) ?? [], move])
  const short = [...byPlace.values()].filter(rows => (rows[0]!.held ?? -1) < sum(rows)), going = ready.filter(move => !short.some(rows => rows.includes(move)))
  return { moves: going, pence: sum(going), short: short.map(rows => ({ from: endsOf(rows[0]!.step).from, ...rows[0]!.held === undefined ? {} : { pence: sum(rows) - rows[0]!.held } })) }
}
/** The same moves, between the same places, for the same amounts. */
export const offerKey = ({ moves }: PaydayOffer): string => JSON.stringify(moves.map(({ step, from, to }) => [step.key, step.pence, from, to]))

/**
 * The budget with these saved, before any is sent. A list that's there already stays as it is, but for a move the server
 * says never started: its ID can't be used again, so it has a new one, unless someone has just given it one.
 */
export function saveMoves(document: BudgetDocument, month: string, moves: readonly NorthsMove[], newId: () => string): BudgetDocument {
  const lists = readPaydayLists(document)
  if (!lists) return document
  const next = { ...lists[month] }
  for (const list of new Set(moves.map(move => move.list))) {
    const mine = moves.filter(move => move.list === list), before = next[list], row = ({ step, from, to }: NorthsMove): SavedMove => ({ id: newId(), key: step.key, from: from!, to: to!, pence: step.pence })
    next[list] = before ? before.map(saved => { const move = mine.find(each => each.transfer?.state === 'not-moved' && each.saved!.id === saved.id); return move ? row(move) : saved }) : mine.map(row)
  }
  return { ...document, paydayMoves: { ...lists, [month]: next } }
}

/** Whether a part's money is there to move: everything before it in your own is made, and nobody's send into its account is still to come. Joint moves wait only for the sends. */
export const isReady = (steps: readonly PaydayMoveStep[], part: PaydayPart): boolean =>
  !steps.some(step => step.open && (step.part === part ? !!step.line?.waitingOn?.length : part !== 'joint' && PARTS.indexOf(step.part) < PARTS.indexOf(part)))

/** A send whose amount has come down since: nothing is left to send, only its Got it. */
export const isCovered = ({ line, open }: PaydayMoveStep): boolean => !!line && !open && stepOpen(line)
