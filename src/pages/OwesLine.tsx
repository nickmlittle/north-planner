import type { ReactNode } from 'react'
import { Check, ChevronRight, Clock } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { Owes } from '../domain/owes'
import { plural, pounds } from './spendingFormat'

type Props = {
  owes: Owes
  /** Whose it is; undefined for you. */
  name?: string
  /** The Amex pot's account, as Moves names it. */
  account: string
  onMoves: () => void
}

const short = (pence: number) => pounds(pence).replace(/\.00$/, '')

/** What an adult still has to send for the card, under their section's heading. An amount opens Moves; the rest only says so. */
export function OwesLine({ owes: { sendPence, backPence, unsorted, soFar, card }, name, account, onMoves }: Props) {
  const who = name ?? 'you'
  const words = (Icon: typeof Clock, text: ReactNode) => <span className="home-owes__text"><Icon {...contentIcon}/><span>{text}</span></span>
  if (sendPence || backPence) return <button type="button" className="home-owes" onClick={onMoves}>
    {words(Clock, sendPence ? <><strong>{short(sendPence)} to send</strong> to {account} for {name ? `${name}’s` : 'your'} {card} spending</>
      : <><strong>{short(backPence)} to come back</strong> to {who} from {account}</>)}
    <ChevronRight className="chevron" {...contentIcon}/>
  </button>
  return <p className="home-owes">{soFar
    ? words(Clock, <><strong>Nothing needed so far</strong>{unsorted > 0 && <>{' '}<span className="supporting">{plural(unsorted, `${card} row`)} {unsorted === 1 ? 'is' : 'are'} still to be sorted</span></>}</>)
    : words(Check, <><strong>Nothing needed from {who}</strong> for {card} spending</>)}</p>
}
