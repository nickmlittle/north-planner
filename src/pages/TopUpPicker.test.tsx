// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, newBudgetDocument } from '../domain/budgetDocument'
import { TopUpPicker } from './TopUpPicker'

afterEach(() => { cleanup(); window.localStorage.clear() })

// Ada and Ben's baseline (example figures): the Amex is paid from Monzo Joint.
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-12-09'
const AMEX_POT = { kind: 'pot', potId: 'amex-pot' } as const

it('asks Where do you want to take £X from? Monzo Joint first and nothing chosen', () => {
  render(<TopUpPicker document={seed()} target={AMEX_POT} shortPence={580} today={TODAY} onSteps={() => {}}/>)
  const question = screen.getByRole('group', { name: 'Where do you want to take £5.80 from?' })
  expect(within(question).getAllByRole('radio')[0]).toBe(within(question).getByRole('radio', { name: /^Monzo Joint( .+ after.*)?$/ }))
  for (const radio of within(question).getAllByRole('radio')) expect(radio).not.toBeChecked()
  expect(screen.getByRole('button', { name: 'Take it from here' })).toBeDisabled()
  // Every other account and pot is listed too, never the pot being topped up; a pot North knows shows what it has.
  expect(within(question).getAllByRole('radio').length).toBeGreaterThan(3)
  expect(within(question).queryByRole('radio', { name: /^Amex/ })).not.toBeInTheDocument()
  expect(within(question).getByRole('radio', { name: /^Bills · Monzo Joint £[\d,]+\.\d\d now, −?£[\d,]+\.\d\d after$/ })).toBeInTheDocument()
  // The whole amount comes from the choice unless it's lowered.
  expect(within(question).getByLabelText('Amount')).toHaveValue('5.80')
})

it('shows £Y still to find and asks again', () => {
  render(<TopUpPicker document={seed()} target={AMEX_POT} shortPence={580} today={TODAY} onSteps={() => {}}/>)
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '2.00' } })
  chooseFirst(screen)
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  expect(screen.getByText('£3.80 still to find')).toBeInTheDocument()
  const again = screen.getByRole('group', { name: 'Where do you want to take £3.80 from?' })
  // Monzo Joint is already a step, and nothing is chosen for the rest.
  expect(within(again).queryByRole('radio', { name: /^Monzo Joint( .+ after.*)?$/ })).not.toBeInTheDocument()
  expect(within(again).getAllByRole('radio')[0]).not.toBeChecked()
  expect(within(again).getByLabelText('Amount')).toHaveValue('3.80')
})

it('each source becomes one move ticked once made', () => {
  const onSteps = vi.fn()
  render(<TopUpPicker document={seed()} target={AMEX_POT} shortPence={580} today={TODAY} now={() => new Date('2026-12-09T09:00:00.000Z')} onSteps={onSteps}/>)
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '2.00' } })
  chooseFirst(screen)
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  fireEvent.click(within(screen.getByRole('group', { name: /^Where do you want to take £3\.80 from\?$/ })).getByRole('radio', { name: /^Holidays/ }))
  chooseFirst(screen)
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  // Nothing still to find: no more questions, one step row per source.
  expect(screen.queryByRole('group', { name: /^Where do you want/ })).not.toBeInTheDocument()
  const steps = screen.getAllByRole('listitem')
  expect(steps.map(step => step.textContent)).toEqual([expect.stringMatching(/^Move £2\.00 from Monzo Joint into the Amex pot/), expect.stringMatching(/^Move £3\.80 from Holidays · Monzo Joint into the Amex pot/)])
  fireEvent.click(within(steps[0]!).getByRole('button', { name: 'Sent it' }))
  expect(onSteps).not.toHaveBeenCalled()
  fireEvent.click(within(steps[1]!).getByRole('button', { name: 'Sent it' }))
  expect(within(steps[1]!).getByRole('button', { name: 'Undo' })).toBeInTheDocument()
  // Ticked on the page's day, not the clock's.
  expect(screen.getAllByText('Sent 9 December')).toHaveLength(2)
  expect(onSteps).toHaveBeenCalledWith([{ source: { kind: 'account', accountId: 'joint' }, pence: 200 }, { source: { kind: 'pot', potId: 'holidays' }, pence: 380 }])
})

