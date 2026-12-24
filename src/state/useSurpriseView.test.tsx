// @vitest-environment jsdom
// What the other adult is handed while a purchase is a surprise, and what is saved when they edit.
import { readFileSync } from 'node:fs'
import type { SetStateAction } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { addRule } from '../domain/cardSorting'
import type { CardTransaction } from '../domain/cardTracker'
import { SURPRISE_LABEL, type SurpriseMark } from '../domain/surprises'
import type { HouseholdBudgetScope } from './householdBudgetApi'
import type { HouseholdBudgetDraft } from './householdBudgetDraft'
import type { ApplyResult, EditBase, useSharedHouseholdBudget } from './useSharedHouseholdBudget'
import { useSurpriseView } from './useSurpriseView'

const api = vi.hoisted(() => ({ readSurprises: vi.fn(), markSurprise: vi.fn(), setSurpriseDay: vi.fn(), revealSurprise: vi.fn() }))
vi.mock('./surprisesApi', () => api)

type Inner = ReturnType<typeof useSharedHouseholdBudget>
type Update = SetStateAction<BudgetDocument>

const NOW = new Date('2026-11-10T12:00:00.000Z')
const IMPORTED = '2026-11-09T19:30:00.000Z'
const GIFT = 'AT268000000000000000101'
const GIFT_REFUND = 'AT268000000000000000102'
const UNSORTED_GIFT = 'AT268000000000000000104'
const LATE_GIFT = 'AT268000000000000000105'
/** Rows already in the fixture. */
const ADA_UNSORTED = 'AT268000000000000000027'
const BEN_UNSORTED = 'AT268000000000000000024'

const scopeFor = (adultId: string): HouseholdBudgetScope => ({ userId: `user-${adultId}`, householdId: 'household-1', membershipId: `membership-${adultId}`, adultId })
const ben = scopeFor('ben')
const ada = scopeFor('ada')

const adaRow = (row: Pick<CardTransaction, 'id' | 'date' | 'description' | 'merchant' | 'amountPence' | 'amexCategory'> & Partial<CardTransaction>): CardTransaction => ({
  cardId: 'amex', kind: 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: IMPORTED, ...row,
})
const lateGift = adaRow({ id: LATE_GIFT, date: '2026-11-09', description: 'TOY EMPORIUM YORK', merchant: 'TOY EMPORIUM', amountPence: 4599, amexCategory: 'Toys and Games' })

/** The baseline household with three of Ada's rows added: a split gift, its refund and a gift she hasn't sorted. */
function fixture(): BudgetDocument {
  const document = decodeBudgetDocument(JSON.parse(readFileSync('docs/fixtures/plan-transfers-baseline.json', 'utf8')))!
  const card = document.card!
  return {
    ...document,
    card: {
      ...card,
      transactions: [
        ...card.transactions,
        adaRow({
          id: GIFT, date: '2026-11-04', description: 'JEWEL BOX HARROGATE', merchant: 'JEWEL BOX', amountPence: 12000, amexCategory: 'Jewellery',
          sort: {
            lines: [
              { amountPence: 9500, destination: { kind: 'pot', potId: 'ada-spend' }, item: 'Silver bracelet', note: 'Engraved for the anniversary' },
              { amountPence: 2500, destination: { kind: 'pot', potId: 'holidays' }, item: 'Velvet gift box' },
            ],
            by: 'person', at: IMPORTED,
          },
        }),
        adaRow({
          id: GIFT_REFUND, date: '2026-11-07', description: 'JB RETURNS DESK LEEDS', merchant: 'JB RETURNS DESK', amountPence: -2500, amexCategory: 'Jewellery', kind: 'refund',
          refundOf: { transactionId: GIFT, lineIndex: 1 },
          sort: { lines: [{ amountPence: -2500, destination: { kind: 'pot', potId: 'holidays' } }], by: 'person', at: IMPORTED },
        }),
        adaRow({ id: UNSORTED_GIFT, date: '2026-11-08', description: 'CHOCOLATIER BATH', merchant: 'CHOCOLATIER', amountPence: 1850, amexCategory: 'Confectionery' }),
      ],
    },
  }
}
const SECRETS = ['JEWEL BOX', 'Jewellery', 'Silver bracelet', 'Engraved for the anniversary', 'Velvet gift box', 'JB RETURNS DESK', 'CHOCOLATIER', 'Confectionery']
const withRow = (document: BudgetDocument, row: CardTransaction): BudgetDocument => ({ ...document, card: { ...document.card!, transactions: [...document.card!.transactions, row] } })
const renamed = (document: BudgetDocument, name: string): BudgetDocument => ({ ...document, household: { ...document.household, name } })
const row = (document: BudgetDocument | null, id: string) => document?.card?.transactions.find(transaction => transaction.id === id)
const mark = (transactionId: string, more: Partial<SurpriseMark> = {}): SurpriseMark => ({ transactionId, purchaserId: 'ada', ...more })
const loaded = (...marks: SurpriseMark[]) => ({ kind: 'loaded' as const, marks })
const gifts = loaded(mark(GIFT), mark(UNSORTED_GIFT))

