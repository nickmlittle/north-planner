// @vitest-environment jsdom
// Update: the banks are asked, then only the accounts that are due, one screen each.
import { readFileSync } from 'node:fs'
import type { Dispatch, SetStateAction } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { importAmexExport, readAmexExport } from '../domain/amexImport'
import type { BudgetDocument } from '../domain/budgetDocument'
import { transactionsToSort } from '../domain/cardSorting'
import { cardTracker } from '../domain/cardTracker'
import { householdState } from '../domain/householdState'
import { checkPotBalance } from '../domain/potBalances'
import { bankData } from '../test/linkedHousehold'
import { accountRows, at, household, iso, TODAY } from '../test/oneUpdate'
import type { Bank } from '../state/bank'
import { renderLinked } from './linkedBank.testkit'
import { UpdateFlow } from './UpdateFlow'

let clock = 0
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: at('09:16') })
  // Each press is long after the last screen appeared, so none is the tail of a double tap.
  clock = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock += 1000)
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear() })

const POTS = ['bills', 'groceries', 'holidays', 'amex-pot', 'ada-spend']
function flow(document: BudgetDocument = household(), { rows = accountRows(), account, as = 'ada', ...bank }: Partial<Bank> & { account?: string; as?: string } = {}) {
  const onClose = vi.fn(), onSort = vi.fn(), update = vi.fn(async () => 'good' as const)
  let change: Dispatch<SetStateAction<BudgetDocument>> = () => {}
  const now = renderLinked(document, bankData([], { at: iso('09:12'), pots: POTS }), TODAY,
    (current, setDocument) => { change = setDocument; return <UpdateFlow document={current} setDocument={setDocument} today={TODAY} account={account} onClose={onClose} onSort={onSort}/> }, { as, bank: { rows, update, ...bank } })
  return { now, onClose, onSort, update, change }
}
const heading = () => screen.getByRole('heading', { level: 1 }).textContent
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const count = () => document.querySelector('.funnel-top .count')?.textContent
const checked = () => document.querySelector('.funnel-checked')?.textContent
const ended = () => [...document.querySelectorAll('.funnel-list li')].map(row => `${row.classList.contains('step--done') ? '✓' : '○'} ${[...row.querySelectorAll('.step__line > *')].map(part => part.textContent).join(': ')}`)
const sample = () => new Uint8Array(readFileSync('docs/fixtures/amex-export-sample.xlsx'))
const choose = () => fireEvent.change(screen.getByLabelText('Choose the Excel file'), { target: { files: [new File([sample()], 'activity.xlsx')] } })

it('asks the banks, then goes through only what’s due, what’s spent from first', () => {
  const { update } = flow()
  expect(update).toHaveBeenCalled()
  expect([heading(), count()]).toEqual(['Amex', 'Update · 1 of 2'])
  expect(screen.getByText('Last uploaded 16/12 21:05')).toBeInTheDocument()
  press('Skip for now')
  expect([heading(), count()]).toEqual(['Chase Ada', 'Update · 2 of 2'])
  expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  press('Skip for now')
  expect(heading()).toBe('2 accounts are still out of date')
  expect(count()).toBeUndefined()
})

it('has one step, and no count, when one account is due', () => {
  flow(household({ chase: '02/12 20:15' }))
  expect([heading(), count()]).toEqual(['Amex', 'Update'])
  expect(document.querySelector('.funnel-progress')).toBeNull()
})

it('saves nothing for a step that’s skipped, which stays due', () => {
  const document = household(), { now } = flow(document)
  press('Skip for now')
  press('Skip for now')
  expect(now.saved).toBe(document)
  expect(ended()).toEqual(['○ Amex: Skipped · uploaded 16/12 21:05', '✓ Monzo Joint: From Made-up bank · 09:12', '✓ Monzo Ada: From Made-up bank · 09:12', '○ Chase Ada: Skipped · typed 09/11 18:40'])
})

it('goes back to Home when the only step is skipped', () => {
  const { onClose } = flow(household({ chase: '02/12 20:15' }))
  press('Skip for now')
  expect(onClose).toHaveBeenCalledWith()
})

it('takes “nothing new” for an answer, with Undo', () => {
  const { now } = flow()
  press(/I’ve looked, nothing new/)
  expect(now.saved.card!.upToDate).toEqual({ amex: iso('09:16') })
  expect(heading()).toBe('Chase Ada')
  expect(screen.getByText('Nothing new. Amex is up to date.')).toBeInTheDocument()
  press('Undo')
  expect(now.saved.card!.upToDate).toBeUndefined()
  expect(heading()).toBe('Amex')
})

it('ends at Home, which says so, when “nothing new” was all there was', () => {
  const { now, onClose } = flow(household({ chase: '02/12 20:15' }), { account: 'amex' })
  press(/I’ve looked, nothing new/)
  expect(now.saved.card!.upToDate).toEqual({ amex: iso('09:16') })
  const said = onClose.mock.calls[0]![0]
  expect(said.text).toBe('Nothing new. Amex is up to date.')
  expect(said.undo(now.saved).card.upToDate).toBeUndefined()
})

it('keeps what’s done when it’s closed part-way', () => {
  const { now, onClose } = flow()
  press(/I’ve looked, nothing new/)
  press('Close')
  expect(onClose).toHaveBeenCalledWith()
  expect(now.saved.card!.upToDate).toEqual({ amex: iso('09:16') })
  expect(now.saved.card!.pots.emergency!.checkedBalance!.at).toBe(iso('09/11 18:40'))
})

