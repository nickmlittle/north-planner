import { longDay } from '../formatting/date'
import { list } from '../formatting/list'
import { timeWhen } from '../formatting/time'
import { shortAccountLabels } from './accountNames'
import { FRESH_MS } from './bankMakes'
import { isFromBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { cardTracker, checkTime, daysBetween, localDate } from './cardTracker'
import { lastImport } from './cardSorting'
import { accountSide, type Side } from './ownership'
import { checkedOf } from './potBalances'
import { potKind } from './potKinds'
import { providerFor, type Way } from './providers'

/**
 * How fresh every account is: how it's updated, when it last was, whether it's due, and what Home, its list and Update
 * say of it. Separate from "may be behind" (`BRING_IN_AFTER_DAYS`), which holds back Spending's pace. Nothing here changes a figure.
 */

/** A connection that feeds a linked pot. */
export type FreshConnection = {
  id: string
  /** The adult it belongs to, who alone can approve it again. */
  ownerId: string
  lastGoodAt?: string
  /** YYYY-MM-DD. */
  approvalEndsOn?: string
  /** Its access has ended, or was given again and isn't approved yet. */
  needsApproval?: boolean
  /** Three updates have failed since the last good one. */
  failing?: boolean
  /** Being asked now, or it didn't answer the last time this screen asked. */
  refresh?: 'running' | 'failed'
}
/** A linked pot, by its provider's ID. With no connection, nothing reads it any more. */
export type LinkedPot = { potId: string; provider: string; connection?: FreshConnection }

export type AccountFreshness = {
  /** The account's ID, or the card's. */
  accountId: string
  name: string
  way: Way
  side: Side
  /** The last update that finished, whatever it found. */
  updatedAt?: string
  due: boolean
  /** Automatic only: the bank's name, and the connection that feeds it. */
  bank?: string
  connection?: FreshConnection
  problem?: 'needs-approval' | 'failing'
  /** Access ends within 14 days, or should have by now. */
  approvalEndsOn?: string
  /** On the computer only: the last time was a look that found nothing, when the last upload was, and what it added. */
  nothingNew?: true
  uploadedAt?: string
  added?: number
}

const DAY_MS = 24 * 60 * 60_000
const APPROVE_WITHIN_DAYS = 14

/** The same time a month later, or on that month's last day when it's shorter. */
function monthAfter(iso: string): number {
  const from = new Date(iso), to = new Date(from)
  to.setMonth(from.getMonth() + 1)
  if (to.getDate() !== from.getDate()) to.setDate(0)
  return to.getTime()
}
const oldest = (times: Array<string | undefined>) => times.every(time => time !== undefined) ? times.reduce<string | undefined>((first, time) => first && Date.parse(first) <= Date.parse(time) ? first : time, undefined) : undefined

/** One that just didn't answer counts once what North has is too old to ask for money on, as `stalePots` has it. */
const isFailing = ({ failing, refresh, lastGoodAt }: FreshConnection, now: Date) =>
  !!failing || refresh === 'failed' && !(lastGoodAt && now.getTime() - Date.parse(lastGoodAt) < FRESH_MS)

function automatic(linked: readonly LinkedPot[], now: Date): Pick<AccountFreshness, 'way' | 'updatedAt' | 'due' | 'bank' | 'connection' | 'problem' | 'approvalEndsOn'> {
  const connections = linked.flatMap(pot => pot.connection ?? [])
  const connection = connections.find(row => row.needsApproval) ?? connections.find(row => isFailing(row, now)) ?? connections[0]
  const problem = connection?.needsApproval ? 'needs-approval' : connection && isFailing(connection, now) ? 'failing' : undefined
  const updatedAt = oldest(linked.map(pot => pot.connection?.lastGoodAt)), endsOn = connection?.approvalEndsOn
  return {
    way: 'automatic', bank: providerFor(linked[0]!.provider).name, ...connection ? { connection } : {}, ...updatedAt ? { updatedAt } : {}, ...problem ? { problem } : {},
    ...endsOn && !connection.needsApproval && daysBetween(localDate(now), endsOn) <= APPROVE_WITHIN_DAYS ? { approvalEndsOn: endsOn } : {},
    due: !!problem || !updatedAt || now.getTime() - Date.parse(updatedAt) >= DAY_MS,
  }
}

/**
 * Every card, then every account with a pot in it, those that are spent from before savings. An account is automatic when
 * one of its pots is linked, whichever provider it's with. `links` are the linked pots of the whole household.
 */
export function accountFreshness(document: BudgetDocument, links: readonly LinkedPot[], now: Date): AccountFreshness[] {
  const tracker = cardTracker(document), names = shortAccountLabels(document.budget.accounts, document.household.adults)
  const cards = tracker.cards.map((card): AccountFreshness => {
    const last = lastImport(tracker, card.id), looked = tracker.upToDate?.[card.id]
    const nothingNew = !!looked && !(last && Date.parse(last.at) >= Date.parse(looked)), updatedAt = nothingNew ? looked : last?.at
    return {
      accountId: card.id, name: card.name, way: 'on-the-computer', side: accountSide(document, card.payFromAccountId),
      ...updatedAt ? { updatedAt } : {}, ...nothingNew ? { nothingNew } : {}, ...last ? { uploadedAt: last.at, added: last.added } : {},
      due: !updatedAt || localDate(new Date(updatedAt)) < localDate(now),
    }
  })
  const accounts = document.budget.accounts.flatMap(account => {
    const pots = document.budget.pots.filter(pot => pot.accountId === account.id)
    if (!pots.length) return []
    const base = { accountId: account.id, name: names.get(account.id)!, side: accountSide(document, account.id) }
    const linked = links.filter(link => pots.some(pot => pot.id === link.potId))
    const isSpentFrom = pots.some(pot => potKind(document, pot.id) !== 'saving')
    if (linked.length) return [{ isSpentFrom, row: { ...base, ...automatic(linked, now) } }]
    const updatedAt = pots.flatMap(pot => { const check = checkedOf(document, pot.id); return check && !isFromBank(check) ? checkTime(check) : [] })
      .sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1)
    return [{ isSpentFrom, row: { ...base, way: 'typed' as const, ...updatedAt ? { updatedAt } : {}, due: !updatedAt || now.getTime() >= monthAfter(updatedAt) } }]
  })
  return [...cards, ...accounts.filter(row => row.isSpentFrom).map(({ row }) => row), ...accounts.filter(row => !row.isSpentFrom).map(({ row }) => row)]
}

