import { expect, it } from 'vitest'
import { bankRows, checked, paydayMoves, SETUP_DAY, setupHousehold } from '../../test/guidedSetup'
import { providerFor } from '../providers'
import { EMPTY_DRAFT, readDraft } from './setupData'
import { aboutWords, agreeWords, balancesIntro, connectedWords, connectingWords, finishSetupTask, lostWords, mainNote, matchedRows, nextMoves, sameWords, stopsAsking, unfinishedWords, undoWords } from './words'

const monzo = providerFor('monzo')

it('says what connecting does before anything is asked of the bank, and names who else sees it', () => {
  const { title, lede, terms, note } = aboutWords(monzo, ['Ben'])
  expect([title, lede, note]).toEqual(['Connect Monzo', 'Your balances and pot moves come from Monzo, so you don’t have to type or tick them.', 'Your figures in North stay as they are until you press Finish at the end.'])
  expect(terms).toEqual([
    ['What North reads', 'Your accounts and pots, their balances, and the last 89 days of transactions.'],
    ['Who can see it', 'You and Ben both see the joint account and its pots. Only you see your own account and pots, until you link one to North. Then you both see its balance, and a linked pot’s moves.'],
    ['What North can do', 'For now, North only reads. Monzo’s access would also let an app move money between your account and its pots, but never pay anyone else. Those moves are planned for later. They’ll be off until you turn them on, and nothing will move unless you press a button.'],
    ['How to stop', 'Disconnect in Settings whenever you like. Your pots go back to balances you type and moves you tick, and nothing already done is lost.'],
  ])
  expect(aboutWords(monzo, []).terms[1]![1]).toBe('Only you, until someone else joins your household.')
  expect(aboutWords({ ...monzo, movesPots: undefined }, ['Ben']).terms[2]![1]).toBe('North only reads.')
})

it('says where connecting has got to', () => {
  const first = (kind: Parameters<typeof connectingWords>[0]) => connectingWords(kind, { provider: monzo, owner: 'Ada', today: SETUP_DAY })
  expect(first('approve')).toEqual({ title: 'Approve in your Monzo app', lede: 'You’ve signed in. Now open Monzo on your phone and approve North there.', wait: 'Waiting for Monzo. This page goes on by itself.' })
  expect(first('reading')).toEqual({ title: 'Approved', lede: 'North is reading the last 89 days.', wait: 'This can take a few minutes. You can close this and come back.' })
  expect(first('late')).toEqual({ title: 'Not approved yet', lede: 'North has stopped waiting. If you’ve approved it since, check again. If Monzo never asked you, start again.' })
  expect(first('refused')).toEqual({ title: 'Monzo wasn’t approved', lede: 'Nothing was read, and nothing in North has changed.' })
  expect(first('other')).toEqual({ title: 'That was a different Monzo sign-in', lede: 'Nothing was saved. Sign in to Monzo as the person who connected it, Ada.' })
  expect(first('unreachable').title).toBe('Can’t reach Monzo')
})

it('says what approving again is for, and that the links stay', () => {
  const lastGoodAt = new Date(2026, 11, 16, 21, 40).toISOString()
  const again = (kind: Parameters<typeof connectingWords>[0], endsOn?: string, isLinked = true) => connectingWords(kind, { provider: monzo, owner: 'Ada', today: SETUP_DAY, again: { lastGoodAt, isLinked, ...endsOn ? { endsOn } : {} } })
  expect(again('start')).toEqual({ title: 'Approve Monzo again', lede: 'Monzo asks for this about every 90 days. North last checked it 16/12 21:40, and can’t say what to move until you approve.', more: 'Your pots stay linked, so there’s nothing to set up.' })
  expect(again('start', '2026-12-29').lede).toBe('Monzo asks for this about every 90 days. Everything works until 29 December, and approving now saves doing it then.')
  expect(again('reading')).toEqual({ title: 'Approved', lede: 'North is reading what it missed since 16 December.', wait: 'This page goes on by itself.' })
  expect(again('refused')).toEqual({ title: 'Monzo wasn’t approved', lede: 'Your pots stay linked, and their last balances are kept.', more: 'North still can’t check Monzo, so it won’t say what to move.' })
  // Approving early and changing their mind costs nothing yet.
  expect(again('refused', '2026-12-29').more).toBe('Everything works until 29 December.')
  // Set up, but never finished: there are no links to keep.
  expect(again('start', undefined, false)).toEqual({ title: 'Approve Monzo again', lede: 'Monzo asks for this about every 90 days. North last checked it 16/12 21:40.' })
  expect(connectedWords({ bank: 'Monzo', since: lastGoodAt, endsOn: '2027-03-17' })).toEqual({ title: 'Monzo is up to date', lede: 'North has caught up since 16 December. Approve again by 17 March.' })
})

it('lists what matched by name, and what someone chose apart from it', () => {
  const household = { document: setupHousehold(), found: bankRows() }
  const rows = matchedRows(checked(household), 'Made-up bank')
  expect(rows.same.map(({ name, rows: pots }) => [name, pots.length])).toEqual([['Made-up bank Joint', 6], ['Made-up bank Ada', 3]])
  expect(rows.same[0]!.rows[0]).toMatchObject({ name: 'Amex', meta: '£486.30 in Made-up bank' })
  expect(rows.chosen).toEqual([])
  expect(rows.main).toMatchObject([{ name: 'Made-up bank Joint', rows: [{ name: 'Spending', meta: '£319.00 in Made-up bank, outside its pots' }] }])
  const typed = matchedRows(checked({ ...household, draft: { ...EMPTY_DRAFT, matches: { bills: null } } }), 'Made-up bank')
  expect(typed.chosen).toMatchObject([{ rows: [{ name: 'Bills', meta: 'You type its balance' }] }])
  expect(mainNote(checked(household), 'Made-up bank')).toBe('Cards spend from the main balance, so Spending follows the account itself, not a Made-up bank pot. No pot in North uses Made-up bank Ada’s main balance, so only its pots are linked.')
})

