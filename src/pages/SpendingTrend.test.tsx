// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, statementFor, type CardTransaction, type SplitLine } from '../domain/cardTracker'
import type { BudgetDestination, BudgetItem } from '../domain/monthlyBudget'
import { movesModel, tickMove } from '../domain/moves'
import { Home } from './Home'
import { SpendingScreen } from './SpendingScreen'
import { editIn, itemsIn, setMonth } from '../test/months'

// Ada's own device unless a test says it is shared.
beforeEach(() => window.localStorage.setItem('north.transferPerson', 'ada'))
afterEach(() => { cleanup(); window.localStorage.clear() })

const TODAY = '2026-12-20'
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const card = { id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [] }

let next = 0
const tx = (date: string, potId: string | null, pence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id: `t${next++}`, cardId: 'amex', date, description: 'SHOP', merchant: 'SHOP', amountPence: pence, kind: pence < 0 ? 'refund' : 'purchase', cardSuffix: '41001',
  statementKey: statementFor(date, card), importedAt: 'x',
  ...potId ? { sort: { lines: [{ amountPence: pence, destination: pot(potId) } as SplitLine], by: 'person' as const, at: 'x' } } : {}, ...overrides,
})
const item = (id: string, potId: string, pence: number, extra: Partial<BudgetItem> = {}): BudgetItem => ({ id, name: id, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination: pot(potId), funding: 'equal', ...extra })

/**
 * Household's Groceries £300 and Eating out £150 (with a £20 bill on the 5th), Ada's Treats £120, Ben's Lunches £90, and
 * Rent as a bill. The card is paid from the joint account, so what is still to sort counts against Household.
 */
function household(transactions: CardTransaction[], { fresh = true }: { fresh?: boolean } = {}): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.categories = [{ id: 'c', name: 'Spending' }]
  document.budget.accounts = [
    { id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] },
    { id: 'ada-own', name: 'Ada', provider: 'Starling', ownerPersonIds: ['ada'] },
    { id: 'ben-own', name: 'Ben', provider: 'Nationwide', ownerPersonIds: ['ben'] },
  ]
  document.budget.pots = [
    { id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'eating', name: 'Eating out', accountId: 'joint' },
    { id: 'rent', name: 'Rent', accountId: 'joint' }, { id: 'treats', name: 'Treats', accountId: 'ada-own' }, { id: 'lunches', name: 'Lunches', accountId: 'ben-own' },
  ]
  setMonth(document.budget, '2026-08', [item('g', 'groceries', 30000), item('e', 'eating', 15000), item('eb', 'eating', 2000, { bill: { paidBy: 'direct-debit', day: 5 } }), item('t', 'treats', 12000), item('l', 'lunches', 9000),
    item('r', 'rent', 100000, { bill: { paidBy: 'direct-debit', day: 1 } })])
  document.card = { ...emptyCardTracker(), cards: [card], pots: { rent: { carriesOver: true }, treats: { kind: 'tracked' }, lunches: { kind: 'tracked' } }, transactions, ...fresh ? { upToDate: { amex: new Date(`${TODAY}T09:00:00Z`).toISOString() } } : {} }
  return document
}

/** September to November: groceries £200 by the 5th-7th and £100 on the 25th, all sorted. */
const history = (): CardTransaction[] => [
  tx('2026-09-05', 'groceries', 20000), tx('2026-09-25', 'groceries', 10000),
  tx('2026-10-06', 'groceries', 20000), tx('2026-10-25', 'groceries', 10000),
  tx('2026-11-07', 'groceries', 20000), tx('2026-11-25', 'groceries', 10000),
]
/** December to the 19th: £80 on the 3rd and £60 on the 10th, plus £10 of Treats on the 19th. */
const december = (): CardTransaction[] => [tx('2026-12-03', 'groceries', 8000), tx('2026-12-10', 'groceries', 6000), tx('2026-12-19', 'treats', 1000)]

type Props = Partial<Parameters<typeof SpendingScreen>[0]>
const page = (document: BudgetDocument, props: Props = {}) => <SpendingScreen view="trend" document={document} setDocument={() => {}} month="2026-12" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today={TODAY} {...props}/>
const section = (name: string) => screen.getByRole('region', { name })
const status = (name: string) => within(section(name)).queryByText(/^(On track|Needs attention|Not up to date)$/)
const sentence = (name: string) => section(name).querySelector('.trend-sentence')!.textContent

