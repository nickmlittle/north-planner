import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { homeFocus, type HomeFocus } from './homeFocus'
import { homeSections, paceWords } from './homeSections'
import { householdState, type HouseholdState, type HouseholdTask, type Owner, type SpendingPot, type TaskKind } from './householdState'
import { setMonths } from '../test/months'

const TODAY = '2026-11-10'
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const focus = (rest: HouseholdTask[] = [], plan?: string): HomeFocus => ({ lead: { kind: 'quiet' }, rest, ...plan ? { plan } : {} })
const task = (kind: TaskKind, owner: Owner = { kind: 'either' }, due?: string): HouseholdTask =>
  ({ key: kind, kind, owner, title: `Do ${kind}`, meta: '', action: 'Open', next: '', target: { view: 'plan' }, ...due ? { due } : {} })

/** Nothing wrong: no tasks, the plan fits, spending is in, every bills pot is covered and every pot on track. */
function calm(document = seed(), person = 'ada') {
  const state = householdState(document, TODAY, person)
  state.tasks.length = 0
  Object.assign(state.plan, { fits: true })
  if (state.spending) {
    state.spending.fresh.stale = false
    for (const group of state.spending.groups) for (const pot of group.pots) pot.tone = 'on-track'
  }
  for (const line of state.pots) line.answer.spare = 1000
  return state
}
const billsOf = (state: HouseholdState, potId: string) => state.pots.find(line => line.potId === potId)!
const sectionsOf = (state: HouseholdState, document = seed(), person = 'ada', given = focus()) => homeSections(state, document, given, TODAY, person)

