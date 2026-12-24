import type { MoveProcess } from './byHandSeen'

/**
 * A list of moves North can make when someone presses: what has come of each, what the list's one button does, and what
 * the limits allow. Any page with such a list uses it (`process` says whose list it is); what the moves are for is the
 * page's own business. Amounts come in worked out, and every sum a page shows is made here.
 */

export type MoveEnd = { kind: 'account' | 'pot'; sourceId: string }
export const TRANSFER_STATES = ['moving', 'confirming', 'done', 'half-made', 'unsure', 'failed', 'not-moved', 'left'] as const
export type TransferState = typeof TRANSFER_STATES[number]

/** One move North was asked to make, as the server has it. `adultId` pressed for it. */
export type Transfer = {
  id: string; process: MoveProcess; adultId: string; from: MoveEnd; to: MoveEnd; pence: number; startedAt: string
  state: TransferState
  /** Why it stopped. One the page doesn't know changes nothing. */
  reason?: string
  canRetry: boolean; canLeave: boolean
  /** The bank's own moves that were found for it. */
  bankMoves: { sourceAccountId: string; providerId: string }[]
}
export type Transfers = {
  onAdultIds: string[]
  perMovePence: number; perDayPence: number; usedTodayPence: number
  /** Sent back with a press, so one made from an old list moves nothing. */
  seen: number
  /** Stands for what the bank had shown when this was read. Sent back with a press as it came. */
  record: string
  /** From the device, so there may have been presses since that it knows nothing of. */
  kept?: true
  /** In the order they're made. */
  list: Transfer[]
}

/** Why a move stays with the person. */
export type YoursReason = 'not-linked' | 'across-accounts' | 'over-move-limit' | 'left'
/** Whether the viewer can have North make a move at all. `theirs`: this adult can't reach that account through North. */
export type Way = 'open' | 'approve-again' | 'theirs' | 'not-linked' | 'across-accounts'

/** A move the page asks for. */
export type AskedMove = {
  key: string
  pence: number
  way: Way
  from?: MoveEnd
  to?: MoveEnd
  /** What the place it leaves held, and when the bank said so. */
  held?: { pence: number; at: string }
  /** ISO: when money last went between the two, whoever moved it. */
  movedAt?: string
}

export type MoveIs =
  /** North can make it. */
  | 'todo'
  /** Waits for another of North's: its turn in the list being moved, or `waitsFor`. */
  | 'held'
  | 'moving'
  /** The bank hasn't said whether it went. */
  | 'unsure'
  /** Out of the first place and not in the second. */
  | 'half-made'
  /** There was too little money, so nothing moved. */
  | 'short'
  /** The bank said no. */
  | 'failed'
  /** The person's to make, and why. */
  | 'yours'
  /** Shown as it would be if North couldn't move money. */
  | 'plain'

export type ListedMove = {
  key: string; pence: number; is: MoveIs
  transfer?: Transfer
  why?: YoursReason
  /** On a `short` one, when the bank has since said: what it holds and how much more it needs. */
  short?: { heldPence: number; shortPence: number }
  /** On a `held` one, the one that has to be over with first. */
  waitsFor?: Transfer
  /** On a `half-made` one of this viewer's that the server won't have finished: as much has moved by hand since, or that connection has ended. */
  noFinish?: true
  /** This viewer can finish it or try it again. */
  canTry?: true
  /** It has its own Move. */
  ownButton?: true
}

export type ListButton =
  | { kind: 'moving'; place: number; count: number; /** Someone else pressed. */ by?: string; /** More are waiting, so it can be stopped. */ canStop: boolean }
  | { kind: 'finish' | 'again'; move: ListedMove }
  /** Something was moved by hand, and nobody has said yet whether it was one of these. `left` could still be moved, and `ticked` have been said to be done. */
  | { kind: 'answer'; left: number; ticked: number }
  /** `rest`: some of the list has been dealt with. */
  | { kind: 'all'; moves: ListedMove[]; pence: number; rest: boolean }

export type ListNotice =
  /** `by`: who can approve it, when that isn't the viewer. */
  | { kind: 'approve-again'; by?: string }
  /** `everyone`: neither adult has it on. `halfPence`: what's half made and can be finished once it's on. */
  | { kind: 'off'; everyone: boolean; halfPence?: number }
  /** `fits`: some of them could still go today. */
  | { kind: 'over-day'; leftPence: number; pence: number; fits: boolean }

