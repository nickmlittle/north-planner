import type { ReactNode } from 'react'
import { ModalDialog } from './ModalDialog'

/** Replaces window.confirm: what happens is the body, and focus starts on the safe choice. */
export function ConfirmDialog({ title, children, confirmLabel, cancelLabel = 'Cancel', onConfirm, onCancel, returnFocusTo }: {
  title: string
  children: ReactNode
  confirmLabel: string
  cancelLabel?: string
  onConfirm: () => void
  onCancel: () => void
  returnFocusTo?: () => HTMLElement | null | undefined
}) {
  return <ModalDialog title={title} onClose={onCancel} className="north-foundation confirm-dialog" returnFocusTo={returnFocusTo} footer={<>
    <button type="button" className="button button--quiet" data-autofocus onClick={onCancel}>{cancelLabel}</button>
    <button type="button" className="button button--primary" onClick={onConfirm}>{confirmLabel}</button>
  </>}>
    <div className="confirm-dialog-body">{children}</div>
  </ModalDialog>
}
