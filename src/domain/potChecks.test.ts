import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { cardTracker } from './cardTracker'
import { checkMatching, checkRow, checkerOf, checksFor, matchingRows, potChecks, somethingElse } from './potChecks'
import { householdState } from './householdState'
import { checkPotBalance, potBalance } from './potBalances'
import { potSum } from './potSum'
import { potLines } from './sectionsModel'
import { setAsideCheck } from './setAsideCheck'

/** Ada and Ben's baseline (example figures): Wed 11 Nov, the last pay landed Wed 28 Oct. Ada's pay is the larger. */
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-11-11'
const checks = (document: BudgetDocument, today = TODAY) => potChecks(document, potLines(document, today.slice(0, 7), today), today)
const row = (document: BudgetDocument, key: string) => checks(document).accounts.flatMap(account => account.rows).find(item => item.key === key)!
const at = (iso: string) => new Date(iso)

describe('Check pots', () => {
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

  it('splits by person: your own accounts, and a joint account goes to whoever puts most into it', () => {
    const document = seed()
    expect(checksFor(checks(document), 'ada').map(account => account.accountId)).toEqual(['joint', 'ada', 'saving'])
    expect(checksFor(checks(document), 'ben').map(account => account.accountId)).toEqual(['ben'])
    // Ben's pay rises above Ada's: the joint accounts become his to check.
    document.budget.incomeSources.find(source => source.personId === 'ben')!.baseAmountPence = 450000
    expect(checkerOf(document, document.budget.accounts.find(account => account.id === 'joint')!, '2026-11')).toBe('ben')
    expect(checksFor(checks(document), 'ben').map(account => account.accountId)).toEqual(['joint', 'ben', 'saving'])
    expect(checksFor(checks(document), 'ada').map(account => account.accountId)).toEqual(['ada'])
  })

  it('counts a check since the last payday only', () => {
    const document = seed()
    // Groceries was checked Sat 31 Oct, after pay landed Wed 28 Oct.
    expect(row(document, 'groceries').since).toBe(true)
    const before = checkPotBalance(document, 'groceries', 84000, at('2026-10-27T10:00:00.000Z'))
    expect(row(before, 'groceries').since).toBe(false)
    // Once November's pay has landed, October's check no longer counts.
    expect(checks(document, '2026-11-30').accounts[0]!.rows.find(item => item.key === 'groceries')!.since).toBe(false)
  })

  it('includes the Amex’s share still to move in North has', () => {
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

  it('records who checked each account, naming the other person', () => {
    let document = seed()
    for (const account of checks(document).accounts) {
      const typed = new Map(account.rows.filter(item => item.north === undefined).map(item => [item.key, 1000]))
      document = checkMatching(document, account.rows, typed, at('2026-11-11T09:00:00.000Z'), account.checker)
    }
    expect(checks(document).accounts.map(account => [account.accountId, account.by])).toEqual([['joint', 'ada'], ['ada', 'ada'], ['ben', 'ben'], ['saving', 'ada']])
  })
})

describe('Check pots on a pot that is its account’s main balance', () => {
  const DAY = '2026-12-08'
  /** Groceries as an ordinary pot, or flagged as the joint account's main balance; nothing else differs. */
  const household = (main: boolean) => {
    const document = seed()
    if (main) document.budget.pots.find(pot => pot.id === 'groceries')!.main = true
    return document
  }
  const joint = (document: BudgetDocument) => checks(document, DAY).accounts.find(account => account.accountId === 'joint')!
  const groceriesRow = (document: BudgetDocument) => joint(document).rows.find(item => item.key === 'groceries')!
  const groceriesLine = (document: BudgetDocument) => potLines(document, '2026-12', DAY).find(line => line.potId === 'groceries')!
  const homePot = (document: BudgetDocument) => householdState(document, DAY, 'ada').spending!.groups.flatMap(group => group.pots).find(pot => pot.potId === 'groceries')!
  /** Checked to match North at 8, then found £12 short at 9, both by Ada. */
  const shortBy12 = (main: boolean) => {
    const matched = checkPotBalance(household(main), 'groceries', potSum(household(main), 'groceries', '2026-12', DAY).expectedPence!, at('2026-12-08T08:00:00.000Z'), { by: 'ada' })
    const before = groceriesRow(matched)
    return checkRow(matched, before, before.north! - 1200, at('2026-12-08T09:00:00.000Z'), 'ada')
  }

  it('counts a gap as spent outside the Amex exactly as an ordinary pot does', () => {
    const plain = shortBy12(false), main = shortBy12(true)
    expect(groceriesLine(plain).outsidePence).toBe(1200)
    expect(groceriesLine(main).outsidePence).toBe(1200)
    expect(homePot(main).outsidePence).toBe(homePot(plain).outsidePence)
    expect(homePot(main).outsidePence).toBe(1200)
    expect(groceriesRow(plain)).toMatchObject({ since: true, outsidePence: 1200 })
    expect(groceriesRow(main)).toEqual(groceriesRow(plain))
  })

  it('counts as checked since payday, by whom and when', () => {
    const main = shortBy12(true)
    expect(groceriesLine(main)).toMatchObject({ checkedSincePayday: true, lastCheck: { at: '2026-12-08T09:00:00.000Z', matched: false } })
    expect(joint(main)).toMatchObject({ done: 1, lastAt: '2026-12-08T09:00:00.000Z', by: 'ada' })
    const matched = checkPotBalance(household(true), 'groceries', 50000, at('2026-12-08T09:00:00.000Z'), { by: 'ben' })
    expect(groceriesLine(matched).lastCheck).toEqual({ at: '2026-12-08T09:00:00.000Z', matched: true })
    expect(joint(matched)).toMatchObject({ done: 1, by: 'ben' })
    // A check from before the last payday is still the last check, and no longer counts as done.
    const before = checkPotBalance(household(true), 'groceries', 50000, at('2026-11-02T09:00:00.000Z'))
    expect(groceriesLine(before)).toMatchObject({ checkedSincePayday: false, lastCheck: { at: '2026-11-02T09:00:00.000Z' } })
    expect(groceriesRow(before).since).toBe(false)
  })

  it('“It’s something else” stops the gap counting as spent outside', () => {
    const short = shortBy12(true)
    const other = somethingElse(short, groceriesRow(short))
    expect(cardTracker(other).accounts!.joint!.checkedBalance).toMatchObject({ at: '2026-12-08T09:00:00.000Z', reason: 'other', by: 'ada' })
    expect(groceriesRow(other).check!.reason).toBe('other')
    expect(groceriesRow(other).outsidePence).toBeUndefined()
    expect(groceriesLine(other).outsidePence).toBeUndefined()
    expect(potBalance(other, 'groceries', DAY).balancePence).toBe(potBalance(short, 'groceries', DAY).balancePence)
  })

  it('“It’s something else” also answers a check made before the pot was flagged', () => {
    const flagged = shortBy12(false)
    flagged.budget.pots.find(pot => pot.id === 'groceries')!.main = true
    expect(groceriesRow(flagged)).toMatchObject({ since: true, outsidePence: 1200 })
    // The answer is kept on the account with the first check's own time, so of two checks made at once the account's counts.
    const other = somethingElse(flagged, groceriesRow(flagged))
    expect(groceriesRow(other).check!.reason).toBe('other')
    expect(groceriesLine(other).outsidePence).toBeUndefined()
  })
})
