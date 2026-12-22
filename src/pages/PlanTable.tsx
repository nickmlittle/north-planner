import { Fragment, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { ChevronDown, ChevronRight, Ellipsis, Lock, Pencil } from 'lucide-react'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import type { BudgetDocument } from '../domain/budgetDocument'
import { budgetImpact, type BudgetImpact } from '../domain/budgetImpact'
import { moneyPence } from '../domain/budgetItemDrafts'
import { itemEditScope, updateBudgetAtMonth, type BudgetItem } from '../domain/monthlyBudget'
import { GroupedTable, GroupedTableBandRow, GroupedTableDisclosure, type GroupedTableGroup } from '../components/GroupedTable'
import { contentIcon, FieldError } from '../components/ui'
import { balanceLabel, formatGBP } from '../formatting/money'
import { editScopeLead, formatEditScope } from '../formatting/month'
import type { PlanDestination } from '../state/navigation'
import type { PlanGroup, PlanGrouping, PlanItemLabels, PlanSubgroup } from './planRows'
import { useFormEdit } from '../state/sharedEditing'
import type { EditBase } from '../state/useSharedHouseholdBudget'

const pounds = (pence: number) => formatGBP(pence / 100)
const withAmount = (document: BudgetDocument, month: string, itemId: string, pence: number) => ({ ...document, budget: updateBudgetAtMonth(document.budget, month, old => old.map(row => row.id === itemId ? { ...row, entryAmountPence: pence, amountPence: pence } : row)) })
const sumOf = (items: readonly BudgetItem[]) => items.reduce((sum, item) => sum + item.amountPence, 0)
const itemCount = (count: number) => `${count} ${count === 1 ? 'item' : 'items'}`
const delta = (pence: number) => `${pence < 0 ? '−' : '+'}${pounds(Math.abs(pence))}`

/** Room for a column per person beside the names, measured on the card because the side panel narrows it. */
const PEOPLE_COLUMNS_MIN = 640

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  /** Search- and filter-matched rows from `groupPlanItems`. */
  groups: PlanGroup[]
  labels: PlanItemLabels
  query: string
  planDestination?: PlanDestination | null
  view: 'plan' | 'transfers'
  mobilePresentation: boolean
  /** Phone Plan narrowed to one destination from Transfers. */
  scoped: boolean
  /** Groups opened or closed while browsing; a group with no entry takes `groupsOpenByDefault`. A destination view starts them open and keeps its own. */
  openGroups: Readonly<Record<string, boolean>>
  /** Desktop opens groups by default; phones keep them closed. */
  groupsOpenByDefault: boolean
  onOpenGroupsChange: Dispatch<SetStateAction<Record<string, boolean>>>
  /** Bands by category or by destination; each keeps its own open groups. */
  grouping: PlanGrouping
  /** The heading and toolbar above the table, given what's showing ("19 items", "£3,608.24") and Expand all when there are bands. */
  renderToolbar?: (controls: { count: string; total: string; expand?: { anyOpen: boolean; toggle: () => void } }) => ReactNode
  /** Changes when the Owner or Category filter does; closes the quick edit like a search would. */
  filterKey: string
  /** Opening the full editor closes the quick edit. */
  editorOpen: boolean
  /** An earlier month: names and amounts only, with nothing to press but the groups. */
  readOnly?: boolean
  /** Shown instead of the table, which keeps its open groups meanwhile. */
  empty?: ReactNode
  /** Opens the full editor; `amountPence` carries an amount typed inline (its Open editor). */
  onEdit: (item: BudgetItem, amountPence?: number) => void
  onRemove: (item: BudgetItem, menu: HTMLElement | null) => void
  /** Desktop row menu: a new item prefilled from this one. Phones duplicate from the editor. */
  onDuplicate: (item: BudgetItem) => void
  onQuickEditOpen: () => void
  onAmountSaved: (itemName: string, impact: BudgetImpact | null) => void
  focusFallback: () => void
  /** By Destination: each person's part, from each item's split (`itemPeopleAmounts`). Columns where there's room, else in words under the account. */
  people?: ReadonlyArray<{ personId: string; name: string }>
  itemPeople?: ReadonlyMap<string, readonly number[]>
  /** A category group's ⋯: rename it, or add a category. */
  onRenameCategory?: (categoryId: string) => void
  onAddCategory?: () => void
}

