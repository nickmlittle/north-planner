import { bankName, isLinked } from './bankMakes'
import { billsAlreadyOut } from './billPayments'
import { neededInPot } from './billSum'
import type { BudgetDocument } from './budgetDocument'
import { fundingShares } from './cardSplits'
import { cardTracker, checkTime, monthOf, type PotCheck, type PotCheckReason } from './cardTracker'
import type { BudgetAccount } from './monthlyBudget'
import { checkPotBalance, checkedOf } from './potBalances'
import { checkedSince, lastPayLanded, spentOutside, type PotLine } from './sectionsModel'
import { setAsideCheck } from './setAsideCheck'

/**
 * Check pots: one flow, per account, since payday, each person their own. Every pot is
 * in it, the Amex pot a row in its account like any other, and no main balance (there is no buffer). **North has** is what
 * the bank should show, moves into the Amex pot not made yet included, so after-move balances still match; for the
 * Amex pot, what it should hold (`setAsideCheck`). A linked pot's row has the bank's own balance instead, so it is never
 * anyone's to check: it counts as checked by when the bank was last read.
 */

/** A spending (Tracked) pot, where less in the bank counts as spent outside the Amex; the Amex pot; or any other pot. */
export type CheckRowKind = 'spending' | 'amex' | 'pot'

/** One thing to check: a pot (`key` its id). */
export type CheckRow = {
  key: string
  potId: string
  accountId: string
  kind: CheckRowKind
  /** The pot's name. */
  name?: string
  /** What the bank should show; absent when North can't say until a first check. */
  north?: number
  /** The part of `north` that is the Amex's, to move into the Amex pot. */
  toMove?: number
  /** A Tracked pot's left this month, when that and To move are all of North's figure. */
  left?: number
  /** The last check, whenever it was. */
  check?: PotCheck
  /**
   * Linked: which bank, and the balance it gives, shown in place of `north`. For the Amex pot, how much of that is waiting
   * for purchases to be sorted, and how short it is (negative) or what it has beyond its bills (`amexGap`).
   */
  bank?: { name: string; pence: number; aheadPence?: number; gapPence?: number }
  /** Checked since the last payday. */
  since: boolean
  /** A spending pot checked since payday with less in the bank, counted as spent outside the Amex: how much (0 when North can't say). */
  outsidePence?: number
}

export type CheckAccount = {
  accountId: string
  /** Whose it is to check: the owner, or for a joint account whoever puts most into it. */
  checker: string
  rows: CheckRow[]
  /** Rows checked since payday. */
  done: number
  /** The newest check since payday, and who made it. */
  lastAt?: string
  by?: string
}

export type PotChecks = {
  /** The day the last pay landed: "since payday" counts from here. Absent when no pay date is set. */
  since?: string
  accounts: CheckAccount[]
}

/**
 * Whose an account's checks are: an account's owner. A joint account is checked by whoever puts most into it (the
 * larger share of pay), so one person's task covers it; the first adult when the shares tie or nobody has pay set.
 */
export function checkerOf(document: Pick<BudgetDocument, 'budget' | 'household'>, account: Pick<BudgetAccount, 'ownerPersonIds'>, month: string): string | undefined {
  if (account.ownerPersonIds.length === 1) return account.ownerPersonIds[0]
  const adults = document.household.adults.filter(adult => !account.ownerPersonIds.length || account.ownerPersonIds.includes(adult.id))
  const shares = fundingShares(document, month)
  const weight = (personId: string) => shares?.find(share => share.personId === personId)?.weight ?? 0
  return adults.reduce<string | undefined>((best, adult) => best === undefined || weight(adult.id) > weight(best) ? adult.id : best, undefined)
}

type GapDocument = Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>
const beyondBills = (document: GapDocument, cardId: string, gapPence: number, today: string) => Math.max(0, gapPence - neededInPot(document, cardId, today))
/** Money in or out of the Amex pot is still to explain, and could be why it holds more than its records say. */
const hasQuestions = (document: GapDocument, cardId: string) => { const ahead = cardTracker(document).movedAhead; return !!ahead?.hasQuestions && ahead.cardId === cardId }

