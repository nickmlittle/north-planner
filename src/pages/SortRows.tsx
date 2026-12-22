import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { contentIcon, FieldError } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { suggestions } from '../domain/cardSorting'
import { destinationKey, monthOf, sameDestination, type CardTransaction } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { sortPots } from '../domain/sortPreview'
import { longDay } from '../formatting/date'
import { lastTimeSuggestion, type SortNames } from './sortDestinations'
import { cardOf, potEffect } from './sortText'
import { signedPounds } from './spendingFormat'
import { SurpriseControl } from './SurpriseControl'
import { useSurprises } from '../state/surprises'
import './SortRows.css'

/** How many likely pots show before More pots. */
const LIKELY = 4

/**
 * One transaction: its name and amount, a supporting line, and either one action at the row's edge (Sort) or the pot it's
 * in (Spending's record). The name opens the row and its target covers it; the action sits above that. While it's open,
 * `children` is the form under its lines. A purchase the other adult is keeping a surprise has no action and no form.
 */
export function TransactionRow({ document, transaction, person, why, date = longDay(transaction.date), amountPence = transaction.amountPence, pot, label, marked = false, action: rowAction, onOpen, children: rowForm }: {
  document: Pick<BudgetDocument, 'household'>
  transaction: CardTransaction
  person: string
  /** Why North suggests or placed it, after the date and the card. */
  why?: string
  /** The day in words, when it needs its year. */
  date?: string
  amountPence?: number
  /** The record's pot cell, and a split's lines under the row. */
  pot?: { text: string; todo?: boolean; lines?: Array<{ name: string; pence: number }> }
  /** Everything the row says, for the button that opens it. Sort's action describes itself with the name instead. */
  label?: string
  /** A link brought you to this row. */
  marked?: boolean
  action?: { label: string; quiet?: boolean; onClick: () => void }
  onOpen?: () => void
  children?: ReactNode
}) {
  const id = useId()
  const hidden = useSurprises()?.hidden.has(transaction.id)
  const action = hidden ? undefined : rowAction, children = hidden ? undefined : rowForm
  return <li className={`txn${children ? ' txn--open' : ''}${marked ? ' txn--marked' : ''}`}>
    <p className="txn__name" id={id}>{children || !onOpen ? transaction.description : <button type="button" aria-label={label} data-sort-row={action ? undefined : transaction.id} onClick={onOpen}>{transaction.description}</button>}</p>
    <p className="txn__amount">{signedPounds(amountPence)}</p>
    <p className="txn__meta supporting">{[date, cardOf(document, transaction, person), why].filter(Boolean).join(' · ')}</p>
    {pot && <p className={`txn__pot${pot.todo ? ' txn__pot--todo' : ''}`}>{pot.text}</p>}
    {!!pot?.lines?.length && <ul className="txn__split supporting" aria-label={`${transaction.description} split`}>{pot.lines.map((line, index) => <li key={index}><span>{line.name}</span><span>{signedPounds(line.pence)}</span></li>)}</ul>}
    {children ?? (action && <button type="button" className={`button ${action.quiet ? 'button--quiet' : 'button--outline button--small'} txn__action`} data-sort-row={transaction.id} aria-describedby={id} onClick={action.onClick}>{action.label}</button>)}
  </li>
}

/**
 * Choosing a pot, under the row: the likely pots, then the rest by owner behind More pots. Choosing is a preview the pots
 * beside it show; only the filled button places the row. Escape and Cancel close it. On a shared budget the purchaser's
 * own purchase has Keep this a surprise under the pots, which acts at once and leaves the row as it is.
 */
