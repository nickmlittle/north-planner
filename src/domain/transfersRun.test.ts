import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { monthPaydayPlans } from './monthStages'
import { confirmPay } from './payConfirmation'
import { canSend, fundedWords, jointWaitWords, madeWords, monthMoves, purposeOf, resumeAt, tickShown, tickSteps, transfersEnd, undoSteps, type TransfersEnd } from './transfersRun'
import { alreadyCovered, leftOf, movesLeft } from './paydayFlow'
import { paydaySteps, setStepTick } from './transferTicks'
import { editEveryMonth } from '../test/months'

const MONTH = '2027-01'
const TODAY = '2026-12-23'
const seed = () => ({ ...decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!, payDates: { [MONTH]: { ada: '2026-12-23', ben: '2026-12-24' } } }) as BudgetDocument
const confirmed = () => ['ada', 'ben'].reduce((next, id) => confirmPay(next, MONTH, id, new Date('2026-12-23T09:00:00Z'), id), seed())
const all = paydaySteps(monthPaydayPlans(seed(), MONTH).plans)
const amountOf = (id: string) => all.find(step => step.key === id)!.amountPence
const ticked = (document: BudgetDocument, ids: string[], by = 'ada') => ids.reduce((next, id) => setStepTick(next, MONTH, id, amountOf(id), new Date('2026-12-23T10:00:00Z'), by), document)
const of = (personId: string) => all.filter(step => step.personId === personId).map(step => step.key)
const run = (document: BudgetDocument, personId = 'ada', today = TODAY) => monthMoves(document, MONTH, personId, today)

it('lists your moves, the waiting one last, and the joint ones', () => {
  expect(run(seed()).yours.map(step => step.id)).toEqual(['ada:fund:joint', 'ada:fund:saving', 'ada:fund:ada', 'ada:fund:ben', 'ada:move:ada-spend'])
  expect(run(seed()).joint.map(step => step.id)).toEqual(of('household'))
})

it('resumes at the next step to make, then a waiting one, then nowhere', () => {
  expect(resumeAt(run(ticked(seed(), ['ada:fund:joint'])).yours)).toBe('ada:fund:saving')
  expect(resumeAt(run(ticked(seed(), of('ada').filter(id => id !== 'ada:move:ada-spend'))).yours)).toBe('ada:move:ada-spend')
  expect(resumeAt(run(ticked(seed(), of('ada'))).yours)).toBeUndefined()
})

it('adds up what is left, counting only the difference on a changed step', () => {
  expect(leftOf(run(seed()).yours)).toEqual({ count: 5, pence: 556508 })
  const changed = setStepTick(seed(), MONTH, 'ada:fund:joint', 200000, new Date('2026-12-23T10:00:00Z'), 'ada')
  expect(leftOf(run(changed).yours)).toEqual({ count: 5, pence: 356508 })
})

it('says what a move is for', () => {
  const purpose = (document: BudgetDocument, id: string) => purposeOf(document, MONTH, [...run(document).yours, ...run(document).joint].find(step => step.id === id)!)
  expect(purpose(seed(), 'ada:fund:joint')).toEqual({ kind: 'share' })
  expect(purpose(seed(), 'ada:move:ada-spend')).toEqual({ kind: 'items', names: ['Charity', 'Road tax', 'Parking', 'Subscriptions'] })
  // A joint move has a share from each of you: every item is named once.
  const bills = purpose(seed(), 'household:move:bills')
  expect(bills?.kind).toBe('items')
  const names = bills?.kind === 'items' ? bills.names : []
  expect(names.length).toBeGreaterThan(1)
  expect(new Set(names).size).toBe(names.length)
})

it('says nothing when the only item is named after where it goes', () => {
  const document = seed()
  editEveryMonth(document.budget, items => { for (const item of items) if (item.destination.kind === 'pot' && item.destination.potId === 'ada-spend') item.name = 'Spending' })
  expect(purposeOf(document, MONTH, run(document).yours.at(-1)!)).toBeUndefined()
})

