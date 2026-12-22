import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { emptyCardTracker, type CardTransaction, type SplitLine } from './cardTracker'
import { cancelOut, cancelsOut, findRefundMatch, pickRefundPurchase, refundChoices, matchRefundOnImport, refundCandidates, refundPurchase, payments, refundPlan, refundsOf, returnedInFull, sortRefund, spreadLines } from './cardRefunds'
import { cardTracker, merchantOf } from './cardTracker'
import { markWaiting } from './cardSorting'
import { hiddenIds, maskDocument } from './surprises'
import { countedTotals, heldOut, ordersWithReturns } from './expectingBack'
import { recordMove, toMove } from './setAside'
import { checkPotBalance, potBalance } from './potBalances'
import { monthSpending } from './cardSpending'

const pot = (potId: string) => ({ kind: 'pot' as const, potId })
const now = new Date('2026-11-10T09:00:00Z')
const tx = (id: string, date: string, merchant: string, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description: merchant, merchant, amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41009', statementKey: 'amex:2026-11-24', personId: 'ben', importedAt: 'x', ...overrides,
})
const sorted = (lines: SplitLine[]) => ({ lines, by: 'person' as const, at: 'x' })
const costco = tx('costco', '2026-10-24', 'COSTCO', 18640, { sort: sorted([
  { amountPence: 12179, destination: pot('groceries') }, { amountPence: 3250, destination: pot('treats-ben'), item: 'Skincare' },
  { amountPence: 1712, destination: pot('car'), item: 'Screenwash' }, { amountPence: 1499, destination: pot('treats-ada'), item: 'Running socks' },
]) })

function household(transactions: CardTransaction[]): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = ['groceries', 'treats-ben', 'treats-ada', 'car'].map(id => ({ id, name: id, accountId: 'joint' }))
  document.card = { ...emptyCardTracker(), cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41009', personId: 'ben' }] }], transactions }
  return document
}

describe('finding the purchase', () => {
  it('prefers an exact amount, then the most recent, on the same card and merchant within 180 days', () => {
    const refund = tx('r', '2026-11-06', 'SHOP', -1499)
    const rows = [
      tx('bigger-recent', '2026-11-01', 'SHOP', 5000), tx('exact-old', '2026-09-01', 'SHOP', 1499), tx('exact-older', '2026-08-01', 'SHOP', 1499),
      tx('other-card', '2026-11-05', 'SHOP', 1499, { cardSuffix: '41001' }), tx('other-shop', '2026-11-05', 'CAFE', 1499), tx('too-small', '2026-11-05', 'SHOP', 1000),
      tx('later', '2026-11-07', 'SHOP', 1499), tx('too-old', '2026-05-01', 'SHOP', 1499), refund,
    ]
    expect(findRefundMatch({ transactions: rows }, refund)?.id).toBe('exact-old')
    expect(findRefundMatch({ transactions: rows.filter(row => !row.id.startsWith('exact')) }, refund)?.id).toBe('bigger-recent')
    expect(findRefundMatch({ transactions: [tx('edge', '2026-05-10', 'SHOP', 1499), refund] }, refund)?.id).toBe('edge')
    expect(findRefundMatch({ transactions: [tx('past-edge', '2026-05-09', 'SHOP', 1499), refund] }, refund)).toBeUndefined()
    expect(findRefundMatch({ transactions: rows }, tx('p', '2026-11-06', 'SHOP', 1499))).toBeUndefined()
  })
})

it('refundChoices offers at most three same-shop purchases, closest amount first', () => {
  const refund = tx('r', '2026-11-06', 'SHOP', -2000)
  const rows = [
    tx('far', '2026-11-01', 'SHOP', 9000), tx('near', '2026-10-01', 'SHOP', 2100), tx('exact', '2026-09-01', 'SHOP', 2000),
    tx('mid', '2026-11-02', 'SHOP', 4000), tx('cafe', '2026-11-03', 'CAFE', 2000), tx('small', '2026-11-04', 'SHOP', 1000), refund,
  ]
  const { closest, rest } = refundChoices({ transactions: rows }, refund)
  expect(closest.map(row => row.id)).toEqual(['exact', 'near', 'mid'])
  // Everything else it could be, any shop on the card, sits behind See everything.
  expect(rest.map(row => row.id).sort()).toEqual(['cafe', 'far'])
})

