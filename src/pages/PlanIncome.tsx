import { useId, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import { contentIcon, FieldError, Sheet } from '../components/ui'
import { sayExtraMoves } from '../domain/bankExtra'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { liveOn as liveOnIn, saveLiveOn, type LiveOnChoice } from '../domain/liveOn'
import { addIncomeSource, incomeEditScope, resolveIncomeSources, updateIncomeAtMonth, type ResolvedIncomeSource } from '../domain/monthlyBudget'
import { incomeImpact, type PlanFit } from '../domain/sectionsModel'
import { sameValue } from '../domain/undo'
import { formatEditScope, formatMonth, monthName, nearMonth } from '../formatting/month'
import { formatGBP } from '../formatting/money'
import { shortAccountLabels } from './budgetLabels'
import { ordinal } from './cardLabels'
import { FromMonth } from './FromMonth'
import { LiveOnFields } from './LiveOnFields'
import { canLiveOn, liveOnDraft, readLiveOn, type LiveOnDraft, type LiveOnErrors } from './liveOnDraft'
import { useBank } from '../state/bank'
import { useFormEdit } from '../state/sharedEditing'
import type { EditBase } from '../state/useSharedHouseholdBudget'

type IncomeType = 'employment' | 'additional'
type Payday = { day: number; ifNotWorkingDay: 'previous' | 'next' }

const pence = (value: string) => Math.max(0, Math.round(Number(value.replace(/[£,\s]/g, '') || 0) * 100))
/** "4,000.00": grouped, two places; the field's £ comes from .budget-money-field. */
const amountText = (amountPence: number) => (amountPence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const typeLabel = (type: IncomeType) => type === 'employment' ? 'Salary' : 'Other income'
/** "paid on the 28th or the working day before". */
const paydayText = (payday: Payday) => `paid on the ${ordinal(payday.day)} or the ${payday.ifNotWorkingDay === 'previous' ? 'working day before' : 'next working day'}`

/** Edit one source: its amount from a month on (with the scope line) and, for salary, its payday and where it lands (every month). */
function SourceForm({ document, source, now, from, formId, accounts, onSave }: { document: BudgetDocument; source: ResolvedIncomeSource; now: string; from: string; formId: string; accounts: Array<{ id: string; label: string }>; onSave: (month: string, amountPence: number | null, payday: Payday | null | undefined, landsIn: string | null | undefined, liveOn: LiveOnChoice | null | undefined) => void }) {
  const [chosenMonth, setMonth] = useState(from)
  // Left open into a new month, it changes that one.
  const month = chosenMonth < now ? now : chosenMonth
  const amountAt = (value: string) => resolveIncomeSources(document.budget, value).find(row => row.id === source.id)?.amountPence ?? source.amountPence
  // What the field last showed for its month: a source changed meanwhile doesn't make an untouched amount an edit.
  const [openedPence, setOpenedPence] = useState(source.amountPence)
  const [amount, setAmount] = useState(amountText(source.amountPence))
  const known = !!source.landsInAccountId && accounts.some(account => account.id === source.landsInAccountId)
  const [landsIn, setLandsIn] = useState(known ? source.landsInAccountId! : '')
  const [day, setDay] = useState(source.payday ? String(source.payday.day) : '')
  const [rule, setRule] = useState<'previous' | 'next'>(source.payday?.ifNotWorkingDay ?? 'previous')
  const scopeId = useId(), today = localDate()
  const offered = source.type === 'employment' && canLiveOn(document, source.personId, month)
  // Until it's touched, it's what the month already has.
  const saved = liveOnDraft(document, source.personId, month, today)
  const [typedLiveOn, setLiveOnDraft] = useState<{ draft: LiveOnDraft; opened: LiveOnDraft }>()
  const { draft: liveOn, opened: liveOnOpened } = typedLiveOn ?? { draft: saved, opened: saved }
  const [errors, setErrors] = useState<LiveOnErrors & { amount?: string }>({})
  const chooseMonth = (value: string) => {
    // Until an amount is typed, it's what the month already has.
    if (pence(amount) === openedPence) setAmount(amountText(amountAt(value)))
    setMonth(value)
    setOpenedPence(amountAt(value))
  }
  const save = (event: FormEvent) => {
    event.preventDefault()
    const typed = Number(day)
    // An empty day removes the payday; an invalid one leaves it as it was.
    const payday = source.type !== 'employment' ? undefined : !day.trim() ? null : Number.isInteger(typed) && typed >= 1 && typed <= 31 ? { day: typed, ifNotWorkingDay: rule } : undefined
    let choice: LiveOnChoice | null | undefined
    if (offered && typedLiveOn) {
      const read = readLiveOn(document, liveOn, liveOnOpened), wrong = { ...'errors' in read ? read.errors : {}, ...liveOn.on && !pence(amount) ? { amount: 'Enter the amount you live on.' } : {} }
      setErrors(wrong)
      if ('errors' in read || Object.keys(wrong).length) { window.setTimeout(() => window.document.getElementById(formId)?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); return }
      choice = read.choice
    }
    onSave(month, pence(amount) === openedPence ? null : pence(amount), payday, source.type !== 'employment' ? undefined : landsIn || null, choice)
  }
  return <form id={formId} className="spending-form" aria-label={`Edit ${source.name}`} onSubmit={save} noValidate>
    <div className="spending-field-wrap">
      <label className="spending-field">{offered && liveOn.on ? 'Live on' : 'Amount'}<span className="budget-money-field"><input data-autofocus inputMode="decimal" aria-invalid={!!errors.amount || undefined} aria-describedby={scopeId} value={amount} onChange={event => setAmount(event.target.value)}/></span></label>
      <p id={scopeId} className="supporting">Changes apply: {formatEditScope(incomeEditScope(source, month))}. £0 stops a source.</p>
      {errors.amount && <FieldError alert>{errors.amount}</FieldError>}
    </div>
    <FromMonth now={now} first={source.baseEffectiveFrom && source.baseEffectiveFrom > now ? source.baseEffectiveFrom : now} value={month} onChange={chooseMonth}/>
    {pence(amount) !== amountAt(month) && <IncomeImpactLines document={document} month={month} sourceId={source.id} amountPence={pence(amount)}/>}
    {offered && <LiveOnFields document={document} personId={source.personId} today={today} draft={liveOn} opened={liveOnOpened} errors={errors} onChange={draft => { setErrors({}); setLiveOnDraft({ draft, opened: liveOnOpened }) }}/>}
    {source.type === 'employment' && <fieldset className="form-part"><legend>Payday, every month</legend>
      <label className="spending-field">Paid on day<input inputMode="numeric" value={day} placeholder="28" onChange={event => setDay(event.target.value)}/></label>
      <label className="spending-field">On a weekend or bank holiday<select value={rule} onChange={event => setRule(event.target.value as 'previous' | 'next')}><option value="previous">The working day before</option><option value="next">The next working day</option></select></label>
      <label className="spending-field">Pay lands in<select value={landsIn} onChange={event => setLandsIn(event.target.value)}><option value="">Not set</option>{accounts.map(account => <option key={account.id} value={account.id}>{account.label}</option>)}</select></label>
      <p className="supporting">Payday’s moves start from this account, and money already in it isn’t a move.</p>
    </fieldset>}
  </form>
}

/** Add a recurring source from a month on. */
function AddSourceForm({ document, now, from, formId, onSave }: { document: BudgetDocument; now: string; from: string; formId: string; onSave: (month: string, source: { personId: string; name: string; type: IncomeType; baseAmountPence: number }) => void }) {
  const adults = document.household.adults
  const [chosenMonth, setMonth] = useState(from)
  const month = chosenMonth < now ? now : chosenMonth
  const [person, setPerson] = useState(adults[0]?.id ?? '')
  const [name, setName] = useState('')
  const [type, setType] = useState<IncomeType>('employment')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim() || !person) { setError('Enter a name for this income.'); return }
    onSave(month, { personId: person, name: name.trim(), type, baseAmountPence: pence(amount) })
  }
  return <form id={formId} className="spending-form" aria-label="Add income" onSubmit={save} noValidate>
    <p className="supporting">New income applies: {formatEditScope({ fromMonth: month, throughMonth: null })}.</p>
    <label className="spending-field">Person<select data-autofocus value={person} onChange={event => setPerson(event.target.value)}>{adults.map(adult => <option key={adult.id} value={adult.id}>{adult.name}</option>)}</select></label>
    <div className="spending-field-wrap">
      <label className="spending-field">Name<input value={name} onChange={event => { setName(event.target.value); setError('') }} placeholder="For example, Salary" aria-invalid={!!error || undefined} aria-describedby={error ? `${formId}-name` : undefined}/></label>
      {error && <FieldError id={`${formId}-name`} alert>{error}</FieldError>}
    </div>
    <label className="spending-field">Type<select value={type} onChange={event => setType(event.target.value as IncomeType)}><option value="employment">Salary (sets the split)</option><option value="additional">Other income</option></select></label>
    <label className="spending-field">Monthly amount<span className="budget-money-field"><input inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)}/></span></label>
    <FromMonth now={now} value={month} onChange={setMonth}/>
  </form>
}