it('says how the end stands', () => {
  const end = (document: BudgetDocument) => transfersEnd(document, MONTH, 'ada', TODAY)
  expect(end(confirmed())).toEqual({ funded: false, yoursLeft: 5, yoursToSend: 5, joint: 'ready', waitingOn: [], othersLeft: ['ben'], othersToSend: ['ben'], behind: false })
  expect(end(confirmPay(seed(), MONTH, 'ada', new Date('2026-12-23T09:00:00Z'), 'ada'))).toMatchObject({ joint: 'waiting', waitingOn: ['ben'] })
  expect(end(ticked(confirmed(), [...of('household'), ...of('ada')]))).toEqual({ funded: false, yoursLeft: 0, yoursToSend: 0, joint: 'made', waitingOn: [], othersLeft: ['ben'], othersToSend: ['ben'], behind: false })
  expect(end(ticked(confirmed(), all.map(step => step.key)))).toEqual({ funded: true, yoursLeft: 0, yoursToSend: 0, joint: 'made', waitingOn: [], othersLeft: [], othersToSend: [], behind: false })
})

const NOW = new Date('2026-12-23T12:00:00.000Z')
const lines = (document: BudgetDocument) => run(document).joint

it('keeps the first record when both of you tick a joint move', () => {
  const [first, second] = of('household') as [string, string]
  const document = ticked(confirmed(), [first], 'ben')
  const before = document.ticks![MONTH]!
  const sent = tickSteps(document, MONTH, lines(document), NOW, 'ada')
  expect(sent.ticked).toEqual(of('household').slice(1))
  expect(sent.document.ticks![MONTH]![first]).toEqual(before[first])
  expect(sent.document.ticks![MONTH]![second]).toEqual({ amountPence: amountOf(second), at: NOW.toISOString(), by: 'ada' })
  const undone = undoSteps(sent.document, MONTH, sent.ticked, NOW.toISOString(), before)
  expect(undone.ticks![MONTH]).toEqual(before)
})

it('leaves a tick made since alone when undoing', () => {
  const id = 'household:move:bills'
  const sent = tickSteps(confirmed(), MONTH, [{ id, amount: amountOf(id) }], NOW, 'ada')
  const since = setStepTick(sent.document, MONTH, id, amountOf(id), new Date('2026-12-23T13:00:00.000Z'), 'ben')
  expect(undoSteps(since, MONTH, sent.ticked, NOW.toISOString(), {}).ticks).toEqual(since.ticks)
})

it('puts back the earlier tick when undoing a changed step sent again', () => {
  const id = 'ada:fund:joint'
  const document = setStepTick(confirmed(), MONTH, id, 200000, new Date('2026-12-23T10:00:00.000Z'), 'ada')
  const sent = tickSteps(document, MONTH, [{ id, amount: amountOf(id) }], NOW, 'ada')
  expect(sent.ticked).toEqual([id])
  expect(undoSteps(sent.document, MONTH, sent.ticked, NOW.toISOString(), document.ticks![MONTH]!).ticks).toEqual(document.ticks)
})

it('words the funded month from what you sent', () => {
  const words = (document: BudgetDocument, today = TODAY) => fundedWords(document, MONTH, 'ada', today)
  expect(words(seed()).shares).toBe('Your £2,920.20 and Ben’s share are both in Joint')
  expect(words(seed()).nextPay).toBe('Thursday 28 January')
  // Nothing of Ada's to send: only Ben's share is named.
  const document = seed()
  editEveryMonth(document.budget, items => items.map(item => item.destination.kind !== 'pot' || item.destination.potId !== 'ada-spend' ? { ...item, funding: 'single', singleFunderId: 'ben' } : item))
  expect(words(document).shares).toBe('Ben’s share is in Joint')
  // No pay day set anywhere: there is no next pay to name.
  const undated = { ...seed(), payDates: {} }
  for (const source of undated.budget.incomeSources) delete source.payday
  expect(words(undated)).not.toHaveProperty('nextPay')
})

