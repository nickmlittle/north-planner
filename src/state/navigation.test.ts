// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { currentMonth, hasLegacyParams, navigateTo, parseNavigation, rewriteLegacyLink, spendingPot, spendingView } from './navigation'

afterEach(() => window.history.replaceState(null, '', '/'))

const none = { section: null, pot: null, statement: null, transaction: null, flow: null, person: null, planDestination: null }

it('parses each destination and its details', () => {
  expect(parseNavigation('?view=spending&month=2026-02')).toEqual({ ...none, view: 'spending', month: '2026-02', monthGiven: true })
  expect(parseNavigation('?view=spending&pot=groceries')).toMatchObject({ view: 'spending', section: null, pot: 'groceries', monthGiven: false })
  expect(parseNavigation('?view=flow&flow=payday&month=2027-01&person=ada')).toMatchObject({ view: 'flow', flow: 'payday', person: 'ada' })
  expect(parseNavigation('?view=flow&flow=update')).toMatchObject({ view: 'flow', flow: 'update' })
  expect(parseNavigation('?view=flow&flow=setup')).toMatchObject({ view: 'flow', flow: 'setup' })
  expect(parseNavigation('?view=flow&flow=transfers&month=2027-01&person=household')).toMatchObject({ view: 'flow', flow: 'transfers', month: '2027-01', person: 'household' })
  expect(parseNavigation('?view=flow&flow=nope').view).toBe('home')
  expect(parseNavigation('?view=flow&flow=moves')).toMatchObject({ view: 'flow', flow: 'moves' })
  expect(parseNavigation('?view=plan&planDestination=pot%3Abills')).toMatchObject({ view: 'plan', planDestination: { kind: 'pot', id: 'bills' } })
  expect(parseNavigation('?view=spending')).toMatchObject({ view: 'spending', section: null })
  expect(parseNavigation('?view=spending&section=nope')).toMatchObject({ view: 'spending', section: null })
  expect(parseNavigation('?view=flow&flow=pay&statement=amex%3A2026-11-24')).toMatchObject({ view: 'flow', flow: 'pay', statement: 'amex:2026-11-24' })
  expect(parseNavigation('?view=flow&flow=pay')).toMatchObject({ view: 'flow', flow: 'pay', statement: null })
  // Old links: the bill's page opens Pay, the Amex page opens Spending.
  expect(parseNavigation('?view=spending&section=amex')).toMatchObject({ view: 'spending', section: null })
  expect(parseNavigation('?view=spending&section=statements&statement=amex%3A2026-11-24')).toMatchObject({ view: 'flow', flow: 'pay', section: null, statement: 'amex:2026-11-24' })
  expect(parseNavigation('?view=spending&section=transactions&statement=amex%3A2026-11-24').statement).toBeNull()
  expect(parseNavigation('?view=spending&section=transactions&pot=groceries')).toMatchObject({ section: 'transactions', pot: 'groceries' })
  expect(parseNavigation('?view=settings')).toMatchObject({ view: 'settings', section: null })
  expect(parseNavigation('?view=settings&section=cards')).toMatchObject({ view: 'settings', section: 'cards' })
  expect(parseNavigation('?view=settings&section=moving-money')).toMatchObject({ view: 'settings', section: 'moving-money' })
  expect(parseNavigation('?view=spending&month=2026-13')).toMatchObject({ month: currentMonth(), monthGiven: false })
})

it('opens on Home unless the link names a screen', () => {
  expect(parseNavigation('').view).toBe('home')
  expect(parseNavigation('?month=2026-11').view).toBe('home')
  expect(parseNavigation('?view=home').view).toBe('home')
  expect(parseNavigation('?view=nope').view).toBe('home')
})

