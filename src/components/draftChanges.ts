import type { BudgetDocument } from '../domain/budgetDocument'
import { itemVersions } from '../domain/datedItems'
import { budgetDateMarkers, resolveBudget } from '../domain/monthlyBudget'
import { copiesFromItems } from '../domain/monthlyCopies'
import { HOUSEHOLD } from '../domain/personTransfers'
import { sameValue as same } from '../domain/undo'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'

/** One thing a draft did to the budget it started from. */
export type DraftChange = { kind: 'Added' | 'Removed' | 'Changed'; label: string; detail?: string }
export type DraftSection = { title: string; changes: DraftChange[] }

type Row = Record<string, unknown>
type Names = Map<string, string>

const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)

const fieldLabels: Record<string, string> = {
  entryAmountPence: 'Amount', amountPence: 'Amount', baseAmountPence: 'Take-home pay', categoryId: 'Category', destination: 'Goes to',
  funding: 'Split', singleFunderId: 'Paid by', customShares: 'Shares', frequency: 'How often', sort: 'Sorted', waiting: 'Waiting',
  ownerPersonIds: 'Owners', accountId: 'Account', provider: 'Bank', changes: 'Changes by month', surplusDestination: 'Spare goes to',
  landsInAccountId: 'Paid into', mode: 'Keeps', imports: 'Imports', moves: 'Moves to the Amex pot', statements: 'Statements', varies: 'Pay varies', leftPence: 'Left to save', eachPence: 'Each payday', short: 'Less than North had',
}
function fieldLabel(key: string) {
  const words = fieldLabels[key] ?? key.replace(/(Pence|Ids?)$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
const words: Record<string, string> = {
  monthly: 'Monthly', annually: 'Yearly', proportional: 'By income', equal: 'Equally', custom: 'Custom', single: 'One person', fixed: 'Fixed amounts',
  'all-income': 'All income', 'live-on': 'A set amount', 'direct-debit': 'Direct debit', card: 'Card', discuss: 'Talk it through',
}
/** Fields that hold an adult's ID. An account or pot can share it, so these look for the person first. */
const personKeys = new Set(['by', 'personId', 'singleFunderId', 'ownerPersonIds'])
const wordKeys = new Set(['funding', 'frequency', 'mode', 'paidBy', 'kind', 'on'])
/** When something was done says nothing about what changed, nor do the bills a check had already allowed for. */
const stamps = new Set(['alreadyOut', 'id', 'at', 'importedAt', 'checkedAt', 'savedAt'])

const dayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
function scalar(value: string, key: string, names: Names) {
  const named = personKeys.has(key) && names.get(`person:${value}`) || names.get(value)
  if (named) return named
  if (wordKeys.has(key) && words[value]) return words[value]
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return formatMonth(value)
  if (/^\d{4}-\d{2}-\d{2}($|T)/.test(value) && !Number.isNaN(Date.parse(value))) return dayFormat.format(new Date(value))
  return value
}

/** A saved value in the words a screen would use. */
function format(value: unknown, key: string, names: Names): string {
  if (value === undefined || value === null || value === '') return 'none'
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (typeof value === 'number') return /pence$/i.test(key) ? formatGBP(value / 100) : key === 'percent' ? `${value}%` : String(value)
  if (typeof value === 'string') return scalar(value, key, names)
  if (Array.isArray(value)) return value.length ? value.map(row => format(row, key, names)).join('; ') : 'none'
  const entries = Object.entries(value as Row).filter(([field]) => !stamps.has(field))
  return entries.map(([field, inner]) => {
    // A destination, person or amount speaks for itself; a record keyed by ID is named by what it points at.
    if (field === 'kind' && ('potId' in (value as Row) || 'accountId' in (value as Row))) return ''
    // The month a price goes up only says which rise the date beside it is for.
    if (field === 'rise' && 'date' in (value as Row)) return ''
    if (field === 'date' && 'rise' in (value as Row)) return format(inner, field, names)
    if (['potId', 'accountId', 'personId', 'destination', 'amountPence', 'pence', 'lines', 'on', 'rise'].includes(field)) return format(inner, field, names)
    return `${names.get(field) ?? (/^\d{4}-/.test(field) ? scalar(field, '', names) : fieldLabel(field))} ${format(inner, field, names)}`
  }).filter(Boolean).join(', ') || 'none'
}

/** Every ID either version knows, so a removed pot or person still has its name. */
function namesIn(documents: BudgetDocument[]): Names {
  const names: Names = new Map([[HOUSEHOLD, 'Household']])
  for (const { household, budget, card } of documents) {
    const items = budget.items.flatMap(itemVersions)
    for (const row of [...household.adults, ...budget.accounts, ...budget.pots, ...budget.categories, ...items, ...budget.incomeSources, ...card?.cards ?? []]) if (row.name) names.set(row.id, row.name)
    for (const adult of household.adults) if (adult.name) names.set(`person:${adult.id}`, adult.name)
    for (const rule of card?.rules ?? []) names.set(rule.id, `Rule “${rule.contains}”`)
    for (const row of card?.transactions ?? []) names.set(row.id, `${row.description}, ${scalar(row.date, '', names)}`)
  }
  return names
}

/** The fields that differ, each as "Amount £10.00 → £12.00". */
function fieldChanges(before: Row, after: Row, names: Names) {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key => !stamps.has(key) && !same(before[key], after[key]))
  // An item's monthly figure follows the amount typed for it.
  const shown = keys.includes('entryAmountPence') ? keys.filter(key => key !== 'amountPence') : keys
  return shown.map(key => shown.length === 1 && key === 'sort'
    ? `Sorted ${format((before[key] as Row | undefined)?.lines, key, names)} → ${format((after[key] as Row | undefined)?.lines, key, names)}`
    : `${fieldLabel(key)} ${format(before[key], key, names)} → ${format(after[key], key, names)}`).join('; ')
}

/** What an added or removed row was: its amount and where it went, or failing that all it said. */
function summary(row: unknown, names: Names) {
  if (!isRow(row)) return format(row, '', names)
  const amount = row.entryAmountPence ?? row.amountPence ?? row.baseAmountPence
  if (typeof amount === 'number') {
    return [formatGBP(amount / 100), row.destination ? format(row.destination, 'destination', names) : ''].filter(Boolean).join(' · ')
  }
  const rest = Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'name' && !stamps.has(key)))
  return Object.keys(rest).length ? format(rest, '', names) : undefined
}