describe('where it goes back', () => {
  it('goes to a plain purchase’s pot, to the exactly matching line of a split, or asks', () => {
    expect(refundPlan(tx('a', '2026-11-01', 'SHOP', 5000, { sort: sorted([{ amountPence: 5000, destination: pot('car') }]) }), { amountPence: -1000 })).toMatchObject({ kind: 'single', destination: pot('car') })
    expect(refundPlan(costco, { amountPence: -1499 })).toMatchObject({ kind: 'single', destination: pot('treats-ada'), lineIndex: 3 })
    expect(refundPlan(costco, { amountPence: -1000 })).toMatchObject({ kind: 'split' })
    expect(refundPlan(tx('u', '2026-11-01', 'SHOP', 5000), { amountPence: -1000 })).toMatchObject({ kind: 'unsorted' })
  })

  it('spreads a refund across a split in proportion, in pennies that add up', () => {
    const lines = spreadLines(-1000, costco.sort!.lines)
    expect(lines.map(line => line.amountPence)).toEqual([-653, -174, -92, -81])
    expect(lines.reduce((sum, line) => sum + line.amountPence, 0)).toBe(-1000)
    expect(lines[1]).toMatchObject({ destination: pot('treats-ben'), item: 'Skincare' })
  })

  it('sorts a refund by line, spread or a chosen pot, and links the two', () => {
    const document = household([costco, tx('r', '2026-11-06', 'COSTCO', -1499)])
    const byLine = sortRefund(document, 'r', 'costco', { lineIndex: 3 }, now)
    expect(byLine.card!.transactions[1]).toMatchObject({ refundOf: { transactionId: 'costco', lineIndex: 3 }, sort: { lines: [{ amountPence: -1499, destination: pot('treats-ada'), item: 'Running socks' }], by: 'person' } })
    expect(refundsOf(byLine.card!, 'costco').map(row => row.id)).toEqual(['r'])
    const spread = sortRefund(document, 'r', 'costco', { spread: true }, now)
    expect(spread.card!.transactions[1]!.sort!.lines).toHaveLength(4)
    expect(spread.card!.transactions[1]!.refundOf).toEqual({ transactionId: 'costco' })
    const chosen = sortRefund(document, 'r', 'costco', { destination: pot('car') }, now)
    expect(chosen.card!.transactions[1]!.sort!.lines).toEqual([{ amountPence: -1499, destination: pot('car') }])
    for (const next of [byLine, spread, chosen]) expect(decodeBudgetDocument(JSON.parse(JSON.stringify(next)))).toEqual(next)
  })
})

describe('on import', () => {
  it('sends a refund straight back when the purchase’s place is clear, and links it either way', () => {
    const plain = tx('p', '2026-10-01', 'SHOP', 5000, { sort: sorted([{ amountPence: 5000, destination: pot('car') }]) })
    expect(matchRefundOnImport({ transactions: [plain] }, tx('r', '2026-11-06', 'SHOP', -1000), 'now')).toMatchObject({ refundOf: { transactionId: 'p' }, sort: { lines: [{ amountPence: -1000, destination: pot('car') }], by: 'rule', at: 'now' } })
    const unsorted = matchRefundOnImport({ transactions: [costco] }, tx('r', '2026-11-06', 'COSTCO', -1000), 'now')
    expect(unsorted.refundOf).toEqual({ transactionId: 'costco' })
    expect(unsorted.sort).toBeUndefined()
    expect(matchRefundOnImport({ transactions: [] }, tx('r', '2026-11-06', 'SHOP', -1000), 'now').refundOf).toBeUndefined()
  })
})

