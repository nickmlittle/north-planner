import './SpendingPanels.css'
import { useId } from 'react'
import { Check, FileSpreadsheet, TriangleAlert } from 'lucide-react'
import { FieldError, Notice } from '../components/ui'
import type { ImportResult } from '../domain/amexImport'
import { addDays, localDate } from '../domain/cardTracker'
import { longDay } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import { ordinal, shortDate } from './cardLabels'
import { plural, pounds } from './spendingFormat'
import { SurpriseNote } from './SurpriseControl'
import type { Upload } from './useUpload'

/** What the Upload sheet and Update's step both show of one upload (`useUpload`). */

/** The summary check in words: matches, or what's missing. */
function summaryText(result: ImportResult) {
  const { missingChargesPence: charges, missingCreditsPence: credits } = result.summary
  if (result.summary.matches) return `All ${plural(result.rows, 'transaction')} match Amex’s summary`
  const parts = [
    charges > 0 ? `${pounds(charges)} of charges in Amex’s summary aren’t in this file` : charges < 0 ? `this file has ${pounds(-charges)} more charges than Amex’s summary` : '',
    credits < 0 ? `${pounds(-credits)} of payments and credits in Amex’s summary aren’t in this file` : credits > 0 ? `this file has ${pounds(credits)} more payments and credits than Amex’s summary` : '',
  ].filter(Boolean).join(', and ')
  return `${parts.charAt(0).toUpperCase()}${parts.slice(1)}. Download the export again if it was taken before everything posted.`
}

/** How many of the new rows are the uploader's own purchases, and what to do about them. */
const mineText = (count: number) => count === 0 ? 'None are purchases on your card, so there’s nothing to keep a surprise. Nothing is saved yet.'
  : `${count === 1 ? '1 is on your card. Tick it if it’s a surprise.' : `${count} are on your card. Tick any that are a surprise.`} Nothing is saved yet.`

export const UPLOAD_LEAD = 'Download the Excel version of your transactions from Amex online, then choose the file here.'

/** For an adult who has bought a gift, in a household with someone to hide it from. */
export function GiftTick({ upload: { canHide, gift, setGift } }: { upload: Upload }) {
  if (!canHide) return null
  return <div className="surprise"><label className="spending-check"><input type="checkbox" checked={gift} onChange={event => setGift(event.target.checked)}/>
        <span>I’ve bought a gift<span className="supporting">Let me hide it before this is saved.</span></span>
      </label></div>
}

export function ChooseFile({ upload: { choose } }: { upload: Upload }) {
  return <label className="button button--primary bring-in-file">
        <FileSpreadsheet aria-hidden="true"/>Choose the Excel file
        <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="visually-hidden" data-autofocus onChange={event => void choose(event)}/>
      </label>
}

/** The file being read, or why it couldn't be. */
export function UploadProgress({ upload: { state } }: { upload: Upload }) {
  return <>
      {state.kind === 'reading' && <p role="status" className="bring-in-status">Reading {state.fileName}…</p>}
      {state.kind === 'error' && <Notice tone="critical">{state.message}</Notice>}
  </>
}

/** A file that's been read and not saved: the uploader's own new purchases, to tick any that are a surprise. */
export function UploadPicking({ upload: { picking, resultRef, ticked, tick, other, now, day, setDay, problem, note } }: { upload: Upload }) {
  const id = useId()
  if (!picking) return null
  return <>
      <div>
        <p ref={resultRef} tabIndex={-1} className="bring-in-picked"><strong>{plural(picking.result.added, 'new transaction')}</strong></p>
        <p className="bring-in-picked">{mineText(picking.mine.length)}</p>
      </div>
      {picking.mine.length > 0 && <>
        <ul className="card bring-in-pick" aria-label="Your new purchases">
          {picking.mine.map(row => <li key={row.id}><label className="spending-check"><input type="checkbox" checked={ticked.has(row.id)} onChange={event => tick(row.id, event.target.checked)}/>
            <span>{row.description}<span className="supporting">{longDay(row.date)}</span></span><span className="bring-in-pick__amount">{pounds(row.amountPence)}</span>
          </label></li>)}
        </ul>
        <div className="spending-field-wrap">
          <div className="surprise__day"><label className="spending-field">Show them to {other} on<input type="date" min={addDays(localDate(now()), 1)} value={day} onChange={event => setDay(event.target.value)} aria-invalid={problem?.on === 'day' || undefined} aria-describedby={`${id}-day`}/></label></div>
          <span id={`${id}-day`} className="supporting">Leave empty to choose later.</span>
          {problem?.on === 'day' && <FieldError alert>{problem.text}</FieldError>}
        </div>
        {note && <SurpriseNote other={other}/>}
      </>}
      {problem?.on === 'add' && <Notice tone="critical">{problem.text}</Notice>}
  </>
}

/** What came in, and whether it matches Amex's summary. `latest`: names the newest transaction's day, as Home does. */
export function UploadResult({ upload: { document, result, card, state, resultRef, resultDate, unknown, owners, setOwners, saveOwners, mismatchDay, changeCloseDay }, latest = false }: { upload: Upload; latest?: boolean }) {
  const id = useId()
  if (!result || !card) return null
  return <div className="bring-in-result" aria-labelledby={`${id}-result`}>
      <p ref={resultRef} tabIndex={-1} id={`${id}-result`} className="bring-in-file-name" role="status"><strong>{result.rows === 0 ? 'No transactions in this file' : result.added ? plural(result.added, 'new transaction') : `All ${plural(result.rows, 'transaction')} were already here`}</strong><span>{resultDate && <>{formatMonth(resultDate.slice(0, 7)).split(' ')[0]} bill so far · {latest ? `latest transaction ${longDay(resultDate)}` : `up to ${shortDate(resultDate)}`} · </>}{state.kind === 'done' && state.fileName}</span></p>
      {(result.sortedByRules > 0 || result.toSort > 0) && <p className="bring-in-count-line">{[result.sortedByRules > 0 && `${result.sortedByRules} placed for you`, result.toSort > 0 && `${result.toSort} to sort`].filter(Boolean).join(' · ')}</p>}
      <p className={`bring-in-check${result.summary.matches ? ' is-ok' : ' is-warn'}`}>{result.summary.matches ? <Check aria-hidden="true"/> : <TriangleAlert aria-hidden="true"/>}<span>{summaryText(result)}</span></p>
      {unknown.length > 0 && <fieldset className="bring-in-owners"><legend>Whose {unknown.length === 1 ? 'card is this' : 'cards are these'}?</legend>
        {unknown.map(suffix => <label key={suffix} className="bring-in-field">Whose card ends {suffix}?<select value={owners[suffix] ?? ''} onChange={event => setOwners({ ...owners, [suffix]: event.target.value })}><option value="">Choose</option>{document.household.adults.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>)}
        <button type="button" className="button button--outline" disabled={!unknown.some(suffix => owners[suffix])} onClick={() => saveOwners(card, unknown)}>Save</button>
      </fieldset>}
      {mismatchDay !== undefined && <div className="bring-in-check is-warn"><TriangleAlert aria-hidden="true"/><span>This export’s statement ends on the {ordinal(mismatchDay)}, but {card.name} is set to close on the {ordinal(card.closeDay)}. <button type="button" className="button button--quiet" onClick={() => changeCloseDay(card, mismatchDay)}>Change it to the {ordinal(mismatchDay)}</button></span></div>}
    </div>
}