/** A stand-in for the shared editor: it holds the real budget and notes what it is given. */
function editorWith(initial: BudgetDocument) {
  const editor = {
    document: initial,
    drafts: [] as HouseholdBudgetDraft[],
    editVersion: 1,
    setDocument: vi.fn((update: Update) => {
      editor.document = typeof update === 'function' ? update(editor.document) : update
      editor.editVersion++
    }),
    captureEditBase: vi.fn((): EditBase | null => ({ document: editor.document, revision: 1, editVersion: editor.editVersion })),
    applyFromBase: vi.fn<(base: EditBase, update: Update) => ApplyResult>(() => ({ kind: 'applied' })),
    reviewDraft: vi.fn((id: string) => editor.drafts.find(draft => draft.id === id) ?? null),
    refresh: vi.fn(async () => {}),
    retry: vi.fn(async () => {}),
    openLatest: vi.fn(async () => 'opened' as const),
    discardDraft: vi.fn(async () => true),
    state(): Inner {
      const { document, drafts, setDocument, captureEditBase, applyFromBase, reviewDraft, refresh, retry, openLatest, discardDraft } = editor
      return { access: 'ready', document, revision: 1, save: 'saved', localOnly: false, problem: null, drafts, heldDraftId: null, draftsUnreadable: false, setDocument, captureEditBase, applyFromBase, reviewDraft, refresh, retry, openLatest, discardDraft }
    },
  }
  return editor
}

let clock = NOW
const now = () => clock

async function open(scope: HouseholdBudgetScope, real = fixture(), clockFor?: () => Date) {
  const editor = editorWith(real)
  const view = renderHook(({ state }) => useSurpriseView(state, scope, clockFor), { initialProps: { state: editor.state() } })
  await act(async () => {})
  return { real, editor, view, current: () => view.result.current, redraw: () => act(async () => view.rerender({ state: editor.state() })) }
}
const openAs = (scope: HouseholdBudgetScope, real?: BudgetDocument) => open(scope, real, now)
const comeBack = () => act(async () => { window.dispatchEvent(new Event('focus')) })

