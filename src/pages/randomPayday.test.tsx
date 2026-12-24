// @vitest-environment jsdom
// Random paydays on three devices. Whatever changes between presses, the bank never makes two of North's moves for one saved row, and nothing is sent that isn't on a saved list.
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent } from '@testing-library/react'
import { answerMove, type MoveAnswer } from '../domain/bankMoveAnswers'
import { keepBankRecords } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { confirmCame } from '../domain/liveOn'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import { accountDataFor } from '../state/bankRows'
import { editEveryMonth } from '../test/months'
import { BEN, SCOPE } from '../test/northMoves'
import { DoTransfers } from './DoTransfers'
import { MONTH, NOW, paydayWorld, type Turn } from './paydayWorld.testkit'

const api = vi.hoisted(() => ({ sendMoves: vi.fn(), retryMove: vi.fn(), leaveMove: vi.fn(), pauseMoves: vi.fn() }))
vi.mock('../state/accountsApi', async load => ({ ...await load<object>(), ...api }))
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })

const RUNS = Number(process.env.RUNS ?? 12), FROM = Number(process.env.FROM ?? 1), TURNS: Turn[] = ['ok', 'ok', 'ok', 'refused', 'went-unsaid', 'lost', 'stops']
const POTS = ['rent', 'food', 'trips', 'fun', 'gym', 'course', 'contractor']
function chooser(seed: number) {
  let state = seed * 7919 % 2147483647 || 1
  const below = (most: number) => { state = state * 48271 % 2147483647; return Math.floor(state / 2147483647 * most) }
  return { below, pick: <T,>(from: readonly T[]) => from[below(from.length)]! }
}