describe('homeSections', () => {
  it('lists the household, then you', () => {
    expect(sectionsOf(calm()).map(section => [section.side, section.title])).toEqual([['household', 'Household'], ['ada', 'Yours']])
  })

  it('leaves the pay question to the card: on pay day Yours is not Needs attention for it', () => {
    const state = calm()
    state.tasks.push({ ...task('confirm-pay', { kind: 'person', personId: 'ada' }, TODAY), title: 'Is Ada’s pay in?' })
    const sections = sectionsOf(state, seed(), 'ada', focus([state.tasks[0]!]))
    const yours = sections.find(section => section.side === 'ada')!
    expect(yours.status).toBe('on-track')
    expect(sections.flatMap(section => section.reasons).join(' ')).not.toMatch(/pay in/)
    state.tasks[0]!.due = '2026-11-08'
    expect(sectionsOf(state, seed(), 'ada', focus([state.tasks[0]!])).find(section => section.side === 'ada')!.status).toBe('on-track')
  })

  it('names each adult on a shared device', () => {
    expect(sectionsOf(calm(seed(), 'both'), seed(), 'both').map(section => section.title)).toEqual(['Household', 'Ada', 'Ben'])
  })

  it('says why a short joint bills pot needs attention, and leaves you on track', () => {
    const state = calm()
    billsOf(state, 'bills').answer.spare = -4500
    const [household, yours] = sectionsOf(state)
    expect(household!.status).toBe('attention')
    expect(household!.reasons).toContain('Bills is £45 short.')
    expect(household!.pots[0]).toMatchObject({ potId: 'bills', kind: 'bills', attention: true })
    expect(yours!.status).toBe('on-track')
    expect(yours!.reasons).toEqual(['Spending is on pace.'])
  })

  it('names a pot over plan, and one running ahead by how much', () => {
    const state = calm()
    const groceries = state.spending!.groups.flatMap(group => group.pots).find(pot => pot.potId === 'groceries')!
    Object.assign(groceries, { tone: 'over', figure: { pence: 1200, kind: 'over' } })
    expect(sectionsOf(state)[0]!.reasons).toContain('Groceries is £12 over plan.')
    Object.assign(groceries, { tone: 'ahead', paceBasis: 'pace', figure: { pence: 18000, kind: 'left' }, plannedPence: 30000, markerShare: 8 / 31 })
    const household = sectionsOf(state)[0]!
    expect(household.status).toBe('attention')
    expect(household.reasons).toContain('Groceries is £42 faster than an even pace.')
    expect(household.pots.find(row => row.potId === 'groceries')!.attention).toBe(true)
  })

  it('is not up to date while card spending is missing, with no pace on any pot', () => {
    const state = calm()
    state.spending!.fresh.stale = true
    state.spending!.fresh.through = '2026-11-08'
    for (const group of state.spending!.groups) for (const pot of group.pots) pot.tone = 'stale'
    const sections = sectionsOf(state)
    expect(sections.map(section => section.status)).toEqual(['stale', 'stale'])
    expect(sections[0]!.reasons).toEqual(['No Amex spending since 8 November.'])
    expect(sections[0]!.note).toBe('Pots may be lower.')
    expect(sections.flatMap(section => section.pots).every(row => row.kind !== 'tracked' || row.pace === undefined)).toBe(true)
  })

  it('needs a balance when a bills pot has never been checked', () => {
    const state = calm()
    state.spending!.groups = []
    billsOf(state, 'bills').answer.spare = undefined
    const household = sectionsOf(state)[0]!
    expect(household.status).toBe('unchecked')
    expect(household.reasons).toContain('Bills needs its balance checked.')
    expect(household.pots.every(row => row.kind === 'bills')).toBe(true)
  })

  it('needs attention for a task overdue or due within 3 days, and not a later one', () => {
    const state = calm()
    state.tasks.push(task('pay-bill', { kind: 'either' }, '2026-11-13'))
    expect(sectionsOf(state)[0]).toMatchObject({ status: 'attention', reasons: ['Due Friday: Do pay-bill.'] })
    state.tasks[0]!.due = '2026-11-09'
    expect(sectionsOf(state)[0]!.reasons).toEqual(['Overdue: Do pay-bill.'])
    state.tasks[0]!.due = '2026-11-14'
    expect(sectionsOf(state)[0]!.status).toBe('on-track')
  })

  it('holds a plan over your pay against the household only', () => {
    const state = calm()
    Object.assign(state.plan, { fits: false, over: 14187, month: '2026-11' })
    const [household, yours] = sectionsOf(state, seed(), 'ada', focus([], 'Make November fit'))
    expect(household).toMatchObject({ status: 'attention', reasons: ['November is £141.87 more than your pay.'], planLink: 'Make November fit' })
    expect(yours!.status).toBe('on-track')
    expect(yours!.planLink).toBeUndefined()
  })

  it('says a plan over your pay once, even with its task due', () => {
    const state = calm()
    Object.assign(state.plan, { fits: false, over: 14187, month: '2026-11' })
    state.tasks.push(task('make-fit', { kind: 'either' }, '2026-11-12'))
    expect(sectionsOf(state)[0]).toMatchObject({ status: 'attention', reasons: ['November is £141.87 more than your pay.'] })
  })

  it('gives each adult their own pots on a shared device, and every pot one section', () => {
    const state = calm(seed(), 'both')
    const sections = sectionsOf(state, seed(), 'both')
    const ids = sections.map(section => section.pots.map(row => row.potId))
    expect(ids[1]).toEqual(['ada-spend'])
    expect(ids[2]).toEqual(['ben-spend'])
    const all = [...state.spending!.groups.flatMap(group => group.pots.map(pot => pot.potId)), ...state.pots.filter(line => line.kind === 'carry').map(line => line.potId)]
    expect(ids.flat().sort()).toEqual(all.sort())
    expect(new Set(all).size).toBe(all.length)
  })

  it('says a stale pot over plan is over by at least that much', () => {
    const state = calm()
    state.spending!.fresh.stale = true
    const groceries = state.spending!.groups.flatMap(group => group.pots).find(pot => pot.potId === 'groceries')!
    Object.assign(groceries, { tone: 'over', figure: { pence: 1200, kind: 'over' } })
    expect(sectionsOf(state)[0]!.reasons).toContain('Groceries is at least £12 over plan.')
  })

  it('splits the other tasks by side, in order, without the lead', () => {
    const state = calm()
    state.tasks.push(task('upload'), task('questions', { kind: 'person', personId: 'ada' }), task('discuss'), task('check-pots', { kind: 'person', personId: 'ada' }), task('set-pay-dates'))
    const given = homeFocus(state, seed(), TODAY, 'ada')
    expect(given.lead).toMatchObject({ kind: 'task', task: { kind: 'upload' } })
    const [household, yours] = sectionsOf(state, seed(), 'ada', given)
    expect(household!.tasks.map(row => row.kind)).toEqual(['discuss', 'set-pay-dates'])
    expect(yours!.tasks.map(row => row.kind)).toEqual(['questions', 'check-pots'])
  })

  it('puts a pot with no owner under the household, marked unowned', () => {
    const document = seed()
    document.budget.accounts.find(account => account.id === 'saving')!.ownerPersonIds = []
    const household = sectionsOf(calm(document), document)[0]!
    expect(household.pots.map(row => row.potId)).toContain('emergency')
    expect(household.unowned).toBe(true)
    expect(sectionsOf(calm())[0]!.unowned).toBe(false)
  })

  it('gives a one-adult household with no joint account everything, as one section', () => {
    const document = seed()
    document.household.adults = document.household.adults.filter(adult => adult.id === 'ada')
    for (const account of document.budget.accounts) account.ownerPersonIds = ['ada']
    const state = calm(document)
    state.tasks.push(task('review-accounts'))
    Object.assign(state.plan, { fits: false, over: 100, month: '2026-11' })
    const sections = sectionsOf(state, document, 'ada', focus(state.tasks, 'Make November fit'))
    expect(sections.map(section => section.title)).toEqual(['Yours'])
    expect(sections[0]).toMatchObject({ status: 'attention', planLink: 'Make November fit', tasks: [{ kind: 'review-accounts' }] })
  })

  it('leaves out a section with nothing in it', () => {
    const state = calm()
    state.spending!.groups = state.spending!.groups.filter(group => group.key !== 'ada')
    state.pots.splice(0, state.pots.length, ...state.pots.filter(line => line.potId !== 'ada-spend'))
    expect(sectionsOf(state).map(section => section.title)).toEqual(['Household'])
  })
})

