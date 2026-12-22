import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { addRule, sortTransaction, transactionsToSort, waitingRows } from './cardSorting'
import { statementShares } from './cardStatements'
import type { CardTransaction } from './cardTracker'
import { potBalance } from './potBalances'
import { hiddenIds, isRevealed, maskDocument, myMark, nextReveal, restoreDocument, SURPRISE_LABEL, type SurpriseMark, type SurpriseMarks } from './surprises'

const NOW = new Date('2026-11-10T12:00:00.000Z')
const TODAY = '2026-11-10'
const IMPORTED = '2026-11-09T19:30:00.000Z'

const GIFT = 'AT268000000000000000101'
const GIFT_REFUND = 'AT268000000000000000102'
const HELD_GIFT = 'AT268000000000000000103'
const UNSORTED_GIFT = 'AT268000000000000000104'
/** Rows already in the fixture. */
const ADA_UNSORTED = 'AT268000000000000000027'
const BEN_UNSORTED = 'AT268000000000000000024'
const PAYMENT = 'AT268000000000000000025'

const adaRow = (row: Pick<CardTransaction, 'id' | 'date' | 'description' | 'merchant' | 'amountPence' | 'amexCategory'> & Partial<CardTransaction>): CardTransaction => ({
  cardId: 'amex', kind: 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: IMPORTED, ...row,
})

/** The baseline household with four of Ada's rows added: a split gift, its refund, a gift she is holding and one she hasn't sorted. */
function fixture(): BudgetDocument {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(new URL('../../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8')))!
  const card = document.card!
  return {
    ...document,
    card: {
      ...card,
      transactions: [
        ...card.transactions.slice(0, 20),
        adaRow({
          id: GIFT, date: '2026-11-04', description: 'JEWEL BOX HARROGATE', merchant: 'JEWEL BOX', amountPence: 12000, amexCategory: 'Jewellery',
          sort: {
            lines: [
              { amountPence: 9500, destination: { kind: 'pot', potId: 'ada-spend' }, item: 'Silver bracelet', note: 'Engraved for the anniversary' },
              { amountPence: 2500, destination: { kind: 'pot', potId: 'holidays' }, item: 'Velvet gift box' },
            ],
            by: 'rule', ruleId: 'rule-jeweller', at: IMPORTED,
          },
        }),
        ...card.transactions.slice(20),
        adaRow({
          id: GIFT_REFUND, date: '2026-11-07', description: 'JB RETURNS DESK LEEDS', merchant: 'JB RETURNS DESK', amountPence: -2500, amexCategory: 'Jewellery', kind: 'refund',
          refundOf: { transactionId: GIFT, lineIndex: 1 },
          sort: { lines: [{ amountPence: -2500, destination: { kind: 'pot', potId: 'holidays' } }], by: 'person', at: IMPORTED },
        }),
        adaRow({
          id: HELD_GIFT, date: '2026-11-08', description: 'TOY EMPORIUM YORK', merchant: 'TOY EMPORIUM', amountPence: 4599, amexCategory: 'Toys and Games',
          waiting: { on: { kind: 'discuss' }, note: 'Check the size first', at: '2026-11-09T20:00:00.000Z' },
        }),
        adaRow({ id: UNSORTED_GIFT, date: '2026-11-08', description: 'CHOCOLATIER BATH', merchant: 'CHOCOLATIER', amountPence: 1850, amexCategory: 'Confectionery' }),
      ],
    },
  }
}

const SECRETS = ['JEWEL BOX', 'Jewellery', 'Silver bracelet', 'Engraved for the anniversary', 'Velvet gift box', 'rule-jeweller', 'JB RETURNS DESK', 'TOY EMPORIUM', 'Toys and Games', 'Check the size first', 'CHOCOLATIER', 'Confectionery']

const mark = (transactionId: string, more: Partial<SurpriseMark> = {}): SurpriseMark => ({ transactionId, purchaserId: 'ada', ...more })
const allIds = (document: BudgetDocument) => new Set(document.card!.transactions.map(row => row.id))
const marksFor = (document: BudgetDocument, marks: SurpriseMark[] = [mark(GIFT), mark(HELD_GIFT), mark(UNSORTED_GIFT)]): SurpriseMarks => ({ marks, seenIds: allIds(document) })
const row = (document: BudgetDocument, id: string) => document.card!.transactions.find(transaction => transaction.id === id)
const ids = (document: BudgetDocument) => document.card!.transactions.map(transaction => transaction.id)

