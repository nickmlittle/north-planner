import type { BudgetDocument } from './budgetDocument'
import { extraKey, extraMove, extraParts, extraSign } from './extraKeys'
import { liveOn, liveOnRules, payLandsIn, setLiveOn, type BudgetPot, type IncomeGoal } from './monthlyBudget'
import { confirmPay, payState } from './payConfirmation'
import { checkPotBalance, potBalance } from './potBalances'
import { usedOutsidePay } from './potRemoval'
import { ownTick, setStepTick, type StepTick } from './transferTicks'
import { sameValue } from './undo'

export { liveOn, setLiveOn, type LiveOnRule } from './monthlyBudget'

/**
 * Living on a set amount. The plan counts only that amount as pay, so nothing here changes the split, a planned move or
 * what's spare. It works out where the rest of what came in goes: living money first, then a goal until it's saved, then
 * one pot, which also makes pay up when less comes in. Pure. Nothing adds the extra up except a send between two banks.
 */

type Saved = Pick<BudgetDocument, 'budget' | 'card' | 'ticks' | 'payConfirmations'>

export type WhereItGoes = {
  goalPence: number
  /** Paydays the goal still needs after this one. */
  goalAfter: number
  restPence: number
  /** Out of the pot for the rest, to make pay up. */
  topUpPence: number
  /** What that pot can't make up, as far as North knows what it holds. */
  shortPence: number
  /** The goal isn't saved yet and gets nothing this time. */
  goalMissed: boolean
  /** What already went to pots the setting no longer names; less than £0 came out. */
  others?: Array<{ potId: string; pence: number }>
}

const ticked = (document: Saved, month: string, key: string) => document.ticks?.[month]?.[key]?.amountPence ?? 0

/** What went to a goal in the months since it was set, leaving out `except`. */
const goalSaved = (document: Saved, personId: string, goal: Pick<IncomeGoal, 'potId' | 'from'>, except?: string) =>
  Object.keys(document.ticks ?? {}).filter(key => key >= goal.from && key !== except).reduce((sum, key) => sum + ticked(document, key, extraKey.goal(personId, goal.potId)), 0)

/** What a person's goal still needs, with every move made so far: 0 once it's reached. */
export function goalLeft(document: Saved, personId: string, month: string): number | undefined {
  const goal = liveOn(document.budget, personId, month)?.goal
  return goal && Math.max(0, goal.leftPence - goalSaved(document, personId, goal))
}

/** What has moved for a month's pay, by where it went, including pots and accounts the rule no longer names. */
function movedIn(document: Saved, month: string, personId: string) {
  const goals = new Map<string, number>(), rests = new Map<string, number>(), sends = new Map<string, number>()
  let toppedUpAt = '', partMade = false
  for (const [key, tick] of Object.entries(document.ticks?.[month] ?? {})) {
    const move = extraMove(key, personId)
    if (!move) continue
    const { kind, id } = move, into = kind === 'goal' ? goals : kind === 'rest' || kind === 'topUp' ? rests : sends
    into.set(id, (into.get(id) ?? 0) + (kind === 'topUp' || kind === 'back' ? -1 : 1) * tick.amountPence)
    if (kind === 'topUp' && tick.at > toppedUpAt) toppedUpAt = tick.at
    if (kind === 'topUp' && tick.partMade) partMade = true
  }
  return { goals, rests, sends, toppedUpAt, partMade, any: goals.size + rests.size + sends.size > 0 }
}
const total = (map: ReadonlyMap<string, number>) => [...map.values()].reduce((sum, pence) => sum + pence, 0)

/** What the pot for the rest held before a month's own moves, leaving out what later paydays put in. */
function heldBefore(document: Saved, month: string, potId: string, today: string): number | undefined {
  const balance = potBalance(document, potId, today).balancePence
  if (balance === undefined) return undefined
  const moved = (steps: Record<string, StepTick>) => Object.entries(steps).reduce((sum, [key, tick]) => sum + extraSign(key, potId) * tick.amountPence, 0)
  return Math.max(0, Object.entries(document.ticks ?? {}).reduce((sum, [key, steps]) => key < month ? sum : sum - (key === month ? moved(steps) : Math.max(0, moved(steps))), balance))
}

/**
 * What each pot should have had once `camePence` is moved: pots by id, less than £0 for one that makes pay up. What's
 * moved already adds up to the right amount, whichever pots it went to, leaves everything as it is: changing the goal, or
 * the pot for the rest, starts with the next payday.
 */