describe('what each adult owes for the Amex', () => {
  const DAY = '2026-12-09'
  /** Ben has £58.20 to send and Ada nothing. */
  const at = (person: string, change: (state: HouseholdState) => void = () => {}, document = seed()) => {
    const state = calm(document, person)
    change(state)
    return homeSections(state, document, focus(), DAY, person)
  }
  const without = (side: string) => (state: HouseholdState) => {
    state.spending!.groups = state.spending!.groups.filter(group => group.key !== side)
    state.pots.splice(0, state.pots.length, ...state.pots.filter(line => line.potId !== `${side}-spend`))
  }

  it('is on your section, and never on the household’s', () => {
    const [household, yours] = at('ben')
    expect(household!.owes).toBeUndefined()
    expect(yours!.owes).toMatchObject({ sendPence: 5820, backPence: 0, accountId: 'joint', unsorted: 4, soFar: true })
    expect(at('ada')[1]!.owes).toMatchObject({ sendPence: 0, unsorted: 4, soFar: true })
  })

  it('gives each adult their own on a shared device', () => {
    expect(at('both').map(section => [section.side, section.owes?.sendPence])).toEqual([['household', undefined], ['ada', 0], ['ben', 5820]])
  })

  it('is only so far when card spending is missing', () => {
    const document = seed()
    document.card!.transactions = document.card!.transactions.filter(row => row.sort || row.kind === 'payment')
    expect(at('ada', () => {}, document)[1]!.owes).toMatchObject({ unsorted: 0, soFar: false })
    expect(at('ada', state => { state.spending!.fresh.stale = true }, document)[1]!.owes).toMatchObject({ unsorted: 0, soFar: true })
  })

  it('is only so far with an upload due and nothing planned yet', () => {
    const document = seed()
    setMonths(document.budget, {})
    document.card!.transactions = document.card!.transactions.filter(row => row.sort || row.kind === 'payment')
    document.card!.pots['ada-spend'] = { kind: 'carries-over', checkedBalance: { pence: 100000, at: `${DAY}T08:00:00.000Z` } }
    const read = () => {
      const state = householdState(document, DAY, 'ada')
      expect(state.spending).toBeUndefined()
      return homeSections(state, document, focus(), DAY, 'ada').find(section => section.side === 'ada')!
    }
    // The section's own status still says nothing of it.
    expect(read()).toMatchObject({ status: 'on-track', owes: { sendPence: 0, unsorted: 0, soFar: true } })
    document.card!.upToDate = { amex: `${DAY}T09:00:00.000Z` }
    expect(read().owes).toMatchObject({ unsorted: 0, soFar: false })
  })

  it('makes a section of its own only when something is to send or come back', () => {
    const sections = at('ben', without('ben'))
    expect(sections.map(section => section.side)).toEqual(['household', 'ben'])
    expect(sections[1]).toMatchObject({ title: 'Yours', pots: [], reasons: [], owes: { sendPence: 5820 } })
    expect(sections[1]!.status).toBeUndefined()
    expect(at('ada', without('ada')).map(section => section.side)).toEqual(['household'])
    const refunded = seed()
    refunded.card!.transactions.push({ ...refunded.card!.transactions.at(-1)!, id: 'back', amountPence: -1250, kind: 'refund', sort: { lines: [{ amountPence: -1250, destination: { kind: 'pot', potId: 'ada-spend' } }], by: 'person', at: '2026-11-09T19:30:00.000Z' } })
    expect(at('ada', without('ada'), refunded)[1]).toMatchObject({ side: 'ada', owes: { sendPence: 0, backPence: 1250 } })
  })

  it('leaves the status and its reasons alone', () => {
    const plain = seed()
    delete plain.card!.cards[0]!.setAside
    const state = calm(seed(), 'ben')
    const said = (document: BudgetDocument) => homeSections(state, document, focus(), DAY, 'ben').map(({ side, status, reasons }) => ({ side, status, reasons }))
    expect(homeSections(state, plain, focus(), DAY, 'ben')[1]!.owes).toBeUndefined()
    expect(said(seed())).toEqual(said(plain))
  })
})

