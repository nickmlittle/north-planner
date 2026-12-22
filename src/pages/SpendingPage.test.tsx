// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps } from '../domain/transferTicks'
import { SpendingRecordView } from './SpendingRecordView'
import { SpendingScreen } from './SpendingScreen'

afterEach(() => { cleanup(); window.localStorage.clear(); window.history.replaceState(null, '', '/') })

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-11-11'
type Props = Partial<Parameters<typeof SpendingScreen>[0]>
const page = (props: Props = {}) => <SpendingScreen view="record" document={seed()} setDocument={() => {}} month={(props.today ?? TODAY).slice(0, 7)} onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today={TODAY} {...props}/>
const DECEMBER = { month: '2026-12', today: '2026-12-09' }

describe('Spending’s page', () => {
  it('asks for a file when nothing has been uploaded', () => {
    const document = seed()
    Object.assign(document.card!, { transactions: [], statements: {}, moves: [], imports: [] })
    render(page({ document }))
    expect(screen.getByText('Nothing uploaded yet')).toBeInTheDocument()
    expect(screen.queryByText(/to move into the .* pot/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Upload a file' }))
    expect(screen.getByRole('dialog', { name: 'Upload' })).toBeInTheDocument()
  })

  it('shows only the chosen pot’s transactions, and keeps the search when the pot changes', () => {
    const { rerender } = render(page())
    fireEvent.change(screen.getByLabelText('Search transactions'), { target: { value: 'grocer' } })
    rerender(page({ potId: 'groceries' }))
    expect(screen.getByLabelText('Search transactions')).toHaveValue('grocer')
    const rows = [...window.document.querySelectorAll<HTMLElement>('.record .txn')]
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every(row => row.textContent?.includes('Groceries'))).toBe(true)
    rerender(page())
    expect(screen.getByLabelText('Search transactions')).toHaveValue('grocer')
  })

  it('has no side panel of pots or tasks, and keeps Upload and the menu', () => {
    render(page(DECEMBER))
    expect(screen.queryByRole('region', { name: 'Things to do' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Pots' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Groceries/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'More Spending options' })).toBeInTheDocument()
  })

  it('has no Upload or menu with no card, and asks to set one up', () => {
    const document = seed()
    document.card = undefined
    const onOpenCardSettings = vi.fn()
    render(page({ ...DECEMBER, document, onOpenCardSettings }))
    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull()
    expect(screen.getByText(/Add your card first/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Set up a card' }))
    expect(onOpenCardSettings).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'More Spending options' })).toBeNull()
  })

  it('picks the month from its heading', () => {
    const onMonthChange = vi.fn()
    render(page({ month: '2026-11', today: '2026-12-09', onMonthChange }))
    fireEvent.click(screen.getByRole('button', { name: 'November' }))
    expect(screen.getByRole('menuitem', { name: 'November 2026' })).toHaveAttribute('aria-current', 'true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'December 2026' }))
    expect(onMonthChange).toHaveBeenCalledWith('2026-12')
  })

  it('lists the same months as the trend, not Home’s next month once payday has turned it', () => {
    const document = seed()
    // December's payday all ticked on 30 November: Home is December, but Spending is still November's.
    document.ticks = { ...document.ticks, '2026-12': Object.fromEntries(paydaySteps(monthPaydayPlans(document, '2026-12').plans).map(step => [step.key, { amountPence: step.amountPence, at: '2026-11-30T19:00:00Z' }])) }
    render(page({ document, month: '2026-11', today: '2026-11-30' }))
    fireEvent.click(screen.getByRole('button', { name: 'November' }))
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['November 2026', 'October 2026'])
  })

  it('opens on the group the trend’s link named, unfolded, and Expecting back only on this month', () => {
    const document = seed()
    // A grocery shop with something on its way back, and the November payment already in the fixture.
    const shop = document.card!.transactions.find(row => row.date === '2026-11-08' && row.amountPence === 6240)!
    shop.sort!.lines[0]!.expectingBack = true
    const group = (name: RegExp) => screen.getByRole('button', { name })
    window.history.replaceState({ northRecordGroup: 'payments' }, '', '/?view=spending&section=transactions')
    render(page({ document }))
    expect(group(/^Payments to Amex · 1/)).toHaveAttribute('aria-expanded', 'true')
    expect(group(/^Expecting back · 1/)).toHaveAttribute('aria-expanded', 'false')
    cleanup()
    window.history.replaceState({ northRecordGroup: 'returns' }, '', '/?view=spending&section=transactions')
    render(page({ document }))
    expect(group(/^Expecting back · 1/)).toHaveAttribute('aria-expanded', 'true')
    expect(group(/^Payments to Amex · 1/)).toHaveAttribute('aria-expanded', 'false')
    cleanup()
    // What's on its way back is today's: an earlier month's record leaves it out.
    render(page({ document, month: '2026-10' }))
    expect(screen.queryByRole('button', { name: /^Expecting back/ })).toBeNull()
  })

  it('has Home’s back link to Spending when the trend leads, and not when opened from Home', () => {
    const onBack = vi.fn()
    const { unmount } = render(<SpendingRecordView document={seed()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today={TODAY} onBack={onBack}/>)
    fireEvent.click(screen.getByRole('button', { name: 'Spending' }))
    expect(onBack).toHaveBeenCalledOnce()
    unmount()
    window.history.replaceState({ northFromHome: true }, '')
    render(<SpendingRecordView document={seed()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today={TODAY} onBack={onBack}/>)
    expect(screen.queryByRole('button', { name: 'Spending' })).toBeNull()
    window.history.replaceState(null, '')
  })

  it('adds a transaction from the ⋯ menu', () => {
    render(page())
    fireEvent.click(screen.getByRole('button', { name: 'More Spending options' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add a transaction' }))
    expect(screen.getByRole('dialog', { name: 'Add a transaction' })).toBeInTheDocument()
  })

  describe('on a phone', () => {
    const phone = () => {
      vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
      const header = window.document.createElement('header')
      header.className = 'mobile-app-header'
      header.innerHTML = '<div id="mobile-header-page-slot"></div>'
      window.document.body.append(header)
      return header.firstElementChild as HTMLElement
    }
    afterEach(() => { cleanup(); window.document.querySelector('.mobile-app-header')?.remove(); vi.unstubAllGlobals() })

    it('keeps the month, what it came to and ⋯ in the title row, once', () => {
      const slot = phone()
      const { container } = render(page())
      expect(within(slot).getByRole('button', { name: 'November' })).toBeInTheDocument()
      expect(within(slot).getByText(/^£[\d,.]+ spent$/)).toBeInTheDocument()
      expect(within(slot).getByRole('button', { name: 'More Spending options' })).toBeInTheDocument()
      expect(within(slot).getByRole('heading', { level: 1, name: 'Spending, November 2026' })).toBeInTheDocument()
      expect(screen.getAllByRole('heading', { level: 2, name: 'November' })).toHaveLength(1)
      expect(container).toHaveTextContent('Wednesday 11 November')
      expect(slot).not.toHaveTextContent('Wednesday 11 November')
      // The list is still named by its month.
      expect(screen.getByRole('list', { name: 'November' })).toBeInTheDocument()
    })

    it('says what a search found in the title row, and keeps the find box in reach through Other months', () => {
      const slot = phone()
      render(page())
      fireEvent.change(screen.getByLabelText('Search transactions'), { target: { value: 'grocer' } })
      const figure = within(slot).getByText(/^\d+ transactions? · £[\d,.]+$/)
      expect(figure).toHaveAttribute('aria-live', 'polite')
      const row = screen.getByLabelText('Search transactions').closest('.find')!
      expect(row.parentElement).toContainElement(screen.getByRole('button', { name: /^Other months/ }))
    })

    it('counts filters on the button, and lists them outside the pinned row', () => {
      phone()
      render(page({ potId: 'groceries' }))
      const button = screen.getByRole('button', { name: 'Filter, 1 on' })
      expect(button).toHaveTextContent('Filter · 1')
      expect(button.closest('.find')).not.toContainElement(screen.getByRole('button', { name: 'Remove filter: Groceries' }))
    })

    it('names the month and asks for a card, with nothing to find', () => {
      const slot = phone()
      const document = seed()
      document.card = undefined
      render(page({ document }))
      expect(slot).toHaveTextContent('November')
      expect(within(slot).queryByRole('button')).toBeNull()
      expect(within(slot).queryByText(/spent$/)).toBeNull()
      expect(screen.queryByLabelText('Search transactions')).toBeNull()
      expect(screen.getByText(/Add your card first/)).toBeInTheDocument()
    })
  })
})
