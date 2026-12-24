import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { ModalDialog } from '../../components/ModalDialog'
import { FieldError, ListRow, Section } from '../../components/ui'
import type { BudgetDocument } from '../../domain/budgetDocument'
import { providerFor } from '../../domain/providers'
import { list } from '../../formatting/list'
import { formatGBPWhole } from '../../formatting/money'
import { stopMoves, turnOffMoves, turnOnMoves, type AccountRowsRead } from '../../state/accountsApi'
import { isSetUp } from '../../state/bankRows'
import type { HouseholdBudgetScope } from '../../state/householdBudgetApi'
import { useSharedEditing } from '../../state/sharedEditing'
import { forgetTurningOn, isBackToTurnOn, rememberTurningOn } from '../../state/signedInNavigation'
import { supabase } from '../../state/supabase'
import { useSignIn } from '../../state/useSignIn'

type Props = {
  /** As last read. A failed read says neither on nor off. */
  rows: AccountRowsRead
  document: BudgetDocument
  scope: HouseholdBudgetScope
  email?: string
  /** Opened by an address that names this section. */
  arrived: boolean
  notify: (message: string) => void
  /** Reads the rows again, here and for the rest of North. */
  reread: () => Promise<AccountRowsRead>
}
/** `signedIn`: again, since the sheet opened or just before. `problem` never says on or off: only the latest read knows that. */
type Step = { step: 'terms' | 'sign-in' | 'sent'; signedIn?: boolean; problem?: string }
/** `opening`: the same for as long as the sheet stays open, so a late answer can't bring back one that was closed. */
type TurningOn = Step & { opening: symbol }
/** A turning off that didn't go through. */
type Stuck = { everyone: boolean; bank: string }

const lastSignIn = async () => {
  try { return (await supabase?.auth.getSession())?.data.session?.user.last_sign_in_at } catch { return undefined }
}

/** North opened from an iPhone's home screen. Safari has its own sign-in, so a link from an email signs in there and not here. */
const isHomeScreenApp = () => (navigator as Navigator & { standalone?: boolean }).standalone === true