it.each([
  // Resolve view=month links to Spending.
  ['?view=month&month=2026-12', { view: 'spending', section: null, month: '2026-12', pot: null }],
  ['?view=month&month=2026-10', { view: 'spending', section: null, month: '2026-10' }],
  ['?view=month&month=2026-12&pot=groceries', { view: 'spending', section: null, pot: 'groceries' }],
  ['?view=month&month=2026-10&close=1', { view: 'spending', section: null, month: '2026-10', flow: null }],
  ['?view=spending&section=sort', { view: 'flow', flow: 'sort' }],
  ['?view=budget&budgetView=plan&month=2026-11', { view: 'plan', month: '2026-11' }],
  ['?budgetView=plan', { view: 'plan' }],
  ['?view=budget', { view: 'plan' }],
  ['?view=dashboard&budgetView=unknown', { view: 'plan' }],
  ['?view=budget&budgetView=plan&planDestination=account%3Ajoint', { view: 'plan', planDestination: { kind: 'account', id: 'joint' } }],
  ['?view=budget&budgetView=transfers&month=2026-02&transferAccount=account-1', { view: 'flow', flow: 'payday', month: '2026-02', planDestination: null }],
  ['?budgetView=transfers', { view: 'flow', flow: 'payday' }],
  ['?view=spending&spendingView=month&month=2026-11', { view: 'spending', section: null, pot: null }],
  ['?view=spending&spendingView=month&spendingPot=groceries', { view: 'spending', pot: 'groceries' }],
  ['?view=spending&spendingView=month&month=2026-10&spendingClose=1', { view: 'spending', section: null, month: '2026-10', flow: null }],
  ['?view=spending&spendingView=sort', { view: 'flow', flow: 'sort' }],
  ['?view=spending&spendingView=all', { view: 'spending', section: 'transactions' }],
  ['?view=spending&spendingView=statements', { view: 'flow', flow: 'pay', statement: null }],
  ['?view=spending&spendingView=statements&spendingStatement=amex%3A2026-11-24', { view: 'flow', flow: 'pay', statement: 'amex:2026-11-24' }],
  ['?spendingView=rules', { view: 'settings', section: 'rules' }],
  ['?view=spending&spendingView=nope', { view: 'flow', flow: 'sort' }],
  ['?view=household', { view: 'settings', section: 'household' }],
  ['?view=settings&section=income&month=2026-11', { view: 'plan', month: '2026-11' }],
  ['?view=settings&section=categories', { view: 'plan' }],
  // Removed screens land on the page they lived on: Trends on Spending, Try it on Plan, Close on Spending.
  ['?view=spending&section=trends&pot=groceries', { view: 'spending', section: null, pot: null }],
  ['?view=plan&section=try-it&month=2027-01', { view: 'plan', section: null, month: '2027-01' }],
  ['?view=flow&flow=close&month=2026-10', { view: 'spending', section: null, flow: null, month: '2026-10' }],
])('maps the old link %s to where it lives now', (search, expected) => {
  expect(parseNavigation(search)).toMatchObject(expected)
  expect(hasLegacyParams(search)).toBe(true)
})

it('rewrites an old link in place, keeping its history state and unrelated params', () => {
  window.history.replaceState({ northReviewPerson: 'ada' }, '', '/?view=budget&budgetView=transfers&month=2026-02&custom=keep')
  const length = window.history.length
  rewriteLegacyLink()
  expect(window.location.search).toBe('?custom=keep&view=flow&month=2026-02&flow=payday')
  expect(window.history.length).toBe(length)
  expect(window.history.state).toEqual({ northReviewPerson: 'ada' })
  window.history.replaceState(null, '', '/?view=month&month=2026-10&close=1')
  rewriteLegacyLink()
  expect(window.location.search).toBe('?view=spending&month=2026-10')
  window.history.replaceState(null, '', '/?view=month&month=2026-12&pot=groceries')
  rewriteLegacyLink()
  expect(window.location.search).toBe('?view=spending&month=2026-12&pot=groceries')
  window.history.replaceState(null, '', '/?view=spending&spendingView=statements&spendingStatement=amex%3A2026-11-24')
  rewriteLegacyLink()
  expect(window.location.search).toBe('?view=flow&flow=pay&statement=amex%3A2026-11-24')
  window.history.replaceState(null, '', '/?view=household')
  rewriteLegacyLink()
  expect(window.location.search).toBe('?view=settings&section=household')
  window.history.replaceState(null, '', '/?view=plan&month=2026-11')
  rewriteLegacyLink()
  expect(window.location.search).toBe('?view=plan&month=2026-11')
  // An income link opens the editor in Plan.
  window.history.replaceState(null, '', '/?view=settings&section=income&month=2026-11')
  rewriteLegacyLink()
  expect(window.location.search).toBe('?view=plan&month=2026-11')
  expect(window.history.state).toMatchObject({ northEditIncome: true })
  window.history.replaceState(null, '', '/?view=settings&section=categories&month=2026-11')
  rewriteLegacyLink()
  expect(window.location.search).toBe('?view=plan&month=2026-11')
  expect(window.history.state?.northEditIncome).toBeUndefined()
})