it('says when a setup being gone on with was started', () => {
  const some = { differ: 4, conflicts: [{ options: [{ id: 'yes', label: '', detail: '' }] }] } as never, none = { differ: 1, conflicts: [{ options: [] }] } as never
  expect(balancesIntro(some, 'Monzo', SETUP_DAY)).toBe('4 pots don’t match Monzo. Your answers show in the next step before anything changes.')
  expect(balancesIntro(none, 'Monzo', SETUP_DAY)).toBe('1 pot doesn’t match Monzo. You’ll see what changes in the next step, before it does.')
  expect(balancesIntro(some, 'Monzo', SETUP_DAY, '2026-12-16')).toBe('4 pots don’t match Monzo. You started on 16 December, and your answers are still here.')
  expect(balancesIntro(some, 'Monzo', SETUP_DAY, SETUP_DAY)).toBe('4 pots don’t match Monzo. Your answers show in the next step before anything changes.')
  expect(readDraft({ startedOn: '2026-12-16' }).startedOn).toBe('2026-12-16')
  expect(readDraft({ startedOn: 'yesterday' }).startedOn).toBeUndefined()
})

it('says what Finish ends, and what comes next', () => {
  const shown = checked({ document: setupHousehold(), found: bankRows({ balances: { tax: 75000 }, moves: paydayMoves(['bills', 'holidays', 'ada-holidays']) }) })
  const draft = { ...EMPTY_DRAFT, answers: { [shown.blocks.balances[0]!]: 'make' } }
  const answered = checked({ document: setupHousehold(), found: bankRows({ balances: { tax: 75000 }, moves: paydayMoves(['bills', 'holidays', 'ada-holidays']) }), draft })
  expect(stopsAsking(answered)).toEqual({ text: 'The balances of these 10 pots, and a tick for each move between them.', still: 'You’ll still tick what you send from Starling, which North can’t see.' })
  expect(stopsAsking({ linkedPots: 1, stillTicked: [] })).toEqual({ text: 'This pot’s balance, and a tick for each move between it and your other linked pots.' })
  expect(nextMoves(answered, 'Monzo')).toEqual([{ potId: 'tax', title: 'Move £900.00 to Tax savings', meta: 'North ticks this when Monzo shows it' }])
  expect([agreeWords(6), agreeWords(1), sameWords(1)]).toEqual(['6 pots match', '1 pot matches', '1 pot stays the same'])
  expect(lostWords('Monzo', new Date(2026, 11, 17, 9, 12).toISOString(), SETUP_DAY)).toEqual({ title: 'Can’t reach Monzo, last checked 09:12', text: 'North checks once more before it finishes. Nothing has changed, and your answers are kept.' })
})

it('says what undoing does, and why it’s too late', () => {
  const document = setupHousehold(), of = (effect: Parameters<typeof undoWords>[0]['effect'], pots = 10) => undoWords({ effect, pots, bank: 'Monzo', document, today: SETUP_DAY })
  const at = (hour: number, minute: number, day = 17) => new Date(2026, 11, day, hour, minute).toISOString()
  expect(of({ reopened: [] })).toEqual({ title: 'Undo setup?', lines: ['All 10 pots go back to the figures they had before you pressed Finish, and to balances you type and moves you tick.'], note: 'Monzo stays connected, so you can set it up again.', isLate: false })
  expect(of({ reopened: [{ potId: 'tax', pence: 90000, at: at(9, 31) }] }).lines[1]).toBe('The £900.00 you moved to Tax savings at 09:31 will be open again, for you to tick.')
  expect(of({ reopened: [] }, 1).lines[0]).toBe('The pot goes back to the figures it had before you pressed Finish, and to a balance you type and moves you tick.')
  expect(of({ late: { potId: 'bills', at: at(10, 5) }, reopened: [] })).toEqual({ title: 'Setup can’t be undone now', lines: ['Money moved in Bills at 10:05, and North has counted it. You can still disconnect. Your pots go back to balances you type and moves you tick, and nothing already done is lost.'], isLate: true })
  expect(of({ late: { potId: 'bills', at: at(10, 5, 16) }, reopened: [] }).lines[0]).toMatch(/^Money moved in Bills on 16 December, /)
  // Only the server knows of a move in a pot that isn't linked.
  expect(of('refused').lines[0]).toMatch(/^Money has moved since you finished, and North has counted it\. You can still disconnect\./)
})

it('says a setup is waiting, or was undone', () => {
  const endsAt = new Date(2027, 0, 15, 20, 50).toISOString()
  expect(unfinishedWords({ bank: 'Monzo', isUndone: false, isRead: true, endsAt })).toEqual({ title: 'Setup isn’t finished', text: 'Your figures haven’t changed. Your answers so far are kept.', note: 'If you don’t finish, North disconnects Monzo by itself on 15 January.', action: 'Finish setting up' })
  expect(unfinishedWords({ bank: 'Monzo', isUndone: false, isRead: false }).text).toBe('Your figures haven’t changed.')
  expect(unfinishedWords({ bank: 'Monzo', isUndone: true, isRead: true, endsAt })).toMatchObject({ title: 'Setup undone', text: 'Your figures are back as they were, and you type balances and tick moves again.', action: 'Set up again' })
  expect(finishSetupTask('Monzo')).toEqual({ title: 'Finish setting up Monzo', meta: 'Your answers so far are kept' })
})
