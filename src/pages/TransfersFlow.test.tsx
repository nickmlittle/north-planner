// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { StrictMode, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { homeFocus } from '../domain/homeFocus'
import { householdState } from '../domain/householdState'
import { confirmPay } from '../domain/payConfirmation'
import { paydayBehind } from '../domain/sectionsModel'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import { SharedEditingContext } from '../state/sharedEditing'
import { sharedAs } from './shared.testkit'
import { TransfersFlow } from './TransfersFlow'
import { SENT_MS } from './TransferMove'
import { editEveryMonth, setMonth } from '../test/months'

const MONTH = '2027-01'
const NOW = new Date(2026, 11, 23, 9, 41)
const seed = () => ({ ...decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!, payDates: { [MONTH]: { ada: '2026-12-23', ben: '2026-12-24' } } }) as BudgetDocument
const JOINT_POTS = ['bills', 'groceries', 'holidays', 'emergency']
const AMOUNTS: Record<string, number> = { 'ada:fund:joint': 221545, 'ada:fund:saving': 70475, 'ada:fund:ada': 69872, 'ada:fund:ben': 81074 }
const setTicks = (...keys: string[]) => keys.reduce((next, key) => setStepTick(next, MONTH, key, AMOUNTS[key]!, NOW, 'ada'), confirmed())
const confirmed = () => confirmPay(seed(), MONTH, 'ada', NOW, 'ada')

let saved: BudgetDocument
let change: (next: (document: BudgetDocument) => BudgetDocument) => void
const onClose = vi.fn(), onPayday = vi.fn(), onJoint = vi.fn()
let turnDay: (day: string) => void
function open(document = confirmed(), { month = MONTH, today: opened = '2026-12-23', joint = false, signedIn = undefined as string | undefined } = {}) {
  function Harness() {
    const [today, setToday] = useState(opened)
    turnDay = setToday
    const [value, setValue] = useState(document)
    saved = value
    change = setValue
    return <TransfersFlow document={value} setDocument={setValue} month={month} today={today} joint={joint} onClose={onClose} onPayday={onPayday} onJoint={onJoint}/>
  }
  return render(<StrictMode><SharedEditingContext.Provider value={signedIn ? sharedAs(signedIn) : null}><Harness/></SharedEditingContext.Provider></StrictMode>)
}
const ticks = () => saved.ticks?.[MONTH] ?? {}
const heading = () => screen.getByRole('heading', { level: 1 })
/** The page's clock. `tap` presses at once, as the second half of a double tap does; `press` takes a second first. */
let clock = 0
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const press = (name: string) => { clock += 1000; tap(name) }
const segments = () => [...document.querySelectorAll('.funnel-progress span')].map(segment => segment.className.replace('is-', '') || 'todo')
const toast = () => within(document.querySelector<HTMLElement>('.toast')!)
const fact = (term: string) => screen.queryByText(term, { selector: 'dt' })?.nextElementSibling?.textContent

beforeEach(() => {
  clock = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  localStorage.setItem('north.transferPerson', 'ada')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText: vi.fn(async () => {}) } })
})
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks() })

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
  clock += 1000
  fireEvent.click(document.querySelector<HTMLElement>('.funnel-actions > .button--quiet')!)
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
  clock += 1000
  fireEvent.click(document.querySelector<HTMLElement>('.funnel-actions > .button--quiet')!)
  expect(ticks()['ada:fund:joint']!.amountPence).toBe(200000)
})