beforeEach(() => {
  clock = NOW
  for (const call of Object.values(api)) call.mockReset()
  api.readSurprises.mockResolvedValue(gifts)
  for (const change of [api.markSurprise, api.setSurpriseDay, api.revealSurprise]) change.mockResolvedValue({ kind: 'done' })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

it('hands the other adult a budget with the surprise hidden, and leaves the editor\'s own untouched', async () => {
  const { real, editor, current } = await openAs(ben)
  const { state, surprises } = current()
  expect(row(state.document, GIFT)).toMatchObject({ description: SURPRISE_LABEL, merchant: SURPRISE_LABEL, amountPence: 12000, personId: 'ada' })
  const shown = JSON.stringify(state.document)
  for (const secret of SECRETS) expect(shown).not.toContain(secret)
  expect(surprises.hidden).toEqual(new Set([GIFT, GIFT_REFUND, UNSORTED_GIFT]))
  expect(row(state.document, BEN_UNSORTED)).toBe(row(real, BEN_UNSORTED))
  expect(editor.document).toBe(real)
  expect(JSON.stringify(editor.document)).toContain('JEWEL BOX HARROGATE')
  expect(editor.setDocument).not.toHaveBeenCalled()
  expect(api.readSurprises).toHaveBeenCalledExactlyOnceWith(ben)
})

it('shows no budget until the marks have been asked for once', async () => {
  let answer!: (value: unknown) => void
  api.readSurprises.mockReturnValue(new Promise(resolve => { answer = resolve }))
  const { current } = await openAs(ben)
  expect(current().state.document).toBeNull()
  expect(current().state.access).toBe('ready')
  await act(async () => answer(gifts))
  expect(row(current().state.document, GIFT)!.description).toBe(SURPRISE_LABEL)
})

it('keeps a rule the other adult adds away from the hidden purchase it would match', async () => {
  const { real, editor, current } = await openAs(ben)
  const draft = { contains: 'CHOCOLATIER', destination: { kind: 'pot' as const, potId: 'ben-spend' } }
  expect(addRule(real, draft, NOW, 'rule-new').alsoSorted).toBe(1)

  act(() => current().state.setDocument(document => addRule(document, draft, NOW, 'rule-new').document))
  const sent = editor.setDocument.mock.calls[0]![0]
  expect(sent).toBeTypeOf('function')
  const saved = (sent as (document: BudgetDocument) => BudgetDocument)(real)
  expect(saved.card!.rules.map(rule => rule.id)).toContain('rule-new')
  expect(saved.card!.transactions).toEqual(real.card!.transactions)
  expect(row(saved, UNSORTED_GIFT)).toBe(row(real, UNSORTED_GIFT))
  expect(JSON.stringify(saved)).not.toContain(SURPRISE_LABEL)
})

it('saves the real details when an edit is a whole budget built from the hidden one', async () => {
  const { real, editor, current } = await openAs(ben)
  act(() => current().state.setDocument(renamed(current().state.document!, 'Ben was here')))
  expect(editor.document.household.name).toBe('Ben was here')
  expect(editor.document.card!.transactions).toEqual(real.card!.transactions)
  expect(JSON.stringify(editor.document)).not.toContain(SURPRISE_LABEL)
})

it('saves the real details when the reveal lands between showing the budget and saving it', async () => {
  const { real, editor, current } = await openAs(ben, undefined)
  const shown = renamed(current().state.document!, 'Ben was here')
  api.readSurprises.mockResolvedValue(loaded(mark(GIFT, { revealedAt: NOW.toISOString() }), mark(UNSORTED_GIFT, { revealedAt: NOW.toISOString() })))
  await comeBack()
  expect(current().surprises.hidden.size).toBe(0)

  act(() => current().state.setDocument(shown))
  expect(editor.document.household.name).toBe('Ben was here')
  expect(editor.document.card!.transactions).toEqual(real.card!.transactions)
  act(() => current().state.setDocument(() => renamed(shown, 'And again')))
  expect(editor.document.household.name).toBe('And again')
  expect(editor.document.card!.transactions).toEqual(real.card!.transactions)
})

it('drops whatever an edit does to a hidden purchase', async () => {
  const { real, editor, current } = await openAs(ben)
  act(() => current().state.setDocument(document => ({ ...document, card: { ...document.card!, transactions: document.card!.transactions.filter(transaction => transaction.id !== GIFT) } })))
  expect(editor.document.card!.transactions).toEqual(real.card!.transactions)
})

it('hides the surprise in both budgets of a draft, and in its unresolved save', async () => {
  const real = fixture()
  const editor = editorWith(real)
  const edited = renamed(real, 'Draft name')
  editor.drafts = [{ id: 'draft-1', versionId: 'version-1', scope: ben, base: { revision: 3, document: real }, document: edited, attempt: { baseRevision: 3, requestId: 'request-1', document: JSON.parse(JSON.stringify(edited)) } }]
  const view = renderHook(({ state }) => useSurpriseView(state, ben, now), { initialProps: { state: editor.state() } })
  await act(async () => {})

  const draft = view.result.current.state.drafts[0]!
  const reviewed = view.result.current.state.reviewDraft('draft-1')
  for (const handed of [draft, reviewed!]) {
    expect(handed).toMatchObject({ id: 'draft-1', versionId: 'version-1', base: { revision: 3 }, attempt: { baseRevision: 3, requestId: 'request-1' } })
    expect(handed.document.household.name).toBe('Draft name')
    expect(row(handed.document, GIFT)!.description).toBe(SURPRISE_LABEL)
    expect(row(handed.base.document, GIFT)!.description).toBe(SURPRISE_LABEL)
    const text = JSON.stringify(handed)
    for (const secret of SECRETS) expect(text).not.toContain(secret)
  }
  expect(view.result.current.state.reviewDraft('draft-2')).toBeNull()
  expect(JSON.stringify(editor.drafts)).toContain('JEWEL BOX HARROGATE')
})

it('gives a form a hidden base, and applies its change to the real one', async () => {
  const { real, editor, current, redraw } = await openAs(ben)
  const base = current().state.captureEditBase()!
  expect(base).toMatchObject({ revision: 1, editVersion: 1 })
  expect(row(base.document, GIFT)!.description).toBe(SURPRISE_LABEL)
  for (const secret of SECRETS) expect(JSON.stringify(base)).not.toContain(secret)

  // The budget moves on before the form is submitted.
  editor.document = renamed(real, 'Changed by Ada')
  editor.editVersion++
  await redraw()
  editor.applyFromBase.mockReturnValue({ kind: 'held', draftId: 'draft-9' })
  let result!: ApplyResult
  act(() => { result = current().state.applyFromBase(base, document => renamed(document, `${row(document, GIFT)!.description} seen`)) })
  expect(result).toEqual({ kind: 'held', draftId: 'draft-9' })

  const [sentBase, sentUpdate] = editor.applyFromBase.mock.calls[0]!
  expect(sentBase).toEqual({ document: real, revision: 1, editVersion: 1 })
  expect(sentBase.document).toBe(real)
  const saved = (sentUpdate as (document: BudgetDocument) => BudgetDocument)(sentBase.document)
  // The change ran on the hidden budget, and what it left alone is saved as it really is.
  expect(saved.household.name).toBe(`${SURPRISE_LABEL} seen`)
  expect(saved.card!.transactions).toEqual(real.card!.transactions)
})

it('saves the real details from a form that submits a whole budget', async () => {
  const { real, editor, current } = await openAs(ben)
  const base = current().state.captureEditBase()!
  act(() => { current().state.applyFromBase(base, renamed(base.document, 'Whole budget')) })
  const [sentBase, sentUpdate] = editor.applyFromBase.mock.calls[0]!
  const saved = (sentUpdate as (document: BudgetDocument) => BudgetDocument)(sentBase.document)
  expect(saved.household.name).toBe('Whole budget')
  expect(saved.card!.transactions).toEqual(real.card!.transactions)
})

it('applies nothing from a base it didn\'t hand out', async () => {
  const { real, editor, current } = await openAs(ben)
  expect(current().state.applyFromBase({ document: real, revision: 1, editVersion: 1 }, document => renamed(document, 'Never')) ).toEqual({ kind: 'unavailable' })
  expect(editor.applyFromBase).not.toHaveBeenCalled()
  expect(editor.setDocument).not.toHaveBeenCalled()
})

it('hides every purchase that isn\'t the signed-in adult\'s when the marks can\'t be loaded, and still saves real details', async () => {
  api.readSurprises.mockResolvedValue({ kind: 'failed' })
  const { real, editor, current } = await openAs(ben)
  const shown = current().state.document!
  const others = real.card!.transactions.filter(transaction => transaction.kind !== 'payment' && transaction.personId !== 'ben')
  expect(others.length).toBeGreaterThan(3)
  for (const other of others) expect(row(shown, other.id)!.description).toBe(SURPRISE_LABEL)
  expect(current().surprises.hidden).toEqual(new Set(others.map(other => other.id)))
  for (const mine of real.card!.transactions.filter(transaction => transaction.personId === 'ben')) expect(row(shown, mine.id)).toBe(mine)

  act(() => current().state.setDocument(document => renamed(document, 'Offline edit')))
  act(() => current().state.setDocument(renamed(current().state.document!, 'Offline edit 2')))
  expect(editor.document.household.name).toBe('Offline edit 2')
  expect(editor.document.card!.transactions).toEqual(real.card!.transactions)
  expect(JSON.stringify(editor.document)).not.toContain(SURPRISE_LABEL)
})

it('hides everything again when a later read of the marks fails, and asks again on the next return', async () => {
  const { current } = await openAs(ben)
  expect(row(current().state.document, ADA_UNSORTED)!.description).not.toBe(SURPRISE_LABEL)
  api.readSurprises.mockResolvedValue({ kind: 'failed' })
  await comeBack()
  expect(row(current().state.document, ADA_UNSORTED)!.description).toBe(SURPRISE_LABEL)
  expect(api.readSurprises).toHaveBeenCalledTimes(2)
})

it.each([
  ['shows it once the marks come back without one for it', loaded(mark(GIFT), mark(UNSORTED_GIFT)), false],
  ['keeps it hidden when the marks come back with one for it', loaded(mark(GIFT), mark(UNSORTED_GIFT), mark(LATE_GIFT)), true],
])('hides a purchase that arrives with a newer budget until the marks are read again, then %s', async (_name, answer, hidden) => {
  const { real, editor, current, redraw } = await openAs(ben)
  let respond!: (value: unknown) => void
  api.readSurprises.mockReturnValue(new Promise(resolve => { respond = resolve }))
  editor.document = withRow(real, lateGift)
  await redraw()
  expect(row(current().state.document, LATE_GIFT)!.description).toBe(SURPRISE_LABEL)
  expect(JSON.stringify(current().state.document)).not.toContain('TOY EMPORIUM')
  expect(current().surprises.hidden.has(LATE_GIFT)).toBe(true)
  expect(api.readSurprises).toHaveBeenCalledTimes(2)

  await act(async () => respond(answer))
  expect(current().surprises.hidden.has(LATE_GIFT)).toBe(hidden)
  expect(row(current().state.document, LATE_GIFT)!.description).toBe(hidden ? SURPRISE_LABEL : 'TOY EMPORIUM YORK')
  expect(api.readSurprises).toHaveBeenCalledTimes(2)
})

it('keeps a purchase hidden when it arrived after the marks now answering were asked for', async () => {
  const { real, editor, current, redraw } = await openAs(ben)
  const answers: Array<(value: unknown) => void> = []
  api.readSurprises.mockImplementation(() => new Promise(resolve => { answers.push(resolve) }))
  await comeBack()
  editor.document = withRow(real, lateGift)
  await redraw()
  expect(answers).toHaveLength(2)
  // The first read began before the purchase was here, so its answer says nothing about it.
  await act(async () => answers[0]!(gifts))
  expect(row(current().state.document, LATE_GIFT)!.description).toBe(SURPRISE_LABEL)
  await act(async () => answers[1]!(gifts))
  expect(row(current().state.document, LATE_GIFT)!.description).toBe('TOY EMPORIUM YORK')
})

it('ignores an older read of the marks that answers after a newer one', async () => {
  const { current } = await openAs(ben)
  const answers: Array<(value: unknown) => void> = []
  api.readSurprises.mockImplementation(() => new Promise(resolve => { answers.push(resolve) }))
  await act(async () => { void current().surprises.reveal(GIFT) })
  await act(async () => { void current().surprises.reveal(UNSORTED_GIFT) })
  expect(answers).toHaveLength(2)
  await act(async () => answers[1]!(gifts))
  await act(async () => answers[0]!({ kind: 'failed' }))
  expect(row(current().state.document, ADA_UNSORTED)!.description).not.toBe(SURPRISE_LABEL)
  expect(row(current().state.document, GIFT)!.description).toBe(SURPRISE_LABEL)
})

it('does not read the marks again for the signed-in adult\'s own new purchase', async () => {
  const { real, editor, current, redraw } = await openAs(ben)
  editor.document = withRow(real, { ...lateGift, personId: 'ben' })
  await redraw()
  expect(row(current().state.document, LATE_GIFT)!.description).toBe('TOY EMPORIUM YORK')
  expect(api.readSurprises).toHaveBeenCalledTimes(1)
})

it('reads the marks again when North comes back to the front, once for one return', async () => {
  const { current } = await openAs(ben)
  api.readSurprises.mockResolvedValue(loaded(mark(GIFT, { revealedAt: NOW.toISOString() }), mark(UNSORTED_GIFT)))
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(api.readSurprises).toHaveBeenCalledTimes(1)
  visibility.mockReturnValue('visible')
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('online')) })
  expect(api.readSurprises).toHaveBeenCalledTimes(2)
  expect(row(current().state.document, GIFT)!.description).toBe('JEWEL BOX HARROGATE')
  expect(row(current().state.document, UNSORTED_GIFT)!.description).toBe(SURPRISE_LABEL)
})

