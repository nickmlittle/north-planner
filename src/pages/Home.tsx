import { ChevronRight } from 'lucide-react'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { EmptyState, ListRow, PageHeader, StatStrip, StatTile, StatusChip, useMobilePresentation } from '../components/ui'
import { Sheet } from '../components/ui/Sheet'
import { useToast } from '../components/ui/useToast'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate, monthOf } from '../domain/cardTracker'
import { markSummarySeen } from '../domain/monthSummary'
import { transactionsWaiting, waitingKey } from '../domain/cardSorting'
import { startGoThrough, type GoThrough } from '../domain/goThrough'
import { homeInbox, type AppHomeTarget, type HomeTarget, type Upcoming } from '../domain/homeInbox'
import { householdState, type HouseholdTask } from '../domain/householdState'
import { resolveBudget } from '../domain/monthlyBudget'
import { answerRenewal, undoRenewalAnswer } from '../domain/recurringBills'
import { weekday } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import { shortAccountLabels } from './budgetLabels'
import { canAskAfford } from './affordText'
import { AffordSheet } from './AffordSheet'
import { destinationNamer } from './cardLabels'
import { GoThroughSheet } from './GoThroughSheet'
import { MonthSummaryCard } from './MonthSummaryCard'
import { RenewalSheet } from './RenewalSheet'
import { HomeStatus } from './HomeStatus'
import './Home.css'

type Props = {
  document: BudgetDocument
  /** Answering a renewal (Same price, Save new price) edits the document. */
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** The month Home summarises: this month, unless a link says otherwise. */
  month: string
  /** Every row and figure opens somewhere: Plan, Month (a pot, Close), Spending (a statement, To sort) or Settings. */
  onOpen: (target: AppHomeTarget) => void
  /** Today; tests pass a fixed one. */
  today?: string
}

const monthName = (month: string) => formatMonth(month).split(' ')[0]!
/** "Wednesday 11 November". */
const longDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

/** A card on Home (D14): a Tracked pot or the Amex bill. The whole card opens its page. */
function HomeCard({ name, value, status, week, tone, toCheck, label, onOpen }: { name: string; value: string; status?: string; week?: string; tone?: 'warning' | 'critical'; toCheck?: number; label: string; onOpen: () => void }) {
  return <li><button type="button" className={`home-card${tone ? ` is-${tone}` : ''}`} onClick={onOpen} aria-label={label}>
    <span className="home-card-name">{name}</span><span className="home-card-value">{value}</span>
    {status && <span className="home-card-status">{status}</span>}
    {week && <span className="home-card-week">{week}</span>}
    {toCheck ? <span className="home-card-check"><StatusChip tone="warning">Includes {toCheck} to check</StatusChip></span> : null}
  </button></li>
}

/** Coming up (audit 9, D8): its own sheet from the header. The next 45 days by date. */
function ComingUpSheet({ comingUp, onOpen, onClose }: { comingUp: Upcoming[]; onOpen: (target: HomeTarget) => void; onClose: () => void }) {
  return <Sheet title="Coming up" size="lg" onClose={onClose} dismissOnScrim>
    <div className="home-sheet">
      {comingUp.length ? <ul className="home-list home-coming" aria-label="Coming up">{comingUp.map(row => <li key={row.key}>
        <ListRow icon={<span className="home-date"><span>{weekday(row.date)}</span> {Number(row.date.slice(8))}</span>} title={row.title} meta={row.meta} chevron={!!row.target} {...row.target ? { onOpen: () => onOpen(row.target!) } : {}}/>
      </li>)}</ul> : <EmptyState title="Nothing in the next 45 days"/>}
    </div>
  </Sheet>
}

/**
 * Home (audit 9): the household's status and its tasks first (`householdState`), then, until PRs 4 and 5 replace them,
 * the month summary after a close, a card per Tracked pot and the Amex bill, Can we afford… and the Bills, Saving and
 * Plan strip. Coming up is its own sheet from the header.
 */
