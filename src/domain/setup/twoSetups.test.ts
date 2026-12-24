import { describe, expect, it } from 'vitest'
import { bankRows, bought, checked, dataFrom, finishOnServer, foundAt, inPot, paydayMoves, potPair, PURCHASES, SETUP_DAY, setupHousehold, setUpAgain, type Setting } from '../../test/guidedSetup'
import { answerMove } from '../bankMoveAnswers'
import { applyBank } from '../bankRecords'
import type { BudgetDocument } from '../budgetDocument'
import { cardTracker, type CardTransaction } from '../cardTracker'
import { movesModel } from '../moves'
import { recordMove } from '../setAside'
import { setAsideCheck } from '../setAsideCheck'
import { chooseMatch, TYPED } from './matching'
import type { Preview } from './preview'
import { EMPTY_DRAFT } from './setupData'
import { answerConflict } from './steps'

/** The card's pot and a pot that pays it, linked in two setups, with money moved between them before the second. */
const SENT = 8420, MOVED = '2026-12-10T10:00:00Z', EARLIER = '2026-12-08T09:12:00.000Z', LATER = '2026-12-12T09:12:00.000Z'
type Make = { late: string; firstAt?: string; pence?: number; back?: number; purchases?: CardTransaction[]; edit?: (document: BudgetDocument) => BudgetDocument; between?: (document: BudgetDocument, pairId: string) => BudgetDocument }
function inTwo({ late, firstAt = LATER, pence = SENT, purchases = PURCHASES, edit = row => row, between = row => row }: Make): Setting {
  const document = edit(setupHousehold({ purchases })), found = bankRows({ balances: { groceries: 30820 - pence, 'amex-pot': 48630 + pence }, moves: [...paydayMoves(), ...potPair('groceries', 'amex-pot', pence, MOVED)] })
  const early = foundAt(found, firstAt), first = checked({ document, found: early, draft: chooseMatch(EMPTY_DRAFT, late, TYPED) })
  return setUpAgain(between(first.document, found.moves.find(move => move.at === MOVED)!.pairId!), finishOnServer(early, first.answers, first.document), found)
}
const answer = (setting: Setting, choice: string): Setting => ({ ...setting, draft: answerConflict(setting.draft ?? EMPTY_DRAFT, money(checked(setting)), choice) })
const about = (shown: Preview) => shown.conflicts.filter(row => row.kind === 'card-money')
const money = (shown: Preview) => { const rows = about(shown); expect(rows).toHaveLength(1); return rows[0]! }
/** What North asks to be moved from Groceries once it's finished. */
function asked(setting: Setting): number {
  const shown = checked(setting), after = applyBank(shown.document, dataFrom(finishOnServer(setting.found, shown.answers, shown.document, setting.household), shown.document), SETUP_DAY)
  return movesModel(after, SETUP_DAY).accounts.flatMap(row => row.rows).filter(row => row.key === 'pot:groceries').reduce((sum, row) => sum + row.pence, 0)
}

describe.each([['before the first setup', LATER], ['between the two', EARLIER]])('the card’s pot linked last, money moved %s', (_, firstAt) => {
  const setting = inTwo({ late: 'amex-pot', firstAt })
  it('asks what the money was for, and asks for none of it again', () => {
    expect(money(checked(setting))).toMatchObject({ potIds: ['groceries', 'amex-pot'], say: '£84.20 went from Groceries to the Amex pot on 10 December.', options: [{ id: 'yes', suggested: true }, { id: 'other' }] })
    expect(asked(answer(setting, 'yes'))).toBe(0)
    expect(setAsideCheck(checked(answer(setting, 'yes')).applied, 'amex', SETUP_DAY)!.state).toBe('matches')
  })
  it('goes on asking when it was something else', () => expect(asked(answer(setting, 'other'))).toBe(SENT))
  it('counts the rest for later purchases', () => {
    const more = inTwo({ late: 'amex-pot', firstAt, pence: 9000 })
    expect(asked(answer(more, 'yes'))).toBe(0)
    expect(asked(answer(inTwo({ late: 'amex-pot', firstAt, pence: 3000 }), 'yes'))).toBe(SENT - 3000)
  })
  it('asks nothing of money that’s recorded', () => {
    const recorded = inTwo({ late: 'amex-pot', firstAt, edit: document => recordMove(document, 'amex', ['shop'], new Date(MOVED), 'by-hand') })
    expect(about(checked(recorded))).toEqual([])
    expect(asked(recorded)).toBe(0)
  })
  it('says it can’t tell which of it is recorded, when no move is for that amount', () => {
    const purchases = [...PURCHASES, bought('milk', '2026-12-04', 1000, inPot('groceries'))]
    const part = inTwo({ late: 'amex-pot', firstAt, purchases, edit: document => recordMove(document, 'amex', ['milk'], new Date(MOVED), 'by-hand') })
    expect(money(checked(part))).toMatchObject({ options: [], must: false, note: 'North can’t tell what it was for, so it will still ask you to move £84.20. If it’s moved already, leave Amex as a pot you type for now, mark it done in Moves, then link it.' })
    expect(asked(part)).toBe(SENT)
  })
})

describe('the pot that pays the card linked last', () => {
  it('asks what money moved between the two setups was for, and asks for none of it again', () => {
    const setting = inTwo({ late: 'groceries', firstAt: EARLIER })
    expect(money(checked(setting))).toMatchObject({ potIds: ['groceries', 'amex-pot'], options: [{ id: 'yes' }, { id: 'other' }] })
    expect(asked(answer(setting, 'yes'))).toBe(0)
    expect(asked(answer(setting, 'other'))).toBe(SENT)
  })
  const BEFORE = { late: 'groceries', firstAt: LATER }
  it('says plainly it can’t tell about money the card’s pot already held when it was linked', () => {
    const setting = inTwo(BEFORE)
    expect(money(checked(setting))).toMatchObject({
      options: [], must: false, say: '£84.20 went from Groceries to the Amex pot on 10 December, before the Amex pot was linked.',
      note: 'North can’t tell what it was for, so it will still ask you to move £84.20. If it’s moved already, leave Groceries as a pot you type for now, mark it done in Moves, then link it.',
    })
    expect(asked(setting)).toBe(SENT)
  })
  it('asks for none of it once it’s been marked done as that says', () => {
    const setting = inTwo({ ...BEFORE, between: document => recordMove(document, 'amex', ['shop'], new Date('2026-12-16T10:00:00Z'), 'by-hand') })
    expect(about(checked(setting))).toEqual([])
    expect(asked(setting)).toBe(0)
  })
  it('says nothing with nothing left to move', () => expect(about(checked(inTwo({ ...BEFORE, purchases: PURCHASES.slice(1) })))).toEqual([]))
  it('leaves alone money someone has said was from there', () => {
    const setting = inTwo({ late: 'groceries', firstAt: EARLIER, between: (document, key) => answerMove(document, { provider: 'made-up', key }, { kind: 'between-pots', otherPotId: 'groceries' }) })
    expect(about(checked(setting))).toEqual([])
    expect(asked(setting)).toBe(0)
    expect(cardTracker(checked(setting).applied).movedAhead?.isUnexplained).toBeUndefined()
  })
})