it('shows a purchase when its reveal time comes, without reading the marks again', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  api.readSurprises.mockResolvedValue(loaded(mark(GIFT, { revealOn: '2026-11-11', revealAt: '2026-11-11T00:00:00.000Z' }), mark(UNSORTED_GIFT, { revealOn: '2026-11-12', revealAt: '2026-11-12T00:00:00.000Z' })))
  const { current } = await open(ben)
  expect(row(current().state.document, GIFT)!.description).toBe(SURPRISE_LABEL)

  await act(async () => { vi.advanceTimersByTime(12 * 3600_000 - 1) })
  expect(row(current().state.document, GIFT)!.description).toBe(SURPRISE_LABEL)
  await act(async () => { vi.advanceTimersByTime(1) })
  expect(row(current().state.document, GIFT)!.description).toBe('JEWEL BOX HARROGATE')
  expect(row(current().state.document, GIFT_REFUND)!.description).toBe('JB RETURNS DESK LEEDS')
  expect(row(current().state.document, UNSORTED_GIFT)!.description).toBe(SURPRISE_LABEL)

  await act(async () => { vi.advanceTimersByTime(24 * 3600_000) })
  expect(row(current().state.document, UNSORTED_GIFT)!.description).toBe('CHOCOLATIER BATH')
  expect(current().surprises.hidden.size).toBe(0)
  expect(api.readSurprises).toHaveBeenCalledTimes(1)
})

