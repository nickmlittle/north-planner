import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { MoveProcess } from '../domain/byHandSeen'
import { localDate } from '../domain/cardTracker'
import { moveList, type AskedMove, type ListedMove, type MoveList, type Pressed, type Transfer, type YoursReason } from '../domain/northMoves'
import { leaveMove, pauseMoves, retryMove, sendMoves, type AccountChange, type AccountConnection, type MoveToMake } from './accountsApi'
import { useBank } from './bank'
import { connectionAt } from './bankRows'
import { useSharedEditing } from './sharedEditing'

/** What came of the last press, when that isn't plain from the list. */
export type PressOutcome =
  /** What was pressed for isn't what's due now. `by`: who has moved one since, when that can be told. */
  | { kind: 'changed'; by?: string; /** Not before some had gone. */ some?: true }
  /** Something was moved by hand since the list was drawn, and nobody has said whether it was one of these. */
  | { kind: 'asks' }
  /** The list was drawn from a change that hasn't been saved, which the server would know nothing of. */
  | { kind: 'unsaved' }
  /** One of them is the person's to make, so none was started. `only`: it was the only one. */
  | { kind: 'one-is-yours'; only: boolean }
  | { kind: 'already-moving'; /** The server can't say which. */ wait?: true }
  /** More than is left for the day, together. */
  | { kind: 'over-day'; some?: true }
  /** It was turned off, by either adult, before the press arrived. */
  | { kind: 'off'; some?: true }
  /** The server won't move money for this viewer now. */
  | { kind: 'unavailable'; some?: true }
  /** The bank's record hasn't settled what happened to this much. */
  | { kind: 'not-yet'; pence: number; /** It can't be left yet, by this button. */ leaving?: string }
  /** No answer, so it can't be known whether it started. */
  | { kind: 'no-answer' }
  /** There was no answer to this button, which moves no money. */
  | { kind: 'not-heard'; press: string }
  /** It started, and the bank couldn't be asked. `some`: not before some had gone. */
  | { kind: 'not-reached'; some: boolean }

/** The buttons that move nothing, by name, because what's said after one names it. */
export const STOP = 'Stop after this one'
export const LEAVE = 'Leave it to me'

/** While a move is being made its state is read this often, in case the line that says so is down. */
export const LOOK_MS = 4000
/** The bank is asked this long after a move it hasn't shown yet, and then twice as long after each time, up to the most. */
export const ASK_MS = 15_000
const MOST_ASK_MS = 5 * 60_000

const YOURS: Partial<Record<string, YoursReason>> = { 'over-move-limit': 'over-move-limit', 'not-linked': 'not-linked', 'across-accounts': 'across-accounts' }
const NONE: ReadonlyMap<string, YoursReason> = new Map()
const isSeen = () => window.document.visibilityState !== 'hidden'
/** An outcome that can only be told from the rows, read after it. */
type Told = PressOutcome | { kind: 'changed-since'; ids: string[] } | { kind: 'lost'; ids: string[]; retry?: true }
export const wait = (ms: number) => new Promise(resolve => { setTimeout(resolve, ms) })

export const told = (reason: string | undefined): Extract<PressOutcome, { kind: 'over-day' | 'not-reached' | 'off' | 'unavailable' }> => reason === 'over-day-limit' ? { kind: 'over-day' } : reason === 'out-of-date' ? { kind: 'not-reached', some: false } : reason === 'off' || reason === 'stopped' ? { kind: 'off' } : { kind: 'unavailable' }
/** What to say, by what the rows show now. */
function readOutcome(told: Told | undefined, list: readonly Transfer[]): PressOutcome | undefined {
  if (told?.kind === 'changed-since') { const by = list.filter(row => !told.ids.includes(row.id)).at(-1)?.adultId; return { kind: 'changed', ...by ? { by } : {} } }
  // It had started after all. A retry was there before, so it has to have got further.
  if (told?.kind === 'lost') return list.some(row => told.ids.includes(row.id) && !(told.retry && (row.state === 'failed' || row.state === 'half-made'))) ? undefined : { kind: 'no-answer' }
  return told
}