it('a source with no known balance can be chosen and typed into, and £Y still to find stays until the steps cover it', () => {
  const onSteps = vi.fn()
  render(<TopUpPicker document={seed()} target={AMEX_POT} shortPence={580} today={TODAY} onSteps={onSteps}/>)
  const question = screen.getByRole('group', { name: 'Where do you want to take £5.80 from?' })
  const unknown = within(question).getAllByRole('radio').find(radio => !/ now, /.test(radio.closest('label')!.textContent!))!
  fireEvent.click(unknown)
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '1.00' } })
  chooseFirst(screen)
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  expect(screen.getByText('£4.80 still to find')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
  expect(onSteps).not.toHaveBeenCalled()
  expect(screen.getByText('£4.80 still to find')).toBeInTheDocument()
  // The rest from the next source: the line goes, and the top-up is made once both steps are ticked.
  chooseFirst(screen)
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  expect(screen.queryByText(/still to find/)).not.toBeInTheDocument()
  for (const button of screen.getAllByRole('button', { name: 'Sent it' })) fireEvent.click(button)
  expect(onSteps).toHaveBeenCalledTimes(1)
  expect(onSteps.mock.calls[0]![0].reduce((sum: number, step: { pence: number }) => sum + step.pence, 0)).toBe(580)
})

it('keeps a chosen move’s amount when what’s short changes, and asks for the rest', () => {
  const onSteps = vi.fn()
  const picker = (shortPence: number) => <TopUpPicker document={seed()} target={AMEX_POT} shortPence={shortPence} today={TODAY} onSteps={onSteps}/>
  const { rerender } = render(picker(580))
  chooseFirst(screen)
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  for (const [short, left] of [[200, null], [0, null], [900, '£3.20 still to find'], [100, null]] as const) {
    rerender(picker(short))
    expect(screen.getByRole('listitem')).toHaveTextContent(/^Move £5\.80 from Monzo Joint into the Amex pot/)
    if (left) expect(screen.getByText(left)).toBeInTheDocument()
    else expect(screen.queryByText(/still to find/)).not.toBeInTheDocument()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
  expect(onSteps).toHaveBeenCalledWith([{ source: { kind: 'account', accountId: 'joint' }, pence: 580 }])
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
    chooseFirst(screen)
    fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  }
  expect(screen.getByText(/^Every account and pot is in a step\./)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Start again' }))
  expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  expect(screen.getByRole('group', { name: 'Where do you want to take £1,000,000.00 from?' })).toBeInTheDocument()
})

it('after Start again, asks only for what wasn’t sent and hands over the sent moves with the new ones', () => {
  const document = newBudgetDocument()
  document.budget.accounts = [{ id: 'bills', name: 'Bills', ownerPersonIds: [] }, { id: 'spare', name: 'Spare', ownerPersonIds: [] }]
  const onSteps = vi.fn()
  render(<TopUpPicker document={document} target={{ kind: 'account', accountId: 'bills' }} shortPence={580} today={TODAY} onSteps={onSteps}/>)
  const takeFirst = (amount: string) => {
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: amount } })
    chooseFirst(screen)
    fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
  }
  takeFirst('1.00')
  fireEvent.click(screen.getByRole('button', { name: 'Start again' }))
  expect(screen.getByRole('group', { name: 'Where do you want to take £4.80 from?' })).toBeInTheDocument()
  takeFirst('4.80')
  expect(onSteps).toHaveBeenCalledTimes(1)
  expect(onSteps.mock.calls[0]![0]).toEqual([1, 4.8].map(pounds => ({ source: { kind: 'account', accountId: 'spare' }, pence: Math.round(pounds * 100) })))
})

it('shows only what a source has now when taking the amount would leave less than nothing', () => {
  const document = seed()
  document.card!.accounts = { joint: { checkedBalance: { pence: 18000, at: '2026-12-09T08:00:00.000Z' } } }
  render(<TopUpPicker document={document} target={{ kind: 'pot', potId: 'ada-spend' }} shortPence={20000} today={TODAY} onSteps={() => {}}/>)
  expect(screen.getByRole('radio', { name: /^Monzo Joint £/ })).toHaveAccessibleName(/^Monzo Joint £180\.00 now( household money)?$/)
})