export type MoveList = {
  /** North has something to offer or to say here. If not, the page is as it would be without it. */
  shown: boolean
  /** The viewer has it turned on. */
  on: boolean
  moves: ListedMove[]
  /** Moves under way that the page no longer asks for. */
  extra: ListedMove[]
  button?: ListButton
  notice?: ListNotice
  /** Not read since North opened, and North may have moved some: nobody should move one by hand yet. */
  unread?: true
}

/** What this device has pressed and not yet read back. `ids` are the moves', in the order of `keys`. `retry`: one already on the server. */
export type Pressed = { keys: string[]; ids: string[]; retry?: true }

const last = <T>(rows: readonly T[], fits: (row: T) => boolean): T | undefined => rows.filter(fits).at(-1)
const same = (a: MoveEnd | undefined, b: MoveEnd) => a?.kind === b.kind && a.sourceId === b.sourceId
const between = (move: Pick<AskedMove, 'from' | 'to'>) => (transfer: Transfer) => same(move.from, transfer.from) && same(move.to, transfer.to)
/** On its way, or stopped part-way or refused, until someone has tried it again or left it. */
const isUnfinished = ({ state }: Transfer) => state !== 'done' && state !== 'not-moved' && state !== 'left'
/** Money may be on its way, or in a main balance. Nothing else on its list is moved until that's over, and it's shown even when nothing asks for it. On payday that's also one that failed while it can still turn up, as its step can have changed pot. */
export const isOut = (transfer: Transfer) => isUnfinished(transfer) && (transfer.state !== 'failed' || transfer.process === 'payday' && !transfer.canLeave)
export const sumOf = (moves: readonly { pence: number }[]): number => moves.reduce((sum, move) => sum + move.pence, 0)

/** Moves saved by one press are saved within a moment of each other. */
const ONE_PRESS_MS = 2000
/** The moves pressed for together with this one, in order. */
export function sameRun(list: readonly Transfer[], one: Transfer): Transfer[] {
  const mine = list.filter(row => row.process === one.process && row.adultId === one.adultId), at = mine.indexOf(one)
  const near = (a: Transfer, b: Transfer) => Math.abs(Date.parse(a.startedAt) - Date.parse(b.startedAt)) <= ONE_PRESS_MS
  let start = at, end = at
  while (start > 0 && near(mine[start - 1]!, mine[start]!)) start -= 1
  while (end < mine.length - 1 && near(mine[end]!, mine[end + 1]!)) end += 1
  return mine.slice(start, end + 1)
}

type Given = {
  asked: readonly AskedMove[]
  transfers: Transfers | undefined
  process: MoveProcess
  /** Which of the process's moves are this page's, when it has several lists. All of them without it. */
  ours?: (transfer: Transfer) => boolean
  viewer: string
  /** Requests to the bank are stopped for the household. */
  stopped?: boolean
  pressed?: Pressed | null
  /** The server said just now that these stay with the person. */
  refused?: ReadonlyMap<string, YoursReason>
  /** The server said just now that this viewer can't move money, so the moves are the person's as before. */
  unable?: boolean
  /** The page's list shows some that are done. */
  made?: boolean
  /** Something moved by hand is new, so the person is asked what's already done before North offers to move any. */
  asks?: boolean
  /** How many the person has said are done. */
  ticked?: number
  /** Whether a time is on the page's day. */
  isToday: (iso: string) => boolean
  /** When the viewer's own access to the bank last worked. */
  workedAt?: string
}

