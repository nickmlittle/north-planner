import type { ReactNode } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import type { HomeTarget, StartFrom } from '../domain/homeInbox'
import type { MonthStart, PersonBox } from '../domain/monthStart'
import { landedText } from '../domain/paydayCard'
import { HOUSEHOLD } from '../domain/personTransfers'
import { REVIEW_STEP_NAMES } from '../domain/reviewFlow'
import { dayDate } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import { destinationNamer } from './cardLabels'
import { plural, pounds } from './spendingFormat'

/** The words on Start <Month> (audit 8): each line, person box and Later item, from `monthStart`. */

const monthName = (month: string) => formatMonth(month).split(' ')[0]!
const dayOfIso = (iso: string) => dayDate(localDate(new Date(iso)))
const joinNames = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? ''
const balanceText = (pence: number) => pence > 0 ? `${pounds(pence)} unassigned` : pence < 0 ? `${pounds(-pence)} over` : 'balanced'

type LineView = { key: string; title: string; done: boolean; locked?: boolean; status: ReactNode; action?: { label: string; target: HomeTarget } | { label: string } }

/** The words for each line, person box and Later item, from `monthStart`. Exported for tests. */
export function startMonthView(document: BudgetDocument, start: MonthStart) {
  const adults = document.household.adults
  const name = (personId: string) => personId === HOUSEHOLD ? 'Either of you' : adults.find(person => person.id === personId)?.name ?? 'Someone'
  const potName = (potId: string) => destinationNamer(document)({ kind: 'pot', potId }).split(' · ')[0]!
  const month = monthName(start.month), previous = monthName(start.previous)
  const { amex, plan, payday, pots } = start.lines
  const of = amex ? 4 : 3
  const from = (line: number): StartFrom => ({ month: start.month, line, of })
  const lines: LineView[] = []

  if (amex) {
    const { flow } = amex
    const waiting = amex.waiting.map(group => group.on.kind === 'discuss' ? `${group.rows.length} to discuss` : `${group.rows.length} waiting on ${name(group.on.personId)}`)
    // D4: Close doesn't wait for them; they count once sorted.
    const waitingNote = waiting.length ? `${waiting.join(' · ')} (they’ll count once sorted)` : ''
    const checked = flow.checkPot?.done && start.lines.pots.pots.find(pot => pot.setAside)?.checked?.at
    const status = amex.done
      ? [`Up to date${checked ? ` · ${flow.card.name} pot checked ${dayOfIso(checked)}` : ''}`, waitingNote]
      : [
          !flow.bringIn.fresh ? `Bring in what’s new${flow.bringIn.last ? ` (last ${dayOfIso(flow.bringIn.last.at)})` : ''}` : '',
          amex.toSort || amex.toCheck ? [amex.toSort ? `${amex.toSort} to sort` : '', amex.toCheck ? `${amex.toCheck} to check` : ''].filter(Boolean).join(' · ') : 'All sorted',
          amex.toMove ? `${pounds(Math.abs(amex.toMovePence))} to move ${amex.toMovePence < 0 ? 'back out of' : 'into'} the ${flow.card.name} pot, then check it` : flow.checkPot && !flow.checkPot.done ? `Check the ${flow.card.name} pot` : '',
          waitingNote,
        ]
    const landing = flow.landing === 'done' ? null : flow.landing
    lines.push({ key: 'amex', title: `${previous}’s ${flow.card.name}`, done: amex.done, status: status.filter(Boolean).join(' · '),
      action: { label: amex.done || !landing ? 'Open' : `Continue · ${REVIEW_STEP_NAMES[landing]}`, target: { view: 'spending', section: 'sort' } } })
  }

  const renewals = plan.renewals.map(row => row.answered ? `${row.name} price checked` : `${row.name} renews ${dayDate(row.date).slice(4)}`)
  lines.push({ key: 'plan', title: `${month}’s plan`, done: plan.done,
    status: plan.done ? [`Looks right · ${dayOfIso(plan.checkedAt!)}`, ...renewals].join(' · ')
      : [plan.state === 'changed' ? 'Changed since you checked' : '', plan.changes ? `${plural(plan.changes, 'change')} since ${previous}` : `No changes since ${previous}`, ...renewals, balanceText(plan.balancePence), plan.state === 'unchecked' ? 'not checked yet' : ''].filter(Boolean).join(' · '),
    action: { label: plan.done ? 'Open' : `Check ${month}`, target: { view: 'plan', month: start.month, start: from(amex ? 2 : 1) } } })

  const missing = payday.missingPayday.map(name)
  const landed = landedText(payday.arrivals, payday.availablePence, name)
  lines.push({ key: 'payday', title: payday.done || !payday.doneSteps ? 'Payday' : `Payday · ${payday.doneSteps} of ${payday.total}`, done: payday.done,
    status: payday.done ? `All ${plural(payday.total, 'step')} ticked` : <>
      <span className="start-progress">{payday.progress.map(row => <span key={row.personId}>{name(row.personId)} {row.done} of {row.total}<span className="start-bar" aria-hidden="true"><span style={{ width: `${row.total ? row.done / row.total * 100 : 0}%` }}/></span></span>)}</span>
      {missing.length ? <span>Set when your pay lands: {joinNames(missing)}’s salary {missing.length > 1 ? 'have' : 'has'} no payday</span> : landed && <span>{landed}</span>}
      {payday.changed > 0 && <span>{plural(payday.changed, 'step')} changed since ticked</span>}
    </>,
    action: missing.length && !payday.done ? { label: 'Set pay dates', target: { view: 'settings', section: 'income', start: from(amex ? 3 : 2) } } : { label: payday.done ? 'Open' : 'Open payday', target: { view: 'month', month: start.month, start: from(amex ? 3 : 2) } } })

  const short = pots.pots.filter(pot => pot.state === 'short' || pot.state === 'extra').map(pot => potName(pot.potId))
  const checkedSince = pots.pots.filter(pot => pot.sincePayday).length
  lines.push({ key: 'pots', title: 'Pots match Monzo', done: pots.done, locked: pots.locked,
    status: pots.done ? `Every pot matches Monzo${pots.lastCheckedAt ? ` (${dayOfIso(pots.lastCheckedAt)})` : ''}`
      : [pots.locked ? 'After payday' : `${checkedSince} of ${plural(pots.pots.length, 'pot')} checked since payday`, pots.lastCheckedAt && pots.locked ? `last checked ${dayOfIso(pots.lastCheckedAt)}` : '', short.length ? `${joinNames(short)} ${short.length === 1 ? 'looks' : 'look'} off` : ''].filter(Boolean).join(' · '),
    action: pots.locked ? { label: 'After payday' } : { label: pots.done ? 'Open' : 'Check balances', target: { view: 'month', month: start.month, checkBalances: true, start: from(amex ? 4 : 3) } } })

  const people = start.people.map(box => ({ ...box, name: name(box.personId), text: personText(box) }))

  const later: Array<{ key: string; title: string; text: string; action?: { label: string; target: HomeTarget } }> = []
  const close = start.later.close
  if (close && !close.closed) {
    const over = close.overspends.map(row => `${potName(row.potId)} ${pounds(row.overPence)} over`)
    // Its date first while late spending can still post, then what else it needs.
    const blocker = [!close.postingsIn && !close.allIn ? `From ${dayDate(close.from)}, once late spending is in` : '', close.toSort ? `${close.toSort} to sort first` : ''].filter(Boolean).join(' · ')
    later.push({ key: 'close', title: `Close ${previous}`, text: [close.canClose ? 'Ready to close' : blocker || `From ${dayDate(close.from)}`, ...over.length ? [`${joinNames(over)} to cover`] : [], ...close.waiting ? [`${close.waiting} waiting will count once sorted`] : []].join(' · '),
      action: { label: close.canClose ? `Close ${previous}` : 'Open', target: { view: 'month', month: close.month, close: true } } })
  }
  for (const row of start.later.settle.filter(item => !item.settled)) later.push({ key: row.statementKey, title: `Settle ${amex?.flow.card.name ?? 'the card'}`,
    text: [`${pounds(row.totalPence)} by ${dayDate(row.dueDate)}`, row.ready ? 'ready to pay' : ''].filter(Boolean).join(' · '),
    action: { label: 'Open', target: { view: 'spending', section: 'statements', statementKey: row.statementKey } } })

  const summary = [amex && 'Amex up to date', 'plan checked', `all ${plural(payday.total, 'payday step')} ticked`, `every pot matches Monzo${pots.lastCheckedAt ? ` (${dayOfIso(pots.lastCheckedAt)})` : ''}`].filter(Boolean).join(' · ')
  return { month, lines, people, later, summary, chip: start.ready ? `Ready for ${month}` : `Not ready yet · ${start.toDo} to do` }
}

/** "Ada · 9 transfers · 2 Amex questions", "Ben ✓ · all 10 sent", "Either of you · 3 of 9 pot moves · 6 to go". */
function personText(box: PersonBox): string {
  const household = box.personId === HOUSEHOLD
  const word = household ? 'pot move' : 'transfer'
  const steps = !box.total ? '' : box.done === box.total ? `All ${box.total} ${household ? 'moved' : 'sent'}`
    : box.done ? household ? `${box.done} of ${plural(box.total, word)} · ${box.total - box.done} to go` : `${plural(box.total - box.done, word)} left`
    : `${plural(box.total, word)}${household && box.waitsForSends ? ', once you’ve both sent' : ''}`
  const questions = box.questions ? household ? `${box.questions} to discuss` : plural(box.questions, 'Amex question') : ''
  return [steps, questions].filter(Boolean).join(' · ') || 'Nothing to do'
}

