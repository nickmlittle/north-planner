import type { ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import { contentIcon } from './contentIcon'

/**
 * What's wrong with a field and what to do, under it: the alert icon in ochre and the message. Pass `id` for the field's
 * `aria-describedby`, or `alert` when the message isn't tied to one field. Styled by the foundation, with the field's border.
 */
export function FieldError({ id, alert = false, children }: { id?: string; alert?: boolean; children: ReactNode }) {
  return <span id={id} className="field-error" role={alert ? 'alert' : undefined}><CircleAlert {...contentIcon}/><span><span className="visually-hidden">Error:</span>{' '}{children}</span></span>
}