/**
 * When a row could next change with nothing saved or read: at midnight, or sooner as one becomes due, or as a bank that
 * didn't answer passes the hour (`isFailing`).
 */
export function changesAt(rows: readonly AccountFreshness[], now: Date): number {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()
  return Math.min(midnight, ...rows.flatMap(({ way, updatedAt, connection }) => [
    ...way === 'automatic' && updatedAt ? [Date.parse(updatedAt) + DAY_MS] : way === 'typed' && updatedAt ? [monthAfter(updatedAt)] : [],
    ...connection?.refresh === 'failed' && connection.lastGoodAt ? [Date.parse(connection.lastGoodAt) + FRESH_MS] : [],
  ]).filter(time => time > now.getTime()))
}

/** With no account connected, Home stays as it was. */
export const isConnected = (rows: readonly AccountFreshness[]) => rows.some(row => row.way === 'automatic')
/** The viewer's own accounts and joint ones: what's counted, and what they're asked about. `both`: a shared device. */
const isViewers = ({ side }: AccountFreshness, viewer: string) => side === 'household' || side === viewer || viewer === 'both'
const viewers = (rows: readonly AccountFreshness[], viewer: string) => rows.filter(row => isViewers(row, viewer))
const canApprove = ({ connection }: AccountFreshness, viewer: string) => connection?.ownerId === viewer

