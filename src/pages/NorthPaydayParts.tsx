import type { ComponentProps, ReactNode } from 'react'
import { MoveStep } from '../components/ui'
import { bankMakesStep, bankName, isStaleStep, movedApart } from '../domain/bankMakes'
import { isFromBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { ListedMove, Transfer } from '../domain/northMoves'
import { alreadyCovered, copyPenceOf, stepOpen, toMake } from '../domain/paydayFlow'
import type { PaydayStepLine } from '../domain/sectionsModel'
import { timeWhen } from '../formatting/time'
import { useBank } from '../state/bank'
import { useSharedEditing } from '../state/sharedEditing'
import type { BankCheck } from '../state/useBankCheck'
import { movedText, partMovedText } from './bankText'
import { DoneTick, MovedByHand, MoveListPress, MoveWhy, NorthMoveRow } from './MoveListParts'
import { isNorths, type NorthIs } from './moveListWords'
import { paydayNames, potMoveText, tickedText } from './paydayText'
import { pounds } from './spendingFormat'
import type { NorthPayday } from './useNorthPayday'

/** What payday's screens show of the moves North makes (`useNorthPayday`): `MoveListParts`, with payday's names. */

type Given = { document: BudgetDocument; north: NorthPayday }
const nameIn = (document: BudgetDocument) => (adultId: string) => document.household.adults.find(adult => adult.id === adultId)?.name ?? 'Someone'
const potIn = (document: BudgetDocument) => (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'a pot'
/** "£900.00 to Bills", for one the page may no longer ask for. */
const textIn = ({ document, north }: Given) => (transfer: Transfer) => { const place = north.placeOf({ key: '', transfer }); return `${pounds(transfer.pence)} ${place?.back ? 'from' : 'to'} ${potIn(document)(place?.potId ?? '')}` }

/** Why a move is the person's, or what stopped it. */
export function PaydayWhy({ document, north, move }: Given & { move: ListedMove }) {
  const perMovePence = useBank()?.rows?.transfers?.perMovePence ?? 0
  return <MoveWhy move={move} list={north.list} perMovePence={perMovePence} nameOf={nameIn(document)} textOf={textIn({ document, north })} names={paydayNames(document, north.placeOf(move))}/>
}

/** One North makes. `note` and `children` are the page's own, while it's still to make: what has moved so far, and Leave it at that. */
export const PaydayNorthRow = ({ document, north, move, text, note, onDone, settled, children }: Given & { move: ListedMove & { is: NorthIs }; text: string; note?: string; onDone: () => void; settled: () => boolean; children?: ReactNode }) =>
  <NorthMoveRow id={`move-${move.key.replace(/[^\w-]/g, '-')}`} move={move} text={text} list={north.list} settled={settled} onDone={onDone}
    why={<>{move.is === 'todo' && note && <span className="step__note supporting">{note}</span>}<PaydayWhy {...{ document, north, move }}/></>}>{children}</NorthMoveRow>

type RowProps = Given & {
  step: PaydayStepLine; month: string; today: string; viewer: string; check: BankCheck; settled: () => boolean; note?: string
  /** Its money hasn't arrived. */
  early?: boolean
  onDone: () => void; onSent: () => void; onUndo: () => void; onLeave: () => void
} & Pick<ComponentProps<typeof MoveStep>, 'copied' | 'onCopy' | 'stepId'>
/** "Moved 09:41", "Already done", or who made it when that wasn't the viewer. */
function stateText({ document, north, step, month, today, viewer, check }: RowProps): string | undefined {
  const { ticked } = step, apart = movedApart(document, step, check.moved(month)), nameOf = (id: string | undefined) => document.household.adults.find(adult => adult.id === id)?.name
  if (!ticked) return undefined
  if (apart || isFromBank(ticked)) {
    const at = apart?.at ?? ticked.at, by = nameOf(north.movedBy({ accountId: step.from, potId: step.to }, at))
    return movedText(`${by ? `by ${by} ` : ''}${timeWhen(at, today)}`, step, apart)
  }
  const other = ticked.by === viewer ? undefined : nameOf(ticked.by), when = timeWhen(ticked.at, today)
  return ticked.confirmedLater ? `Confirmed later · ${other ? `${other} · ` : ''}${when}` : other ? `Made by ${other}` : north.hasTick(step.id) ? 'Already done' : `Sent ${when}`
}
/** One pot move: North's to make, or the person's, as it is with moving money off. */
export function PaydayPotRow(props: RowProps) {
  const { document, north, step, month, check, settled, note, early = false, onDone, onSent, onUndo, onLeave, ...copy } = props, { id } = step
  const move = north.of(id), byBank = bankMakesStep(document, step), covered = alreadyCovered(step), part = byBank && toMake(step) && step.changedFrom !== undefined, hasTick = north.hasTick(id), isRest = hasTick && toMake(step), isBusy = north.list.button?.kind === 'moving'
  const had = pounds(step.changedFrom ?? 0), leave = part ? `Leave it at ${had}` : undefined, press = (run: () => void) => () => { if (!north.active || settled()) run() }
  if (isNorths(move)) return <PaydayNorthRow {...{ document, north, move, settled }} text={potMoveText(document, step, check, month, move.pence)} onDone={press(onDone)} note={part ? partMovedText(step) : undefined}>
    {leave && <button type="button" className="button button--quiet" disabled={isBusy} onClick={press(onLeave)}>{leave}</button>}
  </PaydayNorthRow>
  const text = potMoveText(document, step, check, month), isEarly = north.isEarly(id)
  return <MoveStep {...copy} text={text} copyPence={copyPenceOf(step)} done={!stepOpen(step)} state={stateText(props)} early={!covered && (isEarly || early)} covered={covered}
    notes={[note, covered ? `${pounds(copyPenceOf(step))} less is needed now` : isRest ? undefined : part ? partMovedText(step) : step.changedFrom !== undefined ? `Changed, ${had} already moved` : undefined]}
    why={isRest ? <span className="step__why">{tickedText(step)}</span> : move?.is === 'yours' ? <PaydayWhy {...{ document, north, move }}/> : north.active && !byBank && stepOpen(step) ? <span className="step__why">This pot isn’t linked, so North can’t move money into it.</span> : undefined}
    tick={hasTick && !stepOpen(step) ? <DoneTick text={text} done disabled={isBusy} onChange={press(onUndo)}/> : undefined}
    planOnly={stepOpen(step) && isStaleStep(document, step, check.stale) || byBank && !!north.list.unread || isEarly && !part} onSent={byBank && !covered ? undefined : press(onSent)}
    onUndo={step.ticked && isFromBank(step.ticked) || hasTick && !isRest ? undefined : press(onUndo)} undo={isRest ? `Undo ${had}` : undefined} leave={leave} onLeave={press(onLeave)}/>
}

/** Those under way that the page no longer asks for. */
export const PaydayExtraRows = ({ document, north, settled }: Given & { settled: () => boolean }) =>
  north.list.extra.filter(isNorths).map(move => <PaydayNorthRow key={move.key} {...{ document, north, move, settled }} text={textIn({ document, north })(move.transfer!)} onDone={() => {}}/>)

/** What was moved by hand, in a card over the list. */
export const PaydayByHand = ({ document, north }: Given) => north.byHand
  ? <div className="funnel-by-hand card"><MovedByHand since={north.byHand.since!} moves={north.byHand.moves} nameOf={potIn(document)}/></div> : null

/** The button under the list, with the line over it. `bothWays`: some go in and some come out, so there's no one total. */
export function PaydayPress({ document, north, potId, done, bothWays = false, settled, onAnswer, onSettings }: Given & { /** Any on it, for what its bank is called. */ potId: string; done: boolean; bothWays?: boolean; settled: () => boolean; onAnswer: () => void; onSettings?: () => void }) {
  const scope = useSharedEditing()?.scope, { list } = north
  return list.shown && <MoveListPress list={list} bank={bankName(document, potId)} total={!bothWays} left={list.moves.filter(move => move.is === 'todo' || move.is === 'plain').length} done={done} couple={document.household.adults.length > 1}
    {...scope ? { scope } : {}} nameOf={nameIn(document)} settled={settled} onAnswer={onAnswer} {...onSettings ? { onSettings } : {}}/>
}
