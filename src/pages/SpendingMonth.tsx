import { useId, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cumulativeByDay, destinationTransactions, monthSpending, type DestinationSpending, type MonthSpending } from '../domain/cardSpending'
import { monthBills } from '../domain/recurringBills'
import { checkPotBalance, potBalance, type BalanceFlow, type PotBalance } from '../domain/potBalances'
import { potPhrase, usesSetAside } from '../domain/setAside'
import { cardTracker, localDate, monthOf, parsePence, parseStatementKey, shiftMonth, type CardTransaction } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { Breadcrumb, ListRow, PageHeader, Section, Sheet, useMobilePresentation } from '../components/ui'
import { formatGBPWhole } from '../formatting/money'
import { formatMonth } from '../formatting/month'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import { dayDate, shortDate } from './cardLabels'
import { billName, billParts, dayOf, plural, pounds, signedPounds, statementName, transactionMeta } from './spendingFormat'
import { potBills } from '../domain/billSum'
import { potSum } from '../domain/potSum'
import { potKind, POT_KIND_LABELS } from '../domain/potKinds'
import { BillsThisMonth, YearlyBillsSetAside } from './PotBills'
import { spentParts } from './billLabels'
import { FreshnessLine } from './Freshness'
import { SetAsideCheckLead } from './SetAsideCheckLead'
import { bankOf } from './affordText'
import { AffordSheet } from './AffordSheet'
import { AffordRow, CarriedOverList, CheckedLine, HeldLine, InsAndOuts, ItsMoney, PotMonths } from './PotLeads'
import { potLines } from '../domain/sectionsModel'
import type { HouseholdState } from '../domain/householdState'
import { figureText, potLineText } from './spendingPageRows'
import { ChevronRight } from 'lucide-react'
import { merchantBreakdown, type MerchantRow } from '../domain/merchants'
import { addRule, ruleSuggestions, rulesFor, type RuleSuggestion } from '../domain/cardSorting'
import { ExpectingBackList } from './ExpectingBack'
import { heldInPot, heldOut, isHeld } from '../domain/expectingBack'
import './PotPage.css'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!
const whole = (pence: number) => formatGBPWhole(Math.round(pence / 100))

/** "on November statement" when a transaction's statement belongs to another month. */
function statementNote(transaction: CardTransaction, month: string) {
  const close = parseStatementKey(transaction.statementKey)?.closeDate
  return close && close.slice(0, 7) !== month ? ` · on ${monthName(close.slice(0, 7))} statement` : ''
}

/** The bills North assumes went out this month, as [date, pence] for the chart's Spent line. */
const assumedBills = (document: BudgetDocument, month: string, figures: MonthSpending) => monthBills(document, month, figures.today).filter(bill => bill.state === 'paid' && !bill.tracked).map(bill => ({ date: bill.date, destination: bill.destination, pence: bill.amountPence }))

