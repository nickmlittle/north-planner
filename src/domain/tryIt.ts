import type { BudgetDocument } from './budgetDocument'
import { shiftMonth } from './cardTracker'
import { changeBudgetThrough, monthlyContributionPence, resolveBudget, type BudgetCategory, type BudgetItem, type BudgetPot } from './monthlyBudget'
import { planChanges } from './planChanges'
import { potKind } from './potKinds'
import { planFit } from './sectionsModel'

/**
 * Plan › Try it (sections plan §1.6, §2.4, C13): goals, what-ifs and "Make <Month> fit". Everything here reads the
 * document and returns a `PlanEdit`; nothing changes until the edit is applied. Money is monthly pence, `by` and `from`
 * are months. A goal or a cut is funded by what each person gives up, so nobody is pushed over.
 */
export type Cut = { potId: string } & ({ pence: number } | { percent: number })
export type Into = { potId: string } | { newPot: { name: string; accountId: string } }
export type PersonEffect = { person: string; gives: number; spareBefore: number; spareAfter: number }
export type PlanEdit = {
  from: string
  until: string | null
  cuts: Array<{ itemId: string; pence: number }>
  remove?: string[]
  add?: { item: BudgetItem; pot?: BudgetPot; category?: BudgetCategory }
}
export type CutResult = { monthly: number; total?: number; byDate?: string; perPerson: PersonEffect[]; fitsAfter: boolean; edit: PlanEdit }
/** `has`: what the pot holds now; `pots`: the ones that may be cut. `potId` is '' for a new pot. */
export type Goal = { amount: number; potId: string; newPot?: { name: string; accountId: string }; by: string; from: string; has: number; pots: string[] }
export type GoalOption =
  | { kind: 'spare'; pence: number; short: number }
  | { kind: 'cuts'; spare: number; cuts: Array<{ potId: string; pence: number }>; short: number }
  | { kind: 'later'; by: string; monthsLater: number }
export type GoalResult = { has: number; inflow: number; byThen: number; shortfall: number; monthly: number; options: GoalOption[] }
export type FitOption =
  | { kind: 'undo'; itemId: string; name: string; pence: number; cuts: Array<{ potId: string; pence: number }> }
  | { kind: 'spread'; cuts: Array<{ potId: string; pence: number }> }

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const monthNumber = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1
/** Months from `from` through `by`, both counted; 0 when `by` is before `from`. */
const monthCount = (from: string, by: string) => Math.max(monthNumber(by) - monthNumber(from) + 1, 0)
const lastDay = (month: string) => `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()).padStart(2, '0')}`

/** Pence shared by weight, whole pence, largest remainder first: it always adds up to `pence`. No weight, no shares. */
export function splitByShare(pence: number, weights: number[]): number[] {
  const total = sum(weights)
  if (!total) return weights.map(() => 0)
  const shares = weights.map(weight => Math.floor(pence * weight / total))
  const order = weights.map((weight, index) => ({ index, fraction: pence * weight / total - shares[index]! })).filter(row => weights[row.index]! > 0).sort((a, b) => b.fraction - a.fraction || a.index - b.index)
  const remainder = pence - sum(shares)
  for (let i = 0; i < remainder; i++) shares[order[i % order.length]!.index]! += 1
  return shares
}

const potItems = (items: BudgetItem[], potId: string) => items.filter(item => item.destination.kind === 'pot' && item.destination.potId === potId)
const potPlanned = (items: BudgetItem[], potId: string) => sum(potItems(items, potId).map(item => item.amountPence))

/** The pots a cut may come from by default (D4): Tracked, Funded only or Saving, with money planned. Never the Amex pot. */
export function flexiblePots(document: BudgetDocument, month: string, exclude?: string): string[] {
  const items = resolveBudget(document.budget, month).items
  return document.budget.pots.filter(pot => {
    const kind = potKind(document, pot.id)
    return pot.id !== exclude && !!kind && kind !== 'carries-over' && potPlanned(items, pot.id) > 0
  }).map(pot => pot.id)
}

