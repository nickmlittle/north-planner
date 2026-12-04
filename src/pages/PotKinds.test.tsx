// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { householdState } from '../domain/householdState'
import { checkPotBalance } from '../domain/potBalances'
import { savePotKind } from '../domain/potKinds'
import { potLines } from '../domain/sectionsModel'
import { PotDetail } from './SpendingMonth'

const onCheck = vi.fn()
afterEach(() => { cleanup(); onCheck.mockClear() })

// jsdom has no matchMedia, so this is the phone layout.
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-11-11'
type Doc = ReturnType<typeof seed>
const page = (document: Doc, potId: string, today = TODAY, withState = false) => render(<PotDetail document={document} setDocument={() => {}} potId={potId} month="2026-11" today={today} onBack={() => {}} onCheck={onCheck} {...withState ? { state: householdState(document, today) } : {}}/>)
const openAfford = () => fireEvent.click(screen.getByRole('button', { name: 'Can we afford…' }))
const tryAmount = (value: string) => fireEvent.change(screen.getByLabelText('Before you spend it'), { target: { value } })
const answer = () => window.document.getElementById('pot-try-answer')!.textContent
const lead = () => screen.getByRole('region', { name: /: the answer$/ })

it('a Tracked pot leads with Home’s line word for word, and one forward figure (K1, K6)', () => {
  const document = seed()
  const home = householdState(document, TODAY).spending!.pots.find(pot => pot.potId === 'groceries')!
  page(document, 'groceries', TODAY, true)
  expect(within(lead()).getByText(home.guidance)).toBeInTheDocument()
  expect(home.guidance).toMatch(/about £\d+ a week/)
  expect(within(lead()).getByText(`£${(home.spentPence / 100).toFixed(2)} of £${(home.plannedPence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 })} spent`)).toBeInTheDocument()
  // Never "about £X a day", "This week" or a run-out sentence beside it.
  expect(screen.queryByText(/a day|This week|This weekend|runs out around/i)).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Last 3 months' })).not.toBeInTheDocument()
})

it('a Tracked pot with nothing spent this month or last says "nothing spent yet", with no weekly figure (K6)', () => {
  const document = seed()
  document.card!.transactions = document.card!.transactions.filter(row => !row.sort?.lines.some(line => line.destination.kind === 'pot' && line.destination.potId === 'groceries'))
  page(document, 'groceries')
  expect(within(lead()).getByText(/^£[\d,.]+ left · nothing spent yet$/)).toBeInTheDocument()
  expect(screen.queryByText(/a week|a day/)).not.toBeInTheDocument()
})

it('Can we afford… answers with the one figure, or over, and saves nothing', () => {
  const document = seed()
  const before = JSON.stringify(document)
  page(document, 'groceries')
  openAfford()
  expect(screen.getByRole('dialog', { name: 'Can we afford…' })).toHaveAccessibleDescription('An amount and a pot. Nothing is saved.')
  expect(screen.getByLabelText('Which pot')).toHaveValue('groceries')
  expect(answer()).toBe('Type an amount to see.')
  tryAmount('10')
  expect(answer()).toMatch(/^£[\d,.]+ left · about £\d+ a week/)
  tryAmount('5000')
  expect(answer()).toMatch(/^£[\d,.]+ over\..+, the buffer, isn’t checked yet, so North can’t say if it covers this\. Check pots adds it\./)
  tryAmount('abc')
  expect(answer()).toBe('Enter an amount, like 42.50.')
  expect(JSON.stringify(document)).toBe(before)
})

it('a typical shop moved into Can we afford…: Use it fills in the amount', () => {
  page(seed(), 'groceries')
  openAfford()
  expect(screen.getByText(/^A typical shop is £\d/)).toHaveTextContent(/average of \d+/)
  fireEvent.click(screen.getByRole('button', { name: 'Use it' }))
  expect((screen.getByLabelText('Before you spend it') as HTMLInputElement).value).toMatch(/^\d+\.\d{2}$/)
  expect(answer()).toMatch(/^£/)
})

