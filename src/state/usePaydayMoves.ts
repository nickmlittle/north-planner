import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { sameRun, type Transfer } from '../domain/northMoves'
import { endsOf, isOnItsWay, isReady, northsMoves, offerFor, offerKey, paydayParts, saveMoves, unlisted, type NorthsMove, type PaydayMoveStep, type PaydayOffer, type PaydayPart, type SavedMove } from '../domain/paydayMoves'
import { leaveMove, retryMove, sendMoves } from './accountsApi'
import { useBank } from './bank'
import { moveEnds } from './bankRows'
import { useSharedEditing } from './sharedEditing'
import { LOOK_MS, told, useFollow, wait, type PressOutcome } from './useMoveList'
/** How long the budget is given to save before a press gives up. Its list may still save, and the next press uses it. */
const SAVE_MS = 20_000, SAVE_LOOK_MS = 100, /** And the bank, to show the first of two into one pot. */ PAIR_MS = 60_000

export type PaydayMoves = {
  steps: PaydayMoveStep[]
  /** What North has done or can do about an open step. */
  of: (key: string) => NorthsMove | undefined
  /** What the part's button would move. Nothing until its turn. */
  offer: (part: PaydayPart) => PaydayOffer | undefined
  /** What's here may be older than the bank or the budget, so nothing is there to copy yet. */
  isReading: boolean
  /** Has North make what was shown, if that's still what there is. With nothing to move, it only looks again. */
  press: (part: PaydayPart, shown: PaydayOffer) => void
  /** The part pressed for, from the press until North's last word on it. */
  pressing?: PaydayPart
  /** The one being made, whoever pressed. */
  running?: { transfer: Transfer; place: number; count: number }
  outcome?: { part: PaydayPart; said: PressOutcome }
}

/** This adult has moving money on, so their payday is North's screen. */
export function useMovesMoney(personId: string): boolean {
  const scope = useSharedEditing()?.scope, rows = useBank()?.rows
  return !!scope && scope.adultId === personId && !rows?.stopped && !!rows?.transfers?.onAdultIds.includes(personId)
}

/**
 * Payday's moves for one person and the joint ones, and the press that has North make a part of them.
 *
 * A press reads the bank, and stops if what it was for has changed or no longer fits what's there. It saves the moves, waits
 * until the budget with them in is the saved one, and sends only what that says, with its revision: the server moves nothing
 * for any other. So of two first presses one saves and the other is refused, and one with no answer is sent again under the
 * same IDs, which can't start it twice.
 */
