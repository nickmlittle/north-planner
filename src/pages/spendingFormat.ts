import type { BudgetDocument } from '../domain/budgetDocument'
import type { SpendingPot } from '../domain/householdState'
import { cardTracker, daysBetween, localDate, type CardTransaction, type WaitingOn } from '../domain/cardTracker'
import { refundsOf } from '../domain/cardRefunds'
import { formatGBP } from '../formatting/money'
import { longDay, weekday } from '../formatting/date'
import { dayDate, shortDate } from './cardLabels'
import { formatMonth } from '../formatting/month'
import type { BillSum } from '../domain/billSum'
import type { GoThroughScope } from '../domain/goThrough'

export const pounds = (pence: number) => formatGBP(pence / 100)
/** "£45", or "£37.55": as Home's card says it. */
export const shortPounds = (pence: number) => pounds(pence).replace(/\.00$/, '')
/** "£62.40", or "−£24.99" for a refund. */
export const signedPounds = (pence: number) => pence < 0 ? `−${pounds(-pence)}` : pounds(pence)
export const plural = (count: number, word: string, many = `${word}s`) => `${count} ${count === 1 ? word : many}`
/** The button that records every move left: "Sent all 4", "Sent both", then "Sent the other 3" and "Sent the last one". */
export const sentAllLabel = (left: number, total: number) => left === 1 ? 'Sent the last one' : left < total ? `Sent the other ${left}` : left === 2 ? 'Sent both' : `Sent all ${left}`

/** A rebuilt page's header, under the date: what its figures are based on. */
export const spendingBasis = (through?: string) => through ? `Spending recorded to ${longDay(through)}` : 'No spending recorded yet'

/** "Ada ··41001": whose card, by its ending. */
export function cardLabel(document: Pick<BudgetDocument, 'household'>, transaction: Pick<CardTransaction, 'personId' | 'cardSuffix'>): string {
  const name = document.household.adults.find(person => person.id === transaction.personId)?.name
  return `${name ?? 'Card'} ··${transaction.cardSuffix}`
}

/** A Waiting reason: "Ask Ada" or "Talk it through". */
export function waitingReason(document: Pick<BudgetDocument, 'household'>, on: WaitingOn): string {
  return on.kind === 'discuss' ? 'Talk it through' : `Ask ${document.household.adults.find(person => person.id === on.personId)?.name ?? 'them'}`
}

/** The reasons a row can wait on: its cardholder first, then the other adults in household order, then Talk it through. */
export function waitingReasons(document: Pick<BudgetDocument, 'household'>, transaction: Pick<CardTransaction, 'personId'>): WaitingOn[] {
  const adults = [...document.household.adults].sort((a, b) => Number(b.id === transaction.personId) - Number(a.id === transaction.personId))
  return [...adults.map(person => ({ kind: 'person' as const, personId: person.id })), { kind: 'discuss' }]
}

export const sameReason = (a: WaitingOn | undefined, b: WaitingOn | undefined) => !!a && !!b && a.kind === b.kind && (a.kind === 'discuss' || a.personId === (b as { personId: string }).personId)

/** Who a go-through is with: "with Ada", or "to talk through". */
const goThroughWho = (document: Pick<BudgetDocument, 'household'>, on: WaitingOn) =>
  on.kind === 'discuss' ? 'to talk through' : `with ${document.household.adults.find(person => person.id === on.personId)?.name ?? 'them'}`

/** The go-through sheet's title: "Go through with Ada" or "Go through what’s to talk through". */
export const goThroughTitle = (document: Pick<BudgetDocument, 'household'>, scope: GoThroughScope) =>
  scope.on.kind === 'discuss' ? 'Go through what’s to talk through' : `Go through ${goThroughWho(document, scope.on)}`

/**
 * The message once a go-through ends: "Gone through 4 with Ada: 3 sorted, 1 still waiting.", or, closed part way,
 * "Gone through 2 of 4 to talk through: 1 sorted, 1 back in To sort." Empty when nothing was gone through.
 */
