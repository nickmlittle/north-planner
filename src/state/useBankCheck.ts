import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { bankName, closedText, isClosed, movedByStep, NO_POTS, stalePots } from '../domain/bankMakes'
import { nameMoves } from '../domain/bankMoveNames'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cantText } from '../domain/freshness'
import { isOnItsWay } from '../domain/paydayMoves'
import { useBank } from './bank'
import { useViewerPerson } from './transferPerson'

export type BankCheck = {
  /** The linked pots North can't ask for money about now. Empty with no bank. */
  stale: ReadonlySet<string>
  /** It's being asked, so what's missing may be back in a moment. */
  checking: boolean
  /** Why, when there are any: "Can’t reach Monzo, last checked 09:12", or "Bills is closed at Monzo, so unlink it in Settings". */
  line?: string
  /** Every one of them is closed at the bank, so checking again won't bring anything back. */
  allClosed?: true
  /** The same of one pot, when North can't ask for money about it. */
  lineFor: (potId: string) => string | undefined
  /** What the bank shows was moved for a month's payday steps, by step, whatever was ticked by hand. */
  moved: (month: string) => ReturnType<typeof movedByStep>
}

const NO_MOVES: ReturnType<typeof movedByStep> = new Map()
const isSeen = () => window.document.visibilityState !== 'hidden'

/**
 * Whether the bank was read recently enough to ask for money (`FRESH_MS`). A page where money is moved `asks` as it opens;
 * any page asks once its amounts have gone out of date in front of someone. Coming back to the app asks by itself, and
 * `useBankView` asks just before the hour, so on a page left open they only go when the bank didn't answer.
 */
export function useBankCheck(document: BudgetDocument, today: string, { asks = false }: { asks?: boolean } = {}): BankCheck {
  const bank = useBank(), viewer = useViewerPerson(document.household.adults.map(adult => adult.id))
  // Only read again when it could change an answer: as the next pot goes out of date, and on coming back.
  const [now, setNow] = useState(() => Date.now())
  const data = bank?.data, lastGoodAt = bank?.lastGoodAt, linked = !!data?.links.length
  const { stale, unsure, until } = useMemo(() => data && lastGoodAt && linked ? stalePots(document, data, lastGoodAt, viewer, now) : { stale: NO_POTS, unsure: NO_POTS, until: undefined }, [document, data, lastGoodAt, linked, viewer, now])
  /** The bank could say more of it if it were asked. */
  const isBehind = (id: string) => !unsure.has(id) && !isClosed(document, id), isOld = [...stale].some(isBehind)
  const ask = useEffectEvent(() => { if (isSeen()) void bank?.update() })

  useEffect(() => { if (asks && linked) ask() }, [asks, linked])
  // Asked once each time they go out of date, not again for a refresh that fails.
  useEffect(() => { if (isOld) ask() }, [isOld])
  useEffect(() => {
    if (until === undefined) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, until - Date.now()))
    return () => window.clearTimeout(timer)
  }, [until])
  useEffect(() => {
    if (!linked) return
    const onReturn = () => { if (isSeen()) setNow(Date.now()) }
    window.addEventListener('focus', onReturn)
    window.document.addEventListener('visibilitychange', onReturn)
    return () => { window.removeEventListener('focus', onReturn); window.document.removeEventListener('visibilitychange', onReturn) }
  }, [linked])

  const moved = useMemo(() => {
    let named: ReturnType<typeof nameMoves> | undefined
    return (month: string) => linked && data ? movedByStep(named ??= nameMoves(document, data), month) : NO_MOVES
  }, [document, data, linked])

  if (!bank || !stale.size) return { stale: NO_POTS, checking: false, moved, lineFor: () => undefined }
  const checking = isOld && bank.refresh !== 'failed'
  const say = (of: readonly string[]) => {
    const pots = of.filter(id => !isClosed(document, id))
    if (!pots.length) return closedText(document, of)
    const name = bankName(document, pots[0]!), old = pots.some(isBehind)
    if (old && checking) return `Checking ${name}…`
    const last = pots.flatMap(id => bank.lastGoodAt(id) ?? []).sort((a, b) => Date.parse(a) - Date.parse(b))[0]
    return cantText(old ? 'reach' : 'check', name, last, today)
  }
  return { stale, checking, moved, line: say([...stale]), ...[...stale].every(id => isClosed(document, id)) ? { allClosed: true as const } : {}, lineFor: potId => stale.has(potId) ? say([potId]) : undefined }
}

/** The same for payday's screens. While North's money may be on its way to a pot, or out of one, nobody is asked to move it too. */
export function usePaydayCheck(document: BudgetDocument, today: string, options?: { asks?: boolean }): BankCheck & { /** Without North's own. */ unread: BankCheck['stale'] } {
  const check = useBankCheck(document, today, options), unread = check.stale, rows = useBank()?.rows
  const ends = new Set((rows?.transfers?.list ?? []).filter(row => row.process === 'payday' && isOnItsWay(row)).flatMap(row => [row.from.sourceId, row.to.sourceId]))
  const moving = (rows?.pots ?? []).flatMap(pot => ends.has(pot.id) && pot.northPotId ? [pot.northPotId] : []), line = 'North is moving money'
  if (!moving.length) return { ...check, unread }
  return { ...check, unread, stale: new Set([...check.stale, ...moving]), line: check.line ?? line, lineFor: potId => check.lineFor(potId) ?? (moving.includes(potId) ? line : undefined) }
}
