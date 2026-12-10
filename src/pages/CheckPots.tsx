import { Check } from 'lucide-react'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { PageHeader } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import type { BudgetDocument } from '../domain/budgetDocument'
import { bufferSource, cardTracker, localDate, parsePence, POT_CHECK_REASONS, type PotCheckReason } from '../domain/cardTracker'
import { householdState } from '../domain/householdState'
import { checkMatching, checkRow, checksFor, gapOf, matchingRows, potChecks, recordText, type CheckAccount, type CheckRow, type PotChecks } from '../domain/potChecks'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import { shortAccountLabels } from './budgetLabels'
import { dayDate, destinationNamer } from './cardLabels'
import { dayOf, plural, pounds } from './spendingFormat'
import './CheckPots.css'

/** Explain's reasons (kept with the check). */
const REASON_TEXT: Record<PotCheckReason, string> = { 'spent-outside': 'Spent from it outside the Amex', 'transfer-not-made': 'A transfer I haven’t made', other: 'Something else' }

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** Whose pots: the link's person, else this device's (K8). */
  person?: string | null
  /** A link's pot: only that pot. */
  potId?: string | null
  today?: string
  now?: () => Date
}

type Names = { account: (accountId: string) => string; bank: (accountId: string) => string; person: (personId: string) => string; row: (row: CheckRow) => string }

/**
 * Check pots (sections plan §1.4, K10, C8): one flow, per account, since payday, each person their own. Each account lists
 * North has (what the bank should show, the Amex's share to move included) and a box for what the bank shows.
 * **Everything matches · N** checks the account in one tap; a typed gap offers Top up (when the bank shows less), Explain
 * (a reason, kept) and Leave it. Once every pot is checked since payday the page is the record (K3), with Check again.
 */
export function CheckPots({ document, setDocument, person: linkPerson, potId, today = localDate(), now = () => new Date() }: Props) {
  const adults = document.household.adults
  const stored = devicePerson(useStoredTransferPerson(), adults.map(adult => adult.id))
  const person = linkPerson && adults.some(adult => adult.id === linkPerson) ? linkPerson : stored
  const own = adults.some(adult => adult.id === person)
  const labels = shortAccountLabels(document.budget.accounts, adults)
  const destination = destinationNamer(document)
  const state = householdState(document, today, person, { nameDestination: destination, nameAccount: id => labels.get(id) ?? 'Account' })
  const checks = potChecks(document, state.pots, today)
  const [scope, setScope] = useState(potId ?? null)
  const [showOthers, setShowOthers] = useState(false)
  const [again, setAgain] = useState(false)
  const { show, toast } = useToast()
  const names: Names = {
    account: accountId => labels.get(accountId) ?? 'Account',
    bank: accountId => document.budget.accounts.find(account => account.id === accountId)?.provider?.trim() || 'the bank',
    person: personId => adults.find(adult => adult.id === personId)?.name ?? 'Someone',
    row: row => row.name ?? 'Main balance',
  }
  // A link's pot: that pot's account, with only that pot in it.
  const scoped = scope ? checks.accounts.flatMap(account => { const rows = account.rows.filter(row => row.potId === scope); return rows.length ? [{ ...account, rows }] : [] }) : []
  const mine = own ? checksFor(checks, person) : checks.accounts
  const others = own ? checks.accounts.filter(account => account.checker !== person) : []
  const shown = scoped.length ? scoped : [...mine, ...showOthers ? others : []]
  const rows = shown.flatMap(account => account.rows)
  const done = rows.filter(row => row.since).length
  const record = !scoped.length && rows.length > 0 && done === rows.length && !again
  const by = own ? person : undefined
  const sinceText = checks.since ? `Since payday, ${dayDate(checks.since)}` : 'This month'

  return <div className="page-frame page-frame--reading check-pots-page">
    <PageHeader title="Check pots" titleText="Check pots"
      context={record ? sinceText : `${sinceText} · ${done} of ${rows.length} checked`}/>
    {record ? <CheckRecord checks={checks} person={person} names={names} onAgain={() => setAgain(true)}/> : <>
      {scoped.length > 0 && <p className="check-pots-scope">Just {names.row(scoped[0]!.rows[0]!)} · <button type="button" className="text-button" onClick={() => setScope(null)}>All {own ? 'your' : ''} pots</button></p>}
      {!rows.length && <p className="check-pots-none">No pots to check.</p>}
      {shown.map(account => <AccountCheck key={account.accountId} document={document} setDocument={setDocument} account={account} names={names} by={by} now={now} onSaved={show}/>)}
      {!scoped.length && others.length > 0 && <OthersLine accounts={others} names={names} open={showOthers} onToggle={() => setShowOthers(value => !value)}/>}
    </>}
    {toast}
  </div>
}

