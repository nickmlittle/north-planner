import { expect } from 'vitest'
import { applyBank, withoutBank } from '../domain/bankRecords'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import type { BudgetDestination, BudgetItem } from '../domain/monthlyBudget'
import { checkPotBalance } from '../domain/potBalances'
import { recordMove } from '../domain/setAside'
import { previewSetup, type Preview } from '../domain/setup/preview'
import { EMPTY_DRAFT, type SetupAnswers, type SetupDraft } from '../domain/setup/setupData'
import type { AccountRows, MoveRow, SetupRows } from '../state/accountsApi'
import { accountDataFor, setupDataFor, withoutLinks } from '../state/bankRows'
import { setMonth } from './months'

/** Guided setup for tests: the household in docs/design/examples/account-setup, the bank it connects, and a stand-in for the server. */

export const SETUP_DAY = '2026-12-17', BEGAN = '2026-12-17T09:12:00.123+00:00', SINCE = '2026-11-12T00:00:00.000Z', CHECKED = '2026-11-20T08:00:00.000Z'
export const inPot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const POTS: Array<[id: string, name: string, accountId: string, pence: number, main?: true]> = [
  ['bills', 'Bills', 'joint', 21400], ['groceries', 'Groceries', 'joint', 30820], ['holidays', 'Holidays', 'joint', 61200], ['amex-pot', 'Amex', 'joint', 48630], ['rent', 'Rent', 'joint', 0],
  ['spending', 'Spending', 'joint', 31900, true], ['subscriptions', 'Subscriptions', 'joint', 3399],
  ['ada-holidays', 'Holidays', 'ada-own', 24000], ['ada-spending', 'Spending', 'ada-own', 17820], ['tax', 'Tax savings', 'ada-own', 165000],
]
export const bought = (id: string, date: string, amountPence: number, destination?: BudgetDestination, statementKey = 'amex:2026-12-24'): CardTransaction => ({
  id, cardId: 'amex', date, description: id, merchant: id.toUpperCase(), amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey, importedAt: `${date}T18:00:00.000Z`,
  ...destination ? { sort: { lines: [{ amountPence, destination }], by: 'person' as const, at: `${date}T18:00:00.000Z` } } : {},
})

/** December's payday moves: into Bills £140.00, Holidays £100.00, Ada's Holidays £150.00 and Tax savings £900.00. */
export const STEPS = { bills: ['household:move:bills', 14000], holidays: ['household:move:holidays', 10000], 'ada-holidays': ['ada:move:ada-holidays', 15000], tax: ['ada:move:tax', 90000] } as const
/** Moves always ticked and always made: what's planned to spend. */
const ALWAYS = { groceries: ['household:move:groceries', 30820], 'ada-spending': ['ada:move:ada-spending', 17820] } as const
const EVERY = { ...STEPS, ...ALWAYS }
export type StepPot = keyof typeof STEPS

/** Still to move to the Amex pot: £84.20 from Groceries, £66.00 from Spending, £21.99 from Subscriptions and £58.20 from Ada's Spending. */
export const PURCHASES = [bought('shop', '2026-12-05', 8420, inPot('groceries')), bought('meal', '2026-12-06', 6600, inPot('spending')), bought('films', '2026-12-07', 2199, inPot('subscriptions')), bought('book', '2026-12-08', 5820, inPot('ada-spending'))]
/** What the Amex pot already holds: moved before the look-back, for November's bill, which isn't paid. */
const november = (pence: number) => bought('november', '2026-11-05', pence, inPot('groceries'), 'amex:2026-11-24')

