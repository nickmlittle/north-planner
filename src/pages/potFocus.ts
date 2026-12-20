/** jsdom has no `CSS.escape`. */
const escaped = (value: string) => globalThis.CSS?.escape?.(value) ?? value.replace(/["\\]/g, '\\$&')

/** Where focus goes back to for a pot on Home: its row, or the "All … pots" button it sits behind. */
export const potFocusTarget = (potId: string) => document.querySelector<HTMLElement>(`[data-pot="${escaped(potId)}"] button, [data-hides~="${escaped(potId)}"]`)
