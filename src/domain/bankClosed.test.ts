import { describe, expect, it } from 'vitest'
import { bankMove, bankPair, without } from '../test/bank'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import { bankData, JOINT_POTS } from '../test/linkedHousehold'
import type { AccountData, BankMove } from './accountData'
import { isStaleCardMove, stalePots } from './bankMakes'
import { nameMoves, unnamedMoves } from './bankMoveNames'
import { applyBank, keepBankRecords, withoutBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { decodeBudgetDocument } from './budgetDocument'
import { statementKeys, statementTransactions } from './cardStatements'
import { cardTracker } from './cardTracker'
import { householdState } from './householdState'
import { homeFocus } from './homeFocus'
import { movesModel } from './moves'
import { potBalance } from './potBalances'
import { potLeft } from './potLeft'
import { payCover } from './sectionsModel'
import { topUpSources } from './topUp'

/** A linked pot that's closed at the bank: it holds nothing, nothing is asked of it, and its money counts once. */
const TODAY = '2026-12-09', CLOSED = '2026-12-09T10:00:00.000Z', NOW = Date.parse('2026-12-09T10:05:00.000Z')
const LAST = 84300
/** `closed` were emptied into the main balance and closed after the last reading. */
function bank(closed: readonly string[], { pots = JOINT_POTS, moves = [] as BankMove[], emptied = true, pence = {} as Record<string, number> } = {}): AccountData {
  const data = bankData([], { pots })
  return {
    links: data.links.map(link => closed.includes(link.potId) ? { ...link, closedAt: CLOSED } : link),
    readings: data.readings.map(row => { const id = row.sourceId.slice(7); return closed.includes(id) ? { ...row, pence: pence[id] ?? LAST } : { ...row, trueAt: CLOSED, confirmedAt: CLOSED, pence: pence[id] ?? row.pence } }),
    moves: [...moves, ...emptied ? closed.map(id => bankMove(`closing-${id}`, id, -(pence[id] ?? LAST), '2026-12-09T09:40:00.000Z')) : []],
  }
}
const sorted = (): BudgetDocument => { const document = baselineDocument(); document.card!.transactions = document.card!.transactions.filter(row => row.sort); return document }
const staleIn = (document: BudgetDocument, data: AccountData, viewer = 'ada') => stalePots(document, data, () => CLOSED, viewer, NOW).stale
const tasks = (document: BudgetDocument, data: AccountData, person = 'ada') => householdState(document, TODAY, person, { stalePots: staleIn(document, data, person) }).tasks

describe('a linked pot closed at the bank', () => {
  it('holds nothing, and is nothing but itself: every other pot is as it was', () => {
    const document = baselineDocument(), data = bank(['bills']), applied = applyBank(document, data, TODAY)
    expect(potBalance(applied, 'bills', TODAY).balancePence).toBe(0)
    expect(potBalance(applied, 'groceries', TODAY).balancePence).toBe(potBalance(applyBank(document, bank([]), TODAY), 'groceries', TODAY).balancePence)
    expect(JSON.stringify(withoutBank(document, applied))).toBe(JSON.stringify(document))
  })

  it('counts its money once when the main balance has it back', () => {
    const document = baselineWithMainPot('groceries'), before = { ...bank([], { pots: ['bills', 'groceries'], pence: { bills: LAST, groceries: 48700 } }) }, after = bank(['bills'], { pots: ['bills', 'groceries'], pence: { bills: LAST, groceries: 48700 + LAST } })
    const sum = (data: AccountData) => ['bills', 'groceries'].reduce((total, id) => total + potBalance(applyBank(document, data, TODAY), id, TODAY).balancePence!, 0)
    expect(sum(after)).toBe(sum(before))
  })

  it('is not asked about: neither what emptied it nor what left it before', () => {
    const document = baselineDocument(), data = bank(['bills'], { moves: [bankMove('odd', 'bills', -1234, '2026-12-03T09:00:00.000Z')] })
    expect(unnamedMoves(document, { ...data, links: data.links.map(({ closedAt: _, ...link }) => { void _; return link }) }, '2026-12-14').map(move => move.key)).toEqual(['odd', 'closing-bills'])
    expect(unnamedMoves(document, data, '2026-12-14')).toEqual([])
    expect(nameMoves(document, data).map(move => move.key)).toEqual(['odd'])
  })

  it('has nothing asked of it by either adult, and Home says to unlink it', () => {
    const document = sorted(), data = bank(['groceries']), applied = applyBank(document, data, TODAY)
    for (const person of ['ada', 'ben']) {
      const stale = staleIn(applied, data, person), asks = (budget: BudgetDocument, pots: ReadonlySet<string>) => movesModel(budget, TODAY, undefined, pots).accounts.flatMap(account => account.rows).map(row => row.key)
      expect(stale).toEqual(new Set(['groceries']))
      expect(asks(applyBank(document, bank([]), TODAY), new Set())).toContain('pot:groceries')
      expect(asks(applied, stale)).not.toContain('pot:groceries')
      expect(tasks(applied, data, person).find(task => task.kind === 'unlink-pots')).toMatchObject({ title: 'Unlink Groceries', meta: 'Closed at Made-up bank', target: { view: 'settings', section: 'accounts' } })
    }
    expect(topUpSources(applied, { kind: 'pot', potId: 'bills' }, TODAY).map(row => row.source)).not.toContainEqual({ kind: 'pot', potId: 'groceries' })
  })

  it('is never what Home leads with as short', () => {
    const document = sorted(), data = bank(['bills']), applied = applyBank(document, data, TODAY)
    expect(homeFocus(householdState(applied, TODAY, 'ada', { stalePots: staleIn(applied, data) }), applied, TODAY, 'ada').lead.kind).not.toBe('short')
  })

  it('is short of nothing, though purchases from it are still to move', () => {
    const document = sorted(), applied = applyBank(document, bank(['groceries']), TODAY)
    expect(potBalance(applied, 'groceries', TODAY).waitingPence).toBeGreaterThan(0)
    expect(potLeft(applied, 'groceries', '2026-12', TODAY)).toMatchObject({ leftPence: 0 })
    expect(potLeft(applied, 'groceries', '2026-12', TODAY)).not.toHaveProperty('shortPence')
  })

  it('goes back to an empty typed pot once unlinked, whatever it held', () => {
    const document = baselineDocument(), data = bank(['bills']), kept = keepBankRecords(document, data, without(data, ['bills']), 'ada', new Date(NOW))!
    expect(cardTracker(kept).pots.bills!.checkedBalance).toMatchObject({ pence: 0, by: 'ada' })
    expect(cardTracker(kept).pots.bills!.checkedBalance).not.toHaveProperty('closed')
    expect(potBalance(kept, 'bills', TODAY).balancePence).toBe(0)
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(kept)))).not.toBeNull()
    expect(tasks(applyBank(kept, without(data, ['bills']), TODAY), without(data, ['bills'])).some(task => task.kind === 'unlink-pots')).toBe(false)
  })
})

