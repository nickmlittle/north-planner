import { describe, expect, it } from 'vitest'
import type { SectionPot } from './homeSections'
import { isPinned, setPinned, shownPots } from './pins'

const tracked = (potId: string, attention = false) => ({ kind: 'tracked', potId, name: potId, owner: 'joint', attention }) as SectionPot
const bills = (potId: string, spare?: number, attention = false) =>
  ({ kind: 'bills', potId, name: potId, owner: 'joint', attention, line: { answer: { spare } } }) as SectionPot
const ids = (rows: SectionPot[]) => rows.map(row => row.potId)

describe('setPinned', () => {
  it('pins a pot once', () => {
    const document = setPinned(setPinned({}, 'holiday', true), 'holiday', true)
    expect(document).toEqual({ pins: ['holiday'] })
    expect(isPinned(document, 'holiday')).toBe(true)
    expect(isPinned(document, 'groceries')).toBe(false)
  })

  it('returns the same document when nothing changes', () => {
    const pinned = { pins: ['holiday'] }, none = {}
    expect(setPinned(pinned, 'holiday', true)).toBe(pinned)
    expect(setPinned(none, 'holiday', false)).toBe(none)
  })

  it('drops the key when the last pin goes', () => {
    const two = setPinned(setPinned({ pins: undefined as string[] | undefined }, 'holiday', true), 'groceries', true)
    const one = setPinned(two, 'holiday', false)
    expect(one.pins).toEqual(['groceries'])
    expect(setPinned(one, 'groceries', false)).not.toHaveProperty('pins')
    expect(two.pins).toEqual(['holiday', 'groceries'])
  })
})

describe('shownPots', () => {
  const pots = [bills('short', -100, true), bills('unchecked'), tracked('over', true), tracked('holiday'), bills('covered', 100), tracked('groceries')]

  it('shows the pinned pots, plus any needing attention or never checked, in their order', () => {
    const { shown, hidden } = shownPots({ pins: ['groceries'] }, pots)
    expect(ids(shown)).toEqual(['short', 'unchecked', 'over', 'groceries'])
    expect(ids(hidden)).toEqual(['holiday', 'covered'])
  })

  it.each([
    ['nothing pinned', undefined],
    ['only a pot that has gone', ['deleted']],
    ['only a pot in another section', ['ben-fun']],
  ])('shows every pot with %s', (_, pins) => {
    expect(shownPots({ pins }, pots)).toEqual({ shown: pots, hidden: [] })
  })
})