it('never asks for a move again when the plan went down after it was sent', () => {
  const earlier = { amountPence: 222545, at: '2026-12-22T08:15:00.000Z', by: 'ben' }
  open({ ...confirmed(), ticks: { [MONTH]: { 'ada:fund:joint': earlier } } })
  expect(heading()).toHaveAccessibleName('Already sent £2,225.45 to Monzo Joint')
  expect(heading()).not.toHaveTextContent(/Send/)
  expect(fact('Changed')).toBe('£10.00 less is needed now')
  expect(screen.queryByRole('button', { name: /^Copy/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^(Skip|Back)/ })).not.toBeInTheDocument()
  // Nothing here invites a second send.
  expect(screen.queryByRole('button', { name: 'Sent it' })).not.toBeInTheDocument()
  press('Got it')
  expect(ticks()).toEqual({ 'ada:fund:joint': { amountPence: 221545, at: NOW.toISOString(), by: 'ada' } })
  expect(toast().getByText('£2,225.45 already sent')).toBeInTheDocument()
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
  ['joint pot moves when Ben’s pay isn’t confirmed', confirmed, { joint: true }],
  ['joint pot moves of a month behind us', () => confirmPay(confirmPay(seed(), '2026-10', 'ada', NOW, 'ada'), '2026-10', 'ben', NOW, 'ben'), { month: '2026-10', joint: true }],
  ['joint pot moves when the plan has none', () => JOINT_POTS.reduce((next, pot) => without(pot)(next), bothConfirmed()), { joint: true }],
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

it('takes a double tap on Sent it as one press', () => {
  open()
  press('Sent it')
  tap('Sent it')
  expect(Object.keys(ticks())).toEqual(['ada:fund:joint'])
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  expect(screen.getByRole('button', { name: 'Sent it' })).toBeEnabled()
  clock += 499
  tap('Sent it')
  expect(Object.keys(ticks())).toEqual(['ada:fund:joint'])
  clock += 1
  tap('Sent it')
  expect(Object.keys(ticks())).toEqual(['ada:fund:joint', 'ada:fund:saving'])
})

it('takes a double tap on Next as one press', () => {
  open()
  press('Sent it')
  press('Back')
  press('Next')
  tap('Sent it')
  expect(Object.keys(ticks())).toEqual(['ada:fund:joint'])
  press('Sent it')
  expect(Object.keys(ticks())).toEqual(['ada:fund:joint', 'ada:fund:saving'])
})

it('ignores the tail of the double tap that opened it, or that ended it', () => {
  open(setTicks('ada:fund:joint', 'ada:fund:saving', 'ada:fund:ada', 'ada:fund:ben'))
  tap('Sent it')
  expect(ticks()['ada:move:ada-spend']).toBeUndefined()
  press('Sent it')
  tap('Back to Home')
  expect(onClose).not.toHaveBeenCalled()
  press('Back to Home')
  expect(onClose).toHaveBeenCalledTimes(1)
})

it('keeps the run it opened with when the month turns', () => {
  open(confirmed(), { today: '2026-12-31' })
  press('Skip for now')
  act(() => turnDay('2027-01-01'))
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  expect(screen.getByText('Your moves · 2 of 5', { selector: '.count' })).toBeInTheDocument()
  // The words follow the real day.
  press('Sent it')
  press('Back')
  expect(heading()).toHaveAccessibleName('Sent 23/12 09:41 £704.75 to Monzo Joint Savings')
})

it('starts each move at the top, whichever part of the page scrolls', () => {
  open()
  window.document.documentElement.scrollTop = 44
  const page = window.document.querySelector('.funnel-page')!
  page.scrollTop = 30
  press('Skip for now')
  expect(window.document.documentElement.scrollTop).toBe(0)
  expect(page.scrollTop).toBe(0)
})

/** The plan with a new pot of Ada's, so one more move. */
const withPot = (document: BudgetDocument): BudgetDocument => {
  const next = structuredClone(document)
  next.budget.pots.push({ id: 'ada-new', name: 'Bikes', accountId: 'ada' })
  editEveryMonth(next.budget, items => {
    const item = items.find(row => row.destination.kind === 'pot' && row.destination.potId === 'ada-spend')!
    items.push({ ...item, id: 'bike', name: 'Bike', destination: { kind: 'pot', potId: 'ada-new' } })
  })
  return next
}
const without = (potId: string) => (document: BudgetDocument): BudgetDocument => {
  const next = structuredClone(document)
  editEveryMonth(next.budget, items => items.filter(row => !(row.destination.kind === 'pot' && row.destination.potId === potId)))
  return next
}

it('stays in place when a move is added, and ends when that last one goes', () => {
  open()
  for (let move = 0; move < 4; move++) press('Skip for now')
  act(() => change(withPot))
  expect(heading()).toHaveAccessibleName('Move £1,135.42 to your Spending')
  expect(screen.getByText('Your moves · 5 of 6', { selector: '.count' })).toBeInTheDocument()
  press('Skip for now')
  expect(heading().textContent).toContain('to your Bikes')
  act(() => change(without('ada-new')))
  // Nothing comes after it, so this is the end, not a jump back to the first move.
  expect(heading()).toHaveAccessibleName('5 of your moves are still to send')
})

it('goes on to the next move when the one on screen goes', () => {
  open(withPot(confirmed()))
  const names = () => heading().textContent!
  for (let move = 0; move < 4; move++) press('Skip for now')
  const [gone, next] = names().includes('Bikes') ? ['ada-new', 'Spending'] : ['ada-spend', 'Bikes']
  act(() => change(without(gone!)))
  expect(names()).toContain(`to your ${next}`)
})

it('shows the replacement when the last move is swapped for another', () => {
  open()
  for (let move = 0; move < 4; move++) press('Skip for now')
  act(() => change(document => without('ada-spend')(withPot(document))))
  expect(heading().textContent).toContain('to your Bikes')
  expect(screen.getByText('Your moves · 5 of 5', { selector: '.count' })).toBeInTheDocument()
})

it('Undo keeps a tick that arrived in the same moment as the press', () => {
  open()
  const arrived = { amountPence: 200000, at: '2026-12-23T09:40:59.000Z', by: 'ben' }
  clock += 1000
  act(() => {
    change(document => ({ ...document, ticks: { [MONTH]: { 'ada:fund:joint': arrived } } }))
    screen.getByRole('button', { name: 'Sent it' }).click()
  })
  expect(ticks()['ada:fund:joint']!.amountPence).toBe(221545)
  fireEvent.click(toast().getByRole('button', { name: 'Undo' }))
  expect(ticks()['ada:fund:joint']).toEqual(arrived)
})

it('Undo in the toast leaves a tick someone has changed since', () => {
  open()
  press('Sent it')
  act(() => change(document => setStepTick(document, MONTH, 'ada:fund:joint', 221545, new Date('2026-12-23T10:30:00.000Z'), 'ben')))
  fireEvent.click(toast().getByRole('button', { name: 'Undo' }))
  expect(ticks()['ada:fund:joint']).toEqual({ amountPence: 221545, at: '2026-12-23T10:30:00.000Z', by: 'ben' })
  expect(heading()).toHaveAccessibleName('Sent 10:30 £2,215.45 to Monzo Joint')
})

it('hides the toast once its move is undone on screen, and only then', () => {
  open()
  press('Sent it')
  press('Sent it')
  press('Back')
  press('Back')
  const undo = () => { clock += 1000; fireEvent.click(document.querySelector<HTMLElement>('.funnel-actions > .button--quiet')!) }
  undo()
  expect(toast().getByText('£704.75 sent')).toBeInTheDocument()
  press('Skip for now')
  undo()
  expect(document.querySelector('.toast')).toBeEmptyDOMElement()
  expect(ticks()).toEqual({})
})

it('says a pot move is moved', () => {
  open(setTicks('ada:fund:joint', 'ada:fund:saving', 'ada:fund:ada', 'ada:fund:ben'))
  press('Sent it')
  expect(toast().getByText('£1,135.42 moved')).toBeInTheDocument()
  cleanup()
  open(setStepTick(confirmed(), MONTH, 'ada:move:ada-spend', 100000, NOW, 'ada'))
  for (let move = 0; move < 4; move++) press('Skip for now')
  expect(fact('Changed')).toBe('£1,000.00 already moved')
})

it('fills a segment for each move sent, and marks the one on screen', () => {
  open()
  press('Skip for now')
  press('Sent it')
  expect(segments()).toEqual(['todo', 'done', 'now', 'todo', 'todo'])
  press('Back')
  expect(segments()).toEqual(['todo', 'done', 'todo', 'todo', 'todo'])
})

it('records the signed-in adult, whatever the device says', () => {
  localStorage.setItem('north.transferPerson', 'ben')
  open(confirmed(), { signedIn: 'ada' })
  press('Sent it')
  expect(ticks()['ada:fund:joint']!.by).toBe('ada')
})

/** The buttons under the card, not the toast's Undo. */
const tapUnder = (name: string) => fireEvent.click(within(document.querySelector<HTMLElement>('.funnel-actions')!).getByRole('button', { name }))

it('keeps the next move’s tick when a double tap lands on its Undo', () => {
  const before = setTicks('ada:fund:saving')
  open(before)
  press('Sent it')
  tapUnder('Undo')
  expect(ticks()['ada:fund:saving']).toEqual(before.ticks![MONTH]!['ada:fund:saving'])
  expect(heading()).toHaveAccessibleName('Sent 09:41 £704.75 to Monzo Joint Savings')
  clock += 500
  tapUnder('Undo')
  expect(ticks()['ada:fund:saving']).toBeUndefined()
})

it('stays on the next move when a double tap lands on its Back or Skip', () => {
  open()
  press('Sent it')
  fireEvent.click(document.querySelector<HTMLElement>('.funnel-back button')!)
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  tapUnder('Skip for now')
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  clock += 500
  tapUnder('Skip for now')
  expect(heading()).toHaveAccessibleName('Send £698.72 to Starling Ada')
  clock += 500
  fireEvent.click(document.querySelector<HTMLElement>('.funnel-back button')!)
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
})

/** The end screen: the line under the heading, and each row as [marker, move, state]. */
const lede = () => heading().nextElementSibling?.textContent
const rows = () => within(document.querySelector<HTMLElement>('.funnel-list')!).getAllByRole('listitem')
const states = () => rows().map(row => [...row.children].slice(1).map(cell => cell.textContent))
const under = () => within(document.querySelector<HTMLElement>('.funnel-actions')!).getAllByRole('button').map(button => button.textContent)
const bothConfirmed = (document = confirmed()) => confirmPay(document, MONTH, 'ben', NOW, 'ben')
const WAITS = 'They’ll be on Home as soon as it’s confirmed.'
/** Every step of everyone's this month, but those named. */
const tickAll = (document: BudgetDocument, ...but: string[]) => paydaySteps(monthPaydayPlans(document, MONTH).plans).filter(step => !but.includes(step.key))
  .reduce((next, step) => setStepTick(next, MONTH, step.key, step.amountPence, NOW, 'ada'), document)
/** To the end, sending every move but those at these places. */
const finish = (...skipped: number[]) => { for (let move = 0; move < 5; move++) press(!skipped.includes(move) ? 'Sent it' : move === 4 ? 'Skip to the end' : 'Skip for now') }

it('ends with every move sent, and what the joint pot moves wait for', () => {
  open()
  finish()
  expect(heading()).toHaveAccessibleName('Your moves are done')
  expect(heading()).toHaveFocus()
  expect(lede()).toBe(`Joint pot moves wait for Ben’s pay on Thursday 24 December. ${WAITS}`)
  // A move inside your own account is moved, as Payday says it.
  expect(document.querySelector('.funnel-page')).toHaveClass('funnel-page--end')
  expect(states()).toEqual([
    ['£2,215.45 to Monzo Joint', 'Sent'], ['£704.75 to Monzo Joint Savings', 'Sent'], ['£698.72 to Starling Ada', 'Sent'], ['£810.74 to Nationwide Ben', 'Sent'],
    ['£1,135.42 to your Spending', 'Moved'], ['Joint pot moves', 'Waiting for Ben’s pay'],
  ])
  expect(under()).toEqual(['Back to Home'])
  expect(document.querySelector('.funnel-seal')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByText('Your moves', { selector: '.count' })).toBeInTheDocument()
  expect(segments()).toEqual(['done', 'done', 'done', 'done', 'done'])
})

it('leaves the date out once it has passed, by the day it really is', () => {
  open(confirmed(), { today: '2026-12-24' })
  finish()
  expect(lede()).toBe(`Joint pot moves wait for Ben’s pay on Thursday 24 December. ${WAITS}`)
  act(() => turnDay('2026-12-25'))
  expect(lede()).toBe(`Joint pot moves wait for Ben’s pay. ${WAITS}`)
})

it('counts the moves you skipped, and says they stay on Home', () => {
  open()
  finish(0, 4)
  expect(heading()).toHaveAccessibleName('2 of your moves are still to send')
  expect(lede()).toBe('Skipped ones stay on Home.')
  expect(states().map(([, state]) => state)).toEqual(['To send', 'Sent', 'Sent', 'Sent', 'To move', 'Waiting for Ben’s pay'])
  expect(segments()).toEqual(['todo', 'done', 'done', 'done', 'todo'])
  cleanup()
  open()
  finish(1)
  expect(heading()).toHaveAccessibleName('1 of your moves is still to send')
  expect(states()[1]).toEqual(['£704.75 to Monzo Joint Savings', 'To send'])
})

it('leads on to the joint pot moves when everyone’s pay is in', () => {
  open(bothConfirmed())
  finish()
  expect(heading()).toHaveAccessibleName('Your moves are done')
  expect(lede()).toBe('The joint pot moves are ready.')
  expect(states().at(-1)).toEqual(['Joint pot moves', 'Ready'])
  expect(under()).toEqual(['Do the joint pot moves', 'Back to Home'])
  // Either could be the tail of a double tap on the last Sent it.
  tap('Do the joint pot moves')
  tap('Back to Home')
  expect(onJoint).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()
  press('Do the joint pot moves')
  expect(onJoint).toHaveBeenCalledTimes(1)
  expect(onClose).not.toHaveBeenCalled()
  press('Back to Home')
  expect(onClose).toHaveBeenCalledTimes(1)
})

it('offers the joint pot moves as soon as Ben’s pay is confirmed, but not to a press already on its way', () => {
  open()
  finish()
  clock += 1000
  act(() => change(document => bothConfirmed(document)))
  expect(lede()).toBe('The joint pot moves are ready.')
  tap('Do the joint pot moves')
  expect(onJoint).not.toHaveBeenCalled()
  press('Do the joint pot moves')
  expect(onJoint).toHaveBeenCalledTimes(1)
})

it('keeps the joint pot moves waiting for yours while any is skipped, whoever’s pay is in', () => {
  // Moving them on would take money out of the joint account that hasn't gone in.
  open(bothConfirmed())
  finish(0)
  expect(heading()).toHaveAccessibleName('1 of your moves is still to send')
  expect(lede()).toBe('Skipped ones stay on Home.')
  expect(states().at(-1)).toEqual(['Joint pot moves', 'Waiting for your moves'])
  expect(rows().at(-1)).toHaveClass('is-waiting')
  expect(rows().at(-1)!.querySelector('.lucide-circle-dashed')).not.toBeNull()
  expect(under()).toEqual(['Back to Home'])
  // Sent on another device: now they're ready, but not to a press already on its way.
  clock += 1000
  act(() => change(document => setStepTick(document, MONTH, 'ada:fund:joint', 221545, NOW, 'ada')))
  expect(states().at(-1)).toEqual(['Joint pot moves', 'Ready'])
  tap('Do the joint pot moves')
  expect(onJoint).not.toHaveBeenCalled()
  press('Do the joint pot moves')
  expect(onJoint).toHaveBeenCalledTimes(1)
})

it('draws the seal only once none of yours is left to send', () => {
  open()
  finish(0)
  expect(document.querySelector('.funnel-seal')).toBeNull()
  act(() => change(document => setStepTick(document, MONTH, 'ada:fund:joint', 221545, NOW, 'ada')))
  expect(heading()).toHaveAccessibleName('Your moves are done')
  expect(document.querySelector('.funnel-seal')).not.toBeNull()
})

/** Ben's pay came on 31 December and it's now 2 January: Ada's pay is over a week old, and all but one joint move and some of Ada's are made. */
const nearlyBehind = (...left: string[]) => tickAll(bothConfirmed({ ...confirmed(), payDates: { [MONTH]: { ada: '2026-12-23', ben: '2026-12-31' } } }), 'household:move:bills', ...left)
/** The last joint move is ticked, and Ada's February pay is in already, so the next payday has begun. */
const nextBegins = (document: BudgetDocument) => ({ ...setStepTick(document, MONTH, 'household:move:bills', 96558, NOW, 'ben'), payDates: { ...document.payDates, '2027-02': { ada: '2027-01-02' } } })

it('keeps every move it opened with when a change elsewhere puts the month behind', () => {
  open(nearlyBehind('ada:fund:saving'), { today: '2027-01-02' })
  // On from it, past the three already sent.
  press('Skip for now')
  for (let move = 0; move < 3; move++) press('Next')
  expect(heading()).toHaveAccessibleName('1 of your moves is still to send')
  act(() => change(nextBegins))
  // February is the live month now, so January's open moves are behind.
  expect(paydayBehind(saved, '2027-01-02').live).toBe('2027-02')
  expect(heading()).toHaveAccessibleName('1 of your moves is still to send')
  expect(states().filter(([, state]) => state === 'To send')).toEqual([['£704.75 to Monzo Joint Savings', 'To send']])
  expect(states()).toHaveLength(5)
})

it('stays on the move on screen when a change elsewhere puts the month behind', () => {
  open(nearlyBehind('ada:fund:saving', 'ada:fund:ada'), { today: '2027-01-02' })
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  act(() => change(nextBegins))
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  expect(screen.getByText('Your moves · 2 of 5', { selector: '.count' })).toBeInTheDocument()
  press('Sent it')
  expect(ticks()['ada:fund:saving']!.amountPence).toBe(70475)
  expect(heading()).toHaveAccessibleName('Send £698.72 to Starling Ada')
})

/** Only Ada is paid. */
const onePaid = () => { const next = structuredClone(confirmed()); next.budget.incomeSources = next.budget.incomeSources.filter(source => source.personId === 'ada'); delete next.payDates![MONTH]!.ben; return next }
const undatedBen = () => { const next = structuredClone(confirmed()); delete next.payDates![MONTH]!.ben; for (const source of next.budget.incomeSources) if (source.personId === 'ben') delete source.payday; return next }

it.each<[string, () => BudgetDocument, string]>([
  ['an adult with no pay date holds nothing up', undatedBen, 'Ready'],
  ['only one adult is paid', onePaid, 'Ready'],
  ['Ben’s pay is still to come', confirmed, 'Waiting for Ben’s pay'],
])('says where the joint pot moves stand once yours are sent: %s', (_, make, state) => {
  const document = make()
  open(tickAll(document, ...paydaySteps(monthPaydayPlans(document, MONTH).plans).filter(step => step.personId !== 'ada').map(step => step.key)))
  expect(heading()).toHaveAccessibleName('Your moves are done')
  expect(states().at(-1)).toEqual(['Joint pot moves', state])
})

it('names your own pay when its confirmation is undone while this is open', () => {
  open()
  act(() => change(document => ({ ...document, payConfirmations: {} })))
  finish(0, 1, 2, 3, 4)
  expect(states().at(-1)).toEqual(['Joint pot moves', 'Waiting for your and Ben’s pay'])
})

it('says nothing of joint pot moves when the plan has none', () => {
  open(JOINT_POTS.reduce((next, pot) => without(pot)(next), confirmed()))
  // Nothing goes into Joint Savings now, so there are four.
  for (let move = 0; move < 4; move++) press('Sent it')
  expect(heading()).toHaveAccessibleName('Your moves are done')
  expect(lede()).toBeUndefined()
  expect(states()).toHaveLength(4)
  expect(document.querySelector('.funnel-body')).not.toHaveTextContent(/joint pot/i)
  expect(under()).toEqual(['Back to Home'])
})

it('never counts a move sent for more than the plan now needs, and shows what went', () => {
  open()
  finish(1)
  act(() => change(document => setStepTick(setStepTick(document, MONTH, 'ada:fund:joint', 222545, NOW, 'ada'), MONTH, 'ada:move:ada-spend', 114542, NOW, 'ada')))
  expect(heading()).toHaveAccessibleName('1 of your moves is still to send')
  expect(states()[0]).toEqual(['£2,225.45 to Monzo Joint', 'Already sent'])
  expect(states()[4]).toEqual(['£1,145.42 to your Spending', 'Already moved'])
  expect(rows().map(row => row.className)).toEqual(['is-done', '', 'is-done', 'is-done', 'is-done', 'is-waiting'])
})

it('lists only what is left to send when the plan went up', () => {
  open(setStepTick(confirmed(), MONTH, 'ada:fund:joint', 200000, NOW, 'ada'))
  finish(0)
  expect(states()[0]).toEqual(['£215.45 to Monzo Joint', 'To send'])
})

it('says a household of one is funded, with nothing of anything joint', () => {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }] }
  document.budget.categories = [{ id: 'c', name: 'Bills' }]
  document.budget.accounts = [{ id: 'current', name: 'Current', provider: 'Monzo', ownerPersonIds: ['ada'] }]
  document.budget.pots = [{ id: 'rent', name: 'Rent', accountId: 'current' }]
  document.budget.incomeSources = [{ id: 'pay', personId: 'ada', name: 'Pay', type: 'employment', baseAmountPence: 200000, changes: {}, payday: { day: 23, ifNotWorkingDay: 'previous' } }]
  setMonth(document.budget, '2026-12', [{ id: 'b', name: 'Rent', categoryId: 'c', entryAmountPence: 90000, amountPence: 90000, frequency: 'monthly', destination: { kind: 'pot', potId: 'rent' }, funding: 'proportional' }])
  open(tickAll(confirmPay(document, MONTH, 'ada', NOW, 'ada')))
  expect(heading()).toHaveAccessibleName('January is funded')
  expect(lede()).toBe('Next payday is Friday 22 January.')
  expect(window.document.querySelector('.funnel-page')).not.toHaveTextContent(/joint/i)
})

