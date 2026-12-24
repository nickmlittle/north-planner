import { expect, it } from 'vitest'
import { moveList, movedByNorth, unsettled, type AskedMove, type MoveEnd, type Transfer, type Transfers } from './northMoves'

const pot = (id: string): MoveEnd => ({ kind: 'pot', sourceId: id }), HUB = pot('amex')
const at = (minute: number, second = 0) => new Date(Date.UTC(2026, 11, 17, 9, minute, second)).toISOString()
const isToday = (iso: string) => iso.startsWith('2026-12-17')
const ask = (id: string, pence: number, more: Partial<AskedMove> = {}): AskedMove => ({ key: id, pence, way: 'open', from: pot(id), to: HUB, ...more })
const sent = (id: string, pence: number, state: Transfer['state'], more: Partial<Transfer> = {}): Transfer => ({
  id: `t-${id}`, process: 'amex', adultId: 'ada', from: pot(id), to: HUB, pence, startedAt: at(41), state, canRetry: state === 'failed' || state === 'half-made', canLeave: state === 'failed' || state === 'half-made', bankMoves: [], ...more,
})
const server = (list: Transfer[] = [], more: Partial<Transfers> = {}): Transfers => ({ onAdultIds: ['ada', 'ben'], perMovePence: 1000000, perDayPence: 5000000, record: 'as-read', usedTodayPence: 0, seen: list.length, list, ...more })
const THREE = [ask('groceries', 8420), ask('spending', 6600), ask('subs', 2199)]
const read = (list: Transfer[] = [], more: Partial<Parameters<typeof moveList>[0]> = {}) => moveList({ asked: THREE, transfers: server(list), process: 'amex', viewer: 'ada', isToday, ...more })
const is = (result: ReturnType<typeof read>) => result.moves.map(move => move.is)
const own = (result: ReturnType<typeof read>) => result.moves.map(move => !!move.ownButton)

it('changes nothing with no word from the server, or with it off and nothing under way', () => {
  for (const transfers of [undefined, server([], { onAdultIds: [] }), server([], { onAdultIds: ['ben'] })]) {
    const result = read([], { transfers })
    expect(result).toMatchObject({ shown: false, on: false, extra: [] })
    expect(is(result)).toEqual(['plain', 'plain', 'plain'])
    expect(result.button ?? result.notice).toBeUndefined()
  }
  expect(read([], { stopped: true }).shown).toBe(false)
  expect(read([], { asked: THREE.map(move => ({ ...move, way: 'theirs' as const })) }).shown).toBe(false)
})

it('offers each move and all of them, and only the one button for the last', () => {
  const all = read()
  expect(all.button).toMatchObject({ kind: 'all', pence: 17219, rest: false })
  expect(own(all)).toEqual([true, true, true])
  const one = read([], { asked: [THREE[0]!], made: true })
  expect(one.button).toMatchObject({ kind: 'all', pence: 8420, rest: true })
  expect(own(one)).toEqual([false])
})

it('counts through the moves pressed for together', () => {
  const list = [sent('groceries', 8420, 'confirming'), sent('spending', 6600, 'moving', { startedAt: at(41, 1) }), sent('subs', 2199, 'moving', { startedAt: at(41, 1) })]
  const mine = read(list)
  expect(is(mine)).toEqual(['moving', 'moving', 'held'])
  expect(mine.moves[2]).not.toHaveProperty('waitsFor')
  expect(mine.button).toEqual({ kind: 'moving', place: 2, count: 3, canStop: true })
  expect(own(mine)).toEqual([false, false, false])
  expect(read(list, { viewer: 'ben' }).button).toMatchObject({ by: 'ada', canStop: true })
  // Someone who hasn't turned it on is told too, and is offered no amount to move by hand.
  const off = read(list, { viewer: 'ben', transfers: server(list, { onAdultIds: ['ada'] }) })
  expect(off).toMatchObject({ shown: true, on: false, button: { by: 'ada' } })
  expect(is(off)).toEqual(['moving', 'moving', 'held'])
  // An earlier press isn't part of this one.
  expect(read([sent('subs', 100, 'done', { id: 'early', startedAt: at(30) }), ...list]).button).toMatchObject({ place: 2, count: 3 })
})

it('shows what was pressed before the server has said anything', () => {
  const result = read([], { pressed: { keys: ['groceries', 'spending'], ids: ['a', 'b'] } })
  expect(is(result)).toEqual(['moving', 'held', 'todo'])
  expect(result.button).toEqual({ kind: 'moving', place: 1, count: 2, canStop: false })
  const again = read([sent('groceries', 8420, 'failed')], { pressed: { keys: ['groceries'], ids: ['t-groceries'], retry: true } })
  expect(is(again)[0]).toBe('moving')
  expect(again.button).toMatchObject({ kind: 'moving', count: 1 })
})

