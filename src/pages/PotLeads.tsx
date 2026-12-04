import type { ReactNode } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { shiftMonth } from '../domain/cardTracker'
import { ChevronRight } from 'lucide-react'
import { balanceByMonth, carriedOverByMonth, moneyIn, recentMonths } from '../domain/potSum'
import type { PotLine } from '../domain/sectionsModel'
import type { MonthBill } from '../domain/recurringBills'
import { Section } from '../components/ui'
import { formatMonth } from '../formatting/month'
import { dayOf, plural, pounds, signedPounds } from './spendingFormat'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/** How many months a pot page's Months list goes back. Trends holds the rest (sections plan §1.4). */
const POT_MONTHS = 6

/** Held in the pot (D11): items ticked Back, not spent and not moved until the refund (or Not coming back). Nothing when none. */
export function HeldLine({ pence }: { pence: number }) {
  return pence > 0 ? <p className="pot-lead-held">{pounds(pence)} expecting back<small> · held here until the refund (or Not coming back), not spent</small></p> : null
}

/** Can we afford… from a Tracked pot's page (§1.4 Try): one row that opens the sheet with this pot chosen. */
export function AffordRow({ onOpen }: { onOpen: () => void }) {
  return <p className="pot-afford"><button type="button" className="text-button" onClick={onOpen}>Can we afford…</button><small> an amount before you spend it</small></p>
}

/** A text button with the chevron that every "… ›" link on the pot page uses. */
const Go = ({ label, onClick, aria }: { label: string; onClick: () => void; aria?: string }) => <button type="button" className="text-button pot-go" onClick={onClick} aria-label={aria}>{label}<ChevronRight aria-hidden="true"/></button>

/** Last month's money in the pot, named (§2.7 rule 2): "£12.30 is November's money left · stays when November closes". */
function lastMonthText(month: string, pence: number) {
  const name = monthName(shiftMonth(month, -1))
  return pence > 0 ? `${pounds(pence)} is ${name}’s money left · stays when ${name} closes` : `${pounds(-pence)} is ${name}’s over · covered when ${name} closes`
}

/**
 * Its money (§1.4): what the bank should show for the pot, with the Amex's share still to move named (C4), then the gap
 * named part by part. Only a gap North can't name says "Not explained · Check ›". Carry pots add how many bills are
 * paid; a Funded only pot shows its balance only once it's been checked. `children` is the fold that shows the sums.
 */
export function ItsMoney({ line, month, bank, bills, toMovePence = 0, onCheck, children }: { line: PotLine; month: string; bank: string; bills: readonly MonthBill[]; /** The Amex's share still in the pot, for a pot not checked yet (C4). */ toMovePence?: number; /** Check ›: the Check pots flow, scoped to this pot. */ onCheck?: () => void; children?: ReactNode }) {
  const monzo = line.monzo
  if (line.kind === 'funded' && !monzo && toMovePence <= 0) return null
  const parts = monzo?.parts
  const paid = bills.filter(bill => bill.state === 'paid').length
  const checked = !!line.lastCheck
  const head = monzo ? [`${pounds(monzo.expected)} ${checked ? 'in' : 'should be in'} ${bank}`, parts?.toMove ? `${pounds(parts.toMove)} of it the Amex’s, to move` : ''] : [toMovePence > 0 ? `${pounds(toMovePence)} here is the Amex’s, to move` : 'Not checked yet']
  if (line.kind === 'carry' && bills.length) head.push(`${paid} of ${plural(bills.length, 'bill')} paid`)
  return <Section title="Its money">
    <p className="pot-money">{head.filter(Boolean).join(' · ')}</p>
    {line.kind === 'tracked' && parts && <>
      {!!parts.lastMonthLeft && <p className="pot-gap">{lastMonthText(month, parts.lastMonthLeft)}</p>}
      {!!parts.carriedOver && <p className="pot-gap">{pounds(parts.carriedOver)} carried over from earlier months</p>}
      {!!parts.notExplained && <p className="pot-gap is-different">{signedPounds(parts.notExplained)} not explained{onCheck && <> · <Go label="Check" onClick={onCheck} aria={`Check ${bank}`}/></>}</p>}
    </>}
    {children}
  </Section>
}

/** Ins and outs (§1.4, a Save-up pot's rows): what payday put by this month and what was spent from it. */
export function InsAndOuts({ document, potId, month, today }: { document: BudgetDocument; potId: string; month: string; today: string }) {
  const money = moneyIn(document, potId, month, today)
  const spent = money.onCardPence
  const putBy = money.movedInPence ?? money.plannedPence
  if (putBy === 0 && spent === 0) return null
  return <Section title="Ins and outs">
    <dl className="carry-over-sums" aria-label="Ins and outs">
      {putBy !== 0 && <div><dt>{money.movedInPence !== undefined ? `Put by ${monthName(month)}` : `To put by ${monthName(month)}`}</dt><dd>{pounds(putBy)}</dd></div>}
      {spent !== 0 && <div><dt>Spent from it</dt><dd>{signedPounds(-spent)}</dd></div>}
    </dl>
  </Section>
}

