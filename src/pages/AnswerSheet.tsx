import { useState, type Dispatch, type SetStateAction } from 'react'
import { ModalDialog } from '../components/ModalDialog'
import type { BudgetDocument } from '../domain/budgetDocument'
import { markWaiting, sortTransaction, suggestions } from '../domain/cardSorting'
import { cardTracker, destinationKey, parseDestinationValue, type CardTransaction } from '../domain/cardTracker'
import { someGoingBackLines } from '../domain/expectingBack'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { dayDate, destinationGroups, destinationNamer } from './cardLabels'
import { signedPounds } from './spendingFormat'
import './AnswerSheet.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  transaction: CardTransaction
  position: number
  count: number
  /** Each answer: "Sorted to Groceries · Monzo Joint." The go-through moves on. */
  onAnswered: (text: string) => void
  onSkip: () => void
  onSplit: () => void
  onClose: () => void
  returnFocusTo?: () => HTMLElement | null
  now?: () => Date
}

/**
 * Your Amex questions (sections §1.3): the cardholder's own go-through, on their device. Each row is the merchant, the
 * date, "your card ··41001", the amount and the note, answered with buttons: **Mine** (the suggested pot), **Mine · some
 * is going back** (placed and held as expecting back, no amount needed: the Amex pot floats it, and linking the refund
 * shows the net), **Not mine** (choose the pot, or talk it through) and **Split it**. None of the sorter's tools
 * (Change, Back to To sort, Always) are here.
 */
export function AnswerSheet({ document, setDocument, transaction, position, count, onAnswered, onSkip, onSplit, onClose, returnFocusTo, now = () => new Date() }: Props) {
  const [choosing, setChoosing] = useState<string | null>(null)
  const [picked, setPicked] = useState('')
  const card = cardTracker(document).cards.find(row => row.id === transaction.cardId)
  const name = destinationNamer(document)
  const amexPot = card?.setAside?.potId
  const notAmexPot = (destination: BudgetDestination) => !(destination.kind === 'pot' && destination.potId === amexPot)
  const suggested = suggestions(document, transaction).map(row => row.destination).find(notAmexPot)
  const groups = destinationGroups(document).map(group => ({ ...group, options: group.options.filter(option => notAmexPot(option.destination)) })).filter(group => group.options.length)
  const note = transaction.waiting?.note
  const isOpen = choosing === transaction.id

  const place = (destination: BudgetDestination, going = false) => {
    const at = now()
    setDocument(current => sortTransaction(current, transaction.id, going ? someGoingBackLines(transaction, destination) : [{ amountPence: transaction.amountPence, destination }], at))
    setPicked('')
    setChoosing(null)
    onAnswered(going ? `Sorted to ${name(destination)}, some going back.` : `Sorted to ${name(destination)}.`)
  }
  const talk = () => {
    const at = now()
    setDocument(current => markWaiting(current, transaction.id, { kind: 'discuss' }, note, at))
    setChoosing(null)
    onAnswered(`${transaction.description} is to talk through.`)
  }
  const chosen = picked ? parseDestinationValue(picked) : null

  return <ModalDialog title={`Your ${card?.name ?? 'card'} questions · ${position} of ${count}`} onClose={onClose} returnFocusTo={returnFocusTo} className="answer-sheet">
    <div className="answer-row">
      <p className="answer-merchant">{transaction.description}</p>
      <p className="answer-amount">{signedPounds(transaction.amountPence)}</p>
      <p className="answer-meta">{dayDate(transaction.date)} · your card ··{transaction.cardSuffix}</p>
      {note && <p className="answer-note">“{note}”</p>}
    </div>
    {!isOpen ? <div className="answer-buttons" role="group" aria-label="Your answer">
      <button type="button" className="primary-button" disabled={!suggested} onClick={() => suggested && place(suggested)} data-autofocus>
        <span>Mine</span>{suggested && <>{' '}<small>Into {name(suggested)}</small></>}
      </button>
      <button type="button" className="secondary-button" disabled={!suggested} onClick={() => suggested && place(suggested, true)}>
        <span>Mine · some is going back</span>{' '}<small>No amount needed</small>
      </button>
      <button type="button" className="secondary-button" onClick={() => setChoosing(transaction.id)}><span>{suggested ? 'Not mine' : 'Choose the pot'}</span></button>
      <button type="button" className="secondary-button" onClick={onSplit}><span>Split it</span></button>
    </div> : <div className="answer-choose">
      <label className="spending-field">Which pot is it?
        <select value={picked} onChange={event => setPicked(event.target.value)} data-autofocus>
          <option value="">Choose a pot or account</option>
          {groups.map(group => <optgroup key={group.key} label={group.label}>{group.options.map(option => <option key={option.value} value={destinationKey(option.destination)}>{option.label}</option>)}</optgroup>)}
        </select>
      </label>
      <div className="answer-choose-actions">
        <button type="button" className="primary-button" disabled={!chosen} onClick={() => chosen && place(chosen)}>{chosen ? `Place in ${name(chosen)}` : 'Place'}</button>
        <button type="button" className="secondary-button" onClick={talk}>Talk it through</button>
        <button type="button" className="text-button" onClick={() => setChoosing(null)}>Back</button>
      </div>
    </div>}
    <p className="answer-skip"><button type="button" className="text-button" onClick={onSkip}>Skip for now</button></p>
  </ModalDialog>
}
