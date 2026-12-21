import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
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
const LABEL_GAP = 17

/** Text width for sizing the gutter: measured with the page font where a canvas exists, else estimated. */
let canvas: CanvasRenderingContext2D | null | undefined
function textWidth(text: string): number {
  if (canvas === undefined) {
    try { canvas = /jsdom/.test(navigator.userAgent) ? null : document.createElement('canvas').getContext('2d') } catch { canvas = null }
  }
  if (!canvas) return text.length * 7
  canvas.font = `400 13px ${getComputedStyle(document.body).getPropertyValue('--font-ui') || 'system-ui, sans-serif'}`
  return canvas.measureText(text).width
}

const at = (values: number[], d: number) => values[Math.min(d, values.length - 1)] ?? 0
const whole = (pence: number) => formatGBPWhole(pence / 100)

/**
 * The month as a running total: solid Oak to the recorded day and a dot, dotted Oak to where it's heading, Pebble for
 * how you usually do, and a Lichen level for the plan. Drawn at its measured width so text stays 13px at every width.
 */
export function TrendChart({ running, comparison, estimate, plan, length, recordedLabel, comparisonLabel, label, size, month }: Props) {
  const mini = size === 'mini'
  const box = useRef<HTMLDivElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const [measured, setMeasured] = useState(0)
  const [hover, setHover] = useState<{ day: number; x: number } | null>(null)
  const [tipLeft, setTipLeft] = useState<number | null>(null)
  // The gutter is sized from the page font, so it is measured again once the font has loaded.
  const [, setFontsLoaded] = useState(false)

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

  useEffect(() => {
    if (mini || typeof document === 'undefined' || !document.fonts?.ready) return
    let live = true
    void document.fonts.ready.then(() => { if (live) setFontsLoaded(true) })
    return () => { live = false }
  }, [mini])

  const width = mini ? 88 : measured || FALLBACK_WIDTH
  const height = mini ? 36 : size === 'panel' ? 180 : Math.round(Math.min(260, Math.max(190, width * 0.42)))
  const hasRecorded = running.length > 1
  const recorded = running.length - 1
  const spent = hasRecorded ? at(running, recorded) : 0
  const compEnd = at(comparison, length)

  const ends = mini ? [] : [
    ...estimate !== undefined ? [{ value: estimate, text: `about ${whole(estimate)}`, strong: true }] : [],
    ...comparisonLabel ? [{ value: compEnd, text: `${comparisonLabel} ${whole(compEnd)}`, strong: false }] : [],
    { value: plan, text: `plan ${whole(plan)}`, strong: false },
  ]
  const gutter = mini ? 4 : Math.ceil(Math.max(...ends.map(e => textWidth(e.text)))) + 12
  const top = mini ? 3 : 14
  const bottom = mini ? 3 : 26
  const left = mini ? 2 : 1
  const plotW = width - gutter - left
  const plotH = height - top - bottom
  const max = Math.max(plan, estimate ?? 0, ...comparison, ...running, 1) * 1.06
  const x = (d: number) => left + d / length * plotW
  // A refund can take a running total below nothing: the scale reaches down to it, so it stays inside the plot.
  const min = Math.min(0, ...comparison, ...running)
  const y = (v: number) => top + plotH - (v - min) / (max - min) * plotH
  const line = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')

  // End labels sit at their line's height, nudged apart so they never overlap, and kept inside the chart.
  const placed = ends.map(e => ({ ...e, y: y(e.value) })).sort((a, b) => a.y - b.y)
  placed.forEach((e, i) => { const above = placed[i - 1]; if (above) e.y = Math.max(e.y, above.y + LABEL_GAP) })
  const overflow = (placed[placed.length - 1]?.y ?? 0) - (top + plotH)
  if (overflow > 0) placed.forEach(e => { e.y -= overflow })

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
      <line className="trend-base" x1={left} x2={left + plotW} y1={y(0)} y2={y(0)}/>
      <line className="trend-plan" x1={left} x2={left + plotW} y1={y(plan)} y2={y(plan)}/>
      <path className="trend-ref" d={line(comparison)}/>
      {estimate !== undefined && hasRecorded && <path className="trend-ahead" d={`M${x(recorded).toFixed(1)} ${y(spent).toFixed(1)}L${x(length).toFixed(1)} ${y(estimate).toFixed(1)}`}/>}
      {hasRecorded && <path className="trend-now" d={line(running)}/>}
      {hasRecorded && <circle className="trend-dot" cx={x(recorded)} cy={y(spent)} r={mini ? 3 : 4.5}/>}
      {!mini && <>
        {placed.map(e => <text key={e.text} className={e.strong ? 'trend-strong' : undefined} x={left + plotW + 8} y={(e.y + 4.5).toFixed(1)}>{e.text}</text>)}
        {hasRecorded && recordedLabel && <text className="trend-strong" x={x(recorded)} y={height - 6} textAnchor="middle">{recordedLabel}</text>}
        {hover && <line className="trend-cross" x1={hover.x} x2={hover.x} y1={top} y2={top + plotH}/>}
        <rect className="trend-hit" x={left} y={0} width={plotW} height={height} data-left={left} data-plot={plotW}
          onPointerMove={move} onPointerLeave={() => setHover(null)}/>
      </>}
    </svg>
    {tip && <div ref={tipRef} className="trend-tip" aria-hidden="true" style={{ left: tipLeft ?? hover!.x + TIP_GAP }}><b>{tip[0]}</b><br/>{tip[1]}</div>}
  </div>
}