// ——— The joint pot moves ———

const jointKey = (pot: string) => `household:move:${pot}`
/** Everyone's own moves are sent, and none of the joint ones. */
const shared = () => tickAll(bothConfirmed(), ...JOINT_POTS.map(jointKey))
const JOINT: Record<string, number> = { bills: 96558, groceries: 32547, holidays: 158636, emergency: 148923 }
const jointTicks = () => Object.fromEntries(Object.entries(ticks()).filter(([key]) => key.startsWith('household:')).map(([key, tick]) => [key.split(':')[2]!, tick]))
const madeBy = (by: string, ...pots: string[]) => (document: BudgetDocument) => pots.reduce((next, pot) => setStepTick(next, MONTH, jointKey(pot), JOINT[pot]!, new Date('2026-12-23T08:15:00.000Z'), by), document)
const openJoint = (document = shared(), options: Parameters<typeof open>[1] = {}) => open(document, { ...options, joint: true })
/** One move's row, by the pot it goes to. */
const row = (pot: string) => rows().find(item => item.querySelector('.step__text')!.textContent!.endsWith(` to ${pot}`))!
const inRow = (pot: string, name: string) => within(row(pot)).getByRole('button', { name })
const tapRow = (pot: string, name: string) => fireEvent.click(inRow(pot, name))
const pressRow = (pot: string, name: string) => { clock += 1000; tapRow(pot, name) }
const stateOf = (pot: string) => row(pot).querySelector('.step__state')?.textContent
const groups = () => within(document.querySelector<HTMLElement>('.funnel-body')!).queryAllByRole('heading', { level: 2 }).map(group => [group.textContent, ...within(group.nextElementSibling as HTMLElement).getAllByRole('listitem').map(item => item.querySelector('.step__text')!.textContent)])
/** What a screen reader hears: one message at a time. */
const said = () => screen.getAllByRole('status').map(status => status.firstChild?.textContent ?? '').filter(Boolean)
/** More went to Bills than the plan now needs. */
const moreToBills = (document: BudgetDocument) => setStepTick(document, MONTH, jointKey('bills'), 97558, NOW, 'ben')
const PAY_IN = 'Ben’s pay and yours are both in, so either of you can make these.'