it('uploads exactly as the import does, to the penny, then offers what’s left to sort', async () => {
  const document = household(), { now, onSort } = flow(document)
  choose()
  expect(await screen.findByText('15 new transactions')).toBeInTheDocument()
  expect(document.card!.transactions).toEqual(household().card!.transactions)
  const parsed = await readAmexExport(sample()), expected = importAmexExport(document, 'amex', parsed, 'activity.xlsx', at('09:16'))
  expect(now.saved).toEqual(expected.document)
  // The bill, the pots and every figure Home draws are the import's own.
  expect(JSON.stringify(householdState(now.saved, TODAY, 'ada'))).toBe(JSON.stringify(householdState(expected.document, TODAY, 'ada')))
  expect(screen.getByText(/bill so far · latest transaction .* · activity\.xlsx/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Skip for now' })).toBeNull()
  press('Next')
  press('Still £2,400.00')
  expect(heading()).toBe('All up to date')
  expect(ended()[0]).toBe('✓ Amex: 15 new transactions · 09:16')
  expect(ended().at(-1)).toBe('✓ Chase Ada: Typed · 09:16')
  const left = transactionsToSort(cardTracker(now.saved)).length
  press(new RegExp(`^Sort ${left} transaction`))
  expect(onSort).toHaveBeenCalled()
})

it('leaves every Amex figure as it was when nothing is uploaded', () => {
  const document = household(), before = JSON.stringify(householdState(document, TODAY, 'ada'))
  const { now } = flow(document)
  press('Skip for now')
  fireEvent.change(screen.getByLabelText('Emergency in Chase'), { target: { value: '2400' } })
  press('Still £2,400.00')
  expect(now.saved.card!.transactions).toEqual(document.card!.transactions)
  expect(now.saved.card!.statements).toEqual(document.card!.statements)
  expect(JSON.stringify(householdState({ ...now.saved, card: { ...now.saved.card!, pots: document.card!.pots } }, TODAY, 'ada'))).toBe(before)
})

it('leads with saving a balance that has changed, and says why a spending pot’s is less', () => {
  flow(household({ uploaded: '09:00' }))
  const type = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } })
  type('2550')
  expect(screen.getByText('£150.00 more in Chase')).toBeInTheDocument()
  expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual(['Close', 'Save £2,550.00', 'Explain', 'Skip for now'])
  type('2250')
  expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual(['Close', 'Save £2,250.00', 'Top up', 'Explain', 'Skip for now'])
  type('lots')
  expect(screen.getByText('Enter it like 1240.00')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Save|Still/ })).toBeNull()
  cleanup()
  const { now } = flow(household({ uploaded: '09:00', nationwide: '09/11 10:05' }), { as: 'ben' })
  expect(heading()).toBe('Nationwide Ben')
  const north = Number(document.querySelector('.check-north')!.firstChild!.textContent!.replace(/[£,]/g, ''))
  type(String(north - 20))
  expect(screen.getByText('The £20.00 will be recorded as spent outside the Amex.')).toBeInTheDocument()
  press('It’s something else')
  expect(now.saved.card!.pots['ben-spend']!.checkedBalance).toMatchObject({ pence: Math.round((north - 20) * 100), reason: 'other' })
})

it('says the banks are being checked, and what came of it, without waiting', () => {
  const { now } = flow(household(), { refresh: 'running' })
  expect(checked()).toBe('Checking Made-up bank…')
  now.set({ bank: { refresh: 'idle', rows: accountRows({ lastGoodUpdateAt: iso('09:14') }) } })
  expect(checked()).toBe('From Made-up bank · 09:14')
  now.set({ bank: { refresh: 'failed' } })
  expect(checked()).toBe('Can’t reach Made-up bank, last checked 09:14')
  press('Skip for now')
  press('Still £2,400.00')
  expect(heading()).toBe('Made-up bank couldn’t be checked')
  expect(screen.getByText('North will keep trying. There’s nothing for you to do.')).toBeInTheDocument()
  expect(ended()).toContain('○ Monzo Joint: Can’t reach Made-up bank, last checked 09:14')
})

it('never walks a phone to the upload, even by a link', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('(max-width: 767px)'), media: query, addEventListener() {}, removeEventListener() {} }))
  flow()
  expect([heading(), count()]).toEqual(['Chase Ada', 'Update'])
  cleanup()
  const { onClose } = flow(household(), { account: 'amex' })
  expect(onClose).toHaveBeenCalledWith()
})

it('goes Home from a link with nothing connected or nothing due', () => {
  expect(flow(household(), { rows: null }).onClose).toHaveBeenCalledWith()
  cleanup()
  expect(flow(household({ uploaded: '08:50', chase: '02/12 20:15' })).onClose).toHaveBeenCalledWith()
})

it('passes by an account someone has brought in meanwhile', () => {
  const { change } = flow()
  act(() => change(current => checkPotBalance(current, 'emergency', 240000, at('09:15'))))
  press('Skip for now')
  expect(heading()).toBe('1 account is still out of date')
  expect(ended().at(-1)).toBe('✓ Chase Ada: Typed · 09:15')
})