/** The other person's pots as one line (K8), which opens them here when they're at this desk. */
function OthersLine({ accounts, names, open, onToggle }: { accounts: CheckAccount[]; names: Names; open: boolean; onToggle: () => void }) {
  const byPerson = [...new Set(accounts.map(account => account.checker))]
  return <>{byPerson.map(personId => {
    const theirs = accounts.filter(account => account.checker === personId)
    const total = theirs.reduce((sum, account) => sum + account.rows.length, 0), done = theirs.reduce((sum, account) => sum + account.done, 0)
    return <p key={personId} className="check-pots-others">
      <span>{names.person(personId)}’s pots · {done === total ? `all ${total} checked ✓` : `${done} of ${total} checked · ${names.person(personId)}’s to check`}</span>
      {done < total && <button type="button" className="text-button" aria-expanded={open} onClick={onToggle}>{open ? 'Hide them' : 'Check them here'}</button>}
    </p>
  })}</>
}

function CheckRecord({ checks, person, names, onAgain }: { checks: PotChecks; person: string; names: Names; onAgain: () => void }) {
  return <section className="check-pots-record" aria-label="Checked">
    <p className="check-pots-record-line"><Check aria-hidden="true"/>{recordText(checks, person, names, dayOf)}</p>
    <p><button type="button" className="secondary-button" onClick={onAgain}>Check again</button></p>
  </section>
}

type Open = { key: string; kind: 'top-up' | 'explain' } | null