/** Settings › Accounts & pots › Moving money: who lets North move money when they press Move, and turning it on and off. */
export function MovingMoney({ rows, document, scope, email, arrived, notify, reread }: Props) {
  const here = useSharedEditing()?.activeAdultIds
  const [turning, setTurning] = useState<TurningOn>(), [stopping, setStopping] = useState(false), [stuck, setStuck] = useState<Stuck>()
  const [busy, setBusy] = useState(false), working = useRef(false)
  const [known, setKnown] = useState(false), top = useRef<HTMLDivElement>(null), hasArrived = useRef(false)

  const read = rows.kind === 'loaded' ? rows : undefined, moving = read?.transfers
  const live = read?.connections.filter(row => row.state !== 'ended') ?? []
  const isOffered = !!read && !!moving && (live.some(row => isSetUp(read, row)) || moving.onAdultIds.length > 0) // Not on a server that can't move money.
  if (isOffered && !known) setKnown(true)
  // With no answer, it's here for someone who had it or came for it.
  const shows = read ? isOffered : known || arrived || !!stuck

  const isOn = !!moving?.onAdultIds.includes(scope.adultId), canTurnOn = !!moving && !isOn && !read?.stopped && live.some(row => row.adultId === scope.adultId)
  useEffect(() => {
    if (!shows || !arrived || hasArrived.current) return
    hasArrived.current = true
    top.current?.scrollIntoView?.({ block: 'start' })
    top.current?.focus({ preventScroll: true })
  }, [shows, arrived])
  useEffect(() => {
    if (!arrived || !canTurnOn) { if (isOn) forgetTurningOn(); return }
    let isHere = true
    void lastSignIn().then(at => { if (isHere && isBackToTurnOn(scope.userId, at)) setTurning({ step: 'terms', signedIn: true, opening: Symbol() }) })
    return () => { isHere = false }
  }, [arrived, canTurnOn, isOn, scope.userId])

  // Turned on here, in another tab or on another device.
  if (turning && isOn) setTurning(undefined)
  if (stuck && moving && !(stuck.everyone ? moving.onAdultIds.length : isOn)) setStuck(undefined) // It's off now, so that's over.
  const wasBusy = useRef(false)
  useEffect(() => {
    // The button pressed has gone, and the focus with it.
    if (wasBusy.current && !busy && window.document.activeElement === window.document.body) top.current?.focus({ preventScroll: true })
    wasBusy.current = busy
  }, [busy])

  if (!shows) return null

  const nameOf = (adultId: string) => document.household.adults.find(adult => adult.id === adultId)?.name.trim() || 'Unnamed adult'
  const adultIds = document.household.adults.map(adult => adult.id).filter(id => !here || here.includes(id) || id === scope.adultId)
  const others = adultIds.filter(id => id !== scope.adultId)
  const bank = providerFor((live.find(row => row.adultId === scope.adultId) ?? live[0])?.provider ?? 'monzo').name

  /** One thing at a time, however fast the presses come. */
  const act = async (work: () => Promise<void>) => {
    if (working.current) return
    working.current = true; setBusy(true)
    try { await work() } finally { working.current = false; setBusy(false) }
  }

  const turnOn = () => act(async () => {
    const answer = await turnOnMoves(scope)
    if (answer.kind === 'refused' && answer.reason === 'sign-in-again') {
      setTurning(now => now && { step: 'sign-in', opening: now.opening, ...now.signedIn ? { problem: 'You signed in more than 10 minutes ago. Sign in again.' } : {} })
      return
    }
    const next = await reread(), on = next.kind === 'loaded' ? next.transfers?.onAdultIds : undefined
    // The rows are newer than the answer, so they win: the other adult can have turned it off for both since.
    if (on ? on.includes(scope.adultId) : answer.kind === 'done') { forgetTurningOn(); setTurning(undefined); setStuck(undefined); notify('Moving money is on for you.'); return }
    const refused = answer.kind === 'refused' ? answer.reason : undefined
    const problem = answer.kind === 'done' ? 'It was turned off again straight after. Try again.'
      : refused === 'stopped' ? 'Bank updates are stopped. Start them again first.'
      : refused === 'not-connected' ? `You need your own ${bank} connection first.`
      : !on ? 'North couldn’t be reached, so it can’t say whether moving money is on. Try again.'
      : 'That didn’t go through. Try again.'
    setTurning(now => now && { ...now, problem })
  })
  const turnOff = (everyone: boolean) => act(async () => {
    const answer = await (everyone ? stopMoves : turnOffMoves)(scope)
    const next = await reread(), on = next.kind === 'loaded' ? next.transfers?.onAdultIds : undefined
    const isNowOff = on ? everyone ? !on.length : !on.includes(scope.adultId) : answer.kind === 'done'
    if (!isNowOff) { setStuck({ everyone, bank }); return }
    setStuck(undefined)
    notify(everyone ? 'Moving money is off for both of you.' : 'Moving money is off for you.')
  })

  const title = 'Moving money'
  const section = (children: ReactNode) => <div ref={top} className="settings-moving" tabIndex={-1}><Section title={title}><div className="settings-connection">{children}</div></Section></div>
  const button = (label: string, press: () => void, small = false) => <button type="button" className={`button button--outline${small ? ' button--small' : ''}`} aria-disabled={busy || undefined} onClick={press}>{label}</button>
  const sheet = turning && <TurnOn turning={turning} bank={bank} others={others.map(nameOf)} limits={moving} email={email} userId={scope.userId} busy={busy} onClose={() => setTurning(undefined)} onStep={next => setTurning(now => now?.opening === turning.opening ? { ...next, opening: now.opening } : now)} onTurnOn={() => { void turnOn() }}/>

  if (!moving) return <>{section(stuck
    ? <><FieldError alert>North couldn’t be reached, so moving money may still be on. Try again, or remove North in the {stuck.bank} app.</FieldError><div className="settings-toolbar-actions">{button('Try again', () => { void turnOff(stuck.everyone) })}</div></>
    : <p>North can’t tell whether moving money is on right now.</p>)}{sheet}</>

  const on = moving.onAdultIds, stopped = !!read?.stopped
  if (!on.length && !read?.pots.some(pot => pot.northPotId && !pot.closed)) return section(<p>Link a {bank} pot first. Then you can have North move money between your pots.</p>)

  const connectionsOf = (adultId: string) => live.filter(row => row.adultId === adultId)
  const connected = adultIds.filter(id => connectionsOf(id).length)
  const status = (adultId: string) => {
    const theirs = connectionsOf(adultId)
    if (!on.includes(adultId)) return stopped ? 'Off · start bank updates again first' : theirs.length || !connected.length ? 'Off' : `Off · only ${list(connected.map(id => `${nameOf(id)}’s`))} ${bank} is connected`
    if (theirs.length && theirs.every(row => row.state === 'needs-approval')) return `On · nothing moves until ${bank} is approved again`
    return `On · up to ${formatGBPWhole(moving.perMovePence / 100)} a move and ${formatGBPWhole(moving.perDayPence / 100)} a day`
  }
  const own = isOn ? button('Turn off', () => { void turnOff(false) }, true)
    : canTurnOn ? button('Turn on', () => { if (!busy) { setStuck(undefined); setTurning({ step: 'terms', opening: Symbol() }) } }, true) : undefined

  return <>
    {section(<>
      <p>North can move money between your linked pots, each time you press Move. It can never pay anyone.</p>
      {stuck && <FieldError alert>That didn’t go through, so moving money is still on. Try again, or remove North in the {stuck.bank} app.</FieldError>}
      <ul className="settings-list card" aria-label="Who can have North move money">{adultIds.map(id => <li key={id}><ListRow title={nameOf(id)} meta={status(id)} trailing={id === scope.adultId ? own : undefined}/></li>)}</ul>
      {on.some(id => id !== scope.adultId) && <div className="settings-toolbar-actions">{button('Turn off for both', () => { if (!busy) setStopping(true) })}</div>}
      {!on.length && !stopped && connected.length > 1 && <p className="settings-lead">Each of you turns it on for yourself, and can turn it off for both.</p>}
    </>)}
    {stopping && <ConfirmDialog title="Turn off moving money for both of you?" confirmLabel="Turn off for both" onCancel={() => setStopping(false)} onConfirm={() => { setStopping(false); void turnOff(true) }}>
      <p>North stops straight away, even part-way through a list. If a move is half made, its money waits in the account’s main balance.</p>
      <p>To use it again, you’d each turn it on for yourselves.</p>
    </ConfirmDialog>}
    {sheet}
  </>
}

