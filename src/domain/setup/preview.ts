import type { AccountData } from '../accountData'
import { shortAccountLabels } from '../accountNames'
import { isoTime } from '../bankMoveNames'
import { applyBank } from '../bankRecords'
import type { BudgetDocument } from '../budgetDocument'
import { cardTracker, monthOf, shiftMonth } from '../cardTracker'
import { extraSteps } from '../liveOn'
import { monthPaydayPlans } from '../monthStages'
import { mainPotOf, type BudgetPot } from '../monthlyBudget'
import { arrivalDate } from '../payConfirmation'
import { HOUSEHOLD } from '../personTransfers'
import { checkedOf, potBalance } from '../potBalances'
import { potGroup } from '../potKinds'
import { potLeft } from '../potLeft'
import { providerFor } from '../providers'
import { paydayMonths } from '../sectionsModel'
import { setAsideCheck } from '../setAsideCheck'
import { paydaySteps, stepStatus } from '../transferTicks'
import { bankOf, findCardMoney, findPayday, groupPayday, hubName, plainName, potName, type Claim, type Compared, type Conflict, type Scene } from './conflicts'
import { money, moved } from './facts'
import { matchPots, type Matching } from './matching'
import { answersFrom, dataAfter, moveId, withAddedPots, type Agreed, type SetupAnswers, type SetupData, type SetupDraft } from './setupData'

/**
 * What setup would do with the answers so far. The preview is `applyBank` run on exactly what the server will hold after
 * Finish, so what's shown and what follows can't differ.
 */

/** A pot's figures. One that isn't there doesn't apply, or isn't known. */
export type Lines = { held?: number; out?: number; into?: number; left?: number }
export type LineKey = keyof Lines
export type PotChange = {
  potId: string
  name: string
  accountId: string
  main: boolean
  now: Lines
  after: Lines
  /** The figures to show, in order. */
  lines: Array<{ key: LineKey; label: string; now?: number; after?: number }>
  changes: boolean
  /** To move in once it's finished, when that's more than before. */
  moveIn: number
  /** Why its figures change: only what the bank or a tick shows. */
  why: string
  /** The conflict to go back to for Change answer, when it has one with a choice. One about two pots belongs to its first. */
  conflict?: string
}

export type Preview = {
  matching: Matching
  conflicts: Conflict[]
  changes: PotChange[]
  /** How many linked pots have something to look at in step 4, and how many match. */
  differ: number
  agree: number
  /** What North stops asking for: these pots' balances and the moves between them. `stillTicked` is the banks this person still ticks sends from. */
  linkedPots: number
  stillTicked: string[]
  /** What to answer before going on, by key. */
  blocks: { match: string[]; balances: string[] }
  /** To send to the server. Nothing in it is the budget's. */
  answers: SetupAnswers
  /** The budget to save first, when a bank pot is to be added. The same object when none is. */
  document: BudgetDocument
  /** The household's bank data as it will be, and the budget with it applied. */
  data: AccountData
  applied: BudgetDocument
  claims: Claim[]
  lookedBackAt: string
}

/** What's still to move into each pot for payday, once its payday has come. */
function toMoveIn(document: BudgetDocument, today: string): Map<string, number> {
  const into = new Map<string, number>(), add = (potId: string, pence: number) => { if (pence > 0) into.set(potId, (into.get(potId) ?? 0) + pence) }
  const { live, older } = paydayMonths(document, today), adults = document.household.adults.map(adult => adult.id)
  const hasCome = (month: string, people: readonly string[]) => people.some(id => { const date = arrivalDate(document, month, id); return !!date && date <= today })
  for (const month of [shiftMonth(live.month, -1), live.month, shiftMonth(live.month, 1)]) {
    const asked = new Set(older.filter(row => row.month === month).flatMap(row => row.steps.map(step => step.id)))
    for (const step of paydaySteps(monthPaydayPlans(document, month).plans)) {
      if (step.kind !== 'move' || !step.potId || month < live.month && !asked.has(step.key) || !hasCome(month, step.personId === HOUSEHOLD ? adults : [step.personId])) continue
      const status = stepStatus(document.ticks?.[month], step.key, step.amountPence)
      add(step.potId, status.state === 'todo' ? step.amountPence : status.differencePence)
    }
    for (const id of adults) for (const step of extraSteps(document, month, id, today)) if (step.kind === 'move' && step.potId && !step.back) add(step.potId, step.amountPence)
  }
  const card = cardTracker(document).cards.find(row => row.setAside), check = card && setAsideCheck(document, card.id, today)
  if (check && (check.gapPence ?? 0) < 0) add(check.potId, -check.gapPence!)
  return into
}