function forBen() {
  const real = fixture()
  const hidden = hiddenIds(real, marksFor(real), 'ben', NOW)
  return { real, hidden, masked: maskDocument(real, hidden) }
}

describe('hiddenIds', () => {
  it('hides the purchaser\'s marked purchases, and a refund linked to one, from the other adult', () => {
    const { hidden } = forBen()
    expect([...hidden].sort()).toEqual([GIFT, GIFT_REFUND, HELD_GIFT, UNSORTED_GIFT])
  })

  it('hides nothing from the purchaser', () => {
    const real = fixture()
    const hidden = hiddenIds(real, marksFor(real), 'ada', NOW)
    expect(hidden.size).toBe(0)
    expect(maskDocument(real, hidden)).toBe(real)
  })

  it('ignores a mark whose purchaser isn\'t the purchase\'s own person', () => {
    const real = fixture()
    expect(hiddenIds(real, marksFor(real, [mark(GIFT, { purchaserId: 'ben' }), mark(BEN_UNSORTED)]), 'ben', NOW).size).toBe(0)
    expect(hiddenIds(real, marksFor(real, [mark(BEN_UNSORTED)]), 'ada', NOW).size).toBe(0)
  })

  it('shows a revealed purchase and its refund', () => {
    const real = fixture()
    expect(hiddenIds(real, marksFor(real, [mark(GIFT, { revealedAt: '2026-11-10T09:00:00.000Z' })]), 'ben', NOW).size).toBe(0)
    expect(hiddenIds(real, marksFor(real, [mark(GIFT, { revealAt: NOW.toISOString() })]), 'ben', NOW).size).toBe(0)
    expect(hiddenIds(real, marksFor(real, [mark(GIFT, { revealAt: '2026-11-11T00:00:00.000Z' })]), 'ben', NOW)).toEqual(new Set([GIFT, GIFT_REFUND]))
  })

  it('hides every purchase and refund that isn\'t mine when marks couldn\'t be loaded', () => {
    const real = fixture()
    const hidden = hiddenIds(real, null, 'ben', NOW)
    const rows = real.card!.transactions
    expect(rows.filter(transaction => transaction.personId === 'ben').some(transaction => hidden.has(transaction.id))).toBe(false)
    expect(rows.filter(transaction => transaction.personId !== 'ben' && transaction.kind !== 'payment').every(transaction => hidden.has(transaction.id))).toBe(true)
    expect(hidden.has(PAYMENT)).toBe(false)
    expect(hidden.size).toBeGreaterThan(4)
  })

  it('hides a purchase that arrived after the marks were fetched, until they are fetched again', () => {
    const real = fixture()
    const seenIds = allIds(real)
    seenIds.delete(ADA_UNSORTED)
    seenIds.delete(BEN_UNSORTED)
    seenIds.delete(PAYMENT)
    expect(hiddenIds(real, { marks: [], seenIds }, 'ben', NOW)).toEqual(new Set([ADA_UNSORTED]))
    expect(hiddenIds(real, { marks: [], seenIds: allIds(real) }, 'ben', NOW).size).toBe(0)
  })

  it('has nothing to hide in a budget with no card', () => {
    const withoutCard = fixture()
    delete withoutCard.card
    expect(hiddenIds(withoutCard, null, 'ben', NOW).size).toBe(0)
  })
})

