import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { recordBillPayment, removeBillPayment } from './billPayments'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { SETTLE_PAY_KEY } from './cardStatements'
import { cardTracker, type BillPayment, type CardTracker, type CardTransaction, type PotCheck } from './cardTracker'
import { checkMatching, checkRow, checkerOf, checksFor, matchingRows, potChecks, somethingElse } from './potChecks'
import { householdState } from './householdState'
import { checkPotBalance, checkedOf, potBalance } from './potBalances'
import { potSum } from './potSum'
import { potLines } from './sectionsModel'
import { setAsideCheck } from './setAsideCheck'
import { setStepTick } from './transferTicks'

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
    expect(cardTracker(document).pots.groceries!.checkedBalance).toEqual({ pence: groceries.north! + 1240, at: '2026-11-11T09:00:00.000Z', reason: 'spent-outside', note: 'Market stall', by: 'ada', short: { pence: 0, alreadyOut: {} } })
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
  /** Groceries' check with `change` made to it, wherever it's kept. */
  const withCheck = (document: BudgetDocument, change: (check: PotCheck) => PotCheck): BudgetDocument => {
    const next = structuredClone(document), { pots, accounts } = next.card!
    for (const kept of [pots.groceries, accounts?.joint]) if (kept?.checkedBalance) kept.checkedBalance = change(kept.checkedBalance)
    return next
  }
  /** Groceries' check without the gap kept with it. */
  const noGapKept = (document: BudgetDocument) => withCheck(document, check => { const kept = { ...check }; delete kept.short; return kept })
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
  /** Groceries' spent outside on its pot line, in Check pots and on Home. */
  const outside = (document: BudgetDocument, today: string) => [
    potLines(document, today.slice(0, 7), today).find(line => line.potId === 'groceries')!.outsidePence,
    checks(document, today).accounts.flatMap(account => account.rows).find(item => item.key === 'groceries')!.outsidePence,
    householdState(document, today, 'ada').spending!.groups.flatMap(group => group.pots).find(pot => pot.potId === 'groceries')!.outsidePence,
  ]
  const GROCERIES = { kind: 'pot', potId: 'groceries' } as const, HOLIDAYS = { kind: 'pot', potId: 'holidays' } as const
  /** A Groceries purchase the fixture has sorted and not moved to the Amex pot yet. */
  const WAITING = { transactionId: 'AT268000000000000000026', pence: 6240, statementKey: 'amex:2026-11-24' }
  const withCard = (document: BudgetDocument, change: Partial<CardTracker>): BudgetDocument => ({ ...document, card: { ...cardTracker(document), ...change } })
  const potMove = (from: typeof GROCERIES | typeof HOLIDAYS, to: typeof GROCERIES | typeof HOLIDAYS) => (document: BudgetDocument, iso: string) => withCard(document, { potMoves: [{ id: 'm1', at: iso, from, to, pence: 500 }] })
  const purchase = (date: string, statementKey: string) => (document: BudgetDocument, iso: string) => {
    const like = cardTracker(document).transactions.find(row => row.id === WAITING.transactionId)!
    const row: CardTransaction = { ...like, id: 'later', date, statementKey, amountPence: 3000, importedAt: iso, sort: { by: 'person', at: iso, lines: [{ amountPence: 3000, destination: GROCERIES }] } }
    return withCard(document, { transactions: [...cardTracker(document).transactions, row] })
  }
  /** Broadband (£87.78, out of Bills on the 22nd) marked paid. */
  const bill = (change: Partial<BillPayment> = {}) => (document: BudgetDocument, iso: string) =>
    recordBillPayment(document, { itemId: 'item-07', month: '2026-12', date: '2026-12-08', pence: 500, source: GROCERIES, inBalance: false, ...change }, at(iso))
  const paid = (document: BudgetDocument, iso: string, change: Partial<CardTracker> = {}) => {
    const { statements } = cardTracker(document), statement = statements[WAITING.statementKey]!
    return withCard(document, { statements: { ...statements, [WAITING.statementKey]: { ...statement, ticks: { [SETTLE_PAY_KEY]: { amountPence: 29923, at: iso } } } }, ...change })
  }
  const setAside = (document: BudgetDocument, iso: string) => withCard(document, { moves: [...cardTracker(document).moves!, { id: 'move-2', cardId: 'amex', at: iso, transactions: [{ transactionId: WAITING.transactionId, lines: [{ amountPence: WAITING.pence, destination: GROCERIES }] }] }] })
  const movedOut = (document: BudgetDocument, iso: string) => withCard(document, { pots: { ...cardTracker(document).pots, groceries: { ...cardTracker(document).pots.groceries, movedOut: [{ pence: 500, at: iso }] } } })

  it.each<[string, (document: BudgetDocument, iso: string) => BudgetDocument]>([
    ['money moved to another pot', potMove(GROCERIES, HOLIDAYS)],
    ['money moved in from another pot', potMove(HOLIDAYS, GROCERIES)],
    ['a top-up to the Amex pot', (document, iso) => withCard(document, { gapMoves: [{ id: 'g1', cardId: 'amex', at: iso, pence: -500, destination: GROCERIES }] })],
    ['a payday move', (document, iso) => setStepTick(document, '2026-12', 'ada:move:groceries', 500, at(iso))],
    ['carried-over money moved out', movedOut],
    ['another pot’s bill paid from it', bill()],
    ['another pot’s bill paid from it, dated the next day', bill({ date: '2026-12-09' })],
    ['a purchase uploaded, dated this month', purchase('2026-12-07', 'amex:2026-12-24')],
    ['a purchase uploaded, dated next month', purchase('2027-01-02', 'amex:2027-01-24')],
    ['a purchase moved to the Amex pot', setAside],
    ['a purchase covered another way once its bill is paid', (document, iso) => paid(document, iso, { dismissedMoves: [{ id: 'd1', cardId: 'amex', transactionId: WAITING.transactionId, destination: GROCERIES, amountPence: WAITING.pence, at: iso }] })],
    ['a bill paid with an advance from it', (document, iso) => paid(document, iso, { fronts: [{ id: 'f1', cardId: 'amex', statementKey: WAITING.statementKey, at: iso, source: GROCERIES, transactions: [{ transactionId: 'AT268000000000000000018', pence: 500 }] }] })],
  ])('spent outside stays as checked after %s', (_, record) => {
    for (const main of [false, true]) for (const iso of ['2026-12-08T09:00:00.001Z', '2026-12-08T15:00:00.000Z', '2026-12-09T09:00:00.000Z']) {
      for (const short of [shortBy12(main), noGapKept(shortBy12(main))]) {
        const before = structuredClone(short)
        const after = record(short, iso)
        for (const today of [DAY, '2026-12-09']) expect(outside(after, today), `${main ? 'main' : 'ordinary'}, ${iso}, on ${today}`).toEqual([1200, 1200, 1200])
        expect(short).toEqual(before)
      }
    }
  })

  it.each<[string, (document: BudgetDocument, iso: string) => BudgetDocument, number]>([
    ['money moved to another pot', potMove(GROCERIES, HOLIDAYS), 700],
    ['money moved in from another pot', potMove(HOLIDAYS, GROCERIES), 1700],
    ['carried-over money moved out', movedOut, 700],
    ['another pot’s bill paid from it', bill(), 700],
  ])('%s, dated at or before the check and added after it, counts only when the check kept no gap', (_, record, pence) => {
    for (const main of [false, true]) for (const iso of ['2026-12-08T08:30:00.000Z', '2026-12-08T09:00:00.000Z']) {
      expect(outside(record(shortBy12(main), iso), DAY)).toEqual([1200, 1200, 1200])
      expect(outside(record(noGapKept(shortBy12(main)), iso), DAY)).toEqual([pence, pence, pence])
    }
  })

  it('a bill recorded after the check, already taken off the balance, explains the gap', () => {
    const later = '2026-12-09T09:00:00.000Z'
    for (const main of [false, true]) for (const short of [shortBy12(main), noGapKept(shortBy12(main))]) {
      expect(outside(bill({ date: '2026-12-07', inBalance: true })(short, later), DAY)).toEqual([700, 700, 700])
      // All of it: the line and Home have nothing left to say, and the row counts £0.
      expect(outside(bill({ date: '2026-12-07', pence: 1200, inBalance: true })(short, later), DAY)).toEqual([undefined, 0, undefined])
    }
  })

  it('correcting a bill payment recorded before the check keeps the figure', () => {
    for (const main of [false, true]) {
      const document = household(main)
      const item = document.budget.items.find(row => row.id === 'item-07')!
      for (const details of [item.spans[0]!.starts, ...Object.values(item.spans[0]!.changes)]) details.destination = GROCERIES
      // Groceries' own bill, already due, was paid from Holidays: Groceries keeps its money.
      const paidEarly = bill({ date: '2026-12-22', pence: 8778, source: HOLIDAYS, inBalance: true })(document, '2026-12-22T09:00:00.000Z')
      const short = checkPotBalance(paidEarly, 'groceries', potSum(paidEarly, 'groceries', '2026-12', '2026-12-23').expectedPence! - 1200, at('2026-12-23T09:00:00.000Z'), { reason: 'spent-outside' })
      expect(outside(short, '2026-12-23')).toEqual([1200, 1200, 1200])
      expect(outside(bill({ date: '2026-12-22', pence: 9000, source: HOLIDAYS, inBalance: true })(short, '2026-12-23T10:00:00.000Z'), '2026-12-23')).toEqual([1200, 1200, 1200])
    }
  })

  it('unticking Paid and ticking it again leaves a purchase covered before the check covered', () => {
    const covered = paid(household(false), '2026-12-02T09:00:00.000Z', { dismissedMoves: [{ id: 'd1', cardId: 'amex', transactionId: WAITING.transactionId, destination: GROCERIES, amountPence: WAITING.pence, at: '2026-12-03T09:00:00.000Z' }] })
    const short = checkPotBalance(covered, 'groceries', potSum(covered, 'groceries', '2026-12', DAY).expectedPence! - 1200, at('2026-12-08T09:00:00.000Z'), { reason: 'spent-outside' })
    expect(outside(short, DAY)).toEqual([1200, 1200, 1200])
    expect(outside(paid(short, '2026-12-09T09:00:00.000Z'), DAY)).toEqual([1200, 1200, 1200])
  })

  it('Groceries’ own bill, paid from another pot after the check, leaves the figure alone whatever that pot’s balance had', () => {
    for (const inBalance of [false, true]) {
      const matched = household(false)
      const item = matched.budget.items.find(row => row.id === 'item-07')!
      for (const details of [item.spans[0]!.starts, ...Object.values(item.spans[0]!.changes)]) details.destination = GROCERIES
      const short = checkPotBalance(matched, 'groceries', potSum(matched, 'groceries', '2026-12', '2026-12-23').expectedPence! - 1200, at('2026-12-23T09:00:00.000Z'), { reason: 'spent-outside' })
      const after = bill({ date: '2026-12-22', pence: 8778, source: HOLIDAYS, inBalance })(short, '2026-12-23T10:00:00.000Z')
      expect(outside(after, '2026-12-23')).toEqual([1200, 1200, 1200])
    }
  })

  describe('keeps the gap Check pots showed', () => {
    /** Groceries checked on the day of `iso`, showing this much less than North has. */
    const shortOn = (document: BudgetDocument, pence: number, iso: string) => {
      const before = checks(document, iso.slice(0, 10)).accounts.flatMap(account => account.rows).find(item => item.key === 'groceries')!
      return checkRow(document, before, before.north! - pence, at(iso), 'ada')
    }
    const expectOutside = (document: BudgetDocument, pence: number, ...days: string[]) => {
      for (const day of days) expect(outside(document, day), `on ${day}`).toEqual(pence ? [pence, pence, pence] : [undefined, 0, undefined])
    }
    const NINE = '2026-12-08T09:00:00.000Z', TEN = '2026-12-08T10:00:00.000Z', NEXT = '2026-12-09'
    const topUp = (document: BudgetDocument, iso: string) => withCard(document, { gapMoves: [{ id: 'g1', cardId: 'amex', at: iso, pence: -2000, destination: GROCERIES }] })
    const matchedAt8 = (main: boolean) => checkPotBalance(household(main), 'groceries', potSum(household(main), 'groceries', '2026-12', DAY).expectedPence!, at('2026-12-08T08:00:00.000Z'), { by: 'ada' })
    /** Broadband, £87.78 on the 22nd, comes out of Groceries itself. */
    const ownBill = (main: boolean) => {
      const document = household(main)
      const item = document.budget.items.find(row => row.id === 'item-07')!
      for (const details of [item.spans[0]!.starts, ...Object.values(item.spans[0]!.changes)]) details.destination = GROCERIES
      return document
    }
    const sortTo = (document: BudgetDocument, id: string, destination: typeof GROCERIES | typeof HOLIDAYS, iso: string) => withCard(document, { transactions: cardTracker(document).transactions.map(row => row.id === id ? { ...row, sort: { by: 'person' as const, at: iso, lines: [{ amountPence: row.amountPence, destination }] } } : row) })
    /** A £30 purchase uploaded and still to sort. */
    const unsorted = (document: BudgetDocument, date: string, statementKey: string, iso: string) => {
      const next = purchase(date, statementKey)(document, iso)
      return withCard(next, { transactions: cardTracker(next).transactions.map(row => { const kept = { ...row }; if (kept.id === 'later') delete kept.sort; return kept }) })
    }

    describe.each([['an ordinary pot', false], ['a main balance', true]] as const)('on %s', (_, main) => {
      it('after a top-up of the Amex pot from it', () => {
        const short = shortOn(topUp(matchedAt8(main), '2026-12-08T08:30:00.000Z'), 1200, NINE)
        expect(checkedOf(short, 'groceries')!.short).toEqual({ pence: 1200, alreadyOut: {} })
        expectOutside(short, 1200, DAY, NEXT)
      })

      it('with payday money not moved yet, before and after it moves', () => {
        const short = shortOn(household(main), 1200, NINE)
        expectOutside(short, 1200, DAY, NEXT)
        expectOutside(setStepTick(short, '2026-12', 'ada:move:groceries', 32547, at(TEN)), 1200, DAY, NEXT)
      })

      it('with next month’s payday money moved early', () => {
        const early = setStepTick(household(main), '2026-12', 'ada:move:groceries', 32547, at('2026-11-28T09:00:00.000Z'))
        expectOutside(shortOn(early, 1200, '2026-11-29T09:00:00.000Z'), 1200, '2026-11-29')
      })

      it('on a first check, where payday money not moved yet is part of it', () => {
        const never = household(main)
        delete never.card!.pots.groceries!.checkedBalance
        const before = groceriesRow(never)
        expect(before.check).toBeUndefined()
        const short = checkRow(never, before, before.north! - 32547 - 1200, at(NINE), 'ada')
        expectOutside(short, 33747, DAY, NEXT)
        expectOutside(setStepTick(short, '2026-12', 'ada:move:groceries', 32547, at(TEN)), 33747, DAY, NEXT)
      })

      it('until the pot is checked again, when the new gap takes its place', () => {
        const twelve = shortOn(matchedAt8(main), 1200, NINE)
        expectOutside(shortOn(twelve, 500, TEN), 500, DAY, NEXT)
        const matching = shortOn(twelve, 0, TEN)
        expect(checkedOf(matching, 'groceries')).not.toHaveProperty('short')
        expect(outside(matching, DAY)).toEqual([undefined, undefined, undefined])
      })

      it('not under “It’s something else”; the check put back has its own again', () => {
        const short = shortOn(matchedAt8(main), 1200, NINE)
        const other = somethingElse(short, groceriesRow(short))
        expect(checkedOf(other, 'groceries')).toEqual({ pence: checkedOf(short, 'groceries')!.pence, at: NINE, reason: 'other', by: 'ada' })
        expect(outside(other, DAY)).toEqual([undefined, undefined, undefined])
        const again = shortOn(short, 500, TEN)
        expectOutside(withCheck(again, () => checkedOf(short, 'groceries')!), 1200, DAY, NEXT)
        expectOutside(short, 1200, DAY, NEXT)
      })

      it('and £0 when Explain says spent outside and the bank had more', () => {
        const matched = matchedAt8(main), before = groceriesRow(matched)
        const more = checkRow(matched, before, before.north! + 1200, at(NINE), 'ada', { reason: 'spent-outside' })
        expect(checkedOf(more, 'groceries')!.short!.pence).toBe(0)
        expectOutside(topUp(more, TEN), 0, DAY, NEXT)
      })

      it('for no other reason', () => {
        const matched = matchedAt8(main), before = groceriesRow(matched)
        for (const reason of ['transfer-not-made', 'other'] as const) expect(checkedOf(checkRow(matched, before, before.north! - 1200, at(NINE), 'ada', { reason }), 'groceries')).not.toHaveProperty('short')
      })

      it('through saving and loading', () => {
        const short = shortOn(topUp(matchedAt8(main), '2026-12-08T08:30:00.000Z'), 1200, NINE)
        const loaded = decodeBudgetDocument(JSON.parse(JSON.stringify(short)))!
        expect((main ? loaded.card!.accounts!.joint : loaded.card!.pots.groceries)!.checkedBalance).toEqual({ pence: checkedOf(short, 'groceries')!.pence, at: NINE, reason: 'spent-outside', by: 'ada', short: { pence: 1200, alreadyOut: {} } })
        expectOutside(loaded, 1200, DAY, NEXT)
      })

      it.each<[unknown]>([[null], [1200], [{ pence: 1200 }], [{ pence: -1, alreadyOut: {} }], [{ pence: 12.5, alreadyOut: {} }], [{ pence: '1200', alreadyOut: {} }], [{ pence: null, alreadyOut: {} }], [{ pence: 1200, alreadyOut: null }], [{ pence: 1200, alreadyOut: [] }], [{ pence: 1200, alreadyOut: { 'item-07:2026-12': '500' } }]])('unless what was kept can’t be a gap (%j)', kept => {
        const short = withCheck(shortOn(matchedAt8(main), 1200, NINE), check => ({ ...check, short: kept } as unknown as PotCheck))
        expect(decodeBudgetDocument(JSON.parse(JSON.stringify(short)))).not.toBeNull()
        expectOutside(short, 1200, DAY, NEXT)
      })

      it('lowered by another pot’s bill recorded later, down to £0, and put right when that bill changes', () => {
        const short = shortOn(matchedAt8(main), 1200, NINE)
        const recorded = bill({ inBalance: true })(short, TEN)
        expectOutside(recorded, 700, DAY, NEXT)
        expectOutside(bill({ inBalance: true, pence: 900 })(recorded, '2026-12-08T11:00:00.000Z'), 300, DAY, NEXT)
        expectOutside(bill({ inBalance: true, pence: 5000 })(recorded, '2026-12-08T11:00:00.000Z'), 0, DAY, NEXT)
        expectOutside(bill({ inBalance: true, source: HOLIDAYS })(recorded, '2026-12-08T11:00:00.000Z'), 1200, DAY, NEXT)
        expectOutside(bill({ inBalance: false })(recorded, '2026-12-08T11:00:00.000Z'), 1200, DAY, NEXT)
        expectOutside(removeBillPayment(recorded, 'item-07', '2026-12'), 1200, DAY, NEXT)
      })

      it('lowered or raised only by the difference on its own bill, once that bill’s day had come', () => {
        const short = shortOn(ownBill(main), 1200, '2026-12-23T09:00:00.000Z')
        const cost = (pence: number) => bill({ date: '2026-12-22', pence, inBalance: true })(short, '2026-12-23T10:00:00.000Z')
        expectOutside(short, 1200, '2026-12-23')
        expectOutside(cost(8778), 1200, '2026-12-23')
        expectOutside(cost(9278), 700, '2026-12-23')
        expectOutside(cost(8278), 1700, '2026-12-23')
        expectOutside(removeBillPayment(cost(9278), 'item-07', '2026-12'), 1200, '2026-12-23')
        // The bill's own day counts as come.
        const onTheDay = shortOn(ownBill(main), 1200, '2026-12-22T09:00:00.000Z')
        expectOutside(bill({ date: '2026-12-22', pence: 9278, inBalance: true })(onTheDay, '2026-12-22T10:00:00.000Z'), 700, '2026-12-22', '2026-12-23')
      })

      it('lowered by all of its own bill for next month, paid early', () => {
        const short = shortOn(ownBill(main), 10000, NINE)
        expectOutside(bill({ month: '2027-01', date: '2026-12-07', pence: 8778, inBalance: true })(short, TEN), 1222, DAY, NEXT)
      })

      it('counting several later bills together before stopping at £0', () => {
        const short = shortOn(ownBill(main), 1200, '2026-12-23T09:00:00.000Z')
        const over = recordBillPayment(short, { itemId: 'item-02', month: '2026-12', date: '2026-12-22', pence: 1500, source: GROCERIES, inBalance: true }, at('2026-12-23T10:00:00.000Z'))
        expectOutside(over, 0, '2026-12-23')
        // Its own bill cost £5 less than planned: £12 − £15 + £5.
        expectOutside(bill({ date: '2026-12-22', pence: 8278, inBalance: true })(over, '2026-12-23T11:00:00.000Z'), 200, '2026-12-23')
      })

      it('whatever happens to a bill recorded before the check', () => {
        const recorded = bill({ date: '2026-12-08' })(matchedAt8(main), '2026-12-08T08:30:00.000Z')
        const short = shortOn(recorded, 1200, NINE)
        expectOutside(short, 1200, DAY, NEXT)
        expectOutside(bill({ pence: 900, inBalance: true })(short, TEN), 1200, DAY, NEXT)
        expectOutside(bill({ source: HOLIDAYS, inBalance: true })(short, TEN), 1200, DAY, NEXT)
        // "No, take it off now".
        expectOutside(bill({ inBalance: false })(short, TEN), 1200, DAY, NEXT)
        expectOutside(removeBillPayment(short, 'item-07', '2026-12'), 1200, DAY, NEXT)
        // Said after the check to have come from this pot, it explains the gap.
        const elsewhere = shortOn(bill({ source: HOLIDAYS, inBalance: true })(matchedAt8(main), '2026-12-08T08:30:00.000Z'), 1200, NINE)
        expectOutside(elsewhere, 1200, DAY, NEXT)
        expectOutside(bill({ inBalance: true })(elsewhere, TEN), 700, DAY, NEXT)
      })

      it('when a bill recorded before the check is recorded again after it', () => {
        const ELEVEN = '2026-12-08T11:00:00.000Z', yes = bill({ inBalance: true })
        for (const inBalance of [false, true]) {
          const short = shortOn(bill({ inBalance })(matchedAt8(main), '2026-12-08T08:30:00.000Z'), 1200, NINE)
          expect(checkedOf(short, 'groceries')!.short!.alreadyOut).toEqual({ 'item-07:2026-12': 500 })
          expectOutside(yes(removeBillPayment(short, 'item-07', '2026-12'), TEN), 1200, DAY, NEXT)
          expectOutside(yes(bill({ inBalance: false })(short, TEN), ELEVEN), 1200, DAY, NEXT)
          expectOutside(yes(bill({ source: HOLIDAYS })(short, TEN), ELEVEN), 1200, DAY, NEXT)
        }
      })

      it('lowered by all of its own bill, said to be paid from another pot until after the check', () => {
        const elsewhere = bill({ date: '2026-12-22', pence: 8778, source: HOLIDAYS, inBalance: true })(ownBill(main), '2026-12-22T09:00:00.000Z')
        const short = shortOn(elsewhere, 8778 + 1200, '2026-12-23T09:00:00.000Z')
        expectOutside(short, 9978, '2026-12-23')
        expectOutside(bill({ date: '2026-12-22', pence: 8778, inBalance: true })(short, '2026-12-23T10:00:00.000Z'), 1200, '2026-12-23')
      })

      it('allowing for its own bill from an earlier month', () => {
        const short = shortOn(ownBill(main), 1200, NINE)
        expectOutside(bill({ month: '2026-11', date: '2026-11-22', pence: 9278, inBalance: true })(short, TEN), 700, DAY, NEXT)
      })

      it('when the plan for its own bill is edited after the bill is recorded', () => {
        const short = bill({ date: '2026-12-22', pence: 8778, inBalance: true })(shortOn(ownBill(main), 1200, '2026-12-23T09:00:00.000Z'), '2026-12-23T10:00:00.000Z')
        type Item = BudgetDocument['budget']['items'][number]
        const edits: Array<(details: Item['spans'][number]['starts']) => void> = [details => { details.bill!.day = 28 }, details => { details.destination = { kind: 'pot', potId: 'bills' } }, details => { delete details.bill }, details => { details.price = { ...details.price, entryAmountPence: 7778 } }]
        for (const edit of edits) {
          const next = structuredClone(short), span = next.budget.items.find(row => row.id === 'item-07')!.spans[0]!
          for (const details of [span.starts, ...Object.values(span.changes)]) edit(details as Item['spans'][number]['starts'])
          expectOutside(next, 1200, '2026-12-23')
        }
        const gone = structuredClone(short)
        gone.budget.items = gone.budget.items.filter(row => row.id !== 'item-07')
        expect(potLines(gone, '2026-12', '2026-12-23').find(line => line.potId === 'groceries')!.outsidePence).toBe(1200)
      })

      it('when a purchase covered another way before the check is sorted to another pot', () => {
        const covered = paid(household(main), '2026-12-02T09:00:00.000Z', { dismissedMoves: [{ id: 'd1', cardId: 'amex', transactionId: WAITING.transactionId, destination: GROCERIES, amountPence: WAITING.pence, at: '2026-12-03T09:00:00.000Z' }] })
        expectOutside(sortTo(shortOn(covered, 1200, NINE), WAITING.transactionId, HOLIDAYS, TEN), 1200, DAY, NEXT)
      })

      it('when a purchase in a closed month, or from before the plan starts, is sorted', () => {
        const closed = unsorted(withCard(matchedAt8(main), { months: { '2026-10': { closedAt: '2026-11-02T09:00:00.000Z', closedSpent: { 'pot:groceries': 41405 } } } }), '2026-10-20', 'amex:2026-10-24', '2026-11-01T09:00:00.000Z')
        const before = unsorted(matchedAt8(main), '2026-09-20', 'amex:2026-09-24', '2026-11-01T09:00:00.000Z')
        for (const document of [closed, before]) expectOutside(sortTo(shortOn(document, 1200, NINE), 'later', GROCERIES, TEN), 1200, DAY, NEXT)
      })

      it('when a move made before the check is undone', () => {
        const short = shortOn(potMove(GROCERIES, HOLIDAYS)(matchedAt8(main), '2026-12-08T08:30:00.000Z'), 1200, NINE)
        expectOutside(withCard(short, { potMoves: [] }), 1200, DAY, NEXT)
      })

      it('when Everything matches records several pots at once, some with gaps', () => {
        const document = topUp(matchedAt8(main), '2026-12-08T08:30:00.000Z')
        const rows = checks(document, DAY).accounts.filter(account => account.accountId !== 'saving').flatMap(account => account.rows)
        const north = (key: string) => rows.find(item => item.key === key)!.north!
        const typed = new Map([['groceries', north('groceries') - 1200], ['ada-spend', north('ada-spend') - 300]])
        const next = checkMatching(document, rows, typed, at(NINE), 'ada')
        expect(checkedOf(next, 'groceries')).toMatchObject({ reason: 'spent-outside', short: { pence: 1200 } })
        expect(checkedOf(next, 'ada-spend')).toMatchObject({ reason: 'spent-outside', short: { pence: 300 } })
        for (const key of ['ben-spend', 'bills', 'holidays', 'amex-pot']) expect(checkedOf(next, key), key).toEqual({ pence: north(key), at: NINE, by: 'ada' })
        expectOutside(next, 1200, DAY, NEXT)
        expect(potLines(next, '2026-12', DAY).find(line => line.potId === 'ada-spend')!.outsidePence).toBe(300)
      })
    })
  })
})
