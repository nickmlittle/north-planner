import { list } from '../../formatting/list'
import type { ProviderInfo } from '../providers'
import type { Conflict } from './conflicts'
import { money } from './facts'
import type { PotChange, Preview } from './preview'
import type { SetupDraft } from './setupData'

/** The steps of guided setup, what each waits for, and the lines that sum one up. No step checks which provider it is for. */

export type SetupStep = 'about' | 'connect' | 'match' | 'transactions' | 'balances' | 'finish'

/** The steps a provider's setup has, from what it offers. One already connected, setting up a pot it has found since, starts at matching. */
export function setupSteps(provider: Pick<ProviderInfo, 'way' | 'pots' | 'transactions'>, { isConnected = false, builtTransactions = false } = {}): SetupStep[] {
  if (provider.way !== 'automatic') return []
  return [...isConnected ? [] : ['about', 'connect'] as const, 'match', ...provider.transactions && builtTransactions ? ['transactions'] as const : [], ...provider.pots ? ['balances'] as const : [], 'finish']
}

/** The step to open at: the one it was left at, if the questions before it are still answered. Someone else's edit, or a newer look at the bank, can ask one again. */
export function stepToOpen(preview: Pick<Preview, 'blocks' | 'conflicts'>, draft: Pick<SetupDraft, 'reached'>): 'match' | 'balances' | 'finish' {
  if (!draft.reached || draft.reached === 'match' || preview.blocks.match.length) return 'match'
  if (preview.conflicts.length && (draft.reached === 'balances' || preview.blocks.balances.length)) return 'balances'
  return draft.reached === 'balances' ? 'match' : 'finish'
}
/** After matching: straight to the last step when nothing differs. */
export const afterMatching = (preview: Pick<Preview, 'conflicts'>): 'balances' | 'finish' => preview.conflicts.length ? 'balances' : 'finish'
export const canFinish = ({ blocks, linkedPots }: Pick<Preview, 'blocks' | 'linkedPots'>): boolean => linkedPots > 0 && !blocks.match.length && !blocks.balances.length

/** Records an answer in step 4. One question that covers several answers each of them. */
export const answerConflict = (draft: SetupDraft, conflict: Pick<Conflict, 'key' | 'covers'>, choice: string): SetupDraft =>
  ({ ...draft, answers: { ...draft.answers, ...Object.fromEntries((conflict.covers ?? [conflict.key]).map(key => [key, choice])) } })
export const answerOneAtATime = (draft: SetupDraft): SetupDraft => ({ ...draft, oneAtATime: true })

const count = (pence: number, one: string, many: string) => pence === 1 ? one : many

/** "7 pots have the same name in North and Made-up bank, and Spending is Made-up bank Joint’s main balance. One needs a look." */
export function matchIntro({ matching: { matches, questions, accounts } }: Preview, bank: string): string {
  const same = matches.filter(row => row.how === 'same-name').length, mains = matches.filter(row => row.how === 'main')
  const main = mains.length ? `, and ${list(mains.map(row => `${row.name} is ${accounts.find(account => account.accountId === row.accountId)!.name}’s main balance`))}` : ''
  const lead = !questions.length && !mains.length && matches.length === same && same > 1 ? `All ${same} pots have` : same === 1 ? '1 pot has' : same ? `${same} pots have` : 'No pots have'
  return `${lead} the same name in North and ${bank}${main}.${questions.length ? ` ${questions.length === 1 ? 'One needs' : `${questions.length} need`} a look.` : ''}`
}
/** The accounts whose main balance no pot in North uses. Nothing when there are none. */
export function onlyPotsNote({ matching: { accounts } }: Preview): string | undefined {
  const only = accounts.filter(row => row.onlyPots)
  if (!only.length) return undefined
  if (only.length === accounts.length) return `Only pots are linked. No pot in North uses ${only.length === 1 ? `${only[0]!.name}’s` : only.length === 2 ? 'either account’s' : 'any of these accounts’'} main balance.`
  return `No pot in North uses ${list(only.map(row => `${row.name}’s`))} main balance, so only ${only.length === 1 ? 'its' : 'their'} pots are linked.`
}
/** "4 pots don’t match Made-up bank." */
export const differWords = ({ differ }: Pick<Preview, 'differ'>, bank: string): string => `${differ} ${count(differ, 'pot doesn’t', 'pots don’t')} match ${bank}.`
/** "4 of your 10 pots will change when you press Finish. Tax savings will need £900.00 moved in." */
export function finishIntro({ changes, linkedPots }: Preview, bank: string): string {
  const changed = changes.filter(row => row.changes), moving = moneyToMoveIn(changes)
  if (!changed.length) return `${linkedPots === 1 ? 'Your pot matches' : `All ${linkedPots} pots match`} ${bank}, so no figures change.`
  return [`${changed.length} of your ${changes.length} pots will change when you press Finish.`, ...moving.map(row => `${row.name} will need ${money(row.moveIn)} moved in.`)].join(' ')
}
/** The changes that ask for money, which come first. After Finish they're what's next. */
export const moneyToMoveIn = (changes: readonly PotChange[]): PotChange[] => changes.filter(row => row.changes && row.moveIn > 0)
export const otherChanges = (changes: readonly PotChange[]): PotChange[] => changes.filter(row => row.changes && !row.moveIn)
export const unchanged = (changes: readonly PotChange[]): PotChange[] => changes.filter(row => !row.changes)
