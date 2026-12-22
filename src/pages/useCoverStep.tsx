import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { shortDestinationNames } from '../domain/accountNames'
import type { CoverNeed } from '../domain/coverNeed'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { topUpSources } from '../domain/topUp'
import { usualCover } from '../domain/usualCover'
import { CoverForm, CoverStep, MovedButton } from './CoverForm'
import { coverView, type CoverChoice } from './coverChoice'
import { CHANGED_SINCE } from './placing'
import { shortPounds } from './spendingFormat'
import { TopUpPicker } from './TopUpPicker'
import { usePotMoves } from './usePotMoves'

/** What an item's sheet turns to once it's saved. */
export type SheetStep = { title: string; body: ReactNode; footer: ReactNode; onClose: () => void }

/**
 * After a new item is added to a pot that can't pay for it this month: where to take the money from, in the item's own
 * sheet. The item is already saved, so leaving changes nothing. `onDone` closes the sheet and `say` what happened.
 */
export function useCoverStep({ document, setDocument, today, say, onDone }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; today: string; say: (text: string, undo?: () => void) => void; onDone: () => void }) {
  const [open, setOpen] = useState<{ need: CoverNeed; item: string; /** Says the item was added, if nothing's moved. */ added: () => void } | null>(null)
  const [choice, setChoice] = useState<CoverChoice>({})
  const potId = open?.need.potId ?? '', moves = usePotMoves(setDocument, potId, 'cover')
  const start = (need: CoverNeed, item: string, added: () => void) => {
    if (!topUpSources(document, { kind: 'pot', potId: need.potId }, today).length) return false
    setChoice({})
    setOpen({ need, item, added })
    return true
  }
  if (!open) return { start, step: undefined }

  const { need: { pence, known }, item } = open
  const target = { kind: 'pot' as const, potId }, sources = topUpSources(document, target, today), usual = usualCover(document, potId)
  const view = coverView({ sources, usual, pence, choice })
  const name = shortDestinationNames(document.budget, document.household.adults), pot = name(target)
  const title = `Move ${shortPounds(pence)} to ${pot}`
  const leave = () => {
    const made = moves.finish()
    setOpen(null)
    onDone()
    if (!made.ids.length) { open.added(); return }
    const from = [...new Set(made.from.map(name))].join(' and ')
    say(known && made.pence >= pence ? `${pot} is covered: ${shortPounds(made.pence)} from ${from}` : `${shortPounds(made.pence)} moved to ${pot} from ${from}`, () => { if (!made.undo()) say(CHANGED_SINCE) })
  }
  const moved = (source: BudgetDestination, amount: number) => { moves.move(source, amount, new Date()); leave() }
  const step: SheetStep = {
    title, onClose: leave,
    body: <CoverStep title={title}>
      <p>{item} is in your plan. {pot} {known ? `needs ${shortPounds(pence)} more` : 'may be short'} this month.</p>
      {view.split
        ? <TopUpPicker document={document} target={target} shortPence={pence} today={today} usual={usual} picked={choice.pick} onPick={pick => setChoice({ pick, split: true })} onStart={() => setChoice({ split: true })} onTick={moves.tick} onSteps={leave}/>
        : <CoverForm document={document} potId={potId} pence={pence} sources={sources} {...view} onChoose={setChoice}/>}
    </CoverStep>,
    footer: <>
      <button type="button" className="button button--quiet" onClick={leave}>Not now</button>
      {!view.split && <MovedButton pence={pence} selected={view.selected} usual={usual} onMoved={moved}/>}
    </>,
  }
  return { start, step }
}
