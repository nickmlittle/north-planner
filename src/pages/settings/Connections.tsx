import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { FieldError, ListRow, Notice, Section } from '../../components/ui'
import type { BudgetDocument } from '../../domain/budgetDocument'
import { localDate } from '../../domain/cardTracker'
import { connectable, providerFor } from '../../domain/providers'
import { UNDO_NOTE_LATER, unfinishedWords } from '../../domain/setup/words'
import { longDay } from '../../formatting/date'
import { list } from '../../formatting/list'
import { timeWhen } from '../../formatting/time'
import {
  disconnect, endLinks, isHouseholdAdmin, readAccountRows, refresh, resumeEverything, stopEverything,
  type AccountConnection, type AccountRows, type AccountRowsRead, type ReadingRow, type RefreshOutcome, type SourceKind, type SourceRef,
} from '../../state/accountsApi'
import { useBank } from '../../state/bank'
import { TRY_AGAIN } from '../../state/useApprove'
import { isSetUp, sourcesOf } from '../../state/bankRows'
import { isBackFromBank } from '../../state/bankReturn'
import type { HouseholdBudgetScope } from '../../state/householdBudgetApi'
import { useSharedEditing } from '../../state/sharedEditing'
import { useSaveLanded } from '../../state/sharedRecovery'
import { useUndoSetup } from '../../state/useUndoSetup'
import { budgetCollator, shortAccountLabels } from '../budgetLabels'
import { UndoSetup } from '../setup/UndoSetup'
import { MovingMoney } from './MovingMoney'
import './settings.css'

/** Opens setting up a bank: this provider, or this connection to approve again. With neither, wherever it was left. */
export type OpenSetup = (setup: { approve?: string; provider?: string }) => void

type Props = {
  document: BudgetDocument
  scope: HouseholdBudgetScope
  /** The providers this build offers, by ID with commas between. */
  offered: string
  notify: (message: string) => void
  onSetup: OpenSetup
  /** The signed-in person's. */
  email?: string
  /** Opened at Moving money, which is under the connections. */
  toMovingMoney?: boolean
}

const day = (time: string) => longDay(localDate(new Date(time)))
const amount = ({ pence, currency }: ReadingRow) => new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(pence / 100)

