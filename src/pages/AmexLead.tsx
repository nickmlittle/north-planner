import { ChevronRight } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, monthOf } from '../domain/cardTracker'
import { householdState } from '../domain/householdState'
import { billRowText } from '../domain/sectionsModel'
import { statementKeys, statementSummary, type StatementSummary } from '../domain/cardStatements'
import { billName, signedPounds } from './spendingFormat'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import { shortAccountLabels } from './budgetLabels'
import { destinationNamer } from './cardLabels'
import './AmexLead.css'

type Props = {
  document: BudgetDocument
  today: string
  /** A bill's page: to pay it, or its record once paid. */
  onOpenBill: (key: string) => void
  onOpenPaidBills: () => void
  /** The Amex pot's page. */
  onOpenPot?: (potId: string, month: string) => void
}

/**
 * Spending › Amex opens with Home's Amex row, word for word (K1, C5): the status line, then one row per bill in play,
 * each opening its bill. Then Paid bills and the Amex pot, as links.
 */
export function AmexLead({ document, today, onOpenBill, onOpenPaidBills, onOpenPot }: Props) {
  const names = shortAccountLabels(document.budget.accounts, document.household.adults)
  const person = devicePerson(useStoredTransferPerson(), document.household.adults.map(adult => adult.id))
  const state = householdState(document, today, person, { nameDestination: destinationNamer(document), nameAccount: id => names.get(id) ?? 'Account' })
  const row = state.rows.amex
  const amex = state.amex
  const [status] = row?.lines ?? []
  const tracker = cardTracker(document)
  // Without an Amex pot there's no float or To move: each unpaid bill is its total.
  const plain = amex ? [] : statementKeys(tracker).map(key => statementSummary(document, key, today)).filter((bill): bill is StatementSummary => !!bill && !bill.settled && bill.transactions > 0)
    .map(bill => ({ key: bill.key, text: `${billName(bill.closeDate, bill.open)} · ${signedPounds(bill.totalPence)}` }))
  const bills = amex ? amex.bills.map(bill => ({ key: bill.key, text: billRowText(bill) })) : plain
  const potId = tracker.cards.find(card => card.setAside)?.setAside?.potId
  const pot = document.budget.pots.find(item => item.id === potId)
  return <section className="amex-lead" aria-label={`${tracker.cards[0]?.name ?? 'Card'} now`}>
    {row && <p className={`amex-lead-status is-${row.state}`}>{status}</p>}
    {bills.length > 0 && <ul className="amex-lead-bills" aria-label="Bills in play">{bills.map(bill => <li key={bill.key}>
      <button type="button" className="amex-lead-bill" onClick={() => onOpenBill(bill.key)}><span>{bill.text}</span><ChevronRight aria-hidden="true"/></button>
    </li>)}</ul>}
    <p className="amex-lead-links">
      <button type="button" className="text-button" onClick={onOpenPaidBills}>Paid bills</button>
      {pot && onOpenPot && <button type="button" className="text-button" onClick={() => onOpenPot(pot.id, monthOf(today))}>The {pot.name} pot</button>}
    </p>
  </section>
}
