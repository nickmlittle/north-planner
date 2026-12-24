// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import type { SectionTarget } from '../domain/sectionsModel'
import { navigateTo, parseNavigation } from './navigation'
import { targetLocation, type AppTarget } from './targets'

afterEach(() => window.history.replaceState(null, '', '/'))

/** Every Home target lands on the step it names, with "← Home" (northFromHome). */
const table: Array<[AppTarget, string, Record<string, unknown>]> = [
  [{ view: 'review', step: 'sort' }, '?view=flow&flow=sort', { northStep: 'sort' }],
  [{ view: 'review', step: 'placed', bringIn: true }, '?view=flow&flow=sort', { northStep: 'placed', northBringIn: true }],
  [{ view: 'move' }, '?view=flow&flow=moves', {}],
  [{ view: 'questions', person: 'ada' }, '?view=flow&flow=questions&person=ada', { northStep: 'questions' }],
  [{ view: 'explain' }, '?view=flow&flow=explain', {}],
  [{ view: 'bill', key: 'amex:2026-11-24', step: 'pay' }, '?view=flow&flow=pay&statement=amex%3A2026-11-24', { northStep: 'pay' }],
  [{ view: 'spending', pot: 'groceries', month: '2026-12' }, '?view=spending&month=2026-12&pot=groceries', {}],
  [{ view: 'spending' }, '?view=spending', {}],
  [{ flow: 'check' }, '?view=flow&flow=check', {}],
  [{ flow: 'payday', month: '2027-01', person: 'ben' }, '?view=flow&month=2027-01&flow=payday&person=ben', {}],
  [{ flow: 'transfers', month: '2027-01' }, '?view=flow&month=2027-01&flow=transfers', {}],
  [{ flow: 'update' }, '?view=flow&flow=update', {}],
  [{ flow: 'update', account: 'amex' }, '?view=flow&flow=update', { northUpdate: 'amex' }],
  [{ flow: 'setup' }, '?view=flow&flow=setup', {}],
  [{ flow: 'setup', approve: 'of-ada' }, '?view=flow&flow=setup', { northSetup: { approve: 'of-ada' } }],
  [{ flow: 'transfers', month: '2027-01', joint: true }, '?view=flow&month=2027-01&flow=transfers&person=household', {}],
  [{ view: 'plan', month: '2027-01' }, '?view=plan&month=2027-01', {}],
  [{ view: 'plan', month: '2027-01', income: true }, '?view=plan&month=2027-01', { northEditIncome: true }],
  [{ view: 'settings', section: 'rules' }, '?view=settings&section=rules', {}],
]

it.each(table)('%o lands on %s', (target, search, extra) => {
  window.history.replaceState(null, '', '/?view=home')
  const { to, state } = targetLocation(target)
  navigateTo(to, { historyState: state })
  expect(window.location.search).toBe(search)
  expect(window.history.state).toEqual({ northFromHome: true, ...extra })
})

it('covers every kind of target the app opens', () => {
  const kinds = (target: SectionTarget) => 'flow' in target ? `flow:${target.flow}` : target.view
  expect(new Set(table.map(([target]) => kinds(target)))).toEqual(new Set(['review', 'move', 'questions', 'explain', 'bill', 'spending', 'flow:check', 'flow:payday', 'flow:transfers', 'flow:setup', 'flow:update', 'plan', 'settings']))
  expect(parseNavigation('?view=flow&flow=payday&month=2027-01&person=ben')).toMatchObject({ view: 'flow', flow: 'payday', person: 'ben', month: '2027-01' })
})