describe('Spending’s trend', () => {
  it('has Home’s header: the month as its title with a menu of months, the date and what is recorded, Upload and ⋯', () => {
    const onMonthChange = vi.fn()
    render(page(household([...history(), ...december()]), { onMonthChange }))
    expect(screen.getByRole('heading', { level: 1, name: 'Spending, December 2026' })).toBeInTheDocument()
    expect(document.querySelector('.page-header-today')).toHaveTextContent('Sunday 20 December')
    expect(document.querySelector('.page-header-basis')).toHaveTextContent('Spending recorded to 19 December')
    // A phone puts Upload in the ⋯ menu.
    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'December' }))
    expect(screen.getAllByRole('menuitem').map(row => row.textContent)).toEqual(['December 2026', 'November 2026', 'October 2026', 'September 2026'])
    fireEvent.click(screen.getByRole('menuitem', { name: 'November 2026' }))
    expect(onMonthChange).toHaveBeenCalledWith('2026-11')
    fireEvent.click(screen.getByRole('button', { name: 'More Spending options' }))
    expect(screen.getAllByRole('menuitem').map(row => row.textContent)).toEqual(['Upload', 'Add a transaction', 'Sorting rules', 'Card settings'])
  })

  it('puts Upload beside ⋯ on a desktop', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
    render(page(household([...history(), ...december()])))
    expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'More Spending options' }))
    expect(screen.getAllByRole('menuitem').map(row => row.textContent)).toEqual(['Add a transaction', 'Sorting rules', 'Card settings'])
    vi.unstubAllGlobals()
  })

  it('leaves a month that has not started out of the menu', () => {
    render(page(household([...history(), ...december(), tx('2027-01-02', 'groceries', 100)])))
    fireEvent.click(screen.getByRole('button', { name: 'December' }))
    expect(screen.queryByRole('menuitem', { name: 'January 2027' })).toBeNull()
  })

  describe('a section’s status and sentence', () => {
    it('on a phone keeps what is spent beside the status, and says the sentence when the status is pressed', () => {
      vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
      render(page(household([...history(), ...december()])))
      const shown = screen.getByRole('tabpanel', { name: /^Household/ })
      expect(shown.querySelector('.trend-sentence')).toBeNull()
      expect(shown.querySelector('.trend-sofar')).toHaveTextContent('£160.00 so far')
      const why = within(shown).getByRole('button', { name: 'On track' })
      expect(why).toHaveAttribute('aria-expanded', 'false')
      fireEvent.click(why)
      expect(within(shown).getByText('£160.00 so far, heading for about £260 of the £470 plan. About £60 less than usual, from September to November.')).toBeVisible()
      vi.unstubAllGlobals()
    })

    it('is On track with what it is heading for, and how that compares with usual', () => {
      render(page(household([...history(), ...december()])))
      expect(status('Household')).toHaveTextContent('On track')
      expect(sentence('Household')).toBe('£160.00 so far, heading for about £260 of the £470 plan. About £60 less than usual, from September to November.')
      expect(section('Household')).toContainElement(screen.getByRole('img', { name: /^Household, December 2026: £160\.00 so far, heading for about £260, plan £470\.00$/ }))
    })

    it('Needs attention when a pot is heading over, and names it', () => {
      render(page(household([...history(), tx('2026-12-03', 'groceries', 26000), tx('2026-12-19', 'treats', 1000)])))
      expect(status('Household')).toHaveTextContent('Needs attention')
      expect(sentence('Household')).toContain('Groceries could go over by about £60.')
      expect(sentence('Household')).not.toContain('still to sort')
    })

    it('says how far over the plan the section is heading when the section itself is heavy', () => {
      render(page(household([...history(), tx('2026-12-03', 'groceries', 50000), tx('2026-12-19', 'treats', 1000)])))
      expect(status('Household')).toHaveTextContent('Needs attention')
      expect(sentence('Household')).toMatch(/^£520\.00 so far, heading for about £620: £150 over the £470 plan\./)
    })

    it('agrees with Home when money in a pot with no plan takes the section over, and both say where it went', () => {
      const document = household([...history(), ...december(), tx('2026-12-12', 'gifts', 9000)])
      document.budget.pots.push({ id: 'gifts', name: 'Gifts', accountId: 'joint' })
      // Groceries' £300 is Household's only plan.
      setMonth(document.budget, '2026-08', itemsIn(document.budget, '2026-08').filter(row => row.destination.kind !== 'pot' || row.destination.potId !== 'eating'))
      render(page(document))
      expect(status('Household')).toHaveTextContent('Needs attention')
      expect(sentence('Household')).toBe('£230.00 so far, heading for about £330: £30 over the £300 plan. £90.00 went on Gifts, which has no plan. About £30 more than usual, from September to November.')
      cleanup()
      render(<Home document={document} setDocument={() => {}} month="2026-12" today={TODAY} onOpen={() => {}}/>)
      const home = screen.getByRole('region', { name: 'Household' })
      expect(within(home).getByRole('button', { name: /Needs attention/ })).toBeInTheDocument()
      expect(home.ownerDocument.getElementById(within(home).getByRole('button', { name: /Needs attention/ }).getAttribute('aria-controls')!)).toHaveTextContent('£90.00 went on Gifts, which has no plan.')
    })

    it('is Not up to date when the upload is stale', () => {
      render(page(household([...history(), ...december()], { fresh: false })))
      expect(status('Household')).toHaveTextContent('Not up to date')
      expect(sentence('Household')).toMatch(/ \d+ days? of Amex spending (aren’t|isn’t) in yet\.$/)
    })

    it('says nothing about the upload when it is up to date', () => {
      render(page(household([...history(), ...december()], { fresh: true })))
      expect(sentence('Household')).not.toMatch(/in yet/)
    })

    it('talks about an even pace with no sorted month, and says what still to sort could do, counting this month’s rows only', () => {
      const rows = [...december(), tx('2026-11-14', null, 4000), tx('2026-12-18', null, 99999)]
      render(page(household(rows)))
      expect(sentence('Household')).toMatch(/^£160\.00 so far, £150 slower than an even pace\./)
      expect(sentence('Household')).toContain('The £999.99 still to sort could take Household over.')
      expect(sentence('Household')).not.toContain('usual')
      expect(sentence('Yours')).not.toContain('still to sort')
    })

    it('says nothing is recorded yet in the month, with no solid line', () => {
      const rows = [...history(), tx('2026-11-30', 'groceries', 100)]
      render(page(household(rows), { today: '2026-12-02' }))
      expect(sentence('Household')).toBe('Nothing recorded for December yet · spending recorded to 30 November')
      expect(screen.getByRole('img', { name: /^Household, December 2026: nothing recorded yet, plan £470\.00$/ })).toBeInTheDocument()
    })

    it('gives a past month no status and says how it ended, and what each pot did', () => {
      render(page(household([...history(), ...december()]), { month: '2026-11' }))
      expect(status('Household')).toBeNull()
      expect(sentence('Household')).toBe('Ended at £320 of the £470 plan.')
      expect(screen.getByRole('button', { name: /^Groceries, £300\.00 of £300, Ended on plan$/ })).toBeInTheDocument()
      expect(screen.getByRole('img', { name: /^Household, November 2026: ended at £320\.00, plan £470\.00$/ })).toBeInTheDocument()
    })

    it('draws a past month that is not fully recorded as the current month', () => {
      render(page(household([...history().slice(0, 4), tx('2026-11-20', 'groceries', 5000)]), { month: '2026-11', today: '2026-12-02' }))
      expect(sentence('Household')).toMatch(/^£\d+\.\d\d so far, /)
      expect(sentence('Household')).not.toMatch(/^Ended/)
    })
  })

  describe('pots', () => {
    it('rows give the figure, a line and a small chart, grouped by side, in order; a section’s only pot keeps just its figure', () => {
      render(page(household([...history(), ...december()])))
      const household_ = within(screen.getByRole('list', { name: 'Household pots' }))
      expect(household_.getAllByRole('button').map(row => row.getAttribute('aria-label'))).toEqual([
        'Groceries, £140.00 of £300, Heading for about £240',
        'Eating out, £20.00 of £170, Heading for about £20',
      ])
      expect(screen.getByRole('list', { name: 'Household pots' }).querySelectorAll('.trend-pot__line, .trend-pot__mini')).toHaveLength(4)
      // Yours has one pot: its sentence and chart already say where it's heading.
      const yours = screen.getByRole('list', { name: 'Yours pots' })
      expect(within(yours).getAllByRole('button').map(row => row.getAttribute('aria-label'))).toEqual(['Treats, £10.00 of £120'])
      expect(yours.querySelectorAll('.trend-pot__line, .trend-pot__mini')).toHaveLength(0)
      expect(screen.getByRole('region', { name: 'Yours' }).querySelector('.trend-sentence')).toHaveTextContent(/heading for about £10\b/)
      expect(screen.queryByText('Lunches')).toBeNull()
    })

    it('gives a plan as it is set, with its pence, as Home does', () => {
      const document = household([...history(), ...december()])
      editIn(document.budget, '2026-08', items => items.map(row => row.id === 'g' ? { ...row, entryAmountPence: 32547, amountPence: 32547 } : row))
      render(page(document))
      expect(within(screen.getByRole('list', { name: 'Household pots' })).getAllByRole('button')[0]).toHaveTextContent(/^Groceries£140\.00 of £325\.47/)
    })

    it('puts a pot in an account with no owner under Household', () => {
      const document = household([...history(), ...december()])
      document.budget.accounts.find(account => account.id === 'ada-own')!.ownerPersonIds = []
      render(page(document))
      expect(within(screen.getByRole('list', { name: 'Household pots' })).getByRole('button', { name: /^Treats, / })).toBeInTheDocument()
    })

    it('gives one quiet line for fixed costs, and one for spending from a savings pot only when there was some', () => {
      const document = household([...history(), ...december(), tx('2026-12-04', 'holidays', 64000)])
      document.budget.pots.push({ id: 'holidays', name: 'Holidays', accountId: 'joint' })
      document.card!.pots.holidays = { kind: 'saving' }
      render(page(document))
      expect(section('Household')).toHaveTextContent('Fixed costs £1,000 paid')
      expect(section('Household')).toHaveTextContent('Spent from Holidays · £640')
      expect(section('Yours')).not.toHaveTextContent('Fixed costs')
      expect(section('Yours')).not.toHaveTextContent('Spent from')
    })

    it('opens the pot’s panel as a sheet, over the page, and its link opens the record filtered to the pot', () => {
      const onOpenPot = vi.fn()
      render(page(household([...history(), ...december()]), { onOpenPot }))
      fireEvent.click(screen.getByRole('button', { name: /^Groceries, / }))
      const dialog = screen.getByRole('dialog', { name: 'Groceries' })
      expect(within(dialog).getByRole('img', { name: /^Groceries, December 2026: £140\.00 so far/ })).toBeInTheDocument()
      expect(within(dialog).getByText(/^Heading for about £240\. Usually about £/)).toBeInTheDocument()
      fireEvent.click(within(dialog).getByRole('button', { name: 'All Groceries transactions' }))
      expect(onOpenPot).toHaveBeenCalledWith('groceries', '2026-12')
      expect(screen.queryByRole('dialog', { name: 'Groceries' })).toBeNull()
    })

    it('says in a past month’s panel how the pot ended, with no estimate', () => {
      render(page(household([...history(), ...december()]), { month: '2026-11' }))
      fireEvent.click(screen.getByRole('button', { name: /^Groceries, / }))
      const dialog = screen.getByRole('dialog', { name: 'Groceries' })
      expect(within(dialog).getByText(/^Ended at £300 of the £300 plan\./)).toBeInTheDocument()
    })
  })

  describe('sections by whose money it is', () => {
    it('shows each adult by name, and Household, on a shared device', () => {
      window.localStorage.setItem('north.transferPerson', 'both')
      render(page(household([...history(), ...december(), tx('2026-12-12', 'lunches', 4000)])))
      expect(screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent).filter(text => ['Household', 'Ada', 'Ben', 'Yours'].includes(text!))).toEqual(['Household', 'Ada', 'Ben'])
      expect(within(screen.getByRole('list', { name: 'Ben pots' })).getByRole('button', { name: /^Lunches, / })).toBeInTheDocument()
    })

    it('shows only Household and Yours on one person’s device, and leaves out a side with no tracked pots', () => {
      window.localStorage.setItem('north.transferPerson', 'ada')
      const document = household([...history(), ...december()])
      document.card!.pots.treats = { kind: 'carries-over' }
      render(page(document))
      expect(screen.getByRole('region', { name: 'Household' })).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Yours' })).toBeNull()
    })
  })

  describe('Transactions', () => {
    const sortable = () => household([...history(), ...december(), tx('2026-11-14', null, 4000), tx('2026-12-18', null, 11169)])

    it('has the card’s sort task, counting every month on the card but saying only this month’s money, and it opens Sort', () => {
      const onSort = vi.fn()
      render(page(sortable(), { onSort }))
      const link = screen.getByRole('button', { name: /^Sort 2 new transactions/ })
      expect(link).toHaveTextContent('£111.69 isn’t in December’s figures yet')
      fireEvent.click(link)
      expect(onSort).toHaveBeenCalledOnce()
    })

    it('says the task’s own line when none of what is to sort is in the month shown', () => {
      render(page(sortable(), { month: '2026-10' }))
      expect(screen.getByRole('button', { name: /^Sort 2 new transactions/ })).not.toHaveTextContent('figures yet')
    })

    it('has no task when everything is sorted, and counts the month’s transactions', () => {
      const onOpenPot = vi.fn(), onOpenRecord = vi.fn()
      render(page(household([...history(), ...december()]), { onOpenPot, onOpenRecord }))
      expect(screen.queryByRole('button', { name: /^Sort / })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'All 3 December transactions' }))
      expect(onOpenRecord).toHaveBeenCalledWith(undefined)
    })

    it('opens the record to Expecting back and to Payments, with their counts', () => {
      const onOpenRecord = vi.fn()
      const held = tx('2026-12-05', 'groceries', 3000)
      held.sort!.lines[0]!.expectingBack = true
      render(page(household([...history(), ...december(), held, tx('2026-12-08', null, -35000, { kind: 'payment' })]), { onOpenRecord }))
      fireEvent.click(screen.getByRole('button', { name: 'Expecting back · 1' }))
      expect(onOpenRecord).toHaveBeenLastCalledWith('returns')
      fireEvent.click(screen.getByRole('button', { name: 'Payments to Amex · 1' }))
      expect(onOpenRecord).toHaveBeenLastCalledWith('payments')
    })

    it('links to Expecting back only on this month, as the record shows it', () => {
      const held = tx('2026-12-05', 'groceries', 3000)
      held.sort!.lines[0]!.expectingBack = true
      render(page(household([...history(), ...december(), held]), { month: '2026-11' }))
      expect(screen.queryByRole('button', { name: /^Expecting back/ })).toBeNull()
    })

    it('leaves out the links to groups with nothing in them', () => {
      render(page(household([...history(), ...december()])))
      expect(screen.queryByRole('button', { name: /^Expecting back/ })).toBeNull()
      expect(screen.queryByRole('button', { name: /^Payments to/ })).toBeNull()
    })
  })

  it('falls back to the record’s own empty state with no card or nothing uploaded', () => {
    render(page(household([])))
    expect(screen.getByText('Nothing uploaded yet')).toBeInTheDocument()
    cleanup()
    const document = household([])
    document.card = undefined
    render(page(document))
    expect(screen.getByText('Add your card first')).toBeInTheDocument()
  })

  it('is the record when the link says so', () => {
    render(page(household([...history(), ...december()]), { view: 'record' }))
    expect(screen.getByLabelText('Search transactions')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Household' })).toBeNull()
  })
})

it('has the same sections whatever is still to send for the Amex', () => {
  const document = household([...history(), ...december()])
  // Ada's Treats has spending and no plan, so what it owes is all Home has for Ada.
  setMonth(document.budget, '2026-08', itemsIn(document.budget, '2026-08').filter(row => row.id !== 't'))
  document.budget.pots.push({ id: 'amex-pot', name: 'Amex', accountId: 'joint' })
  document.card!.cards = [{ ...card, setAside: { potId: 'amex-pot', fromCloseDate: '2026-12-24' } }]
  const ticked = tickMove(document, 'pot:treats', 'ada', new Date(`${TODAY}T10:00:00`), TODAY)
  expect(movesModel(document, TODAY).accounts.flatMap(account => account.rows).find(row => row.key === 'pot:treats')).toMatchObject({ pence: 1000 })
  expect(ticked).not.toBe(document)
  const headings = () => [...window.document.querySelectorAll('.trend-section h2')].map(node => node.textContent)
  const { unmount } = render(page(document))
  const before = headings()
  unmount()
  render(page(ticked))
  expect(before).toEqual(headings())
  expect(before).toEqual(['Household'])
})