/** `setAside` is what the Amex pot should hold. Ada and Ben on 17 December. Every balance was checked on 20 November and has had what's ticked since. `ticked` is the payday moves they've ticked. */
export function setupHousehold({ ticked = ['bills', 'holidays', 'ada-holidays', 'tax'] as readonly StepPot[], balances = {} as Record<string, number | undefined>, main = true, purchases = PURCHASES, setAside = 48630 } = {}): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.categories = [{ id: 'c', name: 'All' }]
  document.budget.accounts = [
    { id: 'joint', name: 'Current account', provider: 'Made-up bank', ownerPersonIds: ['ada', 'ben'] }, { id: 'ada-own', name: 'Current account', provider: 'Made-up bank', ownerPersonIds: ['ada'] },
    { id: 'starling', name: 'Current account', provider: 'Starling', ownerPersonIds: ['ada'] }, { id: 'ben-own', name: 'Current account', provider: 'Nationwide', ownerPersonIds: ['ben'] },
  ]
  document.budget.pots = [...POTS.map(([id, name, accountId, , isMain]) => ({ id, name, accountId, ...isMain && main ? { main: true as const } : {} })), { id: 'ben-spending', name: 'Ben’s spending', accountId: 'ben-own' }]
  document.budget.incomeSources = [['ada', 'starling'], ['ben', 'ben-own']].map(([personId, landsInAccountId]) => ({ id: `pay-${personId}`, personId: personId!, name: 'Salary', type: 'employment', baseAmountPence: 400000, changes: {}, payday: { day: 27, ifNotWorkingDay: 'previous' }, landsInAccountId: landsInAccountId! }))
  const item = (potId: string, pence: number, singleFunderId?: string): BudgetItem => ({ id: `item-${potId}`, name: potId, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination: inPot(potId), ...singleFunderId ? { funding: 'single', singleFunderId } : { funding: 'equal' } })
  setMonth(document.budget, '2026-11', [item('bills', 14000), item('holidays', 10000), item('ada-holidays', 15000, 'ada'), item('tax', 90000, 'ada'), item('groceries', 30820), item('spending', 31900), item('ada-spending', 17820, 'ada')])
  document.card = {
    ...emptyCardTracker(), cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    transactions: [november(setAside), ...purchases], pots: { bills: { kind: 'carries-over' }, rent: { kind: 'carries-over' }, holidays: { kind: 'saving' }, 'ada-holidays': { kind: 'saving' }, tax: { kind: 'saving' }, subscriptions: { kind: 'carries-over' } },
  }
  document.ticks = { '2026-11': Object.fromEntries(Object.values(EVERY).map(([key, amountPence]) => [key, { amountPence, at: '2026-10-28T09:00:00.000Z', by: 'ada' }])) }
  const made = [...ticked, ...Object.keys(ALWAYS) as (keyof typeof ALWAYS)[]]
  document.ticks['2026-12'] = Object.fromEntries(made.map(id => [EVERY[id][0], { amountPence: EVERY[id][1], at: '2026-11-27T12:00:00.000Z', by: 'ada' }]))
  // Checked before payday, so what they hold now has the ticks added.
  return POTS.reduce((next, [id, , , pence]) => {
    const holds = id in balances ? balances[id] : id === 'amex-pot' ? setAside : pence
    return holds === undefined ? next : checkPotBalance(next, id, holds - (made.find(row => row === id) ? EVERY[id as StepPot][1] : 0), new Date(CHECKED))
  }, recordMove(document, 'amex', ['november'], new Date('2026-11-11T09:00:00.000Z'), 'moved-november'))
}

let count = 0
export const potMove = (potId: string, pence: number, at: string, more: Partial<MoveRow> = {}): MoveRow => ({
  accountId: ['ada-holidays', 'ada-spending', 'tax'].includes(potId) || potId.startsWith('own-') ? 'source-ada' : 'source-joint', providerId: `m${++count}`, potId: `source-${potId}`, pence, at, label: 'person', fromOtherAccount: false, afterPaymentIn: false, ...more,
})
/** Both halves of a transfer between two pots. */
export const potPair = (from: string, to: string, pence: number, at: string): MoveRow[] => { const pairId = `pair${++count}`; return [potMove(from, -pence, at, { pairId }), potMove(to, pence, at, { pairId })] }
/** The payday moves as the bank has them, on 27 November. */
export const paydayMoves = (pots: readonly StepPot[] = ['bills', 'holidays', 'ada-holidays', 'tax']): MoveRow[] => [...pots, ...Object.keys(ALWAYS) as (keyof typeof ALWAYS)[]].map(id => potMove(id, EVERY[id][1], '2026-11-27T10:00:00Z'))

