import { useState, type ReactNode } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { waitingNetPence, type WaitingGroup } from '../domain/cardSorting'
import { cardTracker, type CardTransaction } from '../domain/cardTracker'
import { TransactionRow } from './SortRows'
import { pounds, waitingListText, waitingReason } from './spendingFormat'
import { useSurprises } from '../state/surprises'

/** A heading that opens its list in place: "Placed · 28". */
export function Disclosure({ id, title, open, onToggle, status, children }: { id: string; title: string; open: boolean; onToggle: () => void; status?: ReactNode; children: ReactNode }) {
  return <section className="section" aria-labelledby={id}>
    <div className="section-head">
      <h2 className="section-title" id={id}><button type="button" aria-expanded={open} onClick={onToggle}>{title}<ChevronRight className="chevron" {...contentIcon}/></button></h2>
      {status}
    </div>
    {open && children}
  </section>
}

/**
 * Waiting: rows that need an answer from someone, by who. They never hold up the sorting or the move. Copy the list gives
 * the questions to paste into a message; Go through them takes the answers one row at a time. Neither takes in a purchase
 * the other adult is keeping a surprise, and a group of nothing else has neither.
 */
export function WaitingRows({ document, groups, person, cardName, onOpen, onGoThrough, onSay }: {
  document: BudgetDocument
  groups: WaitingGroup[]
  person: string
  cardName: string
  onOpen: (id: string) => void
  onGoThrough: (group: WaitingGroup) => void
  /** Read out, for someone who can't see the button's own line. */
  onSay: (text: string) => void
}) {
  // Whether the last copy worked stays beside its button until another.
  const [copied, setCopied] = useState<{ key: string; text: string } | null>(null)
  const hidden = useSurprises()?.hidden
  const askable = (group: WaitingGroup) => hidden?.size ? group.rows.filter(row => !hidden.has(row.id)) : group.rows
  const copy = async (group: WaitingGroup, who: string) => {
    let text = `Copied the list for ${who}. Paste it into WhatsApp or Messages.`
    try { await navigator.clipboard.writeText(waitingListText(askable(group), cardName)) } catch { text = 'Couldn’t copy the list. Go through them here instead.' }
    setCopied({ key: group.key, text })
    onSay(text)
  }
  return <div className="sort-groups">{groups.map(group => {
    const on = group.on
    const who = on.kind === 'person' ? document.household.adults.find(adult => adult.id === on.personId)?.name ?? 'them' : undefined
    const label = waitingReason(document, on)
    const owed = (row: CardTransaction) => waitingNetPence(cardTracker(document), row)
    return <div key={group.key} className="sort-group">
      <h3 className="pot-group">{label}</h3>
      <ul className="txns card" aria-label={label}>{group.rows.map(row => <TransactionRow key={row.id} document={document} transaction={row} person={person} onOpen={() => onOpen(row.id)}
        why={[owed(row) === row.amountPence ? '' : `${pounds(owed(row))} after a refund`, row.waiting?.note ? `“${row.waiting.note}”` : ''].filter(Boolean).join(' · ')}/>)}</ul>
      <div className="sort-group__actions">
        {who && askable(group).length > 0 && <button type="button" className="button button--outline button--small" aria-label={`Copy the list for ${who}`} onClick={() => void copy(group, who)}>Copy the list</button>}
        {(who ? askable(group).length > 0 : askable(group).length > 1) && <button type="button" className="button button--quiet" aria-label={`Go through them: ${label}`} onClick={() => onGoThrough(group)}>Go through them</button>}
      </div>
      {copied?.key === group.key && <p className="supporting">{copied.text}</p>}
    </div>
  })}</div>
}

/** Looks right was pressed: the folded section says so where its status goes. */
export const LooksRight = () => <p className="status status--item"><Check {...contentIcon}/>Looks right</p>
