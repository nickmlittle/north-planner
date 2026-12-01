import { lazy, Suspense, useEffect, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'
import type { Session } from '@supabase/supabase-js'
import { householdReady, type BudgetDocument } from './domain/budgetDocument'
import type { BudgetImpact } from './domain/budgetImpact'
import type { AppHomeTarget } from './domain/homeInbox'
import { StartMonthBack } from './pages/StartMonthBack'
import { startFromState } from './state/startFrom'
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
import { localDate } from './domain/cardTracker'
import { formatMonth } from './formatting/month'
import { documentTitle } from './state/documentTitle'
import { useNavCounts } from './state/navCounts'
import { hasLiveTransfersOrigin, markStepsOrigin, navigateTo, parseNavigation, rewriteLegacyLink, spendingSection, stepsReturnFromState, transactionFilterState, transfersOriginState, type PlanDestination, type PlannerView, type SettingsSection } from './state/navigation'

const Home = lazy(() => import('./pages/Home').then(module => ({ default: module.Home })))
const MonthlyBudget = lazy(() => import('./pages/MonthlyBudget').then(module => ({ default: module.MonthlyBudget })))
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
  const navigation = parseNavigation(search)
  const setupComplete = householdReady(document.household) && document.workflow.setupComplete
  // Until the household is set up, Settings (its Household section) is the only screen.
  const view: PlannerView = setupComplete ? navigation.view : 'settings'
  useEffect(() => setPageTitle(documentTitle(navigation, document, document.workflow.setupComplete)))
  const counts = useNavCounts(document)
  /**
   * The nav (and G shortcuts). Another screen opens fresh; the current screen's own tab goes back to its top level,
   * off a pot's page, Close <Month>, a statement, a transaction or a Plan filter.
   */
  const selectView = (nextView: PlannerView) => {
    if (!setupComplete && nextView !== 'settings') return
    if (nextView !== view) navigateTo({ view: nextView })
    else navigateTo({ pot: null, close: false, statement: null, transaction: null, planDestination: null })
  }
  /** "See items" in the payday steps: Plan filtered to that account, with Back returning to the same step. */
  const seeTransferItems = (accountId: string) => {
    const origin = { key: crypto.randomUUID(), month: navigation.month, accountId }, destination: PlanDestination = { kind: 'account', id: accountId }
    markStepsOrigin(origin)
    navigateTo({ view: 'plan', month: navigation.month, planDestination: destination }, { historyState: transfersOriginState(origin, destination) })
  }
  const returnToMonth = () => {
    if (hasLiveTransfersOrigin(navigation.planDestination)) window.history.back()
    else navigateTo({ view: 'month', month: navigation.month })
  }
  const clearPlanDestination = () => navigateTo({ planDestination: null })
  const viewAffectedTransfers = (impact: BudgetImpact) => navigateTo({ view: 'month', month: impact.month }, { historyState: { northAffectedTransfers: impact } })
  const affectedTransfers = view === 'month' && window.history.state?.northAffectedTransfers?.month === navigation.month ? window.history.state.northAffectedTransfers as BudgetImpact : null
  /** "Review Immy's items" from Home: Plan, filtered to that person's accounts once it opens. */
  const reviewPersonOnPlan = (personId: string) => navigateTo({ view: 'plan', month: navigation.month }, { historyState: { northReviewPerson: personId } })
  const reviewPersonId = view === 'plan' && typeof window.history.state?.northReviewPerson === 'string' ? window.history.state.northReviewPerson as string : undefined
  /** Home's rows and figures: each names where it opens. Bring in opens Spending with its sheet up. */
  const openFromHome = (target: AppHomeTarget) => {
    // From a Start <Month> line (audit 8): the page shows "← Start December · 2 of 4" back to Home.
    const start = 'start' in target && target.start ? { northStartMonth: target.start } : {}
    if (target.view === 'month' && target.summary) { navigateTo({ view: 'month', month: target.month, pot: null, close: false }, { historyState: { northMonthSummary: true } }); return }
    if (target.view === 'month' && target.checkBalances) { navigateTo({ view: 'month', month: target.month, pot: null, close: false }, { historyState: { ...start, northCheckBalances: true } }); return }
    if (target.view === 'plan' && target.whatsChanged) { navigateTo({ view: 'plan', month: target.month ?? navigation.month, planDestination: null }, { historyState: { northWhatsChanged: true } }); return }
    if (target.view === 'plan' && target.start) { navigateTo({ view: 'plan', month: target.month ?? navigation.month, planDestination: null }, { historyState: start }); return }
    if (target.view === 'month' && target.start) { navigateTo({ view: 'month', month: target.month, pot: null, close: false }, { historyState: start }); return }
    if (target.view === 'settings' && target.start) { navigateTo({ view: 'settings', section: target.section }, { historyState: start }); return }
    // The Renewal sheet's "Edit the item": Plan at the renewal's month, with the item's editor open.
    if (target.view === 'plan' && target.editItemId) { navigateTo({ view: 'plan', month: target.month ?? navigation.month, planDestination: null }, { historyState: { northEditItem: target.editItemId } }); return }
    if (target.view === 'plan') { if (target.reviewPersonId) reviewPersonOnPlan(target.reviewPersonId); else navigateTo({ view: 'plan' }); return }
    if (target.view === 'month') { navigateTo({ view: 'month', month: target.month, pot: target.potId ?? null, close: !!target.close }); return }
    if (target.view === 'settings') { navigateTo({ view: 'settings', section: target.section }); return }
    navigateTo({ view: 'spending', section: target.section, statement: target.statementKey ?? null }, target.bringIn ? { historyState: { northBringIn: true } } : {})
  }
  /**
   * Spending ↔ Month (link plan F1). Month → Spending: Transactions with one row in view, or filtered to a pot or
   * account. Spending → Month: a pot's page for the transaction's month. Both push history, so Back returns.
   */
  const openTransactions = ({ transactionId, destinationKey }: { transactionId?: string; destinationKey?: string }) =>
    navigateTo({ view: 'spending', section: 'transactions', statement: null, transaction: transactionId ?? null }, destinationKey ? { historyState: transactionFilterState([destinationKey]) } : {})
  const openPotInMonth = (pot: string | null, month: string) => navigateTo({ view: 'month', month, pot, close: false })
  const loading = () => <PageSkeleton/>
  // A save that failed (or a conflict to resolve) is news on every screen, not only in the sidebar. Local-only never shows it.
  const saveLabel = saveStatusLabel(status, error)
  const saveNotice = onSignOut && (saveLabel === 'Save failed' || saveLabel === 'Choose a version') && <Notice tone="critical" actions={<>
    {saveLabel === 'Save failed' && <button type="button" className="secondary-button" onClick={() => setDocument(current => ({ ...current }))}>Try again</button>}
    <button type="button" className="text-button" onClick={() => navigateTo({ view: 'settings', section: 'account' })}>Details</button>
  </>}>{saveLabel === 'Choose a version' ? 'This budget changed somewhere else. Choose which version to keep in Settings › Account & sync.' : 'Your changes aren’t saved. Check your connection, then try again.'}</Notice>
  const startFrom = view !== 'home' && setupComplete ? startFromState() : null
  return <AppLayout navigation={{ currentView: view, warning: error, saveStatus: status, email, onSignOut, onSelectView: selectView, setupComplete, counts, homeTitle: formatMonth(navigation.month) }}>
    {saveNotice}
    {startFrom && <StartMonthBack from={startFrom} onBack={() => window.history.length > 1 ? window.history.back() : navigateTo({ view: 'home' })}/>}
    {UiGallery && new URLSearchParams(search).get('view') === 'ui-gallery'
      ? <Suspense fallback={null}><UiGallery/></Suspense>
      : !document.workflow.setupComplete
      ? <SetupWizard document={document} setDocument={setDocument} month={navigation.month} onFinish={() => navigateTo({ view: 'home' })} />
      : view === 'settings'
      ? <Suspense fallback={loading()}><SettingsPage document={document} setDocument={setDocument} month={navigation.month} section={setupComplete ? navigation.section as SettingsSection | null : 'household'} onSelectSection={section => navigateTo({ view: 'settings', section })} onMonthChange={month => navigateTo({ month })} setupComplete={setupComplete} status={status} warning={error} email={email} onSignOut={onSignOut}/></Suspense>
      : view === 'spending'
      ? <Suspense fallback={loading()}><Spending document={document} setDocument={setDocument} view={spendingSection(navigation)} onSelectView={section => navigateTo({ view: 'spending', section, statement: null, transaction: null })} onOpenCardSettings={() => navigateTo({ view: 'settings', section: 'cards' })} onOpenRules={() => navigateTo({ view: 'settings', section: 'rules' })} onOpenMonth={openPotInMonth} transactionId={navigation.transaction} statementKey={navigation.statement} onOpenStatement={statement => navigateTo({ view: 'spending', section: 'statements', statement })}/></Suspense>
      : view === 'home'
      ? <Suspense fallback={loading()}><Home document={document} setDocument={setDocument} month={navigation.month} onOpen={openFromHome}/></Suspense>
      : <Suspense fallback={loading()}><MonthlyBudget reviewPersonId={reviewPersonId} document={document} setDocument={setDocument} saveStatus={status} accountBacked={!!onSignOut} view={view === 'month' ? 'month' : 'plan'} month={navigation.month} onMonthChange={month => navigateTo({ month, pot: null, close: false })} onSeeTransferItems={seeTransferItems} planDestination={navigation.planDestination} onClearPlanDestination={clearPlanDestination} onViewAffectedTransfers={viewAffectedTransfers} affectedTransfers={affectedTransfers} stepsReturn={view === 'month' ? stepsReturnFromState() : null} onReturnToTransfers={returnToMonth} onOpenPlan={() => navigateTo({ view: 'plan' })} hasTransfersOrigin={hasLiveTransfersOrigin(navigation.planDestination)} planItemId={view === 'plan' && typeof window.history.state?.northPlanItem === 'string' ? window.history.state.northPlanItem : undefined}
          potId={navigation.pot} closing={navigation.close} onOpenPot={pot => navigateTo({ view: 'month', pot, close: false })} onOpenClose={close => navigateTo({ view: 'month', close, pot: null })} onOpenSort={() => navigateTo({ view: 'spending', section: 'sort' })} onOpenTransactions={openTransactions} onOpenStatement={statement => navigateTo({ view: 'spending', section: 'statements', statement, pot: null })} onOpenSettings={section => navigateTo({ view: 'settings', section, month: navigation.month })}/></Suspense>}
    {setupComplete && <CommandPalette document={document} month={navigation.month} today={localDate()}/>}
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
