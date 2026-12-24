import { describe, expect, it } from 'vitest'
import { amexScene } from '../test/amexScene'
import { baselineDocument } from '../test/baseline'
import { decodeBudgetDocument } from './budgetDocument'
import { seeByHand } from './byHandSeen'

describe('what was moved by hand', () => {
  it('has nothing with nothing to move, or nothing moved by hand', () => {
    const at = amexScene(); at.on(1); at.push('groceries', -3000)
    expect(at.byHand()).toEqual(['quiet', undefined])
    at.on(2); at.buy(2000); expect(at.byHand()).toEqual(['quiet', '2026-12-02'])
    at.north(1000); expect(at.byHand()).toEqual(['quiet', '2026-12-02'])
  })

  it('starts on the day of the oldest purchase to move, and then of North’s last moves', () => {
    const at = amexScene(); at.on(2); at.buy(9000); at.on(3); at.push('groceries', -500); at.on(4); at.north(2000); at.on(5); at.push('groceries', -700)
    expect(at.byHand()).toEqual(['asks', '2026-12-04', '700 from groceries'])
    at.norths.length = 0
    expect(at.byHand()).toEqual(['asks', '2026-12-02', '500 from groceries', '700 from groceries'])
  })

  it('lists what left a pot with money to move, and not another’s', () => {
    const at = amexScene(); at.on(1); at.buy(3000); at.push('holidays', -3000); at.push('groceries', -1000);
    at.push('groceries', -1500, { label: 'bill' })
    expect(at.byHand()).toEqual(['asks', '2026-12-01', '1000 from groceries'])
  })

  it('lists a move straight to another pot, once', () => {
    const at = amexScene(); at.on(1); at.buy(3000); at.push('groceries', -1000, { pairId: 'p' }); at.push('holidays', 1000, { pairId: 'p' })
    expect(at.byHand()).toEqual(['asks', '2026-12-01', '1000 from groceries to holidays'])
  })

  it('leaves out what North counts, and lists what it can’t', () => {
    const at = amexScene(); at.on(1); at.buy(3000); at.buy(2000, 'holidays'); at.on(1, 10); at.straight(3000)
    expect(at.byHand()).toEqual(['quiet', '2026-12-01'])
    // More than was due, so some of it is over.
    at.straight(2500, 'bills'); expect(at.byHand()).toEqual(['asks', '2026-12-01', '2500 from bills to amex-pot'])
  })

  it('always lists money out of the Amex pot, unless it paid the card', () => {
    const at = amexScene(); at.on(1); at.buy(5000); at.north(5000); at.on(2); at.buy(1000, 'holidays'); at.straight(-2000)
    expect(at.byHand()).toEqual(['asks', '2026-12-01', '2000 from amex-pot to groceries'])
    const { providerId } = at.push('amex-pot', -4321); at.answer(providerId, { kind: 'refund-back' })
    expect(at.byHand()).toContain('4321 from amex-pot')
    at.answer(providerId, { kind: 'planned', statementKey: 'amex:2026-11-24' }); expect(at.byHand()).not.toContain('4321 from amex-pot')
  })

  it('has North move all that’s due once someone says on Home which pot a refund went back to by hand', () => {
    const at = amexScene(); at.on(1); at.buy(3500); at.north(3500); at.on(3); at.buy(-2500); const { providerId } = at.push('amex-pot', -2500); at.push('groceries', 2500)
    at.on(4); at.buy(9000); expect(at.left()).toEqual(['pot:groceries 6500']); expect(at.byHand()).toContain('2500 from amex-pot')
    at.answer(providerId, { kind: 'between-pots', otherPotId: 'groceries' }); expect(at.left()).toEqual(['pot:groceries 9000'])
    at.north(9000); at.on(5); at.buy(-3000); expect(at.left()).toEqual(['pot:groceries 3000'])
  })

  it('keeps showing what a tick was about, and asks until that’s answered', () => {
    const at = amexScene(); at.on(1); at.buy(3000); at.buy(2000, 'holidays'); at.on(1, 10); at.push('groceries', -9000); at.push('amex-pot', 3000)
    const before = at.byHand(); expect(before).toEqual(['asks', '2026-12-01', '9000 from groceries', '3000 to amex-pot'])
    at.on(1, 11); at.tick(); expect(at.byHand()).toEqual(before); at.untick(); expect(at.byHand()).toEqual(before)
  })

  it('leaves out what someone has explained on Home', () => {
    const at = amexScene(); at.on(1); at.buy(3000); const { providerId } = at.push('groceries', -1000)
    at.answer(providerId, { kind: 'spent' }); expect(at.byHand()).toEqual(['quiet', '2026-12-01'])
    at.answer(providerId, { kind: 'ask' }); expect(at.byHand()).toEqual(['asks', '2026-12-01', '1000 from groceries'])
  })

  it('lists what someone moved just after a tick, which the tick can’t have been about', () => {
    const at = amexScene(); at.on(1); at.buy(3000); at.on(1, 10); at.tick(); at.on(1, 10, 20); at.buy(3000); at.on(1, 10, 30); at.straight(3000)
    expect(at.left()).toEqual(['pot:groceries 3000']); expect(at.byHand()).toEqual(['asks', '2026-12-01', '3000 from groceries to amex-pot'])
  })

  it('has North’s own money that was left half-way, whatever its date, until nothing from then is to move', () => {
    const at = amexScene(); at.on(1); at.buy(3000); const half = at.half(3000)
    expect(at.byHand()).toEqual(['quiet', '2026-12-01'])
    half.state = 'left'; expect(at.byHand()).toEqual(['asks', '2026-12-01', '3000 from groceries North'])
    at.on(5); at.north(1000); expect(at.byHand()).toEqual(['asks', '2026-12-01', '3000 from groceries North'])
    at.on(6); at.tick(); at.seen(); at.on(7); at.buy(1000); expect(at.byHand()).toEqual(['quiet', '2026-12-05'])
  })

  it('keeps North’s own money that was left half-way until someone has answered, though what’s left to move is newer', () => {
    const at = amexScene(); at.on(1); at.buy(2000); const half = at.half(2000); half.state = 'left'
    at.on(3); at.buy(5000); at.on(3, 10); at.straight(5000)
    expect(at.left()).toEqual(['pot:groceries 2000']); expect(at.byHand()).toEqual(['asks', '2026-12-01', '2000 from groceries North'])
    at.seen(); expect(at.byHand()[0]).toBe('quiet')
  })

  it('has North’s own money that was left half-way though its purchase is now for another pot, until someone has answered', () => {
    const at = amexScene(); at.on(1); at.buy(2000, 'holidays'); const half = at.half(2000, 'holidays'); half.state = 'left'; at.on(1, 11); at.sortAgain(() => 0, 'groceries')
    expect(at.left()).toEqual(['pot:groceries 2000']); expect(at.byHand()).toEqual(['asks', '2026-12-01', '2000 from holidays North'])
    at.seen(); expect(at.byHand()).toEqual(['quiet', '2026-12-01'])
  })

  it('asks again about North’s own money once its pot has something to move, if it had nothing to tick when that was answered', () => {
    const at = amexScene(); at.on(1); at.buy(1000, 'holidays'); const half = at.half(1000, 'holidays'); half.state = 'left'
    at.on(2); at.buy(-1000, 'holidays'); at.buy(3000); expect(at.byHand()).toEqual(['asks', '2026-12-01', '1000 from holidays North'])
    at.seen(); expect(at.byHand()[0]).toBe('quiet')
    at.on(3); at.buy(3500, 'holidays'); expect(at.byHand()).toEqual(['asks', '2026-12-01', '1000 from holidays North'])
    at.seen(); expect(at.byHand()[0]).toBe('quiet')
    // Its pot has nothing to move again, and that was already answered.
    at.on(4); at.north(3500, 'holidays'); expect(at.byHand()[0]).toBe('quiet')
  })

  it('asks about North’s own money once it’s left half-way, though something newer has been answered for', () => {
    const at = amexScene(); at.on(1); at.buy(1000, 'holidays'); const half = at.half(1000, 'holidays')
    at.on(2); at.buy(3000); at.push('groceries', -500); expect(at.byHand()).toEqual(['asks', '2026-12-01', '500 from groceries']); at.seen()
    half.state = 'left'; expect(at.byHand()).toEqual(['asks', '2026-12-01', '1000 from holidays North', '500 from groceries'])
    at.seen(); expect(at.byHand()[0]).toBe('quiet')
    at.on(4); at.push('groceries', -700); expect(at.byHand()[0]).toBe('asks')
  })

  it('keeps what’s newer than the last answer, though what’s left to move is newer still, until someone has answered', () => {
    const at = amexScene(); at.on(1); at.buy(1000); at.push('groceries', -500); at.seen()
    at.on(2); at.buy(3000); at.push('groceries', -9000); at.push('amex-pot', 3000)
    at.on(5); at.buy(4500); at.on(5, 10); at.straight(5500)
    expect(at.left()).toEqual(['pot:groceries 3000']); expect(at.byHand()).toEqual(['asks', '2026-12-02', '9000 from groceries', '3000 to amex-pot'])
    at.seen(); expect(at.byHand()).toEqual(['quiet', '2026-12-05'])
  })
})