it('starts a new screen fresh, at Home’s month, and keeps details on the same screen', () => {
  window.history.replaceState(null, '', '/?view=plan&month=2026-11&planDestination=pot%3Abills')
  navigateTo({ view: 'spending' })
  expect(window.location.search).toBe('?view=spending')
  navigateTo({ pot: 'groceries' })
  expect(window.location.search).toContain('pot=groceries')
  navigateTo({ month: '2026-12' })
  expect(window.location.search).toBe('?view=spending&month=2026-12&pot=groceries')
  navigateTo({ view: 'flow', flow: 'pay', statement: 'amex:2026-11-24' })
  expect(parseNavigation(window.location.search)).toMatchObject({ flow: 'pay', statement: 'amex:2026-11-24', pot: null })
  navigateTo({ view: 'spending', section: 'transactions' })
  expect(window.location.search).toBe('?view=spending&section=transactions')
  navigateTo({ pot: 'groceries' })
  expect(window.location.search).toBe('?view=spending&section=transactions&pot=groceries')
  navigateTo({ pot: null })
  navigateTo({ section: 'transactions' })
  expect(window.location.search).not.toContain('statement=')
  navigateTo({ view: 'plan', planDestination: { kind: 'pot', id: 'bills:main' } })
  expect(parseNavigation(window.location.search).planDestination).toEqual({ kind: 'pot', id: 'bills:main' })
  navigateTo({ view: 'spending' })
  expect(window.location.search).not.toContain('planDestination')
})

it('brings a transaction into view on Transactions only', () => {
  window.history.replaceState(null, '', '/?view=spending&month=2026-11&pot=groceries')
  navigateTo({ section: 'transactions', transaction: 'tx-1' })
  expect(window.location.search).toBe('?view=spending&month=2026-11&section=transactions&transaction=tx-1&pot=groceries')
  expect(parseNavigation(window.location.search)).toMatchObject({ view: 'spending', section: 'transactions', transaction: 'tx-1', pot: 'groceries' })
  navigateTo({ section: 'transactions', transaction: null })
  expect(window.location.search).not.toContain('transaction=')
})

it('opens a flow for its month and person, and Settings at a section', () => {
  window.history.replaceState(null, '', '/?view=spending&month=2026-10')
  navigateTo({ view: 'flow', flow: 'check', month: '2026-10' })
  expect(window.location.search).toBe('?view=flow&month=2026-10&flow=check')
  navigateTo({ view: 'flow', flow: 'payday', month: '2027-01', person: 'ada' })
  expect(window.location.search).toBe('?view=flow&month=2027-01&flow=payday&person=ada')
  navigateTo({ view: 'settings', section: 'rules' })
  expect(window.location.search).toBe('?view=settings&section=rules')
  // Home is today's month: it doesn't follow the month last viewed, unless asked for one.
  navigateTo({ view: 'home' })
  expect(window.location.search).toBe('?view=home')
  navigateTo({ view: 'home', month: '2026-10' })
  expect(window.location.search).toBe('?view=home&month=2026-10')
})

describe('which Spending view a link opens', () => {
  const opens = (search: string) => spendingView(parseNavigation(search))
  it('opens the record for a pot, a transaction or the Transactions section; the plain view is the trend', () => {
    expect(opens('?view=spending&pot=groceries&month=2026-11')).toBe('record')
    expect(opens('?view=spending&section=transactions')).toBe('record')
    expect(opens('?view=spending&section=transactions&transaction=tx-1')).toBe('record')
    expect(opens('?view=spending&section=transactions&pot=groceries')).toBe('record')
    expect(opens('?view=month&month=2026-12&pot=groceries')).toBe('record')
    expect(opens('?view=spending&spendingView=all')).toBe('record')
    expect(opens('?view=spending&month=2026-11')).toBe('trend')
  })
})

it('treats an Amex pot link as unfiltered, so it opens the plain view', () => {
  const amex = new Set(['amex-pot'])
  const nav = parseNavigation('?view=month&month=2026-11&pot=amex-pot')
  expect(spendingView({ ...nav, pot: spendingPot(nav.pot, amex) })).toBe('trend')
  expect(spendingView({ ...nav, pot: spendingPot('groceries', amex) })).toBe('record')
})