it('lists the joint pot moves under the account each leaves', () => {
  openJoint()
  expect(heading()).toHaveAccessibleName('Joint pot moves')
  expect(screen.getByText('Joint pot moves · 0 of 4', { selector: '.count' })).toBeInTheDocument()
  expect(lede()).toBe(`Out of your joint accounts, into each pot. ${PAY_IN}`)
  expect(groups()).toEqual([
    ['Monzo Joint', '£965.58 to Bills', '£325.47 to Groceries', '£1,586.36 to Holidays'],
    ['Monzo Joint Savings', '£1,489.23 to Emergency'],
  ])
  expect(segments()).toEqual(['now', 'todo', 'todo', 'todo'])
  expect(under()).toEqual(['Sent all 4'])
  expect(onClose).not.toHaveBeenCalled()
})

it('names no account when there is only one', () => {
  openJoint(tickAll(without('emergency')(bothConfirmed()), ...JOINT_POTS.map(jointKey)))
  expect(groups()).toEqual([])
  expect(rows()).toHaveLength(3)
  expect(lede()).toBe(`Out of Monzo Joint, into each pot. ${PAY_IN}`)
  cleanup()
  // Whichever account it is, that's the one named.
  openJoint(tickAll(['bills', 'groceries', 'holidays'].reduce((next, pot) => without(pot)(next), bothConfirmed()), jointKey('emergency')))
  expect(rows()).toHaveLength(1)
  expect(lede()).toBe(`Out of Monzo Joint Savings, into each pot. ${PAY_IN}`)
})

it('Sent it on a row records that move, and its Undo takes the focus', () => {
  openJoint()
  pressRow('Bills', 'Sent it')
  expect(jointTicks()).toEqual({ bills: { amountPence: 96558, at: NOW.toISOString(), by: 'ada' } })
  expect(stateOf('Bills')).toBe('Sent 09:41')
  expect(inRow('Bills', 'Undo')).toHaveFocus()
  expect(said()).toEqual(['£965.58 to Bills: done'])
  expect(segments()).toEqual(['done', 'now', 'todo', 'todo'])
  expect(under()).toEqual(['Sent the other 3'])
  // The row has its own Undo, so there's no toast.
  expect(document.querySelector('.toast')).toBeEmptyDOMElement()
  pressRow('Bills', 'Undo')
  expect(jointTicks()).toEqual({})
  expect(inRow('Bills', 'Sent it')).toHaveFocus()
  expect(said()).toEqual(['£965.58 to Bills: back to do. No money was moved.'])
  // The other person's move changes only the count.
  act(() => change(madeBy('ben', 'groceries')))
  expect(said()).toEqual(['Joint pot moves · 1 of 4'])
  // And what was said before doesn't come back when the count does.
  act(() => change(document => setStepTick(document, MONTH, jointKey('groceries'), null)))
  expect(said()).toEqual(['Joint pot moves · 0 of 4'])
})

it('says who made a move, and lets either of you undo it', () => {
  openJoint(madeBy('ben', 'bills')(shared()))
  expect(stateOf('Bills')).toBe('Made by Ben')
  pressRow('Bills', 'Undo')
  expect(jointTicks()).toEqual({})
})

it('says when a move was made if nobody is named, and when it was only confirmed later', () => {
  const at = new Date(2026, 11, 22, 8, 15).toISOString()
  const document = shared()
  openJoint({ ...document, ticks: { [MONTH]: { ...document.ticks![MONTH], [jointKey('bills')]: { amountPence: 96558, at }, [jointKey('groceries')]: { amountPence: 32547, at, by: 'ben', confirmedLater: true } } } })
  expect(stateOf('Bills')).toBe('Sent 22/12 08:15')
  expect(stateOf('Groceries')).toBe('Confirmed later · Ben · 22/12 08:15')
})

it('sends all of them, or what’s left, and its Undo restores only those', () => {
  openJoint()
  press('Sent all 4')
  expect(Object.keys(jointTicks()).sort()).toEqual([...JOINT_POTS].sort())
  expect(said()).toEqual(['4 moves sent'])
  expect(heading()).toHaveAccessibleName('January is funded')
  expect(under()).toEqual(['Back to Home'])
  press('Back to Home')
  expect(onClose).toHaveBeenCalledTimes(1)
  cleanup()

  openJoint(madeBy('ben', 'bills')(shared()))
  const bens = jointTicks().bills
  press('Sent the other 3')
  expect(jointTicks()).toEqual({ bills: bens, ...Object.fromEntries(['groceries', 'holidays', 'emergency'].map(pot => [pot, { amountPence: JOINT[pot], at: NOW.toISOString(), by: 'ada' }])) })
  expect(toast().getByText('3 moves sent')).toBeInTheDocument()
  clock += 1000
  fireEvent.click(toast().getByRole('button', { name: 'Undo' }))
  expect(jointTicks()).toEqual({ bills: bens })
  expect(heading()).toHaveFocus()
  expect(said()).toEqual(['3 moves: back to do. No money was moved.'])
  pressRow('Groceries', 'Sent it')
  pressRow('Holidays', 'Sent it')
  press('Sent the last one')
  expect(toast().getByText('1 move sent')).toBeInTheDocument()
  expect(jointTicks().bills).toEqual(bens)
})

it('never touches a move someone else made in the same moment', () => {
  openJoint()
  clock += 1000
  act(() => {
    change(madeBy('ben', 'bills'))
    screen.getByRole('button', { name: 'Sent all 4' }).click()
  })
  const at = '2026-12-23T08:15:00.000Z'
  expect(jointTicks().bills).toEqual({ amountPence: 96558, at, by: 'ben' })
  expect(toast().getByText('3 moves sent')).toBeInTheDocument()
  clock += 1000
  fireEvent.click(toast().getByRole('button', { name: 'Undo' }))
  expect(jointTicks()).toEqual({ bills: { amountPence: 96558, at, by: 'ben' } })
  // The same for one row, even when the other person's plan had another amount.
  clock += 1000
  act(() => {
    change(document => setStepTick(document, MONTH, jointKey('groceries'), 30000, new Date(at), 'ben'))
    inRow('Groceries', 'Sent it').click()
  })
  expect(jointTicks().groceries).toEqual({ amountPence: 30000, at, by: 'ben' })
  // And an Undo aimed at a tick that has since been replaced.
  clock += 1000
  const later = '2026-12-23T09:30:00.000Z'
  act(() => {
    change(document => setStepTick(document, MONTH, jointKey('bills'), 96558, new Date(later), 'ben'))
    inRow('Bills', 'Undo').click()
  })
  expect(jointTicks().bills!.at).toBe(later)
})

it('says what the joint pot moves are ready after, and still lets them be ticked', () => {
  openJoint(['ben:fund:joint', 'ben:fund:saving'].reduce((next, key) => setStepTick(next, MONTH, key, null), shared()))
  expect(lede()).toBe('Ready once Ben’s £1,552.27 and £784.48 are sent')
  expect(rows().every(item => item.classList.contains('step--early'))).toBe(true)
  pressRow('Bills', 'Sent it')
  expect(jointTicks().bills!.by).toBe('ada')
  // Only Joint Savings still waits, and Joint has moves that are ready.
  act(() => change(document => setStepTick(document, MONTH, 'ben:fund:joint', 155227, NOW, 'ben')))
  expect(lede()).toBe('Monzo Joint Savings is ready once Ben’s £784.48 is sent')
  expect(row('Groceries')).not.toHaveClass('step--early')
  expect(row('Emergency')).toHaveClass('step--early')
  act(() => change(document => setStepTick(document, MONTH, 'ada:fund:saving', null)))
  expect(lede()).toBe('Monzo Joint Savings is ready once your £704.75 and Ben’s £784.48 are sent')
  // With nothing left to make from Joint, every account with moves left is waiting.
  pressRow('Groceries', 'Sent it')
  pressRow('Holidays', 'Sent it')
  expect(lede()).toBe('Ready once your £704.75 and Ben’s £784.48 are sent')
  act(() => change(document => ['ada:fund:joint', 'ben:fund:joint', jointKey('bills')].reduce((next, key) => setStepTick(next, MONTH, key, null), document)))
  expect(lede()).toBe('Ready once your £2,215.45 and £704.75, and Ben’s £1,552.27 and £784.48 are sent')
})

it('never says pay is in that nobody has confirmed', () => {
  openJoint(tickAll(undatedBen(), ...JOINT_POTS.map(jointKey)))
  expect(lede()).toBe('Out of your joint accounts, into each pot. Either of you can make these.')
  cleanup()
  // Taken back while this is open: Ben has no pay to confirm any more.
  openJoint()
  expect(lede()).toBe(`Out of your joint accounts, into each pot. ${PAY_IN}`)
  act(() => change(() => tickAll(undatedBen(), ...JOINT_POTS.map(jointKey))))
  expect(lede()).toBe('Out of your joint accounts, into each pot. Either of you can make these.')
  expect(onClose).not.toHaveBeenCalled()
  // Nobody can make them once there's nothing left to send, though one still wants its Got it.
  act(() => change(moreToBills))
  press('Sent all 3')
  expect(lede()).toBe('Out of your joint accounts, into each pot.')
  cleanup()
  openJoint(moreToBills(shared()))
  press('Sent all 3')
  expect(lede()).toBe('Out of your joint accounts, into each pot. Ben’s pay and yours are both in.')
})

