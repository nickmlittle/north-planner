import { isStaleStep } from './bankMakes'
import type { BudgetDocument } from './budgetDocument'
import { payInNeeds } from './liveOn'
import { potSide } from './ownership'
import { potDetail } from './potDetail'
import { dueDay, longDay } from '../formatting/date'
import { localDate } from './cardTracker'
import { monthFunded, type HouseholdState, type HouseholdTask, type SpendingPot } from './householdState'
import { whosePay } from './jointGate'
import { movesLeft, movesLeftText, stepOpen, type MovesLeft } from './paydayFlow'
import { potGroup } from './potKinds'
import type { PaydayStepLine, PotLine } from './sectionsModel'
import { canSend, fundedWords, jointWaitWords, monthMoves, transfersEnd } from './transfersRun'
import { list } from '../formatting/list'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'

export type HomeLead =
  /**
   * Your moves, made in Do my transfers. `left`: what it will ask for. `joint`: "joint pot moves wait for Ben’s pay".
   * `settled`: yours are all made, and the done card says what the month still waits for.
   */
  | { kind: 'moves'; month: string; left: MovesLeft; joint?: string; settled?: string }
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

const pounds = (pence: number) => formatGBP(pence / 100)
const monthName = (month: string) => formatMonth(month).split(' ')[0]!
export { list }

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

/**
 * What Home leads with: one thing to do, and the rest of the tasks. It reads `householdState` and the
 * saved ticks, and works out no money of its own. `noUpload`: uploading needs a computer, so on a phone it's neither the card nor a row.
 */
