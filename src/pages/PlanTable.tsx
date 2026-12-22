import { Fragment, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import { PlanPriceLine } from './PlanPriceLine'
import { detailsAt } from '../domain/datedItems'
import { moreThanAPrice } from '../domain/itemPrices'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetImpact } from '../domain/budgetImpact'
import { shiftItemMonth, type BudgetItem } from '../domain/budgetItem'
import type { ItemNext, PlanLine } from '../domain/planAhead'
import { GroupedTable, GroupedTableBandRow, GroupedTableDisclosure, type GroupedTableGroup } from '../components/GroupedTable'
import { contentIcon } from '../components/ui'
import { formatGBP } from '../formatting/money'
import { nearMonth } from '../formatting/month'
import type { PlanDestination } from '../state/navigation'
import type { PlanGroup, PlanGrouping, PlanItemLabels } from './planRows'

const pounds = (pence: number) => formatGBP(pence / 100)
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** Room for Now and Next change beside the names, measured on the card because the side panel narrows it. */
const COLUMNS_MIN = 640

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  today: string
  /** Matched rows from `groupPlanItems`. */
  groups: PlanGroup[]
  /** Each item now and its next change, by item. */
  lines: ReadonlyMap<string, PlanLine>
  labels: PlanItemLabels
  query: string
  planDestination?: PlanDestination | null
  mobilePresentation: boolean
  /** Phone Plan narrowed to one destination from Payday. */
  scoped: boolean
  /** Groups opened while browsing; one with no entry is folded. A destination view starts them open and keeps its own. */
  openGroups: Readonly<Record<string, boolean>>
  onOpenGroupsChange: Dispatch<SetStateAction<Record<string, boolean>>>
  /** Bands by category or by destination; each keeps its own open groups. */
  grouping: PlanGrouping
  /** The heading and find box above the table, given what's showing. `onGo` is Return in the box. */
  renderToolbar?: (controls: { count: string; total?: string; onGo: () => void }) => ReactNode
  /** Changes with whose items are showing; closes the price line like a search would. */
  filterKey: string
  /** Opening the form closes the price line. */
  editorOpen: boolean
  /** An earlier month: names and amounts only, with nothing to press but the groups. */
  readOnly?: boolean
  /** Shown instead of the table, which keeps its open groups meanwhile. */
  empty?: ReactNode
  /** What the box holds, when no item has that name: offered after the matches. */
  add?: string
  onAdd: (name: string) => void
  /** Opens an item's form. */
  onOpen: (item: BudgetItem) => void
  onPriceSaved: (text: string, impact: BudgetImpact | null) => void
  focusFallback: () => void
  /** A category group's ⋯: rename it, or add a category. */
  onRenameCategory: (categoryId: string) => void
  onAddCategory: () => void
}

