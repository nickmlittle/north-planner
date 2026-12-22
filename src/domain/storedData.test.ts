import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'

it('keeps every stored field of removed features through decode and save', () => {
  const baseline: BudgetDocument = JSON.parse(readFileSync(new URL('../../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8'))
  const card = baseline.card!
  const [firstCard, ...otherCards] = card.cards
  const statementKey = 'amex:2026-10-24'
  const month = '2026-10'
  const closedAt = '2026-11-04T09:00:00.000Z'
  const settledAt = '2026-11-18T09:00:00.000Z'

  const scenarios = [{
    id: 'holiday-goal',
    name: 'Holiday',
    savedAt: '2026-11-05T09:00:00.000Z',
    kind: 'want',
    goal: { amount: 80000, potId: 'holidays', by: '2027-06', pots: ['groceries'] },
  }] satisfies NonNullable<BudgetDocument['scenarios']>

  // Retain the extra statement fields as well as the actual Close record in card.months.
  const statement = {
    ...card.statements[statementKey]!,
    closedAt: '2026-10-24T23:00:00.000Z',
    closedBy: 'ada',
    spentAtClose: 64688,
    settleWithoutFinalAt: '2026-10-26T09:00:00.000Z',
    ticks: {
      'settle:out:groceries': { amountPence: 12500, at: settledAt },
      'settle:pay': { amountPence: 106688, at: settledAt },
    },
    settledAt,
  }
  const closedMonth = {
    closedAt,
    closedBy: 'ada',
    allInAt: '2026-11-03T09:00:00.000Z',
    covers: [{ potId: 'groceries', amountPence: 3500, source: { kind: 'account', accountId: 'joint' } }],
    coverTicks: { 'cover:groceries': { amountPence: 3500, at: closedAt, by: 'ada' } },
    leftovers: { holidays: 820 },
    closedSpent: { 'pot:groceries': 51180, 'pot:holidays': 18500 },
    summarySeenAt: '2026-11-05T09:00:00.000Z',
  } satisfies typeof card.months[string]
  const bufferDestination = { kind: 'pot', potId: 'holidays' } as const
  const fundedPot = { kind: 'funded-only' } as const
  const savingPot = { kind: 'saving', buildUpLimit: 3, keptBuildUpPence: 15000 } as const
  const gapMoves = [{ id: 'gap-1', cardId: 'amex', at: settledAt, pence: 580, destination: bufferDestination }]

  const raw = structuredClone({
    ...baseline,
    scenarios,
    card: {
      ...card,
      cards: [{ ...firstCard!, bufferDestination }, ...otherCards],
      statements: { ...card.statements, [statementKey]: statement },
      months: { ...card.months, [month]: closedMonth },
      pots: { ...card.pots, 'ada-spend': fundedPot, holidays: savingPot },
      gapMoves,
    },
  } satisfies BudgetDocument)

  const decoded = decodeBudgetDocument(raw)
  const saved = decodeBudgetDocument(JSON.parse(JSON.stringify(decoded)))
  expect(decoded).not.toBeNull()
  expect(saved).toStrictEqual(decoded)
  expect(saved?.scenarios).toStrictEqual(scenarios)
  expect(saved?.card?.statements[statementKey]).toStrictEqual(statement)
  expect(saved?.card?.months[month]).toStrictEqual(closedMonth)
  expect(saved?.card?.cards[0]?.bufferDestination).toStrictEqual(bufferDestination)
  expect(saved?.card?.pots['ada-spend']).toStrictEqual(fundedPot)
  expect(saved?.card?.pots.holidays).toStrictEqual(savingPot)
  expect(saved?.card?.gapMoves).toStrictEqual(gapMoves)
})

it.each([
  ['good', { kind: 'pot', potId: 'holidays' }],
  ['dangling', { kind: 'pot', potId: 'gone' }],
  ['unreadable', 'x'],
])('accepts a %s usual cover and keeps it as it was', (_, usualCover) => {
  const raw = JSON.parse(readFileSync(new URL('../../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8'))
  raw.card.pots.groceries = { ...raw.card.pots.groceries, usualCover }
  expect(decodeBudgetDocument(structuredClone(raw))?.card).toStrictEqual(raw.card)
})
