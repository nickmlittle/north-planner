import { useId, useState } from 'react'
import { Check } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { destinationKey, sameDestination } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { holdsEnough, usualFirst, type TopUpSource } from '../domain/topUp'
import { usualCover } from '../domain/usualCover'
import { usualCoverOptions } from './cardLabels'
import { useSettled } from './onePress'
import { SourceOption } from './SourceOption'
import { pounds, shortPounds } from './spendingFormat'

/**
 * Finding money for a short pot that has a usual cover: that source first and already chosen, so covering is one tap once
 * the money has been moved at the bank. Another can be chosen for this time only. Its page keeps the amount, the choice
 * and whether it was copied, so they're still there after changing the usual cover.
 */
export function UsualCoverFind({ document, potId, potName, sources, cover, pence, chosen = destinationKey(cover), onChoose, copied, onCopy, onMoved, onChangeCover, onCancel }: {
  document: BudgetDocument
  potId: string
  potName: string
  sources: readonly TopUpSource[]
  cover: BudgetDestination
  /** The whole amount, which is what's copied and what's recorded. */
  pence: number
  /** The source picked, by its key: the usual cover until another is. */
  chosen?: string
  onChoose: (key: string) => void
  /** What came of copying this amount: "Copied", "Couldn’t copy" or nothing yet. */
  copied: string
  onCopy: () => void
  onMoved: (source: BudgetDestination, pence: number) => void
  onChangeCover: () => void
  onCancel: () => void
}) {
  const id = useId()
  const selected = sources.find(row => destinationKey(row.source) === chosen)
  // A double tap on what opened this, or a press as the amount or the cover changes under it, was meant for what was there before.
  const settled = useSettled(`${pence}:${destinationKey(cover)}`, true)
  return <div className="usual-cover">
    <p className="supporting">Move it in your banking app, then record it here.</p>
    <span className="step__actions">
      <button type="button" className="button button--quiet" onClick={onCopy}>Copy {shortPounds(pence)}</button>
      <span className="step__copy-state" role="status">{copied && <>{copied === 'Copied' && <Check {...contentIcon}/>}{copied}</>}</span>
    </span>
    <fieldset className="form-part">
      <legend className="visually-hidden">Take it from</legend>
      <div className="top-up__sources">
        {usualFirst(sources, cover).map(row => <SourceOption key={destinationKey(row.source)} document={document} target={{ kind: 'pot', potId }} row={row} takePence={pence} name={`${id}-source`}
          checked={row === selected} tag={sameDestination(row.source, cover) ? `Usual cover for ${potName}` : undefined} onChoose={() => onChoose(destinationKey(row.source))}/>)}
      </div>
    </fieldset>
    <p className="supporting usual-cover__note" aria-live="polite">{selected?.northHasPence !== undefined && !holdsEnough(selected, pence) && `North has only ${pounds(selected.northHasPence)} there.`}</p>
    <div className="usual-cover__actions">
      <button type="button" className="button button--primary" disabled={!selected} onClick={() => { if (selected && settled()) onMoved(selected.source, pence) }}>I’ve moved {shortPounds(pence)}</button>
      <button type="button" className="button button--quiet" onClick={onChangeCover}>Change the usual cover</button>
      <button type="button" className="button button--quiet" onClick={onCancel}>Cancel</button>
    </div>
  </div>
}

/** Choosing a pot's usual cover, or none. The page around it has its Save. */
export function UsualCoverForm({ id, document, potId, onSave }: { id: string; document: BudgetDocument; potId: string; onSave: (cover: BudgetDestination | undefined) => void }) {
  const [value, setValue] = useState(() => { const cover = usualCover(document, potId); return cover ? destinationKey(cover) : '' })
  // As they were when it opened, like the budget it saves from: a pot deleted since is still what was chosen.
  const [groups] = useState(() => usualCoverOptions(document, potId))
  return <form id={id} noValidate onSubmit={event => {
    event.preventDefault()
    onSave(groups.flatMap(group => group.options).find(option => option.value === value)?.destination)
  }}>
    <label className="spending-field">Take it from<select value={value} onChange={event => setValue(event.target.value)}>
      {groups.map(group => <optgroup key={group.key} label={group.label}>{group.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>)}
      <option value="">No usual cover</option>
    </select></label>
  </form>
}
