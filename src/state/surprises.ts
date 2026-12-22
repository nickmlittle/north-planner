import { createContext, useContext } from 'react'
import type { CardTransaction } from '../domain/cardTracker'
import type { SurpriseMark } from '../domain/surprises'
import type { SurpriseChange } from './surprisesApi'

/** Surprises as the screens of a shared household see them. Each change answers once the marks have been read again. */
export type Surprises = {
  /** The transactions in the budget on screen that are hidden from the signed-in adult. */
  hidden: ReadonlySet<string>
  /** The signed-in adult's own mark on a transaction, revealed or not. */
  markOf: (transactionId: string) => SurpriseMark | undefined
  /** Their own purchase or refund. */
  canMark: (transaction: Pick<CardTransaction, 'kind' | 'personId'>) => boolean
  mark: (transactionId: string, revealOn?: string) => Promise<SurpriseChange>
  /** `null` clears the day. */
  setDay: (transactionId: string, revealOn: string | null) => Promise<SurpriseChange>
  reveal: (transactionId: string) => Promise<SurpriseChange>
}

/** Absent in local and per-account budgets, which have no surprises. */
export const SurprisesContext = createContext<Surprises | null>(null)
export const useSurprises = () => useContext(SurprisesContext)
