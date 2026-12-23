import { useId, useRef, useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from 'react'
import { Check, ChevronDown, CircleAlert } from 'lucide-react'
import { contentIcon, FieldError, MoveStep } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import { sayExtraMoves } from '../domain/bankExtra'
import { bankMakesStep, isStaleExtra, isStaleStep } from '../domain/bankMakes'
import { isFromBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { parsePence } from '../domain/cardTracker'
import { cameInto, confirmCame, extraSteps, liveOn, restoreExtra, tickExtra, whereItGoes, type ExtraStep } from '../domain/liveOn'
import { confirmPay, payState, restorePayRecord, snoozePay } from '../domain/payConfirmation'
import { movesLeft } from '../domain/paydayFlow'
import type { StepTick } from '../domain/transferTicks'
import { canSend, monthMoves } from '../domain/transfersRun'
import { noting, undoing, type Press } from '../domain/undo'
import { timeWhen } from '../formatting/time'
import { useBank } from '../state/bank'
import { useSharedEditing } from '../state/sharedEditing'
import { useBankCheck, type BankCheck } from '../state/useBankCheck'
import { extraLine, partMovedText } from './bankText'
import { shortAccountLabels } from './budgetLabels'
import { focusStep, parkFocus, useOnePress, useParkedFocus } from './onePress'
import { CHANGED_SINCE, madeUndo } from './placing'
import { plural, pounds } from './spendingFormat'
import { TransfersFrame } from './TransfersFrame'
import './PayIn.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  /** Whose pay it is: they live on a set amount. */
  person: string
  today: string
  /** On to the usual moves. */
  onMoves: () => void
  /** Out of changing an amount that has no moves of its own. */
  onCancel: () => void
  onClose: () => void
}

/** Your usual moves still to make this month, as Do my transfers has them. None for a month that's behind. */
const usualLeft = (document: BudgetDocument, month: string, person: string, today: string) => movesLeft(monthMoves(document, month, person, today).yours)
const usualWords = (count: number) => count === 1 ? 'your usual move' : `your ${count} moves`

/**
 * The step before the usual moves for someone who lives on a set amount: how much came in, then a move for each place the
 * rest goes, or from the pot that makes it up. Nothing says what the extra comes to.
 */
export function PayIn({ document, setDocument, month, person, today, onMoves, onCancel, onClose }: Props) {
  const signedIn = useSharedEditing()?.adultId, data = useBank()?.data, check = useBankCheck(document, today, { asks: true })
  const { show: showToast, hide: hideToast, toast } = useToast()
  const [changing, setChanging] = useState(false)
  const came = document.payConfirmations?.[month]?.[person]?.amountPence
  const steps = extraSteps(document, month, person, today)
  const turn = (change: () => void) => { parkFocus(); change() }

  const confirm = (pence: number) => {
    const press: Press = {}, now = new Date(), by = signedIn ?? person
    const recordIn = (current: BudgetDocument) => current.payConfirmations?.[month]?.[person]
    const change = (current: BudgetDocument) => pence === recordIn(current)?.amountPence ? current
      // What the bank moved for an amount said before keeps what it was for.
      : confirmCame(recordIn(current)?.amountPence === undefined ? current : sayExtraMoves(current, data, person, month), month, person, now, by, pence)
    const next = change(document)
    turn(() => {
      setDocument(noting(press, change))
      setChanging(false)
      // Exactly the amount you live on: nothing to do here.
      if (!extraSteps(next, month, person, today).length) return onMoves()
      if (next !== document) showToast('Pay confirmed', { label: 'Undo', onClick: () => { if (!madeUndo(setDocument, undoing(press, recordIn, (current, before) => restorePayRecord(current, month, person, recordIn(before))))) showToast(CHANGED_SINCE) } })
    })
  }
  const notYet = () => {
    // Confirmed already, by a move made: that stands, and only the amount waits.
    if (payState(document, month, person, today) !== 'confirmed') setDocument(current => snoozePay(current, month, person, today, new Date()))
    onClose()
  }
  if (came === undefined || changing || !steps.length) return <HowMuch key="how-much" {...{ document, month, person, today, came, check, toast, onClose }} onConfirm={confirm}
    second={came === undefined ? { label: 'Not yet', run: notYet } : { label: 'Cancel', run: () => turn(changing ? () => setChanging(false) : onCancel) }}/>
  return <ExtraMoves key="moves" {...{ document, setDocument, month, person, today, came, steps, check, toast, showToast, hideToast, onClose }} by={signedIn ?? person} onMoves={() => turn(onMoves)} onChange={() => turn(() => { hideToast(); setChanging(true) })}/>
}

type Shared = Pick<Props, 'document' | 'month' | 'person' | 'today' | 'onClose'> & { check: BankCheck; toast: ReactNode }

/** How much came in, and where it goes as it's typed. */
function HowMuch({ document, month, person, today, came, check, toast, second, onConfirm, onClose }: Shared & { came?: number; second: { label: string; run: () => void }; onConfirm: (pence: number) => void }) {
  useParkedFocus()
  const id = useId(), input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(came === undefined ? '' : (came / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  const [error, setError] = useState(false)
  const typed = parsePence(text), pence = typed !== null && typed >= 0 ? typed : undefined
  const rule = liveOn(document.budget, person, month)!
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (pence !== undefined) return onConfirm(pence)
    setError(true)
    input.current?.focus()
  }
  return <TransfersFrame count="Your pay" segments={[]} onClose={onClose} said="" toast={toast}>
    <div>
      <h1 tabIndex={-1}>How much came in?</h1>
      <p className="funnel-lede">You live on {pounds(rule.liveOnPence)}</p>
    </div>
    <div className="funnel-card card">
      <form className="pay-in__form" noValidate onSubmit={submit}>
        <label className="spending-field">Amount in<span className="budget-money-field"><input ref={input} inputMode="decimal" autoComplete="off" enterKeyHint="done" value={text} aria-invalid={error || undefined} aria-describedby={error ? `${id}-error` : `${id}-where`}
          onChange={event => { setText(event.target.value); setError(false) }}/></span></label>
        <button type="submit" className="button button--primary">Confirm</button>
        <button type="button" className="button button--quiet" onClick={second.run}>{second.label}</button>
        {error && <FieldError id={`${id}-error`} alert>Enter the amount that came in, such as 2,750.00.</FieldError>}
      </form>
      <div className="pay-in__where">
        <h2>Where it goes</h2>
        <div id={`${id}-where`} aria-live="polite">{pence === undefined ? <p className="supporting">Type what arrived to see where it goes.</p> : <WhereItGoes {...{ document, month, person, today, pence, check }}/>}</div>
      </div>
    </div>
  </TransfersFrame>
}

const paydaysText = (after: number) => !after ? 'The last one' : after === 1 ? '1 more payday after this' : `${after} more paydays after this`

function WhereItGoes({ document, month, person, today, pence, check }: Pick<Props, 'document' | 'month' | 'person' | 'today'> & { pence: number; check: BankCheck }) {
  const rule = liveOn(document.budget, person, month)!, goes = whereItGoes(document, month, person, pence, today)!
  const pot = (potId: string) => document.budget.pots.find(row => row.id === potId)?.name ?? 'Pot'
  const rest = pot(rule.restPotId), goal = rule.goal && pot(rule.goal.potId)
  // Confirming is what opens them, so the pay itself needn't be confirmed yet.
  const usual = canSend(confirmPay(document, month, person, new Date(0)), month, person, today) ? usualLeft(document, month, person, today) : undefined
  return <div className="pay-in__plan">
    {goes.goalPence > 0 && <p><strong>{pounds(goes.goalPence)}</strong> to {goal}<span className="supporting">{paydaysText(goes.goalAfter)}</span></p>}
    {goes.restPence > 0 && <p><strong>{pounds(goes.restPence)}</strong> to {rest}</p>}
    {goes.others?.map(({ potId, pence: went }) => <p key={potId}><strong>{pounds(Math.abs(went))}</strong> {went < 0 ? 'from' : 'to'} {pot(potId)}</p>)}
    {/* What the pot can give rests on its balance. */}
    {goes.topUpPence > 0 && isStaleStep(document, { kind: 'move', to: rule.restPotId }, check.stale) ? <p>From {rest}<span className="supporting">{check.line}</span></p> : goes.topUpPence > 0 && <p><strong>{pounds(goes.topUpPence)}</strong> from {rest}{!goes.shortPence && pence < rule.liveOnPence && <span className="supporting">Makes your pay up to {pounds(rule.liveOnPence)}</span>}</p>}
    {pence === rule.liveOnPence && !goes.topUpPence && <p>That’s what you live on, so there’s nothing to move.</p>}
    {goes.shortPence > 0 && !check.stale.has(rule.restPotId) && <p className="pay-in__short"><CircleAlert {...contentIcon}/><span>{rest} holds {pounds(goes.topUpPence)}, so you’d still be <strong>{pounds(goes.shortPence)}</strong> short</span></p>}
    {goes.goalMissed && pence !== rule.liveOnPence && <p className="supporting">Nothing to {goal} this payday</p>}
    {!!usual?.count && <p className="pay-in__then supporting">Then {usualWords(usual.count)}, {pounds(usual.pence)}</p>}
  </div>
}

type Recorded = { at: string; before?: StepTick }

/** The moves for what came in, each with Copy and Sent it, and the way on: skipped ones stay on Home. */
function ExtraMoves({ document, setDocument, month, person, today, came, steps, check, by, toast, showToast, hideToast, onMoves, onChange, onClose }: Shared & {
  setDocument: Props['setDocument']; came: number; steps: ExtraStep[]; by: string
  showToast: ReturnType<typeof useToast>['show']; hideToast: () => void; onMoves: () => void; onChange: () => void
}) {
  useParkedFocus()
  const { guard, record } = useOnePress(steps.map(step => ({ id: step.key, state: [step.amountPence, step.sentPence].join(':') })))
  const recorded = useRef(new Map<string, Recorded>()), toasted = useRef<string>(undefined)
  const [open, setOpen] = useState(false), listId = useId()
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const account = (id: string | null) => id && labels.get(id) || 'your pay account'
  const rule = liveOn(document.budget, person, month)!, goes = whereItGoes(document, month, person, came, today)!
  const usual = canSend(document, month, person, today) ? usualLeft(document, month, person, today).count : 0
  const all = steps.every(step => !step.amountPence), next = steps.findIndex(step => step.amountPence)
  /** The bank makes a move into or out of a linked pot, and one it can't be checked for has no amount to give. */
  const byBank = (step: ExtraStep) => step.kind === 'move' && bankMakesStep(document, { kind: 'move', to: step.potId! }), isHeld = (step: ExtraStep) => !!step.amountPence && isStaleExtra(document, steps, step, check.stale)
  const line = extraLine(document, steps, check)
  const tickIn = (current: BudgetDocument, key: string) => current.ticks?.[month]?.[key]

  /** Its amount, or what's left of it once part has gone. */
  const textOf = (step: ExtraStep) => {
    const pence = step.amountPence || step.done!.amountPence, more = step.sentPence !== undefined ? ' more' : ''
    const pot = document.budget.pots.find(row => row.id === step.potId)?.name ?? 'Pot'
    const way = step.kind === 'send' ? `to ${account(step.back ? cameInto(document, month, person) : step.accountId)}` : `${step.back ? 'from' : 'to'} ${pot}`
    return isHeld(step) ? `${step.kind === 'send' ? 'Send' : 'Move'} ${way}` : `${step.kind === 'send' ? 'Send' : 'Move'} ${pounds(pence)}${more} ${way}`
  }
  const notesOf = (step: ExtraStep) => !step.amountPence || isHeld(step) ? [] : [
    step.sentPence !== undefined ? byBank(step) ? partMovedText({ changedFrom: step.sentPence, amount: step.recordPence }) : `Changed, ${pounds(step.sentPence)} already ${step.kind === 'send' ? 'sent' : 'moved'}` : undefined,
    step.kind === 'move' && !step.back && step.potId === rule.goal?.potId ? paydaysText(goes.goalAfter) : undefined,
    step.kind === 'move' && step.back && came < rule.liveOnPence && !goes.shortPence ? `Makes your pay up to ${pounds(rule.liveOnPence)}` : undefined,
  ]
  const restore = (key: string, press: Recorded) => (current: BudgetDocument) => tickIn(current, key)?.at === press.at ? restoreExtra(current, month, key, press.before) : current
  const send = (step: ExtraStep) => {
    const press: Recorded = { at: new Date().toISOString() }
    let made = false
    focusStep(record(() => setDocument(current => {
      // Read again: the amount, or the move itself, can have just changed on another device.
      const now = extraSteps(current, month, person, today).find(row => row.key === step.key)
      made = now?.amountPence === step.amountPence && now.recordPence === step.recordPence
      if (!made) return current
      press.before = tickIn(current, step.key)
      return tickExtra(current, month, step, new Date(press.at), by)
    })))
    if (!made) return showToast(CHANGED_SINCE.replace('undone', 'recorded'))
    recorded.current.set(step.key, press)
    toasted.current = step.key
    showToast(`${pounds(step.amountPence)} ${step.kind === 'send' ? 'sent' : 'moved'}`, { label: 'Undo', onClick: () => { if (!madeUndo(setDocument, restore(step.key, press))) showToast(CHANGED_SINCE) } })
  }
  const undo = (step: ExtraStep) => {
    const press = recorded.current.get(step.key)
    focusStep(record(() => setDocument(current => press && tickIn(current, step.key)?.at === press.at ? restore(step.key, press)(current) : restoreExtra(current, month, step.key, undefined))))
    if (toasted.current === step.key) hideToast()
  }
  const row = (step: ExtraStep) => <MoveStep key={step.key} stepId={step.key} text={textOf(step)} notes={notesOf(step)} copyPence={step.amountPence} done={!step.amountPence}
    state={step.done && `${step.kind === 'send' ? 'Sent' : 'Moved'} ${timeWhen(step.done.at, today)}`}
    planOnly={isHeld(step)} onSent={byBank(step) ? undefined : () => send(step)} onUndo={step.done && isFromBank(step.done) ? undefined : () => undo(step)}/>

  return <TransfersFrame count="Your pay" segments={steps.map((step, index) => !step.amountPence ? 'done' : index === next ? 'now' : 'todo')} ended onClose={onClose} guard={guard} said={`${steps.filter(step => !step.amountPence).length} of ${steps.length} made`} toast={toast}>
    <div>
      <h1 tabIndex={-1}>{!usual ? all ? 'Your pay is sorted' : 'Where your pay goes' : all ? 'Now your usual moves' : 'Before your usual moves'}</h1>
      <p className="pay-in__came supporting"><span>{pounds(came)} came in</span><button type="button" className="button button--quiet" onClick={onChange}>Change</button></p>
      {line && <p className="supporting">{line}</p>}
    </div>
    <div className="funnel-card card">
      {all && <button type="button" className="button button--quiet steps-toggle" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen(!open)}><Check {...contentIcon}/>{steps.length === 1 ? 'The move is made' : `All ${steps.length} moves made`}<ChevronDown className="chevron" {...contentIcon}/></button>}
      {(!all || open) && <ol className="steps" id={listId} aria-label={`Moves for your pay, ${plural(steps.length, 'move')}`}>{steps.map(row)}</ol>}
    </div>
    <div className="funnel-actions">
      <button type="button" className={`button button--${all ? 'primary' : 'outline'}`} onClick={usual ? onMoves : onClose}>{!usual ? 'Back to Home' : `${all ? 'Do' : 'Skip to'} ${usualWords(usual)}`}</button>
    </div>
  </TransfersFrame>
}
