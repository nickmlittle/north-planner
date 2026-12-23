import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { ChevronRight, FileText } from 'lucide-react'
import { contentIcon, PageLayout, TrendChart, trendEndTexts, useMobilePresentation } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import { destinationNames } from '../domain/accountNames'
import type { BudgetDocument } from '../domain/budgetDocument'
import { payments } from '../domain/cardRefunds'
import { allTransactions } from '../domain/cardSorting'
import { cardTracker, localDate, monthOf } from '../domain/cardTracker'
import { expectingBack } from '../domain/expectingBack'
import { homeFocus, list } from '../domain/homeFocus'
import { holdsMore, homeSections } from '../domain/homeSections'
import { householdState } from '../domain/householdState'
import { potDetail } from '../domain/potDetail'
import { recordMonths } from '../domain/spendingRecord'
import { monthToSort, recordedDay, sideTrend, type PotTrend } from '../domain/spendingTrend'
import { formatGBP } from '../formatting/money'
import { longDay, longDayDate } from '../formatting/date'
import { formatMonth, monthName } from '../formatting/month'
import { fixedCostsLine, potLine, savingsLine, sectionSentence, stillToSort } from '../formatting/trendWords'
import { useViewerPerson } from '../state/transferPerson'
import { BudgetOptionsMenu } from './BudgetOptionsMenu'
import { shortAccountLabels } from './budgetLabels'
import { destinationNamer } from './cardLabels'
import { ManualEntrySheet } from './ManualEntrySheet'
import { PotSheet } from './PotSheet'
import { StatusMark, StatusWhy } from './StatusWhy'
import { statusTab } from './sectionStatus'
import { spendingBasis } from './spendingFormat'
import { trendChartProps } from './trendChartProps'
import { UploadSheet } from './UploadSheet'
import './SpendingTrend.css'

/** The groups of the record the Transactions links open straight to. */
export type RecordGroup = 'returns' | 'payments'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** The month shown: the calendar month unless the menu chose another. */
  month: string
  onMonthChange: (month: string) => void
  /** The record, filtered to a pot for the month. */
  onOpenPot: (potId: string, month: string) => void
  /** The record with no pot, and which of its groups to open to. */
  onOpenRecord: (group?: RecordGroup) => void
  /** The Sort page, which is also where Upload's sorting starts. */
  onSort: () => void
  onOpenCardSettings?: () => void
  onOpenRules?: () => void
  /** Today, for pace; tests pass a fixed one. */
  today?: string
}

/** A plan as it is set: £300, or £325.47 with its pence, as Home's trackers show it. */
const planPounds = (pence: number) => formatGBP(pence / 100).replace(/\.00$/, '')

/**
 * Spending as the month's trend: for each side (Household, Yours) its status, a sentence, a running-total chart and its
 * pots, then quiet ways into the record. The figures all come from `sideTrend`; this only words and draws them.
 */
