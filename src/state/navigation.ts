/**
 * The app's destinations (sections plan §1.2, C1): Home · Spending · Plan in the nav, Settings at the sidebar foot, and
 * `flow`, the work opened from Home's tasks and rows (Sort, Close, Payday, Check pots). Month is retired: its links
 * redirect (§5 PR 3).
 */
export type PlannerView = 'home' | 'spending' | 'plan' | 'settings' | 'flow'
/** The nav's destinations, plus Sort (G R), which the go-to keys reach. */
export type NavDestination = 'home' | 'spending' | 'plan' | 'settings' | 'sort'
/** Work as a flow (K3): one page in two states, the work and then its record. */
export type Flow = 'sort' | 'close' | 'payday' | 'check'
/** Spending › Amex's tabs (today's Spending: the bills and the transactions), and Trends. Spending's own page has none. */
export type SpendingSection = 'amex' | 'transactions' | 'statements' | 'trends'
/** Plan's one sub-page: Try it (C13). */
export type PlanSection = 'try-it'
/** Settings' areas; `section` scrolls to one. */
export type SettingsSection = 'household' | 'accounts' | 'cards' | 'rules' | 'account'
export type PlanDestination = { kind: 'account' | 'direct' | 'pot'; id: string }
/** Where "See items" in the payday steps was opened from, so Back to Payday lands on the same account. */
export type StepsReturn = { key: string; month: string; accountId: string }
// Origins created in this page load; a reloaded or shared Plan link has none, so it offers View Payday instead of Back.
const liveTransfersOrigins = new Set<string>()
export function markStepsOrigin(origin: StepsReturn) {
  window.history.replaceState({ ...window.history.state, northStepsReturn: origin }, '')
  liveTransfersOrigins.add(origin.key)
}
export function stepsReturnFromState(): StepsReturn | null {
  const value = window.history.state?.northStepsReturn as StepsReturn | undefined
  return value && typeof value.key === 'string' && typeof value.accountId === 'string' && value.month === parseNavigation(window.location.search).month ? value : null
}
/** History state for a Plan entry opened from Month's payday steps. */
export const transfersOriginState = (origin: { key: string; month: string }, destination: PlanDestination) => ({ northTransfersOrigin: { key: origin.key, month: origin.month, destination } })
export function hasLiveTransfersOrigin(destination: PlanDestination | null): boolean {
  const origin = window.history.state?.northTransfersOrigin as { key: string; month: string; destination: PlanDestination } | undefined
  const current = parseNavigation(window.location.search)
  return !!origin && !!destination && liveTransfersOrigins.has(origin.key) && origin.month === current.month && origin.destination.kind === destination.kind && origin.destination.id === destination.id
}

/**
 * Where the app is. `section`: Spending › Amex's tab or a Settings area (none on Spending's own page). `pot`: a pot's
 * page on Spending. `statement`: a bill's page under Spending › Amex. `transaction`: the row Spending › Amex's
 * transactions bring into view. `flow` and `person`: the work open (Sort, Close, Payday, Check pots), and whose.
 * `monthGiven`: the link names a month; without one, Spending and Plan open at Home's month. `planDestination`: Plan
 * filtered to one destination.
 */
export type NavigationState = { view: PlannerView; month: string; monthGiven: boolean; section: SpendingSection | SettingsSection | PlanSection | null; pot: string | null; statement: string | null; transaction: string | null; flow: Flow | null; person: string | null; planDestination: PlanDestination | null }
const spendingSections: readonly SpendingSection[] = ['amex', 'transactions', 'statements', 'trends']
const settingsSections: readonly SettingsSection[] = ['household', 'accounts', 'cards', 'rules', 'account']
/** Pay & income and Categories moved to Plan (D9); their old Settings links go there. */
const MOVED_TO_PLAN = ['income', 'categories']
const flows: readonly Flow[] = ['sort', 'close', 'payday', 'check']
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

/** The parameters only links from before the new navigation use; `navigateTo` rewrites them away. */
const LEGACY_PARAMS = ['budgetView', 'spendingView', 'spendingPot', 'spendingStatement', 'spendingClose', 'transferAccount', 'settings', 'close']
const isMovedToPlan = (params: URLSearchParams) => params.get('view') === 'settings' && MOVED_TO_PLAN.includes(params.get('section') ?? '')
export const hasLegacyParams = (search: string) => {
  const params = new URLSearchParams(search)
  return LEGACY_PARAMS.some(key => params.has(key)) || ['budget', 'household', 'month'].includes(params.get('view') ?? '') || params.get('view') === 'spending' && params.get('section') === 'sort' || isMovedToPlan(params)
}

type Location = Omit<NavigationState, 'month' | 'monthGiven'>
const none: Omit<Location, 'view'> = { section: null, pot: null, statement: null, transaction: null, flow: null, person: null, planDestination: null }

/**
 * Month's old links (§5 PR 3): the month goes to Spending (an earlier month is Spending › <Month>), `pot=` to Spending ›
 * pot, `close=1` to the Close flow, and the payday steps (Transfers) to the Payday flow.
 */
const monthLink = (pot: string | null, close: boolean): Location => close && !pot ? { ...none, view: 'flow', flow: 'close' } : { ...none, view: 'spending', pot }

