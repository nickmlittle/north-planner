import { useEffect, useRef, useState, type ChangeEvent, type Dispatch, type SetStateAction } from 'react'
import { AmexImportError, importAmexExport, previewAmexExport, readAmexExport, type AmexExport, type ImportResult } from '../domain/amexImport'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, localDate, saveCard, type CardAccount, type CardTransaction } from '../domain/cardTracker'
import { useSurprises } from '../state/surprises'
import { othersThan, surpriseDayError, useFirstNote } from './SurpriseControl'

/** A file that's been read and not saved: what it would add, and the uploader's own new purchases to tick. */
type Picking = { kind: 'picking'; fileName: string; cardId: string; parsed: AmexExport; at: Date; result: ImportResult; mine: CardTransaction[] }

type State = { kind: 'idle' } | { kind: 'reading'; fileName: string } | { kind: 'error'; message: string } | Picking | { kind: 'done'; fileName: string; result: ImportResult }

const actualNow = () => new Date()

/** One upload of an Amex Excel export, for the Upload sheet and Update's step. `UploadParts` draws it. */
export function useUpload({ document, setDocument, cardId, now = actualNow, file = null }: {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  cardId: string
  /** The import time; tests pass a fixed one. */
  now?: () => Date
  file?: File | null
}) {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const [owners, setOwners] = useState<Record<string, string>>({})
  const card = cardTracker(document).cards.find(row => row.id === cardId)
  // The file input goes once a result shows, so focus moves to the result to stay where it was.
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

  return {
    document, card, state, result, picking, resultDate, unknown, mismatchDay, resultRef, owners, setOwners, saveOwners, changeCloseDay, choose, now,
    other, canHide, gift, setGift, ticked, tick, day, setDay: (next: string) => { setDay(next); setProblem(undefined) }, problem, note, add,
    again: () => setState({ kind: 'idle' }),
  }
}
export type Upload = ReturnType<typeof useUpload>