it('names the gap: last month’s money left, and only an unnamed gap is Not explained (§2.7 rule 2)', () => {
  // A check at what North expects: October isn't closed, so what it left (here, its over) is a named part, not a gap.
  const seeded = seed()
  const monzo = potLines(seeded, '2026-11', TODAY).find(line => line.potId === 'groceries')!.monzo!
  const document = checkPotBalance(seeded, 'groceries', monzo.expected - (monzo.parts.notExplained ?? 0), new Date('2026-11-10T09:00:00Z'))
  page(document, 'groceries')
  const money = screen.getByRole('region', { name: 'Its money' })
  expect(within(money).getByText(/^£[\d,.]+ is October’s (money left · stays|over · covered) when October closes$/)).toBeInTheDocument()
  expect(within(money).queryByText(/not explained/i)).not.toBeInTheDocument()
  cleanup()
  // A check that doesn't add up leaves a part North can't name: that one, and only that one, says Not explained.
  page(checkPotBalance(document, 'groceries', 1000, new Date('2026-11-10T10:00:00Z')), 'groceries')
  const gap = screen.getByRole('region', { name: 'Its money' }).querySelector<HTMLElement>('.pot-gap.is-different')!
  expect(gap).toHaveTextContent(/^−?£[\d,.]+ not explained · Check$/)
  expect(within(gap).getByRole('button', { name: 'Check Monzo' })).toBeInTheDocument()
  expect(screen.getByText(/^£10\.00 in Monzo/)).toBeInTheDocument()
})

it('a carry pot leads with what’s spare after the bills due before payday, and its money counts the bills paid', () => {
  page(seed(), 'bills')
  expect(within(lead()).getByText(/^£[\d,.]+ spare after £[\d,.]+ due before payday$/)).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Its money' })).getByText(/^£[\d,.]+ in Monzo( · £[\d,.]+ of it the Amex’s, to move)? · \d+ of \d+ bills? paid$/)).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'This month' })).not.toBeInTheDocument()
  expect(screen.queryByText(/^Planned$/)).not.toBeInTheDocument()
})

it('a Funded only pot leads with what went in and its Amex spend, and whose it is to check (C8)', () => {
  page(seed(), 'ada-spend')
  expect(within(lead()).getByText(/^£[\d,.]+ in · £[\d,.]+ on the Amex$/)).toBeInTheDocument()
  expect(screen.queryByText(/Left this month|a day|a week/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Can we afford…' })).not.toBeInTheDocument()
  // Its money is the balance only once it's been checked: until then, just the Amex's share still in it (C4).
  expect(within(screen.getByRole('region', { name: 'Its money' })).getByText(/^£[\d,.]+ here is the Amex’s, to move$/)).toBeInTheDocument()
  expect(screen.queryByText(/in Starling/)).not.toBeInTheDocument()
  expect(screen.getByText(/^Not checked · Ada’s to check ·/)).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'On the Amex' })).toBeInTheDocument()
})

it('a Save-up pot with no spending has no weekly figure, and shows its ins and outs and balance by month (K6)', () => {
  const document = checkPotBalance(savePotKind(seed(), 'holidays', 'saving'), 'holidays', 100000, new Date('2026-10-31T10:00:00Z'))
  document.ticks = { '2026-11': { 'household:move:holidays': { amountPence: 40000, at: '2026-11-01T09:00:00.000Z' } } }
  page(document, 'holidays')
  expect(within(lead()).getByText('£1,400.00 · +£400.00 in November')).toBeInTheDocument()
  expect(screen.queryByText(/a week|a day|nothing spent/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Can we afford…' })).not.toBeInTheDocument()
  expect(screen.getByText('Put by November').nextElementSibling).toHaveTextContent('£400.00')
  const months = screen.getByLabelText('Balance by month')
  expect(within(months).getByText('October 2026').parentElement).toHaveTextContent('£1,000.00')
})

it('lists Carried over by month and the months, with "before the plan" for a month before it (D13, §2.7 rule 4)', () => {
  const document = seed()
  document.card!.months['2026-10'] = { closedAt: 'x', leftovers: { groceries: 5000 } }
  page(document, 'groceries')
  const carried = screen.getByLabelText('Carried over by month')
  expect(within(carried).getByText('October 2026').nextElementSibling).toHaveTextContent('£50.00')
  const months = screen.getByLabelText('Spent by month')
  expect(within(months).getByText('October 2026').parentElement).toHaveTextContent(/£[\d,.]+ of £[\d,.]+/)
  expect(months).not.toHaveTextContent(/over against £0\.00/)
  expect(months.textContent).toMatch(/before the plan|left|over/)
})

it('has no Carried over or Months with nothing to show', () => {
  const document = seed()
  document.card!.transactions = document.card!.transactions.filter(row => row.date.startsWith('2026-11'))
  page(document, 'groceries')
  expect(screen.queryByRole('heading', { name: /^Carried over/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Months' })).not.toBeInTheDocument()
})

it('says when the pot was checked, and Check opens Check pots for this pot (K10)', () => {
  page(checkPotBalance(seed(), 'groceries', 84000, new Date('2026-11-02T09:00:00Z')), 'groceries')
  const checked = screen.getByText(/^(Matched|Checked) Monzo · Mon 2 Nov/)
  fireEvent.click(within(checked).getByRole('button', { name: 'Check Monzo' }))
  expect(onCheck).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
