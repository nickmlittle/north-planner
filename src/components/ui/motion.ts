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

/** Towards the opener's centre, scaled evenly so the sheet's text is never squashed. */
const between = (from: DOMRect, to: DOMRect) => `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${Math.min(0.9, Math.max(0.6, from.width / to.width))})`

/**
 * A sheet grows out of what opened it, and folds back into it. Returns the fold, to call as the sheet closes: it plays
 * on an inert copy, so closing, focus and saving don't wait for it.
 */
export function growFrom(origin: HTMLElement | null, overlay: HTMLElement, sheet: HTMLElement): () => void {
  const box = () => origin?.isConnected && origin !== document.body ? origin.getBoundingClientRect() : undefined
  const from = box()
  if (!motionAllowed() || !from?.width || !from.height) return () => {}
  sheet.animate([{ transform: between(from, sheet.getBoundingClientRect()), opacity: 0.3 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: EASE })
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
    const parent = overlay.parentElement, end = between(back, sheet.getBoundingClientRect())
    queueMicrotask(() => {
      // Still there: the effect only re-ran, and nothing is closing.
      if (overlay.isConnected) return
      parent?.append(ghost)
      ghost.animate([{}, { backgroundColor: 'transparent' }], { duration: 300, fill: 'forwards' })
      copy.animate([{ transform: 'none', opacity: 1 }, { transform: end, opacity: 0 }], { duration: 300, easing: EASE, fill: 'forwards' })
        .finished.finally(() => ghost.remove())
    })
  }
}
