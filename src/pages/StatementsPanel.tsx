import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Clock, FileUp, Inbox, PiggyBank } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { allSettleSteps, paymentMatchingPay, setSettleTick, settleStepDone, settleSteps, settleWithoutFinal, shareSteps, statementKeys, statementShares, statementSummary, type SettleAccount, type SettleStep, type StatementSummary } from '../domain/cardStatements'
import { billSum } from '../domain/billSum'
import { potPhrase } from '../domain/setAside'
import { capitalise } from '../formatting/paceLabels'
import { MoveToPotSheet } from './MoveToPotSheet'
import { cardTracker } from '../domain/cardTracker'
import { statementWaitingGroups, type WaitingGroup } from '../domain/cardSorting'
import { startGoThrough, type GoThrough } from '../domain/goThrough'
import { GoThroughSheet } from './GoThroughSheet'
import { formatMonth } from '../formatting/month'
import { shortAccountLabels } from './budgetLabels'
import { dayDate, destinationNamer, shortDate } from './cardLabels'
import { Breadcrumb, EmptyState, ListRow, Meter, Section, StatusChip } from '../components/ui'
import { useListNavigation } from '../state/useListNavigation'
import { StepCaption, StepGroup, StepRow } from '../components/ui/StepRow'
import { useStepCopy } from '../components/ui/useStepCopy'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import { billName, plural, pounds, signedPounds, statementStatus, waitingReason } from './spendingFormat'
import { ExpectingBackList } from './ExpectingBack'
import { PayBill } from './PayBill'
import './StatementsPanel.css'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!
/** A statement's state as a chip: waiting on something is a warning; open, in progress and settled are neutral. */
const chipTone = (summary: StatementSummary) => { const { tone } = statementStatus(summary); return tone === 'todo' || tone === 'ready' && !summary.done ? 'warning' as const : 'neutral' as const }

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  today: string
  statementKey: string | null
  onOpenStatement: (key: string | null) => void
  /** Back to Spending › Amex (the record), from a bill still in play. */
  onOpenRecord?: () => void
  onSort: () => void
  onBringIn: () => void
  now?: () => Date
}

/**
 * Paid bills (sections plan §1.3): each paid bill's total, newest first. The bills still in play are on Spending › Amex.
 * A bill's page leads with paying it, and is its record afterwards.
 */
export function StatementsPanel({ document, setDocument, today, statementKey, onOpenStatement, onOpenRecord = () => onOpenStatement(null), onSort, onBringIn, now = () => new Date() }: Props) {
  const tracker = cardTracker(document)
  // Back from a statement lands on its row.
  const opened = useRef<string | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const statementKeysNav = useListNavigation({ label: 'Paid bills', keys: { enter: 'Open the bill' } })
  useEffect(() => {
    if (statementKey) { opened.current = statementKey; return }
    if (!opened.current) return
    list.current?.querySelector<HTMLElement>(`[data-statement="${CSS.escape(opened.current)}"] button`)?.focus()
    opened.current = null
  }, [statementKey])
  if (statementKey && statementSummary(document, statementKey, today)) return <StatementDetail document={document} setDocument={setDocument} today={today} statementKey={statementKey} onBack={() => onOpenStatement(null)} onBackToRecord={onOpenRecord} onSort={onSort} onBringIn={onBringIn} now={now}/>
  const summaries = statementKeys(tracker).map(key => statementSummary(document, key, today)).filter((row): row is StatementSummary => !!row && row.settled)
  return <><Breadcrumb items={[{ label: tracker.cards[0]?.name ?? 'Card', onClick: onOpenRecord }, { label: 'Paid bills' }]}/><Section title="Paid bills" count={summaries.length || undefined}>
    {!summaries.length ? <EmptyState title="No paid bills yet" action={<button type="button" className="secondary-button" onClick={onOpenRecord}>Back to {tracker.cards[0]?.name ?? 'the card'}</button>}>Each bill shows here once it’s paid. The bills still to pay are on {tracker.cards[0]?.name ?? 'the card'}’s page.</EmptyState>
      : <div {...statementKeysNav.listProps}>{statementKeysNav.hint}<ul ref={list} className="statements-list" aria-label="Paid bills">{summaries.map(summary => <li key={summary.key} data-statement={summary.key}>
        <ListRow listRow title={billName(summary.closeDate)} meta={`${shortDate(summary.from)} – ${shortDate(summary.closeDate)} · due ${dayDate(summary.dueDate)}`}
          trailing={signedPounds(summary.totalPence)} trailingMeta={<StatusChip tone={chipTone(summary)}>{statementStatus(summary).text}</StatusChip>} onOpen={() => onOpenStatement(summary.key)}/>
      </li>)}</ul></div>}
  </Section></>
}

