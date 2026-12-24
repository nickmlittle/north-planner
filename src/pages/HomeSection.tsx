import { useState, type HTMLAttributes, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight, CircleAlert, Clock } from 'lucide-react'
import { contentIcon } from '../components/ui'
import { destinationNames } from '../domain/accountNames'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { HomeSection as Section, SectionPot } from '../domain/homeSections'
import { shownPots } from '../domain/pins'
import type { PotLine } from '../domain/sectionsModel'
import { OwesLine } from './OwesLine'
import { PotEntry } from './PotEntry'
import { PotTracker } from './PotTracker'
import { StatusWhy } from './StatusWhy'
import { pounds } from './spendingFormat'

type Props = {
  section: Section
  document: BudgetDocument
  person: string
  month: string
  today: string
  stale: boolean
  onOpenPot: (potId: string) => void
  onSetOwner: () => void
  onPlan: () => void
  onMoves: () => void
  nameAccount: (accountId: string) => string
  /** What to say of a pot whose typed balance may be old. */
  staleText?: (potId: string) => string | undefined
  /** Its to-dos, where they sit under their section. */
  children?: ReactNode
  /** As one of the phone's section tabs. */
  panel?: HTMLAttributes<HTMLElement>
}

/** Whose money a part of Home is: its status, what an adult owes for the card, its pots on one card, and what there is to do. */
export function HomeSection({ section, document, person, month, today, stale, onOpenPot, onSetOwner, onPlan, onMoves, nameAccount, staleText, children, panel }: Props) {
  const ownerName = (owner: string) => owner === 'joint' ? 'Joint' : owner === person ? 'Yours' : owner === 'needs-owner' ? 'No owner' : document.household.adults.find(adult => adult.id === owner)?.name ?? 'Someone'
  /** Two pots of one name in a section say whose each is, or which account where one owner has both. */
  const titled = ({ potId, name, owner }: SectionPot) => {
    const same = section.pots.filter(other => other.name === name)
    if (same.length < 2) return name
    if (same.some(other => other.potId !== potId && other.owner === owner)) return destinationNames(document.budget, document.household.adults)({ kind: 'pot', potId })
    return `${owner === person || owner === 'needs-owner' ? ownerName(owner) : `${ownerName(owner)}’s`} ${name}`
  }
  const headingId = `home-${section.side}`
  const [expanded, setExpanded] = useState(false)
  const { shown, hidden } = shownPots(document, section.pots)
  // With nothing hidden its button goes, so the next pin starts collapsed.
  if (expanded && !hidden.length) setExpanded(false)
  const listed = expanded ? [...shown, ...hidden] : shown
  const whose = section.side === 'household' ? 'household' : section.side === person ? 'your' : `${section.title}’s`

  return <section className={'home-owner' + (section.side === 'household' ? ' home-owner--household' : ' home-owner--person')} aria-labelledby={headingId} {...panel}>
    <div className="section-head">
      <h2 className="section-title" id={headingId}>{section.title}</h2>
      {section.status && <StatusWhy status={section.status} reasons={section.reasons}/>}
    </div>
    {section.owes && <OwesLine owes={section.owes} name={section.side === person ? undefined : section.title} account={nameAccount(section.owes.accountId)} onMoves={onMoves}/>}
    {section.pots.length > 0 && <ul className="trackers card" aria-label={`${section.title} pots`}>{listed.map(row => {
      if (row.closedAt) return <ClosedEntry key={row.potId} name={titled(row)} potId={row.potId} bank={row.closedAt} onOpen={() => onOpenPot(row.potId)}/>
      if (row.kind === 'bills') return <BillEntry key={row.potId} name={titled(row)} line={row.line} old={staleText?.(row.potId)} onOpen={() => onOpenPot(row.potId)}/>
      const { pot } = row
      // A pot waiting on its month says so instead of its plan.
      const meta = pot.figure.kind === 'overlap' ? undefined : [`of ${pounds(pot.plannedPence).replace(/\.00$/, '')}`, row.pace].filter(Boolean).join(' · ')
      return <PotEntry key={row.potId} pot={{ ...pot, name: titled(row) }} stale={stale} owner={row.owner === 'needs-owner' ? undefined : ownerName(row.owner)} month={month} today={today} onOpen={onOpenPot} dialog brief meta={meta} old={staleText?.(row.potId)}/>
    })}
      {hidden.length > 0 && <li><button type="button" className="home-more" aria-expanded={expanded} data-hides={hidden.map(row => row.potId).join(' ')} onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Show pinned only' : `All ${whose} pots · ${hidden.length} more`}<ChevronDown className="chevron" {...contentIcon}/>
      </button></li>}
    </ul>}
    {section.note && <p className="section-note note">{section.note}</p>}
    {section.unowned && <button type="button" className="button button--quiet home-owner__action" onClick={onSetOwner}>Set owner</button>}
    {section.planLink && <button type="button" className="button button--quiet home-owner__action" onClick={onPlan}>{section.planLink}<ChevronRight className="chevron" {...contentIcon}/></button>}
    {children}
  </section>
}

/** A linked pot closed at the bank: it holds nothing, whatever its month was heading for. */
function ClosedEntry({ name, potId, bank, onOpen }: { name: string; potId: string; bank: string; onOpen: () => void }) {
  const figure = pounds(0), meta = `Closed at ${bank}`
  return <li data-pot={potId}><PotTracker dialog name={name} icon={<CircleAlert {...contentIcon}/>} figure={figure} meta={meta} label={['Open ' + name, figure, meta].join(', ')} onOpen={onOpen}/></li>
}

/** A pot that holds money for bills: covered, short, or what it has spare when nothing is due before payday. */
function BillEntry({ name, line, old, onOpen }: { name: string; line: PotLine; /** Its balance may be: said in place of having nothing due, or under what is. */ old?: string; onOpen: () => void }) {
  const { spare, billsDue = 0 } = line.answer
  const due = `${pounds(billsDue)} due before payday`
  const [icon, figure, said] = spare === undefined ? [<Clock key="icon" {...contentIcon}/>, 'Not checked', billsDue ? due : 'Add its balance']
    : spare < 0 ? [<CircleAlert key="icon" {...contentIcon}/>, `${pounds(-spare)} short`, due]
    : billsDue ? [<Check key="icon" {...contentIcon}/>, 'Covered', `${pounds(spare)} spare · ${pounds(billsDue)} still due`]
    : [undefined, `${pounds(spare)} spare`, 'Nothing due before payday’s moves']
  const known = spare !== undefined && old, meta = known && !billsDue ? known : said, note = known && billsDue ? known : undefined
  return <li data-pot={line.potId}><PotTracker dialog name={name} icon={icon} figure={figure} meta={meta} note={note} label={['Open ' + name, figure, meta, note].filter(Boolean).join(', ')} onOpen={onOpen}/></li>
}
