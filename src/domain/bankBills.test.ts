import { describe, expect, it } from 'vitest'
import { bankMove, bankPair, without } from '../test/bank'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import { bankData } from '../test/linkedHousehold'
import type { AccountData, BankMove } from './accountData'
import { answerMove, type MoveAnswer } from './bankMoveAnswers'
import { nameMoves } from './bankMoveNames'
import { applyBank, BANK_MARK, keepBankRecords, withoutBank } from './bankRecords'
import { billsAlreadyOut, recordBillPayment, removeBillPayment } from './billPayments'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { householdState } from './householdState'
import { updateBudgetAtMonth, type BudgetItem } from './monthlyBudget'
import { monthPaydayPlans } from './monthStages'
import { answerChoices, movesToExplain } from './moveQuestions'
import { answerWords } from './moveWords'
import { potDetail } from './potDetail'
import { billsBeforePayday, monthBills } from './recurringBills'
import { paydaySteps } from './transferTicks'

// The bills pot's Electricity is £66.39 on the 18th and its Broadband £87.78 on the 22nd. Council tax is £59.26 on the 1st. Pay lands on 24 December.
const TODAY = '2026-12-15', ELECTRICITY = 6639, BROADBAND = 8778, COUNCIL = 5926
const on = (date: string, time = '08:00') => `${date}T${time}:00.000Z`
const bill = (id: string, pence: number, date: string, more: Partial<BankMove> = {}) => bankMove(id, 'bills', -pence, on(date), { label: 'bill', ...more })
const byHand = (id: string, pence: number, date: string) => bill(id, pence, date, { label: 'person' })
const back = (id: string, pence: number, date: string, label: BankMove['label'] = 'other') => bankMove(id, 'bills', pence, on(date), { label })
const bank = (moves: BankMove[], today = TODAY, pence = 400000) => bankData(moves, { at: on(today, '09:00'), pence })
const apply = (moves: BankMove[], today = TODAY, document = baselineDocument()) => applyBank(document, bank(moves, today), today)
const due = (document: BudgetDocument, today = TODAY) => billsBeforePayday(document, 'bills', today).pence
const stateOf = (document: BudgetDocument, itemId: string, month = '2026-12', today = TODAY) => { const row = monthBills(document, month, today).find(row => row.itemId === itemId)!; return [row.state, row.amountPence] }
const asked = (moves: BankMove[], today = TODAY, document = baselineDocument()) => movesToExplain(document, bank(moves, today), today, 'both').map(move => move.key)
const offered = (moves: BankMove[], key: string, today = TODAY, document = baselineDocument()) => {
  const data = bank(moves, today), move = nameMoves(document, data).find(row => row.key === key)!
  return answerChoices(move, applyBank(document, data, today), data, today).flatMap(choice => choice.kind === 'answer' ? [choice.answer] : [])
}
const paid = (itemId: string, month = '2026-12'): MoveAnswer => ({ kind: 'planned', month, itemId })
const say = (key: string, answer: MoveAnswer, document = baselineDocument()) => answerMove(document, { provider: 'made-up', key }, answer)
const change = (itemId: string, edit: (item: BudgetItem) => BudgetItem, document = baselineDocument(), month = '2026-11'): BudgetDocument => ({ ...document, budget: updateBudgetAtMonth(document.budget, month, items => items.map(item => item.id === itemId ? edit(item) : item)) })
const onDay = (day: number) => (item: BudgetItem): BudgetItem => ({ ...item, bill: { ...item.bill!, day } })
const costing = (pence: number) => ({ contributions: _, ...item }: BudgetItem): BudgetItem => { void _; return { ...item, funding: 'proportional', amountPence: pence, entryAmountPence: pence } }

