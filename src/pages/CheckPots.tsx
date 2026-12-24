import { Check, ChevronRight, CircleAlert } from 'lucide-react'
import { useContext, useId, useState, type Dispatch, type SetStateAction, useEffect, useRef } from 'react'
import { contentIcon, FieldError, MoveStep, PageHeader } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import type { BudgetDocument } from '../domain/budgetDocument'
import { neededInPot } from '../domain/billSum'
import { bankMakesMove, bankPays, isClosed, isStaleCardMove } from '../domain/bankMakes'
import { notSpentOutside } from '../domain/moveQuestions'
import { movesAreStale } from '../domain/moves'
import { shouldHold } from '../domain/setAsideCheck'
import { cardLoop, loopCard } from '../domain/cardLoop'
import { cardTracker, checkTime, localDate, parsePence, POT_CHECK_REASONS, type PotCheckReason } from '../domain/cardTracker'
import { householdState } from '../domain/householdState'
import { byHand, checkMatching, checkRow, checksFor, gapOf, leftToCheck, matchingRows, potChecks, somethingElse, spentOutsideGap, type CheckAccount, type CheckRow } from '../domain/potChecks'
import { longDay, longDayDate } from '../formatting/date'
import { timeWhen } from '../formatting/time'
import { reviewFlow } from '../domain/reviewFlow'
import { extraBack, recordsTopUp, recordTopUp } from '../domain/topUp'
import { useViewerPerson } from '../state/transferPerson'
import { shortAccountLabels } from './budgetLabels'
import { bankOf, destinationNamer } from './cardLabels'
import { TopUpPicker } from './TopUpPicker'
import { dayOf, plural, pounds, spendingBasis } from './spendingFormat'
import './CheckPots.css'
import { onTouchScreen } from '../components/ui/keyboard'
import { heldInConflictMessage, heldMessage, useFormEdit, useSharedEditing } from '../state/sharedEditing'
import { SharedRecoveryContext } from '../state/sharedRecovery'
import type { EditBase } from '../state/useSharedHouseholdBudget'
import { useBank } from '../state/bank'
import { useBankCheck } from '../state/useBankCheck'

/** Explain's reasons (kept with the check). */
const REASON_TEXT: Record<PotCheckReason, string> = { 'spent-outside': 'Spent from it outside the Amex', 'transfer-not-made': 'A transfer I haven’t made', other: 'Something else' }

/** Figures typed and not saved, by row, with what the budget said as each was typed. */
export type CheckDrafts = Map<string, { text: string; on: EditBase | null }>

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** Whose pots: the link's person, else the viewer's. */
  person?: string | null
  /** A link's pot: only that pot. */
  potId?: string | null
  today?: string
  now?: () => Date
  /** "Move ›" on the lead line: open Moves. */
  onMoves?: () => void
  /** Done, at the page's end: back to whatever opened it. */
  onDone?: () => void
  /** Inside a sheet, which gives the title. */
  embedded?: boolean
  /** Where an opener keeps typed figures, so closing doesn't lose them. */
  drafts?: CheckDrafts
  /** A sheet's opener shows the confirmation itself, since the sheet closes. */
  onSaved?: (text: string) => void
}

type Names = { account: (accountId: string) => string; bank: (accountId: string) => string; person: (personId: string) => string; row: (row: CheckRow) => string }

/** Every account's checks as `person` sees them, with what each is called and who is checking. */
function useChecks(document: BudgetDocument, today: string, person: string) {
  const by = useSharedEditing()?.adultId, bank = useBank()
  const { adults } = document.household, labels = shortAccountLabels(document.budget.accounts, adults), nameAccount = (id: string) => labels.get(id) ?? 'Account'
  const checksIn = (from: BudgetDocument) => potChecks(from, householdState(from, today, person, { nameDestination: destinationNamer(from), nameAccount }).pots, today)
  const names: Names = {
    account: nameAccount,
    bank: accountId => bankOf(document, accountId),
    person: personId => adults.find(adult => adult.id === personId)?.name ?? 'Someone',
    row: row => row.name ?? 'Main balance',
  }
  return {
    checks: checksIn(document), names, by,
    /** The same rows as worked out from the budget a figure was typed against, to see whether it has moved. */
    rowsIn: (base: EditBase) => checksIn(bank?.appliedBase(base) ?? base.document).accounts.flatMap(account => account.rows),
  }
}

