import { useId, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { Sheet } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetCategory } from '../domain/monthlyBudget'
import './settings/settings.css'

/** A category's name; names are unique, ignoring case. */
function CategoryForm({ document, category, formId, onSave }: { document: BudgetDocument; category?: BudgetCategory; formId: string; onSave: (name: string) => void }) {
  const [name, setName] = useState(category?.name ?? '')
  const [error, setError] = useState('')
  const save = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) { setError('Enter a name.'); return }
    if (document.budget.categories.some(row => row.id !== category?.id && row.name.trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase())) { setError('A category with this name already exists.'); return }
    onSave(trimmed)
  }
  return <form id={formId} className="settings-form" aria-label={category ? 'Rename category' : 'Add category'} onSubmit={save} noValidate>
    <label>Category name<input data-autofocus value={name} onChange={event => { setName(event.target.value); setError('') }} aria-invalid={!!error || undefined}/></label>
    {!category && <p className="settings-form-note">Choose it on an item and its group shows on Plan. Shared by every month.</p>}
    {error && <p className="input-error" role="alert">{error}</p>}
  </form>
}

/**
 * Rename a category or add one, from a group's ⋯ on Plan (C3, moved from Settings › Categories). Categories group the
 * plan's items and are shared by every month.
 */
export function CategorySheet({ document, setDocument, category, notify, onClose }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; category?: BudgetCategory; notify: (message: string) => void; onClose: () => void }) {
  const formId = useId()
  return <Sheet title={category ? `Rename ${category.name}` : 'Add a category'} size="sm" onClose={onClose} footer={<>
    <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
    <button type="submit" form={formId} className="primary-button">{category ? 'Save category' : 'Add category'}</button>
  </>}>
    <CategoryForm document={document} category={category} formId={formId} onSave={name => {
      setDocument(current => ({ ...current, budget: { ...current.budget, categories: category ? current.budget.categories.map(row => row.id === category.id ? { ...row, name } : row) : [...current.budget.categories, { id: crypto.randomUUID(), name }] } }))
      onClose(); notify(category ? 'Category saved.' : `${name} added.`)
    }}/>
  </Sheet>
}