/** What it allows, then signing in again when North asks for it. Only Turn on turns it on: coming back signed in never does. */
function TurnOn({ turning: { step, signedIn, problem }, bank, others, limits, email, userId, busy, onStep, onClose, onTurnOn }: {
  turning: Step; bank: string; others: string[]; limits?: { perMovePence: number; perDayPence: number }; email?: string; userId: string; busy: boolean
  onStep: (next: Step) => void; onClose: () => void; onTurnOn: () => void
}) {
  const { busy: signing, google, sendLink } = useSignIn(async () => { rememberTurningOn(userId, await lastSignIn()) })
  const body = useRef<HTMLDivElement>(null), shown = useRef(step)
  // The button that led to this step has gone, so the focus moves to what the step says.
  useEffect(() => { if (shown.current !== step) { shown.current = step; body.current?.focus() } }, [step])
  const wrong = problem && <FieldError alert>{problem}</FieldError>
  const way = (label: string, kind: string, press: () => Promise<void>) => <button type="button" className={`button button--${kind}`} aria-disabled={signing || undefined} onClick={() => { if (!signing) void press() }}>{label}</button>
  const failed = (text: string) => onStep({ step: 'sign-in', problem: `${text} Try again, or choose another way.` })

  const terms = [
    ['What it allows', `When you press Move, North asks ${bank} to move that money between two pots in one account, or between a pot and its account’s main balance. Joint pots are included.`],
    ['What it never does', 'It never pays anyone, never moves money from one account to another, and never moves anything by itself.'],
    ...limits ? [['Your limits', `${formatGBPWhole(limits.perMovePence / 100)} for one move, and ${formatGBPWhole(limits.perDayPence / 100)} a day.`]] : [],
    ['How to stop', `Turn it off in Settings whenever you like.${others.length ? ` You or ${list(others)} can also turn it off for both of you.` : ''}`],
  ]
  if (step === 'terms') return <ModalDialog title="Turn on moving money?" className="north-foundation confirm-dialog" onClose={onClose} footer={<>
    <button type="button" className="button button--quiet" data-autofocus onClick={onClose}>Cancel</button>
    <button type="button" className="button button--primary" aria-disabled={busy || undefined} onClick={onTurnOn}>{busy ? 'Turning on…' : 'Turn on'}</button>
  </>}>
    <div ref={body} className="settings-turn-on-body" tabIndex={-1}>
      {wrong}
      {signedIn && <p role="status">You’ve signed in again, so you can turn it on now.</p>}
      <dl>{terms.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>
      {!signedIn && <p className="settings-form-note">North may ask you to sign in again first.</p>}
    </div>
  </ModalDialog>

  return <ModalDialog title={step === 'sent' ? 'Check your email' : 'Sign in again to turn it on'} className="north-foundation confirm-dialog" onClose={onClose}>
    <div ref={body} className="settings-turn-on-body" tabIndex={-1}>
      {step === 'sent' ? isHomeScreenApp() ? <>
        <p>North sent a sign-in link to {email}. It opens in Safari, not in this app.</p>
        <p>In Safari, go to Settings › Accounts & pots › Moving money and turn it on there. Then come back here, and it will be on in the app too.</p>
      </> : <p>North sent a sign-in link to {email}. Open it in this browser, and you’ll come back here to turn it on.</p> : <>
        {wrong}
        <p>This checks it’s you. Then you can turn it on.</p>
      </>}
      <div className="settings-sign-in-ways">
        {step === 'sent' ? way('Choose another way', 'quiet', async () => onStep({ step: 'sign-in' })) : <>
          {way('Continue with Google', 'primary', async () => { if ((await google()).problem) failed('Google sign-in didn’t start.') })}
          {email && way('Use an email sign-in link', 'outline', async () => {
            if ((await sendLink(email)).problem) failed('The link couldn’t be sent.')
            else onStep({ step: 'sent' })
          })}
        </>}
      </div>
    </div>
  </ModalDialog>
}
