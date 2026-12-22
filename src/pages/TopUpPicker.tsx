import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { contentIcon, MoveStep } from '../components/ui'
import { destinationNames } from '../domain/accountNames'
import type { BudgetDocument } from '../domain/budgetDocument'
import { destinationKey, parsePence, sameDestination } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { destinationSide, type Side } from '../domain/ownership'
import { balanceAfter, topUpPlan, topUpSources, type TopUpSource, type TopUpStep } from '../domain/topUp'
import type { StepTick } from '../domain/transferTicks'
import { dayOf, pounds, signedPounds } from './spendingFormat'
import { useViewerPerson } from '../state/transferPerson'

type Props = {
  document: BudgetDocument
  /** The short pot (or account) to top up. */
  target: BudgetDestination
  shortPence: number
  today: string
  /** The page's clock, for the ticks. */
  now?: () => Date
  /** A source has been taken: from here on the amount asked for should stay as shown. */
  onStart?: () => void
  /** Every step is ticked and nothing is still to find: the top-up is made. */
  onSteps: (steps: TopUpStep[]) => void
  /** Each Sent it, or its undo (`at` null), for a page that saves a step as soon as it's made. `id` is that send's own. */
  onTick?: (step: TopUpStep, at: Date | null, id: string) => void
  /** For a page whose top-up records nothing against the source: say what it holds, not what it would hold after. */
  nowOnly?: boolean
}

/**
 * Topping up a short pot (no buffer): "Where do you want to take £X from?", every other account and pot, those on the
 * short pot's side first (Monzo Joint's main balance leading its side), with what North has where it knows. The whole amount comes from the choice
 * unless it's lowered. Nothing is chosen for you; while it doesn't cover everything, "£Y still to find" asks again. Each source becomes one move,
 * ticked with Sent it, and keeps its amount whatever changes meanwhile: someone may be at their bank with it. Check pots uses it, and Pay's "£X to move first". A source says what it would hold after, and
 * whose it is when it's on another side from the short pot.
 */