describe('the card’s own pot, closed at the bank', () => {
  const [KEY] = statementKeys(cardTracker(sorted())).filter(key => key.endsWith('2026-11-24')), HELD = statementTransactions(cardTracker(sorted()), KEY!).filter(row => row.kind !== 'payment').reduce((sum, row) => sum + row.amountPence, 0)
  it('is asked for nothing, by hand or by the bank, and isn’t called short', () => {
    const document = sorted(), data = bank(['amex-pot'], { pots: ['groceries', 'amex-pot'] }), applied = applyBank(document, data, TODAY), stale = staleIn(applied, data)
    // Emergency isn't linked, so its moves would be ticked by hand.
    for (const potId of ['groceries', 'emergency']) expect(isStaleCardMove(applied, { kind: 'pot', potId }, stale)).toBe(true)
    expect(movesModel(applied, TODAY, undefined, stale).accounts).toEqual([])
    expect(tasks(applied, data).map(task => task.kind)).not.toEqual(expect.arrayContaining(['amex-gap']))
    expect(payCover(applied, KEY!, TODAY)?.shortPence).toBe(0)
    expect(tasks(applied, data).map(task => task.title).join()).not.toMatch(/Move £|short/)
  })

  it('doesn’t take what emptied it for the bill being paid, though it’s the same amount', () => {
    const document = sorted(), paid = bankMove('paid', 'amex-pot', -HELD, '2026-12-09T09:40:00.000Z')
    const bills = nameMoves(document, bank([], { moves: [paid] })).filter(move => move.name === 'pay-card')
    const closed = bank(['amex-pot'], { emptied: false, moves: [paid], pence: { 'amex-pot': HELD } })
    expect(nameMoves(document, closed)).toEqual([])
    // Paid while it was open, and closed empty afterwards, it still paid the bill.
    const after = { ...closed, readings: closed.readings.map(row => row.sourceId === 'source-amex-pot' ? { ...row, pence: 0, confirmedAt: '2026-12-09T09:50:00.000Z' } : row) }
    expect(nameMoves(document, after).filter(move => move.name === 'pay-card')).toEqual(bills)
    expect(bills).toHaveLength(1)
  })

  it('keeps what was already moved for purchases when it’s unlinked', () => {
    const document = sorted(), moves = bankPair('sent', 'groceries', 'amex-pot', 3000, '2026-12-05T09:00:00.000Z'), data = bank(['amex-pot'], { moves })
    const moved = (budget: BudgetDocument) => (cardTracker(budget).moves ?? []).reduce((sum, move) => sum + move.transactions.flatMap(row => row.lines).reduce((total, line) => total + line.amountPence, 0), 0)
    const kept = keepBankRecords(document, data, without(data, ['amex-pot']), 'ada', new Date(NOW))!
    expect(moved(kept)).toBe(moved(applyBank(document, data, TODAY)))
    expect(potBalance(kept, 'amex-pot', TODAY).balancePence).toBe(0)
  })
})
