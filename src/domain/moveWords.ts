import { list } from '../formatting/list'
import { longDay } from '../formatting/date'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'
import { towardsExtra } from './bankExtra'
import { extraPot, type ExtraPot } from './extraKeys'
import { extraSteps, onlyExtraPots } from './liveOn'
import { shortAccountLabels } from './accountNames'
import { bankName } from './bankMakes'
import { answerKey, type MoveAnswer } from './bankMoveAnswers'
import { askedOf, senderOf, type NamedMove } from './bankMoveNames'
import type { BudgetDocument } from './budgetDocument'
import { statementTransactions } from './cardStatements'
import { cardTracker, localDate, parseStatementKey } from './cardTracker'
import type { Owner } from './householdState'
import { monthPaydayPlans } from './monthStages'
import { potSide } from './ownership'
import { monthBills } from './recurringBills'
import { paydaySteps, stepStatus } from './transferTicks'

/** A bank move, and what can be said of it, in words. */

type Doc = Pick<BudgetDocument, 'budget' | 'household' | 'card'>
type HomeDoc = Doc & Pick<BudgetDocument, 'ticks' | 'scenarios'>
const pounds = (pence: number) => formatGBP(Math.abs(pence) / 100)
const monthName = (month: string) => formatMonth(month).split(' ')[0]!
const cardOf = (document: Doc) => { const { cards } = cardTracker(document); return cards.find(card => card.setAside) ?? cards[0] }

/** "Groceries", "your Spending", "Ben’s Spending", "the Amex pot". */
export function potWords(document: Doc, potId: string, viewer: string): string {
  const name = document.budget.pots.find(pot => pot.id === potId)?.name ?? 'a pot', side = potSide(document, potId)
  if (cardOf(document)?.setAside?.potId === potId) return `the ${name} pot`
  return side === 'household' ? name : side === viewer ? `your ${name}` : `${document.household.adults.find(adult => adult.id === side)!.name}’s ${name}`
}

/** The account a pot is in: "the joint account" when it's the only one of its kind they share, else its name. */
function accountWords(document: Doc, potId: string): string {
  const account = document.budget.accounts.find(row => row.id === document.budget.pots.find(pot => pot.id === potId)?.accountId)
  if (!account) return 'its account'
  const isShared = account.ownerPersonIds.length > 1, alike = document.budget.accounts.filter(row => row.ownerPersonIds.length > 1 && row.accountTypeId === account.accountTypeId && row.name === account.name)
  return isShared && alike.length === 1 ? 'the joint account' : shortAccountLabels(document.budget.accounts, document.household.adults).get(account.id)!
}

/** Where the money went, or came from. The bank says only which account a pot's money passed through. */
function otherEnd(document: Doc, move: NamedMove, viewer: string): string {
  if (move.otherPotId) return potWords(document, move.otherPotId, viewer)
  if (move.moves.some(row => row.pairId)) return 'a pot that isn’t linked'
  const sender = document.household.adults.find(adult => adult.id === senderOf(move))
  if (sender) return sender.id === viewer ? 'your own account' : `${sender.name}’s own account`
  return move.moves.some(row => row.fromOtherAccount || row.afterPaymentIn) ? 'another account' : accountWords(document, move.potId!)
}

/** `what`: "£30.00 left Groceries". `where`: "for the joint account", and `place` as a line under it says it: "to the joint account". `date`: "15 December". */
export function moveWords(document: Doc, move: NamedMove, viewer: string) {
  const out = move.pence < 0, end = otherEnd(document, move, viewer)
  return { what: `${pounds(move.pence)} ${out ? 'left' : 'went into'} ${potWords(document, move.potId!, viewer)}`, where: `${out ? 'for' : 'from'} ${end}`, place: `${out ? 'to' : 'from'} ${end}`, date: longDay(localDate(new Date(move.at))) }
}

