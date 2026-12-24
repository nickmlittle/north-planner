import { expect, it } from 'vitest'
import type { BankMove } from './accountData'
import { applyBank, withoutBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { localDate } from './cardTracker'
import { isMade, movesModel, tickMove, untickMove } from './moves'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import { bankData, JOINT_POTS } from '../test/linkedHousehold'

/** One short story in December 2026: what was bought, what the bank shows moved, and what someone ticked. `main`: the pot that is the joint account's main balance. */
function scene(main?: string) {
  let saved: BudgetDocument = main ? baselineWithMainPot(main) : baselineDocument(), now = new Date(2026, 11, 1, 9), count = 0
  const like = saved.card!.transactions.find(each => each.description === 'TRAIN TICKETS ONLINE')!
  // Nothing is due until something is bought.
  saved = { ...saved, card: { ...saved.card!, transactions: saved.card!.transactions.map(({ sort, ...row }) => row.date >= '2026-11-05' ? row : { ...row, ...sort ? { sort } : {} }) } }
  const bank: BankMove[] = [], today = () => localDate(now)
  const push = (potId: string, pence: number, more: Partial<BankMove> = {}) => bank.push({ sourceAccountId: 'joint-account', providerId: `b${count += 1}`, sourcePotId: `source-${potId}`, pence, at: now.toISOString(), label: 'person', fromOtherAccount: false, ...more })
  const doc = () => applyBank(saved, bankData(bank, { at: now.toISOString(), pots: JOINT_POTS }), today())
  const all = () => { const model = movesModel(doc(), today()); return [...model.accounts.flatMap(account => account.rows), ...model.backTo] }
  return {
    on: (day: number, hour = 9, minute = 0) => { now = new Date(2026, 11, day, hour, minute) },
    buy: (pence: number, potId = 'groceries') => { const id = `t${count += 1}`; saved = { ...saved, card: { ...saved.card!, transactions: [...saved.card!.transactions, { ...like, id, date: today(), statementKey: 'amex:2026-12-24', description: id, amountPence: pence, kind: pence > 0 ? 'purchase' : 'refund', sort: { lines: [{ amountPence: pence, destination: { kind: 'pot', potId } }], by: 'person', at: now.toISOString() } }] } } },
    /** Between two pots it's a pair. To or from the main balance it's one row, marked. */
    north: (pence: number, potId = 'groceries') => { const pairId = `north-${count += 1}`; if (potId === main) push('amex-pot', pence, { byNorth: true }); else { push(potId, -pence, { pairId }); push('amex-pot', pence, { pairId }) } },
    straight: (pence: number, potId = 'groceries') => { const pairId = `p${count += 1}`; push(potId, -pence, { pairId }); push('amex-pot', pence, { pairId }) },
    push,
    tick: (potId = 'groceries') => { const row = all().find(each => each.key === `pot:${potId}` && !isMade(each))!; saved = withoutBank(saved, tickMove(doc(), row.key, 'ada', now, today(), row)) },
    untick: () => { saved = withoutBank(saved, untickMove(doc(), saved.card!.moves!.filter(move => move.ticked).at(-1)!.id)) },
    left: () => all().filter(row => !isMade(row)).map(row => `${row.key} ${row.pence}`),
  }
}
const MADE: [string, 'north' | 'straight'][] = [['North', 'north'], ['someone', 'straight']]

for (const main of [undefined, 'groceries']) {
  const where = main ? 'from a main balance' : 'from a pot'
  it(`asks nothing more once a tick covers what's due since North moved some, ${where}`, () => {
    const at = scene(main); at.on(1); at.buy(2000); at.on(1, 10); at.north(2000); expect(at.left()).toEqual([])
    at.on(3); at.buy(3000); expect(at.left()).toEqual(['pot:groceries 3000']); at.on(3, 10); at.tick(); expect(at.left()).toEqual([])
  })
  it(`never lets a tick use what North moves within the hour, ${where}`, () => {
    const at = scene(main); at.on(1); at.buy(3000); at.on(1, 10); at.tick(); expect(at.left()).toEqual([])
    at.on(1, 10, 10); at.buy(2000); expect(at.left()).toEqual(['pot:groceries 2000']); at.on(1, 10, 20); at.north(2000); expect(at.left()).toEqual([])
  })
  it(`or two hours later, ${where}`, () => {
    const at = scene(main); at.on(1); at.buy(3000); at.on(1, 10); at.tick(); at.on(1, 12); at.buy(2000); at.north(2000); expect(at.left()).toEqual([])
  })
}

it('never lets a tick use what someone moved for an earlier purchase', () => {
  const at = scene(); at.on(1); at.buy(2000); at.on(1, 10); at.straight(2000); expect(at.left()).toEqual([])
  at.on(3); at.buy(3000); at.on(3, 10); at.tick(); expect(at.left()).toEqual([])
})

it.each(MADE)('ticks the rest of one that %s moved in part', (_, how) => {
  const at = scene(); at.on(1); at.buy(5000); at.on(1, 10); at[how](2000); expect(at.left()).toEqual(['pot:groceries 3000'])
  at.on(1, 11); at.tick(); expect(at.left()).toEqual([])
  at.untick(); expect(at.left()).toEqual(['pot:groceries 3000'])
})

it('counts money by hand once when the bank shows it within the hour after the tick', () => {
  const at = scene(); at.on(1); at.buy(3000); at.on(1, 10); at.tick(); at.on(1, 10, 30); at.straight(3000)
  at.on(2); at.buy(3000); expect(at.left()).toEqual(['pot:groceries 3000'])
})

it('counts money that went by the main balance once, though the tick was for a pot', () => {
  const at = scene('holidays'); at.on(1); at.buy(3000); at.on(1, 9, 30); at.push('groceries', -9000); at.push('amex-pot', 3000); at.on(1, 10); at.tick()
  at.on(4); at.buy(3000, 'holidays'); expect(at.left()).toEqual(['pot:holidays 3000'])
})

it('leaves the main balance its own when a pot is ticked', () => {
  const at = scene('holidays'); at.on(1); at.buy(5000, 'holidays'); at.push('amex-pot', 5000); expect(at.left()).toEqual([])
  at.on(3); at.buy(3000); at.tick(); expect(at.left()).toEqual([])
})

it('ticks money going back, and asks for nothing already moved', () => {
  const at = scene('holidays'); at.on(1); at.buy(5000); at.on(1, 10); at.north(5000)
  at.on(3); at.buy(-2000); expect(at.left()).toEqual(['pot:groceries 2000']); at.on(3, 10); at.tick(); expect(at.left()).toEqual([])
  at.untick(); at.on(3, 11); at.straight(-2000); expect(at.left()).toEqual([])
})