/** Settings › Accounts & pots › Connections: what North reads from a bank by itself, and how to start, check and end it. */
export function Connections({ document, scope, offered, notify, onSetup, email, toMovingMoney = false }: Props) {
  const [rows, setRows] = useState<AccountRowsRead>()
  const [ending, setEnding] = useState<AccountConnection>()
  const [unlinking, setUnlinking] = useState<Leftover>()
  const [closing, setClosing] = useState<Closed>()
  const [stopping, setStopping] = useState(false)
  const [problem, setProblem] = useState<string>()
  const [unconfirmed, setUnconfirmed] = useState<string>()
  const [outcomes, setOutcomes] = useState<Record<string, RefreshOutcome>>({})
  const [busy, setBusy] = useState(false)
  const bank = useBank(), saveLanded = useSaveLanded(), here = useSharedEditing()?.activeAdultIds

  const asked = useRef(0), answered = useRef(0)
  const load = useCallback(async () => {
    const ask = asked.current += 1, next = await readAccountRows(scope)
    // One overtaken by a later answer could say moving money is still on. One that isn't is shown, in case the later read never answers.
    if (ask > answered.current) { answered.current = ask; setRows(next) }
    return next
  }, [scope])
  // Rows kept on the device say who had it on before, so what is read next is heard even if it's the same.
  const elsewhere = bank?.rows?.transfers, onElsewhere = elsewhere?.kept ? undefined : elsewhere?.onAdultIds.join()
  // The other adult turned moving money on or off, or this one did on another device. A read still on its way may be from before that.
  const hear = useEffectEvent((on: string) => { if (asked.current !== answered.current || rows?.kind === 'loaded' && rows.transfers?.onAdultIds.join() !== on) void load() })
  useEffect(() => { if (onElsewhere !== undefined) hear(onElsewhere) }, [onElsewhere])
  const openSetup = useEffectEvent(() => onSetup({}))
  useEffect(() => {
    // Someone just back from the bank goes on with what they were doing, which finishes the sign-in.
    if (isBackFromBank()) { openSetup(); return }
    void load()
    // They may have signed in at the bank in another browser, as an iPhone does from the Home Screen.
    const onReturn = () => { if (window.document.visibilityState === 'visible') void load() }
    window.document.addEventListener('visibilitychange', onReturn)
    return () => window.document.removeEventListener('visibilitychange', onReturn)
  }, [load])

  /** After a change: the list here, and what the rest of North draws from. */
  const loadAll = async () => (await Promise.all([load(), bank?.reload()]))[0]

  /** One thing at a time. What it returns is the problem to show, if there is one. */
  const act = async (work: () => Promise<string | undefined>) => {
    setBusy(true); setProblem(undefined)
    const failed = await work()
    setProblem(failed); setBusy(false)
    return !failed
  }

  if (!rows) return null
  const movingMoney = <MovingMoney key="moving-money" rows={rows} document={document} scope={scope} email={email} arrived={toMovingMoney} notify={notify} reread={loadAll}/>
  if (rows.kind === 'failed') return <><Section key="connections" title="Connections">
    <Notice tone="critical" actions={<button type="button" className="button button--outline" onClick={() => { void load() }}>Try again</button>}>North can’t show your connections right now.</Notice>
  </Section>{movingMoney}</>

  const name = (adultId?: string) => document.household.adults.find(adult => adult.id === adultId)?.name.trim() || 'Unnamed adult'
  const live = rows.connections.filter(row => row.state !== 'ended')
  // One connection feeds a joint account, so while there is one the provider isn't offered again.
  const offers = rows.stopped ? [] : connectable(offered).filter(provider => !live.some(row => row.provider === provider.id))

  const checkNow = () => act(async () => {
    const result = await refresh(scope)
    if (result.kind !== 'done') return TRY_AGAIN
    setOutcomes(Object.fromEntries(result.outcomes.map(row => [row.connectionId, row.outcome])))
    await loadAll()
    return undefined
  })
  /**
   * Ends links, once what the bank shows is saved as this person's own records, so nothing already done is asked for again.
   * The links stay until that save has landed. It says what went wrong, if anything did.
   */
  const unlink = async (links: SourceRef[], stays: string): Promise<string | undefined> => {
    if (!links.length) return undefined
    if (bank) {
      if (!await bank.reload()) return TRY_AGAIN
      if (!bank.keep(scope.adultId, links) || !await saveLanded()) return `North couldn’t save your balances first, so ${stays}. Try again.`
    }
    return (await endLinks(scope, links)).kind === 'done' ? undefined : TRY_AGAIN
  }
  const end = async (connection: AccountConnection, deleteData: boolean) => {
    setEnding(undefined)
    await act(async () => {
      const accounts = rows.accounts.filter(row => row.connectionId === connection.id)
      // Links first: a pot is never left following a bank that nothing reads.
      const failed = await unlink(linksOf(accounts, rows.pots.filter(row => accounts.some(account => account.id === row.accountId))), `${providerFor(connection.provider).name} is still connected`)
      if (failed) return failed
      const result = await disconnect(scope, connection.id, deleteData)
      await loadAll()
      if (result.kind !== 'done') return TRY_AGAIN
      if (!result.accessEnded) setUnconfirmed(providerFor(connection.provider).name)
      else notify(`${providerFor(connection.provider).name} disconnected.`)
      return undefined
    })
  }
  const change = (work: () => Promise<{ kind: string }>) => act(async () => {
    const result = await work()
    await loadAll()
    return result.kind === 'done' ? undefined : TRY_AGAIN
  })

  /** Nothing the bank said meanwhile was heard, so it's asked straight away. */
  const startAgain = async () => { if (await change(() => resumeEverything(scope))) void checkNow() }

  const on = rows.transfers?.onAdultIds ?? [], alone = document.household.adults.filter(adult => !here || here.includes(adult.id)).length < 2
  return <><Section key="connections" title="Connections">
    <div className="settings-connections">
      {unconfirmed && <Notice tone="warning">Disconnected here, but {unconfirmed} didn’t confirm. You can also remove North in the {unconfirmed} app.</Notice>}
      {problem && <FieldError alert>{problem}</FieldError>}
      {rows.stopped && <Notice tone="warning" actions={<button type="button" className="button button--outline" disabled={busy} onClick={() => { void startAgain() }}>Start again</button>}>
        {name(rows.stopped.byAdultId)} stopped bank updates on {day(rows.stopped.at)}.
      </Notice>}
      {!live.length && !rows.stopped && <p className="settings-lead">North can read balances and pot moves from your bank, so you don’t have to type them.</p>}
      {live.map(connection => <Connected key={connection.id} connection={connection} rows={rows} document={document} scope={scope} name={name(connection.adultId)} outcome={outcomes[connection.id]} busy={busy}
        onChanged={async () => { await load() }} onCheck={() => { void checkNow() }} onDisconnect={() => setEnding(connection)} onUnlink={setClosing} onSetup={onSetup}/>)}
      {leftBehind(rows, here).map(left => <LeftBehind key={`${left.adultId}:${left.provider}`} left={left} document={document} scope={scope} name={name(left.adultId)} busy={busy} onUnlink={() => setUnlinking(left)}/>)}
      {(offers.length > 0 || (live.length > 0 && !rows.stopped)) && <div className="settings-toolbar-actions">
        {offers.map(provider => <button key={provider.id} type="button" className="button button--outline" onClick={() => onSetup({ provider: provider.id })}>Connect {provider.name}</button>)}
        {live.length > 0 && !rows.stopped && <button type="button" className="button button--quiet" disabled={busy} onClick={() => setStopping(true)}>Stop everything</button>}
      </div>}
    </div>
    {ending && <Disconnect name={providerFor(ending.provider).name} isMoving={on.includes(ending.adultId)} onCancel={() => setEnding(undefined)} onConfirm={deleteData => { void end(ending, deleteData) }}/>}
    {unlinking && <ConfirmDialog title={`Unlink ${name(unlinking.adultId)}’s pots?`} confirmLabel="Unlink" onCancel={() => setUnlinking(undefined)} onConfirm={() => {
      setUnlinking(undefined)
      void act(async () => { const failed = await unlink(linksOf(unlinking.accounts, unlinking.pots), 'they’re still linked'); await loadAll(); return failed })
    }}>
      <p>They go back to balances you type and moves you tick, and nothing already done is lost.</p>
    </ConfirmDialog>}
    {closing && <ConfirmDialog title={`Unlink ${closing.name}?`} confirmLabel="Unlink" onCancel={() => setClosing(undefined)} onConfirm={() => {
      setClosing(undefined)
      void act(async () => { const failed = await unlink([closing.link], `${closing.name} is still linked`); await loadAll(); return failed })
    }}>
      <p>It’s closed at {closing.bank}, so it goes back to a balance you type, starting from nothing. Nothing already done is lost.</p>
    </ConfirmDialog>}
    {stopping && <ConfirmDialog title="Stop all bank updates?" confirmLabel="Stop everything" onCancel={() => setStopping(false)} onConfirm={() => { setStopping(false); void change(() => stopEverything(scope)) }}>
      <p>Stops all bank updates{alone ? '' : ' for both of you'}. Links and balances already read are kept.</p>
      {on.length > 0 && <p>It also turns off moving money{alone ? '' : ' for both of you'}. Starting updates again doesn’t turn it back on.</p>}
    </ConfirmDialog>}
  </Section>{movingMoney}</>
}

