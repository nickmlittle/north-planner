import type { BudgetDocument } from './budgetDocument'
import { potSide } from './ownership'
import { potDetail } from './potDetail'
import { dueDay, longDay } from '../formatting/date'
import { nextPayLands } from './recurringBills'
import { localDate } from './cardTracker'
import { monthFunded, type HouseholdState, type HouseholdTask, type SpendingPot } from './householdState'
import { monthPaydayPlans } from './monthStages'
import { potGroup } from './potKinds'
import type { PotLine } from './sectionsModel'
import { paydaySteps, stepStatus, type PaydayStep } from './transferTicks'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'

/** One of your payday moves, as Home lists it. `pence` is what to copy: the difference if it changed since ticked. */
export type HomeMove = { month: string; key: string; personId: string; amountPence: number; pence: number; text: string; to: string; done: boolean }

export type HomeLead =
  | { kind: 'moves'; month: string; moves: HomeMove[] }
  | { kind: 'task'; task: HouseholdTask }
  | { kind: 'short'; potId: string; name: string; pence: number; fact: string }
  | { kind: 'check'; potId: string; name: string; fact: string }
  | { kind: 'pot'; potId: string; name: string; fact: string }
  | { kind: 'first'; month: string }
  | { kind: 'fit'; month: string; task?: HouseholdTask }
  | { kind: 'funded'; month: string; fact?: string }
  | { kind: 'quiet' }

/** `plan`: the way into the plan, under the headline, when it needs a look. */
export type HomeFocus = { headline: string; support: string; lead: HomeLead; rest: HouseholdTask[]; plan?: string }

type Naming = { nameDestination: (destination: { kind: 'pot'; potId: string }) => string; nameAccount: (accountId: string) => string }

const pounds = (pence: number) => formatGBP(pence / 100)
const monthName = (month: string) => formatMonth(month).split(' ')[0]!
export const list = (names: string[]) => names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
const are = (names: string[]) => names.length > 1 ? 'are' : 'is'

/** The people whose pots count towards this Home: the household's, and yours (everyone's on a shared device). */
export function homePots(state: Pick<HouseholdState, 'spending' | 'pots'>, document: BudgetDocument, person: string) {
  // The household's side is two things here: joint, or an account nobody is set as owning.
  const ownerOf = (potId: string) => {
    const side = potSide(document, potId)
    if (side !== 'household') return side
    const accountId = document.budget.pots.find(pot => pot.id === potId)?.accountId
    return (document.budget.accounts.find(account => account.id === accountId)?.ownerPersonIds.length ?? 0) > 1 ? 'joint' : 'needs-owner'
  }
  const mine = (owner: string) => owner === 'joint' || owner === 'needs-owner' || person === 'both' || owner === person
  const tracked: { owner: string; pot: SpendingPot }[] = (state.spending?.groups ?? [])
    .filter(group => mine(group.key)).flatMap(group => group.pots.map(pot => ({ owner: group.key, pot })))
  const bills: { owner: string; line: PotLine }[] = state.pots.filter(line => line.kind === 'carry' && potGroup(document, line.potId))
    .map(line => ({ owner: ownerOf(line.potId), line })).filter(row => mine(row.owner))
  return { tracked, bills }
}

/** Your payday steps for a month, in the order they're listed. */
function ownMoves(document: BudgetDocument, month: string, person: string, naming: Naming): HomeMove[] {
  const ticks = document.ticks?.[month]
  const label = (step: PaydayStep, pence: number) => step.kind === 'fund'
    ? `Send ${pounds(pence)} to ${naming.nameAccount(step.accountId)}`
    : `Move ${pounds(pence)} to your ${naming.nameDestination({ kind: 'pot', potId: step.potId! }).split(' · ')[0]}`
  return paydaySteps(monthPaydayPlans(document, month).plans).filter(step => step.personId === person).map(step => {
    const status = stepStatus(ticks, step.key, step.amountPence)
    const pence = status.state === 'changed' ? status.differencePence : step.amountPence
    const to = step.kind === 'fund' ? naming.nameAccount(step.accountId) : `Your ${naming.nameDestination({ kind: 'pot', potId: step.potId! }).split(' · ')[0]}`
    return { month, key: step.key, personId: person, amountPence: step.amountPence, pence, text: label(step, pence), to, done: status.state === 'done' }
  })
}

/**
 * What Home leads with: one headline, one thing to do, and the rest of the tasks. It reads `householdState` and the
 * saved ticks, and works out no money of its own.
 */
