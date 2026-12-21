// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { StrictMode, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { confirmPay } from '../domain/payConfirmation'
import { setStepTick } from '../domain/transferTicks'
import { TransfersFlow } from './TransfersFlow'

const MONTH = '2027-01'
const NOW = new Date(2026, 11, 23, 9, 41)
const seed = () => ({ ...decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!, payDates: { [MONTH]: { ada: '2026-12-23', ben: '2026-12-24' } } }) as BudgetDocument
const confirmed = () => confirmPay(seed(), MONTH, 'ada', NOW, 'ada')

let saved: BudgetDocument
let change: (next: (document: BudgetDocument) => BudgetDocument) => void
const onClose = vi.fn(), onPayday = vi.fn(), onJoint = vi.fn()
function open(document = confirmed(), { month = MONTH, today = '2026-12-23', joint = false } = {}) {
  function Harness() {
    const [value, setValue] = useState(document)
    saved = value
    change = setValue
    return <TransfersFlow document={value} setDocument={setValue} month={month} today={today} joint={joint} onClose={onClose} onPayday={onPayday} onJoint={onJoint}/>
  }
  return render(<StrictMode><Harness/></StrictMode>)
}
const ticks = () => saved.ticks?.[MONTH] ?? {}
const heading = () => screen.getByRole('heading', { level: 1 })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const toast = () => within(document.querySelector<HTMLElement>('.toast')!)
const fact = (term: string) => screen.queryByText(term, { selector: 'dt' })?.nextElementSibling?.textContent

beforeEach(() => {
  localStorage.setItem('north.transferPerson', 'ada')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText: vi.fn(async () => {}) } })
})
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks() })

it('opens on the first move, in one heading, with its facts', () => {
  open()
  expect(screen.getByRole('heading', { level: 1, name: 'Send £2,215.45 to Monzo Joint' })).toBeInTheDocument()
  expect(screen.getByText('Your moves · 1 of 5', { selector: '.count' })).toBeInTheDocument()
  expect(fact('From')).toBe('Your pay account')
  expect(fact('What it’s for')).toBe('Your share of the household’s January')
  expect(fact('Waiting for')).toBeUndefined()
  expect(fact('Changed')).toBeUndefined()
  expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
  expect(onClose).not.toHaveBeenCalled()
})

it('Sent it records the move, says so, and goes to the next one', () => {
  open()
  press('Sent it')
  expect(ticks()).toEqual({ 'ada:fund:joint': { amountPence: 221545, at: NOW.toISOString(), by: 'ada' } })
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  expect(heading()).toHaveFocus()
  expect(toast().getByText('£2,215.45 sent')).toBeInTheDocument()
  expect(screen.getByText('Your moves · 2 of 5', { selector: '[role=status]' })).toBeInTheDocument()
})

it('Undo in the toast takes the tick back and returns to that move', () => {
  open()
  press('Sent it')
  fireEvent.click(toast().getByRole('button', { name: 'Undo' }))
  expect(ticks()).toEqual({})
  expect(heading()).toHaveAccessibleName('Send £2,215.45 to Monzo Joint')
  expect(heading()).toHaveFocus()
})

it('Skip for now and Back only move', () => {
  open()
  press('Skip for now')
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  press('Back')
  expect(heading()).toHaveAccessibleName('Send £2,215.45 to Monzo Joint')
  expect(ticks()).toEqual({})
})

it('Back onto a sent move shows when it was, with Next and Undo', () => {
  open()
  press('Sent it')
  press('Back')
  expect(heading()).toHaveAccessibleName('Sent 09:41 £2,215.45 to Monzo Joint')
  expect(screen.queryByRole('button', { name: 'Sent it' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^(Skip|Copy)/ })).not.toBeInTheDocument()
  press('Next')
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  press('Back')
  fireEvent.click(document.querySelector<HTMLElement>('.funnel-actions .row button:last-child')!)
  expect(ticks()).toEqual({})
  expect(heading()).toHaveAccessibleName('Send £2,215.45 to Monzo Joint')
  expect(heading()).toHaveFocus()
})

it('opens again on the first move not sent', () => {
  const view = open()
  press('Sent it')
  view.unmount()
  open(saved)
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  expect(screen.getByText('Your moves · 2 of 5', { selector: '.count' })).toBeInTheDocument()
})

it('asks only for the difference when the plan went up after the move was sent', async () => {
  open(setStepTick(confirmed(), MONTH, 'ada:fund:joint', 200000, NOW, 'ada'))
  expect(heading()).toHaveAccessibleName('Send £215.45 to Monzo Joint')
  expect(fact('Changed')).toBe('£2,000.00 already sent')
  press('Copy £215.45')
  expect(await screen.findByText('£215.45 copied')).toBeInTheDocument()
  expect(window.navigator.clipboard.writeText).toHaveBeenCalledWith('215.45')
  press('Sent it')
  expect(ticks()['ada:fund:joint']!.amountPence).toBe(221545)
  expect(toast().getByText('£215.45 sent')).toBeInTheDocument()
  // Undo on the sent screen puts the earlier £2,000 back, so it isn't asked for again.
  press('Back')
  fireEvent.click(document.querySelector<HTMLElement>('.funnel-actions .row button:last-child')!)
  expect(ticks()['ada:fund:joint']!.amountPence).toBe(200000)
})

