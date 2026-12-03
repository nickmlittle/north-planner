import { useListNavigation } from '../state/useListNavigation'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { ModalDialog } from '../components/ModalDialog'
import { StepCopyHint, StepGroup, StepRow } from '../components/ui/StepRow'
import { useStepCopy } from '../components/ui/useStepCopy'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, localDate, parseStatementKey } from '../domain/cardTracker'
import { heldPurchases } from '../domain/expectingBack'
import type { SettleStep } from '../domain/cardStatements'
import { fromTicked, moveSteps, movesByPot, potPhrase, toMove, type ToMoveRow } from '../domain/setAside'
import { markSetAsideMoved, payBackNotes } from './setAsideMove'
import { shortAccountLabels } from './budgetLabels'
import { destinationNamer } from './cardLabels'
import { billName, plural, pounds, signedPounds, transactionMeta } from './spendingFormat'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  cardId: string
  /** Only this statement's transactions (settling up). */
  statementKey?: string
  onClose: () => void
  /** After "Moved": the message and the move's id, for Undo. */
  onMoved: (text: string, moveId: string) => void
  now?: () => Date
}

/** "Either of you" for a joint account, else the owner's name. */
const owners = (document: BudgetDocument, ownerPersonIds: readonly string[]) => ownerPersonIds.length > 1 ? 'Either of you' : document.household.adults.find(person => person.id === ownerPersonIds[0])?.name ?? ''

/**
 * Move to the Amex pot (sections plan §1.3, C4): one line per pot the money comes from, each with Copy and a tick. Pots in
 * the Amex pot's own account are a move between pots; others say "bank transfer". Untick a pot that hasn't moved yet: its
 * share stays to move, and a split row keeps that part (F4). Moved records the ticked pots, with Undo. No check follows.
 */
export function MoveToPotSheet({ document, setDocument, cardId, statementKey, onClose, onMoved, now = () => new Date() }: Props) {
  const card = cardTracker(document).cards.find(row => row.id === cardId)
  const pot = document.budget.pots.find(row => row.id === card?.setAside?.potId)
  const today = localDate(now())
  const rows = toMove(document, cardId, statementKey, today)
  // Expecting back (D11, audit 8 D5): held money stays in its pot until the refund or Pay.
  const held = heldPurchases(cardTracker(document), today).filter(row => row.purchase.cardId === cardId && (!statementKey || row.purchase.statementKey === statementKey) && row.outPence > 0)
  const staying = held.filter(row => row.open)
  // Pots left unticked (destination keys): their share stays to move.
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())
  const selected = fromTicked(rows, unticked, pot?.id)
  const plan = moveSteps(document, cardId, selected)
  const name = destinationNamer(document)
  const { copy, hintSeen, status: copiedStatus } = useStepCopy()
  if (!card || !pot || !plan) return null
  const phrase = potPhrase(pot.name)
  const moves = movesByPot(document, rows, pot.id)
  // Into the Amex pot, plus what pays the buffer back (W11): everything leaving the pots.
  const total = plan.totalPence + plan.payBackPence
  const payBacks = payBackNotes(document, card, plan, selected, today)
  const toggle = (key: string) => setUnticked(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const moved = () => { const { text, id } = markSetAsideMoved(document, setDocument, cardId, selected, now(), unticked); onMoved(text, id) }

  // The actions sit in the sheet's footer, so Moved stays in view while the list scrolls (pinned on phones).
  const footer = !rows.length ? <button type="button" className="primary-button" onClick={onClose}>Done</button> : <>
    <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
    <button type="button" className="primary-button" disabled={!selected.length} onClick={moved}>{!selected.length ? 'Tick what you moved' : total ? `Moved ${pounds(Math.abs(total))}` : 'Moved'}</button>
  </>
  return <ModalDialog title={`Move to ${phrase}`} onClose={onClose} className="move-sheet" footer={footer}>
    {!rows.length ? <p className="bring-in-lead">Everything sorted is already in {phrase}.</p> : <>
      <section className="move-summary" aria-labelledby="move-total">
        <p className="spending-eyebrow" id="move-total">{total < 0 ? `Back out of ${pot.name}` : 'To move'}</p>
        <p className="spending-big">{pounds(Math.abs(total))} <small>{plural(selected.length, 'transaction')}</small></p>
      </section>
      {copiedStatus}
      {!hintSeen && <StepCopyHint>Copy each amount for your banking app, then tick it.</StepCopyHint>}
      <ul className="move-pots" aria-label="Moves to make">{moves.map(move => {
        const ticked = !unticked.has(move.key)
        return <li key={move.key} className={`move-pot${ticked ? '' : ' is-off'}`}>
          <label className="move-pot-tick"><input type="checkbox" checked={ticked} onChange={() => toggle(move.key)}/>
            <span className="move-pot-name">{move.pence < 0 ? `Back to ${name(move.destination)}` : name(move.destination)}{move.transfer && <span className="move-pot-transfer">Bank transfer</span>}</span>
            <span className="visually-hidden"> moved</span></label>
          <button type="button" className="secondary-button move-pot-copy" aria-label={`Copy ${pounds(Math.abs(move.pence))} for ${name(move.destination)}`} onClick={() => void copy(Math.abs(move.pence))}>{pounds(Math.abs(move.pence))}</button>
          <details className="move-pot-covers"><summary>{plural(move.items.length, move.pence < 0 ? 'refund' : 'transaction')}</summary>
            <ul>{move.items.map(item => <li key={item.transaction.id}><span>{item.transaction.description} · {transactionMeta(document, item.transaction)}</span><span>{signedPounds(item.pence)}</span></li>)}</ul>
          </details>
        </li>
      })}</ul>
      {payBacks.map(line => <p key={line.key} className="move-pay-back"><strong>{line.lead}</strong> <span>{line.detail}</span></p>)}
      {staying.map(row => <p key={row.purchase.id} className="move-hint move-held">{row.purchase.description}: {pounds(row.outPence)} expecting back stays in {row.byDestination.filter(part => part.outPence > 0).map(part => name(part.destination)).join(' and ')} until the refund (or Not coming back).</p>)}
      <p className="move-hint">Untick a pot you haven’t moved from yet. Its share stays to move.</p>
    </>}
  </ModalDialog>
}

