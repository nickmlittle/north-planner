import './SpendingPanels.css'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { ModalDialog } from '../components/ModalDialog'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker } from '../domain/cardTracker'
import { plural } from './spendingFormat'
import { ChooseFile, GiftTick, UPLOAD_LEAD, UploadPicking, UploadProgress, UploadResult } from './UploadParts'
import { useUpload } from './useUpload'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  onClose: () => void
  /** "Sort N transactions": close and show To sort. */
  onSort: () => void
  /** The import time; tests pass a fixed one. */
  now?: () => Date
  file?: File | null
}

/**
 * Upload an Amex Excel export, see what came in and whether it matches Amex's summary, then sort. In a shared household
 * an adult who has bought a gift can tick their own new purchases first: those are marked as surprises before the file
 * is saved, and nothing is saved if a mark fails.
 */
export function UploadSheet({ document, setDocument, onClose, onSort, now, file = null }: Props) {
  const cards = cardTracker(document).cards
  const [cardId, setCardId] = useState(cards[0]?.id ?? '')
  const upload = useUpload({ document, setDocument, cardId, now, file })
  const { picking, result } = upload

  return <ModalDialog title="Upload" onClose={onClose} className="north-foundation bring-in-sheet" footer={picking ? <div className="bring-in-actions">
    <button type="button" className="button button--primary" onClick={() => void upload.add(picking)}>Add {plural(picking.result.added, 'transaction')}</button>
  </div> : result && <div className="bring-in-actions">
    <button type="button" className="button button--outline" onClick={() => upload.again()}>Upload another file</button>
    {result.toSort > 0 ? <button type="button" className="button button--primary" onClick={onSort}>Sort {plural(result.toSort, 'transaction')}</button> : result.sortedByRules > 0 ? <button type="button" className="button button--primary" onClick={onSort}>Check {result.sortedByRules} placed</button> : <button type="button" className="button button--primary" onClick={onClose}>Done</button>}
  </div>}>
    <UploadPicking upload={upload}/>
    {!result && !picking && <>
      <p className="bring-in-lead">{UPLOAD_LEAD}</p>
      {cards.length > 1 && <label className="bring-in-field">Card<select value={cardId} onChange={event => setCardId(event.target.value)}>{cards.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
      <GiftTick upload={upload}/>
      <ChooseFile upload={upload}/>
      <UploadProgress upload={upload}/>
    </>}
    <UploadResult upload={upload}/>
  </ModalDialog>
}