export function Home({ document, setDocument, month, onOpen: onOpenElsewhere, today = localDate() }: Props) {
  const [renewal, setRenewal] = useState<{ itemId: string; date: string }>()
  // Go through them (W12): a waiting group's rows over Home, so it ends back here.
  const [going, setGoing] = useState<GoThrough | null>(null)
  const { show: showToast, toast } = useToast()
  const onOpen = (target: HomeTarget) => {
    if (target.view === 'renewal') setRenewal({ itemId: target.itemId, date: target.date })
    else if (target.view === 'go-through') { const group = transactionsWaiting(document).find(row => row.key === waitingKey(target.on)); if (group) setGoing(startGoThrough(group)) }
    else onOpenElsewhere(target)
  }
  const answered = (text: string, undo: (current: BudgetDocument) => BudgetDocument) => showToast(text, { label: 'Undo', onClick: () => setDocument(undo) })
  /** A renewal's Same price, in place: answers it without opening the sheet, with Undo. */
  const samePrice = (task: HouseholdTask) => {
    if (task.target.view !== 'renewal') return
    const { itemId, date } = task.target
    setDocument(current => answerRenewal(current, itemId, date))
    answered(`${resolveBudget(document.budget, date.slice(0, 7)).items.find(item => item.id === itemId)?.name ?? 'Renewal'}: same price`, undoRenewalAnswer(document, itemId, date))
  }
  const [comingUpOpen, setComingUpOpen] = useState(false)
  const [afford, setAfford] = useState(false)
  const names = shortAccountLabels(document.budget.accounts, document.household.adults)
  const naming = { nameDestination: destinationNamer(document), nameAccount: (id: string) => names.get(id) ?? 'Account' }
  // Whose Home this is comes in PR 6 (north.transferPerson); until then a shared device: every chip is a name.
  const person = 'both'
  const state = householdState(document, today, person, naming)
  const inbox = homeInbox(document, { month, today, ...naming })
  const { strip, comingUp, pots, bills, saving } = inbox
  const name = monthName(month)
  const mobile = useMobilePresentation()
  const comingUpButton = <button type="button" className="text-button home-coming-up" onClick={() => setComingUpOpen(true)}>Coming up<ChevronRight aria-hidden="true"/></button>
  const nameOf = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  return <div className="page-frame home-page">
    {/* Coming up: at the right on desktop; on phones under the date, clear of the header's search and account. */}
    <PageHeader titleText="Home" titlePrefix="Home, " title={name} context={mobile ? <><span>{longDate(today)}</span>{comingUpButton}</> : longDate(today)} {...mobile ? {} : { actions: comingUpButton }}/>
    <HomeStatus state={state} person={person} nameOf={nameOf} onOpen={onOpen} onSamePrice={samePrice}/>
    {inbox.summary && <MonthSummaryCard document={document} summary={inbox.summary} onSeen={() => setDocument(current => markSummarySeen(current, inbox.summary!.month, new Date()))} onOpenMonth={() => onOpen({ view: 'month', month: inbox.summary!.month })} onOpenPot={potId => onOpen({ view: 'month', month: inbox.summary!.month, potId })}/>}
    {(pots.length > 0 || strip.card) && <ul className="home-cards" aria-label={`${name}’s pots and the bill`}>
      {pots.map(pot => <HomeCard key={pot.key} name={pot.name} value={pot.value} status={pot.status} week={pot.week} tone={pot.tone} toCheck={pot.toCheck} label={`Open ${pot.name}${pot.toCheck ? `, includes ${pot.toCheck} to check` : ''}`} onOpen={() => onOpen(pot.target)}/>)}
      {strip.card && <HomeCard name={strip.card.name} value={strip.card.value} status={[strip.card.sub, strip.card.detail].filter(Boolean).join(' · ')} label={`Open ${strip.card.name}`} onOpen={() => onOpen({ view: 'spending', section: 'sort' })}/>}
    </ul>}
    {month === monthOf(today) && canAskAfford(document, today) && <p className="home-afford"><button type="button" className="secondary-button" onClick={() => setAfford(true)}>Can we afford…</button></p>}
    <StatStrip label={`${name} at a glance`}>
      {bills && <StatTile label={bills.label} value={<>{bills.value} <small className="home-tile-sub">{bills.sub}</small></>} detail={bills.detail} onOpen={() => onOpen(bills.target)} openLabel="Open Bills"/>}
      {saving && <StatTile label={saving.label} value={<>{saving.value} <small className="home-tile-sub">{saving.sub}</small></>} detail={saving.detail} onOpen={() => onOpen(saving.target)} openLabel="Open Saving"/>}
      <StatTile label="Plan" value={strip.plan.value} detail={strip.plan.detail} tone={strip.plan.tone ?? 'neutral'} onOpen={() => onOpen({ view: 'plan' })} openLabel="Open Plan"/>
    </StatStrip>
    {toast}
    {afford && <AffordSheet document={document} today={today} onClose={() => setAfford(false)}/>}
    {comingUpOpen && <ComingUpSheet comingUp={comingUp} onClose={() => setComingUpOpen(false)} onOpen={target => { setComingUpOpen(false); onOpen(target) }}/>}
    {going && <GoThroughSheet document={document} setDocument={setDocument} start={going} today={today} onEnd={text => { setGoing(null); if (text) showToast(text) }}/>}
    {renewal && <RenewalSheet document={document} setDocument={setDocument} itemId={renewal.itemId} date={renewal.date} today={today} onClose={() => setRenewal(undefined)}
      onAnswered={(text, undo) => { setRenewal(undefined); answered(text, undo) }}
      onEditItem={(itemId, itemMonth) => { setRenewal(undefined); onOpenElsewhere({ view: 'plan', editItemId: itemId, month: itemMonth }) }}/>}
  </div>
}
