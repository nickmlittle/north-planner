import { useState, type Dispatch, type SetStateAction } from 'react'
import { EmptyState, PageHeader } from '../components/ui'
import { useStepCopy } from '../components/ui/useStepCopy'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { movesModel, tickAllMoves, tickMove, untickMove, type MoveRow } from '../domain/moves'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import { shortAccountLabels } from './budgetLabels'
import { plural, pounds } from './spendingFormat'
import './MovesPage.css'

/** What Moved did, for the toast where Moves returns to: "Sorted 4 · moved £140.59", and its Undo. */
export type MovesDone = { text: string; undo?: (current: BudgetDocument) => BudgetDocument }

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** Back to whatever opened Moves; after Moved, with the toast to show there. */
  onDone: (done?: MovesDone) => void
  today?: string
  now?: () => Date
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/**
 * Moves (docs/card-tracker-rules.md, "Moves"): the money to move into the Amex pot, one row per pot it comes from, grouped
 * by account with the Amex pot's own account first, and any money going back out ("Back to"). Each amount is a copy
 * button; a tick records who and when. Moved ticks the rest, and Moves returns to what opened it with the toast.
 */
export function MovesPage({ document, setDocument, onDone, today = localDate(), now = () => new Date() }: Props) {
  const model = movesModel(document, today)
  const { copy, status } = useStepCopy()
  const stored = useStoredTransferPerson()
  const me = devicePerson(stored, document.household.adults.map(adult => adult.id))
  const by = me === 'both' ? '' : me
  const nameOf = (id?: string) => document.household.adults.find(adult => adult.id === id)?.name
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  // Read once: what opened Moves, and how many rows were sorted on the way (Sort passes it).
  const [opener] = useState(() => ({ backTo: window.history.state?.northBackTo as string | undefined, sorted: Number(window.history.state?.northSorted) || 0 }))
  const homeAccount = model.accounts[0] && !model.accounts[0].rows.some(row => row.transfer) ? model.accounts[0].accountId : undefined
  const title = model.totalPence > 0 ? `Move ${pounds(model.totalPence)} into the Amex pot` : model.totalPence < 0 ? `Move ${pounds(-model.totalPence)} back out of the Amex pot` : 'Moves'
  const empty = !model.accounts.length && !model.backTo.length

  const tick = (row: MoveRow) => setDocument(current => row.tickId ? untickMove(current, row.tickId) : tickMove(current, row.key, by, now(), today))
  const moved = () => {
    const result = tickAllMoves(document, by, now(), today)
    setDocument(result.document)
    const amount = pounds(Math.abs(model.totalPence))
    // Every row already ticked: Moved records nothing, so there's nothing to undo.
    onDone({ text: opener.sorted ? `Sorted ${opener.sorted} · moved ${amount}` : `Moved ${amount}`, ...result.document !== document ? { undo: result.undo } : {} })
  }

  const row = (move: MoveRow, back = false) => {
    const label = back ? `Back to ${move.label}` : ownerLabel(document, move)
    const covers = move.items.length === 1 ? `${move.items[0]!.transaction.description} · 1 transaction` : plural(move.items.length, 'transaction')
    return <li key={move.tickId ?? move.key} className={`moves-row${move.tickId ? ' is-ticked' : ''}`}>
      <label className="moves-row-tick"><input type="checkbox" checked={!!move.tickId} onChange={() => tick(move)}/><span className="moves-row-name">{label}</span></label>
      <button type="button" className="secondary-button moves-row-copy" aria-label={`Copy ${pounds(move.pence)} for ${label}`} onClick={() => void copy(move.pence)}>{pounds(move.pence)}</button>
      {move.tickedAt && <p className="moves-row-ticked">Ticked {clock(move.tickedAt)}{nameOf(move.tickedBy) ? ` · ${nameOf(move.tickedBy)}` : ''}</p>}
      {back && move.items.length === 1 ? <p className="moves-row-covers">{move.items[0]!.transaction.description}</p>
        : <details className="moves-row-covers"><summary>{covers}</summary>
          <ul>{move.items.map(item => <li key={item.transaction.id}><span>{item.transaction.description}</span><span>{pounds(item.pence)}</span></li>)}</ul>
        </details>}
    </li>
  }

  return <div className="page-frame page-frame--reading moves-page">
    {opener.backTo && <button type="button" className="text-button moves-back" onClick={() => onDone()}>← {opener.backTo}</button>}
    <PageHeader title={title} titleText={title}/>
    {status}
    {empty ? <EmptyState title="Nothing to move">Everything sorted is already in the Amex pot.</EmptyState> : <>
      {model.accounts.map(account => <section key={account.accountId} className="moves-account" aria-labelledby={`moves-${account.accountId}`}>
        <h2 id={`moves-${account.accountId}`}>{account.accountId === homeAccount ? `In ${labels.get(account.accountId) ?? account.name}` : `${labels.get(account.accountId) ?? account.name} · by bank transfer`}</h2>
        <ul className="moves-rows">{account.rows.map(move => row(move))}{account.accountId === homeAccount && model.backTo.map(move => row(move, true))}</ul>
      </section>)}
      {!homeAccount && model.backTo.length > 0 && <section className="moves-account" aria-labelledby="moves-back">
        <h2 id="moves-back">Back out of the Amex pot</h2>
        <ul className="moves-rows">{model.backTo.map(move => row(move, true))}</ul>
      </section>}
      <p className="moves-hint">Tick each as you go, or Moved ticks them all. An unticked one stays to move.</p>
      <button type="button" className="primary-button moves-moved" onClick={moved}>Moved {pounds(Math.abs(model.totalPence))}</button>
    </>}
  </div>
}

/** "Ben’s Spending" for a pot in one person's account, else the pot's name. */
function ownerLabel(document: BudgetDocument, move: MoveRow): string {
  if (move.destination.kind !== 'pot') return move.label
  const potId = move.destination.potId
  const accountId = document.budget.pots.find(pot => pot.id === potId)?.accountId
  const owners = document.budget.accounts.find(account => account.id === accountId)?.ownerPersonIds ?? []
  const owner = owners.length === 1 ? document.household.adults.find(adult => adult.id === owners[0])?.name : undefined
  return owner && !move.label.includes(owner) ? `${owner}’s ${move.label}` : move.label
}
