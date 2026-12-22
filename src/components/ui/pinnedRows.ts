import { useEffect } from 'react'

/** A pinned row has the page under it once the page has moved and the row has reached the place it pins at. */
export const rowIsStuck = (scrollY: number, rowTop: number, pinsAt: number) => scrollY > 0 && rowTop <= pinsAt + 1

/** How far the page has moved off the top, from 0 to 1 over its first 24px: what leaves under the title row fades by it. */
export const pageLift = (scrollY: number) => Math.min(1, Math.max(0, scrollY / 24))

/** Marks each pinned row that has the page under it (`data-stuck`), so the lowest one draws the pinned area's edge, and
 *  keeps `--page-lift` on the root. */
export function usePinnedRows(phone: boolean) {
  useEffect(() => {
    if (!phone) return
    let frame = 0
    const root = document.documentElement
    const update = () => {
      frame = 0
      root.style.setProperty('--page-lift', String(pageLift(window.scrollY)))
      for (const row of document.querySelectorAll<HTMLElement>('.section-tabs,.page-find')) {
        const style = getComputedStyle(row)
        row.toggleAttribute('data-stuck', style.position === 'sticky' && row.getClientRects().length > 0 && rowIsStuck(window.scrollY, row.getBoundingClientRect().top, parseFloat(style.top) || 0))
      }
    }
    const queue = () => { frame ||= requestAnimationFrame(update) }
    queue()
    window.addEventListener('scroll', queue, { passive: true })
    window.addEventListener('resize', queue)
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', queue); window.removeEventListener('resize', queue); root.style.removeProperty('--page-lift') }
  }, [phone])
}
