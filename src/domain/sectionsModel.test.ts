import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { billSum } from './billSum'
import { monthSpending } from './cardSpending'
import { SETTLE_PAY_KEY } from './cardStatements'
import { addDays } from './cardTracker'
import { householdState, type HouseholdTask, type TaskKind } from './householdState'
import { monthPaydayPlans } from './monthStages'
import { potBalance } from './potBalances'
import { moneyIn } from './potSum'
import { savePotKind } from './potKinds'
import { amexState, amexStatusLine, billRowText, coverWith, incomeImpact, makeFitTask, planAnswer, planFit, paydayCounts, paydayMonths, paydayState, planState, potLines, sectionTarget, stepsBehind, type SectionTarget } from './sectionsModel'
import { confirmStepsLater, paydaySteps, restoreStepTicks, validTransferTicks } from './transferTicks'
import { colourOf, OTHER_COLOUR, POT_PALETTE, potColours, tintOf } from './potPalette'
import { budgetTransfers, itemPeopleAmounts } from './budgetTransfers'
import { resolveBudget } from './monthlyBudget'
import { planExample } from '../test/planExample'

/** The sections' model (docs/sections-build-plan.md §2), on Ada and Ben's baseline with example figures. */

const base = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const tickMonth = (doc: BudgetDocument, month: string, iso: string, keep: (step: { personId: string }) => boolean = () => true): BudgetDocument => {
  const steps = paydaySteps(monthPaydayPlans(doc, month).plans).filter(keep)
  return { ...doc, ticks: { ...doc.ticks, [month]: { ...doc.ticks?.[month], ...Object.fromEntries(steps.map(step => [step.key, { amountPence: step.amountPence, at: iso }])) } } }
}
const days = (from: string, count: number) => Array.from({ length: count }, (_, index) => addDays(from, index))

describe('§2.1 pots', () => {
  it('answers each kind from the figures it already has', () => {
    const doc = savePotKind(base(), 'emergency', 'saving')
    const lines = potLines(doc, '2026-11', '2026-11-11')
    expect(lines.some(line => line.potId === 'amex-pot')).toBe(false)
    const byId = (id: string) => lines.find(line => line.potId === id)!
    expect(byId('groceries')).toMatchObject({ kind: 'tracked', owner: 'joint', answer: { left: monthSpending(doc, '2026-11', '2026-11-11').rows.find(row => row.key === 'pot:groceries')!.leftPence } })
    expect(byId('bills')).toMatchObject({ kind: 'carry', answer: { spare: potBalance(doc, 'bills', '2026-11-11').freePence, billsDue: potBalance(doc, 'bills', '2026-11-11').billsDuePence } })
    expect(byId('emergency')).toMatchObject({ kind: 'saveup', answer: { inThisMonth: moneyIn(doc, 'emergency', '2026-11', '2026-11-11').plannedPence } })
    expect(byId('ada-spend')).toMatchObject({ kind: 'funded', owner: 'ada', answer: { inThisMonth: moneyIn(doc, 'ada-spend', '2026-11', '2026-11-11').plannedPence } })
    expect(byId('ben-spend').owner).toBe('ben')
  })

  it('gives the weekly figure only to a Tracked pot with spending this month or last (K6, C9)', () => {
    const doc = base()
    expect(potLines(doc, '2026-11', '2026-11-11').find(line => line.potId === 'groceries')!.weekly).toBeGreaterThan(0)
    // Holidays with nothing spent in October or November: no weekly figure, though it has money left.
    doc.card!.transactions = doc.card!.transactions.filter(row => !row.sort?.lines.some(line => line.destination.kind === 'pot' && line.destination.potId === 'holidays'))
    const holidays = potLines(doc, '2026-11', '2026-11-11').find(line => line.potId === 'holidays')!
    expect(holidays.answer.left).toBeGreaterThan(0)
    expect(holidays.weekly).toBeUndefined()
    expect(holidays.tone).toBe('not-started')
  })

  it('names the parts of what Monzo should show, and they always add up (property)', () => {
    const doc = base()
    for (const today of [...days('2026-11-01', 30), ...days('2026-12-01', 31)]) for (const line of potLines(doc, today.slice(0, 7), today)) {
      if (!line.monzo) continue
      expect(Object.values(line.monzo.parts).reduce((total, pence) => total + (pence ?? 0), 0)).toBe(line.monzo.expected)
    }
  })

  it('says whether each pot was checked since the last payday', () => {
    const doc = base()
    // Checked Sat 31 Oct: after November's money landed (Wed 28 Oct), before December's.
    expect(potLines(doc, '2026-11', '2026-11-11').find(line => line.potId === 'groceries')!.checkedSincePayday).toBe(true)
    expect(potLines(doc, '2026-12', '2026-12-10').find(line => line.potId === 'groceries')!.checkedSincePayday).toBe(false)
  })
})

