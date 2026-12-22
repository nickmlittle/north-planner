import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { budgetTransfers } from '../domain/budgetTransfers'
import { commitItemBatch, itemDraft, moneyPence, newItemDraft, readItemDraft, type BatchError, type BillDraft, type BudgetItemBatch, type BudgetItemDraft, type DestinationSelection } from '../domain/budgetItemDrafts'
import { shiftItemMonth } from '../domain/budgetItem'
import { potSettings } from '../domain/cardSpending'
import { detailsAt } from '../domain/datedItems'
import { laterPrices } from '../domain/itemPrices'
import { lastDayOf } from '../domain/cardTracker'
import { dayBeforePayment, firstRise } from '../domain/priceReminders'
import { dayDate } from '../formatting/date'
import { firstPaymentBill, suggestedDraft, suggestItem } from '../domain/itemSuggestion'
import { monthlyContributionPence, resolveBudget, updateBudgetAtMonth, type BudgetDestination, type BudgetFrequency, type BudgetItem, type FundingRule } from '../domain/monthlyBudget'
import { planFit } from '../domain/sectionsModel'
import { monthName, nearMonth } from '../formatting/month'
import { balanceLabel, formatGBP } from '../formatting/money'
import { DestinationPicker } from './DestinationPicker'
import { budgetImpact } from '../domain/budgetImpact'
import { PHONE_QUERY } from '../breakpoints'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { contentIcon, FieldError, Sheet } from '../components/ui'
import { destinationLabel, shortAccountLabels } from './budgetLabels'
import { FromMonth } from './FromMonth'
import { RemovalImpact } from './budget/RemovalImpact'
import type { SheetStep } from './useCoverStep'
import { RecurringBillFields } from './RecurringBillFields'

type Props = {
  document: BudgetDocument
  /** The month an edit starts: this one, or the item's first if it hasn't started. */
  month: string
  today: string
  item?: BudgetItem
  /** Saves one item. A new one starts in its first payment's month. `kept`: why it wasn't saved, with the input left as it is. */
  onSave: (batch: BudgetItemBatch, firstPayment?: string) => BatchError | { kept: string } | undefined
  onClose: () => void
  /** Edit mode: remove the item after the editor's own confirm. */
  onRemove?: () => string | undefined | void
  /** Edit mode: start a new item from the saved one (after confirming any unsaved changes are dropped). */
  onDuplicate?: () => void
  /** Add mode: prefill the new item from this one ("Netflix (copy)"), keeping its funding when the destination changes. */
  template?: BudgetItem
  /** Add mode: what was typed in the find box. */
  name?: string
  /** Edit mode: a later month to start a price change from. */
  from?: string
  /** What the sheet turns to once a new item is saved. */
  step?: SheetStep
}
const pounds = (pence: number) => formatGBP(pence / 100)
const fundingOptions: Array<{ value: FundingRule; label: string }> = [
  { value: 'proportional', label: 'Income ratio' }, { value: 'equal', label: 'Equal split' },
  { value: 'single', label: 'One person' }, { value: 'fixed', label: 'Fixed amounts' }, { value: 'custom', label: 'Custom split' },
]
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

/** Up to five destinations this month's items use most. */
function frequentDestinations(document: BudgetDocument, month: string): BudgetDestination[] {
  const counts = new Map<string, { destination: BudgetDestination; count: number }>()
  for (const row of resolveBudget(document.budget, month).items) {
    const key = destinationKey(row.destination)
    counts.set(key, { destination: row.destination, count: (counts.get(key)?.count ?? 0) + 1 })
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).map(row => row.destination).slice(0, 5)
}

/** A price after this one, as typed. No amount: it stops. `every`: how often it's paid from then, for one already planned. */
type LaterPrice = { key: string; from: string; amount: string | null; every?: BudgetFrequency }
const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7))