export function TopUpPicker({ document, target, shortPence, today, now = () => new Date(), onStart, onSteps, onTick, nowOnly }: Props) {
  const list = useRef<HTMLOListElement>(null)
  const id = useId()
  const [chosen, setChosen] = useState<TopUpStep[]>([])
  const [ticks, setTicks] = useState<Record<string, StepTick & { id: string }>>({})
  const [opened] = useState(() => Date.now().toString(36))
  const sends = useRef(0)
  // Sent before a Start again: already moved, so not asked for again, and handed over with the rest.
  const [sent, setSent] = useState<TopUpStep[]>([])
  const plan = { steps: chosen, stillToFindPence: topUpPlan(shortPence, [...sent, ...chosen]).stillToFindPence }
  // With nothing saved per tick, the document still counts money sent before a Start again as in its source.
  const stillThere = (row: TopUpSource): TopUpSource => onTick || row.northHasPence === undefined ? row
    : { ...row, northHasPence: row.northHasPence - sent.reduce((sum, step) => sum + (sameDestination(step.source, row.source) ? step.pence : 0), 0) }
  const sources = topUpSources(document, target, today).filter(row => !plan.steps.some(step => sameDestination(step.source, row.source))).map(stillThere)
  const [pick, setPick] = useState<string | null>(null)
  const [amount, setAmount] = useState<string | null>(null)
  const name = destinationNames(document.budget, document.household.adults)
  const targetPot = target.kind === 'pot' ? document.budget.pots.find(pot => pot.id === target.potId) : undefined
  const targetName = targetPot ? `the ${targetPot.name} pot` : name(target)
  const selected = sources.find(row => destinationKey(row.source) === pick)
  const amountText = amount ?? (plan.stillToFindPence / 100).toFixed(2)
  const typed = parsePence(amountText)
  const valid = typed !== null && typed > 0
  const taking = valid ? Math.min(typed, plan.stillToFindPence) : plan.stillToFindPence
  const person = useViewerPerson(document.household.adults.map(adult => adult.id))
  const ownSide = destinationSide(document, target)
  const moneyOf = (side: Side) => side === 'household' ? 'household money' : side === person ? 'your money'
    : `${document.household.adults.find(adult => adult.id === side)?.name ?? 'Someone'}’s money`
  const holds = (northHasPence: number) => {
    const after = balanceAfter({ northHasPence }, taking)
    return `${signedPounds(northHasPence)} now${nowOnly || after < 0 ? '' : `, ${signedPounds(after)} after`}`
  }
  const facts = (row: TopUpSource) => [
    row.northHasPence === undefined ? '' : holds(row.northHasPence),
    row.side === ownSide ? '' : moneyOf(row.side),
  ].filter(Boolean)
  // Taking an amount adds a step: go to it, so it can be sent from the keyboard.
  useEffect(() => { list.current?.querySelectorAll<HTMLElement>(':scope > li').item(chosen.length - 1)?.querySelector('button')?.focus() }, [chosen.length])
  const stepText = (step: TopUpStep) => `Move ${pounds(step.pence)} from ${name(step.source)} into ${targetName}`
  const keyOf = (step: TopUpStep) => destinationKey(step.source)

  const take = () => {
    if (!selected || !valid) return
    onStart?.()
    setChosen(current => [...current, { source: selected.source, pence: Math.min(typed, plan.stillToFindPence) }])
    setPick(null); setAmount(null)
  }
  const startAgain = () => {
    setSent(current => [...current, ...plan.steps.filter(step => ticks[keyOf(step)])])
    setChosen([]); setTicks({}); setPick(null); setAmount(null)
  }
  const tick = (key: string, pence: number | null) => {
    const next = { ...ticks }, at = now()
    const id = pence === null ? ticks[key]!.id : `${opened}-${++sends.current}`
    if (pence === null) delete next[key]
    else next[key] = { amountPence: pence, at: at.toISOString(), id }
    setTicks(next)
    const step = plan.steps.find(row => keyOf(row) === key)
    if (step) onTick?.(step, pence === null ? null : at, id)
    if (!plan.stillToFindPence && plan.steps.every(step => next[keyOf(step)]?.amountPence === step.pence)) onSteps([...sent, ...plan.steps])
  }

  if (!plan.steps.length && !plan.stillToFindPence) return null
  return <div className="top-up">
    {plan.steps.length > 0 && <ol ref={list} className="steps" aria-label="Moves for the top-up">
      {plan.steps.map(step => { const made = ticks[keyOf(step)]; return <MoveStep key={keyOf(step)} text={stepText(step)} copyPence={step.pence} done={!!made} state={made && `Sent ${dayOf(made.at)}`} onSent={() => tick(keyOf(step), step.pence)} onUndo={() => tick(keyOf(step), null)}/> })}
    </ol>}
    {plan.stillToFindPence > 0 && plan.steps.length > 0 && <p className="top-up__left">{pounds(plan.stillToFindPence)} still to find</p>}
    {plan.stillToFindPence > 0 && sources.length > 0 && <fieldset className="form-part top-up__question">
      <legend>Where do you want to take {pounds(plan.stillToFindPence)} from?</legend>
      <div className="top-up__sources">
        {sources.map(row => {
          const key = destinationKey(row.source)
          return <label key={key} className="pot-option">
            <input type="radio" name={`${id}-source`} checked={selected === row} onChange={() => setPick(key)}/>
            <span>{row.label}{facts(row).map(fact => <Fragment key={fact}>{' '}<span className="supporting top-up__fact">{fact}</span></Fragment>)}</span><Check className="pot-option__tick" {...contentIcon}/>
          </label>
        })}
      </div>
      <label className="spending-field top-up__amount">Amount<span className="budget-money-field"><input inputMode="decimal" value={amountText} aria-invalid={!valid || undefined} onChange={event => setAmount(event.target.value)}/></span></label>
      {valid && selected?.northHasPence !== undefined && Math.min(typed, plan.stillToFindPence) > selected.northHasPence && <p className="supporting">North has only {pounds(selected.northHasPence)} there.</p>}
      <button type="button" className="button button--primary form-start" disabled={!valid || !selected} onClick={take}>Take it from here</button>
    </fieldset>}
    {plan.stillToFindPence > 0 && !sources.length && (plan.steps.length
      ? <><p>Every account and pot is in a step. Start again to take more from one of them.</p><button type="button" className="button button--outline form-start" onClick={startAgain}>Start again</button></>
      : <p>There’s no other account or pot to take {pounds(plan.stillToFindPence)} from.</p>)}
  </div>
}