/** The plan's items in one card: groups with their totals, what each item is now and its next change, and one line under a row to change either. */
export function PlanTable({ document, setDocument, month, today, groups, lines, labels, query, planDestination, mobilePresentation, scoped, openGroups, onOpenGroupsChange, grouping, renderToolbar, filterKey, editorOpen, readOnly = false, empty, add, onAdd, onOpen, onPriceSaved, focusFallback, onRenameCategory, onAddCategory }: Props) {
  const [destinationClosed, setDestinationClosed] = useState<Record<string, boolean>>({})
  // The line belongs to the list it was opened in: another search, month or grouping closes it.
  const listKey = [month, planDestination?.kind, planDestination?.id, filterKey, query].join('\u0000')
  const [line, setLine] = useState<{ id: string; from: string; list: string } | null>(null)
  if (line && (editorOpen || line.list !== listKey)) setLine(null)
  const card = useRef<HTMLElement>(null), [roomy, setRoomy] = useState(true)
  useLayoutEffect(() => {
    if (!card.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setRoomy(entry!.contentRect.width >= COLUMNS_MIN))
    observer.observe(card.current)
    return () => observer.disconnect()
  }, [empty])

  const wide = !mobilePresentation && roomy
  const searchMode = !!query.trim()
  const banded = !searchMode && !(scoped && groups.length === 1)
  const nextColumn = wide && !readOnly
  const colSpan = nextColumn ? 3 : 2
  const near = (value: string) => nearMonth(value, today)
  const current = (items: readonly BudgetItem[]) => items.filter(item => lines.get(item.id)?.now)
  const sumOf = (items: readonly BudgetItem[]) => current(items).reduce((sum, item) => sum + item.amountPence, 0)

  const destinationGroupKey = (key: string) => `${month}:${planDestination?.kind}:${planDestination?.id}:${key}`
  const isOpen = (key: string) => !banded || (planDestination ? !destinationClosed[destinationGroupKey(key)] : !!openGroups[key])
  const setGroupOpen = (key: string, open: boolean) => {
    if (planDestination) setDestinationClosed(value => ({ ...value, [destinationGroupKey(key)]: !open }))
    else onOpenGroupsChange(value => ({ ...value, [key]: open }))
  }
  const anyOpen = groups.some(group => isOpen(group.key))
  const toggleGroup = (group: PlanGroup) => setGroupOpen(group.key, !isOpen(group.key))
  const shown = groups.flatMap(group => group.items)

  const open = (item: BudgetItem) => { setLine(null); onOpen(item) }
  /** Changes a price from a month under its row, or in the form when one number isn't enough. */
  const change = (item: BudgetItem, from: string) => {
    const dated = document.budget.items.find(row => row.id === item.id), then = dated && detailsAt(dated, from)
    if (!lines.get(item.id)?.now || item.frequency !== 'monthly' || item.funding === 'fixed' || then && moreThanAPrice(then)) { open(item); return }
    setLine({ id: item.id, from, list: listKey })
  }
  const closeLine = (id: string) => {
    setLine(null)
    window.document.querySelector<HTMLElement>(`[data-budget-item-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true })
  }
  const go = () => {
    if (readOnly || !searchMode) return
    if (shown[0]) change(shown[0], month)
    else if (add) onAdd(add)
  }

  const categoryMenu = (group: PlanGroup) => {
    if (readOnly || grouping !== 'category') return null
    const id = group.key.replace(/^category:/, '')
    return <BudgetOptionsMenu row label={`More actions for ${group.name}`} options={[...id ? [{ label: `Rename ${group.name}`, onSelect: () => onRenameCategory(id) }] : [], { label: 'Add a category', onSelect: onAddCategory }]}/>
  }
  const changesIn = (group: PlanGroup) => readOnly ? 0 : group.items.filter(item => lines.get(item.id)?.next).length
  const groupButton = (group: PlanGroup, sticky = false) => {
    const expanded = isOpen(group.key), total = pounds(sumOf(group.items)), count = current(group.items).length, changes = changesIn(group)
    const Icon = expanded ? ChevronDown : ChevronRight
    return <GroupedTableDisclosure groupKey={group.key} sticky={sticky} stickable={expanded && !mobilePresentation} expanded={expanded}
      label={[group.name, plural(count, 'item'), total, ...changes ? [plural(changes, 'change')] : []].join(', ')} onClick={() => toggleGroup(group)}>
      <span className="plan-group-line"><Icon className="chevron" {...contentIcon}/><span className="plan-group-name">{group.name} <span className="supporting">{count}</span></span>{!wide && <span className="plan-group-total">{total}</span>}</span>
    </GroupedTableDisclosure>
  }
  const groupHead = (group: PlanGroup, sticky = false) => { const menu = categoryMenu(group); return menu ? <span className="plan-group-head">{groupButton(group, sticky)}{menu}</span> : groupButton(group, sticky) }
  /** A wide group lines its figures up with the item columns. */
  const groupFigures = (group: PlanGroup, Cell: 'td' | 'div') => {
    const changes = changesIn(group)
    return <>
      <Cell className="plan-amount-cell plan-group-total">{pounds(sumOf(group.items))}</Cell>
      {nextColumn && <Cell className="plan-next-cell supporting">{changes > 0 && plural(changes, 'change')}</Cell>}
    </>
  }
  // A phone keeps its pinned rows to the page's own (PageLayout), so no group heading stays in view there.
  const tableGroups: GroupedTableGroup[] = banded && !mobilePresentation ? groups.map(group => ({ key: group.key, level: 0 })) : []
  const renderStickyGroup = (row: GroupedTableGroup) => {
    const group = groups.find(candidate => candidate.key === row.key)
    // Only an open group's heading stays in view; a closed one is a single row.
    if (!group || !isOpen(group.key)) return null
    return <div key={group.key} className={`grouped-table-sticky-band plan-sticky-band${wide ? ' is-desktop' : ''}`}
      onClick={event => { if (!(event.target as HTMLElement).closest('button')) toggleGroup(group) }}>
      <div className="plan-sticky-heading">{groupHead(group, true)}</div>{wide && groupFigures(group, 'div')}
    </div>
  }

  const nextWords = (next: ItemNext) => next.kind === 'stops' ? `Stops from ${near(next.from)}` : next.kind === 'starts' ? `Starts ${near(next.from)} at ${pounds(next.amountPence!)}` : `then ${pounds(next.amountPence!)} from ${near(next.from)}`
  const nextButton = (item: BudgetItem, next?: ItemNext) => {
    if (!next) return <button type="button" className="plan-next plan-next--none" aria-label={`Plan a later change to ${item.name}`} onClick={() => change(item, shiftItemMonth(month, 1))}>Plan a change</button>
    const words = nextWords(next), more = next.more ? `, +${next.more} later` : ''
    return <button type="button" className="plan-next" aria-label={`${item.name}: ${words}. Change`} onClick={() => change(item, next.from)}>{wide
      ? <>{next.kind === 'stops' ? 'Stops' : `${next.kind === 'starts' ? 'Starts, ' : ''}${pounds(next.amountPence!)}`}<span className="supporting">from {near(next.from)}{more}</span></>
      : `${words}${more}`}</button>
  }
  const itemRows = (item: BudgetItem) => {
    const { now, next } = lines.get(item.id) ?? { now: item }
    const editing = line?.id === item.id
    const category = labels.categoryName(item) ?? 'Uncategorised'
    // A destination's group, or a pot or direct-to-account view, already names it, so the line says the category instead.
    const sameDestination = !searchMode && (grouping === 'destination' || (!!planDestination && planDestination.kind !== 'account'))
    return <Fragment key={item.id}><tr className={`budget-v3-item${editing ? ' is-editing' : ''}`} onClick={event => { if (readOnly || (event.target as HTMLElement).closest('button,a,input,select,label,form')) return; open(item) }}>
      <th scope="row">
        {readOnly ? <span className="budget-v3-item-name is-static">{item.name}</span>
          : <button type="button" className="budget-v3-item-name" data-budget-item-id={item.id} onClick={() => open(item)}>{item.name}</button>}
        {!wide && !readOnly && next ? nextButton(item, next) : <span className="budget-v3-item-meta supporting">
          {item.frequency === 'annually' && <>{pounds(item.entryAmountPence)} a year<span aria-hidden="true"> · </span></>}
          <span className="visually-hidden">Funding: </span>{labels.fundingLabel(item)}<span aria-hidden="true"> · </span>{sameDestination
            ? <><span className="visually-hidden">Category: </span>{category}</>
            : <><span className="visually-hidden">Destination: </span>{labels.destinationLabel(item)}</>}</span>}
      </th>
      <td className="plan-amount-cell">{!now ? <span className="supporting">Not yet</span>
        : readOnly ? pounds(item.amountPence)
          : <button type="button" className="budget-v3-amount" aria-label={`Change ${item.name}, ${pounds(item.amountPence)} now`} aria-expanded={editing && line.from === month} onClick={() => change(item, month)}>{pounds(item.amountPence)}</button>}</td>
      {nextColumn && <td className="plan-next-cell">{nextButton(item, next)}</td>}
    </tr>{editing && <tr className="budget-v3-inline-row"><td colSpan={colSpan}>
      <PlanPriceLine key={line.from} document={document} setDocument={setDocument} item={item} now={month} from={line.from} onSaved={onPriceSaved} onClose={() => closeLine(item.id)}/>
    </td></tr>}</Fragment>
  }

  const toolbar = renderToolbar?.({ ...shown.length || empty ? { count: plural(current(shown).length, 'item'), total: pounds(sumOf(shown)) } : { count: 'Not in your plan' }, onGo: go })
  const addButton = add && !readOnly && <button type="button" className="plan-add-found" onClick={() => onAdd(add)}><Plus {...contentIcon}/>Add “{add}”</button>
  const foldAll = <button type="button" className="button button--quiet" onClick={() => { setLine(null); groups.forEach(group => setGroupOpen(group.key, !anyOpen)) }}>{anyOpen ? 'Collapse all' : 'Expand all'}</button>
  if (empty) return <>{toolbar}{empty}{addButton && <div className="plan-card card">{addButton}</div>}</>
  return <>{toolbar}<section ref={card} className="plan-card card" aria-label="Budget items">
    {shown.length > 0 && <GroupedTable
      wrapClassName={`budget-v3-table-wrap${wide ? ' is-wide' : ''}`} className="budget-v3-table"
      regionLabel="Plan table" caption={searchMode ? 'Matching budget items' : `Budget items by ${grouping}`}
      columns={[
        { key: 'item', label: 'Item', hiddenLabel: true, control: wide && banded ? foldAll : undefined },
        { key: 'amount', label: readOnly ? near(month) : 'Now', hiddenLabel: !wide },
        ...nextColumn ? [{ key: 'next', label: 'Next change' }] : [],
      ]}
      groups={tableGroups} renderStickyGroup={renderStickyGroup} focusFallback={focusFallback}>
      {groups.map(group => <Fragment key={group.key}>
        {banded && <GroupedTableBandRow group={{ key: group.key, level: 0 }} colSpan={wide ? 1 : colSpan} className={`plan-group${isOpen(group.key) ? ' is-open' : ''}`} dataGroup={grouping}
          cells={wide ? groupFigures(group, 'td') : undefined} onClick={() => toggleGroup(group)}>{groupHead(group)}</GroupedTableBandRow>}
        {isOpen(group.key) && group.items.map(itemRows)}
      </Fragment>)}
    </GroupedTable>}
    {addButton}
  </section></>
}