/** Follows moves under way: reads while one is being made, then asks the bank about any it hasn't settled, less and less often. */
export function useFollow(mine: readonly Transfer[], isWaiting: (row: Transfer) => boolean): void {
  const bank = useBank()
  const isMoving = mine.some(row => row.state === 'moving')
  const waiting = isMoving ? '' : mine.filter(isWaiting).map(row => row.id).join(' ')
  const look = useEffectEvent(() => { if (isSeen()) void bank?.reload() })
  useEffect(() => {
    if (!isMoving) return
    const timer = window.setInterval(look, LOOK_MS)
    return () => window.clearInterval(timer)
  }, [isMoving])
  // Only the bank's record can say what became of these.
  const askBank = useEffectEvent(() => { if (isSeen()) void bank?.update() })
  useEffect(() => {
    if (!waiting) return
    let timer: number
    const next = (after: number) => { timer = window.setTimeout(() => { askBank(); next(Math.min(after * 2, MOST_ASK_MS)) }, after) }
    next(ASK_MS)
    return () => window.clearTimeout(timer)
  }, [waiting])
}

export type MoveListControls = MoveList & {
  outcome?: PressOutcome
  /** The viewer's own connection to the bank, for approving it again. */
  connection?: AccountConnection
  /** Who is looking. */
  viewer: string
  /** A stop has been asked for, and the move being made hasn't finished. */
  stopping: boolean
  /** Has North make these, in this order. */
  move: (moves: readonly ListedMove[]) => void
  /** Finishes a half-made move, or tries one again. */
  again: (move: ListedMove) => void
  leave: (move: ListedMove) => void
  stop: () => void
  /** What the last press from here has come to, once it's over: how many of its moves are done, of how many. */
  finished?: { done: number; count: number }
}

/**
 * Pressing for moves on one of North's lists (`moveList`), and following them. The server makes them, one after another,
 * after it has answered, so what a row says always comes from the rows read back. A press is one request at a time.
 *
 * The bank is asked before anything is sent, because someone can have made a move there that North hasn't heard of. Only what
 * was pressed for is ever sent: if any of it has changed since it was drawn, or the bank can't be asked, nothing is. What it
 * was drawn from goes with it, and the server moves nothing once the budget or the bank has moved on from that.
 *
 * If the bank now shows something new moved by hand (`asks`), nothing is sent until someone has said whether it was one of these.
 * One it shows late, from before the last answer, isn't asked about: `listed` stands for what's listed, and nothing is sent until the page has shown it.
 *
 * A press with no answer may have arrived. It isn't sent again by itself, because by then it may no longer be due. The next
 * press for the same moves uses the same IDs, which can't start them twice.
 */
