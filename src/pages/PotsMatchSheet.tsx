import { Check } from 'lucide-react'
import { useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { Sheet } from '../components/ui/Sheet'
import type { BudgetDocument } from '../domain/budgetDocument'
import { bufferSource, cardTracker, localDate, parsePence, POT_CHECK_REASONS, type PotCheckReason } from '../domain/cardTracker'
import { potsMatched, type PotMatch } from '../domain/monthStart'
import { checkPotBalance, potBalance } from '../domain/potBalances'
import { recordGapMove, setAsideCheck } from '../domain/setAsideCheck'
import { formatMonth } from '../formatting/month'
import { accountOwnerGroups, shortAccountLabels } from './budgetLabels'
import { destinationNamer } from './cardLabels'
import { dayOf, plural, pounds } from './spendingFormat'
import './StartMonthCard.css'

const REASON_TEXT: Record<PotCheckReason, string> = { 'spent-outside': 'Spent from it outside the Amex', 'transfer-not-made': 'A transfer I haven’t made', other: 'Something else' }

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** The month being started: checks count from its last payday tick. */
  month: string
  today?: string
  onClose: () => void
  onSaved: (text: string) => void
  now?: () => Date
}

type Row = { potId: string; name: string; accountId: string; match?: PotMatch; northPence?: number; expected: boolean; cardId?: string }

/**
 * Pots match Monzo (audit 8, D7, MP3, MP4; board 4): every pot against Monzo after payday, a page-sized Check balances.
 * North has / Monzo shows / Result per pot, grouped by account. A gap is topped up or moved out (the Amex pot records a
 * gap move; any other pot shows the move to or from the buffer and records a check at the new figure), or explained
 * ("It's right: why?", `PotCheck.reason`). A differing pot isn't saved until it's answered.
 */