it('names everyone’s pay in a household of three', () => {
  openJoint()
  act(() => change(document => tickAll({
    ...document, household: { ...document.household, adults: [...document.household.adults, { id: 'cat', name: 'Cat' }] },
    payDates: { [MONTH]: { ...document.payDates![MONTH], cat: '2026-12-23' } }, payConfirmations: { [MONTH]: { ...document.payConfirmations![MONTH], cat: { at: NOW.toISOString(), by: 'cat' } } },
  }, ...JOINT_POTS.map(jointKey))))
  expect(lede()).toBe('Out of your joint accounts, into each pot. Ben’s and Cat’s pay and yours are all in, so any of you can make these.')
})

it('has no list or line in a household of one, which has no joint pot moves', () => {
  openJoint()
  act(() => change(document => ({ ...document, household: { ...document.household, adults: document.household.adults.filter(adult => adult.id === 'ada') } })))
  expect(lede()).toBeUndefined()
  expect(document.querySelector('.funnel-list')).toBeNull()
  expect(under()).toEqual(['Back to Home'])
})

it('opens again with the ticks as saved', () => {
  const view = openJoint()
  pressRow('Groceries', 'Sent it')
  view.unmount()
  act(() => { vi.setSystemTime(new Date(2026, 11, 23, 18, 5)) })
  openJoint(saved)
  expect(stateOf('Groceries')).toBe('Sent 09:41')
  expect(inRow('Bills', 'Sent it')).toBeInTheDocument()
  expect(segments()).toEqual(['now', 'done', 'todo', 'todo'])
  expect(screen.getByText('Joint pot moves · 1 of 4', { selector: '.count' })).toBeInTheDocument()
})

it('keeps Copied on its row when another is ticked, until another is copied', async () => {
  openJoint()
  const copied = () => rows().filter(item => item.querySelector('.step__copy-state')?.textContent).map(item => [item.querySelector('.step__text')!.textContent, item.querySelector('.step__copy-state')!.textContent])
  pressRow('Bills', 'Copy £965.58')
  await waitFor(() => expect(copied()).toEqual([['£965.58 to Bills', 'Copied']]))
  expect(window.navigator.clipboard.writeText).toHaveBeenLastCalledWith('965.58')
  expect(screen.getByText('£965.58 copied', { selector: '[role=status]' })).toBeInTheDocument()
  pressRow('Groceries', 'Sent it')
  expect(copied()).toEqual([['£965.58 to Bills', 'Copied']])
  pressRow('Holidays', 'Copy £1,586.36')
  await waitFor(() => expect(copied()).toEqual([['£1,586.36 to Holidays', 'Copied']]))
  vi.mocked(window.navigator.clipboard.writeText).mockRejectedValue(new Error('denied'))
  pressRow('Emergency', 'Copy £1,489.23')
  await waitFor(() => expect(copied()).toEqual([['£1,489.23 to Emergency', 'Couldn’t copy']]))
  expect(screen.getByText('Couldn’t copy £1,489.23. Type 1489.23 in your banking app.', { selector: '[role=status]' })).toBeInTheDocument()
})

it('asks for and copies only the difference when a joint move’s plan went up', async () => {
  const earlier = { amountPence: 90000, at: '2026-12-22T08:15:00.000Z', by: 'ben' }
  const document = shared()
  openJoint({ ...document, ticks: { [MONTH]: { ...document.ticks![MONTH], [jointKey('bills')]: earlier } } })
  expect(row('Bills').querySelector('.step__text')).toHaveTextContent('£65.58 more to Bills')
  expect(within(row('Bills')).getByText('Changed, £900.00 already moved')).toBeInTheDocument()
  pressRow('Bills', 'Copy £65.58')
  await waitFor(() => expect(row('Bills').querySelector('.step__copy-state')).toHaveTextContent('Copied'))
  expect(window.navigator.clipboard.writeText).toHaveBeenLastCalledWith('65.58')
  pressRow('Bills', 'Sent it')
  expect(jointTicks().bills!.amountPence).toBe(96558)
  // Undo puts the £900 back, so it isn't asked for again.
  pressRow('Bills', 'Undo')
  expect(jointTicks().bills).toEqual(earlier)
})

it('never asks for a joint move again when its plan went down', () => {
  const earlier = { amountPence: 97558, at: '2026-12-22T08:15:00.000Z', by: 'ben' }
  const document = shared()
  openJoint({ ...document, ticks: { [MONTH]: { ...document.ticks![MONTH], [jointKey('bills')]: earlier } } })
  expect(row('Bills').querySelector('.step__text')).toHaveTextContent('Already moved £975.58 to Bills')
  expect(within(row('Bills')).getByText('£10.00 less is needed now')).toBeInTheDocument()
  expect(within(row('Bills')).getAllByRole('button').map(button => button.textContent)).toEqual(['Got it'])
  // It isn't one of those to send, and none is made yet.
  expect(screen.getByText('Joint pot moves · 0 of 4', { selector: '.count' })).toBeInTheDocument()
  press('Sent all 3')
  expect(toast().getByText('3 moves sent')).toBeInTheDocument()
  expect(jointTicks().bills).toEqual(earlier)
  expect(under()).toEqual(['Back to Home'])
  expect(screen.getByText('Joint pot moves · 3 of 4', { selector: '.count' })).toBeInTheDocument()
  pressRow('Bills', 'Got it')
  expect(jointTicks().bills).toEqual({ amountPence: 96558, at: NOW.toISOString(), by: 'ada' })
  // That was the last thing the month needed.
  undoToast()
  expect(jointTicks().bills).toEqual(earlier)
})

it('takes a double tap on a row as one press', () => {
  openJoint()
  pressRow('Bills', 'Sent it')
  tapRow('Bills', 'Undo')
  clock += 499
  tapRow('Bills', 'Undo')
  expect(Object.keys(jointTicks())).toEqual(['bills'])
  clock += 1
  tapRow('Bills', 'Undo')
  tapRow('Bills', 'Sent it')
  expect(jointTicks()).toEqual({})
})

it('records different rows ticked quickly, one after another', () => {
  openJoint()
  pressRow('Bills', 'Sent it')
  clock += 120
  tapRow('Groceries', 'Sent it')
  clock += 120
  tapRow('Holidays', 'Sent it')
  expect(Object.keys(jointTicks()).sort()).toEqual(['bills', 'groceries', 'holidays'])
})

it('takes a double tap on Sent all as one press', () => {
  openJoint()
  press('Sent all 4')
  tap('Back to Home')
  expect(onClose).not.toHaveBeenCalled()
  expect(Object.keys(jointTicks())).toHaveLength(4)
  press('Back to Home')
  expect(onClose).toHaveBeenCalledTimes(1)
})

/** Where the page would put an element. */
const place = (element: Element, top: number, height = 44) => vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ left: 280, right: 340, top, bottom: top + height, width: 60, height, x: 280, y: top, toJSON: () => ({}) })
const at = (y: number) => ({ detail: 1, clientX: 300, clientY: y })
const layAt = (element: HTMLElement, top: number) => { Object.defineProperty(element, 'offsetTop', { configurable: true, value: top }) }
const main = () => document.querySelector<HTMLElement>('.funnel-actions button')!
/** Ada scrolls the page. */
const scrollTo = (top: number) => { const page = document.querySelector('.funnel-page')!; page.scrollTop = top; fireEvent.scroll(page) }
/** Where each row is on the page: jsdom lays nothing out. */
const lay = (tops: Record<string, number>) => { for (const [pot, top] of Object.entries(tops)) layAt(row(pot), top) }
/** ...and for long enough that the page has nothing more to say about it. */
const drawnThere = () => { act(() => change(document => ({ ...document }))); clock += 1000 }

it('ignores a second tap in the same place, whatever has moved there', () => {
  openJoint()
  clock += 1000
  fireEvent.click(inRow('Bills', 'Sent it'), at(400))
  clock += 120
  fireEvent.click(inRow('Groceries', 'Sent it'), at(408))
  // A long row folded away, so the next row's button slid under the finger.
  place(inRow('Groceries', 'Sent it'), 390)
  fireEvent.click(inRow('Groceries', 'Sent it'), at(420))
  expect(Object.keys(jointTicks())).toEqual(['bills'])
  clock += 1000
  fireEvent.click(screen.getByRole('button', { name: 'Sent the other 3' }), at(400))
  clock += 120
  fireEvent.click(toast().getByRole('button', { name: 'Undo' }), at(400))
  expect(Object.keys(jointTicks())).toHaveLength(4)
})

it('never loses a press on the next row down, even edge to edge', () => {
  openJoint()
  clock += 1000
  fireEvent.click(inRow('Bills', 'Sent it'), at(417))
  clock += 60
  place(inRow('Groceries', 'Sent it'), 426)
  fireEvent.click(inRow('Groceries', 'Sent it'), at(430))
  expect(Object.keys(jointTicks())).toEqual(['bills', 'groceries'])
})

it('ignores a held Enter, which would undo what it just did', () => {
  openJoint()
  clock += 1000
  const enter = (repeat: boolean) => fireEvent.keyDown(document.activeElement!, { key: 'Enter', repeat })
  inRow('Bills', 'Sent it').focus()
  // False when the page has stopped the browser turning it into a click.
  expect(enter(false)).toBe(true)
  expect(enter(true)).toBe(false)
})

