/** The same choices every time for one seed. */
export function chooser(seed: number) {
  let state = seed * 7919 % 2147483647 || 1
  const below = (most: number) => { state = state * 48271 % 2147483647; return Math.floor(state / 2147483647 * most) }
  return { below, chance: (percent: number) => below(100) < percent, pick: <T>(from: readonly T[]) => from[below(from.length)]! }
}
