import { useId, useState, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { contentIcon, FieldError } from '../../components/ui'
import type { BudgetDocument } from '../../domain/budgetDocument'
import type { Option } from '../../domain/setup/matching'
import type { PotChange } from '../../domain/setup/preview'
import { sectionOf, type ConflictSection } from '../../domain/setup/preview'
import { byAccount, sameWords } from '../../domain/setup/words'
import { formatGBP } from '../../formatting/money'

/** What guided setup's steps are made of. */

const money = (pence: number | undefined) => pence === undefined ? '–' : formatGBP(pence / 100)

export const Head = ({ title, lede }: { title: string; lede?: string }) => <div className="funnel-head setup-head"><h1 tabIndex={-1}>{title}</h1>{lede && <p className="funnel-lede">{lede}</p>}</div>
export const Actions = ({ main, quiet }: { main: ReactNode; quiet?: ReactNode }) => <div className="funnel-actions">{main}{quiet && <span className="row">{quiet}</span>}</div>

/** Radios drawn as buttons, each with what it means under it. */
export function Answers({ name, options, answer, isWrong = false, describedBy, onAnswer }: { name: string; options: readonly Option[]; answer?: string; isWrong?: boolean; describedBy?: string; onAnswer: (id: string) => void }) {
  return <div className={`setup-answers${isWrong ? ' is-wrong' : ''}`}>{options.map(option => <label key={option.id} className="pot-option setup-answer">
    <input type="radio" name={name} value={option.id} checked={answer === option.id} aria-describedby={describedBy} onChange={() => onAnswer(option.id)}/>
    <span>{option.label}<small>{option.suggested && 'Suggested · '}{option.detail}</small></span><Check className="pot-option__tick" {...contentIcon}/>
  </label>)}</div>
}

/** One question, of step 3 or 4: the pot, what happened, what each side has, then the answers that fit. */
export type Question = { key: string; title: string; say: string; options: readonly Option[]; answer?: string; note?: string; rows?: ReadonlyArray<{ potId: string; label: string; north?: number; bank: number }>; covers?: readonly string[] }
export function Ask({ question: { key, title, say, options, answer, note, rows = [], covers }, where, bank, isWrong, onAnswer, onSplit }: { question: Question; where?: string; bank: string; isWrong: boolean; onAnswer: (id: string) => void; onSplit?: () => void }) {
  const name = useId(), errorId = useId()
  return <fieldset className="setup-ask card" data-ask={key}>
    <legend className="visually-hidden">{[title, where].filter(Boolean).join(', ')}</legend>
    <p className="setup-ask__pot"><strong>{title}</strong>{where && <span className="supporting">{where}</span>}</p>
    <p className="setup-ask__say">{say}</p>
    {rows.length > 0 && <table className="setup-ask__rows"><thead><tr><td/><th scope="col">North</th><th scope="col">{bank}</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.potId}><th scope="row">{row.label}</th><td>{money(row.north)}</td><td>{money(row.bank)}</td></tr>)}</tbody></table>}
    {options.length > 0 && <Answers name={name} options={options} answer={answer} isWrong={isWrong} describedBy={isWrong ? errorId : undefined} onAnswer={onAnswer}/>}
    {isWrong && <FieldError id={errorId}>Choose an answer to go on</FieldError>}
    {note && <p className="note">{note}</p>}
    {covers && onSplit && <button type="button" className="button button--quiet setup-ask__split" onClick={onSplit}>Answer one at a time</button>}
  </fieldset>
}

const TITLES: Record<ConflictSection, string> = { 'to-answer': 'For you to answer', suggested: 'North’s suggestions', 'nothing-to-choose': 'Nothing to choose' }
/** What only the person can say, then what North suggests, then what has nothing to choose. */
export const Questions = <T extends Question>({ questions, children }: { questions: readonly T[]; children: (question: T) => ReactNode }) =>
  <>{(Object.keys(TITLES) as ConflictSection[]).map(section => {
    const mine = questions.filter(row => sectionOf({ options: [...row.options] }) === section)
    return mine.length > 0 && <section key={section} className="setup-section"><h2 className="section-title">{TITLES[section]}</h2>{mine.map(children)}</section>
  })}</>

/** Each pot's figures before and after, under its account. Now and After head each card once. */
export function Changes({ title, changes, document, onChangeAnswer }: { title: string; changes: readonly PotChange[]; document: BudgetDocument; onChangeAnswer?: (key: string) => void }) {
  if (!changes.length) return null
  return <section className="setup-section"><h2 className="section-title">{title}</h2>{byAccount(document, changes).map(({ accountId, name, rows }) => <div key={accountId} className="setup-group">
    <h3 className="pot-group">{name}</h3>
    <div className="card"><table className="setup-changes"><thead><tr><td/><th scope="col">Now</th><th scope="col">After</th></tr></thead>
      {rows.map(row => <tbody key={row.potId}>
        <tr><th scope="rowgroup" colSpan={3}><span className="setup-changes__pot">{row.name}</span><span className="note">{row.why}</span></th></tr>
        {row.lines.map(line => <tr key={line.key} className={line.now === line.after ? 'is-same' : undefined}><th scope="row">{line.label}</th><td>{money(line.now)}</td><td>{money(line.after)}</td></tr>)}
        {row.conflict && onChangeAnswer && <tr className="setup-changes__answer"><td colSpan={3}><button type="button" className="button button--quiet" aria-label={`Change answer, ${row.name}`} onClick={() => onChangeAnswer(row.conflict!)}>Change answer</button></td></tr>}
      </tbody>)}
    </table></div>
  </div>)}</section>
}

/** The pots whose figures stay as they are, closed. */
export function Same({ changes, document }: { changes: readonly PotChange[]; document: BudgetDocument }) {
  const [isOpen, setIsOpen] = useState(false), id = useId()
  if (!changes.length) return null
  return <div className="setup-same card">
    <button type="button" className="setup-same__fold" aria-expanded={isOpen} aria-controls={id} onClick={() => setIsOpen(!isOpen)}>{sameWords(changes.length)}<ChevronDown className="chevron" {...contentIcon}/></button>
    <div id={id} hidden={!isOpen}>{byAccount(document, changes).map(({ accountId, name, rows }) => <table key={accountId}>
      <thead><tr><th scope="col">{name}</th><th scope="col">In the pot</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.potId}><th scope="row">{row.name}</th><td>{money(row.after.held)}</td></tr>)}</tbody>
    </table>)}</div>
  </div>
}
