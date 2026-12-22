import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { jointWaitingOn, whosePay } from './jointGate'
import { confirmPay } from './payConfirmation'

const seed = () => ({ ...decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!, payDates: { '2027-01': { ada: '2026-12-23', ben: '2026-12-24' } } }) as BudgetDocument
const confirm = (document: BudgetDocument, ...ids: string[]) => ids.reduce((next, id) => confirmPay(next, '2027-01', id, new Date('2026-12-23T09:00:00Z'), id), document)
const waiting = (document: BudgetDocument, behind?: ReadonlySet<string>) => jointWaitingOn(document, '2027-01', '2026-12-23', behind)

it('names the adults still to confirm', () => {
  expect(waiting(seed())).toEqual(['ada', 'ben'])
  expect(waiting(confirm(seed(), 'ada'))).toEqual(['ben'])
  expect(waiting(confirm(seed(), 'ada', 'ben'))).toEqual([])
})

it('does not wait for someone whose steps are behind us', () => {
  expect(waiting(confirm(seed(), 'ada'), new Set(['2027-01:ben']))).toEqual([])
})

it('waits for nobody in a one-adult household once they confirm', () => {
  const document = seed()
  const solo = { ...document, household: { ...document.household, adults: document.household.adults.slice(0, 1) } }
  expect(waiting(confirm(solo, 'ada'))).toEqual([])
})

it('does not wait for an adult with no pay date', () => {
  const document = { ...seed(), payDates: { '2027-01': { ada: '2026-12-23' } } } as BudgetDocument
  for (const source of document.budget.incomeSources) if (source.personId === 'ben') delete source.payday
  expect(waiting(confirm(document, 'ada'))).toEqual([])
})

it('waits for nobody once the month is behind us', () => {
  expect(jointWaitingOn(confirm(seed(), 'ada'), '2027-01', '2027-02-10')).toEqual([])
})

it.each<[string[], string | undefined, string]>([
  [['ben'], 'ada', 'Ben’s pay'],
  [['ada'], 'ada', 'your pay'],
  [['ada', 'ben'], 'ben', 'Ada’s and your pay'],
  [['ada', 'ben'], undefined, 'Ada’s and Ben’s pay'],
])('words whose pay is waited for: %j read by %s', (ids, reader, words) => {
  expect(whosePay(seed(), ids, reader)).toBe(words)
})