/**
 * One account's balances on their own, as Update's step and over Home. Saving leads, with the figures as they are when none
 * has changed, and saying why is up to them. `onSaved` once there's nothing left to answer.
 */
export function AccountBalance({ document, setDocument, accountId, today, ready, onSaved }: Pick<Props, 'document' | 'setDocument'> & { accountId: string; today: string; /** Put the cursor in the field. */ ready?: boolean; onSaved: (text: string) => void }) {
  const viewer = useViewerPerson(document.household.adults.map(adult => adult.id))
  const { checks, names, by, rowsIn } = useChecks(document, today, viewer)
  const account = checks.accounts.find(row => row.accountId === accountId)
  if (!account) return null
  return <AccountCheck alone document={document} setDocument={setDocument} account={account} names={names} by={by ?? (viewer === 'both' ? undefined : viewer)} today={today} now={() => new Date()} onSaved={onSaved} onTyping={noTyping} rowsIn={rowsIn} ready={ready}/>
}
const noTyping = () => {}

/**
 * Check pots: one count under the title, per account, since payday, each person their own. While moves into the Amex pot
 * are waiting the page leads with them, since Monzo's figures include that money until they're made. Each account lists
 * North has (what the bank should show, the Amex's share to move included) and a box for what the bank shows; the Amex
 * pot is a row like any other. **Everything (else) matches · N** checks the rest of the account in one tap. On a spending
 * pot, less in the bank counts as spent outside the Amex ("It's something else" overrides it); any other gap offers Top
 * up (the top-up picker, no buffer), Explain (a reason, kept) and Leave it, and extra in the Amex pot offers "Move £X back
 * to Monzo Joint". A linked pot has nothing to type: its row is the bank's balance and when that was read, it counts as
 * checked, and its account stays open so the balances can be seen. Otherwise, once every pot is checked since payday the page ends "Checked <day> · all N match or are explained".
 */