describe('a bill the bank shows has left before its date', () => {
  it('stops counting as due, and is neither counted twice nor asked about', () => {
    expect(due(apply([]))).toBe(ELECTRICITY + BROADBAND)
    const next = apply([bill('e', ELECTRICITY, '2026-12-14')])
    expect(due(next)).toBe(BROADBAND)
    expect(stateOf(next, 'item-04')).toEqual(['paid', ELECTRICITY])
    expect(asked([bill('e', ELECTRICITY, '2026-12-14')])).toEqual([])
    // Once its date has come it's still paid once.
    expect(due(apply([bill('e', ELECTRICITY, '2026-12-14')], '2026-12-19'), '2026-12-19')).toBe(BROADBAND)
  })

  it('leaves the pot no longer short, and what it has to spare as it was', () => {
    const before = ELECTRICITY + BROADBAND + 40000
    const read = (moves: BankMove[], pence: number) => bankData(moves, { at: on(TODAY, '09:00'), pence, pots: ['bills'] })
    const pot = (moves: BankMove[], pence: number) => potDetail(applyBank(baselineDocument(), read(moves, pence), TODAY), 'bills', TODAY, '2026-12')!
    const was = pot([], before), now = pot([bill('e', ELECTRICITY, '2026-12-14')], before - ELECTRICITY)
    expect(was.state).not.toBe('short')
    expect(now.state).toBe(was.state)
    expect(now.sum.reduce((sum, part) => sum + part.pence, 0)).toBe(was.sum.reduce((sum, part) => sum + part.pence, 0))
    const home = (moves: BankMove[], pence: number) => householdState(applyBank(baselineDocument(), read(moves, pence), TODAY), TODAY, 'ada').tasks.map(task => task.key)
    expect(home([bill('e', ELECTRICITY, '2026-12-14')], before - ELECTRICITY)).toEqual(home([], before))
  })

  it('takes a small difference as the same bill, at what really left', () => {
    const next = apply([bill('e', ELECTRICITY - 31, '2026-12-14')])
    expect(stateOf(next, 'item-04')).toEqual(['paid', ELECTRICITY - 31])
    expect(asked([bill('e', ELECTRICITY - 31, '2026-12-14')])).toEqual([])
  })

  it('changes no payday move', () => {
    const steps = (document: BudgetDocument) => ['2026-12', '2027-01'].flatMap(month => paydaySteps(monthPaydayPlans(document, month).plans).map(step => [step.key, step.amountPence]))
    expect(steps(apply([bill('e', ELECTRICITY - 31, '2026-12-14')]))).toEqual(steps(baselineDocument()))
  })

  it('settles next month’s when it leaves just before month end, and not this month’s', () => {
    const today = '2026-12-30', moves = [bill('c', COUNCIL, '2026-12-30')], next = apply(moves, today)
    expect(stateOf(next, 'item-03', '2027-01', today)).toEqual(['paid', COUNCIL])
    expect(next.card!.billPayments).toMatchObject([{ itemId: 'item-03', month: '2027-01', date: '2026-12-30', pence: COUNCIL }])
    expect(asked(moves, today)).toEqual([])
  })

  it('takes one that left late as its own month’s', () => {
    const next = apply([bill('late', COUNCIL, '2026-12-09')])
    expect(next.card!.billPayments).toBeUndefined()
    expect(stateOf(next, 'item-03')).toEqual(['paid', COUNCIL])
    expect(stateOf(next, 'item-03', '2027-01')).toEqual(['due', COUNCIL])
  })

  it('still counts one whose date has come as gone, though the bank hasn’t shown it', () => {
    expect(due(apply([], '2026-12-18'), '2026-12-18')).toBe(BROADBAND)
    expect(due(apply([]), TODAY)).toBe(ELECTRICITY + BROADBAND)
  })

  it('leaves other money out, pots that aren’t linked, and a budget with nothing linked alone', () => {
    expect(due(apply([bill('g', 1234, '2026-12-14')]))).toBe(ELECTRICITY + BROADBAND)
    expect(asked([bill('g', 1234, '2026-12-14')])).toEqual([])
    expect(due(apply([bankMove('e', 'groceries', -ELECTRICITY, on('2026-12-14'), { label: 'bill' })]))).toBe(ELECTRICITY + BROADBAND)
    const document = baselineDocument()
    expect(applyBank(document, { links: [], readings: [], moves: [bill('e', ELECTRICITY, '2026-12-14')] }, TODAY)).toBe(document)
  })
})

