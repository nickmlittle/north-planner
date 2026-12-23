import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { FieldError, ListRow, Notice, Section, Sheet } from '../../components/ui'
import type { BudgetDocument } from '../../domain/budgetDocument'
import { localDate } from '../../domain/cardTracker'
import { connectable, providerFor, type ProviderInfo } from '../../domain/providers'
import { longDay } from '../../formatting/date'
import { list } from '../../formatting/list'
import { timeWhen } from '../../formatting/time'
import {
  approveAgain, checkConnection, connect, disconnect, endLinks, finishSetup, isHouseholdAdmin, readAccountRows, readSetup, refresh, resumeEverything, stopEverything,
  type AccountConnection, type AccountRows, type AccountRowsRead, type ConnectAnswer, type ReadingRow, type RefreshOutcome, type SetupRead, type SourceKind, type SourceRef,
} from '../../state/accountsApi'
import { useBank } from '../../state/bank'
import { finishBankReturn } from '../../state/bankReturn'
import type { HouseholdBudgetScope } from '../../state/householdBudgetApi'
import { useSharedEditing } from '../../state/sharedEditing'
import { useSaveLanded } from '../../state/sharedRecovery'
import { budgetCollator, shortAccountLabels } from '../budgetLabels'
import './settings.css'

const LOOK_EVERY_MS = 5_000
/** As long as the server goes on looking for an approval. */
const LONGEST_WAIT_MS = 10 * 60_000
const TRY_AGAIN = 'That didn’t go through. Try again.'

type Props = {
  document: BudgetDocument
  scope: HouseholdBudgetScope
  /** The providers this build offers, by ID with commas between. */
  offered: string
  notify: (message: string) => void
  /** Leaves North for the provider's sign-in. */
  go?: (address: string) => void
}
type SetupLoaded = Extract<SetupRead, { kind: 'loaded' }>

const day = (time: string) => longDay(localDate(new Date(time)))
const amount = ({ pence, currency }: ReadingRow) => new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(pence / 100)

