import { useEffect, useLayoutEffect, useRef, type MouseEvent } from 'react'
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

/** How far a finger strays between the two taps of a double tap; the next row's button is further away. */
const SAME_PLACE_PX = 32

type Press = { at: number; row: Element; x: number; y: number; /** False for the keyboard, which has no place. */ pointer: boolean }

/**
 * One deliberate press records one thing, on a list whose rows can be pressed quickly one after another. A press is
 * ignored within half a second of one that recorded something, on the same row or in the same place (rows move as they're
 * ticked), and of the list appearing or changing by itself (`shown`), when it was aimed at what was there before.
 */
export function useOnePress(shown: string) {
  const aimed = useRef<Press>(undefined)
  const recorded = useRef<Press>(undefined)
  const own = useRef(false)
  const last = useRef<string>(undefined)
  const since = useRef(0)
  useLayoutEffect(() => {
    if (last.current === shown) return
    last.current = shown
    if (!own.current) since.current = performance.now()
  }, [shown])
  const onClickCapture = (event: MouseEvent) => {
    const button = (event.target as Element).closest('button')
    // Close records nothing, so it always works.
    if (!button || button.closest('.funnel-top')) return
    const press: Press = { at: performance.now(), row: button.closest('.step') ?? button, x: event.clientX, y: event.clientY, pointer: event.detail > 0 }
    const before = recorded.current
    const again = before && press.at - before.at < DOUBLE_TAP_MS && (press.row === before.row || press.pointer && before.pointer && Math.hypot(press.x - before.x, press.y - before.y) < SAME_PLACE_PX)
    if (again || press.at - since.current < DOUBLE_TAP_MS) event.stopPropagation()
    else aimed.current = press
  }
  /** Makes the change on screen at once, and returns the row that was pressed. */
  const record = (change: () => void) => {
    recorded.current = aimed.current
    own.current = true
    flushSync(change)
    own.current = false
    return aimed.current?.row
  }
  return { onClickCapture, record }
}
