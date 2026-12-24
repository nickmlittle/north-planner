import type { Dispatch, MouseEvent, ReactNode, SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, localDate } from '../domain/cardTracker'
import { Breadcrumb, ListRow, PageHeader, Section, useMobilePresentation, useToast } from '../components/ui'
import { longDayDate } from '../formatting/date'
import type { SettingsPlace, SettingsSection } from '../state/navigation'
import { useSharedEditing } from '../state/sharedEditing'
import { CardSettings } from './CardSettings'
import { HouseholdFields } from './HouseholdSetup'
import { RulesPanel } from './RulesPanel'
import { plural } from './spendingFormat'
import { AccountsAndPots } from './settings/AccountsAndPots'
import type { OpenSetup } from './settings/Connections'
import { SignInAndDevice } from './settings/SignInAndDevice'
import { savedWords, signedInLine, whoIsHere } from './settings/signedIn'
import { cardholderLabels, ordinal } from './cardLabels'
import { useStoredTransferPerson } from '../state/transferPerson'
import { viewerPerson } from '../state/transferPerson'
import './SettingsPage.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** The section showing; none is the list on phones and Household on desktop. Moving money opens Accounts & pots at it. */
  section?: SettingsPlace | null
  /** Pushes `section` (null: back to the list on phones). */
  onSelectSection?: (section: SettingsSection | null) => void
  /** Opens setting up a bank: this provider, or this connection to approve again. */
  onSetup?: OpenSetup
  /** Until the household is set up, Settings shows only Household. */
  setupComplete: boolean
  today?: string
  status: string
  warning: string
  email?: string
  onSignOut?: () => void
}

/** The sections, in order. */
const SETTINGS_SECTIONS: ReadonlyArray<{ key: SettingsSection; label: string }> = [
  { key: 'household', label: 'Household' },
  { key: 'accounts', label: 'Accounts & pots' },
  { key: 'cards', label: 'Cards' },
  { key: 'rules', label: 'Sorting rules' },
  { key: 'account', label: 'Sign-in and this device' },
]

/** `?view=settings&section=…`, keeping the month, for the section links. */
function sectionHref(section: SettingsSection) {
  const url = new URLSearchParams(window.location.search)
  const month = url.get('month')
  return `?view=settings&section=${section}${month ? `&month=${month}` : ''}`
}

/**
 * Settings: everything that sets the budget up, in one place. Desktop: a section nav on the left and one section
 * on the right. Phones: a list of sections, each its own page with a breadcrumb back. Editors open in a Sheet.
 */
