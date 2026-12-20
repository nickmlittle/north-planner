/** Where focus goes back to for a pot on Home: its row, or the "All … pots" button it sits behind. */
export const potFocusTarget = (potId: string) => document.querySelector<HTMLElement>(`[data-pot="${potId}"] button, [data-hides~="${potId}"]`)
