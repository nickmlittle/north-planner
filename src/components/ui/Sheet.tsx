import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { isEntryField, keyboardUp, onTouchScreen } from './keyboard'
import { growFrom } from './motion'
import { useMobilePresentation } from './useMobilePresentation'
import { useSidePanel } from './useSidePanel'
import './Sheet.css'

export type SheetSize = 'sm' | 'md' | 'lg' | 'xl'
/** Where a sheet opens on desktop: a centred dialog, or the page's side panel. */
export type SheetPlacement = 'sheet' | 'panel'
/** The id of a page's side panel, which a `placement="panel"` sheet renders into. */
export const PANEL_SLOT_ID = 'workspace-panel'

type SheetProps = {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** Desktop width: sm 440, md 560, lg 720, xl 1220px. A className can set --sheet-width instead. */
  size?: SheetSize
  /** Where focus goes on close when the opener is gone or hidden (e.g. a menu item that closed with its menu). */
  returnFocusTo?: () => HTMLElement | null | undefined
  className?: string
  description?: ReactNode
  /** Close when the scrim is clicked. Off by default, so a half-filled form isn't lost to a stray tap. */
  dismissOnScrim?: boolean
  /**
   * `panel`: where the page has a side panel (`#workspace-panel`, from 1,180px) it takes its place until it closes;
   * otherwise it slides in at the right edge. On phones it is a sheet either way.
   */
  placement?: SheetPlacement
}

// Sheets can stack (a confirm over an editor) and close together, so the page scroll lock is counted, and a sheet
// that closes records where its focus goes for a sheet opened from inside it.
let scrollLocks = 0, savedOverflow = ''
const closedTargets = new WeakMap<Element, HTMLElement | null | undefined>()
/** The first button that shows (a sheet may hide its header and Close), else the dialog itself. */
const firstStop = (dialog: HTMLElement) => [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(button => button.checkVisibility?.() ?? true) ?? dialog

/**
 * Every overlay: a centred dialog on desktop and tablet, a bottom sheet on phones. With `placement="panel"`, desktop opens
 * it in the page's panel instead (PanelSheet), or at the right edge on a page without one.
 * The modal sheet portals to #root, makes the rest of the page inert, locks the page scroll, traps Tab, closes on Escape
 * and restores focus. Focus starts on a `[data-autofocus]` control when there is one, else the first visible button
 * (else the sheet itself); on a touch screen a field never takes it, so the keyboard or picker stays down until the
 * field is tapped.
 * The body scrolls on its own; `footer` holds the actions (on phones: full width, primary last, nearest the thumb).
 * On phones the overlay follows the visual viewport, so with the keyboard up the sheet sits above it.
 */
export function Sheet(props: SheetProps) {
  const mobile = useMobilePresentation()
  const wide = useSidePanel()
  const slot = usePanelSlot(props.placement === 'panel' && wide && !mobile)
  // Not looked for yet: the page's panel can mount in the same commit as the sheet, so wait for the layout effect.
  if (slot === undefined) return null
  if (slot) return <PanelSheet {...props} slot={slot}/>
  return <ModalSheet {...props} edge={props.placement === 'panel' && !mobile}/>
}

/** The page's panel slot while `wanted`: undefined until looked for, null when the page has none. */
function usePanelSlot(wanted: boolean): HTMLElement | null | undefined {
  const [slot, setSlot] = useState<HTMLElement | null | undefined>(() => wanted ? window.document.getElementById(PANEL_SLOT_ID) ?? undefined : null)
  // Looked for after the commit that mounts the page, before paint: the one extra render never shows.
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (wanted && !slot?.isConnected) setSlot(window.document.getElementById(PANEL_SLOT_ID))
  }, [wanted, slot])
  return wanted ? slot : null
}

// Panel sheets can stack (a split opened from the sort sheet): Escape closes the newest.
const openPanels: symbol[] = []

/**
 * A sheet in the page's panel (desktop). The page stays usable: nothing is inert, the page scroll isn't locked, and Tab
 * isn't trapped. It takes focus when it opens and gives it back on close; × and Escape (from anywhere on the page, unless
 * a modal is open) close it. Its body scrolls inside the panel.
 */
