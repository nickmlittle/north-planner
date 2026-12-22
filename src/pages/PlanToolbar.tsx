import { useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import { ArrowLeft, Search, SlidersHorizontal, X } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { contentIcon, PageFind, Segmented, Sheet, usePhoneLayout } from '../components/ui'
import { ownerAccountsLabel, type PlanGrouping } from './planRows'

type Props = {
  query: string
  onQueryChange: (value: string) => void
  /** Called before the search box takes focus, so clearing the search can restore the browse position. */
  onSearchStart: () => void
  inputRef: RefObject<HTMLInputElement | null>
  /** Search and Filter appear once the month has enough items to need them. */
  showFilters: boolean
  owner: string
  onOwnerChange: (value: string) => void
  ownerOrder: string[]
  category: string
  onCategoryChange: (value: string) => void
  categories: BudgetDocument['budget']['categories']
  /** Category | Destination bands; absent while searching. */
  grouping?: { value: PlanGrouping; onChange: (value: PlanGrouping) => void }
  /** What's showing: "19 items" and "£3,608.24". */
  count: string
  total: string
  /** Expand all / Collapse all; absent when there are no bands. */
  expand?: { anyOpen: boolean; toggle: () => void }
  /** Arrived from Month's "26 items ›": a removable chip and a way back. */
  destination?: { label: string; onClear?: () => void; onBack?: () => void; backLabel: string }
  /** Focused on arrival with a destination. */
  destinationRef?: Ref<HTMLDivElement>
  /** Phones: the Filter sheet also holds the grouping switch and Expand all. */
  compact?: boolean
}

/**
 * The items' heading, with how many are showing and what they come to, then search, Filter (Owner, Category) with a chip for
 * each one that's on, and how the list is arranged.
 */
export function PlanToolbar({ query, onQueryChange, onSearchStart, inputRef, showFilters, owner, onOwnerChange, ownerOrder, category, onCategoryChange, categories, grouping, count, total, expand, destination, destinationRef, compact = false }: Props) {
  const phone = usePhoneLayout()
  const [sheetOpen, setSheetOpen] = useState(false)
  const filterButton = useRef<HTMLButtonElement>(null)
  const activeCount = (owner !== 'All' ? 1 : 0) + (category !== 'All' ? 1 : 0)
  const clearFilters = () => { onOwnerChange('All'); onCategoryChange('All') }
  const categoryName = categories.find(row => row.id === category)?.name ?? 'Category'
  const switcher = grouping && <Segmented label="Group items by" value={grouping.value} onChange={value => { if (value !== grouping.value) grouping.onChange(value as PlanGrouping) }} options={[{ value: 'category', label: 'Category' }, { value: 'destination', label: 'Destination' }]}/>
  const chip = (label: string, name: string, onRemove: () => void) => <button key={name} type="button" className="button button--outline button--small" aria-label={name} onClick={onRemove}>{label}<X {...contentIcon}/></button>
  const chips: ReactNode[] = [
    ...owner !== 'All' ? [chip(ownerAccountsLabel(owner), `Remove filter: ${ownerAccountsLabel(owner)}`, () => onOwnerChange('All'))] : [],
    ...category !== 'All' ? [chip(categoryName, `Remove filter: ${categoryName}`, () => onCategoryChange('All'))] : [],
  ]
  const clearSearch = () => { onQueryChange(''); window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true })) }
  const filterLabel = activeCount ? `Filter · ${activeCount}` : 'Filter'
  const filter = <button ref={filterButton} type="button" className="button button--outline" aria-haspopup="dialog" aria-expanded={sheetOpen} onClick={() => setSheetOpen(true)}><SlidersHorizontal {...contentIcon}/>{filterLabel}</button>
  const on = chips.length > 0 && <div className="find__on" role="group" aria-label="Filters on">{chips}</div>

  return <>
    {destination && <div ref={destinationRef} className="plan-destination" role="region" aria-label="Plan destination filter" tabIndex={-1}>
      {destination.onBack && <button type="button" className="button button--quiet" onClick={destination.onBack}><ArrowLeft {...contentIcon}/>{destination.backLabel}</button>}
      {destination.onClear ? chip(destination.label, 'Clear destination filter', destination.onClear) : <p className="note">{destination.label}</p>}
    </div>}
    {phone ? <h2 className="visually-hidden" id="plan-items">{count}</h2> : <div className="section-head">
      <h2 className="section-title" id="plan-items">{count}</h2>
      <p className="month-figure" role="status"><span className="visually-hidden">{count}, </span>{total} a month</p>
    </div>}
    {showFilters ? <PageFind query={[query.trim(), owner !== 'All' && owner, category !== 'All' && category].filter(Boolean).join('\n')} chips={on}>
      <div className="find__field">
        <label className="find__label"><Search {...contentIcon}/><span className="visually-hidden">Search items</span><input ref={inputRef} type="search" value={query} placeholder="Search" onPointerDownCapture={onSearchStart} onFocus={onSearchStart} onChange={event => onQueryChange(event.target.value)} onKeyDown={event => { if (event.key === 'Escape' && query) { event.preventDefault(); event.stopPropagation(); onQueryChange('') } }}/></label>
        {query && <button type="button" className="button button--quiet button--icon" aria-label="Clear search" onClick={clearSearch}><X {...contentIcon}/></button>}
      </div>
      {filter}
    </PageFind> : compact && <div className="find find--alone">{filter}</div>}
    {/* A phone's title row has the month's answer, so how many and how much show only for part of the list. */}
    {phone && <p role="status" className={query.trim() || activeCount || destination ? 'plan-found supporting' : 'visually-hidden'}>{count} · {total} a month</p>}
    {!compact && (switcher || expand) && <div className="plan-arrange">
      {switcher}
      {expand && <button type="button" className="button button--quiet" onClick={expand.toggle}>{expand.anyOpen ? 'Collapse all' : 'Expand all'}</button>}
    </div>}
    {sheetOpen && <Sheet title="Filter" size="sm" className="north-foundation plan-sheet" onClose={() => setSheetOpen(false)} returnFocusTo={() => filterButton.current} footer={<>
      <button type="button" className="button button--quiet" disabled={!activeCount} onClick={clearFilters}>Clear filters</button>
      <button type="button" className="button button--primary" onClick={() => setSheetOpen(false)}>Done</button>
    </>}>
      <div className="spending-form">
        {showFilters && <>
          <label className="spending-field">Owner<select value={owner} onChange={event => onOwnerChange(event.target.value)} data-autofocus>
            <option>All</option>
            {ownerOrder.filter(name => name !== 'Needs owner').map(name => <option key={name}>{name}</option>)}
            {ownerOrder.includes('Needs owner') && <option>Needs owner</option>}
          </select></label>
          <label className="spending-field">Category<select value={category} onChange={event => onCategoryChange(event.target.value)}>
            <option value="All">All</option>
            {categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></label>
        </>}
        {compact && switcher && <div className="spending-field"><span aria-hidden="true">Group by</span>{switcher}</div>}
        {compact && expand && <button type="button" className="button button--quiet form-start" onClick={() => { expand.toggle(); setSheetOpen(false) }}>{expand.anyOpen ? 'Collapse all' : 'Expand all'}</button>}
      </div>
    </Sheet>}
  </>
}
