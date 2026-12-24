import { useRef, type Dispatch, type SetStateAction } from 'react'
import { Circle, CircleAlert } from 'lucide-react'
import { contentIcon, MoveStep } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import { bankMakesStep, bankName, isStaleStep, movedApart } from '../domain/bankMakes'
import { isFromBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cantText } from '../domain/freshness'
import { restoreExtra, tickExtra } from '../domain/liveOn'
import { copyPenceOf } from '../domain/paydayFlow'
import { isCovered, offerKey, PARTS, paydayParts, type NorthsMove, type PaydayMoveStep, type PaydayOffer, type PaydayPart } from '../domain/paydayMoves'
import { paydayMonth } from '../domain/sectionsModel'
import { leaveSteps, tickSteps } from '../domain/transfersRun'
import type { StepTick } from '../domain/transferTicks'
import { list } from '../formatting/list'
import { timeWhen } from '../formatting/time'
import { useBank } from '../state/bank'
import { useSharedEditing } from '../state/sharedEditing'
import { usePaydayCheck } from '../state/useBankCheck'
import { usePaydayMoves } from '../state/usePaydayMoves'
import { movedText, partMovedText } from './bankText'
import { shortAccountLabels } from './budgetLabels'
import { Marker } from './MoveListParts'
import { outcomeText } from './moveListWords'
import { focusStep, useOnePress, useParkedFocus, useSettled } from './onePress'
import { waitsText } from './paydayText'
import { CHANGED_SINCE, madeUndo } from './placing'
import { pounds } from './spendingFormat'
import { TransfersFrame } from './TransfersFrame'
import './PayIn.css'

const TITLES: Record<PaydayPart, string> = { out: 'Make your pay up', send: 'Send', in: 'Your pots', joint: 'Joint pots' }

/** What stopped one of North's, or that nobody should make it yet. */
function whyText({ is, transfer }: NorthsMove, bank: string): string | undefined {
  if (is === 'waiting') return `${bank} hasn’t said if this went. North is checking, so don’t move it yourself yet.`
  if (is === 'moving' || is === 'yours' || !transfer) return undefined
  switch (transfer.reason) {
    case 'bank-refused': return `${bank} said no, so nothing moved.`
    case 'too-little-money': return 'There wasn’t enough money, so nothing moved.'
    case 'no-answer': return `${bank} didn’t answer, and its record shows nothing moved.`
    default: return 'North didn’t get to this one, so nothing moved.'
  }
}

/**
 * Payday with moving money on: every move for one person and the joint ones, in the order they're made. Money between
 * accounts is sent by hand, with Sent it. North makes each part's pot moves with one button, once it's their turn and the
 * money is there (`usePaydayMoves`). A move it can't make has live's own Copy.
 */
