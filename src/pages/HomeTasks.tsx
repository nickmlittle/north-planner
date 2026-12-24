import { useState, type HTMLAttributes, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { HomeTarget, HouseholdTask } from '../domain/householdState'
import { taskDetail, taskTitle, type TaskWords } from './homeTaskText'

type Actions = TaskWords & { onOpen: (target: HomeTarget, task?: HouseholdTask) => void; onQuickAnswer: (task: HouseholdTask) => void }

/** A renewal's Same price, or a price rise's Keep it, answered where it stands. */
export function SamePrice({ task, onQuickAnswer }: { task: HouseholdTask; onQuickAnswer: (task: HouseholdTask) => void }) {
  if (task.kind !== 'renewal' && task.kind !== 'price-rise') return null
  return <button type="button" className="button button--quiet button--small home-task-quick" onClick={() => onQuickAnswer(task)} aria-label={`${task.action}: ${task.title}`}>{task.action}</button>
}

/** One to-do. `household`: it's among the household's. `label` names its side on the row, where no heading does. */
function TaskRow({ task, household, label, onOpen, onQuickAnswer, ...words }: Actions & { task: HouseholdTask; household: boolean; label?: string }) {
  // Waiting on someone's pay: said, not offered.
  if (task.waitingFor) return <li className="task task-waiting">
    <div className="task-link"><span className="task-text"><span className="task-title">{taskTitle(task, words)}</span>
      <span className="task-meta supporting">{[label ?? (household ? 'Household' : ''), `waiting for ${task.waitingFor}`].filter(Boolean).join(' · ')}</span></span></div>
  </li>
  const said = [label, taskDetail(task, household && !task.mixed, words)].filter(Boolean).join(' · '), meta = said.charAt(0).toUpperCase() + said.slice(1)
  return <li className="task">
    <button type="button" className="task-link" onClick={() => onOpen(task.target, task)}>
      <span className="task-text"><span className="task-title">{taskTitle(task, words)}</span>{meta && <span className="task-meta supporting">{meta}{task.note && <><br/>{task.note}</>}</span>}</span>
      <ChevronRight className="chevron" {...contentIcon}/>
    </button>
    <SamePrice task={task} onQuickAnswer={onQuickAnswer}/>
  </li>
}

/** A row that isn't one of `householdState`'s tasks: approving a bank again, finishing setting one up, and what Update would go through. */
export function LinkRow({ title, meta, onClick }: { title: string; meta: string; onClick: () => void }) {
  return <li className="task"><button type="button" className="task-link" onClick={onClick}>
    <span className="task-text"><span className="task-title">{title}</span><span className="task-meta supporting">{meta}</span></span>
    <ChevronRight className="chevron" {...contentIcon}/>
  </button></li>
}

/** A section's own to-dos, from tablet up. `first` and `last`: a row (`LinkRow`) either side of them. */
export function SectionTasks({ tasks, waiting = [], title, household, first, last, ...actions }: Actions & { first?: ReactNode; last?: ReactNode; tasks: HouseholdTask[]; waiting?: HouseholdTask[]; title: string; household: boolean }) {
  if (!tasks.length && !waiting.length && !first && !last) return null
  return <ul className="home-tasks" aria-label={`${title}: things to do`}>
    {first}
    {tasks.map(task => <TaskRow key={task.key} task={task} household={household} {...actions}/>)}
    {waiting.map(task => <TaskRow key={task.key} task={task} household={household} {...actions}/>)}
    {last}
  </ul>
}

/**
 * Phones: every to-do in one list under the card, each labelled with its side. `limit` of them show, then Show N
 * more; one more than the limit is shown rather than hidden behind a row as tall. A limit of none folds them all.
 * `first`: a row above them, whatever the limit. `last`: one below them all, once they all show. `keep`: its tab shows for today's card alone, so the section stays with no rows in it.
 */
export function TodoList({ rows, waiting = [], limit, first, last, panel, keep, ...actions }: Actions & { first?: ReactNode; last?: ReactNode; rows: { task: HouseholdTask; label: string; household: boolean }[]; waiting?: { task: HouseholdTask; label: string; household: boolean }[]; limit: number; panel?: HTMLAttributes<HTMLElement>; keep?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  if (!rows.length && !waiting.length && !first && !last && !keep) return null
  const canExpand = rows.length > limit + 1
  const shown = canExpand && !expanded ? rows.slice(0, limit) : rows
  return <section className="home-list" aria-labelledby="home-list-title" {...panel}>
    <h2 className="section-title" id="home-list-title">To do</h2>
    {(rows.length > 0 || waiting.length > 0 || first || last) && <ul className="home-tasks" id="home-task-list">
      {first}
      {shown.map(row => <TaskRow key={row.task.key} {...row} {...actions}/>)}
      {waiting.map(row => <TaskRow key={row.task.key} {...row} {...actions}/>)}
      {(!canExpand || expanded) && last}
    </ul>}
    {canExpand && <button type="button" className="button button--quiet button--small home-task-more" aria-expanded={expanded} aria-controls="home-task-list" onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Show less' : limit ? `Show ${rows.length - limit} more` : `${rows.length} other things to do`}<ChevronDown className="chevron" {...contentIcon}/>
    </button>}
  </section>
}