it('ignores a press that opened it, but Copy always copies', async () => {
  openJoint()
  tap('Sent all 4')
  tapRow('Bills', 'Sent it')
  expect(jointTicks()).toEqual({})
  tapRow('Bills', 'Copy £965.58')
  await waitFor(() => expect(row('Bills').querySelector('.step__copy-state')).toHaveTextContent('Copied'))
  pressRow('Groceries', 'Sent it')
  tapRow('Groceries', 'Undo')
  tapRow('Holidays', 'Copy £1,586.36')
  await waitFor(() => expect(row('Holidays').querySelector('.step__copy-state')).toHaveTextContent('Copied'))
})

it('ignores a press on a row someone else has just changed, on the main button, and on a row that moved because of it', () => {
  openJoint()
  clock += 1000
  // Bills folds as Ben ticks it, so the rows under it move up. Groceries is put above it, where nothing moves.
  lay({ Groceries: 100, Bills: 160, Holidays: 230, Emergency: 300 })
  drawnThere()
  lay({ Groceries: 100, Bills: 160, Holidays: 210, Emergency: 280 })
  act(() => change(madeBy('ben', 'bills')))
  // Ada was pressing Sent it, which is now Undo on the move Ben made.
  tapRow('Bills', 'Undo')
  tap('Sent the other 3')
  expect(Object.keys(jointTicks())).toEqual(['bills'])
  expect(stateOf('Bills')).toBe('Made by Ben')
  // Meant for whatever was there before.
  fireEvent.click(inRow('Holidays', 'Sent it'), at(215))
  expect(Object.keys(jointTicks())).toEqual(['bills'])
  // One that hasn't moved is the one that was meant, and the keyboard always is.
  fireEvent.click(inRow('Groceries', 'Sent it'), at(105))
  tapRow('Emergency', 'Sent it')
  expect(Object.keys(jointTicks())).toEqual(['bills', 'groceries', 'emergency'])
  clock += 500
  fireEvent.click(inRow('Holidays', 'Sent it'), at(215))
  expect(Object.keys(jointTicks())).toEqual(['bills', 'groceries', 'emergency', 'holidays'])
})

it('does not wait on rows your own press moved, nor on a page scrolled since', () => {
  openJoint()
  clock += 1000
  lay({ Bills: 100, Groceries: 160, Holidays: 230, Emergency: 300 })
  drawnThere()
  lay({ Bills: 100, Groceries: 140, Holidays: 210, Emergency: 280 })
  fireEvent.click(inRow('Bills', 'Sent it'), at(100))
  clock += 60
  fireEvent.click(inRow('Groceries', 'Sent it'), at(140))
  expect(Object.keys(jointTicks())).toEqual(['bills', 'groceries'])
  // Scrolled 50px down, every row is 50px further up the screen, but Ada did that.
  clock += 1000
  scrollTo(50)
  act(() => change(document => setStepTick(document, MONTH, jointKey('bills'), null)))
  fireEvent.click(inRow('Holidays', 'Sent it'), at(160))
  expect(Object.keys(jointTicks())).toEqual(['groceries', 'holidays'])
})

it('ignores a tap on any row the line above the list moved, though none of them changed', () => {
  const document = shared(), key = paydaySteps(monthPaydayPlans(document, MONTH).plans).find(step => step.key.startsWith('ben:fund:'))!.key
  openJoint(setStepTick(document, MONTH, key, null))
  expect(lede()).toMatch(/ready once Ben’s/i)
  clock += 1000
  lay({ Bills: 160, Groceries: 220, Holidays: 280, Emergency: 340 })
  layAt(main(), 420)
  drawnThere()
  // The longer line takes two more.
  lay({ Bills: 208, Groceries: 268, Holidays: 328, Emergency: 388 })
  layAt(main(), 468)
  act(() => change(next => setStepTick(next, MONTH, key, document.ticks![MONTH]![key]!.amountPence, new Date(2026, 11, 23, 9), 'ben')))
  expect(lede()).not.toMatch(/ready once/i)
  fireEvent.click(inRow('Bills', 'Sent it'), at(225))
  fireEvent.click(main(), at(470))
  expect(jointTicks()).toEqual({})
  // The keyboard has no place, so it presses what it's on.
  tapRow('Holidays', 'Sent it')
  expect(Object.keys(jointTicks())).toEqual(['holidays'])
  clock += 500
  fireEvent.click(inRow('Bills', 'Sent it'), at(225))
  expect(Object.keys(jointTicks()).sort()).toEqual(['bills', 'holidays'])
})

it('ignores a tap on rows that moved up as one above was taken out of the plan', () => {
  openJoint()
  clock += 1000
  lay({ Bills: 100, Groceries: 160, Holidays: 220, Emergency: 280 })
  drawnThere()
  lay({ Bills: 100, Holidays: 160, Emergency: 220 })
  act(() => change(document => {
    const groceries = document.budget.pots.find(pot => pot.name === 'Groceries')!.id
    const next = structuredClone(document)
    editEveryMonth(next.budget, items => items.filter(item => !(item.destination.kind === 'pot' && item.destination.potId === groceries)))
    return next
  }))
  expect(rows()).toHaveLength(3)
  fireEvent.click(inRow('Holidays', 'Sent it'), at(165))
  expect(jointTicks()).toEqual({})
  fireEvent.click(inRow('Bills', 'Sent it'), at(105))
  expect(Object.keys(jointTicks())).toEqual(['bills'])
  clock += 500
  fireEvent.click(inRow('Holidays', 'Sent it'), at(165))
  expect(Object.keys(jointTicks())).toEqual(['bills', 'holidays'])
})

/** Moves every row down 60px, as `cause` does. */
const pushDown = async (cause: () => void) => {
  lay({ Bills: 100, Groceries: 160, Holidays: 220, Emergency: 280 })
  drawnThere()
  await act(async () => { lay({ Bills: 160, Groceries: 220, Holidays: 280, Emergency: 340 }); cause() })
}
const banner = () => { const above = document.createElement('p'); document.body.prepend(above); return above }

it.each([
  ['a banner above the page', () => { banner() }],
  ['its font arriving late', () => { document.fonts.dispatchEvent(new Event('loadingdone')) }],
])('ignores a tap on a row moved by %s, for half a second and no longer', async (_, cause) => {
  Object.defineProperty(document, 'fonts', { configurable: true, value: Object.assign(new EventTarget(), { ready: Promise.resolve() }) })
  openJoint()
  await act(async () => {})
  await pushDown(cause)
  clock += 499
  fireEvent.click(inRow('Groceries', 'Sent it'), at(225))
  expect(jointTicks()).toEqual({})
  clock += 1
  fireEvent.click(inRow('Groceries', 'Sent it'), at(225))
  expect(Object.keys(jointTicks())).toEqual(['groceries'])
  Reflect.deleteProperty(document, 'fonts')
  document.querySelector('body > p')?.remove()
})

it('ignores a tap on a row moved as the page got shorter under it', () => {
  openJoint()
  clock += 1000
  lay({ Bills: 100, Groceries: 160, Holidays: 220, Emergency: 280 })
  scrollTo(80)
  // Emergency, the last row, folds: the page can't scroll as far, so every row slides down the screen.
  document.querySelector('.funnel-page')!.scrollTop = 60
  act(() => change(madeBy('ben', 'emergency')))
  fireEvent.click(inRow('Bills', 'Sent it'), at(45))
  expect(Object.keys(jointTicks())).toEqual(['emergency'])
})

it('does not wait on rows moved by your own resize or by anything you press', async () => {
  openJoint()
  await pushDown(() => { window.dispatchEvent(new Event('resize')) })
  // The page can settle a little after it.
  clock += 50
  await act(async () => { lay({ Groceries: 230 }); banner().remove() })
  fireEvent.click(inRow('Groceries', 'Sent it'), at(235))
  expect(Object.keys(jointTicks())).toEqual(['groceries'])
  const opener = document.body.appendChild(document.createElement('button'))
  opener.onclick = () => { banner() }
  await pushDown(() => opener.click())
  fireEvent.click(inRow('Holidays', 'Sent it'), at(285))
  expect(Object.keys(jointTicks())).toEqual(['groceries', 'holidays'])
  // Copied can wrap onto a line of its own, once the clipboard has answered.
  lay({ Bills: 100, Emergency: 280 })
  drawnThere()
  Object.defineProperty(row('Emergency'), 'offsetTop', { configurable: true, get: () => row('Bills').textContent!.includes('Copied') ? 304 : 280 })
  tapRow('Bills', 'Copy £965.58')
  await waitFor(() => expect(row('Bills').querySelector('.step__copy-state')).toHaveTextContent('Copied'))
  fireEvent.click(inRow('Emergency', 'Sent it'), at(310))
  expect(Object.keys(jointTicks())).toEqual(['groceries', 'holidays', 'emergency'])
  opener.remove()
  document.querySelector('body > p')?.remove()
})

it('still waits on a row moved for you just after something you pressed', () => {
  openJoint()
  lay({ Bills: 100, Groceries: 160 })
  drawnThere()
  tapRow('Bills', 'Sent it')
  lay({ Groceries: 208 })
  act(() => change(document => ({ ...document })))
  fireEvent.click(inRow('Groceries', 'Sent it'), at(215))
  expect(Object.keys(jointTicks())).toEqual(['bills'])
})

