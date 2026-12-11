import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { cardLoop } from './cardLoop'
import { cardTracker } from './cardTracker'
import { movesModel, tickAllMoves, tickMove, untickMove } from './moves'

const TODAY = '2026-12-09'
const NOW = new Date('2026-12-09T09:41:00')
function baseline(): BudgetDocument {
  const raw = JSON.parse(readFileSync(new URL('../../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8'))
  const document = decodeBudgetDocument(raw)
  if (!document) throw new Error('Invalid baseline household fixture')
  return document
}

it('groups the baseline’s moves by account and totals them', () => {
  const document = baseline()
  const model = movesModel(document, TODAY)
  // The same figure as the snapshot's to-move and the sidebar's loop line.
  expect(model.totalPence).toBe(14059)
  expect(model.totalPence).toBe(cardLoop(document, TODAY)!.toMovePence)
  const rows = model.accounts.flatMap(account => account.rows)
  expect(rows.reduce((sum, row) => sum + row.pence, 0) - model.backTo.reduce((sum, row) => sum + row.pence, 0)).toBe(14059)
  // One group per account, the Amex pot's own account first; every row in a group is from that account.
  const amexPot = document.budget.pots.find(pot => pot.id === cardTracker(document).cards.find(card => card.setAside)!.setAside!.potId)!
  expect(model.accounts[0]!.accountId).toBe(amexPot.accountId)
  const accountOf = (row: (typeof rows)[number]) => row.destination.kind === 'account' ? row.destination.accountId : document.budget.pots.find(pot => pot.id === (row.destination as { potId: string }).potId)!.accountId
  for (const account of model.accounts) {
    expect(account.rows.length).toBeGreaterThan(0)
    for (const row of account.rows) { expect(accountOf(row)).toBe(account.accountId); expect(row.pence).toBeGreaterThan(0); expect(row.tickedBy).toBeUndefined() }
  }
  expect(new Set(model.accounts.map(account => account.accountId)).size).toBe(model.accounts.length)
})

it('tickAllMoves records who and when, and undo restores the document', () => {
  const document = baseline()
  const { document: moved, undo } = tickAllMoves(document, 'ada', NOW)
  const move = cardTracker(moved).moves!.at(-1)!
  expect(move.by).toBe('ada')
  expect(move.at).toBe(NOW.toISOString())
  // Nothing is left to move: the loop line and the page clear.
  expect(movesModel(moved, TODAY).totalPence).toBe(0)
  expect(movesModel(moved, TODAY).accounts).toEqual([])
  expect(cardLoop(moved, TODAY)!.toMovePence).toBe(0)
  expect(undo(moved)).toEqual(document)
})

it('ticks one row as you go, showing who and when, and the rest stay to move', () => {
  const document = baseline()
  const first = movesModel(document, TODAY).accounts[0]!.rows[0]!
  const ticked = tickMove(document, first.key, 'ben', NOW)
  const model = movesModel(ticked, TODAY)
  // The ticked row stays in view, marked, and still counts in this round's total.
  const row = model.accounts.flatMap(account => account.rows).find(candidate => candidate.key === first.key)!
  expect(row).toMatchObject({ pence: first.pence, tickedBy: 'ben', tickedAt: NOW.toISOString() })
  expect(model.totalPence).toBe(14059)
  // Only the unticked rows are still to move.
  expect(cardLoop(ticked, TODAY)!.toMovePence).toBe(14059 - first.pence)
  // Unticking puts it back.
  expect(untickMove(ticked, row.tickId!)).toEqual(document)
  // A later day starts a fresh round: yesterday's ticks no longer show.
  expect(movesModel(ticked, '2026-12-10').accounts.flatMap(account => account.rows).some(candidate => candidate.key === first.key)).toBe(false)
})