export function PaydayMoves({ document, setDocument, month, today, person, onPayIn, onPayday, onClose }: {
  document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; month: string; today: string; person: string
  /** Changes how much came in, for someone who lives on a set amount. */
  onPayIn?: () => void
  /** Where the other adult's send can be marked as sent. */
  onPayday: (person: string) => void
  onClose: () => void
}) {
  const by = useSharedEditing()?.adultId ?? person, bankRefresh = useBank()?.refresh, check = usePaydayCheck(document, today, { asks: true }), moved = check.moved(month)
  const { show: showToast, toast } = useToast()
  const north = usePaydayMoves(document, setDocument, month, person, today), { steps, pressing, running, outcome } = north
  const { guard, record } = useOnePress(steps.map(step => ({ id: step.key, state: `${step.open} ${step.pence} ${north.of(step.key)?.is}` })))
  const recorded = useRef(new Map<string, { at: string; before?: StepTick }>())
  useParkedFocus()

  const labels = shortAccountLabels(document.budget.accounts, document.household.adults), nameOf = (id: string) => document.household.adults.find(adult => adult.id === id)?.name ?? 'Someone'
  const potName = (id?: string) => document.budget.pots.find(pot => pot.id === id)?.name ?? 'Pot', account = (id: string) => labels.get(id) ?? 'Account', people = paydayMonth(document, month, today).people
  const parts = PARTS.map(part => ({ part, rows: steps.filter(step => step.part === part) })).filter(({ rows }) => rows.length)
  const left = steps.filter(step => step.open || isCovered(step)), bank = bankName(document, steps.find(step => step.potId && bankMakesStep(document, { kind: 'move', to: step.potId }))?.potId ?? '')
  const isStale = (step: PaydayMoveStep, pots = check.stale) => !!step.potId && isStaleStep(document, { kind: 'move', to: step.potId }, pots)
  const textOf = (step: PaydayMoveStep) => {
    const { part, line, extra } = step, apart = line && movedApart(document, line, moved), more = step.open && (line?.changedFrom ?? extra?.sentPence) !== undefined ? ' more' : ''
    const to = step.potId ? potName(step.potId) : line?.netting ? nameOf(line.netting.personId) : extra?.back ? 'where your pay lands' : account(step.accountId)
    return `${isCovered(step) ? 'Already sent ' : ''}${pounds(isCovered(step) ? line!.changedFrom! : apart?.pence ?? step.pence)}${more} ${part === 'out' ? 'from' : 'to'} ${to}`
  }

  const tick = (step: PaydayMoveStep, leave = false) => {
    const now = new Date(), press: { at: string; before?: StepTick } = { at: now.toISOString() }, { extra, line } = step
    let made = false
    focusStep(record(() => setDocument(current => {
      // Read again: it can have just changed on another device.
      const latest = paydayParts(current, month, person, today).find(row => row.key === step.key)
      made = !!latest && latest.open === step.open && latest.pence === step.pence
      if (!made) return current
      press.before = current.ticks?.[month]?.[step.key]
      return extra ? tickExtra(current, month, extra, now, by) : leave ? leaveSteps(current, month, [line!], now, by).document : tickSteps(current, month, [line!], now, by).document
    })))
    if (!made) return showToast(CHANGED_SINCE.replace('undone', 'recorded'))
    recorded.current.set(step.key, press)
    showToast(leave ? `Left at ${pounds(line!.changedFrom!)}` : `${pounds(step.pence)} ${step.part === 'send' ? 'sent' : 'moved'}`, { label: 'Undo', onClick: () => undo(step) })
  }
  const undo = (step: PaydayMoveStep) => {
    const press = recorded.current.get(step.key), at = press?.at ?? (step.extra?.done ?? step.line?.ticked)?.at
    focusStep(record(() => { if (!madeUndo(setDocument, current => current.ticks?.[month]?.[step.key]?.at === at ? restoreExtra(current, month, step.key, press?.before) : current)) showToast(CHANGED_SINCE) }))
  }

  const row = (step: PaydayMoveStep) => {
    const { line, extra } = step, move = north.of(step.key), text = textOf(step), isNext = pressing === step.part && !running
    if (move && move.is !== 'yours') {
      const why = whyText(move, bank), look = move.transfer?.state === 'moving' && move.transfer !== running?.transfer ? 'held' : move.is === 'moving' || move.is === 'waiting' ? 'moving' : why ? 'stuck' : north.offer(step.part) ? 'todo' : 'held'
      return <li key={step.key} data-step={step.key} className={`step step--${look}`}>
        <span className="step__marker">{look === 'todo' ? <Circle {...contentIcon}/> : <Marker is={look === 'stuck' ? 'failed' : look}/>}</span>
        <span className="step__line"><span className="step__text">{text}</span>{look === 'moving' && move.is === 'moving' && <span className="supporting">Moving…</span>}{why && !isNext && <span className="step__why">{why}</span>}</span>
      </li>
    }
    const byBank = !!step.potId && bankMakesStep(document, { kind: 'move', to: step.potId }), ticked = extra?.done ?? line?.ticked, part = byBank && step.open && line?.changedFrom !== undefined
    const at = ticked && timeWhen(line && movedApart(document, line, moved)?.at || ticked.at, today), isBanks = !!ticked && isFromBank(ticked)
    return <MoveStep key={step.key} stepId={step.key} text={text} copyPence={step.pence} done={!step.open && !isCovered(step)} covered={isCovered(step)} early={step.open && !!line?.waitingOn?.length} planOnly={step.open && (isStale(step) || !!step.potId && north.isReading)}
      notes={[isCovered(step) ? `${pounds(copyPenceOf(line!))} less is needed now` : part ? partMovedText(line!) : undefined, step.open && isStale(step) ? check.lineFor(step.potId!) : undefined]}
      state={at && (isBanks && line ? movedText(at, line, movedApart(document, line, moved)) : `${step.potId ? 'Moved' : 'Sent'} ${at}${ticked!.by && !isBanks && ticked!.by !== person ? ` by ${nameOf(ticked!.by)}` : ''}`)}
      onSent={byBank && !isCovered(step) ? undefined : () => tick(step)} onUndo={isBanks ? undefined : () => undo(step)} leave={part ? `Leave it at ${pounds(line!.changedFrom!)}` : undefined} onLeave={() => tick(step, true)}/>
  }

  /** What each joint or shared move waits for: "Ready once Ben’s £1,552.27 is sent." */
  const waits = (rows: readonly PaydayMoveStep[]) => { const sends = [...new Set(rows.flatMap(({ open, line }) => open && line ? waitsText(line, people, id => id === person ? 'your' : `${nameOf(id)}’s`) : []))]; return sends.length ? `Ready once ${list(sends)} ${sends.length === 1 ? 'is' : 'are'} sent.` : undefined }
  const shortText = ({ short }: PaydayOffer) => short.map(({ from, pence }) => { const name = from.kind === 'pot' ? potName(from.potId) : account(from.accountId); return pence === undefined ? `North can’t see what ${name} holds yet.` : `${name} is ${pounds(pence)} short.` }).join(' ')
  const settled = useSettled(PARTS.map(part => { const offer = north.offer(part); return offer ? offerKey(offer) : '' }).join())
  const foot = (part: PaydayPart, rows: readonly PaydayMoveStep[]) => {
    const isRunning = !!running && rows.some(step => north.of(step.key)?.transfer?.id === running.transfer.id), isBusy = pressing === part || isRunning, offer = north.offer(part), isOld = rows.some(step => step.open && north.of(step.key) && isStale(step, check.unread) && !['moving', 'waiting', 'refused'].includes(north.of(step.key)!.is))
    const said = outcome?.part === part && !isBusy ? outcomeText(outcome.said, bank, { viewer: person, left: offer?.moves.length ?? 0, nameOf }) : undefined
    const isUnread = north.isReading && bankRefresh !== 'running' && rows.some(step => step.open && step.potId)
    const line = isBusy ? undefined : said ?? (isUnread ? `${cantText('reach', bank, undefined, today)}.` : waits(rows)) ?? (isOld ? `${check.line}${check.line?.endsWith('…') ? '' : '.'}` : offer && shortText(offer)), other = people.find(row => row.person !== person && row.steps.some(item => rows.some(({ open, line }) => open && line?.waitingOn?.includes(item.id))))?.person, again = !!offer?.moves.some(move => move.transfer) && offer.moves.every(move => move.saved)
    const button = isRunning ? running.count > 1 ? `Moving ${running.place} of ${running.count}…` : 'Moving…' : isBusy ? `Checking ${bank}…`
      : isUnread ? 'Check again' : isOld || !offer ? undefined : !offer.moves.length ? 'Check again' : again ? `Try ${offer.moves.length === 1 ? pounds(offer.pence) : `these ${offer.moves.length}`} again` : offer.moves.length === 1 ? `Move ${pounds(offer.pence)}` : `Move all ${offer.moves.length} · ${pounds(offer.pence)}`
    return (line || button) && <div className="move-press payday-press">
      {line && <p className="move-press__why" role="status"><CircleAlert {...contentIcon}/><span>{line}</span></p>}
      {!isBusy && !said && other && <button type="button" className="button button--quiet" onClick={() => onPayday(other)}>Open {nameOf(other)}’s pay</button>}
      {button && <button type="button" className="button button--primary" aria-disabled={isBusy || undefined} onClick={() => { if (!isBusy && !pressing && !running && settled()) north.press(part, offer ?? { moves: [], pence: 0, short: [] }) }}>{button}</button>}
    </div>
  }

  const isDone = (rows: readonly PaydayMoveStep[]) => !rows.some(step => left.includes(step)), now = parts.find(({ rows }) => !isDone(rows)), came = document.payConfirmations?.[month]?.[person]?.amountPence
  return <TransfersFrame count={`Payday · ${steps.length - left.length} of ${steps.length} done`} segments={parts.map(each => isDone(each.rows) ? 'done' : each === now ? 'now' : 'todo')} ended onClose={onClose} guard={guard} said={running && `Moving ${running.place} of ${running.count}`} toast={toast}>
    <div>
      <h1 tabIndex={-1}>{left.length ? 'Your payday moves' : 'Your payday moves are done'}</h1>
      {onPayIn && came !== undefined && <p className="pay-in__came supporting"><span>{pounds(came)} came in</span><button type="button" className="button button--quiet" onClick={() => { if (!pressing && !running) onPayIn() }}>Change</button></p>}
    </div>
    {parts.map(({ part, rows }) => <section key={part} className="funnel-list card" aria-labelledby={`payday-${part}`}>
      <h2 className="pot-group" id={`payday-${part}`}>{TITLES[part]}</h2>
      <ul aria-labelledby={`payday-${part}`}>{rows.map(row)}</ul>
      {foot(part, rows)}
    </section>)}
    {!left.length && <div className="funnel-actions"><button type="button" className="button button--primary" onClick={onClose}>Back to Home</button></div>}
  </TransfersFrame>
}
