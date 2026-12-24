import { longDay } from '../../formatting/date'
import { list } from '../../formatting/list'
import { formatGBP } from '../../formatting/money'
import { timeWhen } from '../../formatting/time'
import { shortAccountLabels } from '../accountNames'
import type { BudgetDocument } from '../budgetDocument'
import { cantText } from '../freshness'
import type { ProviderInfo } from '../providers'
import type { undoEffect } from './afterwards'
import { dayOf, money } from './facts'
import type { Match } from './matching'
import type { Preview } from './preview'
import { differWords, moneyToMoveIn, onlyPotsNote } from './steps'

/** What guided setup says, step by step, and what Settings and Home say of one that isn't finished. The bank's name is always its provider's. */

/** How far back a connection reads when it's made. */
const READS_DAYS = 89
const LEAVING = 'Your pots go back to balances you type and moves you tick, and nothing already done is lost.'
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

// ——— 1 · What this does ———
/** `others`: the other adults in the household, by name. */
export function aboutWords({ name, movesPots }: Pick<ProviderInfo, 'name' | 'movesPots'>, others: readonly string[]): { title: string; lede: string; terms: Array<[name: string, text: string]>; note: string } {
  const all = list(['You', ...others]), both = others.length > 1 ? 'all' : 'both'
  return {
    title: `Connect ${name}`,
    lede: `Your balances and pot moves come from ${name}, so you don’t have to type or tick them.`,
    terms: [
      ['What North reads', `Your accounts and pots, their balances, and the last ${READS_DAYS} days of transactions.`],
      ['Who can see it', others.length ? `${all} ${both} see the joint account and its pots. Only you see your own account and pots, until you link one to North. Then you ${both} see its balance, and a linked pot’s moves.` : 'Only you, until someone else joins your household.'],
      ['What North can do', movesPots ? `For now, North only reads. ${name}’s access would also let an app move money between your account and its pots, but never pay anyone else. Those moves are planned for later. They’ll be off until you turn them on, and nothing will move unless you press a button.` : 'North only reads.'],
      ['How to stop', `Disconnect in Settings whenever you like. ${LEAVING}`],
    ],
    note: 'Your figures in North stay as they are until you press Finish at the end.',
  }
}

// ——— 2 · Connect, and approving again ———
export type Words = { title: string; lede?: string; more?: string }
/** `start`: before approving again. `other`: someone else signed in at the bank. `unreachable`: it was approved, and the bank then stopped answering. */
export type Connecting = 'start' | 'approve' | 'reading' | 'late' | 'unreachable' | 'refused' | 'other'
/** Approving again: when the bank was last read, whether anything is linked, and when access ends if it hasn't yet. */
export type Again = { lastGoodAt: string; isLinked: boolean; endsOn?: string }

/** `owner` is whose connection it is. `wait` is said beside a clock, while there's nothing to press. */
export function connectingWords(kind: Connecting, { provider: { name, approvalLastsDays }, owner, today, again }: { provider: Pick<ProviderInfo, 'name' | 'approvalLastsDays'>; owner: string; today: string; again?: Again }): Words & { wait?: string } {
  switch (kind) {
    case 'start': {
      const often = approvalLastsDays ? `${name} asks for this about every ${approvalLastsDays} days. ` : ''
      const why = !again ? '' : again.endsOn ? `Everything works until ${longDay(again.endsOn)}, and approving now saves doing it then.` : `North last checked it ${timeWhen(again.lastGoodAt, today)}${again.isLinked ? ', and can’t say what to move until you approve' : ''}.`
      return { title: `Approve ${name} again`, lede: (often + why).trim(), ...again?.isLinked ? { more: 'Your pots stay linked, so there’s nothing to set up.' } : {} }
    }
    case 'approve': return { title: `Approve in your ${name} app`, lede: `You’ve signed in. Now open ${name} on your phone and approve North there.`, wait: `Waiting for ${name}. This page goes on by itself.` }
    case 'reading': return again?.isLinked ? { title: 'Approved', lede: `North is reading what it missed since ${longDay(dayOf(again.lastGoodAt))}.`, wait: 'This page goes on by itself.' }
      : { title: 'Approved', lede: `North is reading the last ${READS_DAYS} days.`, wait: 'This can take a few minutes. You can close this and come back.' }
    case 'late': return { title: 'Not approved yet', lede: `North has stopped waiting. If you’ve approved it since, check again. If ${name} never asked you, start again.` }
    case 'unreachable': return { title: `Can’t reach ${name}`, lede: again?.isLinked ? 'Your pots stay linked, and their last balances are kept.' : 'North has stopped waiting. Nothing in North has changed.' }
    case 'refused': return again?.isLinked ? { title: `${name} wasn’t approved`, lede: 'Your pots stay linked, and their last balances are kept.', more: again.endsOn ? `Everything works until ${longDay(again.endsOn)}.` : `North still can’t check ${name}, so it won’t say what to move.` }
      : { title: `${name} wasn’t approved`, lede: 'Nothing was read, and nothing in North has changed.' }
    case 'other': return { title: `That was a different ${name} sign-in`, lede: `Nothing was saved. Sign in to ${name} as the person who connected it, ${owner}.` }
  }
}
/** `since`: when the bank was last read before it was approved again. */
export const connectedWords = ({ bank, since, endsOn }: { bank: string; since?: string; endsOn?: string }): Words => ({
  title: `${bank} is up to date`, lede: [since ? `North has caught up since ${longDay(dayOf(since))}.` : 'North has caught up.', endsOn && `Approve again by ${longDay(endsOn)}.`].filter(Boolean).join(' '),
})

