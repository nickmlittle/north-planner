import { lazy, Suspense, useEffect, useEffectEvent, useLayoutEffect, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'
import type { Session } from '@supabase/supabase-js'
import { householdReady, type BudgetDocument } from './domain/budgetDocument'
import type { BudgetImpact } from './domain/budgetImpact'
import { HOUSEHOLD } from './domain/personTransfers'
import { paydayMonths } from './domain/sectionsModel'
import { nowMonth } from './domain/householdState'
import { targetLocation, type AppTarget } from './state/targets'
import { HomeBack } from './pages/HomeBack'
import { SetupWizard } from './pages/SetupWizard'
import { useBudgetDocument } from './state/useBudgetDocument'
import { useCloudBudget } from './state/useCloudBudget'
import { supabase } from './state/supabase'
import { AccountAccess } from './components/AccountAccess'
import { AccountScreen } from './components/AccountScreen'
import { DocumentConflict } from './components/DocumentConflict'
import { AppLayout } from './components/AppLayout'
import { ModalDialog } from './components/ModalDialog'
import { UpdateToast } from './components/UpdateToast'
import { Notice, PageSkeleton, ToastNoteContext, useToast } from './components/ui'
import { parkFocus } from './pages/onePress'
import { CHANGED_SINCE, madeUndo } from './pages/placing'
import { saveStatusLabel } from './components/saveStatus'
import { cardTracker, localDate, monthOf } from './domain/cardTracker'
import { formatMonth } from './formatting/month'
import { documentTitle } from './state/documentTitle'
import { useCardLoop, useNavCounts } from './state/navCounts'
import type { PlanBrowse } from './pages/budget/usePlanView'
import type { MovesDone } from './pages/MovesPage'
import { getHouseholdBudgetRoute, type HouseholdBudgetRoute } from './state/householdBudgetApi'
import { useSharedHouseholdBudget } from './state/useSharedHouseholdBudget'
import { SharedBudgetNotice } from './components/SharedBudgetRecovery'
import { SharedRecoveryContext, sharedStatusLabel } from './state/sharedRecovery'
import { SharedEditingContext, sharedEditing, useSharedEditing } from './state/sharedEditing'
import { SurprisesContext } from './state/surprises'
import { useSurpriseView } from './state/useSurpriseView'
import { BankContext } from './state/bank'
import { useBankView } from './state/useBankView'
import { forgetKeptRows } from './state/keptAccountRows'
import { connectable } from './domain/providers'
import { list } from './formatting/list'
import { clearSignedInNavigation, historyScope, restoreReturnRoute, scopedHistory } from './state/signedInNavigation'
import { lazyPage } from './components/ui/lazyPage'
import { navigateTo, parseNavigation, rewriteLegacyLink, spendingPot, spendingView, type NavDestination, type PlannerView, type SettingsPlace } from './state/navigation'

const Home = lazyPage(() => import('./pages/Home').then(module => module.Home))
const PlanScreen = lazyPage(() => import('./pages/PlanScreen').then(module => module.PlanScreen))
const SpendingScreen = lazyPage(() => import('./pages/SpendingScreen').then(module => module.SpendingScreen))
const CheckPots = lazy(() => import('./pages/CheckPots').then(module => ({ default: module.CheckPots })))
const PaydayFlow = lazy(() => import('./pages/PaydayFlow').then(module => ({ default: module.PaydayFlow })))
const DoTransfers = lazy(() => import('./pages/DoTransfers').then(module => ({ default: module.DoTransfers })))
const UpdateFlow = lazy(() => import('./pages/UpdateFlow').then(module => ({ default: module.UpdateFlow })))
const SetupFlow = lazy(() => import('./pages/setup/SetupFlow').then(module => ({ default: module.SetupFlow })))
const SortPage = lazy(() => import('./pages/SortPage').then(module => ({ default: module.SortPage })))
const PayPage = lazy(() => import('./pages/PayPage').then(module => ({ default: module.PayPage })))
const ExplainPage = lazy(() => import('./pages/ExplainPage').then(module => ({ default: module.ExplainPage })))
const QuestionsPage = lazy(() => import('./pages/QuestionsPage').then(module => ({ default: module.QuestionsPage })))
const MovesPage = lazy(() => import('./pages/MovesPage').then(module => ({ default: module.MovesPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(module => ({ default: module.SettingsPage })))
/** Dev builds only (?view=ui-gallery): the shared UI parts. The production build drops it. */
/** The three main pages' code, fetched once the first page is up, so moving between them never waits or shows a placeholder. */
const preloadPages = () => { for (const page of [Home, SpendingScreen, PlanScreen]) page.preload().catch(() => { /* Offline: the page asks again when it's opened. */ }) }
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

function BudgetApp({ document, setDocument, status, error, email, onSignOut, historyScope: scope, moved }: {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  status: string
  error: string
  email?: string
  onSignOut?: () => void
  /** Signed in: which sign-in's history entries to read. */
  historyScope?: string
  /** The per-account budget was switched to a shared household while this was open. */
  moved?: boolean
}) {
  const shared = useSharedEditing()
  const search = useSyncExternalStore(subscribeLocation, getLocationKey, () => '0\n').split('\n')[1] ?? ''
  // An old link (Transfers, This month, Household…) is rewritten in place to the screen it now names.
  useEffect(() => rewriteLegacyLink(), [search])
  const parsed = parseNavigation(search)
  const setupComplete = householdReady(document.household) && document.workflow.setupComplete
  // Spending opens on the calendar month, the one being spent, even once Home has turned to next month, and so
  // does Plan; Do my transfers at payday's live month, and Sort and Moves at Home's now month. A link
  // that names a month keeps it.
  const today = localDate()
  const homeMonth = parsed.monthGiven || !setupComplete ? null
    : parsed.view === 'plan' || parsed.view === 'spending' ? monthOf(today) : parsed.flow === 'transfers' ? paydayMonths(document, today).live.month : parsed.view === 'flow' ? nowMonth(document, today) : null
  // An old link to one transaction opens Spending on the month it's in.
  const linked = parsed.view === 'spending' && parsed.transaction ? cardTracker(document).transactions.find(row => row.id === parsed.transaction) : undefined
  const navigation = linked ? { ...parsed, month: monthOf(linked.date) } : homeMonth ? { ...parsed, month: homeMonth } : parsed
  // Route incomplete households through the setup wizard.
  const view: PlannerView = setupComplete ? navigation.view : 'settings'
  useEffect(() => setPageTitle(documentTitle(navigation, document, document.workflow.setupComplete)))
  useEffect(() => { const timer = window.setTimeout(preloadPages, 300); return () => window.clearTimeout(timer) }, [])
  // Sending the last move makes the next month the live one, so the month a run opened on is written into its link: neither
  // that nor a reload moves it on. The page may have gone Home already.
  const transfersMonth = parsed.flow === 'transfers' && homeMonth
  useEffect(() => {
    if (transfersMonth && parseNavigation(window.location.search).flow === 'transfers') navigateTo({ month: transfersMonth }, { replace: true, historyState: window.history.state })
  }, [transfersMonth])
  const counts = useNavCounts(document)
  const cardWork = useCardLoop(document)
  /**
   * The nav. Another screen opens fresh, at Home's month; the current screen's own tab goes back to its top level, off a
   * pot filter, a bill, a transaction or a Plan filter. `sort` opens the Sort flow.
   */
  const selectView = (next: NavDestination) => {
    if (!setupComplete && next !== 'settings') return
    if (next === 'sort') navigateTo({ view: 'flow', flow: 'sort' })
    else if (next !== view || (view === 'spending' || view === 'plan') && navigation.section) navigateTo({ view: next, section: null })
    else navigateTo({ pot: null, statement: null, transaction: null, planDestination: null, ...view === 'plan' ? { monthGiven: false } : {} })
  }
  const viewPayday = () => navigateTo({ view: 'flow', flow: 'payday', month: navigation.month })
  const clearPlanDestination = () => navigateTo({ planDestination: null })
  const viewAffectedTransfers = (impact: BudgetImpact) => navigateTo({ view: 'flow', flow: 'payday', month: impact.month }, { historyState: { northAffectedTransfers: impact, ...scope ? { northScope: scope } : {} } })
  const impactState = view === 'flow' ? scopedHistory(window.history.state, scope) : null
  const affectedTransfers = impactState?.northAffectedTransfers?.month === navigation.month ? impactState.northAffectedTransfers as BudgetImpact : null
  const reviewPersonId = view === 'plan' && typeof window.history.state?.northReviewPerson === 'string' ? window.history.state.northReviewPerson as string : undefined
  /**
   * Home's tasks and rows land on the step they name. Every page opened from Home carries
   * `northFromHome` in its history state, so it shows "← Home".
   */
  const openFromHome = (target: AppTarget) => {
    const { to, state } = targetLocation(target)
    navigateTo(to, { historyState: state })
  }
  /** Spending's exception line and Payday's next step: the same place as Home's task, with a back link naming `from`. */
  /** Earlier months are read only in Plan, so a link that edits from one opens at now. */
  const editMonth = (month: string) => month < monthOf(today) ? monthOf(today) : month
  const openTarget = (target: AppTarget, from?: string) => {
    const { to, state } = targetLocation(target)
    if (to.view === 'plan' && to.month && (state?.northEditItem || state?.northEditIncome)) to.month = editMonth(to.month)
    const rest = { ...state }
    delete rest.northFromHome
    navigateTo(to, { historyState: { ...rest, ...from ? { northBackTo: from } : {} } })
  }
  // A pot opened over Home is its own history entry, so Back (and Android's) closes it.
  const changeHomePot = (pot: string | null) => {
    // Another pot while one is open takes its place, so Close and Back still close the panel.
    if (pot && navigation.pot) navigateTo({ pot }, { replace: true, historyState: window.history.state })
    else if (pot) navigateTo({ pot }, { historyState: { northPotSheet: true } })
    else if (window.history.state?.northPotSheet) window.history.back()
    else navigateTo({ pot: null }, { replace: true })
  }
  // Check pots' Done and the back link return to whatever opened it; a link opened cold lands on Home.
  const leaveCheck = () => window.history.length > 1 && (window.history.state?.northBackTo || window.history.state?.northFromHome) ? window.history.back() : navigateTo({ view: 'home' })
  // The Amex pot only passes money on to the bill, so nothing is spent from it and it doesn't filter Spending.
  const amexPots = new Set(cardTracker(document).cards.flatMap(card => card.setAside ? [card.setAside.potId] : []))
  // A pot opens the record filtered to it. Clearing the filter stays on the record (`section=transactions`), not the trend.
  const openPot = (pot: string | null, month = navigation.month) => navigateTo({ view: 'spending', section: pot ? null : 'transactions', month, pot, transaction: null })
  // Sort's entry says something opened it, so Moved from Sort can go back past Sort to that page.
  const openSort = () => navigateTo({ view: 'flow', flow: 'sort' }, { historyState: { northOpened: true } })
  /**
   * Moves, opened from Sort: its back link names Sort, and it carries how many rows that visit sorted for the toast.
   * Elsewhere it names where it was opened.
   */
  const openMoves = (from = 'Sort', sorted = 0) => navigateTo({ view: 'flow', flow: 'moves' }, { historyState: { northBackTo: from, ...sorted ? { northSorted: sorted } : {}, ...from === 'Sort' && (window.history.state?.northOpened || window.history.state?.northFromHome) ? { northPastSort: true } : {} } })
  // Moves returns to whatever opened it; a link opened cold has nothing behind it, so it lands on Spending.
  const leaveFlow = () => window.history.length > 1 && (window.history.state?.northBackTo || window.history.state?.northFromHome) ? window.history.back() : navigateTo({ view: 'spending' })
  // Do my transfers and Update have no history of their own: Close goes back to the Home that opened it, or to Home in its place.
  const leaveRun = () => window.history.length > 1 && window.history.state?.northFromHome ? window.history.back() : navigateTo({ view: 'home' }, { replace: true })
  const openSetup = (setup: { approve?: string; provider?: string }) => navigateTo({ view: 'flow', flow: 'setup' }, { historyState: { northFromSettings: true, northSetup: setup } })
  // Setting up a bank goes back to whichever page opened it. Back from the bank's sign-in there's none, so the one it's about takes its place.
  const leaveSetup = (to: 'home' | 'settings') => window.history.length > 1 && window.history.state?.[to === 'home' ? 'northFromHome' : 'northFromSettings'] ? window.history.back()
    : navigateTo(to === 'home' ? { view: 'home' } : { view: 'settings', section: 'accounts' }, { replace: true })
  // After Moved, the toast shows where Moves returned to: "Sorted 4 · moved £140.59", with Undo.
  const { show: showToast, toast } = useToast()
  // Moved from Sort ends where the loop was opened, past Sort; "← Sort" still goes to Sort.
  const leaveMoves = (done: MovesDone) => {
    const state = window.history.state
    if (state?.northBackTo === 'Sort') { if (state.northPastSort) window.history.go(-2); else navigateTo({ view: 'spending' }) }
    else leaveFlow()
    showToast(done.text, done.undo ? { label: 'Undo', onClick: () => { if (!madeUndo(setDocument, done.undo!)) showToast(CHANGED_SINCE) } } : undefined)
  }
  const loading = () => <PageSkeleton/>
  // Do my transfers, Update and setting up a bank fill the screen, and their Close takes the place of the navigation and the back link.
  const bare = view === 'flow' && (navigation.flow === 'transfers' || navigation.flow === 'update' || navigation.flow === 'setup')
  // A save that failed (or a conflict to resolve) is news on every screen, not only in the sidebar. A local-only budget
  // leaves it to the header, so it's shown on the pages without one.
  const saveLabel = saveStatusLabel(status, error)
  const retry = () => setDocument(current => ({ ...current }))
  // A shared budget has its own notice, with its own ways out.
  const saveNotice = shared ? <SharedBudgetNotice/> : moved ? <MovedBudget/> : (onSignOut || bare) && (saveLabel === 'Save failed' || saveLabel === 'Choose a version') && <div className="north-foundation"><Notice tone="critical" actions={<>
    {saveLabel === 'Save failed' && <button type="button" className="button button--outline" onClick={retry}>Try again</button>}
    <button type="button" className="button button--quiet" onClick={() => navigateTo({ view: 'settings', section: 'account' })}>Details</button>
  </>}>{saveLabel === 'Choose a version' ? 'This budget changed somewhere else. Choose which version to keep in Settings › Sign-in and this device.' : onSignOut ? 'Your changes aren’t saved. Check your connection, then try again.' : error}</Notice></div>
  // Do my transfers, Update, setting up a bank and Home hand the focus to each other's heading, however one was left for the other: a button, Close,
  // or the browser's Back and Forward. A link or a reload has no page before it, so it moves nothing.
  const page = view === 'flow' ? navigation.flow : view
  const [visit, setVisit] = useState<{ page: typeof page; from?: typeof page }>({ page })
  if (visit.page !== page) setVisit({ page, from: visit.page })
  // Parked before the new page's own effects run, for it to take (`useParkedFocus`).
  useLayoutEffect(() => { if ((visit.page === 'transfers' || visit.page === 'update' || visit.page === 'setup') && visit.from) parkFocus() }, [visit])
  // Opened from a Home task or row: "← Home" above the page.
  const fromHome = view !== 'home' && !bare && setupComplete && !!window.history.state?.northFromHome
  // Moves, Check pots and Your questions name the page that opened them when it wasn't Home.
  const openedFrom = (view === 'flow' && (navigation.flow === 'moves' || navigation.flow === 'check' || navigation.flow === 'questions' || navigation.flow === 'pay' || navigation.flow === 'payday') && typeof window.history.state?.northBackTo === 'string') ? window.history.state.northBackTo as string : undefined
  const flow = view === 'flow' ? navigation.flow : null
  const ownHeading = view === 'home' || view === 'plan' || view === 'settings' || flow === 'sort' || flow === 'moves' || flow === 'check' || flow === 'payday' || flow === 'pay' || flow === 'questions' || flow === 'explain' || view === 'spending'
  const current: Exclude<NavDestination, 'sort'> = view === 'flow' ? (flow === 'payday' || flow === 'explain' || flow === 'update' ? 'home' : flow === 'setup' ? 'settings' : 'spending') : view
  // What Moves' back link calls this page, when the loop line opens it from here.
  const openerName = flow === 'pay' ? 'Pay' : flow === 'check' ? 'Check pots' : flow === 'questions' ? 'Your questions' : flow === 'payday' ? 'Payday' : view === 'settings' ? 'Settings' : 'Plan'
  // The sidebar's loop line, on pages that don't already say it. It opens Sort while anything is left to sort, then Moves.
  const loop = cardWork && { ...cardWork, onOpen: cardWork.toSort ? openSort : () => openMoves(openerName) }
  const hideLoop = view === 'home' || view === 'spending' || flow === 'sort' || flow === 'moves'
  // Plan's search and filters outlive a trip to Spending, and go when you leave for anywhere else.
  const [planBrowse, setPlanBrowse] = useState<PlanBrowse>()
  // Plan's search and filters survive a trip to Spending (any pot) or Sort, and reset on any other screen.
  const planBrowseKept = view === 'plan' || view === 'spending' || view === 'flow' && navigation.flow === 'sort'
  if (planBrowse && !planBrowseKept) setPlanBrowse(undefined)
  const planPage = <Suspense fallback={loading()}><PlanScreen today={today} browse={planBrowse} onBrowse={setPlanBrowse} reviewPersonId={reviewPersonId} document={document} setDocument={setDocument} saveStatus={status} accountBacked={!!onSignOut} month={navigation.month} onMonthChange={month => navigateTo(month ? { month } : { monthGiven: false })} planDestination={navigation.planDestination} onClearPlanDestination={clearPlanDestination} onViewAffectedTransfers={viewAffectedTransfers} onViewPayday={viewPayday} planItemId={typeof window.history.state?.northPlanItem === 'string' ? window.history.state.northPlanItem : undefined}
    onOpenSettings={section => navigateTo({ view: 'settings', section, month: navigation.month })} onOpenPayday={month => navigateTo({ view: 'flow', flow: 'payday', month }, { historyState: { northBackTo: 'Plan' } })}/></Suspense>
  const filteredPot = spendingPot(navigation.pot, amexPots)
  const spending = spendingView({ ...navigation, pot: filteredPot })
  // The trend's month menu stays on the trend; the record's stays on the record.
  const spendingPage = <Suspense fallback={loading()}><SpendingScreen document={document} setDocument={setDocument} month={navigation.month} onMonthChange={month => navigateTo({ month, pot: null, transaction: null, section: spending === 'record' ? 'transactions' : null })} today={today}
    view={spending} onBack={() => navigateTo({ section: null, pot: null, transaction: null })} potId={filteredPot} onOpenPot={(pot, month) => openPot(pot, month)} transactionId={navigation.transaction} onSort={openSort}
    onOpenRecord={group => navigateTo({ section: 'transactions', pot: null, transaction: null }, { historyState: group ? { northRecordGroup: group } : null })}
    onOpenCardSettings={() => navigateTo({ view: 'settings', section: 'cards' })} onOpenRules={() => navigateTo({ view: 'settings', section: 'rules' })}/></Suspense>
  return <AppLayout bare={bare} navigation={{ currentView: current, ownHeading, warning: error, saveStatus: status, email, people: document.household.adults, who: document.household.adults.find(adult => adult.id === shared?.adultId)?.name.trim(), onSignOut, onSelectView: selectView, setupComplete, counts, loop, hideLoop, homeTitle: formatMonth(navigation.month) }}>
    {saveNotice}
    {fromHome ? <HomeBack onBack={() => window.history.length > 1 ? window.history.back() : navigateTo({ view: 'home' })}/>
      : openedFrom && <HomeBack label={openedFrom} onBack={leaveCheck}/>}
    {UiGallery && new URLSearchParams(search).get('view') === 'ui-gallery'
      ? <Suspense fallback={null}><UiGallery/></Suspense>
      : !document.workflow.setupComplete
      ? <SetupWizard document={document} setDocument={setDocument} month={navigation.month} today={today} onFinish={() => navigateTo({ view: 'home' })} />
      : view === 'settings'
      ? <Suspense fallback={loading()}><SettingsPage document={document} setDocument={setDocument} section={setupComplete ? navigation.section as SettingsPlace | null : 'household'} onSelectSection={section => navigateTo({ view: 'settings', section })} onSetup={openSetup} setupComplete={setupComplete} today={today} status={status} warning={error} email={email} onSignOut={onSignOut}/></Suspense>
      : view === 'home'
      ? <Suspense fallback={loading()}><Home document={document} setDocument={setDocument} month={navigation.month} onOpen={openFromHome} potId={navigation.pot} onPotChange={changeHomePot} fromFlow={visit.from === 'transfers' || visit.from === 'update' || visit.from === 'setup'}/></Suspense>
      : view === 'plan' ? planPage
      : flow === 'payday' ? <Suspense fallback={loading()}><PaydayFlow document={document} setDocument={setDocument} month={navigation.month} person={navigation.person} today={today} onMonthChange={month => navigateTo({ month })}
        onOpenTarget={target => openTarget(target, 'Payday')} onEditIncome={() => navigateTo({ view: 'plan', month: editMonth(navigation.month), planDestination: null }, { historyState: { northEditIncome: true } })} affectedTransfers={affectedTransfers}/></Suspense>
      : flow === 'transfers' ? <Suspense fallback={loading()}><DoTransfers key={`${navigation.month}:${navigation.person === HOUSEHOLD}`} payOf={navigation.person} document={document} setDocument={setDocument} month={navigation.month} joint={navigation.person === HOUSEHOLD} today={today} onClose={leaveRun}
        onPayday={person => navigateTo({ view: 'flow', flow: 'payday', month: navigation.month, ...person ? { person } : {} }, { replace: true, historyState: window.history.state })} onJoint={() => navigateTo({ month: navigation.month, person: HOUSEHOLD }, { replace: true, historyState: window.history.state })}/></Suspense>
      : flow === 'update' ? <Suspense fallback={loading()}><UpdateFlow document={document} setDocument={setDocument} today={today} account={typeof window.history.state?.northUpdate === 'string' ? window.history.state.northUpdate : undefined}
        onClose={said => { leaveRun(); if (said) showToast(said.text, { label: 'Undo', onClick: () => { if (!madeUndo(setDocument, said.undo)) showToast(CHANGED_SINCE) } }) }}
        onSort={() => { const { to, state } = targetLocation({ view: 'review', step: 'placed' }); navigateTo(to, { replace: true, historyState: { ...window.history.state, ...state } }) }}/></Suspense>
      : flow === 'setup' ? <Suspense fallback={loading()}><SetupFlow document={document} setDocument={setDocument} {...setupState(window.history.state)} onHome={() => leaveSetup('home')} onSettings={() => leaveSetup('settings')}/></Suspense>
      : flow === 'questions' ? <Suspense fallback={loading()}><QuestionsPage document={document} setDocument={setDocument} person={navigation.person} today={today} onMoves={() => openMoves('Your questions')}/></Suspense>
      : flow === 'explain' ? <Suspense fallback={loading()}><ExplainPage document={document} setDocument={setDocument} today={today}/></Suspense>
      : flow === 'pay' ? <Suspense fallback={loading()}><PayPage document={document} setDocument={setDocument} statementKey={navigation.statement} today={today} onMove={() => openMoves('Pay')} onAnswer={personId => navigateTo({ view: 'flow', flow: 'questions', person: personId }, { historyState: { northBackTo: 'Pay' } })} onSort={openSort}/></Suspense>
      : flow === 'sort' ? <Suspense fallback={loading()}><SortPage document={document} setDocument={setDocument} onOpenCardSettings={() => navigateTo({ view: 'settings', section: 'cards' })} onOpenMonth={(pot, month) => openPot(pot, month)} onMoves={sorted => openMoves('Sort', sorted)}/></Suspense>
      : flow === 'moves' ? <Suspense fallback={loading()}><MovesPage document={document} setDocument={setDocument} onDone={leaveMoves} onSettings={() => navigateTo({ view: 'settings', section: 'moving-money' })} onOpenMonth={(pot, month) => openPot(pot, month)} today={today}/></Suspense>
      : flow === 'check' ? <Suspense fallback={loading()}><CheckPots document={document} setDocument={setDocument} person={navigation.person} onMoves={() => openMoves('Check pots')} onDone={leaveCheck} potId={typeof window.history.state?.northCheckPot === 'string' ? window.history.state.northCheckPot : null}/></Suspense>
      : spendingPage}
    {toast}
  </AppLayout>
}

/** What opened setting up a bank: from where, to connect which provider, or to approve which connection again. */
function setupState(state: { northFromHome?: unknown; northFromSettings?: unknown; northSetup?: { approve?: unknown; provider?: unknown } } | null) {
  const text = (value: unknown) => typeof value === 'string' ? value : undefined
  return { from: state?.northFromHome ? 'home' as const : state?.northFromSettings ? 'settings' as const : undefined, approve: text(state?.northSetup?.approve), provider: text(state?.northSetup?.provider) }
}

/**
 * The budget moved while this was open. Over everything, so nothing more can be edited or reported as saved; what's
 * typed in an open form stays behind it until the reload.
 */
function MovedBudget() {
  return <ModalDialog title="This budget has moved" onClose={() => {}} className="north-foundation moved-budget" footer={<button type="button" className="button button--primary" data-autofocus onClick={reload}>Reload</button>}>
    <p>This budget has moved to a shared household, so your last change isn’t saved. Reload North to open it, then make the change again.</p>
  </ModalDialog>
}

function LocalApp() {
  const state = useBudgetDocument()
  return <BudgetApp {...state} />
}

function CloudApp({ session, historyScope }: { session: Session; historyScope: string }) {
  const state = useCloudBudget(session.user)
  if (state.conflict) return <DocumentConflict onChoose={state.chooseConflict} />
  if (state.moved && !state.document) return <StuckScreen title="This budget has moved" message="It’s now a shared household. Reload North to open it." action="Reload" onAction={reload}/>
  if (!state.document) return <StuckScreen title={state.status || 'Budget unavailable'} message={state.error} action="Try again" onAction={reload}/>
  return <ToastNoteContext.Provider value={state.moved ? 'not in the shared budget' : undefined}>
    <BudgetApp document={state.document} setDocument={state.setDocument} status={state.status} error={state.error} email={session.user.email ?? undefined} onSignOut={signOut} historyScope={historyScope} moved={state.moved} />
  </ToastNoteContext.Provider>
}

const reload = () => window.location.reload()
const signOut = () => { void supabase?.auth.signOut() }

/** Signed in, with no budget to show: what's wrong, one way to try again, and Sign out. */
function StuckScreen({ title, message, action, onAction }: { title: string; message?: string; action: string; onAction: () => void }) {
  return <AccountScreen><h1>{title}</h1>{message && <Notice tone="critical">{message}</Notice>}<div className="form-actions"><button type="button" className="button button--outline" onClick={onAction}>{action}</button><button type="button" className="button button--quiet" onClick={signOut}>Sign out</button></div></AccountScreen>
}

const connectionMessage = 'North couldn’t check your account. Check your connection, then try again.'
type SharedRoute = Extract<HouseholdBudgetRoute, { kind: 'shared' }>

/** What a "Saved" toast must add while the shared budget doesn't have the change. */
function toastNote({ save, localOnly, problem }: ReturnType<typeof useSharedHouseholdBudget>) {
  if (save === 'conflict') return 'only in your draft, not the shared budget'
  if (localOnly) return 'only in this tab'
  return save === 'uncertain' || save === 'rejected' || !!problem && save !== 'saved' ? 'not yet in the shared budget' : undefined
}

function SharedApp({ route, email, historyScope, onRoute }: { route: SharedRoute; email?: string; historyScope: string; onRoute: (route: HouseholdBudgetRoute) => void }) {
  const editor = useSharedHouseholdBudget(route.scope)
  // Every screen gets the budget with the other adult's surprises hidden. Only the editor holds them as they are.
  const { state: visible, surprises } = useSurpriseView(editor, route.scope)
  // Then with what the bank shows, over what this adult may see.
  const { state, bank } = useBankView(visible, route.scope)
  const [checkFailed, setCheckFailed] = useState(false)
  /** A fresh membership lookup. The same membership keeps this editor, and any work only it holds. */
  const checkAccess = async () => {
    setCheckFailed(false)
    const next = await getHouseholdBudgetRoute(route.scope.userId)
    if (next.kind === 'transport-error' || next.kind === 'invalid-data') { setCheckFailed(true); return }
    if (next.kind === 'unavailable') return
    onRoute(next)
    // A different membership gets its own editor; this one has nothing to retry.
    if (next.kind === 'shared' && next.scope.householdId === route.scope.householdId && next.scope.membershipId === route.scope.membershipId
      && next.scope.adultId === route.scope.adultId) void editor.retry()
  }
  if (state.access === 'unavailable') return <StuckScreen title="This household is unavailable" message={checkFailed ? connectionMessage : undefined} action="Check access again" onAction={() => void checkAccess()}/>
  if (state.access === 'error') return <StuckScreen title="Budget unavailable" message={state.problem === 'invalid-data' ? 'North couldn’t read the shared budget.' : 'North couldn’t load the shared budget. Check your connection, then try again.'} action="Try again" onAction={() => void state.retry()}/>
  if (bank?.first === 'failed') {
    const name = list(connectable(import.meta.env.VITE_ACCOUNT_PROVIDERS as string | undefined).map(provider => provider.name))
    return <StuckScreen title={`Can’t load ${name}`} message={`North needs your balances from ${name} before it can show your budget. Check your connection, then try again.`} action="Try again" onAction={() => void bank.update()}/>
  }
  if (!state.document) return <AccountScreen><p role="status">Loading budget…</p></AccountScreen>
  return <SharedEditingContext.Provider value={sharedEditing(state, { adultId: route.scope.adultId, scope: route.scope, activeAdultIds: route.activeAdultIds, protectedAdultIds: route.protectedAdultIds })}>
    <SharedRecoveryContext.Provider value={state}>
      <SurprisesContext.Provider value={surprises}>
        <BankContext.Provider value={bank}>
          <ToastNoteContext.Provider value={toastNote(state)}>
            <BudgetApp document={state.document} setDocument={state.setDocument} status={sharedStatusLabel(state)} error="" email={email} onSignOut={signOut} historyScope={historyScope}/>
          </ToastNoteContext.Provider>
        </BankContext.Provider>
      </SurprisesContext.Provider>
    </SharedRecoveryContext.Provider>
  </SharedEditingContext.Provider>
}

/** One sign-in. The server says which budget the account opens; nothing is shown until it has. */
function SignedInApp({ session, generation }: { session: Session; generation: number }) {
  const userId = session.user.id
  const [route, setRoute] = useState<HouseholdBudgetRoute | null>(null)
  const [lookup, setLookup] = useState(0)
  const [scope] = useState(() => historyScope(userId))
  // Once, as the tab opens: a sign-in it hears of later is another tab's to go back from.
  const goBack = useEffectEvent(() => restoreReturnRoute(session.user.last_sign_in_at))
  useEffect(() => goBack(), [])
  useEffect(() => {
    let active = true
    void getHouseholdBudgetRoute(userId).then(next => {
      if (!active) return
      // The bank's rows kept here are for this membership alone.
      if (next.kind === 'shared') forgetKeptRows(next.scope)
      else if (next.kind === 'personal' || next.kind === 'unavailable') forgetKeptRows()
      setRoute(next)
    })
    return () => { active = false }
  }, [userId, lookup])
  const again = () => { setRoute(null); setLookup(value => value + 1) }
  if (!route) return <AccountScreen><p role="status">Checking your account…</p></AccountScreen>
  if (route.kind === 'personal') return <CloudApp session={session} historyScope={scope}/>
  if (route.kind === 'unavailable') return <StuckScreen title="This household is unavailable" action="Check access again" onAction={again}/>
  if (route.kind !== 'shared') return <StuckScreen title="Budget unavailable" message={connectionMessage} action="Try again" onAction={again}/>
  const { householdId, membershipId, adultId } = route.scope
  return <SharedApp key={JSON.stringify([userId, householdId, membershipId, adultId, generation])} route={route} email={session.user.email ?? undefined} historyScope={`${scope}:${membershipId}`} onRoute={setRoute}/>
}

export default function App() {
  // `generation` changes with the account, so signing out and back in starts again. A token refresh keeps it.
  const [auth, setAuth] = useState<{ session: Session | null; generation: number; loading: boolean }>({ session: null, generation: 0, loading: !!supabase })
  useEffect(() => {
    if (!supabase) return
    let active = true, heard = false, userId: string | undefined
    const apply = (session: Session | null) => {
      if (userId && userId !== session?.user.id) clearSignedInNavigation()
      // Also when the sign-in ended while North was closed.
      if (!session) forgetKeptRows()
      else if (userId !== session.user.id) forgetKeptRows({ userId: session.user.id })
      userId = session?.user.id
      setAuth(previous => ({ session, loading: false, generation: previous.session?.user.id === session?.user.id ? previous.generation : previous.generation + 1 }))
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => { heard = true; apply(next) })
    // The first session check can answer after a sign-out has already been heard.
    void supabase.auth.getSession().then(({ data, error }) => { if (active && !heard) apply(error ? null : data.session) })
    return () => { active = false; subscription.unsubscribe() }
  }, [])
  const { session, generation, loading } = auth
  const screen = !supabase ? <LocalApp /> : loading ? <AccountScreen><p role="status">Checking your account…</p></AccountScreen>
    : session ? <SignedInApp key={`${session.user.id}:${generation}`} session={session} generation={generation} /> : <AccountAccess />
  return <>{screen}<UpdateToast/></>
}