/** Settings › Accounts & pots › Connections: what North reads from a bank by itself, and how to start, check and end it. */
export function Connections({ document, scope, offered, notify, go = address => window.location.assign(address) }: Props) {
  const [rows, setRows] = useState<AccountRowsRead>()
  const [asking, setAsking] = useState<ProviderInfo>()
  const [ending, setEnding] = useState<AccountConnection>()
  const [unlinking, setUnlinking] = useState<Leftover>()
  const [stopping, setStopping] = useState(false)
  const [problem, setProblem] = useState<string>()
  const [unconfirmed, setUnconfirmed] = useState<string>()
  const [outcomes, setOutcomes] = useState<Record<string, RefreshOutcome>>({})
  const [busy, setBusy] = useState(false)
  const [otherSignIn, setOtherSignIn] = useState(false)
  const bank = useBank(), saveLanded = useSaveLanded(), here = useSharedEditing()?.activeAdultIds

  const load = useCallback(async () => { setRows(await readAccountRows(scope)) }, [scope])
  useEffect(() => {
    let isOpen = true
    // Someone just back from the bank is finished first, so the list never says they haven't signed in.
    void finishBankReturn(scope).then(back => {
      if (!isOpen) return
      if (back?.kind === 'refused' && back.reason === 'other-sign-in') setOtherSignIn(true)
      else if (back && back.kind !== 'done') setProblem(TRY_AGAIN)
      void load()
    })
    // They may have signed in at the bank in another browser, as an iPhone does from the Home Screen.
    const onReturn = () => { if (window.document.visibilityState === 'visible') void load() }
    window.document.addEventListener('visibilitychange', onReturn)
    return () => { isOpen = false; window.document.removeEventListener('visibilitychange', onReturn) }
  }, [load, scope])

  /** After a change: the list here, and what the rest of North draws from. */
  const loadAll = async () => { await Promise.all([load(), bank?.reload()]) }

  /** One thing at a time. What it returns is the problem to show, if there is one. */
  const act = async (work: () => Promise<string | undefined>) => {
    setBusy(true); setProblem(undefined)
    const failed = await work()
    setProblem(failed); setBusy(false)
    return !failed
  }
  const leave = (answer: Promise<ConnectAnswer>) => act(async () => {
    const result = await answer
    if (result.kind !== 'go') return TRY_AGAIN
    go(result.address)
    return undefined
  })

  if (!rows) return null
  if (rows.kind === 'failed') return <Section title="Connections">
    <Notice tone="critical" actions={<button type="button" className="button button--outline" onClick={() => { void load() }}>Try again</button>}>North can’t show your connections right now.</Notice>
  </Section>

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

  return <Section title="Connections">
    <div className="settings-connections">
      {otherSignIn && <Notice tone="warning">That was a different {providerFor(live[0]?.provider ?? 'monzo').name} sign-in, so nothing was saved.</Notice>}
      {unconfirmed && <Notice tone="warning">Disconnected here, but {unconfirmed} didn’t confirm. You can also remove North in the {unconfirmed} app.</Notice>}
      {problem && !asking && <FieldError alert>{problem}</FieldError>}
      {rows.stopped && <Notice tone="warning" actions={<button type="button" className="button button--outline" disabled={busy} onClick={() => { void change(() => resumeEverything(scope)) }}>Start again</button>}>
        {name(rows.stopped.byAdultId)} stopped bank updates on {day(rows.stopped.at)}.
      </Notice>}
      {!live.length && !rows.stopped && <p className="settings-lead">North can read balances and pot moves from your bank, so you don’t have to type them.</p>}
      {live.map(connection => <Connected key={connection.id} connection={connection} rows={rows} document={document} scope={scope} name={name(connection.adultId)} outcome={outcomes[connection.id]} busy={busy}
        onReload={load} onLinked={loadAll} onCheck={() => { void checkNow() }} onDisconnect={() => setEnding(connection)}
        onSignIn={() => { void leave(connection.lastGoodUpdateAt ? approveAgain(scope, connection.id) : connect(scope, connection.provider)) }}/>)}
      {leftBehind(rows, here).map(left => <LeftBehind key={`${left.adultId}:${left.provider}`} left={left} document={document} scope={scope} name={name(left.adultId)} busy={busy} onUnlink={() => setUnlinking(left)}/>)}
      {(offers.length > 0 || (live.length > 0 && !rows.stopped)) && <div className="settings-toolbar-actions">
        {offers.map(provider => <button key={provider.id} type="button" className="button button--outline" onClick={() => { setProblem(undefined); setAsking(provider) }}>Connect {provider.name}</button>)}
        {live.length > 0 && !rows.stopped && <button type="button" className="button button--quiet" disabled={busy} onClick={() => setStopping(true)}>Stop everything</button>}
      </div>}
    </div>
    {asking && <Sheet className="north-foundation settings-editor" title={`Connect ${asking.name}`} onClose={() => { setAsking(undefined); setProblem(undefined) }} footer={<>
      <button type="button" className="button button--quiet" onClick={() => { setAsking(undefined); setProblem(undefined) }}>Cancel</button>
      <button type="button" className="button button--primary" disabled={busy} onClick={() => { void leave(connect(scope, asking.id)) }}>Continue to {asking.name}</button>
    </>}>
      <dl className="settings-connection-terms">
        <dt>What North reads</dt><dd>Your accounts and pots, their balances, and the last 89 days of transactions.</dd>
        <dt>Who can see it</dt><dd>You both see a joint account and its pots. Only you see your own account and pots, until you link one to North. Then you both see its balance, and a linked pot’s moves.</dd>
        {asking.beyondReading && <><dt>What the access allows</dt><dd>{asking.name}’s access would also let an app {list(asking.beyondReading)}. North never does any of these.</dd></>}
      </dl>
      {problem && <FieldError alert>{problem}</FieldError>}
    </Sheet>}
    {ending && <Disconnect name={providerFor(ending.provider).name} onCancel={() => setEnding(undefined)} onConfirm={deleteData => { void end(ending, deleteData) }}/>}
    {unlinking && <ConfirmDialog title={`Unlink ${name(unlinking.adultId)}’s pots?`} confirmLabel="Unlink" onCancel={() => setUnlinking(undefined)} onConfirm={() => {
      setUnlinking(undefined)
      void act(async () => { const failed = await unlink(linksOf(unlinking.accounts, unlinking.pots), 'they’re still linked'); await loadAll(); return failed })
    }}>
      <p>They go back to balances you type and moves you tick, and nothing already done is lost.</p>
    </ConfirmDialog>}
    {stopping && <ConfirmDialog title="Stop all bank updates?" confirmLabel="Stop everything" onCancel={() => setStopping(false)} onConfirm={() => { setStopping(false); void change(() => stopEverything(scope)) }}>
      <p>Stops all bank updates for both of you. Links and balances already read are kept.</p>
    </ConfirmDialog>}
  </Section>
}