/** Cumulative spend against the planned pace, with today and the run-out date (board 4, screen 2). */
function PaceChart({ document, month, row, figures, label }: { document: BudgetDocument; month: string; row: DestinationSpending; figures: MonthSpending; label: string }) {
  const through = figures.when === 'current' ? figures.day : figures.daysInMonth
  const points = cumulativeByDay(cardTracker(document), month, row.destination, through, assumedBills(document, month, figures), heldOut(cardTracker(document), figures.today))
  const top = Math.max(row.plannedPence, ...points.map(([, pence]) => pence), 1) * 1.05
  const x = (day: number) => 10 + 300 * day / figures.daysInMonth
  const y = (pence: number) => 130 - 120 * Math.max(0, pence) / top
  const path = `M${x(0)} ${y(0)} ` + points.map(([day, pence]) => `H${x(day).toFixed(1)} V${y(pence).toFixed(1)}`).join(' ')
  const last = points.at(-1) ?? [0, 0]
  const runOut = row.runsOut && row.status === 'ahead' ? Number(row.runsOut.slice(8)) : undefined
  // Where the plan says spend should be today ("£210 by today"), so the gap to the Spent dot reads as ahead or behind
  // (F4). The label sits on the side away from the Spent line, and turns back from the right edge.
  const expected = figures.when === 'current' && row.expectedPence !== undefined && row.expectedPence > 0 ? { x: x(through), y: y(row.expectedPence) } : undefined
  const spentAbove = last[1] >= (row.expectedPence ?? 0)
  const labelY = expected ? Math.max(22, Math.min(124, spentAbove ? expected.y + 16 : expected.y - 8)) : 0
  const labelRight = expected ? expected.x <= 220 : true
  return <figure className="pot-chart">
    <svg viewBox="0 0 330 160" role="img" aria-label={label}>
      <path className="pot-chart-grid" d="M10 130 H310"/>
      <path className="pot-chart-plan" d={`M${x(0)} ${y(0)} L${x(figures.daysInMonth)} ${y(row.plannedPence)}`}/>
      <path className="pot-chart-spent" d={path}/>
      {figures.when === 'current' && <path className="pot-chart-today" d={`M${x(through)} 14 V134`}/>}
      {runOut && <path className="pot-chart-runout" d={`M${x(last[0])} ${y(last[1])} L${x(runOut)} ${y(row.plannedPence)}`}/>}
      {expected && <circle className="pot-chart-expected" cx={expected.x} cy={expected.y} r="3.5"/>}
      <circle className="pot-chart-dot" cx={x(last[0])} cy={y(last[1])} r="4"/>
      {expected && <text className="pot-chart-expected-label" x={labelRight ? expected.x + 7 : expected.x - 7} y={labelY} textAnchor={labelRight ? 'start' : 'end'}>{whole(row.expectedPence!)} by today</text>}
      <text x="12" y={Math.max(22, y(row.plannedPence) - 4)}>{whole(row.plannedPence)}</text>
      <text x="10" y="150">1 {shortDate(`${month}-01`).split(' ')[1]}</text>
      {figures.when === 'current' && through > 4 && through < figures.daysInMonth - 4 && <text x={x(through)} y="150" textAnchor="middle">Today</text>}
      <text x="310" y="150" textAnchor="end">{shortDate(`${month}-${String(figures.daysInMonth).padStart(2, '0')}`)}</text>
    </svg>
    <figcaption className="pot-chart-legend"><span><i/>Spent</span><span><i className="is-plan"/>Planned pace</span></figcaption>
  </figure>
}

/** "Check against Monzo": what's in the pot now, by hand until balances come from the bank. */
function CheckBalance({ potName, bank, onSave, onClose }: { potName: string; bank: string; onSave: (pence: number) => void; onClose: () => void }) {
  const formId = useId()
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  return <Sheet title={`Check against ${bank}`} size="sm" onClose={onClose} footer={<>
    <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
    <button type="submit" form={formId} className="primary-button">Save balance</button>
  </>}>
    <form id={formId} className="spending-form" noValidate onSubmit={event => { event.preventDefault(); const pence = parsePence(value); if (pence === null || pence < 0) { setError('Enter the balance, like 1240.00.'); return } onSave(pence) }}>
      <div className="spending-field-wrap"><label className="spending-field">What’s in {potName} now?<input inputMode="decimal" value={value} data-autofocus onChange={event => setValue(event.target.value)} aria-invalid={!!error || undefined} aria-describedby={error ? 'check-balance-error' : undefined}/></label>{error && <span id="check-balance-error" className="input-error spending-field-error">{error}</span>}</div>
    </form>
  </Sheet>
}

/** What moved money in or out of a pot, for its sums: "Moved in on payday since". */
function flowLabel(flow: BalanceFlow, document: BudgetDocument, setAside: boolean, pence: number): string {
  const card = cardTracker(document).cards.find(row => row.setAside) ?? cardTracker(document).cards[0]
  const phrase = potPhrase(document.budget.pots.find(row => row.id === card?.setAside?.potId)?.name ?? 'Amex')
  return {
    payday: 'Moved in on payday', bills: 'Bills paid', covers: 'Overspend covers', 'built-up': 'Built-up money moved out', settled: 'Settled up',
    'set-aside': setAside ? 'Moved in from pots' : `Moved to ${phrase}`, paid: `Paid to ${card?.name ?? 'the card'}`,
    // Settle up with rows waiting (W11): this pot covered them when the bill was paid.
    front: `Covered the waiting on ${card?.name ?? 'the card'}`,
    // Paying it back (W11): the waiting rows it covered, sorted and moved since.
    'paid-back': 'Paid back for the waiting',
    // Checking the Amex pot: extra moved out of it to the buffer, or a top-up from the buffer.
    gap: setAside ? (pence < 0 ? 'Extra moved out' : 'Topped up') : pence > 0 ? `Extra from ${phrase}` : `Topped up ${phrase}`,
  }[flow]
}