/**
 * What there is to put right in the Amex pot: how short it is (negative), or the extra no bill needs, which stays put until
 * one doesn't. Extra waits too while there are moves of the pot's to explain, since one of them could be why.
 */
export const amexGap = (document: GapDocument, cardId: string, gapPence: number | undefined, today: string): number =>
  gapPence && gapPence > 0 ? hasQuestions(document, cardId) ? 0 : beyondBills(document, cardId, gapPence, today) : gapPence ?? 0

/** Whether there is extra that waits for its moves to be explained. */
export const extraWaits = (document: GapDocument, cardId: string, today: string): boolean =>
  hasQuestions(document, cardId) && beyondBills(document, cardId, setAsideCheck(document, cardId, today)?.gapPence ?? 0, today) > 0

/**
 * Every account's checks, in the accounts' order: each pot in the plan's order, from Home's pot lines (`lines`) with
 * North's figure, and the card's Amex pot with what it should hold (never below nothing, as when extra money paid a bill).
 */
export function potChecks(document: BudgetDocument, lines: readonly PotLine[], today: string): PotChecks {
  const tracker = cardTracker(document)
  const since = lastPayLanded(document, today)
  const month = monthOf(today)
  const amex = new Map(tracker.cards.flatMap(card => {
    const check = setAsideCheck(document, card.id, today)
    return check ? [[check.potId, { shouldHold: Math.max(0, check.shouldHoldPence), aheadPence: check.movedAheadPence ?? 0, gapPence: check.gapPence, cardId: card.id }] as const] : []
  }))
  const accounts = document.budget.accounts.flatMap((account): CheckAccount[] => {
    const rows: CheckRow[] = document.budget.pots.flatMap((pot): CheckRow[] => {
      if (pot.accountId !== account.id) return []
      const check = checkedOf(document, pot.id)
      const linked = check && isLinked(document, pot.id) ? { bank: { name: bankName(document, pot.id), pence: check.pence } } : undefined
      const base = { key: pot.id, potId: pot.id, accountId: account.id, name: pot.name, ...check ? { check } : {}, since: !!check && checkedSince(checkTime(check), since, today) }
      const card = amex.get(pot.id)
      if (card) {
        const gapPence = linked ? amexGap(document, card.cardId, card.gapPence, today) : 0
        return [{ ...base, kind: 'amex', north: card.shouldHold, ...linked ? { bank: { ...linked.bank, ...card.aheadPence > 0 ? { aheadPence: card.aheadPence } : {}, ...gapPence ? { gapPence } : {} } } : {} }]
      }
      const line = lines.find(row => row.potId === pot.id)
      if (!line) return []
      const toMove = line.monzo?.parts.toMove ?? 0
      const parts = line.monzo?.parts
      const onlyLeft = line.kind === 'tracked' && parts?.thisMonth !== undefined && !parts.lastMonthLeft && !parts.carriedOver && !parts.movedAhead && !parts.notExplained
      return [{
        ...base, kind: line.kind === 'tracked' ? 'spending' : 'pot',
        ...line.monzo ? { north: line.monzo.expected } : {},
        ...toMove ? { toMove } : {},
        ...onlyLeft && toMove ? { left: parts.thisMonth } : {},
        ...linked,
        ...line.kind === 'tracked' && base.since && check?.reason === 'spent-outside' ? { outsidePence: spentOutside(document, pot.id) ?? 0 } : {},
      }]
    })
    const checker = checkerOf(document, account, month)
    if (!rows.length || !checker) return []
    const latest = rows.filter(row => row.since).map(row => row.check!).sort((a, b) => checkTime(a).localeCompare(checkTime(b))).at(-1)
    return [{ accountId: account.id, checker, rows, done: rows.filter(row => row.since).length, ...latest ? { lastAt: checkTime(latest), ...latest.by ? { by: latest.by } : {} } : {} }]
  })
  return { ...since ? { since } : {}, accounts }
}