export function goThroughEnded(document: Pick<BudgetDocument, 'household'>, scope: GoThroughScope, of: number, counts: { passed: number; sorted: number; waiting: number; back: number; all: boolean }): string {
  if (!counts.passed) return ''
  const parts = [counts.sorted ? `${counts.sorted} sorted` : '', counts.back ? `${counts.back} back in To sort` : '', counts.waiting ? `${counts.waiting} still waiting` : ''].filter(Boolean)
  const what = `${counts.passed}${counts.all ? '' : ` of ${of}`} ${goThroughWho(document, scope.on)}`
  return `Gone through ${what}: ${parts.join(', ')}.`
}

/** How long a row has waited, from when it was marked: "today", "1 day", "8 days". */
export function waitedFor(at: string, today: string): string {
  const days = Math.max(0, daysBetween(localDate(new Date(at)), today))
  return days === 0 ? 'today' : plural(days, 'day')
}

/** "Sun 8 Nov · Ada ··41001". */
export const transactionMeta = (document: Pick<BudgetDocument, 'household'>, transaction: CardTransaction) => `${dayDate(transaction.date)} · ${cardLabel(document, transaction)}`

/** "9 November" for an ISO time, on the device's calendar. */
export const dayOf = (iso: string) => longDay(localDate(new Date(iso)))

const monthName = (month: string) => formatMonth(month).split(' ')[0]!
/** Bills are named by the month they close in (the 25 Oct – 24 Nov bill is November's), D1: "November bill", or "November bill so far" while it's open. */
export const billName = (closeDate: string, open = false) => `${monthName(closeDate.slice(0, 7))} bill${open ? ' so far' : ''}`

/** Refunds and their purchases point at each other: "Refund of COSTCO £186.40 · 24 Oct", "Refunded −£14.99 · 6 Nov". */
export function transactionLink(document: BudgetDocument, transaction: CardTransaction): string {
  const tracker = cardTracker(document)
  const purchase = transaction.refundOf ? tracker.transactions.find(row => row.id === transaction.refundOf!.transactionId) : undefined
  if (purchase) return `Refund of ${purchase.description} ${signedPounds(purchase.amountPence)} · ${shortDate(purchase.date)}`
  return transaction.kind === 'purchase' ? refundsOf(tracker, transaction.id).map(row => `Refunded ${signedPounds(row.amountPence)} · ${shortDate(row.date)}`).join(' · ') : ''
}

/** "£727.27 in the Amex pot · £402.00 to move · £24.00 to sort · £212.40 waiting · £79.00 expecting back", or "Covered" once it's all in. */
export function billParts(bill: BillSum, phrase: string): string {
  if (bill.covered) return `Covered · all in ${phrase}`
  const parts = [`${signedPounds(bill.inPotPence)} in ${phrase}`, bill.lentPence ? `${signedPounds(bill.lentPence)} lent to earlier bills` : '', bill.toMovePence ? `${signedPounds(bill.toMovePence)} to move` : '', bill.toSort ? `${signedPounds(bill.toSortPence)} to sort` : '', bill.waiting ? `${signedPounds(bill.waitingPence)} waiting` : '', bill.expectingBackPence ? `${signedPounds(bill.expectingBackPence)} expecting back` : '']
  return parts.filter(Boolean).join(' · ')
}

/**
 * "Copy the list for Ada": plain text for WhatsApp or Messages. A lead line, then one line per row with its
 * date, a short merchant, the amount and any note in quotes.
 */
export function waitingListText(rows: ReadonlyArray<Pick<CardTransaction, 'date' | 'description' | 'amountPence' | 'waiting'>>, cardName = 'Amex'): string {
  const short = (text: string) => text.length > 28 ? `${text.slice(0, 27).trimEnd()}…` : text
  return [`${cardName}: can you tell me what these were for?`, ...rows.map(row => [`${weekday(row.date)} ${shortDate(row.date)}`, short(row.description), signedPounds(row.amountPence), row.waiting?.note ? `“${row.waiting.note}”` : ''].filter(Boolean).join(' · '))].join('\n')
}

/** What keeps a pot that's running ahead on plan; nothing for any other pot. */
export const paceLine = (pot: SpendingPot) => pot.tone !== 'ahead' ? '' : pot.weeklyPence === undefined ? pot.paceBasis === 'estimate' ? 'Heading over' : 'Ahead of an even pace' : `About ${pounds(pot.weeklyPence).replace(/\.00$/, '')} a week keeps it on plan`