function entryChanges(before: Map<string, unknown>, after: Map<string, unknown>, label: (key: string) => string, names: Names): DraftChange[] {
  return [...new Set([...before.keys(), ...after.keys()])].flatMap((key): DraftChange[] => {
    const was = before.get(key), is = after.get(key)
    if (same(was, is)) return []
    if (was === undefined) return [{ kind: 'Added', label: label(key), detail: summary(is, names) }]
    if (is === undefined) return [{ kind: 'Removed', label: label(key), detail: summary(was, names) }]
    const detail = isRow(was) && isRow(is) ? fieldChanges(was, is, names) : `${format(was, '', names)} → ${format(is, '', names)}`
    return detail ? [{ kind: 'Changed', label: label(key), detail }] : []
  })
}

const byId = (rows: readonly object[] = [], id = 'id') => new Map(rows.map(row => [(row as Row)[id] as string, row as unknown]))
const rowChanges = (before: readonly object[] | undefined, after: readonly object[] | undefined, names: Names, id = 'id') =>
  entryChanges(byId(before, id), byId(after, id), key => names.get(key) ?? key, names)

/** Any other part of the document: by row or by key, so nothing a draft changed is left out. */
function otherChanges(before: unknown, after: unknown, label: string, names: Names): DraftChange[] {
  if (same(before, after)) return []
  const rows = [before, after].every(value => value === undefined || Array.isArray(value) && value.every(row => isRow(row) && typeof row.id === 'string'))
  if (rows) return rowChanges(before as object[] | undefined, after as object[] | undefined, names)
  if ([before, after].every(value => value === undefined || isRow(value))) {
    return entryChanges(new Map(Object.entries((before ?? {}) as Row)), new Map(Object.entries((after ?? {}) as Row)), key => names.get(key) ?? fieldLabel(key), names)
  }
  return [{ kind: 'Changed', label, detail: `${format(before, '', names)} → ${format(after, '', names)}` }]
}