/** The plan's items in one card: collapsible groups with their totals (and, by Destination, each person's part), the row menu and the quick amount edit. No Total row: the heading above says it. */
export function PlanTable({ document, setDocument, month, groups, labels, query, planDestination, view, mobilePresentation, scoped, openGroups, onOpenGroupsChange, groupsOpenByDefault, grouping, renderToolbar, filterKey, editorOpen, readOnly = false, empty, onEdit, onRemove, onDuplicate, onQuickEditOpen, onAmountSaved, focusFallback, people = [], itemPeople, onRenameCategory, onAddCategory }: Props) {
  const [destinationClosed, setDestinationClosed] = useState<Record<string, boolean>>({})
  const [inlineId, setInlineId] = useState<string | null>(null), [inlineValue, setInlineValue] = useState(''), [formError, setFormError] = useState('')
  const [, setImpactRetry] = useState(0)
  // The impact line follows the typed amount after a short pause, not on every keystroke.
  const [settledValue, setSettledValue] = useState('')
  useEffect(() => { const timer = window.setTimeout(() => setSettledValue(inlineValue), 150); return () => window.clearTimeout(timer) }, [inlineValue])
  const inlineTrigger = useRef<HTMLButtonElement | null>(null)
  const budgetEdit = useFormEdit(setDocument)
  // The amount the field opened with, and (shared) what the budget said then.
  const inlineOpened = useRef<{ pence: number; base: EditBase | null } | null>(null)
  if (editorOpen && (inlineId || formError)) { setInlineId(null); setFormError('') }
  // Keep the impact line (and so Save) in view.
  useEffect(() => { if (inlineId) window.document.getElementById(`inline-form-${inlineId}`)?.scrollIntoView?.({ block: 'nearest' }) }, [inlineId])
  useEffect(() => { const timer = window.setTimeout(() => { setInlineId(null); setFormError('') }, 0); return () => window.clearTimeout(timer) }, [month, view, planDestination, filterKey, query])

  const searchMode = !!query.trim()
  const desktop = !mobilePresentation
  const singleScope = scoped && groups.length === 1
  const banded = !searchMode && !singleScope
  // By Destination, each person's part of every row: desktop columns, a phone band's meta line.
  const byPerson = grouping === 'destination' && banded && people.length > 1 && !!itemPeople
  const card = useRef<HTMLElement>(null), [roomy, setRoomy] = useState(true)
  useLayoutEffect(() => {
    if (!card.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setRoomy(entry!.contentRect.width >= PEOPLE_COLUMNS_MIN))
    observer.observe(card.current)
    return () => observer.disconnect()
  }, [empty])
  const personCols = byPerson && desktop && roomy
  const peopleOf = (items: readonly BudgetItem[]) => people.map((_, index) => items.reduce((total, item) => total + (itemPeople?.get(item.id)?.[index] ?? 0), 0))
  const personCells = (items: readonly BudgetItem[], Cell: 'td' | 'div' = 'td') => peopleOf(items).map((pence, index) => <Cell key={people[index]!.personId} className="plan-person-cell">{pounds(pence)}</Cell>)
  // Phones: Item and Amount only. The whole row opens the editor, which holds Duplicate and Remove.
  const colSpan = desktop ? personCols ? people.length + 3 : 3 : 2
  const categoryMenu = (group: PlanGroup) => {
    if (readOnly || grouping !== 'category' || !banded || (!onRenameCategory && !onAddCategory)) return null
    const id = group.key.replace(/^category:/, '')
    const options = [...id && onRenameCategory ? [{ label: `Rename ${group.name}`, onSelect: () => onRenameCategory(id) }] : [], ...onAddCategory ? [{ label: 'Add a category', onSelect: onAddCategory }] : []]
    return <BudgetOptionsMenu row label={`More actions for ${group.name}`} options={options}/>
  }

  const destinationGroupKey = (key: string) => `${month}:${planDestination?.kind}:${planDestination?.id}:${key}`
  const isOpen = (key: string) => !banded || (planDestination ? !destinationClosed[destinationGroupKey(key)] : openGroups[key] ?? groupsOpenByDefault)
  const setGroupOpen = (key: string, open: boolean) => {
    if (planDestination) setDestinationClosed(value => ({ ...value, [destinationGroupKey(key)]: !open }))
    else onOpenGroupsChange(value => ({ ...value, [key]: open }))
  }
  const anyOpen = banded && groups.some(group => isOpen(group.key))
  const shown = groups.flatMap(group => group.items)

  const closeInline = () => { setInlineId(null); setFormError('') }
  const cancelInline = () => {
    const id = inlineId
    closeInline()
    window.requestAnimationFrame(() => {
      const trigger = inlineTrigger.current?.isConnected ? inlineTrigger.current : id ? window.document.querySelector<HTMLButtonElement>(`[data-amount-trigger="${id}"]`) : null
      trigger?.focus({ preventScroll: true })
    })
  }
  const edit = (item: BudgetItem, amountPence?: number) => { closeInline(); onEdit(item, amountPence) }
  const quickImpact = (item: BudgetItem, value = settledValue) => {
    const pence = moneyPence(value)
    if (pence === undefined || pence === item.amountPence) return undefined
    return budgetImpact(document, withAmount(document, month, item.id, pence), month, [item.id])
  }
  const commitInline = (item: BudgetItem) => {
    if (inlineId !== item.id) return
    const pence = moneyPence(inlineValue)
    if (pence === undefined) { setFormError('Enter £0 or more, with up to two decimal places.'); return }
    const opened = inlineOpened.current
    if (pence !== item.amountPence && pence !== opened?.pence) {
      const preview = quickImpact(item, inlineValue)
      if (preview && 'error' in preview) { setFormError(preview.error); return }
      const kept = budgetEdit.apply(opened?.base ?? null, current => withAmount(current, month, item.id, pence))
      if (kept) { setFormError(kept); return }
      onAmountSaved(item.name, preview && 'impact' in preview ? preview.impact : null)
    }
    cancelInline()
  }

  const toggleGroup = (group: PlanGroup) => { const open = isOpen(group.key); if (open) closeInline(); setGroupOpen(group.key, !open) }
  const peopleText = (group: PlanGroup) => byPerson && !personCols ? peopleOf(group.items).map((pence, index) => `${people[index]!.name} ${pounds(pence)}`).join(' · ') : ''
  const groupButton = (group: PlanGroup, sticky = false) => {
    const open = isOpen(group.key), total = sumOf(group.items), parts = peopleText(group)
    const Icon = open ? ChevronDown : ChevronRight
    return <GroupedTableDisclosure groupKey={group.key} sticky={sticky} stickable={open && desktop} expanded={open}
      label={[group.name, itemCount(group.items.length), pounds(total), parts].filter(Boolean).join(', ')} onClick={() => toggleGroup(group)}>
      <span className="plan-group-line"><Icon className="chevron" {...contentIcon}/><span className="plan-group-name">{group.name} <span className="supporting">{group.items.length}</span></span>{!desktop && <span className="plan-group-total">{pounds(total)}</span>}</span>
      {parts && <span className="plan-group-people supporting">{parts}</span>}
    </GroupedTableDisclosure>
  }
  /** Desktop bands line their figures up with the item columns. */
  const groupFigures = (group: PlanGroup, Cell: 'td' | 'div') => {
    const total = sumOf(group.items)
    return <>
      {personCols && personCells(group.items, Cell)}
      <Cell className="plan-amount-cell plan-group-total">{pounds(total)}</Cell>
      <Cell className="plan-actions-cell">{categoryMenu(group)}</Cell>
    </>
  }
  // A phone keeps its pinned rows to the page's own (PageLayout), so no group heading stays in view there.
  const tableGroups: GroupedTableGroup[] = banded && desktop ? groups.map(group => ({ key: group.key, level: 0 })) : []
  const renderStickyGroup = (row: GroupedTableGroup) => {
    const group = groups.find(candidate => candidate.key === row.key)
    // Only an open group's heading stays in view; a closed one is a single row.
    if (!group || !isOpen(group.key)) return null
    return <div key={group.key} className={`grouped-table-sticky-band plan-sticky-band${desktop ? ' is-desktop' : ''}`}
      onClick={event => { if (!(event.target as HTMLElement).closest('button')) toggleGroup(group) }}>
      {desktop ? <><div className="plan-sticky-heading">{groupButton(group, true)}</div>{groupFigures(group, 'div')}</> : groupButton(group, true)}
    </div>
  }

  /** The second level inside an open group: whose account, or Direct / a pot. A heading with its subtotal, not another disclosure. */
  const subgroupRow = (subgroup: PlanSubgroup) => {
    const total = sumOf(subgroup.items)
    return <tr key={subgroup.key} className="plan-subgroup">
      <th scope="rowgroup" colSpan={1}><span className="plan-subgroup-name">{subgroup.name}</span></th>
      {personCols && personCells(subgroup.items)}
      <td className="plan-amount-cell">{pounds(total)}</td>
      {desktop && <td className="plan-actions-cell"/>}
    </tr>
  }

  /** One line under the row being edited: scope, the plan balance before → after, and each person's change. */
  const impactLine = (item: BudgetItem, impact: ReturnType<typeof quickImpact>) => {
    const people = impact && 'impact' in impact ? impact.impact.people.filter(person => person.beforePence !== person.afterPence) : []
    const scope = itemEditScope(document.budget, item.id, month, ['price'])
    return <p className="plan-inline-impact note">
      <span id={`inline-scope-${item.id}`} className="visually-hidden">Changes {formatEditScope(scope)}</span>
      <span>{editScopeLead(scope)}</span>
      {impact && 'impact' in impact && <>
        <span> · {balanceLabel(impact.impact.beforeBalancePence)} → <strong>{balanceLabel(impact.impact.afterBalancePence)}</strong></span>
        {people.map(person => <span key={person.personId}> · {document.household.adults.find(adult => adult.id === person.personId)?.name ?? 'Person'} {delta(person.afterPence - person.beforePence)}</span>)}
        {impact.impact.incomplete && <span> · Some items can’t be funded yet</span>}
      </>}
    </p>
  }
  /** Leaving the amount and its line without Enter cancels. */
  const blurInline = (item: BudgetItem, next: EventTarget | null) => { if (!(next instanceof Element && next.closest(`[data-inline-edit="${item.id}"]`))) cancelInline() }
  const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault()

  const itemRows = (item: BudgetItem, nested = false) => {
    const editing = inlineId === item.id
    const impact = editing ? quickImpact(item) : undefined
    const category = labels.categoryName(item) ?? 'Uncategorised'
    // Destination bands, or a pot or direct-to-account view, already name the destination, so the line says the category instead.
    const sameDestination = !searchMode && (grouping === 'destination' || (!!planDestination && planDestination.kind !== 'account'))
    const inlineEditable = !readOnly && item.frequency === 'monthly' && item.funding !== 'fixed'
    return <Fragment key={item.id}><tr className={`budget-v3-item${nested ? ' is-nested' : ''}${editing ? ' is-editing' : ''}`} data-inline-edit={editing ? item.id : undefined} onClick={event => { if (readOnly || (event.target as HTMLElement).closest('button,a,input,select,summary,details,label,form')) return; edit(item) }}>
      <th scope="row">
        {readOnly ? <span className="budget-v3-item-name is-static">{item.name}</span>
          : <button type="button" className="budget-v3-item-name" title={`Edit details for ${item.name}`} data-budget-item-id={item.id} onClick={() => edit(item)}><span>{item.name}</span></button>}
        <span className="budget-v3-item-meta supporting"><span className="visually-hidden">Funding: </span>{labels.fundingLabel(item)}<span aria-hidden="true"> · </span>{sameDestination
          ? <><span className="visually-hidden">Category: </span>{category}</>
          : <><span className="visually-hidden">Destination: </span>{labels.destinationLabel(item)}</>}</span>
        {searchMode && <span className="budget-v3-result-context supporting">{labels.ownerGroup(item)} · {category}</span>}
      </th>
      {personCols && personCells([item])}
      <td className="plan-amount-cell" colSpan={editing && desktop ? 2 : undefined}>{editing
        ? <span className="budget-money-field"><input id={`inline-amount-${item.id}`} form={`inline-form-${item.id}`} aria-label={`Monthly amount for ${item.name}`} aria-describedby={`inline-scope-${item.id}${formError ? ` inline-error-${item.id}` : ''}`} className="budget-v3-inline-amount" aria-invalid={!!formError || undefined} autoFocus onFocus={event => event.currentTarget.select()} inputMode="decimal" value={inlineValue}
            onChange={event => { setInlineValue(event.target.value); setFormError('') }}
            onBlur={event => blurInline(item, event.relatedTarget)}
            onKeyDown={event => {
              if (event.key === 'Escape') { event.preventDefault(); cancelInline() }
            }}/></span>
        : inlineEditable
          ? <button type="button" data-amount-trigger={item.id} className="budget-v3-amount" aria-label={`Edit amount for ${item.name}`} aria-expanded={editing} onClick={event => { inlineTrigger.current = event.currentTarget; inlineOpened.current = { pence: item.amountPence, base: budgetEdit.capture() }; setInlineId(item.id); setInlineValue((item.amountPence / 100).toFixed(2)); setSettledValue((item.amountPence / 100).toFixed(2)); setFormError(''); onQuickEditOpen() }}><span>{pounds(item.amountPence)}</span><Pencil className="budget-v3-amount-icon" {...contentIcon}/></button>
          : <span className="budget-v3-amount is-static" title={readOnly ? undefined : item.funding === 'fixed' ? 'Fixed amounts: edit in the item' : 'Edit this amount in the item'}><span>{pounds(item.amountPence)}</span>{!readOnly && item.funding === 'fixed' && <Lock className="budget-v3-amount-icon" {...contentIcon}/>}</span>}</td>
      {desktop && !editing && <td className="plan-actions-cell">{!readOnly && <details className="budget-v3-row-menu" onToggle={event => {
        const menu = event.currentTarget
        if (!menu.open) return
        const wrap = menu.closest<HTMLElement>('.budget-v3-table-wrap')
        const bottom = wrap && getComputedStyle(wrap).overflowY !== 'visible' ? Math.min(wrap.getBoundingClientRect().bottom, window.innerHeight) : window.innerHeight
        menu.dataset.openUp = bottom - menu.getBoundingClientRect().bottom < 120 ? 'true' : 'false'
      }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector<HTMLElement>('summary')?.focus() } }}>
        <summary aria-label={`More actions for ${item.name}`}><Ellipsis {...contentIcon}/></summary>
        <div className="budget-v3-menu-actions"><button type="button" onClick={event => { event.currentTarget.closest('details')!.open = false; closeInline(); onDuplicate(item) }}>Duplicate</button><button type="button" onClick={event => { const menu = event.currentTarget.closest('details')!; menu.open = false; onRemove(item, menu.querySelector('summary')) }}>Remove</button></div>
      </details>}</td>}
    </tr>{editing && <tr className="budget-v3-inline-row" data-inline-edit={item.id}><td colSpan={colSpan}><form id={`inline-form-${item.id}`} className="plan-inline-form" aria-label={`Quick edit amount for ${item.name}`} onSubmit={event => { event.preventDefault(); commitInline(item) }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); cancelInline() } }}>
      {impactLine(item, impact)}
      {impact && 'error' in impact && <p className="plan-inline-error" role="alert">{impact.error} <button type="button" className="button button--quiet" onMouseDown={keepFocus} onClick={() => setImpactRetry(value => value + 1)}>Retry</button></p>}
      {formError && <FieldError id={`inline-error-${item.id}`} alert>{formError}</FieldError>}
      <span className="plan-inline-keys">
        <button type="submit" className="button button--primary" onMouseDown={keepFocus} disabled={!!impact && 'error' in impact}>Save</button>
        <button type="button" className="button button--quiet" onMouseDown={keepFocus} onClick={cancelInline}>Cancel</button>
        {desktop && <button type="button" className="button button--quiet" onMouseDown={keepFocus} onClick={() => { const pence = moneyPence(inlineValue); edit(item, pence === undefined || pence === item.amountPence ? undefined : pence) }}>Open editor</button>}
      </span>
    </form></td></tr>}</Fragment>
  }

  const toolbar = renderToolbar?.({ count: itemCount(shown.length), total: pounds(sumOf(shown)), expand: banded ? { anyOpen, toggle: () => { if (anyOpen) closeInline(); groups.forEach(group => setGroupOpen(group.key, !anyOpen)) } } : undefined })
  if (empty) return <>{toolbar}{empty}</>
  return <>{toolbar}<section ref={card} className="plan-card card" aria-label="Budget items">
    <GroupedTable
      wrapClassName={`budget-v3-table-wrap${desktop ? ' is-flat' : ''}${personCols ? ' is-people' : ''}`} className="budget-v3-table"
      regionLabel="Plan table" caption={searchMode ? 'Matching budget items' : `Budget items by ${grouping}`}
      columns={personCols ? [
        { key: 'item', label: 'Item' }, ...people.map(person => ({ key: `person:${person.personId}`, label: person.name })),
        { key: 'amount', label: 'Total' }, { key: 'actions', label: 'Actions', hiddenLabel: true },
      ] : desktop ? [
        { key: 'item', label: 'Item', hiddenLabel: true },
        { key: 'amount', label: 'Monthly', hiddenLabel: true }, { key: 'actions', label: 'Actions', hiddenLabel: true },
      ] : [
        { key: 'item', label: 'Item', hiddenLabel: true }, { key: 'amount', label: 'Amount', hiddenLabel: true },
      ]}
      groups={tableGroups} renderStickyGroup={renderStickyGroup} focusFallback={focusFallback}>
      {groups.map(group => <Fragment key={group.key}>
        {banded && (() => {
          // Phones: a category's ⋯ sits beside its heading, in the same cell.
          const menu = !desktop && categoryMenu(group)
          return <GroupedTableBandRow group={{ key: group.key, level: 0 }} colSpan={desktop ? 1 : colSpan} className={`plan-group${isOpen(group.key) ? ' is-open' : ''}`} dataGroup={grouping}
            cells={desktop ? groupFigures(group, 'td') : undefined} onClick={() => toggleGroup(group)}>{menu ? <span className="plan-group-head">{groupButton(group)}{menu}</span> : groupButton(group)}</GroupedTableBandRow>
        })()}
        {isOpen(group.key) && (banded && group.subgroups.length
          ? group.subgroups.map(subgroup => <Fragment key={subgroup.key}>{subgroupRow(subgroup)}{subgroup.items.map(item => itemRows(item, true))}</Fragment>)
          : group.items.map(item => itemRows(item)))}
      </Fragment>)}
    </GroupedTable>
  </section></>
}
