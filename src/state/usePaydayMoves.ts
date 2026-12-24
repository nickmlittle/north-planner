import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { sameRun, type Transfer } from '../domain/northMoves'
import { endsOf, isOnItsWay, isReady, northsMoves, offerFor, offerKey, paydayParts, saveMoves, type NorthsMove, type PaydayMoveStep, type PaydayOffer, type PaydayPart } from '../domain/paydayMoves'
import { leaveMove, retryMove, sendMoves } from './accountsApi'
import { useBank } from './bank'
import { moveEnds } from './bankRows'
import { useSharedEditing } from './sharedEditing'
import { LOOK_MS, told, useFollow, wait, type PressOutcome } from './useMoveList'
/** How long the budget is given to save before a press gives up. Its list may still save, and the next press uses it. */
const SAVE_MS = 20_000, SAVE_LOOK_MS = 100

export type PaydayMoves = {
  steps: PaydayMoveStep[]
  /** What North has done or can do about an open step. */
  of: (key: string) => NorthsMove | undefined
  /** What the part's button would move. Nothing until its turn. */
  offer: (part: PaydayPart) => PaydayOffer | undefined
  /** Has North make what was shown, if that's still what there is. */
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
    if (await bank!.update() !== 'good') return { kind: 'not-reached', some: false }
    await now()
    if (!isStill()) return { kind: 'changed' }
    // One the bank refused that nothing asks for any more would keep its pot from the next payday.
    const over = drawn.current.transfers!.list.filter(row => row.process === 'payday' && row.state === 'failed' && row.canLeave && !drawn.current.moves.some(move => move.is === 'refused' && move.transfer!.id === row.id))
    for (const row of over) await leaveMove(scope!, row.id)
    if (over.length) await readBack()

    const wanted = drawn.current.offer(part)?.moves ?? []
    setDocument(current => saveMoves(current, month, wanted, () => crypto.randomUUID()))
    const isSaved = () => drawn.current.revision !== undefined && wanted.every(({ step }) => drawn.current.moves.some(move => move.step.key === step.key && move.saved && (move.is !== 'todo' || !move.transfer)))
    for (let waited = 0; !isSaved() && waited < SAVE_MS; waited += SAVE_LOOK_MS) { await wait(SAVE_LOOK_MS); if (!alive.current) return undefined }
    if (!isSaved()) return { kind: 'unsaved' }
    if (!isStill()) return { kind: 'changed' }

    const { transfers: seen, revision } = drawn.current, due = drawn.current.offer(part)!.moves
    const sending = due.flatMap(({ is, saved }) => is === 'todo' ? [saved!] : [])
    if (sending.length) {
      const answer = await sendMoves(scope!, 'payday', { seen: seen!.seen, record: seen!.record, revision: revision! }, sending)
      if (answer.kind === 'failed') { await bank!.reload(); return drawn.current.transfers?.list.some(row => sending.some(({ id }) => id === row.id)) ? undefined : { kind: 'no-answer' } }
      if (answer.kind === 'refused' && answer.reason === 'changed') await editing!.reread?.()
      await readBack()
      if (answer.kind === 'refused') return answer.reason === 'changed' ? { kind: 'changed' } : answer.reason === 'already-moving' ? { kind: 'already-moving', wait: true } : told(answer.reason)
    }
    // One at a time, each once nothing else is being moved, as the server looks at all of them before it tries one.
    for (const { transfer } of due.filter(move => move.is === 'refused')) {
      while (alive.current && drawn.current.transfers!.list.some(row => row.state === 'moving')) { await wait(LOOK_MS); await readBack() }
      const { moves: left, transfers: at, revision: saved } = drawn.current
      if (!alive.current) return undefined
      if (saved === undefined || !left.some(move => move.is === 'refused' && move.transfer!.id === transfer!.id)) continue
      const answer = await retryMove(scope!, transfer!.id, { seen: at!.seen, record: at!.record, revision: saved })
      await readBack()
      if (answer.kind === 'failed') return { kind: 'no-answer' }
      if (answer.kind === 'refused') return answer.reason === 'changed' ? { kind: 'changed' } : told(answer.reason)
    }
    return undefined
  }
  const press = (part: PaydayPart, shown: PaydayOffer) => {
    if (busy.current || !scope || !bank || !shown.moves.length) return
    busy.current = true; setPressing(part); setOutcome(undefined)
    void make(part, shown).then(said => { if (alive.current && said) setOutcome({ part, said }) }).finally(() => { busy.current = false; if (alive.current) setPressing(undefined) })
  }

  const payday = (transfers?.list ?? []).filter(row => row.process === 'payday'), current = payday.find(row => row.state === 'moving')
  useFollow(payday, row => row.state !== 'moving' && isOnItsWay(row) && !moves.some(move => move.is === 'refused' && move.transfer!.id === row.id))
  const run = current && sameRun(payday, current)
  return {
    steps, of: key => moves.find(move => move.step.key === key), offer, press,
    ...pressing ? { pressing } : {}, ...current && run ? { running: { transfer: current, place: run.indexOf(current) + 1, count: run.length } } : {}, ...outcome ? { outcome } : {},
  }
}