function allot(document: Saved, month: string, personId: string, camePence: number, today: string, held: typeof heldBefore | null = heldBefore) {
  const rule = liveOn(document.budget, personId, month)
  if (!rule) return undefined
  const above = camePence - rule.liveOnPence, moved = movedIn(document, month, personId)
  const goal = rule.goal && rule.goal.from <= month ? rule.goal : undefined
  // Only what was moved counts as saved, so a payday that was too low, or a move not made, is caught up later. Later
  // paydays count too: a move made late never saves more than the goal.
  const left = goal ? Math.max(0, goal.leftPence - goalSaved(document, personId, goal, month)) : 0
  const goals = new Map(moved.goals), rests = new Map(moved.rests)
  if (total(goals) + total(rests) === above) return { rule, goal, left, goals, rests, moved, shortPence: 0 }
  // A goal move already made stays made: the pot for the rest makes up for it. One goal gets something each payday.
  if (goal && ![...goals.keys()].some(potId => potId !== goal.potId)) {
    const pence = Math.max(goals.get(goal.potId) ?? 0, Math.min(Math.max(0, above), goal.eachPence, left))
    if (pence) goals.set(goal.potId, pence)
  }
  const wanted = above - total(goals)
  // Money to bring back comes first from a pot that's no longer the one for the rest, where it went.
  let back = Math.max(0, total(rests) - wanted)
  for (const [potId, pence] of rests) if (potId !== rule.restPotId && pence > 0) { const take = Math.min(pence, back); rests.set(potId, pence - take); back -= take }
  const had = rests.get(rule.restPotId) ?? 0, want = wanted - (total(rests) - had)
  let rest = want
  if (want < 0) {
    rest = Math.max(want, -(held?.(document, month, rule.restPotId, today) ?? -want))
    // A top-up made since the amount was confirmed took all the pot could give, whatever it holds by now.
    const confirmed = document.payConfirmations?.[month]?.[personId]
    if (held && rest < had && !moved.partMade && confirmed?.amountPence === camePence && confirmed.at && moved.toppedUpAt > confirmed.at) rest = had
  }
  rests.set(rule.restPotId, rest)
  return { rule, goal, left, goals, rests, moved, shortPence: rest - want }
}

/**
 * What each pot still needs for a month's pay, whatever the pot for the rest holds: less than £0 is to come out of it.
 * Nothing until the amount is confirmed.
 */
export function extraNeeds(document: Saved, month: string, personId: string): Record<'goal' | 'rest', ReadonlyMap<string, number>> | undefined {
  const came = document.payConfirmations?.[month]?.[personId]?.amountPence, to = came === undefined ? undefined : allot(document, month, personId, came, '', null)
  if (!to) return undefined
  const left = (wanted: ReadonlyMap<string, number>, had: ReadonlyMap<string, number>) => new Map([...wanted].map(([potId, pence]) => [potId, pence - (had.get(potId) ?? 0)]))
  return { goal: left(to.goals, to.moved.goals), rest: left(to.rests, to.moved.rests) }
}

/** Where `camePence` goes. */
export function whereItGoes(document: Saved, month: string, personId: string, camePence: number, today: string): WhereItGoes | undefined {
  const to = allot(document, month, personId, camePence, today)
  if (!to) return undefined
  const { rule, goal, left } = to, goalPence = goal && to.goals.get(goal.potId) || 0, rest = to.rests.get(rule.restPotId) ?? 0
  const others = [...[...to.goals].filter(([potId]) => potId !== goal?.potId), ...[...to.rests].filter(([potId]) => potId !== rule.restPotId)].flatMap(([potId, pence]) => pence ? [{ potId, pence }] : [])
  return {
    goalPence, goalAfter: goal ? Math.ceil(Math.max(0, left - goalPence) / goal.eachPence) : 0,
    restPence: Math.max(0, rest), topUpPence: Math.max(0, -rest), shortPence: to.shortPence, goalMissed: left > 0 && !goalPence, ...others.length ? { others } : {},
  }
}

/** Where a month's pay landed: as it was once any of its moves is made, else where it lands now. */
export const cameInto = (document: Saved, month: string, personId: string): string | null =>
  movedIn(document, month, personId).any && document.payConfirmations?.[month]?.[personId]?.landsInAccountId || payLandsIn(document.budget, personId, month)

