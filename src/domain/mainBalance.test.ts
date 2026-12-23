import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { bufferBalance, checkBuffer } from './buffer'
import { emptyCardTracker } from './cardTracker'
import { foldMainBalance } from './mainBalance'
import { checkRow, potChecks } from './potChecks'
import { checkPotBalance, potBalance } from './potBalances'
import { potLines } from './sectionsModel'
import { buildTransferInstructions } from './transferInstructions'
import { topUpSources } from './topUp'
import { validMonthlyBudget, type BudgetDestination } from './monthlyBudget'
import { itemsIn, setMonth } from '../test/months'

const month = '2026-12'
const account = (accountId: string): BudgetDestination => ({ kind: 'account', accountId })
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })

function household(main: boolean): BudgetDocument {
  const document = newBudgetDocument()
  document.household.adults = [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }]
  document.budget.categories = [{ id: 'fun', name: 'Fun' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'going-out', name: main ? 'Spending' : 'Going out', accountId: 'joint', ...main ? { main: true as const } : {} }, { id: 'bills', name: 'Bills', accountId: 'joint' }]
  document.budget.incomeSources = [{ id: 'a', name: 'Pay', personId: 'ada', type: 'employment', baseAmountPence: 200000, changes: {} }, { id: 'b', name: 'Pay', personId: 'ben', type: 'employment', baseAmountPence: 100000, changes: {} }]
  const item = (id: string, destination: BudgetDestination, amountPence: number) => ({ id, name: id, categoryId: 'fun', entryAmountPence: amountPence, amountPence, frequency: 'monthly' as const, funding: 'proportional' as const, destination })
  setMonth(document.budget, month, [item('fun', pot('going-out'), 30000), item('rent', pot('bills'), 50000)])
  document.card = { ...emptyCardTracker(), cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [] }] }
  return document
}

