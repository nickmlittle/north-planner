import { readFileSync } from 'node:fs'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'

/** The baseline household, read afresh each time so a test can change it. */
export function baselineDocument(): BudgetDocument {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(new URL('../../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8')))
  if (!document) throw new Error('Invalid baseline household fixture')
  return document
}

/** The same household with one pot as its account's main balance: its check is the account's, as Check pots saves it. */
export function baselineWithMainPot(potId = 'groceries'): BudgetDocument {
  const document = baselineDocument()
  const pot = document.budget.pots.find(row => row.id === potId)!
  pot.main = true
  const { checkedBalance, ...tracking } = document.card!.pots[potId] ?? {}
  document.card!.pots[potId] = tracking
  if (checkedBalance) document.card!.accounts = { ...document.card!.accounts, [pot.accountId]: { checkedBalance } }
  return decodeBudgetDocument(JSON.parse(JSON.stringify(document)))!
}
