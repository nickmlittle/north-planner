import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Sheet } from '../components/ui'
import { answerKey, answerMove, restoreAnswer, type MoveAnswer } from '../domain/bankMoveAnswers'
import type { NamedMove } from '../domain/bankMoveNames'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { answerChoices } from '../domain/moveQuestions'
import { answerWords, moveWords } from '../domain/moveWords'
import { noting, undoing, type Press } from '../domain/undo'
import { longDay } from '../formatting/date'
import { useBank } from '../state/bank'
import { useViewerPerson } from '../state/transferPerson'
import { useSettled } from './onePress'
import { pounds } from './spendingFormat'
import './AnswerQuestion.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  move: NamedMove
  today: string
  onClose: () => void
  /** What the answer did, and how to undo it. */
  onAnswered: (text: string, undo: (current: BudgetDocument) => BudgetDocument) => void
  returnFocusTo?: () => HTMLElement | null | undefined
}

/**
 * "What was it?": one move the bank shows and North can't name, with what it could have been, the likeliest first. Another
 * pot is one answer, then the pots that fit. The answer says what the money was, and no pot's balance changes.
 */
export function MoveQuestion({ document, setDocument, move, today, onClose, onAnswered, returnFocusTo }: Props) {
  const data = useBank()?.data, viewer = useViewerPerson(document.household.adults.map(adult => adult.id))
  const [picking, setPicking] = useState(false)
  const choices = data ? answerChoices(move, document, data, today) : [], out = move.pence < 0
  // The bank's next reading can change the answers just as one is pressed.
  const settled = useSettled(JSON.stringify([picking, choices])), answersRef = useRef<HTMLDivElement>(null), questionId = useId()
  // Going on to the pots, or back, takes the pressed button with it.
  const opened = useRef(false)
  useEffect(() => { if (opened.current) answersRef.current?.focus(); opened.current = true }, [picking])
  if (!data) return null
  const pots = choices.flatMap(choice => choice.kind === 'pots' ? choice.pots : [])
  const { what, where, date } = moveWords(document, move, viewer)
  const words = (answer: MoveAnswer) => answerWords(document, move, answer, viewer)
  const give = (answer: MoveAnswer) => {
    if (!settled()) return
    const press: Press = {}, key = answerKey(move), { done } = words(answer), saved = (current: BudgetDocument) => current.bankMoveAnswers?.[key]
    setDocument(noting(press, current => answerMove(current, move, answer)))
    onAnswered(done, undoing(press, saved, (current, before) => restoreAnswer(current, move, saved(before))))
  }
  const turn = (to: boolean) => { if (settled()) setPicking(to) }
  const answer = (value: MoveAnswer, primary: boolean, note = words(value).note) => <button key={JSON.stringify(value)} type="button" className={`button button--${primary ? 'primary' : 'outline'}`} onClick={() => give(value)}>
    <span>{words(value).label}</span>{note && <>{' '}<small>{note}</small></>}
  </button>

  const question = `Which pot did it ${out ? 'go to' : 'come from'}?`
  return <Sheet title="What was it?" size="sm" className="north-foundation move-question" onClose={onClose} returnFocusTo={returnFocusTo}>
    <p id={questionId}>{what} {where} on {date}.{picking && ` ${question}`}</p>
    <div ref={answersRef} tabIndex={-1} className="answer-buttons" role="group" aria-label={picking ? question : 'Your answer'} aria-describedby={questionId}>
      {picking ? <>
        {pots.map(pot => answer({ kind: 'between-pots', otherPotId: pot.potId }, false, `${pounds(Math.abs(pot.pence))} ${pot.pence > 0 ? 'went in' : 'came out'} on ${longDay(localDate(new Date(pot.at)))}`))}
        <button type="button" className="button button--quiet" onClick={() => turn(false)}>Back</button>
      </> : choices.map((choice, index) => choice.kind === 'answer' ? answer(choice.answer, index === 0 && choice.answer.kind === 'planned')
        : <button key="pots" type="button" className="button button--outline" onClick={() => turn(true)}><span>It {out ? 'went to' : 'came from'} another pot</span>{' '}<small>Pick the pot</small></button>)}
    </div>
    {!picking && <button type="button" className="button button--quiet form-start" onClick={onClose}>Skip for now</button>}
  </Sheet>
}
