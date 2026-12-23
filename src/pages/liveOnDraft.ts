import { isLinked } from '../domain/bankMakes'
import { parsePence } from '../domain/cardTracker'
import type { BudgetDocument } from '../domain/budgetDocument'
import { goalLeft, liveOn, type LiveOnChoice } from '../domain/liveOn'
import { resolveIncomeSources, type BudgetPot } from '../domain/monthlyBudget'
import { potBalance } from '../domain/potBalances'
import { isSetAsidePot } from '../domain/potKinds'

/** A pot chosen, or one to add: `potId` is `new`, and it has a name and an account. */
export type PotPick = { potId: string; name: string; accountId: string }
/** "Your pay varies" on the income form, as typed. */
export type LiveOnDraft = {
  on: boolean
  goalOn: boolean; goal: PotPick; left: string; each: string
  rest: PotPick; held: string
}
export type LiveOnErrors = Partial<Record<'goal' | 'left' | 'each' | 'rest' | 'held', string>>

export const NEW_POT = 'new'
const amountText = (pence: number) => (pence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** The pots a person's pay can go to: in their own accounts, then joint ones; never a main balance or the card's own pot. */
export function payPots(document: BudgetDocument, personId: string): BudgetPot[] {
  const owners = (pot: BudgetPot) => document.budget.accounts.find(account => account.id === pot.accountId)?.ownerPersonIds ?? []
  return document.budget.pots.filter(pot => owners(pot).includes(personId) && !pot.main && !isSetAsidePot(document, pot.id))
    .sort((a, b) => owners(a).length - owners(b).length || a.name.localeCompare(b.name, 'en-GB'))
}

/** Offered for someone's only salary. With two, one that's already on can still be changed. */
export const canLiveOn = (document: BudgetDocument, personId: string, month: string) =>
  !!liveOn(document.budget, personId, month) || resolveIncomeSources(document.budget, month).filter(source => source.personId === personId && source.type === 'employment').length === 1

/** The form as it's saved for a month. */
export function liveOnDraft(document: BudgetDocument, personId: string, month: string, today: string): LiveOnDraft {
  const rule = liveOn(document.budget, personId, month), left = goalLeft(document, personId, month)
  const held = rule && potBalance(document, rule.restPotId, today).balancePence
  const account = document.budget.accounts.find(row => row.ownerPersonIds.length === 1 && row.ownerPersonIds[0] === personId)
    ?? document.budget.accounts.find(row => row.ownerPersonIds.includes(personId))
  const pick = (potId = ''): PotPick => ({ potId, name: '', accountId: account?.id ?? '' })
  return {
    on: !!rule, goalOn: !!rule?.goal, goal: pick(rule?.goal?.potId), left: left === undefined ? '' : amountText(left), each: rule?.goal ? amountText(rule.goal.eachPence) : '',
    rest: pick(rule?.restPotId), held: held === undefined ? '' : amountText(held),
  }
}

/** What to save, or what's wrong. `opened` is the form before it was touched. */
export function readLiveOn(document: BudgetDocument, draft: LiveOnDraft, opened: LiveOnDraft): { choice: LiveOnChoice | null } | { errors: LiveOnErrors } {
  if (!draft.on) return { choice: null }
  const errors: LiveOnErrors = {}
  const read = (key: 'goal' | 'rest', { potId, name, accountId }: PotPick): BudgetPot => {
    const typed = name.trim()
    if (!potId) errors[key] = 'Choose a pot.'
    else if (potId === NEW_POT && (!typed || !accountId)) errors[key] = 'Enter a name for the pot.'
    else if (potId === NEW_POT && document.budget.pots.some(pot => pot.accountId === accountId && pot.name.trim().toLocaleLowerCase('en-GB') === typed.toLocaleLowerCase('en-GB'))) errors[key] = 'That account already has a pot with this name.'
    return document.budget.pots.find(pot => pot.id === potId) ?? { id: crypto.randomUUID(), name: typed, accountId, kind: 'savings' }
  }
  const above = (key: 'left' | 'each', text: string) => { const pence = parsePence(text); if (!pence || pence < 0) errors[key] = 'Enter an amount above £0.'; return pence ?? 0 }
  const rest = read('rest', draft.rest)
  // Untouched, a goal that's reached stays as it was.
  const reached = goalReached(draft, opened)
  const goal = !draft.goalOn ? undefined : { pot: read('goal', draft.goal), leftPence: reached ? 0 : above('left', draft.left), eachPence: above('each', draft.each) }
  if (goal && !errors.goal && !errors.rest && (goal.pot.id === rest.id || goal.pot.accountId === rest.accountId && goal.pot.name.toLocaleLowerCase('en-GB') === rest.name.toLocaleLowerCase('en-GB'))) errors.rest = 'Choose a different pot from the goal’s.'
  // The bank gives a linked pot's balance.
  const heldText = isLinked(document, draft.rest.potId) ? '' : draft.held.trim(), held = heldText ? parsePence(heldText) : null
  if (heldText && (held === null || held < 0)) errors.held = 'Enter what’s in the pot, such as 1,900.00.'
  if (Object.keys(errors).length) return { errors }
  // Only a balance typed here is a check of the pot.
  const checked = held !== null && (draft.held !== opened.held || draft.rest.potId !== opened.rest.potId)
  return { choice: { rest: { pot: rest, ...checked ? { heldPence: held } : {} }, ...goal ? { goal } : {} } }
}

/** The goal has had everything it needs, and the form still shows that one. */
export const goalReached = (draft: LiveOnDraft, opened: LiveOnDraft) => opened.goalOn && parsePence(opened.left) === 0 && draft.goal.potId === opened.goal.potId && draft.left === opened.left

/** "3 paydays, then it stops. The last is £400.00." */
export function paydaysLeft(left: string, each: string): { count: number; lastPence?: number } | undefined {
  const leftPence = parsePence(left), eachPence = parsePence(each)
  if (!leftPence || !eachPence || leftPence < 0 || eachPence < 0) return undefined
  const count = Math.ceil(leftPence / eachPence), lastPence = leftPence - eachPence * (count - 1)
  return { count, ...lastPence === eachPence ? {} : { lastPence } }
}
