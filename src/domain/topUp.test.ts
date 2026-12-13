import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument } from './budgetDocument'
import { cardTracker, destinationKey } from './cardTracker'
import { bufferBalance } from './buffer'
import { potBalance } from './potBalances'
import { extraBack, firstChoice, recordTopUp, topUpPlan, topUpSources } from './topUp'

/** Ada and Ben's baseline (example figures): the Amex is paid from Monzo Joint, and Bills was checked Sat 31 Oct. */
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-11-11'
const JOINT = { kind: 'account', accountId: 'joint' } as const
const GROCERIES = { kind: 'pot', potId: 'groceries' } as const

describe('Topping up a short pot (no buffer)', () => {
  it('lists Monzo Joint’s main balance first, then the rest, without the target', () => {
    const sources = topUpSources(seed(), GROCERIES, TODAY)
    expect(sources[0]).toMatchObject({ source: JOINT, label: 'Monzo Joint' })
    const keys = sources.map(row => destinationKey(row.source))
    expect(keys).toEqual(['account:joint', 'pot:bills', 'pot:holidays', 'pot:amex-pot', 'account:ada', 'pot:ada-spend', 'account:ben', 'pot:ben-spend', 'account:saving', 'pot:emergency'])
    expect(keys).not.toContain('pot:groceries')
    // A pot North has checked shows what North has in it.
    expect(sources.find(row => destinationKey(row.source) === 'pot:bills')!.northHasPence).toEqual(expect.any(Number))
  })

  it('lists Monzo Joint first even when the card names a buffer pot', () => {
    const document = seed()
    document.card!.cards[0]!.bufferDestination = { kind: 'pot', potId: 'holidays' }
    expect(topUpSources(document, GROCERIES, TODAY)[0]!.source).toEqual(JOINT)
  })

  it('keeps asking while money is still to find', () => {
    expect(topUpPlan(1000, [{ source: JOINT, pence: 600 }])).toEqual({ steps: [{ source: JOINT, pence: 600 }], stillToFindPence: 400 })
    // Each step is capped at what's still short, and a step with nothing left to take goes.
    expect(topUpPlan(1000, [{ source: JOINT, pence: 600 }, { source: { kind: 'pot', potId: 'bills' }, pence: 800 }, { source: { kind: 'pot', potId: 'holidays' }, pence: 50 }]))
      .toEqual({ steps: [{ source: JOINT, pence: 600 }, { source: { kind: 'pot', potId: 'bills' }, pence: 400 }], stillToFindPence: 0 })
  })

  it('takes the whole amount from the first choice by default', () => {
    const sources = topUpSources(seed(), GROCERIES, TODAY)
    const step = firstChoice(sources, 580)!
    expect(step).toEqual({ source: JOINT, pence: 580 })
    expect(topUpPlan(580, [step])).toEqual({ steps: [step], stillToFindPence: 0 })
  })

  it('shows Monzo Joint’s own check when the card’s buffer is elsewhere', () => {
    const document = seed()
    document.card!.cards[0]!.bufferDestination = { kind: 'pot', potId: 'holidays' }
    document.card!.accounts = { joint: { checkedBalance: { pence: 50000, at: '2026-11-10T09:00:00.000Z' } } }
    expect(topUpSources(document, GROCERIES, TODAY)[0]).toMatchObject({ source: JOINT, northHasPence: 50000 })
  })

  it('has no first choice with nowhere to take it from', () => {
    expect(firstChoice([], 580)).toBeUndefined()
  })

  it('allows a source with no known balance', () => {
    // Monzo Joint's main balance has never been checked: North can't say what's in it, and it's still the first choice.
    const joint = topUpSources(seed(), GROCERIES, TODAY)[0]!
    expect(joint.northHasPence).toBeUndefined()
    expect(topUpPlan(2500, [{ source: joint.source, pence: 2500 }]).stillToFindPence).toBe(0)
  })

  it('moves the Amex pot’s extra back to Monzo Joint', () => {
    expect(extraBack(seed(), 580)).toEqual({ from: { kind: 'pot', potId: 'amex-pot' }, to: JOINT, pence: 580, text: 'Move £5.80 back to Monzo Joint' })
    expect(extraBack(seed(), 0)).toBeUndefined()
  })

  it('uses the card paid from a pot, as the card loop does, when another card comes first', () => {
    const document = seed()
    const other = { ...document.card!.cards[0]!, id: 'other-card' }
    delete other.setAside
    document.card!.cards.unshift(other)
    expect(extraBack(document, 580)?.from).toEqual({ kind: 'pot', potId: 'amex-pot' })
  })

  it('records a top-up of the Amex pot against each source, so each source holds less', () => {
    const document = seed()
    const DAY = '2026-12-09'
    // Monzo Joint's main balance is the card's buffer here, checked before the move.
    document.card!.accounts = { ...document.card!.accounts, joint: { checkedBalance: { pence: 50000, at: '2026-12-01T09:00:00.000Z' } } }
    const joint = bufferBalance(document, DAY)!.balancePence!
    const bills = potBalance(document, 'bills', DAY).balancePence!
    const amex = potBalance(document, 'amex-pot', DAY).balancePence!
    const next = recordTopUp(document, { kind: 'pot', potId: 'amex-pot' }, [{ source: JOINT, pence: 200 }, { source: { kind: 'pot', potId: 'bills' }, pence: 380 }], new Date('2026-12-09T09:00:00.000Z'))
    expect(potBalance(next, 'bills', DAY).balancePence).toBe(bills - 380)
    expect(potBalance(next, 'amex-pot', DAY).balancePence).toBe(amex + 580)
    expect(bufferBalance(next, DAY)!.balancePence).toBe(joint - 200)
    expect(cardTracker(next).gapMoves?.slice(-2).map(row => [row.pence, row.destination])).toEqual([[-200, JOINT], [-380, { kind: 'pot', potId: 'bills' }]])
  })
})