/**
 * The moves to make in the banking app for these set-aside rows, banded by account: out of each pot, send to the
 * hub account, into the Amex pot. Copy-only steps. Used by the Set aside block and the sheet.
 */
export function SetAsideSteps({ document, cardId, rows, onCopy }: { document: BudgetDocument; cardId: string; rows: readonly ToMoveRow[]; onCopy: (pence: number) => void }) {
  const stepKeys = useListNavigation({ label: 'Set-aside moves', keys: { c: 'Copy the amount' } })
  const card = cardTracker(document).cards.find(row => row.id === cardId)
  const pot = document.budget.pots.find(row => row.id === card?.setAside?.potId)
  const plan = moveSteps(document, cardId, rows)
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const label = (accountId: string) => labels.get(accountId) ?? 'Account'
  const potName = (potId?: string) => document.budget.pots.find(row => row.id === potId)?.name ?? 'Pot'
  if (!pot || !plan) return null
  const stepLabel = (step: SettleStep) => step.kind === 'out' ? `Out of ${potName(step.potId)}` : step.kind === 'into' ? `Into ${potName(step.potId)}`
    : step.kind === 'send' ? `Send to ${label(plan.accountId)}` : `Send to ${label(plan.accounts.find(account => account.steps.includes(step))?.accountId ?? '')} from ${label(plan.accountId)}`
  const step = (key: string, text: string, pence: number, potMove: boolean, caption?: string) => <StepRow key={key} mode="copy" stepKey={key} name={text} amountPence={pence} indent={potMove} onCopy={onCopy} caption={caption}/>
  const total = plan.totalPence
  // With rows paying the buffer back (W11), only some of the money goes into the pot: "Only December’s".
  const potMonths = [...new Set(rows.filter(row => !row.front).map(row => row.transaction.statementKey))]
  const only = plan.payBack.length && potMonths.length === 1 ? `Only ${billName(parseStatementKey(potMonths[0]!)?.closeDate ?? '').replace(/ bill$/, '')}’s` : undefined
  // Money goes into the set-aside pot last; when refunds outweigh spend it comes out of it first.
  const potStep = total === 0 ? null : step('set-aside', total > 0 ? `Into ${pot.name}` : `Out of ${pot.name}`, Math.abs(total), true, only)
  // Then the pay-backs, from the same account: Into a source pot, or Send to another account.
  const payBackLabel = (row: SettleStep) => row.kind === 'into' ? `Into ${potName(row.potId)}` : row.kind === 'out' ? `Out of ${potName(row.potId)}` : row.kind === 'send' ? `Send to ${label(row.accountId)}` : `Send to ${label(plan.accountId)} from ${label(row.accountId)}`
  const payBackSteps = plan.payBack.flatMap(row => row.steps).map(row => step(row.key, payBackLabel(row), row.amountPence, row.kind === 'into' || row.kind === 'out'))
  const hub = plan.accounts.find(account => account.accountId === plan.accountId)
  const others = plan.accounts.filter(account => account.accountId !== plan.accountId && account.steps.length)
  return <div className="set-aside-moves" {...stepKeys.listProps}>{stepKeys.hint}
    {total < 0 && hub && <StepGroup heading="h3" title={label(plan.accountId)} aside={owners(document, hub.ownerPersonIds)}>{potStep}</StepGroup>}
    {others.map(account => <StepGroup key={account.accountId} label={`${label(account.accountId)} moves`} heading="h3" title={label(account.accountId)} aside={owners(document, account.ownerPersonIds)}>
      {account.steps.map(row => step(row.key, stepLabel(row), row.amountPence, row.kind === 'out' || row.kind === 'into'))}
    </StepGroup>)}
    {(hub?.steps.length || total > 0 || payBackSteps.length > 0) && <StepGroup label={`${label(plan.accountId)} moves`} heading="h3" title={label(plan.accountId)} aside={owners(document, document.budget.accounts.find(account => account.id === plan.accountId)?.ownerPersonIds ?? [])}
      footer={hub?.oneOffsPence ? `Includes ${pounds(hub.oneOffsPence)} of one-offs already in ${label(plan.accountId)}` : undefined}>
      {hub?.steps.map(row => step(row.key, stepLabel(row), row.amountPence, true))}{total > 0 && potStep}{payBackSteps}
    </StepGroup>}
  </div>
}
