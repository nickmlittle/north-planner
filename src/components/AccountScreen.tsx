import type { ComponentProps } from 'react'

/**
 * The page a signed-out or stuck person sees before the app: one card, centred, in the app's own controls. The wrapper
 * brings the shared components in; the card is the page's only content.
 */
export function AccountScreen({ children, ...props }: ComponentProps<'main'>) {
  return <div className="north-foundation"><main {...props} className="account-screen card">{children}</main></div>
}
