import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { contentIcon, FieldError } from '../components/ui'
import type { BudgetAccount, BudgetDestination, BudgetPot, MonthlyBudget } from '../domain/monthlyBudget'
import { accountTypeLabel, isAccountTypeId } from '../domain/accountTypes'
import { AccountFields, type AccountFieldsValue } from './AccountFields'
import { accountOptionLabels, accountOwnerGroups, accountOwnerKey, budgetCollator, destinationLabel, shortAccountLabels } from './budgetLabels'
import type { DestinationSelection } from '../domain/budgetItemDrafts'

export type { DestinationSelection } from '../domain/budgetItemDrafts'

type Adult = { id: string; name: string }
type Step = 'owner' | 'account' | 'pot' | 'selected'
type Props = {
  budget: MonthlyBudget
  adults: Adult[]
  value: DestinationSelection
  onChange: (value: DestinationSelection) => void
  onDraftChange?: () => void
  /** True while a saved destination is being changed but no replacement is confirmed yet. */
  onBrowsingChange?: (browsing: boolean) => void
  /** Open already browsing (the item editor's "Somewhere else"): at the current account's pots, or at the owners. */
  startBrowsing?: boolean
  /** "Keep Bills" was chosen. */
  onKeep?: () => void
}

const newId = () => crypto.randomUUID()
const normalized = (name: string) => name.trim().toLocaleLowerCase('en-GB')

/** One choice, full width; the one the item goes to now has the chosen border and a tick. */
function Option({ label, current, onClick }: { label: string; current: boolean; onClick: () => void }) {
  return <button type="button" className="pot-option" aria-current={current ? 'true' : undefined} onClick={onClick}><span>{label}</span>{current && <Check {...contentIcon}/>}</button>
}
function Crumb({ label, onClick }: { label: string; onClick: () => void }) {
  return <><button type="button" className="button button--quiet" onClick={onClick}>{label}</button><ChevronRight {...contentIcon}/></>
}