it('never asks for a move again when the plan went down after it was sent', () => {
  const earlier = { amountPence: 222545, at: '2026-12-22T08:15:00.000Z', by: 'ben' }
  open({ ...confirmed(), ticks: { [MONTH]: { 'ada:fund:joint': earlier } } })
  expect(heading()).toHaveAccessibleName('Already sent £2,225.45 to Monzo Joint')
  expect(heading()).not.toHaveTextContent(/Send/)
  expect(fact('Changed')).toBe('£10.00 less is needed now')
  expect(screen.queryByRole('button', { name: /^Copy/ })).not.toBeInTheDocument()
  // Skip and Back only move.
  press('Skip for now')
  press('Back')
  expect(ticks()).toEqual({ 'ada:fund:joint': earlier })
  press('Sent it')
  expect(ticks()).toEqual({ 'ada:fund:joint': { amountPence: 221545, at: NOW.toISOString(), by: 'ada' } })
  expect(toast().getByText('£2,225.45 sent')).toBeInTheDocument()
  fireEvent.click(toast().getByRole('button', { name: 'Undo' }))
  expect(ticks()).toEqual({ 'ada:fund:joint': earlier })
  expect(heading()).toHaveAccessibleName('Already sent £2,225.45 to Monzo Joint')
})

it('says a pot move whose plan went down was already moved', () => {
  open(setStepTick(confirmed(), MONTH, 'ada:move:ada-spend', 114542, NOW, 'ada'))
  for (let move = 0; move < 4; move++) press('Skip for now')
  expect(heading()).toHaveAccessibleName('Already moved £1,145.42 to your Spending')
  // It has been moved, so it isn't waiting for Ben's money.
  expect(fact('Waiting for')).toBeUndefined()
  expect(fact('Changed')).toBe('£10.00 less is needed now')
})

it('says so when the amount can’t be copied', async () => {
  vi.mocked(window.navigator.clipboard.writeText).mockRejectedValue(new Error('denied'))
  open()
  press('Copy £2,215.45')
  expect(await screen.findByText('Couldn’t copy')).toBeInTheDocument()
})

it('puts the move that needs Ben’s money last, then ends', () => {
  open()
  for (let move = 0; move < 4; move++) press('Skip for now')
  expect(heading()).toHaveAccessibleName('Move £1,135.42 to your Spending')
  expect(fact('From')).toBe('Starling Ada')
  expect(fact('What it’s for')).toBe('Charity, Road tax and 2 more')
  expect(fact('Waiting for')).toBe('Ben’s £436.70')
  press('Skip to the end')
  expect(heading()).toHaveAccessibleName('5 of your moves are still to send')
  expect(heading()).toHaveFocus()
  press('Back to Home')
  expect(onClose).toHaveBeenCalledTimes(1)
})

it('names the pay account when it’s known, and explains a netted send as Payday does', () => {
  const document = confirmed()
  for (const source of document.budget.incomeSources) source.landsInAccountId = source.personId
  open(document)
  expect(fact('From')).toBe('Starling Ada')
  press('Skip for now')
  press('Skip for now')
  expect(heading()).toHaveAccessibleName('Send £374.04 to Ben')
  expect(fact('What it’s for')).toBe('£374.04 = your £810.74 to Ben, less Ben’s £436.70 to you')
})

it('says your moves are done once every one is sent', () => {
  open()
  for (let move = 0; move < 5; move++) press('Sent it')
  expect(heading()).toHaveAccessibleName('Your moves are done')
  expect(Object.keys(ticks())).toHaveLength(5)
})

it('keeps the move on screen when another device ticks it', () => {
  open()
  act(() => change(document => setStepTick(document, MONTH, 'ada:fund:joint', 221545, NOW, 'ben')))
  expect(heading()).toHaveAccessibleName('Sent 09:41 £2,215.45 to Monzo Joint')
  expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument()
})

it('checks the pay once: an Undo elsewhere doesn’t throw anyone out', () => {
  open()
  act(() => change(document => ({ ...document, payConfirmations: {} })))
  expect(heading()).toHaveAccessibleName('Send £2,215.45 to Monzo Joint')
  expect(onClose).not.toHaveBeenCalled()
})

it.each<[string, () => BudgetDocument, Parameters<typeof open>[1]]>([
  ['pay that isn’t confirmed', seed, {}],
  ['a month behind us', () => confirmPay(seed(), '2026-10', 'ada', NOW, 'ada'), { month: '2026-10' }],
  ['the joint moves, for now', confirmed, { joint: true }],
])('goes Home, once, for %s', async (_, document, options) => {
  open(document(), options)
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  expect(onPayday).not.toHaveBeenCalled()
  expect(screen.queryByRole('heading')).not.toBeInTheDocument()
})

it('hands a device for both of you to Payday', () => {
  localStorage.setItem('north.transferPerson', 'both')
  open()
  expect(onPayday).toHaveBeenCalledTimes(1)
  expect(onClose).not.toHaveBeenCalled()
})

it('closes once, however often it’s pressed', () => {
  open()
  press('Close')
  press('Close')
  expect(onClose).toHaveBeenCalledTimes(1)
})
