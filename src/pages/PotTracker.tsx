import type { CSSProperties, ReactNode } from 'react'
import { useCounted } from '../components/ui/motion'

/** A pot's bar, as shares of its plan (0 to 1): what's left, what rows still to place would take, and the even pace. */
export type PotBar = { left: number; taking?: number; pace?: number }

const percent = (share: number) => `${Math.round(Math.max(0, Math.min(1, share)) * 1000) / 10}%`

/**
 * One pot as a tracker: its name and figure, its bar, and one supporting line. The whole row is a button, so `label`
 * says everything the bar draws. Without a bar it's a status: the name, the figure and the line.
 */
export function PotTracker({ name, icon, figure, bar, meta, note, label, pressed, dialog, onOpen }: {
  name: string
  /** A status figure leads with its icon. */
  icon?: ReactNode
  figure: string
  bar?: PotBar
  meta: string
  note?: string
  label: string
  /** On Spending a pot filters the record: whether it's the chosen one. */
  pressed?: boolean
  /** The row opens a panel over the page. */
  dialog?: boolean
  onOpen: () => void
}) {
  const counted = useCounted(figure)
  return <button type="button" className={`tracker figure-row${bar ? '' : ' tracker--status'}`} onClick={onOpen} aria-label={label} aria-pressed={pressed} aria-haspopup={dialog ? 'dialog' : undefined}>
    <span className="tracker__name">{name}</span>
    <span className={'tracker__figure' + (icon ? ' status status--item' : '')}>{icon}{counted}</span>
    {bar && <span className="tracker__bar" aria-hidden="true" style={{ '--value': percent(bar.left), '--suggested': percent(bar.taking ?? 0), '--pace': percent(bar.pace ?? 0) } as CSSProperties}>
      <span className="tracker__fill"/>{!!bar.taking && <span className="tracker__ghost"/>}{bar.pace !== undefined && <span className="tracker__pace"/>}
    </span>}
    <span className="tracker__meta supporting">{meta}</span>
    {note && <span className="tracker__note note">{note}</span>}
  </button>
}
