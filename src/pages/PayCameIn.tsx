import { isStaleExtra } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import { extraSteps, liveOn, payInNeeds } from '../domain/liveOn'
import { payState } from '../domain/payConfirmation'
import type { AppTarget } from '../state/targets'
import { useBankCheck } from '../state/useBankCheck'
import { plural, pounds } from './spendingFormat'

/** On Payday, for someone who lives on a set amount: what came in, and the way to change it or make the moves it needs. */
export function PayCameIn({ document, month, person, today, onOpen }: { document: BudgetDocument; month: string; person: string; today: string; onOpen: (target: AppTarget) => void }) {
  const { stale } = useBankCheck(document, today)
  const state = liveOn(document.budget, person, month) && payState(document, month, person, today)
  if (!state || state === 'not-due') return null
  const came = document.payConfirmations?.[month]?.[person]?.amountPence, needs = payInNeeds(document, month, person, today)
  const steps = extraSteps(document, month, person, today), left = steps.filter(step => step.amountPence && !isStaleExtra(document, steps, step, stale)).length
  return <div className="payday-note">
    <p className="section-note">{came === undefined ? 'How much of your pay came in?' : `${pounds(came)} of pay came in.${left ? ` ${plural(left, 'move')} to make before your usual ones.` : ''}`}</p>
    <button type="button" className="button button--outline" onClick={() => onOpen({ flow: 'transfers', month, person })}>{needs === 'amount' ? 'Say how much' : left ? 'Do them' : 'Change'}</button>
  </div>
}
