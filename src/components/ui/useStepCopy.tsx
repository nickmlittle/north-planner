import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { formatGBP } from '../../formatting/money'
import { copyHintSeen, copyText, rememberCopyHint } from '../../pages/copyHint'

const pounds = (pence: number) => formatGBP(pence / 100)

let copies = 0
const watching = new Set<() => void>()
const watch = (changed: () => void) => { watching.add(changed); return () => { watching.delete(changed) } }
/** The last copy asked for anywhere, by number: what was said of an earlier one no longer holds. */
export const lastCopy = () => copies
export const useLastCopy = () => useSyncExternalStore(watch, lastCopy)
export function writeClipboard(text: string): Promise<void> {
  copies += 1
  for (const changed of watching) changed()
  return navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('No clipboard'))
}

/**
 * Copying amounts for the banking app, for one list of steps: tap an amount to copy the plain number ("2215.45"),
 * "Copied £2,215.45" is announced once in the list's status line, and the first copy retires the hint.
 */
export function useStepCopy() {
  const [copied, setCopied] = useState('')
  const [hintSeen, setHintSeen] = useState(copyHintSeen)
  const clear = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(clear.current), [])
  /** `announce: false` when the caller says so itself (a toast), so the status line stays quiet. */
  const copy = async (pence: number, announce = true) => {
    let message = `Copied ${pounds(pence)}`
    let succeeded = true
    try { await writeClipboard(copyText(pence)) } catch { message = 'Couldn’t copy'; succeeded = false }
    setCopied(announce || message === 'Couldn’t copy' ? message : '')
    if (!hintSeen) { rememberCopyHint(); setHintSeen(true) }
    clearTimeout(clear.current)
    clear.current = setTimeout(() => setCopied(''), 2500)
    return succeeded
  }
  return { copy, hintSeen, status: <p className="step-copied" role="status">{copied}</p> }
}

/** Copying one amount that says so beside its own Copy: `result` is said of this amount, until anything else is copied. */
export function useAmountCopy(pence: number) {
  const { copy } = useStepCopy()
  const [own, setOwn] = useState<{ copy: number; pence: number; worked: boolean }>()
  const latest = useLastCopy()
  const result = own?.copy !== latest || own.pence !== pence ? '' : own.worked ? 'Copied' : 'Couldn’t copy'
  const copyAmount = async () => {
    const copying = copy(pence, false), asked = lastCopy()
    const worked = await copying
    setOwn({ copy: asked, pence, worked })
  }
  return { result, copyAmount }
}