/** Home's one row for the moves to explain, and what its card says in their place, where there's room for more. A pot used only for pay above a set amount stays off Home, so its moves are only counted. */
export function explainTask(document: HomeDoc, moves: readonly NamedMove[], viewer: string) {
  const asked = moves.map(move => askedOf(document, move)), sole = asked[0]!.length === 1 && asked.every(ids => ids.length === 1 && ids[0] === asked[0]![0]) ? asked[0]![0]! : undefined
  const owner: Owner = sole ? { kind: 'person', personId: sole } : { kind: 'either' }
  const base = { key: 'explain', kind: 'explain' as const, owner }
  const hidden = onlyExtraPots(document), shown = moves.filter(move => !hidden.has(move.potId!) && !hidden.has(move.otherPotId ?? ''))
  if (moves.length === 1 && !shown.length) return { ...base, title: '1 move to explain', meta: 'say what it was', action: 'Say what it was', target: { view: 'explain' as const, key: answerKey(moves[0]!) } }
  if (moves.length === 1) {
    const { what, place, date } = moveWords(document, moves[0]!, viewer)
    return { ...base, title: `${what} on ${date}`, meta: 'say what it was', action: 'Say what it was', lead: { title: what, meta: `${place} on ${date}` }, target: { view: 'explain' as const, key: answerKey(moves[0]!) } }
  }
  const pots = [...new Set(shown.map(move => potWords(document, move.potId!, viewer)))]
  // The household's and someone's own together come under neither's name.
  const mixed = !sole && asked.some(ids => ids.length === 1)
  return { ...base, title: `${moves.length} moves to explain`, meta: pots.length ? `from ${list(pots)}` : 'say what they were', action: 'Say what they were', ...mixed ? { mixed: true as const } : {}, target: { view: 'explain' as const } }
}

/** An answer's button, the line under it, and what's said once it's given. */
export type AnswerWords = { label: string; note?: string; done: string }

/** `document` has the bank applied. */
export function answerWords(document: BudgetDocument, move: NamedMove, answer: MoveAnswer, viewer: string): AnswerWords {
  const out = move.pence < 0, amount = pounds(move.pence), came = out ? 'It went to' : 'It came from', pot = potWords(document, move.potId!, viewer)
  const card = cardOf(document)?.name ?? 'card', explained = `${amount} explained.`, noRecord = 'No record is needed here'
  switch (answer.kind) {
    case 'spent': return { label: 'I spent it', note: `Counts as spent outside the ${card}`, done: `${amount} counted as spent outside the ${card}.` }
    case 'between-pots': {
      const other = potWords(document, answer.otherPotId, viewer), [from, to] = out ? [pot, other] : [other, pot]
      return { label: other.charAt(0).toUpperCase() + other.slice(1), done: `${amount} counted as moved from ${from} to ${to}.` }
    }
    case 'from-carry-over': return { label: `It came from what ${pot} carried over`, note: `${amount} from earlier months`, done: `${amount} counted as carried over from earlier months.` }
    case 'outside': return { label: `${came} an account North can’t see`, note: noRecord, done: explained }
    case 'untracked-pot': return { label: `${came} a pot that isn’t linked`, note: noRecord, done: explained }
    case 'refund-back': return { label: 'It was a refund going back', note: `Money a refund left in ${pot}`, done: explained }
    case 'extra-out': return { label: `It was extra money in ${pot}`, note: 'More than its purchases need', done: explained }
    case 'planned': return 'stepKey' in answer ? stepWords(document, move, answer) : 'itemId' in answer ? planBillWords(document, move, answer) : billWords(document, move, answer.statementKey, pot)
    default: return { label: 'Something else', note: `North follows ${bankName(document, move.potId!)}’s balance`, done: explained }
  }
}

