import type { ReactNode } from 'react'
import { Check, CircleAlert, Clock } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { SectionStatus } from '../domain/homeSections'

/** Each section status's word, tone and icon, the same wherever it shows. */
export const STATUS = {
  attention: ['Needs attention', 'status--attention', CircleAlert],
  stale: ['Not up to date', 'status--incomplete', Clock],
  unchecked: ['Needs a balance', 'status--incomplete', Clock],
  'on-track': ['On track', '', Check],
} as const

/** A section's name in a row of section tabs: its status word in the name, and its icon when it asks for a look. */
export function statusTab(status: SectionStatus | undefined): { status?: string; mark?: ReactNode } {
  if (!status) return {}
  const [word, tone, Icon] = STATUS[status]
  return { status: word, mark: status === 'on-track' ? undefined : <span className={`section-tab-mark ${tone}`} aria-hidden="true"><Icon {...contentIcon}/></span> }
}
