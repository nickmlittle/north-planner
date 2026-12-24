// @vitest-environment jsdom
// Moves once North can move money between linked pots: what can be pressed, what is sent, and what is said of each move.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { unsettled, type Transfer, type Transfers } from '../domain/northMoves'
import { bankMove, bankPair } from '../test/bank'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import { bankData, JOINT_POTS } from '../test/linkedHousehold'
import { BEN, rowsFor, SCOPE, transfer, transfers } from '../test/northMoves'
import type { AccountChange, AccountRows, MoveToMake } from '../state/accountsApi'
import { ASK_MS, LOOK_MS } from '../state/useMoveList'
import type { BankUpdate } from '../state/bank'
import type { SharedEditing } from '../state/sharedEditing'
import { accountDataFor } from '../state/bankRows'
import { MovesPage } from './MovesPage'
import { renderLinked } from './linkedBank.testkit'

const api = vi.hoisted(() => ({ sendMoves: vi.fn(), retryMove: vi.fn(), leaveMove: vi.fn(), pauseMoves: vi.fn(), approveAgain: vi.fn() }))
vi.mock('../state/accountsApi', async load => ({ ...await load<object>(), ...api }))
const leaving = vi.hoisted(() => ({ goTo: vi.fn() }))
vi.mock('../state/leaveNorth', () => leaving)

const TODAY = '2026-12-09', at = (hour: number, minute: number, second = 0) => new Date(2026, 11, 9, hour, minute, second).toISOString(), NOW = new Date(at(9, 50))
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(NOW)
  for (const call of Object.values(api)) call.mockReset().mockResolvedValue({ kind: 'done' })
  update.mockReset().mockResolvedValue('good'); reread.mockClear()
})
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })

const onSettings = vi.fn(), onDone = vi.fn(), reload = vi.fn(async () => true), reread = vi.fn(async () => {}), update = vi.fn<() => Promise<BankUpdate>>()
const PENCE = 400000
/** The page, what the server has next, and a way for it to say something new. */
function open(list: Transfer[] = [], { more = {}, moves = [] as ReturnType<typeof bankPair>, saved = baselineDocument(), as = SCOPE, pence = PENCE, pots = JOINT_POTS, patch = (rows: AccountRows) => rows, editing = { reread } }: { editing?: Partial<SharedEditing>; more?: Partial<Transfers>; moves?: ReturnType<typeof bankPair>; saved?: BudgetDocument; as?: typeof SCOPE; pence?: number; pots?: readonly string[]; patch?: (rows: AccountRows) => AccountRows } = {}) {
  const read = (next: Transfer[], shown: ReturnType<typeof bankPair>, extra: Partial<Transfers> = more) => {
    const data = bankData(shown, { at: at(9, 45), pots, pence }), rows = patch(rowsFor(data, transfers(next, extra)))
    const links = data.links.map(link => ({ ...link, unexplainedPence: rows.pots.find(pot => pot.northPotId === link.potId)?.unexplainedPence ?? 0 }))
    return { data: { ...data, links, ...rows.transfers?.onAdultIds.length ? { isMoving: true as const } : {} }, bank: { rows } }
  }
  reload.mockReset().mockResolvedValue(true); update.mockClear()
  const first = read(list, moves)
  const page = renderLinked(saved, first.data, TODAY, (document, setDocument) => <MovesPage document={document} setDocument={setDocument} onDone={onDone} onSettings={onSettings} today={TODAY} now={() => new Date()}/>, { editing, as: as.adultId, scope: as, bank: { ...first.bank, reload, update } })
  const say = (next: Transfer[], shown: ReturnType<typeof bankPair> = moves, extra?: Partial<Transfers>) => page.set(read(next, shown, extra))
  // Past the half second in which a press can only be meant for what was there before.
  act(() => { vi.advanceTimersByTime(600) })
  return { page, say, answer: (next: Transfer[], shown?: ReturnType<typeof bankPair>, extra?: Partial<Transfers>) => reload.mockImplementation(async () => { say(next, shown, extra); return true }) }
}
const row = (text: string) => screen.getByText(text).closest('li')!
const buttons = (text: string) => within(row(text)).queryAllByRole('button').map(button => button.textContent)
const group = (name: string) => screen.getByRole('group', { name })
const main = () => window.document.querySelector('.move-press .button--primary')?.textContent
const line = () => window.document.querySelector('.move-press__why')?.textContent
/** A press waits for the page to be drawn with what the bank says before it sends, and again for what came of it. */
const drawn = async () => { for (let turn = 0; turn < 3; turn += 1) await act(async () => { await vi.advanceTimersByTimeAsync(0) }) }
const press = async (name: string | RegExp, within_: HTMLElement = window.document.body) => { await act(async () => { fireEvent.click(within(within_).getByRole('button', { name })); await vi.advanceTimersByTimeAsync(0) }); await drawn() }
const later = (ms = 600) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const sent = (call = 0) => api.sendMoves.mock.calls[call]![3] as MoveToMake[]

const GROCERIES = '£62.40 from Groceries', BILLS = '£19.99 from Bills'
/** £30 back out of the Amex pot to Holidays, beside the moves in. */
const refunded = () => {
  const saved = baselineDocument(), train = saved.card!.transactions.find(each => each.description === 'TRAIN TICKETS ONLINE')!
  saved.card!.transactions.push({ ...train, id: 'book-back', date: '2026-12-05', description: 'BOOK NOOK refund', merchant: 'BOOK NOOK', amountPence: -3000, kind: 'refund',
    sort: { lines: [{ amountPence: -3000, destination: { kind: 'pot', potId: 'holidays' } }], by: 'person', at: '2026-12-06T10:00:00Z' } })
  return saved
}
const REFUND = '£30.00 back to Holidays'

const dayAt = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString()
/** What's due back to a pot. */
const refundTo = (saved: BudgetDocument, potId: string, pence: number, date = '2026-12-05') => {
  const train = saved.card!.transactions.find(each => each.description === 'TRAIN TICKETS ONLINE')!
  saved.card!.transactions.push({ ...train, id: `${potId}-${pence}`, date, description: `REFUND ${pence}`, merchant: 'REFUND', amountPence: -pence, kind: 'refund', sort: { lines: [{ amountPence: -pence, destination: { kind: 'pot', potId } }], by: 'person', at: `${date}T10:00:00Z` } })
  return saved
}

/** Someone has made one in the bank's app, and the bank's message about it never came: it's only in the bank's record. */
const madeInTheApp = (say: ReturnType<typeof open>['say'], moves: ReturnType<typeof bankPair>) => update.mockImplementation(async () => { say([], moves); return 'good' as const })

it('is as it was while nobody has it on, and for someone who hasn’t', () => {
  const plain = () => { const html = window.document.body.innerHTML; cleanup(); return html }
  const before = (() => { open([], { patch: rows => ({ ...rows, transfers: undefined }) }); return plain() })()
  open([], { more: { onAdultIds: [] } })
  expect(plain()).toBe(before)
  open([], { more: { onAdultIds: ['ben'] } })
  expect(plain()).toBe(before)
  open([], { patch: rows => ({ ...rows, stopped: { at: at(9, 0) } }) })
  expect(plain()).toBe(before)
})

it('is as it was with the Amex pot not linked', () => {
  open([], { pots: ['groceries', 'bills'] })
  expect(buttons(GROCERIES)).toEqual(['Copy £62.40', 'Sent it'])
  expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull()
})

it('offers a Move on each of its own, one for all, and leaves the rest as they were', () => {
  open()
  expect(group('Monzo Joint')).toHaveTextContent('North can move these for you')
  expect(buttons(GROCERIES)).toEqual(['Move'])
  expect(within(row(GROCERIES)).getByRole('button', { name: 'Move' })).toHaveAccessibleDescription(GROCERIES)
  expect(main()).toBe('Move both · £82.39')
  expect(group('Nationwide Ben')).toHaveTextContent('Ben’s to send, straight into the Amex pot')
  expect(buttons('£58.20 from Spending')).toEqual(['Copy £58.20', 'Sent it'])
})