function PotForm({ document, transaction, names, today, chosen, current, effect, kept, more, onChoose, onPlace, onSplit, onMore, onCancel }: {
  document: BudgetDocument
  transaction: CardTransaction
  names: SortNames
  today: string
  chosen?: BudgetDestination
  /** Where the row is now, when it's being changed. */
  current?: BudgetDestination
  /** What the chosen pot does, in words, where the pots aren't beside the row. */
  effect?: string
  /** Why it wasn’t placed. */
  kept?: string
  /** The link that opens the full panel: "Ask or make a rule". */
  more: string
  onChoose: (destination: BudgetDestination) => void
  onPlace: (destination: BudgetDestination) => void
  onSplit: () => void
  onMore: () => void
  onCancel: () => void
}) {
  const form = useRef<HTMLFormElement>(null)
  const group = useId()
  // The likely pots stay as they were when the row opened: choosing one further down never reorders them.
  const lead = current ?? lastTimeSuggestion(document, transaction)
  const likely = [...lead ? [lead] : [], ...suggestions(document, transaction).map(row => row.destination)]
    .filter((destination, index, all) => all.findIndex(other => sameDestination(other, destination)) === index).slice(0, LIKELY).map(names.option)
  const shown = new Set(likely.map(option => option.value))
  const rest = names.groups.map(owner => ({ ...owner, options: owner.options.filter(option => !shown.has(option.value)) })).filter(owner => owner.options.length)
  useEffect(() => {
    const radios = [...form.current?.querySelectorAll<HTMLInputElement>('input[type=radio]') ?? []]
    ;(radios.find(radio => radio.checked) ?? radios[0])?.focus()
  }, [])
  const unchanged = !chosen || sameDestination(chosen, current)
  const option = ({ value, label, destination }: { value: string; label: string; destination: BudgetDestination }) => <label key={value} className="pot-option">
    <input type="radio" name={group} value={value} checked={!!chosen && destinationKey(chosen) === value} onChange={() => onChoose(destination)}/>
    <span>{label}</span><Check className="pot-option__tick" {...contentIcon}/>
  </label>
  return <form ref={form} className="sort-panel" aria-label={`Place ${transaction.description}`}
    onSubmit={event => { event.preventDefault(); if (chosen && !unchanged) onPlace(chosen) }}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCancel() } }}>
    <fieldset className="pot-options"><legend className="visually-hidden">Place {transaction.description} in</legend>{likely.map(option)}</fieldset>
    <details className="more-pots">
      <summary className="button button--quiet">More pots<ChevronRight className="chevron" {...contentIcon}/></summary>
      {rest.map(owner => <fieldset key={owner.owner} className="pot-options"><legend className="pot-group">{owner.label}</legend>{owner.options.map(option)}</fieldset>)}
      <div className="more-pots__links">
        <button type="button" className="button button--quiet" onClick={onSplit}>Split across pots<ChevronRight className="chevron" {...contentIcon}/></button>
        <button type="button" className="button button--quiet" onClick={onMore}>{more}<ChevronRight className="chevron" {...contentIcon}/></button>
      </div>
    </details>
    <SurpriseControl document={document} transaction={transaction} today={today}/>
    <div className="sort-panel__commit">
      {kept && <FieldError alert>{kept}</FieldError>}
      {effect && <p className="sort-panel__effect">{effect}</p>}
      <div className="sort-panel__actions">
        <button type="submit" className="button button--primary" disabled={unchanged}>{chosen ? `Place in ${names.name(chosen)}` : 'Place in a pot'}</button>
        <button type="button" className="button button--quiet" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  </form>
}

/** The form under an open row: choosing a pot for it, with what the choice would do to that pot. */
export function RowForm({ document, transaction, names, person, today, stale, chosen, onChoose, ...actions }: {
  document: BudgetDocument
  transaction: CardTransaction
  names: SortNames
  person: string
  today: string
  /** Spending is missing, so what's left is a ceiling. */
  stale: boolean
  chosen?: BudgetDestination
  kept?: string
  onChoose: (destination: BudgetDestination) => void
  onPlace: (destination: BudgetDestination) => void
  onSplit: () => void
  onMore: () => void
  onCancel: () => void
}) {
  const current = transaction.sort?.lines[0]?.destination
  const effect = chosen?.kind === 'pot' && !sameDestination(chosen, current)
    ? sortPots(document, { placements: [{ id: transaction.id, destination: chosen }], person, today }).find(pot => pot.potId === chosen.potId && pot.month === monthOf(transaction.date)) : undefined
  return <PotForm document={document} transaction={transaction} names={names} today={today} chosen={chosen} current={current} effect={effect && potEffect(effect, names.name(chosen!), stale)}
    more={!transaction.sort ? 'Ask or make a rule' : transaction.sort.ruleId ? 'Change the rule' : 'Make a rule'} onChoose={onChoose} {...actions}/>
}
