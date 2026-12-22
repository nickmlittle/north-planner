import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react'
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
/** ...for the next page to take to its heading, as it does when Home opens it. From a link or a reload, focus stays where it is. */
export const useParkedFocus = () => useEffect(() => { if (window.document.activeElement?.id === 'content') startAtTop() }, [])

/**
 * For a page that can turn to something else with its button in the same place: false in the half second after `shown`
 * changes, whoever changed it, while a press can only be meant for what was there before.
 */
export function useSettled(shown: string, opening = false): () => boolean {
  const last = useRef<string>(undefined)
  const since = useRef(-Infinity)
  useEffect(() => {
    if (last.current === shown) return
    if (opening || last.current !== undefined) since.current = performance.now()
    last.current = shown
  }, [shown, opening])
  return () => performance.now() - since.current >= DOUBLE_TAP_MS
}

/**
 * A new screen, each time `shown` changes: focus goes to its heading and the page to its top, but not on opening. Its
 * buttons can sit where the last screen's did (a sent move has no Copy, so Undo moves up under Sent it), so each asks
 * `settled` first: false while a press can only be a double tap.
 */
export function useScreenChange(shown: string): () => boolean {
  const settled = useSettled(shown, true)
  const last = useRef<string>(undefined)
  useEffect(() => {
    if (last.current === shown) return
    const opening = last.current === undefined
    last.current = shown
    if (opening) return
    startAtTop()
  }, [shown])
  return settled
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
/** The list's main button, which records every move shown. */
const MAIN = 'main'
/** How far down the screen it's laid out, wherever an entrance animation has it for now. */
function topOf(element: HTMLElement) {
  let top = 0
  for (let at: Element | null = element; at instanceof HTMLElement; at = at.offsetParent) top += at.offsetTop
  for (let parent = element.parentElement; parent; parent = parent.parentElement) top -= parent.scrollTop
  return top
}
const topsNow = () => {
  const tops = new Map(stepsNow().map(step => [step.dataset.step!, topOf(step)]))
  const main = window.document.querySelector<HTMLElement>('.funnel-actions button')
  return main ? tops.set(MAIN, topOf(main)) : tops
}
/** A page can take this long to settle after a resize. */
const RESIZING_MS = 100

/** Keeps what the rows were and where, to tell what someone else changed and what moved. See `useOthersChanges`. */
function watchOthers() {
  /** This person is doing it: a press of theirs, or what `own` makes. */
  let mine = false
  let resized = -Infinity
  let seen: { view: string; states: Map<string, string> } | undefined
  let tops: Map<string, number> | undefined
  /** When someone else last changed each row, changed any of them, and when each last moved. */
  const changed = new Map<string, number>(), moved = new Map<string, number>()
  let any = -Infinity
  /** The rows they changed in what has just been drawn. */
  let latest: readonly string[] = []
  const recent = (time = -Infinity) => performance.now() - time < DOUBLE_TAP_MS

  const look = () => {
    const now = performance.now(), before = tops
    tops = topsNow()
    if (!before || mine || now - resized < RESIZING_MS) return
    for (const [id, top] of tops) if (Math.abs(top - (before.get(id) ?? Infinity)) >= 1) moved.set(id, now)
  }
  const drawn = (rows: readonly Row[], view: string) => {
    const before = seen
    seen = { view, states: new Map(rows.map(row => [row.id, row.state])) }
    latest = []
    if (before?.view !== view) tops = undefined
    look()
    if (!before || before.view !== view || mine) return
    latest = rows.filter(row => before.states.get(row.id) !== row.state).map(row => row.id)
    if (!latest.length && before.states.size === rows.length) return
    any = performance.now()
    for (const id of latest) changed.set(id, any)
  }
  /** Sees what moves the rows without drawing them: a banner above, a late font, a scroll. */
  const start = () => {
    let timer: number | undefined
    const pressed = () => { mine = true; window.clearTimeout(timer); timer = window.setTimeout(settle) }
    // What the press changed is drawn now, so whatever comes next isn't its doing.
    const settle = () => { window.clearTimeout(timer); flushSync(() => {}); look(); mine = false }
    const scrolled = () => { tops = topsNow() }
    const sized = () => { resized = performance.now(); tops = topsNow() }
    const observer = new MutationObserver(look)
    observer.observe(window.document.body, { subtree: true, childList: true, characterData: true, attributes: true })
    const { fonts } = window.document
    fonts?.addEventListener('loadingdone', look)
    window.addEventListener('click', pressed, true)
    window.addEventListener('click', settle)
    window.addEventListener('scroll', scrolled, { capture: true, passive: true })
    window.addEventListener('resize', sized)
    return () => {
      window.clearTimeout(timer)
      mine = false
      observer.disconnect()
      fonts?.removeEventListener('loadingdone', look)
      window.removeEventListener('click', pressed, true)
      window.removeEventListener('click', settle)
      window.removeEventListener('scroll', scrolled, true)
      window.removeEventListener('resize', sized)
    }
  }
  return {
    start, drawn,
    latest: () => latest,
    /** Whether a press on this button has to wait. Copy records nothing, so it never does. */
    waits(button: Element, pointer: boolean) {
      const main = !!button.closest('.funnel-actions')
      const id = button.closest('.step__actions') ? undefined : main ? MAIN : idOf(button)
      return !!id && (recent(main ? any : changed.get(id)) || pointer && recent(moved.get(id)))
    },
    /** Makes the change on screen at once. */
    own(change: () => void) {
      const before = mine
      mine = true
      flushSync(change)
      mine = before
    },
  }
}

/**
 * Something else can change the page just as a move is pressed. For half a second after:
 * - a press on a row someone else changed waits, as Sent it can have turned into Undo;
 * - so does a tap on a row that has moved, whatever moved it, as it was meant for what was there before. The keyboard
 *   has no place, so it still works there.
 * What this person does holds nothing up: a press, a scroll, a resize, or a change made with `own`, which is for one that
 * comes later than its press. Another `view` is another list, not a change to this one.
 */
export function useOthersChanges(rows: readonly Row[], view = '') {
  const [others] = useState(watchOthers)
  useLayoutEffect(() => others.drawn(rows, view))
  useLayoutEffect(() => others.start(), [others])
  return others
}

/**
 * One deliberate press records one thing, on a list whose rows can be pressed quickly one after another. A press is
 * ignored in the half second after:
 * - one that recorded something, on the same row or in the same place;
 * - the list opened;
 * - someone else's change to that row, or, for the main button, to any row;
 * - anything but this person moving it, if it's a tap.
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
    if (was?.id && !was.button.isConnected && window.document.activeElement === window.document.body && others.latest().includes(was.id)) focusStep(stepOf(was.id))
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
    if (before && recent(before.at) && (press.row === before.row || samePlace()) || recent(opened.current) || others.waits(button, press.pointer)) event.stopPropagation()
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
  return { guard: { onClickCapture, onKeyDownCapture, onFocusCapture, onBlurCapture }, record, own: others.own }
}

/**
 * A row whose plan changed while it was open asks for the rest as soon as it's sent, with Sent it still under the finger.
 * A second press on it in the half second after is the tail of a double tap, not another send. `useOnePress` and
 * `useScreenChange` see to this themselves.
 */
export function useAskedAgain() {
  const last = useRef<{ id: string; at: number }>(undefined)
  return {
    sent: (id: string) => { last.current = { id, at: performance.now() } },
    /** Undo in between: Sent it is meant again. */
    undone: () => { last.current = undefined },
    /** Whether a press to send this one has to be ignored. */
    tail: (id: string) => last.current?.id === id && performance.now() - last.current.at < DOUBLE_TAP_MS,
  }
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
