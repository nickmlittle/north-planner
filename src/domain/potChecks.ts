import type { BudgetDocument } from './budgetDocument'
import { bufferBalance, checkBuffer } from './buffer'
import { fundingShares } from './cardSplits'
import { cardTracker, monthOf, type PotCheck, type PotCheckReason } from './cardTracker'
import type { BudgetAccount } from './monthlyBudget'
import { checkPotBalance } from './potBalances'
import { checkedSince, lastPayLanded, type PotLine } from './sectionsModel'

/**
 * Check pots (sections plan §1.4, §2.5, K10, C8): one flow, per account, since payday, each person their own. Every pot but
 * the Amex pot (checked once, at Pay) is in it, and the buffer's main balance stays in as one row. **North has** is what
 * the bank should show, moves into the Amex pot not made yet included (C4), so after-move balances still match.
 * Rules: docs/card-tracker-rules.md, "Checking pots".
 */

/** One thing to check: a pot, or an account's main balance (`key` `account:<id>`). */
export type CheckRow = {
  key: string
  potId?: string
  accountId: string
  /** The pot's name; absent for the main balance. */
  name?: string
  /** What the bank should show; absent when North can't say until a first check. */
  north?: number
  /** The part of `north` that is the Amex's, to move into the Amex pot (C4). */
  toMove?: number
  /** A Tracked pot's left this month, when that and To move are all of North's figure. */
  left?: number
  /** The last check, whenever it was. */
  check?: PotCheck
  /** Checked since the last payday (K10). */
  since: boolean
}