const pounds = (pence: number) => formatGBP(pence / 100)
const fitText = (spare: number) => spare < 0 ? `${pounds(-spare)} over` : `${pounds(spare)} to spare`
const percentText = (share: number) => `${(share * 100).toFixed(2)}%`
const signed = (pence: number) => `${pence < 0 ? '−' : '+'}${pounds(Math.abs(pence))}`
const householdSpare = (fit: PlanFit) => fit.fits ? fit.spare : -fit.over

/**
 * What an income edit does to the month, before saving: the household's spare, each person's, and how
 * the items split by income re-split between them.
 */
function IncomeImpactLines({ document, month, sourceId, amountPence }: { document: BudgetDocument; month: string; sourceId: string; amountPence: number }) {
  const impact = incomeImpact(document, month, sourceId, amountPence)
  const name = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  const before = new Map(impact.before.perPerson.map(row => [row.person, row.spare]))
  const resplit = impact.joint.people.filter(row => row.afterPence !== row.beforePence)
  const line = (lead: string, from: number, to: number) => <>{lead}: {fitText(from)} → <strong>{fitText(to)}</strong></>
  return <section className="impact" aria-label="What this changes">
    <p>{line(`From ${monthName(month)}`, householdSpare(impact.before), householdSpare(impact.after))}</p>
    {impact.after.perPerson.length > 1 && <ul>{impact.after.perPerson.map(row => <li key={row.person}>{line(name(row.person), before.get(row.person) ?? 0, row.spare)}</li>)}</ul>}
    {resplit.length > 0 && <p className="supporting">Joint items ({pounds(impact.joint.totalPence)}) re-split by income: {resplit.map(row => `${name(row.person)} ${percentText(row.beforeShare)} → ${percentText(row.afterShare)}, ${signed(row.afterPence - row.beforePence)}`).join(' · ')}</p>}
  </section>
}