function Disconnect({ name, isMoving, onCancel, onConfirm }: { name: string; /** They have moving money on. */ isMoving: boolean; onCancel: () => void; onConfirm: (deleteData: boolean) => void }) {
  const [deleting, setDeleting] = useState(false)
  return <ConfirmDialog title={`Disconnect ${name}?`} confirmLabel="Disconnect" onCancel={onCancel} onConfirm={() => onConfirm(deleting)}>
    <p>North’s access ends now, your pots go back to balances you type and moves you tick, and nothing already done is lost.</p>
    {isMoving && <p>It also turns off moving money for you.</p>}
    <fieldset className="settings-connection-choice">
      <legend className="visually-hidden">What North has read</legend>
      <label><input type="radio" name="fetched" checked={!deleting} onChange={() => setDeleting(false)}/>Keep what North has read</label>
      <label><input type="radio" name="fetched" checked={deleting} onChange={() => setDeleting(true)}/>Delete it</label>
    </fieldset>
  </ConfirmDialog>
}

/** A linked pot or account that's closed at the bank, by its name in North. */
type Closed = { link: SourceRef; name: string; bank: string }
type Leftover = { adultId: string; provider: string; accounts: AccountRows['accounts']; pots: AccountRows['pots'] }
const linksOf = (accounts: AccountRows['accounts'], pots: AccountRows['pots']): SourceRef[] => [
  ...accounts.filter(row => row.northAccountId).map(row => ({ kind: 'account' as const, sourceId: row.id })),
  ...pots.filter(row => row.northPotId).map(row => ({ kind: 'pot' as const, sourceId: row.id })),
]
/** What's still linked and was read for someone no longer in the household, their joint accounts too, which nothing reads now. `here`: who still is. */
function leftBehind(rows: AccountRows, here: readonly string[] | undefined): Leftover[] {
  if (!here) return []
  const accountsOf = new Map(rows.accounts.map(row => [row.id, row])), connectedBy = new Map(rows.connections.map(row => [row.id, row.adultId]))
  const whose = (row: { ownerAdultId?: string }, account?: AccountRows['accounts'][number]) => row.ownerAdultId ?? (account?.connectionId ? connectedBy.get(account.connectionId) : undefined)
  const ofAccount = (row: AccountRows['accounts'][number]) => whose(row, row), ofPot = (row: AccountRows['pots'][number]) => whose(row, accountsOf.get(row.accountId))
  const gone = (adultId?: string) => !!adultId && !here.includes(adultId)
  const accounts = rows.accounts.filter(row => gone(ofAccount(row)) && row.northAccountId), pots = rows.pots.filter(row => gone(ofPot(row)) && row.northPotId)
  const all = [...accounts.map(row => ({ adultId: ofAccount(row)!, provider: row.provider })), ...pots.map(row => ({ adultId: ofPot(row)!, provider: row.provider }))]
  return [...new Map(all.map(of => [`${of.adultId}:${of.provider}`, of])).values()].map(of => ({
    ...of, accounts: accounts.filter(row => ofAccount(row) === of.adultId && row.provider === of.provider), pots: pots.filter(row => ofPot(row) === of.adultId && row.provider === of.provider),
  }))
}