describe('maskDocument', () => {
  it('leaves none of a surprise\'s details in the budget', () => {
    const { masked } = forBen()
    const text = JSON.stringify(masked)
    for (const secret of SECRETS) expect(text).not.toContain(secret)
  })

  it('relabels a hidden row and keeps its amounts, dates, person and pots', () => {
    const { real, masked } = forBen()
    const gift = row(real, GIFT)!
    expect(row(masked, GIFT)).toEqual({
      id: GIFT, cardId: 'amex', date: gift.date, description: SURPRISE_LABEL, merchant: SURPRISE_LABEL, amountPence: 12000, kind: 'purchase', cardSuffix: '41001',
      statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: IMPORTED,
      sort: { lines: [{ amountPence: 9500, destination: { kind: 'pot', potId: 'ada-spend' } }, { amountPence: 2500, destination: { kind: 'pot', potId: 'holidays' } }], by: 'rule', at: IMPORTED },
    })
    expect(row(masked, GIFT_REFUND)).toMatchObject({ description: SURPRISE_LABEL, merchant: SURPRISE_LABEL, amountPence: -2500, refundOf: { transactionId: GIFT, lineIndex: 1 } })
    expect(row(masked, HELD_GIFT)!.waiting).toEqual({ on: { kind: 'discuss' }, at: '2026-11-09T20:00:00.000Z' })
  })

  it('changes nothing that isn\'t hidden, and not the real budget', () => {
    const { real, hidden, masked } = forBen()
    expect(real).toEqual(fixture())
    expect(ids(masked)).toEqual(ids(real))
    for (const transaction of real.card!.transactions) if (!hidden.has(transaction.id)) expect(row(masked, transaction.id)).toBe(transaction)
    expect({ ...masked, card: { ...masked.card, transactions: [] } }).toEqual({ ...real, card: { ...real.card, transactions: [] } })
  })

  it('is still a budget that decodes', () => {
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(fixture())))).not.toBeNull()
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(forBen().masked)))).not.toBeNull()
  })

  it('gives both adults the same pot balances and statement shares', () => {
    const { real, masked } = forBen()
    expect(real.budget.pots.length).toBeGreaterThan(0)
    for (const pot of real.budget.pots) expect(potBalance(masked, pot.id, TODAY)).toEqual(potBalance(real, pot.id, TODAY))
    const keys = Object.keys(real.card!.statements)
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) expect(statementShares(masked.card!, key)).toEqual(statementShares(real.card!, key))
  })

  it('puts an unsorted hidden purchase under Waiting for its purchaser, not in To sort', () => {
    const { real, masked } = forBen()
    expect(transactionsToSort(real.card!).map(transaction => transaction.id)).toContain(UNSORTED_GIFT)
    expect(transactionsToSort(masked.card!).map(transaction => transaction.id)).not.toContain(UNSORTED_GIFT)
    const waiting = waitingRows(masked).find(transaction => transaction.id === UNSORTED_GIFT)
    expect(waiting?.waiting).toEqual({ on: { kind: 'person', personId: 'ada' }, at: IMPORTED })
    expect(waiting?.description).toBe(SURPRISE_LABEL)
  })

  it('never shows a hidden row as waiting on anyone but its purchaser', () => {
    const base = fixture()
    const asking = (on: NonNullable<CardTransaction['waiting']>['on']): BudgetDocument => ({ ...base, card: { ...base.card!, transactions: base.card!.transactions.map(transaction => transaction.id === UNSORTED_GIFT ? { ...transaction, waiting: { on, note: 'Is the size right?', at: '2026-11-09T20:00:00.000Z' } } : transaction) } })
    const shown = (real: BudgetDocument) => row(maskDocument(real, hiddenIds(real, { marks: [{ transactionId: UNSORTED_GIFT, purchaserId: 'ada' }], seenIds: new Set(ids(real)) }, 'ben', NOW)), UNSORTED_GIFT)!.waiting
    // Ada asked Ben about her own gift: Ben can't answer a row he can't see, so it isn't one of his questions.
    expect(shown(asking({ kind: 'person', personId: 'ben' }))).toEqual({ on: { kind: 'person', personId: 'ada' }, at: '2026-11-09T20:00:00.000Z' })
    expect(shown(asking({ kind: 'person', personId: 'ada' }))).toEqual({ on: { kind: 'person', personId: 'ada' }, at: '2026-11-09T20:00:00.000Z' })
    expect(shown(asking({ kind: 'discuss' }))).toEqual({ on: { kind: 'discuss' }, at: '2026-11-09T20:00:00.000Z' })
  })

  it('holds an unsorted hidden row with no person for talking through', () => {
    const base = fixture()
    const real: BudgetDocument = { ...base, card: { ...base.card!, transactions: base.card!.transactions.map(transaction => { if (transaction.id !== UNSORTED_GIFT) return transaction; const next = { ...transaction }; delete next.personId; return next }) } }
    const hidden = hiddenIds(real, null, 'ben', NOW)
    expect(hidden.has(UNSORTED_GIFT)).toBe(true)
    expect(row(maskDocument(real, hidden), UNSORTED_GIFT)!.waiting).toEqual({ on: { kind: 'discuss' }, at: IMPORTED })
  })
})