describe('§2.2 the Amex', () => {
  it('has one row per bill in play, each read from the bill’s own sum', () => {
    const doc = base()
    const amex = amexState(doc, '2026-12-10', [])!
    expect(amex.status).toBe('nothing to do')
    // October is from before the Amex pot and still to pay: it settles once, so it has no pot share.
    expect(amex.bills.map(row => [row.month, row.open, !!row.beforePot])).toEqual([['2026-10', false, true], ['2026-11', false, false], ['2026-12', true, false]])
    for (const row of amex.bills.filter(bill => !bill.beforePot)) {
      const bill = billSum(doc, row.key, '2026-12-10')!
      expect(row).toMatchObject({ billPence: bill.billPence, inPot: bill.inPotPence, toMove: bill.toMovePence })
      // Every bill row sums (property): its parts add up to the bill.
      expect(bill.inPotPence + bill.toMovePence + bill.toSortPence + bill.waitingPence + bill.expectingBackPence).toBe(bill.billPence)
    }
    expect(amex.bills[1]!.due).toBe('2026-12-19')
  })

  it('takes its status from the most urgent Amex task', () => {
    const task = { kind: 'pay-bill', title: 'Pay the November bill' } as HouseholdTask
    expect(amexState(base(), '2026-12-10', [{ kind: 'send', title: 'Send' } as HouseholdTask, task])!.status).toBe('Pay the November bill')
  })

  it('keeps a paid bill as its record line for 7 days', () => {
    const doc = base()
    doc.card!.statements['amex:2026-11-24'] = { closeDate: '2026-11-24', ...doc.card!.statements['amex:2026-11-24'], cardId: 'amex', ticks: { [SETTLE_PAY_KEY]: { amountPence: 64923, at: '2026-12-18T09:00:00.000Z' } } }
    expect(amexState(doc, '2026-12-20', [])!.bills.find(row => row.key === 'amex:2026-11-24')).toMatchObject({ paid: '2026-12-18', toMove: 0 })
    expect(amexState(doc, '2026-12-26', [])!.bills.find(row => row.key === 'amex:2026-11-24')).toBeUndefined()
  })

  it('makes To move a task only for a closed bill, in the status 7 days before it’s due (C4)', () => {
    const doc = base()
    // The open bill's To move is a figure, never a task.
    expect(amexState(doc, '2026-11-11', [])!.bills.find(row => !row.beforePot)!.toMove).toBeGreaterThan(0)
    expect(amexState(doc, '2026-11-11', [])!.move).toBeUndefined()
    expect(amexState(doc, '2026-12-10', [])!.move).toMatchObject({ statementKey: 'amex:2026-11-24', due: '2026-12-19', inStatus: false })
    expect(amexState(doc, '2026-12-12', [])!.move).toMatchObject({ inStatus: true })
  })

  it('covers a bill with the float, then the buffer, then says what’s short (F1)', () => {
    const bill = { billPence: 125000, inPotPence: 116000, toMovePence: 0 }
    // §3 example 4: £90.00 the Amex pot floats from December's money.
    expect(coverWith(bill, 41230, undefined)).toEqual({ covered: true, toMovePence: 0, floatPence: 9000, bufferPence: 0, shortPence: 0 })
    // The pot can float £30.00; the checked buffer covers the rest.
    expect(coverWith(bill, 3000, 50000)).toEqual({ covered: true, toMovePence: 0, floatPence: 3000, bufferPence: 6000, shortPence: 0 })
    // Neither can: short.
    expect(coverWith(bill, 0, 606)).toMatchObject({ covered: false, floatPence: 0, bufferPence: 606, shortPence: 8394 })
    // Still to move isn't covered, whatever the float.
    expect(coverWith({ ...bill, toMovePence: 2250 }, 99999, 99999)).toMatchObject({ covered: false, toMovePence: 2250, floatPence: 6750 })
  })

  it('words each bill in play as one row (C5), the same on Home and Spending › Amex', () => {
    expect(billRowText({ key: 'amex:2026-11-24', month: '2026-11', open: false, billPence: 125000, inPot: 125000, toMove: 0, due: '2026-12-19' })).toBe('November · £1,250.00 in the pot')
    expect(billRowText({ key: 'amex:2026-12-24', month: '2026-12', open: true, billPence: 41230, inPot: 34990, toMove: 6240 })).toBe('December · £349.90 in the pot · £62.40 to move')
    expect(billRowText({ key: 'amex:2026-11-24', month: '2026-11', open: false, billPence: 125000, inPot: 125000, toMove: 0, paid: '2026-12-18' })).toBe('November · paid Fri 18 Dec')
    // A bill from before the Amex pot settles once: its total, to pay.
    expect(billRowText({ key: 'amex:2026-10-24', month: '2026-10', open: false, billPence: 4000, inPot: 0, toMove: 0, due: '2026-11-18', beforePot: true })).toBe('October · £40.00 to pay · due Wed 18 Nov')
    expect(amexStatusLine({ status: 'nothing to do' })).toBe('Nothing to do')
    expect(amexStatusLine({ status: 'Pay the November bill' })).toBe('Pay the November bill')
    // Per state: the bills in play, oldest first, a bill paid this week first of all.
    const doc = base()
    expect(amexState(doc, '2026-12-10', [])!.bills.map(billRowText)).toEqual(['October · £646.88 to pay · due Wed 18 Nov', expect.stringMatching(/^November · £[\d,.]+ in the pot/), expect.stringMatching(/^December · £[\d,.]+ in the pot/)])
    doc.card!.statements['amex:2026-11-24'] = { ...doc.card!.statements['amex:2026-11-24']!, cardId: 'amex', ticks: { [SETTLE_PAY_KEY]: { amountPence: billSum(doc, 'amex:2026-11-24', '2026-12-18')!.billPence, at: '2026-12-18T09:00:00.000Z' } } }
    expect(amexState(doc, '2026-12-20', [])!.bills.map(billRowText)[0]).toBe('November · paid Fri 18 Dec')
  })
})