/** "Waiting to move · November bill", or "Waiting to settle · October statement" on a statement that settles once. */
function waitingLabel(document: BudgetDocument, statementKey: string, closeDate: string) {
  const card = cardTracker(document).cards.find(row => row.id === parseStatementKey(statementKey)?.cardId)
  return usesSetAside(card, statementKey) ? `Waiting to move · ${billName(closeDate)}` : `Waiting to settle · ${statementName(closeDate)}`
}

/** Last month's money still in the pot, named (§2.7, rule 2): "November's money left · stays when November closes". */
function lastMonthText(month: string, pence: number) {
  const name = formatMonth(shiftMonth(month, -1)).split(' ')[0]
  return pence > 0 ? `${name}’s money left · stays when ${name} closes` : `${name}’s over · covered when ${name} closes`
}

/** In the pot, worked out: last checked, every move since. A carry-over pot goes on to Spare: less what's waiting and bills due. */
function BalanceSums({ document, balance, bank, spare = false }: { document: BudgetDocument; balance: PotBalance; bank: string; spare?: boolean }) {
  // Money in the pot that isn't spare: card spend waiting to move, and bills still to come out this month.
  const held = spare && (balance.waiting.length > 0 || balance.billsDuePence > 0)
  return <dl className="carry-over-sums">
    {balance.checked ? <div><dt>In {bank} · checked {dayOf(balance.checked.at)}</dt><dd>{signedPounds(balance.checked.pence)}</dd></div> : <div><dt>Not checked yet</dt><dd>—</dd></div>}
    {balance.since.map(row => <div key={row.flow}><dt>{flowLabel(row.flow, document, balance.setAside, row.pence)} since</dt><dd>{row.pence > 0 ? '+' : ''}{signedPounds(row.pence)}</dd></div>)}
    {balance.balancePence !== undefined && balance.since.length > 0 && <div className={held ? 'is-subtotal' : 'is-total'}><dt>In the pot</dt><dd>{signedPounds(balance.balancePence)}</dd></div>}
    {held && balance.waiting.map(row => <div key={row.statementKey}><dt>{waitingLabel(document, row.statementKey, row.closeDate)}</dt><dd>{signedPounds(-row.pence)}</dd></div>)}
    {held && balance.billsDuePence > 0 && <div><dt>Bills due before payday</dt><dd>{signedPounds(-balance.billsDuePence)}</dd></div>}
    {held && balance.freePence !== undefined && <div className="is-total"><dt>Spare</dt><dd>{signedPounds(balance.freePence)}</dd></div>}
  </dl>
}

/**
 * How it adds up (D2, P1), folded under Its money: a Tracked pot's Left this month + Waiting to move + last month's
 * money left + Carried over (+ Not explained) = In the pot, and every move since the last check.
 */
function PotSumFold({ document, potId, month, today }: { document: BudgetDocument; potId: string; month: string; today: string }) {
  const bank = bankOf(document, potId)
  const sum = potSum(document, potId, month, today)
  const balance = potBalance(document, potId, today)
  return <details className="pot-balance-how"><summary>How it adds up</summary>
    <dl className="carry-over-sums pot-sum" aria-label={`${document.budget.pots.find(pot => pot.id === potId)?.name ?? 'Pot'}: in the pot`}>
      <div><dt>Left this month</dt><dd>{signedPounds(sum.leftPence ?? 0)}</dd></div>
      {sum.waiting.map(row => <div key={row.statementKey}><dt>{waitingLabel(document, row.statementKey, row.closeDate)}</dt><dd>{signedPounds(row.pence)}</dd></div>)}
      {!!sum.lastMonthLeftPence && <div><dt>{lastMonthText(month, sum.lastMonthLeftPence)}</dt><dd>{signedPounds(sum.lastMonthLeftPence)}</dd></div>}
      {sum.carriedOverPence !== 0 && sum.carriedOverPence !== undefined && <div><dt>Carried over</dt><dd>{signedPounds(sum.carriedOverPence)}</dd></div>}
      {!!sum.notExplainedPence && <div className="is-different"><dt>Not explained</dt><dd>{signedPounds(sum.notExplainedPence)}</dd></div>}
      <div className="is-total"><dt>In the pot</dt><dd>{sum.inPotPence === undefined ? '—' : signedPounds(sum.inPotPence)}</dd></div>
    </dl>
    {balance.since.length > 0 && <BalanceSums document={document} balance={balance} bank={bank}/>}
  </details>
}