describe('one payment settles one bill', () => {
  const twins = (day: number) => change('item-07', item => onDay(day)(costing(ELECTRICITY)(item)))

  it('settles two of the same amount once each', () => {
    const document = twins(18)
    expect(due(apply([bill('a', ELECTRICITY, '2026-12-14')], TODAY, document))).toBe(ELECTRICITY)
    expect(due(apply([bill('a', ELECTRICITY, '2026-12-14'), bill('b', ELECTRICITY, '2026-12-14')], TODAY, document))).toBe(0)
    expect(due(apply([bill('a', ELECTRICITY, '2026-12-14'), bill('b', ELECTRICITY, '2026-12-14'), bill('c', ELECTRICITY, '2026-12-15')], TODAY, document))).toBe(0)
  })

  it('takes the one it’s right by, and asks between two it could as well be', () => {
    const near = twins(28)
    expect(stateOf(apply([bill('a', ELECTRICITY, '2026-12-17')], '2026-12-17', near), 'item-04', '2026-12', '2026-12-17')).toEqual(['paid', ELECTRICITY])
    const document = twins(22), moves = [bill('a', ELECTRICITY, '2026-12-14')]
    expect(due(apply(moves, TODAY, document))).toBe(ELECTRICITY * 2)
    expect(asked(moves, TODAY, document)).toEqual(['a'])
    expect(offered(moves, 'a', TODAY, document).slice(0, 2)).toEqual([paid('item-04'), paid('item-07')])
    expect(due(apply(moves, TODAY, say('a', paid('item-07'), document)))).toBe(ELECTRICITY)
    // The second can then only be the other.
    expect(due(apply([...moves, bill('b', ELECTRICITY, '2026-12-15')], TODAY, say('a', paid('item-07'), document)))).toBe(0)
    // Nothing rests on which it was once both dates have come.
    expect(asked(moves, '2026-12-23', document)).toEqual([])
  })

  it('isn’t settled twice by one marked paid by hand', () => {
    const document = recordBillPayment(baselineDocument(), { itemId: 'item-04', month: '2026-12', date: '2026-12-13', pence: 6700, source: { kind: 'pot', potId: 'bills' }, inBalance: true }, new Date(on('2026-12-13')))
    const next = apply([bill('e', 6700, '2026-12-13')], TODAY, document)
    expect(next.card!.billPayments).toEqual(document.card!.billPayments)
    expect(due(next)).toBe(BROADBAND)
    const elsewhere = recordBillPayment(baselineDocument(), { itemId: 'item-04', month: '2026-12', date: '2026-12-13', pence: ELECTRICITY, source: { kind: 'account', accountId: 'joint' }, inBalance: false }, new Date(on('2026-12-13')))
    expect(apply([bill('e', ELECTRICITY, '2026-12-14')], TODAY, elsewhere).card!.billPayments).toEqual(elsewhere.card!.billPayments)
  })

  it('knows one marked paid from the account its pot is now the main balance of, and settles no other with it', () => {
    // Broadband costs the same, and is still to leave on the 22nd.
    for (const source of [{ kind: 'pot', potId: 'bills' }, { kind: 'account', accountId: 'joint' }] as const) {
      const document = recordBillPayment(change('item-07', costing(ELECTRICITY), baselineWithMainPot('bills')), { itemId: 'item-04', month: '2026-12', date: '2026-12-13', pence: ELECTRICITY, source, inBalance: true }, new Date(on('2026-12-13')))
      const moves = [bill('e', ELECTRICITY, '2026-12-13')], next = apply(moves, TODAY, document)
      expect(next.card!.billPayments).toEqual(document.card!.billPayments)
      expect(due(next)).toBe(ELECTRICITY)
      expect(nameMoves(document, bank(moves))).toMatchObject([{ planned: paid('item-04') }])
    }
  })
})

describe('a payment that could be a bill', () => {
  it('paid by hand, is asked about and then settles it, whatever left', () => {
    const today = '2026-12-16', moves = [byHand('h', BROADBAND + 1900, '2026-12-14')]
    expect(due(apply(moves, today), today)).toBe(ELECTRICITY + BROADBAND)
    expect(asked(moves, today)).toEqual(['h'])
    expect(offered(moves, 'h', today)[0]).toEqual(paid('item-07'))
    const next = apply(moves, today, say('h', paid('item-07')))
    expect(due(next, today)).toBe(ELECTRICITY)
    expect(stateOf(next, 'item-07', '2026-12', today)).toEqual(['paid', BROADBAND + 1900])
    expect(asked(moves, today, say('h', paid('item-07')))).toEqual([])
  })

  it('by the bank’s label but for another amount, is asked about only while the bill is due', () => {
    const moves = [bill('b', BROADBAND + 1900, '2026-12-14')]
    expect(due(apply(moves))).toBe(ELECTRICITY + BROADBAND)
    expect(asked(moves)).toEqual(['b'])
    expect(offered(moves, 'b')[0]).toEqual(paid('item-07'))
    expect(due(apply(moves, TODAY, say('b', paid('item-07'))))).toBe(ELECTRICITY)
    expect(asked(moves, '2026-12-22')).toEqual([])
  })

  it('adds up two said to have paid the same one', () => {
    const next = apply([byHand('a', 4000, '2026-12-13'), byHand('b', 5000, '2026-12-14')], TODAY, say('b', paid('item-07'), say('a', paid('item-07'))))
    expect(stateOf(next, 'item-07')).toEqual(['paid', 9000])
  })

  it('reads as the bill it paid, and how far off that was', () => {
    const document = baselineDocument(), data = bank([byHand('h', BROADBAND + 1900, '2026-12-14')]), move = nameMoves(document, data)[0]!
    expect(answerWords(applyBank(document, data, TODAY), move, paid('item-07'), 'ada')).toEqual({ label: 'It paid Broadband', note: '£87.78 planned for 22 December, and this was £19.00 more', done: '£106.78 counted as paying Broadband.' })
  })
})