/** Two of Ada's five moves and one joint move sent for January, then nothing. */
const partSent = () => ticked(confirmed(), ['ada:fund:joint', 'ada:fund:saving', 'household:move:bills'])

it('never calls unsent moves done once the month is behind us', () => {
  // February's pay has landed, so January's open moves are behind.
  const end = transfersEnd(partSent(), MONTH, 'ada', '2027-01-28')
  expect(end).toMatchObject({ funded: false, yoursLeft: 3, othersLeft: ['ben'], behind: true })
  expect(end.joint).not.toBe('made')
  // Until then they're still to make.
  expect(transfersEnd(partSent(), MONTH, 'ada', '2027-01-27')).toMatchObject({ yoursLeft: 3, behind: false })
})

it('never offers a move from further back again', () => {
  expect(canSend(partSent(), MONTH, 'ada', TODAY)).toBe(true)
  expect(canSend(partSent(), MONTH, 'ada', '2027-02-10')).toBe(false)
  expect(transfersEnd(partSent(), MONTH, 'ada', '2027-02-10')).toMatchObject({ funded: false, yoursLeft: 3, behind: true })
})

it('is not behind in the live month, or once a past month is funded', () => {
  expect(transfersEnd(partSent(), MONTH, 'ada', TODAY).behind).toBe(false)
  expect(transfersEnd(ticked(confirmed(), all.map(step => step.key)), MONTH, 'ada', '2027-02-10')).toMatchObject({ funded: true, behind: false })
})

it('has nothing to send for a step that went down since it was ticked', () => {
  const down = setStepTick(seed(), MONTH, 'ada:fund:joint', 300000, new Date('2026-12-23T10:00:00Z'), 'ada')
  expect(leftOf(run(down).yours)).toEqual({ count: 5, pence: 556508 - 221545 })
})

it('leaves moves already covered out of what is left to send, and counts them only when nothing else is', () => {
  const id = 'ada:fund:joint', at = new Date('2026-12-23T10:00:00Z')
  expect(movesLeft(run(seed()).yours)).toEqual({ count: 5, pence: 556508, started: false })
  expect(movesLeft(run(setStepTick(seed(), MONTH, id, 300000, at, 'ada')).yours)).toEqual({ count: 4, pence: 556508 - 221545, started: true })
  expect(movesLeft(run(setStepTick(ticked(seed(), of('ada')), MONTH, id, 300000, at, 'ada')).yours)).toEqual({ count: 0, pence: 0, check: 1, started: true })
  expect(movesLeft(run(ticked(seed(), of('ada'))).yours)).toEqual({ count: 0, pence: 0, started: true })
})

it('ticks without a name when nobody is named', () => {
  const sent = tickSteps(confirmed(), MONTH, [{ id: 'ada:fund:joint', amount: 221545 }], NOW)
  expect(sent.document.ticks![MONTH]!['ada:fund:joint']).toStrictEqual({ amountPence: 221545, at: NOW.toISOString() })
})

it('undoes back to a tick that was confirmed later', () => {
  const id = 'ada:fund:joint'
  const document = { ...confirmed(), ticks: { [MONTH]: { [id]: { amountPence: 200000, at: '2026-12-23T10:00:00.000Z', confirmedLater: true as const } } } }
  const sent = tickSteps(document, MONTH, [{ id, amount: amountOf(id) }], NOW, 'ada')
  expect(undoSteps(sent.document, MONTH, sent.ticked, NOW.toISOString(), document.ticks[MONTH]).ticks).toStrictEqual(document.ticks)
})