it('waits out a reveal further off than one timer can run', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  const timeout = vi.spyOn(window, 'setTimeout')
  api.readSurprises.mockResolvedValue(loaded(mark(GIFT, { revealOn: '2026-12-25', revealAt: '2026-12-25T00:00:00.000Z' })))
  const { current } = await open(ben)
  for (const [, delay] of timeout.mock.calls) expect(delay ?? 0).toBeLessThan(2 ** 31)

  await act(async () => { vi.advanceTimersByTime(44 * 24 * 3600_000) })
  expect(row(current().state.document, GIFT)!.description).toBe(SURPRISE_LABEL)
  await act(async () => { vi.advanceTimersByTime(12 * 3600_000) })
  expect(row(current().state.document, GIFT)!.description).toBe('JEWEL BOX HARROGATE')
  for (const [, delay] of timeout.mock.calls) expect(delay ?? 0).toBeLessThan(2 ** 31)
  expect(api.readSurprises).toHaveBeenCalledTimes(1)
})

it('shows the purchaser everything, with their own marks', async () => {
  api.readSurprises.mockResolvedValue(loaded(mark(GIFT, { revealOn: '2026-12-25', revealAt: '2026-12-25T00:00:00.000Z' }), mark(BEN_UNSORTED, { purchaserId: 'ben', revealedAt: '2026-11-09T20:00:00.000Z' })))
  const { real, current } = await openAs(ada)
  const { state, surprises } = current()
  expect(state.document).toBe(real)
  expect(surprises.hidden.size).toBe(0)
  expect(surprises.markOf(GIFT)).toEqual(mark(GIFT, { revealOn: '2026-12-25', revealAt: '2026-12-25T00:00:00.000Z' }))
  expect(surprises.markOf(BEN_UNSORTED)).toBeUndefined()
  expect(surprises.markOf(UNSORTED_GIFT)).toBeUndefined()
})