/** For a household admin alone: a removed adult's linked pots, which nothing reads any more, and how to unlink them. */
function LeftBehind({ left, document, scope, name, busy, onUnlink }: { left: Leftover; document: BudgetDocument; scope: HouseholdBudgetScope; name: string; busy: boolean; onUnlink: () => void }) {
  const [isAdmin, setIsAdmin] = useState(false)
  useEffect(() => {
    let isOpen = true
    void isHouseholdAdmin(scope).then(answer => { if (isOpen) setIsAdmin(answer) })
    return () => { isOpen = false }
  }, [scope])
  if (!isAdmin) return null
  const provider = providerFor(left.provider).name, labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const titles = [...left.accounts.map(row => [row.id, labels.get(row.northAccountId!) ?? 'Account'] as const), ...left.pots.map(row => [row.id, document.budget.pots.find(pot => pot.id === row.northPotId)?.name ?? 'Pot'] as const)]
  return <div className="settings-connection">
    <p className="settings-lead">{name} has left the household, so North no longer reads these from {provider}.</p>
    <ul className="settings-list card" aria-label={`${name}’s ${provider}`}>{titles.map(([id, title]) => <li key={id}><ListRow title={title} meta="Still linked"/></li>)}</ul>
    <div className="settings-toolbar-actions"><button type="button" className="button button--outline" disabled={busy} onClick={onUnlink}>Unlink</button></div>
  </div>
}

