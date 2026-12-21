// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { StrictMode, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { confirmPay } from '../domain/payConfirmation'
import { paydayBehind } from '../domain/sectionsModel'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import { SharedEditingContext } from '../state/sharedEditing'
import { sharedAs } from './shared.testkit'
import { TransfersFlow } from './TransfersFlow'

const MONTH = '2027-01'
const NOW = new Date(2026, 11, 23, 9, 41)
const seed = () => ({ ...decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!, payDates: { [MONTH]: { ada: '2026-12-23', ben: '2026-12-24' } } }) as BudgetDocument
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
  clock += 1000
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
  expect(heading()).toHaveAccessibleName('Sent 23 December, 09:41 £704.75 to Monzo Joint Savings')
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
  for (const snapshot of Object.values(next.budget.snapshots)) {
    const item = snapshot.items.find(row => row.destination.kind === 'pot' && row.destination.potId === 'ada-spend')!
    snapshot.items.push({ ...item, id: 'bike', name: 'Bike', destination: { kind: 'pot', potId: 'ada-new' } })
  }
  return next
}
const without = (potId: string) => (document: BudgetDocument): BudgetDocument => {
  const next = structuredClone(document)
  for (const snapshot of Object.values(next.budget.snapshots)) snapshot.items = snapshot.items.filter(row => !(row.destination.kind === 'pot' && row.destination.potId === potId))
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
  const undo = () => { clock += 1000; fireEvent.click(document.querySelector<HTMLElement>('.funnel-actions .row button:last-child')!) }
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
  tapUnder('Back')
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  tapUnder('Skip for now')
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  clock += 500
  tapUnder('Skip for now')
  expect(heading()).toHaveAccessibleName('Send £698.72 to Starling Ada')
  clock += 500
  tapUnder('Back')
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
const lastJointMove = (document: BudgetDocument) => setStepTick(document, MONTH, 'household:move:bills', 96558, NOW, 'ben')

it('keeps every move it opened with when a tick elsewhere puts the month behind', () => {
  open(nearlyBehind('ada:fund:saving'), { today: '2027-01-02' })
  // On from it, past the three already sent.
  press('Skip for now')
  for (let move = 0; move < 3; move++) press('Next')
  expect(heading()).toHaveAccessibleName('1 of your moves is still to send')
  act(() => change(lastJointMove))
  // February is the live month now, so January's open moves are behind.
  expect(paydayBehind(saved, '2027-01-02').live).toBe('2027-02')
  expect(heading()).toHaveAccessibleName('1 of your moves is still to send')
  expect(states().filter(([, state]) => state === 'To send')).toEqual([['£704.75 to Monzo Joint Savings', 'To send']])
  expect(states()).toHaveLength(5)
})

it('stays on the move on screen when a tick elsewhere puts the month behind', () => {
  open(nearlyBehind('ada:fund:saving', 'ada:fund:ada'), { today: '2027-01-02' })
  expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  act(() => change(lastJointMove))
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
  open(['bills', 'groceries', 'holidays', 'emergency'].reduce((next, pot) => without(pot)(next), confirmed()))
  // Nothing goes into Joint Savings now, so there are four.
  for (let move = 0; move < 4; move++) press('Sent it')
  expect(heading()).toHaveAccessibleName('Your moves are done')
  expect(lede()).toBeUndefined()
  expect(states()).toHaveLength(4)
  expect(document.querySelector('.funnel-body')).not.toHaveTextContent(/joint pot/i)
  expect(under()).toEqual(['Back to Home'])
})

it.each<[string, string[]]>([['funds the month', []], ['leaves only Ben’s to send', ['ben:fund:joint']]])('says nothing of joint pot moves already made when your last move %s', (_, unsent) => {
  open(tickAll(bothConfirmed(), 'ada:move:ada-spend', ...unsent))
  press('Sent it')
  // Ben's money is in, so that move keeps its place in the plan, before one already sent.
  press('Next')
  expect(heading()).toHaveAccessibleName('Your moves are done')
  expect(lede()).toBeUndefined()
  expect(states()).toHaveLength(5)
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

it('has no joint row in a household of one', () => {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }] }
  document.budget.categories = [{ id: 'c', name: 'Bills' }]
  document.budget.accounts = [{ id: 'current', name: 'Current', provider: 'Monzo', ownerPersonIds: ['ada'] }]
  document.budget.pots = [{ id: 'rent', name: 'Rent', accountId: 'current' }]
  document.budget.incomeSources = [{ id: 'pay', personId: 'ada', name: 'Pay', type: 'employment', baseAmountPence: 200000, changes: {}, payday: { day: 23, ifNotWorkingDay: 'previous' } }]
  document.budget.snapshots['2026-12'] = { items: [{ id: 'b', name: 'Rent', categoryId: 'c', entryAmountPence: 90000, amountPence: 90000, frequency: 'monthly', destination: { kind: 'pot', potId: 'rent' }, funding: 'proportional' }] }
  open(tickAll(confirmPay(document, MONTH, 'ada', NOW, 'ada')))
  expect(heading()).toHaveAccessibleName('Your moves are done')
  expect(states().length).toBeGreaterThan(0)
  expect(states().flat()).not.toContain('Joint pot moves')
  expect(lede()).toBeUndefined()
})
