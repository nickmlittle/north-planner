import { createContext, useContext } from 'react'
import type { AccountData } from '../domain/accountData'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { AccountRows, RefreshOutcome, SourceRef } from './accountsApi'
import type { EditBase } from './useSharedHouseholdBudget'

/** What came of asking the bank. `failed` covers anything short of a good refresh, read back. */
export type BankUpdate = 'good' | 'failed'

/** The bank as the screens of a shared household see it. */
export type Bank = {
  /** What the server has: connections, accounts, pots, readings and moves. After a failed first load, nothing. */
  rows: AccountRows | null
  /** The linked pots, their readings and their moves, for naming moves and asking about them. */
  data: AccountData
  /** Nothing has ever been read on this device, so the budget is held back: `waiting` for the first answer, or it `failed`. */
  first?: 'waiting' | 'failed'
  /** `failed`: the last time North asked, it didn't get a good refresh. What it had before is still shown. */
  refresh: 'idle' | 'running' | 'failed'
  /** What the server last said of each connection it was asked to refresh, by ID. */
  outcomes: Readonly<Record<string, RefreshOutcome>>
  /** ISO: when the bank behind a linked pot was last read in full, or, with no pot, the oldest of them all. Nothing if one never was. */
  lastGoodAt: (potId?: string) => string | undefined
  /** Asks the bank for a refresh and waits for it. Asked again meanwhile, it's the same one. */
  update: () => Promise<BankUpdate>
  /** Reads what the server has, without asking the bank. True once it has been read. */
  reload: () => Promise<boolean>
  /** Saves what rests on these links as `by`'s own records (`keepBankRecords`), before they're ended. False if it couldn't be done. It's an ordinary save, so wait for it to land. */
  keep: (by: string, links: readonly SourceRef[]) => boolean
  /** What a form's base looked like with the bank applied, as it was when the form opened. Read this, never `base.document`. */
  appliedBase: (base: EditBase) => BudgetDocument
}

/** Absent in local and per-account budgets, and in a build that offers no bank. */
export const BankContext = createContext<Bank | null>(null)
export const useBank = () => useContext(BankContext)