export function CheckPots({ document, setDocument, person: linkPerson, potId, today = localDate(), now = () => new Date(), onMoves, onDone, embedded, onSaved, drafts }: Props) {
  const adults = document.household.adults
  const viewer = useViewerPerson(adults.map(adult => adult.id))
  const person = linkPerson && adults.some(adult => adult.id === linkPerson) ? linkPerson : viewer
  const own = adults.some(adult => adult.id === person)
  const { checks, names, by: signedIn, rowsIn } = useChecks(document, today, person), { stale } = useBankCheck(document, today)
  const [scope, setScope] = useState(potId ?? null)
  const [showOthers, setShowOthers] = useState(false)
  const [again, setAgain] = useState(false)
  const { show, toast } = useToast()
  // Accounts with a figure typed and not saved: Done would lose it, so it waits.
  const [typing, setTyping] = useState<string[]>([])
  const [saved, setSaved] = useState(false)
  const confirm = (text: string) => { setSaved(true); (onSaved ?? show)(text) }
  // A link's pot: that pot's account, with only that pot in it.
  const scoped = scope ? checks.accounts.flatMap(account => { const rows = account.rows.filter(row => row.potId === scope); return rows.length ? [{ ...account, rows }] : [] }) : []
  const mine = own ? checksFor(checks, person) : checks.accounts
  const others = own ? checks.accounts.filter(account => account.checker !== person) : []
  const shown = scoped.length ? scoped : [...mine, ...showOthers ? others : []]
  const rows = shown.flatMap(account => account.rows)
  const done = rows.filter(row => row.since).length
  const allDone = rows.length > 0 && !leftToCheck(shown)
  const record = !scoped.length && allDone && rows.every(byHand) && !again
  // In a sheet, the last check closes it, so what changed is in front of you.
  const finished = !!embedded && saved && allDone
  useEffect(() => { if (finished) onDone?.() }, [finished, onDone])
  const by = signedIn ?? (own ? person : undefined)
  const sinceText = checks.since ? `Since payday, ${longDay(checks.since)}` : 'This month'
  // A linked Amex pot has the bank's balance, which needs no moves made to line up.
  const loop = bankPays(document) || movesAreStale(document, today, stale) ? null : cardLoop(document, today)
  const card = loopCard(cardTracker(document))
  const latest = shown.map(account => account.lastAt).filter((at): at is string => !!at).sort().at(-1)

  return <div className={embedded ? 'check-pots-page' : 'page-frame page-frame--reading check-pots-page north-foundation'}>
    {!embedded && <PageHeader title="Check pots" titleText="Check pots" showTitle date={longDayDate(today)} basis={spendingBasis(reviewFlow(document, today)?.bringIn.through)}/>}
    <div className="check-pots-body">
      <p className="supporting">{record ? sinceText : `${sinceText} · ${done} of ${rows.length} checked`}</p>
      {!!loop?.toMovePence && <p className="check-pots-lead"><CircleAlert {...contentIcon}/><span>Make the {pounds(loop.toMovePence)} moves first, so {card ? names.bank(card.payFromAccountId) : 'the bank'}’s figures line up
        {onMoves && <> · <button type="button" className="button button--quiet" onClick={onMoves}>Move<ChevronRight aria-hidden="true"/></button></>}</span></p>}
      {record ? <CheckRecord latest={latest} count={rows.length} onAgain={() => setAgain(true)}/> : <>
        {scoped.length > 0 && <p className="check-pots-scope">Just {names.row(scoped[0]!.rows[0]!)} · <button type="button" className="button button--quiet" onClick={() => setScope(null)}>All {own ? 'your' : ''} pots</button></p>}
        {!rows.length && <p className="check-pots-none">No pots to check.</p>}
        {shown.map(account => <AccountCheck key={account.accountId} document={document} setDocument={setDocument} account={account} names={names} by={by} today={today} now={now} onSaved={confirm} drafts={drafts} ready={embedded && account === shown[0]} onTyping={(id, on) => setTyping(current => on ? [...current.filter(row => row !== id), id] : current.filter(row => row !== id))} rowsIn={rowsIn}/>)}
        {!scoped.length && others.length > 0 && <OthersLine accounts={others} names={names} open={showOthers} onToggle={() => setShowOthers(value => !value)}/>}
      </>}
      {onDone && !typing.length && <p className="check-pots-done"><button type="button" className={record ? 'button button--primary' : 'button button--outline'} onClick={onDone}>Done</button></p>}
    </div>
    {toast}
  </div>
}

/** The other person's pots as one line ("Ben's pots · 1 to check"), which opens them here when they're at this desk. */
function OthersLine({ accounts, names, open, onToggle }: { accounts: CheckAccount[]; names: Names; open: boolean; onToggle: () => void }) {
  const byPerson = [...new Set(accounts.map(account => account.checker))]
  return <>{byPerson.map(personId => {
    const theirs = accounts.filter(account => account.checker === personId)
    const left = leftToCheck(theirs)
    return <p key={personId} className="check-pots-others card">
      <span>{names.person(personId)}’s pots · {left ? `${left} to check` : 'all checked ✓'}</span>
      {left > 0 && <button type="button" className="button button--quiet" aria-expanded={open} onClick={onToggle}>{open ? 'Hide them' : <>Check them here<ChevronRight aria-hidden="true"/></>}</button>}
    </p>
  })}</>
}

