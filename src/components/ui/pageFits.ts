import { useEffect } from 'react'

/** True when the whole page is on screen, so there is nothing to scroll. */
export const pageFits = (pageHeight: number, screenHeight: number) => pageHeight <= screenHeight + 1

/** Marks `<html data-page-fits>` while the page fits the screen. The phone styles use it to stop the browser
 *  dragging a page that has nowhere to go; a longer page keeps its bounce, as iPhone apps do. */
export function usePageFits() {
  useEffect(() => {
    const root = document.documentElement
    const measure = () => root.toggleAttribute('data-page-fits', pageFits(root.scrollHeight, window.innerHeight))
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(document.body)
    window.addEventListener('resize', measure)
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); root.removeAttribute('data-page-fits') }
  }, [])
}
