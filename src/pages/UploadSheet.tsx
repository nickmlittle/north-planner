import './SpendingPanels.css'
import { FieldError, Notice } from '../components/ui'
import { useEffect, useId, useRef, useState, type ChangeEvent, type Dispatch, type SetStateAction } from 'react'
import { Check, FileSpreadsheet, TriangleAlert } from 'lucide-react'
import { ModalDialog } from '../components/ModalDialog'
import { AmexImportError, importAmexExport, previewAmexExport, readAmexExport, type AmexExport, type ImportResult } from '../domain/amexImport'
import type { BudgetDocument } from '../domain/budgetDocument'
import { addDays, cardTracker, localDate, saveCard, type CardAccount, type CardTransaction } from '../domain/cardTracker'
import { longDay } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import { useSurprises } from '../state/surprises'
import { ordinal, shortDate } from './cardLabels'
import { plural, pounds } from './spendingFormat'
import { othersThan, surpriseDayError, SurpriseNote, useFirstNote } from './SurpriseControl'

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

/** A file that's been read and not saved: what it would add, and the uploader's own new purchases to tick. */
type Picking = { kind: 'picking'; fileName: string; cardId: string; parsed: AmexExport; at: Date; result: ImportResult; mine: CardTransaction[] }

const actualNow = () => new Date()

/** How many of the new rows are the uploader's own purchases, and what to do about them. */
const mineText = (count: number) => count === 0 ? 'None are purchases on your card, so there’s nothing to keep a surprise. Nothing is saved yet.'
  : `${count === 1 ? '1 is on your card. Tick it if it’s a surprise.' : `${count} are on your card. Tick any that are a surprise.`} Nothing is saved yet.`

/**
 * Upload an Amex Excel export, see what came in and whether it matches Amex's summary, then sort. In a shared household
 * an adult who has bought a gift can tick their own new purchases first: those are marked as surprises before the file
 * is saved, and nothing is saved if a mark fails.
 */