/** Confirm a month's pay with what came in, and where. */
export function confirmCame(document: BudgetDocument, month: string, personId: string, now: Date, by: string, camePence: number): BudgetDocument {
  const lands = cameInto(document, month, personId), next = confirmPay(document, month, personId, now, by, camePence), people = next.payConfirmations![month]!
  return lands ? { ...next, payConfirmations: { ...next.payConfirmations, [month]: { ...people, [personId]: { ...people[personId], landsInAccountId: lands } } } } : next
}

/** One move. With `amountPence` it's still to make, and `recordPence` is what its tick then says; `sentPence` already went. */
export type ExtraStep = {
  key: string
  kind: 'send' | 'move'
  /** Out of the pot, or back to where the pay lands. */
  back: boolean
  /** The account that holds the pots. */
  accountId: string
  potId?: string
  amountPence: number
  recordPence: number
  sentPence?: number
  /** Made, with nothing more to move. */
  done?: StepTick
}

/**
 * The moves for a month's pay once its amount is confirmed, in the order they're made: a send to each account that holds
 * a pot, then each pot; money coming back leaves the pot first. A corrected amount asks only for the difference from what's
 * ticked. With the amount undone, what's ticked is still listed and nothing is asked for.
 */
export function extraSteps(document: Saved, month: string, personId: string, today: string): ExtraStep[] {
  const rule = liveOn(document.budget, personId, month)
  if (!rule) return []
  const came = document.payConfirmations?.[month]?.[personId]?.amountPence, moved = movedIn(document, month, personId)
  const to = came === undefined ? undefined : allot(document, month, personId, came, today)!
  const accountOf = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.accountId
  const pots = [
    ...[...new Set([...rule.goal ? [rule.goal.potId] : [], ...moved.goals.keys()])].map(potId => ({ potId, out: extraKey.goal(personId, potId), back: undefined, had: moved.goals.get(potId) ?? 0, wanted: (to?.goals ?? moved.goals).get(potId) ?? 0 })),
    ...[...new Set([...moved.rests.keys(), rule.restPotId])].map(potId => ({ potId, out: extraKey.rest(personId, potId), back: extraKey.topUp(personId, potId), had: moved.rests.get(potId) ?? 0, wanted: (to?.rests ?? moved.rests).get(potId) ?? 0 })),
  ].flatMap(pot => { const accountId = accountOf(pot.potId); return accountId ? [{ ...pot, accountId }] : [] })
  /** The steps for one place money goes: what's to move is the difference from what's ticked, either way. */
  const between = (place: Pick<ExtraStep, 'kind' | 'accountId' | 'potId'>, keys: { out: string; back?: string }, due: number): ExtraStep[] =>
    [{ key: keys.out, back: false, pence: Math.max(0, due) }, ...keys.back ? [{ key: keys.back, back: true, pence: Math.max(0, -due) }] : []].flatMap(({ key, back, pence }) => {
      const tick = document.ticks?.[month]?.[key]
      if (!pence && !tick) return []
      return [{ key, kind: place.kind, back, accountId: place.accountId, ...place.potId ? { potId: place.potId } : {}, amountPence: pence, recordPence: (tick?.amountPence ?? 0) + pence, ...tick ? pence ? { sentPence: tick.amountPence } : { done: tick } : {} }]
    })
  const lands = cameInto(document, month, personId), sum = (rows: Array<{ wanted: number }>) => rows.reduce((pence, row) => pence + row.wanted, 0)
  const accounts = [...new Set([...pots.map(pot => pot.accountId), ...moved.sends.keys()])].filter(accountId => accountId !== lands || moved.sends.has(accountId))
    .map(accountId => ({ accountId, had: moved.sends.get(accountId) ?? 0, wanted: accountId === lands ? 0 : sum(pots.filter(pot => pot.accountId === accountId)) }))
  // Everything went where it should: a pot that has moved to another account since doesn't send it again.
  const settled = !to || pots.every(pot => pot.wanted === pot.had) && [sum(pots), sum(accounts)].includes(total(moved.sends))
  const sends = accounts.flatMap(({ accountId, had, wanted }) => between({ kind: 'send', accountId }, { out: extraKey.out(personId, accountId), back: extraKey.back(personId, accountId) }, settled ? 0 : wanted - had))
  const moves = pots.flatMap(pot => between({ kind: 'move', accountId: pot.accountId, potId: pot.potId }, pot, to ? pot.wanted - pot.had : 0))
  return [...sends.filter(step => !step.back), ...moves.filter(step => !step.back), ...moves.filter(step => step.back), ...sends.filter(step => step.back)]
}

