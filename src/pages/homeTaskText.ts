import type { HouseholdTask } from '../domain/householdState'

export type TaskWords = { person: string; today: string; nameOf: (personId: string) => string; cardName?: string }

const theirName = (task: HouseholdTask, { person, nameOf }: TaskWords) => task.owner.kind === 'person' && task.owner.personId !== person ? nameOf(task.owner.personId) : ''

/** Home's shorter wording for a task. */
export const taskTitle = (task: HouseholdTask, words: TaskWords) => task.kind === 'send' && theirName(task, words) ? `${theirName(task, words)}’s moves`
  : task.kind === 'send' && task.owner.kind === 'person' && task.owner.personId === words.person ? 'Your moves'
  : task.kind === 'joint-moves' ? 'Joint pot moves'
  : task.kind === 'pay-bill' && words.cardName ? task.title.replace(/ bill$/, ` ${words.cardName} bill`)
  : task.title

/**
 * What's under a task's title. Only among the household's does it say whose it is (`sayWhose`), since any other
 * heading already has.
 */
export const taskDetail = (task: HouseholdTask, sayWhose: boolean, { person, today, nameOf }: TaskWords, onCard = false) => [
  // Check pots names its person in its title, and so does another person's moves.
  sayWhose && task.owner.kind === 'person' && task.kind !== 'check-pots' && task.kind !== 'send' ? task.owner.personId === person ? 'Yours' : `${nameOf(task.owner.personId)}’s` : '',
  // A send's line can go on to name every step after the next one; its count is enough here.
  (task.lead && onCard ? task.lead.meta : task.meta).split(' · then ')[0]!.replace(/^Then move them /, /^Sort 1 /.test(task.title) ? 'Then move it ' : 'Then move them ').replace(/^Last uploaded .*/, '').replace(/^Then move them into (.+): (£[\d,.]+) so far$/, '$2 so far for $1'),
  task.kind === 'pay-bill' && task.due && task.due < today && !/ was due /.test(task.meta) ? 'overdue' : '',
].filter(Boolean).join(' · ')
