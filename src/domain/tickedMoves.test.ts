import { expect, it } from 'vitest'
import { amexScene } from '../test/amexScene'

const MADE: [string, 'north' | 'straight'][] = [['North', 'north'], ['someone', 'straight']]

for (const main of [undefined, 'groceries']) {
  const where = main ? 'from a main balance' : 'from a pot'
  it(`asks nothing more once a tick covers what's due since North moved some, ${where}`, () => {
    const at = amexScene(main); at.on(1); at.buy(2000); at.on(1, 10); at.north(2000); expect(at.left()).toEqual([])
    at.on(3); at.buy(3000); expect(at.left()).toEqual(['pot:groceries 3000']); at.on(3, 10); at.tick(); expect(at.left()).toEqual([])
  })
  it(`never lets a tick use what North moves within the hour, ${where}`, () => {
    const at = amexScene(main); at.on(1); at.buy(3000); at.on(1, 10); at.tick(); expect(at.left()).toEqual([])
    at.on(1, 10, 10); at.buy(2000); expect(at.left()).toEqual(['pot:groceries 2000']); at.on(1, 10, 20); at.north(2000); expect(at.left()).toEqual([])
  })
  it(`or two hours later, ${where}`, () => {
    const at = amexScene(main); at.on(1); at.buy(3000); at.on(1, 10); at.tick(); at.on(1, 12); at.buy(2000); at.north(2000); expect(at.left()).toEqual([])
  })
}

it('never lets a tick use what someone moved for an earlier purchase', () => {
  const at = amexScene(); at.on(1); at.buy(2000); at.on(1, 10); at.straight(2000); expect(at.left()).toEqual([])
  at.on(3); at.buy(3000); at.on(3, 10); at.tick(); expect(at.left()).toEqual([])
})

it.each(MADE)('ticks the rest of one that %s moved in part', (_, how) => {
  const at = amexScene(); at.on(1); at.buy(5000); at.on(1, 10); at[how](2000); expect(at.left()).toEqual(['pot:groceries 3000'])
  at.on(1, 11); at.tick(); expect(at.left()).toEqual([])
  at.untick(); expect(at.left()).toEqual(['pot:groceries 3000'])
})

it('counts money by hand once when the bank shows it within the hour after the tick', () => {
  const at = amexScene(); at.on(1); at.buy(3000); at.on(1, 10); at.tick(); at.on(1, 10, 30); at.straight(3000)
  at.on(2); at.buy(3000); expect(at.left()).toEqual(['pot:groceries 3000'])
})

it('counts money that went by the main balance once, though the tick was for a pot', () => {
  const at = amexScene('holidays'); at.on(1); at.buy(3000); at.on(1, 9, 30); at.push('groceries', -9000); at.push('amex-pot', 3000); at.on(1, 10); at.tick()
  at.on(4); at.buy(3000, 'holidays'); expect(at.left()).toEqual(['pot:holidays 3000'])
})

it('leaves the main balance its own when a pot is ticked', () => {
  const at = amexScene('holidays'); at.on(1); at.buy(5000, 'holidays'); at.push('amex-pot', 5000); expect(at.left()).toEqual([])
  at.on(3); at.buy(3000); at.tick(); expect(at.left()).toEqual([])
})

it('ticks money going back, and asks for nothing already moved', () => {
  const at = amexScene('holidays'); at.on(1); at.buy(5000); at.on(1, 10); at.north(5000)
  at.on(3); at.buy(-2000); expect(at.left()).toEqual(['pot:groceries 2000']); at.on(3, 10); at.tick(); expect(at.left()).toEqual([])
  at.untick(); at.on(3, 11); at.straight(-2000); expect(at.left()).toEqual([])
})