describe('a bill that came back', () => {
  const left = bill('e', ELECTRICITY, '2026-12-12')
  it('is due again, until it’s taken again', () => {
    expect(due(apply([left, back('r', ELECTRICITY, '2026-12-14')]))).toBe(ELECTRICITY + BROADBAND)
    expect(due(apply([left, back('r', ELECTRICITY, '2026-12-13'), bill('again', ELECTRICITY, '2026-12-15')]))).toBe(BROADBAND)
  })

  it('by hand, is due again until someone says it was something else', () => {
    const today = '2026-12-17', moves = [left, back('r', ELECTRICITY, '2026-12-14', 'person')]
    expect(due(apply(moves, today), today)).toBe(ELECTRICITY + BROADBAND)
    expect(asked(moves, today)).toEqual(['r'])
    expect(offered(moves, 'r', today)).toContainEqual(paid('item-04'))
    expect(due(apply(moves, today, say('r', paid('item-04'))), today)).toBe(ELECTRICITY + BROADBAND)
    expect(due(apply(moves, today, say('r', { kind: 'other' })), today)).toBe(BROADBAND)
  })

  it('in part, is out at the rest', () => {
    const next = apply([left, back('r', 1000, '2026-12-14', 'person')], TODAY, say('r', paid('item-04')))
    expect(stateOf(next, 'item-04')).toEqual(['paid', ELECTRICITY - 1000])
  })
})

describe('a plan edited after the bill left', () => {
  const moves = [bill('e', ELECTRICITY, '2026-12-14')], answered = say('h', paid('item-07')), hand = [byHand('h', 9999, '2026-12-14')]
  it('keeps it paid when the date or the amount moves a little, and asks when it no longer fits', () => {
    expect(due(apply(moves, TODAY, change('item-04', onDay(20))))).toBe(BROADBAND)
    expect(due(apply(moves, TODAY, change('item-04', costing(ELECTRICITY + 200))))).toBe(BROADBAND)
    expect(asked(moves, TODAY, change('item-04', costing(ELECTRICITY + 1500)))).toEqual(['e'])
    expect(asked([bill('e', ELECTRICITY, '2026-12-10')], TODAY, change('item-04', onDay(28), baselineDocument(), '2026-12'))).toEqual(['e'])
  })

  it('takes a payment beside its date this month as this month’s, though last month had it a week before', () => {
    // The 30th until November, and the 8th from December.
    const document = change('item-04', onDay(8), change('item-04', item => ({ ...item, bill: { ...item.bill!, day: 'last' } })), '2026-12'), early = [bill('e', ELECTRICITY, '2026-12-05')]
    expect(stateOf(apply(early, '2026-12-05', document), 'item-04', '2026-12', '2026-12-05')).toEqual(['paid', ELECTRICITY])
    expect(asked(early, '2026-12-05', document)).toEqual([])
    // Nearer to last month's, it could be that one late.
    expect(asked([bill('e', ELECTRICITY, '2026-12-03')], '2026-12-05', document)).toEqual(['e'])
  })

  it('offers no bill that isn’t due soon, unless it’s for the same amount', () => {
    const answers = (pence: number) => offered([byHand('h', pence, '2026-12-14')], 'h', '2026-12-16')
    expect(answers(COUNCIL + 1000)).not.toContainEqual(paid('item-03', '2027-01'))
    expect(answers(COUNCIL)).toContainEqual(paid('item-03', '2027-01'))
    // Nor one whose date has come, already counted as gone.
    expect(answers(BROADBAND + 1900).filter(answer => answer.kind === 'planned')).toEqual([paid('item-07')])
    expect(answers(8065)[0]).toEqual(paid('item-06'))
  })

  it('leaves what someone said standing', () => {
    for (const document of [change('item-07', onDay(28), answered), change('item-07', costing(20000), answered)]) expect(stateOf(apply(hand, TODAY, document), 'item-07')).toEqual(['paid', 9999])
    // A yearly one is the same bill when its month is put right.
    const yearly = say('h', paid('item-09', '2027-01'))
    const moved = change('item-09', item => ({ ...item, bill: { ...item.bill!, month: 12, day: 28 } }), yearly)
    expect(stateOf(apply([byHand('h', 130000, '2026-12-14')], TODAY, moved), 'item-09')).toEqual(['paid', 130000])
  })
})