export function usePaydayMoves(document: BudgetDocument, setDocument: Dispatch<SetStateAction<BudgetDocument>>, month: string, personId: string, today: string): PaydayMoves {
  const bank = useBank(), editing = useSharedEditing(), scope = editing?.scope, rows = bank?.rows, transfers = scope && rows?.transfers, isOn = useMovesMoney(personId) && !transfers?.kept
  const steps = paydayParts(document, month, personId, today)
  const moves = northsMoves({ document, month, personId, steps, transfers, isOn, endsAt: step => { const { from, to } = endsOf(step); return rows && scope ? moveEnds(rows, document, scope, from, to) : { way: 'not-linked' } } })
  const offer = (part: PaydayPart) => { if (!isReady(steps, part)) return undefined; const made = offerFor(moves.filter(move => move.step.part === part)); return made.moves.length || made.short.length ? made : undefined }
  const latest = { offer, moves, transfers, revision: editing?.revision }

  const drawn = useRef(latest), alive = useRef(false), busy = useRef(false)
  useLayoutEffect(() => { drawn.current = latest })
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const [redraw, setRedraw] = useState<(() => void) | null>(null)
  useEffect(() => { redraw?.() }, [redraw])
  /** Everything as it's drawn from what has just been read. */
  const now = async () => { await new Promise<void>(resolve => { setRedraw(() => resolve) }); return drawn.current }
  const readBack = async () => { while (alive.current && !await bank!.reload()) await wait(LOOK_MS); return now() }
  const [pressing, setPressing] = useState<PaydayPart>(), [outcome, setOutcome] = useState<PaydayMoves['outcome']>()

  const make = async (part: PaydayPart, shown: PaydayOffer): Promise<PressOutcome | undefined> => {
    const isStill = () => { const due = drawn.current.offer(part); return !!due && offerKey(due) === offerKey(shown) }
    // The bank's rows don't bring the budget with them, and a press from an older one can't be saved.
    const [read] = await Promise.all([bank!.update(), editing!.reread?.()])
    if (read !== 'good') return { kind: 'not-reached', some: false }
    await now()
    if (!shown.moves.length) return undefined
    if (!isStill()) return { kind: 'changed' }
    // One the bank refused that nothing asks for any more would keep its pot from the next payday.
    const over = drawn.current.transfers!.list.filter(row => row.process === 'payday' && row.adultId === scope!.adultId && row.state === 'failed' && row.canLeave && !drawn.current.moves.some(move => move.is === 'refused' && move.transfer!.id === row.id))
    for (const row of over) await leaveMove(scope!, row.id)
    if (over.length) await readBack()
    const wanted = drawn.current.offer(part)?.moves ?? []
    setDocument(current => saveMoves(current, month, wanted, () => crypto.randomUUID())); await now()
    const isSaved = () => drawn.current.revision !== undefined && wanted.every(({ step }) => drawn.current.moves.some(move => move.step.key === step.key && move.saved && (move.is !== 'todo' || !move.transfer)))
    for (let waited = 0; !isSaved() && waited < SAVE_MS; waited += SAVE_LOOK_MS) { await wait(SAVE_LOOK_MS); if (!alive.current) return undefined }
    if (!isSaved()) return { kind: 'unsaved' }
    if (!isStill()) return { kind: 'changed' }
    const due = drawn.current.offer(part)!.moves, idle = async () => { while (alive.current && drawn.current.transfers!.list.some(row => row.state === 'moving')) { await wait(LOOK_MS); await readBack() } }
    // With no answer, the moves themselves may show that it was heard.
    const lost = async (ids: string[]): Promise<PressOutcome | undefined> => { await bank!.reload(); return (await now()).transfers?.list.some(row => ids.includes(row.id) && row.state !== 'failed') ? undefined : { kind: 'no-answer' } }
    // Taken on by the server isn't moved yet: only the rows say what went, once they're read after it.
    const sent = new Set<string>(), rest = () => drawn.current.transfers?.list.some(row => sent.has(row.id) && row.state !== 'failed' && row.state !== 'not-moved') ? { some: true as const } : {}
    const refused = (reason: string | undefined): PressOutcome => reason === 'changed' ? { kind: 'changed', ...rest() } : { ...told(reason), ...rest() }
    // One at a time, each once nothing else is being moved, as the server looks at all of them before it tries one.
    for (const { transfer } of due.filter(move => move.is === 'refused')) {
      await idle()
      const { moves: left, transfers: at, revision: saved } = drawn.current
      if (!alive.current || saved === undefined) return undefined
      if (!left.some(move => move.is === 'refused' && move.transfer!.id === transfer!.id)) continue
      const answer = await retryMove(scope!, transfer!.id, { seen: at!.seen, record: at!.record, revision: saved })
      if (answer.kind === 'failed') return lost([transfer!.id])
      await readBack()
      if (answer.kind === 'refused') return refused(answer.reason)
      sent.add(transfer!.id)
    }
    // All the rest at once, but for a second between the same two places: the server refuses that until the first is settled.
    const until = Date.now() + PAIR_MS, isSame = (a: Pick<Transfer, 'from' | 'to'>, b: SavedMove) => a.from.sourceId === b.from.sourceId && a.to.sourceId === b.to.sourceId
    for (let left = due.flatMap(({ is, saved }) => is === 'todo' ? [saved!] : []); left.length;) {
      await idle()
      const { transfers: at, revision, moves: all } = drawn.current, isHeld = (row: SavedMove, ...by: Transfer['state'][]) => at!.list.some(held => by.includes(held.state) && isSame(held, row))
      left = left.filter(row => all.some(move => move.is === 'todo' && !move.transfer && move.saved?.id === row.id))
      const sending = left.filter((row, index) => !isHeld(row, 'confirming', 'unsure', 'failed') && !left.slice(0, index).some(first => isSame(first, row)))
      if (!sending.length && alive.current && Date.now() < until && left.some(row => isHeld(row, 'confirming'))) { await wait(LOOK_MS); await readBack(); continue }
      if (!alive.current || revision === undefined || !sending.length) return sent.size || !left.some(row => isHeld(row, 'confirming', 'unsure')) ? undefined : { kind: 'already-moving', wait: true }
      const answer = await sendMoves(scope!, 'payday', { seen: at!.seen, record: at!.record, revision }, sending)
      if (answer.kind === 'failed') return lost(sending.map(({ id }) => id))
      if (answer.kind === 'refused' && answer.reason === 'changed') await editing!.reread?.()
      await readBack()
      if (answer.kind === 'refused') return answer.reason !== 'already-moving' ? refused(answer.reason) : sent.size ? undefined : { kind: 'already-moving', wait: true }
      for (const { id } of sending) sent.add(id)
      left = left.filter(row => !sending.includes(row))
    }
    return undefined
  }
  const press = (part: PaydayPart, shown: PaydayOffer) => {
    if (busy.current || !scope || !bank) return
    busy.current = true; setPressing(part); setOutcome(undefined)
    void make(part, shown).then(said => { if (alive.current && said) setOutcome({ part, said }) }).finally(() => { busy.current = false; if (alive.current) setPressing(undefined) })
  }

  const payday = (transfers?.list ?? []).filter(row => row.process === 'payday'), current = payday.find(row => row.state === 'moving')
  useFollow(payday, row => row.state !== 'moving' && isOnItsWay(row) && !moves.some(move => move.is === 'refused' && move.transfer!.id === row.id))
  const run = current && sameRun(payday, current)
  // Someone else's press shows in the bank's rows before the budget here has its list.
  const missing = isOn ? unlisted(document, payday).join() : '', [reread, setReread] = useState(''), readBudget = useEffectEvent(async () => { await editing?.reread?.(); if (alive.current) setReread(missing) })
  useEffect(() => { if (missing) void readBudget() }, [missing])
  return {
    steps, of: key => moves.find(move => move.step.key === key), offer, press, isReading: !!transfers?.kept || missing !== reread && !!missing,
    ...pressing ? { pressing } : {}, ...current && run ? { running: { transfer: current, place: run.indexOf(current) + 1, count: run.length } } : {}, ...outcome ? { outcome } : {},
  }
}