function Disconnect({ name, onCancel, onConfirm }: { name: string; onCancel: () => void; onConfirm: (deleteData: boolean) => void }) {
  const [deleting, setDeleting] = useState(false)
  return <ConfirmDialog title={`Disconnect ${name}?`} confirmLabel="Disconnect" onCancel={onCancel} onConfirm={() => onConfirm(deleting)}>
    <p>North’s access ends now, your pots go back to balances you type and moves you tick, and nothing already done is lost.</p>
    <fieldset className="settings-connection-choice">
      <legend className="visually-hidden">What North has read</legend>
      <label><input type="radio" name="fetched" checked={!deleting} onChange={() => setDeleting(false)}/>Keep what North has read</label>
      <label><input type="radio" name="fetched" checked={deleting} onChange={() => setDeleting(true)}/>Delete it</label>
    </fieldset>
  </ConfirmDialog>
}

type Leftover = { adultId: string; provider: string; accounts: AccountRows['accounts']; pots: AccountRows['pots'] }
const linksOf = (accounts: AccountRows['accounts'], pots: AccountRows['pots']): SourceRef[] => [
  ...accounts.filter(row => row.northAccountId).map(row => ({ kind: 'account' as const, sourceId: row.id })),
  ...pots.filter(row => row.northPotId).map(row => ({ kind: 'pot' as const, sourceId: row.id })),
]
/** What's still linked and belongs to someone no longer in the household, who can't unlink it themselves. `here`: who still is. */
function leftBehind(rows: AccountRows, here: readonly string[] | undefined): Leftover[] {
  if (!here) return []
  const gone = (row: { ownerAdultId?: string }) => !!row.ownerAdultId && !here.includes(row.ownerAdultId)
  const accounts = rows.accounts.filter(row => gone(row) && row.northAccountId), pots = rows.pots.filter(row => gone(row) && row.northPotId), all = [...accounts, ...pots]
  return [...new Map(all.map(row => [`${row.ownerAdultId}:${row.provider}`, { adultId: row.ownerAdultId!, provider: row.provider }])).values()].map(of => {
    const isTheirs = (row: { ownerAdultId?: string; provider: string }) => row.ownerAdultId === of.adultId && row.provider === of.provider
    return { ...of, accounts: accounts.filter(isTheirs), pots: pots.filter(isTheirs) }
  })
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

function Connected({ connection, rows, document, scope, name, outcome, busy, onReload, onLinked, onCheck, onDisconnect, onSignIn }: {
  connection: AccountConnection; rows: AccountRows; document: BudgetDocument; scope: HouseholdBudgetScope; name: string; outcome?: RefreshOutcome; busy: boolean
  onReload: () => Promise<void>; /** Something has just been linked. */ onLinked: () => Promise<void>; onCheck: () => void; onDisconnect: () => void; onSignIn: () => void
}) {
  const provider = providerFor(connection.provider).name
  const mine = connection.membershipId === scope.membershipId
  const stopped = !!rows.stopped
  const started = connection.state === 'awaiting-approval' || connection.state === 'catching-up'
  const [waitedOut, setWaitedOut] = useState(false)
  const waiting = started && connection.signedIn && !stopped && !waitedOut
  // The server does the waiting. This only looks at how far it has got, and starts it again if it had stopped.
  useEffect(() => {
    if (!waiting) return
    if (mine) void checkConnection(scope, connection.id)
    const look = setInterval(() => { void onReload() }, LOOK_EVERY_MS)
    const stop = setTimeout(() => setWaitedOut(true), LONGEST_WAIT_MS)
    return () => { clearInterval(look); clearTimeout(stop) }
  }, [waiting, mine, scope, connection.id, onReload])

  const accounts = rows.accounts.filter(row => row.connectionId === connection.id)
  // The other adult's linked pot can come without its account, which isn't linked. There is one connection for each provider, so it is this one's.
  const pots = rows.pots.filter(pot => accounts.some(row => row.id === pot.accountId) || (pot.provider === connection.provider && pot.ownerAdultId === connection.adultId))
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const potName = (id?: string) => document.budget.pots.find(pot => pot.id === id)?.name
  const reading = (kind: SourceKind, id: string) => { const found = rows.readings.find(row => row.kind === kind && row.sourceId === id); return found && amount(found) }
  const meta = (closed: boolean, link?: string) => [closed && `Closed at ${provider}`, link && `Linked to ${link}`].filter(Boolean).join(' · ')
  const line = (key: string, title: string, note: string, balance?: string, isPot = false) => <li key={key} className={isPot ? 'settings-pot-row' : undefined}>
    <ListRow title={title} meta={note} trailing={balance && <span className="settings-row-note">{balance}</span>}/>
  </li>
  const lines = [
    ...accounts.flatMap(account => [
      line(account.id, accountName(account), meta(account.closed, labels.get(account.northAccountId ?? '')), reading('account', account.id)),
      ...pots.filter(pot => pot.accountId === account.id).sort(byName).map(pot => line(pot.id, pot.name ?? potName(pot.northPotId) ?? 'Pot', meta(pot.closed, potName(pot.northPotId)), reading('pot', pot.id), true)),
    ]),
    ...pots.filter(pot => !accounts.some(row => row.id === pot.accountId)).map(pot => line(pot.id, potName(pot.northPotId) ?? 'Pot', meta(pot.closed), reading('pot', pot.id))),
  ]
  const checked = connection.lastGoodUpdateAt && `Last checked ${timeWhen(connection.lastGoodUpdateAt, localDate())}`
  const missing = accounts.filter(row => row.missingFrom && row.missingTo)
  const button = (label: string, press: () => void) => <button type="button" className="button button--outline" disabled={busy} onClick={press}>{label}</button>

  return <div className="settings-connection">
    <p className="settings-lead">{[`${name}’s ${provider}`, checked, connection.approvalEndsOn && connection.state === 'active' && `Approve again by ${longDay(connection.approvalEndsOn)}`].filter(Boolean).join(' · ')}</p>
    {!stopped && <>
      {waiting && <Notice>{connection.state === 'catching-up' ? 'Approved. Reading the last 89 days.' : `Approve in your ${provider} app. North carries on by itself once you have.`}</Notice>}
      {started && !waiting && <Notice tone="warning" actions={mine && <>{connection.signedIn && button('Check again', () => setWaitedOut(false))}{connection.state === 'awaiting-approval' && button('Start again', onSignIn)}</>}>
        {connection.state === 'catching-up' ? `Can’t reach ${provider}.` : 'Not approved yet.'}
      </Notice>}
      {connection.state === 'needs-approval' && <Notice tone="warning" actions={mine && button('Approve again', onSignIn)}>{provider} needs {mine ? 'your' : `${name}’s`} approval again. {mine ? 'Your links' : 'Links'} are kept.</Notice>}
      {(connection.state === 'failed' || (outcome === 'failed' && connection.state === 'active')) && <Notice tone="warning">Can’t reach {provider}.{checked && ` ${checked}.`}</Notice>}
      {outcome === 'limited' && <Notice tone="warning">{provider} asked North to slow down. Try again in 5 minutes.</Notice>}
    </>}
    {missing.length > 0 && <Notice>Transactions from {list([...new Set(missing.map(row => `${day(row.missingFrom!)} to ${day(row.missingTo!)}`))])} are missing. North asks for them when you next approve.</Notice>}
    {lines.length > 0 && <ul className="settings-list card" aria-label={`${name}’s ${provider}`}>{lines}</ul>}
    {mine && connection.state === 'active' && !stopped && <Linking document={document} scope={scope} connection={connection} rows={rows} onLinked={onLinked}/>}
    <div className="settings-toolbar-actions">
      {(connection.state === 'active' || connection.state === 'failed') && !stopped && button('Check now', onCheck)}
      {mine && button('Disconnect', onDisconnect)}
    </div>
  </div>
}

const byName = (a: { name?: string }, b: { name?: string }) => budgetCollator.compare(a.name ?? '', b.name ?? '')
const accountName = (account: { joint: boolean; kind: 'current' | 'investment' }) => account.kind === 'investment' ? 'Investments' : account.joint ? 'Joint account' : 'Own account'

/** For rehearsing only: a choice for each source and one press. It links nothing by itself and suggests nothing. */
function Linking({ document, scope, connection, rows, onLinked }: { document: BudgetDocument; scope: HouseholdBudgetScope; connection: AccountConnection; rows: AccountRows; onLinked: () => Promise<void> }) {
  const [setup, setSetup] = useState<SetupLoaded>()
  const [chosen, setChosen] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string>()
  const [saving, setSaving] = useState(false)
  const read = useCallback(async () => {
    const answer = await readSetup(scope, connection.id, new Date().toISOString())
    setSetup(answer.kind === 'loaded' ? answer : undefined)
  }, [scope, connection.id])
  // Each good update is a newer look-back, and links have to be made from the newest.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the setup arrives after the request
  useEffect(() => { void read() }, [read, connection.lastGoodUpdateAt])

  const { accounts, pots } = document.budget
  const labels = useMemo(() => shortAccountLabels(accounts, document.household.adults), [accounts, document.household.adults])
  if (!setup) return null
  const taken = new Set([...rows.accounts.map(row => row.northAccountId), ...rows.pots.map(row => row.northPotId)])
  const options = {
    account: accounts.filter(row => !taken.has(row.id) && pots.some(pot => pot.accountId === row.id && pot.main)).map(row => ({ id: row.id, label: labels.get(row.id) ?? row.name, group: undefined })),
    pot: pots.filter(row => !row.main && !taken.has(row.id)).map(row => ({ id: row.id, label: row.name, group: labels.get(row.accountId) ?? '' })),
  }
  const sources = setup.accounts.filter(row => !row.closed).flatMap(account => [
    ...account.northAccountId ? [] : [{ kind: 'account' as const, id: account.id, label: accountName(account) }],
    ...setup.pots.filter(pot => pot.accountId === account.id && !pot.closed && !pot.northPotId).sort(byName).map(pot => ({ kind: 'pot' as const, id: pot.id, label: pot.name ?? 'Pot' })),
  ])
  if (!sources.length) return null
  const links = sources.flatMap(row => chosen[row.id] ? [{ kind: row.kind, sourceId: row.id, northId: chosen[row.id]! }] : [])
  const choices = (source: typeof sources[number]) => {
    const open = options[source.kind].filter(option => option.id === chosen[source.id] || !Object.values(chosen).includes(option.id))
    const show = (group?: string) => open.filter(option => option.group === group).map(option => <option key={option.id} value={option.id}>{option.label}</option>)
    return [...new Set(open.map(option => option.group))].map(group => group === undefined ? show() : <optgroup key={group} label={group}>{show(group)}</optgroup>)
  }
  const finish = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true); setProblem(undefined)
    const answer = await finishSetup(scope, setup.setup.id, { lookedBackAt: setup.setup.lookedBackAt, links, acceptedMoves: [], movedBefore: [], heldAtStart: [] })
    if (answer.kind === 'done') { setChosen({}); await onLinked() }
    else setProblem(TRY_AGAIN)
    await read()
    setSaving(false)
  }
  return <form className="settings-form" onSubmit={event => { void finish(event) }}>
    <p className="settings-form-note">Choose the North pot for each one. Its balance and moves then come from {providerFor(connection.provider).name}.</p>
    {sources.map(row => <label key={row.id}>{row.label}
      <select value={chosen[row.id] ?? ''} onChange={event => setChosen({ ...chosen, [row.id]: event.target.value })}>
        <option value="">Not linked</option>
        {choices(row)}
      </select>
    </label>)}
    {problem && <FieldError alert>{problem}</FieldError>}
    <button type="submit" className="button button--primary settings-form-link" disabled={!links.length || saving}>Finish</button>
  </form>
}
