/** Goes to the first of these that isn't answered: to the choice itself, which reads out what to do. */
export function goToAsk(keys: readonly string[]) {
  const ask = [...window.document.querySelectorAll<HTMLElement>('[data-ask]')].find(row => keys.includes(row.dataset.ask!))
  ask?.scrollIntoView?.({ block: 'center' })
  ;(ask?.querySelector<HTMLElement>('input:checked') ?? ask?.querySelector('input'))?.focus({ preventScroll: true })
}
