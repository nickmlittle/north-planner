import { useId, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { FieldError, Sheet } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetCategory } from '../domain/monthlyBudget'
import { useFormEdit } from '../state/sharedEditing'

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
  return <form id={formId} className="spending-form" aria-label={category ? 'Rename category' : 'Add category'} onSubmit={save} noValidate>
    <div className="spending-field-wrap">
      <label className="spending-field">Category name<input data-autofocus value={name} onChange={event => { setName(event.target.value); setError('') }} aria-invalid={!!error || undefined} aria-describedby={error ? `${formId}-error` : undefined}/></label>
      {error && <FieldError id={`${formId}-error`} alert>{error}</FieldError>}
    </div>
    {!category && <p className="supporting">Choose it on an item and its group shows on Plan. Shared by every month.</p>}
  </form>
}

/**
 * Rename a category or add one, from a group's ⋯ on Plan. Categories group the
 * plan's items and are shared by every month.
 */
export function CategorySheet({ document, setDocument, category, notify, onClose }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; category?: BudgetCategory; notify: (message: string) => void; onClose: () => void }) {
  const formId = useId()
  const edit = useFormEdit(setDocument)
  const [base] = useState(() => edit.capture())
  const [kept, setKept] = useState<string>()
  return <Sheet title={category ? `Rename ${category.name}` : 'Add a category'} size="sm" className="north-foundation plan-sheet" onClose={onClose} footer={<>
    <button type="button" className="button button--quiet" onClick={onClose}>Cancel</button>
    <button type="submit" form={formId} className="button button--primary">{category ? 'Save category' : 'Add category'}</button>
  </>}>
    {kept && <FieldError alert>{kept}</FieldError>}
    <CategoryForm document={document} category={category} formId={formId} onSave={name => {
      const update = (current: BudgetDocument) => ({ ...current, budget: { ...current.budget, categories: category ? current.budget.categories.map(row => row.id === category.id ? { ...row, name } : row) : [...current.budget.categories, { id: crypto.randomUUID(), name }] } })
      // Renaming writes over a name; adding is safe on the budget as it is now.
      if (category) { const failed = edit.apply(base, update); setKept(failed); if (failed) return }
      else setDocument(update)
      onClose(); notify(category ? 'Category saved.' : `${name} added.`)
    }}/>
  </Sheet>
}
