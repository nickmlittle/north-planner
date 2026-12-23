// @vitest-environment jsdom
// Moves the bank shows that North can't name: Home's row, the list, what each was, and the ones North answered by itself.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { applyBank } from '../domain/bankRecords'
import { answerMove, type MoveAnswer } from '../domain/bankMoveAnswers'
import type { BankMove } from '../domain/accountData'
import type { BudgetDocument } from '../domain/budgetDocument'
import { potBalance } from '../domain/potBalances'
import { useNavCounts } from '../state/navCounts'
import { bankMove } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData } from '../test/linkedHousehold'
import { ExplainPage } from './ExplainPage'
import { Home } from './Home'
import { renderLinked } from './linkedBank.testkit'
import { PotSheet } from './PotSheet'

const TODAY = '2026-12-16', NOW = `${TODAY}T18:00:00.000Z`, POTS = ['bills', 'groceries', 'holidays', 'amex-pot', 'ada-spend']
const at = (day: number, hour = 10) => `2026-12-${String(day).padStart(2, '0')}T${hour}:00:00.000Z`
const read = (...moves: BankMove[]) => bankData(moves, { at: NOW, pots: POTS })
const LEFT = bankMove('left', 'groceries', -3000, at(15)), OWN = bankMove('own', 'ada-spend', -2500, at(15, 16))
const said = (document: BudgetDocument, key: string, answer: MoveAnswer) => answerMove(document, { provider: 'made-up', key }, answer)

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date', 'performance'] }); vi.setSystemTime(new Date(NOW)) })
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })
/** Long enough that a press isn't the tail of a double tap. */
const later = () => vi.advanceTimersByTime(600)
const press = (name: RegExp | string) => { later(); fireEvent.click(screen.getByRole('button', { name })) }
const home = (moves: BankMove[], onOpen = vi.fn(), document = baselineDocument()) => ({ onOpen, ...renderPage(moves, (shown, setDocument) => <Home document={shown} setDocument={setDocument} today={TODAY} onOpen={onOpen}/>, document) })
const renderPage = (moves: BankMove[], screenOf: Parameters<typeof renderLinked>[3], document = baselineDocument()) => { const data = read(...moves); return { data, page: renderLinked(document, data, TODAY, screenOf) } }
const explain = (moves: BankMove[], document?: BudgetDocument) => renderPage(moves, (shown, setDocument) => <ExplainPage document={shown} setDocument={setDocument} today={TODAY}/>, document)
const sheet = () => screen.getByRole('dialog', { name: 'What was it?' })
const answers = () => within(within(sheet()).getByRole('group', { name: 'Your answer' })).getAllByRole('button').map(button => button.textContent)
const more = () => { const button = screen.queryByRole('button', { name: /^Show \d+ more$/ }); if (button) fireEvent.click(button) }

it('names a single move on Home, asks what it was, saves only the answer, and undoes it', () => {
  const { page, onOpen, data } = home([LEFT]), before = page.saved
  more()
  press(/^£30.00 left Groceries on 15 December/)
  expect(onOpen).not.toHaveBeenCalled()
  expect(sheet()).toHaveTextContent('£30.00 left Groceries for the joint account on 15 December.')
  expect(answers()).toEqual(expect.arrayContaining(['I spent it Counts as spent outside the Amex', 'It went to an account North can’t see No record is needed here', 'Something else North follows Made-up bank’s balance']))
  expect(answers().join()).not.toContain('another pot')
  press(/^I spent it/)
  expect(page.saved).toEqual({ ...before, bankMoveAnswers: { 'made-up:left': { kind: 'spent' } } })
  // An answer says what the money was: what the pots hold is the bank's.
  for (const id of POTS) expect(potBalance(applyBank(page.saved, data, TODAY), id, TODAY).balancePence).toBe(potBalance(applyBank(before, data, TODAY), id, TODAY).balancePence)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByText(/left Groceries on/)).not.toBeInTheDocument()
  expect(screen.getByText('£30.00 counted as spent outside the Amex.')).toBeInTheDocument()
  press('Undo')
  expect(page.saved).toEqual(before)
  expect(page.saved).not.toHaveProperty('bankMoveAnswers')
  expect(screen.getByText('£30.00 left Groceries on 15 December')).toBeInTheDocument()
})

it('has one row for several, which opens the list', () => {
  const { onOpen } = home([LEFT, OWN])
  more()
  expect(screen.getByRole('button', { name: /^2 moves to explain/ })).toHaveTextContent('From Groceries and your Spending')
  press(/^2 moves to explain/)
  expect(onOpen).toHaveBeenCalledWith({ view: 'explain' })
})

it('counts them as one thing to do beside Home', () => {
  const count = (moves: BankMove[]) => { let home = 0; const Count = ({ document }: { document: BudgetDocument }) => { home = useNavCounts(document).home ?? 0; return null }; renderPage(moves, document => <Count document={document}/>); cleanup(); return home }
  expect(count([LEFT, OWN]) - count([])).toBe(1)
})

it('lists every one, each answered on its own, until there are none', () => {
  const { page } = explain([LEFT, OWN])
  expect(screen.getAllByRole('listitem').map(row => row.textContent)).toEqual(['£30.00 left Groceries15 December · to the joint account', '£25.00 left your Spending15 December · to Starling Ada'])
  press(/^£25.00 left your Spending/)
  press('Skip for now')
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  expect(page.saved).not.toHaveProperty('bankMoveAnswers')
  press(/^£25.00 left your Spending/)
  press(/^Something else/)
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  press(/^£30.00 left Groceries/)
  press(/^It went to an account North can’t see/)
  expect(page.saved.bankMoveAnswers).toEqual({ 'made-up:own': { kind: 'other' }, 'made-up:left': { kind: 'outside' } })
  expect(screen.getByText('Nothing to explain')).toBeInTheDocument()
})