function linesOf(document: BudgetDocument, pots: readonly BudgetPot[], today: string): Map<string, Lines> {
  const into = toMoveIn(document, today)
  return new Map(pots.map(pot => {
    const balance = potBalance(document, pot.id, today), tracked = potGroup(document, pot.id) === 'tracked'
    return [pot.id, {
      ...balance.balancePence === undefined ? {} : { held: balance.balancePence }, ...balance.setAside || !balance.waitingPence ? {} : { out: balance.waitingPence },
      ...into.has(pot.id) ? { into: into.get(pot.id)! } : {}, ...tracked ? { left: potLeft(document, pot.id, monthOf(today), today).leftPence } : {},
    }]
  }))
}

const KEYS: LineKey[] = ['held', 'out', 'into', 'left']
/** Two figures as they're shown: nothing to move is £0.00 beside an amount. */
const beside = (key: LineKey, now: Lines, after: Lines): [number | undefined, number | undefined] =>
  key === 'held' || key === 'left' ? [now[key], after[key]] : now[key] === undefined && after[key] === undefined ? [undefined, undefined] : [now[key] ?? 0, after[key] ?? 0]
/** Left always shows, because it's what can be spent. When it changes, what's to move shows too, so the sum adds up. */
function shownLines(now: Lines, after: Lines, main: boolean, card: string): PotChange['lines'] {
  const differs = (key: LineKey) => { const [a, b] = beside(key, now, after); return a !== b }
  const labels: Record<LineKey, string> = { held: main ? 'Main balance' : 'In the pot', out: `To move to ${card}`, into: 'To move in', left: 'Left' }
  return KEYS.flatMap(key => {
    const [was, is] = beside(key, now, after)
    if (was === undefined && is === undefined || !(differs(key) || key === 'left' || key === 'out' && differs('left'))) return []
    return [{ key, label: labels[key], ...was === undefined ? {} : { now: was }, ...is === undefined ? {} : { after: is } }]
  })
}
const sameLines = (a: Lines, b: Lines) => KEYS.every(key => { const [was, is] = beside(key, a, b); return was === is })

const ADDED = 'Added to North'
/** Every reason as one sentence. One that ends in "North can’t tell why." comes last. */
const joinWhy = (parts: readonly string[]) => { const said = [...new Set(parts)].filter(Boolean), isEnd = (part: string) => part.endsWith('.'); return [...said.filter(part => !isEnd(part)), ...said.filter(isEnd)].join(', and ') }