function plannedPrices(document: BudgetDocument, item: BudgetItem, month: string, from?: string): LaterPrice[] {
  const row = document.budget.items.find(candidate => candidate.id === item.id)
  if (!row) return []
  const read = (when: string, pence: number | null): LaterPrice => ({ key: when, from: when, amount: pence === null ? null : (pence / 100).toFixed(2), every: detailsAt(row, when)?.price.frequency })
  const planned = laterPrices(row, month).map(change => read(change.from, change.pence))
  const there = from && from > month && !planned.some(change => change.from === from) ? detailsAt(row, from) : null
  return there && there.split.funding !== 'fixed' ? [...planned, read(from!, there.price.entryAmountPence)].sort((a, b) => a.from.localeCompare(b.from)) : planned
}

/**
 * One form for adding and editing an item: its name, its price and how often, a new one's first payment, and later prices
 * or a stop. Where it goes, who pays and its bill come after. For a new item they're copied from one like it and shown as
 * one line, until Change. Beside the list where the page has a side panel, at the right edge on a tablet, from the bottom
 * on a phone.
 */
export function BudgetItemEditor({ document, month, today, item, onSave, onClose, onRemove, onDuplicate, template, name = '', from, step }: Props) {
  const adults = document.household.adults
  const now = today.slice(0, 7)
  const formId = useId()
  const source = item ?? template
  // A card no longer in North counts as Another card.
  const knownCard = (draft: BudgetItemDraft): BudgetItemDraft => draft.bill.cardId && !document.card?.cards.some(card => card.id === draft.bill.cardId) ? { ...draft, bill: { ...draft.bill, cardId: '' } } : draft
  const [firstPayment, setFirstPayment] = useState(() => month > now ? `${month}-01` : today)
  const dated = /^\d{4}-\d{2}-\d{2}$/.test(firstPayment) && firstPayment.slice(0, 7) >= now
  const start = item || !dated ? month : firstPayment.slice(0, 7)
  /** A new item as one already in the plan suggests, with what's been typed kept. */
  const suggested = (name: string, typed?: BudgetItemDraft) => {
    const suggestion = suggestItem(document, start, name)
    if (!suggestion) return undefined
    const { draft, ...where } = suggestedDraft(suggestion, typed?.id ?? crypto.randomUUID(), name, dated ? firstPayment : today)
    return { row: knownCard({ ...draft, ...typed ? { amount: typed.amount, frequency: typed.frequency, bill: { ...draft.bill, day: typed.bill.day, month: typed.bill.month }, touched: true } : {} }), ...where }
  }
  const [first] = useState(() => {
    if (item) return { row: knownCard(itemDraft(item)), categoryId: item.categoryId, destination: item.destination }
    if (template) {
      const copied = itemDraft(template)
      return { row: knownCard({ ...copied, id: crypto.randomUUID(), name: `${template.name} (copy)`, bill: { ...copied.bill, ...firstPaymentBill(firstPayment) } }), categoryId: template.categoryId, destination: template.destination }
    }
    const plain = newItemDraft(crypto.randomUUID(), adults[0]?.id ?? '')
    return suggested(name) ?? { row: { ...plain, name, bill: { ...plain.bill, ...firstPaymentBill(firstPayment) } }, categoryId: document.budget.categories[0]?.id ?? '__new__', destination: undefined }
  })
  const [row, setRow] = useState<BudgetItemDraft>(first.row)
  // Until its details are chosen, a new item's follow its name.
  const [chosen, setChosen] = useState(() => !!source || !first.destination)
  const [categoryId, setCategoryId] = useState(first.categoryId)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryId] = useState(() => crypto.randomUUID())
  const [destination, setDestination] = useState<DestinationSelection>(first.destination ? { destination: first.destination } : {})
  const [later, setLater] = useState(() => item ? plannedPrices(document, item, month, from) : [])
  const reminder = item && document.priceReminders?.[item.id]
  // A new item's rise is one to ask about. One already in the plan is only when it's asked for.
  const [remind, setRemind] = useState(!item || !!reminder)
  const [chosenCancelBy, setChosenCancelBy] = useState(reminder?.cancelBy)
  const [frequent] = useState(() => frequentDestinations(document, month))
  const [otherOpen, setOtherOpen] = useState(false)
  const [pickerSession, setPickerSession] = useState(0)
  const [destinationTouched, setDestinationTouched] = useState(false)
  const [destinationBrowsing, setDestinationBrowsing] = useState(false)
  const [error, setError] = useState<BatchError>()
  const [kept, setKept] = useState<string>()
  const entries = JSON.stringify({ row: { ...row, touched: false }, categoryId, destination, later, firstPayment, remind, chosenCancelBy })
  const [initial] = useState(entries)
  const formRef = useRef<HTMLFormElement>(null)
  const fundingOverridden = useRef(!!template), billDated = useRef(false), saved = useRef<string>(undefined)
  const dirty = destinationTouched || !!newCategoryName || initial !== entries
  const [discarding, setDiscarding] = useState<false | 'close' | 'duplicate'>(false)
  const [removing, setRemoving] = useState(false)
  const close = () => { if (dirty) setDiscarding('close'); else onClose() }
  const duplicate = () => { if (dirty) setDiscarding('duplicate'); else onDuplicate?.() }
  /** What to focus once it's drawn, as a selector inside the form. */
  const pendingFocus = useRef<string | null>(null)
  const errorKey = ({ rowId, field }: BatchError) => `[data-error-key="${rowId ? `${rowId}:` : ''}${field}"]`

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
    formRef.current?.querySelector<HTMLElement>(pendingFocus.current)?.focus()
    pendingFocus.current = null
  })

  const update = (patch: Partial<BudgetItemDraft>) => {
    if ('funding' in patch || 'singleFunderId' in patch || 'contributions' in patch || 'customShares' in patch) fundingOverridden.current = true
    const next = { ...row, ...patch, touched: true }
    setRow(next)
    setError(undefined)
    if (!chosen && needsCarryOver(next, destination.destination)) setChosen(true)
  }
  // A yearly bill needs a pot that keeps its money, and only the details can say so.
  const needsCarryOver = ({ bill, frequency }: BudgetItemDraft, value?: BudgetDestination) => bill.on && frequency === 'annually' && value?.kind === 'pot' && !potSettings(document, value.potId).carriesOver
  const rename = (name: string) => {
    const next = chosen ? undefined : suggested(name, row)
    if (!next) { update({ name }); return }
    setRow(next.row)
    setCategoryId(next.categoryId)
    setDestination({ destination: next.destination })
    setError(undefined)
    if (needsCarryOver(next.row, next.destination)) setChosen(true)
  }
  /** The first payment sets the month it starts and, for a bill, the day. What follows it moves too. */
  const startOn = (date: string) => {
    setFirstPayment(date)
    setError(undefined)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.slice(0, 7) < now) return
    const by = monthsBetween(start, date.slice(0, 7))
    if (by) setLater(rows => rows.map(price => ({ ...price, from: shiftItemMonth(price.from, by) })))
    if (!billDated.current) setRow(current => ({ ...current, bill: { ...current.bill, ...firstPaymentBill(date) } }))
  }
  const change = (key: string, patch: Partial<LaterPrice>) => { setLater(rows => rows.map(price => price.key === key ? { ...price, ...patch } : price).sort((a, b) => a.from.localeCompare(b.from))); setError(undefined) }
  const addLater = (amount: '' | null) => {
    const key = crypto.randomUUID()
    setLater(rows => [...rows, { key, from: shiftItemMonth(rows.at(-1)?.from ?? start, 1), amount }])
    pendingFocus.current = `[data-later="${key}"] ${amount === null ? 'select' : 'input'}`
  }
  const removeLater = (key: string) => { setLater(rows => rows.filter(price => price.key !== key)); setError(undefined); pendingFocus.current = '.item-later-actions button' }
  const changeDestination = (value: DestinationSelection) => {
    setDestination(value)
    setDestinationTouched(true)
    setError(undefined)
    if (!item && value.destination && !fundingOverridden.current) setRow(current => ({ ...current, ...destinationFunding(document, value) }))
  }
  const chooseChip = (value: BudgetDestination) => { setOtherOpen(false); changeDestination({ destination: value }) }
  const openOther = () => { setOtherOpen(true); setPickerSession(session => session + 1); pendingFocus.current = '[data-error-key="destination-picker"]' }

  const billDay = !row.bill.on || !row.bill.day ? undefined : row.bill.day === 'last' ? 'last' as const : Number(row.bill.day)
  // The first payment says the day even when it isn't a bill, and exactly, where a bill's 29th becomes the last.
  const paidOn = !item && dated && (!row.bill.on || row.bill.day === firstPaymentBill(firstPayment).day) ? Number(firstPayment.slice(8)) : billDay
  const rise = row.frequency === 'monthly' ? firstRise(moneyPence(row.amount), later.map(price => ({ from: price.from, pence: price.amount === null || price.every === 'annually' ? null : moneyPence(price.amount) }))) : undefined
  const cancelBy = rise === undefined ? '' : chosenCancelBy?.rise === rise ? chosenCancelBy.date : dayBeforePayment(rise, paidOn)
  const lastCancelBy = rise === undefined ? '' : paidOn === undefined ? lastDayOf(rise) : dayBeforePayment(rise, paidOn)
  /** Left out without a rise to tick. A date the plan would work out for itself isn't saved. */
  const reminding: Pick<BudgetItemBatch, 'remind'> = rise === undefined ? {} : { remind: !remind ? null : cancelBy === dayBeforePayment(rise, billDay) ? {} : { cancelBy: { rise, date: cancelBy } } }

  const batchFor = (draft: BudgetItemDraft): BudgetItemBatch => ({
    rows: [draft], categoryId: categoryId === '__new__' ? '' : categoryId,
    ...(categoryId === '__new__' ? { newCategory: { id: newCategoryId, name: newCategoryName } } : {}),
    destination, ...(item ? { editingId: item.id } : {}), 
    prices: later.map(price => ({ from: price.from, pence: price.amount === null ? null : moneyPence(price.amount) ?? 0 })),
    ...reminding,
  })
  /** What the form can see is wrong before anything is saved. */
  const unfinished = (): BatchError | undefined => {
    if (!row.name.trim() || moneyPence(row.amount) === undefined) return undefined
    if (!item && !dated) return { field: 'firstPayment', message: firstPayment ? `Choose a date from 1 ${monthName(now)} on.` : 'Choose a date.' }
    const blank = later.find(price => price.amount !== null && moneyPence(price.amount) === undefined)
    if (blank) return { rowId: blank.key, field: 'prices', message: 'Enter £0 or more, like 12.50.' }
    if (rise && remind && !/^\d{4}-\d{2}-\d{2}$/.test(cancelBy)) return { field: 'cancelBy', message: 'Choose a date.' }
    if (rise && remind && cancelBy > lastCancelBy) return { field: 'cancelBy', message: `Choose a date up to ${dayDate(lastCancelBy)}, before it goes up.` }
    return otherOpen && destinationBrowsing ? { field: 'destination', message: 'Finish choosing a destination, or keep the current one.' } : undefined
  }
  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    // A second press before the form closes would add it again.
    if (saved.current === entries || blocked) return
    const result = unfinished() ?? onSave(batchFor({ ...row, touched: true }), item ? undefined : firstPayment)
    setKept(result && 'kept' in result ? result.kept : undefined)
    if (result && 'kept' in result) return
    setError(result)
    if (!result) { saved.current = entries; return }
    // The details may be folded away, so it's focused once they show.
    pendingFocus.current = errorKey(result)
    if (!['name', 'amount', 'frequency', 'firstPayment', 'prices', 'cancelBy'].includes(result.field)) setChosen(true)
  }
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
  const entered = !!item || !!row.name.trim() || !!row.amount.trim()
  const ready = !!row.name.trim() && moneyPence(row.amount) !== undefined && later.every(price => price.amount === null || moneyPence(price.amount) !== undefined)
  const draftResult = ready ? commitItemBatch(document, start, batchFor({ ...moneyRow, touched: true })) : undefined
  const after = draftResult && 'document' in draftResult ? draftResult.document : undefined
  const impact = after && budgetImpact(document, after, start, [row.id]), blocked = !!impact && 'error' in impact
  /** "It fits: £12.00 to spare → £4.01 to spare this month", for the month it starts. */
  const effect = (() => {
    if (!after || blocked) return ''
    const [was, will] = [document, after].map(plan => { const { spare, over } = planFit(plan, start); return spare - over }) as [number, number]
    const when = start === now ? 'this month' : `in ${nearMonth(start, now)}`
    return was === will ? `${balanceLabel(will)} ${when}, no change` : `${will < 0 ? 'Doesn’t fit' : 'It fits'}: ${balanceLabel(was)} → ${balanceLabel(will)} ${when}`
  })()
  const monthly = monthlyContributionPence(moneyPence(row.amount) ?? 0, row.frequency)
  const fixedTotal = adults.reduce((sum, person) => sum + (moneyPence(row.contributions[person.id] ?? '') ?? 0), 0)
  const noAccounts = !document.budget.accounts.length
  const destinationName = destination.destination && (destination.destination.kind === 'pot' ? previewBudget.pots.find(pot => pot.id === (destination.destination as { potId: string }).potId)?.name : accountLabels.get(destination.destination.accountId))
  const updateBill = (patch: Partial<BillDraft>) => { if ('day' in patch || 'month' in patch) billDated.current = true; update({ bill: { ...row.bill, ...patch } }) }
  const suggestion = chosen ? undefined : suggestItem(document, start, row.name)
  const funding = row.funding === 'single' ? `${adults.find(person => person.id === row.singleFunderId)?.name ?? 'One person'} pays` : fundingOptions.find(option => option.value === row.funding)!.label
  const why = suggestion && [...row.name.trim() ? [suggestion.why === 'usual' ? 'Where most of your items go' : `Like ${suggestion.like.name}`] : [], document.budget.categories.find(category => category.id === categoryId)?.name, funding].filter(Boolean).join(' · ')
  const each = (value: string) => `${pounds(moneyPence(value)!)}${row.frequency === 'annually' ? ' a year' : ''}`
  const next = later[0], span = next && monthsBetween(start, next.from)
  const schedule = !item && next && ready ? `${each(row.amount)} for ${span} ${span === 1 ? 'month' : 'months'}, then ${next.amount === null ? 'it stops' : each(next.amount)}.` : undefined

  const footer = <>
    {(kept || error?.field === 'rows') && <FieldError alert>{kept ?? error!.message}</FieldError>}
    {blocked ? <p className="impact" role="alert">{(impact as { error: string }).error}</p> : <p className="impact" role="status">{effect}</p>}
    <button type="button" className="button button--quiet" onClick={close}>Cancel</button>
    <button type="submit" form={formId} className="button button--primary" disabled={!entered || blocked}>{item ? 'Save item' : 'Add item'}</button>
  </>
  return <>
    <Sheet title={step ? step.title : item ? 'Edit item' : 'Add item'} placement="panel" onClose={step ? step.onClose : close} dismissOnScrim className="north-foundation plan-sheet item-editor-sheet" footer={step ? step.footer : footer} returnFocusTo={() => globalThis.document.querySelector<HTMLElement>('.budget-v3-table-wrap')}>
      {step ? step.body : <form ref={formRef} id={formId} className="item-editor spending-form" aria-label={item ? 'Edit item' : 'Add item'} noValidate onSubmit={onSubmit}>
        <div className="spending-field-wrap"><label className="spending-field">Name<input data-autofocus={name ? undefined : true} autoComplete="off" data-error-key={`${row.id}:name`} value={row.name} aria-invalid={fieldError('name')} aria-describedby={describedBy('name')} onChange={event => rename(event.target.value)}/></label>{errorText('name')}</div>
        <div className="spending-field-wrap">
          <div className="form-pair">
            <label className="spending-field">Price<span className="budget-money-field"><input data-autofocus={name ? true : undefined} inputMode="decimal" autoComplete="off" data-error-key={`${row.id}:amount`} value={row.amount} aria-invalid={fieldError('amount')} aria-describedby={describedBy('amount')} onChange={event => update({ amount: event.target.value })}/></span></label>
            <label className="spending-field">Every<select data-error-key={`${row.id}:frequency`} value={row.frequency} onChange={event => update({ frequency: event.target.value as BudgetItemDraft['frequency'] })}><option value="monthly">Month</option><option value="annually">Year</option></select></label>
          </div>
          {row.frequency === 'annually' && <p className="note">{moneyPence(row.amount) !== undefined ? `${pounds(monthly)} a month` : 'Enter the yearly amount'}</p>}
          {errorText('amount')}{errorText('frequency')}
        </div>

        {!item && <div className="spending-field-wrap"><label className="spending-field">First payment<input type="date" data-error-key="firstPayment" min={`${now}-01`} value={firstPayment} aria-invalid={error?.field === 'firstPayment'} aria-describedby={error?.field === 'firstPayment' ? `${formId}-first-error` : undefined} onChange={event => startOn(event.target.value)}/></label>
          {error?.field === 'firstPayment' && <FieldError id={`${formId}-first-error`} alert>{error.message}</FieldError>}
        </div>}
        {later.map(price => {
          const wrong = error?.field === 'prices' && error.rowId === price.key, others = later.filter(other => other !== price).map(other => other.from)
          // Paid at another interval from then, so its amount isn't the one above's kind, and moving it would change what it is.
          const other = !!item && row.frequency === item.frequency && price.amount !== null && !!price.every && price.every !== row.frequency
          return <div key={price.key} className="spending-field-wrap" data-later={price.key}><div className="item-later">
            {price.amount === null ? <div className="spending-field">Then<span className="item-later__text">It stops</span></div>
              : <label className="spending-field">{other ? `Then, a ${price.every === 'annually' ? 'year' : 'month'}` : 'Then'}<span className="budget-money-field"><input inputMode="decimal" autoComplete="off" data-error-key={`${price.key}:prices`} value={price.amount} aria-invalid={wrong} aria-describedby={wrong ? `${price.key}-error` : undefined} onChange={event => change(price.key, { amount: event.target.value })}/></span></label>}
            {other ? <div className="spending-field">From<span className="item-later__text">{nearMonth(price.from, now)}</span></div>
              : <FromMonth now={now} first={shiftItemMonth(start, 1)} taken={others} value={price.from} onChange={from => change(price.key, { from })}/>}
            <button type="button" className="button button--quiet button--icon" aria-label="Remove this change" onClick={() => removeLater(price.key)}><X {...contentIcon}/></button>
          </div>{wrong && <FieldError id={`${price.key}-error`} alert>{error.message}</FieldError>}</div>
        })}
        {schedule && <p className="note">{schedule}</p>}
        {error?.field === 'prices' && !error.rowId && <div data-error-key="prices" tabIndex={-1}><FieldError alert>{error.message}</FieldError></div>}
        <div className="item-later-actions">
          {row.funding !== 'fixed' && <button type="button" className="button button--quiet" onClick={() => addLater('')}>{later.length ? 'Another change' : 'Price changes later'}</button>}
          {!later.some(price => price.amount === null) && <button type="button" className="button button--quiet" onClick={() => addLater(null)}>It stops</button>}
        </div>
        {rise && <div className="form-divided">
          <div className="form-check"><input id={`${formId}-remind`} type="checkbox" checked={remind} onChange={event => { setRemind(event.target.checked); setError(undefined) }}/><label htmlFor={`${formId}-remind`}>Tell me before it goes up</label></div>
          {remind && <div className="spending-field-wrap"><label className="spending-field">Cancel by<input type="date" data-error-key="cancelBy" max={lastCancelBy} value={cancelBy} aria-invalid={error?.field === 'cancelBy'} aria-describedby={`${formId}-cancel-by`} onChange={event => { setChosenCancelBy({ rise, date: event.target.value }); setError(undefined) }}/></label>
            {error?.field === 'cancelBy' ? <FieldError id={`${formId}-cancel-by`} alert>{error.message}</FieldError> : <span id={`${formId}-cancel-by`} className="supporting">Home reminds you two weeks before.</span>}
          </div>}
        </div>}
        {suggestion && <div className="card guess"><div><p className="guess__where">{chipLabel(destination.destination!)}</p><p className="supporting">{why}</p></div><button type="button" className="button button--quiet" onClick={() => { setChosen(true); pendingFocus.current = '.item-editor-goes [aria-pressed="true"]' }}>Change</button></div>}
        {!suggestion && <div className="form-divided">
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
            <label className="spending-field">Paid for by<select data-error-key={`${row.id}:funding`} value={row.funding} onChange={event => update({ funding: event.target.value as FundingRule })}>{fundingOptions.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
            {errorText('funding')}
          </div>
        </div>
        {row.funding === 'single' && <div className="spending-field-wrap"><label className="spending-field">Person<select data-error-key={`${row.id}:singleFunderId`} value={row.singleFunderId} aria-invalid={fieldError('singleFunderId')} aria-describedby={describedBy('singleFunderId')} onChange={event => update({ singleFunderId: event.target.value })}><option value="">Choose a person</option>{adults.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>{errorText('singleFunderId')}</div>}
        {row.funding === 'fixed' && <SplitFields title="Fixed amounts" what="fixed amount" field="contributions" adults={adults} row={row} errorId={describedBy('contributions')} error={errorText('contributions')} onChange={contributions => update({ contributions })}><p className="supporting">{fixedTotal > monthly ? `${pounds(fixedTotal - monthly)} over` : `${pounds(monthly - fixedTotal)} unassigned`}</p></SplitFields>}
        {row.funding === 'custom' && <SplitFields title="Relative weights" what="relative weight" field="customShares" adults={adults} row={row} errorId={describedBy('customShares')} error={errorText('customShares')} onChange={customShares => update({ customShares })}/>}
        <p className="note item-editor-split">{preview?.unresolvedItemIds.length ? 'Add employment income to work out funding.' : adults.map((person, index) => <span key={person.id}>{index > 0 && ' · '}{person.name} <span>{preview ? pounds(preview.people.find(entry => entry.personId === person.id)?.plannedPence ?? 0) : '—'}</span></span>)}</p>
        <RecurringBillFields document={document} rowId={row.id} bill={row.bill} frequency={row.frequency} entryAmountPence={moneyPence(row.amount)} destination={destination.destination} destinationName={destinationName} error={error} onChange={updateBill}/>
        </div>}
        {item && (onDuplicate || onRemove) && <div className="form-divided form-actions">
          {onDuplicate && <button type="button" className="button button--quiet" onClick={duplicate}>Duplicate</button>}
          {onRemove && <button type="button" className="button button--quiet" onClick={() => setRemoving(true)}>Remove item</button>}
        </div>}
      </form>}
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