it.each([
  ['nothing is saved per tick', undefined, '£9.00', '£4.20'],
  ['each tick is saved', () => {}, '£10.00', '£5.20'],
])('after Start again, when %s, what a source holds allows for what was sent', (_when, onTick, now, after) => {
  const document = newBudgetDocument()
  document.budget.accounts = [{ id: 'bills', name: 'Bills', ownerPersonIds: [] }, { id: 'spare', name: 'Spare', ownerPersonIds: [] }]
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: {}, accounts: { spare: { checkedBalance: { pence: 1000, at: '2026-12-09T08:00:00.000Z' } } } }
  render(<TopUpPicker document={document} target={{ kind: 'account', accountId: 'bills' }} shortPence={580} today={TODAY} onSteps={() => {}} {...onTick ? { onTick } : {}}/>)
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '1.00' } })
  chooseFirst(screen)
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
  fireEvent.click(screen.getByRole('button', { name: 'Start again' }))
  expect(screen.getByRole('radio')).toHaveAccessibleName(`Spare ${now} now, ${after} after`)
})

it('after Start again, warns against what is left in a source once the sent money is out', () => {
  const document = newBudgetDocument()
  document.budget.accounts = [{ id: 'bills', name: 'Bills', ownerPersonIds: [] }, { id: 'spare', name: 'Spare', ownerPersonIds: [] }]
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: {}, accounts: { spare: { checkedBalance: { pence: 500, at: '2026-12-09T08:00:00.000Z' } } } }
  render(<TopUpPicker document={document} target={{ kind: 'account', accountId: 'bills' }} shortPence={580} today={TODAY} onSteps={() => {}}/>)
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '1.00' } })
  chooseFirst(screen)
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
  fireEvent.click(screen.getByRole('button', { name: 'Start again' }))
  chooseFirst(screen)
  expect(screen.getByText('North has only £4.00 there.')).toBeInTheDocument()
})

it('shows what each source has now and after, and says whose it is when it’s the other side', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const document = seed()
  document.card!.accounts = { joint: { checkedBalance: { pence: 18000, at: '2026-12-09T08:00:00.000Z' } }, ada: { checkedBalance: { pence: 50000, at: '2026-12-09T08:00:00.000Z' } } }
  render(<TopUpPicker document={document} target={{ kind: 'pot', potId: 'ada-spend' }} shortPence={4500} today={TODAY} onSteps={() => {}}/>)
  const joint = () => screen.getByRole('radio', { name: /^Monzo Joint £/ })
  expect(joint()).toHaveAccessibleName('Monzo Joint £180.00 now, £135.00 after household money')
  expect(screen.getAllByRole('radio')[1]).toBe(joint())
  expect(screen.getAllByRole('radio')[0]).not.toHaveAccessibleName(/money$/)
  for (const radio of screen.getAllByRole('radio', { name: /Ben/ })) expect(radio).toHaveAccessibleName(/Ben’s money/)
  for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked()
  // After follows the amount typed, never more than is still to find.
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '10.00' } })
  expect(joint()).toHaveAccessibleName(/£180\.00 now, £170\.00 after/)
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '999' } })
  expect(joint()).toHaveAccessibleName(/£135\.00 after/)
})

it('calls your own pot your money for a household pot', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  render(<TopUpPicker document={seed()} target={AMEX_POT} shortPence={580} today={TODAY} onSteps={() => {}}/>)
  expect(screen.getAllByRole('radio', { name: /your money$/ }).length).toBeGreaterThan(0)
})

/** Nothing is chosen for you: take the first source unless one already is. */
function chooseFirst(within_: { queryAllByRole: (role: 'radio') => HTMLElement[] }) {
  const radios = within_.queryAllByRole('radio') as HTMLInputElement[]
  if (radios.length && !radios.some(radio => radio.checked)) fireEvent.click(radios[0]!)
}