it('sends exactly what was listed, counts through it, and is done when the bank shows it', async () => {
  const { answer, say } = open()
  let ids: string[] = []
  api.sendMoves.mockImplementation(async (_scope, _process, _seen, moves: MoveToMake[]): Promise<AccountChange> => {
    ids = moves.map(move => move.id)
    answer([transfer(ids[0]!, 'groceries', 6240, 'moving', at(9, 50)), transfer(ids[1]!, 'bills', 1999, 'moving', at(9, 50))])
    return { kind: 'done' }
  })
  screen.getByRole('button', { name: 'Move both · £82.39' }).focus()
  await press('Move both · £82.39')
  expect(api.sendMoves).toHaveBeenCalledExactlyOnceWith(SCOPE, 'amex', { seen: 0, record: 'as-read', revision: 1 }, [
    { id: ids[0], from: { kind: 'pot', sourceId: 'source-groceries' }, to: { kind: 'pot', sourceId: 'source-amex-pot' }, pence: 6240 },
    { id: ids[1], from: { kind: 'pot', sourceId: 'source-bills' }, to: { kind: 'pot', sourceId: 'source-amex-pot' }, pence: 1999 },
  ])
  expect(new Set(ids).size).toBe(2)
  expect(main()).toBe('Moving 1 of 2…')
  expect(row(GROCERIES)).toHaveTextContent('Moving…')
  expect(row(BILLS)).not.toHaveTextContent('Moving…')
  expect(buttons(GROCERIES)).toEqual([])
  expect(screen.getAllByRole('status')[0]).toHaveTextContent('Moving £62.40 from Groceries')
  const first = bankPair('g', 'groceries', 'amex-pot', 6240, at(9, 50)), second = bankPair('b', 'bills', 'amex-pot', 1999, at(9, 50))
  say([transfer(ids[0]!, 'groceries', 6240, 'done', at(9, 50)), transfer(ids[1]!, 'bills', 1999, 'moving', at(9, 50))], first)
  expect(main()).toBe('Moving 2 of 2…')
  expect(row(GROCERIES)).toHaveTextContent('Moved 09:50')
  say([transfer(ids[0]!, 'groceries', 6240, 'done', at(9, 50)), transfer(ids[1]!, 'bills', 1999, 'done', at(9, 50))], [...first, ...second])
  expect(main()).toBeUndefined()
  expect(row(BILLS)).toHaveTextContent('Moved 09:50')
  expect(screen.getAllByRole('status')[0]).toHaveTextContent('2 of 2 moved')
  // The button has gone, and focus stays in the list.
  expect(window.document.activeElement).toBe(window.document.querySelector('.moves-card'))
})

it('moves just the one pressed, and takes one press at a time', async () => {
  open()
  let finish = (_: AccountChange) => { void _ }
  api.sendMoves.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  within(row(GROCERIES)).getByRole('button', { name: 'Move' }).focus()
  await press('Move', row(GROCERIES))
  expect(sent()).toHaveLength(1)
  expect(main()).toBe('Moving…')
  // Its own button has gone, so focus is on the list's.
  expect(window.document.activeElement?.textContent).toBe('Moving…')
  await press('Moving…')
  expect(api.sendMoves).toHaveBeenCalledTimes(1)
  await act(async () => { finish({ kind: 'done' }); await vi.advanceTimersByTimeAsync(0) })
})

it('ignores the tail of a double tap on what a button has turned into', async () => {
  const { say } = open([transfer('g', 'groceries', 6240, 'moving', at(9, 50))])
  say([transfer('g', 'groceries', 6240, 'not-moved', at(9, 50), { reason: 'paused' })])
  await press('Move both · £82.39')
  expect(api.sendMoves).not.toHaveBeenCalled()
  await later()
  await press('Move both · £82.39')
  expect(api.sendMoves).toHaveBeenCalledTimes(1)
})

it('sends nothing again by itself when no answer comes, and uses the same IDs at the next press', async () => {
  open()
  api.sendMoves.mockResolvedValue({ kind: 'failed' })
  await press('Move both · £82.39')
  expect(api.sendMoves).toHaveBeenCalledTimes(1)
  expect(line()).toBe('North couldn’t be reached, so money may or may not have moved. Press again: nothing moves twice.')
  await later()
  await press('Move both · £82.39')
  expect(api.sendMoves).toHaveBeenCalledTimes(2)
  expect(sent(1)).toEqual(sent(0))
})

it('shows it started when only the answer was lost', async () => {
  const { answer } = open()
  api.sendMoves.mockImplementation(async (_scope, _process, _seen, moves: MoveToMake[]) => { answer([transfer(moves[0]!.id, 'groceries', 6240, 'moving', at(9, 50))]); return { kind: 'failed' } })
  await press('Move', row(GROCERIES))
  expect(line()).toBeUndefined()
  expect(row(GROCERIES)).toHaveTextContent('Moving…')
})

it.each([
  ['ben', 'Ben moved one while this was open, so your press moved nothing. Here’s what’s left.'],
  ['ada', 'You moved one on another device, so this press moved nothing. Here’s what’s left.'],
])('moves nothing from an old list, and says that %s changed it', async (who, words) => {
  const { answer } = open()
  answer([transfer('b', 'bills', 1999, 'done', at(9, 49), { adultId: who })], bankPair('b', 'bills', 'amex-pot', 1999, at(9, 49)))
  api.sendMoves.mockResolvedValue({ kind: 'refused', reason: 'changed' })
  await press('Move both · £82.39')
  expect(line()).toBe(words)
  expect(row(BILLS)).toHaveTextContent(who === 'ben' ? 'Moved by Ben 09:49' : 'Moved 09:49')
  expect(main()).toBe('Move £62.40')
  await later()
  api.sendMoves.mockResolvedValue({ kind: 'done' })
  await press('Move £62.40')
  // From the list as it is now.
  expect(api.sendMoves.mock.calls[1]![2]).toMatchObject({ seen: 1 })
  expect(sent(1)[0]!.id).not.toBe(sent(0)[0]!.id)
  expect(line()).toBeUndefined()
})

it.each([
  ['already-moving', 'North is still checking an earlier move, so your press moved nothing. Press again in a few minutes.'],
  ['unavailable', 'North can’t move money for you right now, so this press moved nothing. Copy these, or come back later.'],
  ['over-day-limit', 'That’s more than you can move today, so nothing moved.'],
  ['out-of-date', 'Made-up bank couldn’t be reached, so this press moved nothing. Try again.'],
])('says why a press for %s moved nothing', async (reason, words) => {
  open()
  api.sendMoves.mockResolvedValue({ kind: 'refused', reason })
  await press('Move both · £82.39')
  expect(line()).toBe(words)
  // Something to do is always left: Copy, when North can't.
  expect(buttons(GROCERIES)).toEqual([reason === 'unavailable' ? 'Copy £62.40' : 'Move'])
})

it('puts a move the server won’t make with the person’s, and offers the rest', async () => {
  open()
  api.sendMoves.mockImplementation(async (_scope, _process, _seen, moves: MoveToMake[]) => ({ kind: 'refused', reason: 'not-linked', id: moves[1]!.id }))
  await press('Move both · £82.39')
  expect(line()).toBe('One of these is yours to move, so nothing moved. It’s listed below.')
  expect(group('Yours to move in Made-up bank')).toHaveTextContent('£19.99 from Bills')
  expect(buttons(BILLS)).toEqual(['Copy £19.99'])
  expect(main()).toBe('Move £62.40')
})

