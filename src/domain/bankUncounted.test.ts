import { describe, expect, it } from 'vitest'
import { bankMove, linked, reading, without } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import type { AccountData } from './accountData'
import { applyBank, keepBankRecords, withoutBank } from './bankRecords'
import { decodeBudgetDocument } from './budgetDocument'
import { monthPaydayPlans } from './monthStages'
import { paydaySteps, setStepTick, stepStatus } from './transferTicks'

/** A step ticked by hand that setup was told never happened, or didn't happen as ticked. */
const TODAY = '2026-12-09', MONTH = '2026-12'
const base = baselineDocument(), step = paydaySteps(monthPaydayPlans(base, MONTH).plans).find(row => row.potId === 'bills')!, other = paydaySteps(monthPaydayPlans(base, MONTH).plans).find(row => row.potId === 'holidays')!
const ticked = (at = '2026-10-31T09:00:00.000Z') => setStepTick(setStepTick(base, MONTH, step.key, step.amountPence, new Date(at), 'ada'), MONTH, other.key, other.amountPence, new Date('2026-10-31T09:05:00.000Z'), 'ada')
const bank = (moves: AccountData['moves'] = []): AccountData => {
  const data = linked({ bills: reading(60000, '2026-12-09T08:00:00.000Z') })
  return { ...data, links: data.links.map(link => ({ ...link, uncountedTicks: [{ month: MONTH, stepKey: step.key }] })), moves }
}
const status = (document: ReturnType<typeof applyBank>) => stepStatus(document.ticks?.[MONTH], step.key, step.amountPence)

describe('a tick setup was told not to count', () => {
  it('is open again, and comes back untouched before anything is saved', () => {
    const document = ticked(), before = JSON.stringify(document), next = applyBank(document, bank(), TODAY)
    expect(status(next).state).toBe('todo')
    expect(stepStatus(next.ticks![MONTH], other.key, other.amountPence).state).toBe('done')
    expect(JSON.stringify(document)).toBe(before)
    expect(JSON.stringify(withoutBank(document, next))).toBe(before)
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(next)))).toBeNull()
  })

  it('is done once the bank shows the move, and the saved tick still comes back', () => {
    const document = ticked(), next = applyBank(document, bank([bankMove('pay', 'bills', step.amountPence, '2026-12-01T10:00:00.000Z')]), TODAY)
    expect(status(next).state).toBe('done')
    expect(next.ticks![MONTH]![step.key]!.by).toBe('bank:made-up')
    expect(JSON.stringify(withoutBank(document, next))).toBe(JSON.stringify(document))
  })

  it('counts again when it was ticked after the pot was linked', () => {
    const document = ticked('2026-12-02T09:00:00.000Z')
    expect(status(applyBank(document, bank(), TODAY)).state).toBe('done')
  })

  it('keeps a tick made on the screen, and every other edit', () => {
    const document = ticked(), next = applyBank(document, bank(), TODAY)
    const edited = setStepTick(setStepTick(next, MONTH, step.key, 5, new Date('2026-12-09T09:00:00.000Z'), 'ada'), MONTH, other.key, null)
    expect(withoutBank(document, edited).ticks).toEqual({ [MONTH]: { [step.key]: { amountPence: 5, at: '2026-12-09T09:00:00.000Z', by: 'ada' } } })
  })

  it('stays open after the bank is left, and holds on a day before the reading', () => {
    const document = ticked(), data = bank(), kept = keepBankRecords(document, data, without(data, ['bills']), 'ada', new Date('2026-12-09T20:00:00.000Z'))!
    expect(status(kept).state).toBe('todo')
    expect(kept).not.toHaveProperty('uncountedTicks')
    expect(kept.ticks![MONTH]![other.key]).toEqual(document.ticks![MONTH]![other.key])
    expect(applyBank(document, data, '2026-12-08')).toBe(document)
    // Another pot's link ending leaves this one as it was.
    const two = { ...linked({ bills: undefined, holidays: undefined }), moves: [] }
    const both: AccountData = { ...two, links: [bank().links[0]!, two.links[1]!], readings: [{ sourceId: 'source-bills', ...reading(60000, '2026-12-09T08:00:00.000Z') }, { sourceId: 'source-holidays', ...reading(100, '2026-12-09T08:00:00.000Z') }] }
    expect(keepBankRecords(document, both, without(both, ['holidays']), 'ada', new Date('2026-12-09T20:00:00.000Z'))!.ticks).toEqual(document.ticks)
  })
})
