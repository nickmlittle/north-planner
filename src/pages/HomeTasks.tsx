import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { HomeTarget, HouseholdTask } from '../domain/householdState'
import { taskDetail, taskTitle, type TaskWords } from './homeTaskText'

type Actions = TaskWords & { onOpen: (target: HomeTarget, task?: HouseholdTask) => void; onSamePrice: (task: HouseholdTask) => void }

/** A renewal's Same price, answered where it stands. */
export function SamePrice({ task, onSamePrice }: { task: HouseholdTask; onSamePrice: (task: HouseholdTask) => void }) {
  if (task.kind !== 'renewal') return null
  return <button type="button" className="button button--quiet button--small home-task-quick" onClick={() => onSamePrice(task)} aria-label={`${task.action}: ${task.title}`}>{task.action}</button>
}

/** One to-do. `side` is the heading it comes under; `labelled` says it on the row too, where the list has no such heading. */
function TaskRow({ task, side, labelled, onOpen, onSamePrice, ...words }: Actions & { task: HouseholdTask; side: string; labelled?: boolean }) {
  const meta = [labelled ? side : '', taskDetail(task, side, words)].filter(Boolean).join(' · ')
  return <li className="task">
    <button type="button" className="task-link" onClick={() => onOpen(task.target, task)}>
      <span className="task-text"><span className="task-title">{taskTitle(task, words)}</span>{meta && <span className="task-meta supporting">{meta}</span>}</span>
      <ChevronRight className="chevron" {...contentIcon}/>
    </button>
    <SamePrice task={task} onSamePrice={onSamePrice}/>
  </li>
}

/** A section's own to-dos, from tablet up. */
export function SectionTasks({ tasks, side, ...actions }: Actions & { tasks: HouseholdTask[]; side: string }) {
  if (!tasks.length) return null
  return <ul className="home-tasks" aria-label={`${side}: things to do`}>
    {tasks.map(task => <TaskRow key={task.key} task={task} side={side} {...actions}/>)}
  </ul>
}

/**
 * Phones: every to-do in one list under the card, each labelled with its side. `limit` of them show, then Show N
 * more; one more than the limit is shown rather than hidden behind a row as tall. A limit of none folds them all.
 */
export function TodoList({ rows, limit, ...actions }: Actions & { rows: { task: HouseholdTask; label: string }[]; limit: number }) {
  const [expanded, setExpanded] = useState(false)
  if (!rows.length) return null
  const canExpand = rows.length > limit + 1
  const shown = canExpand && !expanded ? rows.slice(0, limit) : rows
  return <section className="home-list" aria-labelledby="home-list-title">
    <h2 className="section-title" id="home-list-title">To do</h2>
    <ul className="home-tasks" id="home-task-list">
      {shown.map(({ task, label }) => <TaskRow key={task.key} task={task} side={label} labelled {...actions}/>)}
    </ul>
    {canExpand && <button type="button" className="button button--quiet button--small home-task-more" aria-expanded={expanded} aria-controls="home-task-list" onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Show less' : limit ? `Show ${rows.length - limit} more` : `${rows.length} other things to do`}<ChevronDown className="chevron" {...contentIcon}/>
    </button>}
  </section>
}