/** Spending › Transactions from a pot page: one transaction in view, or every transaction on this pot. */
export type OpenTransactions = (target: { transactionId?: string; destinationKey?: string }) => void

type DetailProps = { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; potId: string; month: string; today: string; /** Home's answer (K1): the now month's pot lines and Spending pots. Without it the page reads its own. */ state?: HouseholdState; onBack: () => void; onOpenSettings?: () => void; onOpenTransactions?: OpenTransactions; onSort?: () => void; onOpenRules?: () => void; onOpenStatement?: (statementKey: string) => void }

/** The pot page's header: "Month › Groceries", its kind, Check against Monzo and ⋯ › See in Spending, Pot settings. */
function PotHeader({ title, context, bank, onBack, month, onCheck, onOpenSettings, onSeeInSpending }: { title: string; context: ReactNode; bank: string; onBack: () => void; month: string; onCheck?: () => void; onOpenSettings?: () => void; onSeeInSpending?: () => void }) {
  // Phones move the header into the app header, which has no breadcrumb; the way back sits on the pine band instead.
  const mobile = useMobilePresentation()
  return <>{mobile && <Breadcrumb items={[{ label: 'Month', onClick: onBack }, { label: title }]}/>}<PageHeader titleText={title} title={title} monthLabel={formatMonth(month)} context={context} breadcrumb={mobile ? undefined : [{ label: 'Month', onClick: onBack }, { label: title }]}
    actions={<>
      {onCheck && <button type="button" className="secondary-button" onClick={onCheck}>Check against {bank}</button>}
      {(onOpenSettings || onSeeInSpending) && <BudgetOptionsMenu label={`More ${title} options`} options={[
        ...onSeeInSpending ? [{ label: 'See in Spending', onSelect: onSeeInSpending }] : [],
        ...onOpenSettings ? [{ label: 'Pot settings', onSelect: onOpenSettings }] : [],
      ]}/>}
    </>}/></>
}

/**
 * The Amex pot: In the Amex pot and its check (extra or short evened up), then one sum per bill it pays (D1), oldest
 * first: In the Amex pot + To move + To sort = the bill.
 */
function SetAsidePot({ document, setDocument, potId, onBack, month, today, onOpenSettings, onOpenStatement }: DetailProps) {
  const pot = document.budget.pots.find(row => row.id === potId)!
  const card = cardTracker(document).cards.find(row => row.setAside?.potId === potId)!
  const bank = bankOf(document, potId)
  const [checking, setChecking] = useState(false)
  const balance = potBalance(document, potId, today)
  const bills = potBills(document, card.id, today)
  const title = /\bpot$/i.test(pot.name.trim()) ? pot.name.trim() : `${pot.name.trim()} pot`
  return <div className="pot-detail">
    <PotHeader title={title} context={`Pays the ${card.name} from the ${statementName(card.setAside!.fromCloseDate)}`} bank={bank} month={month} onBack={onBack} onCheck={() => setChecking(true)} onOpenSettings={onOpenSettings}/>
    <SetAsideCheckLead document={document} setDocument={setDocument} cardId={card.id} today={today} bank={bank} onCheck={() => setChecking(true)} onOpenStatement={onOpenStatement}/>
    {balance.checked && balance.since.length > 0 && <details className="pot-balance-how"><summary>How In the pot is worked out</summary><BalanceSums document={document} balance={balance} bank={bank}/></details>}
    <Section title="Bills it pays" count={bills.length > 1 ? plural(bills.length, 'bill') : undefined}>
      {bills.length ? <ul className="pot-list" aria-label="Bills it pays">{bills.map(bill => <li key={bill.statementKey}>
        <ListRow title={billName(bill.closeDate, bill.open)} meta={billParts(bill, potPhrase(pot.name))} trailing={signedPounds(bill.billPence)}
          {...onOpenStatement ? { onOpen: () => onOpenStatement(bill.statementKey), label: `${billName(bill.closeDate, bill.open)}, ${signedPounds(bill.billPence)}, open it in Spending` } : {}}/>
      </li>)}</ul> : <p className="pot-none">Nothing to pay from {potPhrase(pot.name)} yet.</p>}
    </Section>
    <ExpectingBackList document={document} setDocument={setDocument} today={today}/>
    {checking && <CheckBalance potName={pot.name} bank={bank} onClose={() => setChecking(false)} onSave={pence => { setDocument(current => checkPotBalance(current, potId, pence, new Date())); setChecking(false) }}/>}
  </div>
}

