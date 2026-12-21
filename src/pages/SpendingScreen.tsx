import { cardTracker, localDate } from '../domain/cardTracker'
import { SpendingRecordView } from './SpendingRecordView'
import { SpendingTrend, type RecordGroup } from './SpendingTrend'
import type { AppTarget } from '../state/targets'

type Props = Parameters<typeof SpendingRecordView>[0] & {
  /** Which view the link opens: a pot, a transaction or the Transactions section is the record; the plain view the trend. */
  view?: 'trend' | 'record'
  /** The record with no pot, and which of its groups it opens to: the trend's Transactions links. */
  onOpenRecord?: (group?: RecordGroup) => void
  /** Where the pot panel's Check balance goes. */
  onOpenTarget?: (target: AppTarget) => void
}

/**
 * Spending: the month trend, or the record of its transactions, as the link says. Until a card has been set up and a
 * file uploaded there is no trend to draw: the record's own empty states ask for them.
 */
export function SpendingScreen({ view = 'record', onBack, onOpenTarget, onOpenRecord, ...props }: Props) {
  const tracker = cardTracker(props.document)
  const trending = view === 'trend' && !!tracker.cards[0] && tracker.transactions.length > 0
  if (!trending) return <SpendingRecordView {...props} {...view === 'record' && onBack ? { onBack } : {}}/>
  const { document, setDocument, month, onMonthChange, onOpenPot, onSort, onOpenCardSettings, onOpenRules, today = localDate() } = props
  return <SpendingTrend document={document} setDocument={setDocument} month={month} onMonthChange={onMonthChange} today={today}
    onOpenPot={(potId, at) => onOpenPot(potId, at)} onOpenRecord={group => onOpenRecord ? onOpenRecord(group) : onOpenPot(null, month)}
    onSort={onSort} {...onOpenTarget ? { onOpenTarget } : {}} {...onOpenCardSettings ? { onOpenCardSettings } : {}} {...onOpenRules ? { onOpenRules } : {}}/>
}
