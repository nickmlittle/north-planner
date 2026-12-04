// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { householdState } from '../domain/householdState'
import { sectionTarget, type PotLine } from '../domain/sectionsModel'
import { MonthPage } from './MonthPage'
import { exceptionTask, potGroups, potLineText } from './spendingPageRows'

afterEach(() => { cleanup(); window.localStorage.clear() })

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-11-11'
const page = (props: { onOpenTarget?: (target: unknown) => void; onOpenPot?: (potId: string | null, month?: string) => void } = {}) =>
  <MonthPage document={seed()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} payday={null} onOpenPot={props.onOpenPot ?? (() => {})} onSort={() => {}} onOpenTarget={props.onOpenTarget} today={TODAY}/>

describe('Spending’s page (sections plan §1.4, PR 9)', () => {
  it('shows every pot: Tracked under Home’s section, Bills and savings, each person’s pots, and the Amex pot as a link', () => {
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
    const onOpenTarget = vi.fn()
    render(page({ onOpenTarget }))
    const state = householdState(seed(), TODAY)
    const task = exceptionTask(state)!
    expect(task.kind).toBe('close')
    const line = screen.getByRole('button', { name: `${task.title} · ${task.meta}` })
    expect(line).toHaveTextContent('Close October · Groceries £88.58 over to cover')
    fireEvent.click(line)
    expect(onOpenTarget).toHaveBeenCalledWith(sectionTarget(task, state.month))
    // Only one, even when Home has more than one of Spending's tasks.
    expect(window.document.querySelectorAll('.spending-page-exception')).toHaveLength(1)
  })

  it('puts your pots first, then the other person’s, by this device’s person (K8)', () => {
    const order = () => screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent).filter(text => /pots$/.test(text ?? '') && text !== 'Tracked pots')
    window.localStorage.setItem('north.transferPerson', 'ben')
    const { unmount } = render(page())
    expect(order()).toEqual(['Your pots', 'Ada’s pots'])
    unmount()
    window.localStorage.setItem('north.transferPerson', 'ada')
    render(page())
    expect(order()).toEqual(['Your pots', 'Ben’s pots'])
    expect(within(screen.getByRole('list', { name: 'Your pots' })).getByRole('button', { name: /^Spending: £[\d,.]+ in/ })).toBeInTheDocument()
  })

  it('has no exception line, Amex or ledger on an earlier month', () => {
    render(<MonthPage document={seed()} setDocument={() => {}} month="2026-10" onMonthChange={() => {}} payday={null} onOpenPot={() => {}} onSort={() => {}} today={TODAY}/>)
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
    expect(potLineText(line('saveup', { balance: 118000, inThisMonth: 40000 }), '2026-12')).toBe('£1,180.00 · +£400.00 in December')
    expect(potLineText(line('funded', { inThisMonth: 28000, onCard: 1299 }), '2026-12')).toBe('£280.00 in · £12.99 on the Amex')
    expect(potLineText(line('tracked', { left: 6000 }, 'not-started'), '2026-12')).toBe('£60.00 left · nothing spent yet')
    expect(potLineText(line('tracked', { left: -2410 }, 'over'), '2026-12')).toBe('£24.10 over')
  })
  it('groups funded pots yours, joint, then the other person’s; a shared desk keeps the adults’ order', () => {
    const adults = [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }]
    const lines = [{ ...line('funded', {}), potId: 'a', owner: 'ada' }, { ...line('funded', {}), potId: 'b', owner: 'ben' }]
    expect(potGroups(lines, 'ben', adults).map(group => group.title)).toEqual(['Your pots', 'Ada’s pots'])
    expect(potGroups(lines, 'both', adults).map(group => group.title)).toEqual(['Ada’s pots', 'Ben’s pots'])
  })
})
