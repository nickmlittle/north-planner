/** What the browser keeps about where someone was: across sign-in, and nothing of theirs after sign-out. */
const returnKey = 'north.returnRoute'
const scopeKey = 'north.historyScope'
const turningOnKey = 'north.turningOnMoves'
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
export function rememberReturnRoute() { rememberRoute(window.location.search) }
/** `since`: when someone already signed in last signed in, so the route waits until they have again. */
function rememberRoute(search: string, since?: string) {
  const route = northRoute(search)
  if (!route) return
  try { window.localStorage.setItem(returnKey, JSON.stringify({ route, since, at: Date.now() })) } catch { /* Sign-in still works; it opens Home. */ }
}

/** Once signed in: go where was asked, unless the address already names a page. Used once. */
export function restoreReturnRoute(lastSignIn?: string) {
  let route: string | null = null
  try {
    const saved = JSON.parse(window.localStorage.getItem(returnKey) ?? 'null') as { route?: unknown; since?: unknown; at?: unknown } | null
    // Not back yet, unless Google or the link says it didn't work: that's back too, as signed in as before.
    const isRefused = /[?&#]error=/.test(window.location.search + window.location.hash)
    if (saved?.since && saved.since === lastSignIn && !isRefused) return
    window.localStorage.removeItem(returnKey)
    if (saved && typeof saved.route === 'string' && typeof saved.at === 'number' && Date.now() - saved.at < returnFor) route = northRoute(saved.route)
  } catch { return }
  if (!route || northRoute(window.location.search)) return
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${route}`)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

/**
 * Before leaving to sign in again so moving money can be turned on: comes back to it. `lastSignIn` is when this person last
 * signed in, so coming back without having done it is told apart.
 */
export function rememberTurningOn(userId: string, lastSignIn: string | undefined) {
  rememberRoute('?view=settings&section=moving-money', lastSignIn)
  try { window.localStorage.setItem(turningOnKey, JSON.stringify({ userId, lastSignIn, at: Date.now() })) } catch { /* They can press Turn on again. */ }
}

/** Whether this person has just signed in again to turn it on. Used once, when they have, and it turns nothing on. */
export function isBackToTurnOn(userId: string, lastSignIn: string | undefined): boolean {
  try {
    const saved = JSON.parse(window.localStorage.getItem(turningOnKey) ?? 'null') as { userId?: unknown; lastSignIn?: unknown; at?: unknown } | null
    const isTheirs = !!saved && saved.userId === userId && typeof saved.at === 'number' && Date.now() - saved.at < returnFor
    // Looked at too early, such as in the tab that asked for the email link: it's still to come.
    if (isTheirs && (!lastSignIn || saved.lastSignIn === lastSignIn)) return false
    forgetTurningOn()
    return isTheirs
  } catch { return false }
}
/** Once it's on, there's nothing to come back for. */
export function forgetTurningOn() {
  try {
    window.localStorage.removeItem(turningOnKey)
    // Only its own way back: a route kept while signed out has no `since`.
    if ((JSON.parse(window.localStorage.getItem(returnKey) ?? 'null') as { since?: unknown } | null)?.since) window.localStorage.removeItem(returnKey)
  } catch { /* It lapses within the hour. */ }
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
  try { window.sessionStorage.removeItem(scopeKey); window.localStorage.removeItem(returnKey); window.localStorage.removeItem(turningOnKey) } catch { /* Nothing to forget. */ }
  window.history.replaceState(null, '', window.location.pathname)
}
