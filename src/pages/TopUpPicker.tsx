import { useId, useState } from 'react'
import { StepRow } from '../components/ui'
import { destinationNames } from '../domain/accountNames'
import type { BudgetDocument } from '../domain/budgetDocument'
import { destinationKey, parsePence, sameDestination } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { topUpPlan, topUpSources, type TopUpStep } from '../domain/topUp'
import type { StepTick } from '../domain/transferTicks'
import { pounds } from './spendingFormat'
import './TopUpPicker.css'

type Props = {
  document: BudgetDocument
  /** The short pot (or account) to top up. */
  target: BudgetDestination
  shortPence: number
  today: string
  /** The page's clock, for the ticks. */
  now?: () => Date
  /** Every step is ticked and nothing is still to find: the top-up is made. */
  onSteps: (steps: TopUpStep[]) => void
}

/**
 * Topping up a short pot (no buffer): "Where do you want to take £X from?", Monzo Joint's main balance first and chosen,
 * then every other account and pot with what North has in it where it knows. The whole amount comes from the choice
 * unless it's lowered; while it doesn't cover everything, "£Y still to find" asks again. Each source becomes one step row,
 * ticked once the move is made. Check pots uses it, and Pay's "£X to move first".
 */
export function TopUpPicker({ document, target, shortPence, today, now = () => new Date(), onSteps }: Props) {
  const id = useId()
  const [chosen, setChosen] = useState<TopUpStep[]>([])
  const [ticks, setTicks] = useState<Record<string, StepTick>>({})
  const plan = topUpPlan(shortPence, chosen)
  const sources = topUpSources(document, target, today).filter(row => !plan.steps.some(step => sameDestination(step.source, row.source)))
  const [pick, setPick] = useState<string | null>(null)
  const [amount, setAmount] = useState<string | null>(null)
  const name = destinationNames(document.budget, document.household.adults)
  const targetPot = target.kind === 'pot' ? document.budget.pots.find(pot => pot.id === target.potId) : undefined
  const targetName = targetPot ? `the ${targetPot.name} pot` : name(target)
  const selected = sources.find(row => destinationKey(row.source) === pick) ?? sources[0]
  const amountText = amount ?? (plan.stillToFindPence / 100).toFixed(2)
  const typed = parsePence(amountText)
  const valid = typed !== null && typed > 0
  const stepName = (step: TopUpStep) => `Move from ${name(step.source)} into ${targetName}`
  const keyOf = (step: TopUpStep) => destinationKey(step.source)

  const take = () => {
    if (!selected || !valid) return
    setChosen(current => [...current, { source: selected.source, pence: Math.min(typed, plan.stillToFindPence) }])
    setPick(null); setAmount(null)
  }
  const tick = (key: string, pence: number | null) => {
    const next = { ...ticks }
    if (pence === null) delete next[key]
    else next[key] = { amountPence: pence, at: now().toISOString() }
    setTicks(next)
    if (!plan.stillToFindPence && plan.steps.every(step => next[keyOf(step)]?.amountPence === step.pence)) onSteps(plan.steps)
  }

  return <div className="top-up">
    {plan.steps.length > 0 && <ol className="step-list top-up-steps">
      {plan.steps.map(step => <StepRow key={keyOf(step)} stepKey={keyOf(step)} name={stepName(step)} amountPence={step.pence} ticks={ticks} onTick={tick} showTickedDay caption="Tick once it’s moved"/>)}
    </ol>}
    {plan.stillToFindPence > 0 && plan.steps.length > 0 && <p className="top-up-left">{pounds(plan.stillToFindPence)} still to find</p>}
    {plan.stillToFindPence > 0 && sources.length > 0 && <fieldset className="top-up-question">
      <legend>Where do you want to take {pounds(plan.stillToFindPence)} from?</legend>
      <div className="top-up-sources">
        {sources.map(row => {
          const key = destinationKey(row.source)
          return <label key={key} className="top-up-source">
            <input type="radio" name={`${id}-source`} checked={selected === row} onChange={() => setPick(key)}/>
            <span>{row.label}{row.northHasPence !== undefined ? ` · North has ${pounds(row.northHasPence)}` : ''}</span>
          </label>
        })}
      </div>
      <label className="top-up-amount">Amount<input inputMode="decimal" value={amountText} aria-invalid={!valid || undefined} onChange={event => setAmount(event.target.value)}/></label>
      <button type="button" className="primary-button" disabled={!valid} onClick={take}>Take it from here</button>
    </fieldset>}
    {plan.stillToFindPence > 0 && !sources.length && (plan.steps.length
      ? <p className="top-up-none">Every account and pot is in a step. Start again to take more from one of them.
        <button type="button" className="text-button" onClick={() => { setChosen([]); setTicks({}); setPick(null); setAmount(null) }}>Start again</button></p>
      : <p className="top-up-none">There’s no other account or pot to take {pounds(plan.stillToFindPence)} from.</p>)}
  </div>
}
