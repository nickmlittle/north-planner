import { formatGBPWhole } from '../../formatting/money'

/** What a trend chart's end labels are drawn from, in pence: as TrendChart's own props. */
export type TrendEnds = { estimate?: number | undefined; comparison: number[]; comparisonLabel?: string | undefined; plan: number; length: number }

const whole = (pence: number) => formatGBPWhole(pence / 100)

/** A chart's end labels: where it's heading, the comparison's end and the plan. */
export function trendEndLabels({ estimate, comparison, comparisonLabel, plan, length }: TrendEnds) {
  const compEnd = comparison[Math.min(length, comparison.length - 1)] ?? 0
  return [
    ...estimate !== undefined ? [{ value: estimate, text: `about ${whole(estimate)}`, strong: true }] : [],
    ...comparisonLabel ? [{ value: compEnd, text: `${comparisonLabel} ${whole(compEnd)}`, strong: false }] : [],
    { value: plan, text: `plan ${whole(plan)}`, strong: false },
  ]
}

/** The end labels' text, for charts drawn side by side to share one gutter (TrendChart's `alignWith`). */
export const trendEndTexts = (ends: TrendEnds) => trendEndLabels(ends).map(end => end.text)
