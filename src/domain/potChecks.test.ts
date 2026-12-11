import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { cardTracker } from './cardTracker'
import { checkMatching, checkRow, checkerOf, checksFor, matchingRows, potChecks, recordText, somethingElse } from './potChecks'
import { checkPotBalance } from './potBalances'
import { potSum } from './potSum'
import { potLines } from './sectionsModel'
import { setAsideCheck } from './setAsideCheck'

/** Ada and Ben's baseline (example figures): Wed 11 Nov, the last pay landed Wed 28 Oct. Ada's pay is the larger. */
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-11-11'
const checks = (document: BudgetDocument, today = TODAY) => potChecks(document, potLines(document, today.slice(0, 7), today), today)
const row = (document: BudgetDocument, key: string) => checks(document).accounts.flatMap(account => account.rows).find(item => item.key === key)!
const at = (iso: string) => new Date(iso)

describe('Check pots (sections plan §1.4, K10, C8)', () => {
  it('the Amex pot is a row in its account', () => {
    const result = checks(seed())
    expect(result.accounts.map(account => account.accountId)).toEqual(['joint', 'ada', 'ben', 'saving'])
    const joint = result.accounts[0]!.rows
    expect(joint.map(item => item.key)).toEqual(['bills', 'groceries', 'holidays', 'amex-pot'])
    // North has what the pot should hold (what has moved in for bills not paid yet).
    expect(joint.find(item => item.key === 'amex-pot')).toMatchObject({ potId: 'amex-pot', name: 'Amex', kind: 'amex', north: setAsideCheck(seed(), 'amex', TODAY)!.shouldHoldPence })
  })

  it('there is no buffer row', () => {
    const keys = checks(seed()).accounts.flatMap(account => account.rows.map(item => item.key))
    expect(keys.filter(key => key.startsWith('account:'))).toEqual([])
  })

  it('a spending pot gap is counted as spent outside the Amex by default', () => {
    // Tue 8 Dec, when North can say what Groceries should hold.
    const DAY = '2026-12-08'
    const dayRow = (document: BudgetDocument) => checks(document, DAY).accounts.flatMap(account => account.rows).find(item => item.key === 'groceries')!
    const outside = (document: BudgetDocument) => potLines(document, '2026-12', DAY).find(line => line.potId === 'groceries')!.outsidePence
    // Matched first, at what North expects Groceries to hold, so the shortfall below is all there is.
    let document = checkPotBalance(seed(), 'groceries', potSum(seed(), 'groceries', '2026-12', DAY).expectedPence!, at('2026-12-08T08:00:00.000Z'))
    const groceries = dayRow(document)
    expect(groceries.kind).toBe('spending')
    document = checkRow(document, groceries, groceries.north! - 1200, at('2026-12-08T09:00:00.000Z'), 'ada')
    expect(cardTracker(document).pots.groceries!.checkedBalance).toMatchObject({ pence: groceries.north! - 1200, reason: 'spent-outside', by: 'ada' })
    expect(outside(document)).toBe(1200)
    // The row says so itself: counted as spent outside, with the amount.
    expect(dayRow(document)).toMatchObject({ since: true, outsidePence: 1200 })
    // "It's something else" re-stores the same check as another reason, and the line stops counting it as spent outside.
    document = somethingElse(document, dayRow(document))
    expect(cardTracker(document).pots.groceries!.checkedBalance).toEqual({ pence: groceries.north! - 1200, at: '2026-12-08T09:00:00.000Z', reason: 'other', by: 'ada' })
    expect(outside(document)).toBeUndefined()
    expect(dayRow(document).outsidePence).toBeUndefined()
  })

  it('more in Monzo, or a gap on a pot that isn’t a spending pot, is left for Top up, Explain or Leave it', () => {
    const document = seed()
    const groceries = row(document, 'groceries'), bills = row(document, 'bills')
    expect(bills.kind).toBe('pot')
    const more = checkRow(document, groceries, groceries.north! + 1200, at('2026-11-11T09:00:00.000Z'))
    expect(cardTracker(more).pots.groceries!.checkedBalance!.reason).toBeUndefined()
    const short = checkRow(document, bills, bills.north! - 1200, at('2026-11-11T09:00:00.000Z'))
    expect(cardTracker(short).pots.bills!.checkedBalance!.reason).toBeUndefined()
  })

  it('splits by person: your own accounts, and a joint account goes to whoever puts most into it (C8)', () => {
    const document = seed()
    expect(checksFor(checks(document), 'ada').map(account => account.accountId)).toEqual(['joint', 'ada', 'saving'])
    expect(checksFor(checks(document), 'ben').map(account => account.accountId)).toEqual(['ben'])
    // Ben's pay rises above Ada's: the joint accounts become his to check.
    document.budget.incomeSources.find(source => source.personId === 'ben')!.baseAmountPence = 450000
    expect(checkerOf(document, document.budget.accounts.find(account => account.id === 'joint')!, '2026-11')).toBe('ben')
    expect(checksFor(checks(document), 'ben').map(account => account.accountId)).toEqual(['joint', 'ben', 'saving'])
    expect(checksFor(checks(document), 'ada').map(account => account.accountId)).toEqual(['ada'])
  })

  it('counts a check since the last payday only (K10)', () => {
    const document = seed()
    // Groceries was checked Sat 31 Oct, after pay landed Wed 28 Oct.
    expect(row(document, 'groceries').since).toBe(true)
    const before = checkPotBalance(document, 'groceries', 84000, at('2026-10-27T10:00:00.000Z'))
    expect(row(before, 'groceries').since).toBe(false)
    // Once November's pay has landed, October's check no longer counts.
    expect(checks(document, '2026-11-30').accounts[0]!.rows.find(item => item.key === 'groceries')!.since).toBe(false)
  })

  it('includes the Amex’s share still to move in North has (C4)', () => {
    const document = seed()
    const line = potLines(document, '2026-11', TODAY).find(item => item.potId === 'groceries')!
    const groceries = row(document, 'groceries')
    expect(groceries.toMove).toBeGreaterThan(0)
    expect(groceries.toMove).toBe(line.monzo!.parts.toMove)
    expect(groceries.north).toBe(line.monzo!.expected)
    expect(groceries.north).toBeGreaterThan(groceries.toMove!)
  })

  it('keeps Explain’s reason with the check, and later checks of other pots leave it', () => {
    let document = seed()
    const groceries = row(document, 'groceries')
    document = checkRow(document, groceries, groceries.north! + 1240, at('2026-11-11T09:00:00.000Z'), 'ada', { reason: 'spent-outside', note: 'Market stall' })
    expect(cardTracker(document).pots.groceries!.checkedBalance).toEqual({ pence: groceries.north! + 1240, at: '2026-11-11T09:00:00.000Z', reason: 'spent-outside', note: 'Market stall', by: 'ada' })
    const joint = checks(document).accounts[0]!
    document = checkMatching(document, joint.rows.filter(item => item.key !== 'groceries'), new Map(), at('2026-11-11T09:05:00.000Z'), 'ada')
    expect(cardTracker(document).pots.groceries!.checkedBalance!.reason).toBe('spent-outside')
    expect(row(document, 'groceries')).toMatchObject({ since: true, check: { reason: 'spent-outside' } })
  })

  it('Everything matches records North’s figure for untyped rows and typed figures that match, and leaves gaps and first checks', () => {
    const document = seed()
    const joint = checks(document).accounts[0]!
    const bills = joint.rows.find(item => item.key === 'bills')!
    // Bills typed with a gap.
    const typed = new Map([['bills', bills.north! - 1240]])
    expect(matchingRows(joint.rows, typed).map(item => item.key)).toEqual(['groceries', 'holidays', 'amex-pot'])
    const next = checkMatching(document, joint.rows, typed, at('2026-11-11T09:00:00.000Z'), 'ada')
    expect(cardTracker(next).pots.holidays!.checkedBalance).toMatchObject({ pence: joint.rows.find(item => item.key === 'holidays')!.north, by: 'ada' })
    expect(cardTracker(next).pots.bills!.checkedBalance!.at).toBe('2026-10-31T10:00:00.000Z')
    expect(cardTracker(next).accounts?.joint).toBeUndefined()
  })

  it('Everything matches counts a spending pot showing less as matched: the gap is spent outside the Amex', () => {
    const document = seed()
    const joint = checks(document).accounts[0]!
    const groceries = joint.rows.find(item => item.key === 'groceries')!
    expect(groceries.kind).toBe('spending')
    const typed = new Map([['groceries', groceries.north! - 1200]])
    expect(matchingRows(joint.rows, typed).map(item => item.key)).toContain('groceries')
    const next = checkMatching(document, joint.rows, typed, at('2026-11-11T09:00:00.000Z'), 'ada')
    expect(cardTracker(next).pots.groceries!.checkedBalance).toMatchObject({ pence: groceries.north! - 1200, reason: 'spent-outside' })
    // More in the bank is still a gap to answer.
    expect(matchingRows(joint.rows, new Map([['groceries', groceries.north! + 1200]])).map(item => item.key)).not.toContain('groceries')
  })

  it('records who checked each account, naming the other person (K3)', () => {
    let document = seed()
    for (const account of checks(document).accounts) {
      const typed = new Map(account.rows.filter(item => item.north === undefined).map(item => [item.key, 1000]))
      document = checkMatching(document, account.rows, typed, at('2026-11-11T09:00:00.000Z'), account.checker)
    }
    const names = { account: (id: string) => ({ joint: 'Monzo Joint', ada: 'Starling Ada', ben: 'Nationwide Ben', saving: 'Monzo Joint Savings' })[id]!, person: (id: string) => id === 'ada' ? 'Ada' : 'Ben' }
    expect(recordText(checks(document), 'ada', names, () => 'Wed 11 Nov')).toBe('Checked Wed 11 Nov · Monzo Joint 4 ✓ · Starling Ada 1 ✓ · Nationwide Ben 1 ✓ (Ben) · Monzo Joint Savings 1 ✓')
  })
})
