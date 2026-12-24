import { prompt } from './catchUp.ts'
import { answerSignedIn, type HandlerDeps } from './handlers.ts'
import type { Member } from './store.ts'
import type { Asked, DrawnFrom, End, Process, TransferRefused } from './transferStore.ts'
import { makeMoves, type TransferDeps } from './transfers.ts'

export type TransferHandlerDeps = HandlerDeps & TransferDeps

/** How lately someone must have signed in to North to turn this on. */
const SIGNED_IN_WITHIN_MS = 10 * 60_000
const MOST_MOVES = 30
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

type Json = Record<string, unknown>
const record = (value: unknown): value is Json => value !== null && typeof value === 'object' && !Array.isArray(value)
const uuid = (value: unknown): value is string => typeof value === 'string' && value.length === 36 && UUID.test(value)
const process = (value: unknown): value is Process => value === 'amex' || value === 'payday'

/**
 * When the person behind a token last proved who they are. Renewing a session leaves it as it was. The sign-in service has
 * already said the token is a true one.
 */
export function signedInAt(token: string): number | undefined {
  try {
    const part = token.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/')
    const { amr } = JSON.parse(atob(part)) as { amr?: unknown }
    const times = Array.isArray(amr) ? amr.flatMap(row => record(row) && typeof row.timestamp === 'number' ? [row.timestamp * 1_000] : []) : []
    return times.length ? Math.max(...times) : undefined
  } catch { return undefined }
}

const readEnd = (value: unknown): End | undefined => record(value) && (value.kind === 'account' || value.kind === 'pot') && uuid(value.source_id) ? { kind: value.kind, sourceId: value.source_id } : undefined

/** Read whole or not at all: what is sent is exactly what was listed. */
function readMoves(value: unknown): Asked[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > MOST_MOVES) return undefined
  const moves = value.flatMap((row): Asked[] => {
    const from = record(row) && readEnd(row.from), to = record(row) && readEnd(row.to)
    return record(row) && uuid(row.id) && from && to && typeof row.pence === 'number' && Number.isSafeInteger(row.pence) && row.pence > 0 ? [{ id: row.id, from, to, pence: row.pence }] : []
  })
  return moves.length === value.length ? moves : undefined
}

/** Without it, nobody can tell whether the list still holds. */
const drawnFrom = ({ record: given, budget_revision: budgetRevision }: Json): DrawnFrom | undefined =>
  typeof given === 'string' && given.length <= 64 && Number.isSafeInteger(budgetRevision) ? { record: given, budgetRevision: budgetRevision as number } : undefined

const refused = ({ refused: reason, transferId }: TransferRefused) => ({ refused: reason, ...transferId ? { id: transferId } : {} })

/** Asks, and if only the bank's record can say, has it read again and asks once more. */
async function onceSettled<Answer extends object>(deps: TransferDeps, ask: () => Promise<Answer | TransferRefused>): Promise<Answer | TransferRefused> {
  const answer = await ask()
  if (!('refused' in answer) || (answer.refused !== 'not-yet' && answer.refused !== 'out-of-date')) return answer
  if (answer.feederId) await prompt(deps, answer.feederId)
  return ask()
}

type Action = (deps: TransferHandlerDeps, member: Member, body: Json, token: string) => Promise<Json>
const ACTIONS: Record<string, Action> = {
  async 'turn-on'(deps, member, _, token) {
    const at = signedInAt(token), age = at === undefined ? Infinity : deps.now().getTime() - at
    if (age > SIGNED_IN_WITHIN_MS) return { refused: 'sign-in-again' }
    const turned = await deps.transfers.turnOn(member)
    if ('refused' in turned) return refused(turned)
    deps.log('transfer', 'turned-on')
    return { on: true }
  },
  async 'turn-off'(deps, member) {
    if (!await deps.transfers.turnOff(member, false)) return { refused: 'unavailable' }
    deps.log('transfer', 'turned-off')
    return { on: false }
  },
  async stop(deps, member) {
    if (!await deps.transfers.turnOff(member, true)) return { refused: 'unavailable' }
    deps.log('transfer', 'stopped')
    return { stopped: true }
  },
  async pause(deps, member, body) {
    if (!process(body.process)) return { refused: 'invalid' }
    if (!await deps.transfers.pause(member, body.process)) return { refused: 'unavailable' }
    deps.log('transfer', 'paused')
    return { paused: true }
  },
  async send(deps, member, body) {
    const moves = readMoves(body.moves), drawn = drawnFrom(body)
    if (!moves || !drawn || !process(body.process) || !Number.isSafeInteger(body.seen)) return { refused: 'invalid' }
    const begun = await onceSettled(deps, () => deps.transfers.begin(member, body.process as Process, { ...drawn, seen: body.seen as number }, moves))
    if ('refused' in begun) return refused(begun)
    if ('jobs' in begun) deps.background(makeMoves(deps, begun.jobs))
    return { started: true }
  },
  async retry(deps, member, body) {
    const { transfer_id: transferId } = body, drawn = drawnFrom(body)
    if (!uuid(transferId) || !drawn) return { refused: 'invalid' }
    const begun = await onceSettled(deps, () => deps.transfers.beginAgain(member, transferId, drawn))
    if ('refused' in begun) return refused(begun)
    deps.background(makeMoves(deps, begun.jobs))
    return { started: true }
  },
  async leave(deps, member, body) {
    const { transfer_id: transferId } = body
    if (!uuid(transferId)) return { refused: 'invalid' }
    const left = await onceSettled(deps, () => deps.transfers.leave(member, transferId))
    return 'refused' in left ? refused(left) : { left: true }
  },
}

/** Signed-in operations that can move money. Nothing without a sign-in reaches this: no schedule, no webhook. */
export const handleTransfers = (request: Request, deps: TransferHandlerDeps): Promise<Response> => answerSignedIn(request, deps, action => {
  const act = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined
  return act && ((member, body, token) => act(deps, member, body, token))
})