describe('restoreDocument', () => {
  it('gives the real budget back when nothing was edited', () => {
    const { real, hidden, masked } = forBen()
    const restored = restoreDocument(real, masked, hidden)
    expect(restored).toEqual(real)
    expect(JSON.stringify(restored)).toBe(JSON.stringify(real))
  })

  it('gives the real budget back when everything that isn\'t mine was hidden', () => {
    const real = fixture()
    const hidden = hiddenIds(real, null, 'ben', NOW)
    expect(JSON.stringify(restoreDocument(real, maskDocument(real, hidden), hidden))).toBe(JSON.stringify(real))
  })

  it('returns the edit itself when nothing is hidden', () => {
    const real = fixture()
    const edited = sortTransaction(real, BEN_UNSORTED, [{ amountPence: 1800, destination: { kind: 'pot', potId: 'ben-spend' } }], NOW)
    expect(restoreDocument(real, edited, new Set())).toBe(edited)
  })

  it('saves the real description when the reveal lands between masking and saving', () => {
    const real = fixture()
    const hidden = hiddenIds(real, marksFor(real, [mark(GIFT, { revealAt: '2026-11-10T12:00:01.000Z' })]), 'ben', NOW)
    const edited = sortTransaction(maskDocument(real, hidden), BEN_UNSORTED, [{ amountPence: 1800, destination: { kind: 'pot', potId: 'ben-spend' } }], NOW)
    // The mark is revealed by the time the edit is saved; the restore still uses the set the mask used.
    expect(hiddenIds(real, marksFor(real, [mark(GIFT, { revealAt: '2026-11-10T12:00:01.000Z' })]), 'ben', new Date('2026-11-10T12:00:02.000Z')).size).toBe(0)
    const restored = restoreDocument(real, edited, hidden)
    expect(row(restored, GIFT)).toEqual(row(real, GIFT))
    expect(row(restored, GIFT_REFUND)).toEqual(row(real, GIFT_REFUND))
    expect(row(restored, BEN_UNSORTED)!.sort?.lines).toEqual([{ amountPence: 1800, destination: { kind: 'pot', potId: 'ben-spend' } }])
    expect(JSON.stringify(restored)).not.toContain(SURPRISE_LABEL)
  })

  it('keeps a new rule away from a hidden purchase, whether it names the real merchant or the label', () => {
    const { real, hidden, masked } = forBen()
    const draft = (contains: string) => ({ contains, destination: { kind: 'pot' as const, potId: 'ben-spend' } })
    expect(addRule(real, draft('CHOCOLATIER'), NOW, 'rule-new').alsoSorted).toBe(1)

    const byMerchant = addRule(masked, draft('CHOCOLATIER'), NOW, 'rule-new')
    expect(byMerchant.alsoSorted).toBe(0)
    const byLabel = addRule(masked, draft('SURPRISE'), NOW, 'rule-new')
    expect(byLabel.alsoSorted).toBe(0)

    for (const edited of [byMerchant.document, byLabel.document]) {
      const restored = restoreDocument(real, edited, hidden)
      expect(restored.card!.rules.map(rule => rule.id)).toContain('rule-new')
      expect(restored.card!.transactions.some(transaction => transaction.sort?.ruleId === 'rule-new')).toBe(false)
      expect(restored.card!.transactions).toEqual(real.card!.transactions)
    }
  })

  it('drops whatever an edit did to a hidden purchase', () => {
    const { real, hidden, masked } = forBen()
    const sorted = sortTransaction(masked, UNSORTED_GIFT, [{ amountPence: 1850, destination: { kind: 'pot', potId: 'ben-spend' } }], NOW)
    expect(row(sorted, UNSORTED_GIFT)!.sort).toBeDefined()
    const renamed: BudgetDocument = { ...sorted, card: { ...sorted.card!, transactions: sorted.card!.transactions.map(transaction => transaction.id === GIFT ? { ...transaction, description: 'GUESSED', amountPence: 1 } : transaction) } }
    const restored = restoreDocument(real, renamed, hidden)
    expect(restored.card!.transactions).toEqual(real.card!.transactions)
    expect(row(restored, GIFT)).toBe(row(real, GIFT))
  })

  it('puts back a hidden purchase the edit deleted, where it was', () => {
    const { real, hidden, masked } = forBen()
    const edited: BudgetDocument = { ...masked, card: { ...masked.card!, transactions: masked.card!.transactions.filter(transaction => !hidden.has(transaction.id)) } }
    expect(restoreDocument(real, edited, hidden).card!.transactions).toEqual(real.card!.transactions)
    const withoutCard = { ...masked }
    delete withoutCard.card
    expect(restoreDocument(real, withoutCard, hidden).card).toBe(real.card)
  })

  it('keeps the rows an edit added, removed or moved that aren\'t hidden', () => {
    const { real, hidden, masked } = forBen()
    const added: CardTransaction = { ...row(real, BEN_UNSORTED)!, id: 'manual:ben-1', description: 'CASH AND CARRY', merchant: 'CASH AND CARRY' }
    const edited: BudgetDocument = { ...masked, card: { ...masked.card!, transactions: [...masked.card!.transactions.filter(transaction => transaction.id !== BEN_UNSORTED), added] } }
    const restored = restoreDocument(real, edited, hidden)
    expect(ids(restored)).toEqual([...ids(real).filter(id => id !== BEN_UNSORTED), 'manual:ben-1'])
    for (const id of hidden) expect(row(restored, id)).toBe(row(real, id))
    expect(JSON.stringify(restored)).not.toContain(SURPRISE_LABEL)
  })

  it('never keeps an edit\'s row under a hidden ID the real budget doesn\'t hold', () => {
    const { real, masked } = forBen()
    const stray: CardTransaction = { ...row(masked, GIFT)!, id: 'manual:stray' }
    const edited: BudgetDocument = { ...masked, card: { ...masked.card!, transactions: [...masked.card!.transactions, stray] } }
    const restored = restoreDocument(real, edited, new Set([GIFT, GIFT_REFUND, HELD_GIFT, UNSORTED_GIFT, 'manual:stray']))
    expect(restored.card!.transactions).toEqual(real.card!.transactions)
  })
})