export function homeFocus(state: HouseholdState, document: BudgetDocument, today: string, person: string, { noUpload = false }: { noUpload?: boolean } = {}): HomeFocus {
  const adults = document.household.adults
  const you = adults.find(adult => adult.id === person)
  const month = monthName(state.month)
  const madeToday = (at: string | undefined) => !!at && localDate(new Date(at)) === today

  // ——— Payday: your moves once the money is in, or finished today ———
  // A row waiting on someone's pay is shown by Home but never counts as a task.
  const real = state.tasks.filter(task => !task.waitingFor && !(noUpload && task.kind === 'upload'))
  const nameOf = (personId: string) => adults.find(adult => adult.id === personId)?.name ?? 'someone'
  const waitingRows = state.tasks.filter(task => task.waitingFor).map(task => task.waitingOn ? { ...task, waitingFor: whosePay(document, task.waitingOn, person) } : task)
  const sendTask = real.find(task => task.kind === 'send' && task.owner.kind === 'person' && task.owner.personId === person)
  const sendMonth = sendTask?.target.view === 'payday' ? sendTask.target.month : undefined
  /** Your own moves for pay above or below the amount you live on, not made yet: nothing says you're done while there are any. */
  const extra = real.find(task => task.kind === 'extra-moves')
  /** The same, with none that can be asked for while the bank can't be checked. */
  const extraHeld = !!you && !extra && !!state.stalePots && Object.keys(document.payConfirmations ?? {}).some(key => payInNeeds(document, key, person, today) === 'moves')
  const paydayOpen = !!extra || extraHeld || real.some(task => task.kind === 'send' || task.kind === 'joint-moves')
  const funded = !paydayOpen && monthFunded(document, state.month) && Object.values(document.ticks?.[state.month] ?? {}).some(tick => madeToday(tick.at))
  let moves: PaydayStepLine[] = [], movesMonth = state.month
  if (you && !funded) {
    // Your moves are yours once you've said your pay is in (a send task only exists then).
    for (const candidate of sendMonth ? [sendMonth] : [state.month, nextMonth(state.month)]) {
      const { yours } = monthMoves(document, candidate, person, today)
      if (candidate !== sendMonth && !yours.some(step => madeToday(step.ticked?.at))) continue
      // Any still to make are only offered when Do my transfers would open on them.
      if (yours.some(stepOpen) && !canSend(document, candidate, person, today)) continue
      // One that can't be asked for now is left out, and with only those open there's nothing to lead with.
      const asked = yours.filter(step => !stepOpen(step) || !isStaleStep(document, step, state.stalePots))
      if (asked.length < yours.length && !asked.some(stepOpen)) break
      moves = asked
      movesMonth = candidate
      break
    }
  }
  const left = movesLeft(moves)
  const yoursMade = moves.length > 0 && !moves.some(stepOpen)
  // The joint pot moves wait on someone's pay (for this month's moves), or are open now that everyone's is in.
  const jointFor = (task: HouseholdTask) => task.kind === 'joint-moves' && task.target.view === 'payday' && (!moves.length || task.target.month === movesMonth)
  const jointWait = state.tasks.find(task => jointFor(task) && task.waitingOn?.length)
  /** Some of yours for that month are still open, to send or only to check (already sent for more than is needed), so yours come first: the joint moves are a row, not the card. */
  const beforeYours = (task: HouseholdTask) => !!you && task.kind === 'joint-moves' && task.target.view === 'payday' && monthMoves(document, task.target.month, person, today).yours.some(stepOpen)
  const jointReady = real.find(task => jointFor(task) && !task.waitingFor && !!task.due && !beforeYours(task))
  /** Your moves are done and the joint ones are the next thing: that card takes over. */
  const handedOn = !!jointReady && yoursMade
  // On a shared device nobody's moves are listed, so payday leads once a pay has landed.
  const sharedPayday = you ? undefined : real.find(task => (task.kind === 'send' || task.kind === 'joint-moves') && !!task.due && task.due <= today)

  // ——— What leads ———
  const { tracked, bills } = homePots(state, document, person)
  const potName = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'A pot'
  const short = bills.filter(row => (row.line.answer.spare ?? 0) < 0 && !state.stalePots?.has(row.line.potId))
  // A pot to look at, when nothing else gives you something to press. One the bank says holds less isn't kept on plan by spending slower.
  const hot = tracked.find(row => row.pot.tone === 'over') ?? tracked.find(row => row.pot.tone === 'ahead' && !row.pot.shortPence && row.pot.budgetLeft === undefined)
  const toCheck = bills.filter(row => row.line.answer.spare === undefined)
  const stale = !!state.spending?.fresh.stale && tracked.length > 0
  const unplanned = state.rows.plan.state === 'warn' && state.plan.fits
  const empty = !document.budget.items.length
  /** Your moves are finished: what the month still waits for. */
  const settled = () => {
    if (jointWait) return jointWaitWords(document, movesMonth, jointWait.waitingOn!, person, today).line
    const waiting = [...real.some(jointFor) ? ['the joint pots'] : [], ...transfersEnd(document, movesMonth, person, today).othersLeft.map(id => `${nameOf(id)}’s moves`)]
    return waiting.length ? `Waiting for ${list(waiting)}.` : undefined
  }
  const movesLead = (): HomeLead => {
    const done = yoursMade ? settled() : undefined
    return { kind: 'moves', month: movesMonth, left, ...!yoursMade && jointWait ? { joint: `joint pot moves wait for ${jointWaitWords(document, movesMonth, jointWait.waitingOn!, person, today).pay}` } : {}, ...done ? { settled: done } : {} }
  }
  /** Whose pay unlocked the joint moves: the last to confirm, unless that is you (or nobody is you). */
  const unlockedBy = (task: HouseholdTask) => {
    const month = task.target.view === 'payday' ? task.target.month : state.month
    const last = adults.flatMap(adult => { const at = document.payConfirmations?.[month]?.[adult.id]?.at; return at ? [{ adult, at }] : [] }).sort((a, b) => b.at.localeCompare(a.at))[0]?.adult
    return last && you && last.id !== person ? last.name : undefined
  }

  // ——— The one thing to do ———
  const theirs = (task: HouseholdTask) => you !== undefined && task.owner.kind === 'person' && task.owner.personId !== person
  // While spending is missing, the upload that brings it in comes first.
  const upload = real.find(task => task.kind === 'upload')
  // "Make <Month> fit" is the way into the plan, so it is neither the card nor a row.
  const first = real.find(task => !theirs(task) && task.kind !== 'make-fit' && !(moves.length && task === sendTask) && !beforeYours(task))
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
    return due ? `${pounds(due)} due before payday` : 'Nothing due before payday’s moves'
  }
  const hotFact = (pot: SpendingPot) => {
    if (pot.tone !== 'over') return pot.weeklyPence === undefined ? pot.paceBasis === 'estimate' ? 'Heading over' : 'Ahead of an even pace' : `About ${pounds(pot.weeklyPence).replace(/\.00$/, '')} a week keeps it on plan`
    const { pence, spent } = detail(pot.potId)
    const biggest = [...spent].sort((a, b) => b.pence - a.pence)[0]
    return `${stale ? 'At least ' : ''}${pounds(pence)} over${biggest ? `. Biggest: ${biggest.name} ${pounds(biggest.pence)}` : ''}`
  }
  /** What the funded card says: whose shares are in the joint account, and when the next pay lands. */
  const fundedFact = () => {
    const { shares, nextPay } = fundedWords(document, state.month, person, today)
    return [shares, nextPay && `next payday ${nextPay}`].filter(Boolean).join(' · ')
  }
  const lead: HomeLead = funded ? { kind: 'funded', month: state.month, fact: fundedFact() }
    : moves.length && !handedOn && !(yoursMade && (extra || extraHeld)) ? movesLead()
    : askPay && you && askPay.due ? { kind: 'pay', month: askPay.target.view === 'payday' ? askPay.target.month : state.month, personId: you.id, name: you.name, date: askPay.due }
    : sharedPayday ? { kind: 'task', task: sharedPayday }
    // A plan over your pay is the thing to do, unless a short bills pot is.
    : !state.plan.fits && !short.length ? { kind: 'fit', month: monthName(state.plan.month), over: state.plan.over, task: state.tasks.find(task => task.kind === 'make-fit') }
    : yoursMade && extra ? { kind: 'task', task: extra }
    : jointReady ? { kind: 'joint', task: jointReady, fact: [jointReady.moves && movesLeftText(jointReady.moves), unlockedBy(jointReady) && `${unlockedBy(jointReady)}’s pay is in`].filter(Boolean).join(' · ') }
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
