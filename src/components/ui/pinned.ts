/** For a sticky row that's pinned now, the scroll position where it only just pins, so what follows it starts directly under it.
 *  Undefined while it's still in its own place, or doesn't pin at all. */
export function pinnedFrom(row: HTMLElement): number | undefined {
  const style = getComputedStyle(row)
  if (style.position !== 'sticky' || window.scrollY <= 0) return undefined
  const top = parseFloat(style.top) || 0
  if (row.getBoundingClientRect().top > top + 1) return undefined
  row.style.position = 'static'
  const natural = row.getBoundingClientRect().top + window.scrollY - top
  row.style.position = ''
  return natural
}
