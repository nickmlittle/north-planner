import type { ImpactResult } from '../domain/budgetImpact'
import type { BudgetDocument } from '../domain/budgetDocument'
import { balanceLabel, formatGBP } from '../formatting/money'

/** "£102.38 less". */
const by = (before: number, after: number) => `${formatGBP(Math.abs(after - before) / 100)} ${after < before ? 'less' : 'more'}`

/**
 * What a change does, directly above the button that commits it: when it applies, the spare money before and after, and who
 * pays more or less. When no one's share moves (an item sent to another pot), it's the accounts instead. `compact` keeps to
 * one line where the form already shows each person's part. Without a result it's just when it applies; an error offers a retry.
 */
export function ImpactPreview({ scopeText, scopeId, result, document, compact = false, onRetry }: {
  /** When it applies: a phrase ("From January 2027") leads the figures; a sentence stands before them. */
  scopeText: string
  scopeId?: string
  result?: ImpactResult
  document: BudgetDocument
  compact?: boolean
  onRetry?: () => void
}) {
  const scope = <span id={scopeId} className="impact__scope">{scopeText}</span>
  if (!result) return <p className="impact">{scope}</p>
  if ('error' in result) return <div className="impact"><p>{scope}</p><p role="alert">{result.error}{onRetry && <> <button type="button" className="button button--quiet" onClick={onRetry}>Retry</button></>}</p></div>
  const { impact } = result
  const people = impact.people.filter(person => person.beforePence !== person.afterPence)
    .map(person => `${document.household.adults.find(row => row.id === person.personId)?.name ?? 'Person'} ${by(person.beforePence, person.afterPence)}`)
  const accounts = people.length ? [] : impact.accounts.filter(account => account.beforePence !== account.afterPence)
    .map(account => `${document.budget.accounts.find(row => row.id === account.accountId)?.name ?? 'Account'} ${by(account.beforePence, account.afterPence)}`)
  const parts = compact ? accounts : [...people, ...accounts]
  return <section className="impact" aria-label="Impact preview">
    <p>{scope}{scopeText.endsWith('.') ? ' ' : compact ? ' · ' : ': '}<span className="impact__change">{balanceLabel(impact.beforeBalancePence)} → <strong>{balanceLabel(impact.afterBalancePence)}</strong></span></p>
    {parts.length > 0 && <p className="supporting">{parts.join(' · ')}</p>}
    {impact.incomplete && <p>Some items can’t be funded yet.</p>}
  </section>
}