export function SpendingTrend({ document, setDocument, month, onMonthChange, onOpenPot, onOpenRecord, onSort, onOpenCardSettings = () => {}, onOpenRules = () => {}, today = localDate() }: Props) {
  const mobile = useMobilePresentation()
  const { show: showToast, toast } = useToast()
  const tracker = cardTracker(document)
  const card = tracker.cards[0]
  const person = useViewerPerson(document.household.adults.map(adult => adult.id))
  const [sheet, setSheet] = useState<'upload' | 'manual' | null>(null)
  const [openPotId, setOpenPotId] = useState<string | null>(null)

  // What the page works out from the document: kept while only a sheet or a toast changes.
  const { state, recorded, sections, toSort } = useMemo(() => {
    const accounts = shortAccountLabels(document.budget.accounts, document.household.adults)
    const naming = { nameDestination: destinationNamer(document), nameAccount: (id: string) => accounts.get(id) ?? 'Account' }
    const state = householdState(document, today, person, naming)
    const focus = homeFocus(state, document, today, person)
    const sections = homeSections(state, document, focus, today, person).filter(holdsMore).flatMap(section => {
      const trend = sideTrend(document, section.side, month, today)
      return trend.pots.length ? [{ section, trend }] : []
    })
    return { state, recorded: recordedDay(document, today), sections, toSort: monthToSort(document, month, today) }
  }, [document, month, today, person])
  const label = monthName(month)
  const potName = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'Pot'
  const nameFull = destinationNames(document.budget, document.household.adults)

  const task = state.tasks.find(item => item.kind === 'card-loop')
  const inMonth = allTransactions(tracker).filter(row => monthOf(row.date) === month).length
  const returns = month === monthOf(today) ? expectingBack(tracker, today).length : 0
  const paid = payments(tracker).filter(row => monthOf(row.date) === month).length

  /** There is something in the record to open: the month's transactions, a task, a return or a payment. */
  const record = !!task || inMonth > 0 || returns > 0 || paid > 0
  const months = recordMonths(tracker, month, today)
  const header = {
    titleText: 'Spending', titlePrefix: 'Spending, ', monthLabel: formatMonth(month), titleInDate: true, date: longDayDate(today), basis: spendingBasis(recorded),
    // The door to the month's transactions, on every width: the quiet line ends with it.
    ...record ? { basisLink: { label: inMonth > 0 ? `${inMonth} ${inMonth === 1 ? 'transaction' : 'transactions'}` : 'Transactions', onClick: () => onOpenRecord(), short: recorded ? `Recorded to ${longDay(recorded)}` : 'Nothing recorded yet' } } : {},
    // On a phone the header sits outside the page, so the title carries the foundation's styles itself.
    title: <div className="north-foundation"><BudgetOptionsMenu label="Month" heading={{ id: 'spending-month', text: label }} options={months.map(value => ({ label: formatMonth(value), current: value === month, onSelect: () => { if (value !== month) onMonthChange(value) } }))}/></div>,
    actions: card && <button type="button" className="button button--outline" onClick={() => setSheet('upload')}><FileText {...contentIcon}/>Upload</button>,
    menu: card && <BudgetOptionsMenu label="More Spending options" options={[
      ...mobile ? [{ label: 'Upload', onSelect: () => setSheet('upload') }] : [],
      { label: 'Add a transaction', onSelect: () => setSheet('manual') }, { label: 'Sorting rules', onSelect: onOpenRules }, { label: 'Card settings', onSelect: onOpenCardSettings },
    ]}/>,
  }

  const shownPot = !!openPotId && !!potDetail(document, openPotId, today, month)
  // A section's one pot says what its sentence and chart already say, so its row keeps only its name and figure.
  const potRow = (potId: string, name: string, trend: PotTrend, props: ReturnType<typeof trendChartProps>, alone: boolean) => {
    const line = alone ? '' : potLine(trend)
    const figure = formatGBP(trend.spentPence / 100)
    const plan = trend.plannedPence > 0 ? `of ${planPounds(trend.plannedPence)}` : ''
    return <li key={potId} data-pot={potId}>
      <button type="button" className="trend-pot" aria-haspopup="dialog" aria-label={[name, [figure, plan].filter(Boolean).join(' '), line].filter(Boolean).join(', ')} onClick={() => setOpenPotId(potId)}>
        <span className="trend-pot__name">{name}</span>
        <span className="trend-pot__figure">{figure}{plan && <span className="muted"> {plan}</span>}</span>
        {!alone && <span className="trend-pot__line">{line}</span>}
        {!alone && <span className="trend-pot__mini"><TrendChart size="mini" {...props} label=""/></span>}
      </button>
    </li>
  }

  // Phones show one section at a time: Household and Yours (or each adult). The transactions open from the quiet line
  // under the date, on whichever section shows.
  const trendTabs = { label: 'Spending sections', tabs: [
    ...sections.map(({ section, trend }) => ({ id: section.side, label: section.title, ...statusTab(trend.status) })),
  ] }

  // Every section's chart shares one label gutter, so plots side by side end together.
  const charts = sections.map(({ section, trend }) => trendChartProps(trend, section.title, month))
  const alignWith = charts.flatMap(trendEndTexts)

  return <>
    <PageLayout className="spending-trend north-foundation" bodyClassName="trend-body" header={header} sections={trendTabs}>{({ panel, phone }) => <>
        <div className="trend-sections">{sections.map(({ section, trend }, index) => {
          const id = `spending-${section.side}`
          const heavyId = trend.heavyPotIds[0]
          const heavy = heavyId ? trend.pots.find(row => row.potId === heavyId) : undefined
          const sentence = sectionSentence(trend, { month: label, name: section.title, ...card ? { card: card.name } : {}, ...recorded ? { recorded: longDay(recorded) } : {}, ...heavy ? { heavyPot: { name: potName(heavy.potId), trend: heavy.trend } } : {}, ...trend.unplanned.potIds.length ? { unplanned: list(trend.unplanned.potIds.map(potName)) } : {} })
          const fixed = fixedCostsLine(trend.fixedCosts)
          // A phone's chart says the sentence's figures, so the status line keeps what's spent and the status says the rest when pressed.
          const brief = phone && 'role' in panel(section.side) && !!trend.status && trend.runningPence.length > 0
          // Two pots of one name in a section say which account each is in.
          const titled = (potId: string) => trend.pots.filter(row => potName(row.potId) === potName(potId)).length > 1 ? nameFull({ kind: 'pot', potId }) : potName(potId)
          return <section key={section.side} className={`trend-section${section.side === 'household' ? ' trend-section--household' : ''}`} aria-labelledby={id} {...panel(section.side)}>
            <div className="section-head">
              <h2 className="section-title" id={id}>{section.title}</h2>
              {trend.status && (brief ? <StatusWhy status={trend.status} reasons={[sentence]}/> : <StatusMark status={trend.status}/>)}
              {brief && <p className="trend-sofar">{formatGBP(trend.spentPence / 100)}<span className="muted"> {trend.ended ? 'spent' : 'so far'}</span></p>}
            </div>
            {!brief && <p className="trend-sentence">{sentence}</p>}
            <div className="trend-chartbox"><TrendChart size="section" {...charts[index]!} alignWith={alignWith}/></div>
            <div className="trend-detail">
              <ul className="trend-pots card" aria-label={`${section.title} pots`}>
                {trend.pots.map(row => potRow(row.potId, titled(row.potId), row.trend, trendChartProps(row.trend, titled(row.potId), month), trend.pots.length === 1))}
              </ul>
              {fixed && <p className="trend-other supporting">{fixed}</p>}
              {trend.savingsSpent.map(row => <p key={row.potId} className="trend-other supporting">{savingsLine(potName(row.potId), row.pence)}</p>)}
            </div>
          </section>
        })}</div>
        {record && !phone && <section className="trend-record" aria-labelledby="spending-transactions">
          <h2 className="quiet-heading" id="spending-transactions">Transactions</h2>
          {task && <button type="button" className="task-link" onClick={onSort}>
            <span className="task-text"><span className="task-title">{task.title}</span><span className="task-meta supporting">{toSort > 0 ? stillToSort(month, toSort) : task.meta}</span></span>
            <ChevronRight className="chevron" {...contentIcon}/>
          </button>}
          {inMonth > 0 && <button type="button" className="task-link trend-link" onClick={() => onOpenRecord()}>All {inMonth} {label} transactions<ChevronRight className="chevron" {...contentIcon}/></button>}
          {returns > 0 && <button type="button" className="task-link trend-link" onClick={() => onOpenRecord('returns')}>Expecting back · {returns}<ChevronRight className="chevron" {...contentIcon}/></button>}
          {paid > 0 && <button type="button" className="task-link trend-link" onClick={() => onOpenRecord('payments')}>Payments to {card?.name ?? 'the card'} · {paid}<ChevronRight className="chevron" {...contentIcon}/></button>}
        </section>}
    </>}</PageLayout>
    {toast}
    {shownPot && openPotId && <PotSheet key={openPotId} placement="sheet" document={document} setDocument={setDocument} potId={openPotId} month={month} today={today}
      staleThrough={state.spending?.fresh.stale ? state.spending.fresh.through : undefined} onClose={() => setOpenPotId(null)}
      linkLabel={`All ${potName(openPotId)} transactions`} onTransactions={() => { const potId = openPotId; setOpenPotId(null); onOpenPot(potId, month) }}
      onToast={(text, undo) => showToast(text, undo && { label: 'Undo', onClick: undo })}/>}
    {sheet === 'upload' && <UploadSheet document={document} setDocument={setDocument} onClose={() => setSheet(null)} onSort={() => { setSheet(null); onSort() }}/>}
    {sheet === 'manual' && <ManualEntrySheet document={document} setDocument={setDocument} today={today} onClose={() => setSheet(null)} onAdded={description => { setSheet(null); showToast(`Added ${description}`) }}/>}
  </>
}
