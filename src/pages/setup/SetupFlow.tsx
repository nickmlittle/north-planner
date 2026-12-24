import { useCallback, useEffect, useRef, useState, type Dispatch, type MouseEvent, type ReactNode, type SetStateAction } from 'react'
import { Clock } from 'lucide-react'
import { contentIcon, FieldError, Notice, Seal } from '../../components/ui'
import type { BudgetDocument } from '../../domain/budgetDocument'
import { localDate } from '../../domain/cardTracker'
import { metaText } from '../../domain/freshness'
import { connectable, providerFor, type ProviderInfo } from '../../domain/providers'
import type { Preview } from '../../domain/setup/preview'
import { setupSteps, type SetupStep } from '../../domain/setup/steps'
import { aboutWords, connectedWords, connectingWords, type Connecting, type Words } from '../../domain/setup/words'
import { readAccountRows, type AccountConnection, type AccountRowsRead } from '../../state/accountsApi'
import { useBank } from '../../state/bank'
import { isSetUp } from '../../state/bankRows'
import { finishBankReturn } from '../../state/bankReturn'
import type { HouseholdBudgetScope } from '../../state/householdBudgetApi'
import { useSharedEditing } from '../../state/sharedEditing'
import { useApprovalWait } from '../../state/useApprovalWait'
import { useApprove } from '../../state/useApprove'
import { useFreshness } from '../../state/useFreshness'
import { useSetup } from '../../state/useSetup'
import { useParkedFocus, useScreenChange } from '../onePress'
import { TransfersFrame } from '../TransfersFrame'
import { Actions, Head } from './SetupParts'
import { Balances, Done, Finish, Match } from './SetupSteps'
import './setup.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** The provider to connect, by ID, when Settings names one. */
  provider?: string
  /** Opened to approve this connection again, whether or not its access has ended. */
  approve?: string
  /** The page that opened it, which Close goes back to. */
  from?: 'home' | 'settings'
  onHome: () => void
  onSettings: () => void
}

/**
 * Guided setup, one step at a time over the whole page: what connecting does, the bank's approval, which pot is which, what
 * the budget and the bank disagree on, and Finish. Approving again is the same page without the steps. Where it opens is
 * worked out from the connection, so the address is enough, on any device. In a build that offers no bank, or a budget that
 * isn't shared, there is no setup and it closes.
 */
export function SetupFlow(props: Props) {
  const scope = useSharedEditing()?.scope, offered = connectable(import.meta.env.VITE_ACCOUNT_PROVIDERS as string | undefined), isOffered = !!scope && offered.length > 0
  // Leaving goes back a page, so it happens once: not again for a second press or StrictMode's second effect.
  const left = useRef(false)
  const once = (leave: () => void) => () => { if (left.current) return; left.current = true; leave() }
  const onHome = once(props.onHome), onSettings = once(props.onSettings)
  useEffect(() => { if (!isOffered) onSettings() })
  return isOffered ? <Connection {...props} scope={scope} offered={offered} onHome={onHome} onSettings={onSettings}/> : null
}

type Back = 'other' | 'refused' | 'done'

