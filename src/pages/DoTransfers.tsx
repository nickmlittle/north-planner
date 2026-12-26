import { useState, type ComponentProps } from 'react'
import { liveOn, payInNeeds } from '../domain/liveOn'
import { payState } from '../domain/payConfirmation'
import { nextPaydayBegan } from '../domain/sectionsModel'
import { transfersEnd } from '../domain/transfersRun'
import { useViewerPerson } from '../state/transferPerson'
import { useMovesMoney } from '../state/usePaydayMoves'
import { PaydayMoves } from './PaydayMoves'
import { PayIn } from './PayIn'
import { TransfersFlow } from './TransfersFlow'

/**
 * Do my transfers. Someone who lives on a set amount says how much came in and moves the rest first, while there's any of
 * that to do or when the link asks for it (`payOf`); everyone else, and exactly the set amount, goes straight to the moves.
 * With moving money on, once that's said, every move is on one screen (`PaydayMoves`) until the month is funded.
 */
export function DoTransfers({ payOf, ...props }: Omit<ComponentProps<typeof TransfersFlow>, 'onPayIn'> & { payOf?: string | null }) {
  const { document, month, today, joint } = props
  const device = useViewerPerson(document.household.adults.map(adult => adult.id))
  // Whose pay it is stays put while it's open, as it does for the moves.
  const [person] = useState(device)
  const mine = !joint && !!liveOn(document.budget, person, month)
  const [stage, setStage] = useState<'pay' | 'back' | 'moves'>(() => mine && (payInNeeds(document, month, person, today) || payOf === person && payState(document, month, person, today) === 'confirmed') ? 'pay' : 'moves')
  const end = transfersEnd(document, month, person, today), movesMoney = useMovesMoney(person)
  // Open for the rest of the day it opened, unless the next payday begins: making the last move not made before can put the month behind while another still needs more.
  const [openedOn] = useState(end.behind ? undefined : today)
  const isNorths = movesMoney && !end.funded && (!end.behind || openedOn === today && !nextPaydayBegan(document, month, today)), hasSaid = document.payConfirmations?.[month]?.[person]?.amountPence !== undefined
  const asks = isNorths && !!liveOn(document.budget, person, month) && (stage === 'back' || payInNeeds(document, month, person, today) === 'amount')
  if (asks) return <PayIn key="asks" asks document={document} setDocument={props.setDocument} month={month} person={person} today={today} onMoves={() => setStage('moves')} onCancel={() => setStage('moves')} onClose={props.onClose}/>
  if (isNorths && (payState(document, month, person, today) === 'confirmed' || end.joint === 'ready')) return <PaydayMoves document={document} setDocument={props.setDocument} month={month} today={today} person={person} onPayday={props.onPayday} onClose={props.onClose} {...hasSaid && liveOn(document.budget, person, month) ? { onPayIn: () => setStage('back') } : {}}/>
  // The setting can go while this is open, on another device: there's nothing left to ask then.
  if (stage !== 'moves' && mine && !movesMoney) return <PayIn document={document} setDocument={props.setDocument} month={month} person={person} today={today} back={stage === 'back'}
    onMoves={() => setStage('moves')} onCancel={stage === 'back' ? () => setStage('moves') : props.onClose} onClose={props.onClose}/>
  return <TransfersFlow {...props} onPayIn={mine ? () => setStage('back') : undefined}/>
}