/** "January’s £640.00 for Groceries", and how much of it this move would leave. Money out is what went in for it, moved back. */
function stepWords(document: BudgetDocument, move: NamedMove, { month, stepKey }: { month: string; stepKey: string }): AnswerWords {
  const extra = extraPot(stepKey)
  if (extra) return extraWords(document, move, month, stepKey, extra)
  const step = paydaySteps(monthPaydayPlans(document, month).plans).find(row => row.key === stepKey), amount = step?.amountPence ?? Math.abs(move.pence)
  const status = stepStatus(document.ticks?.[month], stepKey, amount), back = move.pence < 0, left = (status.state === 'todo' ? amount : status.differencePence) - (back ? 0 : move.pence)
  const name = document.budget.pots.find(pot => pot.id === step?.potId)?.name ?? 'the pot'
  return { label: `${monthName(month)}’s ${pounds(amount)} for ${name}${back ? ', moved back' : ''}`, note: `The payday move${left > 0 ? `, with ${pounds(left)} still to move` : left < 0 ? `, ${pounds(left)} more than planned` : ''}`,
    done: `${pounds(move.pence)} ${back ? 'taken off' : 'counted towards'} ${monthName(month)}’s payday move to ${name}.` }
}

/** The same for pay above or below the amount someone lives on, which can come out of a pot: "January’s £350.00 from Contractor savings". */
function extraWords(document: BudgetDocument, move: NamedMove, month: string, stepKey: string, { personId, way, potId }: ExtraPot): AnswerWords {
  const step = extraSteps(document, month, personId, move.at.slice(0, 10)).find(row => row.key === stepKey), pence = towardsExtra(stepKey, move)!, back = pence < 0
  const amount = step?.recordPence ?? Math.abs(pence), left = (step?.amountPence ?? 0) - (back ? 0 : pence)
  const place = `${way === 'back' ? 'from' : 'to'} ${document.budget.pots.find(pot => pot.id === potId)?.name ?? 'the pot'}`
  return { label: `${monthName(month)}’s ${pounds(amount)} ${place.replace(/^to /, 'for ')}${back ? ', moved back' : ''}`, note: `The payday move${back ? '' : left > 0 ? `, with ${pounds(left)} still to move` : left < 0 ? `, ${pounds(left)} more than planned` : ''}`,
    done: `${pounds(pence)} ${back ? 'taken off' : 'counted towards'} ${monthName(month)}’s payday move ${place}.` }
}

/** "It paid Broadband", what the plan has for it, and how far off that was. Money in is the bill coming back. */
function planBillWords(document: BudgetDocument, move: NamedMove, { month, itemId }: { month: string; itemId: string }): AnswerWords {
  const { card, ...plan } = document, bill = monthBills({ ...plan, ...card ? { card: { ...card, billPayments: [] } } : {} }, month, '').find(row => row.itemId === itemId)
  const name = bill?.name ?? 'the bill', off = bill ? Math.abs(move.pence) - bill.amountPence : 0, planned = bill ? `${pounds(bill.amountPence)} planned for ${longDay(bill.date)}` : undefined
  if (move.pence > 0) return { label: `${name} came back`, ...planned ? { note: planned } : {}, done: `${pounds(move.pence)} counted as ${name} coming back.` }
  return { label: `It paid ${name}`, ...planned ? { note: `${planned}${off ? `, and this was ${pounds(off)} ${off < 0 ? 'less' : 'more'}` : ''}` } : {}, done: `${pounds(move.pence)} counted as paying ${name}.` }
}

/** "It paid the November bill", and how far off the bill it was. */
function billWords(document: BudgetDocument, move: NamedMove, statementKey: string, pot: string): AnswerWords {
  const bill = `the ${monthName(parseStatementKey(statementKey)!.closeDate.slice(0, 7))} bill`
  const total = statementTransactions(cardTracker(document), statementKey).filter(row => row.kind !== 'payment').reduce((sum, row) => sum + row.amountPence, 0), off = Math.abs(move.pence) - total
  return { label: `It paid ${bill}`, note: `${pounds(total)} from ${pot}${off ? `, and this was ${pounds(off)} ${off < 0 ? 'less' : 'more'}` : ''}`, done: `${pounds(move.pence)} counted as paying ${bill}.` }
}
