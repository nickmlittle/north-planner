import { describe, expect, it } from 'vitest'
import { linked, reading } from '../test/bank'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import { NO_ACCOUNT_DATA } from './accountData'
import { applyBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { monthSpending } from './cardSpending'
import { homeSections, paceWords } from './homeSections'
import { homeFocus } from './homeFocus'
import { householdState } from './householdState'
import { checkPotBalance } from './potBalances'
import { potChecks } from './potChecks'
import { potDetail } from './potDetail'
import { potLeft } from './potLeft'
import { holding, holdingTreats, household, MONTH, pot, TODAY, tx } from './potLeft.testkit'
import { carriedOverByMonth, potSum, weeklyPace } from './potSum'
import { potLines } from './sectionsModel'
import { recordMove } from './setAside'
import { sortPots } from './sortPreview'
import { verdict } from './verdict'

const left = (document: BudgetDocument) => potLeft(document, 'groceries', MONTH, TODAY)

describe('what a linked pot has left', () => {
  it.each([['an ordinary pot', false], ['a main pot', true]])('is never more than it holds once its Amex money is set aside, with %s', (_, main) => {
    expect(left(holding(18000, household(main)))).toEqual({ leftPence: 10000, budgetLeft: 25000 })
    // More in it than the budget has left changes nothing.
    expect(left(holding(50000, household(main)))).toEqual({ leftPence: 25000 })
    expect(left(holding(33000, household(main)))).toEqual({ leftPence: 25000 })
  })

  it('stops at nothing left, and says how far short the pot is', () => {
    expect(left(holding(5000))).toEqual({ leftPence: 0, budgetLeft: 25000, shortPence: 3000 })
    expect(left(holding(8000))).toEqual({ leftPence: 0, budgetLeft: 25000 })
  })

  it('stays over by what the budget is over by', () => {
    const over = household()
    over.card!.transactions.push(tx('feast', '2026-12-07', 26000, 'groceries'))
    expect(left(holding(60000, over))).toEqual({ leftPence: -1000 })
    expect(left(holding(20000, over))).toEqual({ leftPence: -1000, shortPence: 14000 })
  })

  it('isn’t changed by moving the Amex money at the bank', () => {
    const moved = recordMove(household(), 'amex', ['grocer'], new Date('2026-12-09T09:00:00.000Z'), 'm2')
    expect(left(holding(10000, moved, '2026-12-09T10:00:00.000Z'))).toEqual(left(holding(18000)))
    expect(left(holding(42000, moved, '2026-12-09T10:00:00.000Z'))).toEqual(left(holding(50000)))
  })

  it('goes down by what leaves the pot, when that’s the limit', () => {
    expect(left(holding(18000)).leftPence - left(holding(16000)).leftPence).toBe(2000)
    expect(left(holding(50000)).leftPence - left(holding(48000)).leftPence).toBe(0)
  })

  it('is limited this month only, and only from the bank’s own reading', () => {
    const document = holding(1000)
    for (const month of ['2026-11', '2027-01']) expect(potLeft(document, 'groceries', month, TODAY)).toEqual(potLeft(household(), 'groceries', month, TODAY))
    const typed = checkPotBalance(household(), 'groceries', 1000, new Date('2026-12-09T08:00:00.000Z'), { by: 'ada' })
    expect(left(typed)).toEqual({ leftPence: 25000 })
    expect(left(applyBank(household(), linked({ groceries: undefined }), TODAY))).toEqual({ leftPence: 25000 })
    // Bills holds money for bills: it has no Left to limit.
    const bills = applyBank(household(), linked({ bills: reading(-500, '2026-12-09T08:00:00.000Z') }), TODAY)
    expect(potLeft(bills, 'bills', MONTH, TODAY)).toEqual(potLeft(household(), 'bills', MONTH, TODAY))
  })
})

describe('every screen’s figure', () => {
  const figures = (document: BudgetDocument) => {
    const state = householdState(document, TODAY, 'ada')
    const spending = state.spending!.pots.find(row => row.potId === 'groceries')!
    const home = homeSections(state, document, homeFocus(state, document, TODAY, 'ada'), TODAY, 'ada').flatMap(section => section.pots).find(row => row.potId === 'groceries')!
    return {
      line: potLines(document, MONTH, TODAY).find(row => row.potId === 'groceries')!, detail: potDetail(document, 'groceries', TODAY)!, spending, home,
      sort: sortPots(document, { person: 'ada', today: TODAY }).find(row => row.potId === 'groceries')!,
    }
  }

  it.each([[18000, 10000, undefined], [5000, 0, 3000]])('is the same with £%i pence in the pot', (pence, leftPence, shortPence) => {
    const { line, detail, spending, home, sort } = figures(holding(pence))
    expect(line.answer).toEqual({ left: leftPence, budgetLeft: 25000, ...shortPence ? { shortPence } : {} })
    expect(detail).toMatchObject({ state: 'left', pence: leftPence, budgetLeft: 25000 })
    expect(detail.shortPence).toBe(shortPence)
    expect(spending).toMatchObject({ figure: { pence: leftPence, kind: 'left' }, budgetLeft: 25000 })
    expect(spending.shortPence).toBe(shortPence)
    expect(home).toMatchObject({ kind: 'tracked', pot: { figure: { pence: leftPence, kind: 'left' } } })
    expect(sort).toMatchObject({ beforePence: leftPence, leftPence })
  })

  it('has a weekly and daily pace from the lowered figure, and is over only when the budget is', () => {
    const { line, spending, home } = figures(holding(18000))
    expect(line.weekly).toBe(weeklyPace(10000, MONTH, TODAY))
    expect(spending.weeklyPence).toBe(line.weekly)
    expect(home).toMatchObject({ pace: 'about £4 a day' })
    for (const pence of [18000, 5000]) {
      const now = figures(holding(pence)), before = figures(household())
      expect([now.line.tone, now.spending.tone]).toEqual([before.line.tone, before.spending.tone])
      expect(now.spending.spentPence).toBe(15000)
    }
  })

  it('leaves how fast it’s being spent to the spending', () => {
    const pots = [18000, 50000].map(pence => figures(holding(pence)).spending).map(row => ({ ...row, tone: 'ahead' as const, paceBasis: 'pace' as const, markerShare: 0.2 }))
    expect(pots.map(row => paceWords(row, MONTH, TODAY))).toEqual(['£70 faster than an even pace', '£70 faster than an even pace'])
  })

  it('leaves the sums to the budget’s figure', () => {
    const document = holding(18000)
    const sum = potSum(document, 'groceries', MONTH, TODAY)
    expect(sum).toMatchObject({ leftPence: 25000, waitingPence: 8000, inPotPence: 18000, notExplainedPence: -15000 })
    const { monzo } = potLines(document, MONTH, TODAY).find(row => row.potId === 'groceries')!
    expect(Object.values(monzo!.parts).reduce((all, pence) => all + pence, 0)).toBe(monzo!.expected)
    // What Check pots shows beside its figure, "£x left + £y to move", still adds up, or isn't shown.
    for (const pence of [18000, 33000]) {
      const applied = holding(pence)
      const row = potChecks(applied, potLines(applied, MONTH, TODAY), TODAY).accounts.flatMap(account => account.rows).find(item => item.key === 'groceries')!
      expect(row.left === undefined ? 'not shown' : row.left + row.toMove!).toBe(pence === 33000 ? 33000 : 'not shown')
    }
    // The panel's parts come to the budget's figure.
    const detail = potDetail(document, 'groceries', TODAY)!
    expect(detail.sum.reduce((all, part) => all + part.pence, 0)).toBe(detail.budgetLeft)
  })

  it('doesn’t carry the limit into the next month', () => {
    const document = holding(18000), today = '2027-01-05'
    const later = applyBank(household(), linked({ groceries: reading(18000, '2027-01-05T08:00:00.000Z') }), today)
    expect(carriedOverByMonth(later, 'groceries', '2027-01', today)).toEqual(carriedOverByMonth(household(), 'groceries', '2027-01', today))
    expect(monthSpending(document, MONTH, TODAY)).toEqual(monthSpending(household(), MONTH, TODAY))
  })

  it('previews a placement from what the pot holds', () => {
    const document = holding(18000)
    const preview = sortPots(document, { placements: [{ id: 'bakery', destination: pot('groceries') }], person: 'ada', today: TODAY })[0]!
    expect(preview).toMatchObject({ beforePence: 10000, leftPence: 7000 })
  })

  it('previews the first purchase into a personal pot from what it holds', () => {
    expect(sortPots(holdingTreats(), { placements: [{ id: 'bakery', destination: pot('treats') }], person: 'ada', today: TODAY }).find(row => row.potId === 'treats')).toMatchObject({ beforePence: 5000, leftPence: 2000 })
  })

  it('says the lowered figure in the month’s line', () => {
    const name = () => 'Groceries'
    expect(verdict(household(), MONTH, TODAY, name, true)).toBe('December: Groceries £250.00 left.')
    expect(verdict(holding(18000), MONTH, TODAY, name, true)).toBe('December: Groceries £100.00 left.')
  })
})

describe('nothing linked', () => {
  it.each([['the baseline', baselineDocument], ['the baseline with a main pot', baselineWithMainPot], ['this household', household]])('keeps every figure of %s', (_, make) => {
    for (const today of ['2026-11-20', TODAY]) {
      const document = make(), month = today.slice(0, 7)
      const applied = applyBank(document, NO_ACCOUNT_DATA, today)
      const rows = monthSpending(document, month, today).rows
      for (const { id } of document.budget.pots) expect(potLeft(applied, id, month, today)).toEqual({ leftPence: rows.find(row => row.key === `pot:${id}`)?.leftPence ?? 0 })
      for (const line of potLines(applied, month, today).filter(row => row.kind === 'tracked')) expect(line.answer).toEqual({ left: rows.find(row => row.key === `pot:${line.potId}`)?.leftPence ?? 0 })
      for (const row of householdState(applied, today, 'both').spending?.pots ?? []) {
        expect(row).not.toHaveProperty('budgetLeft')
        expect(row).not.toHaveProperty('shortPence')
        if (row.figure.kind === 'left') expect(row.figure.pence).toBe(row.plannedPence - row.spentPence)
      }
    }
  })
})