it('keeps money that is out in view when nothing asks for it any more', () => {
  for (const state of ['moving', 'confirming', 'unsure', 'half-made'] as const) expect(read([sent('holidays', 500, state)]).extra).toMatchObject([{ key: 'transfer:t-holidays', pence: 500 }])
  expect(read([sent('holidays', 500, 'failed'), sent('bills', 5, 'done')]).extra).toEqual([])
  expect(read([sent('holidays', 500, 'half-made')], { asked: [] })).toMatchObject({ shown: true, button: { kind: 'finish', move: { pence: 500 } } })
})

it('says how short a pot is, until it holds enough', () => {
  const list = [sent('groceries', 8420, 'not-moved', { reason: 'too-little-money' })]
  const held = (pence: number, when: string) => read(list, { asked: [ask('groceries', 8420, { held: { pence, at: when } }), ...THREE.slice(1)] })
  expect(held(6010, at(30)).moves[0]).toMatchObject({ is: 'short', short: { heldPence: 6010, shortPence: 2410 } })
  expect(held(6010, at(30)).button).toMatchObject({ kind: 'again', move: { key: 'groceries' } })
  // The last reading had enough, and the bank knew better.
  expect(held(9000, at(30)).moves[0]).toMatchObject({ is: 'short' })
  expect(held(9000, at(30)).moves[0]).not.toHaveProperty('short')
  expect(held(9000, at(50)).moves[0]).toMatchObject({ is: 'todo' })
  expect(read([{ ...list[0]!, startedAt: '2026-12-16T09:00:00.000Z' }]).moves[0]).toMatchObject({ is: 'todo' })
})

it('gives every other move that can be tried its own button', () => {
  const list = ['groceries', 'spending'].map(id => sent(id, 6600, 'not-moved', { reason: 'too-little-money' }))
  const result = read(list)
  expect(result.button).toMatchObject({ kind: 'again', move: { key: 'groceries' } })
  expect(own(result)).toEqual([false, true, true])
})

it('tries a refused move again only while as much is still asked for', () => {
  const failed = (pence: number) => read([sent('groceries', pence, 'failed', { reason: 'bank-refused' })])
  expect(failed(8420).button).toMatchObject({ kind: 'again', move: { key: 'groceries', pence: 8420 } })
  expect(failed(9999).moves[0]).toMatchObject({ is: 'failed', pence: 9999 })
  expect(failed(9999).moves[0]).not.toHaveProperty('canTry')
})

it('leaves a move with the person until something about it changes', () => {
  const list = [sent('groceries', 8420, 'left')], first = (move: AskedMove) => read(list, { asked: [move] }).moves[0]
  expect(first(THREE[0]!)).toMatchObject({ is: 'yours', why: 'left' })
  expect(first(ask('groceries', 8500))).toMatchObject({ is: 'todo' })
  expect(first(ask('groceries', 8420, { movedAt: at(50) }))).toMatchObject({ is: 'todo' })
  expect(first(ask('groceries', 8420, { movedAt: at(30) }))).toMatchObject({ is: 'yours' })
})

it('leaves with the person what North can’t make', () => {
  const asked = [ask('a', 1000001), ask('b', 1000000), ask('c', 5, { way: 'not-linked' }), ask('d', 5, { way: 'across-accounts' })]
  const result = read([], { asked, refused: new Map([['b', 'across-accounts']]) })
  expect(result.moves.map(move => move.why)).toEqual(['over-move-limit', 'across-accounts', 'not-linked', 'across-accounts'])
  expect(result.button).toBeUndefined()
  expect(read([], { asked: asked.slice(0, 2) }).button).toMatchObject({ kind: 'all', pence: 1000000 })
})

it('offers only single moves when they come to more than is left for the day', () => {
  const left = (pence: number) => read([], { transfers: server([], { usedTodayPence: 5000000 - pence }) })
  expect(left(17219).button).toMatchObject({ kind: 'all' })
  expect(left(17218)).toMatchObject({ notice: { kind: 'over-day', leftPence: 17218, pence: 17219, fits: true } })
  expect(left(17218).button).toBeUndefined()
  expect(own(left(17218))).toEqual([true, true, true])
  // None of them fits, so they're the person's.
  expect(left(2000)).toMatchObject({ notice: { fits: false } })
  expect(is(left(2000))).toEqual(['plain', 'plain', 'plain'])
})

