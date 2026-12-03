import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { emptyCardTracker, setUpToDate, type CardTransaction } from './cardTracker'
import { checkRuleSorts, lastTimeSort, markWaiting, sameAsLastTime, sortTransaction } from './cardSorting'
import { cancelOut } from './cardRefunds'
import { reviewFlow, sortFlow } from './reviewFlow'
import { recordMove } from './setAside'

const pot = (potId: string) => ({ kind: 'pot' as const, potId })
const TODAY = '2026-11-29'

function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'amex-pot', name: 'Amex', accountId: 'joint' }]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    imports: [{ at: '2026-11-25T19:00:00.000Z', cardId: 'amex', fileName: 'a.xlsx', statementKey: 'amex:2026-11-24', rows: 3, added: 3, skipped: 0, sortedByRules: 1, latestDate: '2026-11-24', matchesSummary: true }],
  }
  return document
}
const tx = (id: string, date: string, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description: id.toUpperCase(), merchant: id.toUpperCase(), amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: '2026-11-25T19:00:00.000Z', ...overrides,
})
const ruleSorted = (amountPence: number) => ({ sort: { lines: [{ amountPence, destination: pot('groceries') }], by: 'rule' as const, ruleId: 'r', at: 'x' } })

describe('reviewFlow', () => {
  it('opens on Bring in until a file is brought in today or Amex is ticked up to date (B2)', () => {
    const document = household()
    expect(reviewFlow(document, TODAY)!.landing).toBe('bring-in')
    const ticked = setUpToDate(document, 'amex', new Date('2026-11-29T18:00:00'))
    expect(reviewFlow(ticked, TODAY)!.bringIn.upToDateToday).toBe(true)
    expect(reviewFlow(ticked, TODAY)!.steps[0]).toEqual({ id: 'bring-in', state: 'done' })
    // A tick or a bring-in counts for 3 days (audit 8, D8): one rule with Home's Bring in row.
    expect(reviewFlow(ticked, '2026-12-01')!.bringIn).toMatchObject({ fresh: true, upToDateToday: false })
    expect(reviewFlow(ticked, '2026-12-01')!.steps[0]!.state).toBe('done')
    expect(reviewFlow(ticked, '2026-12-02')!.landing).toBe('bring-in')
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(ticked)))).toEqual(ticked)
    expect(setUpToDate(ticked, 'amex', null).card!.upToDate).toBeUndefined()
    document.card!.imports.push({ ...document.card!.imports[0]!, at: '2026-11-29T17:41:00' })
    expect(reviewFlow(document, TODAY)!.bringIn.importedToday).toBe(true)
  })

  it('splits refunds from Sort, and never locks Set aside behind unchecked placements (C2)', () => {
    const document = setUpToDate(household(), 'amex', new Date('2026-11-29T12:00:00'))
    document.card!.transactions = [
      tx('tesco', '2026-11-27', 6717, ruleSorted(6717)),
      tx('hudson', '2026-11-28', -5625, { refundOf: { transactionId: 'buy' }, ...ruleSorted(-5625) }),
      tx('buy', '2026-11-12', 5625, { sort: { lines: [{ amountPence: 5625, destination: pot('groceries') }], by: 'person', at: 'x' } }),
      tx('theatre', '2026-11-26', 10900),
      tx('asos', '2026-11-27', -3998),
    ]
    let flow = reviewFlow(document, TODAY)!
    expect(flow.refunds.toCheck.map(row => row.id)).toEqual(['hudson'])
    expect(flow.refunds.toSort.map(row => row.id)).toEqual(['asos'])
    expect(flow.sort.toCheck.map(row => row.id)).toEqual(['tesco'])
    expect(flow.sort.toSort.map(row => row.id)).toEqual(['theatre'])
    expect(flow.landing).toBe('refunds')
    expect(flow.steps.map(step => step.state)).toEqual(['done', 'todo', 'todo', 'done', 'todo', 'todo'])
    // Placements already count, so what they put in pots is to move before anyone confirms them.
    expect(flow.setAside!.rows.map(row => row.transaction.id)).toContain('tesco')
    const checked = checkRuleSorts(document, ['tesco', 'hudson'], new Date('2026-11-29T18:00:00Z'))
    flow = reviewFlow(checked, TODAY)!
    expect(flow.steps.find(step => step.id === 'set-aside')!.state).toBe('todo')
  })

  it('skips Waiting on landing, but shows it as left once the steps before it are done', () => {
    let document = setUpToDate(household(), 'amex', new Date('2026-11-29T12:00:00'))
    document.card!.transactions = [tx('zara', '2026-11-19', 6800), tx('boots', '2026-11-20', 2345)]
    document = markWaiting(document, 'zara', { kind: 'person', personId: 'ada' }, undefined, new Date('2026-11-20T09:00:00Z'))
    let flow = reviewFlow(document, TODAY)!
    expect(flow.steps.find(step => step.id === 'waiting')!.state).toBe('todo')
    document = sortTransaction(document, 'boots', [{ amountPence: 2345, destination: pot('groceries') }], new Date('2026-11-29T12:00:00Z'))
    flow = reviewFlow(document, TODAY)!
    expect(flow.steps.find(step => step.id === 'waiting')!.state).toBe('left')
    // Sorted but not moved: Set aside is next, not Waiting.
    expect(flow.landing).toBe('set-aside')
    document = recordMove(document, 'amex', ['boots'], new Date('2026-11-29T13:00:00Z'), 'm1')
    flow = reviewFlow(document, TODAY)!
    expect(flow.landing).toBe('check-pot')
  })

  it('has four steps for a card that settles once (no set-aside pot)', () => {
    const document = household()
    delete document.card!.cards[0]!.setAside
    const flow = reviewFlow(document, TODAY)!
    expect(flow.steps.map(step => step.id)).toEqual(['bring-in', 'refunds', 'sort', 'waiting'])
    expect(flow.setAside).toBeNull()
  })

  it('rejects an up-to-date tick for an unknown card or a bad time', () => {
    const document = household()
    document.card!.upToDate = { visa: '2026-11-29T12:00:00.000Z' }
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toBeNull()
    document.card!.upToDate = { amex: 'soon' }
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toBeNull()
  })
})