/** One account: its pots against the bank, then Everything matches · N. A checked account folds to one line. */
function AccountCheck({ document, setDocument, account, names, by, now, onSaved }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; account: CheckAccount; names: Names; by?: string; now: () => Date; onSaved: (text: string) => void }) {
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [open, setOpen] = useState<Open>(null)
  const [reason, setReason] = useState<PotCheckReason | null>(null)
  const [note, setNote] = useState('')
  const [again, setAgain] = useState(false)
  const bank = names.bank(account.accountId)
  const label = names.account(account.accountId)
  const card = cardTracker(document).cards.find(row => row.setAside) ?? cardTracker(document).cards[0]
  const buffer = card ? destinationNamer(document)(bufferSource(card)).split(' · ')[0] : undefined
  const parsed = new Map<string, number>(), invalid = new Set<string>()
  for (const [key, text] of Object.entries(typed)) {
    if (!text.trim()) continue
    const pence = parsePence(text)
    if (pence === null || pence < 0) invalid.add(key)
    else parsed.set(key, pence)
  }
  const all = account.done === account.rows.length
  if (all && !again && !Object.keys(typed).some(key => typed[key]?.trim())) return <section className="check-account is-done" aria-label={label}>
    <p className="check-account-done"><strong>{label}</strong><span><Check aria-hidden="true"/>{plural(account.rows.length, 'pot')} match{account.rows.length === 1 ? 'es' : ''} {bank}{account.lastAt ? ` · ${dayOf(account.lastAt)}` : ''}</span>
      <button type="button" className="text-button" onClick={() => setAgain(true)}>Check again</button></p>
  </section>

  // Everything matches: the rows still to check (or retyped), with nothing in the way.
  const candidates = account.rows.filter(row => !invalid.has(row.key) && (again || !row.since || parsed.has(row.key)))
  const matching = matchingRows(candidates, parsed)
  // Rows still needing a figure or an answer: not checked since payday, or typed with a gap.
  const left = account.rows.filter(row => !matching.includes(row) && (!row.since || parsed.has(row.key) || invalid.has(row.key))).length
  const clear = (key: string) => setTyped(current => { const next = { ...current }; delete next[key]; return next })
  const close = () => { setOpen(null); setReason(null); setNote('') }
  const save = (row: CheckRow, pence: number, text: string, why?: { reason: PotCheckReason; note?: string }) => {
    setDocument(current => checkRow(current, row, pence, now(), by, why))
    clear(row.key); close(); onSaved(text)
  }
  const matchAll = () => {
    const at = now()
    setDocument(current => checkMatching(current, matching, parsed, at, by))
    setTyped({}); close(); setAgain(false)
    onSaved(`${label}: ${plural(matching.length, 'pot')} checked.`)
  }

  return <section className="check-account" aria-labelledby={`check-account-${account.accountId}`}>
    <header className="check-account-head">
      <h2 id={`check-account-${account.accountId}`}>{label}</h2>
      <span>{account.done} of {account.rows.length} checked</span>
    </header>
    <div className="check-table" role="table" aria-label={`${label} against ${bank}`}>
      <div className="check-table-head" role="row"><span role="columnheader">Pot</span><span role="columnheader">North has</span><span role="columnheader">{bank} shows</span><span role="columnheader">Result</span></div>
      {account.rows.map(row => {
        const name = names.row(row)
        const text = typed[row.key] ?? ''
        const shows = parsed.get(row.key)
        const gap = shows === undefined ? undefined : gapOf(row, shows)
        const opened = open?.key === row.key ? open.kind : null
        const result = invalid.has(row.key) ? <span className="check-bad">Enter it like 1240.00</span>
          : gap ? <span className="check-gap"><strong>{pounds(Math.abs(gap))} {gap > 0 ? 'more' : 'less'} in {bank}</strong>
            <span className="check-actions">
              {gap < 0 && row.potId && <button type="button" className="text-button" onClick={() => setOpen({ key: row.key, kind: 'top-up' })}>Top up</button>}
              {row.potId && <button type="button" className="text-button" onClick={() => setOpen({ key: row.key, kind: 'explain' })}>Explain</button>}
              <button type="button" className="text-button" onClick={() => save(row, shows!, `${name}: North follows ${bank} from here.`)}>Leave it</button>
            </span></span>
          : shows !== undefined ? <span className="check-ok"><Check aria-hidden="true"/>{row.north === undefined ? 'First check' : 'Matches'}</span>
          : row.since && row.check?.reason ? <span className="check-ok"><Check aria-hidden="true"/>Explained · {REASON_TEXT[row.check.reason]}{row.check.note ? ` · ${row.check.note}` : ''}</span>
          : row.since ? <span className="check-ok"><Check aria-hidden="true"/>Matched {bank} · {dayOf(row.check!.at)}</span>
          : <span className="check-todo">{row.check ? `Last checked ${dayOf(row.check.at)}` : row.north === undefined ? 'Not checked yet · type it' : 'Not checked yet'}</span>
        return <div key={row.key} className={`check-row${gap ? ' is-gap' : ''}`} role="row">
          <span role="cell" className="check-name">{name}</span>
          <span role="cell" className="check-north">{row.north === undefined ? '—' : pounds(row.north)}
            {!!row.toMove && <small>{row.left !== undefined ? `${pounds(row.left)} left + ` : 'with '}{pounds(row.toMove)} to move</small>}</span>
          <span role="cell" className="check-input"><input aria-label={`${name} in ${bank}`} inputMode="decimal" value={text} aria-invalid={invalid.has(row.key) || undefined}
            onChange={event => { setTyped({ ...typed, [row.key]: event.target.value }); if (open?.key === row.key) close() }}/></span>
          <span role="cell" className="check-result" aria-live="polite">{result}</span>
          {opened === 'top-up' && gap && <div className="check-panel" role="cell">
            <p>Move {pounds(-gap)} into {name}{buffer ? ` from ${buffer}` : ''}. Then {bank} shows what North has.</p>
            <span className="check-actions"><button type="button" className="primary-button" onClick={() => save(row, row.north!, `${name}: topped up ${pounds(-gap)}. It matches ${bank} now.`)}>Topped up</button><button type="button" className="text-button" onClick={close}>Cancel</button></span>
          </div>}
          {opened === 'explain' && gap && <div className="check-panel" role="cell">
            <p><strong>Why is {name} {pounds(Math.abs(gap))} {gap > 0 ? 'more' : 'less'}?</strong></p>
            <div className="check-reasons" role="group" aria-label={`Why ${name} is different`}>{POT_CHECK_REASONS.map(value => <button key={value} type="button" className="check-reason" aria-pressed={reason === value} onClick={() => setReason(value)}>{REASON_TEXT[value]}</button>)}</div>
            {reason && <label className="check-note">Note (optional)<input value={note} maxLength={140} onChange={event => setNote(event.target.value)}/></label>}
            <p className="check-hint">North keeps the reason. The pot’s figure follows {bank} from here.</p>
            <span className="check-actions"><button type="button" className="primary-button" disabled={!reason} onClick={() => reason && save(row, shows!, `${name}: ${REASON_TEXT[reason].toLowerCase()}. North follows ${bank} from here.`, { reason, ...note.trim() ? { note } : {} })}>Save the reason</button><button type="button" className="text-button" onClick={close}>Cancel</button></span>
          </div>}
        </div>
      })}
    </div>
    {matching.length > 0 && <p className="check-account-foot">
      <button type="button" className="primary-button" onClick={matchAll}>{left ? 'Everything else matches' : 'Everything matches'} · {matching.length}</button>
      {left > 0 && <span>{plural(left, 'pot')} {left === 1 ? 'needs' : 'need'} a figure or an answer first</span>}
    </p>}
  </section>
}
