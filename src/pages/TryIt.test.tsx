// @vitest-environment jsdom
import { useEffect, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { householdState } from '../domain/householdState'
import { planFit } from '../domain/sectionsModel'
import { januaryOver, tryItExample } from '../test/tryItExample'
import { TryIt } from './TryIt'

afterEach(() => { cleanup(); window.localStorage.clear() })

const changed = vi.fn()
let latest: BudgetDocument
function Harness({ start, want, month = '2027-01' }: { start: BudgetDocument; want?: number; month?: string }) {
  const [document, setDocument] = useState(start)
  useEffect(() => { latest = document }, [document])
  return <TryIt document={document} setDocument={value => { changed(); setDocument(value) }} month={month} today="2026-12-16" person="ben" want={want} onBack={() => {}}/>
}
const open = (start = tryItExample()) => { changed.mockClear(); render(<Harness start={start}/>); return start }
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const spares = (month: string) => planFit(latest, month).perPerson.map(row => row.spare)

function goal() {
  type('Amount', '3000')
  type('Pot', 'car')
  type('By', '2027-08')
  press('Choose pots')
  for (const name of ['Groceries', 'Holidays', 'Ada’s Treats']) fireEvent.click(screen.getByRole('checkbox', { name }))
}

describe('We want…', () => {
  it('answers with what the pot has, what it needs and the ways to find it', () => {
    open()
    expect(screen.getByText('Nothing changes until you apply it')).toBeVisible()
    goal()
    expect(screen.getByText('Car deposit has £800.00 and gets £200.00 a month. By 31 Aug that’s £2,400.00.')).toBeVisible()
    expect(screen.getByText('£600.00 short: it needs £75.00 a month more, from January')).toBeVisible()
    expect(screen.getByText('Ways to find £75.00 a month')).toBeVisible()
    expect(screen.getByText('£16.00 a month: still £59.00 short')).toBeVisible()
    expect(screen.getByText('Spare £16.00 · Going out −£40.00 · your Treats −£19.00')).toBeVisible()
    expect(screen.getByText('30 Nov 2027, with no cuts')).toBeVisible()
    expect(screen.getByText('3 months later')).toBeVisible()
    expect(screen.getByText('January would fit · £0.00 to spare')).toBeVisible()
    expect(screen.getByRole('list', { name: 'What it changes' })).toHaveTextContent('Car deposit top-up')
    expect(screen.getByText(/^Payday flags the \d+ transfers that change$/)).toBeVisible()
    expect(changed).not.toHaveBeenCalled()
  })

  it('applies from January, and Undo takes it back', () => {
    const start = open()
    goal()
    press('Apply from January')
    expect(spares('2027-01')).toEqual([0, 0])
    expect(screen.getByText('3 changes from January')).toBeVisible()
    press('Undo')
    expect(latest.budget.snapshots).toEqual(start.budget.snapshots)
  })

  it('names the year when the date is past this year’s months', () => {
    open()
    type('Amount', '3000')
    type('Pot', 'car')
    type('By', '2029-08')
    expect(screen.getByText('Car deposit has £800.00 and gets £200.00 a month. By 31 Aug 2029 that’s £7,200.00.')).toBeVisible()
  })

  it('saves a scenario without touching the plan', () => {
    const start = open()
    goal()
    press('Save as a scenario')
    const sheet = screen.getByRole('dialog', { name: 'Save as a scenario' })
    expect(within(sheet).getByLabelText('Name')).toHaveValue('Car deposit')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))
    expect(latest.scenarios).toHaveLength(1)
    expect(latest.budget).toBe(start.budget)
    expect(screen.getByText('We want · £3,000.00 by 31 Aug · Wed 16 Dec')).toBeVisible()
    expect(screen.getByText('Saved ones don’t touch the plan or payday')).toBeVisible()
  })

  it('asks what a pot has when it was never checked, and answers nothing until then', () => {
    open()
    type('Amount', '3000')
    type('Pot', 'holidays')
    type('By', '2027-08')
    expect(screen.getByLabelText('It has')).toHaveValue('')
    expect(screen.queryByText(/By 31 Aug that’s/)).toBeNull()
    type('It has', '100')
    expect(screen.getByText(/^Holidays has £100\.00 and gets £400\.00 a month/)).toBeVisible()
  })
})

