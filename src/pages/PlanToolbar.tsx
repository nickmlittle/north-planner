import type { Ref, RefObject } from 'react'
import { ArrowLeft, Search, X } from 'lucide-react'
import { contentIcon, PageFind, Segmented, usePhoneLayout } from '../components/ui'
import { ownerAccountsLabel, type PlanGrouping } from './planRows'

type Props = {
  query: string
  onQueryChange: (value: string) => void
  /** Called before the box takes focus, so clearing it can restore the browse position. */
  onSearchStart: () => void
  /** Return: change the first match's price, or add what was typed. */
  onGo: () => void
  inputRef: RefObject<HTMLInputElement | null>
  /** Whose accounts the list is narrowed to, by Show someone's items; "All" for everyone's. */
  owner: string
  onOwnerChange: (value: string) => void
  /** Category or destination groups, on a wide screen. */
  grouping?: { value: PlanGrouping; onChange: (value: PlanGrouping) => void }
  /** What's showing: "19 items" and "£3,608.24", or that there's nothing. */
  count: string
  total?: string
  /** Arrived from Payday's "26 items ›": a removable chip and a way back. */
  destination?: { label: string; onClear?: () => void; onBack?: () => void; backLabel: string }
  /** Focused on arrival with a destination. */
  destinationRef?: Ref<HTMLDivElement>
}

/** The items' heading, with how many are showing and what they come to, then one box that finds an item or adds it. */
export function PlanToolbar({ query, onQueryChange, onSearchStart, onGo, inputRef, owner, onOwnerChange, grouping, count, total, destination, destinationRef }: Props) {
  const phone = usePhoneLayout()
  const chip = (label: string, name: string, onRemove: () => void) => <button key={name} type="button" className="button button--outline button--small" aria-label={name} onClick={onRemove}>{label}<X {...contentIcon}/></button>
  const clearSearch = () => { onQueryChange(''); window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true })) }
  const on = owner !== 'All' && <div className="find__on" role="group" aria-label="Filters on">{chip(ownerAccountsLabel(owner), `Remove filter: ${ownerAccountsLabel(owner)}`, () => onOwnerChange('All'))}</div>
  return <>
    {destination && <div ref={destinationRef} className="plan-destination" role="region" aria-label="Plan destination filter" tabIndex={-1}>
      {destination.onBack && <button type="button" className="button button--quiet" onClick={destination.onBack}><ArrowLeft {...contentIcon}/>{destination.backLabel}</button>}
      {destination.onClear ? chip(destination.label, 'Clear destination filter', destination.onClear) : <p className="note">{destination.label}</p>}
    </div>}
    {phone ? <h2 className="visually-hidden" id="plan-items">{count}</h2> : <div className="section-head">
      <h2 className="section-title" id="plan-items">{count}</h2>
      <p className="month-figure" role="status"><span className="visually-hidden">{count}{total && ', '}</span>{total && `${total} a month`}</p>
    </div>}
    <PageFind className={grouping ? '' : 'find--alone'} query={[query.trim(), owner !== 'All' && owner].filter(Boolean).join('\n')} chips={on}>
      <div className="find__field">
        <label className="find__label"><Search {...contentIcon}/><span className="visually-hidden">Find or add an item</span><input ref={inputRef} type="search" enterKeyHint="go" autoComplete="off" value={query} placeholder="Find or add an item" onPointerDownCapture={onSearchStart} onFocus={onSearchStart} onChange={event => onQueryChange(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); onGo() }
          if (event.key === 'Escape' && query) { event.preventDefault(); event.stopPropagation(); onQueryChange('') }
        }}/></label>
        {query && <button type="button" className="button button--quiet button--icon" aria-label="Clear search" onClick={clearSearch}><X {...contentIcon}/></button>}
      </div>
      {grouping && <Segmented label="Group items by" value={grouping.value} onChange={value => { if (value !== grouping.value) grouping.onChange(value as PlanGrouping) }} options={[{ value: 'category', label: 'Category' }, { value: 'destination', label: 'Destination' }]}/>}
    </PageFind>
    {/* A phone's title row has the month's answer, so how many and how much show only for part of the list. */}
    {phone && <p role="status" className={query.trim() || on || destination ? 'plan-found supporting' : 'visually-hidden'}>{[count, total && `${total} a month`].filter(Boolean).join(' · ')}</p>}
  </>
}
