import { useLayoutEffect, type ComponentProps, type HTMLAttributes, type MouseEventHandler, type ReactNode, type Ref } from 'react'
import { ChevronRight } from 'lucide-react'
import { contentIcon } from './contentIcon'
import { PageHeader } from './PageHeader'
import { useSectionTabs, type SectionTab } from './SectionTabs'
import { usePhoneLayout } from './usePhoneLayout'
import { usePinnedRows } from './pinnedRows'
import './PageLayout.css'

export type PageLayoutParts = {
  /** The phone's layout is showing. */
  phone: boolean
  /** Spread on each section's own element; empty on a wide page. */
  panel: (id: string) => HTMLAttributes<HTMLElement>
  /** Shows a section from inside the page; `focus` takes the focus to it. */
  show: (id: string, options?: { focus?: boolean }) => void
}

/** The title row's height, for whatever pins under it. It's the app's header, which scrolls away on a phone held sideways. */
function usePinnedTitle(phone: boolean) {
  useLayoutEffect(() => {
    const header = document.querySelector('.mobile-app-header')
    if (!phone || !header) return
    const root = document.documentElement
    const measure = () => root.style.setProperty('--pinned-title', `${window.matchMedia('(orientation: portrait)').matches ? Math.floor(header.getBoundingClientRect().height) : 0}px`)
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(header)
    window.addEventListener('resize', measure)
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); root.style.removeProperty('--pinned-title') }
  }, [phone])
}

/**
 * Home, Spending and Plan. On a phone it decides the order, what stays pinned and how the page scrolls: the title row
 * (name, figure or control, account), then the section tabs, then a list's own PageFind. The date scrolls away, one
 * section shows, and the card shows with its own section (`cardSection`), under the tabs. The page itself scrolls. A page supplies only its content, and can't place anything
 * pinned. From 768px it's the page's header over its body, with every section showing.
 * A page's content rises in when it arrives, and a section when its tab is pressed; what is pinned stays still (PageLayout.css).
 */
export function PageLayout({ header, phoneTitle, figure, dateLink, card, cardSection, sections, className, bodyClassName, frameRef, onClickCapture, after, children }: {
  header: Omit<ComponentProps<typeof PageHeader>, 'figure' | 'dateInPage' | 'portal'>
  /** The phone's title, where it isn't the header's: a month that's the section's heading on a wide page. */
  phoneTitle?: ReactNode
  /** The phone's title row: what the page comes to. */
  figure?: ReactNode
  /** The phone's quiet line under the date ends with this link: where the page's detail lives (Spending's transactions). */
  dateLink?: { label: string; onClick: () => void; /** The line's own words beside it, where the header's are too long to share the line. */ basis?: string }
  /** Above the sections, whichever shows: Home's next thing. */
  card?: ReactNode
  /** The section the card belongs to. On a phone showing that section's tab, the card sits under the tabs and shows with it. */
  cardSection?: string
  sections?: { label: string; tabs: SectionTab[]; initial?: string }
  className: string
  bodyClassName: string
  frameRef?: Ref<HTMLDivElement>
  onClickCapture?: MouseEventHandler<HTMLDivElement>
  /** Sheets and toasts, which lie over the page. */
  after?: ReactNode
  children: (parts: PageLayoutParts) => ReactNode
}) {
  const phone = usePhoneLayout()
  const tabs = useSectionTabs(sections ?? { label: 'Sections', tabs: [] })
  // With no tab for its section, the card leads the page as it does on a wide one.
  const cardUnder = !!card && tabs.current !== undefined && !!sections?.tabs.some(tab => tab.id === cardSection)
  usePinnedTitle(phone)
  usePinnedRows(phone)
  return <div ref={frameRef} className={`page-frame page-layout ${className}${phone ? ' page-layout--phone' : ''}`} onClickCapture={onClickCapture}>
    {phone ? <PageHeader {...header} {...phoneTitle ? { title: phoneTitle, titleInDate: true } : {}} figure={figure} dateInPage/> : <PageHeader {...header}/>}
    {phone && header.date && <div className="page-header-date page-date"><p className="page-header-today">{header.date}</p>{dateLink ? <p className="page-header-basis page-date-linked"><span>{dateLink.basis ?? header.basis}</span><button type="button" className="button button--quiet page-date-link" onClick={dateLink.onClick}>{dateLink.label}<ChevronRight {...contentIcon}/></button></p>
      : header.basis && <p className="page-header-basis">{header.basis}</p>}</div>}
    <div className={`page-body ${bodyClassName}`}>
      {!cardUnder && card}
      {tabs.tablist}
      {cardUnder && <div className="page-card" hidden={tabs.current !== cardSection}>{card}</div>}
      {children({ phone, panel: tabs.panel, show: tabs.show })}
    </div>
    {after}
  </div>
}
