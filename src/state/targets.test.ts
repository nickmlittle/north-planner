// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import type { SectionTarget } from '../domain/sectionsModel'
import { navigateTo, parseNavigation } from './navigation'
import { targetLocation, type AppTarget } from './targets'

afterEach(() => window.history.replaceState(null, '', '/'))

/** Every Home target (sections plan §2.6) lands on the step it names (K12), with "← Home" (northFromHome). */
const table: Array<[AppTarget, string, Record<string, unknown>]> = [
  [{ view: 'review', step: 'sort' }, '?view=flow&flow=sort', { northStep: 'sort' }],
  [{ view: 'review', step: 'placed', bringIn: true }, '?view=flow&flow=sort', { northStep: 'placed', northBringIn: true }],
  [{ view: 'move' }, '?view=flow&flow=sort', { northStep: 'move' }],
  [{ view: 'questions', person: 'ada' }, '?view=flow&flow=sort&person=ada', { northStep: 'questions' }],
  [{ view: 'bill', key: 'amex:2026-11-24', step: 'pay' }, '?view=spending&section=statements&statement=amex%3A2026-11-24', { northStep: 'pay' }],
  [{ view: 'spending', pot: 'groceries', month: '2026-12' }, '?view=spending&month=2026-12&pot=groceries', {}],
  [{ view: 'spending', month: '2026-11', summary: true }, '?view=spending&month=2026-11', { northMonthSummary: true }],
  [{ view: 'spending', section: 'amex' }, '?view=spending&section=amex', {}],
  [{ view: 'trends', pot: 'groceries' }, '?view=spending&section=trends&pot=groceries', {}],
  [{ flow: 'check' }, '?view=flow&flow=check', {}],
  [{ flow: 'close', month: '2026-11' }, '?view=flow&month=2026-11&flow=close', {}],
  [{ flow: 'payday', month: '2027-01', person: 'ben' }, '?view=flow&month=2027-01&flow=payday&person=ben', {}],
  [{ view: 'plan', month: '2027-01' }, '?view=plan&month=2027-01', {}],
  [{ view: 'plan', month: '2027-01', income: true }, '?view=plan&month=2027-01', { northEditIncome: true }],
  [{ view: 'plan', month: '2027-01', tryIt: {} }, '?view=plan&month=2027-01&section=try-it', {}],
  [{ view: 'plan', month: '2027-01', tryIt: { want: 11800 } }, '?view=plan&month=2027-01&section=try-it', { northTryItWant: 11800 }],
  [{ view: 'settings', section: 'income' }, '?view=settings&section=income', {}],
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
  expect(new Set(table.map(([target]) => kinds(target)))).toEqual(new Set(['review', 'move', 'questions', 'bill', 'spending', 'trends', 'flow:check', 'flow:close', 'flow:payday', 'plan', 'settings']))
  expect(parseNavigation('?view=flow&flow=payday&month=2027-01&person=ben')).toMatchObject({ view: 'flow', flow: 'payday', person: 'ben', month: '2027-01' })
})