describe('If we cut…', () => {
  function wedding() {
    press('If we cut…')
    type('Cut pot 1', 'going-out')
    type('Cut 1 amount', '100')
    press('Add a pot')
    type('Cut pot 2', 'ada-treats')
    type('Cut 2 amount', '50')
    type('For', '6')
    type('From', '2027-02')
    type('Into', 'new')
    type('New pot name', 'Wedding')
    type('New pot account', 'joint')
  }

  it('says what it comes to, and ↵ saves', () => {
    open()
    wedding()
    expect(screen.getByText('£900.00 by 31 Jul')).toBeVisible()
    expect(screen.getByText('£150.00 a month into Wedding · the plan still fits')).toBeVisible()
    expect(screen.getByText('You: £56.96 a month of it · £9.11 to spare')).toBeVisible()
    expect(screen.getByText('From August the cuts end by themselves')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Apply from February' })).toBeEnabled()
    expect(changed).not.toHaveBeenCalled()
    fireEvent.submit(screen.getByRole('form', { name: 'If we cut' }))
    const sheet = screen.getByRole('dialog', { name: 'Save as a scenario' })
    expect(within(sheet).getByLabelText('Name')).toHaveValue('Wedding')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))
    expect(latest.scenarios![0]).toMatchObject({ name: 'Wedding', kind: 'cut', months: 6, from: '2027-02' })
    expect(screen.getByText('If we cut · £900.00 by 31 Jul · Wed 16 Dec')).toBeVisible()
  })

  it('opens a saved one back into the form, and deletes it', () => {
    open()
    wedding()
    press('Save as a scenario')
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Save as a scenario' })).getByRole('button', { name: 'Save' }))
    press('We want…')
    press('Open Wedding')
    expect(screen.getByText('£900.00 by 31 Jul')).toBeVisible()
    press('Delete Wedding')
    expect(latest.scenarios).toBeUndefined()
  })
})

it('lists a saved one whose pot is gone, and doesn’t open it', () => {
  const start = tryItExample()
  start.scenarios = [{ id: 's1', name: 'Old plan', savedAt: '2026-12-14T09:00:00.000Z', kind: 'cut', cuts: [{ potId: 'deleted', pence: 100 }], months: 6, from: '2027-02', into: { potId: 'car' } }]
  open(start)
  expect(screen.getByText('This pot is gone')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Open Old plan' })).toBeDisabled()
})

describe('Make January fit', () => {
  const over = () => {
    changed.mockClear()
    const start = januaryOver(tryItExample())
    render(<Harness start={{ ...start, workflow: { setupComplete: true } }} want={11800}/>)
    return start
  }
  const task = () => householdState(latest, '2026-12-21', 'ben').tasks.find(row => row.kind === 'make-fit')

  it('opens set to the gap, with why and three ways', () => {
    over()
    expect(screen.getByText('We want £118.00 a month, from January')).toBeVisible()
    const why = screen.getByRole('list', { name: 'Why' })
    expect(why).toHaveTextContent('Groceries')
    expect(why).toHaveTextContent('Gym')
    expect(why).toHaveTextContent('Photo album')
    expect(screen.getByRole('radio', { name: /^Drop Photo album and find £50\.00 more/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /^Choose the cuts/ })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: /^Spread it over the flexible pots by share/ })).not.toBeChecked()
    expect(changed).not.toHaveBeenCalled()
  })

  it('applies chosen cuts once the month fits, and Undo brings the task back', () => {
    const start = over()
    expect(task()).toBeDefined()
    type('Cut from Going out', '80')
    expect(screen.getByRole('radio', { name: /^Choose the cuts/ })).toBeChecked()
    expect(screen.getByText('Still £38.00 to find')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Apply from January' })).toBeDisabled()
    type('Cut from Holidays', '54')
    expect(screen.getByText('January fits · £16.00 to spare')).toBeVisible()
    press('Apply from January')
    expect(spares('2027-01')).toEqual([911, 689])
    expect(screen.getByRole('status')).toHaveTextContent('January fits')
    expect(task()).toBeUndefined()
    press('Undo')
    expect(latest.budget.snapshots).toEqual(start.budget.snapshots)
    expect(task()).toBeDefined()
  })
})