/**
 * A statement's page: the amount and due date with its checks, then either what it's waiting for or the Settle up
 * steps themselves (ticked like payday), with the months and shares folded underneath.
 */
function StatementDetail({ document, setDocument, today, statementKey, onBack, onBackToRecord, onSort, onBringIn, now }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; today: string; statementKey: string; onBack: () => void; onBackToRecord: () => void; onSort: () => void; onBringIn: () => void; now: () => Date }) {
  const [moving, setMoving] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [going, setGoing] = useState<GoThrough | null>(null)
  const [message, setMessage] = useState('')
  const summary = statementSummary(document, statementKey, today)!
  const plan = settleSteps(document, statementKey)
  const tracker = cardTracker(document)
  const card = tracker.cards.find(row => row.id === summary.cardId)!
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const name = destinationNamer(document)
  const shares = statementShares(tracker, statementKey)
  const matchingPayment = paymentMatchingPay(summary, plan)
  const title = billName(summary.closeDate)
  const status = statementStatus(summary)
  // Paid from the Amex pot: shares are still shown by account, gathered where the pot is.
  const shareAccounts = plan?.setAside ? shareSteps(document, shares.values(), plan.payFromAccountId) : plan?.accounts ?? []
  const setAsidePot = plan?.setAside && document.budget.pots.find(pot => pot.id === plan.setAside!.potId)
  // Paid from the Amex pot: the bill's sum (D1), In the Amex pot + To move + To sort.
  const inPot = plan?.setAside ? billSum(document, statementKey, today) : null
  const potShares = (account: SettleAccount) => [...shares.values()].filter(row => row.destination.kind === 'pot' && document.budget.pots.find(pot => pot.id === (row.destination as { potId: string }).potId)?.accountId === account.accountId && row.pence !== 0)
  const check = summary.summaryCheck
  const summaryChip = !check ? <StatusChip>No summary from {card.name} yet</StatusChip> : check.matches ? <StatusChip tone="positive">✓ Matches {card.name}’s summary</StatusChip>
    : <StatusChip tone="warning">{[check.missingChargesPence ? `${pounds(Math.abs(check.missingChargesPence))} of charges ${check.missingChargesPence > 0 ? 'missing' : 'extra'}` : '', check.missingCreditsPence ? `${pounds(Math.abs(check.missingCreditsPence))} of credits ${check.missingCreditsPence < 0 ? 'missing' : 'extra'}` : ''].filter(Boolean).join(' · ')}</StatusChip>
  const steps = plan ? allSettleSteps(plan) : []
  const done = plan ? steps.filter(step => settleStepDone(plan, summary.record?.ticks, step)).length : 0
  const canSettle = !!plan && (summary.ready || summary.settled || summary.done > 0)
  const finalExportMissing = !summary.open && !summary.complete
  const settleWithout = () => setDocument(current => settleWithoutFinal(current, statementKey, now()))
  const payment = summary.payments.map(row => ({ row, matches: row === matchingPayment }))
  const waitingGroups = statementWaitingGroups(document, statementKey)
  const paid = !!plan && settleStepDone(plan, summary.record?.ticks, plan.pay)
  // Paid from the Amex pot, once it's closed and complete: Pay with the pot as the float (sections §1.3), then its record.
  const payDue = !!setAsidePot && !!plan && canSettle

  return <div className="statement-detail">
    {/* A paid bill came from Paid bills; a bill in play from Spending › Amex. */}
    <Breadcrumb items={[summary.settled ? { label: 'Paid bills', onClick: onBack } : { label: card.name, onClick: onBackToRecord }, { label: title }]}/>
    <div className="statement-head">
      <div className="statement-head-title"><h2 id="spending-statement-title">{title}</h2><StatusChip tone={chipTone(summary)}>{status.text}</StatusChip></div>
      <p className="statement-head-context">{shortDate(summary.from)} – {shortDate(summary.closeDate)} · due {dayDate(summary.dueDate)}</p>
      {finalExportMissing && <BudgetOptionsMenu label={`More ${title} options`} options={[{ label: 'Bring in the final export', onSelect: onBringIn }, { label: 'Settle without the final export', onSelect: settleWithout }]}/>}
    </div>
    <section className="statement-summary" aria-labelledby="statement-total">
      <div className="statement-summary-total"><p id="statement-total">{summary.settled ? `Paid to ${card.name}` : `To ${card.name} by ${dayDate(summary.dueDate)}`}</p><p className="statement-summary-amount">{signedPounds(summary.totalPence)}</p></div>
      <div className="statement-summary-checks">
        {summary.toSort ? <StatusChip tone="warning">{summary.toSort} to sort</StatusChip> : !summary.waiting && <StatusChip tone="positive">✓ All {summary.transactions} sorted</StatusChip>}
        {summary.waiting > 0 && <StatusChip tone="warning">{summary.waiting} waiting</StatusChip>}
        {summaryChip}
        {!summary.open && (summary.complete ? <StatusChip tone="positive">✓ Final export in</StatusChip> : <StatusChip tone="warning">Final export missing</StatusChip>)}
      </div>
      {canSettle && !payDue && steps.length > 0 && <div className="statement-summary-progress"><p>{done} of {steps.length} done</p><Meter label={`Settle up: ${done} of ${steps.length} steps ticked`} value={done} max={steps.length}/></div>}
      {!payDue && inPot && inPot.waiting > 0 && <dl className="statement-summary-parts">
        <div><dt>In {potPhrase(setAsidePot ? setAsidePot.name : 'Amex')}</dt><dd>{signedPounds(inPot.inPotPence)}</dd></div>
        <div className="is-waiting"><dt>Waiting · {inPot.waiting}</dt><dd>{signedPounds(inPot.waitingPence)}</dd></div>
      </dl>}
    </section>
    {!canSettle ? <Section title="Before you can settle up">
      <ul className="statement-waiting" aria-label="Before you can settle up">
        {summary.toSort > 0 && <li><ListRow icon={<Inbox/>} tone="warning" title={`${plural(summary.toSort, 'transaction')} to sort`} trailing={<button type="button" className="text-button" onClick={onSort}>Sort them</button>}/></li>}
        {summary.open && <li><ListRow icon={<Clock/>} title={`Closes ${dayDate(summary.closeDate)}`} meta="You can settle up once it closes."/></li>}
        {finalExportMissing && <li><ListRow icon={<FileUp/>} tone="warning" title="Bring in the final export" meta={`So North can check it’s all here. ${card.name} can export past periods.`}
          trailing={<span className="statement-actions"><button type="button" className="text-button" onClick={onBringIn}>Bring it in</button><button type="button" className="text-button" onClick={settleWithout}>Settle without it</button></span>}/></li>}
        {setAsidePot && inPot && <li><ListRow icon={<PiggyBank/>} tone={plan!.setAside!.toMove ? 'warning' : 'done'} title={`${signedPounds(inPot.inPotPence)} of ${signedPounds(inPot.billPence)} is in ${potPhrase(setAsidePot.name)}`}
          meta={inPot.toMove || inPot.toSort || inPot.waiting || inPot.expectingBackPence ? [inPot.toMove ? `${signedPounds(inPot.toMovePence)} to move` : '', inPot.toSort ? `${signedPounds(inPot.toSortPence)} to sort` : '', inPot.waiting ? `${signedPounds(inPot.waitingPence)} waiting` : '', inPot.expectingBackPence ? `${signedPounds(inPot.expectingBackPence)} expecting back` : ''].filter(Boolean).join(' · ') : 'All moved in'} trailing={plan!.setAside!.toMove > 0 ? <button type="button" className="text-button" onClick={onSort}>Set aside</button> : undefined}/></li>}
        {payment.map(({ row }) => <li key={row.id}><ListRow title={`${card.name} shows a payment of ${pounds(-row.amountPence)} on ${shortDate(row.date)}`}/></li>)}
      </ul>
    </Section>
      : payDue ? <PayBill document={document} setDocument={setDocument} summary={summary} today={today} payment={matchingPayment} onMove={() => setMoving(true)} now={now}/>
      : plan && steps.length > 0 && done === steps.length && !expanded ? <Section title="Settle up" collapsed={{ summary: `${done} of ${steps.length} done`, onExpand: () => setExpanded(true) }}/>
      : plan && <SettleSteps document={document} setDocument={setDocument} summary={summary} plan={plan} done={done} total={steps.length} payment={payment.find(row => row.matches)?.row} now={now}/>}
    {setAsidePot && !summary.open && <ExpectingBackList document={document} setDocument={setDocument} today={today} statementKey={statementKey}
      note={paid ? `${capitalise(potPhrase(setAsidePot.name))} floated these at Pay. When a refund comes in, link it to its order.` : `If the refund lands before you pay, link it to its order: it cancels the purchase. If you pay first, ${potPhrase(setAsidePot.name)} floats it until the refund lands.`}/>}
    {waitingGroups.length > 0 && <WaitingOnBill document={document} groups={waitingGroups} message={message}
      note={!plan?.setAside ? `The ${title} settles once, so sort them before you settle up.`
        : paid ? `Once they’re sorted, they move into ${setAsidePot ? potPhrase(setAsidePot.name) : 'the pot'} like any other.`
        : `${setAsidePot ? capitalise(potPhrase(setAsidePot.name)) : 'The pot'} floats them at Pay. Sorted first, they move in as usual and it floats less.`}
      onGoThrough={group => { setMessage(''); setGoing(startGoThrough(group)) }}/>}
    {going && <GoThroughSheet document={document} setDocument={setDocument} start={going} today={today} onStep={setMessage}
      returnFocusTo={() => window.document.querySelector<HTMLElement>('.statement-waiting-bill .waiting-go') ?? window.document.getElementById('spending-statement-title')}
      onEnd={text => { setGoing(null); setMessage(text) }}/>}
    {(summary.byMonth.length > 0 || shareAccounts.length > 0) && <div className="statement-breakdown">
      {summary.byMonth.length > 0 && <details>
        <summary><span>Which months it counts in</span><span className="statement-breakdown-summary">{summary.byMonth.map(row => `${monthName(row.month)} ${signedPounds(row.pence)}`).join(' · ')}</span></summary>
        <dl className="carry-over-sums statement-months">{summary.byMonth.map(row => <div key={row.month}><dt>Counts in {monthName(row.month)}</dt><dd>{signedPounds(row.pence)}</dd></div>)}</dl>
      </details>}
      {shareAccounts.length > 0 && <details>
        <summary><span>Shares by account</span><span className="statement-breakdown-summary">{shareAccounts.map(account => `${labels.get(account.accountId)} ${signedPounds(account.sharePence)}`).join(' · ')}</span></summary>
        <div className="statement-shares">{shareAccounts.map(account => <section key={account.accountId} className="statement-share" aria-label={labels.get(account.accountId)}>
          <p className="statement-share-head"><span>{labels.get(account.accountId)} · {owners(document, account.ownerPersonIds)}</span><b>{signedPounds(account.sharePence)}</b></p>
          <ul className="statement-share-list">
            {potShares(account).map(row => <li key={name(row.destination)}><span>{name(row.destination)}</span><span>{signedPounds(row.pence)}</span></li>)}
            {account.oneOffsPence !== 0 && <li><span>One-offs, already in {labels.get(account.accountId)}</span><span>{signedPounds(account.oneOffsPence)}</span></li>}
          </ul>
        </section>)}</div>
      </details>}
    </div>}
    {moving && <MoveToPotSheet document={document} setDocument={setDocument} cardId={card.id} statementKey={statementKey} onClose={() => setMoving(false)} onMoved={() => setMoving(false)} now={now}/>}
  </div>
}

