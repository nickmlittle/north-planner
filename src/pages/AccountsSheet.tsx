import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { contentIcon, FieldError, Sheet } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { accountGroups, approvals, metaText, toBringIn, typeText, type AccountFreshness } from '../domain/freshness'
import type { Freshness } from '../state/useFreshness'
import { bankOf } from './cardLabels'
import { AccountBalance } from './CheckPots'
import './OneUpdate.css'

/**
 * Every account with what it was last updated by and when, from Home's line. A computer's button starts Update while
 * there's something to bring in. Otherwise, and on a phone, it asks the banks again.
 */
export function AccountsSheet({ document, freshness: { rows, viewer, today }, onPhone, checking, onCheckNow, onUpdate, onOpen, onApprove, onClose, returnFocusTo }: {
  document: BudgetDocument
  freshness: Freshness
  onPhone: boolean
  /** The banks are being asked. */
  checking: boolean
  onCheckNow: () => void
  onUpdate: () => void
  /** One the viewer brings in, on its own. */
  onOpen: (row: AccountFreshness) => void
  /** Gives what went wrong, if anything did. */
  onApprove: (connectionId: string) => Promise<string | undefined>
  onClose: () => void
  returnFocusTo: () => HTMLElement | null | undefined
}) {
  const [problem, setProblem] = useState<string>()
  const groups = accountGroups(rows, viewer, document), theirs = (row: AccountFreshness) => row.side !== 'household' && row.side !== viewer && viewer !== 'both'
  const canOpen = (row: AccountFreshness) => row.way !== 'automatic' && !theirs(row) && !(onPhone && row.way === 'on-the-computer')
  const walks = toBringIn(rows, viewer, { onPhone }).length > 0 && !onPhone
  return <Sheet title="Accounts" className="north-foundation accounts-sheet" onClose={onClose} dismissOnScrim returnFocusTo={returnFocusTo}
    footer={walks ? <button type="button" className="button button--primary" onClick={onUpdate}>Update</button>
      : <button type="button" className="button button--outline" disabled={checking} onClick={onCheckNow}>{checking ? 'Checking…' : 'Check now'}</button>}>
    <div className="accounts">
      {approvals(rows, viewer, document, today).map(({ connectionId, title, text, canApprove }) => <section key={connectionId} className="account-fix">
        <span className="task-text"><span className="task-title">{title}</span><span className="task-meta supporting">{text}</span></span>
        {canApprove && <button type="button" className="button button--outline button--small" onClick={() => { setProblem(undefined); void onApprove(connectionId).then(setProblem) }}>Approve again</button>}
      </section>)}
      {problem && <FieldError alert>{problem}</FieldError>}
      {groups.map(group => <section key={group.title}>
        <h3 className="pot-group">{group.title}</h3>
        <ul className="home-tasks">{group.rows.map(row => {
          const text = <span className="task-text"><span className="task-title">{row.name}</span><span className="task-meta supporting">{metaText(row, today, { onPhone: onPhone && !theirs(row) })}</span></span>
          return <li key={row.accountId} className="task">{canOpen(row)
            ? <button type="button" className="task-link" onClick={() => onOpen(row)}>{text}<ChevronRight className="chevron" {...contentIcon}/></button>
            : <div className="task-link">{text}</div>}</li>
        })}</ul>
      </section>)}
    </div>
  </Sheet>
}

/** A typed account's balances, over Home. */
export function BalanceSheet({ row, document, setDocument, today, onSaved, onClose, returnFocusTo }: Pick<Parameters<typeof AccountBalance>[0], 'document' | 'setDocument' | 'today' | 'onSaved'> & { row: AccountFreshness; onClose: () => void; returnFocusTo: () => HTMLElement | null | undefined }) {
  return <Sheet title={row.name} className="north-foundation accounts-sheet" onClose={onClose} returnFocusTo={returnFocusTo}>
    <p>{typeText(bankOf(document, row.accountId))}</p>
    <AccountBalance document={document} setDocument={setDocument} accountId={row.accountId} today={today} ready onSaved={onSaved}/>
  </Sheet>
}