describe('K11 the pot palette', () => {
  it('gives the tracked pots the palette in the plan’s order, then the other pots, never the Amex pot', () => {
    const doc = base()
    const colours = potColours(doc)
    expect(colours.has('amex-pot')).toBe(false)
    // Tracked first (Groceries, Holidays, Emergency), then Bills and the two Spending pots.
    expect([...colours.keys()]).toEqual(['groceries', 'holidays', 'emergency', 'bills', 'ada-spend', 'ben-spend'])
    expect([...colours.values()].slice(0, 5)).toEqual([...POT_PALETTE])
    expect([...colours.values()].slice(5).every(colour => colour === OTHER_COLOUR)).toBe(true)
    // A pot made tracked moves ahead of the others.
    expect([...potColours(savePotKind(doc, 'ada-spend', 'tracked')).keys()].slice(0, 4)).toEqual(['groceries', 'holidays', 'emergency', 'ada-spend'])
    expect(colourOf(colours, { kind: 'account', accountId: 'joint' })).toBe(OTHER_COLOUR)
    expect(colourOf(colours, undefined)).toBe(OTHER_COLOUR)
    expect(tintOf('#2A7F4F')).toBe('#2A7F4F24')
  })
})

describe('§2.3 payday', () => {
  const octoberDone = () => tickMonth(base(), '2026-10', '2026-09-28T09:00:00.000Z')

  it('counts the same on every device', () => {
    const doc = tickMonth(octoberDone(), '2026-11', '2026-10-28T09:00:00.000Z', step => step.personId === 'ben')
    const counts = ['ada', 'ben', 'both'].map(person => paydayCounts(paydayState(doc, '2026-10-29', person)))
    expect(new Set(counts.map(row => JSON.stringify(row))).size).toBe(1)
    expect(counts[0]!.done).toBeGreaterThan(0)
  })

  it('moves on from a month 7 days after the pay landed, and asks once about the steps left (C10)', () => {
    const doc = octoberDone()
    // November's money landed Wed 28 Oct.
    expect(paydayState(doc, '2026-11-03')).toMatchObject({ month: '2026-11' })
    expect(paydayState(doc, '2026-11-03').olderUnticked).toBeUndefined()
    const after = paydayState(doc, '2026-11-04', 'ada')
    expect(after.month).toBe('2026-12')
    expect(after.olderUnticked).toMatchObject({ month: '2026-11', person: 'ada' })
    expect(after.olderUnticked!.steps.length).toBe(after.people.find(row => row.person === 'ada')!.steps.length)
  })

  it('is behind at 7 days, or once the next month’s pay has landed, whichever is first', () => {
    expect(stepsBehind('2026-10-28', undefined, '2026-11-03')).toBe(false)
    expect(stepsBehind('2026-10-28', undefined, '2026-11-04')).toBe(true)
    expect(stepsBehind('2026-10-28', '2026-11-02', '2026-11-02')).toBe(true)
    expect(stepsBehind('2026-10-28', '2026-11-02', '2026-11-01')).toBe(false)
    expect(stepsBehind(undefined, undefined, '2026-12-01')).toBe(false)
  })

  it('turns steps 7 days behind into one question each, never a second send (C10)', () => {
    const doc = octoberDone()
    const keys = (day: string, person = 'both') => householdState(doc, day, person).tasks.map(task => task.key).filter(key => /^(send|joint|went):/.test(key)).sort()
    // Six days after November's pay landed (Wed 28 Oct), the sends are still sends.
    expect(keys('2026-11-03')).toEqual(['send:2026-11:ada', 'send:2026-11:ben'])
    // Seven days after: asked once, for each person and for the joint moves.
    expect(keys('2026-11-04')).toEqual(['went:2026-11:ada', 'went:2026-11:ben', 'went:2026-11:household'])
    const ada = householdState(doc, '2026-11-04', 'ada').tasks.find(task => task.key === 'went:2026-11:ada')!
    expect(ada).toMatchObject({ kind: 'did-these-go', title: 'Did these go?', owner: { kind: 'person', personId: 'ada' }, action: 'All went', target: { view: 'payday', month: '2026-11', person: 'ada' } })
    expect(ada.meta).toMatch(/^5 of your November steps aren’t ticked · /)
    expect(ada.went!.steps).toHaveLength(paydayMonths(doc, '2026-11-04').older.find(row => row.person === 'ada')!.steps.length)
    expect(sectionTarget(ada, '2026-11')).toEqual({ flow: 'payday', month: '2026-11', person: 'ada' })
    // Once December's pay has landed (Fri 27 Nov, Mon 30 Nov): December's sends, November's question, never two sends.
    expect(keys('2026-11-30')).toEqual(['send:2026-12:ada', 'send:2026-12:ben', 'went:2026-11:ada', 'went:2026-11:ben', 'went:2026-11:household'])
    expect(paydayState(doc, '2026-11-30').month).toBe('2026-12')
  })

  it('asks only about the month just before the live one', () => {
    // Nothing ticked in October either: only November is asked about.
    expect(paydayMonths(base(), '2026-11-04').older.map(row => row.month)).toEqual(['2026-11', '2026-11', '2026-11'])
  })

  it('keeps the joint moves’ month live until they’re behind, after both people have sent', () => {
    const doc = tickMonth(octoberDone(), '2026-11', '2026-10-28T09:00:00.000Z', step => step.personId !== 'household')
    expect(paydayState(doc, '2026-11-03').month).toBe('2026-11')
    expect(householdState(doc, '2026-11-03').tasks.map(task => task.key)).toContain('joint:2026-11')
    expect(paydayMonths(doc, '2026-11-04').older.map(row => row.person)).toEqual(['household'])
  })

  it('Both went ticks every open step as confirmed later, by whoever answered, and Undo puts them back', () => {
    const doc = octoberDone()
    const task = householdState(doc, '2026-11-04', 'ben').tasks.find(row => row.key === 'went:2026-11:ben')!
    const answered = confirmStepsLater(doc, '2026-11', task.went!.steps, 'ben', new Date('2026-11-04T08:00:00Z'))
    expect(validTransferTicks(answered.ticks)).toBe(true)
    const ben = paydayMonths(answered, '2026-11-04')
    expect(ben.older.map(row => row.person)).toEqual(['ada', 'household'])
    const steps = paydayState(answered, '2026-11-04').olderUnticked ? answered.ticks!['2026-11']! : {}
    expect(Object.values(steps).every(tick => tick.confirmedLater && tick.by === 'ben')).toBe(true)
    expect(householdState(answered, '2026-11-04', 'ben').tasks.some(row => row.key === 'went:2026-11:ben')).toBe(false)
    expect(restoreStepTicks(answered, '2026-11', doc.ticks?.['2026-11'], task.went!.steps.map(step => step.key)).ticks?.['2026-11']).toBeUndefined()
    expect(validTransferTicks({ '2026-11': { 'ben:fund:joint': { amountPence: 1, at: 'x', confirmedLater: 'yes' } } })).toBe(false)
  })

  it('has the joint moves ready once what they wait on is sent', () => {
    let doc = octoberDone()
    expect(paydayState(doc, '2026-10-29').joint.ready).toBe(false)
    doc = tickMonth(doc, '2026-11', '2026-10-28T09:00:00.000Z', step => step.personId !== 'household')
    expect(paydayState(doc, '2026-10-29').joint.ready).toBe(true)
  })
})