function PanelSheet({ slot, title, onClose, children, footer, size = 'md', returnFocusTo, className = '', description }: SheetProps & { slot: HTMLElement }) {
  const ref = useRef<HTMLElement>(null)
  const close = useRef(onClose)
  useLayoutEffect(() => { close.current = onClose })
  const titleId = useId(), descriptionId = useId()
  useLayoutEffect(() => {
    const panel = ref.current!
    const opener = window.document.activeElement as HTMLElement | null
    const id = Symbol('panel')
    openPanels.push(id)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || openPanels.at(-1) !== id) return
      if (event.target instanceof Element && event.target.closest('[aria-modal="true"]')) return
      event.preventDefault()
      close.current()
    }
    window.document.addEventListener('keydown', onKeyDown)
    const preferred = panel.querySelector<HTMLElement>('[data-autofocus]')
    ;(preferred && !(onTouchScreen() && isEntryField(preferred)) ? preferred : firstStop(panel)).focus({ preventScroll: true })
    return () => {
      window.document.removeEventListener('keydown', onKeyDown)
      openPanels.splice(openPanels.indexOf(id), 1)
      // Focus goes back only if it was in the panel (a click elsewhere on the page keeps its own focus).
      const active = window.document.activeElement
      if (active && active !== window.document.body && !panel.contains(active)) return
      const target = opener?.isConnected && opener !== window.document.body && !panel.contains(opener) ? opener : returnFocusTo?.()
      target?.focus({ preventScroll: true })
    }
    // Runs once per open; returnFocusTo is the one passed when the sheet opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return createPortal(<section ref={ref} className={`sheet sheet--panel ${className}`.trim()} data-size={size} tabIndex={-1} role="dialog" aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined}>
    <SheetContent titleId={titleId} descriptionId={descriptionId} title={title} description={description} onClose={onClose} footer={footer}>{children}</SheetContent>
  </section>, slot)
}