it('asks for approval when the bank turned this adult away, until it works again', () => {
  const list = [sent('groceries', 8420, 'done'), sent('spending', 6600, 'not-moved', { reason: 'approve-again' }), sent('subs', 2199, 'not-moved', { reason: 'approve-again' })]
  const asked = THREE.slice(1)
  const away = read(list, { asked, workedAt: at(12) })
  expect(away.notice).toEqual({ kind: 'approve-again' })
  expect(away.button).toBeUndefined()
  expect(own(away)).toEqual([false, false])
  expect(read(list, { asked, workedAt: at(50) }).button).toMatchObject({ kind: 'all' })
  expect(read([], { asked: asked.map(move => ({ ...move, way: 'approve-again' as const })) }).notice).toEqual({ kind: 'approve-again' })
  // Ben can carry on by himself if his own access works, and is told who can approve it if he has none.
  expect(read(list, { asked, viewer: 'ben' }).notice).toBeUndefined()
  expect(read(list, { asked: asked.map(move => ({ ...move, way: 'theirs' as const })), viewer: 'ben' }).notice).toEqual({ kind: 'approve-again', by: 'ada' })
})

it('gives the moves back when it was turned off, and says what is half made', () => {
  const rest = sent('subs', 2199, 'not-moved', { reason: 'turned-off' })
  const off = read([rest], { transfers: server([rest], { onAdultIds: [] }) })
  expect(off).toMatchObject({ shown: true, on: false, notice: { kind: 'off', everyone: true } })
  expect(is(off)).toEqual(['plain', 'plain', 'plain'])
  expect(read([rest], { transfers: server([rest], { onAdultIds: ['ben'] }) }).notice).toMatchObject({ everyone: false })
  const half = sent('spending', 6600, 'half-made', { reason: 'turned-off' })
  const halfOff = read([half], { transfers: server([half], { onAdultIds: [] }) })
  expect(halfOff.notice).toEqual({ kind: 'off', everyone: true, halfPence: 6600 })
  expect(halfOff.button).toBeUndefined()
  // On again, it's an ordinary list.
  expect(read([rest]).notice).toBeUndefined()
})

it('knows who had North make a move the bank shows', () => {
  const transfers = server([sent('groceries', 8420, 'done', { adultId: 'ben' })])
  expect(movedByNorth(transfers, THREE[0]!, at(42))).toBe('ben')
  expect(movedByNorth(transfers, THREE[0]!, at(58))).toBeUndefined()
  expect(movedByNorth(transfers, THREE[1]!, at(42))).toBeUndefined()
})

it('waits for the bank’s record, and shows the amount on its way', () => {
  const result = read([sent('groceries', 8420, 'confirming')], { asked: [ask('groceries', 9000), THREE[1]!] })
  expect(result.moves).toMatchObject([{ is: 'moving', pence: 8420 }, { is: 'held', waitsFor: { id: 't-groceries' } }])
  expect(result.button).toEqual({ kind: 'moving', place: 1, count: 1, canStop: false })
})

it('moves nothing else while its own money may be on its way, for either adult', () => {
  for (const state of ['confirming', 'unsure', 'half-made'] as const) for (const viewer of ['ada', 'ben']) {
    const result = read([sent('spending', 6600, state)], { viewer })
    expect(is(result).filter(each => each !== 'held')).toHaveLength(1)
    expect([result.moves[0]!.waitsFor?.id, result.moves[0]!.ownButton, result.button?.kind === 'all']).toEqual(['t-spending', undefined, false])
  }
  // Nor when nothing asks for that one, or it's going back.
  expect(is(read([sent('groceries', 100, 'half-made', { from: HUB, to: pot('groceries') })]))).toEqual(['held', 'held', 'held'])
})

it('finishes a half-made move first, and either adult can leave it', () => {
  const list = [sent('spending', 6600, 'half-made', { reason: 'bank-refused' })]
  expect(read(list).button).toMatchObject({ kind: 'finish', move: { key: 'spending', pence: 6600, canTry: true } })
  const theirs = read([{ ...list[0]!, canRetry: false }], { viewer: 'ben' })
  expect(theirs.moves[1]).toMatchObject({ is: 'half-made', transfer: { canLeave: true } })
  expect([theirs.moves[1]!.canTry, theirs.moves[1]!.noFinish, theirs.button]).toEqual([undefined, undefined, undefined])
  // The server won't have it finished, because as much has moved by hand since, or that connection has ended.
  expect(read([{ ...list[0]!, canRetry: false }]).moves[1]).toMatchObject({ is: 'half-made', noFinish: true })
  expect(read([{ ...list[0]!, canRetry: false, canLeave: false }]).moves[1]).not.toHaveProperty('noFinish')
})