export function SettingsPage({ document, setDocument, section = null, onSelectSection = () => {}, onSetup, setupComplete, today = localDate(), status, warning, email, onSignOut }: Props) {
  const mobile = useMobilePresentation()
  const { show, toast } = useToast()
  const tracker = cardTracker(document)
  const { budget, household } = document
  const current: SettingsSection | null = !setupComplete ? 'household' : section === 'moving-money' ? 'accounts' : section ?? (mobile ? null : 'household')
  const label = SETTINGS_SECTIONS.find(row => row.key === current)?.label ?? 'Settings'
  const storedPerson = useStoredTransferPerson()
  const signedInId = useSharedEditing()?.adultId
  const currentDevicePerson = viewerPerson(signedInId, storedPerson, household.adults.map(person => person.id))
  const deviceName = currentDevicePerson === 'both' ? 'Both of us' : household.adults.find(person => person.id === currentDevicePerson)?.name ?? 'Both of us'
  const saved = savedWords(status, warning, !!onSignOut)
  const signedInName = household.adults.find(person => person.id === signedInId)?.name.trim()
  /** "Ada · ada@example.com · Saved": who's here and whether it's saved, above everything else. */
  const lead = <p className="settings-who">{signedInLine(signedInName || whoIsHere(household.adults, storedPerson, email), email, saved)}</p>
  const adultNames = household.adults.map(person => person.name.trim()).filter(Boolean).join(', ')
  /** "Amex · closes on the 24th · Ada ··41001, Ben ··41009" for one card; the names for several. */
  const cardSummary = () => {
    const [card] = tracker.cards
    if (tracker.cards.length !== 1 || !card) return tracker.cards.map(row => row.name).join(', ')
    const holders = cardholderLabels(card.cardholders, household.adults, ', ')
    return [card.name, `closes on the ${ordinal(card.closeDay)}`, holders].filter(Boolean).join(' · ')
  }

  /** Desktop nav counts ("4 · 7") and phone list summaries ("Ada, Ben"). */
  const counts: Partial<Record<SettingsSection, string>> = {
    accounts: budget.accounts.length ? `${budget.accounts.length} · ${budget.pots.length}` : '',
    cards: tracker.cards.length ? String(tracker.cards.length) : '',
    rules: tracker.rules.length ? String(tracker.rules.length) : '',
  }
  const summaries: Record<SettingsSection, string> = {
    household: [household.name.trim(), adultNames].filter(Boolean).join(' · '),
    accounts: `${plural(budget.accounts.length, 'account')} · ${plural(budget.pots.length, 'pot')}`,
    cards: tracker.cards.length ? cardSummary() : 'None yet',
    rules: tracker.rules.length ? plural(tracker.rules.length, 'rule') : 'None yet',
    account: [`This phone is ${deviceName === 'Both of us' ? deviceName : `${deviceName}'s`}`, onSignOut && 'Sign out'].filter(Boolean).join(' · '),
  }

  const body = (key: SettingsSection): ReactNode => {
    if (key === 'household') return <HouseholdFields document={document} setDocument={setDocument} notify={show}/>
    if (key === 'accounts') return <AccountsAndPots document={document} setDocument={setDocument} notify={show} onSetup={onSetup} email={email} toMovingMoney={section === 'moving-money'}/>
    if (key === 'cards') return <CardSettings document={document} setDocument={setDocument} notify={show}/>
    if (key === 'rules') return <RulesPanel document={document} setDocument={setDocument} notify={show}/>
    return <SignInAndDevice document={document} status={status} warning={warning} email={email} onSignOut={onSignOut}/>
  }
  const follow = (key: SettingsSection | null) => (event: MouseEvent) => { event.preventDefault(); onSelectSection(key) }

  return <div className="page-frame page-frame--reading household-setup-page settings-page north-foundation">
    <PageHeader title="Settings" titleText="Settings" showTitle date={longDayDate(today)}/>
    {setupComplete && (!mobile || !current) && lead}
    {!mobile ? <div className={setupComplete ? 'settings-layout' : 'settings-layout is-single'}>
      {setupComplete && <nav className="settings-nav" aria-label="Settings sections"><ul>
        {SETTINGS_SECTIONS.map(row => <li key={row.key}><a href={sectionHref(row.key)} aria-current={row.key === current ? 'page' : undefined} onClick={follow(row.key)}>
          <span>{row.label}</span>{counts[row.key] && <span className="settings-nav-count">{counts[row.key]}</span>}
        </a></li>)}
      </ul></nav>}
      <Section key={current} title={label} id={`settings-${current}`}>{body(current!)}</Section>
    </div>
      : current ? <div className="settings-section-page">
        {setupComplete && <Breadcrumb items={[{ label: 'Settings', onClick: () => onSelectSection(null) }, { label }]}/>}
        <Section title={label} id={`settings-${current}`}>{body(current)}</Section>
      </div>
      : <ul className="settings-list settings-index card" aria-label="Settings sections">
        {SETTINGS_SECTIONS.map(row => <li key={row.key}><ListRow title={row.label} meta={summaries[row.key]} onOpen={() => onSelectSection(row.key)}/></li>)}
      </ul>}
    {toast}
  </div>
}