function Connection({ document, setDocument, scope, offered, provider: wanted, approve: approving, from, onHome, onSettings }: Props & { scope: HouseholdBudgetScope; offered: readonly ProviderInfo[] }) {
  const [rows, setRows] = useState<AccountRowsRead>()
  /** What came of a sign-in at the bank, for someone just back from it. */
  const [back, setBack] = useState<Back>()
  /** When the bank was last read before it was approved again. Known only while waiting for it. */
  const [waited, setWaited] = useState<{ since?: string }>()
  const [isAbout, setIsAbout] = useState(false)
  const [problem, setProblem] = useState<string>()
  const { approve, leaving } = useApprove(scope)
  const bank = useBank(), reloadBank = useRef(bank?.reload)
  useEffect(() => { reloadBank.current = bank?.reload })
  useParkedFocus()

  const load = useCallback(async () => {
    const next = await readAccountRows(scope)
    // A look that fails while something is on screen changes nothing: the next one may not.
    setRows(before => next.kind === 'failed' && before?.kind === 'loaded' ? before : next)
    const mine = next.kind === 'loaded' ? next.connections.find(row => row.membershipId === scope.membershipId && row.signedIn && (row.state === 'awaiting-approval' || row.state === 'catching-up')) : undefined
    if (mine) setWaited(before => before ?? { ...mine.lastGoodUpdateAt ? { since: mine.lastGoodUpdateAt } : {} })
    return next
  }, [scope])
  useEffect(() => {
    let isOpen = true
    void finishBankReturn(scope).then(answer => {
      if (!isOpen) return
      if (answer) setBack(answer.kind === 'done' ? 'done' : answer.kind === 'refused' && answer.reason === 'other-sign-in' ? 'other' : 'refused')
      void load()
    })
    // They may have signed in at the bank in another browser, as an iPhone does from the Home Screen.
    const onReturn = () => { if (window.document.visibilityState === 'visible') void load() }
    window.document.addEventListener('visibilitychange', onReturn)
    return () => { isOpen = false; window.document.removeEventListener('visibilitychange', onReturn) }
  }, [load, scope])

  const loaded = rows?.kind === 'loaded' ? rows : undefined
  const live = loaded?.connections.filter(row => row.state !== 'ended') ?? []
  const mine = live.filter(row => row.membershipId === scope.membershipId && offered.some(provider => provider.id === row.provider))
  const connection = mine.find(row => row.id === approving) ?? mine.find(row => row.provider === wanted) ?? mine[0]
  const provider = connection ? providerFor(connection.provider) : offered.find(row => row.id === wanted) ?? offered[0]!
  const { waiting, again: waitAgain } = useApprovalWait(scope, connection, !!loaded?.stopped, load)

  const isLinked = !!loaded && !!connection && isSetUp(loaded, connection)
  const again = connection?.lastGoodUpdateAt ? { lastGoodAt: waited?.since ?? connection.lastGoodUpdateAt, isLinked, ...connection.state === 'active' && connection.approvalEndsOn ? { endsOn: connection.approvalEndsOn } : {} } : undefined
  const isBack = !!waited || back === 'done'

  // Once it's approved, the rest of North draws from what has just been read.
  const isActive = connection?.state === 'active'
  useEffect(() => { if (isActive && isBack) void reloadBank.current?.() }, [isActive, isBack])

  const kind = ((): Connecting | 'loading' | 'failed' | 'about' | 'approved' | 'steps' | 'leave' => {
    if (!rows) return 'loading'
    if (!loaded) return 'failed'
    // One connection feeds a joint account, so while the other adult has one this provider can't be connected again.
    if (loaded.stopped || !connection && live.some(row => row.provider === provider.id)) return 'leave'
    if (back === 'other' || back === 'refused') return back
    if (!connection) return 'about'
    switch (connection.state) {
      case 'awaiting-approval': return !connection.signedIn ? again ? 'start' : 'about' : waiting ? 'approve' : 'late'
      case 'catching-up': return waiting ? 'reading' : 'unreachable'
      case 'needs-approval': return again ? 'start' : 'refused'
      case 'active': return !isLinked || !(isBack || approving) ? 'steps' : isBack ? 'approved' : 'start'
      default: return 'unreachable'
    }
  })()
  useEffect(() => { if (kind === 'leave') onSettings() })

  const settled = useScreenChange(kind === 'steps' ? isAbout ? 'about-again' : 'steps' : kind)
  const guard = useTailGuard(settled)
  // Approving again was asked for on Home, and setting up in Settings.
  const onClose = from === 'home' || !from && again?.isLinked && kind !== 'steps' ? onHome : onSettings
  const signIn = () => { setProblem(undefined); void approve(connection ?? { provider: provider.id }).then(setProblem) }

  if (kind === 'loading' || kind === 'leave') return <TransfersFrame count="" segments={[]} onClose={onClose} toast={null}><p className="visually-hidden">Loading</p></TransfersFrame>
  if (kind === 'steps' && connection && !isAbout) return <Steps key={connection.id} document={document} setDocument={setDocument} scope={scope} connection={connection} provider={provider}
    onClose={onClose} onHome={onHome} onSettings={onSettings} onEnded={() => { void load() }} onAbout={() => setIsAbout(true)}/>

  const adults = document.household.adults, others = adults.filter(adult => adult.id !== scope.adultId).map(adult => adult.name.trim()).filter(Boolean)
  const error = problem && <FieldError alert>{problem}</FieldError>
  const frame = (step: SetupStep | undefined, children: ReactNode, isEnd = false) => <SetupFrame provider={provider} steps={setupSteps(provider)} step={step} isCentred={step !== 'about'} isEnd={isEnd} onClose={onClose} guard={guard}>{children}</SetupFrame>

  if (kind === 'failed') return frame(undefined, <>
    <Head title={`Set up ${provider.name}`}/>
    <Notice tone="critical">North can’t show your connections right now.</Notice>
    <Actions main={<button type="button" className="button button--primary" onClick={() => { setRows(undefined); void load() }}>Try again</button>} quiet={<button type="button" className="button button--quiet" onClick={onSettings}>Back to Settings</button>}/>
  </>)

  if (kind === 'about' || kind === 'steps') {
    const { title, lede, terms, note } = aboutWords(provider, others)
    return frame('about', <>
      <Head title={title} lede={lede}/>
      <dl className="setup-terms card">{terms.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>
      <p className="supporting">{note}</p>
      {error}
      <Actions main={kind === 'steps' ? <button type="button" className="button button--primary" onClick={() => setIsAbout(false)}>Continue</button>
        : <button type="button" className="button button--primary" disabled={leaving} onClick={signIn}>Continue to {provider.name}</button>} quiet={<button type="button" className="button button--quiet" onClick={onClose}>Not now</button>}/>
    </>)
  }

  if (kind === 'approved') return frame(undefined, <Approved document={document} connection={connection!} bank={provider.name} since={waited?.since} onHome={onHome}/>, true)

  const owner = adults.find(adult => adult.id === (connection?.adultId ?? scope.adultId))?.name.trim() ?? ''
  const words: Words & { wait?: string } = connectingWords(kind, { provider, owner, today: localDate(), ...again ? { again } : {} })
  const goBack = again ? <button type="button" className="button button--quiet" onClick={onHome}>Back to Home</button> : <button type="button" className="button button--quiet" onClick={onSettings}>Back to Settings</button>
  const primary = (label: string, press: () => void) => <button type="button" className="button button--primary" disabled={leaving} onClick={press}>{label}</button>
  const actions = {
    approve: null, reading: null,
    start: <Actions main={primary(`Continue to ${provider.name}`, signIn)} quiet={<button type="button" className="button button--quiet" onClick={onClose}>Not now</button>}/>,
    late: <Actions main={primary('Check again', () => { void load(); waitAgain() })} quiet={<button type="button" className="button button--quiet" disabled={leaving} onClick={signIn}>Start again</button>}/>,
    unreachable: <Actions main={primary('Check again', () => { void load(); waitAgain() })} quiet={goBack}/>,
    refused: <Actions main={primary('Try again', signIn)} quiet={goBack}/>,
    other: <Actions main={primary('Try again', signIn)} quiet={goBack}/>,
  }[kind]
  return frame(again?.isLinked ? undefined : 'connect', <>
    <Head title={words.title} lede={words.lede}/>
    {words.more && <p>{words.more}</p>}
    {words.wait && <p className="setup-wait" role="status"><Clock {...contentIcon}/><span>{words.wait}</span></p>}
    {error}
    {actions}
  </>)
}

/** The tail of a double tap on the last screen isn't an answer to this one. */
const useTailGuard = (settled: () => boolean) => ({ onClickCapture: (event: MouseEvent) => {
  const pressed = (event.target as Element).closest('button, label')
  if (!pressed || pressed.closest('.funnel-top, .toast') || settled()) return
  event.preventDefault()
  event.stopPropagation()
} })

/** Close, "Set up Monzo · 3 of 5" and its bar, then the step. With no `step` there's no count: approving again, and the end. */
function SetupFrame({ provider, steps, step, isCentred = false, isEnd = false, onClose, guard, children }: {
  provider: ProviderInfo; steps: readonly SetupStep[]; step?: SetupStep; isCentred?: boolean; isEnd?: boolean; onClose: () => void; guard?: ReturnType<typeof useTailGuard>; children: ReactNode
}) {
  const at = step ? steps.indexOf(step) : -1
  return <TransfersFrame count={at < 0 ? '' : `Set up ${provider.name} · ${at + 1} of ${steps.length}`} segments={at < 0 ? [] : steps.map((_, index) => index < at ? 'done' : index === at ? 'now' : 'todo')} ended={isEnd} onClose={onClose} guard={guard} toast={null}>
    <div className={`setup-body${isCentred ? ' setup-body--centred' : ''}`}>{children}</div>
  </TransfersFrame>
}

/** Approved again: what has caught up, and until when. */
function Approved({ document, connection, bank, since, onHome }: { document: BudgetDocument; connection: AccountConnection; bank: string; since?: string; onHome: () => void }) {
  const freshness = useFreshness(document), words = connectedWords({ bank, ...since ? { since } : {}, ...connection.approvalEndsOn ? { endsOn: connection.approvalEndsOn } : {} })
  const rows = freshness?.rows.filter(row => row.connection?.id === connection.id) ?? []
  return <>
    <div className="funnel-done-head"><Seal className="funnel-seal"/><h1 tabIndex={-1}>{words.title}</h1><p className="funnel-lede">{words.lede}</p></div>
    {rows.length > 0 && <ul className="setup-rows card">{rows.map(row => <li key={row.accountId}><strong>{row.name}</strong><span className="supporting">{metaText(row, freshness!.today)}</span></li>)}</ul>}
    <Actions main={<button type="button" className="button button--primary" onClick={onHome}>Back to Home</button>}/>
  </>
}

/** From matching to the end, once the bank has been read. */
function Steps({ document, setDocument, scope, connection, provider, onClose, onHome, onSettings, onEnded, onAbout }: Pick<Props, 'document' | 'setDocument' | 'onHome' | 'onSettings'> & {
  onClose: () => void;   scope: HouseholdBudgetScope; connection: AccountConnection; provider: ProviderInfo; onEnded: () => void; onAbout: () => void
}) {
  const [done, setDone] = useState<{ preview: Preview; setupId: string }>()
  // One that has been set up before has nothing left to connect, however this run ends.
  const [steps] = useState(() => setupSteps(provider, { isConnected: !!connection.finishedSetup })), isFirst = steps.includes('about')
  const setup = useSetup({ document, setDocument, scope, connectionId: connection.id, onEnded, onFinished: (preview, setupId) => setDone({ preview, setupId }) })
  /** The question to go to, from Change answer. */
  const [aim, setAim] = useState<string>()
  const work = setup.kind === 'ready' ? setup.work : undefined, matching = work?.preview.matching
  // Everything the bank has is linked already, so there's nothing to go through.
  const isEmpty = !done && !isFirst && !!matching && !matching.links.length && !matching.questions.length
  useEffect(() => { if (isEmpty) onSettings() })
  const settled = useScreenChange(done ? 'done' : setup.kind !== 'ready' ? setup.kind : `${work!.place}${work!.news ? ':new' : ''}`)
  const guard = useTailGuard(settled)
  const frame = (step: SetupStep | undefined, children: ReactNode) => <SetupFrame provider={provider} steps={steps} step={step} isCentred={!!done || setup.kind !== 'ready'} isEnd={!!done} onClose={onClose} guard={guard}>{children}</SetupFrame>

  if (done) return frame(undefined, <Done document={document} preview={done.preview} setupId={done.setupId} connectionId={connection.id} scope={scope} bank={provider.name} onHome={onHome} onSettings={onSettings}/>)
  if (setup.kind === 'failed') return frame('match', <>
    <Head title={`Set up ${provider.name}`}/>
    <Notice tone="critical">North can’t open your setup right now. Your answers so far are kept.</Notice>
    <Actions main={<button type="button" className="button button--primary" onClick={setup.again}>Try again</button>} quiet={<button type="button" className="button button--quiet" onClick={onSettings}>Back to Settings</button>}/>
  </>)
  if (!work || isEmpty) return frame(undefined, <p className="setup-wait" role="status"><Clock {...contentIcon}/><span>Loading your setup…</span></p>)

  const change = (next: Parameters<typeof work.change>[0]) => { setAim(undefined); work.change(next) }
  const step = { work, change, bank: provider.name, today: localDate() }
  return frame(work.place, <>
    {work.unsaved && <FieldError alert>Your last answer isn’t saved yet. North keeps trying.</FieldError>}
    {work.place === 'match' ? <Match {...step} document={document} onBack={isFirst ? onAbout : onClose}/>
      : work.place === 'balances' ? <Balances {...step} aim={aim}/>
      : <Finish {...step} lastGoodAt={work.found.setup.lookedBackAt} onChangeAnswer={key => { setAim(key); work.go('balances') }}/>}
  </>)
}
