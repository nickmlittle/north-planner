import { carriedOverByMonth } from './potSum'
import { potReferences } from './potRemoval'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument } from './budgetDocument'
import { cardTracker, destinationKey } from './cardTracker'
import { bufferBalance } from './buffer'
import { checkPotBalance, potBalance } from './potBalances'
import { extraBack, firstChoice, recordTopUp, recordPotMove, removePotMove, topUpPlan, topUpSources } from './topUp'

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
    expect(keys).toEqual(['account:joint', 'pot:bills', 'pot:holidays', 'pot:amex-pot', 'account:saving', 'pot:emergency', 'account:ada', 'pot:ada-spend', 'account:ben', 'pot:ben-spend'])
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

describe('Where a top-up comes from', () => {
  const keys = (target: Parameters<typeof topUpSources>[1]) => topUpSources(seed(), target, TODAY).map(row => destinationKey(row.source))

  it('keeps Monzo Joint first for a household pot, with the adults’ own after the household’s', () => {
    expect(keys(GROCERIES)).toEqual(['account:joint', 'pot:bills', 'pot:holidays', 'pot:amex-pot', 'account:saving', 'pot:emergency', 'account:ada', 'pot:ada-spend', 'account:ben', 'pot:ben-spend'])
  })

  it('lists the short pot’s own side first, otherwise in the same order', () => {
    const sources = topUpSources(seed(), { kind: 'pot', potId: 'ada-spend' }, TODAY)
    expect(sources.map(row => destinationKey(row.source))).toEqual(['account:ada', 'account:joint', 'pot:bills', 'pot:groceries', 'pot:holidays', 'pot:amex-pot', 'account:ben', 'pot:ben-spend', 'account:saving', 'pot:emergency'])
    expect(sources.map(row => row.side).slice(0, 3)).toEqual(['ada', 'household', 'household'])
  })

  it('says how far a spending pot would be behind an even pace after, only with current spending', () => {
    const find = (today: string, potId: string) => topUpSources(seed(), { kind: 'pot', potId: 'bills' }, today).find(row => destinationKey(row.source) === `pot:${potId}`)!
    const groceries = find(TODAY, 'groceries')
    // Never less than nothing, and each pound taken is a pound further behind.
    expect(groceries.fasterAfterPence!(-1_000_000)).toBe(0)
    const more = groceries.fasterAfterPence!(1_000_000)
    expect(more).toBeGreaterThan(900_000)
    expect(more % 100).toBe(0)
    expect(groceries.fasterAfterPence!(1_000_100) - more).toBe(100)
    // The joint account and a savings pot aren't spending pots, and a late upload says nothing.
    expect(find(TODAY, 'emergency').fasterAfterPence).toBeUndefined()
    expect(find('2026-11-28', 'groceries').fasterAfterPence).toBeUndefined()
  })
})

describe('Finding money for a pot', () => {
  const HOLIDAYS = { kind: 'pot', potId: 'holidays' } as const
  const at = (day: string) => new Date(`2026-12-${day}T12:00:00Z`)
  const checked = () => checkPotBalance(checkPotBalance(seed(), 'holidays', 50000, at('01'), { reason: 'other', note: 'kept' }), 'bills', 100000, at('01'))

  it('is saved as a move between the two, leaving both pots’ checks as they were', () => {
    const before = checked()
    const next = recordPotMove(before, { id: 'm1', from: HOLIDAYS, to: { kind: 'pot', potId: 'bills' }, pence: 2500 }, at('09'))
    expect(potBalance(next, 'bills', '2026-12-09').balancePence).toBe(potBalance(before, 'bills', '2026-12-09').balancePence! + 2500)
    expect(potBalance(next, 'holidays', '2026-12-09').balancePence).toBe(potBalance(before, 'holidays', '2026-12-09').balancePence! - 2500)
    expect(cardTracker(next).pots.holidays!.checkedBalance).toEqual(cardTracker(before).pots.holidays!.checkedBalance)
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(next)))!.card!.potMoves).toHaveLength(1)
    expect(potBalance(removePotMove(next, 'm1'), 'holidays', '2026-12-09').balancePence).toBe(potBalance(before, 'holidays', '2026-12-09').balancePence)
  })

  it('counts in each pot’s carried-over total, and keeps either pot from being deleted', () => {
    const before = checked()
    const next = recordPotMove(before, { id: 'm1', from: HOLIDAYS, to: { kind: 'pot', potId: 'bills' }, pence: 2500 }, at('09'))
    const total = (document: typeof before) => carriedOverByMonth(document, 'holidays', '2026-12', '2026-12-09').totalPence
    expect(total(next)).toBe(total(before) - 2500)
    expect(potReferences(next, 'holidays').other).toBe(potReferences(before, 'holidays').other + 1)
  })

  it('takes from an account’s main balance on top of what has already moved since its check', () => {
    let document = seed()
    document = { ...document, card: { ...cardTracker(document), accounts: { joint: { checkedBalance: { pence: 500000, at: at('01').toISOString() } } } } }
    document = recordPotMove(document, { id: 'a', from: JOINT, to: HOLIDAYS, pence: 100000 }, at('05'))
    document = recordPotMove(document, { id: 'b', from: JOINT, to: { kind: 'pot', potId: 'bills' }, pence: 2500 }, at('09'))
    expect(bufferBalance({ ...document, card: { ...cardTracker(document), cards: cardTracker(document).cards.map(card => ({ ...card, bufferDestination: JOINT })) } }, '2026-12-09')!.balancePence).toBe(397500)
  })
})