describe('§2.4 plan', () => {
  const fitting = () => {
    const doc = base()
    for (const source of doc.budget.incomeSources) source.baseAmountPence += 100000
    return doc
  }

  it('says whether the month fits, per person', () => {
    const over = planState(base(), '2026-12', '2026-12-02')
    expect(over).toMatchObject({ fits: false, spare: 0 })
    expect(over.over).toBe(-over.perPerson.reduce((total, row) => total + row.spare, 0))
    const fits = planState(fitting(), '2026-12', '2026-12-02')
    expect(fits.fits).toBe(true)
    expect(fits.spare).toBe(fits.perPerson.reduce((total, row) => total + row.spare, 0))
  })

  it('has each person’s spare plus what they’ve planned equal their pay (property)', () => {
    for (const doc of [base(), fitting()]) for (const month of ['2026-10', '2026-11', '2026-12', '2027-03']) {
      for (const row of planState(doc, month, '2026-12-02').perPerson) expect(row.spare + row.planned).toBe(row.pay)
    }
  })

  it('asks to make a month fit 7 days before its first pay lands, only when it’s over (C12)', () => {
    const plan = planState(base(), '2027-01', '2026-12-02')
    expect(plan.nextPayLands).toBe('2026-12-24')
    expect(makeFitTask(plan, '2026-12-02')).toMatchObject({ month: '2027-01', availableFrom: '2026-12-17', due: '2026-12-24', inStatus: false })
    expect(makeFitTask(plan, '2026-12-17')!.inStatus).toBe(true)
    expect(makeFitTask(plan, '2026-12-25')).toBeUndefined()
    expect(makeFitTask(planState(fitting(), '2027-01', '2026-12-02'), '2026-12-20')).toBeUndefined()
    expect(planState(base(), '2027-01', '2026-12-18').anythingNewDue).toBe(true)
    expect(planState(base(), '2027-01', '2026-12-02').anythingNewDue).toBe(false)
  })

  it('answers per person, in Home’s Plan row’s words, your own first (§1.6 row 2, §3 example 8)', () => {
    const doc = planExample()
    const name = (id: string) => doc.household.adults.find(adult => adult.id === id)!.name
    const fit = planFit(doc, '2027-01')
    expect(fit.perPerson.map(row => row.spare)).toEqual([911, 689])
    expect(planAnswer(fit, name)).toEqual({ headline: 'January fits · £16.00 to spare', people: 'Ben £9.11 · Ada £6.89 to spare' })
    expect(planAnswer(fit, name, 'ada').people).toBe('Ada £6.89 · Ben £9.11 to spare')
    // January adds Groceries +£30.00, Gym £36.00 and Photo album £68.00: £118.00 more than your pay, each person over by their share.
    const january = doc.budget.snapshots['2027-01']!.items
    const groceries = january.find(row => row.id === 'groceries')!
    Object.assign(groceries, { entryAmountPence: 314500, amountPence: 314500 })
    january.push({ ...groceries, id: 'gym', name: 'Gym', entryAmountPence: 3600, amountPence: 3600 }, { ...groceries, id: 'album', name: 'Photo album', entryAmountPence: 6800, amountPence: 6800 })
    const over = planFit(doc, '2027-01')
    // The penny split by item puts Ben at £67.22 where §3's illustrative figure says £67.21.
    expect(planAnswer(over, name)).toEqual({ headline: 'January is £118.00 more than your pay', people: 'Ben £67.22 over · Ada £50.78 over' })
    expect(planAnswer({ ...over, perPerson: [{ ...over.perPerson[0]!, spare: -500 }, { ...over.perPerson[1]!, spare: 300 }] }, name).people).toBe('Ben £5.00 over · Ada £3.00 to spare')
  })

  it('re-splits the joint items on an income change, and shows each person’s spare after (§3 example 10)', () => {
    const doc = planExample()
    const impact = incomeImpact(doc, '2027-02', 'ben-pay', 465000)
    expect(impact.before).toMatchObject({ fits: true, spare: 1600 })
    expect(impact.after).toMatchObject({ fits: true, spare: 16600 })
    expect(impact.after.perPerson.map(row => [row.person, row.spare])).toEqual([['ben', 10915], ['ada', 5685]])
    expect(impact.joint.totalPence).toBe(623000)
    const ben = impact.joint.people.find(row => row.person === 'ben')!
    expect([ben.beforeShare.toFixed(4), ben.afterShare.toFixed(4), ben.afterPence - ben.beforePence]).toEqual(['0.5696', '0.5776', 4996])
    // The change is from February on: January stays as it was.
    expect(planFit(doc, '2027-01').spare).toBe(1600)
  })

  it('has the Destination columns add up to what each person sends, and with their spare to their pay (§1.6 row 6)', () => {
    for (const [doc, month] of [[planExample(), '2027-01'], [base(), '2026-12'], [base(), '2027-01']] as const) {
      const transfers = budgetTransfers(doc.budget, doc.household.adults.map(adult => adult.id), month, resolveBudget(doc.budget, month).items)
      const columns = itemPeopleAmounts(transfers)
      planFit(doc, month).perPerson.forEach((row, index) => {
        const sent = [...columns.values()].reduce((total, amounts) => total + amounts[index]!, 0)
        expect(sent).toBe(row.planned)
        expect(sent + row.spare).toBe(row.pay)
      })
    }
  })

  it('is on householdState, for the month Home’s Plan row shows', () => {
    const state = householdState(base(), '2026-11-11', 'ben')
    expect(state.plan.month).toBe('2026-11')
    expect(state.pots.length).toBeGreaterThan(0)
    expect(state.payday.month).toBeDefined()
  })
})

