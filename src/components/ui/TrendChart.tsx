import { useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { formatGBP, formatGBPWhole } from '../../formatting/money'
import './TrendChart.css'

type Props = {
  /** The month's running total in pence by day: index d is the end of day d, up to the recorded day. Empty when nothing is recorded. */
  running: number[]
  /** The comparison's running total in pence, index 0 to `length`: the usual month, one sorted month, or the plan's even pace. */
  comparison: number[]
  /** Where the month is heading, in pence. Drawn only when given. */
  estimate?: number
  plan: number
  /** Days in the month. */
  length: number
  /** The recorded day, in full ("19 December"), under the dot. Left out for a month that has ended. */
  recordedLabel?: string
  /** Names the comparison ("usually", "November"). Absent for an even pace, which ends at the plan. */
  comparisonLabel?: string
  /** The figures, for assistive tech. */
  label: string
  size: 'section' | 'panel' | 'mini'
  /** The month's name for the hover, when `recordedLabel` is not there to give it. */
  month?: string
}

const FALLBACK_WIDTH = 320
const TIP_GAP = 12
/** How far a label's middle sits above the line it names. */
const LABEL_RISE = 11
/** Texture sizes in CSS pixels: the svg is drawn 1:1, so they never scale. */
const HATCH = 5
const HATCH_AHEAD = 11

const at = (values: number[], d: number) => values[Math.min(d, values.length - 1)] ?? 0
const whole = (pence: number) => formatGBPWhole(pence / 100)

/**
 * The month as a running total: solid Oak to the recorded day and a dot, dotted Oak to where it's heading, and
 * the plan as a level. It is this month against one thing: once there is an estimate the comparison is not drawn, and
 * until then the comparison stands in for it. Drawn at its measured width so text stays 13px at every width.
 */
export function TrendChart({ running, comparison, estimate, plan, length, recordedLabel, comparisonLabel, label, size, month }: Props) {
  const mini = size === 'mini'
  const patternId = useId()
  const box = useRef<HTMLDivElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const [measured, setMeasured] = useState(0)
  const [hover, setHover] = useState<{ day: number; x: number } | null>(null)
  const [tipLeft, setTipLeft] = useState<number | null>(null)

  useLayoutEffect(() => {
    const el = box.current
    if (mini || !el) return
    const read = () => setMeasured(el.clientWidth)
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [mini])

  const width = mini ? 88 : measured || FALLBACK_WIDTH
  const height = mini ? 36 : size === 'panel' ? 180 : Math.round(Math.min(260, Math.max(190, width * 0.42)))
  const hasRecorded = running.length > 1
  const recorded = running.length - 1
  const spent = hasRecorded ? at(running, recorded) : 0

  const top = mini ? 3 : 14
  const bottom = mini ? 3 : 26
  const left = mini ? 2 : 1
  const plotW = width - left - (mini ? 4 : 1)
  const plotH = height - top - bottom
  const max = Math.max(plan, estimate ?? 0, ...comparison, ...running, 1) * 1.06
  const x = (d: number) => left + d / length * plotW
  // A refund can take a running total below nothing: the scale reaches down to it, so it stays inside the plot.
  const min = Math.min(0, ...comparison, ...running)
  const y = (v: number) => top + plotH - (v - min) / (max - min) * plotH
  const line = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')

  // The area between a line and nothing spent, for the hatch under this month. Decorative.
  const area = (from: number, to: number, path: string) => `${path}L${x(to).toFixed(1)} ${y(0).toFixed(1)}L${x(from).toFixed(1)} ${y(0).toFixed(1)}Z`
  const aheadLine = estimate !== undefined && hasRecorded ? `M${x(recorded).toFixed(1)} ${y(spent).toFixed(1)}L${x(length).toFixed(1)} ${y(estimate).toFixed(1)}` : null

  // The plan is named at the left of its line, where a month has barely begun. The one thing this month is drawn
  // against is named at its end: the estimate, or with none the comparison when it has a name.
  const drawComparison = estimate === undefined
  const compEnd = at(comparison, length)
  const end = estimate !== undefined ? { value: estimate, text: `about ${whole(estimate)}`, strong: true }
    : comparisonLabel ? { value: compEnd, text: `${comparisonLabel} ${whole(compEnd)}`, strong: false } : null
  const labelY = (value: number) => (y(value) - LABEL_RISE + 4.5).toFixed(1)

  const monthName = month ?? recordedLabel?.split(' ').slice(1).join(' ')
  const compName = comparisonLabel ?? 'even pace'
  let tip: string[] | null = null
  if (hover) {
    const d = hover.day
    const day = monthName ? `${d} ${monthName}` : String(d)
    const ref = `${compName} ${whole(at(comparison, d))}`
    if (hasRecorded && d <= recorded) tip = [day, `${formatGBP(at(running, d) / 100)} spent · ${ref}`]
    else if (estimate !== undefined && hasRecorded) tip = [day, `heading for about ${whole(spent + (estimate - spent) * (d - recorded) / (length - recorded))} · ${ref}`]
    else tip = [day, ref]
  }

  // Keep the tooltip clear of the end labels: it flips to the left of the crosshair when it would run past the plot.
  useLayoutEffect(() => {
    if (!hover || !tipRef.current) { setTipLeft(null); return }
    const right = hover.x + TIP_GAP
    setTipLeft(right + tipRef.current.offsetWidth > left + plotW ? Math.max(8, hover.x - TIP_GAP - tipRef.current.offsetWidth) : right)
  }, [hover, left, plotW])

  function move(event: PointerEvent<SVGRectElement>) {
    if (event.pointerType === 'touch') return
    const rect = event.currentTarget.getBoundingClientRect()
    const day = Math.max(1, Math.min(length, Math.round((event.clientX - rect.left) / plotW * length)))
    setHover({ day, x: left + day / length * plotW })
  }

  const svgProps = mini ? { 'aria-hidden': true as const } : { role: 'img' as const, 'aria-label': label }
  return <div ref={box} className={`trend trend--${size}`} style={mini ? undefined : { height }}>
    <svg className="trend-chart" width={width} height={height} viewBox={`0 0 ${width} ${height}`} {...svgProps}>
      <g aria-hidden="true">
        {mini ? hasRecorded && <path className="trend-fill" d={area(0, recorded, line(running))}/> : <>
          <defs>
            {([['now', HATCH], ['ahead', HATCH_AHEAD]] as const).map(([part, gap]) => <pattern key={part} id={`${patternId}-${part}`} className={`trend-hatch trend-hatch--${part}`} width={gap} height={gap} patternUnits="userSpaceOnUse">
              <path d={`M-1 1L1 -1M0 ${gap}L${gap} 0M${gap - 1} ${gap + 1}L${gap + 1} ${gap - 1}`}/>
            </pattern>)}
          </defs>
          {aheadLine && <path d={area(recorded, length, aheadLine)} fill={`url(#${patternId}-ahead)`}/>}
          {hasRecorded && <path d={area(0, recorded, line(running))} fill={`url(#${patternId}-now)`}/>}
        </>}
      </g>
      <line className="trend-base" x1={left} x2={left + plotW} y1={y(0)} y2={y(0)}/>
      <line className="trend-plan" x1={left} x2={left + plotW} y1={y(plan)} y2={y(plan)}/>
      {drawComparison && <path className="trend-ref" d={line(comparison)}/>}
      {aheadLine && <path className="trend-ahead" d={aheadLine}/>}
      {hasRecorded && <path className="trend-now" d={line(running)}/>}
      {hasRecorded && <circle className="trend-dot" cx={x(recorded)} cy={y(spent)} r={mini ? 3 : 4.5}/>}
      {!mini && <>
        <text className="trend-label" x={left + 2} y={labelY(plan)}>{`plan ${whole(plan)}`}</text>
        {end && <text className={end.strong ? 'trend-label trend-strong' : 'trend-label'} x={left + plotW - 4} y={labelY(end.value)} textAnchor="end">{end.text}</text>}
        {hasRecorded && recordedLabel && <text className="trend-strong" x={x(recorded)} y={height - 6} textAnchor="middle">{recordedLabel}</text>}
        {hover && <line className="trend-cross" x1={hover.x} x2={hover.x} y1={top} y2={top + plotH}/>}
        <rect className="trend-hit" x={left} y={0} width={plotW} height={height} data-left={left} data-plot={plotW}
          onPointerMove={move} onPointerLeave={() => setHover(null)}/>
      </>}
    </svg>
    {tip && <div ref={tipRef} className="trend-tip" aria-hidden="true" style={{ left: tipLeft ?? hover!.x + TIP_GAP }}><b>{tip[0]}</b><br/>{tip[1]}</div>}
  </div>
}
