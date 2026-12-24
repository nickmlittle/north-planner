import { useEffect, useRef, useState, type Dispatch, type MouseEvent, type SetStateAction } from 'react'
import { Check, Circle, CircleCheck } from 'lucide-react'
import { contentIcon, Seal, usePhoneLayout } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import type { BudgetDocument } from '../domain/budgetDocument'
import { transactionsToSort } from '../domain/cardSorting'
import { cardTracker, setUpToDate } from '../domain/cardTracker'
import { checkedLine, lastUploadText, nothingNewText, toBringIn, typeText, updateEnd, type AccountFreshness } from '../domain/freshness'
import { noting, undoing, type Press } from '../domain/undo'
import { useBank } from '../state/bank'
import { useFreshness, type Freshness } from '../state/useFreshness'
import { AccountBalance } from './CheckPots'
import { bankOf } from './cardLabels'
import { useParkedFocus, useScreenChange } from './onePress'
import { CHANGED_SINCE, madeUndo } from './placing'
import { plural } from './spendingFormat'
import { TransfersFrame } from './TransfersFrame'
import { ChooseFile, GiftTick, UPLOAD_LEAD, UploadPicking, UploadProgress, UploadResult } from './UploadParts'
import { useUpload } from './useUpload'
import './OneUpdate.css'

/** What Home says once Update has closed. */
export type Said = { text: string; undo: (current: BudgetDocument) => BudgetDocument }
type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  today: string
  /** Only this card's or account's step, whether or not it's due. */
  account?: string
  /** Back to Home, however it was opened. */
  onClose: (said?: Said) => void
  /** To sort, in place of this page. */
  onSort: () => void
}

/**
 * Update: asks the banks for what's new, without waiting for them, and goes through the accounts that are due and need a
 * person, one screen each. A step skipped saves nothing and its account stays due. What to go through is settled on
 * opening. With no account connected, or nothing to bring in, there's no Update and Home opens.
 */
export function UpdateFlow({ onClose, account, ...props }: Props) {
  const freshness = useFreshness(props.document), onPhone = usePhoneLayout()
  const [steps] = useState(() => {
    const rows = freshness?.rows ?? [], needs = toBringIn(rows, freshness?.viewer ?? '', { onPhone })
    if (!account) return needs.map(row => row.accountId)
    return rows.filter(row => row.accountId === account && row.way !== 'automatic' && !(onPhone && row.way === 'on-the-computer')).map(row => row.accountId)
  })
  // Leaving goes back a page, so it happens once: not again for a second press or StrictMode's second effect.
  const left = useRef(false)
  const leave = (said?: Said) => { if (left.current) return; left.current = true; if (said) onClose(said); else onClose() }
  // Disconnecting everything on another device takes the page away too.
  const opens = !!freshness && steps.length > 0
  useEffect(() => { if (!opens) leave() })
  return opens ? <Steps {...props} freshness={freshness} steps={steps} onClose={leave}/> : null
}

function Steps({ document, setDocument, today, freshness: { rows, viewer }, steps, onClose, onSort }: Omit<Props, 'account'> & { freshness: Freshness; steps: readonly string[] }) {
  const bank = useBank()
  const ask = useRef(bank?.update)
  useEffect(() => { void ask.current?.() }, [])
  const { show, hide, toast } = useToast()
  useParkedFocus()
  /** The step on screen, by its place; past the last, the end. */
  const [at, setAt] = useState(0)
  const [uploaded, setUploaded] = useState(false)
  const row = rows.find(item => item.accountId === steps[at])
  const settled = useScreenChange(row ? row.accountId : 'end')
  const only = steps.length === 1
  /** On to the next that's still due: the other adult can bring one in meanwhile. */
  const next = () => {
    const to = steps.findIndex((id, index) => index > at && rows.some(item => item.accountId === id && item.due))
    setAt(to < 0 ? steps.length : to)
  }
  const skip = () => { hide(); if (only) onClose(); else next() }

  const nothingNew = (card: AccountFreshness) => {
    const press: Press = {}, now = new Date(), text = nothingNewText(card.name), from = at
    const lookedAt = (current: BudgetDocument) => cardTracker(current).upToDate?.[card.accountId]
    setDocument(noting(press, current => setUpToDate(current, card.accountId, now)))
    const undo = undoing(press, lookedAt, (current, before) => { const was = lookedAt(before); return setUpToDate(current, card.accountId, was ? new Date(was) : null) })
    if (only) return onClose({ text, undo })
    next()
    show(text, { label: 'Undo', onClick: () => { if (madeUndo(setDocument, undo)) setAt(from); else show(CHANGED_SINCE) } })
  }

  /** The tail of a double tap on the last screen isn't an answer to this one. */
  const guard = { onClickCapture: (event: MouseEvent) => {
    const pressed = (event.target as Element).closest('button, label')
    if (!pressed || pressed.closest('.funnel-top, .toast') || settled()) return
    event.preventDefault()
    event.stopPropagation()
  } }
  const checked = row && checkedLine(rows, viewer, today)
  const note = checked && <p className="funnel-checked supporting">{checked.good && <Check {...contentIcon}/>}<span role="status">{checked.text}</span></p>
  return <TransfersFrame count={!row ? '' : only ? 'Update' : `Update · ${at + 1} of ${steps.length}`} note={note} ended={!row} onClose={() => onClose()} toast={toast} guard={guard}
    segments={!row || only ? [] : steps.map((_, index) => index < at ? 'done' : index === at ? 'now' : 'todo')}>
    {!row ? <End document={document} rows={rows} viewer={viewer} steps={steps} today={today} uploaded={uploaded} onHome={() => onClose()} onSort={onSort}/>
      : row.way === 'on-the-computer' ? <UploadStep key={row.accountId} document={document} setDocument={setDocument} row={row} today={today} onNothingNew={() => nothingNew(row)} onSkip={skip} onNext={() => { setUploaded(true); next() }}/>
      : <>
        <div className="funnel-head"><h1 tabIndex={-1}>{row.name}</h1><p className="funnel-lede">{typeText(bankOf(document, row.accountId))}</p></div>
        <AccountBalance key={row.accountId} document={document} setDocument={setDocument} accountId={row.accountId} today={today} onSaved={() => { hide(); next() }}/>
        <Skip onSkip={skip}/>
      </>}
  </TransfersFrame>
}

