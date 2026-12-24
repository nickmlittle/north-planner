import { lazy, Suspense, useEffect, useReducer, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { flushSync } from 'react-dom'
import { longDayDate } from '../formatting/date'
import { PageLayout, Sheet, usePhoneLayout } from '../components/ui'
import { useMobilePresentation } from '../components/ui/useMobilePresentation'
import { useToast } from '../components/ui/useToast'
import { answerKey } from '../domain/bankMoveAnswers'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, daysInMonth, localDate } from '../domain/cardTracker'
import { focusBehindDone, homeFocus, list, type HomeLead } from '../domain/homeFocus'
import { movedPence, removePotMove } from '../domain/topUp'
import { homeSections, sideName, soloAdult } from '../domain/homeSections'
import { comingUp, monthCalendar } from '../domain/comingUp'
import { confirmPay, nextPayAsk, payDateRange, restorePayRecord, snoozePay, type UsualPayDay, setPayDate, usualPayDay } from '../domain/payConfirmation'
import { plannedPay } from '../domain/monthStages'
import { potSide, taskSide, type Side } from '../domain/ownership'
import { isPinned, setPinned } from '../domain/pins'
import { transactionsWaiting, waitingKey } from '../domain/cardSorting'
import { approveTask, freshnessLine, latestText, typedStaleText, updateNudge } from '../domain/freshness'
import { providerFor } from '../domain/providers'
import { finishSetupTask } from '../domain/setup/words'
import { startGoThrough, type GoThrough } from '../domain/goThrough'
import { liveOn } from '../domain/liveOn'
import { householdState, type HomeTarget, type HouseholdTask } from '../domain/householdState'
import { fromHomeTarget, sectionTarget } from '../domain/sectionsModel'
import type { AppTarget } from '../state/targets'
import { resolveBudget } from '../domain/monthlyBudget'
import { noting, undoing, type Press } from '../domain/undo'
import { answerPriceRise, undoPriceRiseAnswer } from '../domain/priceReminders'
import { answerRenewal, undoRenewalAnswer } from '../domain/recurringBills'
import { formatMonth } from '../formatting/month'
import { shortAccountLabels } from './budgetLabels'
import { destinationNamer } from './cardLabels'
import { MoveQuestion } from './MoveQuestion'
import { GoThroughSheet } from './GoThroughSheet'
import { PriceRiseSheet, riseAnswered } from './PriceRiseSheet'
import { RenewalSheet } from './RenewalSheet'
import { CHANGED_SINCE, madeUndo } from './placing'
import { paceLine, pounds, spendingBasis } from './spendingFormat'
import { useMovesToExplain } from '../state/explain'
import { useBank } from '../state/bank'
import { waitingSetup } from '../state/bankRows'
import { useBankCheck } from '../state/useBankCheck'
import { useFreshness } from '../state/useFreshness'
import { useViewerPerson } from '../state/transferPerson'
import { HomeNext } from './HomeNext'
import { PayDateSheet } from './PayDateSheet'
import { HomeSection } from './HomeSection'
import { LinkRow, SectionTasks, TodoList } from './HomeTasks'
import { ComingUp } from './ComingUp'
import { potDetail } from '../domain/potDetail'
import { PotSheet } from './PotSheet'
import { statusTab } from './sectionStatus'
import { potFocusTarget } from './potFocus'
import { UploadSheet } from './UploadSheet'
import './Home.css'
import type { CheckDrafts } from './CheckPots'
import { useFormEdit, useSharedEditing } from '../state/sharedEditing'
import type { EditBase } from '../state/useSharedHouseholdBudget'

const loadAccounts = () => import('./AccountsSheet')
const AccountsSheet = lazy(() => loadAccounts().then(module => ({ default: module.AccountsSheet })))
const BalanceSheet = lazy(() => loadAccounts().then(module => ({ default: module.BalanceSheet })))
const CheckPots = lazy(() => import('./CheckPots').then(module => ({ default: module.CheckPots })))

