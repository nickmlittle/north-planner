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

type Row = { id: string; state: string }
/** The moves on screen (`MoveStep`'s `stepId`). */
const stepsNow = () => [...window.document.querySelectorAll<HTMLElement>('[data-step]')]
const stepOf = (id: string) => stepsNow().find(step => step.dataset.step === id)
const idOf = (element: Element) => element.closest<HTMLElement>('[data-step]')?.dataset.step
/** Where it is on the page, however far that has scrolled. */
function topOf(element: Element) {
  let top = element.getBoundingClientRect().top
  for (let parent = element.parentElement; parent; parent = parent.parentElement) top += parent.scrollTop
  return top
}

/**
 * Someone else's change can land just as a move is pressed. For half a second after it:
 * - a press on a row they changed waits, as Sent it can have turned into Undo;
 * - so does a tap on a row that moved because of it, as it was meant for what was there before. The keyboard has no
 *   place, so it still works there.
 * `own` makes a change of this person's, which holds nothing up. Another `view` is another list, not a change to this one.
 */
export function useOthersChanges(rows: readonly Row[], view = '') {
  const mine = useRef(false)
  const last = useRef<{ view: string; states: Map<string, string>; tops: Map<string, number> }>(undefined)
  /** When someone else last changed each row, moved each, and changed any of them. */
  const changed = useRef(new Map<string, number>())
  const moved = useRef(new Map<string, number>())
  const any = useRef(-Infinity)
  /** The rows they changed in what has just been drawn. */
  const latest = useRef<readonly string[]>([])

  useLayoutEffect(() => {
    const now = performance.now(), before = last.current
    const tops = new Map(stepsNow().map(step => [step.dataset.step!, topOf(step)]))
    last.current = { view, states: new Map(rows.map(row => [row.id, row.state])), tops }
    latest.current = []
    if (!before || before.view !== view || mine.current) return
    latest.current = rows.filter(row => before.states.get(row.id) !== row.state).map(row => row.id)
    if (!latest.current.length && before.states.size === rows.length) return
    any.current = now
    for (const id of latest.current) changed.current.set(id, now)
    for (const [id, top] of tops) if (Math.abs(top - (before.tops.get(id) ?? top)) >= 1) moved.current.set(id, now)
  })

  const recent = (time = -Infinity) => performance.now() - time < DOUBLE_TAP_MS
  return {
    latest,
    anyRecent: () => recent(any.current),
    /** Whether a press on this button has to wait. Copy records nothing, so it never does. */
    waits(button: Element, pointer: boolean) {
      const id = button.closest('.step__actions') ? undefined : idOf(button)
      return !!id && (recent(changed.current.get(id)) || pointer && recent(moved.current.get(id)))
    },
    /** Makes the change on screen at once. */
    own(change: () => void) {
      mine.current = true
      flushSync(change)
      mine.current = false
    },
  }
}

/**
 * One deliberate press records one thing, on a list whose rows can be pressed quickly one after another. A press is
 * ignored in the half second after:
 * - one that recorded something, on the same row or in the same place;
 * - the list opened;
 * - someone else's change to that row, or that moved it, or, for the main button, to any row.
 * Close and Copy record nothing, so they always work. Focus on a button someone else's change replaces goes to the new one.
 */
export function useOnePress(rows: readonly Row[]) {
  const aimed = useRef<Press>(undefined)
  const recorded = useRef<Press>(undefined)
  const opened = useRef(0)
  const others = useOthersChanges(rows)
  const focused = useRef<{ button: Element; id?: string }>(undefined)

  useLayoutEffect(() => { opened.current = performance.now() }, [])
  useLayoutEffect(() => {
    const was = focused.current
    if (was?.id && !was.button.isConnected && window.document.activeElement === window.document.body && others.latest.current.includes(was.id)) focusStep(stepOf(was.id))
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
    const byOthers = others.waits(button, press.pointer) || !!button.closest('.funnel-actions') && others.anyRecent()
    if (before && recent(before.at) && (press.row === before.row || samePlace()) || recent(opened.current) || byOthers) event.stopPropagation()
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
    others.own(change)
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
