// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { TrendChart } from './TrendChart'
import { trendEndTexts } from './trendEndLabels'

// Pence by day: index d is the end of day d, 0 to the month's length.
const length = 31
const running = Array.from({ length: 20 }, (_, d) => d * 1000)
const comparison = Array.from({ length: length + 1 }, (_, d) => d * 800)
const base = { running, comparison, estimate: 40000, plan: 55000, length, recordedLabel: '19 December', comparisonLabel: 'usually', label: 'Household, December: £190.00 so far', size: 'section' } as const

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: 400, bottom: 200, width: 400, height: 200, x: 0, y: 0, toJSON: () => ({}) })
})
afterEach(() => { cleanup(); Reflect.deleteProperty(document, 'fonts') })

it('is an image with the figures as its label, and draws the estimate as a dotted line', () => {
  const { container } = render(<TrendChart {...base}/>)
  expect(screen.getByRole('img', { name: 'Household, December: £190.00 so far' })).toBeInTheDocument()
  expect(container.querySelector('.trend-ahead')).not.toBeNull()
  expect(screen.getByText('about £400')).toBeInTheDocument()
  expect(screen.getByText('usually £248')).toBeInTheDocument()
  expect(screen.getByText('plan £550')).toBeInTheDocument()
  expect(screen.getByText('19 December')).toBeInTheDocument()
})

it('keeps a negative running total inside the plot, above the date label', () => {
  const { container } = render(<TrendChart {...base} running={Array.from({ length: 20 }, (_, d) => -d * 500)} estimate={undefined}/>)
  const svg = container.querySelector('svg')!
  const bottom = Number(svg.getAttribute('height')) - 26
  const ys = [...container.querySelector('.trend-now')!.getAttribute('d')!.matchAll(/ (-?[\d.]+)(?=L|$)/g)].map(m => Number(m[1]))
  expect(ys.length).toBeGreaterThan(1)
  expect(Math.max(...ys)).toBeLessThanOrEqual(bottom)
  expect(Number(container.querySelector('.trend-base')!.getAttribute('y1'))).toBeLessThan(bottom)
})

it('shares its gutter with the charts beside it, so their plots end together', () => {
  const plotEnd = (container: HTMLElement) => Number(container.querySelector('.trend-base')!.getAttribute('x2'))
  const wide = { ...base, estimate: 1234500, plan: 1500000 }
  expect(trendEndTexts(wide)).toEqual(['about £12,345', 'usually £248', 'plan £15,000'])
  const alone = plotEnd(render(<TrendChart {...base}/>).container)
  cleanup()
  const beside = plotEnd(render(<TrendChart {...wide} alignWith={trendEndTexts(base)}/>).container)
  cleanup()
  expect(plotEnd(render(<TrendChart {...base} alignWith={trendEndTexts(wide)}/>).container)).toBe(beside)
  expect(beside).toBeLessThan(alone)
})

it('draws no dotted line, and no estimate label, without an estimate', () => {
  const { container } = render(<TrendChart {...base} estimate={undefined} comparisonLabel={undefined}/>)
  expect(container.querySelector('.trend-ahead')).toBeNull()
  expect(screen.queryByText(/about/)).toBeNull()
})

it('drops the comparison end label when it is only an even pace', () => {
  render(<TrendChart {...base} estimate={undefined} comparisonLabel={undefined}/>)
  expect(screen.queryByText(/usually/)).toBeNull()
  expect(screen.getByText('plan £550')).toBeInTheDocument()
})

it('is silent and unlabelled as a mini chart', () => {
  const { container } = render(<TrendChart {...base} size="mini"/>)
  const svg = container.querySelector('svg')!
  expect(svg).toHaveAttribute('aria-hidden', 'true')
  expect(svg).toHaveAttribute('width', '88')
  expect(svg).toHaveAttribute('height', '36')
  expect(screen.queryByRole('img')).toBeNull()
  expect(container.querySelector('text')).toBeNull()
})

it('draws no solid line or dot when nothing is recorded', () => {
  const { container } = render(<TrendChart {...base} running={[]} estimate={undefined} recordedLabel={undefined}/>)
  expect(container.querySelector('.trend-now')).toBeNull()
  expect(container.querySelector('.trend-dot')).toBeNull()
})

// The hit area starts where the plot does (mocked at 0), so a day sits at its share of the plot's width.
function hover(container: HTMLElement, share: number) {
  const hit = container.querySelector('.trend-hit')!
  fireEvent.pointerMove(hit, { clientX: share * Number(hit.getAttribute('data-plot')), pointerType: 'mouse' })
}

it('shows the day, what was spent and the comparison under the pointer', () => {
  const { container } = render(<TrendChart {...base}/>)
  expect(container.querySelector('.trend-tip')).toBeNull()
  hover(container, 12 / 31)
  const tip = container.querySelector('.trend-tip')!
  expect(tip).toHaveAttribute('aria-hidden', 'true')
  expect(tip).toHaveTextContent('12 December£120.00 spent · usually £96')
})

it('says where it is heading for a day after the recorded one', () => {
  const { container } = render(<TrendChart {...base}/>)
  hover(container, 0.7)
  expect(container.querySelector('.trend-tip')).toHaveTextContent(/^\d+ December.*heading for about £\d+.* · usually £\d+/)
})

it('measures its labels again once the fonts have loaded, and not after it has gone', async () => {
  let loaded: () => void = () => {}
  const ready = new Promise<void>(resolve => { loaded = resolve })
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } })
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { unmount } = render(<TrendChart {...base}/>)
  unmount()
  loaded()
  await ready
  expect(error).not.toHaveBeenCalled()
})
