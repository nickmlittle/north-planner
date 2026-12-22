import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { budgetTransfers } from '../domain/budgetTransfers'
import { commitItemBatch, itemDraft, moneyPence, newBillDraft, newItemDraft, readItemDraft, type BatchError, type BillDraft, type BudgetItemBatch, type BudgetItemDraft, type DestinationSelection } from '../domain/budgetItemDrafts'
import { editScopeOf, monthlyContributionPence, resolveBudget, updateBudgetAtMonth, validDestination, type BudgetDestination, type BudgetItem, type FundingRule } from '../domain/monthlyBudget'
import { formatEditScope, formatMonth, monthName } from '../formatting/month'
import { formatGBP } from '../formatting/money'
import { DestinationPicker } from './DestinationPicker'
import { budgetImpact } from '../domain/budgetImpact'
import { ImpactPreview } from '../components/ImpactPreview'
import { PHONE_QUERY } from '../breakpoints'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { contentIcon, FieldError, Sheet } from '../components/ui'
import { destinationLabel, shortAccountLabels } from './budgetLabels'
import { shiftMonth } from '../domain/cardTracker'
import { RemovalImpact } from './budget/RemovalImpact'
import { RecurringBillFields } from './RecurringBillFields'

type Props = {
  document: BudgetDocument
  month: string
  item?: BudgetItem
  /** Saves one item. `another` keeps the editor open for the next one. `kept`: why it wasn't saved, with the input left as it is. */
  onSave: (batch: BudgetItemBatch, options: { another: boolean }) => BatchError | { kept: string } | undefined
  onClose: () => void
  /** Edit mode: remove the item after the editor's own confirm. */
  onRemove?: () => string | undefined | void
  /** Edit mode: start a new item from the saved one (after confirming any unsaved changes are dropped). */
  onDuplicate?: () => void
  /** Add mode: prefill the new item from this one ("Netflix (copy)"), keeping its funding when the destination changes. */
  template?: BudgetItem
  /** Add mode: what was typed in the find box. */
  name?: string
}
const pounds = (pence: number) => formatGBP(pence / 100)
const fundingOptions: Array<{ value: FundingRule; label: string }> = [
  { value: 'proportional', label: 'Income ratio' }, { value: 'equal', label: 'Equal split' },
  { value: 'single', label: 'One person' }, { value: 'fixed', label: 'Fixed amounts' }, { value: 'custom', label: 'Custom split' },
]
const isFunding = (value: string | null): value is FundingRule => fundingOptions.some(option => option.value === value)

/** This device's last choices when adding, so a run of similar items needs fewer clicks. */
const LAST = { destination: 'north.lastDestination', category: 'north.lastCategory', funding: 'north.lastFunding' }
const readLast = (key: string) => { try { return window.localStorage.getItem(key) } catch { return null } }
const rememberLast = (key: string, value: string) => { try { window.localStorage.setItem(key, value) } catch { /* A convenience only. */ } }
const destinationKey = (destination: BudgetDestination) => destination.kind === 'pot' ? `pot:${destination.potId}` : `account:${destination.accountId}`
const sameDestination = (a?: BudgetDestination, b?: BudgetDestination) => !!a && !!b && destinationKey(a) === destinationKey(b)

function destinationFunding(document: BudgetDocument, selection: DestinationSelection): Pick<BudgetItemDraft, 'funding' | 'singleFunderId'> {
  const destination = selection.destination
  const potId = destination?.kind === 'pot' ? destination.potId : undefined
  const pot = selection.stagedPot?.id === potId ? selection.stagedPot : document.budget.pots.find(row => row.id === potId)
  const accountId = destination?.kind === 'account' ? destination.accountId : pot?.accountId
  const account = selection.stagedAccount?.id === accountId ? selection.stagedAccount : document.budget.accounts.find(row => row.id === accountId)
  const ownerId = account?.ownerPersonIds.length === 1 ? account.ownerPersonIds[0] : undefined
  const personalOwner = document.household.adults.find(person => person.id === ownerId)
  return personalOwner ? { funding: 'single', singleFunderId: personalOwner.id } : { funding: 'proportional', singleFunderId: document.household.adults[0]?.id ?? '' }
}