/** "Either of you" for a joint account, else the owner's name. */
function owners(document: BudgetDocument, ownerPersonIds: readonly string[]) {
  if (ownerPersonIds.length > 1) return 'Either of you'
  return document.household.adults.find(person => person.id === ownerPersonIds[0])?.name ?? 'Needs an owner'
}

/** Waiting on this bill (audit 6, PR 7): the statement's waiting rows by reason, each with Go through them. */
function WaitingOnBill({ document, groups, note, message, onGoThrough }: { document: BudgetDocument; groups: WaitingGroup[]; note?: string; message: string; onGoThrough: (group: WaitingGroup) => void }) {
  const count = groups.reduce((sum, group) => sum + group.rows.length, 0), total = groups.reduce((sum, group) => sum + group.totalPence, 0)
  return <div className="statement-waiting-bill"><Section title="Waiting on this bill" count={`${count} · ${signedPounds(total)}`}>
    <ul className="statement-waiting" aria-label="Waiting on this bill">{groups.map(group => <li key={group.key}>
      <ListRow title={`${waitingReason(document, group.on)} · ${group.rows.length}`} trailing={<span className="statement-waiting-go"><b>{signedPounds(group.totalPence)}</b>
        <button type="button" className="secondary-button waiting-go" aria-label={`Go through them: ${waitingReason(document, group.on)}`} onClick={() => onGoThrough(group)}><span className="go-long">Go through them</span><span className="go-short" aria-hidden="true">Go through</span></button></span>}/>
    </li>)}</ul>
    {note && <p className="statement-waiting-note">{note}</p>}
    <p className="statement-waiting-status" role="status">{message}</p>
  </Section></div>
}

