import type { BankMove } from '../domain/accountData'
import { answerMove, type MoveAnswer } from '../domain/bankMoveAnswers'
import { applyBank, keepBankRecords, withoutBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { seeByHand } from '../domain/byHandSeen'
import { localDate } from '../domain/cardTracker'
import { cardByHand, type NorthsMove } from '../domain/movedByHand'
import { isMade, lastMovedAt, movesModel, tickMove, untickMove } from '../domain/moves'
import { baselineDocument, baselineWithMainPot } from './baseline'
import { bankData, JOINT_POTS } from './linkedHousehold'

/** One short story in December 2026: what was bought, what the bank shows moved, and what someone ticked. `main`: the pot that is the joint account's main balance. */
export function amexScene(main?: string) {
  let saved: BudgetDocument = main ? baselineWithMainPot(main) : baselineDocument(), now = new Date(2026, 11, 1, 9), count = 0
  const like = saved.card!.transactions.find(each => each.description === 'TRAIN TICKETS ONLINE')!
  // Nothing is due until something is bought.
  saved = { ...saved, card: { ...saved.card!, transactions: saved.card!.transactions.map(({ sort, ...row }) => row.date >= '2026-11-05' ? row : { ...row, ...sort ? { sort } : {} }) } }
  const bank: BankMove[] = [], norths: NorthsMove[] = [], today = () => localDate(now)
  const push = (potId: string, pence: number, more: Partial<BankMove> = {}) => { const id = `b${count += 1}`; bank.push({ sourceAccountId: 'joint-account', providerId: id, sourcePotId: `source-${potId}`, pence, at: now.toISOString(), label: 'person', fromOtherAccount: false, ...more }); return { sourceAccountId: 'joint-account', providerId: id } }
  let pots: readonly string[] = JOINT_POTS
  const data = () => bankData(bank.filter(row => pots.includes(row.sourcePotId.slice('source-'.length))), { at: now.toISOString(), pots }), doc = () => applyBank(saved, data(), today())
  const made = (state: NorthsMove['state'], bankMoves: NorthsMove['bankMoves']) => { const row: NorthsMove = { process: 'amex', state, startedAt: now.toISOString(), bankMoves }; norths.push(row); return row }
  const listed = () => cardByHand(doc(), data(), movesModel(doc(), today()), norths)
  const all = () => { const model = movesModel(doc(), today()); return [...model.accounts.flatMap(account => account.rows), ...model.backTo] }
  return {
    on: (day: number, hour = 9, minute = 0) => { now = new Date(2026, 11, day, hour, minute) },
    /** `date`: when it was bought, if it's only sorted now. */
    buy: (pence: number, potId = 'groceries', date = today()) => { const id = `t${count += 1}`; saved = { ...saved, card: { ...saved.card!, transactions: [...saved.card!.transactions, { ...like, id, date, statementKey: 'amex:2026-12-24', description: id, amountPence: pence, kind: pence > 0 ? 'purchase' : 'refund', sort: { lines: [{ amountPence: pence, destination: { kind: 'pot', potId } }], by: 'person', at: now.toISOString() } }] } } },
    /** A purchase sorted again, to the same pot or another. Gives back what it was for, and where. */
    sortAgain: (pick: (count: number) => number, potId?: string) => {
      const rows = saved.card!.transactions.filter(row => /^t\d+$/.test(row.id)), row = rows[pick(rows.length)]
      if (!row) return undefined
      const line = row.sort!.lines[0]!, was = (line.destination as { potId: string }).potId
      saved = { ...saved, card: { ...saved.card!, transactions: saved.card!.transactions.map(each => each === row ? { ...row, sort: { lines: [{ ...line, destination: { kind: 'pot', potId: potId ?? was } }], by: 'person', at: now.toISOString() } } : each) } }
      return { was, pence: line.amountPence }
    },
    /** Between two pots it's a pair. To or from the main balance it's one row, marked. */
    north: (pence: number, potId = 'groceries') => { const pairId = `north-${count += 1}`; made('done', potId === main ? [push('amex-pot', pence, { byNorth: true })] : [push(potId, -pence, { pairId }), push('amex-pot', pence, { pairId })]) },
    /** North took it out, and it hasn't gone in. The caller settles it by setting `state`. */
    half: (pence: number, potId = 'groceries') => made('half-made', [push(potId, -pence, { northHalf: true })]),
    straight: (pence: number, potId = 'groceries') => { const pairId = `p${count += 1}`; push(potId, -pence, { pairId }); push('amex-pot', pence, { pairId }) },
    push, norths,
    /** Its bank is no longer read, and what it showed is kept. */
    unlink: (potId: string) => { const before = data(); pots = pots.filter(id => id !== potId); saved = keepBankRecords(saved, before, data(), 'ada', now)! },
    /** The other half of one of North's has arrived. */
    pair: (id: string, pairId: string) => { const row = bank.find(each => each.providerId === id)!; delete row.northHalf; row.pairId = pairId },
    answer: (id: string, answer: MoveAnswer) => { saved = answerMove(saved, { provider: 'made-up', key: id }, answer) },
    seen: () => { saved = seeByHand(saved, 'amex', listed().moves) },
    byHand: () => { const { since, moves, isNew } = listed(); return [isNew ? 'asks' : 'quiet', since, ...moves.map(move => [move.pence, move.from && `from ${move.from}`, move.to && `to ${move.to}`, move.byNorth && 'North'].filter(Boolean).join(' '))] },
    tick: (potId = 'groceries') => { const row = all().find(each => each.key === `pot:${potId}` && !isMade(each))!; saved = withoutBank(saved, tickMove(doc(), row.key, 'ada', now, today(), row)) },
    /** Ticked before its pot was linked, or while it was being. */
    tickUnlinked: (potId = 'groceries') => { saved = tickMove(saved, `pot:${potId}`, 'ada', now, today()) },
    untick: () => { saved = withoutBank(saved, untickMove(doc(), saved.card!.moves!.filter(move => move.ticked).at(-1)!.id)) },
    /** What's still to move, as North would be asked for it. */
    open: () => { const document = doc(), { accounts, backTo } = movesModel(document, today()); return [...accounts.flatMap(account => account.rows), ...backTo].filter(row => !isMade(row)).map(row => ({ key: row.key, pence: row.pence, isBack: backTo.includes(row), movedAt: lastMovedAt(document, row.key) })) },
    now: () => now,
    left: () => all().filter(row => !isMade(row)).map(row => `${row.key} ${row.pence}`),
  }
}
