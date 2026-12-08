import type { BudgetDocument } from './budgetDocument'
import type { Cut, Goal, Into } from './tryIt'

/**
 * Try it's saved scenarios (sections plan §1.6): named and dated, kept apart from the plan, and read by nothing else.
 * "From" and what the pot has are worked out when a goal is opened (D6), so they aren't stored.
 */
export type Scenario = { id: string; name: string; savedAt: string } & (
  | { kind: 'want'; goal: Omit<Goal, 'from' | 'has'> }
  | { kind: 'cut'; cuts: Cut[]; months: number | null; from: string; into: Into })

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown) => typeof value === 'string'
const month = (value: unknown) => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
const pence = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0
const newPot = (value: unknown) => record(value) && text(value.name) && text(value.accountId)

/** Shape only: a pot or account named here may have been deleted since, and the document must still load. */
export function validScenarios(value: unknown): value is Scenario[] {
  return Array.isArray(value) && value.every(row => {
    if (!record(row) || !text(row.id) || !text(row.name) || !text(row.savedAt)) return false
    if (row.kind === 'want') {
      const goal = row.goal
      return record(goal) && pence(goal.amount) && text(goal.potId) && (goal.newPot === undefined || newPot(goal.newPot)) && month(goal.by) && Array.isArray(goal.pots) && goal.pots.every(text)
    }
    return row.kind === 'cut' && month(row.from) && (row.months === null || pence(row.months) && (row.months as number) > 0)
      && Array.isArray(row.cuts) && row.cuts.every(cut => record(cut) && text(cut.potId) && (pence(cut.pence) || typeof cut.percent === 'number' && cut.percent >= 0))
      && record(row.into) && (text(row.into.potId) || newPot(row.into.newPot))
  })
}

/** Newest first; saving the same id again replaces it. */
export function saveScenario(document: BudgetDocument, scenario: Scenario): BudgetDocument {
  return { ...document, scenarios: [scenario, ...(document.scenarios ?? []).filter(row => row.id !== scenario.id)] }
}

export function deleteScenario(document: BudgetDocument, id: string): BudgetDocument {
  const scenarios = (document.scenarios ?? []).filter(row => row.id !== id)
  const next = { ...document, scenarios }
  if (!scenarios.length) delete (next as Partial<BudgetDocument>).scenarios
  return next
}
