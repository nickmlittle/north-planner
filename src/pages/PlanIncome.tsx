import { useId, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { Plus } from 'lucide-react'
import { EmptyState, ListRow, Sheet } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { addIncomeSource, incomeEditScope, resolveIncomeSources, updateIncomeAtMonth, type ResolvedIncomeSource } from '../domain/monthlyBudget'
import { incomeImpact, type PlanFit } from '../domain/sectionsModel'
import { formatEditScope, formatMonth } from '../formatting/month'
import { formatGBP } from '../formatting/money'
import { shortAccountLabels } from './budgetLabels'
import { incomeLine } from './planRows'
import { ordinal } from './cardLabels'
import './settings/settings.css'
import './PlanIncome.css'

type IncomeType = 'employment' | 'additional'
type Payday = { day: number; ifNotWorkingDay: 'previous' | 'next' }

const pence = (value: string) => Math.max(0, Math.round(Number(value.replace(/[£,\s]/g, '') || 0) * 100))
/** "4,000.00": grouped, two places; the field's £ comes from .budget-money-field. */
const amountText = (amountPence: number) => (amountPence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const typeLabel = (type: IncomeType) => type === 'employment' ? 'Salary' : 'Other income'
/** "paid on the 28th (or the working day before)". */
const paydayText = (payday: Payday) => `paid on the ${ordinal(payday.day)} (or the ${payday.ifNotWorkingDay === 'previous' ? 'working day before' : 'next working day'})`

/** Edit one source for the month: its amount (month-scoped, with the scope line) and, for salary, its payday and where it lands (every month). */
function SourceForm({ document, source, month, formId, accounts, onSave }: { document: BudgetDocument; source: ResolvedIncomeSource; month: string; formId: string; accounts: Array<{ id: string; label: string }>; onSave: (amountPence: number | null, payday: Payday | null | undefined, landsIn: string | null | undefined) => void }) {
  const [amount, setAmount] = useState(amountText(source.amountPence))
  const known = !!source.landsInAccountId && accounts.some(account => account.id === source.landsInAccountId)
  const [landsIn, setLandsIn] = useState(known ? source.landsInAccountId! : '')
  const [day, setDay] = useState(source.payday ? String(source.payday.day) : '')
  const [rule, setRule] = useState<'previous' | 'next'>(source.payday?.ifNotWorkingDay ?? 'previous')
  const scopeId = useId()
  const save = (event: FormEvent) => {
    event.preventDefault()
    const typed = Number(day)
    // An empty day removes the payday; an invalid one leaves it as it was.
    const payday = source.type !== 'employment' ? undefined : !day.trim() ? null : Number.isInteger(typed) && typed >= 1 && typed <= 31 ? { day: typed, ifNotWorkingDay: rule } : undefined
    onSave(pence(amount) === source.amountPence ? null : pence(amount), payday, source.type !== 'employment' ? undefined : landsIn || null)
  }
  return <form id={formId} className="settings-form" aria-label={`Edit ${source.name}`} onSubmit={save}>
    <label>Amount in {formatMonth(month)}<span className="budget-money-field"><input data-autofocus inputMode="decimal" aria-describedby={scopeId} value={amount} onChange={event => setAmount(event.target.value)}/></span></label>
    <p id={scopeId} className="settings-form-note">Changes apply: {formatEditScope(incomeEditScope(source, month))}. £0 stops a source.</p>
    {pence(amount) !== source.amountPence && <IncomeImpactLines document={document} month={month} sourceId={source.id} amountPence={pence(amount)}/>}
    {source.type === 'employment' && <fieldset className="settings-form-pair"><legend>Payday, every month</legend>
      <label>Paid on day<input inputMode="numeric" value={day} placeholder="28" onChange={event => setDay(event.target.value)}/></label>
      <label>On a weekend or bank holiday<select value={rule} onChange={event => setRule(event.target.value as 'previous' | 'next')}><option value="previous">The working day before</option><option value="next">The next working day</option></select></label>
    </fieldset>}
    {source.type === 'employment' && <label>Pay lands in<select value={landsIn} onChange={event => setLandsIn(event.target.value)}><option value="">Not set</option>{accounts.map(account => <option key={account.id} value={account.id}>{account.label}</option>)}</select></label>}
    {source.type === 'employment' && <p className="settings-form-note">Payday steps then read from this account (“Starling Ada → Monzo Joint”), and money already here isn’t a step. Every month.</p>}
  </form>
}

/** Add a recurring source from this month on. */
function AddSourceForm({ document, month, formId, onSave }: { document: BudgetDocument; month: string; formId: string; onSave: (source: { personId: string; name: string; type: IncomeType; baseAmountPence: number }) => void }) {
  const adults = document.household.adults
  const [person, setPerson] = useState(adults[0]?.id ?? '')
  const [name, setName] = useState('')
  const [type, setType] = useState<IncomeType>('employment')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim() || !person) { setError('Enter a name for this income.'); return }
    onSave({ personId: person, name: name.trim(), type, baseAmountPence: pence(amount) })
  }
  return <form id={formId} className="settings-form" aria-label="Add income source" onSubmit={save} noValidate>
    <p className="settings-form-note">New income applies: {formatEditScope({ fromMonth: month, throughMonth: null })}.</p>
    <label>Person<select data-autofocus value={person} onChange={event => setPerson(event.target.value)}>{adults.map(adult => <option key={adult.id} value={adult.id}>{adult.name}</option>)}</select></label>
    <label>Source name<input value={name} onChange={event => { setName(event.target.value); setError('') }} placeholder="Parents" aria-invalid={!!error || undefined}/></label>
    <label>Type<select value={type} onChange={event => setType(event.target.value as IncomeType)}><option value="employment">Salary (sets the split)</option><option value="additional">Other income</option></select></label>
    <label>Monthly amount<span className="budget-money-field"><input inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)}/></span></label>
    {error && <p className="input-error" role="alert">{error}</p>}
  </form>
}

