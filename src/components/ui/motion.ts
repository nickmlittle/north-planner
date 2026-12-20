import { useEffect, useRef, useState } from 'react'

export const EASE = 'cubic-bezier(.2,.8,.2,1)'

/** Off with reduced motion, and where the browser (or a test) can't animate. */
export const motionAllowed = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  && typeof Element.prototype.animate === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches

const AMOUNT = /£([\d,]+(?:\.\d\d)?)/

/** A figure such as "£210.00 left" that counts to its new amount when it changes. The first one shows as it is. */
export function useCounted(figure: string) {
  const [shown, setShown] = useState<string>()
  const last = useRef(figure)
  useEffect(() => {
    const from = AMOUNT.exec(last.current)?.[1], to = AMOUNT.exec(figure)?.[1]
    last.current = figure
    if (!from || !to || from === to || !motionAllowed()) return
    const a = Number(from.replaceAll(',', '')), b = Number(to.replaceAll(',', ''))
    const places = to.includes('.') ? 2 : 0
    const start = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - start) / 800)
      const value = (a + (b - a) * (1 - (1 - t) ** 3)).toLocaleString('en-GB', { minimumFractionDigits: places, maximumFractionDigits: places })
      setShown(t < 1 ? figure.replace(AMOUNT, `£${value}`) : undefined)
      if (t < 1) frame = requestAnimationFrame(tick)
    })
    return () => { cancelAnimationFrame(frame); setShown(undefined) }
  }, [figure])
  return shown ?? figure
}

/** The sheet as a box the opener's size, over the opener: a solid surface the whole way, so nothing shows through it. */
const over = (from: DOMRect, to: DOMRect) => {
  const x = Math.max(0, (to.width - from.width) / 2), y = Math.max(0, (to.height - from.height) / 2)
  return { transform: `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px)`, clipPath: `inset(${y}px ${x}px round 8px)` }
}
const whole = { transform: 'none', clipPath: 'inset(0px 0px round 8px)' }

/**
 * A sheet grows out of what opened it, and folds back into it. Returns the fold, to call as the sheet closes: it plays
 * on an inert copy, so closing, focus and saving don't wait for it.
 */
export function growFrom(origin: HTMLElement | null, overlay: HTMLElement, sheet: HTMLElement): () => void {
  const box = () => origin?.isConnected && origin !== document.body ? origin.getBoundingClientRect() : undefined
  const from = box()
  if (!motionAllowed() || !from?.width || !from.height) return () => {}
  sheet.animate([over(from, sheet.getBoundingClientRect()), whole], { duration: 360, easing: EASE })
  for (const part of sheet.children) part.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], { duration: 360 })
  overlay.animate([{ backgroundColor: 'transparent' }, {}], { duration: 300 })
  return () => {
    const back = box()
    if (!back?.width) return
    const ghost = overlay.cloneNode(true) as HTMLElement
    ghost.setAttribute('inert', '')
    ghost.setAttribute('aria-hidden', 'true')
    ghost.style.pointerEvents = 'none'
    ghost.querySelectorAll('[id], [name], [role]').forEach(node => { node.removeAttribute('id'); node.removeAttribute('name'); node.removeAttribute('role') })
    const copy = ghost.firstElementChild as HTMLElement
    copy.removeAttribute('role')
    copy.style.animation = 'none'
    const parent = overlay.parentElement, end = over(back, sheet.getBoundingClientRect())
    queueMicrotask(() => {
      // Still there: the effect only re-ran, and nothing is closing.
      if (overlay.isConnected) return
      parent?.append(ghost)
      // The words go first, then the empty surface shrinks away.
      for (const part of copy.children) part.animate([{ opacity: 1 }, { opacity: 0, offset: 0.25 }, { opacity: 0 }], { duration: 280, fill: 'forwards' })
      ghost.animate([{}, { backgroundColor: 'transparent' }], { duration: 280, fill: 'forwards' })
      copy.animate([{ ...whole, opacity: 1 }, { opacity: 1, offset: 0.7 }, { ...end, opacity: 0 }], { duration: 280, easing: EASE, fill: 'forwards' })
        .finished.finally(() => ghost.remove())
    })
  }
}