/** The page's end: "✓ Checked Wed 9 Dec · all 8 match or are explained". */
function CheckRecord({ latest, count, onAgain }: { latest?: string; count: number; onAgain: () => void }) {
  return <section className="check-pots-record card" aria-label="Checked">
    <p className="status status--item"><Check aria-hidden="true"/>Checked{latest ? ` ${dayOf(latest)}` : ''} · all {count} match or are explained</p>
    <p><button type="button" className="button button--outline" onClick={onAgain}>Check again</button></p>
  </section>
}

/** A top-up keeps the gap it opened on: the bank's figure was typed against that. */
type Open = { key: string; kind: 'explain' | 'back' } | { key: string; kind: 'top-up'; pence: number } | null

/** One account: its pots against the bank, then Everything matches · N. A checked account folds to one line. */
function AccountCheck({ alone, document, setDocument, account, names, by, today, now, onSaved, onTyping, rowsIn, drafts, ready }: { /** `AccountBalance`. */ alone?: boolean; document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; account: CheckAccount; names: Names; by?: string; today: string; now: () => Date; onSaved: (text: string) => void; onTyping: (accountId: string, typing: boolean) => void; drafts?: CheckDrafts; /** Put the cursor in the first field, once it has loaded. */ ready?: boolean; rowsIn: (base: EditBase) => CheckRow[] }) {
  const id = useId()
  const restored = () => account.rows.flatMap(row => { const draft = drafts?.get(row.key); return draft ? [{ key: row.key, ...draft }] : [] })
  const [typed, setTyped] = useState<Record<string, string>>(() => Object.fromEntries(restored().map(row => [row.key, row.text])))
  const [open, setOpen] = useState<Open>(null)
  const { stale } = useBankCheck(document, today)
  const [reason, setReason] = useState<PotCheckReason | null>(null)
  const [note, setNote] = useState('')
  const [again, setAgain] = useState(false)
  const edit = useFormEdit(setDocument)
  // A sheet's contents load after it opens, so the field takes focus itself; never on a touch screen, which would raise the keyboard.
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ready && !onTouchScreen()) first.current?.focus() }, [ready])
  // Shared: what the budget said when each figure was typed.
  const [typedOn, setTypedOn] = useState<Record<string, EditBase | null>>(() => Object.fromEntries(restored().map(row => [row.key, row.on])))
  useEffect(() => {
    for (const row of account.rows) {
      const text = typed[row.key]
      if (text) drafts?.set(row.key, { text, on: typedOn[row.key] ?? null })
      else drafts?.delete(row.key)
    }
  }, [account.rows, drafts, typed, typedOn])
  const [kept, setKept] = useState<string>()
  // A page can't be closed: once the latest budget is open, the message about the conflict has nothing left to say.
  const inConflict = useContext(SharedRecoveryContext)?.save === 'conflict'
  const keptShown = kept === heldInConflictMessage && !inConflict ? undefined : kept
  const bank = names.bank(account.accountId)
  const label = names.account(account.accountId)
  const parsed = new Map<string, number>(), invalid = new Set<string>()
  for (const [key, text] of Object.entries(typed)) {
    if (!text.trim()) continue
    const pence = parsePence(text)
    if (pence === null || pence < 0) invalid.add(key)
    else parsed.set(key, pence)
  }
  const hand = account.rows.filter(byHand), linked = account.rows.length > hand.length, data = useBank()?.data
  const all = !linked && account.done === account.rows.length
  const hasTyped = Object.values(typed).some(text => text.trim())
  const report = useRef(onTyping)
  useEffect(() => { report.current = onTyping })
  useEffect(() => { report.current(account.accountId, hasTyped) }, [account.accountId, hasTyped])
  // Answered one at a time, on its own: they're not saved again with the rest.
  const [answered, setAnswered] = useState<string[]>([])
  if (!alone && all && !again && !Object.keys(typed).some(key => typed[key]?.trim())) return <section className="check-account card" aria-label={label}>
    <p className="check-account-done"><strong>{label}</strong><span><Check aria-hidden="true"/>{plural(account.rows.length, 'pot')} match{account.rows.length === 1 ? 'es' : ''} {bank}{account.lastAt ? ` · ${dayOf(account.lastAt)}` : ''}</span>
      <button type="button" className="button button--quiet" onClick={() => setAgain(true)}>Check again</button></p>
  </section>

  // Everything matches: the rows still to check (or retyped), with nothing in the way.
  const candidates = hand.filter(row => !invalid.has(row.key) && (again || !row.since || parsed.has(row.key)))
  const matching = matchingRows(candidates, parsed)
  // Rows still needing a figure or an answer: not checked since payday, or typed with a gap.
  const left = hand.filter(row => !matching.includes(row) && (!row.since || parsed.has(row.key) || invalid.has(row.key))).length
  const clear = (key: string) => setTyped(current => { const next = { ...current }; delete next[key]; return next })
  /** What the Amex pot shows beyond what it should hold and what its bills need. */
  const extraIn = (shows: number) => { const cardId = loopCard(cardTracker(document))!.id; return shows - shouldHold(document, cardId) - neededInPot(document, cardId, today) }
  const close = () => { setOpen(null); setReason(null); setNote('') }
  /** A figure differs from the one on screen when this one was typed. */
  const moved = (row: CheckRow, base: EditBase) => {
    const shown = (from?: CheckRow) => JSON.stringify([from?.north, from?.left, from?.toMove])
    return shown(rowsIn(base).find(other => other.key === row.key)) !== shown(row)
  }
  /** Applies to the budget as it is when every figure typed against still stands; otherwise it's kept to review. */
  const applyCheck = (confirmed: CheckRow[], update: (current: BudgetDocument, at: Date) => BudgetDocument) => {
    const stale = confirmed.map(row => ({ row, base: typedOn[row.key] })).find(({ row, base }) => base && moved(row, base))
    const standing = account.rows.filter(row => { const base = typedOn[row.key]; return base && !moved(row, base) })
    const base = stale?.base ?? edit.capture(), at = edit.time(base, now)
    const failed = edit.apply(base, current => update(current, at))
    setKept(failed === heldMessage ? `${failed} To check it against the latest figure, type the figure again.` : failed)
    // Your own save doesn't date the other figures still typed.
    if (!failed) { const latest = edit.capture(); setTypedOn(current => ({ ...current, ...Object.fromEntries(standing.map(row => [row.key, latest])) })) }
    return !failed
  }
  const save = (row: CheckRow, pence: number, text: string, why?: { reason: PotCheckReason; note?: string }, first: (current: BudgetDocument) => BudgetDocument = current => current) => {
    if (!applyCheck([row], (current, at) => checkRow(first(current), row, pence, at, by, why))) return
    clear(row.key); close()
    if (alone && hand.some(other => other !== row && !answered.includes(other.key))) setAnswered([...answered, row.key])
    else onSaved(text)
  }
  const matchAll = () => {
    if (!applyCheck(matching, (current, at) => checkMatching(current, matching, parsed, at, by))) return
    // The rest of the account is checked; a gap still to answer keeps its figure.
    setTyped(current => Object.fromEntries(Object.entries(current).filter(([key]) => !matching.some(row => row.key === key))))
    close(); setAgain(false)
    onSaved(`${label}: ${plural(matching.length, 'pot')} checked.`)
  }

  const toSave = hand.filter(row => !answered.includes(row.key) && (parsed.has(row.key) || row.north !== undefined))
  const changed = toSave.filter(row => parsed.has(row.key) && gapOf(row, parsed.get(row.key)!) !== 0)
  const [only] = toSave, single = hand.length === 1 && only
  const saveAll = () => {
    if (!applyCheck(toSave, (current, at) => toSave.reduce((next, row) => checkRow(next, row, parsed.get(row.key) ?? row.north!, at, by), current))) return
    setTyped({}); close()
    onSaved(`${label}: ${plural(toSave.length, 'pot')} checked.`)
  }
  /** On its own, what a changed figure can be besides saved. */
  const answersFor = (row: CheckRow, gap: number) => spentOutsideGap(row, gap)
    ? <><button type="button" className="button button--quiet" onClick={() => save(row, parsed.get(row.key)!, `${names.row(row)}: something else. North follows ${bank} from here.`, { reason: 'other' })}>It’s something else</button>
      <span className="supporting">The {pounds(-gap)} will be recorded as spent outside the Amex.</span></>
    : <>{gap < 0 && <button type="button" className="button button--quiet" onClick={() => setOpen({ key: row.key, kind: 'top-up', pence: -gap })}>Top up</button>}
      <button type="button" className="button button--quiet" onClick={() => setOpen({ key: row.key, kind: 'explain' })}>Explain</button></>

  return <section className={`check-account card${alone ? ' check-account--alone' : ''}`} {...alone ? { 'aria-label': label } : { 'aria-labelledby': `check-account-${account.accountId}` }}>
    {!alone && <header className="check-account-head">
      <h2 className="section-title" id={`check-account-${account.accountId}`}>{label}</h2>
    </header>}
    <div className="check-table" role="table" aria-label={`${label} against ${bank}`}>
      <div className="check-table-head" role="row"><span role="columnheader">Pot</span><span role="columnheader">{hand.length ? 'North has' : `In ${bank}`}</span><span role="columnheader">{hand.length > 0 && `${bank} shows`}</span><span role="columnheader">Result</span></div>
      {account.rows.map((row, index) => {
        const fieldId = `${id}-${index}`
        const name = names.row(row)
        const text = typed[row.key] ?? ''
        const shows = parsed.get(row.key)
        const gap = shows === undefined ? undefined : gapOf(row, shows)
        // A linked Amex pot's gap is the bank's, so what's open for it closes as the bank shows the money moved.
        const bankGap = row.bank && !stale.has(row.potId) ? row.bank.gapPence ?? 0 : 0
        const opened = open?.key === row.key && (byHand(row) || (open.kind === 'top-up' ? bankGap < 0 : bankGap > 0)) ? open.kind : null
        const topUp = opened && open?.kind === 'top-up' ? open : null, target = { kind: 'pot' as const, potId: row.potId }
        const back = bankGap > 0 ? extraBack(document, bankGap) : row.kind === 'amex' && gap && gap > 0 ? extraBack(document, extraIn(shows!)) : undefined
        const elseButton = (onClick: () => void) => <button type="button" className="button button--quiet" onClick={onClick}>It’s something else</button>
        const from = row.bank && (isClosed(document, row.potId) ? <span className="check-todo">Closed at {row.bank.name} · unlink it in Settings</span> : row.since ? <span className="check-ok"><Check aria-hidden="true"/>From {row.bank.name} · {timeWhen(checkTime(row.check!), today)}</span>
          : <span className="check-todo">From {row.bank.name} · {timeWhen(checkTime(row.check!), today)}</span>)
        const result = from ? row.outsidePence || row.bank!.aheadPence || bankGap ? <span className="check-gap">{from}
            {bankGap ? <strong>{bankGap < 0 ? `${pounds(-bankGap)} short` : `${pounds(bankGap)} more than its bills need`}</strong>
              : <span className="supporting">{row.bank!.aheadPence ? `${pounds(row.bank!.aheadPence)} waiting for purchases to be sorted` : `${pounds(row.outsidePence!)} counted as spent outside the Amex`}</span>}
            {!!bankGap && <span className="check-actions">
              {bankGap < 0 && <button type="button" className="button button--quiet" onClick={() => setOpen({ key: row.key, kind: 'top-up', pence: -bankGap })}>Top up</button>}
              {back && <button type="button" className="button button--quiet" onClick={() => setOpen({ key: row.key, kind: 'back' })}>{back.text}</button>}
            </span>}
            {!!row.outsidePence && <span className="check-actions">{elseButton(() => { setDocument(current => data ? notSpentOutside(current, data, row.potId, today) : current); onSaved(`${name}: something else.`) })}</span>}</span> : from
          : invalid.has(row.key) ? <FieldError id={`${fieldId}-error`}>Enter it like 1240.00</FieldError>
          : alone && gap ? <span className="check-gap">{pounds(Math.abs(gap))} {gap > 0 ? 'more' : 'less'} in {bank}{!single && <span className="check-actions">{answersFor(row, gap)}</span>}</span>
          : alone && shows === undefined ? <span className="check-todo">{row.check ? `Last checked ${timeWhen(checkTime(row.check), today)}` : 'Not checked yet · type it'}</span>
          : gap && spentOutsideGap(row, gap) ? <span className="check-gap is-counted"><span className="check-ok"><Check aria-hidden="true"/>{bank} has {pounds(-gap)} less · counted as spent outside the Amex</span>
            <span className="check-actions">{elseButton(() => save(row, shows!, `${name}: something else. North follows ${bank} from here.`, { reason: 'other' }))}</span></span>
          : gap ? <span className="check-gap"><strong>{row.kind === 'amex' && gap < 0 ? `${pounds(-gap)} short` : `${pounds(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'} in ${bank}`}</strong>
            <span className="check-actions">
              {gap < 0 && <button type="button" className="button button--quiet" onClick={() => setOpen({ key: row.key, kind: 'top-up', pence: -gap })}>Top up</button>}
              {back && <button type="button" className="button button--quiet" onClick={() => setOpen({ key: row.key, kind: 'back' })}>{back.text}</button>}
              <button type="button" className="button button--quiet" onClick={() => setOpen({ key: row.key, kind: 'explain' })}>Explain</button>
              <button type="button" className="button button--quiet" onClick={() => save(row, shows!, `${name}: North follows ${bank} from here.`)}>Leave it</button>
            </span></span>
          : shows !== undefined ? <span className="check-ok"><Check aria-hidden="true"/>{row.north === undefined ? 'First check' : 'Matches'}</span>
          : row.outsidePence !== undefined ? <span className="check-gap is-counted"><span className="check-ok"><Check aria-hidden="true"/>{row.outsidePence ? `${bank} has ${pounds(row.outsidePence)} less · counted` : 'Counted'} as spent outside the Amex</span>
            <span className="check-actions">{elseButton(() => { setDocument(current => somethingElse(current, row)); onSaved(`${name}: something else.`) })}</span></span>
          : row.since && row.check?.reason ? <span className="check-ok"><Check aria-hidden="true"/>Explained · {REASON_TEXT[row.check.reason]}{row.check.note ? ` · ${row.check.note}` : ''}</span>
          : row.since ? <span className="check-ok"><Check aria-hidden="true"/>Matched {bank} · {dayOf(checkTime(row.check!))}</span>
          : <span className="check-todo">{row.check ? `Last checked ${dayOf(checkTime(row.check))}` : row.north === undefined ? 'Not checked yet · type it' : 'Not checked yet'}</span>
        return <div key={row.key} className={`check-row${gap ? ' is-gap' : ''}${row.bank ? ' check-row--bank' : ''}`} role="row">
          <span role="cell" className="check-name">{name}</span>
          <span role="cell" className="check-north">{row.bank ? pounds(row.bank.pence) : row.north === undefined ? '—' : pounds(row.north)}
            {!!row.toMove && !isStaleCardMove(document, { kind: 'pot', potId: row.potId }, stale) && <small>{row.left !== undefined ? `${pounds(row.left)} left + ` : 'with '}{pounds(row.toMove)} to move</small>}</span>
          <span role="cell" className="check-input">{!row.bank && <input ref={row === hand[0] ? first : undefined} aria-label={`${name} in ${bank}`} inputMode="decimal" value={text} aria-invalid={invalid.has(row.key) || undefined} aria-describedby={invalid.has(row.key) ? `${fieldId}-error` : undefined}
            onChange={event => { setTypedOn({ ...typedOn, [row.key]: edit.capture() }); setKept(undefined); setTyped({ ...typed, [row.key]: event.target.value }); if (open?.key === row.key) close() }}/>}</span>
          <span role="cell" className="check-result" aria-live="polite">{result}</span>
          {topUp && <div className="check-panel card" role="cell">
            <TopUpPicker document={document} target={target} shortPence={topUp.pence} today={today} now={now} nowOnly={!recordsTopUp(document, target)} onSteps={steps => {
              // Each source holds less by its step; the pot now shows what North has. Saved together: a step without the check reads as extra in the pot.
              const at = now()
              if (row.bank) {
                const own = steps.filter(step => !bankMakesMove(document, step.source, target))
                setDocument(current => recordTopUp(current, target, own, at))
                close(); onSaved(`${name}: topped up ${pounds(topUp.pence)}.`)
              } else save(row, row.north!, `${name}: topped up ${pounds(topUp.pence)}. It matches ${bank} now.`, undefined, current => recordTopUp(current, target, steps, at))
            }}/>
            <span className="check-actions"><button type="button" className="button button--quiet" onClick={close}>Cancel</button></span>
          </div>}
          {opened === 'back' && back && <div className="check-panel card" role="cell">
            <ol className="steps"><MoveStep text={back.text} copyPence={back.pence} done={false} onSent={row.bank ? undefined : () => save(row, shows! - back.pence, `${name}: moved ${pounds(back.pence)} back.${back.pence === gap ? ` It matches ${bank} now.` : ''}`)}/></ol>
            <span className="check-actions"><button type="button" className="button button--quiet" onClick={close}>Cancel</button></span>
          </div>}
          {opened === 'explain' && gap && <div className="check-panel card" role="cell">
            <p><strong>Why is {name} {pounds(Math.abs(gap))} {gap > 0 ? 'more' : 'less'}?</strong></p>
            <div className="check-reasons" role="group" aria-label={`Why ${name} is different`}>{POT_CHECK_REASONS.map(value => <button key={value} type="button" className="check-reason button button--outline" aria-pressed={reason === value} onClick={() => setReason(value)}>{REASON_TEXT[value]}</button>)}</div>
            {reason && <label className="check-note">Note (optional)<input value={note} maxLength={140} onChange={event => setNote(event.target.value)}/></label>}
            <p className="supporting">North keeps the reason. The pot’s figure follows {bank} from here.</p>
            <span className="check-actions"><button type="button" className="button button--primary" disabled={!reason} onClick={() => reason && save(row, shows!, `${name}: ${REASON_TEXT[reason].toLowerCase()}. North follows ${bank} from here.`, { reason, ...note.trim() ? { note } : {} })}>Save the reason</button><button type="button" className="button button--quiet" onClick={close}>Cancel</button></span>
          </div>}
        </div>
      })}
    </div>
    {keptShown && <FieldError alert>{keptShown}</FieldError>}
    {alone && toSave.length > 0 && !invalid.size && !open && <p className="check-account-foot">
      <button type="button" className="button button--primary" onClick={saveAll}>{single ? `${changed.length ? 'Save' : 'Still'} ${pounds(parsed.get(only!.key) ?? only!.north!)}` : changed.length ? `Save ${plural(toSave.length, 'balance')}` : `Everything matches · ${toSave.length}`}</button>
      {single && !!changed.length && !!gapOf(only!, parsed.get(only!.key)!) && answersFor(only!, gapOf(only!, parsed.get(only!.key)!)!)}
    </p>}
    {!alone && matching.length > 0 && <p className="check-account-foot">
      <button type="button" className="button button--primary" onClick={matchAll}>{matching.every(row => row.north === undefined) ? matching.length === 1 ? 'Save balance' : `Save ${matching.length} balances` : `${left ? 'Everything else matches' : 'Everything matches'} · ${matching.length}`}</button>
      {left > 0 && <span>{plural(left, 'pot')} {left === 1 ? 'needs' : 'need'} a figure or an answer first</span>}
    </p>}
  </section>
}