/** What the bank shows for the household: each pot by its North ID, with the main balances as `spending` and `source-ada`. */
export function bankRows({ balances = {} as Record<string, number | undefined>, moves = paydayMoves(), extra = [] as Array<[id: string, name: string, own: boolean, pence: number]>, main = true, at = BEGAN, without = [] as string[], names = {} as Record<string, string> } = {}): SetupRows {
  const reading = (kind: 'account' | 'pot', sourceId: string, pence: number) => ({ kind, sourceId, pence, currency: 'GBP', trueAt: at, confirmedAt: at })
  const pots = [...POTS.filter(([id, , , , isMain]) => !(isMain && main) && !without.includes(id)).map(([id, name, accountId, pence]) => [id, names[id] ?? name, accountId === 'ada-own', balances[id] ?? pence] as const), ...extra]
  return {
    setup: { id: 'setup-1', run: 1, draft: {}, lookedBackAt: at },
    accounts: [
      { id: 'source-ada', provider: 'made-up', kind: 'current', currency: 'GBP', joint: false, closed: false }, { id: 'source-joint', provider: 'made-up', kind: 'current', currency: 'GBP', joint: true, closed: false },
    ],
    pots: pots.map(([id, name, isOwn]) => ({ id: `source-${id}`, accountId: isOwn ? 'source-ada' : 'source-joint', name, closed: false, spentFromDirectly: false, unexplainedPence: 0 })),
    readings: [reading('account', 'source-ada', 9100), reading('account', 'source-joint', balances.spending ?? 31900), ...pots.map(([id, , , pence]) => reading('pot', `source-${id}`, pence))],
    moves: [...moves].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
  }
}

export const NOTHING_LINKED: AccountRows = { connections: [], accounts: [], pots: [], readings: [], moves: [] }

/** What `finish_setup` makes of a setup, as `read_account_rows` then gives it. It knows nothing of how the preview was worked out. */
export function finishOnServer(found: SetupRows, answers: SetupAnswers, document: BudgetDocument, household = NOTHING_LINKED): AccountRows {
  if (answers.lookedBackAt !== found.setup.lookedBackAt) throw new Error('The account setup has moved on')
  const from = Date.parse(found.setup.lookedBackAt), linkOf = (kind: string, id: string) => answers.links.find(row => row.kind === kind && row.sourceId === id)
  const { pots, accounts } = document.budget, before = (kind: string, id: string) => answers.movedBefore.find(row => row.kind === kind && row.sourceId === id)?.pence ?? 0
  for (const { kind, northId } of answers.links) {
    if (kind === 'account' ? !accounts.some(row => row.id === northId) || !pots.some(pot => pot.main && pot.accountId === northId) : !pots.some(pot => pot.id === northId && !pot.main)) throw new Error('Invalid account link')
    if ([...household.pots.map(pot => pot.northPotId), ...household.accounts.map(row => row.northAccountId)].includes(northId)) throw new Error('Linked already')
  }
  if (new Set(answers.links.map(row => row.northId)).size !== answers.links.length) throw new Error('Two sources for one pot')
  const mine = new Set(found.pots.map(pot => pot.id)), known = <T extends { id: string }>(rows: readonly T[]) => rows.filter(row => !mine.has(row.id) && !found.accounts.some(account => account.id === row.id))
  const newPots = found.pots.map(pot => {
    const link = linkOf('pot', pot.id), was = household.pots.find(row => row.id === pot.id)
    if (was?.northPotId) return was
    const ticks = answers.uncountedTicks.filter(row => row.sourceId === pot.id).map(({ month, stepKey }) => ({ month, stepKey }))
    if (ticks.some(row => !link || !row.stepKey.endsWith(`:${link.northId}`))) throw new Error('Invalid tick')
    return { ...pot, provider: 'made-up', ...link ? { northPotId: link.northId, countsFrom: found.setup.lookedBackAt, movedBeforePence: before('pot', pot.id), heldAtStartPence: answers.heldAtStart.find(row => row.sourceId === pot.id)?.pence ?? 0, ...ticks.length ? { uncountedTicks: ticks } : {} } : {} }
  })
  const agreed = answers.acceptedMoves.map(row => {
    const move = found.moves.find(other => other.accountId === row.accountId && other.providerId === row.providerId)
    if (!move || !linkOf('pot', move.potId)) throw new Error('Invalid accepted move')
    return { ...move, accepted: row.answer ?? true }
  })
  return {
    connections: household.connections,
    accounts: [...known(household.accounts), ...found.accounts.map(row => { const link = linkOf('account', row.id), was = household.accounts.find(other => other.id === row.id); return was?.northAccountId ? was : { ...row, connectionId: 'c', ...link ? { northAccountId: link.northId, countsFrom: found.setup.lookedBackAt, movedBeforePence: before('account', row.id) } : {} } })],
    pots: [...known(household.pots), ...newPots],
    readings: [...household.readings.filter(row => !found.readings.some(other => other.sourceId === row.sourceId)), ...found.readings],
    moves: [...household.moves, ...found.moves.flatMap(move => household.moves.some(row => row.providerId === move.providerId) || !linkOf('pot', move.potId) ? [] : agreed.find(row => row.providerId === move.providerId) ?? (Date.parse(move.at) >= from ? [move] : []))].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
  }
}

