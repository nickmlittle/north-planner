/**
 * The app's destinations: Home · Spending · Plan in the nav, Settings at the sidebar foot, and `flow`, the work opened
 * from Home's tasks and rows (Sort, Payday, Check pots). Older links redirect to the page that holds what they named.
 */
export type PlannerView = 'home' | 'spending' | 'plan' | 'settings' | 'flow'
/** The nav's destinations, plus Sort, which Spending's To sort opens. */
export type NavDestination = 'home' | 'spending' | 'plan' | 'settings' | 'sort'
/** Work opened from a task or a line: Sort, Moves, Payday, Do my transfers, Check pots, Your questions, Pay, Moves to explain, Update, and setting up a bank. */
export type Flow = 'sort' | 'moves' | 'payday' | 'transfers' | 'check' | 'questions' | 'pay' | 'explain' | 'update' | 'setup'
/** `section=transactions` opens Spending's record of transactions (rather than the month's trend), on the row it names. */
export type SpendingSection = 'transactions'
/** Settings' areas; `section` scrolls to one. */
export type SettingsSection = 'household' | 'accounts' | 'cards' | 'rules' | 'account'
/** What `section` can name in Settings: an area, or Moving money, which is part of Accounts & pots. */
export type SettingsPlace = SettingsSection | 'moving-money'
export type PlanDestination = { kind: 'account' | 'direct' | 'pot'; id: string }
/** The URL selects a page or flow, with optional month, filters, focused transaction, bill or person.
 * Without an explicit month App resolves the appropriate month for the destination.
 */
export type NavigationState = { view: PlannerView; month: string; monthGiven: boolean; section: SpendingSection | SettingsPlace | null; pot: string | null; statement: string | null; transaction: string | null; flow: Flow | null; person: string | null; planDestination: PlanDestination | null }
const spendingSections: readonly SpendingSection[] = ['transactions']
const settingsSections: readonly SettingsPlace[] = ['household', 'accounts', 'moving-money', 'cards', 'rules', 'account']
const MOVED_TO_PLAN = ['income', 'categories']
const flows: readonly Flow[] = ['sort', 'moves', 'payday', 'transfers', 'check', 'questions', 'pay', 'explain', 'update', 'setup']
const views: readonly string[] = ['home', 'month', 'plan', 'spending', 'settings', 'flow']

function parsePlanDestination(raw: string | null): PlanDestination | null {
  if (!raw) return null
  const separator = raw.indexOf(':')
  if (separator < 0) return null
  const kind = raw.slice(0, separator)
  const id = raw.slice(separator + 1)
  return (kind === 'account' || kind === 'direct' || kind === 'pot') && id ? { kind, id } : null
}

export function currentMonth(): string {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function validMonth(value: string | null): value is string {
  return !!value && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value)
}

/** Accept these parameters on incoming links. navigateTo writes the canonical URL. */
const LEGACY_PARAMS = ['budgetView', 'spendingView', 'spendingPot', 'spendingStatement', 'spendingClose', 'transferAccount', 'settings', 'close']
const isMovedToPlan = (params: URLSearchParams) => params.get('view') === 'settings' && MOVED_TO_PLAN.includes(params.get('section') ?? '')
const isRemovedScreen = (params: URLSearchParams) => {
  const view = params.get('view'), section = params.get('section')
  return view === 'spending' && section === 'trends' || view === 'plan' && section === 'try-it' || view === 'flow' && params.get('flow') === 'close'
}
export const hasLegacyParams = (search: string) => {
  const params = new URLSearchParams(search)
  return LEGACY_PARAMS.some(key => params.has(key)) || ['budget', 'household', 'month'].includes(params.get('view') ?? '') || params.get('view') === 'spending' && params.get('section') === 'sort' || isMovedToPlan(params) || isRemovedScreen(params)
}

/** The pot a link filters Spending to: the Amex pot only passes money on to the bill, so it filters nothing. */
export const spendingPot = (pot: string | null, amexPots: ReadonlySet<string>) => pot && !amexPots.has(pot) ? pot : null

/**
 * Spending's two views: the trend, and the record of transactions. A pot, a transaction or the Transactions section in
 * the link means the record; the plain view is the trend.
 */
export const spendingView = (navigation: Pick<NavigationState, 'section' | 'pot' | 'transaction'>): 'trend' | 'record' =>
  navigation.section === 'transactions' || navigation.pot || navigation.transaction ? 'record' : 'trend'

type Location = Omit<NavigationState, 'month' | 'monthGiven'>
const none: Omit<Location, 'view'> = { section: null, pot: null, statement: null, transaction: null, flow: null, person: null, planDestination: null }

const monthLink = (pot: string | null): Location => ({ ...none, view: 'spending', pot })