export function DestinationPicker({ budget, adults, value, onChange, onDraftChange, onBrowsingChange, startBrowsing = false, onKeep }: Props) {
  // The saved selection (`value`) is only replaced when a new destination is confirmed.
  // Browsing owners/accounts, or staging a new account, is local until then.
  const [draftAccount, setDraftAccount] = useState<BudgetAccount | undefined>(value.stagedAccount)
  const accounts = [...budget.accounts, ...[value.stagedAccount, draftAccount].filter((row, index, list): row is BudgetAccount => !!row && list.findIndex(other => other?.id === row.id) === index)]
  const pots = value.stagedPot ? [...budget.pots, value.stagedPot] : budget.pots
  const currentPotId = value.destination?.kind === 'pot' ? value.destination.potId : undefined
  const currentAccountId = value.destination?.kind === 'account' ? value.destination.accountId : pots.find(pot => pot.id === currentPotId)?.accountId
  const currentAccount = accounts.find(row => row.id === currentAccountId)
  const currentOwnerKey = currentAccount ? accountOwnerKey(currentAccount) : ''
  const [step, setStep] = useState<Step>(value.destination ? startBrowsing && currentAccountId ? 'pot' : 'selected' : 'owner')
  const [ownerKey, setOwnerKey] = useState(currentOwnerKey)
  const [accountId, setAccountId] = useState(currentAccountId ?? '')
  const [creation, setCreation] = useState<'account' | 'pot' | null>(null)
  const [accountDraft, setAccountDraft] = useState<AccountFieldsValue>({ name: '', provider: '', accountTypeId: '', ownerPersonIds: [] })
  const [potName, setPotName] = useState('')
  const [error, setError] = useState('')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [moved, setMoved] = useState(false)

  useEffect(() => { if (moved) headingRef.current?.focus() }, [moved, step, creation, ownerKey, accountId])
  const browsing = !!value.destination && step !== 'selected'
  useEffect(() => { onBrowsingChange?.(browsing) }, [browsing, onBrowsingChange])
  const move = (next: Step) => { setMoved(true); setStep(next); setError('') }
  const groups = accountOwnerGroups(accounts, adults)
  const group = groups.find(row => row.key === ownerKey)
  const account = accounts.find(row => row.id === accountId)
  const labels = accountOptionLabels(accounts, adults, false)
  const shortLabels = shortAccountLabels(accounts, adults)
  const namedPotsFor = (id: string | undefined) => {
    const rows = pots.filter(pot => pot.accountId === id).sort((a, b) => budgetCollator.compare(a.name, b.name) || a.id.localeCompare(b.id))
    const totals = new Map<string, number>()
    const seen = new Map<string, number>()
    rows.forEach(pot => totals.set(normalized(pot.name), (totals.get(normalized(pot.name)) ?? 0) + 1))
    return rows.map(pot => {
      const key = normalized(pot.name)
      const number = (seen.get(key) ?? 0) + 1
      seen.set(key, number)
      return { pot, label: totals.get(key)! > 1 ? `${pot.name} (Pot ${number})` : pot.name }
    })
  }
  const namedPots = namedPotsFor(accountId)
  const activePots = namedPots.map(row => row.pot)
  const ownerName = (key: string) => key === 'joint' ? 'Joint' : adults.find(person => `person:${person.id}` === key)?.name ?? 'Needs owner'
  const ownerLabel = group?.label ?? (account ? ownerName(accountOwnerKey(account)) : '')
  const currentPot = pots.find(pot => pot.id === currentPotId)
  const currentPotLabel = namedPotsFor(currentAccountId).find(row => row.pot.id === currentPotId)?.label ?? currentPot?.name
  const currentLabel = value.destination ? destinationLabel((currentAccount && shortLabels.get(currentAccount.id)) ?? 'Account', currentPotLabel) : ''
  const isCurrent = (destination: BudgetDestination) => !!value.destination && (destination.kind === 'pot' ? currentPotId === destination.potId : value.destination.kind === 'account' && value.destination.accountId === destination.accountId)

  const chooseOwner = (key: string) => {
    setOwnerKey(key); setAccountId(''); setCreation(null); move('account')
  }
  const chooseAccount = (id: string) => {
    setAccountId(id); setCreation(null); move('pot')
  }
  const stagedAccountFor = (id: string) => [draftAccount, value.stagedAccount].find(row => row?.id === id)
  const selectDestination = (destination: BudgetDestination) => {
    const stagedAccount = stagedAccountFor(accountId)
    onChange({ destination, ...(stagedAccount ? { stagedAccount } : {}), ...(value.stagedPot?.id === (destination.kind === 'pot' ? destination.potId : '') ? { stagedPot: value.stagedPot } : {}) })
    setCreation(null); move('selected')
  }
  const keepCurrent = () => {
    setOwnerKey(currentOwnerKey); setAccountId(currentAccountId ?? ''); setCreation(null); setPotName(''); move('selected'); onKeep?.()
  }
  const startAccount = () => {
    setAccountDraft({ name: '', provider: '', accountTypeId: '', ownerPersonIds: ownerKey === 'joint' ? adults.map(person => person.id) : ownerKey.startsWith('person:') ? [ownerKey.slice(7)] : [] })
    setCreation('account'); setError(''); setMoved(true)
  }
  const continueAccount = () => {
    if (!accountDraft.ownerPersonIds.length || !accountDraft.provider.trim() || !isAccountTypeId(accountDraft.accountTypeId)) {
      setError('Choose at least one owner and an account type, and enter a bank / provider.'); return
    }
    const stagedAccount: BudgetAccount = {
      id: newId(), name: accountDraft.name.trim() || accountTypeLabel(accountDraft.accountTypeId),
      provider: accountDraft.provider.trim(), ownerPersonIds: accountDraft.ownerPersonIds,
      accountTypeId: accountDraft.accountTypeId,
    }
    setDraftAccount(stagedAccount); setAccountId(stagedAccount.id); setOwnerKey(accountOwnerKey(stagedAccount)); setCreation(null); move('pot')
  }
  const duplicate = activePots.find(pot => normalized(pot.name) === normalized(potName) && potName.trim())
  const useNewPot = () => {
    if (!potName.trim()) { setError('Enter a pot name.'); return }
    if (duplicate) { setError('This pot already exists in this account. Select it above.'); return }
    const stagedPot: BudgetPot = { id: newId(), name: potName.trim(), accountId }
    const stagedAccount = stagedAccountFor(accountId)
    onChange({ destination: { kind: 'pot', potId: stagedPot.id }, stagedPot, ...(stagedAccount ? { stagedAccount } : {}) })
    setCreation(null); move('selected')
  }

  const ownerChoices = [
    ...(adults.length >= 2 ? [{ key: 'joint', label: 'Joint' }] : []),
    ...adults.map(person => ({ key: `person:${person.id}`, label: person.name })),
    ...(groups.some(row => row.key === 'unassigned') ? [{ key: 'unassigned', label: 'Needs owner' }] : []),
  ]

  const keep = value.destination && <button type="button" className="button button--quiet" aria-label={`Keep ${currentLabel}`} onClick={keepCurrent}>Keep {currentPotLabel ?? currentLabel}</button>
  const cancelCreation = () => { setCreation(null); setPotName(''); setError('') }

  if (step === 'selected') return <section className="destination-picker form-actions" aria-label="Destination"><strong>{currentLabel}</strong><button type="button" className="button button--quiet" onClick={() => { setOwnerKey(currentOwnerKey); setAccountId(currentAccountId ?? ''); move('pot') }}>Change</button></section>
  return <section className="destination-picker form-choices" aria-label="Destination" onChangeCapture={onDraftChange}>
    <h3 ref={headingRef} tabIndex={-1} className={step === 'owner' ? undefined : 'visually-hidden'}>{step === 'owner' ? 'Choose an owner' : step === 'account' ? 'Choose an account' : 'Choose an account or pot'}</h3>
    {step !== 'owner' && <nav className="destination-crumbs supporting" aria-label="Destination path">
      <Crumb label="Owners" onClick={() => { setAccountId(''); setCreation(null); move('owner') }}/>
      {step === 'account' ? <span>{ownerLabel}</span> : <><Crumb label={ownerLabel} onClick={() => { setAccountId(''); setCreation(null); move('account') }}/><span>{account ? labels.get(account.id) : 'Account'}</span></>}
    </nav>}
    {step === 'owner' && ownerChoices.map(choice => <Option key={choice.key} label={choice.label} current={!!value.destination && choice.key === currentOwnerKey} onClick={() => chooseOwner(choice.key)}/>)}
    {step === 'account' && <>
      {!group?.accounts.length && <p className="supporting">No accounts for this owner yet.</p>}
      {group?.accounts.map(row => <Option key={row.id} label={labels.get(row.id) ?? row.name} current={!!value.destination && row.id === currentAccountId} onClick={() => chooseAccount(row.id)}/>)}
      {creation === 'account' && <div className="destination-create spending-form">
        <AccountFields adults={adults} value={accountDraft} onChange={setAccountDraft}/>
        {error && <FieldError alert>{error}</FieldError>}
        <div className="form-actions"><button type="button" className="button button--outline" onClick={continueAccount}>Continue</button><button type="button" className="button button--quiet" onClick={cancelCreation}>Cancel</button></div>
      </div>}
    </>}
    {step === 'pot' && <>
      {!pots.some(pot => pot.main && pot.accountId === accountId) && <Option label="The account itself" current={isCurrent({ kind: 'account', accountId })} onClick={() => selectDestination({ kind: 'account', accountId })}/>}
      {namedPots.map(({ pot, label }) => <Option key={pot.id} label={label} current={isCurrent({ kind: 'pot', potId: pot.id })} onClick={() => selectDestination({ kind: 'pot', potId: pot.id })}/>)}
      {!activePots.length && <p className="supporting">No pots in this account yet.</p>}
      {creation === 'pot' && <div className="destination-create spending-form">
        <div className="spending-field-wrap">
          <label className="spending-field">Pot name<input value={potName} aria-invalid={!!duplicate || !!error || undefined} onChange={event => { setPotName(event.target.value); setError('') }}/></label>
          {(duplicate || error) && <FieldError alert>{duplicate ? 'Already exists in this account. Select the existing pot above.' : error}</FieldError>}
        </div>
        <div className="form-actions"><button type="button" className="button button--outline" disabled={!potName.trim() || !!duplicate} onClick={useNewPot}>Use new pot</button><button type="button" className="button button--quiet" onClick={cancelCreation}>Cancel</button></div>
      </div>}
    </>}
    <div className="form-actions">
      {step === 'account' && creation !== 'account' && <button type="button" className="button button--quiet" onClick={startAccount}>Add an account</button>}
      {step === 'pot' && creation !== 'pot' && <button type="button" className="button button--quiet" onClick={() => { setPotName(''); setCreation('pot'); setMoved(true) }}>Add a pot</button>}
      {keep}
    </div>
  </section>
}
