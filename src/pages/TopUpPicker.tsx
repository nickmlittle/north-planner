import { useEffect, useId, useRef, useState } from 'react'
import { MoveStep } from '../components/ui'
import { destinationNames } from '../domain/accountNames'
import { bankMakesMove } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import { destinationKey, parsePence, sameDestination } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { holdsEnough, topUpPlan, topUpSources, usualFirst, type TopUpSource, type TopUpStep } from '../domain/topUp'
import type { StepTick } from '../domain/transferTicks'
import { timeWhen } from '../formatting/time'
import { useBankCheck } from '../state/useBankCheck'
import { SourceOption } from './SourceOption'
import { pounds } from './spendingFormat'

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
  /** The target's usual cover: listed first, tagged, and chosen when this opens. */
  usual?: BudgetDestination
  /** The source chosen when this opens instead, by its key, and each one chosen from then on. */
  picked?: string
  onPick?: (key: string) => void
}

/**
 * Topping up a short pot (no buffer): "Where do you want to take £X from?", every other account and pot, those on the
 * short pot's side first (Monzo Joint's main balance leading its side), with what North has where it knows. The whole amount comes from the choice
 * unless it's lowered. Nothing is chosen for you but a usual cover; while it doesn't cover everything, "£Y still to find" asks again. Each source becomes one move,
 * ticked with Sent it, and keeps its amount whatever changes meanwhile: someone may be at their bank with it. Check pots uses it, and Pay's "£X to move first". A source says what it would hold after, and
 * whose it is when it's on another side from the short pot. A move the bank shows is ticked by it, so it has only Copy.
 */
export function TopUpPicker({ document, target, shortPence, today, now = () => new Date(), onStart, onSteps, onTick, nowOnly, usual, picked, onPick }: Props) {
  const list = useRef<HTMLOListElement>(null)
  const { stale } = useBankCheck(document, today)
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
  const sources = usualFirst(topUpSources(document, target, today, stale), usual).filter(row => !plan.steps.some(step => sameDestination(step.source, row.source))).map(stillThere)
  const [pick, setPick] = useState<string | null>(() => picked ?? (usual ? destinationKey(usual) : null))
  const [amount, setAmount] = useState<string | null>(null)
  const name = destinationNames(document.budget, document.household.adults)
  const targetPot = target.kind === 'pot' ? document.budget.pots.find(pot => pot.id === target.potId) : undefined
  const targetName = targetPot ? `the ${targetPot.name} pot` : name(target)
  const selected = sources.find(row => destinationKey(row.source) === pick)
  const amountText = amount ?? (plan.stillToFindPence / 100).toFixed(2)
  const typed = parsePence(amountText)
  const valid = typed !== null && typed > 0
  const taking = valid ? Math.min(typed, plan.stillToFindPence) : plan.stillToFindPence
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
    if (!plan.stillToFindPence && plan.steps.every(step => bankMakesMove(document, step.source, target) || next[keyOf(step)]?.amountPence === step.pence)) onSteps([...sent, ...plan.steps])
  }

  if (!plan.steps.length && !plan.stillToFindPence) return null
  return <div className="top-up">
    {plan.steps.length > 0 && <ol ref={list} className="steps" aria-label="Moves for the top-up">
      {plan.steps.map(step => { const made = ticks[keyOf(step)]; return <MoveStep key={keyOf(step)} text={stepText(step)} copyPence={step.pence} done={!!made} state={made && `Sent ${timeWhen(made.at, today)}`} onSent={bankMakesMove(document, step.source, target) ? undefined : () => tick(keyOf(step), step.pence)} onUndo={() => tick(keyOf(step), null)}/> })}
    </ol>}
    {plan.stillToFindPence > 0 && plan.steps.length > 0 && <p className="top-up__left">{pounds(plan.stillToFindPence)} still to find</p>}
    {plan.stillToFindPence > 0 && sources.length > 0 && <fieldset className="form-part top-up__question">
      <legend>Where do you want to take {pounds(plan.stillToFindPence)} from?</legend>
      <div className="top-up__sources">
        {sources.map(row => {
          const key = destinationKey(row.source)
          return <SourceOption key={key} document={document} target={target} row={row} takePence={taking} nowOnly={nowOnly} name={`${id}-source`}
            checked={selected === row} tag={sameDestination(row.source, usual) ? `Usual cover for ${targetPot?.name ?? name(target)}` : undefined} onChoose={() => { setPick(key); onPick?.(key) }}/>
        })}
      </div>
      <label className="spending-field top-up__amount">Amount<span className="budget-money-field"><input inputMode="decimal" value={amountText} aria-invalid={!valid || undefined} onChange={event => setAmount(event.target.value)}/></span></label>
      {valid && selected?.northHasPence !== undefined && !holdsEnough(selected, taking) && <p className="supporting">North has only {pounds(selected.northHasPence)} there.</p>}
      <button type="button" className="button button--primary form-start" disabled={!valid || !selected} onClick={take}>Take it from here</button>
    </fieldset>}
    {plan.stillToFindPence > 0 && !sources.length && (plan.steps.length
      ? <><p>Every account and pot is in a step. Start again to take more from one of them.</p><button type="button" className="button button--outline form-start" onClick={startAgain}>Start again</button></>
      : <p>There’s no other account or pot to take {pounds(plan.stillToFindPence)} from.</p>)}
  </div>
}
