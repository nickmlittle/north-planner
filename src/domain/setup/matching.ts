import { linkOf } from '../accountData'
import { accountOwnerLabel, shortAccountLabels } from '../accountNames'
import { isoTime, nameMoves } from '../bankMoveNames'
import type { BudgetDocument } from '../budgetDocument'
import { cardTracker } from '../cardTracker'
import type { BudgetAccount, BudgetPot } from '../monthlyBudget'
import { providerFor } from '../providers'
import { formatGBP } from '../../formatting/money'
import { dataThroughout, withAddedPots, type SetupData, type SetupDraft, type SetupLink, type SourceAccount, type SourcePot } from './setupData'

/** Which bank pot is which pot in North: by name, then by what someone chose. */

export type Option = { id: string; label: string; detail: string; suggested?: true }
/** `must`: Confirm matches waits for it. With no options there's nothing to choose. `answer` is the one that counts now. */
export type MatchQuestion = {
  key: string
  kind: 'two-names' | 'no-name' | 'not-in-north'
  must: boolean
  /** The North pot, or for one that isn't in North, the bank's. */
  potId?: string
  sourceId?: string
  title: string
  accountId: string
  say: string
  options: Option[]
  answer?: string
  note?: string
}
/** A North pot in an account the connection reads, with what it's matched to. `choices` is what it could be changed to. */
export type Match = { potId: string; name: string; accountId: string; main: boolean; sourceId?: string; pence?: number; how: 'same-name' | 'main' | 'chosen' | 'typed' | 'open'; choices: Option[] }

export type Matching = {
  accounts: Array<{ accountId: string; name: string; sourceId: string; bank: string; /** No pot in North uses its main balance, so only its pots can be linked. */ onlyPots: boolean }>
  matches: Match[]
  questions: MatchQuestion[]
  links: SetupLink[]
  /** The North pots to save before Finish. */
  added: BudgetPot[]
  /** The bank's accounts that are no account in North, so nothing in them can be linked. */
  unknownAccounts: string[]
  /** The questions still to answer. */
  blocks: string[]
}

