// Random paydays of moving, ticking and changing the plan, with where the money truly is kept beside them. North only sees the bank's record.
import { expect, it } from 'vitest'
import type { BankMove } from '../domain/accountData'
import { movedByStep } from '../domain/bankMakes'
import { nameMoves } from '../domain/bankMoveNames'
import { withoutBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { seeByHand } from '../domain/byHandSeen'
import { localDate } from '../domain/cardTracker'
import { paydayByHand } from '../domain/movedByHand'
import { moveList, type AskedMove, type Transfer } from '../domain/northMoves'
import { isPaydayOpen, paydayFrom } from '../domain/paydayMoves'
import { HOUSEHOLD } from '../domain/personTransfers'
import { paydayMonth } from '../domain/sectionsModel'
import { setStepTick } from '../domain/transferTicks'
import { tickLinked } from '../domain/transfersRun'
import { bankMove } from '../test/bank'
import { bankData, paidIn, withBank } from '../test/linkedHousehold'
import { editEveryMonth } from '../test/months'
import { transfers } from '../test/northMoves'
import { paydayMove } from './useNorthPayday'

const POTS = ['bills', 'groceries', 'holidays'], MONTH = '2026-12', MAIN = { kind: 'account' as const, sourceId: 'joint-account' }, key = (potId: string) => `household:move:${potId}`
function chooser(seed: number) {
  let state = seed * 7919 % 2147483647 || 1
  const below = (most: number) => { state = state * 48271 % 2147483647; return Math.floor(state / 2147483647 * most) }
  return { below, chance: (percent: number) => below(100) < percent, pick: <T>(from: readonly T[]) => from[below(from.length)]! }
}

function play(seed: number, hasHands: boolean) {
  const { below, chance, pick } = chooser(seed), moves: BankMove[] = [], sent: Transfer[] = [], arrives = new Map<string, boolean>(), log: string[] = [], gone: Record<string, number> = { bills: 0, groceries: 0, holidays: 0 }
  // The day before pay, when the payday's moves already count.
  let saved = paidIn(), now = new Date(2026, 10, 27, 9), count = 0, presses = 0, ticked = 0, asked = 0
  /** What someone last said was done, until they undo it. */
  const said = new Set<string>()
  const later = (most: number) => { now = new Date(now.getTime() + (1 + below(most)) * 60000) }, note = (text: string) => { log.push(`${now.toISOString().slice(5, 16)} ${text}`) }
  const push = (potId: string, pence: number, more: Partial<BankMove> = {}) => { later(3); count += 1; moves.push(bankMove(`m${count}`, potId, pence, now.toISOString(), more)); gone[potId]! += pence; return { sourceAccountId: 'account', providerId: `m${count}` } }
  const look = () => {
    const today = localDate(now), data = bankData(moves, { at: now.toISOString() }), document = withBank(saved, data, today), named = nameMoves(document, data)
    const steps = paydayMonth(document, MONTH, today).joint.steps.filter(step => POTS.includes(step.to)), check = { stale: new Set<string>(), checking: false, lineFor: () => undefined, moved: () => movedByStep(named, MONTH) }
    const rows = steps.map(step => paydayMove(document, step, check, false)), byHand = paydayByHand(document, data, paydayFrom(document, MONTH, HOUSEHOLD)!, rows), isOpen = isPaydayOpen(document, MONTH, HOUSEHOLD, today)
    const asked = rows.filter(row => isOpen && row.is === 'todo').map((row): AskedMove => ({ key: row.key, pence: row.pence, way: 'open', from: MAIN, to: { kind: 'pot', sourceId: `source-${row.potId}` } }))
    return { document, steps, rows, byHand, list: moveList({ asked, transfers: transfers(sent), process: 'payday', viewer: 'ada', asks: byHand.isNew, isToday: iso => localDate(new Date(iso)) === today }) }
  }
  const potOf = (stepKey: string) => stepKey.slice(stepKey.lastIndexOf(':') + 1)
  const fail = (why: string): never => { const { rows, byHand } = look(); throw new Error(`${why} (${seed})\n${log.join('\n')}\n${JSON.stringify({ rows, byHand, gone })}`) }
  /** Saved as the app does, without the bank's own. */
  const save = (change: (document: BudgetDocument) => BudgetDocument) => { saved = withoutBank(saved, change(look().document)) }
  const settle = (row: Transfer) => { if (arrives.get(row.id)) { row.bankMoves = [push(potOf(row.id), row.pence, { byNorth: true })]; row.state = 'done' } else { row.state = 'failed'; row.canRetry = row.canLeave = true } note(`the bank says ${row.id} is ${row.state}`) }

  const tick = (stepKey: string) => { save(document => tickLinked(document, MONTH, paydayMonth(document, MONTH, localDate(now)).joint.steps.filter(step => step.id === stepKey), now, 'ada').document); said.add(potOf(stepKey)); ticked += 1; note(`tick ${stepKey}`) }
  /** Someone who ticks only what's truly done, and finishes what's done in part first. */
  const answer = () => {
    asked += 1
    for (const row of look().rows.filter(each => each.is === 'todo')) {
      const left = (look().steps.find(step => step.id === row.key)?.amount ?? 0) - gone[row.potId]!
      if (left === row.pence) continue
      if (left > 0) { note(`hand ${row.potId} the last ${left}`); push(row.potId, left) }
      if (look().rows.some(each => each.key === row.key && each.is === 'todo')) tick(row.key)
    }
    const { byHand } = look()
    save(document => seeByHand(document, 'payday', byHand.moves)); note('the rest aren’t done')
  }

  while (localDate(now) < '2026-12-20') {
    later(pick([20, 200, 24 * 60]))
    const { steps, rows, byHand, list } = look(), what = below(hasHands ? 12 : 6), todo = list.moves.filter(move => move.is === 'todo'), planOf = (potId: string) => steps.find(step => step.to === potId)?.amount ?? 0
    if (!byHand.isNew) for (const move of todo) {
      const potId = potOf(move.key), left = planOf(potId) - gone[potId]!
      if (said.has(potId)) fail(`offers ${move.pence} for ${potId}, which someone said was done`)
      // Money moved by hand that North couldn't count is on the list, for whoever presses to see.
      const shown = byHand.moves.filter(row => row.to === potId).reduce((sum, row) => sum + row.pence, 0)
      if (hasHands ? move.pence - Math.max(0, left) > shown : move.pence !== left) fail(`offers ${move.pence} for ${potId}, with ${left} to go`)
    }
    if (rows.some(row => said.has(row.potId) && row.is !== 'ticked')) fail('forgot what someone said was done')
    if (what < 3) {
      if (list.button?.kind === 'answer') { answer(); continue }
      if (list.button?.kind !== 'all') continue
      if (byHand.isNew) fail('moves with something of its own to ask about')
      if (sent.some(row => ['moving', 'confirming', 'unsure'].includes(row.state))) fail('moves while money may be on its way')
      presses += 1
      for (const move of chance(70) ? list.button.moves : [pick(list.button.moves)]) {
        const how = below(10), row: Transfer = { id: `${sent.length}:${move.key}`, process: 'payday', adultId: 'ada', from: MAIN, to: { kind: 'pot', sourceId: `source-${potOf(move.key)}` }, pence: move.pence, startedAt: now.toISOString(), state: 'unsure', canRetry: false, canLeave: false, bankMoves: [] }
        sent.push(row); arrives.set(row.id, how < 8); note(`North ${row.id} ${row.pence}`)
        if (how < 7) settle(row); else break
      }
    } else if (what < 4) { for (const row of sent) if (row.state === 'unsure') settle(row); else if (row.state === 'failed' && chance(50)) { row.state = 'left'; row.canRetry = row.canLeave = false; note(`leave ${row.id}`) } }
    else if (what < 6) {
      const potId = pick(POTS), pence = (1 + below(9)) * 500 * (hasHands && chance(30) ? -1 : 1); note(`plan ${pence} ${potId}`)
      const next = structuredClone(saved)
      editEveryMonth(next.budget, items => { const first = items.findIndex(item => item.destination.kind === 'pot' && item.destination.potId === potId && item.frequency === 'monthly'); return items.map((item, index) => index === first ? { ...item, amountPence: item.amountPence + pence, entryAmountPence: item.entryAmountPence + pence } : item) })
      saved = next
    } else if (what < 9) {
      const potId = pick(POTS), left = planOf(potId) - gone[potId]!, pence = chance(60) ? left : Math.ceil(left / 1000) * 500
      if (left <= 0 || sent.some(row => row.state === 'unsure')) continue
      note(`hand ${potId} ${pence}`); push(potId, pence, chance(20) ? { label: 'other' } : {})
    } else if (what < 11) {
      // Someone ticks only what's truly done, before or after the bank shows it.
      const step = pick(steps), left = step ? step.amount - gone[step.to]! : 0
      if (!step || said.has(step.to) || !rows.some(row => row.key === step.id && row.is === 'todo') || sent.some(row => row.state === 'unsure')) continue
      if (left > 0 && chance(50)) { tick(step.id); note(`hand ${step.to} ${left}`); push(step.to, left) } else if (left > 0) { note(`hand ${step.to} ${left}`); push(step.to, left); if (look().rows.some(row => row.key === step.id && row.is === 'todo')) tick(step.id) } else tick(step.id)
    } else {
      // Undone by someone who sees the bank's record has it.
      const potId = pick([...said])
      if (!potId || moves.some(move => move.label === 'other')) continue
      save(document => setStepTick(document, MONTH, key(potId), null)); said.delete(potId); note(`undo ${potId}`)
    }
  }
  return { presses, ticked, asked }
}

/** More can be played with RUNS and FROM. */
const RUNS = Number(process.env.RUNS ?? 10), FROM = Number(process.env.FROM ?? 1)
it.each([
  { hasHands: false, name: 'only ever moves what’s due when nobody moves any by hand' },
  { hasHands: true, name: 'never offers what someone said was done, or more than is left without showing what it hasn’t counted' },
])('$name', ({ hasHands }) => {
  let presses = 0, ticked = 0, asked = 0
  for (let seed = FROM; seed < FROM + RUNS; seed += 1) { const did = play(seed, hasHands); presses += did.presses; ticked += did.ticked; asked += did.asked }
  // It has to have been worth playing.
  expect(presses).toBeGreaterThan(RUNS)
  expect(asked).toBeGreaterThan(RUNS / 4)
  if (hasHands) expect(ticked).toBeGreaterThan(RUNS / 2)
}, 120000)