function tickChanges(before: BudgetDocument['ticks'], after: BudgetDocument['ticks'], names: Names): DraftSection[] {
  const step = (key: string) => {
    const [person = '', , ...target] = key.split(':')
    // Pay above or below a set amount: `extra` and which way it went come before the pot or account.
    const to = target.join(':').replace(/^extra:\w+:/, '')
    return `${names.get(person) ?? person} · ${target[1] === 'back' ? 'back from ' : ''}${names.get(to) ?? to}`
  }
  const months = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].sort()
  return months.map(month => ({
    title: `Payday ticks · ${formatMonth(month)}`,
    changes: [...new Set([...Object.keys(before?.[month] ?? {}), ...Object.keys(after?.[month] ?? {})])].flatMap((key): DraftChange[] => {
      const was = before?.[month]?.[key], is = after?.[month]?.[key]
      const pounds = (pence: number) => formatGBP(pence / 100)
      if (same(was, is)) return []
      if (!was) return [{ kind: 'Added', label: step(key), detail: `Ticked at ${pounds(is!.amountPence)}` }]
      if (!is) return [{ kind: 'Removed', label: step(key), detail: `Ticked at ${pounds(was.amountPence)}` }]
      return [{ kind: 'Changed', label: step(key), detail: was.amountPence === is.amountPence ? 'Ticked again' : `${pounds(was.amountPence)} → ${pounds(is.amountPence)}` }]
    }),
  }))
}

/** A draft's own changes against the budget it started from, by the part of North they belong to. */
export function draftChanges(base: BudgetDocument, draft: BudgetDocument): DraftSection[] {
  const names = namesIn([base, draft])
  const was = base.budget, is = draft.budget
  const sections: DraftSection[] = []
  const add = (title: string, changes: DraftChange[]) => { if (changes.length) sections.push({ title, changes }) }

  add('Household', [
    ...base.household.name === draft.household.name ? [] : [{ kind: 'Changed' as const, label: 'Household', detail: `Name ${base.household.name} → ${draft.household.name}` }],
    ...rowChanges(base.household.adults, draft.household.adults, names),
  ])
  const always = (budget: typeof was) => copiesFromItems(budget.items).importedBaseline
  let running = rowChanges(always(was), always(is), names)
  add('Plan · earlier items', running)
  // Each change once, in the month it's from: it's still there in the later months where something else changes.
  for (const month of [...new Set([...budgetDateMarkers(was), ...budgetDateMarkers(is)])].sort()) {
    const now = rowChanges(resolveBudget(was, month).items, resolveBudget(is, month).items, names)
    add(`Plan · ${formatMonth(month)}`, now.filter(change => !running.some(earlier => same(earlier, change))))
    running = now
  }
  add('Income', [
    ...rowChanges(was.incomeSources, is.incomeSources, names),
    ...rowChanges(was.incomePolicies, is.incomePolicies, names, 'personId'),
  ])
  add('Accounts & pots', [...rowChanges(was.accounts, is.accounts, names), ...rowChanges(was.pots, is.pots, names)])
  add('Categories', rowChanges(was.categories, is.categories, names))
  for (const { title, changes } of tickChanges(base.ticks, draft.ticks, names)) add(title, changes)

  const cardTitles: Record<string, string> = { transactions: 'Spending', rules: 'Sorting rules', cards: 'Cards' }
  for (const key of new Set([...Object.keys(base.card ?? {}), ...Object.keys(draft.card ?? {})])) {
    const part = (document: BudgetDocument) => (document.card as Row | undefined)?.[key]
    add(cardTitles[key] ?? `Spending · ${fieldLabel(key)}`, otherChanges(part(base), part(draft), fieldLabel(key), names))
  }
  const handled = new Set(['version', 'household', 'budget', 'ticks', 'card'])
  for (const key of new Set([...Object.keys(base), ...Object.keys(draft)])) {
    if (handled.has(key)) continue
    add(fieldLabel(key), otherChanges((base as unknown as Row)[key], (draft as unknown as Row)[key], fieldLabel(key), names))
  }
  return sections
}
