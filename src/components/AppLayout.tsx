import type { ReactNode } from 'react'
import { PlannerHeader, type PlannerHeaderProps } from './PlannerHeader'
import { useFieldAboveKeyboard } from './ui/keyboard'
import { usePageFits } from './ui/pageFits'

/** `bare`: a full-screen task with its own way out, so no navigation and no space kept for it. */
export function AppLayout({ children, navigation, bare = false }: { children: ReactNode; navigation: PlannerHeaderProps; bare?: boolean }) {
  useFieldAboveKeyboard()
  usePageFits()
  const focusContent = () => window.document.getElementById('content')?.focus()
  return <div className={`planner-app-shell${bare ? ' planner-app-shell--bare' : ''}`}>
    {/* The first stop on every screen: past the navigation to the page. */}
    <a className="skip-link" href="#content" onClick={event => { event.preventDefault(); focusContent() }}>Skip to content</a>
    {!bare && <PlannerHeader {...navigation} />}
    <main id="content" tabIndex={-1} className="planner-app-content" data-layout-contract="viewport-page">{children}</main>
  </div>
}
