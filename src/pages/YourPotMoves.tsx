import { useRef } from 'react'
import { movedApart } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import { sumOf } from '../domain/northMoves'
import { stepOpen, toMake } from '../domain/paydayFlow'
import type { AwaitedSend } from '../domain/paydayMoves'
import type { PaydayStepLine } from '../domain/sectionsModel'
import { list } from '../formatting/list'
import type { BankCheck } from '../state/useBankCheck'
import { stepsLine } from './bankText'
import { shortAccountLabels } from './budgetLabels'
import { TICK_DONE, useListFocus } from './moveListWords'
import { PaydayByHand, PaydayExtraRows, PaydayPotRow, PaydayPress } from './NorthPaydayParts'
import { movePence, readyText, yoursTitle } from './paydayText'
import { pounds } from './spendingFormat'
import type { NorthPayday } from './useNorthPayday'

/**
 * Your moves between your own account and its linked pots, in one list, once North can make them (`useNorthPayday`). It
 * comes after your sends, because they're what the money arrives by. A move North can't make is under the button, with Copy.
 */
export function YourPotMoves({ steps, waits, onDone, onSent, onUndo, onLeave, onAnswer, onNext, onBack, onSettings, ...shared }: {
  document: BudgetDocument; month: string; today: string; viewer: string; north: NorthPayday; check: BankCheck
  steps: readonly PaydayStepLine[]
  /** The sends those still to make wait for. */
  waits: readonly AwaitedSend[]
  /** False while a press can only be meant for what was there before. */
  settled: () => boolean
  onDone: (step: PaydayStepLine) => void; onSent: (step: PaydayStepLine) => void; onUndo: (step: PaydayStepLine) => void; onLeave: (step: PaydayStepLine) => void
  onAnswer: () => void
  /** On, with whatever is left still to make. */
  onNext: () => void
  onBack?: () => void
  onSettings?: () => void
}) {
  const { document, month, viewer, north, check, settled } = shared, listRef = useRef<HTMLDivElement>(null)
  useListFocus(listRef)
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults), from = [...new Set(steps.map(step => step.from))].map(id => labels.get(id) ?? 'your account')
  const yours = steps.filter(step => north.isTheirs(step.id)), inList = steps.filter(step => !yours.includes(step)), open = steps.filter(toMake), press = (run: () => void) => () => { if (settled()) run() }
  const row = (step: PaydayStepLine) => <PaydayPotRow key={step.id} {...shared} step={step} onDone={() => onDone(step)} onSent={() => onSent(step)} onUndo={() => onUndo(step)} onLeave={() => onLeave(step)}/>
  const lede = north.isAsking ? TICK_DONE : [waits.length ? readyText(document, waits, viewer) : `From ${list(from)}.${north.canMove ? ` North can move ${north.canMove === 1 ? 'this' : 'these'} for you.` : ''}`, stepsLine(document, steps.filter(step => check.stale.has(step.to)), check)].filter(Boolean).join(' ')
  // What the list comes to, made or not.
  const total = pounds(sumOf(inList.map(step => ({ pence: north.of(step.id)?.pence ?? movedApart(document, step, check.moved(month))?.pence ?? movePence(step) })))), pots = inList.length === 1 ? 'your pot' : 'your pots'
  const theirs = yours.length > 0 && <section className="funnel-yours" aria-labelledby="your-own">
    <h2 className="pot-group" id="your-own">{yoursTitle(document, yours)}</h2>
    <ul className="funnel-list card" aria-labelledby="your-own">{yours.map(row)}</ul>
  </section>
  return <>
    <div className="funnel-back">{onBack && <button type="button" className="button button--quiet" onClick={press(onBack)}>Back</button>}</div>
    <div>
      <h1 tabIndex={-1}>{!inList.length ? 'Your pot moves' : inList.some(stepOpen) ? `Move ${total} into ${pots}` : `${total} moved into ${pots}`}</h1>
      <p className="funnel-lede">{lede}</p>
    </div>
    <PaydayByHand {...{ document, north }}/>
    <div className="funnel-moves" ref={listRef} tabIndex={-1}>
      {inList.length + north.list.extra.length > 0 && <ul className="funnel-list card">{inList.map(row)}<PaydayExtraRows {...{ document, north, settled }}/></ul>}
      {!inList.length && theirs}
      <div className="funnel-actions">
        <PaydayPress {...{ document, north, settled, onAnswer }} potId={steps[0]!.to} done={steps.some(step => !stepOpen(step))} {...onSettings ? { onSettings } : {}}/>
        {north.list.button?.kind !== 'moving' && <button type="button" className={`button button--${north.hasPress ? 'quiet' : 'primary'}`} onClick={press(onNext)}>{open.length ? 'Skip for now' : 'Next'}</button>}
      </div>
    </div>
    {inList.length > 0 && theirs}
  </>
}
