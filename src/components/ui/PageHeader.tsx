import { useEffect, useSyncExternalStore, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight } from 'lucide-react'
import { contentIcon } from './contentIcon'
import { Breadcrumb, type BreadcrumbItem } from './Breadcrumb'
import { useMobilePresentation } from './useMobilePresentation'
import './PageHeader.css'

const subscribeNothing = () => () => {}
const findHeaderSlot = () => window.document.getElementById('mobile-header-page-slot')

/** `short`: the line's own words on a phone, where the full ones are too long to share the row. */
export type BasisLink = { label: string; onClick: () => void; short?: string }

/**
 * The quiet line under the date. With a link it is one row whatever the words, the line's own words shortening first,
 * so the header keeps its height; the link is Ink in the line's type with a 44px target that overhangs it.
 */
export function BasisLine({ basis, link, phone = false }: { basis?: string; link?: BasisLink; phone?: boolean }) {
  if (!link) return basis ? <p className="page-header-basis">{basis}</p> : null
  return <p className="page-header-basis page-basis-linked"><span>{phone ? link.short ?? basis : basis}</span><button type="button" className="button button--quiet page-basis-link" onClick={link.onClick}>{link.label}<ChevronRight {...contentIcon}/></button></p>
}

/**
 * Every page's header and its only h1: title (or a control), context, a status chip, a breadcrumb back, and
 * actions (a ⋯ plus at most one primary). It sets the document title. On phones it moves into the pine app header.
 */
export function PageHeader({ title, titleText, titlePrefix, headingRef, monthLabel, context, chip, breadcrumb, actions, date, basis, note, basisLink, showTitle, titleInDate, menu, figure, dateInPage, portal = true }: {
  /** The visible title. A string is the h1; a control shows as is, with titleText as a hidden h1. */
  title: ReactNode
  /** The title in words, for the h1 and the document title. */
  titleText: string
  /** Read before a string title but not shown: Home's h1 is "Home, November" and shows "November". */
  titlePrefix?: string
  headingRef?: Ref<HTMLHeadingElement>
  /** Adds the month to the document title: "Month · November 2026 · North". */
  monthLabel?: string
  context?: ReactNode
  chip?: ReactNode
  breadcrumb?: BreadcrumbItem[]
  actions?: ReactNode
  /** The rebuilt screens' header: today's date shows in place of the title, which stays as a hidden h1. Its actions show
      from tablet up; a phone's header keeps only the date, a `menu` and the account. */
  date?: string
  /** Under the date, what the figures are based on: "Spending recorded to 7 December". */
  basis?: string
  /** A quiet line under that, when the figures can't be brought up to date. */
  note?: string
  /** The quiet line ends with this link: where the page's detail lives (Spending's transactions). */
  basisLink?: BasisLink
  /** Keep the title visible below the dated header. */
  showTitle?: boolean
  /** With `date`: the title shows above the date, as part of the header. Home’s month. */
  titleInDate?: boolean
  /** With `date`: a ⋯ menu beside the actions, which the phone keeps too. */
  menu?: ReactNode
  /** Phones: what the page comes to, on the title's line or, beside a menu, on its own line under it (PageLayout). */
  figure?: ReactNode
  /** Phones: the page shows the date and basis itself, so the pinned row keeps to the title (PageLayout). */
  dateInPage?: boolean
  /** Phones: move into the app header's slot (default). The dev gallery turns it off to show variants. */
  portal?: boolean
}) {
  useEffect(() => {
    const previous = window.document.title
    const own = monthLabel ? `${titleText} · ${monthLabel} · North` : `${titleText} · North`
    window.document.title = own
    // This page can go after the next one has set its title: it stays on screen while that one loads.
    return () => { if (window.document.title === own) window.document.title = previous }
  }, [titleText, monthLabel])
  const mobile = useMobilePresentation()
  // The app header's slot on phones; absent when a page renders on its own (tests, setup).
  const headerSlot = useSyncExternalStore(subscribeNothing, findHeaderSlot, () => null)
  // A control as the title gets a hidden h1 that names the page too: "Month, November 2026".
  const heading = typeof title === 'string' ? <h1 className="page-header-title" ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{titlePrefix && <span className="visually-hidden">{titlePrefix}</span>}{title}</h1> : <><h1 className="visually-hidden">{monthLabel ? `${titleText}, ${monthLabel}` : titleText}</h1>{title}</>
  if (date) {
    const options = menu && <div className="page-header-menu">{menu}</div>
    const inRow = dateInPage && portal && mobile && !!headerSlot
    const dated = <>
      {!showTitle && !titleInDate && <h1 className="visually-hidden">{titlePrefix}{title}</h1>}
      <div className="page-header-date">{titleInDate && heading}{!inRow && <><p className="page-header-today">{date}</p><BasisLine basis={basis} link={basisLink}/><BasisLine basis={note}/></>}{inRow && !menu && figure}</div>
    </>
    const datedHeader = portal && mobile && headerSlot ? createPortal(<div className={`mobile-header-page${inRow ? ' page-title-row' : ''}`}>{dated}{inRow && menu && figure && <div className="page-title-figure">{figure}</div>}{options}</div>, headerSlot) : <div className="page-header page-header--date">{dated}{(options || actions && !mobile) && <div className="page-header-actions">{!mobile && actions}{options}</div>}</div>
    return <>{datedHeader}{showTitle && heading}</>
  }
  if (portal && mobile && headerSlot) return createPortal(<div className="mobile-header-page page-header-mobile">
    {heading}
    {(context || chip) && <p className="page-header-context">{chip}{context}</p>}
    {actions && <div className="page-header-actions">{actions}</div>}
  </div>, headerSlot)
  return <div className="page-header">
    {breadcrumb && <Breadcrumb items={breadcrumb}/>}
    <div className="page-header-row">
      <div className="page-header-heading">{heading}{chip}</div>
      {context && <div className="page-header-context">{context}</div>}
      {actions && <div className="page-header-actions">{actions}</div>}
    </div>
  </div>
}
