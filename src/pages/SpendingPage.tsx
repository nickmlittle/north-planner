import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { ListRow, Section } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { monthSpending } from '../domain/cardSpending'
import { cardTracker, monthOf } from '../domain/cardTracker'
import type { HouseholdState } from '../domain/householdState'
import { potLines, sectionTarget, type PotLine } from '../domain/sectionsModel'
import { formatMonth } from '../formatting/month'
import type { AppTarget } from '../state/targets'
import { AmexLead } from './AmexLead'
import { destinationNamer } from './cardLabels'
import { HomeSpending } from './HomeSpending'
import { endedLineText, exceptionTask, potGroups, potLineText } from './spendingPageRows'
import { TransactionsTable } from './TransactionsTable'
import { ledgerMovedOf } from './transactionFilters'
import './SpendingPage.css'

type Props = {
  document: BudgetDocument
  month: string
  today: string
  /** Home's answer, for the now month (K1). Another month reads its own pot lines. */
  state: HouseholdState
  /** The device's person (`north.transferPerson`), or `both`. */
  person: string
  onOpenPot: (potId: string, month?: string) => void
  /** "How November went ›". */
  onOpenWent: (month: string) => void
  /** The exception line: lands where Home's task does (§2.6). */
  onOpenTarget?: (target: AppTarget) => void
  /** The Amex: a bill's page, Paid bills, and a ledger row on Spending › Amex. */
  onOpenBill?: (key: string) => void
  onOpenPaidBills?: () => void
  onOpenTransaction?: (transactionId: string) => void
  onBringIn: () => void
  /** An earlier month's What happened, between its pots and its ledger. */
  children?: ReactNode
}

/**
 * Spending's page (sections plan §1.4): Home's Spending section word for word, at most one exception line, Bills and
 * savings, your pots then the other person's, then the Amex and its ledger. Every pot shows, a quiet one as a short row.
 * An earlier month (Spending › <Month>) shows how each pot ended, from that month's figures, then What happened
 * (`children`) and the month's ledger, with no exception line and no live Amex figures.
 */
export function SpendingBody({ document, month, today, state, person, onOpenPot, onOpenWent, onOpenTarget, onOpenBill, onOpenPaidBills, onOpenTransaction, onBringIn, children }: Props) {
  const now = month === state.month
  const ended = month < monthOf(today)
  const lines = now ? state.pots : potLines(document, month, today)
  const figures = ended ? monthSpending(document, month, today) : undefined
  const name = destinationNamer(document)
  const potName = (line: PotLine) => line.owner === 'joint' ? document.budget.pots.find(pot => pot.id === line.potId)?.name ?? 'Pot' : name({ kind: 'pot', potId: line.potId })
  const text = (line: PotLine) => figures ? endedLineText(line, figures.rows.find(item => item.key === `pot:${line.potId}`), month) : potLineText(line, month, ended)
  const row = (line: PotLine, title = potName(line)) => <li key={line.potId}>
    <ListRow title={title} meta={text(line)} tone={line.kind === 'tracked' && (line.answer.left ?? 0) < 0 ? 'critical' : 'neutral'} onOpen={() => onOpenPot(line.potId, month)} label={`${title}: ${text(line)}`}/>
  </li>
  const spending = now && state.spending?.month === month ? state.spending : undefined
  const shown = new Set(spending?.pots.map(pot => pot.potId))
  const quiet = lines.filter(line => line.kind === 'tracked' && !shown.has(line.potId))
  const quietList = quiet.length > 0 && <ul className="spending-page-rows" aria-label={spending ? 'Other Tracked pots' : 'Tracked pots'}>{quiet.map(line => row(line))}</ul>
  const bills = lines.filter(line => line.kind === 'carry' || line.kind === 'saveup')
  const adults = document.household.adults
  const groups = potGroups(lines.filter(line => line.kind === 'funded'), person, adults)
  const exception = now ? exceptionTask(state) : undefined
  const card = cardTracker(document).cards[0]
  return <div className="spending-page-body">
    {spending ? <HomeSpending spending={spending} title="Tracked pots" onOpenPot={potId => onOpenPot(potId, month)} onOpenWent={onOpenWent}>{quietList}</HomeSpending>
      : quiet.length > 0 && <Section title="Tracked pots">{quietList}</Section>}
    {exception && <p className="spending-page-exception">
      <button type="button" className="text-button" onClick={() => onOpenTarget?.(sectionTarget(exception, state.month) as AppTarget)}>{exception.title}{exception.meta && ` · ${exception.meta}`}<ChevronRight aria-hidden="true"/></button>
    </p>}
    {bills.length > 0 && <Section title="Bills and savings"><ul className="spending-page-rows" aria-label="Bills and savings">{bills.map(line => row(line))}</ul></Section>}
    {groups.map(group => <Section key={group.key} title={group.title}>
      <ul className="spending-page-rows" aria-label={group.title}>{group.lines.map(line => row(line, document.budget.pots.find(pot => pot.id === line.potId)?.name ?? 'Pot'))}</ul>
    </Section>)}
    {children}
    {ended && card && <Section title={`${formatMonth(month).split(' ')[0]}’s transactions`}>
      <TransactionsTable document={document} month={month} onOpen={id => onOpenTransaction?.(id)} onBringIn={onBringIn} movedOf={ledgerMovedOf(document, today)} onOpenMonth={onOpenPot} today={today}/>
    </Section>}
    {now && card && <Section title={card.name}>
      <AmexLead document={document} today={today} onOpenBill={key => onOpenBill?.(key)} onOpenPaidBills={() => onOpenPaidBills?.()} onOpenPot={onOpenPot}/>
      <TransactionsTable document={document} onOpen={id => onOpenTransaction?.(id)} onBringIn={onBringIn} movedOf={ledgerMovedOf(document, today)} onOpenMonth={onOpenPot} today={today}/>
    </Section>}
  </div>
}