export function moveList({ asked, transfers, process, ours = () => true, viewer, stopped = false, pressed, refused, unable = false, made = false, asks = false, ticked = 0, isToday, workedAt }: Given): MoveList {
  if (!transfers) return { shown: false, on: false, moves: asked.map(({ key, pence }) => ({ key, pence, is: 'plain' })), extra: [] }
  const on = transfers.onAdultIds.includes(viewer) && !stopped && !transfers.kept
  const list = transfers.list.filter(row => row.process === process && ours(row))
  const running = list.filter(row => row.state === 'moving')
  /** Pressed here, and the server's own word on it not read yet. */
  const isPressed = (key: string) => !!pressed?.keys.includes(key)
  const latest = (move: AskedMove) => last(transfers.list, row => isUnfinished(row) && between(move)(row)) ?? last(list, between(move))

  /** The viewer's access has gone, or the bank turned it away since it last worked. */
  const turnedAway = (row: Transfer) => row.reason === 'approve-again' && isToday(row.startedAt) && (!workedAt || Date.parse(workedAt) <= Date.parse(row.startedAt))
  const mustApprove = asked.some(move => move.way === 'approve-again') || asked.some(move => move.way === 'open') && list.some(row => row.adultId === viewer && turnedAway(row))

  const underWay = (transfer: Transfer): Pick<ListedMove, 'is' | 'transfer' | 'canTry' | 'noFinish'> => {
    const canTry = on && !mustApprove && transfer.canRetry ? { canTry: true as const } : {}
    switch (transfer.state) {
      case 'moving': return { is: transfer === running[0] || !list.includes(transfer) ? 'moving' : 'held', transfer }
      case 'unsure': return { is: 'unsure', transfer }
      // Only whoever pressed can finish it.
      case 'half-made': return { is: 'half-made', transfer, ...canTry, ...transfer.adultId === viewer && !transfer.canRetry && transfer.canLeave ? { noFinish: true as const } : {} }
      case 'failed': return { is: 'failed', transfer, ...canTry }
      default: return { is: 'moving', transfer }
    }
  }

  /** The server starts nothing for the same amount out of, or into, the same pot as one that isn't finished, in case they're the same money. */
  const blocks = ({ pence, from, to }: AskedMove) => transfers.list.find(row => isUnfinished(row) && row.pence === pence && ([[from, row.from], [to, row.to]] as const).some(([end, own]) => own.kind === 'pot' && same(end, own)))
  const onItsWay = last(list, isOut)
  const listed = (move: AskedMove): ListedMove => {
    const { key, pence, way } = move, transfer = latest(move)
    if (isPressed(key)) return { key, pence: pressed!.retry && transfer ? transfer.pence : pence, is: key === pressed!.keys[0] ? 'moving' : 'held', ...transfer ? { transfer } : {} }
    if (transfer && isUnfinished(transfer)) {
      const state = underWay(transfer)
      // The same key moves the same amount, so it can't be tried again once less is asked for.
      if (state.is === 'failed' && (transfer.pence > pence || asks || onItsWay && onItsWay !== transfer)) delete state.canTry
      return { key, pence: transfer.pence, ...state }
    }
    if (!on || unable || way === 'theirs') return { key, pence, is: 'plain' }
    const waitsFor = onItsWay ?? blocks(move)
    if (waitsFor) return { key, pence, is: 'held', ...running.length ? {} : { waitsFor } }
    const yours = refused?.get(key) ?? (way === 'not-linked' || way === 'across-accounts' ? way : pence > transfers.perMovePence ? 'over-move-limit' : undefined)
    if (yours) return { key, pence, is: 'yours', why: yours }
    const since = (iso: string | undefined) => !!iso && !!transfer && Date.parse(iso) > Date.parse(transfer.startedAt)
    if (transfer?.state === 'left' && !transfer.bankMoves.length && transfer.pence === pence && !since(move.movedAt)) return { key, pence, is: 'yours', why: 'left', transfer }
    if (transfer?.state === 'not-moved' && transfer.reason === 'too-little-money' && isToday(transfer.startedAt) && !mustApprove && !asks) {
      const { held } = move, isShort = !!held && held.pence < pence
      // Topped up since, it's an ordinary move again.
      if (isShort || !since(held?.at)) return { key, pence, is: 'short', transfer, canTry: true, ...isShort ? { short: { heldPence: held.pence, shortPence: pence - held.pence } } : {} }
    }
    return { key, pence, is: 'todo' }
  }

  const moves = asked.map(listed)
  const covered = new Set(moves.flatMap(move => move.transfer?.id ?? []))
  // One that failed is listed only when it holds another up, so it can be left. Nothing asks for it, so it isn't tried again.
  const holding = new Set(moves.flatMap(move => move.waitsFor ?? []))
  const extra = list.filter(row => (isOut(row) || holding.has(row)) && !covered.has(row.id)).map((row): ListedMove => {
    const { canTry, ...rest } = underWay(row)
    return { key: `transfer:${row.id}`, pence: row.pence, ...rest, ...canTry && row.state !== 'failed' ? { canTry } : {}, ...pressed?.retry && pressed.ids.includes(row.id) ? { is: 'moving' as const } : {} }
  })
  const all = [...moves, ...extra], todo = moves.filter(move => move.is === 'todo')
  const sent = pressed && !pressed.retry && !pressed.ids.every(id => transfers.list.some(row => row.id === id))

  const open = moves.filter(move => move.is === 'todo' || move.is === 'failed').length, isAsking = asks && open > 0 && !onItsWay
  const button = (): ListButton | undefined => {
    if (sent) return { kind: 'moving', place: 1, count: pressed.ids.length, canStop: false }
    if (pressed?.retry) return { kind: 'moving', place: 1, count: 1, canStop: false }
    const current = running[0] ?? last(list, row => row.state === 'confirming')
    if (current) {
      const run = sameRun(list, current)
      return { kind: 'moving', place: run.indexOf(current) + 1, count: run.length, canStop: running.length > 1, ...current.adultId !== viewer ? { by: current.adultId } : {} }
    }
    if (mustApprove || !on || unable) return undefined
    const stuck = (is: MoveIs) => all.find(move => move.is === is && move.canTry)
    const half = stuck('half-made'), again = stuck('short') ?? stuck('failed')
    if (half) return { kind: 'finish', move: half }
    if (isAsking) return { kind: 'answer', left: open, ticked }
    if (again) return { kind: 'again', move: again }
    if (!todo.length || overDay) return undefined
    return { kind: 'all', moves: todo, pence: sumOf(todo), rest: made || all.some(move => !['todo', 'yours', 'plain'].includes(move.is)) }
  }

  const leftPence = Math.max(0, transfers.perDayPence - transfers.usedTodayPence)
  const overDay = todo.length > 0 && sumOf(todo) > leftPence
  const pressing = button()
  const notice = (): ListNotice | undefined => {
    if (running.length || pressed) return undefined
    const half = all.find(move => move.is === 'half-made' && move.transfer!.canRetry)
    const waits = (reason: string) => moves.some(move => { const row = latest(asked.find(each => each.key === move.key)!); return row?.state === 'not-moved' && row.reason === reason && isToday(row.startedAt) }) || all.some(move => move.is === 'half-made' && move.transfer!.reason === reason)
    if (mustApprove && on) return todo.length || half ? { kind: 'approve-again' } : undefined
    if (!on && waits('turned-off')) return { kind: 'off', everyone: !transfers.onAdultIds.length || stopped, ...half ? { halfPence: half.pence } : {} }
    // The other adult's list stopped there, and this one can't go on with it.
    const by = !todo.length ? last(list, row => row.adultId !== viewer && row.reason === 'approve-again' && isToday(row.startedAt))?.adultId : undefined
    if (by && waits('approve-again')) return { kind: 'approve-again', by }
    // Finishing doesn't count again, so the day's limit is no reason not to.
    if (overDay && !mustApprove && pressing?.kind !== 'finish' && pressing?.kind !== 'answer') return { kind: 'over-day', leftPence, pence: sumOf(todo), fits: todo.some(move => move.pence <= leftPence) }
    return undefined
  }

  const said = notice()
  if (said?.kind === 'over-day' && !said.fits) for (const move of todo) move.is = 'plain'
  // The last one left has only the button under the list.
  else if (!mustApprove && pressing?.kind !== 'answer' && !(pressing?.kind === 'all' && todo.length === 1)) for (const move of todo) move.ownButton = true
  // Only one can have the main button, so any other that can be tried again has its own.
  for (const move of all) if (move.canTry && !(pressing && 'move' in pressing && pressing.move === move)) move.ownButton = true

  const shown = on && !unable && (made || moves.some(move => move.is !== 'plain')) || all.some(move => move.transfer && move.is !== 'plain') || !!pressing || !!said
  return { shown, on: on && !unable, moves, extra, ...transfers.kept ? { unread: true as const } : {}, ...pressing ? { button: pressing } : {}, ...said ? { notice: said } : {} }
}

/** What of it can be kept on a device: that North can move money here, and what wasn't settled when last read, with nothing to press. */
export function unsettled(transfers: Transfers | undefined): Transfers | undefined {
  const list = (transfers?.list ?? []).filter(isUnfinished).map(({ reason, ...row }): Transfer => { void reason; return { ...row, state: row.state === 'half-made' ? 'half-made' : 'unsure', canRetry: false, canLeave: false } })
  return transfers && (list.length || transfers.onAdultIds.length) ? { ...transfers, kept: true, list } : undefined
}

/** Who had North make a move the bank shows, made at `at`. Nobody when it was made some other way. */
export function movedByNorth(transfers: Transfers | undefined, move: Pick<AskedMove, 'from' | 'to'>, at: string): string | undefined {
  /** The bank's clock and the server's can differ a little, and a list takes a minute or two. */
  const isNear = (row: Transfer) => { const after = Date.parse(at) - Date.parse(row.startedAt); return after > -60_000 && after < 10 * 60_000 }
  return last(transfers?.list ?? [], row => row.state === 'done' && between(move)(row) && isNear(row))?.adultId
}
