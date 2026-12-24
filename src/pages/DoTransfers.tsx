import { useState, type ComponentProps } from 'react'
import { liveOn, payInNeeds } from '../domain/liveOn'
import { payState } from '../domain/payConfirmation'
import { useViewerPerson } from '../state/transferPerson'
import { PayIn } from './PayIn'
import { TransfersFlow } from './TransfersFlow'

/**
 * Do my transfers. Someone who lives on a set amount says how much came in and moves the rest first, while there's any of
 * that to do or when the link asks for it (`payOf`); everyone else, and exactly the set amount, goes straight to the moves.
 */
export function DoTransfers({ payOf, ...props }: Omit<ComponentProps<typeof TransfersFlow>, 'onPayIn'> & { payOf?: string | null }) {
  const { document, month, today, joint } = props
  const device = useViewerPerson(document.household.adults.map(adult => adult.id))
  // Whose pay it is stays put while it's open, as it does for the moves.
  const [person] = useState(device)
  const mine = !joint && !!liveOn(document.budget, person, month)
  const [stage, setStage] = useState<'pay' | 'back' | 'moves'>(() => mine && (payInNeeds(document, month, person, today) || payOf === person && payState(document, month, person, today) === 'confirmed') ? 'pay' : 'moves')
  // The setting can go while this is open, on another device: there's nothing left to ask then.
  if (stage !== 'moves' && mine) return <PayIn document={document} setDocument={props.setDocument} month={month} person={person} today={today} back={stage === 'back'}
    onMoves={() => setStage('moves')} onCancel={stage === 'back' ? () => setStage('moves') : props.onClose} onClose={props.onClose}/>
  return <TransfersFlow {...props} onPayIn={mine ? () => setStage('back') : undefined}/>
}