/** Typing the balance goes on. */
export const TYPED = 'typed'
export const LEAVE = 'leave', ADD = 'add'
const money = (pence: number | undefined) => formatGBP((pence ?? 0) / 100)
const nameKey = (name: string | undefined) => (name ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase()
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u{FE0F}|\u{200D}|\u{20E3}/gu
/** Without its emoji, unless it's nothing else. */
const plainKey = (name: string | undefined) => nameKey((name ?? '').replace(EMOJI, ' ')) || nameKey(name)
type Named = readonly { name?: string }[]
/** The key two pots with one name share. Emoji don't matter, except where they're all that tells two of North's or two of the bank's apart. */
function nameKeys(...sides: Named[]): (name: string | undefined) => string {
  const alike = new Set(sides.flatMap(rows => {
    const exact = new Map<string, Set<string>>()
    for (const { name } of rows) exact.set(plainKey(name), (exact.get(plainKey(name)) ?? new Set()).add(nameKey(name)))
    return [...exact].filter(([, names]) => names.size > 1).map(([key]) => key)
  }))
  return name => alike.has(plainKey(name)) ? nameKey(name) : plainKey(name)
}
const COUNTS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six']
const PLACES = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth']

/** Each of the connection's accounts with the North account it is: the same bank, the same people, and the most pots with the same names. A tie is left alone. */
function pairAccounts(document: BudgetDocument, setup: SetupData): Array<{ source: SourceAccount; account: BudgetAccount }> {
  const { accounts, pots } = document.budget, taken = new Set(setup.accounts.flatMap(row => row.northAccountId ?? []))
  const named = (rows: Named) => new Set(rows.map(row => plainKey(row.name)))
  const pairs: Array<{ source: SourceAccount; account: BudgetAccount }> = []
  for (const source of setup.accounts.filter(row => !row.closed && row.currency === 'GBP' && row.kind === 'current')) {
    const linked = accounts.find(account => account.id === source.northAccountId || setup.pots.some(pot => pot.accountId === source.id && pot.northPotId && pots.some(row => row.id === pot.northPotId && row.accountId === account.id)))
    if (linked) { pairs.push({ source, account: linked }); continue }
    const bank = named(setup.pots.filter(pot => pot.accountId === source.id && !pot.closed))
    const fits = accounts.filter(account => !taken.has(account.id) && providerFor(account.provider ?? '').id === source.provider
      && (source.joint ? account.ownerPersonIds.length > 1 : account.ownerPersonIds.length === 1 && account.ownerPersonIds[0] === setup.adultId))
      .map(account => ({ account, same: [...named(pots.filter(pot => pot.accountId === account.id && !pot.main))].filter(name => bank.has(name)).length }))
      .sort((a, b) => b.same - a.same)
    if (fits[0] && fits[0].same !== fits[1]?.same) pairs.push({ source, account: fits[0].account })
  }
  // Two of the bank's accounts can't be one in North.
  return pairs.filter(pair => pairs.filter(row => row.account.id === pair.account.id).length === 1)
}

/** The bank pots that have paid the card's set-aside pot since the look-back began. */
function paidSetAside(document: BudgetDocument, setup: SetupData, links: readonly SetupLink[], extras: ReadonlyArray<{ pot: SourcePot; account: SourceAccount; accountId: string }>): Set<string> {
  const hub = cardTracker(document).cards.find(card => card.setAside)?.setAside?.potId
  if (!hub || !links.some(link => link.potId === hub) && !linkOf(setup.existing, hub)) return new Set()
  const tried = extras.map(({ pot, account, accountId }) => ({ id: `tried:${pot.id}`, name: pot.name ?? '', accountId, sourceId: pot.id, provider: account.provider }))
  const all = [...links, ...tried.map(({ id, sourceId, provider }): SetupLink => ({ potId: id, sourceId, provider, kind: 'pot', northId: id }))]
  const named = nameMoves(withAddedPots(document, tried.map(({ id, name, accountId }) => ({ id, name, accountId }))), dataThroughout(setup, all))
  return new Set(tried.filter(({ id }) => named.some(move => move.potId === id && move.otherPotId === hub && move.pence < 0)).map(row => row.sourceId))
}

export function matchPots(document: BudgetDocument, setup: SetupData, draft: SetupDraft): Matching {
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const penceOf = (sourceId: string) => setup.readings.find(row => row.sourceId === sourceId)?.pence
  const pairs = pairAccounts(document, setup)
  const matches: Match[] = [], questions: MatchQuestion[] = [], links: SetupLink[] = [], added: BudgetPot[] = []
  const extras: Array<{ pot: SourcePot; account: SourceAccount; accountId: string }> = []
  for (const { source, account } of pairs) {
    const bank = providerFor(source.provider).name
    const pots = document.budget.pots.filter(pot => pot.accountId === account.id && !linkOf(setup.existing, pot.id))
    const open = setup.pots.filter(pot => pot.accountId === source.id && !pot.closed && !pot.northPotId && penceOf(pot.id) !== undefined)
    const keyOf = nameKeys(pots.filter(pot => !pot.main), open)
    // What someone chose comes first. A bank pot can be only one of North's.
    const chosen = new Map<string, string | null>(), used = new Set<string>()
    for (const pot of pots) {
      const pick = draft.matches[pot.id]
      if (pick === null) chosen.set(pot.id, null)
      else if (pick && !used.has(pick) && (pot.main ? pick === source.id && !source.northAccountId : open.some(row => row.id === pick))) { chosen.set(pot.id, pick); used.add(pick) }
    }
    const sameName = (pot: BudgetPot) => open.filter(row => keyOf(row.name) === keyOf(pot.name) && !used.has(row.id))
    const plain = pots.filter(pot => !pot.main && !chosen.has(pot.id))
    // Two pots in North with one name can't be told apart either.
    const byName = new Map(plain.flatMap(pot => { const same = sameName(pot); return same.length === 1 && plain.filter(row => keyOf(row.name) === keyOf(pot.name)).length === 1 ? [[pot.id, same[0]!.id] as const] : [] }))
    for (const sourceId of byName.values()) used.add(sourceId)
    const claimed = new Set(plain.filter(pot => !byName.has(pot.id)).flatMap(pot => sameName(pot).map(row => row.id)))
    const left = () => open.filter(row => !used.has(row.id))
    const spare = left().filter(row => !claimed.has(row.id))
    const offered = new Set<string>()
    for (const pot of pots) {
      const base = { potId: pot.id, name: pot.name, accountId: account.id, main: !!pot.main }
      const typed: Option = { id: TYPED, label: `It isn’t in ${bank}`, detail: 'You go on typing its balance' }
      if (pot.main) {
        const isTyped = chosen.get(pot.id) === null || !!source.northAccountId || penceOf(source.id) === undefined
        matches.push({ ...base, how: isTyped ? 'typed' : 'main', ...isTyped ? {} : { sourceId: source.id, pence: penceOf(source.id)! }, choices: [{ id: source.id, label: `${labels.get(account.id)}’s main balance`, detail: `${money(penceOf(source.id))} outside its pots`, suggested: true }, { ...typed, label: `Not ${bank}’s main balance` }] })
        continue
      }
      const pick = chosen.has(pot.id) ? chosen.get(pot.id) : byName.get(pot.id), same = open.filter(row => keyOf(row.name) === keyOf(pot.name))
      const mine = open.find(row => row.id === pick)
      const choice = (row: SourcePot): Option => {
        const isSame = same.includes(row)
        return { id: row.id, label: isSame && same.length > 1 ? `The ${row.name} with ${money(penceOf(row.id))}` : row.name ?? '', detail: isSame && same.length === 1 ? 'Same name' : `${money(penceOf(row.id))} in it`, ...isSame && same.length === 1 ? { suggested: true as const } : {} }
      }
      matches.push({
        ...base, how: mine ? chosen.has(pot.id) ? 'chosen' : 'same-name' : pick === null ? 'typed' : 'open', ...mine ? { sourceId: mine.id, pence: penceOf(mine.id)! } : {},
        choices: [...[...mine ? [mine] : [], ...left()].sort((a, b) => Number(same.includes(b)) - Number(same.includes(a))).map(choice), typed],
      })
      const answer = pick === null ? TYPED : mine?.id, ask = { potId: pot.id, title: pot.name, accountId: account.id, ...answer ? { answer } : {} }
      if (same.length > 1) {
        const figures = same.map(row => penceOf(row.id)!)
        questions.push({ ...ask, key: `match:${pot.id}`, kind: 'two-names', must: true, say: `${COUNTS[same.length] ?? same.length} ${bank} pots have this name.`, options: [
          ...same.map((row, index) => {
            const alike = figures.filter(pence => pence === figures[index]).length, place = figures.slice(0, index).filter(pence => pence === figures[index]).length
            return { id: row.id, label: `The ${alike > 1 ? `${PLACES[place] ?? place + 1} ` : ''}one with ${money(figures[index])}`, detail: same.length > 2 ? 'The others are left out' : 'The other is left out' }
          }), { id: TYPED, label: same.length > 2 ? 'None of them' : 'Neither', detail: typed.detail },
        ] })
      } else if (!same.length || same.length === 1 && !mine && pick === undefined) {
        const isShared = same.some(row => !used.has(row.id))
        const could = [...mine ? [mine] : [], ...isShared ? same : spare].filter((row, index, all) => all.indexOf(row) === index)
        if (pick === undefined) for (const row of could) offered.add(row.id)
        // Nothing left at the bank it could be: only one answer fits.
        questions.push({ ...ask, key: `match:${pot.id}`, kind: 'no-name', must: could.length > 0, say: isShared ? 'More than one pot in North has this name.' : same.length ? `${bank}’s pot with this name is matched to another.` : `No ${bank} pot has this name.`,
          options: could.length ? [...could.map(row => ({ id: row.id, label: `It’s “${row.name}” in ${bank}`, detail: `${money(penceOf(row.id))} in it` })), typed] : [], ...could.length ? {} : { answer: TYPED, note: `${typed.detail}.` } })
      }
    }
    for (const { potId, sourceId, main } of matches) if (sourceId && pots.some(pot => pot.id === potId)) links.push({ potId, sourceId, kind: main ? 'account' : 'pot', provider: source.provider, northId: main ? account.id : potId })
    // One that shares its name with a North pot is that pot's question, not a new pot.
    for (const pot of left()) if (!offered.has(pot.id) && !pots.some(row => !row.main && keyOf(row.name) === keyOf(pot.name))) extras.push({ pot, account: source, accountId: account.id })
  }
  const paid = paidSetAside(document, setup, links, extras)
  for (const { pot, account, accountId } of extras) {
    const pence = penceOf(pot.id)!, bank = providerFor(account.provider).name, owner = document.budget.accounts.find(row => row.id === accountId)!
    const suggested = pence > 0 && paid.has(pot.id) ? ADD : LEAVE, pick = draft.extras[pot.id], answer = pick === null ? LEAVE : pick ? ADD : suggested
    const option = (id: string, label: string, detail: string): Option => ({ id, label, detail, ...id === suggested ? { suggested: true as const } : {} })
    questions.push({ key: `extra:${pot.id}`, kind: 'not-in-north', must: false, sourceId: pot.id, title: pot.name ?? '', accountId, say: `This ${bank} pot has ${money(pence)} and isn’t in North.`, answer,
      options: [option(LEAVE, 'Leave it out', 'North doesn’t show it'), option(ADD, 'Add it to North', `It joins ${accountOwnerLabel(owner, document.household.adults) === 'Joint' ? 'your joint pots' : 'your own pots'}, with nothing planned`)] })
    if (answer !== ADD) continue
    // The pot's ID comes from the bank pot's, so asking again, or on another device, never adds it twice.
    const id = pick || addedPotId(pot.id)
    if (!linkOf(setup.existing, id)) { added.push({ id, name: pot.name ?? '', accountId }); links.push({ potId: id, sourceId: pot.id, kind: 'pot', provider: account.provider, northId: id }) }
  }
  return {
    accounts: pairs.map(({ source, account }) => ({ accountId: account.id, name: labels.get(account.id)!, sourceId: source.id, bank: providerFor(source.provider).name, onlyPots: !document.budget.pots.some(pot => pot.main && pot.accountId === account.id) })),
    matches, questions, links: links.filter(link => setup.readings.some(row => row.sourceId === link.sourceId && isoTime(row.confirmedAt))), added,
    unknownAccounts: setup.accounts.filter(row => !row.closed && row.kind === 'current' && !pairs.some(pair => pair.source.id === row.id)).map(row => row.id),
    blocks: questions.filter(row => row.must && !row.answer).map(row => row.key),
  }
}

export const addedPotId = (sourceId: string) => `from-bank-${sourceId}`

/** Records an answer in step 3: a bank pot for a North pot, or `TYPED`. A bank pot that was another North pot's is taken from it. */
export function chooseMatch(draft: SetupDraft, potId: string, choice: string): SetupDraft {
  const matches = Object.fromEntries(Object.entries(draft.matches).filter(([id, source]) => id !== potId && (source === null || source !== choice)))
  return { ...draft, matches: { ...matches, [potId]: choice === TYPED ? null : choice } }
}
export const chooseExtra = (draft: SetupDraft, sourceId: string, choice: string): SetupDraft => ({ ...draft, extras: { ...draft.extras, [sourceId]: choice === ADD ? addedPotId(sourceId) : null } })
/** Records the answer to any question in step 3. */
export const answerMatch = (draft: SetupDraft, question: MatchQuestion, choice: string): SetupDraft =>
  question.kind === 'not-in-north' ? chooseExtra(draft, question.sourceId!, choice) : chooseMatch(draft, question.potId!, choice)
