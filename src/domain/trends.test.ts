import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { monthSpending } from './cardSpending'
import { cardTracker, type CardTransaction } from './cardTracker'
import { OTHER_COLOUR, POT_PALETTE } from './potPalette'
import { OTHER_KEY, trends } from './trends'

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-11-11'

/** A September purchase sorted to Groceries: a month before the plan (it starts in October). */
function withSeptember(document: BudgetDocument): BudgetDocument {
  const tracker = cardTracker(document)
  const template = tracker.transactions.find(row => row.kind === 'purchase' && row.sort?.lines[0]?.destination.kind === 'pot')!
  const row: CardTransaction = { ...template, id: 'sept-1', date: '2026-09-12', amountPence: 5000, sort: { ...template.sort!, lines: [{ amountPence: 5000, destination: { kind: 'pot', potId: 'groceries' } }] } }
  return { ...document, card: { ...tracker, transactions: [...tracker.transactions, row] } }
}

describe('Trends (sections plan §1.4, PR 13)', () => {
  it('totals each month by pot, from the first month with spending to the current one', () => {
    const document = seed()
    const result = trends(document, TODAY)
    expect(result.months.map(row => row.month)).toEqual(['2026-10', '2026-11'])
    expect(result.months.map(row => row.current)).toEqual([false, true])
    for (const month of result.months) {
      // Every pot's spend, Amex pot aside, lands in exactly one series, so the month's total is the whole month's spend.
      const spent = monthSpending(document, month.month, TODAY).rows.filter(row => !(row.destination.kind === 'pot' && row.destination.potId === 'amex-pot')).reduce((sum, row) => sum + row.spentPence, 0)
      expect(month.totalPence).toBe(spent)
      expect(Object.values(month.byKey).reduce((sum, pence) => sum + pence, 0)).toBe(month.totalPence)
    }
    expect(result.months[0]!.byKey.groceries).toBe(monthSpending(document, '2026-10', TODAY).rows.find(row => row.key === 'pot:groceries')!.spentPence)
  })

  it('keeps the palette in its fixed order, never the Amex pot, and puts the rest in everything else (K11)', () => {
    const result = trends(seed(), TODAY)
    expect(result.series.map(row => row.key)).not.toContain('amex-pot')
    expect(result.series.at(-1)).toEqual({ key: OTHER_KEY, colour: OTHER_COLOUR })
    const colours = result.series.filter(row => row.potId).map(row => row.colour)
    expect(colours).toEqual([...colours].sort((a, b) => POT_PALETTE.indexOf(a as never) - POT_PALETTE.indexOf(b as never)))
    // Ben's Spending is the sixth pot: past the palette, so everything else.
    expect(result.series.map(row => row.key)).not.toContain('ben-spend')
  })

  it('Amex only leaves out the bills North assumes went out', () => {
    const document = seed()
    const all = trends(document, TODAY).months[0]!
    const amex = trends(document, TODAY, { scope: 'amex' }).months[0]!
    const bills = monthSpending(document, '2026-10', TODAY).rows.reduce((sum, row) => sum + (row.destination.kind === 'pot' && row.destination.potId === 'amex-pot' ? 0 : row.billsPaidPence), 0)
    expect(bills).toBeGreaterThan(0)
    expect(all.totalPence - amex.totalPence).toBe(bills)
    expect(amex.byKey.groceries).toBe(all.byKey.groceries)
  })

  it('narrows to one pot from a pot page', () => {
    const result = trends(seed(), TODAY, { potId: 'groceries' })
    expect(result.series).toEqual([{ key: 'groceries', potId: 'groceries', colour: POT_PALETTE[0] }])
    expect(result.months.every(row => Object.keys(row.byKey).every(key => key === 'groceries'))).toBe(true)
    expect(result.months.map(row => row.totalPence)).toEqual(trends(seed(), TODAY).months.map(row => row.byKey.groceries ?? 0))
    // A pot past the palette keeps everything else's colour, under its own key.
    expect(trends(seed(), TODAY, { potId: 'ben-spend' }).series[0]?.colour ?? OTHER_COLOUR).toBe(OTHER_COLOUR)
  })

  it('shows a month before the plan as plain spend', () => {
    const result = trends(withSeptember(seed()), TODAY)
    expect(result.months[0]).toMatchObject({ month: '2026-09', beforePlan: true, totalPence: 5000, byKey: { groceries: 5000 } })
    expect(result.months.slice(1).every(row => !row.beforePlan)).toBe(true)
  })

  it('has nothing to show before anything is spent', () => {
    const document = seed()
    expect(trends({ ...document, card: { ...cardTracker(document), transactions: [] } }, '2026-08-15')).toEqual({ series: [], months: [] })
  })
})
