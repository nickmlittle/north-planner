import { createContext, useContext, useEffect, useRef, useState, type FocusEvent } from 'react'
import { Toast, type ToastAction } from './Toast'

/** Said after every toast while it's set, so a confirmation can't be read as more than it is. */
export const ToastNoteContext = createContext<string | undefined>(undefined)

/** However little time it had left when someone moved off it, a toast stays this long. */
const REMAINDER_MS = 2500
/** Long enough for the page to put the focus somewhere itself after an action. */
const REFOCUS_MS = 50

/**
 * Show a message in a Toast for 2.5s, or 8s when it carries an action (or two). One with an action waits while the
 * pointer is on it or it has the focus. Render `toast` once where the page's status line belongs.
 */
export function useToast() {
  const note = useContext(ToastNoteContext)
  const [message, setMessage] = useState<{ text: string; action?: ToastAction[] }>({ text: '' })
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const refocus = useRef<ReturnType<typeof setTimeout>>(undefined)
  const box = useRef<HTMLDivElement>(null)
  /** The time the toast with an action has left, counted from `since` while it isn't held. */
  const clock = useRef<{ left: number; since: number }>(undefined)
  const held = useRef({ pointer: false, focus: false })
  const cameFrom = useRef<Element>(null)
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(refocus.current) }, [])

  /** Its buttons go, so focus in one goes back where it came from, or to the page, unless the action moves it. */
  const keepFocus = () => {
    if (!box.current?.contains(document.activeElement)) return
    const back = cameFrom.current
    clearTimeout(refocus.current)
    refocus.current = setTimeout(() => {
      if (document.activeElement !== document.body) return
      const page = document.getElementById('content')
      if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true })
      if (document.activeElement === document.body) page?.focus({ preventScroll: true })
    }, REFOCUS_MS)
  }
  const hide = () => {
    keepFocus()
    clearTimeout(timer.current)
    clock.current = undefined
    held.current = { pointer: false, focus: false }
    setMessage({ text: '' })
  }
  const run = (left: number) => {
    clearTimeout(timer.current)
    clock.current = { left, since: performance.now() }
    if (!held.current.pointer && !held.current.focus) timer.current = setTimeout(hide, left)
  }
  const hold = (by: 'pointer' | 'focus', on: boolean) => {
    const before = held.current, now = { ...before, [by]: on }
    held.current = now
    if (!clock.current) return
    const was = before.pointer || before.focus, is = now.pointer || now.focus
    if (is && !was) {
      clearTimeout(timer.current)
      clock.current.left -= performance.now() - clock.current.since
    } else if (was && !is) run(Math.max(clock.current.left, REMAINDER_MS))
  }
  // A new message with other buttons can take the focused one away, and React says nothing of that.
  useEffect(() => { if (held.current.focus && !box.current?.contains(document.activeElement)) hold('focus', false) })
  const show = (text: string, action?: ToastAction | ToastAction[]) => {
    keepFocus()
    const actions = [action ?? []].flat().map(row => ({ label: row.label, onClick: () => { hide(); row.onClick() } }))
    setMessage({ text, ...actions.length ? { action: actions } : {} })
    if (actions.length) return run(8000)
    // Nothing to press, so nothing waits for it.
    clock.current = undefined
    clearTimeout(timer.current)
    timer.current = setTimeout(hide, 2500)
  }
  // Added as it's drawn, so a save that fails while the toast is up still corrects it. Copying saves nothing, and a
  // message about a draft has already said so.
  const noted = note && message.text && !/^cop|couldn’t copy|draft/i.test(message.text)
  const text = noted ? `${message.text.replace(/\.$/, '')} · ${note}` : message.text
  return { show, hide, toast: <Toast message={text} action={message.action} hold={{
    ref: box,
    onPointerEnter: () => hold('pointer', true),
    onPointerLeave: () => hold('pointer', false),
    onFocus: (event: FocusEvent) => {
      if (!box.current?.contains(event.relatedTarget)) cameFrom.current = event.relatedTarget
      hold('focus', true)
    },
    onBlur: (event: FocusEvent) => { if (!box.current?.contains(event.relatedTarget)) hold('focus', false) },
  }}/> }
}