/** What the app reads once the server has these rows. */
export const dataFrom = accountDataFor
export type MoveRowMade = MoveRow
export type Setting = { document: BudgetDocument; found: SetupRows; draft?: SetupDraft; today?: string; since?: string; household?: AccountRows }
export const preview = ({ document, found, draft = EMPTY_DRAFT, today = SETUP_DAY, since = SINCE, household = NOTHING_LINKED }: Setting): Preview => previewSetup(document, setupDataFor(found, household, document, 'ada', since), draft, today)

/** What setup would have found had it looked at `at`: each pot as it was then. */
export function foundAt(found: SetupRows, at: string): SetupRows {
  const isLater = (move: MoveRow) => Date.parse(move.at) >= Date.parse(at)
  return {
    ...found, setup: { ...found.setup, lookedBackAt: at }, moves: found.moves.filter(move => !isLater(move)),
    readings: found.readings.map(row => ({ ...row, trueAt: at, confirmedAt: at, pence: row.pence - found.moves.filter(move => isLater(move) && move.potId === row.sourceId).reduce((sum, move) => sum + move.pence, 0) })),
  }
}
/**
 * The same connection set up again for the pots its first setup left out. `rows` is what the first left, and `found` what the
 * second finds. Refreshes since have brought everything a linked pot did.
 */
export function setUpAgain(document: BudgetDocument, rows: AccountRows, found: SetupRows): Setting {
  const pots = found.pots.map(pot => { const northPotId = rows.pots.find(row => row.id === pot.id)?.northPotId; return { ...pot, ...northPotId ? { northPotId } : {} } })
  const accounts = found.accounts.map(row => { const northAccountId = rows.accounts.find(other => other.id === row.id)?.northAccountId; return { ...row, ...northAccountId ? { northAccountId } : {} } })
  const countsFrom = (potId: string) => rows.pots.find(pot => pot.id === potId && pot.northPotId)?.countsFrom
  const since = found.moves.filter(move => { const from = countsFrom(move.potId); return from && Date.parse(move.at) >= Date.parse(from) && !rows.moves.some(row => row.providerId === move.providerId) })
  return { document, found: { ...found, setup: { ...found.setup, id: 'setup-2', run: 2 }, pots, accounts }, household: { ...rows, readings: found.readings, moves: [...rows.moves, ...since].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)) } }
}

/**
 * The preview, once what must hold of every setup does: nothing saved changes, Finish gives exactly what was shown, and undo
 * straight after gives exactly the figures from before.
 */
export function checked(setting: Setting): Preview {
  const { document, found, today = SETUP_DAY, household = NOTHING_LINKED } = setting, saved = JSON.stringify(document), shown = preview(setting)
  expect(JSON.stringify(document)).toBe(saved)
  const after = finishOnServer(found, shown.answers, shown.document, household), data = accountDataFor(after, shown.document), applied = applyBank(shown.document, data, today)
  // The server lists links by account, whichever setup made them.
  const inOrder = (budget: BudgetDocument) => budget.uncountedTicks ? { ...budget, uncountedTicks: [...budget.uncountedTicks].sort((a, b) => `${a.month} ${a.stepKey}`.localeCompare(`${b.month} ${b.stepKey}`)) } : budget
  expect(inOrder(applied)).toEqual(inOrder(shown.applied))
  expect(JSON.stringify(withoutBank(shown.document, applied))).toBe(JSON.stringify(shown.document))
  // Undone, the server gives what it gave before. A pot that was added stays, with nothing in it.
  const undone = accountDataFor(withoutLinks(after, shown.answers.links), document), before = accountDataFor(household, document)
  expect(undone).toEqual(before)
  expect(applyBank(document, undone, today)).toEqual(applyBank(document, before, today))
  for (const row of shown.changes) if (row.changes) expect(row.why, row.potId).not.toBe('')
  return shown
}