describe('sortFlow (sections plan §1.3)', () => {
  const placedDocument = () => {
    const document = setUpToDate(household(), 'amex', new Date('2026-11-29T12:00:00'))
    document.card!.rules = [{ id: 'r', contains: 'TESCO', destination: pot('groceries'), createdAt: '2026-11-01T00:00:00Z' }]
    document.card!.transactions = [
      tx('tesco', '2026-11-27', 6717, ruleSorted(6717)),
      tx('buy', '2026-11-12', 5625, { sort: { lines: [{ amountPence: 5625, destination: pot('groceries') }], by: 'person', at: 'x' } }),
      tx('hudson', '2026-11-28', -5625, { refundOf: { transactionId: 'buy' }, sort: { lines: [{ amountPence: -5625, destination: pot('groceries') }], by: 'rule', at: 'x' } }),
      tx('pret', '2026-11-26', 640, { sort: lastTimeSort(pot('groceries'), 640, 'x') }),
      tx('theatre', '2026-11-26', 10900),
      tx('asos', '2026-11-27', -3998),
    ]
    return document
  }

  it('puts every automatic placement in Placed for you, with why: a rule, same as last time, an exact refund match', () => {
    const flow = sortFlow(placedDocument(), TODAY)!
    expect(flow.placed.map(row => [row.transaction.id, row.why.kind])).toEqual([['hudson', 'exact'], ['tesco', 'rule'], ['pret', 'last-time']])
    expect(flow.placed[0]!.purchase?.id).toBe('buy')
    expect(flow.placed[1]!.why).toEqual({ kind: 'rule', contains: 'TESCO' })
    // Unmatched refunds sit in To sort with the purchases.
    expect(flow.toSort.map(row => row.id)).toEqual(['asos', 'theatre'])
    expect(flow.opens).toBe('placed')
    expect(flow.allSorted).toBe(false)
  })

  it('opens on To sort once Looks right confirms Placed for you, and Questions and To move never block', () => {
    let document = checkRuleSorts(placedDocument(), ['tesco', 'hudson', 'pret'], new Date('2026-11-29T18:00:00Z'))
    document = markWaiting(document, 'theatre', { kind: 'person', personId: 'ada' }, undefined, new Date('2026-11-29T18:00:00Z'))
    let flow = sortFlow(document, TODAY)!
    expect(flow.placed).toEqual([])
    expect(flow.opens).toBe('to-sort')
    expect(flow.questions.map(group => group.rows.map(row => row.id))).toEqual([['theatre']])
    expect(flow.toMovePence).toBeGreaterThan(0)
    document = sortTransaction(document, 'asos', [{ amountPence: -3998, destination: pot('groceries') }], new Date('2026-11-29T18:00:00Z'))
    flow = sortFlow(document, TODAY)!
    // A question and money to move are left, and it's still all sorted.
    expect(flow.allSorted).toBe(true)
    expect(flow.questions).toHaveLength(1)
  })

  it('lists a refund that cancels its purchase out in Placed for you until it is confirmed', () => {
    const document = setUpToDate(household(), 'amex', new Date('2026-11-29T12:00:00'))
    document.card!.transactions = [tx('coat', '2026-11-26', 4000), tx('coatback', '2026-11-27', -4000, { merchant: 'COAT', refundOf: { transactionId: 'coat' } })]
    document.card!.transactions[0]!.merchant = 'COAT'
    let flow = sortFlow(document, TODAY)!
    expect(flow.placed.map(row => [row.transaction.id, row.why.kind, row.purchase?.id])).toEqual([['coatback', 'cancels', 'coat']])
    flow = sortFlow(cancelOut(document, 'coatback', 'coat', new Date('2026-11-29T18:00:00Z')), TODAY)!
    expect(flow.placed).toEqual([])
  })
})

describe('sameAsLastTime (C6)', () => {
  it('places a purchase where the merchant last went, never in the Amex pot or a pot that has gone', () => {
    const document = household()
    document.budget.pots.push({ id: 'treats', name: 'Treats', accountId: 'joint' })
    document.card!.transactions = [
      tx('pret-1', '2026-11-01', 500, { merchant: 'PRET', sort: { lines: [{ amountPence: 500, destination: pot('groceries') }], by: 'person', at: 'x' } }),
      tx('pret-2', '2026-11-10', 450, { merchant: 'PRET', sort: { lines: [{ amountPence: 450, destination: pot('treats') }], by: 'person', at: 'x' } }),
    ]
    const next = tx('pret-3', '2026-11-20', 600, { merchant: 'PRET' })
    expect(sameAsLastTime(document, next)).toEqual(pot('treats'))
    expect(sameAsLastTime(document, { ...next, kind: 'refund' })).toBeUndefined()
    // Only the same cardholder's last purchase counts.
    expect(sameAsLastTime(document, { ...next, personId: 'ben' })).toBeUndefined()
    document.budget.pots = document.budget.pots.filter(row => row.id !== 'treats')
    expect(sameAsLastTime(document, next)).toBeUndefined()
    document.card!.transactions[1]!.sort!.lines[0]!.destination = pot('amex-pot')
    expect(sameAsLastTime(document, next)).toBeUndefined()
  })
})