const pounds = (pence: number) => formatGBP(pence / 100)
const fitText = (spare: number) => spare < 0 ? `${pounds(-spare)} over` : `${pounds(spare)} to spare`
const percentText = (share: number) => `${(share * 100).toFixed(2)}%`
const signed = (pence: number) => `${pence < 0 ? '−' : '+'}${pounds(Math.abs(pence))}`
const householdSpare = (fit: PlanFit) => fit.fits ? fit.spare : -fit.over

/**
 * What an income edit does to the month, before saving (§1.6 row 5): the household's spare, each person's, and how
 * the items split by income re-split between them (§3 example 10).
 */
function IncomeImpactLines({ document, month, sourceId, amountPence }: { document: BudgetDocument; month: string; sourceId: string; amountPence: number }) {
  const impact = incomeImpact(document, month, sourceId, amountPence)
  const name = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  const before = new Map(impact.before.perPerson.map(row => [row.person, row.spare]))
  const resplit = impact.joint.people.filter(row => row.afterPence !== row.beforePence)
  return <section className="plan-income-impact" aria-label="What this changes">
    <p>From <span>{formatMonth(month).split(' ')[0]}</span> · {fitText(householdSpare(impact.before))} → <strong className={impact.after.fits ? undefined : 'is-over'}>{fitText(householdSpare(impact.after))}</strong></p>
    {impact.after.perPerson.length > 1 && <ul>{impact.after.perPerson.map(row => <li key={row.person}>
      <span>{name(row.person)}</span> {fitText(before.get(row.person) ?? 0)} → <strong className={row.spare < 0 ? 'is-over' : undefined}>{fitText(row.spare)}</strong>
    </li>)}</ul>}
    {resplit.length > 0 && <p className="plan-income-resplit">Joint items ({pounds(impact.joint.totalPence)}) re-split by income: {resplit.map(row => `${name(row.person)} ${percentText(row.beforeShare)} → ${percentText(row.afterShare)}, ${signed(row.afterPence - row.beforePence)}`).join(' · ')}</p>}
  </section>
}

/**
 * Plan › Income (C3, moved from Settings › Pay & income): the month's income in one line with Edit. Edit opens one sheet
 * that lists each source and edits it in place: its amount from this month on (with what that does to the plan), and
 * for a salary its payday and where it lands.
 */
export function PlanIncome({ document, setDocument, month, notify, open, onOpenChange }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; month: string; notify: (message: string) => void; open: boolean; onOpenChange: (open: boolean) => void }) {
  const sources = resolveIncomeSources(document.budget, month)
  return <section className="plan-income" aria-label="Income">
    <p className="plan-income-line"><strong>Income</strong> <span>{sources.length ? incomeLine(document, month) : 'No income yet, so there’s nothing to split'}</span></p>
    <button type="button" className="text-button plan-income-edit" aria-label={sources.length ? 'Edit income' : 'Add income source'} onClick={() => onOpenChange(true)}>{sources.length ? 'Edit' : 'Add'}</button>
    {open && <IncomeSheet document={document} setDocument={setDocument} month={month} notify={notify} onClose={() => onOpenChange(false)}/>}
  </section>
}