export type CheckAccount = {
  accountId: string
  /** Whose it is to check (C8): the owner, or for a joint account whoever puts most into it. */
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
 * Whose an account's checks are (C8): an account's owner. A joint account is checked by whoever puts most into it (the
 * larger share of pay), so one person's task covers it; the first adult when the shares tie or nobody has pay set.
 */
export function checkerOf(document: Pick<BudgetDocument, 'budget' | 'household'>, account: Pick<BudgetAccount, 'ownerPersonIds'>, month: string): string | undefined {
  if (account.ownerPersonIds.length === 1) return account.ownerPersonIds[0]
  const adults = document.household.adults.filter(adult => !account.ownerPersonIds.length || account.ownerPersonIds.includes(adult.id))
  const shares = fundingShares(document, month)
  const weight = (personId: string) => shares?.find(share => share.personId === personId)?.weight ?? 0
  return adults.reduce<string | undefined>((best, adult) => best === undefined || weight(adult.id) > weight(best) ? adult.id : best, undefined)
}

/**
 * Every account's checks, in the accounts' order: each pot from Home's pot lines (`lines`, K1) with North's figure, and the
 * buffer's main balance when the buffer is an account's main balance. The Amex pot isn't in it.
 */
export function potChecks(document: BudgetDocument, lines: readonly PotLine[], today: string): PotChecks {
  const tracker = cardTracker(document)
  const since = lastPayLanded(document, today)
  const buffer = bufferBalance(document, today)
  const mainBalance = buffer?.destination.kind === 'account' ? buffer.destination.accountId : undefined
  const month = monthOf(today)
  const accounts = document.budget.accounts.flatMap((account): CheckAccount[] => {
    const rows: CheckRow[] = lines.flatMap(line => {
      const pot = document.budget.pots.find(row => row.id === line.potId)
      if (pot?.accountId !== account.id) return []
      const check = tracker.pots[pot.id]?.checkedBalance
      const toMove = line.monzo?.parts.toMove ?? 0
      const parts = line.monzo?.parts
      const onlyLeft = line.kind === 'tracked' && parts?.thisMonth !== undefined && !parts.lastMonthLeft && !parts.carriedOver && !parts.notExplained
      return [{
        key: pot.id, potId: pot.id, accountId: account.id, name: pot.name,
        ...line.monzo ? { north: line.monzo.expected } : {},
        ...toMove ? { toMove } : {},
        ...onlyLeft && toMove ? { left: parts.thisMonth } : {},
        ...check ? { check } : {},
        since: !!check && checkedSince(check.at, since, today),
      }]
    })
    if (account.id === mainBalance) {
      const check = buffer?.checked
      rows.push({ key: `account:${account.id}`, accountId: account.id, ...buffer?.balancePence !== undefined ? { north: buffer.balancePence } : {}, ...check ? { check } : {}, since: !!check && checkedSince(check.at, since, today) })
    }
    const checker = checkerOf(document, account, month)
    if (!rows.length || !checker) return []
    const latest = rows.filter(row => row.since).map(row => row.check!).sort((a, b) => a.at.localeCompare(b.at)).at(-1)
    return [{ accountId: account.id, checker, rows, done: rows.filter(row => row.since).length, ...latest ? { lastAt: latest.at, ...latest.by ? { by: latest.by } : {} } : {} }]
  })
  return { ...since ? { since } : {}, accounts }
}

/** One person's accounts (C8). */
export const checksFor = (checks: PotChecks, personId: string) => checks.accounts.filter(account => account.checker === personId)

/** A row's gap: what the bank shows less North's figure (+ more in the bank, − less). Absent without North's figure. */
export const gapOf = (row: Pick<CheckRow, 'north'>, shows: number): number | undefined => row.north === undefined ? undefined : shows - row.north

/** Why a figure differs and is right anyway (Explain): kept with the check. */
export type Explanation = { reason: PotCheckReason; note?: string }

/** Record what the bank shows for one row: a pot's check (with an explanation, kept), or the main balance's. */
export function checkRow<T extends BudgetDocument>(document: T, row: Pick<CheckRow, 'key' | 'potId' | 'accountId'>, pence: number, now: Date, by?: string, why?: Explanation): T {
  if (row.potId) return checkPotBalance(document, row.potId, pence, now, { ...why, ...by ? { by } : {} })
  return checkBuffer(document, { kind: 'account', accountId: row.accountId }, pence, now)
}

/**
 * Everything matches (one tap): every row with a figure to record, the one typed or else North's, checked now. Rows with
 * a gap are left for Top up, Explain or Leave it, and rows with no figure for a first check.
 */
export function checkMatching<T extends BudgetDocument>(document: T, rows: ReadonlyArray<Pick<CheckRow, 'key' | 'potId' | 'accountId' | 'north'>>, typed: ReadonlyMap<string, number>, now: Date, by?: string): T {
  return matchingRows(rows, typed).reduce((next, row) => checkRow(next, row, typed.get(row.key) ?? row.north!, now, by), document)
}

/** The rows Everything matches records: typed with no gap (or a first check), or untyped with North's figure. */
export function matchingRows<R extends Pick<CheckRow, 'key' | 'north'>>(rows: readonly R[], typed: ReadonlyMap<string, number>): R[] {
  return rows.filter(row => {
    const shows = typed.get(row.key)
    if (shows === undefined) return row.north !== undefined
    return !gapOf(row, shows)
  })
}

/**
 * The record (K3): "Checked Thu 3 Dec · Monzo Joint 5 ✓ · Nationwide Ben 1 ✓ · Starling Ada 1 ✓ (Ada)". Every account,
 * with who checked it when that isn't `person`; an account not finished says how far it got.
 */
export function recordText(checks: PotChecks, person: string, names: { account: (accountId: string) => string; person: (personId: string) => string }, day: (iso: string) => string): string {
  const latest = checks.accounts.map(account => account.lastAt).filter((at): at is string => !!at).sort().at(-1)
  const parts = checks.accounts.map(account => {
    const who = account.by && account.by !== person ? ` (${names.person(account.by)})` : ''
    return `${names.account(account.accountId)} ${account.done === account.rows.length ? `${account.rows.length} ✓` : `${account.done} of ${account.rows.length}`}${who}`
  })
  return [latest ? `Checked ${day(latest)}` : 'Not checked since payday', ...parts].join(' · ')
}
