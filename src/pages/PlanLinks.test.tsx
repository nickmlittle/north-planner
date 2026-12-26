// @vitest-environment jsdom
/** Every link that opens Plan, on a phone and on a wide screen: Plan is the plan now, and a month in the link says what to show with it. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { setItemPrice } from '../domain/itemPrices'
import { PlanScreen } from './PlanScreen'
import { notNow } from './PlanScreen.testkit'

afterEach(() => { cleanup(); document.querySelector('.mobile-app-header')?.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); window.localStorage.clear(); window.sessionStorage.clear(); window.history.replaceState(null, '') })

const TODAY = '2027-01-08'
const seed = () => {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  for (const source of document.budget.incomeSources) source.baseAmountPence *= 2
  const item = document.budget.items[0]!
  return { document: { ...document, budget: setItemPrice(document.budget, item.id, { from: '2027-03', pence: 99999900 }) }, item }
}
type Props = Partial<Parameters<typeof PlanScreen>[0]>
function Plan({ initial, start, ...props }: Props & { initial: BudgetDocument; start?: string }) {
  const [document, setDocument] = useState(initial), [month, setMonth] = useState<string | undefined>(start)
  return <PlanScreen document={document} setDocument={setDocument} month={month} onMonthChange={next => { props.onMonthChange?.(next); setMonth(next ?? undefined) }} today={TODAY} onOpenPayday={vi.fn()} {...props.today ? { today: props.today } : {}} {...props.onOpenPayday ? { onOpenPayday: props.onOpenPayday } : {}} {...props.planDestination ? { planDestination: props.planDestination, onClearPlanDestination: props.onClearPlanDestination } : {}} {...props.reviewPersonId ? { reviewPersonId: props.reviewPersonId } : {}}/>
}

describe.each([['a phone', true], ['a wide screen', false]] as const)('on %s', (_, phone) => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: phone, addEventListener: () => {}, removeEventListener: () => {} }))
    const header = document.createElement('header')
    header.className = 'mobile-app-header'
    header.innerHTML = '<div id="mobile-header-page-slot"></div>'
    document.body.append(header)
  })
  const show = (start?: string, props: Props = {}) => { const { document, item } = seed(); return { ...render(<Plan initial={document} start={start} {...props}/>), item } }
  const selected = () => screen.queryByRole('tab', { selected: true })?.textContent
  const onSection = (name: string) => { if (phone) expect(selected()).toBe(name) }
  const visit = (name: RegExp) => { if (phone) fireEvent.click(screen.getByRole('tab', { name })) }

  it('adding from a pot’s link shows the new item, though it goes elsewhere', () => {
    const clear = vi.fn(), { document } = seed()
    // Most items go to Bills, so that's where a new one goes.
    const other = document.budget.pots.find(row => row.name !== 'Bills')!
    function Linked() {
      const [current, setDocument] = useState(document), [id, setId] = useState<string | null>(other.id)
      return <PlanScreen document={current} setDocument={setDocument} today={TODAY} onMonthChange={() => {}} planDestination={id ? { kind: 'pot', id } : null} onClearPlanDestination={() => { clear(); setId(null) }}/>
    }
    render(<Linked/>)
    fireEvent.change(screen.getByLabelText('Find or add an item'), { target: { value: 'Zebra club' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add “Zebra club”' }))
    const form = within(screen.getByRole('dialog')), where = form.getByText(/ · /, { selector: '.guess__where' }).textContent!
    expect(where).not.toContain(other.name)
    fireEvent.change(form.getByLabelText('Price'), { target: { value: '7.99' } })
    fireEvent.click(form.getByRole('button', { name: 'Add item' }))
    notNow()
    expect(clear).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Zebra club' })).toHaveFocus()
  })

  it('a link naming this month follows today into the next one', () => {
    const { rerender } = show('2027-01')
    rerender(<Plan initial={seed().document} start="2027-01" today="2027-02-01"/>)
    expect(screen.queryByRole('button', { name: 'Back to now' })).toBeNull()
    expect(screen.getByLabelText('Find or add an item')).toBeInTheDocument()
  })

  it('no month, or this month, is the plan now, titled Plan', () => {
    for (const month of [undefined, '2027-01']) {
      show(month)
      expect(screen.getAllByRole('heading', { level: 1 }).map(heading => heading.textContent)).toEqual(['Plan'])
      expect(screen.getAllByText(phone ? /to spare$/ : /to spare this month$/).length).toBeGreaterThan(0)
      expect(screen.queryByRole('button', { name: 'Back to now' })).toBeNull()
      expect(screen.queryByRole('button', { name: /^Choose a month|^January/ })).toBeNull()
      onSection('Items')
      cleanup()
    }
  })

  it('a later month opens Coming up at that month, and leaves the figures at now', () => {
    show('2027-03')
    onSection('Coming up')
    expect(screen.getByRole('heading', { level: 3, name: /^March/ })).toHaveFocus()
    expect(screen.getAllByRole('heading', { level: 1 }).map(heading => heading.textContent)).toEqual(['Plan'])
    expect(screen.getAllByText(phone ? /to spare$/ : /to spare this month$/).length).toBeGreaterThan(0)
  })

  it('a later month is listed even when nothing changes in it', () => {
    show('2027-02')
    const month = screen.getByRole('heading', { level: 3, name: /^February/ })
    expect(month).toHaveFocus()
    expect(month.closest('section')).toHaveTextContent('Nothing changes this month.')
  })

  it('an earlier month is read only, and Back to now takes the month off the link', () => {
    const onMonthChange = vi.fn()
    show('2026-12', { onMonthChange })
    expect(screen.getAllByRole('heading', { level: 1 }).map(heading => heading.textContent)).toEqual(['Plan, December 2026'])
    for (const name of [/^Add item/, /^Plan a later change/, /^Change/, /^More actions for/]) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(document.querySelector('.budget-v3-item-name')?.tagName ?? 'SPAN').toBe('SPAN')
    expect(screen.queryByRole('heading', { name: 'Coming up' })).toBeNull()
    visit(/^Pay/)
    expect(screen.queryByRole('button', { name: /^Change/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back to now' }))
    expect(onMonthChange).toHaveBeenCalledWith(null)
    expect(screen.queryByRole('button', { name: 'Back to now' })).toBeNull()
    expect(screen.getAllByRole('heading', { level: 1 })[0]).toHaveTextContent(/^Plan$/)
  })

  it('a pot is its items alone, whichever month the link names', () => {
    for (const month of [undefined, '2027-03']) {
      show(month, { planDestination: { kind: 'pot', id: 'groceries' }, onClearPlanDestination: vi.fn() })
      expect(screen.getByRole('button', { name: 'Clear destination filter' })).toBeInTheDocument()
      expect(screen.getByRole('region', { name: 'Plan destination filter' })).toHaveFocus()
      cleanup()
    }
  })

  it('an item opens its form, from now or a later month', () => {
    for (const month of [undefined, '2027-03']) {
      const id = seed().item.id
      window.history.replaceState({ northEditItem: id }, '')
      show(month)
      expect(screen.getByRole('dialog', { name: 'Edit item' })).toBeInTheDocument()
      onSection('Items')
      // A later month starts, or shows, that month's price.
      expect(screen.queryAllByLabelText('From').map(select => (select as HTMLSelectElement).value)).toEqual(['2027-03'])
      expect(window.history.state?.northEditItem).toBeUndefined()
      cleanup()
      window.history.replaceState(null, '')
    }
  })

  it('an item opened from a later month starts a price change there', () => {
    window.history.replaceState({ northEditItem: seed().document.budget.items[1]!.id }, '')
    show('2027-05')
    expect(screen.getByLabelText('From')).toHaveValue('2027-05')
  })

  it('adding from Coming up shows the new item in Items, with focus', () => {
    const { item } = show('2027-03')
    fireEvent.click(within(screen.getByRole('heading', { level: 3, name: /^March/ }).closest('section')!).getByRole('button', { name: new RegExp(item.spans[0]!.starts.name) }))
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Second one' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add item' }))
    notNow()
    expect(screen.queryByRole('dialog')).toBeNull()
    onSection('Items')
    expect(screen.getByRole('button', { name: 'Second one' })).toHaveFocus()
  })

  it('after adding, the page stays at the new item, not where the search began', async () => {
    const moves: string[] = [], into = Element.prototype.scrollIntoView
    vi.spyOn(window, 'scrollTo').mockImplementation(() => { moves.push('page') })
    Element.prototype.scrollIntoView = function (this: Element) { moves.push(this.textContent!) }
    try {
      show()
      fireEvent.focus(screen.getByLabelText('Find or add an item'))
      fireEvent.change(screen.getByLabelText('Find or add an item'), { target: { value: 'Second one' } })
      fireEvent.click(screen.getByRole('button', { name: 'Add “Second one”' }))
      fireEvent.change(screen.getByLabelText('Price'), { target: { value: '5' } })
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add item' }))
      notNow()
      await act(() => new Promise(done => setTimeout(done, 60)))
      expect(moves.at(-1)).toBe('Second one')
    } finally { Element.prototype.scrollIntoView = into }
  })

  it('a new item the person’s chip would hide takes the chip away', () => {
    show(undefined, { reviewPersonId: 'ada' })
    expect(screen.getByRole('button', { name: /^Remove filter: / })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Find or add an item'), { target: { value: 'Second one' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add “Second one”' }))
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '5' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add item' }))
    notNow()
    expect(screen.queryByRole('button', { name: /^Remove filter: / })).toBeNull()
    expect(screen.getByRole('button', { name: 'Second one' })).toHaveFocus()
  })

  it('income opens Income, on Pay', () => {
    for (const [month, title] of [[undefined, /^Income, January 2027/], ['2027-03', /^Income, March 2027/]] as const) {
      window.history.replaceState({ northEditIncome: true }, '')
      show(month)
      expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument()
      onSection('Pay')
      cleanup()
      window.history.replaceState(null, '')
    }
  })

  it('someone’s items are the list filtered to theirs, with a chip that clears it', () => {
    show('2027-03', { reviewPersonId: 'ben' })
    onSection('Items')
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Ben’s accounts' }))
    expect(screen.queryByRole('button', { name: /^Remove filter/ })).toBeNull()
  })

  it('follows today into a new month while it’s open', () => {
    const { document: initial } = seed()
    const view = render(<Plan initial={initial} start="2027-03"/>)
    expect(screen.getByRole('heading', { level: 3, name: /^March/ })).toBeInTheDocument()
    view.rerender(<Plan initial={initial} start="2027-03" today="2027-03-01"/>)
    expect(screen.queryByRole('heading', { level: 3, name: /^March/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Back to now' })).toBeNull()
    expect(screen.getAllByText(phone ? /over$/ : /over this month$/).length).toBeGreaterThan(0)
  })

  it('Coming up opens an item’s form, and Payday opens the month whose moves are next', () => {
    const onOpenPayday = vi.fn(), { item } = show(undefined, { onOpenPayday })
    visit(/^Coming up/)
    fireEvent.click(screen.getByRole('button', { name: /^Payday for January/ }))
    expect(onOpenPayday).toHaveBeenCalledWith('2027-01')
    const month = screen.getByRole('heading', { level: 3, name: /^March/ }).closest('section')!
    fireEvent.click(within(month).getAllByRole('button')[0]!)
    expect(within(screen.getByRole('dialog', { name: 'Edit item' })).getByLabelText('Name')).toHaveValue(seed().item.spans[0]!.starts.name)
    expect(item.id).toBeTruthy()
  })
})
