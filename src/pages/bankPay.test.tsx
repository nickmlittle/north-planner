// @vitest-environment jsdom
// Pay once the Amex pot is linked: the bank marks the bill paid, and an overdue one it doesn't show can be paid another way.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import type { BankMove } from '../domain/accountData'
import type { BudgetDocument } from '../domain/budgetDocument'
import { keepBankRecords } from '../domain/bankRecords'
import { SETTLE_PAY_KEY, setSettleTick } from '../domain/cardStatements'
import { bankMove, bankPair, without } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, JOINT_POTS } from '../test/linkedHousehold'
import type { Bank } from '../state/bank'
import { PayPage } from './PayPage'
import { renderLinked } from './linkedBank.testkit'

const BILL = 'amex:2026-11-24', PENCE = 64923
const noon = (today: string) => new Date(`${today}T12:00:00`)
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }) })
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })

/** What the bill comes to, so a payment of it is recognised. */
function open(today: string, { moves = [] as BankMove[], bank = {} as Partial<Bank>, saved = baselineDocument(), pence = 400000, pots = JOINT_POTS } = {}) {
  vi.setSystemTime(noon(today))
  return renderLinked(saved, bankData(moves, { at: noon(today).toISOString(), pence, pots }), today, (document, setDocument) =>
    <PayPage document={document} setDocument={setDocument} statementKey={BILL} today={today} now={() => noon(today)} onMove={() => {}} onAnswer={() => {}} onSort={() => {}}/>, { bank })
}
const names = () => screen.getAllByRole('button').map(button => button.textContent)
const tick = (document: BudgetDocument) => document.card!.statements[BILL]?.ticks?.[SETTLE_PAY_KEY]

it('waits for the bank to show the payment, with nothing to tick', () => {
  open('2026-12-15')
  expect(screen.getByText('North marks this Paid when Made-up bank shows it.')).toBeInTheDocument()
  expect(names()).not.toContain('Paid it')
  expect(names()).not.toContain('Paid another way')
})

it('is paid once the bank shows it, with nothing to untick', () => {
  const page = open('2026-12-17', { moves: [bankMove('paid', 'amex-pot', -PENCE, '2026-12-17T09:00:00.000Z')] })
  expect(screen.getByText(/^Paid 17 December · £649\.23 from the Amex pot/)).toBeInTheDocument()
  expect(names()).not.toContain('Untick Paid')
  expect(tick(page.saved)).toBeUndefined()
})

it('offers Paid another way once it’s overdue, saved as your own and undone the same way', () => {
  const page = open('2026-12-21'), before = page.saved
  expect(screen.getByText(/was due 19 December/)).toBeInTheDocument()
  expect(screen.getByText('Made-up bank doesn’t show this payment.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Paid another way' }))
  expect(tick(page.saved)).toEqual({ amountPence: PENCE, at: noon('2026-12-21').toISOString(), by: 'ada' })
  expect(screen.getByText('Paid another way · £649.23 · 21 December')).toBeInTheDocument()
  // The pot's balance is still what the bank says.
  expect(page.saved.card!.pots).toEqual(before.card!.pots)
  fireEvent.click(screen.getByRole('button', { name: 'Untick Paid' }))
  expect(tick(page.saved)).toBeUndefined()
})

it('reads a payment ticked before the pot was linked, or by an upload, as it always has', () => {
  open('2026-12-21', { saved: setSettleTick(baselineDocument(), BILL, SETTLE_PAY_KEY, PENCE, noon('2026-12-17')) })
  expect(screen.getByText(/^Paid 17 December · £649\.23 from the Amex pot/)).toBeInTheDocument()
  cleanup()
  const paid = bankData([bankMove('paid', 'amex-pot', -PENCE, '2026-12-17T09:00:00.000Z')], { at: noon('2026-12-18').toISOString() })
  const kept = keepBankRecords(baselineDocument(), paid, without(paid, paid.links.map(link => link.potId)), 'ada', noon('2026-12-18'))!
  expect(tick(kept)?.by).toBe('ada')
  open('2026-12-21', { saved: kept, pots: [] })
  expect(screen.getByText(/^Paid 17 December · £649\.23 from the Amex pot/)).toBeInTheDocument()
})

it('says to check the bill while the bank can’t be reached, and nothing of what the pot covers', () => {
  open('2026-12-21', { pence: 100, bank: { refresh: 'failed', lastGoodAt: () => new Date(2026, 11, 20, 8, 12).toISOString() } })
  expect(screen.getByText('Can’t reach Made-up bank, last checked 20/12 08:12. Check the bill isn’t already paid.')).toBeInTheDocument()
  expect(document.body).not.toHaveTextContent(/doesn’t show|to move first|short|covers it/)
  expect(names()).not.toContain('Paid another way')
})

it('gives no amount to move first while a pot it comes from can’t be checked, but still the way to Moves', () => {
  const at = noon('2026-12-15').toISOString()
  open('2026-12-15', { bank: { lastGoodAt: potId => potId === 'groceries' ? new Date(2026, 11, 14, 8, 12).toISOString() : at } })
  expect(document.body).not.toHaveTextContent(/£[\d.,]+ to move first/)
  expect(screen.getByText(/^Money may still need moving first/)).toBeInTheDocument()
  expect(names()).toContain('Move')
})

it('says nothing of a shortfall while money that left the pot is still to explain', () => {
  open('2026-12-15', { pence: 100, moves: [bankMove('out', 'amex-pot', -PENCE - 100, '2026-12-14T09:00:00.000Z')] })
  expect(document.body).not.toHaveTextContent(/short|covers it/)
  expect(names()).not.toContain('Top up')
})

it('tops up from a linked pot with nothing to tick, and closes once the bank shows the money', () => {
  const page = open('2026-12-15', { pence: 10000 }), before = page.saved
  fireEvent.click(screen.getByRole('button', { name: /^Top up/ }))
  fireEvent.click(within(screen.getByRole('group', { name: /^Where do you want/ })).getByRole('radio', { name: /^Bills/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  const step = within(screen.getByRole('list', { name: 'Moves for the top-up' }))
  expect(step.getAllByRole('button').map(button => button.textContent)).toEqual([expect.stringMatching(/^Copy £/)])
  expect(page.saved).toBe(before)
  const at = noon('2026-12-15').toISOString()
  page.set({ data: bankData(bankPair('top', 'bills', 'amex-pot', 90000, at), { at, pence: 150000 }) })
  expect(screen.queryByRole('list', { name: 'Moves for the top-up' })).not.toBeInTheDocument()
  expect(page.saved).toBe(before)
})