it('lets an adult mark only their own purchases and refunds', async () => {
  const { current } = await openAs(ada)
  const { canMark } = current().surprises
  expect(canMark({ kind: 'purchase', personId: 'ada' })).toBe(true)
  expect(canMark({ kind: 'refund', personId: 'ada' })).toBe(true)
  expect(canMark({ kind: 'payment', personId: 'ada' })).toBe(false)
  expect(canMark({ kind: 'purchase', personId: 'ben' })).toBe(false)
  expect(canMark({ kind: 'purchase' })).toBe(false)
})

it('marks, changes the day and reveals for the signed-in adult, reading the marks again each time', async () => {
  const { current } = await openAs(ada)
  const refused = { kind: 'refused' as const }
  api.readSurprises.mockResolvedValue(loaded(mark(GIFT), mark(UNSORTED_GIFT), mark(ADA_UNSORTED, { revealOn: '2026-12-25' })))
  await act(async () => { await expect(current().surprises.mark(ADA_UNSORTED, '2026-12-25')).resolves.toEqual({ kind: 'done' }) })
  expect(api.markSurprise).toHaveBeenCalledExactlyOnceWith(ada, ADA_UNSORTED, '2026-12-25')
  expect(api.readSurprises).toHaveBeenCalledTimes(2)
  // The answer comes with the marks already read.
  expect(current().surprises.markOf(ADA_UNSORTED)).toEqual(mark(ADA_UNSORTED, { revealOn: '2026-12-25' }))

  await act(async () => { await expect(current().surprises.setDay(ADA_UNSORTED, null)).resolves.toEqual({ kind: 'done' }) })
  expect(api.setSurpriseDay).toHaveBeenCalledExactlyOnceWith(ada, ADA_UNSORTED, null)
  expect(api.readSurprises).toHaveBeenCalledTimes(3)

  api.revealSurprise.mockResolvedValue(refused)
  await act(async () => { await expect(current().surprises.reveal(ADA_UNSORTED)).resolves.toEqual(refused) })
  expect(api.revealSurprise).toHaveBeenCalledExactlyOnceWith(ada, ADA_UNSORTED)
  expect(api.readSurprises).toHaveBeenCalledTimes(4)
})

it('keeps the edit functions it hands out the same from one draw to the next', async () => {
  const { current, redraw } = await openAs(ben)
  const before = current()
  await redraw()
  const after = current()
  for (const name of ['setDocument', 'captureEditBase', 'applyFromBase', 'reviewDraft'] as const) expect(after.state[name]).toBe(before.state[name])
  expect(after.state.document).toBe(before.state.document)
  expect(after.surprises).toBe(before.surprises)
  expect(after.state.retry).toBe(before.state.retry)
})

it('stops listening and waiting when the screen goes', async () => {
  const { view } = await openAs(ben)
  view.unmount()
  window.dispatchEvent(new Event('focus'))
  expect(api.readSurprises).toHaveBeenCalledTimes(1)
})