/** Up to five destinations this month's items use most, the device's last-used first. */
function frequentDestinations(document: BudgetDocument, month: string): BudgetDestination[] {
  const counts = new Map<string, { destination: BudgetDestination; count: number }>()
  for (const row of resolveBudget(document.budget, month).items) {
    const key = destinationKey(row.destination)
    counts.set(key, { destination: row.destination, count: (counts.get(key)?.count ?? 0) + 1 })
  }
  const ranked = [...counts.values()].sort((a, b) => b.count - a.count).map(row => row.destination)
  let last: BudgetDestination | undefined
  try { last = JSON.parse(readLast(LAST.destination) ?? 'null') ?? undefined } catch { last = undefined }
  const lastValid = last && validDestination(last, document.budget) ? [last] : []
  return [...lastValid, ...ranked.filter(row => !lastValid.some(first => sameDestination(first, row)))].slice(0, 5)
}

/**
 * One editor for adding and editing an item, in the order people think: name, amount and how often, where it goes
 * (the destinations used most, then Somewhere else for the full picker), then category and funding. Adding offers
 * "Add and start another", which keeps where it goes, the category and the funding. Beside the list where the page has a
 * side panel, at the right edge on a tablet, from the bottom on a phone.
 */
export function BudgetItemEditor({ document, month, item, onSave, onClose, onRemove, onDuplicate, template, name }: Props) {
  const adults = document.household.adults
  const formId = useId()
  const source = item ?? template
  // A card no longer in North counts as Another card.
  const knownCard = (draft: BudgetItemDraft): BudgetItemDraft => draft.bill.cardId && !document.card?.cards.some(card => card.id === draft.bill.cardId) ? { ...draft, bill: { ...draft.bill, cardId: '' } } : draft
  const firstDraft = () => {
    if (item) return knownCard(itemDraft(item))
    if (template) return knownCard({ ...itemDraft(template), id: crypto.randomUUID(), name: `${template.name} (copy)` })
    const funding = readLast(LAST.funding)
    return { ...newItemDraft(crypto.randomUUID(), adults[0]?.id ?? ''), ...isFunding(funding) ? { funding } : {}, ...name ? { name } : {} }
  }
  const [row, setRow] = useState<BudgetItemDraft>(firstDraft)
  const lastCategory = readLast(LAST.category)
  const [categoryId, setCategoryId] = useState(() => source?.categoryId ?? (document.budget.categories.some(category => category.id === lastCategory) ? lastCategory! : document.budget.categories[0]?.id ?? '__new__'))
  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryId, setNewCategoryId] = useState(() => crypto.randomUUID())
  const [destination, setDestination] = useState<DestinationSelection>(source ? { destination: source.destination } : {})
  const [frequent] = useState(() => frequentDestinations(document, month))
  const [otherOpen, setOtherOpen] = useState(false)
  const [pickerSession, setPickerSession] = useState(0)
  const [destinationTouched, setDestinationTouched] = useState(false)
  const [destinationBrowsing, setDestinationBrowsing] = useState(false)
  const [until, setUntil] = useState('')
  const [error, setError] = useState<BatchError>()
  const [kept, setKept] = useState<string>()
  const [initial] = useState(() => JSON.stringify({ row, categoryId, destination }))
  const formRef = useRef<HTMLFormElement>(null)
  const fundingOverridden = useRef(!!template)
  const dirty = destinationTouched || !!newCategoryName || !!until || initial !== JSON.stringify({ row, categoryId, destination })
  const [discarding, setDiscarding] = useState<false | 'close' | 'duplicate'>(false)
  const [removing, setRemoving] = useState(false)
  const close = () => { if (dirty) setDiscarding('close'); else onClose() }
  const duplicate = () => { if (dirty) setDiscarding('duplicate'); else onDuplicate?.() }
  const pendingFocus = useRef<string | null>(null)

  // Phones: the sheet fills the visual viewport, so the footer stays above the keyboard.
  useEffect(() => {
    const viewport = window.visualViewport
    const sheet = formRef.current?.closest<HTMLElement>('.sheet')
    if (!viewport || !sheet) return
    const resize = () => {
      if (!window.matchMedia?.(PHONE_QUERY).matches) { sheet.style.removeProperty('height'); return }
      sheet.style.height = `${viewport.height}px`
    }
    resize()
    viewport.addEventListener('resize', resize)
    return () => viewport.removeEventListener('resize', resize)
  }, [])

  useLayoutEffect(() => {
    if (!pendingFocus.current) return
    formRef.current?.querySelector<HTMLElement>(`[data-error-key="${pendingFocus.current}"]`)?.focus()
    pendingFocus.current = null
  })

  const update = (patch: Partial<BudgetItemDraft>) => {
    if ('funding' in patch || 'singleFunderId' in patch || 'contributions' in patch || 'customShares' in patch) fundingOverridden.current = true
    setRow(current => ({ ...current, ...patch, touched: true }))
    setError(undefined)
  }
  const changeDestination = (value: DestinationSelection) => {
    setDestination(value)
    setDestinationTouched(true)
    setError(undefined)
    if (!item && value.destination && !fundingOverridden.current) setRow(current => ({ ...current, ...destinationFunding(document, value) }))
  }
  const chooseChip = (value: BudgetDestination) => { setOtherOpen(false); changeDestination({ destination: value }) }
  const openOther = () => { setOtherOpen(true); setPickerSession(session => session + 1); pendingFocus.current = 'destination-picker' }

  const batchFor = (draft: BudgetItemDraft): BudgetItemBatch => ({
    rows: [draft], categoryId: categoryId === '__new__' ? '' : categoryId,
    ...(categoryId === '__new__' ? { newCategory: { id: newCategoryId, name: newCategoryName } } : {}),
    destination, ...(item ? { editingId: item.id } : {}), ...(until ? { until } : {}),
  })
  const save = (another: boolean) => {
    if (draftImpact && 'error' in draftImpact) return
    const result = otherOpen && destinationBrowsing ? { field: 'destination' as const, message: 'Finish choosing a destination, or keep the current one.' } : onSave(batchFor({ ...row, touched: true }), { another: another && !item })
    setKept(result && 'kept' in result ? result.kept : undefined)
    if (result && 'kept' in result) return
    const failure: BatchError | undefined = result
    setError(failure)
    if (failure) { formRef.current?.querySelector<HTMLElement>(`[data-error-key="${failure.rowId ? `${failure.rowId}:` : ''}${failure.field}"]`)?.focus(); return }
    if (item) return
    if (destination.destination) rememberLast(LAST.destination, JSON.stringify(destination.destination))
    if (categoryId !== '__new__') rememberLast(LAST.category, categoryId)
    rememberLast(LAST.funding, row.funding)
    if (!another) return
    // Start the next one: keep where it goes, the category and the funding; clear the name and amount.
    const next = { ...row, id: crypto.randomUUID(), name: '', amount: '', bill: newBillDraft(), touched: false }
    if (categoryId === '__new__') { setCategoryId(newCategoryId); setNewCategoryName(''); setNewCategoryId(crypto.randomUUID()) }
    setDestination(current => ({ destination: current.destination }))
    setOtherOpen(false)
    setUntil('')
    setRow(next)
    pendingFocus.current = `${next.id}:name`
  }
  const onSubmit = (event: FormEvent) => { event.preventDefault(); save(false) }
  const previewBudget = {
    ...document.budget,
    accounts: destination.stagedAccount ? [...document.budget.accounts, destination.stagedAccount] : document.budget.accounts,
    pots: destination.stagedPot ? [...document.budget.pots, destination.stagedPot] : document.budget.pots,
  }
  const accountLabels = shortAccountLabels(previewBudget.accounts, adults)
  const chipLabel = (value: BudgetDestination) => {
    const pot = value.kind === 'pot' ? previewBudget.pots.find(row => row.id === value.potId) : undefined
    const accountId = value.kind === 'account' ? value.accountId : pot?.accountId
    return destinationLabel(accountLabels.get(accountId ?? '') ?? 'Account', pot?.name)
  }
  const chips = destination.destination && !frequent.some(row => sameDestination(row, destination.destination)) ? [...frequent, destination.destination] : frequent
  const fieldError = (field: string) => error?.rowId === row.id && error.field === field
  const errorText = (field: string) => fieldError(field) ? <FieldError id={`${row.id}-${field}-error`} alert>{error!.message}</FieldError> : null
  const describedBy = (field: string) => fieldError(field) ? `${row.id}-${field}-error` : undefined
  // A recurring bill moves no money, so the previews read the item without it: an unfinished date doesn't hide them.
  const moneyRow = { ...row, bill: { ...row.bill, on: false } }
  const read = readItemDraft({ ...moneyRow, name: row.name || 'Preview' }, categoryId, destination.destination ?? { kind: 'account', accountId: 'preview' }, adults.map(person => person.id))
  const preview = 'item' in read ? budgetTransfers(previewBudget, adults.map(person => person.id), month, [read.item]) : undefined
  const entered = row.touched || !!row.name.trim() || !!row.amount.trim()
  const financialChange = !item ? entered : moneyPence(row.amount) !== item.entryAmountPence || row.frequency !== item.frequency || row.funding !== item.funding || row.singleFunderId !== (item.singleFunderId ?? '') || JSON.stringify(row.contributions) !== JSON.stringify(itemDraft(item).contributions) || JSON.stringify(row.customShares) !== JSON.stringify(itemDraft(item).customShares) || !sameDestination(destination.destination, item.destination)
  const draftResult = financialChange ? commitItemBatch(document, month, batchFor({ ...moneyRow, touched: true })) : undefined
  const draftImpact = draftResult && 'document' in draftResult ? budgetImpact(document, draftResult.document, month, draftResult.items.map(saved => saved.id)) : undefined
  const monthly = monthlyContributionPence(moneyPence(row.amount) ?? 0, row.frequency)
  const fixedTotal = adults.reduce((sum, person) => sum + (moneyPence(row.contributions[person.id] ?? '') ?? 0), 0)
  const noAccounts = !document.budget.accounts.length
  const destinationName = (() => {
    const value = destination.destination
    if (!value) return undefined
    if (value.kind === 'pot') return previewBudget.pots.find(pot => pot.id === value.potId)?.name
    return accountLabels.get(value.accountId)
  })()
  const updateBill = (patch: Partial<BillDraft>) => update({ bill: { ...row.bill, ...patch } })

  // "From February 2027" when the edit runs on, the range when it stops, and a plain word when this month itself keeps its balance.
  // The whole draft counts here, not only its money. An unfinished bill is read as the saved one.
  const scope = (() => {
    const whole = item && !until ? [row, { ...row, bill: itemDraft(item).bill }].map(draft => commitItemBatch(document, month, batchFor({ ...draft, touched: true }))).find(result => 'document' in result) : undefined
    return whole && 'document' in whole ? editScopeOf(document.budget, whole.document.budget, month) : { fromMonth: month, throughMonth: null }
  })()
  const unchanged = !draftImpact || ('impact' in draftImpact && draftImpact.impact.beforeBalancePence === draftImpact.impact.afterBalancePence)
  const scopeText = until ? `Changes apply: ${formatEditScope({ fromMonth: month, throughMonth: until })}. Then back as before.`
    : scope.throughMonth ? `Changes apply: ${formatEditScope(scope)}.`
    : `From ${formatMonth(month)}${unchanged ? ` · no change to ${monthName(month)}` : ''}`

  const blocked = !!draftImpact && 'error' in draftImpact
  const footer = <>
    {kept && <FieldError alert>{kept}</FieldError>}
    <ImpactPreview compact scopeText={scopeText} result={draftImpact} document={draftResult && 'document' in draftResult ? draftResult.document : document} onRetry={() => setRow(current => ({ ...current }))}/>
    {!item && <button type="button" className="button button--quiet" disabled={!entered || blocked} onClick={() => save(true)}>Add and start another</button>}
    <button type="button" className="button button--quiet" onClick={close}>Cancel</button>
    <button type="submit" form={formId} className="button button--primary" disabled={(!item && !entered) || blocked}>{item ? 'Save item' : 'Add item'}</button>
  </>
  return <>
    <Sheet title={item ? 'Edit item' : 'Add item'} description={formatMonth(month)} placement="panel" onClose={close} dismissOnScrim className="north-foundation plan-sheet item-editor-sheet" footer={footer} returnFocusTo={() => globalThis.document.querySelector<HTMLElement>('.budget-v3-table-wrap')}>
      <form ref={formRef} id={formId} className="item-editor spending-form" aria-label={item ? 'Edit item' : 'Add item'} noValidate onSubmit={onSubmit}>
        <div className="spending-field-wrap"><label className="spending-field">Name<input data-autofocus data-error-key={`${row.id}:name`} value={row.name} aria-invalid={fieldError('name')} aria-describedby={describedBy('name')} onChange={event => update({ name: event.target.value })}/></label>{errorText('name')}</div>
        <div className="spending-field-wrap">
          <div className="form-pair">
            <label className="spending-field">Amount<span className="budget-money-field"><input inputMode="decimal" data-error-key={`${row.id}:amount`} value={row.amount} aria-invalid={fieldError('amount')} aria-describedby={describedBy('amount')} onChange={event => update({ amount: event.target.value })}/></span></label>
            <label className="spending-field">Every<select data-error-key={`${row.id}:frequency`} value={row.frequency} onChange={event => update({ frequency: event.target.value as BudgetItemDraft['frequency'] })}><option value="monthly">Month</option><option value="annually">Year</option></select></label>
          </div>
          {row.frequency === 'annually' && <p className="note">{moneyPence(row.amount) !== undefined ? `${pounds(monthly)} a month` : 'Enter the yearly amount'}</p>}
          {errorText('amount')}{errorText('frequency')}
        </div>

        <fieldset className="form-part item-editor-goes" data-error-key="destination" tabIndex={-1}>
          <legend>Goes to</legend>
          {error?.field === 'destination' && <FieldError alert>{error.message}</FieldError>}
          <div className="form-choices">
            {chips.map(value => { const selected = sameDestination(value, destination.destination); return <button key={destinationKey(value)} type="button" className="pot-option" aria-pressed={selected} onClick={() => chooseChip(value)}><span>{chipLabel(value)}</span><Check className="pot-option__tick" {...contentIcon}/></button> })}
          </div>
          <button type="button" className="button button--quiet form-start" aria-expanded={otherOpen} onClick={() => otherOpen ? setOtherOpen(false) : openOther()}>{noAccounts ? 'Add an account' : 'Somewhere else'}<ChevronDown className="chevron" {...contentIcon}/></button>
          {otherOpen && <div data-error-key="destination-picker" tabIndex={-1}><DestinationPicker key={pickerSession} budget={document.budget} adults={adults} value={destination} startBrowsing onChange={value => { changeDestination(value); setOtherOpen(false) }} onKeep={() => setOtherOpen(false)} onDraftChange={() => setDestinationTouched(true)} onBrowsingChange={setDestinationBrowsing}/></div>}
        </fieldset>

        <div className="form-pair form-pair--words">
          <div className="spending-field-wrap">
            <label className="spending-field">Category<select data-error-key="category" value={categoryId} aria-invalid={error?.field === 'category'} aria-describedby={error?.field === 'category' ? `${formId}-category-error` : undefined} onChange={event => { setCategoryId(event.target.value); setError(undefined) }}><option value="">Choose a category</option>{document.budget.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}<option value="__new__">Create a category…</option></select></label>
            {categoryId === '__new__' && <label className="spending-field">New category<input value={newCategoryName} onChange={event => { setNewCategoryName(event.target.value); setError(undefined) }}/></label>}
            {error?.field === 'category' && <FieldError id={`${formId}-category-error`} alert>{error.message}</FieldError>}
          </div>
          <div className="spending-field-wrap">
            <label className="spending-field">Funding<select data-error-key={`${row.id}:funding`} value={row.funding} onChange={event => update({ funding: event.target.value as FundingRule })}>{fundingOptions.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
            {errorText('funding')}
          </div>
        </div>
        {row.funding === 'single' && <div className="spending-field-wrap"><label className="spending-field">Person<select data-error-key={`${row.id}:singleFunderId`} value={row.singleFunderId} aria-invalid={fieldError('singleFunderId')} aria-describedby={describedBy('singleFunderId')} onChange={event => update({ singleFunderId: event.target.value })}><option value="">Choose a person</option>{adults.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>{errorText('singleFunderId')}</div>}
        {row.funding === 'fixed' && <SplitFields title="Fixed amounts" what="fixed amount" field="contributions" adults={adults} row={row} errorId={describedBy('contributions')} error={errorText('contributions')} onChange={contributions => update({ contributions })}><p className="supporting">{fixedTotal > monthly ? `${pounds(fixedTotal - monthly)} over` : `${pounds(monthly - fixedTotal)} unassigned`}</p></SplitFields>}
        {row.funding === 'custom' && <SplitFields title="Relative weights" what="relative weight" field="customShares" adults={adults} row={row} errorId={describedBy('customShares')} error={errorText('customShares')} onChange={customShares => update({ customShares })}/>}
        <p className="note item-editor-split">{preview?.unresolvedItemIds.length ? 'Add employment income to work out funding.' : adults.map((person, index) => <span key={person.id}>{index > 0 && ' · '}{person.name} <span>{preview ? pounds(preview.people.find(entry => entry.personId === person.id)?.plannedPence ?? 0) : '—'}</span></span>)}</p>
        <div className="spending-field-wrap">
          <label className="spending-field">Until<select data-error-key="until" value={until} aria-invalid={error?.field === 'until'} onChange={event => { setUntil(event.target.value); setError(undefined) }}><option value="">No end</option>{Array.from({ length: 24 }, (_, index) => shiftMonth(month, index)).map(value => <option key={value} value={value}>{formatMonth(value)}</option>)}</select></label>
          {error?.field === 'until' && <FieldError alert>{error.message}</FieldError>}
        </div>
        <RecurringBillFields document={document} rowId={row.id} bill={row.bill} frequency={row.frequency} entryAmountPence={moneyPence(row.amount)} destination={destination.destination} destinationName={destinationName} error={error} onChange={updateBill}/>
        {item && (onDuplicate || onRemove) && <div className="form-divided form-actions">
          {onDuplicate && <button type="button" className="button button--quiet" onClick={duplicate}>Duplicate</button>}
          {onRemove && <button type="button" className="button button--quiet" onClick={() => setRemoving(true)}>Remove item</button>}
        </div>}
      </form>
    </Sheet>
    {discarding && <ConfirmDialog title={item ? 'Discard changes to this item?' : 'Discard this item?'} confirmLabel="Discard" cancelLabel="Keep editing" onCancel={() => setDiscarding(false)} onConfirm={() => { const next = discarding; setDiscarding(false); if (next === 'duplicate') onDuplicate?.(); else onClose() }}><p>{discarding === 'duplicate' ? 'Your changes haven’t been saved. The copy starts from the saved item.' : 'Your changes haven’t been saved.'}</p></ConfirmDialog>}
    {removing && item && onRemove && <RemoveConfirm document={document} month={month} item={item} onCancel={() => setRemoving(false)} onConfirm={() => { const failed = onRemove(); if (failed) { setRemoving(false); setKept(failed) } }}/>}
  </>
}

/** One field per person: what each pays, or each one's weight. */
function SplitFields({ title, what, field, adults, row, errorId, error, onChange, children }: { title: string; what: string; field: 'contributions' | 'customShares'; adults: ReadonlyArray<{ id: string; name: string }>; row: BudgetItemDraft; errorId: string | undefined; error: ReactNode; onChange: (value: Record<string, string>) => void; children?: ReactNode }) {
  return <fieldset className="form-part"><legend>{title}</legend>
    <div className="form-pair">{adults.map(person => <label key={person.id} className="spending-field">{person.name}<input inputMode="decimal" aria-label={`${person.name} ${what}`} data-error-key={`${row.id}:${field}`} value={row[field][person.id] ?? ''} aria-invalid={!!error} aria-describedby={errorId} onChange={event => onChange({ ...row[field], [person.id]: event.target.value })}/></label>)}</div>
    {children}
    {error}
  </fieldset>
}

function RemoveConfirm({ document, month, item, onCancel, onConfirm }: { document: BudgetDocument; month: string; item: BudgetItem; onCancel: () => void; onConfirm: () => void }) {
  const next = { ...document, budget: updateBudgetAtMonth(document.budget, month, items => items.filter(row => row.id !== item.id)) }
  return <ConfirmDialog title={`Remove ${item.name}?`} confirmLabel="Remove item" onCancel={onCancel} onConfirm={onConfirm} returnFocusTo={() => globalThis.document.querySelector<HTMLElement>('.budget-v3-table-wrap')}>
    <RemovalImpact document={document} next={next} month={month} item={item}/>
  </ConfirmDialog>
}
