import { useSyncExternalStore } from 'react'
import { NO_PANEL_QUERY } from '../../breakpoints'

const subscribe = (callback: () => void) => { const media = window.matchMedia?.(NO_PANEL_QUERY); media?.addEventListener('change', callback); return () => media?.removeEventListener('change', callback) }
const getSnapshot = () => !!window.matchMedia && !window.matchMedia(NO_PANEL_QUERY).matches

/** Whether a page has room for its side panel (two columns, from 1,180px). */
export function useSidePanel() {
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