export function PotsMatchSheet({ document, setDocument, month, today = localDate(), onClose, onSaved, now = () => new Date() }: Props) {
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [open, setOpen] = useState<{ potId: string; kind: 'move' | 'why' } | null>(null)
  const [reason, setReason] = useState<PotCheckReason | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const matched = potsMatched(document, month, today)
  const tracker = cardTracker(document)
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const name = destinationNamer(document)
  const card = tracker.cards.find(row => row.setAside) ?? tracker.cards[0]
  const buffer = card ? bufferSource(card) : undefined
  const bufferName = buffer ? `${name(buffer).split(' · ')[0]}${buffer.kind === 'account' ? '’s main balance' : ''} (the buffer)` : 'the buffer'
  const rowFor = (potId: string): Row => {
    const pot = document.budget.pots.find(row => row.id === potId)!
    const match = matched.pots.find(row => row.potId === potId)
    const cardId = tracker.cards.find(row => row.setAside?.potId === potId)?.id
    const expected = cardId ? setAsideCheck(document, cardId, today)?.shouldHoldPence : undefined
    return { potId, name: pot.name, accountId: pot.accountId, ...match ? { match } : {}, ...cardId ? { cardId } : {}, expected: expected !== undefined, ...expected !== undefined ? { northPence: expected } : match?.balancePence !== undefined ? { northPence: match.balancePence } : {} }
  }
  const groups = accountOwnerGroups(document.budget.accounts, document.household.adults).flatMap(group => group.accounts)
    .map(account => ({ account, rows: document.budget.pots.filter(pot => pot.accountId === account.id).map(pot => rowFor(pot.id)) }))
    .filter(group => group.rows.length)
  const sinceCount = matched.pots.filter(pot => pot.sincePayday).length

  /** The typed figure's gap against North's (+ more in Monzo, − less), or the check's gap when nothing's typed. */
  const gapOf = (row: Row): { pence: number; typed?: number } | null => {
    const text = typed[row.potId]?.trim()
    if (text) {
      const pence = parsePence(text)
      if (pence === null || pence < 0 || row.northPence === undefined) return null
      return { pence: pence - row.northPence, typed: pence }
    }
    const gap = row.match?.sincePayday && (row.match.state === 'short' || row.match.state === 'extra') ? row.match.gapPence : undefined
    return gap ? { pence: gap } : null
  }
  const close = () => { setOpen(null); setReason(null); setNote('') }
  const clearTyped = (potId: string) => setTyped(current => { const next = { ...current }; delete next[potId]; return next })

  /** Top it up / Move it out, once the money has moved: North's figure is right again. */
  const moved = (row: Row, gap: { pence: number; typed?: number }) => {
    const at = now()
    setDocument(current => {
      if (row.cardId) {
        const checked = gap.typed !== undefined ? checkPotBalance(current, row.potId, gap.typed, at) : current
        return recordGapMove(checked, row.cardId, gap.pence, at, crypto.randomUUID())
      }
      const base = gap.typed ?? potBalance(current, row.potId, today).balancePence ?? 0
      return checkPotBalance(current, row.potId, base - gap.pence, at)
    })
    clearTyped(row.potId); close()
    onSaved(`${row.name}: ${gap.pence < 0 ? `topped up ${pounds(-gap.pence)}` : `${pounds(gap.pence)} moved out`}. It matches Monzo now.`)
  }
  /** It's right: the pot's figure follows Monzo from now, with the reason. */
  const explain = (row: Row, gap: { pence: number; typed?: number }) => {
    if (!reason) return
    const pence = gap.typed ?? (potBalance(document, row.potId, today).balancePence ?? 0)
    setDocument(current => checkPotBalance(current, row.potId, pence, now(), { reason, note }))
    clearTyped(row.potId); close()
    onSaved(`${row.name}: ${REASON_TEXT[reason].toLowerCase()}. North follows Monzo from here.`)
  }

  const entries = Object.entries(typed).filter(([, text]) => text.trim())
  const invalid = entries.filter(([, text]) => { const pence = parsePence(text); return pence === null || pence < 0 }).map(([potId]) => potId)
  const differing = entries.filter(([potId]) => { const gap = gapOf(rowFor(potId)); return !!gap?.pence })
  const saving = entries.filter(([potId]) => !invalid.includes(potId) && !differing.some(([id]) => id === potId))
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (invalid.length) { setError('Enter each balance like 1240.00, or leave it blank.'); return }
    if (!saving.length) { onClose(); return }
    const at = now()
    setDocument(current => saving.reduce((next, [potId, text]) => checkPotBalance(next, potId, parsePence(text)!, at), current))
    onSaved(`${plural(saving.length, 'balance')} checked.${differing.length ? ` ${plural(differing.length, 'pot')} still to top up or explain.` : ''}`)
    onClose()
  }

  return <Sheet title="Check every pot against Monzo" size="xl" onClose={onClose} className="pots-match-sheet"
    description={matched.since ? `Payday ticked ${dayOf(matched.since)} · ${sinceCount} of ${plural(matched.pots.length, 'pot')} checked since` : `${formatMonth(month).split(' ')[0]}’s payday isn’t ticked yet`}>
    <form className="pots-match" noValidate onSubmit={save}>
      <p className="pots-match-lead">Open each account in Monzo and type what each pot shows. A pot is done when it matches, or once you’ve moved the difference or said why it’s different.</p>
      <div className="pots-match-table" role="table" aria-label="Pots against Monzo">
        <div className="pots-match-head" role="row"><span role="columnheader">Pot</span><span role="columnheader">North has</span><span role="columnheader">Monzo shows</span><span role="columnheader">Result</span></div>
        {groups.map(({ account, rows }) => <div key={account.id} role="rowgroup" className="pots-match-group">
          <div className="pots-match-account" role="row"><span role="cell">{labels.get(account.id) ?? account.name} · {plural(rows.length, 'pot')}</span></div>
          {rows.map(row => {
            const gap = gapOf(row)
            const text = typed[row.potId] ?? ''
            const bad = invalid.includes(row.potId)
            const opened = open?.potId === row.potId ? open.kind : null
            const result = bad ? <span className="pots-match-bad">Enter it like 1240.00</span>
              : gap?.pence ? <span className="pots-match-gap"><strong>{pounds(Math.abs(gap.pence))} {gap.pence < 0 ? 'less' : 'more'} than North has</strong>
                <span className="pots-match-actions"><button type="button" className="text-button" onClick={() => setOpen({ potId: row.potId, kind: 'move' })}>{gap.pence < 0 ? 'Top it up' : 'Move it out'}</button><button type="button" className="text-button" onClick={() => setOpen({ potId: row.potId, kind: 'why' })}>It’s right: why?</button></span></span>
              : text.trim() ? row.northPence === undefined ? <span className="pots-match-ok">First check</span> : <span className="pots-match-ok"><Check aria-hidden="true"/>Matches{row.expected ? ' · covers its bills' : ''}</span>
              : row.match?.sincePayday && row.match.state === 'explained' ? <span className="pots-match-ok"><Check aria-hidden="true"/>{REASON_TEXT[row.match.checked!.reason!]}</span>
              : row.match?.sincePayday && row.match.state === 'matches' ? <span className="pots-match-ok"><Check aria-hidden="true"/>Checked {dayOf(row.match.checked!.at)}</span>
              : <span className="pots-match-todo">{row.match?.checked ? `Last checked ${dayOf(row.match.checked.at)}` : 'Not checked yet'}</span>
            return <div key={row.potId} className={`pots-match-row${gap?.pence ? ' is-gap' : ''}`} role="row">
              <span role="cell" className="pots-match-name">{row.name}</span>
              <span role="cell" className="pots-match-north">{row.northPence === undefined ? '—' : `${row.expected ? 'Expected ' : ''}${pounds(row.northPence)}`}</span>
              <span role="cell"><input aria-label={`${row.name} in Monzo`} inputMode="decimal" value={text} aria-invalid={bad || undefined} onChange={event => { setTyped({ ...typed, [row.potId]: event.target.value }); setError(''); if (open?.potId === row.potId) close() }}/></span>
              <span role="cell" className="pots-match-result" aria-live="polite">{result}</span>
              {opened === 'move' && gap && <div className="pots-match-panel" role="cell">
                <p>{gap.pence < 0 ? `Move ${pounds(-gap.pence)} from ${bufferName} into ${row.name}.` : `Move ${pounds(gap.pence)} out of ${row.name} into ${bufferName}.`} Then North’s figure is right again.</p>
                <span className="pots-match-actions"><button type="button" className="primary-button" onClick={() => moved(row, gap)}>Moved</button><button type="button" className="text-button" onClick={close}>Cancel</button></span>
              </div>}
              {opened === 'why' && gap && <div className="pots-match-panel" role="cell">
                <p><strong>{row.name} is {pounds(Math.abs(gap.pence))} {gap.pence < 0 ? 'short' : 'over'}. Why?</strong></p>
                <div className="pots-match-reasons" role="group" aria-label={`Why ${row.name} is different`}>{POT_CHECK_REASONS.map(value => <button key={value} type="button" className="pots-match-reason" aria-pressed={reason === value} onClick={() => setReason(value)}>{REASON_TEXT[value]}</button>)}</div>
                {reason && <label className="pots-match-note">Note (optional)<input value={note} maxLength={140} onChange={event => setNote(event.target.value)}/></label>}
                <p className="pots-match-hint">North keeps the reason and stops asking. The pot’s figure follows Monzo from here.</p>
                <span className="pots-match-actions"><button type="button" className="primary-button" disabled={!reason} onClick={() => explain(row, gap)}>Save the reason</button><button type="button" className="text-button" onClick={close}>Cancel</button></span>
              </div>}
            </div>
          })}
        </div>)}
      </div>
      {error && <p className="input-error" role="alert">{error}</p>}
      <div className="pots-match-foot">
        <span>Blank pots keep their last check.{differing.length ? ` ${plural(differing.length, 'pot')} ${differing.length === 1 ? 'differs: top it' : 'differ: top them'} up or say why first.` : ''}</span>
        <button type="button" className="secondary-button" onClick={onClose}>Close</button>
        <button type="submit" className="primary-button">{saving.length ? `Save ${plural(saving.length, 'balance')}` : 'Done'}</button>
      </div>
    </form>
  </Sheet>
}
