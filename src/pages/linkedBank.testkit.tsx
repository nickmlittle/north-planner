/** One screen of a shared household with a linked bank: it draws with the bank applied, and saves without it, as the app does. */
import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { act, render } from '@testing-library/react'
import type { AccountData } from '../domain/accountData'
import { applyBank, keepBankRecords, withoutBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { keepPayday } from '../domain/paydayMoves'
import { BankContext, type Bank } from '../state/bank'
import { SharedEditingContext, type SharedEditing } from '../state/sharedEditing'
import { without } from '../test/bank'
import { bankWith } from '../test/bankContext'
import type { EditBase } from '../state/useSharedHouseholdBudget'
import { sharedAs } from './shared.testkit'

type Screen = (document: BudgetDocument, setDocument: Dispatch<SetStateAction<BudgetDocument>>) => ReactNode

export function renderLinked(saved: BudgetDocument, data: AccountData, today: string, screen: Screen, { as = 'ada', bank = {}, scope, editing: more = {} }: { as?: string; editing?: Partial<SharedEditing>; bank?: Partial<Bank>; /** Who is asking, for a screen that asks the server. */ scope?: SharedEditing['scope'] } = {}) {
  /** `saved` is the budget as it would be on the server, with none of the bank's records. */
  const now = { saved, set: (_: { data?: AccountData; bank?: Partial<Bank> }): void => { void _ } }
  const bases = new WeakMap<EditBase, BudgetDocument>()
  function Shared() {
    const [document, setSaved] = useState(saved), [given, setGiven] = useState({ data, bank })
    now.saved = document
    now.set = next => act(() => setGiven(current => ({ data: next.data ?? current.data, bank: { ...current.bank, ...next.bank } })))
    const apply = (budget: BudgetDocument) => keepPayday(applyBank(budget, given.data, today), given.data, given.bank.rows, today)
    const setDocument: Dispatch<SetStateAction<BudgetDocument>> = change => setSaved(current => {
      const applied = apply(current), edited = typeof change === 'function' ? change(applied) : change
      return edited === applied ? current : withoutBank(current, edited)
    })
    // A form's base is the budget as it opened, with the bank as it was then. Nobody else edits, so it always applies.
    const capture = () => { const base = { document: now.saved, revision: 1, editVersion: 1 } as EditBase; bases.set(base, apply(now.saved)); return base }
    const editing = { ...sharedAs(as), scope, revision: 1, ...more, capture, apply: (_: EditBase, change: SetStateAction<BudgetDocument>) => { setDocument(change); return { kind: 'applied' as const } } }
    return <SharedEditingContext.Provider value={editing}><BankContext.Provider value={bankWith(given.data, { appliedBase: base => bases.get(base)!, keep: (by, links) => { const kept = keepBankRecords(now.saved, given.data, without(given.data, given.data.links.filter(link => links.some(row => row.sourceId === link.sourceId)).map(link => link.potId)), by, new Date()); if (kept) setSaved(kept); return !!kept }, ...given.bank })}>{screen(apply(document), setDocument)}</BankContext.Provider></SharedEditingContext.Provider>
  }
  render(<Shared/>)
  return now
}