describe('what is saved', () => {
  const moves = [bill('e', ELECTRICITY - 31, '2026-12-14')], data = bank(moves)
  const keep = (document: BudgetDocument, from: AccountData, left: AccountData) => keepBankRecords(document, from, left, 'ada', new Date(on(TODAY, '10:00')))!

  it('is nothing of the bank’s', () => {
    const document = baselineDocument(), next = apply(moves)
    expect(JSON.stringify(next.card!.billPayments)).toContain(BANK_MARK)
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify({ ...document, card: { ...document.card!, billPayments: next.card!.billPayments } })))).toBeNull()
    expect(withoutBank(document, next)).toStrictEqual(document)
    const marked = recordBillPayment(next, { itemId: 'item-07', month: '2026-12', date: TODAY, pence: BROADBAND, source: { kind: 'pot', potId: 'bills' }, inBalance: true }, new Date(on(TODAY)))
    expect(withoutBank(document, marked).card!.billPayments).toMatchObject([{ itemId: 'item-07' }])
    expect(withoutBank(document, removeBillPayment(next, 'item-04', '2026-12'))).toStrictEqual(document)
  })

  it('keeps that it was paid once the link ends, and only then', () => {
    const document = baselineDocument(), kept = keep(document, data, without(data, ['bills']))
    expect(kept.card!.billPayments).toEqual([{ itemId: 'item-04', month: '2026-12', date: '2026-12-14', pence: ELECTRICITY - 31, source: { kind: 'pot', potId: 'bills' }, inBalance: true, at: on('2026-12-14') }])
    expect(JSON.stringify(kept)).not.toContain(BANK_MARK)
    expect(due(kept)).toBe(BROADBAND)
    expect(stateOf(kept, 'item-04')).toEqual(['paid', ELECTRICITY - 31])
    expect(billsAlreadyOut(kept, 'bills', new Date(on(TODAY)))).toEqual(billsAlreadyOut(apply(moves), 'bills', new Date(on(TODAY))))
    expect(keep(document, data, without(data, ['groceries'])).card!.billPayments).toBeUndefined()
    // The link not ending after all, it's still paid once.
    expect(due(applyBank(kept, data, TODAY))).toBe(BROADBAND)
    expect(keep(kept, data, without(data, ['bills']))).toEqual(kept)
  })
})