/**
 * Income, from a person's Change on Plan: one sheet that lists each source and edits it in place. An amount changes from
 * now, or a later month, on, with what that does to the plan; a salary's payday and where it lands are the same every month.
 */
export function IncomeSheet({ document, setDocument, now, from = now, notify, onClose }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; now: string; /** The month it lists, and changes start from. */ from?: string; notify: (message: string) => void; onClose: () => void }) {
  const formId = useId(), month = from < now ? now : from
  const adults = document.household.adults
  const sources = resolveIncomeSources(document.budget, month)
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const source = sources.find(row => row.id === editing)
  const edit = useFormEdit(setDocument)
  const [base, setBase] = useState<EditBase | null>(null)
  const [kept, setKept] = useState<string>()
  const open = (next: string | 'new' | null) => { setKept(undefined); setBase(edit.capture()); setEditing(next) }
  const accountLabels = shortAccountLabels(document.budget.accounts, adults)
  const title = (row: ResolvedIncomeSource) => `${adults.find(adult => adult.id === row.personId)?.name ?? 'Someone'} · ${row.name}`
  const meta = (row: ResolvedIncomeSource) => [
    `${formatGBP(row.amountPence / 100)} a month`,
    row.name.trim().toLowerCase() === typeLabel(row.type).toLowerCase() ? '' : typeLabel(row.type).toLowerCase(),
    row.type === 'employment' && row.payday ? paydayText(row.payday) : '',
    row.type === 'employment' && row.landsInAccountId ? `into ${accountLabels.get(row.landsInAccountId) ?? 'an account that’s gone (not set)'}` : '',
  ].filter(Boolean).join(', ')
  /** Where a person's pay can land: their own accounts, then joint ones. */
  const landingAccounts = (personId: string) => document.budget.accounts.filter(account => account.ownerPersonIds.includes(personId))
    .sort((a, b) => a.ownerPersonIds.length - b.ownerPersonIds.length).map(account => ({ id: account.id, label: accountLabels.get(account.id) ?? account.name }))

  const data = useBank()?.data
  const saveSource = (id: string, from: string, amountPence: number | null, payday: Payday | null | undefined, landsIn: string | null | undefined, liveOn: LiveOnChoice | null | undefined) => {
    const at = edit.time(base), personId = sources.find(row => row.id === id)!.personId
    const failed = edit.apply(base, current => {
      let budget = amountPence === null ? current.budget : updateIncomeAtMonth(current.budget, from, id, amountPence)
      if (payday !== undefined || landsIn !== undefined) budget = { ...budget, incomeSources: budget.incomeSources.map(row => {
        if (row.id !== id) return row
        const next = { ...row }
        if (payday) next.payday = payday
        else if (payday === null) delete next.payday
        if (landsIn) next.landsInAccountId = landsIn
        else if (landsIn === null) delete next.landsInAccountId
        return JSON.stringify(next) === JSON.stringify(row) ? row : next
      }) }
      const next = budget === current.budget ? current : { ...current, budget }
      const changed = liveOn === undefined ? next : saveLiveOn(next, from, personId, liveOn, at)
      // What the bank moved before this keeps what it was for.
      const { bankMoveAnswers } = sameValue(liveOnIn(current.budget, personId, from), liveOnIn(changed.budget, personId, from)) ? changed : sayExtraMoves(current, data, personId, from)
      return bankMoveAnswers === changed.bankMoveAnswers ? changed : { ...changed, bankMoveAnswers }
    })
    setKept(failed)
    if (failed) return
    setEditing(null); notify(amountPence !== null && from > month ? `Income saved from ${nearMonth(from, now)}.` : 'Income saved.')
  }

  const sheetTitle = source ? title(source) : editing === 'new' ? 'Add income' : `Income, ${formatMonth(month)}`
  const footer = editing ? <>
    <button type="button" className="button button--quiet" onClick={() => open(null)}>Cancel</button>
    <button type="submit" form={formId} className="button button--primary">{source ? 'Save income' : 'Add income'}</button>
  </> : <button type="button" className="button button--primary" onClick={onClose}>Done</button>
  return <Sheet title={sheetTitle} className="north-foundation plan-sheet" placement="panel" onClose={onClose} footer={footer}>
    {kept && <FieldError alert>{kept}</FieldError>}
    {source ? <SourceForm key={source.id} document={document} source={source} now={now} from={month} formId={formId} accounts={landingAccounts(source.personId)} onSave={(from, amount, payday, landsIn, liveOn) => saveSource(source.id, from, amount, payday, landsIn, liveOn)}/>
      : editing === 'new' ? <AddSourceForm document={document} now={now} from={month} formId={formId} onSave={(from, row) => { setDocument(current => ({ ...current, budget: addIncomeSource(current.budget, from, row) })); setEditing(null); notify(from > month ? `${row.name} added from ${nearMonth(from, now)}.` : `${row.name} added.`) }}/>
      : <div className="spending-form">
        {sources.length ? <ul className="records card" aria-label={`Income in ${formatMonth(month)}`}>{sources.map(row => <li key={row.id}>
          <button type="button" className="task-link" aria-label={`Edit ${title(row)}`} onClick={() => open(row.id)}><span className="task-text"><span className="task-title">{title(row)}</span><span className="task-meta supporting">{meta(row)}</span></span><ChevronRight className="chevron" {...contentIcon}/></button>
        </li>)}</ul>
          : <p>No income yet. Add each person’s pay so North can split the plan.</p>}
        <button type="button" className="button button--outline form-start" onClick={() => open('new')}><Plus {...contentIcon}/>Add income</button>
      </div>}
  </Sheet>
}
