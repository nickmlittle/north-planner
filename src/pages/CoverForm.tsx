import { useEffect, useRef, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { contentIcon } from '../components/ui'
import { useAmountCopy } from '../components/ui/useStepCopy'
import type { BudgetDocument } from '../domain/budgetDocument'
import { shortDestinationNames } from '../domain/accountNames'
import { destinationKey } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { destinationSide } from '../domain/ownership'
import type { TopUpSource } from '../domain/topUp'
import { useViewerPerson } from '../state/transferPerson'
import { moneyOf, type CoverChoice } from './coverChoice'
import { useSettled } from './onePress'
import { shortPounds, signedPounds } from './spendingFormat'

/**
 * Where to take money for a short pot from: its usual cover as one line with Change, or one select with nothing chosen
 * for you. Plan's cover step and Home's Find share it. A source that holds too little goes on to the picker (`coverView`).
 */
export function CoverForm({ document, potId, sources, usually, suggested, selected, onChoose }: {
  document: BudgetDocument
  potId: string
  sources: readonly TopUpSource[]
  /** The usual cover, when it's one of the sources. */
  usually: TopUpSource | undefined
  suggested: boolean
  selected: TopUpSource | undefined
  onChoose: (choice: CoverChoice) => void
}) {
  const person = useViewerPerson(document.household.adults.map(adult => adult.id))
  const name = shortDestinationNames(document.budget, document.household.adults), own = destinationSide(document, { kind: 'pot', potId })
  const facts = (row: TopUpSource) => [row.northHasPence === undefined ? '' : `${signedPounds(row.northHasPence)} there`, moneyOf(document, row, own, person)].filter(Boolean)
  // Change takes itself away, so focus goes to the select that replaces it.
  const select = useRef<HTMLSelectElement>(null), changed = useRef(false)
  useEffect(() => { if (changed.current && !suggested) select.current?.focus(); changed.current = false }, [suggested])
  if (suggested && usually) return <div className="card guess">
    <div><p className="guess__where">From {name(usually.source)}</p><p className="supporting">{[...facts(usually), 'your usual cover'].join(' · ').replace(/^y/, 'Y')}</p></div>
    <button type="button" className="button button--quiet" onClick={() => { changed.current = true; onChoose({ choosing: true, pick: destinationKey(usually.source) }) }}>Change</button>
  </div>
  return <label className="spending-field">Take it from<select ref={select} value={selected ? destinationKey(selected.source) : ''} onChange={event => onChoose({ choosing: true, pick: event.target.value })}>
    {!selected && <option value="" disabled>Choose a pot or account</option>}
    {sources.map(row => <option key={destinationKey(row.source)} value={destinationKey(row.source)}>{[name(row.source), ...facts(row)].join(' · ')}</option>)}
  </select></label>
}

/** "I’ve moved £7.99": saves the move, once, and not on a press meant for what was there before it. */
export function MovedButton({ pence, selected, usual, onMoved }: { pence: number; selected: TopUpSource | undefined; usual?: BudgetDestination; onMoved: (source: BudgetDestination, pence: number) => void }) {
  const settled = useSettled(`${pence}:${usual ? destinationKey(usual) : ''}`, true), done = useRef(false)
  return <button type="button" className="button button--primary" disabled={!selected} onClick={() => {
    if (!selected || done.current || !settled()) return
    done.current = true
    onMoved(selected.source, pence)
  }}>I’ve moved {shortPounds(pence)}</button>
}

/** In place of `MovedButton` for money the bank shows moving: North records it from there, so there's only its amount to copy. */
export function CopyMove({ pence }: { pence: number }) {
  const { copyAmount, result } = useAmountCopy(pence)
  return <><span className="step__copy-state" role="status">{result && <>{result === 'Copied' && <Check {...contentIcon}/>}{result}</>}</span>
    <button type="button" className="button button--primary" onClick={() => void copyAmount()}>Copy {shortPounds(pence)}</button></>
}

/** Plan's cover step: its words and choice. It takes the place of the form that had focus, so it takes the focus, and again when the picker takes the select's. */
export function CoverStep({ title, picking, children }: { title: string; picking: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus({ preventScroll: true }), [picking])
  return <div ref={ref} className="cover-step" role="group" aria-label={title} tabIndex={-1}>{children}</div>
}

/** Someone else has covered it, so the step leaves as this draws. */
export function Covered({ onDone }: { onDone: () => void }) {
  const left = useRef(false)
  useEffect(() => { if (left.current) return; left.current = true; onDone() })
  return null
}
