/** What the browser keeps about where someone was: across sign-in, and nothing of theirs after sign-out. */
const returnKey = 'north.returnRoute'
const scopeKey = 'north.historyScope'
const returnFor = 60 * 60 * 1000
const routeParams = ['view', 'month', 'section', 'pot', 'statement', 'transaction', 'flow', 'person', 'planDestination']
const views = ['home', 'month', 'plan', 'spending', 'settings', 'flow', 'budget', 'household']

/** Only North's own parameters, and only for a page North has. */
function northRoute(search: string): string | null {
  const params = new URLSearchParams(search)
  if (!views.includes(params.get('view') ?? '')) return null
  const kept = new URLSearchParams()
  for (const key of routeParams) {
    const value = params.get(key)
    if (value) kept.set(key, value)
  }
  return `?${kept}`
}

/** Before leaving to sign in: an email link or Google comes back to the app's root. */
export function rememberReturnRoute() {
  const route = northRoute(window.location.search)
  if (!route) return
  try { window.localStorage.setItem(returnKey, JSON.stringify({ route, at: Date.now() })) } catch { /* Sign-in still works; it opens Home. */ }
}

/** Once signed in: go where was asked, unless the address already names a page. Used once. */
export function restoreReturnRoute() {
  let route: string | null = null
  try {
    const saved = JSON.parse(window.localStorage.getItem(returnKey) ?? 'null') as { route?: unknown; at?: unknown } | null
    window.localStorage.removeItem(returnKey)
    if (saved && typeof saved.route === 'string' && typeof saved.at === 'number' && Date.now() - saved.at < returnFor) route = northRoute(saved.route)
  } catch { return }
  if (!route || northRoute(window.location.search)) return
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${route}`)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

/** Marks history entries that carry money figures, so only the sign-in that made them reads them. Survives a reload. */
export function historyScope(userId: string): string {
  try {
    const saved = window.sessionStorage.getItem(scopeKey)
    if (saved?.startsWith(`${userId}:`)) return saved
    const scope = `${userId}:${crypto.randomUUID()}`
    window.sessionStorage.setItem(scopeKey, scope)
    return scope
  } catch {
    return `${userId}:${crypto.randomUUID()}`
  }
}

/** The history state, if this sign-in (or local mode, with no scope) wrote it. */
export function scopedHistory<State>(state: State, scope: string | undefined): State | null {
  return state && (state as { northScope?: string }).northScope === scope ? state : null
}

/** Sign-out or another account: forget their page. Older history entries are left unreadable by their scope. */
export function clearSignedInNavigation() {
  try { window.sessionStorage.removeItem(scopeKey); window.localStorage.removeItem(returnKey) } catch { /* Nothing to forget. */ }
  window.history.replaceState(null, '', window.location.pathname)
}