it('tells a move whose plan went down apart: nothing left to send, but not made', () => {
  const at = new Date('2026-12-23T10:00:00Z')
  const others = ticked(confirmed(), all.map(step => step.key).filter(id => id !== 'ada:fund:joint'))
  const down = setStepTick(others, MONTH, 'ada:fund:joint', amountOf('ada:fund:joint') + 1000, at, 'ada')
  const up = setStepTick(others, MONTH, 'ada:fund:joint', amountOf('ada:fund:joint') - 1000, at, 'ada')
  const covered = (document: BudgetDocument) => run(document).yours.filter(alreadyCovered).map(step => step.id)
  expect(covered(down)).toEqual(['ada:fund:joint'])
  expect(covered(up)).toEqual([])
  expect(covered(others)).toEqual([])
  expect(transfersEnd(down, MONTH, 'ada', TODAY)).toMatchObject({ funded: false, yoursLeft: 1, yoursToSend: 0 })
  expect(transfersEnd(up, MONTH, 'ada', TODAY)).toMatchObject({ funded: false, yoursLeft: 1, yoursToSend: 1 })
})

const undated = () => {
  const document = structuredClone({ ...seed(), payDates: {} }) as BudgetDocument
  for (const source of document.budget.incomeSources) delete source.payday
  return document
}
const sameDay = () => ({ ...seed(), payDates: { [MONTH]: { ada: '2026-12-24', ben: '2026-12-24' } } }) as BudgetDocument
const solo = () => { const document = seed(); return { ...document, household: { ...document.household, adults: document.household.adults.slice(0, 1) } } }

it.each<[string, () => BudgetDocument, string[], string, string]>([
  ['someone else', seed, ['ben'], 'Ben’s pay', ' on Thursday 24 December'],
  ['the viewer', seed, ['ada'], 'your pay', ' on Wednesday 23 December'],
  ['one adult', solo, ['ada'], 'your pay', ' on Wednesday 23 December'],
  ['an adult with no pay date', undated, ['ben'], 'Ben’s pay', ''],
  ['two people on different dates', seed, ['ada', 'ben'], 'your and Ben’s pay', ''],
  ['two people on the same date', sameDay, ['ada', 'ben'], 'your and Ben’s pay', ' on Thursday 24 December'],
])('words what the joint pot moves wait for: %s', (_, document, waitingOn, pay, day) => {
  expect(jointWaitWords(document(), MONTH, waitingOn, 'ada', TODAY)).toEqual({ pay, line: `Joint pot moves wait for ${pay}${day}` })
})

it('ticks what was shown, and leaves a move whose tick has changed since', () => {
  const id = 'household:move:bills', other = 'household:move:groceries'
  const changed = setStepTick(confirmed(), MONTH, other, 30000, new Date('2026-12-22T10:00:00Z'), 'ben')
  const shown = run(changed).joint.filter(step => step.id === id || step.id === other)
  // Nothing has moved: both are ticked, and the smaller one is kept for Undo.
  const sent = tickShown(changed, MONTH, shown, NOW, 'ada')
  expect(sent.ticked).toEqual([id, other])
  expect(sent.before).toEqual({ [other]: changed.ticks![MONTH]![other] })
  expect(undoSteps(sent.document, MONTH, sent.ticked, NOW.toISOString(), sent.before)).toEqual(changed)
  // Ben ticks one, and undoes the other, before the press lands.
  const arrived = setStepTick(ticked(changed, [id], 'ben'), MONTH, other, null)
  const late = tickShown(arrived, MONTH, shown, NOW, 'ada')
  expect(late.ticked).toEqual([])
  expect(late.document).toBe(arrived)
})