it('keeps the focus on a row when someone else’s tick replaces its button', () => {
  openJoint()
  inRow('Bills', 'Sent it').focus()
  act(() => change(madeBy('ben', 'bills')))
  expect(inRow('Bills', 'Undo')).toHaveFocus()
  act(() => change(document => setStepTick(document, MONTH, jointKey('bills'), null)))
  expect(inRow('Bills', 'Sent it')).toHaveFocus()
  // Nobody is on that row, so nothing takes the focus.
  act(() => { (document.activeElement as HTMLElement).blur() })
  act(() => change(madeBy('ben', 'groceries')))
  expect(document.body).toHaveFocus()
})

it('hides the toast once one of its moves is undone on its row', () => {
  openJoint(moreToBills(shared()))
  press('Sent all 3')
  pressRow('Groceries', 'Undo')
  expect(document.querySelector('.toast')).toBeEmptyDOMElement()
  expect(Object.keys(jointTicks())).toHaveLength(3)
})

it('keeps the joint list it opened with when the month turns, and words follow the day', () => {
  openJoint(shared(), { today: '2026-12-31' })
  pressRow('Bills', 'Sent it')
  act(() => turnDay('2027-01-01'))
  expect(rows()).toHaveLength(4)
  expect(stateOf('Bills')).toBe('Sent 23/12 09:41')
})

it('records the signed-in adult on a joint move', () => {
  openJoint(shared(), { signedIn: 'ben' })
  pressRow('Bills', 'Sent it')
  expect(jointTicks().bills!.by).toBe('ben')
  expect(stateOf('Bills')).toBe('Sent 09:41')
})

it('hands the joint moves to Payday on a device for both of you', () => {
  localStorage.setItem('north.transferPerson', 'both')
  openJoint()
  expect(onPayday).toHaveBeenCalledTimes(1)
})

// ——— January is funded, or nearly ———

const FUNDED = 'Your £2,920.20 and Ben’s share are both in Joint, and the joint pot moves are made. Next payday is Thursday 28 January.'
const LATER = { today: '2026-12-24' }
const untick = (...keys: string[]) => (document: BudgetDocument) => keys.reduce((next, key) => setStepTick(next, MONTH, key, null), document)
const undoToast = () => { clock += 1000; fireEvent.click(toast().getByRole('button', { name: 'Undo' })) }
const count = () => document.querySelector('.count')!.textContent
/** Everything is sent and made. */
const funded = () => tickAll(bothConfirmed())
const isFunded = () => {
  expect(heading()).toHaveAccessibleName('January is funded')
  expect(document.querySelector('.funnel-seal')).toHaveAttribute('aria-hidden', 'true')
  expect(document.querySelector('.funnel-list')).toBeNull()
  expect(count()).toBe('January is funded')
  expect(segments()).toEqual(['done', 'done', 'done', 'done'])
  expect(under()).toEqual(['Back to Home'])
}
const isMade = (line: string) => {
  expect(heading()).toHaveAccessibleName('Joint pot moves are made')
  expect(lede()).toBe(line)
  // A seal here would read as funded.
  expect(document.querySelector('.funnel-seal')).toBeNull()
  expect(document.querySelector('.funnel-page')).not.toHaveTextContent('January is funded.')
  expect(count()).toBe('Joint pot moves · 4 of 4')
  expect(segments()).toEqual(['done', 'done', 'done', 'done'])
  expect(under()).toEqual(['Back to Home'])
}

it('says January is funded once the last joint move is ticked, in the words Home has', () => {
  vi.setSystemTime(new Date(2026, 11, 24, 9, 41))
  openJoint(untick(jointKey('emergency'))(funded()), LATER)
  pressRow('Emergency', 'Sent it')
  isFunded()
  expect(lede()).toBe(FUNDED)
  expect(heading()).toHaveFocus()
  const { lead } = homeFocus(householdState(saved, LATER.today, 'ada'), saved, LATER.today, 'ada')
  expect(lead).toEqual({ kind: 'funded', month: MONTH, fact: 'Your £2,920.20 and Ben’s share are both in Joint · next payday Thursday 28 January' })
  // The tap that made the last move can't leave.
  tap('Back to Home')
  expect(onClose).not.toHaveBeenCalled()
  press('Back to Home')
  expect(onClose).toHaveBeenCalledTimes(1)
})

it('goes back to the joint list on Undo, whichever button ended it', () => {
  openJoint(shared(), LATER)
  press('Sent all 4')
  isFunded()
  expect(toast().getByText('4 moves sent')).toBeInTheDocument()
  undoToast()
  expect(heading()).toHaveAccessibleName('Joint pot moves')
  expect(heading()).toHaveFocus()
  expect(jointTicks()).toEqual({})
  for (const pot of ['Bills', 'Groceries', 'Holidays', 'Emergency']) pressRow(pot, 'Sent it')
  isFunded()
  // Its row has gone, and its Undo with it, so the toast has one.
  expect(toast().getByText('£1,489.23 sent')).toBeInTheDocument()
  undoToast()
  expect(Object.keys(jointTicks())).toEqual(['bills', 'groceries', 'holidays'])
  expect(inRow('Emergency', 'Sent it')).toBeInTheDocument()
})

it('never ends while a joint move already covered still wants its Got it', () => {
  const document = moreToBills(shared())
  openJoint(document, LATER)
  press('Sent all 3')
  expect(heading()).toHaveAccessibleName('Joint pot moves')
  pressRow('Bills', 'Got it')
  isFunded()
  expect(toast().getByText('£975.58 already moved')).toBeInTheDocument()
  undoToast()
  expect(jointTicks().bills).toEqual(document.ticks![MONTH]![jointKey('bills')])
  expect(inRow('Bills', 'Got it')).toBeInTheDocument()
})

const covered = (key: string, pence: number) => (document: BudgetDocument) => setStepTick(document, MONTH, key, pence + 1000, NOW, 'ada')
it.each<[string, (document: BudgetDocument) => BudgetDocument, string]>([
  ['Ben’s', untick('ben:fund:joint', 'ben:fund:ada'), 'January is funded once Ben’s moves are sent.'],
  ['one of yours', untick('ada:fund:ada'), 'January is funded once your last move is sent.'],
  ['two of yours', untick('ada:fund:ada', 'ada:fund:ben'), 'January is funded once your last 2 moves are sent.'],
  ['yours and Ben’s', untick('ada:fund:ada', 'ada:fund:ben', 'ben:fund:ada'), 'January is funded once your last 2 moves and Ben’s are sent.'],
  ['one of yours, already covered', covered('ada:fund:ada', 69872), 'January is funded once your last move is checked.'],
])('says the joint pot moves are made, and what the month still needs: %s', (_, left, line) => {
  openJoint(untick(...JOINT_POTS.map(jointKey))(left(funded())), LATER)
  press('Sent all 4')
  isMade(line)
  expect(heading()).toHaveFocus()
  tap('Back to Home')
  expect(onClose).not.toHaveBeenCalled()
  undoToast()
  expect(heading()).toHaveAccessibleName('Joint pot moves')
  expect(jointTicks()).toEqual({})
})

it('ends your own moves with January is funded when the last of them funds it, and Undo returns to that move', () => {
  open(untick('ada:fund:ben')(funded()), LATER)
  press('Sent it')
  isFunded()
  expect(lede()).toBe(FUNDED)
  expect(heading()).toHaveFocus()
  tap('Back to Home')
  expect(onClose).not.toHaveBeenCalled()
  undoToast()
  expect(heading()).toHaveAccessibleName('Send £810.74 to Nationwide Ben')
  expect(ticks()['ada:fund:ben']).toBeUndefined()
})

it('ends your own moves with the joint ones made when only Ben’s are left', () => {
  open(untick('ada:fund:ben', 'ben:fund:joint')(funded()), LATER)
  press('Sent it')
  isMade('January is funded once Ben’s moves are sent.')
  cleanup()
  // One of yours skipped is still yours to send.
  open(untick('ada:fund:ben')(funded()), LATER)
  press('Skip to the end')
  expect(heading()).toHaveAccessibleName('1 of your moves is still to send')
  expect(lede()).toBe('Skipped ones stay on Home.')
})

it.each([['your moves', false], ['the joint pot moves', true]])('opens on January is funded when it already is, from the link to %s', (_, joint) => {
  open(funded(), { ...LATER, joint })
  isFunded()
  expect(lede()).toBe(FUNDED)
  expect(document.querySelector('.toast')).toBeEmptyDOMElement()
  tap('Back to Home')
  expect(onClose).not.toHaveBeenCalled()
  cleanup()
  // A month behind us too, and one funded before anyone's pay was confirmed here.
  open({ ...funded(), payConfirmations: {} }, { today: '2027-02-10', joint })
  isFunded()
  expect(lede()).toBe(FUNDED.replace('Thursday 28 January', 'Friday 26 February'))
  expect(onClose).not.toHaveBeenCalled()
  cleanup()
  open(untick('ben:fund:ada')(funded()), { today: '2027-02-10', joint })
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('heading')).not.toBeInTheDocument()
})

