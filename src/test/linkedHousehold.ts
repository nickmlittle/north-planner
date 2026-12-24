import type { AccountData, BankMove } from '../domain/accountData'
import { answerMove } from '../domain/bankMoveAnswers'
import { applyBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { linked, reading } from './bank'
import { baselineDocument } from './baseline'

/** The baseline household's joint pots, linked at a made-up bank. Every joint December move but Savings' Emergency goes to one of them. */
export const JOINT_POTS = ['bills', 'groceries', 'holidays', 'amex-pot']

/** Those pots with £4,000 in each, last read at `at`, and the bank's moves between them. */
export const bankData = (moves: BankMove[] = [], { at = '2026-12-09T09:12:00.000Z', pots = JOINT_POTS, pence = 400000 }: { at?: string; pots?: readonly string[]; pence?: number } = {}): AccountData =>
  ({ ...linked(Object.fromEntries(pots.map(potId => [potId, reading(pence, at)]))), moves })

/** Ada's and Ben's pay is in, so their moves and the joint ones are theirs to make. */
export function paidIn(document: BudgetDocument = baselineDocument(), month = '2026-12', at = '2026-11-28T08:00:00.000Z'): BudgetDocument {
  return { ...document, payConfirmations: { ...document.payConfirmations, [month]: { ada: { at }, ben: { at } } } } as BudgetDocument
}

/** The budget with one more pot, Spare, that no payday step pays into. */
export const withSpare = (document: BudgetDocument, accountId = 'joint'): BudgetDocument =>
  ({ ...document, budget: { ...document.budget, pots: [...document.budget.pots, { ...document.budget.pots.find(pot => pot.id === 'bills')!, id: 'spare', name: 'Spare', accountId }] } })

export const withBank = (document: BudgetDocument, data: AccountData, today: string): BudgetDocument => applyBank(document, data, today)

/** The budget with these bank moves already said to be for a payday step, by the move's ID. */
export const saidFor = (stepKey: string, ids: string[], document: BudgetDocument = baselineDocument(), month = '2026-12'): BudgetDocument =>
  ids.reduce((next, key) => answerMove(next, { provider: 'made-up', key }, { kind: 'planned', month, stepKey }), document)
