// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { householdState } from '../domain/householdState'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps } from '../domain/transferTicks'
import { sectionTarget, type PotLine } from '../domain/sectionsModel'
import { SpendingScreen } from './SpendingScreen'
import { exceptionTask, potLineText } from './spendingPageRows'

afterEach(() => { cleanup(); window.localStorage.clear() })

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-11-11'
const page = (props: { onOpenTarget?: (target: unknown) => void; onOpenPot?: (potId: string | null, month?: string) => void } = {}) =>
  <SpendingScreen document={seed()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} onOpenPot={props.onOpenPot ?? (() => {})} onSort={() => {}} onOpenTarget={props.onOpenTarget} today={TODAY}/>

describe('Spending’s page (sections plan §1.4, PR 9)', () => {
  it('shows every pot: Tracked under Home’s section, Bills and savings, and the Amex pot as a link', () => {
    const onOpenPot = vi.fn()
    render(page({ onOpenPot }))
    const document = seed()
    const amexPot = document.card!.cards[0]!.setAside!.potId
    for (const pot of document.budget.pots.filter(row => row.id !== amexPot)) {
      expect(screen.getAllByRole('button', { name: new RegExp(`^(Open )?${pot.name}\\b`) }).length).toBeGreaterThan(0)
    }
    expect(screen.getByRole('button', { name: /^The .* pot$/ })).toBeInTheDocument()
    // Home's Spending section word for word: the freshness line, then each Tracked pot.
    expect(screen.getByRole('heading', { level: 2, name: 'Tracked pots' })).toBeInTheDocument()
    expect(window.document.querySelector('.home-fresh')).not.toBeNull()
    expect(within(screen.getByRole('list', { name: 'Bills and savings' })).getByRole('button', { name: /^Bills: / })).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('list', { name: 'Bills and savings' })).getByRole('button', { name: /^Bills: / }))
    expect(onOpenPot).toHaveBeenCalledWith('bills', '2026-11')
  })

  it('has one exception line, Home’s own task sentence, and it lands where Home’s task does', () => {
    // December's payday all ticked on Mon 30 Nov: checking pots is Spending's one exception.
    const document = seed()
    const steps = paydaySteps(monthPaydayPlans(document, '2026-12').plans)
    document.ticks = { ...document.ticks, '2026-12': Object.fromEntries(steps.map(step => [step.key, { amountPence: step.amountPence, at: '2026-11-30T09:00:00.000Z' }])) }
    const onOpenTarget = vi.fn()
    render(<SpendingScreen document={document} setDocument={() => {}} month="2026-12" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} onOpenTarget={onOpenTarget} today="2026-11-30"/>)
    const state = householdState(document, '2026-11-30')
    const task = exceptionTask(state)!
    expect(task.kind).toBe('check-pots')
    const line = screen.getByRole('button', { name: `${task.title} · ${task.meta}` })
    fireEvent.click(line)
    expect(onOpenTarget).toHaveBeenCalledWith(sectionTarget(task, state.month))
    // Only one, even when Home has more than one of Spending's tasks.
    expect(state.tasks.filter(row => row.kind === 'check-pots').length).toBeGreaterThan(1)
    expect(window.document.querySelectorAll('.spending-page-exception')).toHaveLength(1)
  })

  it('has no exception line when Home has none of Spending’s tasks: an ended month asks for nothing', () => {
    render(page())
    expect(window.document.querySelector('.spending-page-exception')).toBeNull()
  })


  it('includes each person’s spending pot with the tracked figures', () => {
    render(page())
    const tracked = within(screen.getByRole('list', { name: 'Tracked pots' }))
    expect(tracked.getAllByRole('button', { name: /^Open Spending/ })).toHaveLength(2)
    expect(tracked.getByText('£1,122.92 left')).toBeInTheDocument()
    expect(tracked.getByText('£1,191.30 left')).toBeInTheDocument()
  })

  it('has no exception line, Amex or ledger on an earlier month', () => {
    render(<SpendingScreen document={seed()} setDocument={() => {}} month="2026-10" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today={TODAY}/>)
    expect(screen.getByRole('heading', { level: 1, name: 'Spending · October' })).toBeInTheDocument()
    expect(window.document.querySelector('.spending-page-exception')).toBeNull()
    expect(screen.queryByRole('list', { name: 'Bills in play' })).toBeNull()
    expect(screen.getByRole('button', { name: 'November (next month)' })).toBeInTheDocument()
  })
})

describe('a pot’s line (§1.4)', () => {
  const line = (kind: PotLine['kind'], answer: PotLine['answer'], tone: PotLine['tone'] = 'on-track'): PotLine => ({ potId: 'p', kind, answer, tone, checkedSincePayday: false, owner: 'joint' })
  it('says spare after the bills due before payday, what a save-up pot holds and got, and a funded pot’s money in', () => {
    expect(potLineText(line('carry', { spare: 34840, billsDue: 41400 }), '2026-12')).toBe('£348.40 spare after £414.00 due before payday')
    expect(potLineText(line('tracked', { left: 6000 }, 'not-started'), '2026-12')).toBe('£60.00 left · nothing spent yet')
    expect(potLineText(line('tracked', { left: -2410 }, 'over'), '2026-12')).toBe('£24.10 over')
  })

})
