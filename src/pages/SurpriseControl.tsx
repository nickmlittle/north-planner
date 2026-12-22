import { useId, useRef, useState } from 'react'
import { FieldError } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { addDays, localDate, type CardTransaction } from '../domain/cardTracker'
import { isRevealed, SURPRISE_LABEL, type SurpriseMark } from '../domain/surprises'
import { longDay } from '../formatting/date'
import { useSurprises, type Surprises } from '../state/surprises'
import type { SurpriseChange } from '../state/surprisesApi'
import './SpendingPanels.css'

/** What a form that saves later is told: whether to keep it a surprise, and the day to show it, if one is chosen. */
export type SurpriseChoice = { surprise: boolean; revealOn?: string }

type Row = Pick<CardTransaction, 'kind' | 'personId'>

/** Where a purchase stands for the adult looking at it: not theirs to mark, not a surprise, a surprise still, or shown. */
// eslint-disable-next-line react-refresh/only-export-components
export function surpriseState(surprises: Surprises | null, transaction: Row & { id: string }, now = new Date()): 'none' | 'off' | 'on' | 'revealed' {
  if (!surprises?.canMark(transaction)) return 'none'
  const mark = surprises.markOf(transaction.id)
  return !mark ? 'off' : isRevealed(mark, now) ? 'revealed' : 'on'
}

/** The household's other adults, as the control names them: "Ben", "Ben and Cy". */
// eslint-disable-next-line react-refresh/only-export-components
export function othersThan(document: Pick<BudgetDocument, 'household'>, personId: string | undefined): string {
  const names = document.household.adults.filter(adult => adult.id !== personId).map(adult => adult.name)
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? ''
}

const TOO_SOON = 'Choose a day from tomorrow on.'
const NOT_SAVED = 'North couldn’t save that. Check your connection, then try again.'

/** Why a chosen day can't be used: the earliest is tomorrow. Nothing when it can, or when no day is chosen. */
// eslint-disable-next-line react-refresh/only-export-components
export const surpriseDayError = (revealOn: string | undefined, today: string) => revealOn && revealOn <= today ? TOO_SOON : ''

/** Why a form's purchase wasn't added: its surprise couldn't be kept first. */
// eslint-disable-next-line react-refresh/only-export-components
export const notAddedAsSurprise = (change: SurpriseChange) => change.kind === 'refused'
  ? 'North can’t keep this one a surprise, so it hasn’t been added.'
  : 'North couldn’t keep this a surprise, so it hasn’t been added. Check your connection, then try again.'

// The note about the app's data is given once on each device.
const NOTE_KEY = 'north.surpriseNoteSeen'
function noteSeen(): boolean {
  try { return window.localStorage.getItem(NOTE_KEY) === '1' } catch { return false }
}
function rememberNote() {
  try { window.localStorage.setItem(NOTE_KEY, '1') } catch { /* Per-device convenience only. */ }
}
/** Whether to give the note, and what to call when the control is turned on: the first time stays up while it's open. */
// eslint-disable-next-line react-refresh/only-export-components
export function useFirstNote(): [boolean, () => void] {
  const [given, setGiven] = useState(false)
  return [given, () => { if (!noteSeen()) { rememberNote(); setGiven(true) } }]
}

/**
 * Keep this a surprise, for the purchaser on their own purchase in a shared household; nothing anywhere else. With a
 * `transaction.id` and no `onChange` it acts at once. With `value` and `onChange` it only reports the choice, for a form
 * that saves later (`error` is then the form's own message). Once revealed it says so and has nothing to change.
 */
export function SurpriseControl({ document, transaction, value, onChange, error, today = localDate() }: {
  document: Pick<BudgetDocument, 'household'>
  /** The purchase or refund; in a form, what it will be. */
  transaction: Row & { id?: string }
  value?: SurpriseChoice
  onChange?: (value: SurpriseChoice) => void
  error?: string
  today?: string
}) {
  const surprises = useSurprises()
  const other = othersThan(document, transaction.personId)
  if (!surprises?.canMark(transaction) || !other) return null
  if (onChange) return <Later value={value ?? { surprise: false }} onChange={onChange} other={other} today={today} error={error}/>
  if (!transaction.id) return null
  const mark = surprises.markOf(transaction.id)
  if (mark && isRevealed(mark, new Date())) return <p className="surprise__revealed">It was a surprise until {longDay(revealedOn(mark, today))}. {other} can see it now.</p>
  return <Now key={transaction.id} surprises={surprises} id={transaction.id} mark={mark} other={other} today={today}/>
}

/** The day it was shown: when it was revealed by hand, else the day chosen for it. */
const revealedOn = (mark: SurpriseMark, today: string) => mark.revealedAt ? localDate(new Date(mark.revealedAt)) : mark.revealOn ?? (mark.revealAt ? localDate(new Date(mark.revealAt)) : today)