const BEN = { othersLeft: ['ben'], othersToSend: ['ben'] }, BOTH = { othersLeft: ['ben', 'cat'], othersToSend: ['ben', 'cat'] }
it.each<[string, Partial<TransfersEnd>, string]>([
  ['another adult', BEN, 'once Ben’s moves are sent'],
  ['two other adults', BOTH, 'once Ben’s and Cat’s moves are sent'],
  ['one of yours', { yoursLeft: 1, yoursToSend: 1 }, 'once your last move is sent'],
  ['several of yours', { yoursLeft: 2, yoursToSend: 2 }, 'once your last 2 moves are sent'],
  ['one of yours and another’s', { yoursLeft: 1, yoursToSend: 1, ...BEN }, 'once your last move and Ben’s are sent'],
  ['yours and two others’', { yoursLeft: 2, yoursToSend: 2, ...BOTH }, 'once your last 2 moves, Ben’s and Cat’s are sent'],
  // A move already covered has nothing left to send, so none of these asks for that.
  ['one covered', { yoursLeft: 1 }, 'once your last move is checked'],
  ['two covered', { yoursLeft: 2 }, 'once your last 2 moves are checked'],
  ['one covered and another’s', { yoursLeft: 1, ...BEN }, 'once your last move is checked and Ben’s are sent'],
  ['one to send and one covered', { yoursLeft: 2, yoursToSend: 1 }, 'once your last 2 moves are sent or checked'],
  ['another’s covered', { othersLeft: ['ben'] }, 'once Ben’s moves are checked'],
  ['two others’ covered', { othersLeft: ['ben', 'cat'] }, 'once Ben’s and Cat’s moves are checked'],
  ['one other to send and one covered', { othersLeft: ['ben', 'cat'], othersToSend: ['cat'] }, 'once Cat’s moves are sent and Ben’s are checked'],
  ['yours to send and another’s covered', { yoursLeft: 1, yoursToSend: 1, othersLeft: ['ben'] }, 'once your last move is sent and Ben’s are checked'],
  ['yours and another’s covered', { yoursLeft: 1, othersLeft: ['ben'] }, 'once your last move and Ben’s are checked'],
  ['yours and one other’s to send, another’s covered', { yoursLeft: 2, yoursToSend: 2, othersLeft: ['ben', 'cat'], othersToSend: ['ben'] }, 'once your last 2 moves and Ben’s are sent and Cat’s are checked'],
  ['yours of both kinds and another’s covered', { yoursLeft: 2, yoursToSend: 1, othersLeft: ['ben'] }, 'once your last 2 moves are sent or checked and Ben’s are checked'],
  ['yours of both kinds and another’s to send', { yoursLeft: 2, yoursToSend: 1, ...BEN }, 'once your last 2 moves and Ben’s are sent or checked'],
])('words what a month still needs once the joint pot moves are made: %s', (_, left, words) => {
  const document = seed()
  document.household.adults.push({ id: 'cat', name: 'Cat' })
  expect(madeWords(document, { yoursLeft: 0, yoursToSend: 0, othersLeft: [], othersToSend: [], ...left })).toBe(words)
})

it('tells who else has something to send from who only has a move already covered', () => {
  const others = ticked(confirmed(), all.map(step => step.key))
  const end = (extra: number) => transfersEnd(setStepTick(others, MONTH, 'ben:fund:joint', amountOf('ben:fund:joint') + extra, NOW, 'ben'), MONTH, 'ada', TODAY)
  expect(end(1000)).toMatchObject({ funded: false, othersLeft: ['ben'], othersToSend: [] })
  expect(end(-1000)).toMatchObject({ funded: false, othersLeft: ['ben'], othersToSend: ['ben'] })
})

it.each<[string, string, BudgetDocument['payDates'], string]>([
  // Ben's 24 December pay is January's, and January is already funded.
  ['the day before that month’s own last pay', '2026-12-23', undefined, 'Thursday 28 January'],
  ['that day', '2026-12-24', undefined, 'Thursday 28 January'],
  ['after a one-off date for the next pay', '2026-12-23', { '2027-02': { ada: '2027-01-20' } }, 'Wednesday 20 January'],
  ['when that one-off date has gone', '2027-01-29', { '2027-02': { ada: '2027-01-20', ben: '2027-01-21' } }, 'Friday 26 February'],
  ['well after it', '2027-02-10', undefined, 'Friday 26 February'],
])('names the next pay that isn’t the funded month’s own: %s', (_, today, payDates, next) => {
  const document = seed()
  expect(fundedWords({ ...document, payDates: { ...document.payDates, ...payDates } }, MONTH, 'ada', today).nextPay).toBe(next)
})