/** Pot cuts as item cuts: each pot's cut stops at what the pot gets, split across its items by monthly amount. */
function itemCuts(items: BudgetItem[], cuts: Cut[]): PlanEdit['cuts'] {
  const wanted = new Map<string, number>()
  for (const cut of cuts) {
    const pence = 'pence' in cut ? cut.pence : Math.round(potPlanned(items, cut.potId) * cut.percent / 100)
    wanted.set(cut.potId, (wanted.get(cut.potId) ?? 0) + Math.max(pence, 0))
  }
  return [...wanted].flatMap(([potId, pence]) => {
    const rows = potItems(items, potId)
    const shares = splitByShare(Math.min(pence, potPlanned(items, potId)), rows.map(item => item.amountPence))
    return rows.map((item, index) => ({ itemId: item.id, pence: shares[index]! })).filter(row => row.pence > 0)
  })
}

/** An item with `pence` less a month: a yearly amount loses twelve times that, fixed amounts shrink in proportion. */
function cutItem(item: BudgetItem, pence: number): BudgetItem {
  const entryAmountPence = Math.max(item.entryAmountPence - (item.frequency === 'annually' ? 12 * pence : pence), 0)
  const amountPence = monthlyContributionPence(entryAmountPence, item.frequency)
  if (item.funding !== 'fixed') return { ...item, entryAmountPence, amountPence }
  const rows = item.contributions ?? []
  const shares = splitByShare(amountPence, rows.map(row => row.amountPence))
  return { ...item, entryAmountPence, amountPence, contributions: rows.map((row, index) => ({ personId: row.personId, amountPence: shares[index]! })).filter(row => row.amountPence > 0) }
}

/** The edit written into the plan: ordinary month snapshots, so payday and the change rows pick it up. */
export function applyPlanEdit(document: BudgetDocument, edit: PlanEdit): BudgetDocument {
  const { pot, category, item } = edit.add ?? {}
  const budget = {
    ...document.budget,
    pots: pot && !document.budget.pots.some(row => row.id === pot.id) ? [...document.budget.pots, pot] : document.budget.pots,
    categories: category && !document.budget.categories.some(row => row.id === category.id) ? [...document.budget.categories, category] : document.budget.categories,
  }
  const change = (items: BudgetItem[]) => {
    const kept = items.filter(row => !edit.remove?.includes(row.id)).map(row => {
      const pence = sum(edit.cuts.filter(cut => cut.itemId === row.id).map(cut => cut.pence))
      return pence ? cutItem(row, pence) : row
    })
    return item && !kept.some(row => row.id === item.id) ? [...kept, item] : kept
  }
  return { ...document, budget: changeBudgetThrough(budget, edit.from, edit.until, change) }
}

/**
 * Takes one apply back: only the months it wrote are restored, and a pot or category it added goes unless something
 * else uses it by now. Edits made elsewhere since stay.
 */
export function undoPlanEdit(current: BudgetDocument, before: BudgetDocument, applied: BudgetDocument): BudgetDocument {
  const snapshots = { ...current.budget.snapshots }
  for (const [month, snapshot] of Object.entries(applied.budget.snapshots)) {
    const old = before.budget.snapshots[month]
    if (snapshot === old) continue
    if (old) snapshots[month] = old
    else delete snapshots[month]
  }
  const items = [...Object.values(snapshots).flatMap(snapshot => snapshot.items), ...current.budget.importedBaseline ?? []]
  const added = <T extends { id: string }>(rows: T[], was: T[], now: T[]) => rows.filter(row => was.some(old => old.id === row.id) || !now.some(next => next.id === row.id))
  const pots = added(current.budget.pots, before.budget.pots, applied.budget.pots)
  const categories = added(current.budget.categories, before.budget.categories, applied.budget.categories)
  const usedPots = new Set(items.flatMap(item => item.destination.kind === 'pot' ? [item.destination.potId] : []))
  const usedCategories = new Set(items.map(item => item.categoryId))
  return { ...current, budget: {
    ...current.budget, snapshots,
    pots: current.budget.pots.filter(pot => pots.includes(pot) || usedPots.has(pot.id)),
    categories: current.budget.categories.filter(category => categories.includes(category) || usedCategories.has(category.id)),
  } }
}