export function useMoveList(process: MoveProcess, asked: readonly AskedMove[], today: string, { made = false, asks = false, listed = '', ticked = 0 }: { made?: boolean; asks?: boolean; listed?: string; ticked?: number } = {}): MoveListControls {
  const bank = useBank(), editing = useSharedEditing(), scope = editing?.scope
  const rows = bank?.rows, transfers = scope ? rows?.transfers : undefined, viewer = scope?.adultId ?? ''
  const [pressed, setPressed] = useState<Pressed | null>(null)
  const [outcome, setOutcome] = useState<Told>()
  const [refused, setRefused] = useState(NONE)
  const [stopping, setStopping] = useState(false)
  /** The moves of the last press from here. */
  const [run, setRun] = useState<readonly string[]>([])
  const busy = useRef(false), alive = useRef(false)
  const unanswered = useRef<{ moves: string; ids: string[] }>(undefined)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const own = scope && rows ? connectionAt(rows, scope.membershipId, asked.map(row => row.from)) : undefined
  const given = {
    asked, transfers, revision: editing?.revision, process, viewer, stopped: !!rows?.stopped, refused, unable: outcome?.kind === 'unavailable', made, asks, listed, ticked,
    isToday: (iso: string) => localDate(new Date(iso)) === today, ...own?.lastGoodUpdateAt ? { workedAt: own.lastGoodUpdateAt } : {},
  }
  const list = moveList({ ...given, pressed })
  const drawn = useRef(given)
  useLayoutEffect(() => { drawn.current = given })
  /** Asking for this draws the page again, so what's been read by then is on it. */
  const [redraw, setRedraw] = useState<(() => void) | null>(null)
  useEffect(() => { redraw?.() }, [redraw])

  /** Reads until it has been read: until then, what was pressed is all there is to go by. */
  const readBack = async () => { while (alive.current && !await bank!.reload()) await wait(LOOK_MS) }
  const settle = (next?: Told) => {
    if (!alive.current) return
    setPressed(null); setOutcome(next)
  }

  /** What's due by the bank's record as it is now, or nothing when it can't be read. Someone who has left the page by then moves nothing. */
  const dueNow = async () => {
    if (await bank!.update() !== 'good') return undefined
    await new Promise<void>(resolve => { setRedraw(() => resolve) })
    const { asked: due, transfers: now, revision } = drawn.current
    return now && { due, from: revision === undefined ? undefined : { seen: now.seen, record: now.record, revision }, sent: now.list, asks: drawn.current.asks, isListed: drawn.current.listed === listed, list: moveList(drawn.current) }
  }

  const ask = async (task: () => Promise<void>) => {
    if (busy.current || !scope || !transfers || !bank) return
    busy.current = true
    setOutcome(undefined)
    try { await task() } finally { busy.current = false }
  }

  const move = (moves: readonly ListedMove[]) => void ask(async () => {
    const wanted = moves.flatMap(({ key, pence }): Omit<MoveToMake, 'id'>[] => { const row = asked.find(each => each.key === key); return row?.from && row.to ? [{ from: row.from, to: row.to, pence }] : [] })
    if (!wanted.length || wanted.length < moves.length) return
    const same = JSON.stringify(wanted), seen = transfers!.list.map(row => row.id)
    setRun([]); setPressed({ keys: moves.map(row => row.key), ids: wanted.map((_, index) => `${index}`) })
    const now = await dueNow()
    if (!now) return settle({ kind: 'not-reached', some: false })
    const isStill = ({ key, pence }: ListedMove, index: number) => {
      const row = now.due.find(each => each.key === key), is = now.list.moves.find(each => each.key === key)?.is
      return !!row?.from && !!row.to && row.pence === pence && JSON.stringify({ from: row.from, to: row.to, pence }) === JSON.stringify(wanted[index]) && (is === 'todo' || is === 'short')
    }
    if (now.asks) return settle({ kind: 'asks' })
    if (!now.isListed || !moves.every(isStill)) return settle({ kind: 'changed-since', ids: seen })
    if (!now.from) return settle({ kind: 'unsaved' })
    const ids = unanswered.current?.moves === same && !now.sent.some(row => unanswered.current!.ids.includes(row.id)) ? unanswered.current.ids : wanted.map(() => crypto.randomUUID())
    const sending = wanted.map((row, index): MoveToMake => ({ id: ids[index]!, ...row }))
    setRun(ids); setPressed({ keys: moves.map(row => row.key), ids })
    const answer = await sendMoves(scope!, process, now.from, sending)
    unanswered.current = answer.kind === 'failed' ? { moves: same, ids } : undefined
    if (answer.kind === 'failed') {
      // Read once: offline, there's nothing more to wait for. It may have started all the same.
      await bank!.reload()
      return settle({ kind: 'lost', ids })
    }
    if (answer.kind === 'refused' && answer.reason === 'changed') await editing!.reread?.()
    await readBack()
    if (answer.kind === 'done') return settle()
    const key = moves[ids.indexOf(answer.id ?? '')]?.key, yours = YOURS[answer.reason ?? '']
    if (key && yours && alive.current) setRefused(current => new Map([...current, [key, yours]]))
    return settle(key && yours ? { kind: 'one-is-yours', only: moves.length === 1 }
      : answer.reason === 'changed' ? { kind: 'changed-since', ids: seen }
      : answer.reason === 'already-moving' ? { kind: 'already-moving', ...answer.id ? {} : { wait: true } }
      : told(answer.reason))
  })

  const again = (row: ListedMove) => {
    // One that never left has nothing to go on with, so it's a new move.
    if (row.is === 'short') return move([row])
    void ask(async () => {
      const { id } = row.transfer!, seen = transfers!.list.map(each => each.id)
      setRun([]); setPressed({ keys: [row.key], ids: [id], retry: true })
      const now = await dueNow()
      if (!now) return settle({ kind: 'not-reached', some: false })
      const isHalf = row.is === 'half-made'
      if (now.asks && !isHalf) return settle({ kind: 'asks' })
      if (!isHalf && !now.isListed || ![...now.list.moves, ...now.list.extra].some(each => each.transfer?.id === id && each.canTry && each.pence === row.pence)) return settle({ kind: 'changed-since', ids: seen })
      if (!now.from) return settle({ kind: 'unsaved' })
      setRun([id])
      const answer = await retryMove(scope!, id, now.from)
      if (answer.kind === 'failed') { await bank!.reload(); return settle({ kind: 'lost', ids: [id], retry: true }) }
      if (answer.kind === 'refused' && answer.reason === 'changed') await editing!.reread?.()
      await readBack()
      return settle(answer.kind === 'done' ? undefined : answer.reason === 'not-yet' ? { kind: 'not-yet', pence: row.pence } : answer.reason === 'changed' ? { kind: 'changed-since', ids: seen } : told(answer.reason))
    })
  }
  const leave = (row: ListedMove) => void ask(async () => {
    const answer = await leaveMove(scope!, row.transfer!.id)
    if (answer.kind !== 'failed') await readBack()
    return settle(answer.kind === 'done' ? undefined : answer.kind === 'refused' && answer.reason === 'not-yet' ? { kind: 'not-yet', pence: row.pence, leaving: LEAVE } : { kind: 'not-heard', press: LEAVE })
  })

  // Not one request at a time with the rest: the move it stops can still be being asked for.
  const stop = () => {
    if (stopping || !scope || !bank) return
    setStopping(true); setOutcome(undefined)
    void pauseMoves(scope, process).then(async (answer: AccountChange) => {
      if (answer.kind === 'done') await readBack()
      if (!alive.current) return
      setStopping(false)
      if (answer.kind !== 'done') setOutcome({ kind: 'not-heard', press: STOP })
    })
  }

  const mine = transfers?.list.filter(row => row.process === process) ?? []
  useFollow(mine, row => row.state === 'confirming' || row.state === 'unsure')
  const askBank = useEffectEvent(() => { if (isSeen()) void bank?.update() })

  const last = mine.filter(row => run.includes(row.id)), isOver = run.length > 0 && !pressed && last.length === run.length && last.every(row => row.state !== 'moving' && row.state !== 'confirming')
  const wasShort = isOver && last.some(row => row.reason === 'too-little-money')
  // Someone made a move there while these were going.
  const wasChanged = isOver && last.some(row => row.reason === 'changed')
  // The bank has something other than North thought, so ask what it has.
  useEffect(() => { if (wasShort || wasChanged) askBank() }, [wasShort, wasChanged])
  // A list that stopped part-way for another reason says so on the move it stopped at.
  const isLost = (reason: string | undefined) => reason === 'not-reached' || reason === 'no-answer' || reason === 'bank-unreachable'
  const some = last.some(row => row.state !== 'not-moved'), wasLost = isOver && (last.some(row => row.state === 'not-moved' && row.reason === 'bank-unreachable') || !some && isLost(last[0]!.reason))
  const said = readOutcome(outcome?.kind === 'asks' && !asks ? undefined : outcome, mine) ?? (wasChanged ? { kind: 'changed' as const, ...last.some(row => row.state !== 'not-moved' && row.state !== 'failed') ? { some: true as const } : {} } : wasLost ? { kind: 'not-reached' as const, some } : undefined)
  const { shown } = list
  return {
    ...list, shown: shown || !!said, ...said ? { outcome: said } : {}, ...own ? { connection: own } : {}, viewer, stopping, move, again, leave, stop,
    ...isOver ? { finished: { done: last.filter(row => row.state === 'done').length, count: last.length } } : {},
  }
}