it('stops after the move being made, for either adult', async () => {
  const running = [transfer('g', 'groceries', 6240, 'moving', at(9, 50)), transfer('b', 'bills', 1999, 'moving', at(9, 50))]
  const { answer } = open(running, { as: BEN, more: { onAdultIds: ['ada'] } })
  expect(main()).toBe('Ada is moving these')
  // Nothing to copy: it's on its way.
  expect(buttons(GROCERIES)).toEqual([])
  answer([running[0]!, { ...running[1]!, state: 'not-moved', reason: 'paused' }])
  await press('Stop after this one')
  expect(api.pauseMoves).toHaveBeenCalledExactlyOnceWith(BEN, 'amex')
  expect(screen.queryByRole('button', { name: 'Stop after this one' })).toBeNull()
  expect(buttons(BILLS)).toEqual(['Copy £19.99'])
})

it('says when a stop wasn’t heard', async () => {
  open([transfer('g', 'groceries', 6240, 'moving', at(9, 50)), transfer('b', 'bills', 1999, 'moving', at(9, 50))])
  api.pauseMoves.mockResolvedValue({ kind: 'failed' })
  await press('Stop after this one')
  expect(line()).toBe('North may not have heard that. Press Stop after this one again.')
  expect(screen.getByRole('button', { name: 'Stop after this one' })).not.toHaveAttribute('aria-disabled')
})

it('says where half-made money is, and finishes it with the keys it had', async () => {
  open([transfer('g', 'groceries', 6240, 'half-made', at(9, 48), { reason: 'bank-refused' })])
  expect(row(GROCERIES)).toHaveTextContent('It left Groceries but isn’t in the Amex pot yet. The £62.40 is in Monzo Joint’s main balance.')
  expect(buttons(GROCERIES)).toEqual(['Leave it to me'])
  // Nothing else goes until it's over.
  expect(buttons(BILLS)).toEqual([])
  expect(row(BILLS)).toHaveTextContent('Waits for the £62.40 from Groceries.')
  await press('Finish moving £62.40')
  expect(api.retryMove).toHaveBeenCalledExactlyOnceWith(SCOPE, 'g', { seen: 1, record: 'as-read', revision: 1 })
  expect(api.sendMoves).not.toHaveBeenCalled()
})

it('keeps half-made money in view for the other adult, and when nothing asks for it', () => {
  open([transfer('h', 'holidays', 500, 'half-made', at(9, 48), { canRetry: false })], { as: BEN })
  expect(row('£5.00 from Holidays')).toHaveTextContent('The £5.00 is in Monzo Joint’s main balance. Ada can finish it.')
  expect(buttons('£5.00 from Holidays')).toEqual(['Leave it to me'])
  expect(row(GROCERIES)).toHaveTextContent('Waits for the £5.00 from Holidays.')
  expect(main()).toBeUndefined()
})

it('says how short a pot is, tries it again as a new move, and helps find the rest', async () => {
  open([transfer('g', 'groceries', 6240, 'not-moved', at(9, 48), { reason: 'too-little-money' })], { pence: 6010 })
  expect(row(GROCERIES)).toHaveTextContent('Groceries holds £60.10, £2.30 short, so nothing moved.')
  await press('Find £2.30')
  expect(screen.getByRole('dialog', { name: 'Find £2.30 for Groceries' })).toHaveTextContent('Where do you want to take £2.30 from?')
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  await later()
  await press('Try £62.40 again')
  expect(sent()).toMatchObject([{ pence: 6240 }])
  expect(sent()[0]!.id).not.toBe('g')
})

it('gives a refused move back to the person, or tries the same one again', async () => {
  const failed = transfer('g', 'groceries', 6240, 'failed', at(9, 48), { reason: 'bank-refused' }), { answer } = open([failed])
  expect(row(GROCERIES)).toHaveTextContent('Made-up bank said no, so nothing moved. If Groceries is locked, press Leave it to me and move it in Made-up bank.')
  expect(main()).toBe('Try £62.40 again')
  api.retryMove.mockResolvedValue({ kind: 'refused', reason: 'not-yet' })
  await press('Try £62.40 again')
  expect(api.retryMove).toHaveBeenCalledWith(SCOPE, 'g', expect.objectContaining({ record: 'as-read', revision: 1 }))
  expect(line()).toBe('North is still checking the £62.40 with Made-up bank. Press again in a minute.')
  await later()
  api.leaveMove.mockResolvedValueOnce({ kind: 'refused', reason: 'not-yet' })
  await press('Leave it to me')
  expect(line()).toBe('North is still checking the £62.40 with Made-up bank. Press Leave it to me again in a few minutes.')
  await later()
  answer([{ ...failed, state: 'left', canRetry: false, canLeave: false }])
  await press('Leave it to me')
  expect(api.leaveMove).toHaveBeenCalledTimes(2)
  expect(group('Yours to move in Made-up bank')).toHaveTextContent('You left this one for yourself.')
  expect(buttons(GROCERIES)).toEqual(['Copy £62.40'])
  expect(main()).toBe('Move £19.99')
})

it('offers nothing on a move the bank is unsure of, and asks the bank about it, less and less often', async () => {
  open([transfer('g', 'groceries', 6240, 'unsure', at(9, 48), { reason: 'no-answer' })])
  expect(row(GROCERIES)).toHaveTextContent('Made-up bank hasn’t said if this went. North is checking, so don’t move it yourself yet.')
  expect(buttons(GROCERIES)).toEqual([])
  expect(row(BILLS)).toHaveTextContent('Waits for the £62.40 from Groceries.')
  expect(main()).toBeUndefined()
  update.mockClear()
  await later(ASK_MS)
  expect(update).toHaveBeenCalledTimes(1)
  await later(ASK_MS)
  expect(update).toHaveBeenCalledTimes(1)
  await later(ASK_MS)
  expect(update).toHaveBeenCalledTimes(2)
})

it('reads by itself while a move is being made, and stops when it’s over', async () => {
  const { say } = open([transfer('g', 'groceries', 6240, 'moving', at(9, 50))])
  reload.mockClear()
  await later(LOOK_MS * 2)
  expect(reload).toHaveBeenCalledTimes(2)
  say([])
  await later(LOOK_MS * 2)
  expect(reload).toHaveBeenCalledTimes(2)
})

it('knows a move over the limit before any press, and leaves only that one with the person', () => {
  open([], { more: { perMovePence: 6000 } })
  expect(group('Yours to move in Made-up bank')).toHaveTextContent('£62.40 from Groceries')
  expect(row(GROCERIES)).toHaveTextContent('Over your £60.00 limit for one move.')
  expect(main()).toBe('Move £19.99')
})

it('says what is left for the day when the list comes to more', () => {
  open([], { more: { perDayPence: 7000 } })
  expect(line()).toBe('You can move £70.00 more today, and these come to £82.39. Move some of them now.')
  expect(main()).toBeUndefined()
  expect(buttons(GROCERIES)).toEqual(['Move'])
  cleanup()
  open([], { more: { perDayPence: 1000 } })
  expect(line()).toBe('You can move £10.00 more today, which isn’t enough for any of these. Copy them, or come back tomorrow.')
  expect(buttons(GROCERIES)).toEqual(['Copy £62.40'])
})

it('asks for approval, and goes to the bank for it', async () => {
  api.approveAgain.mockResolvedValue({ kind: 'go', address: 'https://bank.example/approve' })
  open([transfer('b', 'bills', 1999, 'not-moved', at(9, 48), { reason: 'approve-again' })])
  expect(line()).toBe('Made-up bank needs approving again before North can move these.')
  expect(buttons(GROCERIES)).toEqual([])
  await press('Approve again')
  expect(api.approveAgain).toHaveBeenCalledWith(SCOPE, 'of-ada')
  expect(leaving.goTo).toHaveBeenCalledWith('https://bank.example/approve')
})