it.each([
  ['to', -3000, 'It went to another pot', 'Which pot did it go to?', 'went in on 15 December'],
  ['from', 3000, 'It came from another pot', 'Which pot did it come from?', 'came out on 15 December'],
])('picks the other pot it went %s', (_, pence, label, question, when) => {
  const { page } = explain([bankMove('one', 'groceries', pence, at(15)), bankMove('two', 'holidays', -pence, at(15, 11)), bankMove('three', 'bills', -pence, at(15, 12))])
  press(/Groceries/)
  expect(answers()).toContain(`${label} Pick the pot`)
  press(new RegExp(`^${label}`))
  expect(sheet()).toHaveTextContent(question)
  expect(within(screen.getByRole('group', { name: question })).getAllByRole('button').map(button => button.textContent)).toEqual([`Holidays £30.00 ${when}`, `Bills £30.00 ${when}`, 'Back'])
  press('Back')
  expect(answers()).toContain(`${label} Pick the pot`)
  press(new RegExp(`^${label}`))
  press(/^Holidays/)
  expect(page.saved.bankMoveAnswers).toEqual({ 'made-up:one': { kind: 'between-pots', otherPotId: 'holidays' } })
  // The other side of it is explained too.
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  expect(screen.getByRole('listitem')).toHaveTextContent('Bills')
})

it('closes a question someone else has answered', () => {
  const { page } = explain([LEFT, OWN])
  press(/^£30.00 left Groceries/)
  page.set({ data: read(OWN) })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('ignores a press meant for the answers there were before the bank’s next reading', () => {
  const { page } = explain([LEFT]), before = page.saved
  press(/^£30.00 left Groceries/)
  later()
  // The other half may have arrived, so another pot joins the answers.
  page.set({ data: read(LEFT, bankMove('in', 'holidays', 3000, at(15, 11))) })
  expect(answers()).toContain('It went to another pot Pick the pot')
  fireEvent.click(screen.getByRole('button', { name: /^Something else/ }))
  expect(page.saved).toEqual(before)
  expect(sheet()).toBeInTheDocument()
  press(/^Something else/)
  expect(page.saved.bankMoveAnswers).toEqual({ 'made-up:left': { kind: 'other' } })
})

it('has nothing to explain with no bank', () => {
  explain([])
  expect(screen.getByText('Nothing to explain')).toBeInTheDocument()
})

it('lists the ones it answered by itself in the pot’s panel, and asks after all once one is undone', () => {
  const before = said(said(baselineDocument(), 'a', { kind: 'spent' }), 'b', { kind: 'spent' }), toast = vi.fn()
  const { page } = renderPage([bankMove('a', 'groceries', -3000, at(3)), bankMove('b', 'groceries', -3000, at(8)), LEFT], (document, setDocument) =>
    <PotSheet document={document} setDocument={setDocument} potId="groceries" month="2026-12" today={TODAY} onClose={() => {}} onTransactions={() => {}} onToast={toast}/>, before)
  press(/^Moves explained/)
  const row = within(screen.getByRole('list', { name: 'Moves explained' })).getByRole('listitem')
  expect(row).toHaveTextContent('Spent outside the Amex15 December · same as before · Undo−£30.00')
  fireEvent.click(within(row).getByRole('button', { name: /^Undo/ }))
  expect(page.saved.bankMoveAnswers).toEqual({ ...before.bankMoveAnswers, 'made-up:left': { kind: 'ask' } })
  expect(screen.queryByRole('button', { name: /^Moves explained/ })).not.toBeInTheDocument()
  expect(toast).toHaveBeenCalledWith('£30.00 is back in moves to explain')
})

const billsPot = (moves: BankMove[], document?: BudgetDocument) => renderPage(moves, (shown, setDocument) =>
  <PotSheet document={shown} setDocument={setDocument} potId="bills" month="2026-12" today={TODAY} onClose={() => {}} onTransactions={() => {}} onToast={vi.fn()}/>, document)

it('has a bill the bank took early as gone, with nothing to mark or change', () => {
  billsPot([bankMove('e', 'bills', -6639, at(14), { label: 'bill' })])
  expect(screen.queryByRole('button', { name: 'Mark Electricity as paid' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Mark Broadband as paid' })).toBeInTheDocument()
  press(/^Gone out/)
  const row = within(screen.getByRole('list', { name: 'Gone out' })).getAllByRole('listitem').find(item => item.textContent!.includes('Electricity'))!
  expect(row).toHaveTextContent('Electricity14 December£66.39')
  expect(within(row).queryByRole('button')).not.toBeInTheDocument()
  // One North counts as gone on its day can still be put right.
  expect(screen.getByRole('button', { name: 'Change Water' })).toBeInTheDocument()
})

it('offers the bill a payment by hand could be first, and has it paid once that’s said', () => {
  const { page, data } = home([bankMove('hand', 'bills', -10678, at(14))])
  more()
  press(/^£106.78 left Bills on 14 December/)
  expect(answers()[0]).toBe('It paid Broadband £87.78 planned for 22 December, and this was £19.00 more')
  press(/^It paid Broadband/)
  expect(page.saved.bankMoveAnswers).toEqual({ 'made-up:hand': { kind: 'planned', month: '2026-12', itemId: 'item-07' } })
  expect(page.saved.card!.billPayments).toBeUndefined()
  expect(applyBank(page.saved, data, TODAY).card!.billPayments).toMatchObject([{ itemId: 'item-07', pence: 10678 }])
})