/** What each person's planned money drops by in `from` once the edit is in. */
function givenUp(document: BudgetDocument, edit: PlanEdit): number[] {
  const planned = (source: BudgetDocument) => planFit(source, edit.from).perPerson.map(row => row.planned)
  const after = planned(applyPlanEdit(document, edit))
  return planned(document).map((pence, index) => pence - after[index]!)
}

/** The pot money goes into, and the item that puts it there: fixed amounts, each person's what they give up. */
function topUp(document: BudgetDocument, into: Into, from: string, pence: number, gives: number[]): PlanEdit['add'] {
  const adults = document.household.adults
  const shares = splitByShare(pence, gives.map(value => Math.max(value, 0)))
  const contributions = adults.map((adult, index) => ({ personId: adult.id, amountPence: shares[index]! })).filter(row => row.amountPence > 0)
  const amount = sum(shares)
  if (!amount) return undefined
  const same = (a: string, b: string) => a.trim().toLocaleLowerCase('en-GB') === b.trim().toLocaleLowerCase('en-GB')
  const existing = 'potId' in into ? document.budget.pots.find(row => row.id === into.potId)
    : document.budget.pots.find(row => row.accountId === into.newPot.accountId && same(row.name, into.newPot.name))
  const pot: BudgetPot | undefined = existing ? undefined : 'newPot' in into ? { id: crypto.randomUUID(), name: into.newPot.name.trim(), accountId: into.newPot.accountId, kind: 'savings' } : undefined
  const target = existing ?? pot
  if (!target) return undefined
  const sibling = potItems(resolveBudget(document.budget, from).items, target.id)[0]
  const savings = document.budget.categories.find(row => same(row.name, 'Savings'))
  const category = sibling || savings ? undefined : { id: crypto.randomUUID(), name: 'Savings' }
  return {
    item: { id: crypto.randomUUID(), name: existing ? `${target.name} top-up` : target.name, categoryId: sibling?.categoryId ?? savings?.id ?? category!.id, entryAmountPence: amount, amountPence: amount, frequency: 'monthly', destination: { kind: 'pot', potId: target.id }, funding: 'fixed', contributions },
    ...pot ? { pot } : {}, ...category ? { category } : {},
  }
}

function result(document: BudgetDocument, edit: PlanEdit, monthly: number, gives: number[]): CutResult {
  const before = planFit(document, edit.from)
  const after = planFit(applyPlanEdit(document, edit), edit.from)
  return {
    monthly,
    ...edit.until ? { total: monthly * monthCount(edit.from, edit.until), byDate: lastDay(edit.until) } : {},
    perPerson: before.perPerson.map((row, index) => ({ person: row.person, gives: gives[index]!, spareBefore: row.spare, spareAfter: after.perPerson[index]!.spare })),
    fitsAfter: after.fits,
    edit,
  }
}

/** If we cut…: the cuts for `months` (null: until we stop) from `from`, put into a pot. */
export function simulateCuts(document: BudgetDocument, cuts: Cut[], months: number | null, from: string, into: Into): CutResult {
  const edit: PlanEdit = { from, until: months === null ? null : shiftMonth(from, months - 1), cuts: itemCuts(resolveBudget(document.budget, from).items, cuts) }
  const gives = givenUp(document, edit)
  const add = topUp(document, into, from, sum(edit.cuts.map(cut => cut.pence)), gives)
  return result(document, { ...edit, ...add ? { add } : {} }, add?.item.amountPence ?? 0, gives)
}

/** Each person's spare in a month, never below zero. */
const spareByPerson = (document: BudgetDocument, month: string) => planFit(document, month).perPerson.map(row => Math.max(row.spare, 0))

/** `pence` from the chosen pots, by what each gets. */
function fromPots(items: BudgetItem[], pots: string[], pence: number): Array<{ potId: string; pence: number }> {
  const planned = pots.map(potId => potPlanned(items, potId))
  const shares = splitByShare(Math.min(Math.max(pence, 0), sum(planned)), planned)
  return pots.map((potId, index) => ({ potId, pence: shares[index]! })).filter(row => row.pence > 0)
}

