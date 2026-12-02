import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { EmptyState, PageHeader, Section, StatusChip, Tabs, useMobilePresentation, useToast } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, closeDateFor, localDate, monthOf, type CardTransaction } from '../domain/cardTracker'
import { monthSpending, needsALook, type LookRow } from '../domain/cardSpending'
import { paceHeadline } from '../formatting/paceLabels'
import { formatMonth } from '../formatting/month'
import { clearWaiting, transactionsToSort } from '../domain/cardSorting'
import { statementKeys, statementSummary } from '../domain/cardStatements'
import { potBalance } from '../domain/potBalances'
/** Spending's tabs: Review (the Sort flow), Transactions and Statements (Spending › Amex). */
export type SpendingTab = 'sort' | 'transactions' | 'statements'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import { BringInSheet } from './BringInSheet'
import { dayDate, destinationNamer } from './cardLabels'
import { ManualEntrySheet } from './ManualEntrySheet'
import { SortSheet } from './SortSheet'
import { SplitEditor } from './SplitEditor'
import { StatementsPanel } from './StatementsPanel'
import type { Tipped } from './sortPace'
import { TransactionsTable } from './TransactionsTable'
import { pounds, signedPounds, statementName, transactionLink, transactionMeta } from './spendingFormat'
import './Spending.css'
import { movedByTransaction, moveState, potPhrase, potTitle, undoMove, usesSetAside, type MoveState } from '../domain/setAside'
import { MoveToPotSheet } from './MoveToPotSheet'
import { CheckBalancesSheet } from './CheckBalancesSheet'
import { heldOut, isHeld } from '../domain/expectingBack'
import { useShortcut } from '../state/shortcuts'
import { startGoThrough, type GoThrough } from '../domain/goThrough'
import { GoThroughSheet } from './GoThroughSheet'
import { reviewFlow, type ReviewStepId } from '../domain/reviewFlow'
import { ReviewFlow } from './ReviewFlow'

const monthName = (date: string) => formatMonth(date.slice(0, 7)).split(' ')[0]

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  view: SpendingTab
  onSelectView: (view: SpendingTab) => void
  /** Settings › Cards, to add the card. */
  onOpenCardSettings: () => void
  /** Settings › Sorting rules. */
  onOpenRules?: () => void
  /** A pot's page on Month (or Month itself, with no pot), for a month: from a transaction's pot and the "so far" chips. */
  onOpenMonth?: (potId: string | null, month: string) => void
  /** Transactions: the row to bring into view (from a pot page). */
  transactionId?: string | null
  /** A statement's detail on Statements. */
  statementKey?: string | null
  onOpenStatement?: (key: string | null) => void
  /** Review: the step to open on (tests); else the first with work. */
  reviewStep?: ReviewStepId | 'done'
  /** Today, for pace; tests pass a fixed one. */
  today?: string
}



/** One transaction: what, when, whose card, how much, and where it went. A button when it can be sorted. */
export function TransactionRow({ document, transaction, where, tag, moved, action, onSelect }: { document: BudgetDocument; transaction: CardTransaction; where?: string; tag?: string; moved?: MoveState; action?: string; onSelect?: () => void }) {
  // Read as one phrase: "TESCO, £62.40, Tue 10 Nov · Ada ··41001, Groceries · Monzo Joint, rule".
  const link = transactionLink(document, transaction)
  const movedTag = moved === 'moved' ? 'Moved' : moved === 'changed' ? 'Changed since moved' : moved === 'part-moved' ? 'Part moved' : ''
  const label = [transaction.description, signedPounds(transaction.amountPence), `${transactionMeta(document, transaction)}${transaction.kind === 'refund' ? ' · refund' : ''}`, link, where, tag?.toLowerCase(), movedTag.toLowerCase(), action].filter(Boolean).join(', ')
  const body = <>
    <span className="spending-row-main"><span className="spending-row-title">{transaction.description}</span><span className="spending-row-amount">{signedPounds(transaction.amountPence)}</span></span>
    <span className="spending-row-meta"><span>{transactionMeta(document, transaction)}{transaction.kind === 'refund' ? ' · refund' : ''}</span>
      {link && <span className="spending-row-link">{link}</span>}
      {(where || action) && <span className="spending-row-where">{where}{tag && <span className="spending-tag">{tag}</span>}{movedTag && <span className={`spending-tag is-${moved}`}>{movedTag}</span>}{action && <span className="spending-row-action">{action}</span>}</span>}</span>
  </>
  const className = `spending-row${transaction.amountPence < 0 ? ' is-credit' : ''}`
  const row = onSelect ? <button type="button" className={className} data-transaction={transaction.id} aria-label={label} onClick={onSelect}>{body}</button> : <div className={className}>{body}</div>
  const lines = transaction.sort && transaction.sort.lines.length > 1 ? transaction.sort.lines : null
  if (!lines) return row
  const name = destinationNamer(document)
  return <>{row}<ul className="spending-row-lines" aria-label={`${transaction.description} split`}>{lines.map((line, index) => <li key={index}><span>{name(line.destination)}{line.item ? ` · ${line.item}` : ''}{line.note ? ` · ${line.note}` : ''}{transaction.kind === 'purchase' && isHeld(line) && <span className="split-held"> · expecting back</span>}</span><span>{signedPounds(line.amountPence)}</span></li>)}</ul></>
}