it('lists payments apart, newest first', () => {
  const rows = [tx('a', '2026-10-08', 'PAYMENT RECEIVED', -100, { kind: 'payment' }), costco, tx('b', '2026-11-08', 'PAYMENT RECEIVED', -200, { kind: 'payment' })]
  expect(payments({ transactions: rows }).map(row => row.id)).toEqual(['b', 'a'])
})

describe('returned in full', () => {
  // Brought in before the B-3 fix: the purchase's stored merchant kept the order reference's letters.
  const amazon = (id: string, date: string, pence: number, extra: Partial<CardTransaction> = {}) => tx(id, date, 'AMZNMKTPLACECLDBX', pence, { description: 'AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK', ...extra })
  const back = (id: string, date: string, pence: number) => tx(id, date, 'AMZNMKTPLACE', pence, { description: 'AMZNMKTPLACE AMAZON.CO.UK' })
  const TODAY = '2026-11-29'

  it('matches on the merchant worked out again, so old Amazon rows find their refund', () => {
    expect(merchantOf(amazon('p', '2026-11-20', 2549))).toBe('AMZNMKTPLACE')
    expect(findRefundMatch({ transactions: [amazon('p', '2026-11-20', 2549)] }, back('r', '2026-11-24', -2549))?.id).toBe('p')
  })
  it('works the merchant out from the description as it is stored, with its padding collapsed', () => {
    // Brought in after the B-3 fix: the stored merchant is right, and the stored description must agree with it.
    const fresh = tx('p', '2026-11-19', 'AMZNMKTPLACE', 4200, { description: 'AMZNMKTPLACE*K7TR2M4Q1 AMAZON.CO.UK' })
    expect(merchantOf(fresh)).toBe('AMZNMKTPLACE')
    expect(merchantOf(tx('prime', '2026-11-02', 'AMAZON PRIME', 799, { description: 'AMAZON PRIME*X1Y2Z3W45 AMZN.CO.UK/PM' }))).toBe('AMAZON PRIME')
    expect(merchantOf(tx('sq', '2026-11-02', 'SQ CORNER CAFE', 450, { description: 'SQ *CORNER CAFE 0042 BRISTOL' }))).toBe('SQ CORNER CAFE')
    const rows = [fresh, amazon('q', '2026-11-20', 2549), back('r1', '2026-11-23', -4200), back('r2', '2026-11-24', -2549)]
    expect(findRefundMatch({ transactions: rows }, rows[2]!)?.id).toBe('p')
    expect(findRefundMatch({ transactions: rows }, rows[3]!)?.id).toBe('q')
  })
  it('doesn’t guess between several bigger orders, and lists them to pick from', () => {
    const rows = [amazon('big', '2026-11-10', 16000), amazon('bigger', '2026-11-12', 21000), amazon('small', '2026-11-04', 1500), back('r', '2026-11-19', -8000)]
    expect(findRefundMatch({ transactions: rows }, rows[3]!)).toBeUndefined()
    expect(refundCandidates({ transactions: rows }, rows[3]!).map(row => row.id)).toEqual(['bigger', 'big'])
    // A bigger order another refund cancels exactly is that refund's, so it isn't offered.
    const answeredRows = [...rows, amazon('pair', '2026-11-19', 13000), back('pair-back', '2026-11-23', -13000)]
    expect(refundCandidates({ transactions: answeredRows }, rows[3]!).map(row => row.id)).toEqual(['bigger', 'big'])
    expect(findRefundMatch({ transactions: answeredRows }, answeredRows[5]!)?.id).toBe('pair')
    // Show all purchases: any merchant on the card, still big enough.
    const all = [...rows, tx('shop', '2026-11-15', 'SHOP', 12000)]
    expect(refundCandidates({ transactions: all }, rows[3]!, true).map(row => row.id)).toEqual(['shop', 'bigger', 'big'])
    // One bigger order is still matched, as before.
    expect(findRefundMatch({ transactions: [rows[0]!, rows[3]!] }, rows[3]!)?.id).toBe('big')
  })
  it('won’t match a purchase that’s already refunded in full', () => {
    const rows = [amazon('p', '2026-11-20', 2549), back('r1', '2026-11-22', -2549), back('r2', '2026-11-24', -2549)]
    rows[1] = { ...rows[1]!, refundOf: { transactionId: 'p' } }
    expect(findRefundMatch({ transactions: rows }, rows[2]!)).toBeUndefined()
  })
  it('a sorted refund with no link shows no purchase', () => {
    const rows = [amazon('p', '2026-11-20', 2549), back('r', '2026-11-24', -2549)]
    rows[1] = { ...rows[1]!, sort: sorted([{ amountPence: -2549, destination: pot('car') }]) }
    expect(refundPurchase({ transactions: rows }, rows[1]!)).toBeUndefined()
  })
  it('picking the purchase by hand: an exact one cancels out, one pot sorts back, a split is linked to finish', () => {
    const at = new Date('2026-11-29T20:00:00Z')
    let document = household([amazon('p', '2026-11-20', 2549), back('r', '2026-11-24', -2549)])
    document = markWaiting(document, 'p', { kind: 'person', personId: 'ben' }, 'Amazon lookup', now)
    // Sorted to the wrong pot before: picking the purchase replaces that.
    document.card!.transactions[1] = { ...document.card!.transactions[1]!, sort: sorted([{ amountPence: -2549, destination: pot('treats-ada') }]) }
    const cancelled = pickRefundPurchase(document, 'r', 'p', at)!
    expect(cancelled.result).toBe('cancelled')
    expect(returnedInFull(cardTracker(cancelled.document), cardTracker(cancelled.document).transactions[1]!)).toBe(true)
    expect(cardTracker(cancelled.document).transactions[0]!.waiting).toBeUndefined()
    // Already cancelled out: left alone.
    expect(pickRefundPurchase(cancelled.document, 'r', 'p', at)).toBeUndefined()

    const plain = household([tx('order', '2026-11-10', 'SHOP', 5000, { sort: sorted([{ amountPence: 5000, destination: pot('car') }]) }), tx('r', '2026-11-19', 'SHOP', -1200)])
    const back1 = pickRefundPurchase(plain, 'r', 'order', at)!
    expect(back1.result).toBe('sorted')
    expect(cardTracker(back1.document).transactions[1]).toMatchObject({ refundOf: { transactionId: 'order' }, sort: { lines: [{ amountPence: -1200, destination: pot('car') }], by: 'person' } })

    const split = pickRefundPurchase(household([costco, tx('r', '2026-11-06', 'COSTCO', -1000)]), 'r', 'costco', at)!
    expect(split.result).toBe('linked')
    expect(cardTracker(split.document).transactions[1]).toMatchObject({ refundOf: { transactionId: 'costco' } })
    expect(cardTracker(split.document).transactions[1]!.sort).toBeUndefined()
  })

  it('cancels a Waiting purchase out: no pot, neither counts or moves, and it leaves Waiting', () => {
    let document = household([amazon('p', '2026-11-20', 2549), back('r', '2026-11-24', -2549)])
    document.card!.cards[0]!.setAside = { potId: 'groceries', fromCloseDate: '2026-11-24' }
    document = markWaiting(document, 'p', { kind: 'person', personId: 'ben' }, 'Amazon lookup', new Date('2026-11-21T09:00:00Z'))
    const tracker = cardTracker(document)
    expect(cancelsOut(tracker, tracker.transactions[0]!, tracker.transactions[1]!)).toBe(true)
    const done = cancelOut(document, 'r', 'p', new Date('2026-11-29T18:00:00Z'))
    const after = cardTracker(done)
    const [purchase, refund] = after.transactions
    expect(purchase!.waiting).toBeUndefined()
    expect(refund!.refundOf?.transactionId).toBe('p')
    expect(returnedInFull(after, purchase!)).toBe(true)
    expect(returnedInFull(after, refund!)).toBe(true)
    // The bill has closed (24 Nov): what cancelled still never counts or moves.
    const held = heldOut(after, TODAY)
    expect(countedTotals(purchase!, held).size).toBe(0)
    expect(countedTotals(refund!, held).size).toBe(0)
    expect(toMove(done, 'amex', undefined, TODAY)).toEqual([])
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(done)))).toEqual(done)
  })

  it('moves what was already set aside for the purchase back out of the pot', () => {
    let document = household([tx('p', '2026-11-12', 'HUDSON', 5625, { sort: sorted([{ amountPence: 5625, destination: pot('car') }]) }), tx('r', '2026-11-20', 'HUDSON', -5625)])
    document.card!.cards[0]!.setAside = { potId: 'groceries', fromCloseDate: '2026-11-24' }
    document = recordMove(document, 'amex', ['p'], new Date('2026-11-13T09:00:00Z'), 'm1')
    const done = cancelOut(document, 'r', 'p', new Date('2026-11-29T18:00:00Z'))
    expect(toMove(done, 'amex', undefined, TODAY).map(row => [row.transaction.id, row.pence])).toEqual([['p', -5625]])
  })

  it('only cancels exact, same-bill, same-month pairs on an unpaid bill', () => {
    const purchase = amazon('p', '2026-11-20', 2549)
    const tracker = { transactions: [purchase] }
    expect(cancelsOut(tracker, purchase, back('r', '2026-11-24', -2500))).toBe(false)
    expect(cancelsOut(tracker, purchase, { ...back('r', '2026-11-24', -2549), statementKey: 'amex:2026-12-24' })).toBe(false)
    expect(cancelsOut(tracker, { ...purchase, date: '2026-10-30' }, back('r', '2026-11-02', -2549))).toBe(false)
    expect(cancelsOut({ ...tracker, statements: { 'amex:2026-11-24': { cardId: 'amex', closeDate: '2026-11-24', ticks: { 'settle:pay': { amountPence: 1, at: 'x' } } } } }, purchase, back('r', '2026-11-24', -2549))).toBe(false)
  })

  it('links an exact match on import and leaves it to confirm, instead of sorting it to a pot', () => {
    const purchase = tx('p', '2026-11-12', 'HUDSON', 5625, { sort: sorted([{ amountPence: 5625, destination: pot('car') }]) })
    const matched = matchRefundOnImport({ transactions: [purchase] }, tx('r', '2026-11-20', 'HUDSON', -5625), 'now')
    expect(matched.refundOf).toEqual({ transactionId: 'p' })
    expect(matched.sort).toBeUndefined()
  })
})

