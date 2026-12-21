import { TREND_LEADS } from '../state/navigation'
import { SpendingRecordView } from './SpendingRecordView'

type Props = Parameters<typeof SpendingRecordView>[0] & {
  /** Which view the link opens: a pot, a transaction or the Transactions section is the record; the plain view the trend. */
  view?: 'trend' | 'record'
}

/**
 * Spending: the month trend, or the record of its transactions, as the link says. The trend lands with its own view;
 * until then the plain view shows the record, which has no back link to a trend that isn't there.
 */
export function SpendingScreen({ view = 'record', onBack, ...props }: Props) {
  return <SpendingRecordView {...props} {...TREND_LEADS && view === 'record' && onBack ? { onBack } : {}}/>
}