it('holds only what the server would refuse for one the bank refused: the same amount at the same pot', () => {
  const failed = sent('groceries', 8420, 'failed'), asked = [...THREE, ask('holidays', 8420)]
  const result = read([failed], { asked })
  expect(is(result)).toEqual(['failed', 'todo', 'todo', 'held'])
  expect(result.moves[3]!.waitsFor).toMatchObject({ id: 't-groceries' })
  expect(result.button).toMatchObject({ kind: 'again' })
  expect(own(result)).toEqual([false, true, true, false])
  // Left or tried again, it holds nothing.
  for (const state of ['left', 'done'] as const) expect(is(read([{ ...failed, state }], { asked })).slice(1)).toEqual(['todo', 'todo', 'todo'])
  // Nothing asks for it now, so it's listed to be left.
  const alone = read([failed], { asked: asked.slice(1) })
  expect(is(alone)).toEqual(['todo', 'todo', 'held'])
  expect(alone.extra).toMatchObject([{ is: 'failed', transfer: { canLeave: true } }])
  expect(alone.extra[0]).not.toHaveProperty('canTry')
  expect(alone.button).toMatchObject({ kind: 'all', moves: [{ key: 'spending' }, { key: 'subs' }], rest: true })
})

it('isn’t held by another list’s run, but never offers a move it has under way', () => {
  const result = read([sent('groceries', 8420, 'moving', { process: 'payday' })])
  expect(is(result)).toEqual(['moving', 'todo', 'todo'])
  expect(result.button).toMatchObject({ kind: 'all', pence: 8799 })
})

it('asks what’s already done before it offers to move any', () => {
  const asks = (list: Transfer[] = [], more = {}) => read(list, { asks: true, ...more })
  expect(asks().button).toEqual({ kind: 'answer', left: 3, ticked: 0 })
  expect(own(asks())).toEqual([false, false, false])
  expect(asks([], { asked: THREE.slice(1), ticked: 1, made: true }).button).toEqual({ kind: 'answer', left: 2, ticked: 1 })
  // Its own money comes first. One that didn't move waits for the answer.
  expect(asks([sent('groceries', 8420, 'half-made')]).button).toMatchObject({ kind: 'finish' })
  const failed = asks([sent('groceries', 8420, 'failed')])
  expect([failed.button, failed.moves[0]!.canTry]).toEqual([{ kind: 'answer', left: 3, ticked: 0 }, undefined])
  const short = asks([sent('groceries', 8420, 'not-moved', { reason: 'too-little-money' })])
  expect([short.button, short.moves[0]!.is]).toEqual([{ kind: 'answer', left: 3, ticked: 0 }, 'todo'])
  // It says nothing where there's nothing North could move.
  expect(asks([], { asked: [ask('a', 1000001)] }).button).toBeUndefined()
  expect(asks([], { transfers: server([], { onAdultIds: [] }) })).toMatchObject({ shown: false })
  expect(asks([], { transfers: server([], { usedTodayPence: 5000000 }) })).toMatchObject({ button: { kind: 'answer' } })
  expect(asks([], { transfers: server([], { usedTodayPence: 5000000 }) }).notice).toBeUndefined()
})

it('keeps only what wasn’t settled, as something not to touch and nothing to press', () => {
  expect(unsettled(undefined)).toBeUndefined()
  expect(unsettled(server([sent('groceries', 8420, 'done')], { onAdultIds: [] }))).toBeUndefined()
  const kept = unsettled(server([sent('groceries', 8420, 'moving'), sent('spending', 6600, 'half-made', { reason: 'turned-off' }), sent('subs', 2199, 'done')]))!
  expect(kept.list.map(row => [row.state, row.reason, row.canRetry, row.canLeave])).toEqual([['unsure', undefined, false, false], ['half-made', undefined, false, false]])
  const result = read([], { transfers: kept })
  expect(is(result)).toEqual(['unsure', 'half-made', 'plain'])
  expect(result.unread).toBe(true)
  expect(result.button ?? result.notice).toBeUndefined()
})

it('lets a half-made move be finished whatever is left for the day', () => {
  const result = read([sent('groceries', 8420, 'half-made')], { transfers: server([sent('groceries', 8420, 'half-made')], { usedTodayPence: 5000000 }) })
  expect(result.button).toMatchObject({ kind: 'finish' })
  expect(result.notice).toBeUndefined()
})