export function UploadSheet({ document, setDocument, onClose, onSort, now = actualNow, file = null }: Props) {
  const id = useId()
  const cards = cardTracker(document).cards
  const [cardId, setCardId] = useState(cards[0]?.id ?? '')
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'reading'; fileName: string } | { kind: 'error'; message: string } | Picking | { kind: 'done'; fileName: string; result: ImportResult }>({ kind: 'idle' })
  const [owners, setOwners] = useState<Record<string, string>>({})
  const card = cards.find(row => row.id === cardId)
  // The file input goes once a result shows, so focus moves to the result to stay in the dialog.
  const resultRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (state.kind === 'done' || state.kind === 'picking') resultRef.current?.focus() }, [state.kind])
  const surprises = useSurprises()
  const other = othersThan(document, document.household.adults.find(person => surprises?.canMark({ kind: 'purchase', personId: person.id }))?.id)
  const canHide = !!surprises && !!other
  const [gift, setGift] = useState(false)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [day, setDay] = useState('')
  const [problem, setProblem] = useState<{ on: 'day' | 'add'; text: string }>()
  const [note, turnedOn] = useFirstNote()
  const adding = useRef(false)

  const load = async (file: File, atOnce = false) => {
    if (!card || state.kind === 'reading') return
    setState({ kind: 'reading', fileName: file.name })
    try {
      const parsed = await readAmexExport(new Uint8Array(await file.arrayBuffer()))
      const at = now()
      if (gift && surprises && !atOnce) {
        const preview = previewAmexExport(document, card.id, parsed, file.name, at)
        // With nothing new there is nothing to hide, so it saves as usual.
        if (preview.added.length > 0) {
          setTicked(new Set()); setDay(''); setProblem(undefined)
          setState({ kind: 'picking', fileName: file.name, cardId: card.id, parsed, at, result: preview.result, mine: preview.added.filter(row => row.kind === 'purchase' && surprises.canMark(row)) })
          return
        }
      }
      // Worked out on the document as it is now, then applied to the latest one (it may have changed while reading).
      const { result } = importAmexExport(document, card.id, parsed, file.name, at)
      setDocument(current => importAmexExport(current, card.id, parsed, file.name, at).document)
      setState({ kind: 'done', fileName: file.name, result })
    } catch (error) {
      setState({ kind: 'error', message: error instanceof AmexImportError ? error.message : 'North couldn’t read that file. Download the Excel version of your transactions and try again.' })
    }
  }
  const loadRef = useRef(load)
  useEffect(() => { loadRef.current = load })

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) await load(file)
  }

  const dropped = useRef<File | null>(null)
  useEffect(() => {
    if (!file || dropped.current === file) return
    dropped.current = file
    void loadRef.current(file, true)
  }, [file])

  const tick = (id: string, checked: boolean) => {
    if (checked) turnedOn()
    setTicked(current => { const next = new Set(current); if (checked) next.add(id); else next.delete(id); return next })
    setProblem(undefined)
  }
  /** Marks first and the file second, so the other adult never sees a gift: if a mark fails, nothing is saved. */
  const add = async (picked: Picking) => {
    if (!surprises || adding.current) return
    const ids = picked.mine.filter(row => ticked.has(row.id)).map(row => row.id)
    const tooSoon = ids.length > 0 && surpriseDayError(day, localDate(now()))
    if (tooSoon) { setProblem({ on: 'day', text: tooSoon }); return }
    adding.current = true
    setProblem(undefined)
    for (const id of ids) {
      const change = await surprises.mark(id, day || undefined)
      if (change.kind === 'done') continue
      adding.current = false
      setProblem({ on: 'add', text: change.kind === 'refused' ? 'North can’t keep one of these a surprise, so nothing has been added.' : 'North couldn’t keep them a surprise, so nothing has been added. Check your connection, then try again.' })
      return
    }
    adding.current = false
    // The time the list was worked out at, so the rows saved are the rows that were listed, under the IDs just marked.
    setDocument(current => importAmexExport(current, picked.cardId, picked.parsed, picked.fileName, picked.at).document)
    setState({ kind: 'done', fileName: picked.fileName, result: picked.result })
  }

  const saveOwners = (target: CardAccount, suffixes: string[]) => {
    const cardholders = [...target.cardholders, ...suffixes.filter(suffix => owners[suffix]).map(suffix => ({ suffix, personId: owners[suffix]! }))]
    setDocument(current => saveCard(current, { ...target, cardholders }))
  }
  const changeCloseDay = (target: CardAccount, closeDay: number) => setDocument(current => saveCard(current, { ...target, closeDay }))

  const result = state.kind === 'done' ? state.result : null
  const picking = state.kind === 'picking' ? state : null
  const resultDate = result?.latestDate || result?.period.to
  // Endings still unknown after any saved here.
  const unknown = result && card ? result.unknownSuffixes.filter(suffix => !card.cardholders.some(row => row.suffix === suffix)) : []
  const mismatchDay = result?.closeDayMismatch !== undefined && card && card.closeDay !== result.closeDayMismatch ? result.closeDayMismatch : undefined

  return <ModalDialog title="Upload" onClose={onClose} className="north-foundation bring-in-sheet" footer={picking ? <div className="bring-in-actions">
    <button type="button" className="button button--primary" onClick={() => void add(picking)}>Add {plural(picking.result.added, 'transaction')}</button>
  </div> : result && <div className="bring-in-actions">
    <button type="button" className="button button--outline" onClick={() => setState({ kind: 'idle' })}>Upload another file</button>
    {result.toSort > 0 ? <button type="button" className="button button--primary" onClick={onSort}>Sort {plural(result.toSort, 'transaction')}</button> : result.sortedByRules > 0 ? <button type="button" className="button button--primary" onClick={onSort}>Check {result.sortedByRules} placed</button> : <button type="button" className="button button--primary" onClick={onClose}>Done</button>}
  </div>}>
    {picking && <>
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
          <div className="surprise__day"><label className="spending-field">Show them to {other} on<input type="date" min={addDays(localDate(now()), 1)} value={day} onChange={event => { setDay(event.target.value); setProblem(undefined) }} aria-invalid={problem?.on === 'day' || undefined} aria-describedby={`${id}-day`}/></label></div>
          <span id={`${id}-day`} className="supporting">Leave empty to choose later.</span>
          {problem?.on === 'day' && <FieldError alert>{problem.text}</FieldError>}
        </div>
        {note && <SurpriseNote other={other}/>}
      </>}
      {problem?.on === 'add' && <Notice tone="critical">{problem.text}</Notice>}
    </>}
    {!result && !picking && <>
      <p className="bring-in-lead">Download the Excel version of your transactions from Amex online, then choose the file here.</p>
      {cards.length > 1 && <label className="bring-in-field">Card<select value={cardId} onChange={event => setCardId(event.target.value)}>{cards.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
      {canHide && <div className="surprise"><label className="spending-check"><input type="checkbox" checked={gift} onChange={event => setGift(event.target.checked)}/>
        <span>I’ve bought a gift<span className="supporting">Let me hide it before this is saved.</span></span>
      </label></div>}
      <label className="button button--primary bring-in-file">
        <FileSpreadsheet aria-hidden="true"/>Choose the Excel file
        <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="visually-hidden" data-autofocus onChange={event => void choose(event)}/>
      </label>
      {state.kind === 'reading' && <p role="status" className="bring-in-status">Reading {state.fileName}…</p>}
      {state.kind === 'error' && <Notice tone="critical">{state.message}</Notice>}
    </>}
    {result && card && <div className="bring-in-result" aria-labelledby={`${id}-result`}>
      <p ref={resultRef} tabIndex={-1} id={`${id}-result`} className="bring-in-file-name" role="status"><strong>{result.rows === 0 ? 'No transactions in this file' : result.added ? plural(result.added, 'new transaction') : `All ${plural(result.rows, 'transaction')} were already here`}</strong><span>{resultDate && <>{formatMonth(resultDate.slice(0, 7)).split(' ')[0]} bill so far · up to {shortDate(resultDate)} · </>}{state.kind === 'done' && state.fileName}</span></p>
      {(result.sortedByRules > 0 || result.toSort > 0) && <p className="bring-in-count-line">{[result.sortedByRules > 0 && `${result.sortedByRules} placed for you`, result.toSort > 0 && `${result.toSort} to sort`].filter(Boolean).join(' · ')}</p>}
      <p className={`bring-in-check${result.summary.matches ? ' is-ok' : ' is-warn'}`}>{result.summary.matches ? <Check aria-hidden="true"/> : <TriangleAlert aria-hidden="true"/>}<span>{summaryText(result)}</span></p>
      {unknown.length > 0 && <fieldset className="bring-in-owners"><legend>Whose {unknown.length === 1 ? 'card is this' : 'cards are these'}?</legend>
        {unknown.map(suffix => <label key={suffix} className="bring-in-field">Whose card ends {suffix}?<select value={owners[suffix] ?? ''} onChange={event => setOwners({ ...owners, [suffix]: event.target.value })}><option value="">Choose</option>{document.household.adults.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>)}
        <button type="button" className="button button--outline" disabled={!unknown.some(suffix => owners[suffix])} onClick={() => saveOwners(card, unknown)}>Save</button>
      </fieldset>}
      {mismatchDay !== undefined && <div className="bring-in-check is-warn"><TriangleAlert aria-hidden="true"/><span>This export’s statement ends on the {ordinal(mismatchDay)}, but {card.name} is set to close on the {ordinal(card.closeDay)}. <button type="button" className="button button--quiet" onClick={() => changeCloseDay(card, mismatchDay)}>Change it to the {ordinal(mismatchDay)}</button></span></div>}
    </div>}
  </ModalDialog>
}