/** Someone has to type it: nothing else can check it. */
export const byHand = (row: Pick<CheckRow, 'bank'>) => !row.bank
/** What's left for someone to type since payday. */
export const leftToCheck = (accounts: readonly CheckAccount[]) => accounts.flatMap(account => account.rows).filter(row => byHand(row) && !row.since).length

/** One person's accounts. */
export const checksFor = (checks: PotChecks, personId: string) => checks.accounts.filter(account => account.checker === personId)

/** A row's gap: what the bank shows less North's figure (+ more in the bank, − less). Absent without North's figure. */
export const gapOf = (row: Pick<CheckRow, 'north'>, shows: number): number | undefined => row.north === undefined ? undefined : shows - row.north

/** Less in the bank on a spending pot: counted as spent outside the Amex unless "It's something else". */
export const spentOutsideGap = (row: Partial<Pick<CheckRow, 'kind'>>, gap: number | undefined) => row.kind === 'spending' && gap !== undefined && gap < 0

/** Why a figure differs and is right anyway (Explain): kept with the check. */
export type Explanation = { reason: PotCheckReason; note?: string }

/**
 * Record what the bank shows for one pot: its check, with an explanation (kept). Less in the bank
 * than North has on a spending pot is stored as spent outside the Amex unless another explanation is given, and the check
 * keeps how much less, with the bills North already had as gone.
 */
export function checkRow<T extends BudgetDocument>(document: T, row: Pick<CheckRow, 'key' | 'potId' | 'accountId'> & Partial<Pick<CheckRow, 'kind' | 'north'>>, pence: number, now: Date, by?: string, why?: Explanation): T {
  const gap = gapOf(row, pence)
  const explained = why ?? (spentOutsideGap(row, gap) ? { reason: 'spent-outside' as const } : undefined)
  return checkPotBalance(document, row.potId, pence, now, { ...explained, ...by ? { by } : {}, ...gap !== undefined ? { short: { pence: Math.max(0, -gap), alreadyOut: billsAlreadyOut(document, row.potId, now) } } : {} })
}

/** "It's something else": a spending pot's last check, stored as spent outside the Amex, kept as another reason. */
export function somethingElse<T extends BudgetDocument>(document: T, row: Pick<CheckRow, 'potId' | 'check'>): T {
  const check = row.check
  if (!check) return document
  return checkPotBalance(document, row.potId, check.pence, new Date(check.at), { reason: 'other', ...check.note ? { note: check.note } : {}, ...check.by ? { by: check.by } : {} })
}

/**
 * Everything matches (one tap): every row with a figure to record, the one typed or else North's, checked now. A spending
 * pot showing less is recorded as spent outside the Amex; other gaps are left for Top up, Explain or Leave it, and rows
 * with no figure for a first check.
 */
export function checkMatching<T extends BudgetDocument>(document: T, rows: ReadonlyArray<Pick<CheckRow, 'key' | 'potId' | 'accountId' | 'north'> & Partial<Pick<CheckRow, 'kind'>>>, typed: ReadonlyMap<string, number>, now: Date, by?: string): T {
  return matchingRows(rows, typed).reduce((next, row) => checkRow(next, row, typed.get(row.key) ?? row.north!, now, by), document)
}

/**
 * The rows Everything matches records: typed with no gap (or a first check), typed less on a spending pot (spent outside
 * the Amex, by default), or untyped with North's figure.
 */
export function matchingRows<R extends Pick<CheckRow, 'key' | 'north'> & Partial<Pick<CheckRow, 'kind'>>>(rows: readonly R[], typed: ReadonlyMap<string, number>): R[] {
  return rows.filter(row => {
    const shows = typed.get(row.key)
    if (shows === undefined) return row.north !== undefined
    const gap = gapOf(row, shows)
    return !gap || spentOutsideGap(row, gap)
  })
}