/** Tick one of those moves, keeping when each part of it went. */
export function tickExtra(document: BudgetDocument, month: string, step: Pick<ExtraStep, 'key' | 'recordPence'>, now: Date, by: string): BudgetDocument {
  const before = document.ticks?.[month]?.[step.key], next = setStepTick(document, month, step.key, step.recordPence, now, by)
  return before ? restoreExtra(next, month, step.key, { ...next.ticks![month]![step.key]!, earlier: extraParts(before).map(part => ({ amountPence: part.pence, at: part.at })) }) : next
}

/** Put a move's tick back as it was, or take it off. */
export const restoreExtra = (document: BudgetDocument, month: string, key: string, before: StepTick | undefined): BudgetDocument => {
  const tick = ownTick(before)
  return tick ? { ...document, ticks: { ...document.ticks, [month]: { ...document.ticks?.[month], [key]: tick } } } : setStepTick(document, month, key, null)
}

/**
 * What a month's pay still needs from someone living on a set amount, before their usual moves: how much came in, once
 * the pay is due or confirmed, then any moves not made. Exactly the set amount needs none.
 */
export function payInNeeds(document: BudgetDocument, month: string, personId: string, today: string): 'amount' | 'moves' | undefined {
  if (!liveOn(document.budget, personId, month)) return undefined
  if (document.payConfirmations?.[month]?.[personId]?.amountPence === undefined) return payState(document, month, personId, today) === 'not-due' ? undefined : 'amount'
  return extraSteps(document, month, personId, today).some(step => step.amountPence > 0) ? 'moves' : undefined
}

/** What the income form says: the pots, which can be new, and what's left to save as it stands today. */
export type LiveOnChoice = { rest: { pot: BudgetPot; heldPence?: number }; goal?: { pot: BudgetPot; leftPence: number; eachPence: number } }

/**
 * Live on the pay the plan counts from a month on, as chosen, or `null` to stop. A goal that carries on keeps the month it
 * started from and what has gone to it, so saving the form again changes nothing.
 */
export function saveLiveOn(document: BudgetDocument, month: string, personId: string, choice: LiveOnChoice | null, now: Date): BudgetDocument {
  const have = liveOn(document.budget, personId, month)
  if (!choice) return have ? { ...document, budget: setLiveOn(document.budget, month, personId, null) } : document
  const added = [choice.rest.pot, ...choice.goal ? [choice.goal.pot] : []].filter(pot => !document.budget.pots.some(row => row.id === pot.id))
  let goal: IncomeGoal | undefined
  if (choice.goal) {
    const { pot, leftPence, eachPence } = choice.goal, from = have?.goal?.potId === pot.id ? have.goal.from : month
    goal = { potId: pot.id, leftPence: leftPence + goalSaved(document, personId, { potId: pot.id, from }), eachPence, from }
  }
  const rule = { restPotId: choice.rest.pot.id, ...goal ? { goal } : {} }
  const budget = added.length ? { ...document.budget, pots: [...document.budget.pots, ...added] } : document.budget
  const same = !added.length && have && have.restPotId === rule.restPotId && sameValue(have.goal, goal)
  const next = same ? document : { ...document, budget: setLiveOn(budget, month, personId, rule) }
  return choice.rest.heldPence === undefined ? next : checkPotBalance(next, rule.restPotId, choice.rest.heldPence, now)
}

/** Pots a live-on amount names, in any month, or once sent money to, that nothing else uses: they stay off Home, Spending and Plan. */
export function onlyExtraPots(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks' | 'scenarios'>): Set<string> {
  const named = new Set(liveOnRules(document.budget).flatMap(rule => [rule.restPotId, ...rule.goal ? [rule.goal.potId] : []]))
  for (const steps of Object.values(document.ticks ?? {})) for (const key of Object.keys(steps)) for (const { id } of document.budget.pots) if (extraSign(key, id)) named.add(id)
  return new Set([...named].filter(potId => !document.budget.pots.find(pot => pot.id === potId)?.main && !usedOutsidePay(document, potId)))
}