it.each(MADE)('ticks what’s due after %s moved some back out, without using what had gone in', (_, how) => {
  const at = amexScene(); at.on(1); at.buy(5000); at.on(1, 10); at.straight(5000)
  at.on(2); at.buy(-3000); at.on(2, 10); at[how](-3000); expect(at.left()).toEqual([])
  at.on(3); at.buy(1500); at.on(3, 10); at.tick(); expect(at.left()).toEqual([])
})

it('ticks what’s due back after some moved in, without using what had gone out', () => {
  const at = amexScene(); at.on(1); at.buy(5000); at.on(1, 10); at.straight(5000); at.on(2); at.buy(-3000); at.on(2, 10); at.straight(-3000)
  at.on(3); at.buy(4000); at.on(3, 10); at.straight(4000); at.on(4); at.buy(-1000); at.on(4, 10); at.tick(); expect(at.left()).toEqual([])
})

it('uses nothing moved by hand before the tick when North moves more within the hour after it', () => {
  const at = amexScene(); at.on(1); at.buy(5000); at.on(1, 10); at.straight(5000)
  at.on(3); at.buy(1500); at.on(3, 10); at.tick(); at.on(3, 10, 10); at.buy(3500); at.on(3, 10, 20); at.north(3500); expect(at.left()).toEqual([])
})

it.each(MADE)('uses nothing for an earlier purchase, moved by %s, when that’s sorted again', (_, how) => {
  const at = amexScene(); at.on(1); at.buy(5000); at.on(1, 10); at[how](5000); at.on(2); at.buy(3000); at.on(2, 10); at.tick(); expect(at.left()).toEqual([])
  at.on(3); at.sortAgain(() => 0); expect(at.left()).toEqual([])
  at.sortAgain(() => 0, 'holidays'); at.on(4); at.buy(5000); expect(at.left().filter(row => row.includes('groceries'))).toEqual([])
})

it('uses what went by the main balance long before the tick', () => {
  const at = amexScene('holidays'); at.on(1); at.buy(3000); at.on(1, 9, 30); at.push('groceries', -9000); at.push('amex-pot', 3000); at.on(1, 20); at.tick()
  at.on(4); at.buy(3000, 'holidays'); expect(at.left()).toEqual(['pot:holidays 3000'])
})

it('uses nothing moved straight to finish the one it ticked, when an earlier purchase is sorted again', () => {
  const at = amexScene(); at.on(1); at.buy(5000); at.on(2, 10); at.push('groceries', -9000); at.on(2, 10, 5); at.push('amex-pot', 4000); at.on(2, 10, 20); at.straight(1000); expect(at.left()).toEqual(['pot:groceries 4000'])
  at.on(2, 10, 30); at.tick(); expect(at.left()).toEqual([]); at.on(5); at.buy(2000); at.north(2000); at.on(6); at.sortAgain(() => 0); expect(at.left()).toEqual([])
})

it('counts one ticked while its pot was being linked as it always has, from the oldest money', () => {
  const at = amexScene(); at.on(1); at.buy(3000); at.on(1, 10); at.straight(3000); at.on(2); at.tickUnlinked(); at.on(3); at.buy(3000)
  expect(at.left()).toEqual(['pot:groceries 3000'])
})

it.each(MADE)('uses nothing for an earlier purchase, moved by %s, once the pot is unlinked', (_, how) => {
  const at = amexScene(); at.on(1); at.buy(5000); at.on(1, 10); at[how](5000); at.on(2); at.buy(3000); at.on(2, 10); at.tick(); expect(at.left()).toEqual([])
  at.on(3); at.unlink('groceries'); expect(at.left()).toEqual([])
})

it('leaves an older purchase to move that’s first sorted after the tick', () => {
  const at = amexScene(); at.on(3); at.buy(3000); at.on(3, 10); at.tick(); at.on(3, 10, 20); at.straight(3000); expect(at.left()).toEqual([])
  at.on(5); at.buy(3000, 'groceries', '2026-12-01'); expect(at.left()).toEqual(['pot:groceries 3000'])
})