describe('a late refund', () => {
  it('a late refund for a purchase on a paid bill restores its pot without restating that month’s spending', () => {
    const purchase = tx('shop', '2026-10-10', 'SHOP', 5000, { statementKey: 'amex:2026-10-24', sort: sorted([{ amountPence: 5000, destination: pot('groceries') }]) })
    const refund = tx('shop-back', '2026-11-05', 'SHOP', -2000)
    const paid = (document: BudgetDocument): BudgetDocument => ({ ...document, card: { ...cardTracker(document), statements: { 'amex:2026-10-24': { cardId: 'amex', closeDate: '2026-10-24', ticks: { 'settle:pay': { amountPence: 5000, at: '2026-11-02T09:00:00Z' }, 'settle:out:groceries': { amountPence: 5000, at: '2026-11-02T09:00:00Z' } } } } } })
    const before = checkPotBalance(paid(household([purchase])), 'groceries', 20000, new Date('2026-11-03T09:00:00Z'))
    const after = pickRefundPurchase(paid(household([purchase, { ...refund, statementKey: 'amex:2026-11-24' }])), 'shop-back', 'shop', new Date('2026-11-06T09:00:00Z'))!.document
    const checked = checkPotBalance(after, 'groceries', 20000, new Date('2026-11-03T09:00:00Z'))
    expect(potBalance(checked, 'groceries', '2026-11-10').waitingPence).toBe(-2000)
    expect(potBalance(checked, 'groceries', '2026-11-10').freePence).toBe(potBalance(before, 'groceries', '2026-11-10').freePence! + 2000)
    // The refund lands in the month it arrived, not the purchase's: November carries the -£20, and it stays on November's bill.
    expect(after.card!.transactions.find(row => row.id === 'shop-back')!.statementKey).toBe('amex:2026-11-24')
    expect(monthSpending(after, '2026-11', '2026-11-10').spentPence).toBe(monthSpending(before, '2026-11', '2026-11-10').spentPence - 2000)
    const october = (document: BudgetDocument) => ({ ...monthSpending(document, '2026-10', '2026-11-10'), sortedTo: undefined })
    expect(october(after)).toEqual(october(before))
  })
})