/** Carried over by month (D13): the closed months' leftovers still in the pot, and anything moved out. Absent when there are none. */
export function CarriedOverList({ document, potId, month }: { document: BudgetDocument; potId: string; month: string }) {
  const carried = carriedOverByMonth(document, potId, month)
  if (!carried.months.length && !carried.movedOut.length) return null
  return <Section title="Carried over" count={signedPounds(carried.totalPence)}>
    <dl className="carry-over-sums" aria-label="Carried over by month">
      {carried.months.map(row => <div key={row.month}><dt>{formatMonth(row.month)}</dt><dd>{signedPounds(row.pence)}</dd></div>)}
      {carried.movedOut.map(row => <div key={row.at}><dt>Moved out · {dayOf(row.at)}</dt><dd>{signedPounds(-row.pence)}</dd></div>)}
    </dl>
  </Section>
}

/**
 * Months (§1.4): a Tracked pot's month bars (spent of planned, then left or over; months before the plan show their
 * spend and "before the plan", never over), what a carry pot paid each month, and a Save-up pot's balance at each
 * month's end. Funded only pots have none. Newest first; absent when there's nothing to show. Trends › opens Trends
 * on the pot (spend by month, further back).
 */
export function PotMonths({ document, line, month, today, onOpenTrends }: { document: BudgetDocument; line: PotLine; month: string; today: string; /** Trends ›: Trends on this pot. */ onOpenTrends?: () => void }) {
  const aside = onOpenTrends && <Go label="Trends" onClick={onOpenTrends} aria="Trends for this pot"/>
  if (line.kind === 'funded') return null
  if (line.kind === 'saveup') {
    const balances = balanceByMonth(document, line.potId, month, today, POT_MONTHS)
    if (!balances.length) return null
    return <Section title="Months" aside={aside}>
      <ul className="pot-list pot-months" aria-label="Balance by month">{balances.map(row => <li key={row.month}>
        <span className="pot-month-name">{formatMonth(row.month)}</span>
        <span className="pot-month-meta">at the month’s end</span>
        <span className="pot-month-left">{signedPounds(row.pence)}</span>
      </li>)}</ul>
    </Section>
  }
  const months = recentMonths(document, line.potId, month, today, POT_MONTHS)
  if (!months.length) return null
  if (line.kind === 'carry') return <Section title="Months" aside={aside}>
    <ul className="pot-list pot-months" aria-label="Paid each month">{months.map(row => <li key={row.month}>
      <span className="pot-month-name">{formatMonth(row.month)}</span>
      <span className="pot-month-meta">paid</span>
      <span className="pot-month-left">{pounds(row.spentPence)}</span>
    </li>)}</ul>
  </Section>
  return <Section title="Months" aside={aside}>
    <ul className="pot-list pot-months" aria-label="Spent by month">{months.map(row => {
      const fill = row.plannedPence > 0 ? Math.min(1, Math.max(0, row.spentPence) / row.plannedPence) : 0
      return <li key={row.month}>
        <span className="pot-month-name">{formatMonth(row.month)}</span>
        <span className="pot-month-meta">{row.beforePlan ? `${pounds(row.spentPence)} spent` : `${pounds(row.spentPence)} of ${pounds(row.plannedPence)}`}</span>
        {row.beforePlan ? <span className="pot-month-left">before the plan</span>
          : <span className={row.leftPence < 0 ? 'pot-month-left is-over' : 'pot-month-left'}>{row.leftPence < 0 ? `${pounds(-row.leftPence)} over` : `${pounds(row.leftPence)} left`}</span>}
        {!row.beforePlan && <span className={`pot-month-bar${row.leftPence < 0 ? ' is-over' : ''}`} aria-hidden="true"><span style={{ width: `${fill * 100}%` }}/></span>}
      </li>
    })}</ul>
  </Section>
}

/**
 * Checked (§1.4, K10): "Matched Monzo · Tue 1 Dec · Check ›". "Checked" means since payday, so an older check says so;
 * a pot nobody's checked since payday names whose it is to check (C8).
 */
export function CheckedLine({ line, bank, owner, onCheck }: { line: PotLine; bank: string; owner?: string; onCheck?: () => void }) {
  const check = line.lastCheck
  // Matched: no reason was needed and nothing's left unexplained. A reason given at the check is "explained".
  const matched = check?.matched && !line.monzo?.parts.notExplained
  const text = check && line.checkedSincePayday ? `${matched ? 'Matched' : 'Checked'} ${bank} · ${dayOf(check.at)}${check.matched ? '' : ' · explained'}`
    : [check ? `Not checked since payday · last ${dayOf(check.at)}` : 'Not checked', owner ? `${owner}’s to check` : ''].filter(Boolean).join(' · ')
  return <p className="pot-checked">{text}{onCheck && <> · <Go label="Check" onClick={onCheck} aria={`Check ${bank}`}/></>}</p>
}