/**
 * Where it went (F4): the pot's card spend by brand, up to five bars then Other. Tapping a bar shows only those
 * transactions in the list below; tapping it again (or Show all) shows them all.
 */
function WhereItWent({ rows, selected, onSelect }: { rows: MerchantRow[]; selected: string | null; onSelect: (brand: string | null) => void }) {
  const max = Math.max(1, ...rows.map(row => row.pence))
  return <Section title="Where it went" aside={selected && <button type="button" className="text-button" onClick={() => onSelect(null)}>Show all</button>}>
    <ul className="pot-merchants" aria-label="Where it went">{rows.map(row => <li key={row.brand}>
      <button type="button" className="pot-merchant" aria-pressed={selected === row.brand} aria-label={`${row.brand}, ${signedPounds(row.pence)}${row.count > 1 ? `, ${row.count} transactions` : ''}`} onClick={() => onSelect(selected === row.brand ? null : row.brand)}>
        <span className="pot-merchant-top"><span className="pot-merchant-name">{row.brand}{row.count > 1 && <span className="pot-merchant-count"> · {row.count} transactions</span>}</span><span className="pot-merchant-amount">{signedPounds(row.pence)}</span></span>
        <span className="pot-merchant-bar" aria-hidden="true"><span style={{ width: `${Math.max(0, row.pence) / max * 100}%` }}/></span>
      </button>
    </li>)}</ul>
  </Section>
}

/**
 * Rules (§1.4), as a link: "2 rules sort here · Settings ›" opens Settings › Sorting rules. A merchant sorted here by
 * hand twice or more still gets its "Make rule" (decision L7) under it. Nothing to show, no line.
 */
function RulesLink({ document, setDocument, destination, potName, onOpenRules }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; destination: BudgetDestination; potName: string; onOpenRules?: () => void }) {
  const [message, setMessage] = useState('')
  const tracker = cardTracker(document)
  const rules = rulesFor(tracker, destination)
  const suggested = ruleSuggestions(tracker, destination)
  if (!rules.length && !suggested.length && !message) return null
  const make = (suggestion: RuleSuggestion) => {
    const at = new Date()
    const draft = { contains: suggestion.contains, destination }
    const { alsoSorted } = addRule(document, draft, at)
    setDocument(current => addRule(current, draft, at).document)
    setMessage(`Rule added.${alsoSorted ? ` It also sorted ${alsoSorted} more.` : ''}`)
  }
  return <div className="pot-rules">
    <p className="pot-rules-line">{rules.length ? `${plural(rules.length, 'rule')} sort${rules.length === 1 ? 's' : ''} here` : 'No rules sort here'}{onOpenRules && <> · <button type="button" className="text-button pot-go" onClick={onOpenRules} aria-label="Sorting rules in Settings">Settings<ChevronRight aria-hidden="true"/></button></>}</p>
    {suggested.length > 0 && <ul className="pot-list" aria-label="Rules to make">
      {suggested.map(suggestion => <li key={suggestion.contains}><ListRow title={suggestion.merchant} meta={`Sorted here ${suggestion.count} times · a rule for “${suggestion.contains}”`}
        trailing={<button type="button" className="secondary-button pot-make-rule" aria-label={`Make rule: “${suggestion.contains}” to ${potName}`} onClick={() => make(suggestion)}>Make rule</button>}/></li>)}
    </ul>}
    <p className="pot-rules-message" role="status">{message}</p>
  </div>
}

/**
 * A pot's page (sections plan §1.4): Home's line for the pot word for word (K1, K6), Can we afford… on a Tracked pot,
 * its money with the gap named, its rows, its months, when it was checked, and its rules as a link. Every kind has
 * the same order; a part a kind doesn't have is left out.
 */