/** The Settle up steps, inline on the statement: one column per account, ticked like payday, then pay the card. */
function SettleSteps({ document, setDocument, summary, plan, done, total, payment, now }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; summary: StatementSummary; plan: NonNullable<ReturnType<typeof settleSteps>>; done: number; total: number; payment?: StatementSummary['payments'][number]; now: () => Date }) {
  const card = cardTracker(document).cards.find(row => row.id === summary.cardId)!
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const label = (accountId: string) => labels.get(accountId) ?? 'Account'
  const potName = (potId?: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'Pot'
  const ticks = summary.record?.ticks
  const stepKeys = useListNavigation({ label: 'Settle-up steps', keys: { x: 'Tick or untick', c: 'Copy the amount' } })
  const { copy, status: copiedStatus } = useStepCopy()
  const stepLabel = (step: SettleStep) => step.kind === 'out' ? `Out of ${potName(step.potId)}` : step.kind === 'into' ? `Into ${potName(step.potId)}`
    : step.kind === 'send' ? `Send to ${label(plan.payFromAccountId)}` : step.kind === 'return' ? `Send to ${label(plan.accounts.find(account => account.steps.includes(step))?.accountId ?? '')} from ${label(plan.payFromAccountId)}`
    : `Pay ${card.name} from ${label(plan.payFromAccountId)}`
  const tick = (key: string, amountPence: number | null) => setDocument(current => setSettleTick(current, summary.key, key, amountPence, now()))
  const moveNote = (amountPence: number) => (tickedPence: number, differencePence: number) => <>Changed since ticked: it was {pounds(tickedPence)}, it’s now {pounds(amountPence)}. {differencePence > 0 ? `Move ${pounds(differencePence)} more.` : `${pounds(-differencePence)} less is needed.`}</>
  const row = (step: SettleStep, caption?: string) => <StepRow key={step.key} stepKey={step.key} name={stepLabel(step)} amountPence={step.amountPence} ticks={ticks} onTick={tick} onCopy={pence => void copy(pence)}
    indent={step.kind === 'out' || step.kind === 'into'} emphasis={step === plan.pay ? 'pay' : undefined} showTickedDay changedNote={moveNote(step.amountPence)} caption={caption}>
    {step === plan.pay && payment && <StepCaption>{card.name} shows a payment of {pounds(-payment.amountPence)} on {shortDate(payment.date)}. {settleStepDone(plan, ticks, step) ? '' : <button type="button" className="text-button" onClick={() => tick(plan.pay.key, plan.pay.amountPence)}>Tick Pay {card.name}</button>}</StepCaption>}
  </StepRow>
  const payFrom = plan.accounts.find(account => account.accountId === plan.payFromAccountId)
  return <Section title="Settle up" count={`${done} of ${total} done`}>
    {copiedStatus}
    <div className="settle-up" role="region" aria-label="Settle-up steps" {...stepKeys.listProps}>{stepKeys.hint}
      {plan.accounts.filter(account => account.steps.length && account.accountId !== plan.payFromAccountId).map(account => <StepGroup key={account.accountId} className="settle-account" label={`${label(account.accountId)} steps`} heading="h3" title={label(account.accountId)} aside={owners(document, account.ownerPersonIds)}>
        {account.steps.map(step => row(step))}
      </StepGroup>)}
      {(payFrom?.steps.length || plan.totalPence > 0) && <StepGroup className="settle-account" label={`${label(plan.payFromAccountId)} steps`} heading="h3" title={label(plan.payFromAccountId)} aside={owners(document, payFrom?.ownerPersonIds ?? document.budget.accounts.find(account => account.id === plan.payFromAccountId)?.ownerPersonIds ?? [])}>
        {payFrom?.steps.map(step => row(step))}
        {plan.totalPence > 0 && row(plan.pay, payFrom?.oneOffsPence ? `Includes ${pounds(payFrom.oneOffsPence)} of one-offs already in ${label(plan.payFromAccountId)}` : undefined)}
      </StepGroup>}
    </div>
  </Section>
}