function SheetContent({ titleId, descriptionId, title, description, onClose, footer, children }: { titleId: string; descriptionId: string; title: string; description?: ReactNode; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
  return <>
    <span className="sheet-handle" aria-hidden="true"/>
    <header className="sheet-header">
      <div className="sheet-heading"><h2 id={titleId}>{title}</h2>{description && <p id={descriptionId} className="sheet-description">{description}</p>}</div>
      <button type="button" className="sheet-close" aria-label="Close" onClick={onClose}><X aria-hidden="true"/></button>
    </header>
    <div className="sheet-body">{children}</div>
    {footer && <div className="sheet-footer">{footer}</div>}
  </>
}

/** The modal sheet: centred on desktop (or at the right edge, `edge`), a bottom sheet on phones. */
function ModalSheet({ title, onClose, children, footer, size = 'md', returnFocusTo, className = '', description, dismissOnScrim = false, edge = false }: SheetProps & { edge?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const titleId = useId(), descriptionId = useId()
  useLayoutEffect(() => {
    const dialog = ref.current!
    // Development runs this twice; the second time focus is already inside the sheet, so the first opener stands.
    const focused = document.activeElement as HTMLElement | null
    if (!focused || !dialog.contains(focused)) opener.current = focused
    if (scrollLocks++ === 0) { savedOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden' }
    const background: { element: Element; inert: boolean }[] = []
    for (let branch: Element = dialog; branch.parentElement; branch = branch.parentElement) {
      background.push(...[...branch.parentElement.children].filter(element => element !== branch)
        .map(element => ({ element, inert: element.hasAttribute('inert') })))
      if (branch.parentElement === document.body) break
    }
    background.forEach(({ element }) => element.setAttribute('inert', ''))
    // Focus that leaves for another modal (a confirm opened over this sheet) is that modal's to keep.
    const keepFocus = (event: FocusEvent) => {
      if (!(event.target instanceof Node) || dialog.contains(event.target)) return
      if (event.target instanceof Element && event.target.closest('[aria-modal="true"]')) return
      firstStop(dialog).focus()
    }
    document.addEventListener('focusin', keepFocus)
    const preferred = dialog.querySelector<HTMLElement>('[data-autofocus]')
    ;(preferred && !(onTouchScreen() && isEntryField(preferred)) ? preferred : firstStop(dialog)).focus()
    const foldBack = growFrom(opener.current, overlay.current!, dialog)
    return () => {
      foldBack()
      document.removeEventListener('focusin', keepFocus)
      background.forEach(({ element, inert }) => { if (!inert) element.removeAttribute('inert') })
      if (--scrollLocks === 0) document.body.style.overflow = savedOverflow
      const previous = opener.current
      // A closed menu leaves its item connected but hidden; fall back to returnFocusTo then.
      const inClosedDetails = (element: HTMLElement) => { const details = element.closest('details:not([open])'); return !!details && !details.querySelector(':scope > summary')?.contains(element) }
      const visible = (element: HTMLElement | null) => !!element?.isConnected && element !== document.body && !inClosedDetails(element) && (element.checkVisibility?.() ?? true)
      const own = visible(previous) ? previous : returnFocusTo?.()
      closedTargets.set(dialog, own)
      // Opened from inside a sheet that is closing too: go where that sheet sends focus.
      const from = previous?.closest('.sheet')
      const target = from && closedTargets.has(from) ? closedTargets.get(from) : own
      // Another modal still holds focus: leave it; it restores focus when it closes.
      const active = document.activeElement
      if (active instanceof Element && !dialog.contains(active) && active.closest('[aria-modal="true"]')) return
      if (target?.isConnected) target.focus({ preventScroll: true })
    }
    // Runs once per open; returnFocusTo is the one passed when the sheet opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // iOS shrinks only the visual viewport for the keyboard, and pans it to show the field. The overlay pads the sheet into
  // the visual viewport (Sheet.css reads the variables; the overlay's own height is the layout viewport, which iOS
  // sometimes shrinks too), and the focused field is kept in view inside the sheet.
  useLayoutEffect(() => {
    const viewport = window.visualViewport, element = overlay.current
    if (!viewport || !element) return
    let timer: number | undefined
    const sync = () => {
      element.style.setProperty('--sheet-viewport-top', `${viewport.offsetTop}px`)
      element.style.setProperty('--sheet-viewport-height', `${viewport.height}px`)
      element.style.setProperty('--sheet-viewport-bottom', `${Math.max(0, element.clientHeight - viewport.offsetTop - viewport.height)}px`)
      const field = document.activeElement, keyboard = keyboardUp(field) && !!ref.current?.contains(field)
      element.toggleAttribute('data-keyboard', keyboard)
      const body = ref.current?.querySelector('.sheet-body')
      if (!keyboard || !body?.contains(field)) return
      const box = field!.getBoundingClientRect(), visible = body.getBoundingClientRect()
      if (box.top < visible.top || box.bottom > visible.bottom) field!.scrollIntoView({ block: 'center' })
    }
    // Focus moving between fields fires focusout then focusin: settle once both have run.
    const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(sync) }
    sync()
    viewport.addEventListener('resize', sync)
    viewport.addEventListener('scroll', sync)
    window.addEventListener('resize', sync)
    element.addEventListener('focusin', soon)
    element.addEventListener('focusout', soon)
    return () => {
      window.clearTimeout(timer)
      viewport.removeEventListener('resize', sync); viewport.removeEventListener('scroll', sync); window.removeEventListener('resize', sync)
      element.removeEventListener('focusin', soon); element.removeEventListener('focusout', soon)
    }
  }, [])
  // The same commit can remove what focus went back to (an item removed from its own editor). Once the DOM has
  // settled, lost focus falls back to returnFocusTo.
  useEffect(() => () => {
    if (document.activeElement && document.activeElement !== document.body) return
    const fallback = returnFocusTo?.()
    if (fallback?.isConnected) fallback.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return createPortal(<div ref={overlay} className="sheet-overlay" data-placement={edge ? 'edge' : undefined} onMouseDown={dismissOnScrim ? event => { if (event.target === event.currentTarget) onClose() } : undefined}>
    <section ref={ref} className={`sheet ${className}`.trim()} data-size={size} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() }
        if (event.key !== 'Tab') return
        const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')]
        const first = controls[0], last = controls.at(-1)
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }}>
      <SheetContent titleId={titleId} descriptionId={descriptionId} title={title} description={description} onClose={onClose} footer={footer}>{children}</SheetContent>
    </section>
  </div>, document.getElementById('root') ?? document.body)
}
