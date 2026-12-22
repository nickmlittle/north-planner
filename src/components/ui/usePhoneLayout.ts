import { useMobilePresentation } from './useMobilePresentation'

/** On a screen known to be a phone. Where the width can't be read (jsdom included), a page shows everything it has. */
export function usePhoneLayout() {
  return useMobilePresentation() && typeof window.matchMedia === 'function'
}
