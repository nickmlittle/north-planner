import { flushSync } from 'react-dom'
import { lazy, Suspense, useEffect, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'
import type { Session } from '@supabase/supabase-js'
import { householdReady, type BudgetDocument } from './domain/budgetDocument'
import type { BudgetImpact } from './domain/budgetImpact'
import { nowMonth, planRowMonth } from './domain/householdState'
import type { SpendingTab } from './pages/Spending'
import { targetLocation, type AppTarget } from './state/targets'
import { HomeBack } from './pages/HomeBack'
import { SetupWizard } from './pages/SetupWizard'
import { useBudgetDocument } from './state/useBudgetDocument'
import { useCloudBudget } from './state/useCloudBudget'
import { supabase } from './state/supabase'
import { AccountAccess } from './components/AccountAccess'
import { DocumentConflict } from './components/DocumentConflict'
import { AppLayout } from './components/AppLayout'
import { CommandPalette } from './components/CommandPalette'
import { UpdateToast } from './components/UpdateToast'
import { Notice, PageSkeleton } from './components/ui'
import { saveStatusLabel } from './components/saveStatus'
import { cardTracker, localDate } from './domain/cardTracker'
import { BringInSheet } from './pages/BringInSheet'
import { useShortcut } from './state/shortcuts'
import { formatMonth } from './formatting/month'
import { documentTitle } from './state/documentTitle'
import { useNavCounts } from './state/navCounts'
import { devicePerson, useStoredTransferPerson } from './state/transferPerson'
import type { PlanBrowse } from './pages/budget/usePlanView'
import { hasLiveTransfersOrigin, markStepsOrigin, navigateTo, parseNavigation, rewriteLegacyLink, spendingSection, stepsReturnFromState, transactionFilterState, transfersOriginState, type NavDestination, type PlanDestination, type PlannerView, type SettingsSection } from './state/navigation'

const Home = lazy(() => import('./pages/Home').then(module => ({ default: module.Home })))
const PlanScreen = lazy(() => import('./pages/PlanScreen').then(module => ({ default: module.PlanScreen })))
const SpendingScreen = lazy(() => import('./pages/SpendingScreen').then(module => ({ default: module.SpendingScreen })))
const CheckPots = lazy(() => import('./pages/CheckPots').then(module => ({ default: module.CheckPots })))
const PaydayFlow = lazy(() => import('./pages/PaydayFlow').then(module => ({ default: module.PaydayFlow })))
const Trends = lazy(() => import('./pages/Trends').then(module => ({ default: module.Trends })))
const TryIt = lazy(() => import('./pages/TryIt').then(module => ({ default: module.TryIt })))
const Spending = lazy(() => import('./pages/Spending').then(module => ({ default: module.Spending })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(module => ({ default: module.SettingsPage })))
/** Dev builds only (?view=ui-gallery): the shared UI parts. The production build drops it. */
const UiGallery = import.meta.env.DEV ? lazy(() => import('./pages/dev/UiGallery')) : null

// Every history move counts, even to the same URL with new history state (⌘K to an item while on Plan).
/** The tab's title, set from an effect. */
const setPageTitle = (title: string) => { window.document.title = title }

let locationVersion = 0
function subscribeLocation(callback: () => void) {
  const moved = () => { locationVersion++; callback() }
  window.addEventListener('popstate', moved)
  return () => window.removeEventListener('popstate', moved)
}
function getLocationKey() { return `${locationVersion}\n${window.location.search}` }

function BudgetApp({ document, setDocument, status, error, email, onSignOut }: {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  status: string
  error: string
  email?: string
  onSignOut?: () => void
}) {
  const search = useSyncExternalStore(subscribeLocation, getLocationKey, () => '0\n').split('\n')[1] ?? ''
  // An old link (Transfers, This month, Household…) is rewritten in place to the screen it now names.
  useEffect(() => rewriteLegacyLink(), [search])
  const parsed = parseNavigation(search)
  const setupComplete = householdReady(document.household) && document.workflow.setupComplete
  // Spending and Plan open at Home's month, not the calendar month (sections plan §5 PR 3): Spending at the now month,
  // Plan at the month Home's Plan row shows. A link that names a month keeps it.
  const today = localDate()
  const homeMonth = parsed.monthGiven || !setupComplete ? null
    : parsed.view === 'plan' ? planRowMonth(document, today) : parsed.view === 'spending' || parsed.view === 'flow' ? nowMonth(document, today) : null
  const navigation = homeMonth ? { ...parsed, month: homeMonth } : parsed
  // Until the household is set up, Settings (its Household section) is the only screen.
  const view: PlannerView = setupComplete ? navigation.view : 'settings'
  useEffect(() => setPageTitle(documentTitle(navigation, document, document.workflow.setupComplete)))
  const counts = useNavCounts(document)
  const person = devicePerson(useStoredTransferPerson(), document.household.adults.map(adult => adult.id))
  /**
   * The nav (and G shortcuts). Another screen opens fresh, at Home's month; the current screen's own tab goes back to its
   * top level, off a pot's page, a bill, a transaction or a Plan filter. G R opens Sort.
   */
  const selectView = (next: NavDestination) => {
    if (!setupComplete && next !== 'settings') return
    if (next === 'sort') navigateTo({ view: 'flow', flow: 'sort' })
    else if (next !== view || (view === 'spending' || view === 'plan') && navigation.section) navigateTo({ view: next, section: null })
    else navigateTo({ pot: null, statement: null, transaction: null, planDestination: null })
  }
  /** "See items" in the payday steps: Plan filtered to that account, with Back returning to the same step. */
  const seeTransferItems = (accountId: string) => {
    const origin = { key: crypto.randomUUID(), month: navigation.month, accountId }, destination: PlanDestination = { kind: 'account', id: accountId }
    markStepsOrigin(origin)
    navigateTo({ view: 'plan', month: navigation.month, planDestination: destination }, { historyState: transfersOriginState(origin, destination) })
  }
  const returnToMonth = () => {
    if (hasLiveTransfersOrigin(navigation.planDestination)) window.history.back()
    else navigateTo({ view: 'flow', flow: 'payday', month: navigation.month })
  }
  const clearPlanDestination = () => navigateTo({ planDestination: null })
  const viewAffectedTransfers = (impact: BudgetImpact) => navigateTo({ view: 'flow', flow: 'payday', month: impact.month }, { historyState: { northAffectedTransfers: impact } })
  const affectedTransfers = view === 'flow' && window.history.state?.northAffectedTransfers?.month === navigation.month ? window.history.state.northAffectedTransfers as BudgetImpact : null
  const reviewPersonId = view === 'plan' && typeof window.history.state?.northReviewPerson === 'string' ? window.history.state.northReviewPerson as string : undefined
  /**
   * Home's tasks and rows land on the step they name (sections plan §2.6, K12). Every page opened from Home carries
   * `northFromHome` in its history state, so it shows "← Home" (audit 9).
   */
  const openFromHome = (target: AppTarget) => {
    const { to, state } = targetLocation(target)
    navigateTo(to, { historyState: state })
  }
  /** Spending's exception line: the same place as Home's task, without "← Home". */
  const openTarget = (target: AppTarget) => {
    const { to, state } = targetLocation(target)
    const rest = { ...state }
    delete rest.northFromHome
    navigateTo(to, { historyState: rest })
  }
  /**
   * Spending ↔ Month (link plan F1). A pot page → Spending › Amex's transactions, with one row in view or filtered to a
   * pot or account. A transaction → its pot's page for the transaction's month. Both push history, so Back returns.
   */
  const openTransactions = ({ transactionId, destinationKey }: { transactionId?: string; destinationKey?: string }) =>
    navigateTo({ view: 'spending', section: 'transactions', statement: null, transaction: transactionId ?? null }, destinationKey ? { historyState: transactionFilterState([destinationKey]) } : {})
  const openPot = (pot: string | null, month = navigation.month) => navigateTo({ view: 'spending', section: null, month, pot })
  const openSort = () => navigateTo({ view: 'flow', flow: 'sort' })
  const openStatement = (statement: string | null) => navigateTo({ view: 'spending', section: 'statements', statement, pot: null })
  const openSpendingTab = (tab: SpendingTab) => tab === 'sort' ? openSort() : navigateTo({ view: 'spending', section: tab, statement: null, transaction: null })
  const loading = () => <PageSkeleton/>
  // A save that failed (or a conflict to resolve) is news on every screen, not only in the sidebar. Local-only never shows it.
  const saveLabel = saveStatusLabel(status, error)
  const saveNotice = onSignOut && (saveLabel === 'Save failed' || saveLabel === 'Choose a version') && <Notice tone="critical" actions={<>
    {saveLabel === 'Save failed' && <button type="button" className="secondary-button" onClick={() => setDocument(current => ({ ...current }))}>Try again</button>}
    <button type="button" className="text-button" onClick={() => navigateTo({ view: 'settings', section: 'account' })}>Details</button>
  </>}>{saveLabel === 'Choose a version' ? 'This budget changed somewhere else. Choose which version to keep in Settings › Account & sync.' : 'Your changes aren’t saved. Check your connection, then try again.'}</Notice>
  // Opened from a Home task or row: "← Home" above the page (audit 9).
  const fromHome = view !== 'home' && setupComplete && !!window.history.state?.northFromHome
  // Spending's own page (Month's content, unchanged for now), a pot's page, and the flows that are Month's content.
  const spendingPage = view === 'spending' && !navigation.section
  const flow = view === 'flow' ? navigation.flow : null
  const monthContent = spendingPage || flow === 'close'
  const trendsPage = view === 'spending' && navigation.section === 'trends'
  const tryItPage = view === 'plan' && navigation.section === 'try-it'
  const ownHeading = view === 'home' || view === 'settings' || flow === 'check' || flow === 'payday' || trendsPage || tryItPage || monthContent && !navigation.pot
  const current: Exclude<NavDestination, 'sort'> = view === 'flow' ? (flow === 'payday' ? 'home' : 'spending') : view
  // I brings in Amex transactions from anywhere (D8). It opens the sheet synchronously (flushSync), so the sheet can
  // click its file input while the key press still counts as the user's click.
  const [bringIn, setBringIn] = useState(false)
  useShortcut(setupComplete && cardTracker(document).cards.length > 0 ? { keys: 'i', description: 'Bring in transactions', group: 'General', run: () => flushSync(() => setBringIn(true)) } : null)
  // Plan's search and filters outlive a trip to Spending, and go when you leave for anywhere else.
  const [planBrowse, setPlanBrowse] = useState<PlanBrowse>()
  if (planBrowse && view !== 'plan' && !monthContent) setPlanBrowse(undefined)
  const planPage = <Suspense fallback={loading()}><PlanScreen browse={planBrowse} onBrowse={setPlanBrowse} reviewPersonId={reviewPersonId} document={document} setDocument={setDocument} saveStatus={status} accountBacked={!!onSignOut} month={navigation.month} onMonthChange={month => navigateTo({ month, pot: null })} planDestination={navigation.planDestination} onClearPlanDestination={clearPlanDestination} onViewAffectedTransfers={viewAffectedTransfers} onReturnToTransfers={returnToMonth} hasTransfersOrigin={hasLiveTransfersOrigin(navigation.planDestination)} planItemId={typeof window.history.state?.northPlanItem === 'string' ? window.history.state.northPlanItem : undefined}
    onOpenSettings={section => navigateTo({ view: 'settings', section, month: navigation.month })}
    onTryIt={want => navigateTo({ section: 'try-it', month: navigation.month }, want === undefined ? {} : { historyState: { northTryItWant: want } })}/></Suspense>
  const spendingScreen = <Suspense fallback={loading()}><SpendingScreen document={document} setDocument={setDocument} month={navigation.month} onMonthChange={month => navigateTo({ month, pot: null })} onOpenPlan={() => navigateTo({ view: 'plan', month: navigation.month })} onOpenPotSettings={() => navigateTo({ view: 'settings', section: 'accounts', month: navigation.month })} onOpenRules={() => navigateTo({ view: 'settings', section: 'rules', month: navigation.month })}
    potId={spendingPage ? navigation.pot : null} closing={flow === 'close'} onOpenPot={(pot, month) => openPot(pot, month)} onOpenTarget={openTarget} onOpenPaidBills={() => openSpendingTab('statements')} onOpenClose={() => navigateTo({ view: 'flow', flow: 'close', month: navigation.month })} onSort={openSort} onOpenTransactions={openTransactions} onOpenStatement={openStatement}/></Suspense>
  return <AppLayout navigation={{ currentView: current, ownHeading, warning: error, saveStatus: status, email, onSignOut, onSelectView: selectView, setupComplete, counts, homeTitle: formatMonth(navigation.month) }}>
    {saveNotice}
    {bringIn && <BringInSheet pick document={document} setDocument={setDocument} onClose={() => setBringIn(false)} onSort={() => { setBringIn(false); openSort() }}/>}
    {fromHome && <HomeBack onBack={() => window.history.length > 1 ? window.history.back() : navigateTo({ view: 'home' })}/>}
    {UiGallery && new URLSearchParams(search).get('view') === 'ui-gallery'
      ? <Suspense fallback={null}><UiGallery/></Suspense>
      : !document.workflow.setupComplete
      ? <SetupWizard document={document} setDocument={setDocument} month={navigation.month} onFinish={() => navigateTo({ view: 'home' })} />
      : view === 'settings'
      ? <Suspense fallback={loading()}><SettingsPage document={document} setDocument={setDocument} section={setupComplete ? navigation.section as SettingsSection | null : 'household'} onSelectSection={section => navigateTo({ view: 'settings', section })} onOpenPlan={income => navigateTo({ view: 'plan', month: navigation.month, planDestination: null }, income ? { historyState: { northEditIncome: true } } : {})} setupComplete={setupComplete} status={status} warning={error} email={email} onSignOut={onSignOut}/></Suspense>
      : view === 'home'
      ? <Suspense fallback={loading()}><Home document={document} setDocument={setDocument} month={navigation.month} onOpen={openFromHome}/></Suspense>
      : tryItPage ? <Suspense fallback={loading()}><TryIt key={navigation.month} document={document} setDocument={setDocument} month={navigation.month} today={today} person={person} want={typeof window.history.state?.northTryItWant === 'number' ? window.history.state.northTryItWant : undefined} onBack={() => navigateTo({ section: null, month: navigation.month })}/></Suspense>
      : view === 'plan' ? planPage
      : monthContent ? spendingScreen
      : trendsPage ? <Suspense fallback={loading()}><Trends document={document} today={today} potId={navigation.pot} onAllPots={() => navigateTo({ pot: null }, { replace: true })} onBack={() => navigateTo({ view: 'spending', section: null, pot: null })}
        onOpenMonth={(month, pot) => pot ? openPot(pot, month) : navigateTo({ view: 'spending', section: null, pot: null, month })}/></Suspense>
      : flow === 'payday' ? <Suspense fallback={loading()}><PaydayFlow document={document} setDocument={setDocument} month={navigation.month} person={navigation.person} today={today} onMonthChange={month => navigateTo({ month })}
        onOpenTarget={openTarget} onSeeItems={seeTransferItems} onEditIncome={() => navigateTo({ view: 'plan', month: navigation.month, planDestination: null }, { historyState: { northEditIncome: true } })} affectedTransfers={affectedTransfers} stepsReturn={stepsReturnFromState()}/></Suspense>
      : flow === 'check' ? <Suspense fallback={loading()}><CheckPots document={document} setDocument={setDocument} person={navigation.person} potId={typeof window.history.state?.northCheckPot === 'string' ? window.history.state.northCheckPot : null}/></Suspense>
      : <Suspense fallback={loading()}><Spending document={document} setDocument={setDocument} view={flow === 'sort' ? 'sort' : spendingSection(navigation)} onSelectView={openSpendingTab} onOpenCardSettings={() => navigateTo({ view: 'settings', section: 'cards' })} onOpenRules={() => navigateTo({ view: 'settings', section: 'rules' })} onOpenMonth={(pot, month) => openPot(pot, month)} transactionId={navigation.transaction} statementKey={navigation.statement} onOpenStatement={openStatement}
        onDone={() => window.history.length > 1 ? window.history.back() : navigateTo({ view: 'spending' })}/></Suspense>}
    {setupComplete && <CommandPalette document={document} month={navigation.month} today={today}/>}
  </AppLayout>
}

function LocalApp() {
  const state = useBudgetDocument()
  return <BudgetApp {...state} />
}

function CloudApp({ session }: { session: Session }) {
  const state = useCloudBudget(session.user)
  const signOut = () => { void supabase?.auth.signOut() }
  if (state.conflict) return <DocumentConflict onChoose={state.chooseConflict} />
  if (!state.document) return <main className="account-screen"><h1>{state.status || 'Budget unavailable'}</h1>{state.error && <p role="alert" className="error-summary">{state.error}</p>}<div className="button-row"><button className="secondary-button" onClick={() => window.location.reload()}>Try again</button><button className="text-button" onClick={signOut}>Sign out</button></div></main>
  return <BudgetApp document={state.document} setDocument={state.setDocument} status={state.status} error={state.error} email={session.user.email ?? undefined} onSignOut={signOut} />
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(!!supabase)
  useEffect(() => {
    if (!supabase) return
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => { setSession(next); setLoading(false) })
    void supabase.auth.getSession().then(({ data, error }) => { if (!error) setSession(data.session); setLoading(false) })
    return () => subscription.unsubscribe()
  }, [])
  const screen = !supabase ? <LocalApp /> : loading ? <main className="account-screen"><p role="status">Checking your account…</p></main>
    : session ? <CloudApp key={session.user.id} session={session} /> : <AccountAccess />
  return <>{screen}<UpdateToast/></>
}
