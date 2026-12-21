import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { decodeBudgetDocument } from './budgetDocument'
import { moneyArrivesDates } from './monthStages'

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(new URL('../../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8')))!

it('lists a one-off pay date in place of that person’s usual one, for the month it names', () => {
  const document = seed()
  const usual = moneyArrivesDates(document, '2027-01')
  document.payDates = { '2027-01': { ada: '2026-12-23' } }
  const dates = moneyArrivesDates(document, '2027-01')
  expect(dates).toContain('2026-12-23')
  expect(dates).not.toEqual(usual)
  expect(moneyArrivesDates(document, '2026-12')).toEqual(moneyArrivesDates(seed(), '2026-12'))
})
