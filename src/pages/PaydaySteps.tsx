import { ChevronRight } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { HOUSEHOLD, sendPence, stepSources, type HouseholdRow, type NeedsReviewReason, type PersonAmount, type PersonPotMove, type PersonTransferPlan, type PersonTransferPlans, type PersonTransferRow } from '../domain/personTransfers'
import { formatGBP } from '../formatting/money'
import { stepSummary } from './budgetLabels'
import { fundStepKey, householdMoveKey, householdProgress, moveStepKey, paydaySteps, personProgress, stepStatus, waitingSteps, type StepTick } from '../domain/transferTicks'
import { Meter } from '../components/ui'
import { StepCaption, StepGroup, StepRow } from '../components/ui/StepRow'
import { useListNavigation } from '../state/useListNavigation'

const pounds = (pence: number) => formatGBP(pence / 100)
const list = (values: string[]) => values.length < 2 ? values.join('') : `${values.slice(0, -1).join(', ')} and ${values.at(-1)}`
const plural = (count: number, word: string) => `${count} ${count === 1 ? word : `${word}s`}`

/** Why an account's steps are withheld, and what to do about it. */
function reviewReasonText(reason: NeedsReviewReason) {
  if (reason === 'unavailable') return 'Can’t work out this account. Check it before moving money.'
  if (reason === 'missing-pot-owner') return 'Assign an account owner to decide who moves money into its pots.'
  return 'Some items here can’t be funded yet.'
}

type Adults = BudgetDocument['household']['adults']
type Props = {
  plans: PersonTransferPlans
  /** One person (the phone's switch), or everyone. */
  selection: string | 'both'
  labels: Map<string, string>
  itemCounts: Map<string, number>
  adults: Adults
  potName: (potId: string) => string
  /** Absent when there is nowhere to show items (no Plan route). */
  onSeeItems?: (accountId: string) => void
  affectedAccounts?: readonly string[]
  /** This month's ticks. */
  ticks?: Readonly<Record<string, StepTick>>
  /** Tick a step at its amount, or untick it (null). */
  onTick?: (key: string, amountPence: number | null) => void
  onCopy: (pence: number) => void
  /** Each person's available money, for "£4,429.66 from £4,000.00 available · £429.66 over". */
  availableByPerson: ReadonlyMap<string, number>
  /** The band's owner: "Joint", "Ada’s". */
  accountOwnerLabel: (accountId: string) => string
  onReview?: (personId: string) => void
}

/**
 * Payday: a card per person (side by side on wide screens), headed by their progress and what it adds up to, then a
 * band per account: fund it, then move money into its pots, indented. Tick a step once done; the amount copies.
 */