/**
 * Spending: the card's own workspace. One header (the card, the bill to settle or the open statement, Bring in) and three
 * tabs (Review, Transactions, Statements). Review is the Amex review's on-page steps (audit 7, `ReviewFlow`).
 */
export function Spending({ document, setDocument, view, onSelectView, onOpenCardSettings, onOpenRules = () => {}, onOpenMonth, transactionId = null, statementKey = null, onOpenStatement = () => {}, reviewStep, today = localDate() }: Props) {
  const compact = useMobilePresentation()
  const tracker = cardTracker(document)
  // Home's "Bring in Amex transactions" (and ⌘K's) arrives with the sheet up (history state northBringIn); ⌘K's
  // "Add a transaction" with the manual sheet (northAddTransaction).
  const [sheet, setSheet] = useState<'bring-in' | 'manual' | null>(() => window.history.state?.northBringIn ? 'bring-in' : window.history.state?.northAddTransaction ? 'manual' : null)
  useEffect(() => { if (window.history.state?.northBringIn || window.history.state?.northAddTransaction) { const rest = { ...window.history.state }; delete rest.northBringIn; delete rest.northAddTransaction; window.history.replaceState(rest, '') } }, [])
  const [sorting, setSorting] = useState<string | null>(null)
  // A refund's sheet opened on "Which purchase is this a refund of?" (audit 7).
  const [picking, setPicking] = useState(false)
  const [splitting, setSplitting] = useState<string | null>(null)
  // Go through them (W9): a waiting group, one row at a time, in GoThroughSheet.
  const [going, setGoing] = useState<GoThrough | null>(null)
  const [message, setMessageText] = useState('')
  const [undoId, setUndoId] = useState<string | null>(null)
  // After marking a row waiting (W7): the row, for Undo, which puts it back in To sort.
  const [undoWaiting, setUndoWaiting] = useState<{ id: string; description: string } | null>(null)
  // After Check balances: the Amex pot, when its check has a gap, for Open Amex pot.
  const [gapPot, setGapPot] = useState<string | null>(null)
  const [moving, setMoving] = useState(false)
  const [checkingBalances, setCheckingBalances] = useState(false)
  const setMessage = (text: string) => { setMessageText(text); setUndoId(null); setGapPot(null); setUndoWaiting(null) }
  // A placing that tips a pot into ahead or over gets a toast: Open the pot in Month, or Undo (link F5).
  const { show: showToast, toast } = useToast()
  // Mounted from the first tip on, so the page keeps one status line until then.
  const [tipShown, setTipShown] = useState(false)
  const sorted = (text: string, tipped?: Tipped) => {
    setMessage(text)
    if (tipped) setTipShown(true)
    if (tipped) showToast(tipped.text, [
      ...onOpenMonth ? [{ label: `Open ${tipped.potName}`, onClick: () => onOpenMonth(tipped.potId, tipped.month) }] : [],
      { label: 'Undo', onClick: () => { setDocument(tipped.undo); setMessage(tipped.undone) } },
    ])
  }
  const marked = (text: string, id: string) => {
    setMessage(text)
    setUndoWaiting({ id, description: tracker.transactions.find(row => row.id === id)?.description ?? 'It' })
  }
  const hasCard = tracker.cards.length > 0
  useShortcut(hasCard ? { keys: 'i', description: 'Bring in transactions', group: 'This page', run: () => setSheet('bring-in') } : null)
  useShortcut(hasCard ? { keys: 'n', description: 'Add a transaction', group: 'This page', run: () => setSheet('manual') } : null)
  const toSort = transactionsToSort(tracker)
  const sortingTransaction = tracker.transactions.find(row => row.id === sorting)
  const splittingTransaction = tracker.transactions.find(row => row.id === splitting)
  // The set-aside pot (the Amex pot): what's sorted but not moved into it yet, and each row's state.
  const setAsideCard = tracker.cards.find(card => card.setAside)
  const setAsidePot = document.budget.pots.find(pot => pot.id === setAsideCard?.setAside?.potId)
  const moves = movedByTransaction(tracker)
  const held = heldOut(tracker, today)
  const movedOf = (transaction: CardTransaction): MoveState | undefined => {
    const card = tracker.cards.find(row => row.id === transaction.cardId)
    return transaction.kind !== 'payment' && usesSetAside(card, transaction.statementKey) ? moveState(transaction, moves.get(transaction.id), held.get(transaction.id)) : undefined
  }

  if (!hasCard) return <div className="page-frame spending-page">
    <PageHeader title="Spending" titleText="Spending"/>
    <EmptyState title="Add your card first" action={<button type="button" className="primary-button" onClick={onOpenCardSettings}>Set up a card</button>}>Set up the Amex in Settings: when its statement closes and when it’s due. Then bring in its transactions here.</EmptyState>
  </div>

  const card = tracker.cards[0]!
  const openClose = closeDateFor(today, card.closeDay)
  const openStatement = statementSummary(document, `${card.id}:${openClose}`, today)
  const potPence = setAsidePot ? potBalance(document, setAsidePot.id, today).balancePence : undefined
  // S-4 (audit 7): lead with the latest closed bill still to settle, while there is one; else the open statement.
  const closedBill = statementKeys(tracker).filter(key => key.startsWith(`${card.id}:`)).map(key => statementSummary(document, key, today)).find(row => row && !row.open && !row.settled && row.transactions > 0)
  const context = closedBill ? [`${statementName(closedBill.closeDate)} closed ${dayDate(closedBill.closeDate)}`, `${signedPounds(closedBill.totalPence)} due ${dayDate(closedBill.dueDate)}`, `${monthName(openClose)} so far ${signedPounds(openStatement?.totalPence ?? 0)}`].join(' · ')
    : [`${statementName(openClose)} ${pounds(openStatement?.totalPence ?? 0)}`, `closes ${dayDate(openClose)}`, setAsidePot && potPence !== undefined ? `${signedPounds(potPence)} in ${potPhrase(setAsidePot.name)}` : ''].filter(Boolean).join(' · ')
  // "November so far" (F3): this month's pots over or ahead of pace, one chip each; pots that share a name share a chip.
  const soFarMonth = monthOf(today)
  const soFar = [...needsALook(document, monthSpending(document, soFarMonth, today)).reduce((groups, item) => {
    const potName = item.row.destination.kind === 'pot' ? document.budget.pots.find(pot => pot.id === (item.row.destination as { potId: string }).potId)?.name ?? 'Pot' : 'Pot'
    return groups.set(potName, [...groups.get(potName) ?? [], item])
  }, new Map<string, LookRow[]>())]
  const chipText = (potName: string, items: LookRow[]) => {
    if (items.length === 1) return `${potName} ${paceHeadline(items[0]!.row)}`
    const over = items.filter(({ row }) => row.status === 'over').length
    return `${potName} · ${over === items.length ? `${items.length} over` : over === 0 ? `${items.length} ahead` : `${items.length} to look at`}`
  }
  const soFarRow = soFar.length > 0 && onOpenMonth && <div className="spending-so-far">
    <span className="spending-so-far-label">{formatMonth(soFarMonth).split(' ')[0]} so far</span>
    <ul aria-label={`${formatMonth(soFarMonth).split(' ')[0]} so far`}>{soFar.map(([potName, items]) => {
      const tone = items.some(({ row }) => row.status === 'over') ? 'critical' : 'warning'
      const potId = items.length === 1 && items[0]!.row.destination.kind === 'pot' ? items[0]!.row.destination.potId : null
      return <li key={potName}><button type="button" className={`spending-so-far-chip is-${tone}`} onClick={() => onOpenMonth(potId, soFarMonth)}>{chipText(potName, items)}</button></li>
    })}</ul>
  </div>
  const toSettle = statementKeys(tracker).map(key => statementSummary(document, key, today)).filter(row => row && !row.open && row.ready && !row.settled).length
  const flow = reviewFlow(document, today)
  const reviewPanel = flow && <ReviewFlow document={document} setDocument={setDocument} flow={flow} today={today} compact={compact} onBringIn={() => setSheet('bring-in')} onOpen={(id, pick) => { setSorting(id); setPicking(!!pick) }}
    onSorted={sorted} onSplit={setSplitting} onMarked={marked} onGoThrough={group => setGoing(startGoThrough(group))} onMoveSome={() => setMoving(true)}
    onMoved={(text, id) => { setMessageText(text); setUndoId(id) }} onCheckBalances={() => setCheckingBalances(true)} onOpenStatement={onOpenStatement} onMessage={setMessage} initialStep={reviewStep}/>
  const allPanel = <Section title="Transactions"><TransactionsTable document={document} onOpen={id => { setSorting(id); setPicking(false) }} onBringIn={() => setSheet('bring-in')} movedOf={movedOf} focusId={transactionId} onOpenMonth={onOpenMonth}/></Section>

  const messageLine = <p className="budget-manage-message spending-message" role="status">{message}{undoId && <> <button type="button" className="text-button" onClick={() => { setDocument(current => undoMove(current, undoId)); setMessage('Move undone. Those transactions are back on the list to move.') }}>Undo</button> · <button type="button" className="text-button" onClick={() => setCheckingBalances(true)}>Check balances</button></>}{undoWaiting && <> <button type="button" className="text-button" onClick={() => { setDocument(current => clearWaiting(current, undoWaiting.id)); setMessage(`${undoWaiting.description} is back in To sort.`) }}>Undo</button></>}{gapPot && onOpenMonth && <> <button type="button" className="text-button" onClick={() => onOpenMonth(gapPot, monthOf(today))}>Open {potTitle(document.budget.pots.find(pot => pot.id === gapPot)?.name ?? 'Amex')}</button></>}</p>

  return <div className="page-frame spending-page">
    <PageHeader title={tracker.cards.length > 1 ? 'Spending' : card.name} titleText="Spending" context={context} actions={<>
      <BudgetOptionsMenu label="More Spending options" options={[
        { label: 'Add a transaction (N)', onSelect: () => setSheet('manual') },
        { label: 'Sorting rules', onSelect: onOpenRules },
        { label: 'Card settings', onSelect: onOpenCardSettings },
      ]}/>
      <button type="button" className="primary-button spending-bring-in" aria-label={compact ? 'Bring in transactions' : undefined} title="Bring in transactions (I)" onClick={() => setSheet('bring-in')}><FileSpreadsheet aria-hidden="true"/>{!compact && 'Bring in'}</button>
    </>}/>
    {!compact && messageLine}
    <Tabs label="Spending" current={view} onSelect={id => onSelectView(id as SpendingTab)} tabs={[
      { id: 'sort', label: 'Review', ...toSort.length ? { count: toSort.length } : {} },
      { id: 'transactions', label: 'Transactions' },
      { id: 'statements', label: 'Statements', ...toSettle ? { badge: <StatusChip tone="warning">{toSettle} to settle</StatusChip> } : {} },
    ]}>
      {/* Under the tabs, so phones keep the tab bar on the pine band under the header. */}
      {compact && messageLine}
      {soFarRow}
      {view === 'sort' ? reviewPanel : view === 'transactions' ? allPanel
        : <StatementsPanel document={document} setDocument={setDocument} today={today} statementKey={statementKey} onOpenStatement={onOpenStatement} onSort={() => onSelectView('sort')} onBringIn={() => setSheet('bring-in')}/>}
    </Tabs>
    {sortingTransaction && !going && <SortSheet document={document} setDocument={setDocument} transaction={sortingTransaction} pickPurchase={picking} today={today} onOpenMonth={onOpenMonth} onClose={() => setSorting(null)} onSorted={(text, tipped) => { setSorting(null); sorted(text, tipped) }} onMarked={(text, id) => { setSorting(null); marked(text, id) }} onSplit={() => { setSorting(null); setSplitting(sortingTransaction.id) }}/>}
    {/* Each row's own message shows until the go-through ends. */}
    {going && <GoThroughSheet document={document} setDocument={setDocument} start={going} today={today} onStep={setMessage}
      onEnd={text => { setGoing(null); if (text) setMessage(text) }}
      returnFocusTo={() => window.document.querySelector<HTMLElement>('.waiting-go') ?? window.document.querySelector<HTMLElement>('.spending-page [role="tab"][aria-selected="true"]')}/>}
    {splittingTransaction && <SplitEditor document={document} setDocument={setDocument} transaction={splittingTransaction} onClose={() => setSplitting(null)}
      onSaved={text => { setSplitting(null); setMessage(text) }}/>}
    {sheet === 'bring-in' && <BringInSheet document={document} setDocument={setDocument} onClose={() => setSheet(null)} onSort={() => { setSheet(null); onSelectView('sort') }}/>}
    {moving && setAsideCard && <MoveToPotSheet document={document} setDocument={setDocument} cardId={setAsideCard.id} onClose={() => setMoving(false)} onMoved={(text, id) => { setMoving(false); setMessageText(text); setUndoId(id) }}/>}
    {checkingBalances && <CheckBalancesSheet document={document} setDocument={setDocument} onClose={() => setCheckingBalances(false)} onSaved={(text, potId) => { setCheckingBalances(false); setMessage(text); setGapPot(potId ?? null) }}/>}
    {tipShown && toast}
    {sheet === 'manual' && <ManualEntrySheet document={document} setDocument={setDocument} onClose={() => setSheet(null)} onAdded={description => { setSheet(null); setMessage(`Added ${description}.`) }}/>}
  </div>
}
