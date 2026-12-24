import type { ReactNode } from 'react'
import { bankName } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { ListedMove, Transfer } from '../domain/northMoves'
import { useBank } from '../state/bank'
import { useSharedEditing } from '../state/sharedEditing'
import { MovedByHand, MoveListPress, MoveWhy, NorthMoveRow } from './MoveListParts'
import { isNorths, type NorthIs } from './moveListWords'
import { paydayNames } from './paydayText'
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
