import type { BankMove } from '../accountData'
import { accountOwnerLabel } from '../accountNames'
import { setAsideSource } from '../bankAllocation'
import { isoTime, nameMoves } from '../bankMoveNames'
import type { MoveAnswer } from '../bankMoveAnswers'
import { paydayWindows, type PaydayStepWindow } from '../bankPayday'
import { applyBank, isFromBank } from '../bankRecords'
import type { BudgetDocument } from '../budgetDocument'
import { providerFor } from '../providers'
import { loopMoveRows } from '../cardLoop'
import { SETTLE_PAY_KEY } from '../cardStatements'
import { cardTracker, destinationKey, localDate, monthOf, parseStatementKey, shiftMonth } from '../cardTracker'
import { frontedRows, paidBackBy } from '../fronts'
import { extraSteps } from '../liveOn'
import { potFirst, type BudgetDestination } from '../monthlyBudget'
import { checkedOf } from '../potBalances'
import { paydayMonths } from '../sectionsModel'
import { accountOf } from '../setAside'
import { setAsideCheck } from '../setAsideCheck'
import type { StepTick } from '../transferTicks'
import { list } from '../../formatting/list'
import { monthName } from '../../formatting/month'
import { dayOf, money, onDays, wentIn } from './facts'
import type { Option } from './matching'
import { dataAfter, dataThroughout, moveId, nothingAgreed, type Agreed, type SetupData, type SetupDraft, type SetupLink } from './setupData'

/**
 * What a budget and the bank disagree about when pots are linked: one finder for each kind. Each finds its conflicts and says
 * what every answer would agree. Nothing here works out a balance: `preview.ts` runs the money rules on what was agreed.
 */

export type ConflictKind = 'payday' | 'payday-part' | 'ticked' | 'card-money' | 'card-bill' | 'card-main' | 'card-extra' | 'card-short' | 'unexplained'
/** One figure North and the bank each have. */
export type Compared = { potId: string; label: string; north?: number; bank: number }
export type Conflict = {
  key: string
  kind: ConflictKind
  potIds: string[]
  title: string
  /** Where it is, when that's one account. */
  accountId?: string
  /** Finish waits for it. */
  must: boolean
  rows: Compared[]
  say: string
  /** The answers that fit. With only one, there are none and `note` says what North will do. */
  options: Option[]
  /** The answer that counts now: what was given, or else what's suggested. */
  answer?: string
  note?: string
  /** Several alike, answered together: their keys. They can be answered one at a time instead. */
  covers?: string[]
}

/** What the bank or a saved tick shows happened to a pot, and in which words. `pence` is what it explains of the pot's difference. */
export type Claim = { potId: string; pence: number; why: string; at: string; key?: string; moves: string[]; /** Into the set-aside pot from its own account's main balance. */ isMain?: true }

/** `payday` has the facts behind each payday question that can be answered with others like it. */
export type Found = { conflicts: Conflict[]; claims: Claim[]; agreed: Agreed; payday?: Map<string, { month: string; moves: BankMove[] }> }

export type Scene = {
  document: BudgetDocument
  setup: SetupData
  draft: SetupDraft
  today: string
  links: SetupLink[]
  /** The card's set-aside pot, and whether this setup is what links it. */
  hub?: string
  hubIsNew: boolean
}

