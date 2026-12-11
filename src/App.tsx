import { lazy, Suspense, useEffect, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'
import type { Session } from '@supabase/supabase-js'
import { householdReady, type BudgetDocument } from './domain/budgetDocument'
import type { BudgetImpact } from './domain/budgetImpact'
import { nowMonth, planRowMonth } from './domain/householdState'
import { targetLocation, type AppTarget } from './state/targets'
import { HomeBack } from './pages/HomeBack'
import { SetupWizard } from './pages/SetupWizard'
import { useBudgetDocument } from './state/useBudgetDocument'
import { useCloudBudget } from './state/useCloudBudget'
import { supabase } from './state/supabase'
import { AccountAccess } from './components/AccountAccess'
import { DocumentConflict } from './components/DocumentConflict'
import { AppLayout } from './components/AppLayout'
import { UpdateToast } from './components/UpdateToast'
import { Notice, PageSkeleton, useToast } from './components/ui'
import { saveStatusLabel } from './components/saveStatus'
import { cardTracker, localDate } from './domain/cardTracker'
import { formatMonth } from './formatting/month'
import { documentTitle } from './state/documentTitle'
import { useCardLoop, useNavCounts } from './state/navCounts'
import type { PlanBrowse } from './pages/budget/usePlanView'
import type { MovesDone } from './pages/MovesPage'
import { hasLiveTransfersOrigin, markStepsOrigin, navigateTo, parseNavigation, rewriteLegacyLink, stepsReturnFromState, transactionFilterState, transfersOriginState, type NavDestination, type PlanDestination, type PlannerView, type SettingsSection } from './state/navigation'

const Home = lazy(() => import('./pages/Home').then(module => ({ default: module.Home })))
const PlanScreen = lazy(() => import('./pages/PlanScreen').then(module => ({ default: module.PlanScreen })))
const SpendingScreen = lazy(() => import('./pages/SpendingScreen').then(module => ({ default: module.SpendingScreen })))
const CheckPots = lazy(() => import('./pages/CheckPots').then(module => ({ default: module.CheckPots })))
const PaydayFlow = lazy(() => import('./pages/PaydayFlow').then(module => ({ default: module.PaydayFlow })))
const Spending = lazy(() => import('./pages/Spending').then(module => ({ default: module.Spending })))
const SortPage = lazy(() => import('./pages/SortPage').then(module => ({ default: module.SortPage })))
const PayPage = lazy(() => import('./pages/PayPage').then(module => ({ default: module.PayPage })))
const QuestionsPage = lazy(() => import('./pages/QuestionsPage').then(module => ({ default: module.QuestionsPage })))
const MovesPage = lazy(() => import('./pages/MovesPage').then(module => ({ default: module.MovesPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(module => ({ default: module.SettingsPage })))
/** Dev builds only (?view=ui-gallery): the shared UI parts. The production build drops it. */
const UiGallery = import.meta.env.DEV ? lazy(() => import('./pages/dev/UiGallery')) : null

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
  const cardWork = useCardLoop(document)
  /**
   * The nav. Another screen opens fresh, at Home's month; the current screen's own tab goes back to its top level, off a
   * pot's page, a bill, a transaction or a Plan filter. `sort` opens the Sort flow.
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
  /** Spending's exception line and Payday's next step: the same place as Home's task, with a back link naming `from`. */
  const openTarget = (target: AppTarget, from?: string) => {
    const { to, state } = targetLocation(target)
    const rest = { ...state }
    delete rest.northFromHome
    navigateTo(to, { historyState: { ...rest, ...from ? { northBackTo: from } : {} } })
  }
  // Check pots' Done and the back link return to whatever opened it; a link opened cold lands on Home.
  const leaveCheck = () => window.history.length > 1 && (window.history.state?.northBackTo || window.history.state?.northFromHome) ? window.history.back() : navigateTo({ view: 'home' })
  /**
   * Spending › Amex's transactions, with one row in view or filtered to a pot or account. Pushes history, so Back returns.
   */
  const openTransactions = ({ transactionId, destinationKey }: { transactionId?: string; destinationKey?: string }) =>
    navigateTo({ view: 'spending', section: 'transactions', statement: null, transaction: transactionId ?? null }, destinationKey ? { historyState: transactionFilterState([destinationKey]) } : {})
  // The Amex pot is the one pot with a page of its own; tapping any other pot shows its transactions.
  const amexPots = new Set(cardTracker(document).cards.flatMap(card => card.setAside ? [card.setAside.potId] : []))
  const openPot = (pot: string | null, month = navigation.month) => navigateTo({ view: 'spending', section: null, month, pot })
  // Sort's entry says something opened it, so Moved from Sort can go back past Sort to that page.
  const openSort = () => navigateTo({ view: 'flow', flow: 'sort' }, { historyState: { northOpened: true } })
  /**
   * Moves, opened from Sort: its back link names Sort, and it carries how many rows that visit sorted for the toast.
   * Elsewhere it names where it was opened.
   */
  const openMoves = (from = 'Sort', sorted = 0) => navigateTo({ view: 'flow', flow: 'moves' }, { historyState: { northBackTo: from, ...sorted ? { northSorted: sorted } : {}, ...from === 'Sort' && (window.history.state?.northOpened || window.history.state?.northFromHome) ? { northPastSort: true } : {} } })
  // Moves returns to whatever opened it; a link opened cold has nothing behind it, so it lands on Spending.
  const leaveFlow = () => window.history.length > 1 && (window.history.state?.northBackTo || window.history.state?.northFromHome) ? window.history.back() : navigateTo({ view: 'spending' })
  // After Moved, the toast shows where Moves returned to: "Sorted 4 · moved £140.59", with Undo.
  const { show: showToast, toast } = useToast()
  // Moved from Sort ends where the loop was opened, past Sort (flows §3); "← Sort" still goes to Sort.
  const leaveMoves = (done?: MovesDone) => {
    const state = window.history.state
    if (done && state?.northBackTo === 'Sort') { if (state.northPastSort) window.history.go(-2); else navigateTo({ view: 'spending' }) }
    else leaveFlow()
    if (done) showToast(done.text, done.undo ? { label: 'Undo', onClick: () => setDocument(done.undo!) } : undefined)
  }
  const openStatement = (statement: string | null) => navigateTo({ view: 'flow', flow: 'pay', statement, pot: null }, { historyState: { northBackTo: 'Spending' } })
  const loading = () => <PageSkeleton/>
  // A save that failed (or a conflict to resolve) is news on every screen, not only in the sidebar. Local-only never shows it.
  const saveLabel = saveStatusLabel(status, error)
  const saveNotice = onSignOut && (saveLabel === 'Save failed' || saveLabel === 'Choose a version') && <Notice tone="critical" actions={<>
    {saveLabel === 'Save failed' && <button type="button" className="secondary-button" onClick={() => setDocument(current => ({ ...current }))}>Try again</button>}
    <button type="button" className="text-button" onClick={() => navigateTo({ view: 'settings', section: 'account' })}>Details</button>
  </>}>{saveLabel === 'Choose a version' ? 'This budget changed somewhere else. Choose which version to keep in Settings › Sign-in and this device.' : 'Your changes aren’t saved. Check your connection, then try again.'}</Notice>
  // Opened from a Home task or row: "← Home" above the page (audit 9).
  const fromHome = view !== 'home' && setupComplete && !!window.history.state?.northFromHome
  // Check pots and Your questions name the page that opened them when it wasn't Home.
  const openedFrom = (view === 'flow' && (navigation.flow === 'check' || navigation.flow === 'questions' || navigation.flow === 'pay' || navigation.flow === 'payday') && typeof window.history.state?.northBackTo === 'string') ? window.history.state.northBackTo as string : undefined
  // Spending's own page, or the Amex pot's page.
  // Tracked pots are filters on Spending; the Amex set-aside pot keeps its existing page.
  const spendingPage = view === 'spending' && !navigation.section && (!navigation.pot || !amexPots.has(navigation.pot))
  const flow = view === 'flow' ? navigation.flow : null
  const ownHeading = view === 'home' || view === 'settings' || flow === 'check' || flow === 'payday' || flow === 'pay' || spendingPage && !navigation.pot
  const current: Exclude<NavDestination, 'sort'> = view === 'flow' ? (flow === 'payday' ? 'home' : 'spending') : view
  // What Moves' back link calls this page, when the loop line opens it from here.
  const openerName = flow === 'pay' ? 'Pay' : flow === 'check' ? 'Check pots' : flow === 'questions' ? 'Your questions' : flow === 'payday' ? 'Payday' : view === 'settings' ? 'Settings' : 'Plan'
  // The sidebar's loop line, on pages that don't already say it. It opens Sort while anything is left to sort, then Moves.
  const loop = cardWork && { ...cardWork, onOpen: cardWork.toSort ? openSort : () => openMoves(openerName) }
  const hideLoop = view === 'home' || view === 'spending' || flow === 'sort' || flow === 'moves'
  // Plan's search and filters outlive a trip to Spending, and go when you leave for anywhere else.
  const [planBrowse, setPlanBrowse] = useState<PlanBrowse>()
  if (planBrowse && view !== 'plan' && !(view === 'spending' && !navigation.section)) setPlanBrowse(undefined)
  const planPage = <Suspense fallback={loading()}><PlanScreen browse={planBrowse} onBrowse={setPlanBrowse} reviewPersonId={reviewPersonId} document={document} setDocument={setDocument} saveStatus={status} accountBacked={!!onSignOut} month={navigation.month} onMonthChange={month => navigateTo({ month, pot: null })} planDestination={navigation.planDestination} onClearPlanDestination={clearPlanDestination} onViewAffectedTransfers={viewAffectedTransfers} onReturnToTransfers={returnToMonth} hasTransfersOrigin={hasLiveTransfersOrigin(navigation.planDestination)} planItemId={typeof window.history.state?.northPlanItem === 'string' ? window.history.state.northPlanItem : undefined}
    onOpenSettings={section => navigateTo({ view: 'settings', section, month: navigation.month })} onOpenPayday={month => navigateTo({ view: 'flow', flow: 'payday', month }, { historyState: { northBackTo: 'Plan' } })}/></Suspense>
  const spendingScreen = <Suspense fallback={loading()}><SpendingScreen document={document} setDocument={setDocument} month={navigation.month} onMonthChange={month => navigateTo({ month, pot: null })} onOpenPlan={() => navigateTo({ view: 'plan', month: navigation.month })} onOpenPotSettings={() => navigateTo({ view: 'settings', section: 'accounts', month: navigation.month })} onOpenCardSettings={() => navigateTo({ view: 'settings', section: 'cards', month: navigation.month })}
    potId={spendingPage ? navigation.pot : null} onOpenPot={(pot, month) => openPot(pot, month)} onOpenTarget={target => openTarget(target, 'Spending')} onSort={openSort} onOpenTransactions={openTransactions} onOpenStatement={openStatement}/></Suspense>
  return <AppLayout navigation={{ currentView: current, ownHeading, warning: error, saveStatus: status, email, people: document.household.adults, onSignOut, onSelectView: selectView, setupComplete, counts, loop, hideLoop, homeTitle: formatMonth(navigation.month) }}>
    {saveNotice}
    {fromHome ? <HomeBack onBack={() => window.history.length > 1 ? window.history.back() : navigateTo({ view: 'home' })}/>
      : openedFrom && <HomeBack label={openedFrom} onBack={leaveCheck}/>}
    {UiGallery && new URLSearchParams(search).get('view') === 'ui-gallery'
      ? <Suspense fallback={null}><UiGallery/></Suspense>
      : !document.workflow.setupComplete
      ? <SetupWizard document={document} setDocument={setDocument} month={navigation.month} onFinish={() => navigateTo({ view: 'home' })} />
      : view === 'settings'
      ? <Suspense fallback={loading()}><SettingsPage document={document} setDocument={setDocument} section={setupComplete ? navigation.section as SettingsSection | null : 'household'} onSelectSection={section => navigateTo({ view: 'settings', section })} setupComplete={setupComplete} status={status} warning={error} email={email} onSignOut={onSignOut}/></Suspense>
      : view === 'home'
      ? <Suspense fallback={loading()}><Home document={document} setDocument={setDocument} month={navigation.month} onOpen={openFromHome}/></Suspense>
      : view === 'plan' ? planPage
      : spendingPage ? spendingScreen
      : flow === 'payday' ? <Suspense fallback={loading()}><PaydayFlow document={document} setDocument={setDocument} month={navigation.month} person={navigation.person} today={today} onMonthChange={month => navigateTo({ month })}
        onOpenTarget={target => openTarget(target, 'Payday')} onSeeItems={seeTransferItems} onEditIncome={() => navigateTo({ view: 'plan', month: navigation.month, planDestination: null }, { historyState: { northEditIncome: true } })} affectedTransfers={affectedTransfers} stepsReturn={stepsReturnFromState()}/></Suspense>
      : flow === 'questions' ? <Suspense fallback={loading()}><QuestionsPage document={document} setDocument={setDocument} person={navigation.person} today={today} onMoves={() => openMoves('Your questions')}/></Suspense>
      : flow === 'pay' ? <Suspense fallback={loading()}><PayPage document={document} setDocument={setDocument} statementKey={navigation.statement} today={today} onMove={() => openMoves('Pay')} onAnswer={personId => navigateTo({ view: 'flow', flow: 'questions', person: personId }, { historyState: { northBackTo: 'Pay' } })} onSort={openSort}/></Suspense>
      : flow === 'sort' ? <Suspense fallback={loading()}><SortPage document={document} setDocument={setDocument} onOpenCardSettings={() => navigateTo({ view: 'settings', section: 'cards' })} onOpenRules={() => navigateTo({ view: 'settings', section: 'rules' })} onOpenMonth={(pot, month) => openPot(pot, month)} onMoves={sorted => openMoves('Sort', sorted)}/></Suspense>
      : flow === 'moves' ? <Suspense fallback={loading()}><MovesPage document={document} setDocument={setDocument} onDone={leaveMoves} today={today}/></Suspense>
      : flow === 'check' ? <Suspense fallback={loading()}><CheckPots document={document} setDocument={setDocument} person={navigation.person} onMoves={() => openMoves('Check pots')} onDone={leaveCheck} potId={typeof window.history.state?.northCheckPot === 'string' ? window.history.state.northCheckPot : null}/></Suspense>
      : <Suspense fallback={loading()}><Spending document={document} setDocument={setDocument} onSort={openSort} onOpenCardSettings={() => navigateTo({ view: 'settings', section: 'cards' })} onOpenRules={() => navigateTo({ view: 'settings', section: 'rules' })} onOpenMonth={(pot, month) => openPot(pot, month)} transactionId={navigation.transaction}/></Suspense>}
    {toast}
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
