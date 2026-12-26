/** A made-up bank and server for payday, with each person's device: what `begin_transfers` refuses, one save at a time, and what the bank then does. */
import { act, render } from '@testing-library/react'
import { vi } from 'vitest'
import { useSyncExternalStore, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { applyBank, withoutBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { confirmCame } from '../domain/liveOn'
import { confirmPay } from '../domain/payConfirmation'
import type { MoveEnd, Transfer } from '../domain/northMoves'
import { readPaydayLists } from '../domain/paydayMoves'
import type { AccountChange, AccountRows, DrawnFrom, MoveRow, MoveToMake } from '../state/accountsApi'
import { BankContext, type Bank } from '../state/bank'
import { accountDataFor } from '../state/bankRows'
import { SharedEditingContext, type SharedEditing } from '../state/sharedEditing'
import { liveOnExample } from '../test/liveOnExample'
import { setMonth } from '../test/months'
import { BEN, SCOPE } from '../test/northMoves'

export const MONTH = '2027-01', NOW = new Date(2026, 11, 24, 9, 0)
export const MAIN = { monzo: 'acc-monzo', joint: 'acc-joint' } as const
type Main = keyof typeof MAIN
/** What the bank does with one move. */
export type Turn = 'ok' | 'refused' | 'went-unsaid' | 'lost' | 'stops'
type Made = Transfer & { key: string; hides?: 'went' | 'not'; triedAt?: number }

/** The household of `liveOnExample`, with more pots. Pay is in: Ada's lands at Barclays, and £4,600.00 came in. */
export function paydayBudget(camePence: number | null = 460000): BudgetDocument {
  const document = liveOnExample()
  document.budget.pots = [...document.budget.pots, { id: 'food', name: 'Food', accountId: 'joint' }, { id: 'trips', name: 'Trips', accountId: 'joint' }, { id: 'gym', name: 'Gym', accountId: 'monzo' }]
  const shared = { categoryId: 'home', frequency: 'monthly', funding: 'proportional' } as const, own = { categoryId: 'home', frequency: 'monthly', funding: 'single', singleFunderId: 'ada' } as const
  setMonth(document.budget, MONTH, [
    { id: 'rent', name: 'Rent', entryAmountPence: 102000, amountPence: 102000, destination: { kind: 'pot', potId: 'rent' }, ...shared }, { id: 'food', name: 'Food', entryAmountPence: 51000, amountPence: 51000, destination: { kind: 'pot', potId: 'food' }, ...shared },
    { id: 'fun', name: 'Spending', entryAmountPence: 40000, amountPence: 40000, destination: { kind: 'pot', potId: 'fun' }, ...own }, { id: 'gym', name: 'Gym', entryAmountPence: 3000, amountPence: 3000, destination: { kind: 'pot', potId: 'gym' }, ...own },
  ] as Parameters<typeof setMonth>[2])
  const at = new Date(2026, 11, 24, 8, 0), paid = confirmPay(document, MONTH, 'ben', at)
  return camePence === null ? paid : confirmCame(paid, MONTH, 'ada', at, 'ada', camePence)
}

export function paydayWorld(first: BudgetDocument = paydayBudget()) {
  const tellers = new Set<() => void>(), tell = () => { for (const each of tellers) each() }
  let count = 0
  const server = {
    document: first, revision: 1, main: { monzo: 0, joint: 0 } as Record<Main, number>, pots: Object.fromEntries(first.budget.pots.filter(pot => pot.accountId in MAIN).map(pot => [pot.id, 0])) as Record<string, number>,
    linked: new Set(first.budget.pots.filter(pot => pot.accountId in MAIN).map(pot => pot.id)), countsFrom: {} as Record<string, string>, moves: [] as MoveRow[], made: [] as Made[], turns: [] as Turn[],
    /** The move North's bank really made for each ID, and every ID sent that no saved list had. */
    done: [] as { id: string; key: string; pence: number }[], unlisted: [] as string[], /** The bank takes its time to show what North made. */ isSlow: false,
    perDayPence: 5000000, /** Why it moves nothing for anyone now. */ no: undefined as 'off' | 'unavailable' | 'out-of-date' | undefined,
    /** The saved row each ID was sent for: its month, its list and its step. */
    rowOf: new Map<string, string>(),
  }
  server.pots.contractor = 190000
  const mainOf = (end: MoveEnd): Main => end.kind === 'account' ? (Object.keys(MAIN) as Main[]).find(id => MAIN[id] === end.sourceId)! : first.budget.pots.find(pot => `at-${pot.id}` === end.sourceId)!.accountId as Main
  const potOf = ({ from, to }: Pick<MoveToMake, 'from' | 'to'>) => (to.kind === 'pot' ? to : from).sourceId.slice(3)
  const isOver = (row: Made) => ['done', 'not-moved', 'left'].includes(row.state)
  const record = () => JSON.stringify([server.moves.filter(row => !row.byNorth).map(row => row.providerId), server.made.map(row => [row.id, row.state])])
  const bankMove = (potId: string, pence: number, at: Date, byNorth: boolean) => { const providerId = `b${count += 1}`, account = first.budget.pots.find(pot => pot.id === potId)!.accountId as Main; server.moves.push({ accountId: MAIN[account], providerId, potId: `at-${potId}`, pence, at: at.toISOString(), label: 'person', fromOtherAccount: false, afterPaymentIn: false, ...byNorth ? { byNorth: true } : {} } as MoveRow); server.pots[potId]! += pence; server.main[account] -= pence; return { sourceAccountId: MAIN[account], providerId } }
  const goes = (row: Made, at = new Date()) => { row.bankMoves = [bankMove(potOf(row), row.to.kind === 'pot' ? row.pence : -row.pence, at, true)]; server.done.push({ id: row.id, key: row.key, pence: row.pence }); row.state = 'confirming' }
  /** The server reads the bank's record once a list has ended, and only that settles one. */
  const confirm = () => { if (!server.isSlow) for (const row of server.made) if (row.state === 'confirming') row.state = 'done' }
  /** The bank's record settles a move with no answer. */
  const settle = () => { for (const row of server.made) if (row.hides && Date.now() - row.triedAt! > 40_000) { if (row.hides === 'went') { goes(row, new Date(row.triedAt!)); row.state = 'done' } else { row.state = 'failed'; row.reason = 'no-answer' } delete row.hides } tell() }
  const work = async (rows: Made[]) => {
    let halted = false
    for (const row of rows) {
      await new Promise(resolve => { setTimeout(resolve, 700) })
      const turn = halted ? 'stops' : server.turns.shift() ?? 'ok', holds = row.from.kind === 'pot' ? server.pots[potOf(row)]! : server.main[mainOf(row.from)]
      if (turn === 'stops') { halted = true; row.state = row.triedAt ? 'failed' : 'not-moved'; row.reason = 'not-reached' }
      else if (holds < row.pence) { row.state = row.triedAt ? 'failed' : 'not-moved'; row.reason = 'too-little-money' }
      else { row.triedAt = Date.now(); if (turn === 'ok') goes(row); else if (turn === 'refused') { row.state = 'failed'; row.reason = 'bank-refused' } else { row.state = 'unsure'; row.reason = 'no-answer'; row.hides = turn === 'went-unsaid' ? 'went' : 'not'; halted = true } }
    }
    await new Promise(resolve => { setTimeout(resolve, 700) }); confirm()
  }
  const listed = ({ id, from, to, pence }: MoveToMake) => Object.entries(readPaydayLists(server.document) ?? {}).flatMap(([month, lists]) => Object.entries(lists).flatMap(([list, rows]) => rows.filter(row => row.id === id && JSON.stringify([row.from, row.to, row.pence]) === JSON.stringify([from, to, pence])).map(row => `${month} ${list} ${row.key}`)))[0]
  const isStillSo = (drawn: Pick<DrawnFrom, 'record' | 'revision'>) => drawn.record === record() && drawn.revision === server.revision
  /** What the next request does on its way: nothing, never arrives, or arrives and its answer is lost. */
  let line: 'up' | 'never' | 'unheard' = 'up'
  const asks = async (run: () => AccountChange): Promise<AccountChange> => { const now = line; line = 'up'; await new Promise(resolve => { setTimeout(resolve, 50) }); if (now === 'never') return { kind: 'failed' }; const answer = run(); return now === 'unheard' ? { kind: 'failed' } : answer }
  const refused = (reason: string): AccountChange => ({ kind: 'refused', reason }) as AccountChange
  const api = {
    sendMoves: vi.fn((scope: typeof SCOPE, _: string, drawn: DrawnFrom, moves: MoveToMake[]) => asks(() => {
      const known = server.made.filter(row => moves.some(move => move.id === row.id))
      if (known.length) return known.length === moves.length && known.every(row => row.adultId === scope.adultId) ? { kind: 'done' } : refused('invalid')
      if (drawn.seen !== server.made.length || !isStillSo(drawn)) return refused('changed')
      if (server.no) return refused(server.no)
      if ([...server.made.filter(row => row.triedAt), ...moves].reduce((total, row) => total + row.pence, 0) > server.perDayPence) return refused('over-day-limit')
      if (moves.some((move, index) => moves.slice(0, index).some(other => other.from.sourceId === move.from.sourceId && other.to.sourceId === move.to.sourceId))) return refused('already-moving')
      if (moves.some(({ from, to, pence }) => !server.linked.has(potOf({ from, to })) || server.made.some(row => !isOver(row) && potOf(row) === potOf({ from, to }) && (row.pence === pence || row.from.kind === from.kind)))) return refused('already-moving')
      for (const move of moves) { const row = listed(move); if (row) server.rowOf.set(move.id, row); else server.unlisted.push(move.id) }
      const rows = moves.map(({ id, from, to, pence }): Made => ({ id, key: `${from.kind === 'pot' ? 'out of' : 'into'} ${potOf({ from, to })}`, process: 'payday', adultId: scope.adultId, from, to, pence, startedAt: new Date().toISOString(), state: 'moving', canRetry: false, canLeave: false, bankMoves: [] }))
      server.made.push(...rows); void work(rows)
      return { kind: 'done' }
    })),
    retryMove: vi.fn((scope: typeof SCOPE, id: string, drawn: DrawnFrom) => asks(() => { const row = server.made.find(each => each.id === id)!; if (row.adultId !== scope.adultId || row.state !== 'failed') return refused('not-yet'); if (!isStillSo(drawn)) return refused('changed'); row.state = 'moving'; void work([row]); return { kind: 'done' } })),
    leaveMove: vi.fn((_: typeof SCOPE, id: string) => asks(() => { const row = server.made.find(each => each.id === id)!; if (row.state !== 'failed' || Date.now() - row.triedAt! < 600_000) return refused('not-yet'); row.state = 'left'; return { kind: 'done' } })),
    pauseMoves: vi.fn(),
  }

  const rowsFor = (scope: typeof SCOPE): AccountRows => {
    const at = new Date().toISOString(), reading = (kind: 'account' | 'pot', sourceId: string, pence: number) => ({ kind, sourceId, pence, currency: 'GBP', trueAt: at, confirmedAt: at }), mine = (Object.keys(MAIN) as Main[]).filter(id => id === 'joint' || scope.adultId === 'ada')
    const inMine = server.document.budget.pots.filter(pot => mine.includes(pot.accountId as Main))
    return {
      connections: [SCOPE, BEN].map(({ adultId, membershipId }) => ({ id: `of-${adultId}`, adultId, membershipId, provider: 'made-up', state: 'active', signedIn: true, lastGoodUpdateAt: at })),
      accounts: mine.map(id => ({ id: MAIN[id], provider: 'made-up', connectionId: 'of-ada', kind: 'current', currency: 'GBP', joint: id === 'joint', closed: false, ...id === 'monzo' ? { ownerAdultId: 'ada' } : {} })),
      pots: inMine.map(pot => ({ id: `at-${pot.id}`, accountId: MAIN[pot.accountId as Main], provider: 'made-up', closed: false, spentFromDirectly: false, unexplainedPence: 0, ...server.linked.has(pot.id) ? { northPotId: pot.id, countsFrom: server.countsFrom[pot.id] ?? '2026-12-01T09:00:00.000Z', movedBeforePence: 0, heldAtStartPence: 0 } : {} })),
      readings: [...mine.map(id => reading('account', MAIN[id], server.main[id])), ...inMine.map(pot => reading('pot', `at-${pot.id}`, server.pots[pot.id]!))], moves: server.moves.filter(({ providerId }) => !server.made.some(row => row.state === 'confirming' && row.bankMoves.some(move => move.providerId === providerId))).map(row => ({ ...row })),
      transfers: { onAdultIds: ['ada', 'ben'], perMovePence: 1000000, perDayPence: server.perDayPence, usedTodayPence: 0, seen: server.made.length, record: record(), list: server.made.map(row => ({ ...row, canRetry: row.state === 'failed' && row.adultId === scope.adultId, canLeave: row.state === 'failed' && Date.now() - row.triedAt! >= 600_000 })) },
    } as unknown as AccountRows
  }

  /** One person's North: its own copy of the budget, saved a moment after each change if nobody else saved first. */
  const device = (scope: typeof SCOPE) => {
    const own = { document: server.document, revision: server.revision, isDirty: false, isStuck: false, rows: rowsFor(scope), saves: true, isOnline: true, version: 0 }
    const changed = () => { own.version += 1; tell() }
    const bankOver = (budget: BudgetDocument) => applyBank(budget, accountDataFor(own.rows, budget), localDate(new Date()))
    const after = (ms: number, then: () => void) => new Promise<boolean>(resolve => { setTimeout(() => { if (own.isOnline) { then(); changed() } resolve(own.isOnline) }, ms) })
    // As in the app, these are read apart: the bank's rows never bring the budget with them, nor the other way round.
    const reload = () => after(30, () => { own.rows = rowsFor(scope) }), update = () => after(60, () => { settle(); own.rows = rowsFor(scope) })
    const reread = () => after(30, () => { if (!own.isDirty) Object.assign(own, { document: server.document, revision: server.revision }) })
    /** Coming back to the page. */
    const read = async () => { await reread(); return update() }
    /** A save someone else got in before keeps its draft, and nothing more is saved, until this. */
    const openLatest = () => { Object.assign(own, { document: server.document, revision: server.revision, isDirty: false, isStuck: false }); changed() }
    const save = () => {
      if (!own.isDirty || !own.saves || own.isStuck) return
      if (own.revision !== server.revision) own.isStuck = true
      else { server.document = own.document; server.revision += 1; own.revision = server.revision; own.isDirty = false }
      changed()
    }
    const setDocument: Dispatch<SetStateAction<BudgetDocument>> = change => {
      const before = bankOver(own.document), after = typeof change === 'function' ? change(before) : change
      if (after === before) return
      own.document = withoutBank(own.document, after); own.isDirty = true; changed(); setTimeout(save, 200)
    }
    const Provide = ({ children }: { children: (document: BudgetDocument, setDocument: Dispatch<SetStateAction<BudgetDocument>>) => ReactNode }) => {
      useSyncExternalStore(teller => { tellers.add(teller); return () => { tellers.delete(teller) } }, () => own.version)
      const editing = { adultId: scope.adultId, scope, activeAdultIds: ['ada', 'ben'], protectedAdultIds: [], ...own.isDirty ? {} : { revision: own.revision }, capture: () => null, reread: async () => { await reread() }, apply: () => ({ kind: 'unavailable' }) } as unknown as SharedEditing
      const bank = { data: accountDataFor(own.rows, own.document), rows: own.rows, refresh: 'idle', outcomes: {}, lastGoodAt: () => new Date().toISOString(), reload, update: async () => await update() ? 'good' : 'failed' } as unknown as Bank
      return <SharedEditingContext.Provider value={editing}><BankContext.Provider value={bank}>{children(bankOver(own.document), setDocument)}</BankContext.Provider></SharedEditingContext.Provider>
    }
    return { own, read, save, openLatest, redraw: changed, setDocument, open: (screen: (document: BudgetDocument, setDocument: Dispatch<SetStateAction<BudgetDocument>>) => ReactNode) => render(<Provide>{screen}</Provide>) }
  }
  return {
    server, api, device, bankMove, tell,
    /** The next request to the server. */
    next: (is: typeof line) => { line = is },
    /** Someone else's change, already saved. */
    change: (edit: (document: BudgetDocument) => BudgetDocument) => { server.document = edit(server.document); server.revision += 1 },
    /** In small steps, as nothing is drawn until one ends. */
    pass: async (ms: number) => { const step = ms > 60_000 ? 2000 : ms > 5000 ? 200 : 50; for (let at = 0; at < ms; at += step) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(step, ms - at)) }) },
  }
}
