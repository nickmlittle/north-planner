export function formatGBP(value: number): string {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(value)
}

const wholeGBP = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 })
export function formatGBPWhole(value: number): string {
  return `£${wholeGBP.format(value)}`
}

/** Available minus planned, in the app's one wording: "£X over", "£X unassigned" or "Balanced". "Left" is only ever a pot's Left (D5). */
export function balanceLabel(balancePence: number): string {
  if (balancePence === 0) return 'Balanced'
  return `${formatGBP(Math.abs(balancePence) / 100)} ${balancePence < 0 ? 'over' : 'unassigned'}`
}
