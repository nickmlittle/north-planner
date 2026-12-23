// @vitest-environment jsdom
// Leaving the bank: what each screen says is the same before and after, but for who says it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, screen } from '@testing-library/react'
import { householdState } from '../domain/householdState'
import type { BudgetDocument } from '../domain/budgetDocument'
import { useBank } from '../state/bank'
import { bankMove, bankPair } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, paidIn } from '../test/linkedHousehold'
import { Home } from './Home'
import { renderLinked } from './linkedBank.testkit'
import { PotSheet } from './PotSheet'
import { SpendingTrend } from './SpendingTrend'

const TODAY = '2026-12-09', NOW = '2026-12-09T09:12:00.000Z', noop = () => {}
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(NOW)) })
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })

/** The joint payday moves made at the bank, £62.40 moved for purchases, £30 between two pots, and one nobody has explained. */
function moves() {
  const steps = householdState(paidIn(), TODAY, 'ada').payday.joint.steps.filter(step => step.kind === 'move' && ['bills', 'groceries', 'holidays'].includes(step.to))
  return [...steps.map(step => bankMove(`pay-${step.to}`, step.to, step.amount, '2026-11-30T09:00:00.000Z')),
    ...bankPair('card', 'groceries', 'amex-pot', 6240, '2026-12-08T10:00:00.000Z'), ...bankPair('between', 'bills', 'holidays', 3000, '2026-12-08T11:00:00.000Z'), bankMove('odd', 'groceries', -1234, '2026-12-08T12:00:00.000Z')]
}
/** Every pot holds what its budget has left: only a linked one is ever shown as having less. */
const linked = () => { const data = bankData(moves(), { at: NOW }); return { ...data, readings: data.readings.map(row => ({ ...row, pence: row.sourceId === 'source-amex-pot' ? 37525 : 400000 })) } }

const screens: [string, (document: BudgetDocument) => React.ReactNode][] = [
  ['Home', document => <Home document={document} setDocument={noop} today={TODAY} onOpen={noop}/>],
  ['a spending pot', document => <PotSheet document={document} setDocument={noop} potId="groceries" month="2026-12" today={TODAY} onClose={noop} onTransactions={noop} onToast={noop}/>],
  ['a bills pot', document => <PotSheet document={document} setDocument={noop} potId="bills" month="2026-12" today={TODAY} onClose={noop} onTransactions={noop} onToast={noop}/>],
  ['Spending', document => <SpendingTrend document={document} setDocument={noop} month="2026-12" onMonthChange={noop} onOpenPot={noop} onOpenRecord={noop} onSort={noop} today={TODAY}/>],
]
it.each(screens)('shows the same figures, done steps and moves on %s once the links have ended', (_, draw) => {
  let shown: BudgetDocument, keep: () => void = () => {}
  const Screen = ({ document }: { document: BudgetDocument }) => { shown = document; const bank = useBank()!; keep = () => { bank.keep('ada', bank.data.links.map(link => ({ kind: 'pot', sourceId: link.sourceId }))) }; return draw(document) }
  const page = renderLinked(paidIn(baselineDocument()), linked(), TODAY, document => <Screen document={document}/>)
  // Only when a balance was read, and what's still to explain, are the bank's own.
  const text = () => document.body.textContent!.replace(/Checked (09:12|9 December(, with moves since)?)/, 'Checked')
  const figures = () => { const { pots, payday, rows, status } = householdState(shown, TODAY, 'ada'); return JSON.parse(JSON.stringify({ pots, joint: payday.joint.done, total: payday.joint.steps.length, rows, status }, (key, value) => ['by', 'at', 'id'].includes(key) ? undefined : value)) }
  const before = text(), sums = figures()
  expect(shown!.ticks!['2026-12']).toBeTruthy()
  act(() => keep())
  page.set({ data: { links: [], readings: [], moves: [] } })
  expect(JSON.stringify(page.saved)).not.toContain('bank:')
  expect(figures()).toEqual(sums)
  const explain = /£12.34 left Groceries on 8 December(Household · )?[Ss]ay what it was/
  expect(text().replace(explain, '')).toBe(before.replace(explain, ''))
  expect(screen.queryByText(/Can’t reach/)).not.toBeInTheDocument()
})