// ——— 3 · Match ———
export type MatchedRow = { potId: string; accountId: string; name: string; meta: string; match: Match }
export type AccountGroup<T> = { accountId: string; name: string; rows: T[] }
/** Rows under their accounts, joint ones first, each account's by name. */
export function byAccount<T extends { accountId: string; name: string }>({ budget: { accounts }, household }: Pick<BudgetDocument, 'budget' | 'household'>, rows: readonly T[]): AccountGroup<T>[] {
  const names = shortAccountLabels(accounts, household.adults), isJoint = (row: typeof accounts[number]) => row.ownerPersonIds.length > 1
  return [...accounts.filter(isJoint), ...accounts.filter(row => !isJoint(row))]
    .map(({ id }) => ({ accountId: id, name: names.get(id)!, rows: rows.filter(row => row.accountId === id).sort((a, b) => a.name.localeCompare(b.name, 'en-GB', { sensitivity: 'base', numeric: true })) }))
    .filter(group => group.rows.length)
}
/** The pots with nothing to ask, account by account: the same name in both, what someone chose instead, and main balances. */
export function matchedRows({ matching: { matches, questions }, document }: Pick<Preview, 'matching' | 'document'>, bank: string): Record<'same' | 'chosen' | 'main', AccountGroup<MatchedRow>[]> {
  const asked = new Set(questions.map(row => row.potId)), quiet = matches.filter(row => !asked.has(row.potId))
  const meta = ({ main, sourceId, pence, choices }: Match) => {
    if (!sourceId) return 'You type its balance'
    const held = formatGBP((pence ?? 0) / 100), name = choices.find(option => option.id === sourceId)
    return main ? `${held} in ${bank}, outside its pots` : name?.suggested ? `${held} in ${bank}` : `“${name?.label}” in ${bank}, ${held}`
  }
  const groups = (rows: readonly Match[]) => byAccount(document, rows.map(match => ({ potId: match.potId, accountId: match.accountId, name: match.name, meta: meta(match), match })))
  return { same: groups(quiet.filter(row => row.how === 'same-name')), chosen: groups(quiet.filter(row => !row.main && row.how !== 'same-name')), main: groups(quiet.filter(row => row.how === 'main')) }
}
/** Under the main balances, or on its own when there are none. */
export function mainNote(preview: Preview, bank: string): string | undefined {
  const mains = preview.matching.matches.filter(row => row.how === 'main').map(row => row.name)
  return [mains.length ? `Cards spend from the main balance, so ${list(mains)} follow${mains.length === 1 ? 's' : ''} the account itself, not a ${bank} pot.` : '', onlyPotsNote(preview)].filter(Boolean).join(' ') || undefined
}
export const NOTHING_MATCHED = 'Match at least one pot to go on'

// ——— 4 · Balances ———
/** `startedOn`: the day a setup being gone on with was started. */
export function balancesIntro(preview: Pick<Preview, 'differ' | 'conflicts'>, bank: string, today: string, startedOn?: string): string {
  const next = startedOn && startedOn < today ? `You started on ${longDay(startedOn)}, and your answers are still here.`
    : preview.conflicts.some(row => row.options.length) ? 'Your answers show in the next step before anything changes.' : 'You’ll see what changes in the next step, before it does.'
  return `${differWords(preview, bank)} ${next}`
}
export const agreeWords = (agree: number) => plural(agree, 'pot matches', 'pots match')