describe('a purchase kept as a surprise', () => {
  /** Ada's view: Ben is keeping his jeweller's purchase a surprise, and its returns are still out. Two refunds of Ben's aren't hidden. */
  const kept = () => {
    const real = household([
      tx('gift', '2026-11-01', 'JEWEL BOX', 12000, { sort: sorted([{ amountPence: 9000, destination: pot('treats-ben') }, { amountPence: 3000, destination: pot('treats-ben'), item: 'Gift box', expectingBack: true }]) }),
      tx('shoes', '2026-11-02', 'SHOE SHOP', 6000, { sort: sorted([{ amountPence: 6000, destination: pot('treats-ben') }]) }),
      tx('jewel-refund', '2026-11-05', 'JEWEL BOX', -3000),
      tx('other-refund', '2026-11-06', 'SHOE SHOP', -3000),
    ])
    const hidden = hiddenIds(real, { marks: [{ transactionId: 'gift', purchaserId: 'ben' }], seenIds: new Set(real.card!.transactions.map(row => row.id)) }, 'ada', now)
    const tracker = cardTracker(maskDocument(real, hidden))
    return { hidden, tracker, refund: (id: string) => tracker.transactions.find(row => row.id === id)! }
  }

  it('hides the purchase and neither refund', () => {
    expect([...kept().hidden]).toEqual(['gift'])
  })

  it('is never the automatic match, even for a refund from its own shop', () => {
    const { tracker, refund } = kept()
    expect(findRefundMatch(tracker, refund('jewel-refund'))).toBeUndefined()
    expect(refundPurchase(tracker, refund('jewel-refund'))).toBeUndefined()
    expect(matchRefundOnImport(tracker, refund('jewel-refund'), 'x')).toBe(refund('jewel-refund'))
  })

  it('isn’t offered as the purchase a refund is from', () => {
    const { tracker, refund, hidden } = kept()
    // Without being told what's hidden, See everything lists it.
    expect(refundChoices(tracker, refund('other-refund')).rest.map(row => row.id)).toEqual(['gift'])
    expect(refundChoices(tracker, refund('other-refund'), hidden)).toEqual({ closest: [tracker.transactions.find(row => row.id === 'shoes')], rest: [] })
    expect(refundCandidates(tracker, refund('other-refund'), true, hidden).map(row => row.id)).toEqual(['shoes'])
  })

  it('isn’t offered as the order a return is for', () => {
    const { tracker, refund, hidden } = kept()
    expect(ordersWithReturns(tracker, refund('other-refund'), '2026-11-10').map(row => row.purchase.id)).toEqual(['gift'])
    expect(ordersWithReturns(tracker, refund('other-refund'), '2026-11-10', hidden)).toEqual([])
  })
})