it('gives Copy back when it’s turned off part-way, and leads to Settings', async () => {
  open([transfer('b', 'bills', 1999, 'not-moved', at(9, 48), { reason: 'turned-off' })], { more: { onAdultIds: [] } })
  expect(line()).toBe('Moving money has been turned off for both of you. Copy these, or turn it on again.')
  expect(buttons(BILLS)).toEqual(['Copy £19.99'])
  await press('Turn on again')
  expect(onSettings).toHaveBeenCalled()
})

it.each([
  ['not-reached', 'not-moved', 'Made-up bank couldn’t be reached, so this press moved nothing. Try again.', 'Move both · £82.39'],
  ['bank-unreachable', 'not-moved', 'Made-up bank couldn’t be reached, so this press moved nothing. Try again.', 'Move both · £82.39'],
  ['bank-unreachable', 'done', 'Made-up bank couldn’t be reached, so the rest didn’t move. Try again.', 'Move £19.99'],
  // Stopped by the first one, which says why itself.
  ['not-reached', 'unsure', undefined, undefined],
] as const)('says when the bank couldn’t be asked: %s, with the first %s', async (reason, first, words, next) => {
  const { answer } = open()
  api.sendMoves.mockImplementation(async (_scope, _process, _seen, moves: MoveToMake[]) => {
    answer([transfer(moves[0]!.id, 'groceries', 6240, first, at(9, 50), first === 'not-moved' ? { reason } : {}), transfer(moves[1]!.id, 'bills', 1999, 'not-moved', at(9, 50), { reason })], first === 'done' ? bankPair('g', 'groceries', 'amex-pot', 6240, at(9, 50)) : [])
    return { kind: 'done' }
  })
  await press('Move both · £82.39')
  expect(line()).toBe(words)
  expect(main()).toBe(next)
})

it('puts money back out after the moves in, says which way each goes, and gives no total for both ways', async () => {
  open([], { saved: refunded() })
  expect(group('Back out of the Amex pot')).toHaveTextContent('What it no longer needs')
  expect(group('Back out of the Amex pot')).not.toHaveTextContent('North ticks')
  expect(buttons(REFUND)).toEqual(['Move'])
  expect(main()).toBe('Move all 3')
  await press('Move all 3')
  expect(sent().map(move => [move.from.sourceId, move.to.sourceId, move.pence])).toEqual([['source-groceries', 'source-amex-pot', 6240], ['source-bills', 'source-amex-pot', 1999], ['source-amex-pot', 'source-holidays', 3000]])
})

it('keeps a refund that has been made when a move in was refused', () => {
  const saved = refunded()
  open([transfer('g', 'groceries', 6240, 'failed', at(9, 48), { reason: 'bank-refused' }), transfer('b', 'bills', 1999, 'done', at(9, 48)), transfer('r', 'holidays', 3000, 'done', at(9, 48), { back: true })], { saved, moves: [...bankPair('b', 'bills', 'amex-pot', 1999, at(9, 48)), ...bankPair('r', 'amex-pot', 'holidays', 3000, at(9, 49)).map(half => ({ ...half, pairId: 'north-r' }))] })
  expect(main()).toBe('Try £62.40 again')
  expect(row(REFUND)).toHaveTextContent('Moved 09:49')
})

it('still offers a refund after a move in was refused, and sends it out of the Amex pot', async () => {
  open([transfer('g', 'groceries', 6240, 'failed', at(9, 48), { reason: 'bank-refused' })], { saved: refunded() })
  expect(main()).toBe('Try £62.40 again')
  await press('Move', row(REFUND))
  expect(sent()).toMatchObject([{ from: { sourceId: 'source-amex-pot' }, to: { sourceId: 'source-holidays' }, pence: 3000 }])
  cleanup()
  // With only the refund left, the button has its total again.
  open([], { saved: refunded(), moves: [...bankPair('g', 'groceries', 'amex-pot', 6240, at(9, 40)), ...bankPair('b', 'bills', 'amex-pot', 1999, at(9, 40))] })
  expect(main()).toBe('Move £30.00')
})

it('says it’s the Amex pot that is short, or that the money left, for a refund', async () => {
  open([transfer('r', 'holidays', 3000, 'not-moved', at(9, 48), { back: true, reason: 'too-little-money' })], { saved: refunded(), pence: 1000 })
  expect(row(REFUND)).toHaveTextContent('The Amex pot holds £10.00, £20.00 short, so nothing moved.')
  expect(buttons(REFUND)).toEqual(['Find £20.00'])
  expect(main()).toBe('Try £30.00 again')
  expect(buttons(GROCERIES)).toEqual(['Move'])
  await press('Try £30.00 again')
  expect(sent()).toMatchObject([{ from: { sourceId: 'source-amex-pot' }, to: { sourceId: 'source-holidays' }, pence: 3000 }])
  cleanup()
  open([transfer('r', 'holidays', 3000, 'half-made', at(9, 48), { back: true })], { saved: refunded() })
  expect(row(REFUND)).toHaveTextContent('It left the Amex pot but isn’t in Holidays yet. The £30.00 is in Monzo Joint’s main balance.')
})

it('says nothing of ticks over a part with a half-made row in it', () => {
  open([transfer('g', 'groceries', 6240, 'half-made', at(9, 48), { reason: 'turned-off' })], { more: { onAdultIds: [] } })
  expect(group('Monzo Joint')).toHaveTextContent('Same account as the Amex pot')
  expect(group('Monzo Joint')).not.toHaveTextContent('North ticks')
  expect(line()).toBe('Moving money has been turned off for both of you. Turn it on again and North can finish the £62.40.')
})

it.each(['Move', 'Move both · £82.39'])('sends nothing when the move has just been made in the bank’s app: %s', async name => {
  const { say } = open()
  madeInTheApp(say, bankPair('g', 'groceries', 'amex-pot', 6240, at(9, 49)))
  await press(name, name === 'Move' ? row(GROCERIES) : undefined)
  expect(api.sendMoves).not.toHaveBeenCalled()
  expect(line()).toBe('This list has changed, so your press moved nothing. Here’s what’s left.')
  expect(row(GROCERIES)).toHaveTextContent('Moved 09:49')
  expect(main()).toBe('Move £19.99')
})

it('sends nothing when the bank can’t be asked first', async () => {
  open()
  update.mockResolvedValue('failed')
  await press('Move both · £82.39')
  expect(api.sendMoves).not.toHaveBeenCalled()
  expect(line()).toBe('Made-up bank couldn’t be reached, so this press moved nothing. Try again.')
  expect(main()).toBe('Move both · £82.39')
})

it('shows it’s working from the press, takes no second one while it asks, and goes by the newest list', async () => {
  const { say } = open()
  let answer = () => {}
  update.mockClear()
  update.mockImplementation(() => new Promise(resolve => { answer = () => { say([transfer('x', 'holidays', 100, 'done', at(9, 49), { adultId: 'ben' })]); resolve('good') } }))
  await press('Move both · £82.39')
  expect(main()).toBe('Moving 1 of 2…')
  expect(screen.queryByRole('button', { name: 'Stop after this one' })).toBeNull()
  await later()
  await press('Moving 1 of 2…')
  expect(update).toHaveBeenCalledTimes(1)
  expect(api.sendMoves).not.toHaveBeenCalled()
  await act(async () => { answer(); await vi.advanceTimersByTimeAsync(0) }); await drawn()
  expect(api.sendMoves).toHaveBeenCalledTimes(1)
  expect(api.sendMoves.mock.calls[0]![2]).toMatchObject({ seen: 1 })
})

it('moves nothing for someone who left while it was asking', async () => {
  open()
  let answer = () => {}
  update.mockImplementation(() => new Promise(resolve => { answer = () => resolve('good') }))
  await press('Move both · £82.39')
  cleanup()
  await act(async () => { answer(); await vi.advanceTimersByTimeAsync(0) }); await drawn()
  expect(api.sendMoves).not.toHaveBeenCalled()
})

