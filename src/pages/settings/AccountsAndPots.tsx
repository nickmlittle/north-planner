import { useId, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { Landmark, Plus } from 'lucide-react'
import { EmptyState, FieldError, ListRow, Sheet, StatusChip } from '../../components/ui'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import type { BudgetDocument } from '../../domain/budgetDocument'
import type { BudgetAccount, BudgetDestination, BudgetPot } from '../../domain/monthlyBudget'
import { accountTypeLabel, isAccountTypeId } from '../../domain/accountTypes'
import { createPotsForAccounts, planPotCreation } from '../../domain/bulkPots'
import { POT_GROUP_LABELS, potGroup, savePotGroup, type PotGroup } from '../../domain/potKinds'
import { potBalance } from '../../domain/potBalances'
import { potReferences, potReferenceTotal, removePot, type PotReferences } from '../../domain/potRemoval'
import { cardTracker, destinationKey } from '../../domain/cardTracker'
import { coveredBy, saveUsualCover, usualCover } from '../../domain/usualCover'
import { list } from '../../formatting/list'
import { formatGBP } from '../../formatting/money'
import { AccountFields, type AccountFieldsValue } from '../AccountFields'
import { accountOptionLabels, accountOwnerGroups, accountOwnerLabel, budgetCollator, shortAccountLabels } from '../budgetLabels'
import { usualCoverOptions } from '../cardLabels'
import { billName } from '../spendingFormat'
import { Connections, type OpenSetup } from './Connections'
import './settings.css'
import { connectable } from '../../domain/providers'
import { useFormEdit, useSharedEditing } from '../../state/sharedEditing'
import type { EditBase } from '../../state/useSharedHouseholdBudget'

type Props = { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; notify: (message: string) => void; onSetup?: OpenSetup; /** The signed-in person's. */ email?: string; /** Opened at Moving money. */ toMovingMoney?: boolean }
type Editing = { kind: 'account'; account?: BudgetAccount } | { kind: 'pot'; pot: BudgetPot } | { kind: 'add-pot' }
const countLabel = (count: number, singular: string) => `${count} ${singular}${count === 1 ? '' : 's'}`
/** What still refers to a pot, in words: "2 plan items, 1 saved scenario". */
const referenceLabels = (references: PotReferences) => [
  references.planItems && countLabel(references.planItems, 'plan item'), references.sorts && countLabel(references.sorts, 'sorted card transaction'), references.rules && countLabel(references.rules, 'sort rule'),
  references.scenarios && countLabel(references.scenarios, 'saved scenario'), references.ticks && countLabel(references.ticks, 'saved tick'), references.other && countLabel(references.other, 'other record'),
].filter(Boolean).join(', ')

/** Owners, provider, type and nickname. Owner, provider and type are required. */
function AccountForm({ document, account, formId, onSave }: { document: BudgetDocument; account?: BudgetAccount; formId: string; onSave: (account: BudgetAccount) => void }) {
  const type = accountTypeLabel(account?.accountTypeId)
  const [value, setValue] = useState<AccountFieldsValue>({ name: type && account?.name === type ? '' : account?.name ?? '', provider: account?.provider ?? '', ownerPersonIds: account?.ownerPersonIds ?? [], accountTypeId: account?.accountTypeId ?? '' })
  const [error, setError] = useState('')
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!value.ownerPersonIds.length || !value.provider.trim() || !isAccountTypeId(value.accountTypeId)) { setError('Choose an owner and account type, and enter a bank / provider.'); return }
    onSave({ id: account?.id ?? crypto.randomUUID(), name: value.name.trim() || accountTypeLabel(value.accountTypeId), provider: value.provider.trim(), ownerPersonIds: value.ownerPersonIds, accountTypeId: value.accountTypeId })
  }
  return <form id={formId} className="settings-form" aria-label={account ? 'Edit account' : 'Add account'} onSubmit={save} noValidate>
    <AccountFields value={value} adults={document.household.adults} onChange={next => { setValue(next); setError('') }}/>
    {error && <FieldError alert>{error}</FieldError>}
  </form>
}

type PotChanges = { name: string; accountId: string; group?: PotGroup; main: boolean; cover?: { to: BudgetDestination | undefined } }