describe('the question', () => {
  it('is asked once, and again only for something newer', () => {
    const at = amexScene(); at.on(1); at.buy(3000); at.push('groceries', -1000); at.seen()
    expect(at.byHand()).toEqual(['quiet', '2026-12-01', '1000 from groceries'])
    at.on(2); at.push('groceries', -400); expect(at.byHand()[0]).toBe('asks')
  })

  it('keeps its answer in the budget, by list, and drops one it can’t read', () => {
    const move = (at: string) => ({ key: 'k', at, pence: 1 }), document = seeByHand(baselineDocument(), 'amex', [move('2026-12-02T09:00:00.000Z'), move('2026-12-01T09:00:00.000Z')])
    expect(document.byHandSeen).toEqual({ amex: '2026-12-02T09:00:00.000Z' })
    expect(seeByHand(document, 'payday', [move('2026-12-01T10:00:00.000Z')]).byHandSeen).toEqual({ amex: '2026-12-02T09:00:00.000Z', payday: '2026-12-01T10:00:00.000Z' })
    expect(seeByHand(document, 'amex', [move('2026-12-01T10:00:00.000Z')])).toBe(document)
    const read = (byHandSeen: unknown) => decodeBudgetDocument(JSON.parse(JSON.stringify({ ...baselineDocument(), byHandSeen })))
    expect(read(document.byHandSeen)!.byHandSeen).toEqual(document.byHandSeen)
    for (const bad of ['x', { amex: 'soon' }, { amex: 3 }, null]) expect(read(bad)).toEqual(baselineDocument())
  })
})