/** "Can’t reach Monzo, last checked 09:12". */
export const cantText = (verb: 'reach' | 'check', bank: string, last: string | undefined, today: string) => `Can’t ${verb} ${bank}${last ? `, last checked ${timeWhen(last, today)}` : ''}`

/** `text` is Home's one line, `short` the same on a phone, with `out` of the viewer's `of` accounts due. `alone`: too long to share a phone's row. */
export type FreshnessLine = { text: string; short: string; out: number; of: number; alone?: true }
/**
 * What needs its owner to approve it comes first, then a bank that can't be reached, then access that ends within 14 days,
 * even when something else is due. Nothing with no account connected.
 */
export function freshnessLine(rows: readonly AccountFreshness[], viewer: string, today: string): FreshnessLine | undefined {
  if (!isConnected(rows)) return undefined
  const mine = viewers(rows, viewer), out = mine.filter(row => row.due).length, of = mine.length
  const say = (text: string, short = text) => ({ text, short, out, of })
  const own = rows.filter(row => canApprove(row, viewer))
  const ended = own.find(row => row.problem === 'needs-approval'), lost = mine.find(row => row.problem === 'failing')
  const ending = own.filter(row => row.approvalEndsOn).sort((a, b) => a.approvalEndsOn!.localeCompare(b.approvalEndsOn!))[0]
  if (ended) return say(`Approve ${ended.bank} again`)
  if (lost) return say(cantText('reach', lost.bank!, lost.updatedAt, today), cantText('reach', lost.bank!, undefined, today))
  if (ending) { const by = byText(ending.approvalEndsOn!, today); return { ...say(`Approve ${ending.bank} again${by}`), ...by ? { alone: true as const } : {} } }
  if (out) return say(`${out} of ${of} accounts out of date`, `${out} of ${of} out of date`)
  return say('All up to date')
}
/** Nothing once the day has gone by. */
const byText = (day: string, today: string) => day < today ? '' : ` by ${longDay(day)}`

/** What Home's figures are based on, before the line: the newest transaction's day. */
export function latestText(through?: string): { text: string; short: string } {
  if (!through) return { text: 'No transactions yet', short: 'No transactions yet' }
  return { text: `Latest transaction ${longDay(through)}`, short: `Latest ${longDay(through)}` }
}

const TYPES = { typed: 'Typed', 'on-the-computer': 'Uploaded' } as const
const NEVER = { typed: 'Not typed yet', 'on-the-computer': 'Nothing uploaded yet', automatic: 'Not checked yet' } as const
const sourceOf = (row: AccountFreshness) => row.way === 'automatic' ? `From ${row.bank}` : row.nothingNew ? 'Nothing new' : TYPES[row.way]

/** What an account was last updated by, and when: "Uploaded · 16/12 21:05". */
export function metaText(row: AccountFreshness, today: string, { onPhone = false }: { onPhone?: boolean } = {}): string {
  if (row.connection?.refresh === 'running') return 'Checking…'
  if (row.problem === 'failing') return cantText('reach', row.bank!, row.updatedAt, today)
  const meta = row.updatedAt ? `${sourceOf(row)} · ${timeWhen(row.updatedAt, today)}` : NEVER[row.way]
  return onPhone && row.due && row.way === 'on-the-computer' ? `${meta} · needs a computer` : meta
}
const mayHaveChanged = (row: AccountFreshness, today: string) => row.updatedAt ? `${sourceOf(row)} ${timeWhen(row.updatedAt, today)}, so it may have changed` : NEVER[row.way]

export type AccountGroup = { title: string; rows: AccountFreshness[] }
/** The list: what's out of date, then the rest, then each other adult's own accounts, which aren't counted. */
export function accountGroups(rows: readonly AccountFreshness[], viewer: string, document: Pick<BudgetDocument, 'household'>): AccountGroup[] {
  const mine = viewers(rows, viewer)
  return [
    { title: 'Out of date', rows: mine.filter(row => row.due) }, { title: 'Up to date', rows: mine.filter(row => !row.due) },
    ...document.household.adults.map(adult => ({ title: `${adult.name}’s`, rows: rows.filter(row => row.side === adult.id && !isViewers(row, viewer)) })),
  ].filter(group => group.rows.length)
}

