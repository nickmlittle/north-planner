import { useEffect, useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { flushSync } from 'react-dom'

/** How soon after a screen appears a press on one of its buttons is the tail of a double tap on the one before. */
const DOUBLE_TAP_MS = 500

/** A new screen in Do my transfers: focus on its heading, and the page at its top. */
export function startAtTop() {
  window.document.querySelector<HTMLElement>('.funnel-body h1')?.focus({ preventScroll: true })
  // The document scrolls on a phone, and the page itself from 768px.
  for (const scroller of [window.document.documentElement, window.document.querySelector('.funnel-page')]) if (scroller) scroller.scrollTop = 0
}

/** Going on to the joint pot moves replaces this page. Its button goes, so focus waits on the page around it... */
export const parkFocus = () => window.document.getElementById('content')?.focus({ preventScroll: true })
/** ...for the next page to take to its heading. Opened any other way, focus stays where it is. */
export const useParkedFocus = () => useEffect(() => { if (window.document.activeElement?.id === 'content') startAtTop() }, [])

/**
 * A new screen, each time `shown` changes: focus goes to its heading and the page to its top, but not on opening. Its
 * buttons can sit where the last screen's did (a sent move has no Copy, so Undo moves up under Sent it), so each asks
 * `settled` first: false while a press can only be a double tap.
 */
export function useScreenChange(shown: string): () => boolean {
  const last = useRef<string>(undefined)
  const since = useRef(0)
  useEffect(() => {
    if (last.current === shown) return
    const opening = last.current === undefined
    last.current = shown
    since.current = performance.now()
    if (opening) return
    startAtTop()
  }, [shown])
  return () => performance.now() - since.current >= DOUBLE_TAP_MS
}

/**
 * Two taps this close are one double tap, wherever the second lands. Ticking a one-line row leaves the next row's button
 * about 48px down and its edge at least 4px clear, so going down the list is always further than this.
 */
const SAME_PLACE_PX = 10
/** A long row folding away can bring another button under the finger, so there the second tap may stray further. */
const MOVED_UNDER_PX = 24

type Press = { at: number; row: Element; x: number; y: number; /** False for the keyboard, which has no place. */ pointer: boolean }

/**
 * One deliberate press records one thing, on a list whose rows (`.step`, one for each of `rows`, in order) can be pressed
 * quickly one after another. A press is ignored in the half second after:
 * - one that recorded something, on the same row or in the same place;
 * - the list opened;
 * - someone else changed that row, which can turn Sent it into Undo, or, for the main button, any row.
 * Close and Copy record nothing, so they always work. Focus on a button someone else's change replaces goes to the new one.
 */
export function useOnePress(rows: readonly { id: string; state: string }[]) {
  const aimed = useRef<Press>(undefined)
  const recorded = useRef<Press>(undefined)
  const own = useRef(false)
  const opened = useRef(0)
  const states = useRef<Map<string, string>>(undefined)
  /** When someone else last changed each row, and any of them. */
  const changed = useRef(new Map<string, number>())
  const anyChanged = useRef(-Infinity)
  const focused = useRef<{ button: Element; id?: string }>(undefined)
  const steps = () => [...window.document.querySelectorAll('.funnel-list .step')]
  const idOf = (element: Element) => { const step = element.closest('.step'); return step ? rows[steps().indexOf(step)]?.id : undefined }

  useLayoutEffect(() => {
    const now = performance.now(), before = states.current
    states.current = new Map(rows.map(row => [row.id, row.state]))
    if (!before) { opened.current = now; return }
    if (own.current) return
    const others = rows.filter(row => before.get(row.id) !== row.state)
    for (const row of others) changed.current.set(row.id, now)
    if (others.length || before.size !== rows.length) anyChanged.current = now
    const was = focused.current
    if (was?.id && !was.button.isConnected && window.document.activeElement === window.document.body && others.some(row => row.id === was.id)) focusStep(steps()[rows.findIndex(row => row.id === was.id)])
  })

  const onClickCapture = (event: MouseEvent) => {
    const button = (event.target as Element).closest('button')
    if (!button || button.closest('.funnel-top, .step__actions')) return
    const press: Press = { at: performance.now(), row: button.closest('.step') ?? button, x: event.clientX, y: event.clientY, pointer: event.detail > 0 }
    const recent = (time: number) => press.at - time < DOUBLE_TAP_MS
    const before = recorded.current
    const samePlace = () => {
      if (!before || !press.pointer || !before.pointer) return false
      const strayed = Math.hypot(press.x - before.x, press.y - before.y), box = button.getBoundingClientRect()
      const movedUnder = before.x >= box.left && before.x <= box.right && before.y >= box.top && before.y <= box.bottom
      return strayed <= SAME_PLACE_PX || movedUnder && strayed <= MOVED_UNDER_PX
    }
    const id = idOf(button)
    const byOthers = id ? changed.current.get(id) ?? -Infinity : button.closest('.funnel-actions') ? anyChanged.current : -Infinity
    if (before && recent(before.at) && (press.row === before.row || samePlace()) || recent(opened.current) || recent(byOthers)) event.stopPropagation()
    else aimed.current = press
  }
  // Holding Enter would press the button that takes the pressed one's place, over and over.
  const onKeyDownCapture = (event: KeyboardEvent) => { if (event.repeat && event.key === 'Enter') event.preventDefault() }
  const onFocusCapture = (event: FocusEvent) => { focused.current = { button: event.target, id: idOf(event.target) } }
  // React sends no blur for a button it takes away, so this is someone leaving it.
  const onBlurCapture = () => { focused.current = undefined }
  /** Makes the change on screen at once, and returns the row that was pressed. */
  const record = (change: () => void) => {
    recorded.current = aimed.current
    own.current = true
    flushSync(change)
    own.current = false
    return aimed.current?.row
  }
  return { guard: { onClickCapture, onKeyDownCapture, onFocusCapture, onBlurCapture }, record }
}

/** The button that took the pressed one's place: Undo for Sent it, and back. */
export const focusStep = (row: Element | undefined) => row?.querySelector<HTMLElement>('.step__sent, .step__undo')?.focus({ preventScroll: true })

/**
 * Keeps the heading where it opened. The screen is centred, so without this every row ticked would move it and the rows
 * under the finger. A new width, or a new height on a desktop, is centred again. Not while `on` is false: another screen
 * is showing, centred as usual.
 */
export function useHeldHeading(on: boolean) {
  useLayoutEffect(() => {
    if (!on) return
    const page = window.document.querySelector<HTMLElement>('.funnel-page')
    const body = page?.querySelector('.funnel-body'), first = body?.firstElementChild
    if (!page || !body || !first) return
    const hold = () => {
      page.classList.remove('is-held')
      page.style.setProperty('--held-top', `${first.getBoundingClientRect().top - body.getBoundingClientRect().top}px`)
      page.classList.add('is-held')
    }
    let width = window.innerWidth
    // A phone's height changes as its toolbar comes and goes, which isn't a reason to move.
    const resized = () => { if (window.innerWidth !== width || width >= 768) { width = window.innerWidth; hold() } }
    hold()
    let gone = false
    // The text can wrap differently once its font is in.
    void window.document.fonts?.ready.then(() => { if (!gone) hold() })
    window.addEventListener('resize', resized)
    return () => { gone = true; window.removeEventListener('resize', resized); page.classList.remove('is-held') }
  }, [on])
}