/** Everything the steps show, and what Finish sends, from the budget as it is now. */
export function previewSetup(saved: BudgetDocument, setup: SetupData, draft: SetupDraft, today: string): Preview {
  const matching = matchPots(saved, setup, draft), document = withAddedPots(saved, matching.added), { links } = matching
  const card = cardTracker(document).cards.find(row => row.setAside), potId = card?.setAside?.potId
  const hubLink = links.find(link => link.potId === potId && link.kind === 'pot'), isLinkedBefore = !!potId && setup.existing.links.some(link => link.potId === potId)
  const scene: Scene = { document, setup, draft, today, links, ...potId && (hubLink || isLinkedBefore) ? { hub: potId } : {}, hubIsNew: !!hubLink }

  // ——— What there is to agree ———
  const none: Agreed = { accepted: new Map(), uncounted: [], movedBefore: new Map() }
  const payday = findPayday(scene, applyBank(document, dataAfter(setup, links, none), today)), cardMoney = findCardMoney(scene, payday.agreed)
  const agreed = cardMoney.agreed
  const gapOf = (budget: BudgetDocument) => card && scene.hub ? setAsideCheck(budget, card.id, today)?.gapPence ?? 0 : 0
  const unheld = applyBank(document, dataAfter(setup, links, agreed), today), gap = gapOf(unheld)
  // More than its purchases need is held in the set-aside pot for later ones, so it's never called extra.
  const held = scene.hubIsNew && gap > 0 ? gap : 0
  if (held) agreed.heldAtStart = { potId: scene.hub!, pence: held }
  const data = dataAfter(setup, links, agreed), applied = held ? applyBank(document, data, today) : unheld

  // ——— Before and after ———
  const before = applyBank(document, setup.existing, today), added = new Set(matching.added.map(pot => pot.id)), linked = new Set(links.map(link => link.potId))
  // One that's being added has no figures yet.
  const nowLines = new Map([...linesOf(before, document.budget.pots, today)].map(([id, lines]): [string, Lines] => [id, added.has(id) ? {} : lines])), afterLines = linesOf(applied, document.budget.pots, today)
  const claims = [...payday.claims, ...cardMoney.claims], conflicts = [...groupPayday(scene, payday), ...cardMoney.conflicts]
  const countsFrom = isoTime(setup.lookedBackAt), sourceOf = new Map(links.map(link => [link.potId, link]))
  const checkedAt = (id: string) => checkedOf(before, id)?.at ?? ''
  const why = new Map<string, string[]>(), say = (id: string, text: string) => why.set(id, [...why.get(id) ?? [], text])
  const cardName = potId ? potName(scene, potId) : ''
  for (const pot of document.budget.pots) {
    const link = sourceOf.get(pot.id)
    if (!link) continue
    // Moved since the refresh began: these count by themselves, and are what the bank showed last.
    for (const move of setup.moves.filter(row => row.sourcePotId === link.sourceId && isoTime(row.at) >= countsFrom)) claims.push({ potId: pot.id, pence: move.pence, at: move.at, why: moved(move, bankOf(scene, pot.id), today), moves: [moveId(move)] })
    const now = nowLines.get(pot.id)!, after = afterLines.get(pot.id)!, bank = bankOf(scene, pot.id)
    const mine = claims.filter(row => row.potId === pot.id)
    for (const row of mine) say(pot.id, row.why)
    if (added.has(pot.id)) { say(pot.id, ADDED); continue }
    if (now.held === undefined) { if (pot.id !== scene.hub) say(pot.id, `${bank}’s balance, which North didn’t have`) }
    const diff = now.held === undefined ? 0 : after.held! - now.held
    // The card's own money is worked out from when it last left North's records. Everything else, from the pot's last check.
    const isCards = (row: Claim) => cardMoney.claims.includes(row)
    const rest = diff - mine.filter(row => isCards(row) || isoTime(row.at) > checkedAt(pot.id)).reduce((sum, row) => sum + row.pence, 0)
    if (pot.id === scene.hub) { noteCard(rest, diff, now); continue }
    if (!rest) continue
    const claimed = new Set(mine.flatMap(row => row.moves))
    const others = setup.moves.filter(row => row.sourcePotId === link.sourceId && isoTime(row.at) > checkedAt(pot.id) && !claimed.has(moveId(row)))
    const one = others.filter(row => row.pence === rest), facts = one.length === 1 ? one : others.length < 4 && others.reduce((sum, row) => sum + row.pence, 0) === rest ? others : []
    const amount = `${bank} shows ${money(rest)} ${mine.length ? rest < 0 ? 'less than that' : 'more than that' : rest < 0 ? 'less' : 'more'}`
    const reason = facts.length ? facts.map(row => moved(row, bank, today)).join(', and ') : ''
    if (facts.length) say(pot.id, reason)
    else say(pot.id, `${amount}. North can’t tell why.`)
    const left = after.left !== undefined && now.left !== undefined && after.left !== now.left ? `, so ${money(after.left)} is left to spend, not ${after.left < 0 || now.left < 0 ? signed(now.left) : money(now.left)}` : ''
    conflicts.push({ key: `unexplained:${pot.id}:${diff}`, kind: 'unexplained', potIds: [pot.id], title: pot.name, accountId: pot.accountId, must: false, rows: [], say: facts.length ? `${amount}. ${reason}.` : `${amount}. North can’t tell why.`, options: [], note: `North will use ${bank}’s balance${left}.` })
  }

  /** What the set-aside pot holds that nothing explains, or is short by. */
  function noteCard(rest: number, diff: number, now: Lines) {
    const hub = scene.hub!, bank = bankOf(scene, hub), about = { potIds: [hub], title: potName(scene, hub), accountId: document.budget.pots.find(pot => pot.id === hub)!.accountId, must: false, rows: [], options: [] }
    const tracker = cardTracker(applied), names = new Map(document.household.adults.map(adult => [adult.id, adult.name]))
    const shows = now.held === undefined ? `${bank} shows ${money(afterLines.get(hub)!.held!)}` : diff ? `${bank} shows ${money(diff)} ${diff < 0 ? 'less' : 'more'}` : ''
    // Money answered as something else is in its own question.
    const other = new Set(cardMoney.conflicts.filter(row => row.kind === 'card-money' && row.answer !== 'yes').map(row => row.key)), mineHere = cardMoney.claims.filter(row => row.potId === hub)
    const sum = (rows: readonly Claim[]) => rows.reduce((pence, row) => pence + row.pence, 0)
    const facts = mineHere.filter(row => !row.key), inside = [...new Set(facts.map(row => row.why))]
    const people = setAsideCheck(applied, card!.id, today)?.waitingForTick ?? []
    if (scene.hubIsNew && gap < 0) {
      conflicts.push({ ...about, key: `card-short:${gap}:${diff}`, kind: 'card-short', say: `${bank} shows ${money(gap)} less than this pot’s purchases need. North can’t tell why.`, note: `The pot is ${money(gap)} short, so North will ask you to move that in.` })
      say(hub, `${bank} shows ${money(gap)} less than its purchases need`)
      return
    }
    if (!held && !people.length) {
      if (rest) {
        say(hub, `${shows || bank}. North can’t tell why.`)
        conflicts.push({ ...about, key: `unexplained:${hub}:${diff}`, kind: 'unexplained', say: `${shows}. North can’t tell why.`, note: `North will use ${bank}’s balance.` })
      } else if (facts.length && diff) conflicts.push({ ...about, key: `card-main:${diff}`, kind: 'card-main', say: `${shows}. ${inside.join(', and ')}.`, note: `North will use ${bank}’s balance.` })
      return
    }
    // Held money covers the main balance's purchases first, by the same rule as any that arrives with no pot named.
    const ahead = (tracker.movedAhead?.from ?? []).reduce((sum, row) => sum + row.pence, 0), counted = Math.max(0, held - ahead), waiting = held - counted
    const main = mainPotOf(document.budget, about.accountId), mainName = main ? main.name : 'the main balance'
    const unmatched = Math.max(0, held - Math.max(0, sum(mineHere.filter(row => row.isMain || row.key && other.has(row.key))))), aside = Math.min(waiting, unmatched)
    const words = [
      counted ? `North will count ${money(counted)} for ${mainName}’s purchases.` : '', aside ? `North will count the ${money(aside)} as moved ahead, waiting for purchases to be sorted.` : '',
      ...people.map(row => `${names.get(row.personId)}’s ${money(row.pence)} stays as ${names.get(row.personId)}’s.`),
    ].filter(Boolean)
    if (words.length) conflicts.push({
      ...about, key: `card-extra:${held}:${people.map(row => `${row.personId} ${row.pence}`).join()}:${diff}`, kind: 'card-extra', note: words.join(' '),
      say: [shows && `${shows}.`, inside.length ? `${inside.join(', and ')}.` : '', unmatched ? `North can’t match ${inside.length || other.size ? 'the other ' : 'the '}${money(unmatched)} to a purchase.` : ''].filter(Boolean).join(' '),
    })
    if (waiting) say(hub, `${money(waiting)} is waiting for purchases to be sorted`)
    if (counted && main) { say(hub, `${money(counted)} counts for ${mainName}’s purchases`); if (linked.has(main.id)) say(main.id, `${money(counted)} in ${hubName(scene)} counts for its purchases`) }
  }

  const changes = document.budget.pots.flatMap((pot): PotChange[] => {
    const now = nowLines.get(pot.id)!, after = afterLines.get(pot.id)!, changed = !sameLines(now, after)
    if (!linked.has(pot.id) && !changed) return []
    const conflict = conflicts.find(row => row.options.length && (row.covers ? row.potIds.includes(pot.id) : row.potIds[0] === pot.id)), lines = shownLines(now, after, !!pot.main, cardName)
    return [{ potId: pot.id, name: pot.name, accountId: pot.accountId, main: !!pot.main, now, after, lines, changes: changed, moveIn: (after.into ?? 0) > (now.into ?? 0) ? after.into! : 0, why: changed ? joinWhy([...added.has(pot.id) ? [ADDED] : [], ...why.get(pot.id) ?? []]) || follows(pot, now, after) : '', ...conflict ? { conflict: conflict.key } : {} }]
  })

  function follows(pot: BudgetPot, now: Lines, after: Lines): string {
    if (!linked.has(pot.id)) return 'Follows the pots above'
    const bank = bankOf(scene, pot.id)
    return after.left !== now.left && after.held !== undefined ? `${bank} shows ${money(after.held)} in it${after.out ? `, with ${money(after.out)} to move to the ${cardName} pot` : ''}` : `Follows ${bank}`
  }

  const compared = (id: string, many: boolean): Compared => {
    const now = nowLines.get(id)?.held, main = document.budget.pots.find(pot => pot.id === id)?.main
    return { potId: id, label: many ? plainName(scene, id) : main ? 'Main balance' : 'In the pot', ...now === undefined ? {} : { north: now }, bank: afterLines.get(id)?.held ?? 0 }
  }
  const withRows = conflicts.map((row): Conflict => ({ ...row, rows: row.potIds.map(id => ({ ...compared(id, row.potIds.length > 1), ...row.kind === 'card-money' ? { label: `In ${plainName(scene, id)}` } : {} })) }))
  const looked = new Set([...withRows.flatMap(row => row.potIds), ...changes.filter(row => row.changes).map(row => row.potId)])
  const steps = paydaySteps(monthPaydayPlans(document, paydayMonths(applied, today).live.month).plans)
  const read = new Set([...setup.existing.links, ...links].map(link => document.budget.pots.find(pot => pot.id === link.potId)?.accountId))
  return {
    matching, document, conflicts: inOrder(withRows, document), changes, linkedPots: linked.size, differ: [...linked].filter(id => looked.has(id)).length, agree: [...linked].filter(id => !looked.has(id)).length,
    stillTicked: [...new Set(steps.flatMap(step => step.kind === 'fund' && step.personId === setup.adultId && step.from && !read.has(step.from) ? [bankLabel(document, step.from)] : []))],
    blocks: { match: matching.blocks, balances: withRows.filter(row => row.must && !row.answer).map(row => row.key) },
    answers: answersFrom(setup, links, agreed), data, applied, claims, lookedBackAt: setup.lookedBackAt,
  }
}