const Skip = ({ onSkip }: { onSkip: () => void }) =>
  <div className="funnel-actions"><span className="row"><button type="button" className="button button--quiet" onClick={onSkip}>Skip for now</button></span></div>

/** The card's step: the Upload sheet's own upload, with an answer for a day that has nothing to bring in. */
function UploadStep({ document, setDocument, row, today, onNothingNew, onSkip, onNext }: Pick<Props, 'document' | 'setDocument' | 'today'> & { row: AccountFreshness; onNothingNew: () => void; onSkip: () => void; onNext: () => void }) {
  const upload = useUpload({ document, setDocument, cardId: row.accountId })
  const { picking, result } = upload
  return <>
    <div className="funnel-head"><h1 tabIndex={-1}>{row.name}</h1>{!picking && !result && <p className="funnel-lede">{UPLOAD_LEAD}</p>}</div>
    <div className="update-card card">
      {picking ? <UploadPicking upload={upload}/> : result ? <UploadResult upload={upload} latest/> : <>
        <p className="supporting">{lastUploadText(row, today)}</p>
        <GiftTick upload={upload}/>
        <div className="update-answers">
          <ChooseFile upload={upload}/>
          <button type="button" className="button button--outline update-answer" onClick={onNothingNew}><span>I’ve looked, nothing new</span><small>Counts as up to date for today</small></button>
        </div>
        <UploadProgress upload={upload}/>
      </>}
    </div>
    {picking ? <div className="funnel-actions">
      <button type="button" className="button button--primary" onClick={() => void upload.add(picking)}>Add {plural(picking.result.added, 'transaction')}</button>
      <span className="row"><button type="button" className="button button--quiet" onClick={onSkip}>Skip for now</button></span>
    </div> : result ? <div className="funnel-actions">
      <button type="button" className="button button--primary" onClick={onNext}>Next</button>
      <span className="row"><button type="button" className="button button--quiet" onClick={upload.again}>Upload another file</button></span>
    </div> : <Skip onSkip={onSkip}/>}
  </>
}

/** What Update came to, account by account. An upload's own rows to sort are what to do next. */
function End({ document, rows, viewer, steps, today, uploaded, onHome, onSort }: Pick<Props, 'document' | 'today' | 'onSort'> & { rows: readonly AccountFreshness[]; viewer: string; steps: readonly string[]; uploaded: boolean; onHome: () => void }) {
  const end = updateEnd(rows, viewer, steps, today), toSort = uploaded ? transactionsToSort(cardTracker(document)).length : 0
  return <>
    <div className="funnel-done-head">
      {end.rows.every(row => row.done) && <Seal className="funnel-seal"/>}
      <h1 tabIndex={-1}>{end.title}</h1>
      {end.lede && <p className="funnel-lede">{end.lede}</p>}
    </div>
    <ul className="funnel-list update-list card">{end.rows.map(row => <li key={row.accountId} className={`step step--${row.done ? 'done' : 'todo'}`}>
      <span className="step__marker">{row.done ? <CircleCheck {...contentIcon}/> : <Circle {...contentIcon}/>}</span>
      <span className="step__line"><span className="step__text">{row.name}</span><span className="supporting">{row.meta}</span></span>
    </li>)}</ul>
    <div className="funnel-actions">{toSort ? <>
      <button type="button" className="button button--primary" onClick={onSort}>Sort {plural(toSort, 'transaction')}</button>
      <span className="row"><button type="button" className="button button--quiet" onClick={onHome}>Back to Home</button></span>
    </> : <button type="button" className="button button--primary" onClick={onHome}>Back to Home</button>}</div>
  </>
}