describe('any bills, left early or late, twice, returned, edited and answered', () => {
  let seed = 151226
  const random = (below: number) => { seed = seed * 48271 % 2147483647; return Math.floor(seed / 2147483647 * below) }
  const ITEMS = ['item-03', 'item-04', 'item-06', 'item-07', 'item-08']

  it('counts each once, at most one payment to a bill, and saves nothing of its own', () => {
    let early = 0, questions = 0, returned = 0, once = 0
    for (let round = 0; round < 250; round++) {
      let document = baselineDocument()
      for (const itemId of ITEMS) if (!random(3)) document = change(itemId, item => onDay(1 + random(28))(costing([5000, 5100, 8000, 9900, 12000, 17000, 21000][random(7)]!)(item)), document)
      const today = `2026-12-${String(10 + random(21)).padStart(2, '0')}`
      const moves = ['2026-12', '2027-01'].flatMap(month => monthBills(document, month, today).filter(row => ITEMS.includes(row.itemId) && random(3)).flatMap((row): BankMove[] => {
        const at = new Date(Date.parse(on(row.date)) + (random(10) - 8) * 86_400_000).toISOString(), key = `${month}-${row.itemId}`
        if (at.slice(0, 10) > today) return []
        const sent = bankMove(key, 'bills', -row.amountPence + [0, 0, 0, 50, -2500][random(5)]!, at, { label: random(4) ? 'bill' : 'person' }), after = new Date(Date.parse(at) + 86_400_000).toISOString()
        return random(3) || after.slice(0, 10) > today ? [sent] : [sent, bankMove(`${key}-back`, 'bills', -sent.pence, after, { label: random(2) ? 'other' : 'person' })]
      }))
      moves.push(...bankPair('pair', 'bills', 'holidays', 5000, on('2026-12-10')))
      const pence = random(300000), data = bank(moves, today, pence), plain = bank([], today, pence)
      for (const move of movesToExplain(document, data, today, 'both')) {
        questions++
        const answers = answerChoices(move, applyBank(document, data, today), data, today).flatMap(choice => choice.kind === 'answer' ? [choice.answer] : [])
        if (random(2)) document = answerMove(document, move, answers[random(answers.length)]!)
      }
      const next = applyBank(document, data, today), without_ = applyBank(document, plain, today), made = next.card!.billPayments ?? []
      expect([round, potDetail(next, 'bills', today, today.slice(0, 7))!.sum[0]!.pence]).toEqual([round, pence])
      expect(new Set(made.map(row => `${row.itemId}:${row.month}`)).size).toBe(made.length)
      // Money that left for bills is never counted for more than really left.
      const out = moves.filter(row => row.sourcePotId === 'source-bills' && row.pence < 0 && !row.pairId)
      expect(made.length).toBeLessThanOrEqual(out.length)
      expect(made.reduce((sum, row) => sum + row.pence, 0)).toBeLessThanOrEqual(out.reduce((sum, row) => sum - row.pence, 0))
      // What's due is the plan's, less exactly the bills recorded as paid, and nothing else changes.
      const dueIn = (from: BudgetDocument) => ['2026-12', '2027-01'].flatMap(month => monthBills(from, month, today).filter(row => row.state === 'due').map(row => `${row.itemId}:${month} ${row.amountPence}`))
      const settled = new Set(made.map(row => `${row.itemId}:${row.month}`))
      expect([round, dueIn(next)]).toEqual([round, dueIn(without_).filter(row => !settled.has(row.split(' ')[0]!))])
      early += made.length
      // One the bank took early for what the plan has isn't still due as well, and one it sent back is. Bills alike can change places, and money in on payday can be payday's.
      const asking = new Set(movesToExplain(document, data, today, 'both').map(move => move.key)), names = new Map(nameMoves(document, data).map(move => [move.key, move]))
      const all = ['2026-11', '2026-12', '2027-01', '2027-02'].flatMap(month => monthBills(document, month, today))
      for (const row of all.filter(bill => bill.date > today && names.has(`${bill.date.slice(0, 7)}-${bill.itemId}`))) {
        const month = row.date.slice(0, 7), key = `${month}-${row.itemId}`, move = names.get(key)!, was = names.get(`${key}-back`)
        if (move.answer || was?.answer || was?.name === 'payday' || move.moves[0]!.label !== 'bill' || -move.pence !== row.amountPence || all.some(other => other.itemId !== row.itemId && Math.abs(other.amountPence - row.amountPence) <= 500)) continue
        if (was) returned++; else once++
        expect([round, key, settled.has(`${row.itemId}:${month}`), asking.has(key)]).toEqual([round, key, !was, false])
      }
      expect(nameMoves(next, data)).toEqual(nameMoves(document, data))
      expect(withoutBank(document, next)).toStrictEqual(document)
      const left = without(data, ['bills']), kept = keepBankRecords(document, data, left, 'ada', new Date(on(today, '10:00')))!
      expect(JSON.stringify(kept)).not.toContain(BANK_MARK)
      expect([round, dueIn(kept)]).toEqual([round, dueIn(next)])
      expect([round, dueIn(applyBank(kept, data, today))]).toEqual([round, dueIn(next)])
      expect([round, dueIn(applyBank(kept, left, today))]).toEqual([round, dueIn(next)])
    }
    expect([early, questions, once].every(count => count > 10) && returned > 2).toBe(true)
  }, 20_000)
})
