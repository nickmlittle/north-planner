// @vitest-environment jsdom
// Random paydays where what North has moved stops showing: pay said to be in again, pots unlinked and linked again, moves changed to another pot, and moves the bank refused.
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { BankMove } from '../domain/accountData'
import { nameMoves } from '../domain/bankMoveNames'
import { keepBankRecords, withoutBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { monthPaydayPlans } from '../domain/monthStages'
import type { MoveEnd, Transfer } from '../domain/northMoves'
import type { BudgetItem } from '../domain/monthlyBudget'
import { canBeNorths } from '../domain/paydayMoves'
import { HOUSEHOLD } from '../domain/personTransfers'
import { paydayMonth, type PaydayStepLine } from '../domain/sectionsModel'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import { useBankCheck } from '../state/useBankCheck'
import { bankMove, without } from '../test/bank'
import { bankData, paidIn } from '../test/linkedHousehold'
import { editEveryMonth } from '../test/months'
import { rowsFor, SCOPE, transfers } from '../test/northMoves'
import { chooser } from '../test/random'
import { renderLinked } from './linkedBank.testkit'
import { paydayMove, useNorthPayday, type NorthPayday } from './useNorthPayday'

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }) })
afterEach(() => { vi.useRealTimers() })

const POTS = ['bills', 'groceries', 'holidays'], MONTH = '2026-12', MAIN: MoveEnd = { kind: 'account', sourceId: 'joint-account' }
type Seen = { document: BudgetDocument; steps: PaydayStepLine[]; north: NorthPayday }
/** The joint pot moves as their screen works them out. */
function Payday({ document, today, show }: { document: BudgetDocument; today: string; show: (seen: Seen) => void }) {
  const check = useBankCheck(document, today), { steps } = paydayMonth(document, MONTH, today).joint
  const north = useNorthPayday(document, MONTH, today, check, HOUSEHOLD, steps.filter(step => canBeNorths(document, step)).map(step => paydayMove(document, step, check, false)))
  show({ document, steps, north })
  return null
}
/** Every send made at what the plan now makes it. */
const sendAll = (document: BudgetDocument, now: Date) => paydaySteps(monthPaydayPlans(document, MONTH).plans).filter(step => step.kind === 'fund').reduce((next, step) => setStepTick(next, MONTH, step.key, step.amountPence, now, step.personId), document)