/** On phones this many to-dos show, then Show N more. */
const SHOWN_TASKS = 3

/** Whether Home has opened since the app loaded. */
let opened = false

type Props = {
  document: BudgetDocument
  /** Answering a renewal (Same price, Save new price) edits the document. */
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** The app's selected month. Home shows the now month instead, so it's only here for the app's links. */
  month?: string
  /** Every row and figure opens somewhere: Plan, Spending (a pot, a statement, To sort), Payday or Settings. */
  onOpen: (target: AppTarget) => void
  /** Today; tests pass a fixed one. */
  today?: string
  /** The pot opened over Home, when the app keeps it in the link. Without it Home keeps it itself. */
  potId?: string | null
  onPotChange?: (potId: string | null) => void
  /** Back from Do my transfers or Update, whose page took the focus with it. */
  fromFlow?: boolean
}

const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/**
 * Home: one thing to do on the card, then the household's pots and yours with their to-dos, then what's coming up, all
 * from `householdState`, `homeFocus` and `homeSections`. Phones gather the to-dos into one list under the card.
 */
export function Home({ document, setDocument, onOpen: onOpenElsewhere, today = localDate(), potId: linkedPot, onPotChange, fromFlow = false }: Props) {
  const [ownPot, setOwnPot] = useState<string | null>(null)
  const openPotId = onPotChange ? linkedPot ?? null : ownPot
  const setPot = onPotChange ?? setOwnPot
  const [renewal, setRenewal] = useState<{ itemId: string; date: string }>()
  const [priceRise, setPriceRise] = useState<{ itemId: string; rise: string }>()
  // A single move to explain, asked about over Home.
  const [explaining, setExplaining] = useState<string>()
  // Go through them: a waiting group's rows over Home, so it ends back here.
  const [going, setGoing] = useState<GoThrough | null>(null)
  const { show, hide: hideToast, toast } = useToast()
  // The find the last toast was for, so the card's Undo takes only its own toast with it.
  const [toastFor, setToastFor] = useState<typeof found>()
  const showToast: typeof show = (...said) => { setToastFor(undefined); show(...said) }
  // Uploading and checking balances happen over Home, so you end up back here.
  const [uploading, setUploading] = useState(false)
  const [checking, setChecking] = useState<{ person?: string; pot?: string }>()
  const [finding, setFinding] = useState(false)
  // How fresh the accounts are, and one of them being typed, over Home.
  const [listing, setListing] = useState(false)
  const [typing, setTyping] = useState<string>()
  // Your pay date, changed for one month from Coming up.
  const [editingPay, setEditingPay] = useState<{ month: string; personId: string; date: string; usual: UsualPayDay; range?: { min: string; max: string }; base: EditBase | null }>()
  const payEdit = useFormEdit(setDocument)
  // The card's Find, finished: the card says so until you leave Home, or clears itself away when nothing else was left.
  const [found, setFound] = useState<{ potId: string; ids: string[]; from: string[] }>()
  // What its card does, settled once its moves are in the budget. One that has stood with its own Undo stays, even if
  // nothing is left later. Once cleared, a line under "Nothing needs you today" says it instead.
  const [fate, setFate] = useState<{ find: typeof found; is: 'staying' | 'clearing' | 'cleared' }>()
  // Balances typed and not saved yet, so closing the check doesn't lose them.
  const [drafts] = useState<CheckDrafts>(() => new Map())
  // Acting on something often removes what you pressed: focus then goes to the card, not nowhere.
  const card = useRef<HTMLElement>(null)
  const acted = useRef(false)
  /** Takes focus to the card's heading when what had it has gone, and never from anything else. */
  const refocus = () => { if (globalThis.document.activeElement === globalThis.document.body) (card.current?.querySelector<HTMLElement>('h2[tabindex="-1"]') ?? card.current)?.focus({ preventScroll: true }) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (fromFlow) refocus() }, [])
  const onOpen = (target: HomeTarget, task?: HouseholdTask) => {
    if (target.view === 'renewal') setRenewal({ itemId: target.itemId, date: target.date })
    else if (target.view === 'price-rise') setPriceRise({ itemId: target.itemId, rise: target.rise })
    else if (target.view === 'explain' && target.key) setExplaining(target.key)
    // Your own questions open the Your questions page; anyone else's go through over Home.
    else if (target.view === 'go-through' && task?.kind === 'questions' && target.on.kind === 'person' && target.on.personId === person) onOpenElsewhere(sectionTarget(task, state.month) as AppTarget)
    else if (target.view === 'go-through') { const group = transactionsWaiting(document).find(row => row.key === waitingKey(target.on)); if (group) setGoing(startGoThrough(group)) }
    // A task lands on the step it names; a row on its own place.
    else {
      const elsewhere = (task ? sectionTarget(task, state.month) : fromHomeTarget(target, state.month)) as AppTarget
      if ('flow' in elsewhere && elsewhere.flow === 'check') setChecking({ person: elsewhere.person, pot: elsewhere.pot })
      else if ('view' in elsewhere && elsewhere.view === 'review' && elsewhere.bringIn) setUploading(true)
      else onOpenElsewhere(elsewhere)
    }
  }
  const signedIn = useSharedEditing()?.adultId
  const answered = (text: string, undo: (current: BudgetDocument) => BudgetDocument) => showToast(text, { label: 'Undo', onClick: () => { if (!madeUndo(setDocument, undo)) showToast(CHANGED_SINCE) } })
  /** A renewal's Same price or a price rise's Keep it, in place: answers it without opening the sheet, with Undo. */
  const samePrice = (task: HouseholdTask) => {
    if (task.target.view === 'price-rise') {
      const { itemId, rise } = task.target, press: Press = {}, now = new Date()
      setDocument(noting(press, current => answerPriceRise(current, itemId, rise, 'keep', today, now)))
      answered(riseAnswered(document, itemId, rise, 'keep', today), undoPriceRiseAnswer(press, itemId))
      return
    }
    if (task.target.view !== 'renewal') return
    const { itemId, date } = task.target
    const press: Press = {}, now = new Date()
    setDocument(noting(press, current => answerRenewal(current, itemId, date, undefined, now)))
    answered(`${resolveBudget(document.budget, date.slice(0, 7)).items.find(item => item.id === itemId)?.name ?? 'Renewal'}: same price`, undoRenewalAnswer(press, itemId, date))
  }
  type PayOf = { month: string; personId: string }
  /** "Yes, it's in" and "Not yet" on the pay card, each undone by putting the person's record back. */
  const answerPay = (lead: PayOf, change: (current: BudgetDocument) => BudgetDocument, text: string) => {
    const press: Press = {}
    const recordIn = (current: BudgetDocument) => current.payConfirmations?.[lead.month]?.[lead.personId]
    setDocument(noting(press, change))
    answered(text, undoing(press, recordIn, (current, before) => restorePayRecord(current, lead.month, lead.personId, recordIn(before))))
  }
  /** Someone who lives on a set amount says how much came in, which confirms it. */
  const payIn = (lead: PayOf) => { if (lead.personId === person && liveOn(document.budget, person, lead.month)) return onOpenElsewhere({ flow: 'transfers', month: lead.month, person }); const now = new Date(); answerPay(lead, current => confirmPay(current, lead.month, lead.personId, now, signedIn), 'Pay confirmed') }
  const payNotYet = (lead: Extract<HomeLead, { kind: 'pay' }>) => { const now = new Date(); answerPay(lead, current => snoozePay(current, lead.month, lead.personId, today, now), 'We’ll ask again in an hour') }
  const names = shortAccountLabels(document.budget.accounts, document.household.adults)
  const naming = { nameDestination: destinationNamer(document), nameAccount: (id: string) => names.get(id) ?? 'Account' }
  // Whose Home this is: the signed-in adult; in local-only mode this device's person (Payday's switch or Settings › On this device), unset being Both.
  const person = useViewerPerson(document.household.adults.map(adult => adult.id))
  // "Not yet" holds the pay question for an hour: Home draws again when it runs out, so the card comes back by itself.
  const [, askAgain] = useReducer((count: number) => count + 1, 0)
  const askAt = nextPayAsk(document, today)
  useEffect(() => {
    if (askAt === undefined) return
    const timer = window.setTimeout(askAgain, Math.max(0, askAt - Date.now()) + 50)
    return () => window.clearTimeout(timer)
  }, [askAt])
  const explain = useMovesToExplain(document, today)
  const { stale: stalePots, checking: checkingBank, line: bankLine } = useBankCheck(document, today)
  const state = householdState(document, today, person, { ...naming, stalePots, checkingBank, explain })
  const asking = explain.find(move => answerKey(move) === explaining)
  // A link can name a pot that's gone or has no card (the Amex pot): it opens nothing.
  const shownPot = !!openPotId && !!potDetail(document, openPotId, today, state.month)
  // The now month: the next month once its payday is all ticked, so "December" shows on 30 Nov once funded.
  const name = monthName(state.month)
  const nameOf = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  const freshness = useFreshness(document), bank = useBank(), membershipId = useSharedEditing()?.scope?.membershipId, onPhone = usePhoneLayout()
  const line = freshness && freshnessLine(freshness.rows, freshness.viewer, freshness.today)
  const current = homeFocus(state, document, today, person, { noUpload: !!line && onPhone })
  // Only while those moves are still there and the pot is still here and paid up.
  const landed = !!found && found.ids.every(id => cardTracker(document).potMoves?.some(move => move.id === id))
  const foundState = found && potDetail(document, found.potId, today, state.month)?.state
  const paid = landed && foundState && foundState !== 'short' ? found : undefined
  // A short pot or payday moves matter more than saying so: then Undo goes in a toast.
  const outranked = !!paid && (current.lead.kind === 'short' || current.lead.kind === 'moves' || current.lead.kind === 'joint')
  const quiet = current.lead.kind === 'quiet'
  const is = found && fate?.find === found ? fate.is : undefined
  const isCleared = !!paid && is === 'cleared'
  const done = outranked || isCleared ? undefined : paid
  /** Nothing else was left to do, so the card goes and its Undo is in a toast. */
  const clears = !!done && quiet && is !== 'staying'
  const settled = clears ? 'clearing' : 'staying'
  if (done && is !== settled) setFate({ find: done, is: settled })
  const focus = done ? focusBehindDone(current) : current
  const undoFound = (find: NonNullable<typeof found>) => { if (!madeUndo(setDocument, latest => find.ids.reduce(removePotMove, latest))) showToast(CHANGED_SINCE); setFound(now => now === find ? undefined : now) }
  const paidName = document.budget.pots.find(pot => pot.id === paid?.potId)?.name ?? 'Pot'
  const covered = done && {
    name: paidName,
    fact: `${pounds(movedPence(document, done.ids)).replace(/\.00$/, '')} moved from ${list(done.from)}`,
    ...clears ? { onCleared: () => setFate({ find: done, is: 'cleared' }) } : { onUndo: () => { if (toastFor === done) hideToast(); undoFound(done) } },
  }
  // The find whose Undo a toast holds, because its card gives way or will clear. A card that gives way
  // leaves alone any toast with a button: it's this find's own, or a later press's.
  const [toasted, setToasted] = useState<{ find: NonNullable<typeof found> }>()
  const givesWay = landed && is !== 'cleared' && (outranked || foundState === 'short')
  if (found && (givesWay ? !toast.props.action : clears && !is)) { setToasted({ find: found }); setToastFor(found) }
  // Dropped once the card gives way, its pot is short again, its moves go, or something leads after it cleared, so it can't
  // come back. Before its moves are in the budget there's nothing to judge.
  if (found && (outranked || (landed || is) && !paid || isCleared && !quiet)) setFound(undefined)
  useEffect(() => {
    if (!toasted) return
    const { potId, ids } = toasted.find
    show(`${pounds(movedPence(document, ids))} moved to ${document.budget.pots.find(pot => pot.id === potId)!.name}`, { label: 'Undo', onClick: () => undoFound(toasted.find) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toasted])
  const isDone = !!done
  useEffect(() => { if (isDone) card.current?.focus({ preventScroll: true }) }, [isDone])
  const fresh = state.spending?.fresh
  const latest = line && fresh && latestText(fresh.through)
  const basis = latest ? latest.text : fresh ? spendingBasis(fresh.through) : undefined
  const basisLink = line && { label: onPhone ? line.short : line.text, short: line.alone ? '' : latest?.short, onClick: () => { void loadAccounts(); setListing(true) } }
  const lineButton = () => window.document.querySelector<HTMLElement>('.page-basis-link')
  // The rise plays once, the first time Home opens.
  const [rise] = useState(() => !opened)
  useEffect(() => { opened = true }, [])
  const openPlan = () => onOpen(state.rows.plan.target)
  /** The one plan item behind a pot, to open it ready to edit; with several, the plan itself. */
  const planItem = (potId: string) => {
    const items = resolveBudget(document.budget, state.month).items.filter(item => item.destination.kind === 'pot' && item.destination.potId === potId)
    return items.length === 1 ? { editItemId: items[0]!.id } : {}
  }
  const spendingPot = (potId: string) => state.spending?.groups.flatMap(group => group.pots).find(row => row.potId === potId)
  // The panel's sentence already says where a pot is heading: the note only adds a weekly figure, and in the month's
  // last week there isn't one apart from what's left.
  const paceNote = (potId: string) => { const pot = spendingPot(potId); return pot?.weeklyPence !== undefined && daysInMonth(state.month) - Number(today.slice(8)) + 1 > 7 ? paceLine(pot) || undefined : undefined }
  useEffect(() => {
    if (!acted.current) return
    const timer = window.setTimeout(refocus)
    return () => window.clearTimeout(timer)
  }, [document, uploading, checking, openPotId, renewal, priceRise, explaining])
  const cardName = cardTracker(document).cards[0]?.name
  const comingRows = comingUp(document, today, person)
  // A quiet day still says when your pay is due, until you confirm it.
  const yourPay = comingRows.find(row => row.kind === 'pay' && row.editable && row.date >= today)
  const upcoming = state.status.upToDate ? state.status.next ?? (yourPay ? `Your pay is due on ${longDayDate(yourPay.date)}` : undefined) : undefined
  const mobile = useMobilePresentation()
  const sections = homeSections(state, document, focus, today, person)
  const solo = soloAdult(state, document, person)
  const headingFor = (side: Side) => sideName(document, solo ?? side, person)
  const leadSide = (lead: HomeLead): Side => lead.kind === 'task' ? taskSide(document, lead.task, person)
    : lead.kind === 'short' || lead.kind === 'check' || lead.kind === 'pot' ? potSide(document, lead.potId)
    : lead.kind === 'moves' || lead.kind === 'pay' ? person : 'household'
  /** Pinning, for a pot Home lists. */
  const pinFor = (potId: string) => {
    const section = sections.find(row => row.pots.some(pot => pot.potId === potId))
    if (!section) return undefined
    const pinned = isPinned(document, potId)
    const who = document.household.adults.length < 2 ? 'Only your Home shows this pin.'
      : section.side === 'household' ? 'Pins on household pots show for both of you.'
      : `Only ${section.side === person ? 'your' : `${nameOf(section.side)}’s`} Home shows this pin.`
    const onlyPin = pinned && section.pots.length > 1 && section.pots.filter(pot => isPinned(document, pot.potId)).length === 1
    const name = document.budget.pots.find(pot => pot.id === potId)?.name ?? 'Pot'
    return {
      pinned,
      note: onlyPin ? `${who} It’s the only pin here, so unpinning shows all ${section.pots.length} pots.` : who,
      onToggle: () => {
        setDocument(current => setPinned(current, potId, !pinned))
        setFinding(false)
        setPot(null)
        // Undo puts back only this pin, and its button goes with the toast: focus the pot again.
        showToast(`${name} ${pinned ? 'unpinned' : 'pinned'}`, { label: 'Undo', onClick: () => {
          flushSync(() => setDocument(current => setPinned(current, potId, pinned)))
          potFocusTarget(potId)?.focus()
        } })
      },
    }
  }
  // While you have moves to make, everything else waits behind one line.
  const busy = focus.lead.kind === 'moves' && !!(focus.lead.left.count || focus.lead.left.check)
  const words = { person, today, nameOf, cardName }
  // The phone's one list runs most pressing first, whoever's each is; the sections only say whose.
  const todoRows = focus.rest.flatMap(task => {
    const section = sections.find(row => row.tasks.includes(task))
    return section ? [{ task, label: task.mixed ? '' : section.title, household: section.side === 'household' }] : []
  })
  const waitingRows = sections.flatMap(section => section.waiting.map(task => ({ task, label: section.title, household: section.side === 'household' })))
  // Phones show one section at a time. Today's card is the first thing in To do, so a day with a card has that section.
  // A linked pot opens on its own section.
  const toApprove = freshness && approveTask(freshness.rows, freshness.viewer)
  const approveRow = toApprove && <LinkRow title={toApprove.title} meta={toApprove.meta} onClick={() => onOpenElsewhere({ flow: 'setup', approve: toApprove.connectionId })}/>
  // Setting up asks for nothing to be moved, so it comes after everything that does.
  const unfinished = bank?.rows && membershipId ? waitingSetup(bank.rows, membershipId) : undefined, toFinish = unfinished && finishSetupTask(providerFor(unfinished.provider).name)
  const setupRow = toFinish && <LinkRow title={toFinish.title} meta={toFinish.meta} onClick={() => onOpenElsewhere({ flow: 'setup' })}/>
  const nudge = freshness && updateNudge(freshness.rows, freshness.viewer, freshness.today, { uploadAsked: state.tasks.some(task => task.kind === 'upload') })
  const nudgeRow = nudge && <LinkRow title={nudge.title} meta={nudge.meta} onClick={() => onOpenElsewhere({ flow: 'update' })}/>
  const householdSide = sections.some(section => section.side === 'household') ? 'household' : sections[0]?.side
  const typed = freshness?.rows.find(row => row.accountId === typing)
  const old = (potId: string) => freshness && typedStaleText(freshness.rows, potId, document, freshness.today)
  const todoTab = mobile && !!(todoRows.length || waitingRows.length || approveRow || setupRow || focus.lead.kind !== 'quiet' || covered)
  const linkedSide = openPotId ? sections.find(section => section.pots.some(pot => pot.potId === openPotId))?.side : undefined
  const homeTabs = { label: 'Home sections', initial: linkedSide, tabs: [
    ...todoTab ? [{ id: 'todo', label: 'To do' }] : [],
    ...sections.map(section => ({ id: section.side, label: section.title, ...statusTab(section.status) })),
    ...comingRows.length ? [{ id: 'coming', label: 'Coming up' }] : [],
  ] }
  const openOld = openPotId ? old(openPotId) : undefined, openPotAccount = document.budget.pots.find(pot => pot.id === openPotId)?.accountId
  return <PageLayout className={'home-page north-foundation' + (rise ? ' home-page--rise' : '')} bodyClassName="home-split" onClickCapture={() => { acted.current = true }}
    header={{ titleText: 'Home', titlePrefix: 'Home, ', title: name, titleInDate: true, date: longDayDate(today), basis, basisLink, note: line || checkingBank ? undefined : bankLine }}
    sections={homeTabs} cardSection="todo"
    card={<HomeNext {...words} done={covered} doneNote={clears || isCleared ? `${paidName} is covered` : undefined} lead={focus.lead} side={headingFor(leadSide(focus.lead))} household={(solo ?? leadSide(focus.lead)) === 'household'} focusRef={card} next={cardName ? upcoming?.replace(/ bill by /, ` ${cardName} bill by `) : upcoming} onPlan={openPlan} onFind={pot => { setFinding(true); setPot(pot) }}
        onNext={state.status.next && state.upcoming[0] ? () => onOpen(state.upcoming[0]!.target, state.upcoming[0]) : undefined}
        onOpen={onOpen} onOpenPot={setPot} onCheck={pot => setChecking({ pot })} onQuickAnswer={samePrice} onTransfers={forMonth => onOpenElsewhere({ flow: 'transfers', month: forMonth })} onPayIn={payIn} onPayNotYet={payNotYet}
        payPence={focus.lead.kind === 'pay' && !liveOn(document.budget, focus.lead.personId, focus.lead.month) ? plannedPay(document, focus.lead.month, focus.lead.personId) : undefined}/>}
    after={<>
    {toast}
    {editingPay && <PayDateSheet current={editingPay.date} usual={editingPay.usual} range={editingPay.range} onClose={() => setEditingPay(undefined)}
      onSave={date => payEdit.apply(editingPay.base, latest => setPayDate(latest, editingPay.month, editingPay.personId, date))}/>}
    {shownPot && openPotId && <PotSheet key={openPotId} placement="sheet" document={document} setDocument={setDocument} potId={openPotId} month={state.month} today={today}
      staleThrough={state.spending?.fresh.stale ? state.spending.fresh.through : undefined} onClose={() => { setFinding(false); setPot(null) }} find={finding}
      onTransactions={() => onOpen({ view: 'month', month: state.month, potId: openPotId })} onCheck={() => { setPot(null); setChecking({ pot: openPotId }) }}
      old={openOld ? { text: openOld, onCheck: () => { setPot(null); setTyping(openPotAccount) } } : undefined}
      onPlan={() => onOpen({ view: 'plan', month: state.month, ...planItem(openPotId) })} note={paceNote(openPotId)} ahead={spendingPot(openPotId)?.tone === 'ahead'} pin={pinFor(openPotId)}
      onToast={(text, undo) => showToast(text, undo && { label: 'Undo', onClick: undo })} onFound={(ids, from) => setFound({ potId: openPotId, ids, from })}/>}
    {freshness && (listing || typed) && <Suspense fallback={null}>
      {listing && <AccountsSheet document={document} freshness={freshness} onPhone={onPhone} checking={bank?.refresh === 'running'} returnFocusTo={lineButton} onClose={() => setListing(false)} onApprove={connectionId => { setListing(false); onOpenElsewhere({ flow: 'setup', approve: connectionId }) }}
        onCheckNow={() => { void bank?.update() }} onUpdate={() => { setListing(false); onOpenElsewhere({ flow: 'update' }) }}
        onOpen={row => { setListing(false); if (row.way === 'typed') setTyping(row.accountId); else onOpenElsewhere({ flow: 'update', account: row.accountId }) }}/>}
      {typed && <BalanceSheet row={typed} document={document} setDocument={setDocument} today={today} returnFocusTo={lineButton} onClose={() => setTyping(undefined)} onSaved={text => { setTyping(undefined); showToast(text) }}/>}
    </Suspense>}
    {uploading && <UploadSheet document={document} setDocument={setDocument} onClose={() => setUploading(false)} onSort={() => { setUploading(false); onOpenElsewhere({ view: 'review', step: 'placed' }) }}/>}
    {checking && <Sheet title="Check pots" placement="sheet" size="lg" className="north-foundation home-check" onClose={() => setChecking(undefined)}>
      <Suspense fallback={null}><CheckPots embedded drafts={drafts} document={document} setDocument={setDocument} person={checking.person} potId={checking.pot ?? null} today={today}
        onMoves={() => { setChecking(undefined); onOpenElsewhere({ view: 'move' }) }} onDone={() => setChecking(undefined)} onSaved={text => showToast(text)}/></Suspense>
    </Sheet>}
    {asking && <MoveQuestion document={document} setDocument={setDocument} move={asking} today={today} onClose={() => setExplaining(undefined)} onAnswered={(text, undo) => { setExplaining(undefined); answered(text, undo) }}/>}
    {going && <GoThroughSheet document={document} setDocument={setDocument} start={going} today={today} onEnd={text => { setGoing(null); if (text) showToast(text) }}/>}
    {priceRise && <PriceRiseSheet document={document} setDocument={setDocument} {...priceRise} today={today} onClose={() => setPriceRise(undefined)}
      onAnswered={(text, undo) => { setPriceRise(undefined); answered(text, undo) }}
      onEditItem={(itemId, itemMonth) => { setPriceRise(undefined); onOpenElsewhere({ view: 'plan', editItemId: itemId, month: itemMonth }) }}/>}
    {renewal && <RenewalSheet document={document} setDocument={setDocument} itemId={renewal.itemId} date={renewal.date} today={today} onClose={() => setRenewal(undefined)}
      onAnswered={(text, undo) => { setRenewal(undefined); answered(text, undo) }}
      onEditItem={(itemId, itemMonth) => { setRenewal(undefined); onOpenElsewhere({ view: 'plan', editItemId: itemId, month: itemMonth ?? state.month }) }}/>}
    </>}>{({ panel, phone }) => <>
      {mobile && <TodoList {...words} first={approveRow} last={setupRow} limit={busy ? 0 : SHOWN_TASKS} rows={todoRows} waiting={waitingRows} onOpen={onOpen} onQuickAnswer={samePrice} panel={panel('todo')} keep={phone && todoTab}/>}
      <div className="home-owners">{sections.map(section => <HomeSection key={section.side} section={section} document={document} person={person} month={state.month} today={today} stale={!!fresh?.stale}
        onOpenPot={setPot} onSetOwner={() => onOpen({ view: 'settings', section: 'accounts' })} onPlan={openPlan} onMoves={() => onOpenElsewhere({ view: 'move' })} nameAccount={naming.nameAccount} staleText={old} panel={panel(section.side)}>
        {!mobile && <SectionTasks {...words} first={section.side === householdSide && approveRow} last={section.side === householdSide && (setupRow || nudgeRow) && <>{setupRow}{nudgeRow}</>} tasks={section.tasks} waiting={section.waiting} title={section.title} household={section.side === 'household'} onOpen={onOpen} onQuickAnswer={samePrice}/>}
      </HomeSection>)}</div>
      <ComingUp rows={comingRows} today={today} sideName={headingFor} panel={panel('coming')} calendar={monthCalendar(document, today, person)}
        onPayIn={row => { if (row.month && row.personId) payIn({ month: row.month, personId: row.personId }) }} onEditPay={row => {
        const usual = row.month && row.personId ? usualPayDay(document, row.month, row.personId) : undefined
        if (usual) setEditingPay({ month: row.month!, personId: row.personId!, date: row.date, usual, range: payDateRange(document, row.month!, row.personId!), base: payEdit.capture() })
      }}/>
    </>}</PageLayout>
}