/** A pot's name, account and group, and a Bills and savings pot's usual cover. */
function PotForm({ document, pot, formId, onSave }: { document: BudgetDocument; pot: BudgetPot; formId: string; onSave: (next: PotChanges) => void }) {
  const [name, setName] = useState(pot.name)
  const [main, setMain] = useState(!!pot.main)
  const [accountId, setAccountId] = useState(pot.accountId)
  const [group, setGroup] = useState(() => potGroup(document, pot.id))
  // Saving the name or account alone leaves legacy settings intact.
  const [picked, setPicked] = useState(false)
  const [savedCover] = useState(() => { const cover = usualCover(document, pot.id); return cover ? destinationKey(cover) : '' })
  const [cover, setCover] = useState(savedCover)
  // As offered on opening, so a choice the other person removes meanwhile stays chosen and the save is held.
  const [coverGroups] = useState(() => usualCoverOptions(document, pot.id))
  const [error, setError] = useState('')
  const { accounts } = document.budget
  const optionLabels = accountOptionLabels(accounts, document.household.adults)
  const groups = accountOwnerGroups(accounts, document.household.adults)
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) { setError('Enter a name.'); return }
    if (!accounts.some(account => account.id === accountId)) { setError('Choose an account for this pot.'); return }
    // Only a choice made here is saved, so a cover that can't be read, or one out of sight on a Tracked pot, stays as it was.
    const coverChanged = group === 'bills-and-savings' && cover !== savedCover
    onSave({ name: name.trim(), accountId, main, ...group && picked ? { group } : {}, ...coverChanged ? { cover: { to: coverGroups.flatMap(row => row.options).find(option => option.value === cover)?.destination } } : {} })
  }
  return <form id={formId} className="settings-form" aria-label="Edit pot" onSubmit={save} noValidate>
    <label>Pot name<input data-autofocus value={name} onChange={event => setName(event.target.value)}/></label>
    <label>Parent account<select value={accountId} onChange={event => setAccountId(event.target.value)}><option value="">Choose an account</option>{groups.flatMap(group => group.accounts).map(account => <option key={account.id} value={account.id}>{optionLabels.get(account.id)}</option>)}</select></label>
    {accountId !== pot.accountId && <p className="settings-form-note">Updates funding for this pot’s items in every month.</p>}
    <label className="settings-form-check"><input type="checkbox" checked={main} onChange={event => setMain(event.target.checked)}/>This is the account’s main balance</label>
    {main && <p className="settings-form-note">Cards spend from the main balance, so this pot is the account’s own balance, not a pot inside it. Only one pot per account can be.</p>}
    {group && <fieldset className="settings-form-group"><legend>Kind</legend>
      {(['tracked', 'bills-and-savings'] as const).map(option => <label key={option} className="settings-form-check"><input type="radio" name="pot-kind" checked={group === option} onChange={() => { setGroup(option); setPicked(true); setError('') }}/>{POT_GROUP_LABELS[option]}</label>)}
    </fieldset>}
    {group === 'bills-and-savings' && <>
      <label>Usual cover<select value={cover} onChange={event => setCover(event.target.value)}>
        {coverGroups.map(row => <optgroup key={row.key} label={row.label}>{row.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>)}
        <option value="">No usual cover</option>
      </select></label>
      <p className="settings-form-note">Find offers this first when {name.trim() || pot.name} is short.</p>
    </>}
    {error && <FieldError alert>{error}</FieldError>}
  </form>
}

/** Add a pot to one or several accounts at once; an account that already has it is skipped. */
function AddPotForm({ document, formId, onSave, onPlanChange }: { document: BudgetDocument; formId: string; onSave: (name: string, accountIds: string[]) => void; onPlanChange: (creates: number) => void }) {
  const [name, setName] = useState('')
  const [accountIds, setAccountIds] = useState<string[]>([])
  const { accounts } = document.budget
  const adults = document.household.adults
  const rowLabels = accountOptionLabels(accounts, adults, false)
  const groups = accountOwnerGroups(accounts, adults)
  const preview = planPotCreation(document.budget, name, accountIds)
  const update = (nextName: string, nextIds: string[]) => { setName(nextName); setAccountIds(nextIds); onPlanChange(nextName.trim() ? planPotCreation(document.budget, nextName, nextIds).create.length : 0) }
  return <form id={formId} className="settings-form" aria-label="Add pot" onSubmit={event => { event.preventDefault(); if (name.trim() && preview.create.length) onSave(name, accountIds) }}>
    <label>Pot name<input data-autofocus value={name} onChange={event => update(event.target.value, accountIds)}/></label>
    <button type="button" className="button button--quiet settings-form-link" onClick={() => update(name, accountIds.length === accounts.length ? [] : accounts.map(account => account.id))}>{accountIds.length === accounts.length ? 'Clear all accounts' : 'Select all accounts'}</button>
    {groups.map(group => {
      const allSelected = group.accounts.every(account => accountIds.includes(account.id))
      return <fieldset key={group.key} className="settings-form-group"><legend>{group.label}</legend>
        <button type="button" className="button button--quiet settings-form-link" onClick={() => update(name, allSelected ? accountIds.filter(id => !group.accounts.some(account => account.id === id)) : [...new Set([...accountIds, ...group.accounts.map(account => account.id)])])}>{allSelected ? 'Clear all' : 'Select all'} {group.label} accounts</button>
        {group.accounts.map(account => <label key={account.id} className="settings-form-check"><input type="checkbox" checked={accountIds.includes(account.id)} onChange={event => update(name, event.target.checked ? [...accountIds, account.id] : accountIds.filter(id => id !== account.id))}/><span>{rowLabels.get(account.id)}{name.trim() && preview.skip.some(row => row.id === account.id) && <small> Already exists — will be skipped</small>}</span></label>)}
      </fieldset>
    })}
    {name.trim() && accountIds.length > 0 && !preview.create.length && <p className="settings-form-note">All selected accounts already have this pot.</p>}
    {!accountIds.length && <p className="settings-form-note">Select at least one account.</p>}
  </form>
}

