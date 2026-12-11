// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { sortTransaction } from '../domain/cardSorting'
import { movesModel, tickMove } from '../domain/moves'
import { sortFlow } from '../domain/reviewFlow'
import { MovesStep } from './ReviewFlow'

afterEach(cleanup)
const TODAY = '2026-12-09'
const NOW = new Date('2026-12-09T09:41:00')

it('once every row is ticked on Moves, the Moves step has nothing left to move', () => {
  let document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  for (const row of sortFlow(document, TODAY)!.toSort) document = sortTransaction(document, row.id, [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], NOW)
  for (const each of movesModel(document, TODAY).accounts.flatMap(account => account.rows)) document = tickMove(document, each.key, 'ada', NOW, TODAY)
  render(<MovesStep document={document} flow={sortFlow(document, TODAY)!} today={TODAY} onMove={() => {}}/>)
  expect(screen.getByText('✓ Nothing to move')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Make the moves' })).not.toBeInTheDocument()
})