describe('§2.6 targets name the step (K12)', () => {
  const task = (kind: TaskKind, extra: Partial<HouseholdTask> = {}): HouseholdTask => ({ key: kind, kind, owner: { kind: 'either' }, title: '', meta: '', action: '', next: '', target: { view: 'month', month: '2026-12' }, ...extra })
  const bill = { view: 'spending' as const, section: 'statements' as const, statementKey: 'amex:2026-11-24' }
  const table: Array<[HouseholdTask, SectionTarget]> = [
    [task('review', { title: 'Review today’s transactions', meta: '15 new · 4 to sort, 11 to check' }), { view: 'review', step: 'sort' }],
    [task('review', { title: 'Check 2 refunds', meta: '2 to check' }), { view: 'review', step: 'placed' }],
    [task('review', { title: 'Move £186.40 into the Amex pot' }), { view: 'review', step: 'move' }],
    [task('bring-in'), { view: 'review', step: 'placed', bringIn: true }],
    [task('questions', { owner: { kind: 'person', personId: 'ada' } }), { view: 'questions', person: 'ada' }],
    [task('discuss', { key: 'discuss:x' }), { view: 'talk-through', key: 'x' }],
    [task('final-export', { target: bill }), { view: 'bill', key: 'amex:2026-11-24' }],
    [task('pay-bill', { target: bill }), { view: 'bill', key: 'amex:2026-11-24', step: 'pay' }],
    [task('amex-gap'), { view: 'move' }],
    [task('buffer-short', { target: { view: 'month', month: '2026-12', potId: 'groceries' } }), { view: 'spending', pot: 'groceries' }],
    [task('plan', { target: { view: 'plan', month: '2027-01' } }), { view: 'plan', month: '2027-01' }],
    [task('check-plan', { target: { view: 'plan', month: '2027-01' } }), { view: 'plan', month: '2027-01' }],
    [task('set-pay-dates'), { view: 'plan', month: '2026-12', income: true }],
    [task('send', { key: 'send:2027-01:ben' }), { flow: 'payday', month: '2027-01', person: 'ben' }],
    [task('joint-moves', { key: 'joint:2027-01' }), { flow: 'payday', month: '2027-01' }],
    [task('check-pots'), { flow: 'check' }],
    [task('close', { key: 'close:2026-11' }), { flow: 'close', month: '2026-11' }],
    [task('renewal', { target: { view: 'renewal', itemId: 'i', date: '2026-12-06' } }), { view: 'renewal', itemId: 'i', date: '2026-12-06' }],
    [task('review-accounts'), { view: 'settings', section: 'accounts' }],
  ]

  it.each(table)('$kind lands on its step', (row, expected) => {
    expect(sectionTarget(row, '2026-12')).toEqual(expected)
  })

  it('covers every task kind', () => {
    const kinds: TaskKind[] = ['plan', 'review', 'bring-in', 'questions', 'discuss', 'final-export', 'pay-bill', 'amex-gap', 'buffer-short', 'check-plan', 'set-pay-dates', 'send', 'joint-moves', 'check-pots', 'close', 'renewal', 'review-accounts']
    expect(new Set(table.map(([row]) => row.kind))).toEqual(new Set(kinds))
  })
})
