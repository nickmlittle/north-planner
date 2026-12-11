import { useState, type Dispatch, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { amexPotIds, markWaiting, sortable, sortTransaction, suggestions } from '../domain/cardSorting'
import { sameDestination, type CardTransaction } from '../domain/cardTracker'
import { someGoingBackLines } from '../domain/expectingBack'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { accountOwnerKey, budgetCollator, shortAccountLabels } from './budgetLabels'
import { dayDate, destinationNamer } from './cardLabels'
import { signedPounds } from './spendingFormat'
import './AnswerSheet.css'

type Labelled = Pick<BudgetDocument, 'budget' | 'household' | 'card'>
type AnswerChoice = { label: string; destination: BudgetDestination }

/** One owner's pots (A–Z) for each of their accounts, then the account itself ("One-offs"), never the Amex pot. */
function ownerDestinations(document: Labelled, ownerKey: string): { pots: BudgetDestination[]; accounts: BudgetDestination[] } {
  const amex = amexPotIds(document)
  const accounts = document.budget.accounts.filter(account => accountOwnerKey(account) === ownerKey)
  const pots = accounts.flatMap(account => document.budget.pots.filter(pot => pot.accountId === account.id).sort((a, b) => budgetCollator.compare(a.name, b.name)))
    .map(pot => ({ kind: 'pot' as const, potId: pot.id })).filter(destination => sortable(destination, amex))
  return { pots, accounts: accounts.map(account => ({ kind: 'account' as const, accountId: account.id })) }
}

const potName = (document: Labelled, destination: BudgetDestination) =>
  destination.kind === 'pot' ? document.budget.pots.find(pot => pot.id === destination.potId)?.name ?? 'pot' : 'One-offs'

/**
 * Mine: your own pot. The suggestion when it's one of yours, else your first pot (Spending), else your account's
 * One-offs.
 */
function mineChoice(document: Labelled, transaction: CardTransaction, personId: string): AnswerChoice | undefined {
  const own = ownerDestinations(document, `person:${personId}`)
  const all = [...own.pots, ...own.accounts]
  const suggested = suggestions(document, transaction).map(row => row.destination).find(destination => all.some(other => sameDestination(other, destination)))
  const destination = suggested ?? all[0]
  return destination && { label: `your ${potName(document, destination)}`, destination }
}

/**
 * Not mine: a short list, not the full sort sheet. The joint pots, then each other adult's pots ("Ben’s Spending") and
 * account ("Ben’s One-offs", with the bank when they have more than one).
 */
function notMineChoices(document: Labelled, personId: string): AnswerChoice[] {
  const joint = ownerDestinations(document, 'joint').pots.map(destination => ({ label: potName(document, destination), destination }))
  const banks = shortAccountLabels(document.budget.accounts, document.household.adults)
  const others = document.household.adults.filter(adult => adult.id !== personId).flatMap(adult => {
    const theirs = ownerDestinations(document, `person:${adult.id}`)
    return [
      ...theirs.pots.map(destination => ({ label: `${adult.name}’s ${potName(document, destination)}`, destination })),
      ...theirs.accounts.map(destination => ({ label: `${adult.name}’s One-offs${theirs.accounts.length > 1 && destination.kind === 'account' ? ` · ${banks.get(destination.accountId) ?? 'account'}` : ''}`, destination })),
    ]
  })
  return [...joint, ...others]
}

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  transaction: CardTransaction
  /** Whose question it is: the cardholder answering on their device. */
  personId: string
  /** Each answer: "Sorted to Spending · Starling." The page moves on. */
  onAnswered: (text: string) => void
  onSkip: () => void
  onSplit: () => void
  now?: () => Date
}

/**
 * One question, answered in place (Your questions): the merchant, the amount, the date, "your card ··41001" and the
 * note with who asked, then **Mine** (into your own pot), **Mine · sending some back** (placed and held as expecting
 * back, no amount needed), **Not mine** (a short list, then Talk it through) and **Split it**, with Skip for now under
 * them. None of the sorter's tools (Change, Back to To sort, Always) are here.
 */
export function AnswerQuestion({ document, setDocument, transaction, personId, onAnswered, onSkip, onSplit, now = () => new Date() }: Props) {
  const [choosing, setChoosing] = useState(false)
  const name = destinationNamer(document)
  const mine = mineChoice(document, transaction, personId)
  const others = notMineChoices(document, personId)
  const note = transaction.waiting?.note
  // Who asked: the other adult, when there's one.
  const askers = document.household.adults.filter(adult => adult.id !== personId)
  const asker = askers.length === 1 ? askers[0]!.name : undefined

  const place = (destination: BudgetDestination, going = false) => {
    const at = now()
    setDocument(current => sortTransaction(current, transaction.id, going ? someGoingBackLines(transaction, destination) : [{ amountPence: transaction.amountPence, destination }], at))
    setChoosing(false)
    onAnswered(going ? `Sorted to ${name(destination)}, some going back.` : `Sorted to ${name(destination)}.`)
  }
  const talk = () => {
    const at = now()
    setDocument(current => markWaiting(current, transaction.id, { kind: 'discuss' }, note, at))
    setChoosing(false)
    onAnswered(`${transaction.description} is to talk through.`)
  }

  return <section className="answer-question" aria-label={transaction.description}>
    <div className="answer-row">
      <p className="answer-merchant">{transaction.description}</p>
      <p className="answer-amount">{signedPounds(transaction.amountPence)}</p>
      <p className="answer-meta">{dayDate(transaction.date)} · your card ··{transaction.cardSuffix}</p>
      {note && <p className="answer-note">“{note}”{asker ? ` · ${asker}` : ''}</p>}
    </div>
    {!choosing ? <div className="answer-buttons" role="group" aria-label="Your answer">
      <button type="button" className="primary-button" disabled={!mine} onClick={() => mine && place(mine.destination)}>
        <span>Mine</span>{' '}<small>Into {mine?.label ?? 'your own pot'}</small>
      </button>
      <button type="button" className="secondary-button" disabled={!mine} onClick={() => mine && place(mine.destination, true)}>
        <span>Mine · sending some back</span>{' '}<small>No amount needed</small>
      </button>
      <button type="button" className="secondary-button" onClick={() => setChoosing(true)}><span>Not mine</span>{' '}<small>Pick a pot, or talk it through</small></button>
      <button type="button" className="secondary-button" onClick={onSplit}><span>Split it</span></button>
    </div> : <div className="answer-buttons" role="group" aria-label="Whose is it?">
      {others.map(choice => <button key={choice.label} type="button" className="secondary-button" onClick={() => place(choice.destination)}>{choice.label}</button>)}
      <button type="button" className="secondary-button" onClick={talk}>Talk it through</button>
      <button type="button" className="text-button" onClick={() => setChoosing(false)}>Back</button>
    </div>}
    <p className="answer-skip"><button type="button" className="text-button" onClick={onSkip}>Skip for now</button></p>
  </section>
}