describe('what a section says about the whole Home', () => {
  const real = (document: ReturnType<typeof seed>, today: string) => {
    const state = householdState(document, today, 'ada')
    return homeSections(state, document, homeFocus(state, document, today, 'ada'), today, 'ada')
  }

  it('holds both the plan over pay and the missing spending against the household', () => {
    const household = real(seed(), '2026-11-17')[0]!
    expect(household.reasons).toContain('November is £1,141.87 more than your pay.')
    expect(household.reasons).toContain('No Amex spending since 8 November.')
  })

  it('claims nothing is on track when there is nothing planned', () => {
    expect(real(newBudgetDocument(), '2026-11-11')).toEqual([])
  })
})

describe('paceWords', () => {
  const pot = (over: Partial<SpendingPot>): SpendingPot => ({ potId: 'p', name: 'Groceries', figure: { pence: 23600, kind: 'left' }, spentPence: 6400, plannedPence: 30000, markerShare: 8 / 31, tone: 'on-track', guidance: '', stateText: '', showMarker: true, ...over })

  it('spreads what is left over the days left, today included', () => {
    expect(paceWords(pot({}), '2026-12', '2026-12-08')).toBe('about £9 a day')
  })

  it('says how far ahead of an even pace a pot is', () => {
    expect(paceWords(pot({ tone: 'ahead', figure: { pence: 18000, kind: 'left' } }), '2026-12', '2026-12-08')).toBe('£42 faster than an even pace')
  })

  it('says how far a pot is heading over plan when it is judged on the estimate', () => {
    expect(paceWords(pot({ tone: 'ahead', paceBasis: 'estimate', aheadPence: 6700, figure: { pence: 18000, kind: 'left' } }), '2026-12', '2026-12-08')).toBe('heading about £67 over')
    expect(paceWords(pot({ tone: 'ahead', paceBasis: 'estimate', aheadPence: 6700, figure: { pence: 18000, kind: 'over' } }), '2026-12', '2026-12-08')).toBeUndefined()
  })

  it('says nothing when there is nothing sound to say', () => {
    expect(paceWords(pot({ figure: { pence: 2300, kind: 'left' } }), '2026-12', '2026-12-08')).toBeUndefined()
    expect(paceWords(pot({ figure: { pence: 2400, kind: 'left' } }), '2026-12', '2026-12-08')).toBe('about £1 a day')
    expect(paceWords(pot({ tone: 'stale' }), '2026-12', '2026-12-08')).toBeUndefined()
    expect(paceWords(pot({ tone: 'over', figure: { pence: 100, kind: 'over' } }), '2026-12', '2026-12-08')).toBeUndefined()
    expect(paceWords(pot({ tone: 'ahead', figure: { pence: 25000, kind: 'left' } }), '2026-12', '2026-12-08')).toBeUndefined()
    expect(paceWords(pot({ figure: { pence: 30000, kind: 'overlap' } }), '2027-01', '2026-12-28')).toBeUndefined()
  })
})
