import type { Dispatch, SetStateAction } from 'react'
import { useState } from 'react'
import { X } from 'lucide-react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { contentIcon, FieldError } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { removeAdult, renameAdult } from '../domain/budgetDocument'
import { useFormEdit, useSharedEditing } from '../state/sharedEditing'
import type { EditBase } from '../state/useSharedHouseholdBudget'

/** The adult name rows, "+ Add an adult" and the removal confirmation. Used by setup and Settings › Household. */
export function AdultsFields({ document, setDocument, attempted }: {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  attempted: boolean
}) {
  const [removal, setRemoval] = useState<{ id: string; base: EditBase | null } | null>(null)
  const [kept, setKept] = useState<string>()
  const edit = useFormEdit(setDocument)
  const removing = removal?.id
  const { adults } = document.household
  const linked = useSharedEditing()?.protectedAdultIds
  const removingName = adults.find(person => person.id === removing)?.name.trim()
  return <>
    {adults.map((person, index) => <div className="household-person-row" key={person.id}>
      <label className="setup-field">Adult {index + 1} name<input aria-label={`Adult ${index + 1} name`} value={person.name} onChange={event => setDocument(current => ({ ...current, household: { ...current.household, adults: current.household.adults.map(row => row.id === person.id ? { ...row, name: event.target.value } : row) } }))} onBlur={() => { if (person.name.trim()) setDocument(current => renameAdult(current, person.id, person.name.trim())) }} aria-invalid={attempted && !person.name.trim()} /></label>
      {!linked?.includes(person.id) && <button type="button" className="button button--quiet button--icon household-person-remove" aria-label={`Remove ${person.name.trim() || `adult ${index + 1}`}`} onClick={() => { setKept(undefined); setRemoval({ id: person.id, base: edit.capture() }) }}><X {...contentIcon}/></button>}
    </div>)}
    <button type="button" className="button button--outline" onClick={() => setDocument(current => ({ ...current, household: { ...current.household, adults: [...current.household.adults, { id: crypto.randomUUID(), name: '' }] } }))}>+ Add an adult</button>
    {kept && <FieldError alert>{kept}</FieldError>}
    {removal && <ConfirmDialog title={`Remove ${removingName || 'this adult'}?`} confirmLabel="Remove adult" cancelLabel="Keep adult" onCancel={() => setRemoval(null)} onConfirm={() => { setKept(edit.apply(removal.base, current => removeAdult(current, removal.id))); setRemoval(null) }}>
      <p>Anyone who owns an account, has income or pays a fixed amount can’t be removed until that is reassigned.</p>
    </ConfirmDialog>}
  </>
}