export function homeFocus(state: HouseholdState, document: BudgetDocument, today: string, person: string, naming: Naming): HomeFocus {
  const adults = document.household.adults
  const you = adults.find(adult => adult.id === person)
  const month = monthName(state.month)
  const tickedToday = (forMonth: string, key?: string) => Object.entries(document.ticks?.[forMonth] ?? {})
    .some(([name, tick]) => (!key || name === key) && !!tick.at && localDate(new Date(tick.at)) === today)

  // ——— Payday: your moves once the money is in, or finished today ———
  const sendTask = state.tasks.find(task => task.kind === 'send' && task.owner.kind === 'person' && task.owner.personId === person)
  const sendMonth = sendTask?.target.view === 'payday' ? sendTask.target.month : undefined
  const paydayOpen = state.tasks.some(task => task.kind === 'send' || task.kind === 'joint-moves')
  const funded = !paydayOpen && monthFunded(document, state.month) && tickedToday(state.month)
  let moves: HomeMove[] = []
  if (you && !funded) {
    const landed = sendTask && (!sendTask.due || sendTask.due <= today)
    const candidates = sendMonth ? [sendMonth] : [state.month, nextMonth(state.month)]
    for (const candidate of candidates) {
      const rows = ownMoves(document, candidate, person, naming)
      if (rows.some(row => tickedToday(candidate, row.key)) || (candidate === sendMonth && rows.length && (landed || rows.some(row => row.done)))) { moves = rows; break }
    }
  }
  const left = moves.filter(row => !row.done)
  // On a shared device nobody's moves are listed, so payday leads once a pay has landed.
  const sharedPayday = you ? undefined : state.tasks.find(task => (task.kind === 'send' || task.kind === 'joint-moves') && !!task.due && task.due <= today)

  // ——— What needs saying, most pressing first ———
  const { tracked, bills } = homePots(state, document, person)
  const potName = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'A pot'
  const short = bills.filter(row => (row.line.answer.spare ?? 0) < 0)
  const over = tracked.filter(row => row.pot.tone === 'over').map(row => row.pot.name)
  const ahead = tracked.filter(row => row.pot.tone === 'ahead').map(row => row.pot.name)
  // The pot the headline is about, when nothing else gives you something to press.
  const hot = tracked.find(row => row.pot.tone === 'over') ?? tracked.find(row => row.pot.tone === 'ahead')
  const toCheck = bills.filter(row => row.line.answer.spare === undefined)
  const unchecked = toCheck.map(row => potName(row.line.potId))
  const stale = !!state.spending?.fresh.stale && tracked.length > 0
  const unplanned = state.rows.plan.state === 'warn' && state.plan.fits
  const issues: string[] = []
  if (left.length || sharedPayday) issues.push(you ? `Payday, ${you.name}.` : 'Payday.')
  if (short.length) { const names = short.map(row => potName(row.line.potId)); issues.push(`The ${list(names)} ${names.length > 1 ? 'pots are' : 'pot is'} short.`) }
  if (!state.plan.fits) issues.push(`${monthName(state.plan.month)} is ${pounds(state.plan.over)} more than your pay.`)
  if (stale) issues.push(`${month} isn’t up to date.`)
  if (over.length) issues.push(`${list(over)} ${are(over)} over plan.`)
  if (ahead.length) issues.push(`${list(ahead)} ${are(ahead)} running ahead.`)
  if (unplanned) issues.push(`${state.rows.plan.short}.`)
  if (unchecked.length) issues.push(`${list(unchecked)} ${unchecked.length === 1 ? 'needs its' : 'need their'} balance checked.`)

  const hasPlan = tracked.length > 0 || bills.length > 0
  const empty = !Object.values(document.budget.snapshots).some(snapshot => snapshot.items.length)
  const onTrack = you ? `You’re on track, ${you.name}.` : 'You’re on track.'
  // Your moves are finished: say so, and what is still waiting on someone else.
  const finished = !funded && moves.length > 0 && !left.length
  const others = state.tasks.filter(task => (task.kind === 'send' && task !== sendTask) || task.kind === 'joint-moves')
  const waiting = others.map(task => task.kind === 'joint-moves' ? 'the joint pots' : task.owner.kind === 'person' ? `${adults.find(adult => task.owner.kind === 'person' && adult.id === task.owner.personId)?.name ?? 'someone'}’s moves` : 'a move')
  const headline = funded ? `${month} is funded.`
    : finished ? `Your moves are done, ${you!.name}.`
    : issues[0] ?? (hasPlan ? onTrack : `${month} has no pots to show yet.`)
  const missing = stale ? `${missingSpending(state.spending!.fresh)} Pots may be lower.` : ''
  const support = funded ? missing || (issues[0] ?? '')
    : finished ? waiting.length ? `Waiting for ${list(waiting)}.` : issues[0] ?? 'Nothing is waiting on you.'
    // Missing spending could change the answer, so it's said under whatever leads.
    : stale ? missing
    : left.length ? issues[1] ?? `${monthName(moves[0]!.month)}’s pay is in.`
    : issues[1] ?? (empty ? 'Add your income and costs to see your pots here.' : !hasPlan || issues.length ? '' : 'Every pot is where it should be.')

  // ——— The one thing to do ———
  const theirs = (task: HouseholdTask) => you !== undefined && task.owner.kind === 'person' && task.owner.personId !== person
  // While spending is missing, the upload that brings it in comes first.
  const upload = state.tasks.find(task => task.kind === 'upload')
  // "Make <Month> fit" is the link under the headline, so it is neither the card nor a row.
  const first = state.tasks.find(task => !theirs(task) && task.kind !== 'make-fit' && !(moves.length && task === sendTask))
  const detail = (potId: string) => potDetail(document, potId, today, state.month)!
  /** Why the bills pot is short: the first bill it can't pay. */
  const shortFact = (potId: string) => {
    const { due, deadline } = detail(potId)
    const bill = due.find(row => row.date === deadline)
    return bill ? `${bill.name} is due ${dueDay(bill.date, today)}` : 'More has been spent than it holds'
  }
  const checkFact = (potId: string) => {
    const due = detail(potId).due.reduce((all, row) => all + row.pence, 0)
    return due ? `${pounds(due)} due before payday` : 'Nothing due before payday'
  }
  const hotFact = (pot: SpendingPot) => {
    if (pot.tone !== 'over') return pot.weeklyPence === undefined ? 'Ahead of an even pace' : `About ${pounds(pot.weeklyPence).replace(/\.00$/, '')} a week keeps it on plan`
    const { pence, spent } = detail(pot.potId)
    const biggest = [...spent].sort((a, b) => b.pence - a.pence)[0]
    return `${stale ? 'At least ' : ''}${pounds(pence)} over${biggest ? `. Biggest: ${biggest.name} ${pounds(biggest.pence)}` : ''}`
  }
  const payday = funded ? nextPayLands(document, today) : undefined
  const lead: HomeLead = funded ? { kind: 'funded', month: state.month, ...payday ? { fact: `Next payday ${longDay(payday)}` } : {} }
    : moves.length ? { kind: 'moves', month: moves[0]!.month, moves }
    : sharedPayday ? { kind: 'task', task: sharedPayday }
    // The card follows the headline: a plan over your pay is the thing to do, unless a short bills pot is.
    : !state.plan.fits && !short.length ? { kind: 'fit', month: monthName(state.plan.month), task: state.tasks.find(task => task.kind === 'make-fit') }
    : upload ? { kind: 'task', task: upload }
    : short[0] ? { kind: 'short', potId: short[0].line.potId, name: potName(short[0].line.potId), pence: -short[0].line.answer.spare!, fact: shortFact(short[0].line.potId) }
    : first ? { kind: 'task', task: first }
    : hot ? { kind: 'pot', potId: hot.pot.potId, name: hot.pot.name, fact: hotFact(hot.pot) }
    : toCheck[0] ? { kind: 'check', potId: toCheck[0].line.potId, name: potName(toCheck[0].line.potId), fact: checkFact(toCheck[0].line.potId) }
    : empty ? { kind: 'first', month }
    : { kind: 'quiet' }

  const rest = state.tasks
    .filter(task => task.kind !== 'make-fit' && !(lead.kind === 'task' && task === lead.task) && !(lead.kind === 'moves' && task === sendTask))
    .sort((a, b) => Number(b.kind === 'upload') - Number(a.kind === 'upload'))
  // A first run's card, and a "Make it fit" card, are already the way into the plan.
  const plan = lead.kind === 'first' || lead.kind === 'fit' ? undefined : !state.plan.fits ? `Make ${monthName(state.plan.month)} fit` : unplanned ? 'Open plan' : undefined
  return { headline, support, lead, rest, ...plan ? { plan } : {} }
}

/** "No Amex spending since 8 November." */
export function missingSpending(fresh: { through?: string; source: string }) {
  if (!fresh.through) return `No ${fresh.source} spending in yet.`
  return `No ${fresh.source} spending since ${longDay(fresh.through)}.`
}

function nextMonth(month: string) {
  const [year, number] = month.split('-').map(Number) as [number, number]
  return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`
}
