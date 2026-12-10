import type { Dispatch, ReactNode, SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { potBalance, type BalanceFlow, type PotBalance } from '../domain/potBalances'
import { potPhrase } from '../domain/setAside'
import { cardTracker } from '../domain/cardTracker'
import { Breadcrumb, ListRow, PageHeader, Section, useMobilePresentation } from '../components/ui'
import { formatMonth } from '../formatting/month'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import { billName, billParts, dayOf, plural, pounds, signedPounds } from './spendingFormat'
import { amexPotKnown, potBills } from '../domain/billSum'
import { setAsideCheck } from '../domain/setAsideCheck'
import { ExpectingBackList } from './ExpectingBack'
import './PotPage.css'

/** "Monzo", from the pot's account; "the bank" when it has no provider. */
function bankOf(document: BudgetDocument, potId: string) {
  const pot = document.budget.pots.find(row => row.id === potId)
  return document.budget.accounts.find(account => account.id === pot?.accountId)?.provider?.trim() || 'the bank'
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
    // Checking the Amex pot: extra moved out of it, or a top-up into it.
    gap: setAside ? (pence < 0 ? 'Extra moved out' : 'Topped up') : pence > 0 ? `Extra from ${phrase}` : `Topped up ${phrase}`,
  }[flow]
}

/** In the pot, worked out: last checked, then every move since. */
function BalanceSums({ document, balance, bank }: { document: BudgetDocument; balance: PotBalance; bank: string }) {
  return <dl className="carry-over-sums">
    {balance.checked ? <div><dt>In {bank} · checked {dayOf(balance.checked.at)}</dt><dd>{signedPounds(balance.checked.pence)}</dd></div> : <div><dt>Not checked yet</dt><dd>—</dd></div>}
    {balance.since.map(row => <div key={row.flow}><dt>{flowLabel(row.flow, document, balance.setAside, row.pence)} since</dt><dd>{row.pence > 0 ? '+' : ''}{signedPounds(row.pence)}</dd></div>)}
    {balance.balancePence !== undefined && balance.since.length > 0 && <div className="is-total"><dt>In the pot</dt><dd>{signedPounds(balance.balancePence)}</dd></div>}
  </dl>
}

/** Spending › Transactions: one transaction in view, or every transaction on a pot or account. */
export type OpenTransactions = (target: { transactionId?: string; destinationKey?: string }) => void

type Props = { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; potId: string; month: string; today: string; onBack: () => void; onOpenSettings?: () => void; onOpenStatement?: (statementKey: string) => void }

/** The pot page's header: "Spending › Amex pot", what it pays, and ⋯ › Pot settings. */
function PotHeader({ title, context, onBack, month, onOpenSettings }: { title: string; context: ReactNode; onBack: () => void; month: string; onOpenSettings?: () => void }) {
  // Phones move the header into the app header, which has no breadcrumb; the way back sits on the pine band instead.
  const mobile = useMobilePresentation()
  return <>{mobile && <Breadcrumb items={[{ label: 'Spending', onClick: onBack }, { label: title }]}/>}<PageHeader titleText={title} title={title} monthLabel={formatMonth(month)} context={context} breadcrumb={mobile ? undefined : [{ label: 'Spending', onClick: onBack }, { label: title }]}
    actions={onOpenSettings && <BudgetOptionsMenu label={`More ${title} options`} options={[{ label: 'Pot settings', onSelect: onOpenSettings }]}/>}/></>
}

/**
 * In the Amex pot (C4, K10): what it holds, by bill. The Amex pot is checked once, at Pay, so its page has no check of
 * its own: it says what the last one found, or that the figure is worked out from the moves.
 */
