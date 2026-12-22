import { useState } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { destinationKey } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { usualCover } from '../domain/usualCover'
import { usualCoverOptions } from './cardLabels'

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
