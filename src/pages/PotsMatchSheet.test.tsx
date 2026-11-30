// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { monthPaydayPlans } from '../domain/monthStages'
import { potBalance } from '../domain/potBalances'
import { potsMatched } from '../domain/monthStart'
import { paydaySteps } from '../domain/transferTicks'
import { PotsMatchSheet } from './PotsMatchSheet'

afterEach(cleanup)

/** Ada and Ben with December's payday all ticked on Tue 1 Dec. */
function paid(): BudgetDocument {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  const steps = paydaySteps(monthPaydayPlans(document, '2026-12').plans)
  return { ...document, ticks: { '2026-12': Object.fromEntries(steps.map(step => [step.key, { amountPence: step.amountPence, at: '2026-12-01T10:00:00.000Z' }])) } }
}

const store: { latest?: BudgetDocument } = {}
function Live({ onSaved = vi.fn(), onClose = vi.fn() }: { onSaved?: (text: string) => void; onClose?: () => void }) {
  const [document, setDocument] = useState(paid)
  useEffect(() => { store.latest = document }, [document])
  return <PotsMatchSheet document={document} setDocument={setDocument} month="2026-12" today="2026-12-02" onClose={onClose} onSaved={onSaved} now={() => new Date('2026-12-02T09:00:00.000Z')}/>
}
const row = (name: string) => screen.getByRole('textbox', { name: `${name} in Monzo` }).closest('[role=row]') as HTMLElement
const north = (potId: string) => potBalance(paid(), potId, '2026-12-02').balancePence!

it('lists every pot by account with North’s figure, and counts the checks since payday (board 4)', () => {
  render(<Live/>)
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription('Payday ticked Tue 1 Dec · 0 of 3 pots checked since')
  expect(row('Groceries')).toHaveTextContent(`£${(north('groceries') / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 })}`)
  expect(row('Holidays')).toHaveTextContent('—Not checked yet')
})

it('saves a pot that matches, and holds back one that differs until it’s answered', () => {
  const onSaved = vi.fn()
  render(<Live onSaved={onSaved}/>)
  fireEvent.change(screen.getByRole('textbox', { name: 'Groceries in Monzo' }), { target: { value: (north('groceries') / 100).toFixed(2) } })
  expect(row('Groceries')).toHaveTextContent('Matches')
  fireEvent.change(screen.getByRole('textbox', { name: 'Bills in Monzo' }), { target: { value: ((north('bills') - 9248) / 100).toFixed(2) } })
  expect(row('Bills')).toHaveTextContent('£92.48 less than North has')
  fireEvent.click(screen.getByRole('button', { name: 'Save 1 balance' }))
  expect(onSaved).toHaveBeenCalledWith('1 balance checked. 1 pot still to top up or explain.')
  const pots = potsMatched(store.latest!, '2026-12', '2026-12-02').pots
  expect(pots.find(pot => pot.potId === 'groceries')).toMatchObject({ sincePayday: true, state: 'matches' })
  expect(pots.find(pot => pot.potId === 'bills')).toMatchObject({ sincePayday: false })
})

it('tops a short pot up from the buffer, recording a check at North’s figure (MP4)', () => {
  render(<Live/>)
  fireEvent.change(screen.getByRole('textbox', { name: 'Bills in Monzo' }), { target: { value: ((north('bills') - 9248) / 100).toFixed(2) } })
  fireEvent.click(within(row('Bills')).getByRole('button', { name: 'Top it up' }))
  expect(row('Bills')).toHaveTextContent('Move £92.48 from Monzo Joint’s main balance (the buffer) into Bills.')
  fireEvent.click(within(row('Bills')).getByRole('button', { name: 'Moved' }))
  expect(store.latest!.card!.pots.bills!.checkedBalance).toEqual({ pence: north('bills'), at: '2026-12-02T09:00:00.000Z' })
})

it('explains a gap: the reason is stored and the pot reads explained', () => {
  render(<Live/>)
  fireEvent.change(screen.getByRole('textbox', { name: 'Groceries in Monzo' }), { target: { value: ((north('groceries') - 1500) / 100).toFixed(2) } })
  fireEvent.click(within(row('Groceries')).getByRole('button', { name: 'It’s right: why?' }))
  fireEvent.click(within(row('Groceries')).getByRole('button', { name: 'Spent from it outside the Amex' }))
  fireEvent.change(within(row('Groceries')).getByRole('textbox', { name: 'Note (optional)' }), { target: { value: 'Market' } })
  fireEvent.click(within(row('Groceries')).getByRole('button', { name: 'Save the reason' }))
  expect(store.latest!.card!.pots.groceries!.checkedBalance).toEqual({ pence: north('groceries') - 1500, at: '2026-12-02T09:00:00.000Z', reason: 'spent-outside', note: 'Market' })
  expect(potsMatched(store.latest!, '2026-12', '2026-12-02').pots.find(pot => pot.potId === 'groceries')).toMatchObject({ state: 'explained', sincePayday: true })
  expect(row('Groceries')).toHaveTextContent('Spent from it outside the Amex')
})
