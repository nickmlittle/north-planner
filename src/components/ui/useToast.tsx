import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Toast, type ToastAction } from './Toast'

/** Said after every toast while it's set, so a confirmation can't be read as more than it is. */
export const ToastNoteContext = createContext<string | undefined>(undefined)

/**
 * Show a message in a Toast for 2.5s, or 8s when it carries an action (or two). Render `toast` once where the page's
 * status line belongs.
 */
export function useToast() {
  const note = useContext(ToastNoteContext)
  const [message, setMessage] = useState<{ text: string; action?: ToastAction[] }>({ text: '' })
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const hide = () => { clearTimeout(timer.current); setMessage({ text: '' }) }
  const show = (text: string, action?: ToastAction | ToastAction[]) => {
    const actions = [action ?? []].flat().map(row => ({ label: row.label, onClick: () => { hide(); row.onClick() } }))
    setMessage({ text, ...actions.length ? { action: actions } : {} })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setMessage({ text: '' }), actions.length ? 8000 : 2500)
  }
  // Added as it's drawn, so a save that fails while the toast is up still corrects it. Copying saves nothing, and a
  // message about a draft has already said so.
  const noted = note && message.text && !/^cop|couldn’t copy|draft/i.test(message.text)
  const text = noted ? `${message.text.replace(/\.$/, '')} · ${note}` : message.text
  return { show, hide, toast: <Toast message={text} action={message.action}/> }
}
