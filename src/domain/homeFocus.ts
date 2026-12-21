import type { BudgetDocument } from './budgetDocument'
import { potSide } from './ownership'
import { potDetail } from './potDetail'
import { dueDay, longDay, longDayDate } from '../formatting/date'
import { nextPayLands } from './recurringBills'
import { arrivalDate, payState } from './payConfirmation'
import { localDate } from './cardTracker'
import { monthFunded, type HouseholdState, type HouseholdTask, type SpendingPot } from './householdState'
import { monthPaydayPlans } from './monthStages'
import { potGroup } from './potKinds'
import type { PotLine } from './sectionsModel'
import { paydaySteps, setStepTick, stepStatus, type PaydayStep } from './transferTicks'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'

/** One of your payday moves, as Home lists it. `pence` is what to copy: the difference if it changed since ticked. */
export type HomeMove = { month: string; key: string; personId: string; amountPence: number; pence: number; text: string; to: string; done: boolean }

export type HomeLead =
  /** `waiting`: once yours are all made, who is still to make theirs. */
  | { kind: 'moves'; month: string; moves: HomeMove[]; waiting?: string; /** Your moves are all made and the joint ones wait on someone's pay: the card says so, in place of the list. */ settled?: string; /** Ticking your last open move hands the card to something else (a done, funded or joint card), so its Undo goes in a toast. */ closes?: boolean }
  /** Your pay is due and not confirmed: "Is your pay in?". `date` is when it arrives. */
  | { kind: 'pay'; month: string; personId: string; name: string; date: string }
  /** Everyone's pay is in and the joint pot moves are open: `fact` is "6 moves, £2,940", and "Ben’s pay is in" when theirs unlocked it. */
  | { kind: 'joint'; task: HouseholdTask; fact: string }
  | { kind: 'task'; task: HouseholdTask }
  | { kind: 'short'; potId: string; name: string; pence: number; fact: string }
  | { kind: 'check'; potId: string; name: string; fact: string }
  | { kind: 'pot'; potId: string; name: string; fact: string }
  | { kind: 'first'; month: string }
  | { kind: 'fit'; month: string; /** Pence the plan is over your pay. */ over: number; task?: HouseholdTask }
  /** `fact`: "Your £3,100 and Ben’s share are both in Joint · next payday Thursday 28 January". */
  | { kind: 'funded'; month: string; fact: string }
  | { kind: 'quiet' }

/**
 * `plan`: the way into the plan, when it needs a look and the card isn't already it.
 * `waiting`: rows waiting on someone's pay. Home shows them, greyed; they never count as tasks.
 */
export type HomeFocus = { lead: HomeLead; rest: HouseholdTask[]; waiting?: HouseholdTask[]; plan?: string }

type Naming = { nameDestination: (destination: { kind: 'pot'; potId: string }) => string; nameAccount: (accountId: string) => string }

const pounds = (pence: number) => formatGBP(pence / 100)
const monthName = (month: string) => formatMonth(month).split(' ')[0]!
export const list = (names: string[]) => names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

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
 * What Home leads with: one thing to do, and the rest of the tasks. It reads `householdState` and the
 * saved ticks, and works out no money of its own.
 */
