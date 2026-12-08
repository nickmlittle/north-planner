import { useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { Trash2 } from 'lucide-react'
import { Breadcrumb, PageHeader, Segmented, Sheet, useMobilePresentation, useToast } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { moneyPence } from '../domain/budgetItemDrafts'
import { cardTracker, shiftMonth } from '../domain/cardTracker'
import { resolveBudget, type BudgetItem } from '../domain/monthlyBudget'
import { monthPaydayPlans } from '../domain/monthStages'
import { potBalance } from '../domain/potBalances'
import { isSetAsidePot, potKind } from '../domain/potKinds'
import { deleteScenario, saveScenario, type Scenario } from '../domain/scenarios'
import { planChanges } from '../domain/planChanges'
import { planFit } from '../domain/sectionsModel'
import { paydaySteps } from '../domain/transferTicks'
import { applyPlanEdit, fitEdit, fitOptions, flexiblePots, goalEdit, goalSeek, simulateCuts, undoPlanEdit, type Cut, type CutResult, type Goal, type GoalOption, type Into, type PlanEdit } from '../domain/tryIt'
import { dayDate, shortDate } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import { ChangeRows } from './ChangeRows'
import { planChangeRows, type ChangeRow } from './planRows'
import { plural, pounds } from './spendingFormat'
import './TryIt.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** The Plan month Try it was opened from. */
  month: string
  today: string
  /** This device's person, or `both`. */
  person: string
  /** "Make <Month> fit": what that month is over by. */
  want?: number
  onBack: () => void
}

const NEW = 'new'
const UNTICKED_KEY = 'north.tryItUnticked'
type CutRow = { potId: string; value: string; unit: 'pence' | 'percent' }
type Way = 'spare' | 'cuts'
type FitWay = 'undo' | 'choose' | 'spread'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!
const lastDay = (month: string) => `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()).padStart(2, '0')}`
const longDay = (month: string) => `${shortDate(lastDay(month))} ${month.slice(0, 4)}`
/** "31 Aug", with the year once it isn't the year the change starts in. */
const byDay = (date: string, from: string) => date.slice(0, 4) === from.slice(0, 4) ? shortDate(date) : `${shortDate(date)} ${date.slice(0, 4)}`
const monthsFrom = (from: string, count: number) => Array.from({ length: count }, (_, index) => shiftMonth(from, index))

const readUnticked = (): string[] => { try { const value: unknown = JSON.parse(window.localStorage.getItem(UNTICKED_KEY) ?? '[]'); return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [] } catch { return [] } }
const rememberUnticked = (ids: string[]) => { try { window.localStorage.setItem(UNTICKED_KEY, JSON.stringify(ids)) } catch { /* Per-device convenience only. */ } }

/** The first month after this one with nothing ticked off on payday: where a change can start (D6). */
function firstOpenMonth(document: BudgetDocument, today: string): string {
  let month = shiftMonth(today.slice(0, 7), 1)
  while (Object.keys(document.ticks?.[month] ?? {}).length) month = shiftMonth(month, 1)
  return month
}