/**
 * Settings › Accounts & pots: one list, ordered by owner (Joint, then each adult, then any needing an owner), with
 * each account's pots under it and their spending settings in words. Each row is the button that edits it, in a Sheet.
 */
export function AccountsAndPots({ document, setDocument, notify, onSetup = () => {}, email, toMovingMoney = false }: Props) {
  const formId = useId()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [creates, setCreates] = useState(0)
  const edit = useFormEdit(setDocument)
  const scope = useSharedEditing()?.scope
  const offered = import.meta.env.VITE_ACCOUNT_PROVIDERS as string | undefined
  const [base, setBase] = useState<EditBase | null>(null)
  const [kept, setKept] = useState<string>()
  const open = (next: Editing) => { setKept(undefined); setBase(edit.capture()); setEditing(next) }
  const [deleting, setDeleting] = useState<{ pot: BudgetPot; base: EditBase | null } | null>(null)
  const adults = document.household.adults
  const { accounts, pots } = document.budget
  const names = shortAccountLabels(accounts, adults)
  const ordered = accountOwnerGroups(accounts, adults).flatMap(group => group.accounts)
  const tracker = cardTracker(document)
  const potsOf = (accountId: string) => pots.filter(pot => pot.accountId === accountId).sort((a, b) => budgetCollator.compare(a.name, b.name))

  const potMeta = (pot: BudgetPot) => {
    const card = tracker.cards.find(row => row.setAside?.potId === pot.id)
    if (card) return `Set-aside pot · pays ${card.name} from the ${billName(card.setAside!.fromCloseDate)}`
    const group = potGroup(document, pot.id)
    return [pot.main ? 'Main balance' : '', group ? POT_GROUP_LABELS[group] : ''].filter(Boolean).join(' · ')
  }
  const potTrailing = (pot: BudgetPot) => {
    const balance = potBalance(document, pot.id).balancePence
    const account = accounts.find(row => row.id === pot.accountId)
    return balance === undefined ? undefined : `${formatGBP(balance / 100)}${account?.provider ? ` in ${account.provider}` : ''}`
  }
  const accountMeta = (account: BudgetAccount) => [account.provider?.trim(), accountTypeLabel(account.accountTypeId), account.ownerPersonIds.length ? accountOwnerLabel(account, adults) : ''].filter(Boolean).join(' · ')

  const close = () => { setEditing(null); setCreates(0) }
  const sheetTitle = !editing ? '' : editing.kind === 'account' ? editing.account ? `Edit ${names.get(editing.account.id)}` : 'Add account' : editing.kind === 'pot' ? `Edit ${editing.pot.name}` : 'Add pot'
  const submitLabel = !editing ? '' : editing.kind === 'add-pot' ? `Create ${countLabel(creates, 'pot')}` : editing.kind === 'account' ? editing.account ? 'Save account' : 'Add account' : 'Save pot'

  return <div className="settings-accounts">
    <div className="settings-toolbar">
      <p className="settings-lead">Shared by every month.</p>
      <div className="settings-toolbar-actions">
        <button type="button" className="button button--outline" onClick={() => open({ kind: 'account' })}><Plus aria-hidden="true"/>Add account</button>
        <button type="button" className="button button--outline" disabled={!accounts.length} onClick={() => open({ kind: 'add-pot' })}><Plus aria-hidden="true"/>Add pot</button>
      </div>
    </div>
    {!accounts.length ? <EmptyState title="No accounts yet" action={<button type="button" className="button button--primary" onClick={() => open({ kind: 'account' })}>Add account</button>}>Add the accounts your money moves between. Pots sit inside them.</EmptyState>
      : <ul className="settings-list card" aria-label="Accounts and pots">{ordered.flatMap(account => [
        <li key={account.id}>
          <ListRow icon={<Landmark/>} title={names.get(account.id)} meta={<>{accountMeta(account)}{!account.ownerPersonIds.length && <> <StatusChip tone="warning">Needs owner</StatusChip></>}</>}
            trailing={<span className="settings-row-note">{countLabel(potsOf(account.id).length, 'pot')}</span>} onOpen={() => open({ kind: 'account', account })}/>
        </li>,
        ...potsOf(account.id).map(pot => <li key={pot.id} className="settings-pot-row">
          <ListRow title={pot.name} meta={potMeta(pot)} trailing={potTrailing(pot) && <span className="settings-row-note">{potTrailing(pot)}</span>} onOpen={() => open({ kind: 'pot', pot })}/>
        </li>),
      ])}</ul>}
    {scope && offered && connectable(offered).length > 0 && <Connections document={document} scope={scope} offered={offered} notify={notify} onSetup={onSetup} email={email} toMovingMoney={toMovingMoney}/>}
    {editing && <Sheet className="north-foundation settings-editor" title={sheetTitle} onClose={close} footer={<>
      {editing.kind === 'pot' && <button type="button" className="button button--quiet card-settings-remove-card" onClick={() => { setDeleting({ pot: editing.pot, base }); close() }}>Delete</button>}
      <button type="button" className="button button--quiet" onClick={close}>Cancel</button>
      <button type="submit" form={formId} className="button button--primary" disabled={editing.kind === 'add-pot' && !creates}>{submitLabel}</button>
    </>}>
      {kept && <FieldError alert>{kept}</FieldError>}
      {editing.kind === 'account' ? <AccountForm document={document} account={editing.account} formId={formId} onSave={account => {
        const update = (current: BudgetDocument) => ({ ...current, budget: { ...current.budget, accounts: editing.account
          ? current.budget.accounts.map(row => row.id === account.id ? { ...row, ...account, legacyOwner: undefined } : row)
          : [...current.budget.accounts, account] } })
        if (editing.account) { const failed = edit.apply(base, update); setKept(failed); if (failed) return }
        else setDocument(update)
        close(); notify(editing.account ? 'Account saved.' : 'Account added.')
      }}/>
        : editing.kind === 'pot' ? <PotForm document={document} pot={editing.pot} formId={formId} onSave={next => {
          const failed = edit.apply(base, current => {
            const renamed = { ...current, budget: { ...current.budget, pots: current.budget.pots.map(row => row.id === editing.pot.id ? { ...row, name: next.name, accountId: next.accountId, ...next.main ? { main: true as const } : { main: undefined } } : next.main && row.accountId === next.accountId ? { ...row, main: undefined } : row) } }
            const grouped = next.group ? savePotGroup(renamed, editing.pot.id, next.group) : renamed
            return next.cover ? saveUsualCover(grouped, editing.pot.id, next.cover.to) : grouped
          })
          setKept(failed)
          if (failed) return
          close(); notify('Pot saved.')
        }}/>
        : <AddPotForm document={document} formId={formId} onPlanChange={setCreates} onSave={(name, accountIds) => {
          const preview = planPotCreation(document.budget, name, accountIds)
          const newIds = new Map(accountIds.map(accountId => [accountId, crypto.randomUUID()]))
          setDocument(current => { const budget = createPotsForAccounts(current.budget, name, accountIds, newIds); return budget === current.budget ? current : { ...current, budget } })
          close(); notify(`Created ${countLabel(preview.create.length, 'pot')}.${preview.skip.length ? ` Skipped ${preview.skip.length} existing ${preview.skip.length === 1 ? 'pot' : 'pots'}.` : ''}`)
        }}/>}
    </Sheet>}
    {deleting && (() => {
      const removing = deleting.pot
      const references = potReferences(document, removing.id)
      const where = names.get(removing.accountId) ?? 'its account'
      if (potReferenceTotal(references)) return <Sheet className="north-foundation confirm-dialog" size="sm" title={`${removing.name} is still in use`} onClose={() => setDeleting(null)} footer={<button type="button" className="button button--primary" data-autofocus onClick={() => setDeleting(null)}>Keep pot</button>}>
        <div className="confirm-dialog-body"><p>{removing.name} can’t be deleted yet. It’s still used by {referenceLabels(references)}.</p><p>Move or remove those first, then delete the pot.</p></div>
      </Sheet>
      const covered = coveredBy(document, removing.id).map(id => pots.find(pot => pot.id === id)!.name)
      return <ConfirmDialog title={`Delete ${removing.name}?`} confirmLabel="Delete pot" cancelLabel="Keep pot" onCancel={() => setDeleting(null)} onConfirm={() => {
        const name = removing.name
        const failed = edit.apply(deleting.base, current => { const result = removePot(current, removing.id); return result.removed ? result.document : current })
        setDeleting(null); notify(failed ?? `${name} deleted.`)
      }}>
        <p>This deletes {removing.name} from {where}, along with its balance check. {covered.length ? `It’s the usual cover for ${list(covered)}, which will have none.` : 'Nothing else uses it.'} It can’t be undone.</p>
        {removing.main && <p>It’s {where}’s main balance, so the account will have none.</p>}
      </ConfirmDialog>
    })()}
  </div>
}