export function homeFocus(state: HouseholdState, document: BudgetDocument, today: string, person: string, naming: Naming): HomeFocus {
  const adults = document.household.adults
  const you = adults.find(adult => adult.id === person)
  const month = monthName(state.month)
  const tickedToday = (forMonth: string, key?: string) => Object.entries(document.ticks?.[forMonth] ?? {})
    .some(([name, tick]) => (!key || name === key) && !!tick.at && localDate(new Date(tick.at)) === today)

  // ——— Payday: your moves once the money is in, or finished today ———
  // A row waiting on someone's pay is shown by Home but never counts as a task.
  const real = state.tasks.filter(task => !task.waitingFor)
  const nameOf = (personId: string) => adults.find(adult => adult.id === personId)?.name ?? 'someone'
  const owns = (personId: string) => personId === person ? 'your' : `${nameOf(personId)}’s`
  const waitingRows = state.tasks.filter(task => task.waitingFor).map(task => task.waitingOn ? { ...task, waitingFor: `${list(task.waitingOn.map(owns))} pay` } : task)
  const sendTask = real.find(task => task.kind === 'send' && task.owner.kind === 'person' && task.owner.personId === person)
  const sendMonth = sendTask?.target.view === 'payday' ? sendTask.target.month : undefined
  const paydayOpen = real.some(task => task.kind === 'send' || task.kind === 'joint-moves')
  const funded = !paydayOpen && monthFunded(document, state.month) && tickedToday(state.month)
  let moves: HomeMove[] = []
  if (you && !funded) {
    // Your moves are yours once you've said your pay is in (a send task only exists then).
    const landed = !!sendTask
    const candidates = sendMonth ? [sendMonth] : [state.month, nextMonth(state.month)]
    for (const candidate of candidates) {
      const rows = ownMoves(document, candidate, person, naming)
      if (rows.some(row => tickedToday(candidate, row.key)) || (candidate === sendMonth && rows.length && (landed || rows.some(row => row.done)))) { moves = rows; break }
    }
  }
  const left = moves.filter(row => !row.done)
  // The joint pot moves wait on someone's pay (for this month's moves), or are open now that everyone's is in.
  const jointFor = (task: HouseholdTask) => task.kind === 'joint-moves' && task.target.view === 'payday' && (!moves.length || task.target.month === moves[0]!.month)
  const jointWait = state.tasks.find(task => jointFor(task) && task.waitingOn?.length)
  const jointReady = real.find(task => jointFor(task) && !task.waitingFor && !!task.due)
  /** Your moves are done and the joint ones are the next thing: the list gives way to that card. */
  const handedOn = !!jointReady && !!moves.length && !left.length
  // On a shared device nobody's moves are listed, so payday leads once a pay has landed.
  const sharedPayday = you ? undefined : real.find(task => (task.kind === 'send' || task.kind === 'joint-moves') && !!task.due && task.due <= today)

  // ——— What leads ———
  const { tracked, bills } = homePots(state, document, person)
  const potName = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'A pot'
  const short = bills.filter(row => (row.line.answer.spare ?? 0) < 0)
  // A pot to look at, when nothing else gives you something to press.
  const hot = tracked.find(row => row.pot.tone === 'over') ?? tracked.find(row => row.pot.tone === 'ahead')
  const toCheck = bills.filter(row => row.line.answer.spare === undefined)
  const stale = !!state.spending?.fresh.stale && tracked.length > 0
  const unplanned = state.rows.plan.state === 'warn' && state.plan.fits
  const empty = !Object.values(document.budget.snapshots).some(snapshot => snapshot.items.length)
  // Your moves are finished: say what is still waiting on someone else.
  // Someone else's moves aren't tasks on your Home, so their open ones are read from their own steps.
  const movesMonth = moves[0]?.month ?? state.month
  const othersMoves = you ? adults.filter(adult => adult.id !== person && payState(document, movesMonth, adult.id, today) === 'confirmed' && ownMoves(document, movesMonth, adult.id, naming).some(row => !row.done)).map(adult => `${adult.name}’s moves`) : []
  const others = real.filter(task => (task.kind === 'send' && task !== sendTask) || task.kind === 'joint-moves')
  const waiting = [...others.map(task => task.kind === 'joint-moves' ? 'the joint pots' : task.owner.kind === 'person' ? `${nameOf(task.owner.personId)}’s moves` : 'a move'), ...othersMoves]
  /** Whose pay unlocked the joint moves: the last to confirm, unless that is you (or nobody is you). */
  const unlockedBy = (task: HouseholdTask) => {
    const month = task.target.view === 'payday' ? task.target.month : state.month
    const last = adults.flatMap(adult => { const at = document.payConfirmations?.[month]?.[adult.id]?.at; return at ? [{ adult, at }] : [] }).sort((a, b) => b.at.localeCompare(a.at))[0]?.adult
    return last && you && last.id !== person ? last.name : undefined
  }
  const closes = left.length === 1 && (!!jointWait || !!jointReady || monthFunded(setStepTick(document, moves[0]!.month, left[0]!.key, left[0]!.amountPence), moves[0]!.month))

  // ——— The one thing to do ———
  const theirs = (task: HouseholdTask) => you !== undefined && task.owner.kind === 'person' && task.owner.personId !== person
  // While spending is missing, the upload that brings it in comes first.
  const upload = real.find(task => task.kind === 'upload')
  // "Make <Month> fit" is the way into the plan, so it is neither the card nor a row.
  const first = real.find(task => !theirs(task) && task.kind !== 'make-fit' && !(moves.length && task === sendTask))
  // Your pay is due and you haven't said it's in: that comes before anything else but your moves.
  const askPay = state.tasks.find(task => task.kind === 'confirm-pay' && task.owner.kind === 'person' && task.owner.personId === person)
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
    if (pot.tone !== 'over') return pot.weeklyPence === undefined ? pot.paceBasis === 'estimate' ? 'Heading over' : 'Ahead of an even pace' : `About ${pounds(pot.weeklyPence).replace(/\.00$/, '')} a week keeps it on plan`
    const { pence, spent } = detail(pot.potId)
    const biggest = [...spent].sort((a, b) => b.pence - a.pence)[0]
    return `${stale ? 'At least ' : ''}${pounds(pence)} over${biggest ? `. Biggest: ${biggest.name} ${pounds(biggest.pence)}` : ''}`
  }
  const payday = funded ? nextPayLands(document, today) : undefined
  /** "Joint pot moves wait for Ben’s pay on Thursday 24 December": the date is given when everyone waited on lands the same day. */
  const settled = () => {
    const ids = jointWait!.waitingOn!
    const dates = new Set(ids.map(id => arrivalDate(document, moves[0]!.month, id)))
    const [date] = dates
    // A date already gone isn't worth naming: the pay is just late.
    const day = dates.size === 1 && date && date >= today ? ` on ${longDayDate(date)}` : ''
    return `Joint pot moves wait for ${list(ids.map(owns))} pay${day}`
  }
  /** What the funded card says: the sends into a joint account, yours then the others', and when the next pay lands. */
  const fundedFact = () => {
    const joint = new Set(document.budget.accounts.filter(account => account.ownerPersonIds.length > 1).map(account => account.id))
    const sends = paydaySteps(monthPaydayPlans(document, state.month).plans).filter(step => step.kind === 'fund' && joint.has(step.accountId))
    const yours = you ? sends.filter(step => step.personId === person).reduce((all, step) => all + step.amountPence, 0) : 0
    const theirs = adults.filter(adult => adult.id !== (you ? person : undefined) && sends.some(step => step.personId === adult.id))
    const parts = [...yours ? [`Your ${pounds(yours).replace(/\.00$/, '')}`] : [], ...theirs.map(adult => `${adult.name}’s`)]
    const count = parts.length
    const sentence = parts.length ? `${list(parts)}${theirs.length ? theirs.length > 1 ? ' shares' : ' share' : ''} ${count === 1 ? 'is' : count === 2 ? 'are both' : 'are all'} in Joint` : ''
    return [sentence, payday && `next payday ${longDayDate(payday)}`].filter(Boolean).join(' · ')
  }
  const lead: HomeLead = funded ? { kind: 'funded', month: state.month, fact: fundedFact() }
    : moves.length && !handedOn ? { kind: 'moves', month: moves[0]!.month, moves, ...!left.length && waiting.length ? { waiting: `Waiting for ${list(waiting)}.` } : {}, ...!left.length && jointWait ? { settled: settled() } : {}, ...closes ? { closes } : {} }
    : askPay && you && askPay.due ? { kind: 'pay', month: askPay.target.view === 'payday' ? askPay.target.month : state.month, personId: you.id, name: you.name, date: askPay.due }
    : sharedPayday ? { kind: 'task', task: sharedPayday }
    // A plan over your pay is the thing to do, unless a short bills pot is.
    : !state.plan.fits && !short.length ? { kind: 'fit', month: monthName(state.plan.month), over: state.plan.over, task: state.tasks.find(task => task.kind === 'make-fit') }
    : jointReady ? { kind: 'joint', task: jointReady, fact: [jointReady.meta.replace(' · ', ', '), unlockedBy(jointReady) && `${unlockedBy(jointReady)}’s pay is in`].filter(Boolean).join(' · ') }
    : upload ? { kind: 'task', task: upload }
    : short[0] ? { kind: 'short', potId: short[0].line.potId, name: potName(short[0].line.potId), pence: -short[0].line.answer.spare!, fact: shortFact(short[0].line.potId) }
    : first ? { kind: 'task', task: first }
    : hot ? { kind: 'pot', potId: hot.pot.potId, name: hot.pot.name, fact: hotFact(hot.pot) }
    : toCheck[0] ? { kind: 'check', potId: toCheck[0].line.potId, name: potName(toCheck[0].line.potId), fact: checkFact(toCheck[0].line.potId) }
    : empty ? { kind: 'first', month }
    : { kind: 'quiet' }

  const rest = real
    .filter(task => task.kind !== 'make-fit' && !(lead.kind === 'pay' && task === askPay) && !((lead.kind === 'task' || lead.kind === 'joint') && task === lead.task) && !(lead.kind === 'moves' && task === sendTask))
    .sort((a, b) => Number(b.kind === 'upload') - Number(a.kind === 'upload'))
  // A first run's card, and a "Make it fit" card, are already the way into the plan.
  const plan = lead.kind === 'first' || lead.kind === 'fit' ? undefined : !state.plan.fits ? `Make ${monthName(state.plan.month)} fit` : unplanned ? 'Open plan' : undefined
  return { lead, rest, waiting: waitingRows, ...plan ? { plan } : {} }
}

/** The card is saying something else has been covered, so what would have led it goes back to the to-dos and plan link. */
export function focusBehindDone(focus: HomeFocus): HomeFocus {
  const { lead, rest } = focus
  if (lead.kind === 'task') return { ...focus, rest: [lead.task, ...rest] }
  return lead.kind === 'fit' ? { ...focus, plan: `Make ${lead.month} fit` } : focus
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