const isDone = (tick: StepTick | undefined): tick is StepTick => !!tick && !isFromBank(tick)
const total = (moves: ReadonlyArray<{ pence: number }>) => moves.reduce((sum, move) => sum + move.pence, 0)
const accountIdOf = ({ document }: Scene, potId: string) => document.budget.pots.find(pot => pot.id === potId)?.accountId
export const potName = ({ document }: Pick<Scene, 'document'>, potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'Pot'
/** A pot by its name, with whose it is when another has the same one. */
export function plainName({ document }: Pick<Scene, 'document'>, potId: string): string {
  const { pots, accounts } = document.budget, name = potName({ document }, potId), account = accounts.find(row => row.id === pots.find(pot => pot.id === potId)?.accountId)
  return account && pots.filter(pot => pot.name === name).length > 1 ? `${name} · ${accountOwnerLabel(account, document.household.adults)}` : name
}
/** "the Amex pot". */
export const hubName = (scene: Scene) => `the ${potName(scene, scene.hub!)} pot`
const isBefore = (scene: Scene, at: string) => isoTime(at) < isoTime(scene.setup.lookedBackAt)

/** The answer that counts: the one given, if it still fits, or else what's suggested. */
const answerTo = (draft: SetupDraft, key: string, options: readonly Option[]): string | undefined =>
  options.find(option => option.id === draft.answers[key])?.id ?? options.find(option => option.suggested)?.id

export const bankOf = ({ setup, links }: Pick<Scene, 'setup' | 'links'>, potId: string): string =>
  providerFor(links.find(link => link.potId === potId)?.provider ?? setup.accounts[0]?.provider ?? '').name

// ——— Payday ———

/** Money that went in and straight back out isn't there, so it made no step. */
const BACK_OUT_MS = 24 * 60 * 60_000
/** A top-up recorded in North is the bank's move of the same amount within this long. */
const RECORDED_MS = 10 * 60_000

type Step = {
  window: PaydayStepWindow
  /** What the plan wants in all, and the tick made by hand before the look-back. */
  wants: number
  tick?: StepTick
  /** The bank's moves the tick was for. */
  shown: BankMove[]
  /** What the bank moved since the look-back, which counts by itself. */
  since: number
  agreed: BankMove[]
  /** North still asks for it. */
  isAsked: boolean
}
const stillWanted = ({ wants, tick, shown, since, agreed }: Step) => wants - (agreed.length ? total(shown) + total(agreed) + since : (tick?.amountPence ?? 0) + (tick ? 0 : since))

/**
 * Payday steps ticked that the bank doesn't show, and money the bank shows that nobody ticked. A tick is for the exact amount
 * if that went in. Money left over could be for a step that's open: exactly what it needs is suggested, and anything else is
 * for the person to say.
 */
export function findPayday(scene: Scene, base: BudgetDocument): Found {
  const { document, setup, draft, today, links, hub } = scene
  const agreed = nothingAgreed(), conflicts: Conflict[] = [], claims: Claim[] = [], payday = new Map<string, { month: string; moves: BankMove[] }>()
  const calendar = monthOf(today), { live, older } = paydayMonths(base, today), start = localDate(new Date(setup.since))
  const linked = links.filter(link => link.kind === 'pot' && link.potId !== hub)
  const windows = paydayWindows(document, new Set(linked.map(link => link.potId)), shiftMonth(calendar, -1), shiftMonth(calendar, 1)).filter(row => row.from <= today && row.from >= start && !row.extra?.unsaid)
  const extrasOf = new Map<string, ReturnType<typeof extraSteps>>()
  const stepFor = (window: PaydayStepWindow): Step => {
    const { month, stepKey, extra } = window, saved = document.ticks?.[month]?.[stepKey], now = base.ticks?.[month]?.[stepKey]
    const id = `${month} ${extra?.personId}`, extras = extra ? extrasOf.get(id) ?? extraSteps(base, month, extra.personId, today) : []
    if (extra) extrasOf.set(id, extras)
    const wants = extra ? (now?.amountPence ?? 0) + (extras.find(step => step.key === stepKey)?.amountPence ?? 0) : window.amountPence
    const isAsked = extra ? month >= shiftMonth(live.month, -1) : month >= live.month || older.some(row => row.month === month && row.steps.some(step => step.id === stepKey))
    return { window, wants, ...isDone(saved) ? { tick: saved } : {}, shown: [], since: now && isFromBank(now) && !isDone(saved) ? now.amountPence : 0, agreed: [], isAsked }
  }
  for (const { potId, sourceId } of linked) {
    const mine = setup.moves.filter(move => move.sourcePotId === sourceId && isBefore(scene, move.at)).sort((a, b) => isoTime(a.at).localeCompare(isoTime(b.at)))
    const cameBack = new Set<BankMove>()
    for (const into of mine) if (into.pence > 0) {
      const out = mine.find(move => move.pence === -into.pence && !cameBack.has(move) && Date.parse(move.at) >= Date.parse(into.at) && Date.parse(move.at) - Date.parse(into.at) <= BACK_OUT_MS)
      if (out) { cameBack.add(out); cameBack.add(into) }
    }
    // Money moved between pots and recorded in North is in the pot's figure already. One record is one move.
    const recorded = new Set<BankMove>()
    for (const row of cardTracker(document).potMoves ?? []) {
      if (row.to.kind !== 'pot' || row.to.potId !== potId) continue
      const apart = (move: BankMove) => Math.abs(Date.parse(move.at) - Date.parse(row.at))
      const move = mine.filter(into => into.pence === row.pence && !cameBack.has(into) && !recorded.has(into) && apart(into) <= RECORDED_MS).sort((a, b) => apart(a) - apart(b))[0]
      if (move) recorded.add(move)
    }
    const arrived = mine.filter(move => move.pence > 0 && (move.label === 'person' || move.label === 'salary-sorter') && !cameBack.has(move) && !recorded.has(move))
    const used = new Set<BankMove>()
    const free = (window: PaydayStepWindow) => arrived.filter(move => !used.has(move) && dayOf(move.at) >= window.from && dayOf(move.at) < window.before)
    const steps = windows.filter(row => row.potId === potId).map(stepFor), missing = new Set<Step>()
    const base = { potIds: [potId], title: potName(scene, potId), ...accountIdOf(scene, potId) ? { accountId: accountIdOf(scene, potId)! } : {}, rows: [] }
    /** Goes by the bank's moves for a step, in place of any tick. */
    const goByBank = (step: Step) => {
      for (const move of [...step.shown, ...step.agreed]) agreed.accepted.set(moveId(move), { kind: 'planned', month: step.window.month, stepKey: step.window.stepKey })
      if (step.tick && !agreed.uncounted.some(row => row.month === step.window.month && row.stepKey === step.window.stepKey)) agreed.uncounted.push({ potId, month: step.window.month, stepKey: step.window.stepKey })
    }
    const claim = (pence: number, at: string, why: string, key: string, moves: readonly BankMove[] = []) => claims.push({ potId, pence, at, why, key, moves: moves.map(moveId) })

    // ——— What was ticked ———
    const ticked = steps.filter(step => step.tick && step.tick.amountPence > 0 && isBefore(scene, step.tick.at))
    for (const step of ticked) {
      const { tick, window } = step, pence = tick!.amountPence
      const exact = free(window).filter(move => move.pence === pence).sort((a, b) => Math.abs(Date.parse(a.at) - Date.parse(tick!.at)) - Math.abs(Date.parse(b.at) - Date.parse(tick!.at)))[0]
      if (exact) { step.shown = [exact]; used.add(exact) }
    }
    // The last payday, and the next once its money could have moved.
    const last = new Map<string, string>()
    for (const { window } of steps) if (window.opens <= today) last.set(window.stepKey, [last.get(window.stepKey) ?? '', window.month].sort().at(-1)!)
    for (const step of ticked) {
      if (step.shown.length) continue
      const { tick, window } = step, pence = tick!.amountPence, rest = free(window), month = monthName(window.month)
      if (total(rest) >= pence) {
        // More went in than the tick says. Where the step asks for more now, that's for the person to say.
        if (total(rest) === pence || step.wants <= pence) { step.shown = rest; for (const move of rest) used.add(move) }
        continue
      }
      missing.add(step)
      if (window.month < (last.get(window.stepKey) ?? window.month)) continue
      for (const move of rest) used.add(move)
      const still = Math.max(0, step.wants - total(rest))
      if (!still) continue
      const key = `ticked:${window.month}:${window.stepKey}:${pence}:${rest.map(moveId).join()}`
      const options: Option[] = [
        { id: 'make', label: rest.length ? 'The rest still needs moving' : 'It still needs moving', detail: `North asks you to move ${money(still)} in` },
        { id: 'other', label: `I don’t need to move ${rest.length ? 'the rest' : 'it'}`, detail: step.wants > pence ? `North asks only for the ${money(step.wants - pence)} added since` : 'North won’t ask you to' },
      ]
      const answer = answerTo(draft, key, options)
      conflicts.push({ ...base, key, kind: 'ticked', must: true, say: rest.length ? `${month}’s ${money(pence)} is ticked, but only ${wentIn(rest)}.` : `${month}’s ${money(pence)} is ticked, but ${bankOf(scene, potId)} doesn’t show it.`, options, ...answer ? { answer } : {} })
      claim(-pence, tick!.at, answer === 'other' ? `You don’t need to move ${month}’s ${money(pence)}` : `${month}’s ${money(pence)} was ticked but not moved`, key)
      if (rest.length) claim(total(rest), rest.at(-1)!.at, wentIn(rest), key, rest)
      if (answer === 'make') { step.agreed = rest; goByBank(step) }
    }

    // ——— What went in and wasn't ticked ———
    // Money from another pot is never payday's, as once the pots are linked. Only a tick made by hand says so.
    for (const move of arrived) if (move.pairId) used.add(move)
    const open = () => steps.filter(step => step.isAsked && !missing.has(step) && !(step.tick && !isBefore(scene, step.tick.at)) && stillWanted(step) > 0)
    const nameOf = (step: Step, rivals: readonly Step[]) => {
      const month = monthName(step.window.month), person = document.household.adults.find(adult => step.window.stepKey.startsWith(`${adult.id}:`))
      return rivals.length > 1 && person ? `${person.name}’s ${month}` : `${month}’s`
    }
    const settle = (moves: readonly BankMove[], rivals: readonly Step[], isExact: boolean) => {
      const pence = total(moves), key = `payday:${moves.map(moveId).join()}:${rivals.map(step => `${step.window.month} ${step.window.stepKey} ${stillWanted(step)}`).join()}`
      const first = rivals[0]!, needs = stillWanted(first), isPart = !isExact && pence < needs
      const options: Option[] = [
        ...rivals.map((step, index): Option => {
          const wanted = stillWanted(step), left = Math.max(0, stillWanted({ ...step, agreed: [...step.agreed, ...moves] }))
          const what = `${nameOf(step, rivals)} ${money(wanted)}`
          return { id: rivals.length > 1 ? `yes-${index}` : 'yes', label: isPart ? `It was part of ${what}` : pence > wanted ? `It included ${what}` : moves.length > 1 ? `They were ${what}` : `It was ${what}`, detail: left ? `${money(left)} still to move in` : 'Nothing more to move in', ...isExact && rivals.length === 1 ? { suggested: true as const } : {} }
        }),
        { id: 'other', label: moves.length > 1 ? 'They were something else' : 'It was something else', detail: `${money(needs)} still to move in` },
      ]
      const answer = answerTo(draft, key, options), step = answer && answer !== 'other' ? rivals[answer === 'yes' ? 0 : Number(answer.slice(4))] : undefined
      const plan = `${monthName(first.window.month)}’s move`
      if (isExact && rivals.length === 1) payday.set(key, { month: first.window.month, moves: [...moves] })
      conflicts.push({ ...base, key, kind: isExact ? 'payday' : 'payday-part', must: !options.some(option => option.suggested), say: isExact ? `${wentIn(moves)}, the same as ${plan}.` : `${wentIn(moves)}. ${plan} is ${money(first.wants)}${needs === first.wants ? '' : `, with ${money(needs)} still to move`}.`, options, ...answer ? { answer } : {} })
      for (const move of moves) used.add(move)
      const whole = step ? stillWanted(step) : 0, month = step ? monthName(step.window.month) : ''
      claim(pence, moves.at(-1)!.at, !step ? `${wentIn(moves)}${answer ? ', for something else' : ''}` : pence < whole ? `${money(pence)} of ${month}’s ${money(whole)} went in ${onDays(moves.map(move => move.at))}` : pence === whole ? `${month}’s ${money(whole)} went in ${onDays(moves.map(move => move.at))}` : wentIn(moves), key, moves)
      if (step) { step.agreed.push(...moves); goByBank(step) }
    }
    for (const step of open()) {
      if (stillWanted(step) <= 0) continue
      const needs = stillWanted(step), exact = free(step.window).filter(move => move.pence === needs)
        .sort((a, b) => Math.abs(Date.parse(a.at) - Date.parse(step.window.opens)) - Math.abs(Date.parse(b.at) - Date.parse(step.window.opens)))[0]
      const all = free(step.window), rivals = open().filter(row => row.window.month === step.window.month && stillWanted(row) === needs)
      if (exact) settle([exact], rivals, true)
      else if (all.length > 1 && total(all) === needs && open().filter(row => row.window.month === step.window.month).length === 1) settle(all, [step], true)
    }
    for (const move of arrived) {
      if (used.has(move)) continue
      const rivals = open().filter(step => dayOf(move.at) >= step.window.from && dayOf(move.at) < step.window.before)
      if (rivals.length) settle([move], rivals, false)
    }
  }
  return { conflicts, claims, agreed, payday }
}


/** Payday moves that are each exactly what a step needed are answered together, unless they've been given different answers. */
export function groupPayday(scene: Scene, { conflicts, payday }: Found): Conflict[] {
  if (scene.draft.oneAtATime || !payday) return conflicts
  const groups = new Map<string, Conflict[]>()
  for (const row of conflicts) { const month = payday.get(row.key)?.month; if (month) groups.set(month, [...groups.get(month) ?? [], row]) }
  const together = [...groups].filter(([, rows]) => rows.length > 1 && new Set(rows.map(row => row.answer)).size === 1).map(([month, found]): Conflict => {
    // The joint account's first, as every list of pots here has them.
    const isJoint = (row: Conflict) => (scene.document.budget.accounts.find(account => account.id === row.accountId)?.ownerPersonIds.length ?? 0) > 1
    const rows = [...found.filter(isJoint), ...found.filter(row => !isJoint(row))], moves = rows.flatMap(row => payday.get(row.key)!.moves), name = monthName(month)
    return {
      key: `together:${rows.map(row => row.key).join()}`, kind: 'payday', potIds: rows.flatMap(row => row.potIds), title: `${rows.length} payday moves`, must: false, rows: [], covers: rows.map(row => row.key),
      say: `${wentIn(moves)}, the same as ${name}’s moves.`, ...rows[0]!.answer ? { answer: rows[0]!.answer } : {},
      options: [{ id: 'yes', label: `They were ${name}’s moves`, detail: 'Nothing more to move in', suggested: true }, { id: 'other', label: 'They were something else', detail: `${money(total(moves))} still to move in` }],
    }
  })
  const covered = new Set(together.flatMap(row => row.covers!))
  return [...conflicts.filter(row => !covered.has(row.key)), ...together]
}

// ——— The card's set-aside pot ———

/** Money between the set-aside pot and one place, over what hand moves record. */
type Source = { key: string; destination: BudgetDestination; potId?: string; personId?: string; items: Array<{ at: string; pence: number; id: string }>; byHand: Array<{ at: string; pence: number }> }
const gross = ({ items, byHand }: Source) => total(items) - total(byHand)
/** The moves nobody recorded: one recorded for the same amount is left out. */
function unrecorded({ items, byHand }: Pick<Source, 'items' | 'byHand'>): Source['items'] {
  const recorded = byHand.map(row => row.pence)
  return items.filter(row => { const index = recorded.indexOf(row.pence); if (index >= 0) recorded.splice(index, 1); return index < 0 })
}

/** The card's moves recorded by hand since the look-back began, each by where its money came from. */
function handMoves(scene: Scene, cardId: string): Array<{ at: string; destination: BudgetDestination; pence: number }> {
  const tracker = cardTracker(scene.document), fronted = frontedRows(tracker), since = isoTime(scene.setup.since)
  return [
    ...(tracker.moves ?? []).filter(move => move.cardId === cardId).flatMap(move => move.transactions.filter(row => !paidBackBy(fronted, row.transactionId, move.at)).flatMap(row => row.lines.map(line => ({ at: isoTime(move.at), destination: line.destination, pence: line.amountPence })))),
    ...(tracker.gapMoves ?? []).filter(gap => gap.cardId === cardId).map(gap => ({ at: isoTime(gap.at), destination: gap.destination, pence: -gap.pence })),
  ].filter(row => row.at >= since && isBefore(scene, row.at) && !(row.destination.kind === 'pot' && row.destination.potId === scene.hub))
}
/** What each place still has to move for the card. */
function stillToMove(document: BudgetDocument, cardId: string, today: string): Map<string, number> {
  const pending = new Map<string, number>()
  for (const row of loopMoveRows(document, cardId, today)) for (const line of row.lines) {
    const key = destinationKey(potFirst(document.budget, line.destination))
    pending.set(key, (pending.get(key) ?? 0) + line.amountPence)
  }
  return pending
}

/** The two things money that reached the card's pot could have been. */
function cardMoneyOptions(scene: Scene, { wanted, pence, whole, later, isSuggested }: { wanted: number; pence: number; whole: number; later: string; isSuggested: boolean }): Option[] {
  const left = wanted - pence
  return [
    { id: 'yes', label: 'It was for purchases still to move', detail: left ? `${money(left)} to move, not ${money(wanted)}` : `Nothing more to move, not ${money(wanted)}`, ...isSuggested ? { suggested: true as const } : {} },
    { id: 'other', label: 'It was something else', detail: `${money(wanted)} still to move. The ${potName(scene, scene.hub!)} pot keeps the ${money(whole)} for ${later} purchases` },
  ]
}
/** When North has no way to record what the money was for. Marked done by hand while one of the pots is still typed, it's known. */
const cannotTell = (scene: Scene, wanted: number, potId: string) =>
  `North can’t tell what it was for, so it will still ask you to move ${money(wanted)}. If it’s moved already, leave ${potName(scene, potId)} as a pot you type for now, mark it done in Moves, then link it.`
/** Agreeing these, the bank's two halves of each are one move. Told apart, its money would count twice. */
function joinsUp(scene: Scene, agreed: Agreed, answers: ReadonlyMap<string, MoveAnswer>): boolean {
  const data = dataAfter(scene.setup, scene.links, { ...agreed, accepted: new Map([...agreed.accepted, ...answers]) }), named = nameMoves(scene.document, data)
  const throughout = nameMoves(scene.document, dataThroughout(scene.setup, scene.links)), shown = new Set(data.moves.map(moveId))
  return [...answers.keys()].every(id => {
    const halves = throughout.find(move => move.moves.some(row => moveId(row) === id))!.moves.map(moveId).filter(half => shown.has(half)), move = named.find(row => row.moves.some(half => moveId(half) === id))
    return !!move && halves.every(half => move.moves.some(row => moveId(row) === half))
  })
}

/**
 * The same for a pot linked after the card's. What reached the card's pot since that was linked is there to say what it was.
 * What it held by then was counted for its account's main balance when it was linked, so saying it was for this pot's
 * purchases would count it twice.
 */
function findLateMoney(scene: Scene, before: Agreed): Found {
  const { document, setup, draft, today, links } = scene, hub = scene.hub!, card = cardTracker(document).cards.find(row => row.setAside)!
  const agreed: Agreed = { ...before, accepted: new Map(before.accepted) }, conflicts: Conflict[] = [], claims: Claim[] = []
  const hubLink = setup.existing.links.find(link => link.potId === hub)!, throughout = dataThroughout(setup, links), after = dataAfter(setup, links, agreed), now = nameMoves(document, after)
  const pending = stillToMove(applyBank(document, after, today), card.id, today), hand = handMoves(scene, card.id)
  const all = nameMoves(document, throughout).filter(move => isBefore(scene, move.at) && move.name !== 'pay-card')
  for (const { potId, sourceId } of links) {
    const key = destinationKey({ kind: 'pot', potId })
    const items = all.flatMap(move => {
      const from = setAsideSource(document, throughout, move, hub), half = move.moves.find(row => row.sourcePotId === hubLink.sourceId), own = move.moves.find(row => row.sourcePotId === sourceId)
      return from && 'source' in from && destinationKey(from.source) === key && half && own ? [{ at: move.at, pence: half.pence, id: moveId(own), half: moveId(half), isKnown: isoTime(half.at) >= isoTime(hubLink.countsFrom) }] : []
    // Someone may have said already what it was.
    }).filter(({ half }) => !now.some(move => move.answer && move.answer.kind !== 'ask' && move.moves.some(row => moveId(row) === half)))
    const byHand = hand.filter(row => destinationKey(potFirst(document.budget, row.destination)) === key), rest = unrecorded({ items, byHand }) as typeof items
    const amount = total(items) - total(byHand), wanted = Math.max(0, pending.get(key) ?? 0)
    if (!rest.length || amount <= 0 || !wanted) continue
    const days = onDays(rest.map(row => row.at)), more = byHand.some(row => row.pence) ? ' more' : '', id = `card-money:${potId}:${amount}:${wanted}:${items.map(row => row.id).join()}`
    const answers = new Map(rest.map(row => [row.id, { kind: 'between-pots', otherPotId: hub } as MoveAnswer]))
    const isClear = total(rest) === amount && rest.every(row => row.isKnown) && joinsUp(scene, agreed, answers)
    const options = isClear ? cardMoneyOptions(scene, { wanted, pence: Math.min(amount, wanted), whole: amount, later: 'later', isSuggested: false }) : [], answer = answerTo(draft, id, options)
    conflicts.push({
      key: id, kind: 'card-money', potIds: [potId, hub], title: list([potName(scene, potId), potName(scene, hub)]), accountId: accountIdOf(scene, potId)!, must: false, rows: [], options, ...answer ? { answer } : {},
      say: `${money(amount)}${more} went from ${plainName(scene, potId)} to ${hubName(scene)} ${days}${rest.every(row => row.isKnown) ? '' : `, before ${hubName(scene)} was linked`}.`, ...isClear ? {} : { note: cannotTell(scene, wanted, potId) },
    })
    const checked = checkedOf(document, potId)?.at ?? '', since = (rows: ReadonlyArray<{ at: string; pence: number }>) => total(rows.filter(row => row.at > checked))
    claims.push({ potId, pence: since(byHand) - since(items), at: rest.map(row => row.at).sort().at(-1)!, moves: rest.map(row => row.id), why: `${money(amount)}${more} went to ${hubName(scene)} ${days}`, key: id })
    if (answer === 'yes') for (const [move, said] of answers) agreed.accepted.set(move, said)
  }
  return { conflicts, claims, agreed }
}

/**
 * What went into the card's set-aside pot before the look-back that North's records don't have: for purchases still to move,
 * from the other adult, and its bills already paid. Once a set-aside pot is linked, what reaches it counts already, but for
 * money from a pot this setup links.
 */
export function findCardMoney(scene: Scene, before: Agreed): Found {
  const { document, setup, draft, today, links, hub } = scene
  const agreed: Agreed = { accepted: new Map(before.accepted), uncounted: before.uncounted, movedBefore: new Map(before.movedBefore) }, conflicts: Conflict[] = [], claims: Claim[] = []
  const tracker = cardTracker(document), card = tracker.cards.find(row => row.setAside)
  if (!hub || !card) return { conflicts, claims, agreed }
  if (!scene.hubIsNew) return findLateMoney(scene, before)
  const { budget } = document, accountId = accountIdOf(scene, hub)!, throughout = dataThroughout(setup, links), named = nameMoves(document, throughout).filter(move => isBefore(scene, move.at))
  const inHub = (move: (typeof named)[number]) => move.potId === hub ? move.pence : -move.pence
  const ids = (move: (typeof named)[number]) => move.moves.map(moveId)

  // ——— Bills already paid ———
  for (const move of named) {
    if (move.name !== 'pay-card' || !move.planned || !('statementKey' in move.planned) || tracker.statements[move.planned.statementKey]?.ticks?.[SETTLE_PAY_KEY]) continue
    const bill = `the ${monthName(parseStatementKey(move.planned.statementKey)!.closeDate.slice(0, 7))} ${card.name} bill`, key = `card-bill:${move.planned.statementKey}:${move.key}`
    const options: Option[] = [{ id: 'yes', label: `It paid ${bill}`, detail: 'Nothing more to pay', suggested: true }, { id: 'other', label: 'It was something else', detail: `${money(move.pence)} still to pay` }], answer = answerTo(draft, key, options)!
    conflicts.push({ key, kind: 'card-bill', potIds: [hub], title: potName(scene, hub), accountId, must: false, rows: [], say: `${money(move.pence)} left ${hubName(scene)} ${onDays([move.at])}, the same as ${bill}.`, options, answer })
    claims.push({ potId: hub, pence: move.pence, at: move.at, key, moves: ids(move), why: answer === 'yes' ? `${money(move.pence)} paid ${bill} ${onDays([move.at])}` : `${money(move.pence)} left ${onDays([move.at])}, for something else` })
    if (answer === 'yes') for (const row of move.moves) agreed.accepted.set(moveId(row), move.planned)
  }

  // ——— Who and where the rest came from ———
  const canonical = (destination: BudgetDestination) => potFirst(budget, destination)
  const main = destinationKey(canonical({ kind: 'account', accountId })), sources = new Map<string, Source>(), people = new Map<string, Source>()
  const place = (destination: BudgetDestination): Source => {
    const where = canonical(destination), key = destinationKey(where)
    return sources.get(key) ?? sources.set(key, { key, destination: where, ...where.kind === 'pot' ? { potId: where.potId } : {}, items: [], byHand: [] }).get(key)!
  }
  const person = (personId: string): Source => people.get(personId) ?? people.set(personId, { key: `person:${personId}`, destination: { kind: 'account', accountId }, personId, items: [], byHand: [] }).get(personId)!
  for (const move of named) {
    const from = setAsideSource(document, throughout, move, hub)
    if (!from || move.name === 'pay-card') continue
    const source = 'source' in from ? place(from.source) : person(from.personId)
    source.items.push({ at: move.at, pence: inHub(move), id: moveId(move.moves.find(row => row.sourcePotId === links.find(link => link.potId === hub)!.sourceId) ?? move.moves[0]!) })
  }
  const ownerOf = (destination: BudgetDestination) => { const owners = budget.accounts.find(account => account.id === accountOf(budget, destination))?.ownerPersonIds ?? []; return owners.length === 1 ? owners[0] : undefined }
  for (const { at, destination, pence } of handMoves(scene, card.id)) {
    const owner = ownerOf(destination), key = destinationKey(canonical(destination))
    // A send from someone's own account is known by who sent it, when the bank doesn't say which of their pots it left.
    const source = owner && people.has(owner) && !sources.has(key) ? people.get(owner)! : place(destination)
    source.byHand.push({ at, pence })
  }

  const base = applyBank(document, dataAfter(setup, links, agreed), today)
  const pending = stillToMove(base, card.id, today)
  const isNew = (potId: string | undefined) => !!potId && links.some(link => link.potId === potId), isLinked = (potId: string | undefined) => isNew(potId) || setup.existing.links.some(link => link.potId === potId)
  const facts = (source: Source): Pick<Claim, 'at' | 'moves'> => ({ at: source.items.map(row => row.at).sort().at(-1) ?? '', moves: source.items.map(row => row.id) })
  const extra = (source: Source) => source.byHand.some(row => row.pence) && source.items.length ? ' more' : ''
  const claimAt = (potId: string, source: Source, sign: 1 | -1) => {
    // Only what's happened since North last knew this pot's balance can explain a difference in it.
    const checked = checkedOf(document, potId)?.at ?? ''
    return sign * (total(source.items.filter(row => row.at > checked)) - total(source.byHand.filter(row => row.at > checked)))
  }
  /** When the money that isn't recorded moved. */
  const daysOf = (source: Source) => { const rest = unrecorded(source); return onDays((rest.length ? rest : source.items).map(row => row.at)) }
  const claimSource = (source: Source, from: string, key?: string) => {
    const days = daysOf(source), amount = gross(source), rest = facts(source), isIn = amount > 0
    if (!amount || !source.items.length) return
    if (!isIn && !source.items.some(row => row.pence < 0)) {
      // Recorded by hand and not made. Nothing at the bank went back.
      const why = `North has ${money(amount)} more moved from ${from} than ${bankOf(scene, hub)} shows`
      claims.push({ potId: hub, pence: claimAt(hub, source, 1), ...source.key === main ? { isMain: true as const } : {}, why, ...rest, ...key ? { key } : {} })
      if (isNew(source.potId)) claims.push({ potId: source.potId!, pence: claimAt(source.potId!, source, -1), why: `North has ${money(amount)} more moved to ${hubName(scene)} than ${bankOf(scene, hub)} shows`, ...rest, ...key ? { key } : {} })
      return
    }
    claims.push({ potId: hub, pence: claimAt(hub, source, 1), ...source.key === main ? { isMain: true as const } : {}, why: isIn ? `${money(amount)}${extra(source)} came in from ${from} ${days}` : `${money(amount)}${extra(source)} went back to ${from} ${days}`, ...rest, ...key ? { key } : {} })
    if (isNew(source.potId)) claims.push({ potId: source.potId!, pence: claimAt(source.potId!, source, -1), why: isIn ? `${money(amount)}${extra(source)} went to ${hubName(scene)} ${days}` : `${money(amount)}${extra(source)} came back from ${hubName(scene)} ${days}`, ...rest, ...key ? { key } : {} })
  }

  type Ask = { source: Source; potId: string; from: string; gross: number; pence: number }
  const asks: Ask[] = []
  let known = 0
  for (const source of sources.values()) {
    const amount = gross(source), potId = source.potId, wanted = Math.max(0, pending.get(source.key) ?? 0)
    if (source.items.length && source.key !== main && potId && isLinked(potId) && amount > 0 && wanted) asks.push({ source, potId, from: plainName(scene, potId), gross: amount, pence: Math.min(amount, wanted) })
    // The main balance's money is counted for its purchases by itself, once it's held in the set-aside pot.
    else if (source.items.length) { known += amount; claimSource(source, !potId ? 'the main balance' : source.key === main ? potName(scene, potId) : plainName(scene, potId)) }
  }
  for (const source of people.values()) {
    const adult = document.household.adults.find(row => row.id === source.personId), amount = gross(source)
    const own = links.filter(link => ownerOf({ kind: 'pot', potId: link.potId }) === source.personId && link.potId !== hub)
    if (own.length && amount > 0) {
      // Their own accounts are linked: it was for whichever of their pots have purchases still to move.
      let left = amount
      const wants = own.map(link => ({ potId: link.potId, wanted: Math.max(0, pending.get(`pot:${link.potId}`) ?? 0) })).filter(row => row.wanted && !asks.some(ask => ask.potId === row.potId))
      const parts = wants.map(row => { const pence = Math.min(left, row.wanted); left -= pence; return { potId: row.potId, pence } }).filter(row => row.pence)
      for (const [index, part] of parts.entries()) asks.push({ source, potId: part.potId, from: adult?.name ?? '', gross: part.pence + (index === parts.length - 1 ? left : 0), pence: part.pence })
      if (parts.length) continue
    }
    if (amount > 0 && !own.length) {
      // The other adult's money is held under their name: the moves nobody has ticked, the newest first.
      let left = amount
      for (const row of [...source.items].sort((a, b) => b.at.localeCompare(a.at))) if (row.pence > 0 && row.pence <= left) { left -= row.pence; agreed.accepted.set(row.id, true) }
    }
    known += amount
    claimSource(source, adult?.name ?? 'someone')
  }

  // ——— What it was for ———
  const gap = setAsideCheck(base, card.id, today)?.gapPence ?? 0
  const all = asks.reduce((sum, row) => sum + row.gross, 0), alone = asks.filter(row => row.gross === gap || row.pence === gap)
  const isSuggested = (ask: Ask) => gap > 0 && (all + known === gap || all === gap || alone.length === 1 && alone[0] === ask)
  const seen = new Set<Source>()
  for (const ask of asks) {
    const { source, potId, pence } = ask, wanted = Math.max(0, pending.get(`pot:${potId}`) ?? 0), key = `card-money:${potId}:${pence}:${wanted}:${source.items.map(row => row.id).join()}`
    const isShared = (pending.get(main) ?? 0) > 0
    const days = daysOf(source), from = plainName(scene, potId)
    // Only a pot this setup links can have what was moved kept with it. For one linked already, the card's side of each move says so.
    const rest = isNew(potId) ? [] : unrecorded(source), answers = new Map(rest.map(row => [row.id, { kind: 'between-pots', otherPotId: potId } as MoveAnswer]))
    const isClear = isNew(potId) || total(rest) === ask.gross && joinsUp(scene, agreed, answers)
    const options = isClear ? cardMoneyOptions(scene, { wanted, pence, whole: ask.gross, later: isShared ? 'other' : 'later', isSuggested: isSuggested(ask) }) : []
    const answer = answerTo(draft, key, options)
    conflicts.push({
      key, kind: 'card-money', potIds: [potId, hub], title: list([potName(scene, potId), potName(scene, hub)]), ...accountIdOf(scene, potId) ? { accountId: accountIdOf(scene, potId)! } : {}, must: false, rows: [], options, ...answer ? { answer } : {},
      say: source.personId ? `${money(ask.gross)}${extra(source)} came into ${hubName(scene)} from ${ask.from} ${days}. ${from} has ${money(wanted)} still to move.` : `${money(ask.gross)}${extra(source)} went from ${from} to ${hubName(scene)} ${days}.`, ...isClear ? {} : { note: cannotTell(scene, wanted, hub) },
    })
    if (answer === 'yes' && isNew(potId)) agreed.movedBefore.set(potId, pence)
    else if (answer === 'yes') for (const [move, said] of answers) agreed.accepted.set(move, said)
    if (!seen.has(source)) { seen.add(source); claimSource(source, ask.from, key) }
  }
  return { conflicts, claims, agreed }
}
