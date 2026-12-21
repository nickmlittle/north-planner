import type { SpendingPot } from '../domain/householdState'
import { pounds } from './spendingFormat'

/** Home's pot figure: "£109.60 left", "£12.83 over", or on the overlap the new month's plan, "£420.00". */
export const figureText = (pot: Pick<SpendingPot, 'figure'>) => pot.figure.kind === 'over' ? `${pounds(pot.figure.pence)} over` : pot.figure.kind === 'overlap' ? pounds(pot.figure.pence) : `${pounds(pot.figure.pence)} left`