function IncomeSheet({ document, setDocument, month, notify, onClose }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; month: string; notify: (message: string) => void; onClose: () => void }) {
  const formId = useId()
  const adults = document.household.adults
  const sources = resolveIncomeSources(document.budget, month)
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const source = sources.find(row => row.id === editing)
  const accountLabels = shortAccountLabels(document.budget.accounts, adults)
  const title = (row: ResolvedIncomeSource) => `${adults.find(adult => adult.id === row.personId)?.name ?? 'Someone'} · ${row.name}`
  const meta = (row: ResolvedIncomeSource) => [
    `${formatGBP(row.amountPence / 100)} a month`,
    row.name.trim().toLowerCase() === typeLabel(row.type).toLowerCase() ? '' : typeLabel(row.type).toLowerCase(),
    row.type === 'employment' && row.payday ? paydayText(row.payday) : '',
    row.type === 'employment' && row.landsInAccountId ? `lands in ${accountLabels.get(row.landsInAccountId) ?? 'an account that’s gone (not set)'}` : '',
  ].filter(Boolean).join(' · ')
  /** Where a person's pay can land: their own accounts, then joint ones. */
  const landingAccounts = (personId: string) => document.budget.accounts.filter(account => account.ownerPersonIds.includes(personId))
    .sort((a, b) => a.ownerPersonIds.length - b.ownerPersonIds.length).map(account => ({ id: account.id, label: accountLabels.get(account.id) ?? account.name }))

  const saveSource = (id: string, amountPence: number | null, payday: Payday | null | undefined, landsIn: string | null | undefined) => {
    setDocument(current => {
      let budget = amountPence === null ? current.budget : updateIncomeAtMonth(current.budget, month, id, amountPence)
      if (payday !== undefined || landsIn !== undefined) budget = { ...budget, incomeSources: budget.incomeSources.map(row => {
        if (row.id !== id) return row
        const next = { ...row }
        if (payday) next.payday = payday
        else if (payday === null) delete next.payday
        if (landsIn) next.landsInAccountId = landsIn
        else if (landsIn === null) delete next.landsInAccountId
        return JSON.stringify(next) === JSON.stringify(row) ? row : next
      }) }
      return budget === current.budget ? current : { ...current, budget }
    })
    setEditing(null); notify('Income saved.')
  }

  const sheetTitle = source ? `${title(source)}, ${formatMonth(month)}` : editing === 'new' ? 'Add income source' : `Income, ${formatMonth(month)}`
  const footer = editing ? <>
    <button type="button" className="secondary-button" onClick={() => setEditing(null)}>Cancel</button>
    <button type="submit" form={formId} className="primary-button">{source ? 'Save income' : 'Add income'}</button>
  </> : <button type="button" className="primary-button" onClick={onClose}>Done</button>
  return <Sheet title={sheetTitle} className="plan-income-sheet" placement="panel" onClose={onClose} footer={footer}>
    {source ? <SourceForm key={source.id} document={document} source={source} month={month} formId={formId} accounts={landingAccounts(source.personId)} onSave={(amount, payday, landsIn) => saveSource(source.id, amount, payday, landsIn)}/>
      : editing === 'new' ? <AddSourceForm document={document} month={month} formId={formId} onSave={row => { setDocument(current => ({ ...current, budget: addIncomeSource(current.budget, month, row) })); setEditing(null); notify(`${row.name} added.`) }}/>
      : <div className="settings-income">
        {sources.length ? <ul className="settings-list" aria-label={`Income in ${formatMonth(month)}`}>{sources.map(row => <li key={row.id}>
          <ListRow title={title(row)} meta={meta(row)} label={`Edit ${title(row)}`} onOpen={() => setEditing(row.id)}/>
        </li>)}</ul>
          : <EmptyState title="No income yet">Add each person’s pay so North can split the plan.</EmptyState>}
        <div className="settings-list-actions"><button type="button" className="secondary-button" onClick={() => setEditing('new')}><Plus aria-hidden="true"/>Add income source</button></div>
      </div>}
  </Sheet>
}
