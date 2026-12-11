// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, newBudgetDocument } from '../domain/budgetDocument'
import { TopUpPicker } from './TopUpPicker'

afterEach(cleanup)

// Ada and Ben's baseline (example figures): the Amex is paid from Monzo Joint.
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-12-09'
const AMEX_POT = { kind: 'pot', potId: 'amex-pot' } as const

it('asks Where do you want to take £X from? with Monzo Joint chosen', () => {
  render(<TopUpPicker document={seed()} target={AMEX_POT} shortPence={580} today={TODAY} onSteps={() => {}}/>)
  const question = screen.getByRole('group', { name: 'Where do you want to take £5.80 from?' })
  expect(within(question).getByRole('radio', { name: /^Monzo Joint( · North has .+)?$/ })).toBeChecked()
  // Every other account and pot is listed too, never the pot being topped up; a pot North knows shows what it has.
  expect(within(question).getAllByRole('radio').length).toBeGreaterThan(3)
  expect(within(question).queryByRole('radio', { name: /^Amex/ })).not.toBeInTheDocument()
  expect(within(question).getByRole('radio', { name: /^Bills · Monzo Joint · North has £[\d,]+\.\d\d$/ })).toBeInTheDocument()
  // The whole amount comes from the first choice unless it's lowered.
  expect(within(question).getByLabelText('Amount')).toHaveValue('5.80')
})

it('shows £Y still to find and asks again', () => {
  render(<TopUpPicker document={seed()} target={AMEX_POT} shortPence={580} today={TODAY} onSteps={() => {}}/>)
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '2.00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  expect(screen.getByText('£3.80 still to find')).toBeInTheDocument()
  const again = screen.getByRole('group', { name: 'Where do you want to take £3.80 from?' })
  // Monzo Joint is already a step: the next source is chosen, with what's still to find.
  expect(within(again).queryByRole('radio', { name: /^Monzo Joint( · North has .+)?$/ })).not.toBeInTheDocument()
  expect(within(again).getAllByRole('radio')[0]).toBeChecked()
  expect(within(again).getByLabelText('Amount')).toHaveValue('3.80')
})

it('each source becomes one step row ticked once made', () => {
  const onSteps = vi.fn()
  render(<TopUpPicker document={seed()} target={AMEX_POT} shortPence={580} today={TODAY} now={() => new Date('2026-12-09T09:00:00.000Z')} onSteps={onSteps}/>)
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '2.00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  fireEvent.click(within(screen.getByRole('group', { name: /^Where do you want to take £3\.80 from\?$/ })).getByRole('radio', { name: /^Holidays/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  // Nothing still to find: no more questions, one step row per source.
  expect(screen.queryByRole('group', { name: /^Where do you want/ })).not.toBeInTheDocument()
  const steps = screen.getAllByRole('listitem')
  expect(steps.map(step => step.textContent)).toEqual([expect.stringMatching(/^Move from Monzo Joint into the Amex pot£2\.00/), expect.stringMatching(/^Move from Holidays · Monzo Joint into the Amex pot£3\.80/)])
  fireEvent.click(screen.getByRole('button', { name: 'Move from Monzo Joint into the Amex pot done' }))
  expect(onSteps).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Move from Holidays · Monzo Joint into the Amex pot done' }))
  expect(screen.getByRole('button', { name: 'Move from Holidays · Monzo Joint into the Amex pot done' })).toHaveAttribute('aria-pressed', 'true')
  // Ticked on the page's day, not the clock's.
  expect(screen.getAllByText('Ticked Wed 9 Dec')).toHaveLength(2)
  expect(onSteps).toHaveBeenCalledWith([{ source: { kind: 'account', accountId: 'joint' }, pence: 200 }, { source: { kind: 'pot', potId: 'holidays' }, pence: 380 }])
})

it('a source with no known balance can be chosen and typed into, and £Y still to find stays until the steps cover it', () => {
  const onSteps = vi.fn()
  render(<TopUpPicker document={seed()} target={AMEX_POT} shortPence={580} today={TODAY} onSteps={onSteps}/>)
  const question = screen.getByRole('group', { name: 'Where do you want to take £5.80 from?' })
  const unknown = within(question).getAllByRole('radio').find(radio => !/North has/.test(radio.closest('label')!.textContent!))!
  fireEvent.click(unknown)
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '1.00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  expect(screen.getByText('£4.80 still to find')).toBeInTheDocument()
  fireEvent.click(screen.getAllByRole('button', { name: / done$/ })[0]!)
  expect(onSteps).not.toHaveBeenCalled()
  expect(screen.getByText('£4.80 still to find')).toBeInTheDocument()
  // The rest from the next source: the line goes, and the top-up is made once both steps are ticked.
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  expect(screen.queryByText(/still to find/)).not.toBeInTheDocument()
  for (const button of screen.getAllByRole('button', { name: / done$/ })) if (button.getAttribute('aria-pressed') !== 'true') fireEvent.click(button)
  expect(onSteps).toHaveBeenCalledTimes(1)
  expect(onSteps.mock.calls[0]![0].reduce((sum: number, step: { pence: number }) => sum + step.pence, 0)).toBe(580)
})

it('with nowhere to take it from at all, says so and offers no start again', () => {
  const document = newBudgetDocument()
  document.budget.accounts = [{ id: 'only', name: 'Current account', ownerPersonIds: [] }]
  render(<TopUpPicker document={document} target={{ kind: 'account', accountId: 'only' }} shortPence={580} today={TODAY} onSteps={() => {}}/>)
  expect(screen.getByText('There’s no other account or pot to take £5.80 from.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start again' })).not.toBeInTheDocument()
})

it('with every source used and money still to find, says so and can start again', () => {
  render(<TopUpPicker document={seed()} target={AMEX_POT} shortPence={100000000} today={TODAY} onSteps={() => {}}/>)
  while (screen.queryByRole('button', { name: 'Take it from here' })) {
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '0.01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  }
  expect(screen.getByText(/^Every account and pot is in a step\./)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Start again' }))
  expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  expect(screen.getByRole('group', { name: 'Where do you want to take £1,000,000.00 from?' })).toBeInTheDocument()
})