const signed = (pence: number) => `${pence < 0 ? '−' : ''}${money(pence)}`
const bankLabel = (document: BudgetDocument, accountId: string) => {
  const account = document.budget.accounts.find(row => row.id === accountId), provider = account?.provider?.trim()
  return provider ? providerFor(provider).name : shortAccountLabels(document.budget.accounts, document.household.adults).get(accountId) ?? ''
}

/** What only the person can say comes first, then what North suggests, then what has nothing to choose. A pot's come together. */
export type ConflictSection = 'to-answer' | 'suggested' | 'nothing-to-choose'
export const sectionOf = (conflict: Pick<Conflict, 'options'>): ConflictSection => !conflict.options.length ? 'nothing-to-choose' : conflict.options.some(option => option.suggested) ? 'suggested' : 'to-answer'
const SECTIONS: ConflictSection[] = ['to-answer', 'suggested', 'nothing-to-choose']
function inOrder(conflicts: readonly Conflict[], document: BudgetDocument): Conflict[] {
  const place = new Map(document.budget.pots.map((pot, index) => [pot.id, index]))
  return [...conflicts].sort((a, b) => SECTIONS.indexOf(sectionOf(a)) - SECTIONS.indexOf(sectionOf(b)) || (place.get(a.potIds[0]!) ?? 0) - (place.get(b.potIds[0]!) ?? 0))
}