/** A link's screen and its details, from today's params or any older form (plan §2.1's redirect table). */
function parseLocation(params: URLSearchParams): Location {
  const view = params.get('view')
  const spendingView = params.get('spendingView')
  if (view === 'household') return { ...none, view: 'settings', section: 'household' }
  // Spending's old sections: This month moved to Month (now Spending), Rules to Settings, All transactions became Transactions.
  if (spendingView !== null && (view === 'spending' || view === null)) {
    if (spendingView === 'month') return monthLink(params.get('spendingPot') || null, params.get('spendingClose') === '1')
    if (spendingView === 'rules') return { ...none, view: 'settings', section: 'rules' }
    if (spendingView === 'statements') return { ...none, view: 'spending', section: 'statements', statement: params.get('spendingStatement') || null }
    if (spendingView === 'all') return { ...none, view: 'spending', section: 'transactions' }
    return { ...none, view: 'flow', flow: 'sort' }
  }
  // Plan and Transfers were one "budget" screen; Transfers became Month's payday steps, and now the Payday flow.
  if (view === 'budget' || params.has('budgetView') && !views.includes(view ?? '')) return params.get('budgetView') === 'transfers' ? { ...none, view: 'flow', flow: 'payday' } : { ...none, view: 'plan', planDestination: parsePlanDestination(params.get('planDestination')) }
  const section = params.get('section')
  if (view === 'month') return monthLink(params.get('pot') || null, params.get('close') === '1')
  if (view === 'plan') return { ...none, view, section: section === 'try-it' ? 'try-it' : null, planDestination: parsePlanDestination(params.get('planDestination')) }
  if (view === 'spending') {
    // Spending's old To sort is the Sort flow (G R).
    if (section === 'sort') return { ...none, view: 'flow', flow: 'sort' }
    const tab = spendingSections.includes(section as SpendingSection) ? section as SpendingSection : null
    return { ...none, view, section: tab, pot: !tab || tab === 'trends' ? params.get('pot') || null : null, statement: tab === 'statements' ? params.get('statement') || null : null, transaction: tab === 'transactions' ? params.get('transaction') || null : null }
  }
  if (view === 'flow') {
    const flow = params.get('flow')
    return flows.includes(flow as Flow) ? { ...none, view, flow: flow as Flow, person: params.get('person') || null } : { ...none, view: 'home' }
  }
  if (view === 'settings' && MOVED_TO_PLAN.includes(section ?? '')) return { ...none, view: 'plan' }
  if (view === 'settings') return { ...none, view, section: settingsSections.includes(section as SettingsSection) ? section as SettingsSection : null }
  // Opening the app lands on Home.
  return { ...none, view: 'home' }
}

export function parseNavigation(search: string): NavigationState {
  const params = new URLSearchParams(search)
  const monthGiven = validMonth(params.get('month'))
  return { ...parseLocation(params), month: monthGiven ? params.get('month')! : currentMonth(), monthGiven }
}

/** Spending › Amex's tab: the bills (`amex`, today's Statements), Statements or Transactions. */
/** Spending › Amex (`amex` or `transactions`) is the record and its ledger; `statements` is Paid bills and a bill's page. */
export const spendingSection = (state: NavigationState): Exclude<SpendingSection, 'amex' | 'trends'> => state.section === 'statements' ? 'statements' : 'transactions'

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
    if (state.section === 'statements' && state.statement) url.searchParams.set('statement', state.statement)
    if (state.section === 'transactions' && state.transaction) url.searchParams.set('transaction', state.transaction)
  }
  if (state.view === 'spending' && (!state.section || state.section === 'trends') && state.pot) url.searchParams.set('pot', state.pot)
  if (state.view === 'flow' && state.flow) {
    url.searchParams.set('flow', state.flow)
    if (state.person) url.searchParams.set('person', state.person)
  }
  if (state.view === 'settings' && state.section && settingsSections.includes(state.section as SettingsSection)) url.searchParams.set('section', state.section)
  if (state.view === 'plan' && state.section === 'try-it') url.searchParams.set('section', state.section)
  if (state.view === 'plan' && state.planDestination) url.searchParams.set('planDestination', `${state.planDestination.kind}:${state.planDestination.id}`)
  const target = `${url.pathname}${url.search}${url.hash}`
  // The same place with history state still moves (⌘K to an item while already on Plan); without, it's a no-op.
  if (target === `${window.location.pathname}${window.location.search}${window.location.hash}` && historyState === null) return
  window.history[replace ? 'replaceState' : 'pushState'](historyState, '', target)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

/**
 * Spending › Transactions opened already filtered (Month's "See in Spending" and its account rows): the pot or
 * account keys (`destinationKey`) ride in history state, so Back and Forward keep them and a shared link doesn't.
 */
export const transactionFilterState = (destinationKeys: string[]) => ({ northTransactionFilter: destinationKeys })
export function transactionFilterFromState(): string[] {
  const value = window.history.state?.northTransactionFilter as unknown
  return Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string') : []
}

/** An old link, rewritten in place to today's params; history state (Back to Payday, the review person) is kept. */
export function rewriteLegacyLink() {
  if (!hasLegacyParams(window.location.search)) return
  const income = isMovedToPlan(new URLSearchParams(window.location.search)) && new URLSearchParams(window.location.search).get('section') === 'income'
  navigateTo({}, { replace: true, historyState: { ...window.history.state, ...income ? { northEditIncome: true } : {} } })
}