function Connected({ connection, rows, document, scope, name, outcome, busy, onChanged, onCheck, onDisconnect, onUnlink, onSetup }: {
  connection: AccountConnection; rows: AccountRows; document: BudgetDocument; scope: HouseholdBudgetScope; name: string; outcome?: RefreshOutcome; busy: boolean
  /** Setup has been undone. */ onChanged: () => Promise<void>; onCheck: () => void; onDisconnect: () => void; onUnlink: (closed: Closed) => void; onSetup: OpenSetup
}) {
  const provider = providerFor(connection.provider).name
  const mine = connection.membershipId === scope.membershipId
  const stopped = !!rows.stopped
  const undo = useUndoSetup(scope, mine ? connection.id : undefined), [undoing, setUndoing] = useState(false)

  const { accounts, pots } = sourcesOf(rows, connection)
  const potName = (id?: string) => document.budget.pots.find(pot => pot.id === id)?.name
  const reading = (kind: SourceKind, id: string) => { const found = rows.readings.find(row => row.kind === kind && row.sourceId === id); return found && amount(found) }
  const canSetUp = mine && connection.state === 'active' && !stopped
  // The account's own row is its main balance, which is a pot in North.
  const mainPot = (accountId?: string) => document.budget.pots.find(pot => pot.main && pot.accountId === accountId)?.name
  const meta = (closed: boolean, link: string) => [closed && `Closed at ${provider}`, link].filter(Boolean).join(' · ')
  const line = (key: string, title: string, note: string, balance?: ReactNode, isPot = false, open?: () => void) => <li key={key} className={isPot ? 'settings-pot-row' : undefined}>
    <ListRow title={title} meta={note} trailing={typeof balance === 'string' ? <span className="settings-row-note">{balance}</span> : balance} onOpen={open}/>
  </li>
  /** One closed at the bank holds nothing, whatever it held last. A joint one is either adult's to unlink, a personal one its owner's. */
  const unlinkButton = (kind: SourceKind, row: { id: string; closed: boolean }, title: string | undefined, isOurs: boolean) => row.closed && title && isOurs
    ? <button type="button" className="button button--quiet button--small" disabled={busy} aria-label={`Unlink ${title}`} onClick={() => onUnlink({ link: { kind, sourceId: row.id }, name: title, bank: provider })}>Unlink</button> : undefined
  const potLine = (pot: AccountRows['pots'][number], isPot = false) => {
    const link = potName(pot.northPotId), isJoint = accounts.some(row => row.id === pot.accountId && row.joint)
    // One made at the bank since is set up from here.
    return line(pot.id, pot.name ?? link ?? 'Pot', meta(pot.closed, link ? `Linked to ${link}` : 'Not linked'), pot.closed ? unlinkButton('pot', pot, link, mine || isJoint) : reading('pot', pot.id), isPot, !pot.northPotId && !pot.closed && canSetUp ? () => onSetup({}) : undefined)
  }
  const lines = [
    ...[...accounts].sort((a, b) => Number(b.joint) - Number(a.joint)).flatMap(account => [
      line(account.id, accountName(account), meta(account.closed, account.northAccountId ? `Main balance linked to ${mainPot(account.northAccountId) ?? 'a pot'}` : 'Main balance not linked'), account.closed ? unlinkButton('account', account, account.northAccountId && (mainPot(account.northAccountId) ?? accountName(account)), mine || account.joint) : account.northAccountId ? reading('account', account.id) : undefined),
      ...pots.filter(pot => pot.accountId === account.id).sort(byName).map(pot => potLine(pot, true)),
    ]),
    ...pots.filter(pot => !accounts.some(row => row.id === pot.accountId)).map(pot => potLine(pot)),
  ]
  const checked = connection.lastGoodUpdateAt && `Last checked ${timeWhen(connection.lastGoodUpdateAt, localDate())}`
  const missing = accounts.filter(row => row.missingFrom && row.missingTo)
  const button = (label: string, press: () => void) => <button type="button" className="button button--outline" disabled={busy} onClick={press}>{label}</button>

  const lead = (...facts: Array<string | false | undefined>) => <p className="settings-lead">{[`${name}’s ${provider}`, ...facts].filter(Boolean).join(' · ')}</p>
  const connected = connection.connectedAt && `Connected ${timeWhen(connection.connectedAt, localDate())}`

  if (!isSetUp(rows, connection)) {
    const words = unfinishedWords({ bank: provider, isUndone: !!connection.setupUndone, isRead: !!connection.lastGoodUpdateAt, ...connection.endsAt ? { endsAt: connection.endsAt } : {} })
    return <div className="settings-connection">
      {lead(connected)}
      {mine ? <>
        <div className="settings-setup card"><p><strong>{words.title}</strong></p><p>{words.text}</p>{words.note && <p className="settings-lead">{words.note}</p>}</div>
        <div className="settings-toolbar-actions">{!stopped && <button type="button" className="button button--primary" disabled={busy} onClick={() => onSetup({})}>{words.action}</button>}{button('Disconnect', onDisconnect)}</div>
      </> : <p>{name} hasn’t finished setting this up.</p>}
    </div>
  }
  return <div className="settings-connection">
    {lead(checked, connection.approvalEndsOn && connection.state === 'active' && `Approve again by ${longDay(connection.approvalEndsOn)}`)}
    {!stopped && <>
      {connection.state === 'needs-approval' && <Notice tone="warning" actions={mine && button('Approve again', () => onSetup({ approve: connection.id }))}>{provider} needs {mine ? 'your' : `${name}’s`} approval again. {mine ? 'Your links' : 'Links'} are kept.</Notice>}
      {(connection.state === 'awaiting-approval' || connection.state === 'catching-up') && <Notice actions={mine && button('Carry on', () => onSetup({ approve: connection.id }))}>{connection.state === 'catching-up' ? 'Approved. North is reading what it missed.' : `Waiting for ${provider}.`}</Notice>}
      {(connection.state === 'failed' || (outcome === 'failed' && connection.state === 'active')) && <Notice tone="warning">Can’t reach {provider}.{checked && ` ${checked}.`}</Notice>}
      {outcome === 'limited' && <Notice tone="warning">{provider} asked North to slow down. Try again in 5 minutes.</Notice>}
    </>}
    {missing.length > 0 && <Notice>Transactions from {list([...new Set(missing.map(row => `${day(row.missingFrom!)} to ${day(row.missingTo!)}`))])} are missing. North asks for them when you next approve.</Notice>}
    {lines.length > 0 && <ul className="settings-list card" aria-label={`${name}’s ${provider}`}>{lines}</ul>}
    <div className="settings-toolbar-actions">
      {(connection.state === 'active' || connection.state === 'failed') && !stopped && button('Check now', onCheck)}
      {mine && button('Disconnect', onDisconnect)}
      {undo.canUndo && <button type="button" className="button button--quiet" onClick={() => setUndoing(true)}>Undo setup</button>}
    </div>
    {undo.canUndo && <p className="settings-lead">{UNDO_NOTE_LATER}</p>}
    {undoing && <UndoSetup undo={undo} bank={provider} document={document} onClose={() => setUndoing(false)} onDisconnect={() => { setUndoing(false); onDisconnect() }} onUndone={() => { setUndoing(false); void onChanged() }}/>}
  </div>
}

const byName = (a: { name?: string }, b: { name?: string }) => budgetCollator.compare(a.name ?? '', b.name ?? '')
const accountName = (account: { joint: boolean; kind: 'current' | 'investment' }) => account.kind === 'investment' ? 'Investments' : account.joint ? 'Joint account' : 'Own account'