async function play(seed: number) {
  vi.useFakeTimers(); vi.setSystemTime(NOW); window.localStorage.setItem('north.transferPerson', 'ada')
  const { below, pick } = chooser(seed), world = paydayWorld(), { server } = world, log: string[] = []
  for (const name of ['sendMoves', 'retryMove', 'leaveMove'] as const) api[name].mockReset().mockImplementation(world.api[name] as never)
  const open = (scope: typeof SCOPE) => { window.localStorage.setItem('north.transferPerson', scope.adultId); const device = world.device(scope), view = device.open((document, setDocument) => <DoTransfers document={document} setDocument={setDocument} month={MONTH} today="2026-12-24" joint={false} onClose={() => {}} onPayday={() => {}} onJoint={() => {}}/>); return { ...device, view, scope } }
  const devices = [open(SCOPE), open(SCOPE), open(BEN)], older: BudgetDocument[] = []
  const tickSends = (document: BudgetDocument) => paydaySteps(monthPaydayPlans(document, MONTH).plans).filter(step => step.kind === 'fund').reduce((next, step) => setStepTick(next, MONTH, step.key, step.amountPence, new Date(), step.personId), setStepTick(document, MONTH, 'ada:fund:extra:out:monzo', 150000, new Date(), 'ada'))
  const items = (id: string, set: (item: { entryAmountPence: number; amountPence: number; destination: unknown }) => void) => (document: BudgetDocument) => { const next = structuredClone(document); editEveryMonth(next.budget, all => all.map(item => { if (item.id !== id) return item; const copy = { ...item }; set(copy as never); return copy })); return next }
  let presses = 0
  world.change(tickSends); Object.assign(server.main, { monzo: 193000, joint: 153000 }); older.push(server.document)
  for (let turn = 0; turn < 30; turn += 1) {
    const at = pick(devices), does = below(100)
    if (at.own.isStuck && below(100) < 60) { log.push(`${devices.indexOf(at)} opens the latest budget`); act(() => at.openLatest()) }
    if (does < 45) {
      if (below(100) < 80) await act(async () => { void at.read(); await vi.advanceTimersByTimeAsync(40) })
      await world.pass(600)
      const buttons = [...at.view.container.querySelectorAll<HTMLElement>('.payday-press .button--primary')].filter(button => button.getAttribute('aria-disabled') !== 'true')
      if (buttons.length) {
        server.turns = Array.from({ length: 6 }, () => pick(TURNS)); if (below(100) < 20) world.next(pick(['never', 'unheard']))
        const button = pick(buttons); log.push(`${at.scope.adultId}${devices.indexOf(at)} presses ${button.textContent} [${server.turns}]`); presses += 1
        act(() => { fireEvent.click(button) })
        const other = pick(devices), also = other.view.container.querySelector<HTMLElement>('.payday-press .button--primary')
        if (other !== at && also && below(100) < 30) { log.push(`  and ${devices.indexOf(other)} presses ${also.textContent}`); act(() => { fireEvent.click(also) }) }
      }
    } else if (does < 53) { const id = pick(['rent', 'food', 'fun', 'gym']), pence = pick([3000, 40000, 51000, 80000, 6000]); log.push(`${id} is ${pence}`); world.change(items(id, item => { item.entryAmountPence = item.amountPence = pence })) }
    else if (does < 61) { const id = pick(['rent', 'food', 'fun', 'gym']), potId = pick(POTS); log.push(`${id} goes to ${potId}`); world.change(items(id, item => { item.destination = { kind: 'pot', potId } })) }
    else if (does < 67) { const came = pick([460000, 390000, 310000, 280000, 250000, 610000]); log.push(`${came} came in`); world.change(document => confirmCame(document, MONTH, 'ada', new Date(), 'ada', came)) }
    else if (does < 72) {
      const potId = pick(POTS), before = accountDataFor(at.own.rows, server.document); log.push(`${server.linked.has(potId) ? 'unlinks' : 'links'} ${potId}`)
      if (server.linked.delete(potId)) world.change(document => keepBankRecords(document, before, { ...before, links: before.links.filter(link => link.potId !== potId), moves: before.moves.filter(row => row.sourcePotId !== `at-${potId}`) }, 'ada', new Date()) ?? document)
      else { server.linked.add(potId); server.countsFrom[potId] = new Date().toISOString(); server.revision += 1 }
    }
    else if (does < 78 && server.moves.length) { const move = pick(server.moves), answer = pick<MoveAnswer>([{ kind: 'other' }, { kind: 'spent' }, { kind: 'ask' }, { kind: 'planned', month: MONTH, stepKey: 'household:move:food' }]); log.push(`${move.potId} ${move.pence} was ${answer.kind}`); world.change(document => answerMove(document, { provider: 'made-up', key: move.providerId }, answer)) }
    else if (does < 83) { const potId = pick(POTS), pence = pick([3000, 40000, 51000, 80000, 102000]); log.push(`by hand ${pence} into ${potId}`); world.bankMove(potId, pence, new Date(), false) }
    else if (does < 84) older.push(server.document)
    // With all that was ticked and saved since gone, and often the plan it's put back for changed as well.
    else if (does < 91) { const back = pick(older), id = pick(['rent', 'food', 'fun', 'gym']); log.push(`an earlier budget is put back, with ${id} at £1,200.00`); world.change(() => items(id, item => { item.entryAmountPence = item.amountPence = 120000 })(back)); server.main.monzo += 300000; server.main.joint += 300000 }
    else if (does < 93) { at.own.saves = !at.own.saves; log.push(`${devices.indexOf(at)} ${at.own.saves ? 'saves' : 'can’t save'}`); if (at.own.saves) act(() => at.save()) }
    else if (does < 96) { log.push('ticks changed'); world.change(document => below(2) ? tickSends(document) : { ...document, ticks: {} }) }
    else { Object.assign(server.main, { monzo: server.main.monzo + 200000, joint: server.main.joint + 200000 }) }
    await world.pass(pick([50, 300, 900, 4000, 12_000, 60_000, 700_000]))
  }
  for (const device of devices) device.own.saves = true
  await world.pass(60_000); act(() => { devices[0]!.read().catch(() => {}) }); await world.pass(1000)
  const made = new Map<string, number>()
  for (const { id } of server.done) { const row = server.rowOf.get(id)!; made.set(row, (made.get(row) ?? 0) + 1) }
  const twice = [...made].filter(([, times]) => times > 1)
  cleanup(); vi.useRealTimers()
  return { twice, unlisted: server.unlisted, log, presses, moves: server.done.length, sends: api.sendMoves.mock.calls.length, retries: api.retryMove.mock.calls.length }
}

it('never makes a saved row twice, or one that isn’t saved', async () => {
  const total = { presses: 0, moves: 0, sends: 0, retries: 0 }
  for (let seed = FROM; seed < FROM + RUNS; seed += 1) {
    const { twice, unlisted, log, ...counts } = await play(seed)
    for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += counts[key]
    expect({ seed, twice, unlisted, log }).toEqual({ seed, twice: [], unlisted: [], log })
  }
  if (process.env.OUT) (await import('node:fs')).appendFileSync(process.env.OUT, JSON.stringify({ FROM, RUNS, ...total }) + '\n')
  expect(total.moves).toBeGreaterThan(RUNS)
}, 600_000)