export type Approval = { connectionId: string; title: string; text: string; canApprove: boolean }
/** The connections to approve again, one row each. The other adult sees only one whose access has ended. */
export function approvals(rows: readonly AccountFreshness[], viewer: string, document: Pick<BudgetDocument, 'household'>, today: string): Approval[] {
  const asking = rows.filter(row => row.problem === 'needs-approval' || row.approvalEndsOn && canApprove(row, viewer))
  return asking.filter((row, index) => asking.findIndex(other => other.connection!.id === row.connection!.id) === index).map(row => {
    const owner = document.household.adults.find(adult => adult.id === row.connection!.ownerId)?.name ?? 'Its owner', isOwner = canApprove(row, viewer)
    const text = !isOwner ? `${owner} needs to approve ${row.bank} again` : row.approvalEndsOn ? `Approve again${byText(row.approvalEndsOn, today)}` : `North can’t check ${row.bank} until you approve it again`
    return { connectionId: row.connection!.id, title: `${owner}’s ${row.bank}`, text, canApprove: isOwner }
  })
}
/** Its owner's to-do once access has ended, on a phone too. */
export function approveTask(rows: readonly AccountFreshness[], viewer: string): { connectionId: string; title: string; meta: string } | undefined {
  const ended = rows.find(row => row.problem === 'needs-approval' && canApprove(row, viewer))
  return ended && { connectionId: ended.connection!.id, title: `Approve ${ended.bank} again`, meta: 'North can’t say what to move until you do' }
}

/** What Update goes through: the viewer's accounts that are due and need a person. An upload needs a computer. */
export const toBringIn = (rows: readonly AccountFreshness[], viewer: string, { onPhone = false }: { onPhone?: boolean } = {}): AccountFreshness[] =>
  viewers(rows, viewer).filter(row => row.due && row.way !== 'automatic' && !(onPhone && row.way === 'on-the-computer'))

/** The computer's one row in to-dos that starts Update. `uploadAsked`: Home already asks for the card's upload, so this leaves it out. */
export function updateNudge(rows: readonly AccountFreshness[], viewer: string, today: string, { uploadAsked = false }: { uploadAsked?: boolean } = {}): { title: string; meta: string } | undefined {
  const due = isConnected(rows) ? toBringIn(rows, viewer).filter(row => !(uploadAsked && row.way === 'on-the-computer')) : []
  const [only] = due
  if (!only) return undefined
  if (due.length > 1) return { title: `Update ${due.length} accounts`, meta: list(due.map(row => row.name)) }
  if (only.way === 'typed') return { title: `Update ${only.name}`, meta: mayHaveChanged(only, today) }
  return { title: `Upload ${only.name} transactions`, meta: `${only.uploadedAt ? `Last uploaded ${longDay(localDate(new Date(only.uploadedAt)))}` : NEVER[only.way]}, or say there’s nothing new` }
}

/** A bank that didn't answer when asked just now, however lately it had been read. */
const isLost = (row: AccountFreshness) => row.problem === 'failing' || row.problem === undefined && row.connection?.refresh === 'failed'

/** Above each step of Update: the banks being asked, then what came of it. `good`: every one was read. Nothing with none of the viewer's accounts linked. */
export function checkedLine(rows: readonly AccountFreshness[], viewer: string, today: string): { text: string; good: boolean } | undefined {
  const linked = viewers(rows, viewer).filter(row => row.way === 'automatic')
  if (!linked.length) return undefined
  const banks = (of: readonly AccountFreshness[]) => list([...new Set(of.map(row => row.bank!))])
  const asked = linked.filter(row => row.connection?.refresh === 'running'), lost = linked.find(isLost), ended = linked.find(row => row.problem === 'needs-approval')
  if (asked.length) return { text: `Checking ${banks(asked)}…`, good: false }
  if (lost) return { text: cantText('reach', lost.bank!, lost.updatedAt, today), good: false }
  if (ended) return { text: cantText('check', ended.bank!, ended.updatedAt, today), good: false }
  const last = oldest(linked.map(row => row.updatedAt))
  return last ? { text: `From ${banks(linked)} · ${timeWhen(last, today)}`, good: true } : { text: NEVER.automatic, good: false }
}

