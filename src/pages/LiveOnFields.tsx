import { useId, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { contentIcon, FieldError } from '../components/ui'
import { isLinked } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import { potBalance } from '../domain/potBalances'
import { shortAccountLabels } from './budgetLabels'
import { goalReached, NEW_POT, paydaysLeft, payPots, type LiveOnDraft, type LiveOnErrors, type PotPick } from './liveOnDraft'
import { pounds } from './spendingFormat'

type Props = { document: BudgetDocument; personId: string; today: string; draft: LiveOnDraft; opened: LiveOnDraft; errors: LiveOnErrors; onChange: (draft: LiveOnDraft) => void }

/** "Your pay varies" on the income form: the goal, then the pot for the rest, which makes a low month up. */
export function LiveOnFields({ document, personId, today, draft, opened, errors, onChange }: Props) {
  const id = useId()
  const set = (next: Partial<LiveOnDraft>) => onChange({ ...draft, ...next })
  const accounts = document.budget.accounts.filter(account => account.ownerPersonIds.includes(personId)).sort((a, b) => a.ownerPersonIds.length - b.ownerPersonIds.length)
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const pots = payPots(document, personId)
  const reached = goalReached(draft, opened), paydays = paydaysLeft(draft.left, draft.each)
  const choosePot = (potId: string) => {
    const held = potId && potId !== NEW_POT ? potBalance(document, potId, today).balancePence : undefined
    set({ rest: { ...draft.rest, potId }, held: held === undefined ? '' : (held / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })
  }
  const field = (key: keyof LiveOnErrors, children: (described: { 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode) => <div className="spending-field-wrap">
    {children(errors[key] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${key}` } : {})}
    {errors[key] && <FieldError id={`${id}-${key}`} alert>{errors[key]}</FieldError>}
  </div>
  const pot = (key: 'goal' | 'rest', pick: PotPick, choose: (potId: string) => void) => {
    const type = (next: Partial<PotPick>) => set({ [key]: { ...pick, ...next } })
    return field(key, described => <>
      <label className="spending-field">Goes to<select value={pick.potId} {...described} onChange={event => choose(event.target.value)}>
        <option value="" disabled>Choose a pot</option>
        {pots.map(row => <option key={row.id} value={row.id}>{row.name} · {labels.get(row.accountId) ?? 'Account'}</option>)}
        <option value={NEW_POT}>New pot…</option>
      </select></label>
      {pick.potId === NEW_POT && <div className="form-pair">
        <label className="spending-field">Pot name<input value={pick.name} autoComplete="off" {...described} onChange={event => type({ name: event.target.value })}/></label>
        <label className="spending-field">In<select value={pick.accountId} onChange={event => type({ accountId: event.target.value })}>{accounts.map(row => <option key={row.id} value={row.id}>{labels.get(row.id) ?? row.name}</option>)}</select></label>
      </div>}
    </>)
  }
  const money = (key: 'left' | 'each' | 'held', label: string) => field(key, described => <label className="spending-field">{label}<span className="budget-money-field"><input inputMode="decimal" autoComplete="off" value={draft[key]} {...described} onChange={event => set({ [key]: event.target.value })}/></span></label>)
  const goalName = pots.find(row => row.id === draft.goal.potId)?.name
  return <>
    <div className="form-check">
      <input type="checkbox" id={`${id}-on`} aria-describedby={`${id}-on-text`} checked={draft.on} onChange={event => set({ on: event.target.checked })}/>
      <div><label htmlFor={`${id}-on`}>Your pay varies</label><p className="supporting" id={`${id}-on-text`}>Plan on a set amount, whatever comes in. Payday asks how much did.</p></div>
    </div>
    {draft.on && <>
      <fieldset className="form-part form-part--divided"><legend>First, a goal</legend>
        {draft.goalOn && reached ? <>
          <p className="status status--item"><Check {...contentIcon}/>{goalName} is saved</p>
          <p className="supporting">Nothing more goes to it.</p>
          <button type="button" className="button button--quiet form-start" onClick={() => set({ goal: { ...draft.goal, potId: '' }, left: '', each: '' })}>Save for something else</button>
        </> : <>
          <div className="form-check"><input type="checkbox" id={`${id}-goal`} checked={draft.goalOn} onChange={event => set({ goalOn: event.target.checked })}/><label htmlFor={`${id}-goal`}>Save for something, then stop</label></div>
          {draft.goalOn && <>
            {pot('goal', draft.goal, potId => set({ goal: { ...draft.goal, potId } }))}
            <div className="form-pair">{money('left', 'Left to save')}{money('each', 'Each payday')}</div>
            <p className="supporting" aria-live="polite">{paydays && `${paydays.count === 1 ? 'One payday' : `${paydays.count} paydays`}, then it stops.${paydays.lastPence ? ` The last is ${pounds(paydays.lastPence)}.` : ''}`}</p>
          </>}
        </>}
      </fieldset>
      <fieldset className="form-part form-part--divided"><legend>Then the rest</legend>
        {pot('rest', draft.rest, choosePot)}
        {!isLinked(document, draft.rest.potId) && money('held', 'In it now')}
        <p className="supporting">When less than you live on comes in, this pot makes it up. Pots used only here stay off Home, Spending and Plan. Settings lists them.</p>
      </fieldset>
    </>}
  </>
}
