import { ListRow, Section } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { shiftMonth } from '../domain/cardTracker'
import type { MonthHappened, MonthSummary } from '../domain/monthSummary'
import { formatMonth } from '../formatting/month'
import { dayDate, destinationNamer } from './cardLabels'
import { wentText } from './closeText'
import { billName, dayOf, pounds } from './spendingFormat'
import './MonthSummaryCard.css'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/** Spending › <Month>'s lead and Close's record: How <Month> went, word for word. */
export function MonthWent({ document, summary }: { document: BudgetDocument; summary: MonthSummary }) {
  const name = monthName(summary.month)
  return <section className="month-summary" aria-label={`How ${name} went`}>
    <h2>How {name} went</h2>
    <p className="month-summary-verdict">{wentText(document, summary)}</p>
  </section>
}

type HappenedProps = {
  document: BudgetDocument
  month: string
  summary: MonthSummary | null
  happened: MonthHappened
  /** Close <Month>: its record, where a cover is ticked as moved. */
  onOpenClose?: () => void
  onOpenPayday?: () => void
  onOpenBill?: (key: string) => void
}

/**
 * What happened in an earlier month (Spending › <Month>): Close's moves, the payday, the pots checked in it and its
 * bills. Each row opens its record. There are no live Amex figures and no checks here.
 */
export function MonthHappenedSection({ document, month, summary, happened, onOpenClose, onOpenPayday, onOpenBill }: HappenedProps) {
  const destination = destinationNamer(document)
  const nextName = monthName(shiftMonth(month, 1))
  const rows: Array<{ key: string; title: string; meta?: string; onOpen?: () => void }> = [
    ...(summary?.covers ?? []).map(row => ({ key: `cover:${row.potId}`, title: `${row.name} · ${pounds(row.pence)} covered`, meta: row.source.kind === 'next-month' ? `from ${nextName}’s ${row.name} · moves no money` : `from ${destination(row.source)} · ${row.ticked ? 'moved' : 'not moved yet'}`, ...onOpenClose ? { onOpen: onOpenClose } : {} })),
    ...(summary?.leftovers ?? []).map(row => ({ key: `left:${row.potId}`, title: `${row.name} · ${pounds(row.leftPence)} left`, meta: `stayed in ${row.name}`, ...onOpenClose ? { onOpen: onOpenClose } : {} })),
    ...happened.payday ? [{ key: 'payday', title: 'Payday', meta: happened.payday.done === happened.payday.total ? `all ${happened.payday.total} sent` : `${happened.payday.done} of ${happened.payday.total} sent`, ...onOpenPayday ? { onOpen: onOpenPayday } : {} }] : [],
    ...happened.checked ? [{ key: 'checked', title: 'Pots checked', meta: `${happened.checked.count} in ${monthName(month)} · last ${dayOf(happened.checked.lastAt)}` }] : [],
    ...happened.bills.map(bill => ({ key: bill.key, title: `${billName(bill.closeDate, bill.open)} · ${pounds(bill.totalPence)}`, meta: bill.settled ? bill.settledAt ? `paid ${dayOf(bill.settledAt)}` : 'paid' : bill.open ? `closes ${dayDate(bill.closeDate)}` : `due ${dayDate(bill.dueDate)}`, ...onOpenBill ? { onOpen: () => onOpenBill(bill.key) } : {} })),
  ]
  if (!rows.length) return null
  return <Section title="What happened">
    <ul className="spending-page-rows" aria-label="What happened">{rows.map(row => <li key={row.key}>
      <ListRow title={row.title} meta={row.meta} {...row.onOpen ? { onOpen: row.onOpen, label: `${row.title}: ${row.meta}` } : {}}/>
    </li>)}</ul>
  </Section>
}