it.each([['your moves', false], ['the joint pot moves', true]])('follows the other person’s device, from the link to %s', (_, joint) => {
  open(untick('ben:fund:ada')(funded()), { ...LATER, joint })
  isMade('January is funded once Ben’s moves are sent.')
  clock += 1000
  act(() => change(document => setStepTick(document, MONTH, 'ben:fund:ada', 43670, NOW, 'ben')))
  isFunded()
  expect(heading()).toHaveFocus()
  // A press already on its way when it changed.
  tap('Back to Home')
  expect(onClose).not.toHaveBeenCalled()
  clock += 1000
  act(() => { (document.activeElement as HTMLElement).blur() })
  act(() => change(untick('ben:fund:ada')))
  isMade('January is funded once Ben’s moves are sent.')
  expect(heading()).toHaveFocus()
  tap('Back to Home')
  expect(onClose).not.toHaveBeenCalled()
  // A joint move undone there takes either screen away.
  act(() => change(untick(jointKey('bills'))))
  expect(heading()).toHaveAccessibleName(joint ? 'Joint pot moves' : 'Your moves are done')
  expect(heading()).toHaveFocus()
})

it('leaves the next payday out when none is known', () => {
  const document = undatedBen()
  delete document.payDates
  for (const source of document.budget.incomeSources) delete source.payday
  openJoint(tickAll(document), LATER)
  isFunded()
  expect(lede()).toBe('Your £2,920.20 and Ben’s share are both in Joint, and the joint pot moves are made.')
})

it('says nothing of joint pot moves in a funded month with none', () => {
  open(tickAll(JOINT_POTS.reduce((next, pot) => without(pot)(next), bothConfirmed())), LATER)
  expect(heading()).toHaveAccessibleName('January is funded')
  expect(lede()).toMatch(/ Joint\. Next payday is Thursday 28 January\.$/)
  expect(lede()).not.toMatch(/joint pot/)
  // The bar is full all the same.
  expect(new Set(segments())).toEqual(new Set(['done']))
})

/** Everything is sent, then the plan for this one comes down. */
const cover = (key: string, pence: number) => act(() => change(covered(key, pence)))

it.each([['your moves', false], ['the joint pot moves', true]])('never says yours are done when one already covered holds the month up, from the link to %s', (_, joint) => {
  open(funded(), { ...LATER, joint })
  cover('ada:fund:ada', 69872)
  isMade('January is funded once your last move is checked.')
})

it('never asks for someone’s money again when it has already gone', () => {
  open(covered('ben:fund:joint', 155227)(funded()), LATER)
  isMade('January is funded once Ben’s moves are checked.')
})

it('comes back to a move that has become covered before it ends, and then ends', () => {
  open(untick('ada:fund:saving', 'ada:fund:ada', 'ada:fund:ben')(funded()), LATER)
  press('Sent it')
  // The first, sent before this opened, now needs less.
  cover('ada:fund:joint', 221545)
  press('Skip for now')
  // Past the pot move already made, to the last.
  press('Next')
  press('Sent it')
  expect(heading()).toHaveAccessibleName('Already sent £2,225.45 to Monzo Joint')
  expect(heading()).toHaveFocus()
  // It ends there, instead of going through the rest again.
  press('Got it')
  expect(heading()).toHaveAccessibleName('1 of your moves is still to send')
  undoToast()
  expect(heading()).toHaveAccessibleName('Already sent £2,225.45 to Monzo Joint')
  press('Got it')
  expect(heading()).toHaveAccessibleName('1 of your moves is still to send')
})

it('never comes back to a move that was skipped, even once it’s covered', () => {
  open(untick('ada:fund:saving', 'ada:fund:ben')(funded()), LATER)
  press('Skip for now')
  cover('ada:fund:saving', 70475)
  press('Next')
  press('Next')
  press('Sent it')
  isMade('January is funded once your last move is checked.')
})

it('leads to the Got it of a move that holds up a month with no joint pot moves, and never says yours are done', () => {
  const noJoint = tickAll(JOINT_POTS.reduce((next, pot) => without(pot)(next), bothConfirmed()))
  const pence = noJoint.ticks![MONTH]!['ada:fund:ada']!.amountPence
  open(noJoint, LATER)
  expect(heading()).toHaveAccessibleName('January is funded')
  clock += 1000
  cover('ada:fund:ada', pence)
  expect(heading()).toHaveAccessibleName('Already sent £708.72 to Starling Ada')
  expect(heading()).toHaveFocus()
  expect(document.querySelector('.funnel-seal')).toBeNull()
  // A press meant for Back to Home.
  tap('Got it')
  expect(ticks()['ada:fund:ada']!.amountPence).toBe(pence + 1000)
  press('Got it')
  expect(ticks()['ada:fund:ada']!.amountPence).toBe(pence)
  expect(heading()).toHaveAccessibleName('January is funded')
  cleanup()
  // Ben's still to send, so the month isn't funded: only then are yours done.
  open(untick('ben:fund:ada')(noJoint), LATER)
  expect(heading()).toHaveAccessibleName('Your moves are done')
  clock += 1000
  cover('ada:fund:ada', pence)
  press('Got it')
  expect(heading()).toHaveAccessibleName('Your moves are done')
})

it('goes straight to the end once Sent it leaves none of yours, past those already sent', () => {
  open(untick('ada:fund:joint')(funded()), LATER)
  press('Sent it')
  isFunded()
  undoToast()
  expect(heading()).toHaveAccessibleName('Send £2,215.45 to Monzo Joint')
  cleanup()
  open(untick('ada:fund:saving', 'ada:fund:joint')(funded()), LATER)
  press('Skip for now')
  press('Sent it')
  // One is still skipped, so it goes on as usual, and Back works from there.
  expect(heading()).toHaveAccessibleName('Sent 23/12 09:41 £698.72 to Starling Ada')
  press('Back')
  press('Back')
  press('Sent it')
  isFunded()
})

it.each([['your moves', false], ['the joint pot moves', true]])('says how the month ends once, with who it waits for, from the link to %s', (_, joint) => {
  open(untick('ben:fund:ada')(funded()), { ...LATER, joint })
  expect(said()).toEqual([])
  expect(heading()).toHaveAccessibleDescription('January is funded once Ben’s moves are sent.')
  clock += 1000
  act(() => change(document => setStepTick(document, MONTH, 'ben:fund:ada', 43670, NOW, 'ben')))
  // The heading has the focus, so it's read out by that alone.
  expect(heading()).toHaveFocus()
  expect(said()).toEqual([])
  expect(heading()).toHaveAccessibleDescription(FUNDED)
})

it('describes your done moves by what they wait for', () => {
  open()
  finish()
  expect(heading()).toHaveAccessibleDescription(`Joint pot moves wait for Ben’s pay on Thursday 24 December. ${WAITS}`)
})

it('shows your own run when a funded plan has no joint pot moves, so nothing undone leaves an empty list', () => {
  const document = tickAll(JOINT_POTS.reduce((next, pot) => without(pot)(next), bothConfirmed()))
  openJoint(document, LATER)
  expect(heading()).toHaveAccessibleName('January is funded')
  act(() => change(untick('ada:fund:joint')))
  expect(heading()).toHaveAccessibleName('1 of your moves is still to send')
  expect(rows().length).toBeGreaterThan(0)
})

it('names everyone at the end in a household of three', () => {
  const at = (document: BudgetDocument) => tickAll({ ...document, household: { ...document.household, adults: [...document.household.adults, { id: 'cat', name: 'Cat' }] } })
  open(at(bothConfirmed()), LATER)
  isFunded()
  expect(lede()).toBe('Your £2,779.27, Ben’s and Cat’s shares are all in Joint, and the joint pot moves are made. Next payday is Thursday 28 January.')
  const theirs = (id: string) => paydaySteps(monthPaydayPlans(saved, MONTH).plans).find(step => step.personId === id)!.key
  act(() => change(untick(theirs('ben'), theirs('cat'))))
  isMade('January is funded once Ben’s and Cat’s moves are sent.')
})

it('lets go of the list’s place at the end, and holds it again after Undo', () => {
  openJoint(shared(), LATER)
  const page = () => document.querySelector('.funnel-page')
  expect(page()).toHaveClass('is-held')
  press('Sent all 4')
  isFunded()
  expect(page()).not.toHaveClass('is-held')
  undoToast()
  expect(page()).toHaveClass('is-held')
})

it('says Sent on the button for a moment before the next move arrives, where motion is allowed', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  const animate = Element.prototype.animate
  Element.prototype.animate = (() => ({})) as unknown as typeof animate
  // Only the timers: the page's clock is this file's own.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    open()
    const first = heading().textContent
    press('Sent it')
    expect(screen.getByRole('button', { name: 'Sent' })).toHaveClass('is-sent')
    expect(heading().textContent).toBe(first)
    act(() => { vi.advanceTimersByTime(SENT_MS) })
    expect(heading().textContent).not.toBe(first)
    expect(screen.getByRole('button', { name: 'Sent it' })).not.toHaveClass('is-sent')
    // A second tap lands on the next move's Sent it, and the button's moment outlasts the half second that ignores it.
    clock += 200
    fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
    clock += SENT_MS
    act(() => { vi.advanceTimersByTime(SENT_MS) })
    expect(Object.keys(ticks())).toEqual(['ada:fund:joint'])
  } finally { vi.useRealTimers(); Element.prototype.animate = animate; vi.unstubAllGlobals() }
})
