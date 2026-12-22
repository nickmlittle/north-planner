import { Fragment } from 'react'
import { Check } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { destinationSide } from '../domain/ownership'
import { balanceAfter, type TopUpSource } from '../domain/topUp'
import { useViewerPerson } from '../state/transferPerson'
import { signedPounds } from './spendingFormat'

/**
 * One place money for a short pot can come from, as a radio: what North has there now and what would be left after, where
 * it knows, whose it is when it's on another side from the short pot, and `tag`, what it is to that pot.
 */
export function SourceOption({ document, target, row, takePence, nowOnly, name, checked, tag, onChoose }: {
  document: BudgetDocument
  /** The short pot (or account). */
  target: BudgetDestination
  row: TopUpSource
  takePence: number
  /** Leave out what would be left: nothing is recorded against the source. */
  nowOnly?: boolean
  /** The radio group's name. */
  name: string
  checked: boolean
  tag?: string
  onChoose: () => void
}) {
  const { adults } = document.household
  const person = useViewerPerson(adults.map(adult => adult.id))
  const holds = (northHasPence: number) => {
    const after = balanceAfter({ northHasPence }, takePence)
    return `${signedPounds(northHasPence)} now${nowOnly || after < 0 ? '' : `, ${signedPounds(after)} after`}`
  }
  const facts = [
    row.northHasPence === undefined ? '' : holds(row.northHasPence),
    row.side === destinationSide(document, target) ? '' : row.side === 'household' ? 'household money' : row.side === person ? 'your money'
      : `${adults.find(adult => adult.id === row.side)?.name ?? 'Someone'}’s money`,
  ].filter(Boolean)
  return <label className="pot-option">
    <input type="radio" name={name} checked={checked} onChange={onChoose}/>
    <span>{row.label}{facts.map(fact => <Fragment key={fact}>{' '}<span className="supporting top-up__fact">{fact}</span></Fragment>)}{tag && <>{' '}<span className="top-up__tag">{tag}</span></>}</span><Check className="pot-option__tick" {...contentIcon}/>
  </label>
}