export function PotDetail({ document, setDocument, potId, month, today = localDate(), state, onBack, onOpenSettings, onOpenTransactions, onSort, onOpenRules, onOpenStatement }: DetailProps) {
  const pot = document.budget.pots.find(row => row.id === potId)
  const [checking, setChecking] = useState(false)
  const [afford, setAfford] = useState(false)
  // A brand picked in Where it went: the transactions list shows only its rows.
  const [brand, setBrand] = useState<string | null>(null)
  const figures = monthSpending(document, month, today)
  const destination: BudgetDestination = { kind: 'pot', potId }
  const row = figures.rows.find(item => item.key === `pot:${potId}`)
  const transactions = destinationTransactions(cardTracker(document), month, destination)
  const breakdown = merchantBreakdown(transactions, destination, undefined, heldOut(cardTracker(document), today))
  const merchants = [...breakdown.rows, ...breakdown.other ? [breakdown.other] : []]
  const picked = merchants.find(row => row.brand === brand)
  const shownTransactions = picked ? transactions.filter(transaction => picked.transactionIds.includes(transaction.id)) : transactions
  const bills = monthBills(document, month, today).filter(bill => bill.destination.kind === 'pot' && bill.destination.potId === potId)
  const owners = document.budget.accounts.find(account => account.id === pot?.accountId)?.ownerPersonIds ?? []
  const ownerLabel = owners.length > 1 ? 'Joint' : document.household.adults.find(person => person.id === owners[0])?.name ?? 'Pot'
  // K1: the now month reads Home's answer; any other month reads its own pot lines.
  const now = state && state.month === month ? state : undefined
  const line = (now ? now.pots : potLines(document, month, today)).find(item => item.potId === potId)
  const homePot = now?.spending?.month === month ? now.spending.pots.find(item => item.potId === potId) : undefined
  if (!pot) return <p className="pot-none">That pot no longer exists. <button type="button" className="text-button" onClick={onBack}>Back to Spending</button></p>
  if (cardTracker(document).cards.some(card => card.setAside?.potId === potId)) return <SetAsidePot document={document} setDocument={setDocument} potId={potId} month={month} today={today} onBack={onBack} onOpenSettings={onOpenSettings} onOpenStatement={onOpenStatement}/>
  const bank = bankOf(document, potId)
  const balance = potBalance(document, potId, today)
  const kind = potKind(document, potId)
  const tracked = line?.kind === 'tracked'
  const tryable = figures.when === 'current' && tracked && !!row
  const steady = row?.pace === 'steady' && !row.carriesOver && row.plannedPence > 0
  const chartLabel = row ? `${pot.name} spending ${figures.when === 'current' ? 'so far' : `in ${monthName(month)}`} against the plan: ${pounds(row.spentPence)} spent${figures.when === 'current' ? ` by day ${figures.day}` : ''}${row.expectedPence !== undefined ? `, against ${pounds(row.expectedPence)} at the planned pace` : ''}, of ${pounds(row.plannedPence)} planned.${row.runsOut && row.status === 'ahead' ? ` Runs out around ${dayDate(row.runsOut)}.` : ''}` : ''
  const lineAmount = (transaction: CardTransaction) => transaction.sort!.lines.filter(line => line.destination.kind === 'pot' && line.destination.potId === potId).reduce((sum, line) => sum + line.amountPence, 0)
  // Items ticked Back on a purchase here (D11): named in its row, so the row's amount isn't read as all spent.
  const heldNote = (transaction: CardTransaction) => { const pence = transaction.kind === 'purchase' ? transaction.sort!.lines.filter(line => isHeld(line) && line.destination.kind === 'pot' && line.destination.potId === potId).reduce((sum, line) => sum + line.amountPence, 0) : 0; return pence ? ` · ${pounds(pence)} expecting back` : '' }
  const context = `${ownerLabel} · ${line?.kind === 'carry' ? 'carries over' : kind ? POT_KIND_LABELS[kind] : 'monthly'} · ${formatMonth(month)}${figures.when === 'current' ? ` · day ${figures.day} of ${figures.daysInMonth}` : ''}`
  // Month → Spending (F1): the pot's transactions, filtered; or one of them, in view.
  const seeInSpending = onOpenTransactions && (() => onOpenTransactions({ destinationKey: `pot:${potId}` }))
  const ownerName = line && line.owner !== 'joint' ? document.household.adults.find(person => person.id === line.owner)?.name : undefined
  const answer = line ? potLineText(line, month, month < monthOf(today)) : `Nothing planned or spent in ${monthName(month)}`
  const showRows = transactions.length > 0 || tracked || line?.kind === 'funded'

  return <div className="pot-detail">
    <PotHeader title={pot.name} context={context} bank={bank} month={month} onBack={onBack} onOpenSettings={onOpenSettings} onSeeInSpending={seeInSpending}/>
    <section className="pot-lead" aria-label={`${pot.name}: the answer`}>
      {homePot ? <>
        <p className={`pot-lead-value${homePot.figure.kind === 'over' ? ' is-over' : ''}`}>{figureText(homePot)}</p>
        <p className={`pot-lead-status is-${homePot.tone}`}>{homePot.guidance}</p>
        {homePot.figure.kind !== 'overlap' && <p className="pot-lead-bills">{pounds(homePot.spentPence)} of {pounds(homePot.plannedPence)} spent</p>}
      </> : <p className={`pot-lead-answer${tracked && (line!.answer.left ?? 0) < 0 ? ' is-over' : ''}`}>{answer}</p>}
      {figures.when === 'current' && <HeldLine pence={heldInPot(cardTracker(document), potId, today)}/>}
      {tracked && row && bills.length > 0 && <p className="pot-lead-bills">{[row.duePence ? `${pounds(row.duePence)} of it due` : '', spentParts(document, row)].filter(Boolean).join(' · ')}</p>}
      {tracked && row && steady && figures.when !== 'future' && <PaceChart document={document} month={month} row={row} figures={figures} label={chartLabel}/>}
      {tracked && figures.when !== 'future' && <p className="pot-freshness"><FreshnessLine document={document} onSort={onSort}/></p>}
    </section>
    {tryable && <AffordRow onOpen={() => setAfford(true)}/>}
    {line && <ItsMoney line={line} month={month} bank={bank} bills={bills} toMovePence={balance.waitingPence} onCheck={() => setChecking(true)}>
      {tracked ? <PotSumFold document={document} potId={potId} month={month} today={today}/>
        : line.kind === 'carry' ? <details className="pot-balance-how"><summary>How spare is worked out</summary><BalanceSums document={document} balance={balance} bank={bank} spare/></details>
        : balance.checked && balance.since.length > 0 && <details className="pot-balance-how"><summary>How it adds up</summary><BalanceSums document={document} balance={balance} bank={bank}/></details>}
    </ItsMoney>}
    {tracked && <CarriedOverList document={document} potId={potId} month={month}/>}
    {line?.kind === 'saveup' && <InsAndOuts document={document} potId={potId} month={month} today={today}/>}
    {bills.length > 0 && <BillsThisMonth document={document} bills={bills} month={month} today={today}/>}
    <YearlyBillsSetAside document={document} potId={potId} month={month} today={today}/>
    {merchants.length > 0 && <WhereItWent rows={merchants} selected={picked ? picked.brand : null} onSelect={setBrand}/>}
    {showRows && <Section title={line?.kind === 'funded' ? 'On the Amex' : 'Transactions'} count={picked ? `${picked.brand} only` : undefined} aside={seeInSpending && transactions.length > 0 && <button type="button" className="text-button" onClick={seeInSpending}>See in Spending</button>}>
      {transactions.length ? <ul className="pot-list" aria-label="Transactions">{shownTransactions.map(transaction => <li key={transaction.id}>
        <ListRow title={transaction.description} meta={`${transactionMeta(document, transaction)}${statementNote(transaction, month)}${lineAmount(transaction) !== transaction.amountPence ? ` · part of ${signedPounds(transaction.amountPence)}` : ''}${heldNote(transaction)}`} trailing={<span className={lineAmount(transaction) < 0 ? 'pot-credit' : undefined}>{signedPounds(lineAmount(transaction))}</span>}
          {...onOpenTransactions ? { onOpen: () => onOpenTransactions({ transactionId: transaction.id }), label: `${transaction.description}, ${signedPounds(lineAmount(transaction))}, ${transactionMeta(document, transaction)}, open in Spending` } : {}}/>
      </li>)}</ul> : <p className="pot-none">No transactions in {monthName(month)}.</p>}
    </Section>}
    {line && <PotMonths document={document} line={line} month={month} today={today}/>}
    {line && <CheckedLine line={line} bank={bank} {...ownerName ? { owner: ownerName } : {}} onCheck={() => setChecking(true)}/>}
    <RulesLink document={document} setDocument={setDocument} destination={destination} potName={pot.name} {...onOpenRules ? { onOpenRules } : {}}/>
    {checking && <CheckBalance potName={pot.name} bank={bank} onClose={() => setChecking(false)} onSave={pence => { setDocument(current => checkPotBalance(current, potId, pence, new Date())); setChecking(false) }}/>}
    {afford && <AffordSheet document={document} today={today} potId={potId} onClose={() => setAfford(false)}/>}
  </div>
}
