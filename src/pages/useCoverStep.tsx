import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { bankMakesMove } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import { shortDestinationNames } from '../domain/accountNames'
import type { CoverNeed } from '../domain/coverNeed'
import { cardTracker } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { topUpSources } from '../domain/topUp'
import { usualCover } from '../domain/usualCover'
import { useBankCheck } from '../state/useBankCheck'
import { CopyMove, Covered, CoverForm, CoverStep, MovedButton } from './CoverForm'
import { coverView, type CoverChoice } from './coverChoice'
import { CHANGED_SINCE } from './placing'
import { shortPounds } from './spendingFormat'
import { TopUpPicker } from './TopUpPicker'
import { usePotMoves } from './usePotMoves'

/** What an item's sheet turns to once it's saved. */
export type SheetStep = { title: string; body: ReactNode; footer: ReactNode; onClose: () => void }

/** The step, while it's open. `usual` and `before`, the moves already made, are as it opened; `held` is the amount once a source is taken. */
type Open = { need: CoverNeed; item: string; /** Says the item was added, if nothing's moved. */ added: () => void; usual: BudgetDestination | undefined; before: string[]; held?: number }

/**
 * After a new item is added to a pot that can't pay for it this month: where to take the money from, in the item's own
 * sheet. The item is already saved, so leaving changes nothing. `onDone` closes the sheet and `say` what happened.
 */
export function useCoverStep({ document, setDocument, today, say, onDone }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; today: string; say: (text: string, undo?: () => void) => void; onDone: () => void }) {
  const [open, setOpen] = useState<Open | null>(null), { stale } = useBankCheck(document, today)
  const [choice, setChoice] = useState<CoverChoice>({})
  const potId = open?.need.potId ?? '', moves = usePotMoves(setDocument, potId, 'cover')
  const start = (need: CoverNeed, item: string, added: () => void) => {
    if (!topUpSources(document, { kind: 'pot', potId: need.potId }, today).length) return false
    setChoice({})
    setOpen({ need, item, added, usual: usualCover(document, need.potId), before: (cardTracker(document).potMoves ?? []).map(move => move.id) })
    return true
  }
  const name = shortDestinationNames(document.budget, document.household.adults), pot = open ? name({ kind: 'pot', potId }) : ''
  // What someone else moves meanwhile comes off, until an amount is taken from a source: someone may be at their bank with it.
  const pence = open ? open.held ?? Math.max(0, open.need.pence - moves.others(document, open.before)) : 0
  const covered = !!open && !pence
  const leave = (then = onDone) => {
    if (!open) return
    const made = moves.finish()
    setOpen(null)
    then()
    if (!made.ids.length) { if (covered) say(`${open.item} added. ${pot} is already covered.`); else open.added(); return }
    const from = [...new Set(made.from.map(name))].join(' and ')
    say(open.need.known && made.pence >= pence ? `${pot} is covered: ${shortPounds(made.pence)} from ${from}` : `${shortPounds(made.pence)} moved to ${pot} from ${from}`, () => { if (!made.undo()) say(CHANGED_SINCE) })
  }
  /** Leaves the step for something else on the page. */
  const end = () => leave(() => {})
  if (!open) return { start, end, step: undefined }

  const { need: { known }, item, usual } = open
  const target = { kind: 'pot' as const, potId }, sources = topUpSources(document, target, today, stale)
  const view = coverView({ sources, usual, pence, choice })
  // Nothing left to ask for, so the sheet closes.
  if (covered) return { start, end, step: { title: `${pot} is covered`, onClose: () => leave(), body: <Covered onDone={() => leave()}/>, footer: null } }
  const title = `Move ${shortPounds(pence)} to ${pot}`
  const moved = (source: BudgetDestination, amount: number) => { moves.move(source, amount, new Date()); leave() }
  const step: SheetStep = {
    title, onClose: () => leave(),
    body: <CoverStep title={title} picking={view.split}>
      <p>{item} is in your plan. {pot} {known ? `needs ${shortPounds(pence)} more` : 'may be short'} this month.</p>
      {view.split
        ? <TopUpPicker document={document} target={target} shortPence={pence} today={today} usual={usual} picked={choice.pick} onPick={pick => setChoice({ pick, split: true })} onStart={() => { setOpen({ ...open, held: pence }); setChoice({ split: true }) }} onTick={moves.tick} onSteps={() => leave()}/>
        : <CoverForm document={document} potId={potId} sources={sources} {...view} onChoose={setChoice}/>}
    </CoverStep>,
    footer: <>
      <button type="button" className="button button--quiet" onClick={() => leave()}>Not now</button>
      {!view.split && (view.selected && bankMakesMove(document, view.selected.source, target) ? <CopyMove pence={pence}/> : <MovedButton pence={pence} selected={view.selected} usual={usual} onMoved={moved}/>)}
    </>,
  }
  return { start, end, step }
}