// ——— 5 · Finish ———
export const sameWords = (same: number) => plural(same, 'pot stays the same', 'pots stay the same')
export const stopsAsking = ({ linkedPots, stillTicked }: Pick<Preview, 'linkedPots' | 'stillTicked'>): { text: string; still?: string } => ({
  text: linkedPots === 1 ? 'This pot’s balance, and a tick for each move between it and your other linked pots.' : `The balances of these ${linkedPots} pots, and a tick for each move between them.`,
  ...stillTicked.length ? { still: `You’ll still tick what you send from ${list(stillTicked)}, which North can’t see.` } : {},
})
export const UNDO_NOTE = 'You can undo this until money next moves in or out of these pots, which could be today. After that, you can still disconnect without losing anything.'
export const UNDO_NOTE_LATER = 'You can undo setup until money next moves in or out of these pots.'
/** Finish looks at the bank first, and couldn't. */
export const lostWords = (bank: string, last: string | undefined, today: string) => ({ title: cantText('reach', bank, last, today), text: 'North checks once more before it finishes. Nothing has changed, and your answers are kept.' })
export const newWords = (bank: string, changes: number): Words => ({ title: changes === 1 ? 'One more change' : `${changes} more changes`, lede: `Money moved in ${bank} since you started. Everything else is as you checked it.` })
/** What Finish asks for next. */
export const nextMoves = ({ changes }: Pick<Preview, 'changes'>, bank: string) => moneyToMoveIn(changes).map(row => ({ potId: row.potId, title: `Move ${money(row.moveIn)} to ${row.name}`, meta: `North ticks this when ${bank} shows it` }))
export const doneWords = ({ linkedPots, changes, answers }: Pick<Preview, 'linkedPots' | 'changes' | 'answers'>, bank: string): Words => ({
  title: `${bank} is connected`, lede: linkedPots === 1 ? `${changes.find(row => answers.links.some(link => link.northId === row.potId || link.northId === row.accountId && row.main))?.name ?? 'Your pot'} now follows ${bank}.` : `Your ${linkedPots} pots now follow ${bank}.`,
})

// ——— Undo ———
/** `refused`: the server knows of a move that isn't in a linked pot, so there's nothing to name. */
export function undoWords({ effect, pots, bank, document, today }: { effect: ReturnType<typeof undoEffect> | 'refused'; pots: number; bank: string; document: Pick<BudgetDocument, 'budget'>; today: string }): { title: string; lines: string[]; note?: string; isLate: boolean } {
  const name = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'a pot'
  const when = (at: string) => dayOf(at) === today ? `at ${timeWhen(at, today)}` : `on ${longDay(dayOf(at))}`
  if (effect === 'refused' || effect.late) return {
    title: 'Setup can’t be undone now', isLate: true,
    lines: [`${effect === 'refused' ? 'Money has moved since you finished' : `Money moved in ${name(effect.late!.potId)} ${when(effect.late!.at)}`}, and North has counted it. You can still disconnect. ${LEAVING}`],
  }
  return {
    title: 'Undo setup?', isLate: false, note: `${bank} stays connected, so you can set it up again.`,
    lines: [
      pots === 1 ? 'The pot goes back to the figures it had before you pressed Finish, and to a balance you type and moves you tick.' : `All ${pots} pots go back to the figures they had before you pressed Finish, and to balances you type and moves you tick.`,
      ...effect.reopened.map(row => `The ${money(row.pence)} you moved to ${name(row.potId)} ${when(row.at)} will be open again, for you to tick.`),
    ],
  }
}

// ——— Settings and Home, while it isn't finished ———
/** `isRead`: the bank has been approved and read, so there can be answers to keep. */
export const unfinishedWords = ({ bank, isUndone, isRead, endsAt }: { bank: string; isUndone: boolean; isRead: boolean; endsAt?: string }): { title: string; text: string; note?: string; action: string } => ({
  ...isUndone ? { title: 'Setup undone', text: 'Your figures are back as they were, and you type balances and tick moves again.', action: 'Set up again' }
    : { title: 'Setup isn’t finished', text: `Your figures haven’t changed.${isRead ? ' Your answers so far are kept.' : ''}`, action: 'Finish setting up' },
  ...endsAt ? { note: `If you don’t finish, North disconnects ${bank} by itself on ${longDay(dayOf(endsAt))}.` } : {},
})
export const finishSetupTask = (bank: string) => ({ title: `Finish setting up ${bank}`, meta: 'Your answers so far are kept' })