/** A link's screen and its details, from today's params or any older form. */
function parseLocation(params: URLSearchParams): Location {
  const view = params.get('view')
  const spendingView = params.get('spendingView')
  if (view === 'household') return { ...none, view: 'settings', section: 'household' }

  if (spendingView !== null && (view === 'spending' || view === null)) {
    if (spendingView === 'month') return monthLink(params.get('spendingPot') || null)
    if (spendingView === 'rules') return { ...none, view: 'settings', section: 'rules' }
    if (spendingView === 'statements') return { ...none, view: 'flow', flow: 'pay', statement: params.get('spendingStatement') || null }
    if (spendingView === 'all') return { ...none, view: 'spending', section: 'transactions' }
    return { ...none, view: 'flow', flow: 'sort' }
  }

  if (view === 'budget' || params.has('budgetView') && !views.includes(view ?? '')) return params.get('budgetView') === 'transfers' ? { ...none, view: 'flow', flow: 'payday' } : { ...none, view: 'plan', planDestination: parsePlanDestination(params.get('planDestination')) }
  const section = params.get('section')
  if (view === 'month') return monthLink(params.get('pot') || null)
  if (view === 'plan') return { ...none, view, planDestination: parsePlanDestination(params.get('planDestination')) }
  if (view === 'spending') {

    if (section === 'sort') return { ...none, view: 'flow', flow: 'sort' }

    if (section === 'trends') return { ...none, view }

    if (section === 'statements') return { ...none, view: 'flow', flow: 'pay', statement: params.get('statement') || null }
    const tab = spendingSections.includes(section as SpendingSection) ? section as SpendingSection : null
    return { ...none, view, section: tab, pot: params.get('pot') || null, statement: null, transaction: tab === 'transactions' ? params.get('transaction') || null : null }
  }
  if (view === 'flow') {
    const flow = params.get('flow')

    if (flow === 'close') return { ...none, view: 'spending' }
    return flows.includes(flow as Flow) ? { ...none, view, flow: flow as Flow, person: params.get('person') || null, statement: flow === 'pay' ? params.get('statement') || null : null } : { ...none, view: 'home' }
  }
  if (view === 'settings' && MOVED_TO_PLAN.includes(section ?? '')) return { ...none, view: 'plan' }
  if (view === 'settings') return { ...none, view, section: settingsSections.includes(section as SettingsPlace) ? section as SettingsPlace : null }
  // Opening the app lands on Home. `pot` is the pot opened over it, so Back closes it.
  return { ...none, view: 'home', pot: view === 'home' ? params.get('pot') || null : null }
}

export function parseNavigation(search: string): NavigationState {
  const params = new URLSearchParams(search)
  const monthGiven = validMonth(params.get('month'))
  return { ...parseLocation(params), month: monthGiven ? params.get('month')! : currentMonth(), monthGiven }
}

/**
 * Go somewhere. Changing `view` (or `flow`) starts that screen fresh (no tab, pot, statement, filter or month carried
 * over) unless `next` sets them, so Spending and Plan open at Home's month. Only today's params are written, so an old
 * link is rewritten the first time it's followed.
 */
export function navigateTo(next: Partial<NavigationState>, { replace = false, historyState = null }: { replace?: boolean; historyState?: unknown } = {}) {
  const current = parseNavigation(window.location.search)
  const fresh = next.view !== undefined && next.view !== current.view || next.flow !== undefined && next.flow !== current.flow
  const state: NavigationState = { ...current, ...fresh ? { ...none, monthGiven: false } : {}, ...next }
  const url = new URL(window.location.href)
  const keepMonth = next.month !== undefined || state.monthGiven && !fresh
  for (const key of [...LEGACY_PARAMS, 'view', 'month', 'section', 'pot', 'statement', 'transaction', 'flow', 'person', 'planDestination']) url.searchParams.delete(key)
  url.searchParams.set('view', state.view)
  if (keepMonth) url.searchParams.set('month', state.month)
  if (state.view === 'spending' && state.section && spendingSections.includes(state.section as SpendingSection)) {
    url.searchParams.set('section', state.section)
    if (state.section === 'transactions' && state.transaction) url.searchParams.set('transaction', state.transaction)
  }
  if (state.view === 'spending' && state.pot) url.searchParams.set('pot', state.pot)
  if (state.view === 'home' && state.pot) url.searchParams.set('pot', state.pot)
  if (state.view === 'flow' && state.flow) {
    url.searchParams.set('flow', state.flow)
    if (state.person) url.searchParams.set('person', state.person)
    if (state.flow === 'pay' && state.statement) url.searchParams.set('statement', state.statement)
  }
  if (state.view === 'settings' && state.section && settingsSections.includes(state.section as SettingsPlace)) url.searchParams.set('section', state.section)
  if (state.view === 'plan' && state.planDestination) url.searchParams.set('planDestination', `${state.planDestination.kind}:${state.planDestination.id}`)
  const target = `${url.pathname}${url.search}${url.hash}`
  // The same place with history state still moves (a Home task to an item while already on Plan); without, it’s a no-op.
  if (target === `${window.location.pathname}${window.location.search}${window.location.hash}` && historyState === null) return
  window.history[replace ? 'replaceState' : 'pushState'](historyState, '', target)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

/** An old link, rewritten in place to today's params; history state (Back to Payday, the review person) is kept. */
export function rewriteLegacyLink() {
  if (!hasLegacyParams(window.location.search)) return
  const income = isMovedToPlan(new URLSearchParams(window.location.search)) && new URLSearchParams(window.location.search).get('section') === 'income'
  navigateTo({}, { replace: true, historyState: { ...window.history.state, ...income ? { northEditIncome: true } : {} } })
}
