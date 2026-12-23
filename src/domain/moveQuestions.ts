import type { AccountData } from './accountData'
import { answerKey, answerMove, type MoveAnswer } from './bankMoveAnswers'
import { answersFor, askedOf, isPotUnexplained, nameMoves, otherSides, saysEnough, unnamedMoves, type NamedMove } from './bankMoveNames'
import type { BudgetDocument } from './budgetDocument'
import { cardTracker, localDate, monthOf } from './cardTracker'
import { extraWaits } from './potChecks'
import { checkedSince, lastPayLanded } from './sectionsModel'

/**
 * The bank's moves North can't name, as questions: who is asked, what they can say, and taking back an answer North gave
 * for them. An answer says what a move was, so it never changes what a pot holds.
 */

/**
 * The moves to ask `viewer` about, oldest first. A shared device (`both`) is asked them all. One that has extra money in the
 * Amex pot waiting (`extraWaits`) is asked about straight away, so something says there's more to do.
 */
export function movesToExplain(document: BudgetDocument, data: AccountData, today: string, viewer: string): NamedMove[] {
  if (!data.moves.length) return []
  const { cards } = cardTracker(document), cardPots = new Set(cards.map(card => card.setAside?.potId)), hub = cards.find(card => card.setAside)
  const asked = unnamedMoves(document, data, today), keys = new Set(asked.map(answerKey))
  const held = hub && extraWaits(document, hub.id, today) ? nameMoves(document, data).filter(move => isPotUnexplained(move, hub.setAside!.potId) && !keys.has(answerKey(move))) : []
  return (held.length ? [...asked, ...held].sort((a, b) => a.at.localeCompare(b.at)) : asked).filter(move => !saysEnough(move, cardPots) && (viewer === 'both' || askedOf(document, move).includes(viewer)))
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