function play(seed: number) {
  const { below, chance, pick } = chooser(seed), moves: BankMove[] = [], sent: Transfer[] = [], arrives = new Set<string>(), answered = new Set<string>(), log: string[] = [], did = { presses: 0, asked: 0 }
  // Both said their pay was in a week before the day it's due.
  let now = new Date(2026, 10, 20, 9), saved = sendAll(paidIn(undefined, MONTH, now.toISOString()), now), count = 0
  const linked = new Map(POTS.map(potId => [potId, '2026-11-01T09:00:00.000Z'])), potOf = ({ to }: Transfer) => to.sourceId.slice('source-'.length)
  const later = (most: number) => { now = new Date(now.getTime() + (1 + below(most)) * 60000) }, note = (text: string) => { log.push(`${now.toISOString().slice(5, 16)} ${text}`) }
  const push = (potId: string, pence: number, more: Partial<BankMove> = {}) => { later(3); count += 1; moves.push(bankMove(`m${count}`, potId, pence, now.toISOString(), more)); return { sourceAccountId: 'account', providerId: `m${count}` } }
  const read = () => { const data = without(bankData(moves, { at: now.toISOString(), pots: POTS }), POTS.filter(potId => !linked.has(potId))); return { ...data, links: data.links.map(link => ({ ...link, countsFrom: linked.get(link.potId)! })) } }
  const look = () => {
    vi.setSystemTime(now)
    const today = localDate(now), data = read(), every = rowsFor(bankData([], { pots: POTS })).pots, rows = rowsFor(data, transfers(sent)), seen: { now?: Seen } = {}
    // The bank's own pots are all there still, whichever are linked.
    const pots = [...rows.pots, ...every.filter(row => !linked.has(row.northPotId!)).map(row => ({ ...row, name: row.northPotId!, northPotId: undefined, countsFrom: undefined }))]
    renderLinked(saved, data, today, document => <Payday document={document} today={today} show={next => { seen.now = next }}/>, { scope: SCOPE, bank: { rows: { ...rows, pots } } }); cleanup()
    return { data, ...seen.now! }
  }
  const fail = (why: string): never => { const { north } = look(); throw new Error(`${why} (${seed})\n${log.join('\n')}\n${JSON.stringify(north.list.moves)}`) }
  while (localDate(now) < '2026-12-16') {
    later(pick([20, 300, 24 * 60]))
    const { data, document, steps, north: { list, byHand, answer } } = look(), all = [...list.moves, ...list.extra]
    const stuck = sent.filter(row => row.state === 'failed'), offered = list.button?.kind === 'all' ? list.button.moves : all.filter(move => move.ownButton)
    if (offered.length) {
      const counted = new Set(nameMoves(document, data).flatMap(move => move.planned && 'stepKey' in move.planned && move.planned.month === MONTH ? move.moves.map(row => row.providerId) : []))
      for (const row of sent) {
        const potId = potOf(row), what = `offers more while its £${row.pence / 100} to ${potId}`
        if (row.state === 'done' && !answered.has(row.id) && !row.bankMoves.every(move => counted.has(move.providerId)) && !steps.some(step => step.to === potId && step.ticked)) fail(`${what} isn’t counted, with nothing asked${linked.has(potId) ? '' : ', as its pot isn’t linked'}`)
        if (row.state === 'failed' && !row.canLeave && !list.moves.some(move => move.transfer?.id === row.id)) fail(`${what} may still go, with nothing said`)
      }
    }
    if (document.openPayday === MONTH && list.button?.kind !== 'answer' && !all.some(move => move.transfer && move.is !== 'todo') && !stuck.some(row => steps.some(step => step.to === potOf(row) && !step.ticked))) fail('stays open with nothing left to see to')
    const what = below(13)
    if (what < 4) {
      if (list.button?.kind === 'answer') {
        did.asked += 1; note('none are done')
        const keys = new Set(byHand!.moves.map(move => move.key))
        for (const row of sent) if (keys.has(row.id) || row.bankMoves.some(move => keys.has(move.providerId))) answered.add(row.id)
        saved = withoutBank(saved, answer(document))
      } else if (list.button?.kind === 'all') {
        did.presses += 1
        for (const move of chance(50) ? list.button.moves : [pick(list.button.moves)]) {
          const how = below(10), row: Transfer = { id: `t${sent.length}`, process: 'payday', adultId: 'ada', from: MAIN, to: { kind: 'pot', sourceId: `source-${steps.find(step => step.id === move.key)!.to}` }, pence: move.pence, startedAt: now.toISOString(), state: 'done', canRetry: false, canLeave: false, bankMoves: [] }
          sent.push(row); note(`North ${row.id} ${row.pence} to ${potOf(row)}: ${how < 7 ? 'done' : how < 8 ? 'refused' : 'not known'}`)
          if (how < 7) { row.bankMoves = [push(potOf(row), row.pence, { byNorth: true })]; continue }
          row.state = 'failed'; row.canRetry = true; row.canLeave = how < 8
          if (!row.canLeave && chance(50)) arrives.add(row.id)
          break
        }
      }
    } else if (what < 6) {
      for (const row of stuck) if (!row.canLeave) { if (arrives.has(row.id)) { row.bankMoves = [push(potOf(row), row.pence, { byNorth: true })]; row.state = 'done' } else row.canLeave = true; note(`the bank says ${row.id} is ${row.state}`) }
    } else if (what < 7) {
      const who = pick([['ada'], ['ben'], ['ada', 'ben']]); note(`pay is in again: ${who.join()}`)
      saved = { ...saved, payConfirmations: { ...saved.payConfirmations, [MONTH]: { ...saved.payConfirmations![MONTH], ...Object.fromEntries(who.map(id => [id, { at: now.toISOString() }])) } } }
    } else if (what < 9) {
      const potId = pick(POTS); note(`${linked.has(potId) ? 'unlink' : 'link'} ${potId}`)
      if (linked.has(potId)) { const kept = keepBankRecords(saved, data, without(data, [potId]), 'ada', now); if (!kept) continue; saved = kept; linked.delete(potId) } else linked.set(potId, now.toISOString())
    } else if (what < 11) {
      const from = pick(POTS), to = pick(POTS), pence = chance(50) ? 500 : -500, next = structuredClone(saved); note(`${from} goes to ${to}, and ${pence}`)
      editEveryMonth(next.budget, items => {
        const isIn = (item: BudgetItem) => item.destination.kind === 'pot' && item.destination.potId === from && item.frequency === 'monthly', first = items.find(isIn)
        return items.map(item => !isIn(item) ? item : { ...item, destination: { kind: 'pot', potId: to }, ...item === first ? { amountPence: item.amountPence + pence, entryAmountPence: item.entryAmountPence + pence } : {} })
      })
      saved = sendAll(next, now)
    } else for (const row of stuck.filter(each => each.canLeave)) {
      const step = steps.find(each => each.to === potOf(row))
      if (step && !step.ticked && linked.has(step.to) && chance(60)) { note(`hand ${step.to} ${step.amount}`); push(step.to, step.amount) } else if (chance(50)) { row.state = 'left'; row.canRetry = row.canLeave = false; note(`leave ${row.id}`) }
    }
  }
  return did
}

/** More can be played with RUNS and FROM. */
const RUNS = Number(process.env.RUNS ?? 10), FROM = Number(process.env.FROM ?? 1)
it('never offers more while money of North’s own doesn’t show, without asking', () => {
  const did = { presses: 0, asked: 0 }, failed: string[] = []
  for (let seed = FROM; seed < FROM + RUNS; seed += 1) try { const { presses, asked } = play(seed); did.presses += presses; did.asked += asked } catch (error) { if (!(error instanceof Error) || !error.message.includes(`(${seed})`)) throw error; failed.push(error.message) }
  expect(failed, failed[0]).toEqual([])
  // It has to have been worth playing.
  expect(did.presses).toBeGreaterThan(RUNS)
  expect(did.asked).toBeGreaterThan(0)
}, 120000)