/** On a purchase that's already saved: each change is made at once, and the control shows what was saved. */
function Now({ surprises, id, mark, other, today }: { surprises: Surprises; id: string; mark: SurpriseMark | undefined; other: string; today: string }) {
  const [marking, setMarking] = useState(false)
  /** A day chosen and not saved yet, or one that can't be. */
  const [day, setDay] = useState<string>()
  const [problem, setProblem] = useState<{ on: 'box' | 'day'; text: string }>()
  const [note, turnedOn] = useFirstNote()
  const busy = useRef(false)
  const latestDay = useRef(0)

  const turnOn = async () => {
    if (mark || busy.current) return
    busy.current = true
    setProblem(undefined); setMarking(true)
    const change = await surprises.mark(id)
    busy.current = false
    setMarking(false)
    if (change.kind === 'done') turnedOn()
    else setProblem({ on: 'box', text: change.kind === 'refused' ? 'North can’t keep this one a surprise.' : NOT_SAVED })
  }
  const chooseDay = async (next: string) => {
    const turn = ++latestDay.current
    setDay(next)
    if (surpriseDayError(next, today)) { setProblem({ on: 'day', text: TOO_SOON }); return }
    setProblem(undefined)
    const change = await surprises.setDay(id, next || null)
    if (turn !== latestDay.current) return
    // Saved or not, the field goes back to the day the mark has.
    setDay(undefined)
    if (change.kind !== 'done') setProblem({ on: 'day', text: change.kind === 'refused' ? TOO_SOON : NOT_SAVED })
  }
  const showNow = async () => {
    if (busy.current) return
    busy.current = true
    setProblem(undefined)
    const change = await surprises.reveal(id)
    busy.current = false
    if (change.kind !== 'done') setProblem({ on: 'box', text: change.kind === 'refused' ? `North couldn’t show it to ${other}. Close this and open it again.` : NOT_SAVED })
  }
  // Once it's a surprise the box stays ticked: the way back is Show it now, which can't be undone.
  return <Fields other={other} today={today} on={!!mark || marking} locked={!!mark} more={!!mark} day={day ?? mark?.revealOn ?? ''} note={note} problem={problem}
    onToggle={checked => { if (checked) void turnOn() }} onDay={next => void chooseDay(next)} onShowNow={() => void showNow()}/>
}

/** In a form that saves later: nothing is saved here, so there's no Show it now. */
function Later({ value, onChange, other, today, error }: { value: SurpriseChoice; onChange: (value: SurpriseChoice) => void; other: string; today: string; error?: string }) {
  const [note, turnedOn] = useFirstNote()
  const tooSoon = value.surprise && surpriseDayError(value.revealOn, today)
  return <Fields other={other} today={today} on={value.surprise} more={value.surprise} day={value.revealOn ?? ''} note={note}
    problem={tooSoon ? { on: 'day', text: tooSoon } : error ? { on: 'box', text: error } : undefined}
    onToggle={checked => { if (checked) turnedOn(); onChange({ surprise: checked }) }} onDay={next => onChange({ surprise: true, ...next ? { revealOn: next } : {} })}/>
}

/** What keeping a surprise does and doesn't do, said once. */
export const SurpriseNote = ({ other }: { other: string }) => <p className="note">This stops {other} coming across it by accident. It can’t stop someone who inspects the app’s data.</p>

function Fields({ other, today, on, locked = false, more, day, note, problem, onToggle, onDay, onShowNow }: {
  other: string
  today: string
  on: boolean
  /** Ticked for good. */
  locked?: boolean
  /** The day, and Show it now where there is one. */
  more: boolean
  day: string
  note: boolean
  problem?: { on: 'box' | 'day'; text: string }
  onToggle: (checked: boolean) => void
  onDay: (day: string) => void
  onShowNow?: () => void
}) {
  const id = useId()
  const dayProblem = problem?.on === 'day' ? problem.text : ''
  return <div className="surprise">
    <label className="spending-check"><input type="checkbox" checked={on} disabled={locked} onChange={event => onToggle(event.target.checked)}/>
      <span>Keep this a surprise{!on && <span className="supporting">{other} sees “{SURPRISE_LABEL}”, the amount, the date and the pot.</span>}</span>
    </label>
    {problem?.on === 'box' && <FieldError alert>{problem.text}</FieldError>}
    {more && <div className="surprise__more">
      <div className="surprise__day">
        <label className="spending-field">Show it to {other} on<input type="date" min={addDays(today, 1)} value={day} onChange={event => onDay(event.target.value)} aria-invalid={!!dayProblem || undefined} aria-describedby={dayProblem ? `${id}-day` : undefined}/></label>
        {onShowNow && <button type="button" className="button button--quiet" onClick={onShowNow}>Show it now</button>}
      </div>
      {dayProblem && <FieldError id={`${id}-day`} alert>{dayProblem}</FieldError>}
      {note && <SurpriseNote other={other}/>}
    </div>}
  </div>
}
