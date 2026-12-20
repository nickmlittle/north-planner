import { useEffect, type ComponentProps } from 'react'

/**
 * The page a signed-out or stuck person sees before the app: one card, centred, in the app's own controls. The wrapper
 * brings the shared components in; the card is the page's only content.
 */
export function AccountScreen({ children, ...props }: ComponentProps<'main'>) {
  // A page title can name things from a budget. This runs after that budget's screens have gone.
  useEffect(() => { window.document.title = 'North' }, [])
  return <div className="north-foundation"><main {...props} className="account-screen card">{children}</main></div>
}