/** Plan › Try it (sections plan §1.6, C13): a goal or a what-if. Nothing changes until it's applied. */
export function TryIt({ document, setDocument, month, today, person, want, onBack }: Props) {
  const mobile = useMobilePresentation()
  const adults = document.household.adults
  const personName = (personId: string) => adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  const pots = document.budget.pots.filter(pot => !isSetAsidePot(document, pot.id))
  const ownerOf = (potId: string) => { const owners = document.budget.accounts.find(account => account.id === document.budget.pots.find(pot => pot.id === potId)?.accountId)?.ownerPersonIds ?? []; return owners.length === 1 && adults.length > 1 ? owners[0] : undefined }
  const possessive = (potId: string, name: string) => { const owner = ownerOf(potId); return !owner ? name : owner === person ? `your ${name}` : `${personName(owner)}’s ${name}` }
  const potName = (potId: string) => possessive(potId, document.budget.pots.find(pot => pot.id === potId)?.name ?? 'Pot')
  const from = firstOpenMonth(document, today)
  const savingsAccount = pots.find(pot => potKind(document, pot.id) === 'saving')?.accountId ?? document.budget.accounts.find(account => account.ownerPersonIds.length > 1)?.id ?? document.budget.accounts[0]?.id ?? ''

  const [mode, setMode] = useState<'want' | 'cut'>('want')
  // We want…
  const [amount, setAmount] = useState('')
  const [goalPot, setGoalPot] = useState(() => pots.find(pot => potKind(document, pot.id) === 'saving')?.id ?? pots[0]?.id ?? NEW)
  const [goalName, setGoalName] = useState('')
  const [goalAccount, setGoalAccount] = useState(savingsAccount)
  const [by, setBy] = useState(() => shiftMonth(from, 11))
  const [hasText, setHasText] = useState('')
  const [unticked, setUnticked] = useState(readUnticked)
  const [choosing, setChoosing] = useState(false)
  const [way, setWay] = useState<Way>()
  // If we cut…
  const firstCut = () => flexiblePots(document, from)[0] ?? pots[0]?.id ?? ''
  const [cutRows, setCutRows] = useState<CutRow[]>(() => [{ potId: firstCut(), value: '', unit: 'pence' }])
  const [forMonths, setForMonths] = useState('6')
  const [cutFrom, setCutFrom] = useState(from)
  const [into, setInto] = useState(() => pots.find(pot => potKind(document, pot.id) === 'saving')?.id ?? NEW)
  const [intoName, setIntoName] = useState('')
  const [intoAccount, setIntoAccount] = useState(savingsAccount)
  // Make <Month> fit
  // A saved goal opened from here takes the page back to the ordinary form.
  const [fitView, setFitView] = useState(want !== undefined)
  const [fitWay, setFitWay] = useState<FitWay>()
  const [fitValues, setFitValues] = useState<Record<string, string>>({})
  // Saving
  const [openedId, setOpenedId] = useState<string>()
  const [saveName, setSaveName] = useState<string>()
  const { show: showToast, toast } = useToast()

  const itemName = (source: BudgetDocument, item: BudgetItem) => {
    if (item.destination.kind !== 'pot') return item.name
    const potId = item.destination.potId
    return source.budget.pots.find(pot => pot.id === potId)?.name === item.name ? possessive(potId, item.name) : item.name
  }
  /** The edit's items in its first month, as rows (K5): new, then changed, then gone. */
  const editRows = (after: BudgetDocument, first: string): ChangeRow[] => {
    const was = resolveBudget(document.budget, first).items, now = resolveBudget(after.budget, first).items
    return [
      ...now.filter(item => !was.some(old => old.id === item.id)).map(item => ({ key: `added:${item.id}`, name: itemName(after, item), to: item.amountPence })),
      ...now.flatMap(item => { const old = was.find(row => row.id === item.id); return old && old.amountPence !== item.amountPence ? [{ key: `changed:${item.id}`, name: itemName(after, item), from: old.amountPence, to: item.amountPence }] : [] }),
      ...was.filter(old => !now.some(item => item.id === old.id)).map(item => ({ key: `removed:${item.id}`, name: itemName(document, item), from: item.amountPence })),
    ]
  }
  const stepsChanged = (after: BudgetDocument, first: string) => {
    const steps = (source: BudgetDocument) => new Map(paydaySteps(monthPaydayPlans(source, first).plans).map(step => [step.key, step.amountPence]))
    const was = steps(document), now = steps(after)
    return [...new Set([...was.keys(), ...now.keys()])].filter(key => was.get(key) !== now.get(key)).length
  }

  // ——— We want… ———
  const goalIsNew = goalPot === NEW
  const checked = !goalIsNew && !!cardTracker(document).pots[goalPot]?.checkedBalance
  const has = goalIsNew ? 0 : checked ? potBalance(document, goalPot, today).balancePence : moneyPence(hasText)
  const goalAmount = moneyPence(amount)
  const flexible = flexiblePots(document, from, goalIsNew ? undefined : goalPot)
  const goalPots = flexible.filter(potId => !unticked.includes(potId))
  const goalLabel = goalIsNew ? goalName.trim() : document.budget.pots.find(pot => pot.id === goalPot)?.name ?? ''
  const goalBase: Omit<Goal, 'from' | 'has'> | undefined = goalAmount && goalLabel ? { amount: goalAmount, potId: goalIsNew ? '' : goalPot, ...goalIsNew ? { newPot: { name: goalName.trim(), accountId: goalAccount } } : {}, by, pots: goalPots } : undefined
  const goal: Goal | undefined = goalBase && has !== undefined ? { ...goalBase, from, has } : undefined
  const seek = goal && goalSeek(document, goal)
  const missing = seek?.shortfall ?? 0
  const spareOption = seek?.options.find((row): row is Extract<GoalOption, { kind: 'spare' }> => row.kind === 'spare')
  const cutsOption = seek?.options.find((row): row is Extract<GoalOption, { kind: 'cuts' }> => row.kind === 'cuts')
  const later = seek?.options.find((row): row is Extract<GoalOption, { kind: 'later' }> => row.kind === 'later')
  const chosenWay: Way = way ?? (spareOption && !spareOption.short ? 'spare' : 'cuts')
  const covers = chosenWay === 'spare' ? spareOption?.short === 0 : cutsOption?.short === 0
  const goalResult = goal && seek?.monthly && covers ? goalEdit(document, goal, chosenWay) : undefined

  // ——— If we cut… ———
  const cuts = cutRows.flatMap<Cut>(row => {
    if (row.unit === 'percent') { const percent = Number(row.value); return percent > 0 && percent <= 100 ? [{ potId: row.potId, percent }] : [] }
    const pence = moneyPence(row.value)
    return pence ? [{ potId: row.potId, pence }] : []
  })
  const intoTarget: Into | undefined = into !== NEW ? { potId: into } : intoName.trim() && intoAccount ? { newPot: { name: intoName.trim(), accountId: intoAccount } } : undefined
  const months = forMonths === 'stop' ? null : Number(forMonths)
  const cutResult = cuts.length && intoTarget ? simulateCuts(document, cuts, months, cutFrom, intoTarget) : undefined
  const cutAnswer = cutResult?.monthly ? cutResult : undefined
  const intoLabel = into === NEW ? intoName.trim() : potName(into)

  // ——— Make <Month> fit: Try it opened on an over month, set to the gap ———
  const fitting = fitView
  const gap = fitting ? planFit(document, month).over : 0
  const fitPots = fitting ? flexiblePots(document, month) : []
  const spreadPots = fitPots.filter(potId => !unticked.includes(potId))
  const fitChoices = gap ? fitOptions(document, month, gap, spreadPots) : []
  const undoChoice = fitChoices.find(option => option.kind === 'undo')
  const spreadChoice = fitChoices.find(option => option.kind === 'spread')
  const chosenFit: FitWay = fitWay ?? (undoChoice ? 'undo' : 'spread')
  const typed = fitPots.flatMap<Cut>(potId => { const pence = moneyPence(fitValues[potId] ?? ''); return pence ? [{ potId, pence }] : [] })
  const fitResult = !gap ? undefined
    : chosenFit === 'choose' ? fitEdit(document, month, typed)
      : chosenFit === 'undo' && undoChoice ? fitEdit(document, month, undoChoice.cuts, [undoChoice.itemId])
        : fitEdit(document, month, spreadChoice?.cuts ?? [])
  const applyFit = () => {
    if (!fitResult?.fitsAfter) return
    const before = document, applied = applyPlanEdit(before, fitResult.edit)
    setDocument(current => applyPlanEdit(current, fitResult.edit))
    showToast(`${monthName(month)} fits`, { label: 'Undo', onClick: () => setDocument(current => undoPlanEdit(current, before, applied)) })
    setFitWay(undefined); setFitValues({})
  }
  const cutList = (list: Array<{ potId: string; pence: number }>) => list.map(cut => `${potName(cut.potId)} −${pounds(cut.pence)}`)

  // ——— Apply, save, open ———
  const apply = (result: CutResult, edit: PlanEdit = result.edit) => {
    const before = document, applied = applyPlanEdit(before, edit)
    const count = editRows(applied, edit.from).length
    setDocument(current => applyPlanEdit(current, edit))
    showToast(`${plural(count, 'change')} from ${monthName(edit.from)}`, { label: 'Undo', onClick: () => setDocument(current => undoPlanEdit(current, before, applied)) })
  }
  const applyCuts = () => {
    if (!cutAnswer) return
    apply(cutAnswer)
    setCutRows([{ potId: firstCut(), value: '', unit: 'pence' }])
  }
  const askName = () => setSaveName(document.scenarios?.find(row => row.id === openedId)?.name ?? (mode === 'want' ? goalLabel : intoLabel))
  const canSave = mode === 'want' ? !!goalBase : !!cutAnswer
  const save = (event: FormEvent) => {
    event.preventDefault()
    const name = saveName?.trim()
    if (!name) return
    const id = document.scenarios?.some(row => row.id === openedId && row.name === name) ? openedId! : crypto.randomUUID()
    const base = { id, name, savedAt: `${today}T${new Date().toISOString().slice(11)}` }
    const scenario: Scenario | undefined = mode === 'want' ? goalBase && { ...base, kind: 'want', goal: goalBase } : intoTarget && { ...base, kind: 'cut', cuts, months, from: cutFrom, into: intoTarget }
    if (scenario) setDocument(current => saveScenario(current, scenario))
    setOpenedId(id)
    setSaveName(undefined)
  }
  const havePot = (potId: string) => document.budget.pots.some(pot => pot.id === potId)
  const haveAccount = (accountId: string) => document.budget.accounts.some(account => account.id === accountId)
  const gone = (scenario: Scenario) => scenario.kind === 'want'
    ? scenario.goal.newPot ? !haveAccount(scenario.goal.newPot.accountId) : !havePot(scenario.goal.potId)
    : scenario.cuts.some(cut => !havePot(cut.potId)) || ('potId' in scenario.into ? !havePot(scenario.into.potId) : !haveAccount(scenario.into.newPot.accountId))
  const openScenario = (scenario: Scenario) => {
    setOpenedId(scenario.id)
    setMode(scenario.kind)
    setFitView(false)
    if (scenario.kind === 'want') {
      const { amount: pence, potId, newPot, by: date, pots: chosen } = scenario.goal
      setAmount((pence / 100).toFixed(2)); setGoalPot(newPot ? NEW : potId); setBy(date); setWay(undefined)
      if (newPot) { setGoalName(newPot.name); setGoalAccount(newPot.accountId) }
      setUnticked(flexiblePots(document, from, potId || undefined).filter(id => !chosen.includes(id)))
      return
    }
    setCutRows(scenario.cuts.map(cut => 'percent' in cut ? { potId: cut.potId, value: String(cut.percent), unit: 'percent' } : { potId: cut.potId, value: (cut.pence / 100).toFixed(2), unit: 'pence' }))
    setForMonths(scenario.months === null ? 'stop' : String(scenario.months))
    setCutFrom(scenario.from < from ? from : scenario.from)
    if ('potId' in scenario.into) setInto(scenario.into.potId)
    else { setInto(NEW); setIntoName(scenario.into.newPot.name); setIntoAccount(scenario.into.newPot.accountId) }
  }
  const summary = (scenario: Scenario) => {
    const saved = dayDate(scenario.savedAt.slice(0, 10))
    if (scenario.kind === 'want') return `We want · ${pounds(scenario.goal.amount)} by ${byDay(lastDay(scenario.goal.by), from)} · ${saved}`
    if (gone(scenario)) return `If we cut · ${saved}`
    const result = simulateCuts(document, scenario.cuts, scenario.months, scenario.from, scenario.into)
    return `If we cut · ${result.total !== undefined ? `${pounds(result.total)} by ${byDay(result.byDate!, from)}` : `${pounds(result.monthly)} a month from ${monthName(scenario.from)}`} · ${saved}`
  }

  const potOptions = pots.map(pot => <option key={pot.id} value={pot.id}>{potName(pot.id)}</option>)
  const accountOptions = document.budget.accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)
  const newPotFields = (name: string, setName: (value: string) => void, accountId: string, setAccount: (value: string) => void) => <>
    <label>called<input aria-label="New pot name" value={name} onChange={event => setName(event.target.value)}/></label>
    <label>in<select aria-label="New pot account" value={accountId} onChange={event => setAccount(event.target.value)}>{accountOptions}</select></label>
  </>
  const effect = (result: CutResult) => {
    const first = result.edit.from, after = applyPlanEdit(document, result.edit), fit = planFit(after, first), steps = stepsChanged(after, first)
    return <section className="tryit-effect" aria-label="What it does">
      <p className="tryit-effect-fit">{fit.fits ? `${monthName(first)} would fit · ${pounds(fit.spare)} to spare` : `${monthName(first)} would be ${pounds(fit.over)} more than your pay`}</p>
      <ChangeRows rows={editRows(after, first)} label="What it changes"/>
      {steps > 0 && <p className="tryit-note">Payday flags the {steps === 1 ? '1 transfer that changes' : `${steps} transfers that change`}</p>}
    </section>
  }
  const saveButton = (type: 'button' | 'submit') => <button type={type} className="secondary-button" disabled={!canSave} onClick={type === 'button' ? askName : undefined}>Save as a scenario</button>

  const fitForm = () => {
    const now = planFit(document, month)
    if (!gap) return <div className="tryit-form"><p className="tryit-headline">{monthName(month)} fits · {pounds(now.spare)} to spare</p></div>
    const after = fitResult && applyPlanEdit(document, fitResult.edit)
    const fit = after && planFit(after, month)
    const steps = after ? stepsChanged(after, month) : 0
    const previous = shiftMonth(month, -1)
    const option = (way: FitWay, title: string, detail?: string) => <label className="tryit-way">
      <input type="radio" name="fit" checked={chosenFit === way} onChange={() => setFitWay(way)}/>
      <span><strong>{title}</strong>{detail && <small>{detail}</small>}</span>
    </label>
    return <form className="tryit-form" aria-label="Make it fit" noValidate onSubmit={event => { event.preventDefault(); applyFit() }}>
      <p className="tryit-headline">We want {pounds(gap)} a month, from {monthName(month)}</p>
      <section className="tryit-why">
        <h2>Why</h2>
        <ChangeRows rows={planChangeRows(planChanges(document, previous, month), personName)} label="Why"/>
      </section>
      <fieldset className="tryit-ways">
        <legend>Ways to find it</legend>
        {undoChoice && option('undo', `Drop ${undoChoice.name}${gap > undoChoice.pence ? ` and find ${pounds(gap - undoChoice.pence)} more` : ''}`, [`${undoChoice.name} −${pounds(undoChoice.pence)}`, ...cutList(undoChoice.cuts)].join(' · '))}
        {option('choose', 'Choose the cuts')}
        <div className="tryit-fit-cuts">{fitPots.map(potId => <label key={potId}><span>{potName(potId)}</span>
          <span className="budget-money-field"><input aria-label={`Cut from ${potName(potId)}`} inputMode="decimal" value={fitValues[potId] ?? ''} onChange={event => { setFitValues(values => ({ ...values, [potId]: event.target.value })); setFitWay('choose') }}/></span>
        </label>)}</div>
        {option('spread', 'Spread it over the flexible pots by share', cutList(spreadChoice?.cuts ?? []).join(' · '))}
      </fieldset>
      {fitResult && after && fit && <section className="tryit-effect" aria-label="What it does">
        <p className="tryit-effect-fit">{fit.fits ? `${monthName(month)} fits · ${pounds(fit.spare)} to spare` : `Still ${pounds(fit.over)} to find`}</p>
        <ChangeRows rows={editRows(after, month)} label="What it changes"/>
        {steps > 0 && <p className="tryit-note">Payday flags the {steps === 1 ? '1 transfer that changes' : `${steps} transfers that change`}</p>}
      </section>}
      <div className="tryit-actions">
        <button type="submit" className="primary-button" disabled={!fitResult?.fitsAfter}>Apply from {monthName(month)}</button>
      </div>
    </form>
  }

  const wantForm = <form className="tryit-form" aria-label="We want" noValidate onSubmit={event => { event.preventDefault(); if (goalResult) apply(goalResult) }}>
    <div className="tryit-sentence">
      <label>We want<span className="budget-money-field"><input aria-label="Amount" inputMode="decimal" value={amount} onChange={event => { setAmount(event.target.value); setWay(undefined) }}/></span></label>
      <label>in<select aria-label="Pot" value={goalPot} onChange={event => { setGoalPot(event.target.value); setHasText(''); setWay(undefined) }}>{potOptions}<option value={NEW}>A new pot…</option></select></label>
      {goalIsNew && newPotFields(goalName, setGoalName, goalAccount, setGoalAccount)}
      <label>by<select aria-label="By" value={by} onChange={event => { setBy(event.target.value); setWay(undefined) }}>{[...new Set([...monthsFrom(from, 36), by])].sort().map(value => <option key={value} value={value}>{longDay(value)}</option>)}</select></label>
      {!goalIsNew && !checked && <label>It has<span className="budget-money-field"><input aria-label="It has" inputMode="decimal" value={hasText} onChange={event => setHasText(event.target.value)}/></span></label>}
    </div>
    {goal && seek && <div className="tryit-answer" aria-live="polite">
      <p>{goalLabel} has {pounds(seek.has)} and gets {pounds(seek.inflow)} a month. By {byDay(lastDay(by), from)} that’s {pounds(seek.byThen)}.</p>
      <p className="tryit-headline">{missing ? `${pounds(missing)} short: it needs ${pounds(seek.monthly)} a month more, from ${monthName(from)}` : 'It gets there with no change'}</p>
    </div>}
    {goal && !!seek?.monthly && spareOption && cutsOption && <fieldset className="tryit-ways">
      <legend>Ways to find {pounds(seek.monthly)} a month</legend>
      <label className="tryit-way">
        <input type="radio" name="way" checked={chosenWay === 'spare'} disabled={!!spareOption.short} onChange={() => setWay('spare')}/>
        <span><strong>From spare</strong><small>{pounds(spareOption.pence)} a month{spareOption.short ? `: still ${pounds(spareOption.short)} short` : ''}</small></span>
      </label>
      <div className="tryit-way">
        <input type="radio" name="way" id="tryit-way-cuts" checked={chosenWay === 'cuts'} onChange={() => setWay('cuts')}/>
        <span><label htmlFor="tryit-way-cuts"><strong>From spare and the pots you choose</strong></label>
          <small>{[`Spare ${pounds(cutsOption.spare)}`, ...cutsOption.cuts.map(cut => `${potName(cut.potId)} −${pounds(cut.pence)}`)].join(' · ')}{cutsOption.short ? ` · still ${pounds(cutsOption.short)} short` : ''}</small>
          <button type="button" className="text-button" aria-expanded={choosing} onClick={() => setChoosing(open => !open)}>Choose pots</button>
          {choosing && <span className="tryit-pots">{flexible.map(potId => <label key={potId}><input type="checkbox" checked={!unticked.includes(potId)} onChange={event => { const next = event.target.checked ? unticked.filter(id => id !== potId) : [...unticked, potId]; setUnticked(next); rememberUnticked(next) }}/>{potName(potId)}</label>)}</span>}
        </span>
      </div>
      {later && <div className="tryit-way is-later">
        <span><strong>A later date</strong><small>{longDay(later.by)}, with no cuts</small></span>
        <span className="tryit-way-end"><small>{plural(later.monthsLater, 'month')} later</small><button type="button" className="text-button" onClick={() => setBy(later.by)}>Use this date</button></span>
      </div>}
    </fieldset>}
    {goalResult && effect(goalResult)}
    <div className="tryit-actions">
      <button type="submit" className="primary-button" disabled={!goalResult}>Apply from {monthName(from)}</button>
      {saveButton('button')}
    </div>
  </form>

  const you = cutAnswer?.perPerson.find(row => row.person === person)
  const planned = resolveBudget(document.budget, cutFrom).items
  const gets = (potId: string) => planned.filter(item => item.destination.kind === 'pot' && item.destination.potId === potId).reduce((sum, item) => sum + item.amountPence, 0)
  const setRow = (index: number, patch: Partial<CutRow>) => setCutRows(rows => rows.map((row, at) => at === index ? { ...row, ...patch } : row))
  const cutForm = <form className="tryit-form" aria-label="If we cut" noValidate onSubmit={event => { event.preventDefault(); if (canSave) askName() }}>
    <fieldset className="tryit-cuts">
      <legend>Cut</legend>
      {cutRows.map((row, index) => <div className="tryit-cut" key={index}>
        <select aria-label={`Cut pot ${index + 1}`} value={row.potId} onChange={event => setRow(index, { potId: event.target.value })}>{potOptions}</select>
        <input aria-label={`Cut ${index + 1} amount`} inputMode="decimal" value={row.value} onChange={event => setRow(index, { value: event.target.value })}/>
        <select aria-label={`Cut ${index + 1} in`} value={row.unit} onChange={event => setRow(index, { unit: event.target.value as CutRow['unit'] })}><option value="pence">£</option><option value="percent">%</option></select>
        {cutRows.length > 1 && <button type="button" className="tryit-icon" aria-label={`Remove cut ${index + 1}`} onClick={() => setCutRows(rows => rows.filter((_, at) => at !== index))}><Trash2 aria-hidden="true"/></button>}
        <small>gets {pounds(gets(row.potId))} a month</small>
      </div>)}
      <button type="button" className="text-button" onClick={() => setCutRows(rows => [...rows, { potId: pots.find(pot => !rows.some(row => row.potId === pot.id) && gets(pot.id) > 0)?.id ?? firstCut(), value: '', unit: 'pence' }])}>Add a pot</button>
    </fieldset>
    <div className="tryit-sentence">
      <label>For<select aria-label="For" value={forMonths} onChange={event => setForMonths(event.target.value)}>{Array.from({ length: 24 }, (_, index) => index + 1).map(count => <option key={count} value={count}>{plural(count, 'month')}</option>)}<option value="stop">Until we stop</option></select></label>
      <label>from<select aria-label="From" value={cutFrom} onChange={event => setCutFrom(event.target.value)}>{monthsFrom(from, 24).map(value => <option key={value} value={value}>{formatMonth(value)}</option>)}</select></label>
      <label>into<select aria-label="Into" value={into} onChange={event => setInto(event.target.value)}>{potOptions}<option value={NEW}>A new pot…</option></select></label>
      {into === NEW && newPotFields(intoName, setIntoName, intoAccount, setIntoAccount)}
    </div>
    {cutAnswer && <div className="tryit-answer" aria-live="polite">
      <p className="tryit-headline">{cutAnswer.total !== undefined ? `${pounds(cutAnswer.total)} by ${byDay(cutAnswer.byDate!, cutFrom)}` : `${pounds(cutAnswer.monthly)} a month into ${intoLabel}`}</p>
      <p>{cutAnswer.total !== undefined ? `${pounds(cutAnswer.monthly)} a month into ${intoLabel} · ` : ''}{cutAnswer.fitsAfter ? 'the plan still fits' : `${monthName(cutFrom)} would be ${pounds(planFit(applyPlanEdit(document, cutAnswer.edit), cutFrom).over)} more than your pay`}</p>
      {you && <p>You: {pounds(you.gives)} a month of it · {you.spareAfter < 0 ? `${pounds(-you.spareAfter)} over` : `${pounds(you.spareAfter)} to spare`}</p>}
      {cutAnswer.edit.until && <p className="tryit-note">From {monthName(shiftMonth(cutAnswer.edit.until, 1))} the cuts end by themselves</p>}
    </div>}
    {cutAnswer && effect(cutAnswer)}
    <div className="tryit-actions">
      {saveButton('submit')}
      <button type="button" className="primary-button" disabled={!cutAnswer} onClick={applyCuts}>Apply from {monthName(cutFrom)}</button>
    </div>
  </form>

  const crumbs = [{ label: `Plan · ${monthName(month)}`, onClick: onBack }, { label: 'Try it' }]
  const scenarios = document.scenarios ?? []
  return <div className="page-frame tryit-page">
    {mobile && <Breadcrumb items={crumbs}/>}
    <PageHeader title="Try it" titleText="Try it" breadcrumb={mobile ? undefined : crumbs} context="Nothing changes until you apply it"/>
    <div className="tryit-columns">
      <div className="tryit-main">
        <Segmented label="What to try" value={mode} onChange={value => { setMode(value as 'want' | 'cut'); setOpenedId(undefined) }} options={[{ value: 'want', label: 'We want…' }, { value: 'cut', label: 'If we cut…' }]}/>
        {mode === 'cut' ? cutForm : fitting ? fitForm() : wantForm}
      </div>
      <section className="tryit-saved" aria-label="Saved">
        <h2>Saved</h2>
        {scenarios.length > 0 && <ul>{scenarios.map(scenario => <li key={scenario.id}>
          <button type="button" className="tryit-open" aria-label={`Open ${scenario.name}`} disabled={gone(scenario)} onClick={() => openScenario(scenario)}>
            <strong>{scenario.name}</strong><small>{summary(scenario)}</small>{gone(scenario) && <small className="tryit-gone">This pot is gone</small>}
          </button>
          <button type="button" className="tryit-icon" aria-label={`Delete ${scenario.name}`} onClick={() => setDocument(current => deleteScenario(current, scenario.id))}><Trash2 aria-hidden="true"/></button>
        </li>)}</ul>}
        <p className="tryit-note">Saved ones don’t touch the plan or payday</p>
      </section>
    </div>
    {toast}
    {saveName !== undefined && <Sheet title="Save as a scenario" size="sm" onClose={() => setSaveName(undefined)} dismissOnScrim footer={<>
      <button type="button" className="secondary-button" onClick={() => setSaveName(undefined)}>Cancel</button>
      <button type="submit" form="tryit-save" className="primary-button" disabled={!saveName.trim()}>Save</button>
    </>}>
      <form id="tryit-save" className="tryit-save" onSubmit={save}><label>Name<input data-autofocus value={saveName} onChange={event => setSaveName(event.target.value)}/></label></form>
    </Sheet>}
  </div>
}
