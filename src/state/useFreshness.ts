import { useEffect, useMemo, useState } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { accountFreshness, changesAt, isConnected, type AccountFreshness } from '../domain/freshness'
import { useBank } from './bank'
import { linkedPots } from './bankRows'
import { useSharedEditing } from './sharedEditing'
import { useViewerPerson } from './transferPerson'

export type Freshness = { rows: readonly AccountFreshness[]; viewer: string; /** Of the time the rows were worked out for. */ today: string }

/**
 * How fresh every account is, for the screens that say so, worked out again as an account becomes due, at midnight and on
 * coming back to the page. Nothing while no account is connected.
 */
export function useFreshness(document: BudgetDocument): Freshness | undefined {
  const bank = useBank(), membershipId = useSharedEditing()?.scope?.membershipId ?? '', viewer = useViewerPerson(document.household.adults.map(adult => adult.id))
  const [now, setNow] = useState(() => new Date())
  const bankRows = bank?.rows, refresh = bank?.refresh, outcomes = bank?.outcomes
  const rows = useMemo(() => {
    const links = bankRows && refresh && outcomes ? linkedPots({ rows: bankRows, refresh, outcomes }, document, membershipId) : []
    const all = links.length ? accountFreshness(document, links, now) : []
    return isConnected(all) ? all : undefined
  }, [document, bankRows, refresh, outcomes, membershipId, now])

  useEffect(() => {
    if (!rows) return
    const again = () => setNow(new Date())
    const onReturn = () => { if (window.document.visibilityState !== 'hidden') again() }
    const timer = window.setTimeout(again, changesAt(rows, new Date()) - Date.now())
    window.addEventListener('focus', onReturn)
    window.document.addEventListener('visibilitychange', onReturn)
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', onReturn); window.document.removeEventListener('visibilitychange', onReturn) }
  }, [rows])

  return rows && { rows, viewer, today: localDate(now) }
}