/** On the card's step: when a file was last uploaded, whatever has been looked at since. */
export const lastUploadText = (row: AccountFreshness, today: string) => row.uploadedAt ? `Last uploaded ${timeWhen(row.uploadedAt, today)}` : NEVER['on-the-computer']
export const nothingNewText = (name: string) => `Nothing new. ${name} is up to date.`
/** On a typed account's step. `bank`: the name its owner gave its provider. */
export const typeText = (bank: string) => `Type what ${bank} shows. North asks once a month.`

export type UpdateEnd = { title: string; lede?: string; rows: Array<{ accountId: string; name: string; meta: string; done: boolean }> }
/** The end of Update: the accounts it went through (`walked`) and the viewer's automatic ones, as they are now. */
export function updateEnd(rows: readonly AccountFreshness[], viewer: string, walked: readonly string[], today: string): UpdateEnd {
  const shown = viewers(rows, viewer).filter(row => row.way === 'automatic' || walked.includes(row.accountId))
  const lost = shown.find(isLost), left = shown.filter(row => row.due).length
  const meta = (row: AccountFreshness) => {
    if (isLost(row)) return cantText('reach', row.bank!, row.updatedAt, today)
    if (row.due && row.way !== 'automatic') return row.updatedAt ? `Skipped · ${sourceOf(row).toLowerCase()} ${timeWhen(row.updatedAt, today)}` : 'Skipped'
    if (row.way !== 'on-the-computer' || row.nothingNew) return metaText(row, today)
    return `${row.added ? `${row.added} new transaction${row.added === 1 ? '' : 's'}` : 'Nothing new'} · ${timeWhen(row.updatedAt!, today)}`
  }
  return {
    title: lost ? `${lost.bank} couldn’t be checked` : left ? `${left} account${left === 1 ? ' is' : 's are'} still out of date` : 'All up to date',
    ...lost ? { lede: 'North will keep trying. There’s nothing for you to do.' } : {},
    rows: shown.map(row => ({ accountId: row.accountId, name: row.name, meta: meta(row), done: !row.due && !isLost(row) })),
  }
}

const staleRow = (rows: readonly AccountFreshness[], potIds: readonly string[], document: Pick<BudgetDocument, 'budget'>) =>
  rows.find(row => row.due && document.budget.pots.some(pot => potIds.includes(pot.id) && pot.accountId === row.accountId))
/** Whether a figure made of these pots rests on an account that's due. */
export const restsOnStale = (rows: readonly AccountFreshness[], potIds: readonly string[], document: Pick<BudgetDocument, 'budget'>): boolean => !!staleRow(rows, potIds, document)
/** What to say of a pot whose balance may be old: "Typed 09/11 18:40, so it may have changed". Nothing with no account connected. */
export function staleText(rows: readonly AccountFreshness[], potId: string, document: Pick<BudgetDocument, 'budget'>, today: string): string | undefined {
  const row = isConnected(rows) ? staleRow(rows, [potId], document) : undefined
  return row && (row.problem === 'failing' ? cantText('reach', row.bank!, row.updatedAt, today) : mayHaveChanged(row, today))
}
/** The same on Home's tracker, for a balance someone types. What rests on a bank is said once, by the line. */
export const typedStaleText = (rows: readonly AccountFreshness[], potId: string, document: Pick<BudgetDocument, 'budget'>, today: string): string | undefined =>
  staleRow(rows, [potId], document)?.way === 'typed' ? staleText(rows, potId, document, today) : undefined