function AmexPotLead({ document, cardId, potName, bank, today }: { document: BudgetDocument; cardId: string; potName: string; bank: string; today: string }) {
  const check = setAsideCheck(document, cardId, today)
  if (!check) return null
  const phrase = potPhrase(potName)
  const gap = check.gapPence ?? 0
  const inPot = check.holdsPence ?? check.shouldHoldPence
  const held = potBills(document, cardId, today).filter(bill => bill.inPotPence !== 0)
  const status = check.state === 'extra' || check.state === 'short' ? `${pounds(Math.abs(gap))} ${check.state} · checked ${dayOf(check.checkedAt!)} · evened up at Pay`
    : amexPotKnown(document, cardId, today) === 'checked' ? `Matched ${bank} · ${dayOf(check.checkedAt!)}` : `Worked out from the moves · checked against ${bank} at Pay`
  return <section className={`pot-lead pot-check is-${check.state === 'extra' || check.state === 'short' ? check.state : 'matches'}`} aria-labelledby="pot-check-label">
    <p className="pot-lead-label" id="pot-check-label">In {phrase}</p>
    <p className="pot-lead-value">{signedPounds(inPot)}</p>
    <p className="pot-check-status">{status}</p>
    {held.length === 1 && gap === 0 && <p className="pot-check-status">All of it is for the {billName(held[0]!.closeDate, held[0]!.open)}.</p>}
    {(held.length > 1 || gap !== 0) && <dl className="carry-over-sums">
      {held.map(bill => <div key={bill.statementKey}><dt>For the {billName(bill.closeDate, bill.open)}</dt><dd>{signedPounds(bill.inPotPence)}</dd></div>)}
      {gap !== 0 && <div><dt>{gap > 0 ? 'Extra' : 'Short'}</dt><dd>{signedPounds(gap)}</dd></div>}
      <div className="is-total"><dt>In {phrase}</dt><dd>{signedPounds(inPot)}</dd></div>
    </dl>}
  </section>
}

/**
 * The Amex pot's page, the one pot with a page of its own: In the Amex pot and its check (extra or short evened up),
 * then one sum per bill it pays (D1), oldest first: In the Amex pot + To move + To sort = the bill.
 */
export function AmexPotPage({ document, setDocument, potId, onBack, month, today, onOpenSettings, onOpenStatement }: Props) {
  const pot = document.budget.pots.find(row => row.id === potId)
  const card = cardTracker(document).cards.find(row => row.setAside?.potId === potId)
  if (!pot || !card) return <p className="pot-none">That pot no longer exists. <button type="button" className="text-button" onClick={onBack}>Back to Spending</button></p>
  const bank = bankOf(document, potId)
  const balance = potBalance(document, potId, today)
  const bills = potBills(document, card.id, today)
  const title = /\bpot$/i.test(pot.name.trim()) ? pot.name.trim() : `${pot.name.trim()} pot`
  return <div className="pot-detail">
    <PotHeader title={title} context={`Pays the ${card.name} from the ${billName(card.setAside!.fromCloseDate)}`} month={month} onBack={onBack} onOpenSettings={onOpenSettings}/>
    <AmexPotLead document={document} cardId={card.id} potName={pot.name} bank={bank} today={today}/>
    {balance.checked && balance.since.length > 0 && <details className="pot-balance-how"><summary>How In the pot is worked out</summary><BalanceSums document={document} balance={balance} bank={bank}/></details>}
    <Section title="Bills it pays" count={bills.length > 1 ? plural(bills.length, 'bill') : undefined}>
      {bills.length ? <ul className="pot-list" aria-label="Bills it pays">{bills.map(bill => <li key={bill.statementKey}>
        <ListRow title={billName(bill.closeDate, bill.open)} meta={billParts(bill, potPhrase(pot.name))} trailing={signedPounds(bill.billPence)}
          {...onOpenStatement ? { onOpen: () => onOpenStatement(bill.statementKey), label: `${billName(bill.closeDate, bill.open)}, ${signedPounds(bill.billPence)}, open it in Spending` } : {}}/>
      </li>)}</ul> : <p className="pot-none">Nothing to pay from {potPhrase(pot.name)} yet.</p>}
    </Section>
    <ExpectingBackList document={document} setDocument={setDocument} today={today}/>
  </div>
}