describe('a pot flagged as its account’s main balance', () => {
  it('validates with or without the flag, and only one per account', () => {
    expect(validMonthlyBudget(household(false).budget)).toBe(true)
    expect(validMonthlyBudget(household(true).budget)).toBe(true)
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(household(true))))?.budget.pots[0]?.main).toBe(true)
    const twice = household(true); twice.budget.pots[1]!.main = true
    expect(validMonthlyBudget(twice.budget)).toBe(false)
    const wrong = household(true); (wrong.budget.pots[0] as { main: unknown }).main = false
    expect(validMonthlyBudget(wrong.budget)).toBe(false)
  })

  it('reads and writes the account’s main balance: one balance, not two', () => {
    const document = checkPotBalance(household(true), 'going-out', 12000, new Date('2026-12-02T09:00:00Z'))
    expect(document.card!.accounts!.joint!.checkedBalance!.pence).toBe(12000)
    expect(document.card!.pots['going-out']).toBeUndefined()
    expect(potBalance(document, 'going-out', '2026-12-05').balancePence).toBe(12000)
    expect(bufferBalance(document, '2026-12-05')?.balancePence).toBe(12000)
    const viaBuffer = checkBuffer(household(true), account('joint'), 9000, new Date('2026-12-02T09:00:00Z'))
    expect(potBalance(viaBuffer, 'going-out', '2026-12-05').balancePence).toBe(9000)
  })

  it('counts a gap move out of the account against the pot once', () => {
    let document = checkPotBalance(household(true), 'going-out', 12000, new Date('2026-12-02T09:00:00Z'))
    document = { ...document, card: { ...document.card!, gapMoves: [{ cardId: 'amex', at: '2026-12-03T09:00:00.000Z', pence: -2000, destination: account('joint'), key: 'k' } as never] } }
    expect(potBalance(document, 'going-out', '2026-12-05').balancePence).toBe(10000)
  })

  it('has no pot-movement step, and no second top-up source', () => {
    const plain = buildTransferInstructions(household(false), month)
    const main = buildTransferInstructions(household(true), month)
    expect(plain.steps.filter(step => step.kind === 'pot-movement').map(step => (step.destination as { potId: string }).potId).sort()).toEqual(['bills', 'bills', 'going-out', 'going-out'])
    expect(main.steps.filter(step => step.kind === 'pot-movement').map(step => (step.destination as { potId: string }).potId)).toEqual(['bills', 'bills'])
    expect(main.steps.filter(step => step.kind === 'account-funding').reduce((sum, step) => sum + step.amountPence, 0)).toBe(80000)
    const sources = topUpSources(household(true), pot('bills'), '2026-12-05').map(row => row.source)
    expect(sources.filter(source => source.kind === 'account')).toEqual([])
    expect(sources).toContainEqual(pot('going-out'))
  })

  it('shows one check row, and checking it records the main balance', () => {
    const document = household(true)
    const line = { potId: 'going-out', kind: 'tracked', monzo: { expected: 5000, parts: {} } } as never
    const rows = potChecks(document, [line], '2026-12-05').accounts.flatMap(row => row.rows)
    expect(rows.map(row => row.potId)).toEqual(['going-out'])
    const checked = checkRow(document, rows[0]!, 4000, new Date('2026-12-05T09:00:00Z'))
    expect(checked.card!.accounts!.joint!.checkedBalance!.pence).toBe(4000)
  })

  it('folds spend sorted to the account itself into the pot, once', () => {
    const document = household(true)
    document.card!.transactions = [{ id: 't', cardId: 'amex', date: '2026-12-01', description: 'X', merchant: 'X', amountPence: 1500, kind: 'purchase', cardSuffix: '1', statementKey: 'amex:2026-12-24', importedAt: 'x', sort: { lines: [{ amountPence: 1500, destination: account('joint') }], by: 'person', at: 'x' } }]
    document.card!.rules = [{ id: 'r', contains: 'X', destination: account('joint'), createdAt: 'x' }]
    setMonth(document.budget, month, [...itemsIn(document.budget, month), { id: 'direct', name: 'direct', categoryId: 'fun', entryAmountPence: 100, amountPence: 100, frequency: 'monthly', funding: 'proportional', destination: account('joint') }])
    const folded = foldMainBalance(document)
    expect(folded.card!.transactions[0]!.sort!.lines[0]!.destination).toEqual(pot('going-out'))
    expect(folded.card!.rules[0]!.destination).toEqual(pot('going-out'))
    expect(itemsIn(folded.budget, month).at(-1)!.destination).toEqual(pot('going-out'))
    expect(foldMainBalance(folded)).toBe(folded)
    const plain = household(false)
    plain.card = document.card
    expect(foldMainBalance(plain)).toBe(plain)
  })

  it('leaves budgets without the flag exactly as they were', () => {
    const document = household(false)
    expect(foldMainBalance(document)).toBe(document)
    const checked = checkPotBalance(document, 'going-out', 5000, new Date('2026-12-02T09:00:00Z'))
    expect(checked.card!.pots['going-out']!.checkedBalance!.pence).toBe(5000)
    expect(checked.card!.accounts).toBeUndefined()
  })

  describe('with a check of its own from before it was flagged', () => {
    const early = '2026-12-02T09:00:00.000Z', late = '2026-12-03T09:00:00.000Z', today = '2026-12-05'
    const withChecks = (own?: string, main?: string) => {
      const document = household(true)
      if (own) document.card!.pots['going-out'] = { checkedBalance: { pence: 7000, at: own } }
      if (main) document.card!.accounts = { joint: { checkedBalance: { pence: 12000, at: main } } }
      return document
    }
    /** What every reader of the main balance says it holds, and when it was checked. */
    const everywhere = (document: BudgetDocument) => ({
      pot: potBalance(document, 'going-out', today).balancePence,
      buffer: bufferBalance(document, today)?.balancePence,
      topUp: topUpSources(document, pot('bills'), today).find(row => row.source.kind === 'pot' && row.source.potId === 'going-out')?.northHasPence,
      line: potLines(document, month, today).find(row => row.potId === 'going-out')?.lastCheck?.at,
      row: potChecks(document, potLines(document, month, today), today).accounts[0]!.rows.find(row => row.potId === 'going-out')?.check?.pence,
    })
    const says = (pence: number, at: string) => ({ pot: pence, buffer: pence, topUp: pence, line: at, row: pence })

    it('uses the newer of the two, everywhere', () => {
      expect(everywhere(withChecks(early, late))).toEqual(says(12000, late))
      expect(everywhere(withChecks(late, early))).toEqual(says(7000, late))
    })

    it('uses the only one there is', () => {
      expect(everywhere(withChecks(early))).toEqual(says(7000, early))
      expect(everywhere(withChecks(undefined, early))).toEqual(says(12000, early))
    })

    it('takes the next check over it', () => {
      const document = checkPotBalance(withChecks(late), 'going-out', 9000, new Date('2026-12-04T09:00:00Z'))
      expect(everywhere(document)).toEqual(says(9000, '2026-12-04T09:00:00.000Z'))
    })

    it('leaves the account’s check out of an ordinary pot', () => {
      const document = withChecks(early, late)
      delete document.budget.pots[0]!.main
      expect(potBalance(document, 'going-out', today).balancePence).toBe(7000)
      expect(potLines(document, month, today).find(row => row.potId === 'going-out')!.lastCheck!.at).toBe(early)
    })
  })
})