export function PaydaySteps({ plans, selection, labels, itemCounts, adults, potName, onSeeItems, affectedAccounts, ticks, onTick, onCopy, availableByPerson, accountOwnerLabel, onReview }: Props) {
  const listKeys = useListNavigation({ label: 'Payday steps', keys: { x: 'Tick or untick (accepts a change)', c: 'Copy the amount' } })
  const name = (personId: string) => adults.find(adult => adult.id === personId)?.name ?? 'Person'
  const label = (accountId: string) => labels.get(accountId) ?? 'Account'
  const chosen = selection !== 'both' ? selection : null
  const shown = plans.people.filter(plan => plan.rows.length > 0 && (!chosen || plan.personId === chosen))
  const others = (people: PersonAmount[]) => list(people.map(row => `${pounds(row.amountPence)} from ${name(row.personId)}`))
  /** "26 items ›": Plan filtered to the account, with Back to Payday returning here. */
  const seeItems = (accountId: string) => {
    if (!onSeeItems) return null
    const count = itemCounts.get(accountId) ?? 0
    return <button type="button" className="text-button payday-see-items" data-see-items={accountId} aria-label={`See ${plural(count, 'item')} for ${label(accountId)}`} onClick={() => onSeeItems(accountId)}>{plural(count, 'item')}<ChevronRight aria-hidden="true"/></button>
  }
  // P6: a step that needs someone else's money says what it's waiting for ("Waiting for Ada’s £294.64").
  const all = paydaySteps(plans)
  const waiting = (key: string) => {
    const step = all.find(row => row.key === key)
    const waits = step ? waitingSteps(all, step, ticks) : []
    return waits.length ? `Waiting for ${list(waits.map(row => `${row.personId === HOUSEHOLD ? 'Either of you' : name(row.personId)}’s ${pounds(row.amountPence)}`))}` : undefined
  }
  const byApp = plans.layout === 'household'
  const stepStatusOf = (key: string, amountPence: number) => stepStatus(ticks, key, amountPence).state
  const affected = (accountId: string) => affectedAccounts?.includes(accountId) ? <span className="budget-affected-label">Changed by recent edit</span> : null

  /** A transfer: "Starling Ada → Monzo Joint" on the per-person steps, "Send to Monzo Joint" on the household's (D8). */
  const fundRow = (plan: PersonTransferPlan, row: PersonTransferRow) => {
    if (row.fundingPence <= 0) return null
    const account = label(row.accountId)
    const transfer = byApp ? `Send to ${row.net ? name(row.net.personId) : account}` : row.fromAccountId ? `${label(row.fromAccountId)} → ${account}` : `Fund ${account}`
    // Paying each other (D7): the bigger side sends the difference; the other side's transfer is folded into it.
    const netted = !row.alreadyThere && row.net && sendPence(row) === 0 ? row.net : null
    const fundName = row.alreadyThere ? `Already in ${account}` : netted ? `${transfer}: netted with ${name(netted.personId)}’s` : transfer
    const netCaption = !row.net || row.alreadyThere ? undefined
      : netted ? (netted.otherPence > row.fundingPence ? `${name(netted.personId)} sends the ${pounds(netted.otherPence - row.fundingPence)} difference instead` : `Cancels out with ${name(netted.personId)}’s ${pounds(netted.otherPence)}: nothing to send`)
      : `${pounds(row.fundingPence)} less ${name(row.net.personId)}’s ${pounds(row.net.otherPence)}`
    return <StepRow key={`fund:${row.accountId}`} stepKey={fundStepKey(plan.personId, row.accountId)} name={fundName} {...row.alreadyThere || netted ? { mode: 'copy' as const, quiet: true } : {}} amountPence={netted ? row.fundingPence : sendPence(row)} ticks={ticks} onTick={onTick} onCopy={onCopy} account={row.accountId} caption={netCaption}>
      {row.movedOnBy.map(other => <StepCaption key={other.personId}>{name(other.personId)} moves {other.amountPence === sendPence(row) ? 'it' : row.net ? pounds(other.amountPence) : `${pounds(other.amountPence)} of it`} into {list(other.potIds.map(potName))}</StepCaption>)}
      {affected(row.accountId)}
    </StepRow>
  }
  /** A pot move. `from` says which account it leaves, once, when the band is the destination's. */
  const moveRow = (plan: PersonTransferPlan, row: PersonTransferRow, move: PersonPotMove, from: boolean, changed: boolean) => {
    const account = label(row.accountId)
    return <StepRow key={`move:${move.potId}`} stepKey={moveStepKey(plan.personId, move.potId)} name={`Move to ${potName(move.potId)}`} indent={!byApp} amountPence={move.amountPence} ticks={ticks} onTick={onTick} onCopy={onCopy} account={row.accountId}
      label={<>Move to {potName(move.potId)}{from ? <span className="step-from"> from {account}</span> : <span className="visually-hidden"> from {account}</span>}</>}
      caption={move.fromOthers.length > 0 ? `Includes ${others(move.fromOthers)}` : undefined} waiting={waiting(moveStepKey(plan.personId, move.potId))}>
      {changed && affected(row.accountId)}
    </StepRow>
  }
  /** One band per account the money goes to: fund it, then its pot moves indented beneath (the steps before December 2026). */
  const stepsByDestination = (plan: PersonTransferPlan) => plan.rows.map((row: PersonTransferRow) => {
    const fund = fundRow(plan, row)
    return <StepGroup key={row.accountId} title={label(row.accountId)} aside={<>{accountOwnerLabel(row.accountId)}{onSeeItems && <> · {seeItems(row.accountId)}</>}</>}>{fund}
      {row.potMoves.map((move, index) => moveRow(plan, row, move, !fund && index === 0, !fund && index === 0))}</StepGroup>
  })
  /** D8: one band per account the money leaves: the transfers you send from it, then the moves you make in it. */
  const stepsByApp = (plan: PersonTransferPlan) => stepSources(plan).map(group => <StepGroup key={group.accountId} title={label(group.accountId)} aside={<>{accountOwnerLabel(group.accountId)}{onSeeItems && <> · {seeItems(group.accountId)}</>}</>}>
    {group.funds.map(row => fundRow(plan, row))}
    {group.moves.map(({ row, move }, index) => moveRow(plan, row, move, false, index === 0 && !group.funds.length))}
  </StepGroup>)
  const steps = byApp ? stepsByApp : stepsByDestination

  /** A person's card head: name and progress, a meter, what it adds up to, and anything to act on, in one line each. */
  const personHead = (plan: PersonTransferPlan) => {
    const progress = personProgress(plan, ticks), who = name(plan.personId), available = availableByPerson.get(plan.personId)
    const over = available !== undefined && plan.fundingPence > available
    return <header className="payday-person-head">
      <h3><span className="payday-person-name">{who}</span><span className="payday-person-count">{progress.done} of {progress.total} · {stepSummary(plan)}</span></h3>
      <Meter label={`${who}: steps ticked`} value={progress.done} max={progress.total || 1}/>
      <p className="payday-person-sub">{pounds(plan.fundingPence)}{available !== undefined ? ` from ${pounds(available)} available` : ''}
        {over && <> · <strong className="payday-person-over">{pounds(plan.fundingPence - available!)} over</strong>{onReview && <> · <button type="button" className="text-button payday-person-review" onClick={() => onReview(plan.personId)}>Review on Plan</button></>}</>}
        {progress.changed > 0 && <> · <span className="payday-person-changed">{progress.changed} changed since ticked · {progress.differencePence >= 0 ? `send ${pounds(progress.differencePence)} more` : `${pounds(-progress.differencePence)} less needed`}</span></>}
      </p>
    </header>
  }

  /** The household's joint pot moves (D6): made once, by either of you, at the household total. */
  const household = (rows: HouseholdRow[]) => {
    const progress = householdProgress(plans, ticks), count = rows.reduce((sum, row) => sum + row.moves.length, 0)
    const total = rows.reduce((sum, row) => sum + row.moves.reduce((moves, move) => moves + move.amountPence, 0), 0)
    return <section className="payday-person payday-household" aria-label="Either of you steps">
      <header className="payday-person-head">
        <h3><span className="payday-person-name">Either of you</span><span className="payday-person-count">{progress.done} of {progress.total} · {plural(count, 'move')}</span></h3>
        <Meter label="Either of you: steps ticked" value={progress.done} max={progress.total || 1}/>
        <p className="payday-person-sub">{pounds(total)} into joint pots, once you’ve both sent your money</p>
      </header>
      {rows.map(row => {
        // Every move out of one joint account waits for the same transfers, so the band says so once.
        const wait = row.moves.some(move => stepStatusOf(householdMoveKey(move.potId), move.amountPence) !== 'done') ? waiting(householdMoveKey(row.moves[0]!.potId)) : undefined
        return <StepGroup key={row.accountId} title={label(row.accountId)} aside={<>{accountOwnerLabel(row.accountId)}{onSeeItems && <> · {seeItems(row.accountId)}</>}</>} footer={wait ? <span className="step-waiting">{wait}</span> : undefined}>
        {row.moves.map(move => <StepRow key={move.potId} stepKey={householdMoveKey(move.potId)} name={`Move to ${potName(move.potId)}`} indent amountPence={move.amountPence} ticks={ticks} onTick={onTick} onCopy={onCopy} account={row.accountId}
          caption={move.byPerson.length > 1 ? list(move.byPerson.map(part => `${name(part.personId)}’s ${pounds(part.amountPence)}`)) : undefined} waiting={wait ? true : undefined}/>)}
      </StepGroup>})}
    </section>
  }

  return <div className="payday" role="region" aria-label="Steps by person">
    {!shown.length && !plans.household.length && !plans.needsReview.length && <p className="budget-destination-empty">{chosen ? `${name(chosen)} has nothing to move this month.` : 'Nothing to move this month.'}</p>}
    {chosen && !shown.length && !plans.household.length && plans.needsReview.length > 0 && <p className="budget-destination-empty">{name(chosen)} has no steps ready this month.</p>}
    {(shown.length > 0 || plans.household.length > 0) && <div className="payday-people" {...listKeys.listProps}>{listKeys.hint}{shown.map(plan => <section key={plan.personId} className="payday-person" aria-label={`${name(plan.personId)} steps`}>
      {personHead(plan)}
      {steps(plan)}
    </section>)}
    {plans.household.length > 0 && household(plans.household)}</div>}
    {plans.needsReview.length > 0 && <section className="payday-review" aria-label="Needs review">
      <h3 className="payday-person-heading"><span>Needs review</span><span>{plural(plans.needsReview.length, 'account')}</span></h3>
      <ul>{plans.needsReview.map(account => {
        const people = account.byPerson.filter(row => !chosen || row.personId === chosen)
        return <li key={account.accountId} className="payday-review-account" data-payday-account={account.accountId}>
          <p className="step-main"><span className="step-label">{label(account.accountId)}</span>{account.notCalculated && <strong className="step-amount">—</strong>}</p>
          {account.notCalculated ? <p className="step-caption"><span className="budget-not-calculated">Not calculated</span></p>
            : <dl className="payday-review-amounts">{people.map(row => <div key={row.personId}><dt>{name(row.personId)} so far</dt><dd>{pounds(row.amountPence)}</dd></div>)}</dl>}
          <p className="step-caption budget-allocation-incomplete">{reviewReasonText(account.reason)}</p>
          {affected(account.accountId)}
          {seeItems(account.accountId)}
        </li>
      })}</ul>
    </section>}
  </div>
}
