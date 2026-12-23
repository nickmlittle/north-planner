import type { AccountData } from './accountData'
import { answerMove, type MoveAnswer } from './bankMoveAnswers'
import { answersFor, askedOf, nameMoves, otherSides, unnamedMoves, type NamedMove } from './bankMoveNames'
import type { BudgetDocument } from './budgetDocument'
import { cardTracker, localDate, monthOf } from './cardTracker'
import { checkedSince, lastPayLanded } from './sectionsModel'

/**
 * The bank's moves North can't name, as questions: who is asked, what they can say, and taking back an answer North gave
 * for them. An answer says what a move was, so it never changes what a pot holds.
 */

/** The bank's own word for these says enough, so nobody is asked about one, but for a bill that could be more than one of the plan's, or isn't what the plan has. */
const SAYS_ENOUGH: ReadonlySet<string> = new Set(['bill', 'round-up', 'salary-sorter'])

/** A bill out of the card's own pot is the card's payment, asked about when it isn't for exactly what a bill came to. */
const saysEnough = (move: NamedMove, cardPots: ReadonlySet<string | undefined>) => !move.couldBe && move.moves.some(({ label }) => SAYS_ENOUGH.has(label) && !(label === 'bill' && move.pence < 0 && cardPots.has(move.potId)))

/** The moves to ask `viewer` about, oldest first. A shared device (`both`) is asked them all. */
export function movesToExplain(document: BudgetDocument, data: AccountData, today: string, viewer: string): NamedMove[] {
  if (!data.moves.length) return []
  const cardPots = new Set(cardTracker(document).cards.map(card => card.setAside?.potId))
  return unnamedMoves(document, data, today).filter(move => !saysEnough(move, cardPots) && (viewer === 'both' || askedOf(document, move).includes(viewer)))
}

/** A pot the money could have gone to, or come from: when its own side of the move was made, and what it changed by. */
export type OtherPot = { potId: string; at: string; pence: number }
/** One thing to say of a move. Another pot is one answer, however many fit. */
export type AnswerChoice = { kind: 'answer'; answer: MoveAnswer } | { kind: 'pots'; pots: OtherPot[] }

/** What can be said of a move, the likeliest first. `document` has the bank applied. */
export function answerChoices(move: NamedMove, document: BudgetDocument, data: AccountData, today: string): AnswerChoice[] {
  const answers = answersFor(move, document, data, today), sides = otherSides(move, document, data)
  const sideOf = (potId: string) => sides.find(row => row.potId === potId)
  const pots = answers.flatMap((answer): OtherPot[] => {
    if (answer.kind !== 'between-pots') return []
    return [{ potId: answer.otherPotId, at: sideOf(answer.otherPotId)?.at ?? move.at, pence: -move.pence }]
  })
  const first = answers.findIndex(answer => answer.kind === 'between-pots')
  return answers.flatMap((answer, index): AnswerChoice[] => answer.kind !== 'between-pots' ? [{ kind: 'answer', answer }] : index === first ? [{ kind: 'pots', pots }] : [])
}

/** A pot's moves in a month that North gave the last answer to by itself. */
export const learnedMoves = (document: BudgetDocument, data: AccountData, potId: string, month: string): NamedMove[] => data.moves.length
  ? nameMoves(document, data).filter(move => move.learned && move.potId === potId && monthOf(localDate(new Date(move.at))) === month) : []

/** "It's something else", for a linked pot: what left it since payday was said to be spent outside the card, and wasn't. */
export function notSpentOutside(document: BudgetDocument, data: AccountData, potId: string, today: string): BudgetDocument {
  const payday = lastPayLanded(document, today)
  return nameMoves(document, data).filter(move => move.potId === potId && move.pence < 0 && move.answer?.kind === 'spent' && checkedSince(move.at, payday, today))
    .reduce((next, move) => answerMove(next, move, { kind: 'other' }), document)
}