it.each(['groceries', 'amex-pot'])('offers no move that rests on %s while its balance doesn’t add up, because money may have moved that the bank hasn’t listed', potId => {
  open([], { patch: rows => ({ ...rows, pots: rows.pots.map(pot => pot.northPotId === potId ? { ...pot, unexplainedPence: -6240 } : pot) }) })
  expect(screen.queryByText(GROCERIES)).toBeNull()
  expect(main() ?? '').toBe(potId === 'groceries' ? 'Move £19.99' : '')
})

it('gives nothing to copy for a move that wasn’t settled when this device last read', () => {
  open([], { patch: rows => ({ ...rows, transfers: unsettled(transfers([transfer('g', 'groceries', 6240, 'moving', at(9, 40))])) }) })
  expect(row(GROCERIES)).toHaveTextContent('don’t move it yourself yet')
  expect(buttons(GROCERIES)).toEqual([])
  expect(buttons(BILLS)).toEqual([])
})

it('sends what is due after the other adult sorts it again, never what was first shown', async () => {
  let edit: (change: (document: BudgetDocument) => BudgetDocument) => void = () => {}
  const saved = baselineDocument(), data = bankData([], { at: at(9, 45) }), grocer = saved.card!.transactions.filter(each => each.description === 'GREEN GROCER LONDON' && each.amountPence === 6240).at(-1)!
  const sortAgain = () => act(() => edit(document => ({ ...document, card: { ...document.card!, transactions: document.card!.transactions.map(each => each.id !== grocer.id ? each
    : { ...each, sort: { ...each.sort!, lines: [{ amountPence: 1240, destination: { kind: 'pot', potId: 'groceries' } }, { amountPence: 5000, destination: { kind: 'pot', potId: 'holidays' } }] } }) } })))
  const draw = () => renderLinked(saved, data, TODAY, (document, setDocument) => { edit = setDocument; return <MovesPage document={document} setDocument={setDocument} onDone={onDone} today={TODAY} now={() => new Date()}/> }, { as: 'ada', scope: SCOPE, bank: { rows: rowsFor(data, transfers()), reload, update } })
  draw(); await later()
  sortAgain(); await later()
  expect(buttons('£12.40 from Groceries')).toEqual(['Move'])
  await press('Move', row('£12.40 from Groceries'))
  expect(sent()).toMatchObject([{ pence: 1240 }])
  cleanup(); api.sendMoves.mockClear()
  // Sorted again between the press and the bank's answer.
  draw(); await later()
  update.mockImplementation(async () => { sortAgain(); return 'good' as const })
  await press('Move', row(GROCERIES))
  expect(api.sendMoves).not.toHaveBeenCalled()
  expect(line()).toBe('This list has changed, so your press moved nothing. Here’s what’s left.')
})

/** Groceries is the joint account's main balance, linked as its account. Rows go through the same reading as the app's. */
function openMain(saved: BudgetDocument, moves: ReturnType<typeof bankPair> = []) {
  const account = 'joint-account', potRow = (row: ReturnType<typeof bankMove>) => ({ accountId: account, providerId: row.providerId, potId: row.sourcePotId, pence: row.pence, at: row.at, label: row.label, fromOtherAccount: false, afterPaymentIn: !!row.afterPaymentIn, ...row.paymentInBy ? { paymentInBy: row.paymentInBy } : {}, ...row.byNorth ? { byNorth: true as const } : {}, ...row.northHalf ? { northHalf: true as const } : {} })
  const read = (list: Transfer[], moves: ReturnType<typeof bankPair>) => {
    const rows = rowsFor(bankData([], { at: at(9, 45) }), transfers(list)), main = rows.pots.find(row => row.northPotId === 'groceries')!
    const next: AccountRows = { ...rows, accounts: rows.accounts.map(row => ({ ...row, northAccountId: 'joint', countsFrom: main.countsFrom! })), pots: rows.pots.filter(row => row !== main), readings: rows.readings.map(row => row.sourceId === main.id ? { ...row, kind: 'account' as const, sourceId: account } : row), moves: moves.map(potRow) }
    return { data: accountDataFor(next, saved), bank: { rows: next } }
  }
  const first = read([], moves)
  const page = renderLinked(saved, first.data, TODAY, (document, setDocument) => <MovesPage document={document} setDocument={setDocument} onDone={onDone} today={TODAY} now={() => new Date()}/>, { as: 'ada', scope: SCOPE, bank: { ...first.bank, reload, update } })
  act(() => { vi.advanceTimersByTime(600) })
  return { page, say: (list: Transfer[], moves: ReturnType<typeof bankPair>) => page.set(read(list, moves)) }
}
const MAIN = { kind: 'account' as const, sourceId: 'joint-account' }, HUB = { kind: 'pot' as const, sourceId: 'source-amex-pot' }

it.each([
  ['the same amount had just been paid in', [bankMove('m', 'amex-pot', 6240, at(9, 51), { byNorth: true, afterPaymentIn: true, paymentInBy: 'ben' })]],
  ['someone had just topped it up by the same amount', [bankMove('w', 'holidays', -6240, at(9, 40)), bankMove('m', 'amex-pot', 6240, at(9, 51), { byNorth: true })]],
])('is done with a move from a main balance once made, when %s', (_, moves) => {
  const { say } = openMain(baselineWithMainPot('groceries'))
  expect(buttons(GROCERIES)).toEqual(['Move'])
  say([transfer('m', 'groceries', 6240, 'done', at(9, 51), { from: MAIN, to: HUB })], moves)
  expect(row(GROCERIES)).toHaveTextContent('Moved 09:51')
  expect(main()).toBe('Move £19.99')
  // As much later, when the server no longer lists it.
  say([], moves)
  expect(main()).toBe('Move £19.99')
})

