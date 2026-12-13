import type { ReactNode } from 'react'
import { PlannerHeader, type PlannerHeaderProps } from './PlannerHeader'
import { useFieldAboveKeyboard } from './ui/keyboard'

export function AppLayout({ children, navigation }: { children: ReactNode; navigation: PlannerHeaderProps }) {
  useFieldAboveKeyboard()
  const focusContent = () => window.document.getElementById('content')?.focus()
  return <div className="planner-app-shell">
    {/* The first stop on every screen: past the navigation to the page. */}
    <a className="skip-link" href="#content" onClick={event => { event.preventDefault(); focusContent() }}>Skip to content</a>
    <PlannerHeader {...navigation} />
    <main id="content" tabIndex={-1} className="planner-app-content" data-layout-contract="viewport-page">{children}</main>
  </div>
}
