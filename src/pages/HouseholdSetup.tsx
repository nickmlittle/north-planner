import { useState, type Dispatch, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { householdReady } from '../domain/budgetDocument'
import { FieldError } from '../components/ui'
import { AdultsFields } from './AdultsFields'
import { useFormEdit } from '../state/sharedEditing'
import type { EditBase } from '../state/useSharedHouseholdBudget'

/**
 * Settings › Household: the name (saved on blur or Enter, with a "Saved" toast) and the adults. First-run setup
 * is `SetupWizard`.
 */
export function HouseholdFields({ document, setDocument, notify }: {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  notify: (message: string) => void
}) {
  const { household } = document
  const ready = householdReady(household)
  const [name, setName] = useState(household.name)
  // A name changed elsewhere (another device) replaces the field's text.
  const [shown, setShown] = useState(household.name)
  const edit = useFormEdit(setDocument)
  // Shared: what the budget said when typing began. A name being typed isn't replaced by theirs.
  const [base, setBase] = useState<EditBase | null>(null)
  const [kept, setKept] = useState<string>()
  if (shown !== household.name) { setShown(household.name); if (!base) setName(household.name) }
  const type = (value: string) => { if (!base) setBase(edit.capture()); setName(value); setKept(undefined) }
  const save = () => {
    const next = name.trim()
    if (!next) return
    if (next === household.name) { setBase(null); return }
    const failed = edit.apply(base ?? edit.capture(), current => ({ ...current, household: { ...current.household, name: next } }))
    setKept(failed)
    if (failed) return
    setBase(null)
    notify('Saved')
  }
  return <div className="settings-household">
    <form className="settings-household-name" onSubmit={event => { event.preventDefault(); save() }}>
      <label className="setup-field">Household name<input aria-label="Household name" value={name} onChange={event => type(event.target.value)} onBlur={save} aria-invalid={!name.trim()} placeholder="e.g. Alex + Sam" /></label>
      {kept && <FieldError alert>{kept}</FieldError>}
    </form>
    <fieldset className="settings-household-adults">
      <legend>Adults</legend>
      <AdultsFields document={document} setDocument={setDocument} attempted />
    </fieldset>
    {!ready && <FieldError alert>Enter a household name and at least one adult name.</FieldError>}
  </div>
}
