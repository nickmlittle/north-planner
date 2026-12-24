import { useState } from 'react'
import { FieldError, Sheet } from '../../components/ui'
import type { BudgetDocument } from '../../domain/budgetDocument'
import { localDate } from '../../domain/cardTracker'
import { undoWords } from '../../domain/setup/words'
import { TRY_AGAIN } from '../../state/useApprove'
import type { Undoing } from '../../state/useUndoSetup'

/** Asks first, saying what goes back, or why it's too late when money moved while this was open. */
export function UndoSetup({ undo: { offer, undo }, bank, document, onClose, onDisconnect, onUndone }: { undo: Undoing; bank: string; document: BudgetDocument; onClose: () => void; onDisconnect: () => void; onUndone: () => void }) {
  // As it was when this opened: the links go as it's undone.
  const [opened] = useState(offer), [isLate, setIsLate] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string>()
  const known = offer ?? opened
  if (!known) return null
  const words = undoWords({ effect: isLate && !known.effect.late ? 'refused' : known.effect, pots: known.pots, bank, document, today: localDate() })
  const press = async () => {
    if (busy) return
    setBusy(true); setProblem(undefined)
    const answer = await undo()
    setBusy(false)
    if (answer === 'done') onUndone()
    else if (answer === 'late') setIsLate(true)
    else setProblem(TRY_AGAIN)
  }
  return <Sheet className="north-foundation confirm-dialog setup-undo" size="sm" title={words.title} onClose={onClose} footer={words.isLate ? <>
    <button type="button" className="button button--quiet" onClick={onDisconnect}>Disconnect</button>
    <button type="button" className="button button--primary" data-autofocus onClick={onClose}>Close</button>
  </> : <>
    <button type="button" className="button button--quiet" data-autofocus onClick={onClose}>Keep it</button>
    <button type="button" className="button button--primary" disabled={busy} onClick={() => { void press() }}>Undo setup</button>
  </>}>
    <div className="confirm-dialog-body">{words.lines.map(line => <p key={line}>{line}</p>)}{words.note && <p className="supporting">{words.note}</p>}{problem && <FieldError alert>{problem}</FieldError>}</div>
  </Sheet>
}
