// Random weeks of buying, moving and mishaps, with where the money truly is kept beside them. North only sees the bank's record.
import { expect, it } from 'vitest'
import { amexScene } from '../test/amexScene'
import { transfer, transfers } from '../test/northMoves'
import { localDate } from './cardTracker'
import { moveList, type AskedMove, type ListedMove, type Transfer } from './northMoves'

const POTS = ['groceries', 'holidays'], DAY = 24 * 60, LAST = 22 * DAY
function chooser(seed: number) {
  let state = seed * 7919 % 2147483647 || 1
  const below = (most: number) => { state = state * 48271 % 2147483647; return Math.floor(state / 2147483647 * most) }
  return { below, chance: (percent: number) => below(100) < percent, pick: <T>(from: readonly T[]) => from[below(from.length)]! }
}

function play(seed: number, hasHands: boolean) {
  const { below, chance, pick } = chooser(seed), at = amexScene(), sent: Transfer[] = [], log: string[] = [], isBackOf = new Map<string, boolean>()
  /** What's due into the Amex pot from each, and what has truly gone or is on its way there. */
  const due: Record<string, number> = {}, gone: Record<string, number> = {}, passing: { potId: string; pence: number }[] = []
  let minute = 0, count = 0, presses = 0, asked = 0, isSortedAgain = false
  const later = (most: number) => { minute += 1 + below(most); at.on(1 + Math.floor(minute / DAY), Math.floor(minute % DAY / 60), minute % 60) }
  const note = (text: string) => { log.push(`${at.now().toISOString().slice(5, 16)} ${text}`) }
  const potOf = (key: string) => key.replace(/^pot:/, ''), add = (sums: Record<string, number>, potId: string, pence: number) => { sums[potId] = (sums[potId] ?? 0) + pence }
  const end = (potId: string) => ({ kind: 'pot' as const, sourceId: `source-${potId}` })
  const fail = (why: string): never => { throw new Error(`${why} (${seed})\n${log.join('\n')}\n${JSON.stringify({ open: at.open(), byHand: at.byHand(), due, gone })}`) }

  const look = () => {
    const open = at.open(), asks = at.byHand()[0] === 'asks'
    const asking = open.map(({ key, pence, isBack, movedAt }): AskedMove => ({ key: `${key}${isBack ? ':back' : ''}`, pence, way: 'open', from: end(isBack ? 'amex-pot' : potOf(key)), to: end(isBack ? potOf(key) : 'amex-pot'), ...movedAt ? { movedAt } : {} }))
    return { open, asks, list: moveList({ asked: asking, transfers: transfers(sent), process: 'amex', viewer: 'ada', asks, isToday: iso => localDate(new Date(iso)) === localDate(at.now()) }) }
  }
  const laneOf = (key: string) => ({ potId: potOf(key).replace(':back', ''), sign: key.endsWith(':back') ? -1 : 1 })
  const remains = (potId: string) => (due[potId] ?? 0) - (gone[potId] ?? 0)
  /** Whether moving this could move money again. By hand, some can have gone that North hasn't counted. Then it can ask for less than is left, and for more only with the list showing at least that much that could be it. */
  const isWrong = ({ key, pence }: ListedMove) => {
    const { potId, sign } = laneOf(key), left = sign * remains(potId)
    if (!hasHands) return isSortedAgain ? pence > Math.max(0, left) : pence !== left
    const shown = at.byHand().slice(2).filter(row => row!.includes(potId) || row!.includes('amex-pot')).reduce((sum, row) => sum + parseInt(row!), 0)
    return pence - Math.max(0, left) > shown
  }

  /** The bank takes one half, or both. */
  const post = (row: Transfer, half?: 'out') => {
    const { potId, sign } = laneOf(row.id.split('#')[1]!), [from, to] = sign > 0 ? [potId, 'amex-pot'] : ['amex-pot', potId]
    if (!row.bankMoves.length) { row.bankMoves = [at.push(from, -row.pence, half ? { northHalf: true } : { pairId: `north-${row.id}` })]; add(gone, potId, sign * row.pence); if (half) return }
    if (half) return
    // The half that was there is one of a pair once the other arrives.
    at.pair(row.bankMoves[0]!.providerId, `north-${row.id}`); row.bankMoves = [...row.bankMoves, at.push(to, row.pence, { pairId: `north-${row.id}` })]
  }
  const set = (row: Transfer, state: Transfer['state']) => { row.state = state; row.canRetry = row.canLeave = state === 'failed' || state === 'half-made' }
  const makes = (row: Transfer) => {
    const how = below(10)
    if (how < 6) { post(row); set(row, 'done') } else if (how < 7) { post(row, 'out'); set(row, 'half-made') } else if (how < 8) set(row, 'failed')
    else { set(row, 'unsure'); isBackOf.set(row.id, chance(50)) }
    note(`North ${row.id} ${row.pence}: ${row.state}`)
    return row.state === 'done'
  }
  /** The bank's record says what came of one it didn't answer for. */
  const settle = (row: Transfer) => { if (isBackOf.get(row.id)) { post(row); set(row, 'done') } else set(row, 'failed'); note(`the bank says ${row.id} is ${row.state}`) }

  const press = (moves: readonly ListedMove[], isAsking: boolean) => {
    if (isAsking) fail('sent with something new to ask about')
    if (sent.some(row => ['moving', 'unsure', 'half-made'].includes(row.state))) fail('sent while money may be on its way')
    presses += 1
    let stopped = false
    for (const move of moves) {
      const { potId, sign } = laneOf(move.key)
      if (isWrong(move)) fail(`would move ${sign * move.pence} for ${potId}, with ${remains(potId)} to go`)
      if (sent.some(row => !['done', 'left', 'not-moved'].includes(row.state) && row.pence === move.pence && row.id.split('#')[1] === move.key)) fail('sent the same again')
      const row = transfer(`${count += 1}#${move.key}`, potId, move.pence, 'not-moved', at.now().toISOString(), { ...sign < 0 ? { back: true } : {}, reason: 'not-reached' })
      sent.push(row); at.norths.push(row)
      if (!stopped) stopped = !makes(row)
    }
  }
  /** Whoever took money out into the main balance puts it where it was going in the end. */
  const carryOn = () => { for (const { potId, pence } of passing.splice(0)) { at.push(pence > 0 ? 'amex-pot' : potId, Math.abs(pence)); note(`hand on ${pence} ${potId}`); later(5) } }
  /** Someone who ticks only what's truly done, and finishes what's done in part first. */
  const answer = () => {
    asked += 1; carryOn()
    for (const potId of POTS) for (let turn = 0; turn < 4; turn += 1) {
      const row = at.open().find(each => potOf(each.key) === potId), left = remains(potId)
      if (!row || (row.isBack ? -row.pence : row.pence) === left) break
      if (left) { note(`hand ${potId} the last ${left}`); at.straight(left, potId); add(gone, potId, left) } else { note(`tick ${potId} ${row.pence}`); at.tick(potId) }
      later(3)
    }
    at.seen(); note('the rest aren’t done')
  }

  while (minute < LAST) {
    later(pick([20, 200, DAY]))
    if (chance(60)) carryOn()
    const { open, asks, list } = look(), what = chance(8) ? 12 : below(hasHands ? 12 : 9), halfs = [...list.moves, ...list.extra]
    // Whatever is offered is what's truly left, unless there's something to ask about first, or the list shows what it was.
    if (!asks) for (const move of list.moves) if (move.is === 'todo' && isWrong(move)) fail(`offers ${move.pence} for ${move.key}, with ${remains(laneOf(move.key).potId)} to go, and doesn’t ask`)
    if (what < 2) { const potId = pick(POTS), pence = (1 + below(9)) * 500 * (chance(15) ? -1 : 1); note(`buy ${pence} ${potId}`); at.buy(pence, potId); add(due, potId, pence) }
    else if (what < 5) {
      if (list.button?.kind === 'answer') { answer(); continue }
      if (list.button?.kind === 'all') press(chance(70) ? list.button.moves : [pick(list.button.moves)], asks)
    } else if (what < 6) { for (const row of sent) if (row.state === 'unsure') settle(row) }
    else if (what < 8) {
      const row = halfs.find(move => move.canTry)
      if (row) { const { transfer: own } = row; note(`again ${own!.id}`); if (chance(70)) { post(own!); set(own!, 'done') } }
    } else if (what < 9) {
      const row = halfs.find(move => move.transfer?.canLeave)?.transfer
      if (!row) continue
      const { potId, sign } = laneOf(row.id.split('#')[1]!), wasOut = row.state === 'half-made'
      if (wasOut && !hasHands) continue
      set(row, 'left'); note(`leave ${row.id}`)
      // Whoever leaves it part-way moves the rest on by hand.
      if (wasOut) { later(30); at.push(sign > 0 ? 'amex-pot' : potId, row.pence); note(`hand on ${row.pence}`) }
    } else if (what < 11) {
      const row = open.length ? pick(open) : undefined
      if (!row || sent.some(each => ['moving', 'unsure', 'half-made'].includes(each.state))) continue
      const potId = potOf(row.key), left = remains(potId), pence = chance(70) ? left : Math.ceil(left / 1000) * 500
      if (!pence) continue
      const [from, to] = pence > 0 ? [potId, 'amex-pot'] : ['amex-pot', potId], size = Math.abs(pence)
      note(`hand ${potId} ${pence}`)
      if (chance(50)) at.straight(pence, potId)
      else { at.push(from, -size); if (chance(80)) { later(60); at.push(to, size) } else passing.push({ potId, pence }) }
      add(gone, potId, pence)
    } else if (what === 12) {
      const to = hasHands ? undefined : pick([undefined, ...POTS]), row = at.sortAgain(below, to)
      if (row) { isSortedAgain = true; note(`sort ${row.pence} for ${row.was} again, to ${to ?? 'the same'}`); add(due, row.was, -row.pence); add(due, to ?? row.was, row.pence) }
    } else if (chance(50)) { note('hand out of groceries, for something else'); at.push('groceries', -(1 + below(9)) * 500) }
  }
  return { presses, asked }
}

/**
 * More can be played with RUNS and FROM. About one in 400 with hands goes further than this allows, none of those seen by
 * repeating a move of North's: a refund moved back by hand that nobody says on Home went to its pot, money from another pot
 * of the same amount as someone puts in to finish a move North left part-way, or, before anyone has ever answered, a line
 * the list no longer reaches back to.
 */
const RUNS = Number(process.env.RUNS ?? 20), FROM = Number(process.env.FROM ?? 1)
it.each([
  { hasHands: false, name: 'never moves other than what’s due when nobody moves any by hand' },
  { hasHands: true, name: 'asks about anything moved by hand that it hasn’t counted, before it could move that again' },
])('$name', ({ hasHands }) => {
  let presses = 0, asked = 0
  for (let seed = FROM; seed < FROM + RUNS; seed += 1) { const did = play(seed, hasHands); presses += did.presses; asked += did.asked }
  // It has to have been worth playing.
  expect(presses).toBeGreaterThan(RUNS)
  if (hasHands) expect(asked).toBeGreaterThan(RUNS / 2)
}, 120000)