/** We want…: whether the pot gets there by the date, and the ways to find the rest. */
export function goalSeek(document: BudgetDocument, goal: Goal): GoalResult {
  const named = (name: string) => name.trim().toLocaleLowerCase('en-GB')
  const potId = goal.newPot ? document.budget.pots.find(row => row.accountId === goal.newPot!.accountId && named(row.name) === named(goal.newPot!.name))?.id : goal.potId
  const inflowIn = (month: string) => potId ? potPlanned(resolveBudget(document.budget, month).items, potId) : 0
  const months = monthCount(goal.from, goal.by)
  const inflow = inflowIn(goal.from)
  const byThen = goal.has + sum(Array.from({ length: months }, (_, index) => inflowIn(shiftMonth(goal.from, index))))
  const shortfall = Math.max(goal.amount - byThen, 0)
  const monthly = months && shortfall ? Math.ceil(shortfall / months) : 0
  const base = { has: goal.has, inflow, byThen, shortfall, monthly }
  if (!monthly) return { ...base, options: [] }
  const spare = Math.min(sum(spareByPerson(document, goal.from)), monthly)
  const cuts = fromPots(resolveBudget(document.budget, goal.from).items, goal.pots.filter(potId => potId !== goal.potId), monthly - spare)
  const options: GoalOption[] = [
    { kind: 'spare', pence: spare, short: monthly - spare },
    { kind: 'cuts', spare, cuts, short: monthly - spare - sum(cuts.map(cut => cut.pence)) },
  ]
  if (inflow) {
    let held = goal.has
    for (let index = 0; index < 600; index++) {
      const month = shiftMonth(goal.from, index)
      held += inflowIn(month)
      if (held >= goal.amount) { options.push({ kind: 'later', by: month, monthsLater: monthNumber(month) - monthNumber(goal.by) }); break }
    }
  }
  return { ...base, options }
}

/** The edit that finds a goal's money: a top-up that ends after the goal month, funded by spare (and cuts). */
export function goalEdit(document: BudgetDocument, goal: Goal, kind: 'spare' | 'cuts'): CutResult {
  const option = goalSeek(document, goal).options.find(row => row.kind === kind)
  const spare = !option || option.kind === 'later' ? 0 : option.kind === 'spare' ? option.pence : option.spare
  const edit: PlanEdit = { from: goal.from, until: goal.by, cuts: option?.kind === 'cuts' ? itemCuts(resolveBudget(document.budget, goal.from).items, option.cuts) : [] }
  const fromSpare = splitByShare(spare, spareByPerson(document, goal.from))
  const gives = givenUp(document, edit).map((pence, index) => pence + fromSpare[index]!)
  const add = topUp(document, goal.newPot ? { newPot: goal.newPot } : { potId: goal.potId }, goal.from, spare + sum(edit.cuts.map(cut => cut.pence)), gives)
  return result(document, { ...edit, ...add ? { add } : {} }, add?.item.amountPence ?? 0, gives)
}

/** Make <Month> fit: drop the biggest new item and find the rest, or find it all across the pots. */
export function fitOptions(document: BudgetDocument, month: string, want: number, pots: string[]): FitOption[] {
  const items = resolveBudget(document.budget, month).items
  const added = planChanges(document, shiftMonth(month, -1), month).items.flatMap(change => change.kind === 'added' ? [change.item] : [])
  const biggest = added.sort((a, b) => b.amountPence - a.amountPence)[0]
  return [
    ...biggest ? [{ kind: 'undo' as const, itemId: biggest.id, name: biggest.name, pence: biggest.amountPence, cuts: fromPots(items.filter(item => item.id !== biggest.id), pots, want - biggest.amountPence) }] : [],
    { kind: 'spread', cuts: fromPots(items, pots, want) },
  ]
}

/** The edit that makes a month fit, from that month on: items dropped and pots cut. */
export function fitEdit(document: BudgetDocument, month: string, cuts: Cut[], remove: string[] = []): CutResult {
  const items = resolveBudget(document.budget, month).items
  const edit: PlanEdit = { from: month, until: null, cuts: itemCuts(items.filter(item => !remove.includes(item.id)), cuts), ...remove.length ? { remove } : {} }
  const monthly = sum(edit.cuts.map(cut => cut.pence)) + sum(items.filter(item => remove.includes(item.id)).map(item => item.amountPence))
  return result(document, edit, monthly, givenUp(document, edit))
}
