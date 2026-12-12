import { ListRow } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { monthSpending } from '../domain/cardSpending'
import { cardTracker } from '../domain/cardTracker'
import type { HouseholdState, SpendingPot } from '../domain/householdState'
import { formatGBP } from '../formatting/money'
import { potLines } from '../domain/sectionsModel'
import type { AppTarget } from '../state/targets'
import { ledgerMovedOf } from './transactionFilters'
import { TransactionsTable } from './TransactionsTable'
import { destinationNamer } from './cardLabels'
import { endedLineText, figureText } from './spendingPageRows'
import './SpendingPage.css'

type Props = {
  document: BudgetDocument
  month: string
  today: string
  state: HouseholdState
  person: string
  onOpenTarget?: (target: AppTarget) => void
  selectedPot: string | null
  onOpenPot: (potId: string, month?: string) => void
  onOpenTransaction?: (transactionId: string) => void
  onAddTransaction: () => void
  onUpload: () => void
  onClearPot: () => void
  onSort: () => void
  hasCard: boolean
  onOpenCardSettings?: () => void
}

/** The card's shared work, tracked pots, and day-grouped ledger. */
export function SpendingBody({ document, month, today, state, selectedPot, onOpenPot, onOpenTransaction, onAddTransaction, onUpload, onClearPot, onSort, hasCard, onOpenCardSettings }: Props) {
  const loop = hasCard ? state.spending?.loop : undefined
  const loopLines = loop && (loop.toSort > 0 || loop.toMovePence > 0) && <div className="spending-loop" aria-label="Card loop">
    {!!loop.toSort && <button type="button" onClick={onSort}><span className="spending-loop-label">{loop.toSort} to sort</span><span>Sort ›</span></button>}
    {!!loop.toMovePence && <button type="button" onClick={onSort}><span className="spending-loop-label">{formatGBP(loop.toMovePence / 100)} to move into the {cardTracker(document).cards.find(card => card.setAside)?.name ?? 'Amex'} pot</span><span>Move ›</span></button>}
  </div>
  const transactions = hasCard && <TransactionsTable document={document} onOpen={id => onOpenTransaction?.(id)} onBringIn={onUpload} movedOf={ledgerMovedOf(document, today)} onOpenMonth={onOpenPot} today={today} month={month} quickFilters initialPotId={selectedPot} onClearPot={onClearPot}/>
  const body = <div className="spending-page-body spending-v3-body">
    {!hasCard && <p className="spending-no-card">Add your card first · <button type="button" className="text-button" onClick={onOpenCardSettings}>Set up a card</button></p>}
    {loopLines}
    {transactions}
    {hasCard && <p className="spending-add-transaction"><button type="button" className="text-button" onClick={onAddTransaction}>Missing one? Add a transaction</button></p>}
  </div>
  return body
}

/** What a pot row needs: the now month's pots carry a figure; an earlier month's are guidance only. */
type PotRow = Pick<SpendingPot, 'potId' | 'name' | 'guidance'> & Partial<Pick<SpendingPot, 'figure' | 'outsidePence'>>
type PotRowGroup = { key: string; label: string; pots: PotRow[] }

export function SpendingPots({ document, month, today, state, person, onOpenTarget, selectedPot, onSelectPot }: Pick<Props, 'document' | 'month' | 'today' | 'state' | 'person' | 'onOpenTarget' | 'selectedPot'> & { onSelectPot: (potId: string) => void }) {
  const isCurrent = state.spending?.month === month
  const name = destinationNamer(document)
  const figures = monthSpending(document, month, today)
  // The model's owner groups for the month in view; an earlier month has none, so its pots are one flat list.
  const groups: PotRowGroup[] = isCurrent ? state.spending!.groups : [{ key: 'all', label: '', pots: potLines(document, month, today).filter(line => line.kind === 'tracked').map(line => ({
    potId: line.potId,
    name: line.owner === 'joint' ? document.budget.pots.find(pot => pot.id === line.potId)?.name ?? 'Pot' : name({ kind: 'pot', potId: line.potId }),
    guidance: endedLineText(line, figures.rows.find(row => row.key === `pot:${line.potId}`), month),
  })) }]
  const headed = groups.length > 1 || groups[0]?.key === 'needs-owner'
  const rows = (group: PotRowGroup) => group.pots.map(pot => {
    const outside = pot.outsidePence
    const guidance = `${pot.guidance}${outside ? ` · includes £${(outside / 100).toFixed(2)} spent outside the Amex` : ''}`
    const figure = pot.figure ? figureText({ figure: pot.figure }) : undefined
    const owner = group.key === 'needs-owner' || group.key === 'all' ? undefined : group.label
    return <li key={pot.potId}><ListRow title={pot.name} meta={guidance} trailing={figure && <span className={pot.figure?.kind === 'over' ? 'spending-pot-over' : undefined}>{figure}</span>} onOpen={() => onSelectPot(pot.potId)} label={`${[pot.name, owner].filter(Boolean).join(', ')}: ${[figure, guidance].filter(Boolean).join(', ')}`} aria-current={selectedPot === pot.potId ? 'true' : undefined}/></li>
  })
  return <section className="spending-pots-panel" aria-labelledby="spending-pots-heading">
    <header className="spending-pots-heading"><h2 id="spending-pots-heading">Pots</h2><button type="button" className="text-button" onClick={() => onOpenTarget?.({ flow: 'check', person })}>Check against Monzo <span aria-hidden="true">›</span></button></header>
    {headed
      ? groups.map(group => <div key={group.key} className="spending-pot-group">
        <div className="spending-pot-group-head">
          <h3 id={`spending-pots-${group.key}`}>{group.label}</h3>
          {group.key === 'needs-owner' && onOpenTarget && <button type="button" className="text-button" onClick={() => onOpenTarget({ view: 'settings', section: 'accounts' })}>Set owner <span aria-hidden="true">›</span></button>}
        </div>
        <ul className="spending-page-rows" aria-labelledby={`spending-pots-${group.key}`}>{rows(group)}</ul>
      </div>)
      : <ul className="spending-page-rows" aria-label="Your pots">{groups.flatMap(rows)}</ul>}
  </section>
}