it('is done with a refund to a main balance once made', () => {
  const saved = baselineWithMainPot('groceries'), train = saved.card!.transactions.find(each => each.description === 'TRAIN TICKETS ONLINE')!
  saved.card!.transactions.push({ ...train, id: 'shop-back', date: '2026-12-05', description: 'SHOP refund', merchant: 'SHOP', amountPence: -9000, kind: 'refund', sort: { lines: [{ amountPence: -9000, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: '2026-12-06T10:00:00Z' } })
  const { say } = openMain(saved), text = '£27.60 back to Groceries', moves = [bankMove('r', 'amex-pot', -2760, at(9, 51), { byNorth: true })]
  expect(buttons(text)).toEqual(['2 rows', 'Move'])
  say([transfer('r', 'groceries', 2760, 'done', at(9, 51), { from: HUB, to: MAIN })], moves)
  expect(row(text)).toHaveTextContent('Moved 09:51')
  expect(buttons(text)).toEqual([])
  say([], moves)
  expect(buttons(text)).toEqual([])
})

it('says not to move money that may be on its way, though its pot has been unlinked', () => {
  open([transfer('g', 'groceries', 6240, 'unsure', at(9, 40), { reason: 'no-answer' })], { pots: ['bills', 'holidays', 'amex-pot'], patch: rows => ({ ...rows, pots: [...rows.pots, { ...rows.pots[0]!, id: 'source-groceries', northPotId: undefined, countsFrom: undefined }] }) })
  const extra = screen.getByText(/don’t move it yourself yet/).closest('li')!
  expect(extra).toHaveTextContent('Made-up bank hasn’t said if this went.')
  expect(within(extra).queryAllByRole('button')).toEqual([])
  expect(main()).toBeUndefined()
})

it('says what the person has just done, after how the moves went', async () => {
  const { answer } = open()
  api.sendMoves.mockImplementation(async (_scope, _process, _seen, moves: MoveToMake[]) => { answer([transfer(moves[0]!.id, 'groceries', 6240, 'done', at(9, 50))], bankPair('g', 'groceries', 'amex-pot', 6240, at(9, 50))); return { kind: 'done' } })
  await press('Move', row(GROCERIES))
  expect(screen.getAllByRole('status')[0]).toHaveTextContent('1 of 1 moved')
  await later()
  await press('Sent it')
  expect(screen.getAllByRole('status')[0]).toHaveTextContent('£58.20 from Spending: done')
})

it('says who it’s off for, and offers to turn it on only to someone who can', () => {
  const stopped = [transfer('b', 'bills', 1999, 'not-moved', at(9, 48), { reason: 'turned-off' })]
  open(stopped, { more: { onAdultIds: ['ben'] } })
  expect(line()).toBe('Moving money has been turned off for you. Copy these, or turn it on again.')
  expect(screen.getByRole('button', { name: 'Turn on again' })).toBeInTheDocument()
  cleanup()
  open(stopped, { more: { onAdultIds: ['ben'] }, patch: rows => ({ ...rows, connections: rows.connections.filter(each => each.adultId !== 'ada') }) })
  expect(line()).toBe('Moving money has been turned off for you. Copy these.')
  expect(screen.queryByRole('button', { name: 'Turn on again' })).toBeNull()
})

it('says North can move these only over moves it can', () => {
  open([], { saved: refunded(), moves: [...bankPair('g', 'groceries', 'amex-pot', 6240, at(9, 40)), ...bankPair('b', 'bills', 'amex-pot', 1999, at(9, 40))] })
  expect(group('Monzo Joint')).not.toHaveTextContent('North can move')
  cleanup()
  open([transfer('g', 'groceries', 6240, 'unsure', at(9, 48), { reason: 'no-answer' })])
  expect(group('Monzo Joint')).not.toHaveTextContent('North can move')
})

it('says so plainly when nothing more can go today', () => {
  open([], { more: { perDayPence: 5000, usedTodayPence: 5000 } })
  expect(line()).toBe('You can’t move any more today. Copy these, or come back tomorrow.')
})

it('reads the budget again when the server says something has changed, so the next press is from the newest', async () => {
  open()
  api.sendMoves.mockResolvedValue({ kind: 'refused', reason: 'changed' })
  await press('Move both · £82.39')
  expect(line()).toBe('This list has changed, so your press moved nothing. Here’s what’s left.')
  expect(reread).toHaveBeenCalledTimes(1)
})

it('moves nothing from a list drawn from a change that hasn’t been saved', async () => {
  open([], { editing: { reread, revision: undefined } })
  await press('Move both · £82.39')
  expect(api.sendMoves).not.toHaveBeenCalled()
  expect(line()).toBe('Your last change hasn’t saved yet, so this press moved nothing. Try again.')
  cleanup()
  open([transfer('g', 'groceries', 6240, 'half-made', at(9, 40))], { editing: { reread, revision: undefined } })
  await press('Finish moving £62.40')
  expect(api.retryMove).not.toHaveBeenCalled()
})

it('says the rest didn’t move when someone makes one by hand part-way through, and asks the bank', async () => {
  const { answer } = open()
  api.sendMoves.mockImplementation(async (_scope, _process, _from, moves: MoveToMake[]) => {
    answer([transfer(moves[0]!.id, 'groceries', 6240, 'done', at(9, 50)), transfer(moves[1]!.id, 'bills', 1999, 'not-moved', at(9, 50), { reason: 'changed' })], bankPair('g', 'groceries', 'amex-pot', 6240, at(9, 50)))
    return { kind: 'done' }
  })
  update.mockClear()
  await press('Move both · £82.39')
  expect(line()).toBe('This list has changed, so the rest didn’t move. Here’s what’s left.')
  expect(main()).toBe('Move £19.99')
  // Once before it sent, and once for what stopped it.
  expect(update).toHaveBeenCalledTimes(2)
  cleanup()
  const next = open()
  api.sendMoves.mockImplementation(async (_scope, _process, _from, moves: MoveToMake[]) => {
    next.answer([transfer(moves[0]!.id, 'groceries', 6240, 'not-moved', at(9, 50), { reason: 'changed' }), transfer(moves[1]!.id, 'bills', 1999, 'not-moved', at(9, 50), { reason: 'not-reached' })])
    return { kind: 'done' }
  })
  await press('Move both · £82.39')
  expect(line()).toBe('This list has changed, so your press moved nothing. Here’s what’s left.')
})

it('gives a half-made move that can’t be finished a way to be cleared', async () => {
  open([transfer('g', 'groceries', 6240, 'half-made', at(9, 40), { canRetry: false })])
  expect(row(GROCERIES)).toHaveTextContent('It left Groceries, and North can’t finish it now. If it isn’t in the Amex pot, move it there from Monzo Joint’s main balance. Once it’s there, press Leave it to me.')
  expect(main()).toBeUndefined()
  await press('Leave it to me')
  expect(api.leaveMove).toHaveBeenCalledExactlyOnceWith(SCOPE, 'g')
})

it('doesn’t say nothing moved when a hand-made move stopped one half-way', async () => {
  const { answer } = open()
  api.sendMoves.mockImplementation(async (_scope, _process, _from, moves: MoveToMake[]) => {
    answer([transfer(moves[0]!.id, 'groceries', 6240, 'half-made', at(9, 50), { reason: 'changed' })])
    return { kind: 'done' }
  })
  await press('Move', row(GROCERIES))
  expect(line()).toBe('This list has changed, so the rest didn’t move.')
  expect(row(GROCERIES)).toHaveTextContent('It left Groceries but isn’t in the Amex pot yet.')
})

it.each(['changed', undefined])('never says a failed move is the person’s to make when the reason is %s', reason => {
  open([transfer('g', 'groceries', 6240, 'failed', at(9, 48), reason ? { reason } : {})])
  expect(row(GROCERIES)).toHaveTextContent('North can’t tell if this went. Before you move it in Made-up bank, press Leave it to me.')
})

it('gives nothing to copy until it has read, when any adult can have North move money', () => {
  const kept = (more: Partial<Transfers>, list: Transfer[] = []) => { open([], { patch: rows => ({ ...rows, transfers: unsettled(transfers(list, more)) }) }) }
  kept({ onAdultIds: ['ben'] })
  expect(buttons(GROCERIES)).toEqual([])
  expect(buttons('£58.20 from Spending')).toEqual(['Copy £58.20', 'Sent it'])
  cleanup()
  kept({ onAdultIds: [] })
  expect(buttons(GROCERIES)).toEqual(['Copy £62.40'])
  cleanup()
  kept({ onAdultIds: ['ada'] }, [transfer('g', 'groceries', 6240, 'failed', at(9, 40), { reason: 'no-answer' })])
  expect(row(GROCERIES)).toHaveTextContent('don’t move it yourself yet')
})

it('says only what’s so when nothing but half-made money is left', () => {
  const done = bankPair('b', 'bills', 'amex-pot', 1999, at(9, 30)), half = transfer('g', 'groceries', 6240, 'half-made', at(9, 40))
  open([half], { moves: done, patch: rows => ({ ...rows, connections: rows.connections.map(each => ({ ...each, state: 'needs-approval' as const })) }) })
  expect(line()).toBe('Made-up bank needs approving again before North can finish this.')
})

it('waits for one that isn’t finished before moving the same amount into the same pot, and lets it be left', () => {
  const saved = refundTo(refunded(), 'bills', 4999)
  open([transfer('f', 'spending', 3000, 'failed', at(9, 30), { from: HUB, to: { kind: 'pot', sourceId: 'source-gone' }, reason: 'no-answer' })], { saved })
  expect(buttons('£30.00 back to Bills').filter(name => name === 'Move')).toEqual([])
  expect(buttons(REFUND)).toEqual([])
  expect(screen.getByRole('button', { name: 'Leave it to me' })).toBeEnabled()
  expect(main()).toBe('Move £62.40')
})

it('says what an earlier move’s amount was without calling it more', () => {
  const saved = baselineDocument(), grocer = saved.card!.transactions.at(-2)!
  saved.card!.transactions.push({ ...grocer, id: 'again', amountPence: 1000, sort: { ...grocer.sort!, lines: [{ amountPence: 1000, destination: { kind: 'pot', potId: 'groceries' } }] } })
  open([transfer('g', 'groceries', 6240, 'failed', at(9, 40), { reason: 'bank-refused' })], { saved, moves: bankPair('h', 'groceries', 'amex-pot', 6240, at(9, 45)) })
  expect(screen.queryByText('£62.40 more from Groceries')).toBeNull()
  expect(row(GROCERIES)).toHaveTextContent('Made-up bank said no')
})

it('offers to leave a move the bank never showed, as soon as the server allows it', async () => {
  open([transfer('g', 'groceries', 6240, 'unsure', at(9, 30), { reason: 'no-answer', canLeave: true })])
  expect(row(GROCERIES)).toHaveTextContent('To move it yourself, press Leave it to me first.')
  await press('Leave it to me')
  expect(api.leaveMove).toHaveBeenCalledWith(SCOPE, 'g')
})

it.each([['too-little-money', 'there wasn’t enough money, so nothing moved'], [undefined, 'North can’t tell yet if this went, so don’t move it yourself.']])('says nothing of a button that isn’t there when one failed for %s', (reason, words) => {
  open([transfer('g', 'groceries', 6240, 'failed', at(9, 48), { canLeave: false, canRetry: false, ...reason ? { reason } : {} })])
  expect(row(GROCERIES)).toHaveTextContent(words)
  expect(row(GROCERIES)).not.toHaveTextContent('Leave it to me')
})

it('gives each move its own button back once the one that held them is over', () => {
  const half = transfer('g', 'groceries', 6240, 'half-made', at(9, 48), { reason: 'bank-refused' }), { say } = open([half])
  expect(buttons(BILLS)).toEqual([])
  say([{ ...half, state: 'done', canRetry: false, canLeave: false }], bankPair('north-g', 'groceries', 'amex-pot', 6240, at(9, 50)))
  expect(row(BILLS)).not.toHaveTextContent('Waits')
  expect(main()).toBe('Move £19.99')
})

it('holds only its own row when the bank refused one, and offers the rest', async () => {
  open([transfer('b', 'bills', 1999, 'failed', at(9, 48), { reason: 'bank-refused' })])
  expect(buttons(GROCERIES)).toEqual(['Move'])
  await press('Move', row(GROCERIES))
  expect(sent()).toMatchObject([{ pence: 6240 }])
})

// ——— What was moved by hand, and what the person says is done ———

/** £62.40 out of Groceries and somewhere North can't tell. */
const TOOK = [bankMove('o', 'groceries', -6240, dayAt(8, 9))]
const byHand = () => within(screen.getByRole('list', { name: /^Moved (by hand )?since/ })).getAllByRole('listitem').map(each => each.textContent)
const box = (text: string) => screen.queryByRole<HTMLInputElement>('checkbox', { name: `Already done: ${text}` })
const tick = async (text: string) => { await act(async () => { fireEvent.click(box(text)!); await vi.advanceTimersByTimeAsync(0) }); await later() }

it('lists what was moved by hand and asks what is done before it offers to move any', async () => {
  const { page } = open([], { moves: TOOK })
  expect(byHand()).toEqual(['Out of Groceries8 December£62.40'])
  expect(group('Monzo Joint')).toHaveTextContent('Tick any that are already done.')
  expect(buttons(GROCERIES)).toEqual([])
  expect(main()).toBe('None are done')
  await press('None are done')
  expect(api.sendMoves).not.toHaveBeenCalled()
  expect(page.saved.byHandSeen).toEqual({ amex: TOOK[0]!.at })
  // Still listed, and asked only once.
  expect(byHand()).toHaveLength(1)
  expect(main()).toBe('Move both · £82.39')
  await later()
  await press('Move both · £82.39')
  expect(sent().map(move => move.pence)).toEqual([6240, 1999])
})

it('lists nothing by hand, and asks nothing, when nobody has moved any', () => {
  open()
  expect(screen.queryByText(/Moved by hand/)).toBeNull()
  expect(box(GROCERIES)).toBeEnabled()
})

it('leaves a ticked move out, asks of the rest, and brings it back when it’s unticked', async () => {
  const both = [...TOOK, bankMove('p', 'bills', -500, dayAt(8, 9))], { page } = open([], { moves: both })
  await tick(GROCERIES)
  expect(box(GROCERIES)).toBeChecked()
  expect(row(GROCERIES)).toHaveTextContent('Already done')
  expect(main()).toBe('The other one isn’t done')
  await press('The other one isn’t done')
  expect(main()).toBe('Move £19.99')
  await later()
  await press('Move £19.99')
  expect(sent()).toMatchObject([{ pence: 1999 }])
  expect(page.saved.card!.moves!.filter(move => move.ticked)).toHaveLength(1)
  const saved = page.saved
  cleanup()
  // Unticked, it's North's to move again.
  open([], { moves: both, saved })
  await tick(GROCERIES)
  expect(box(GROCERIES)).not.toBeChecked()
  expect(main()).toBe('Move both · £82.39')
})

it('keeps everything over the boxes as it was when one is ticked, so the next box stays where it is', async () => {
  open([], { moves: TOOK })
  const over = () => [window.document.querySelector('.moves-lead')!.textContent, ...byHand()], before = over()
  expect(before[0]).toContain('£140.59')
  await tick(GROCERIES)
  expect(over()).toEqual(before)
  expect(main()).toBe('The other one isn’t done')
  await tick(BILLS)
  expect(over()).toEqual(before)
  expect(main()).toBeUndefined()
})

it('asks nothing more once everything has been ticked, and sends nothing', async () => {
  const { page } = open([], { moves: [...TOOK, bankMove('p', 'bills', -500, dayAt(8, 10))] })
  await tick(GROCERIES)
  await tick(BILLS)
  expect(main()).toBeUndefined()
  expect(page.saved.byHandSeen).toEqual({ amex: dayAt(8, 10) })
  expect(api.sendMoves).not.toHaveBeenCalled()
})

it.each(['Move both · £82.39', 'Move'])('moves nothing when something new was moved by hand since the list was drawn: %s', async name => {
  const { say } = open()
  update.mockImplementation(async () => { say([], TOOK); return 'good' as const })
  await press(name, name === 'Move' ? row(GROCERIES) : undefined)
  expect(api.sendMoves).not.toHaveBeenCalled()
  expect(line()).toBe('Someone moved money by hand while this was open, so your press moved nothing. Look at what’s new first.')
  expect(byHand()).toHaveLength(1)
  expect(main()).toBe('None are done')
})

it.each(['Move both · £82.39', 'Move'])('moves nothing until a move by hand from before the last answer, which the bank showed late, has been listed: %s', async name => {
  const { say } = open([], { saved: { ...baselineDocument(), byHandSeen: { amex: dayAt(8, 12) } } })
  expect(screen.queryByRole('list', { name: /^Moved by hand since/ })).toBeNull()
  update.mockImplementation(async () => { say([], TOOK); return 'good' as const })
  await press(name, name === 'Move' ? row(GROCERIES) : undefined)
  expect(api.sendMoves).not.toHaveBeenCalled()
  expect(byHand()).toHaveLength(1)
  expect(line()).toBe('This list has changed, so your press moved nothing. Here’s what’s left.')
  await later()
  await press(name, name === 'Move' ? row(GROCERIES) : undefined)
  expect(api.sendMoves).toHaveBeenCalledOnce()
})

it.each([['Try £62.40 again', 'failed', 0], ['Finish moving £62.40', 'half-made', 1]] as const)('holds one tried again for a move by hand the bank showed late, but not one that left its pot: %s', async (name, state, times) => {
  const list = [transfer('g', 'groceries', 6240, state, at(9, 48), { reason: 'bank-refused' })]
  const { say } = open(list, { saved: { ...baselineDocument(), byHandSeen: { amex: dayAt(8, 12) } } })
  update.mockImplementation(async () => { say(list, [bankMove('p', 'bills', -500, dayAt(8, 9))]); return 'good' as const })
  await press(name)
  expect(api.retryMove).toHaveBeenCalledTimes(times)
  expect(byHand()).toHaveLength(1)
})

it('doesn’t try a move again while there’s something new to ask about, but does finish one that left its pot', async () => {
  const failed = open([transfer('g', 'groceries', 6240, 'failed', at(9, 48), { reason: 'bank-refused' })])
  update.mockImplementation(async () => { failed.say([transfer('g', 'groceries', 6240, 'failed', at(9, 48), { reason: 'bank-refused' })], TOOK); return 'good' as const })
  await press('Try £62.40 again')
  expect(api.retryMove).not.toHaveBeenCalled()
  expect(main()).toBe('None are done')
  cleanup()
  open([transfer('g', 'groceries', 6240, 'half-made', at(9, 48), { reason: 'bank-refused' })], { moves: [bankMove('p', 'bills', -500, dayAt(8, 9))] })
  await press('Finish moving £62.40')
  expect(api.retryMove).toHaveBeenCalledTimes(1)
})

it('has no box on a move North has in hand', () => {
  open([transfer('g', 'groceries', 6240, 'moving', at(9, 50))])
  expect(screen.queryAllByRole('checkbox')).toEqual([])
  cleanup()
  open([transfer('g', 'groceries', 6240, 'half-made', at(9, 48))])
  expect(screen.queryAllByRole('checkbox')).toEqual([])
})

it('says a half-made move that was left is North’s own money, and asks before it takes more', () => {
  open([transfer('g', 'groceries', 6240, 'left', at(9, 40), { bankMoves: [{ sourceAccountId: 'account', providerId: 'o' }] })], { moves: [bankMove('o', 'groceries', -6240, at(9, 40), { northHalf: true })] })
  expect(byHand()).toEqual(['Out of Groceries, by North9 December, not seen to arrive£62.40'])
  expect(main()).toBe('None are done')
})

it('keeps a row’s focus when it’s ticked', async () => {
  open([], { moves: TOOK })
  box(GROCERIES)!.focus()
  await tick(GROCERIES)
  expect(window.document.activeElement).toBe(box(GROCERIES))
})

it('stops saying to look at what’s new once that’s been answered', async () => {
  const { say } = open()
  update.mockImplementation(async () => { say([], TOOK); return 'good' as const })
  await press('Move both · £82.39')
  expect(line()).toContain('Look at what’s new first')
  await later()
  await press('None are done')
  expect(line()).toBeUndefined()
})

it('takes no answer from a press meant for before something new was listed', async () => {
  const { page, say } = open([], { moves: TOOK })
  say([], [...TOOK, bankMove('p', 'bills', -500, dayAt(8, 10))])
  await press('None are done')
  expect(page.saved.byHandSeen).toBeUndefined()
  await later()
  await press('None are done')
  expect(page.saved.byHandSeen).toEqual({ amex: dayAt(8, 10) })
})

it.each(['unsure', 'half-made'] as const)('asks nothing and tries nothing again while another is %s, and asks once it’s over', state => {
  const refused = transfer('g', 'groceries', 6240, 'failed', at(9, 40), { reason: 'bank-refused' }), out = transfer('b', 'bills', 1999, state, at(9, 41), { adultId: 'ben', canRetry: false, bankMoves: [{ sourceAccountId: 'account', providerId: 'h' }] })
  const half = bankMove('h', 'bills', -1999, at(9, 41), { northHalf: true }), { say } = open([refused, out])
  expect(main()).toBeUndefined()
  expect(buttons(GROCERIES)).toEqual(['Leave it to me'])
  const hand = bankMove('o', 'groceries', -500, at(9, 45))
  say([refused, out], [half, hand])
  expect(main()).toBeUndefined()
  say([refused, { ...out, state: 'left', canLeave: false }], [half, hand])
  expect(main()).toBe('None are done')
})

/** What's over the boxes, which mustn't move while someone ticks. */
const overBoxes = () => [window.document.querySelector('.moves-lead')!.textContent, ...byHand(), group('Monzo Joint').querySelector('.pay-row__meta')?.textContent]

it('keeps it as it was after the last box too, in any order, and once one is unticked', async () => {
  open([], { moves: TOOK })
  const before = overBoxes()
  expect(before.at(-1)).toContain('Tick any that are already done')
  for (const text of [BILLS, GROCERIES, GROCERIES]) { await tick(text); expect(overBoxes()).toEqual(before) }
  expect(main()).toBeDefined()
})

it('keeps it when North has already moved one, and lets it go once the question is answered', async () => {
  const back = transfer('h', 'holidays', 3000, 'done', at(9, 1), { back: true, bankMoves: [{ sourceAccountId: 'account', providerId: 'h-out' }, { sourceAccountId: 'account', providerId: 'h-in' }] })
  const saved = refunded(), pair = bankPair('h', 'amex-pot', 'holidays', 3000, at(9, 1)).map(each => ({ ...each, pairId: 'north-h' }))
  open([back], { saved, moves: [...pair, bankMove('o', 'groceries', -6240, at(9, 30)), bankMove('p', 'bills', -500, at(9, 31))] })
  const before = overBoxes()
  expect(before[0]).toContain('£140.59')
  await tick(GROCERIES)
  expect(overBoxes()).toEqual(before)
  await press('The other one isn’t done')
  expect(overBoxes()[0]).toContain('£78.19')
})

it.each([['one the bank refused', 'failed', {}], ['one that was stopped by turning it off', 'not-moved', { reason: 'turned-off' }]] as const)('counts a tick in the heading as it always did while moving money is off, with %s on the list', async (_, state, more) => {
  open([transfer('t1', 'bills', 1999, state, at(9, 48), more)], { pots: JOINT_POTS.filter(id => id !== 'groceries'), more: { onAdultIds: [] } })
  const lead = () => window.document.querySelector('.moves-lead')!.textContent
  expect(lead()).toContain('£140.59')
  fireEvent.click(within(row(GROCERIES)).getByRole('button', { name: /Sent it/ })); await later()
  expect(lead()).toContain('£78.19')
})

it('lets go of what a tick held once moving money is turned off', async () => {
  const { say } = open([], { moves: TOOK })
  await tick(GROCERIES)
  expect(group('Monzo Joint')).toHaveTextContent('Tick any that are already done')
  say([], TOOK, { onAdultIds: [] }); await later()
  expect(group('Monzo Joint')).not.toHaveTextContent('Tick any that are already done')
})

it('keeps an older line after it’s been answered by a tick, so there’s something to go by if that’s undone', async () => {
  const north = transfer('b', 'bills', 1999, 'done', at(9, 41), { bankMoves: [{ sourceAccountId: 'account', providerId: 'b-out' }, { sourceAccountId: 'account', providerId: 'b-in' }] })
  const pair = bankPair('b', 'bills', 'amex-pot', 1999, at(9, 41)).map(each => ({ ...each, pairId: 'north-b' }))
  open([north], { saved: { ...baselineDocument(), byHandSeen: { amex: dayAt(1, 10) } }, moves: [...pair, TOOK[0]!] })
  const before = byHand()
  expect(before).toHaveLength(1)
  await tick(GROCERIES)
  expect(byHand()).toEqual(before)
  await tick(GROCERIES)
  expect(byHand()).toEqual(before)
})

it('lets the amount go once what there is to move has changed', async () => {
  const { say } = open([], { moves: TOOK })
  await tick(BILLS)
  expect(overBoxes()[0]).toContain('£140.59')
  say([], [...TOOK, ...bankPair('q', 'groceries', 'amex-pot', 2000, at(9, 45))])
  expect(overBoxes()[0]).toContain('£100.60')
})