describe('reveal times', () => {
  it('is revealed from its reveal time on, or as soon as it was revealed by hand', () => {
    const revealAt = '2026-12-25T00:00:00.000Z'
    expect(isRevealed(mark(GIFT, { revealAt }), new Date(Date.parse(revealAt) - 1))).toBe(false)
    expect(isRevealed(mark(GIFT, { revealAt }), new Date(revealAt))).toBe(true)
    expect(isRevealed(mark(GIFT, { revealAt, revealedAt: '2026-11-01T10:00:00.000Z' }), NOW)).toBe(true)
    expect(isRevealed(mark(GIFT, { revealedAt: '2027-01-01T10:00:00.000Z' }), NOW)).toBe(true)
    expect(isRevealed(mark(GIFT), NOW)).toBe(false)
    expect(isRevealed(mark(GIFT, { revealAt: 'not a time' }), NOW)).toBe(false)
  })

  it('finds the next reveal still to come', () => {
    const real = fixture()
    const marks = marksFor(real, [
      mark(GIFT, { revealAt: '2026-12-25T00:00:00.000Z' }),
      mark(HELD_GIFT, { revealAt: '2026-11-20T00:00:00.000Z' }),
      mark(UNSORTED_GIFT, { revealAt: '2026-11-01T00:00:00.000Z' }),
      mark(ADA_UNSORTED, { revealAt: '2026-11-12T00:00:00.000Z', revealedAt: '2026-11-09T00:00:00.000Z' }),
    ])
    expect(nextReveal(marks, NOW)).toEqual(new Date('2026-11-20T00:00:00.000Z'))
    expect(nextReveal(marks, new Date('2026-11-20T00:00:00.000Z'))).toEqual(new Date('2026-12-25T00:00:00.000Z'))
    expect(nextReveal(marks, new Date('2026-12-25T00:00:00.000Z'))).toBeUndefined()
    expect(nextReveal(marksFor(real, [mark(GIFT)]), NOW)).toBeUndefined()
    expect(nextReveal(null, NOW)).toBeUndefined()
  })

  it('finds my own mark on a purchase', () => {
    const real = fixture()
    const marks = marksFor(real, [mark(GIFT, { purchaserId: 'ben' }), mark(GIFT, { revealOn: '2026-12-25' })])
    expect(myMark(marks, GIFT, 'ada')).toEqual(mark(GIFT, { revealOn: '2026-12-25' }))
    expect(myMark(marks, GIFT, 'ben')).toEqual(mark(GIFT, { purchaserId: 'ben' }))
    expect(myMark(marks, HELD_GIFT, 'ada')).toBeUndefined()
    expect(myMark(null, GIFT, 'ada')).toBeUndefined()
  })
})
