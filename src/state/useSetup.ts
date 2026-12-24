import { useCallback, useContext, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { changesSince } from '../domain/setup/afterwards'
import { previewSetup, type PotChange, type Preview } from '../domain/setup/preview'
import { lookBackFrom, readDraft, withAddedPots, type SetupDraft } from '../domain/setup/setupData'
import { stepToOpen } from '../domain/setup/steps'
import { finishSetup, readAccountRows, readSetup, saveSetupDraft, type AccountRows, type SetupRows } from './accountsApi'
import { useBank } from './bank'
import { setupDataFor } from './bankRows'
import type { HouseholdBudgetScope } from './householdBudgetApi'
import { refreshConnection } from './refreshConnection'
import { useSharedEditing } from './sharedEditing'
import { SharedRecoveryContext, useSaveLanded } from './sharedRecovery'
import { TRY_AGAIN } from './useApprove'

export type SetupPlace = 'match' | 'balances' | 'finish'
/** What the server had when it was last asked. `since` is how far back the moves go. */
type Look = { found: SetupRows; household: AccountRows; since: string }
/** Why Finish hasn't: the bank didn't answer, or `problem` says. */
export type FinishState = { kind: 'idle' | 'checking' | 'lost' } | { kind: 'failed'; problem: string }
export type SetupWork = {
  place: SetupPlace
  preview: Preview
  draft: SetupDraft
  found: SetupRows
  /** The budget without the bank, which is what setup works from. */
  saved: BudgetDocument
  /** The day this was started, when it's being gone on with. */
  startedOn?: string
  /** What the bank brought when Finish looked again, still to be seen. */
  news?: PotChange[]
  finish: FinishState
  /** The last answer hasn't reached the server. */
  unsaved: boolean
  change: (next: SetupDraft) => void
  go: (place: SetupPlace) => void
  seeAll: () => void
  press: () => void
}

const RETRY_MS = 5000

/**
 * One run of guided setup, from the connection having been read to Finish. The answers so far are kept on the server as they
 * are given, so it goes on from there on any device. The figures are worked out again from every change to the budget, by
 * either adult, and from every newer look at the bank.
 *
 * `onFinished` is called once it's done, however often Finish was pressed. `onEnded`: the bank has to be approved again first.
 */
export function useSetup({ document, setDocument, scope, connectionId, onFinished, onEnded }: {
  document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; scope: HouseholdBudgetScope; connectionId: string
  onFinished: (preview: Preview, setupId: string) => void; onEnded: () => void
}): { kind: 'loading' } | { kind: 'failed'; again: () => void } | { kind: 'ready'; work: SetupWork } {
  const shared = useSharedEditing(), bank = useBank(), saveLanded = useSaveLanded(), recovery = useContext(SharedRecoveryContext), today = localDate()
  // A save that's held up has no base to give, so the budget as it last was stands in.
  const base = useMemo(() => shared?.capture()?.document, [shared, document]) // eslint-disable-line react-hooks/exhaustive-deps -- `document` changes with what is captured
  const [kept, setKept] = useState(base)
  if (base && base !== kept) setKept(base)
  const saved = base ?? kept
  const now = useRef({ saved, shared, recovery, onFinished, onEnded })
  useEffect(() => { now.current = { saved, shared, recovery, onFinished, onEnded } })

  const [look, setLook] = useState<Look | 'failed'>()
  const [draft, setDraft] = useState<SetupDraft>()
  const [place, setPlace] = useState<SetupPlace>()
  const [news, setNews] = useState<PotChange[]>()
  const [finish, setFinish] = useState<FinishState>({ kind: 'idle' })
  const [startedOn, setStartedOn] = useState<string>()
  const pressing = useRef(false)

  // ——— Reading ———
  const read = useCallback(async (): Promise<Look | undefined> => {
    const budget = now.current.shared?.capture()?.document ?? now.current.saved
    if (!budget) return undefined
    const since = lookBackFrom(budget, localDate()), found = await readSetup(scope, connectionId, since)
    if (found.kind !== 'loaded') return undefined
    // After setup's own, so both have the bank's latest.
    const household = await readAccountRows(scope)
    return household.kind === 'loaded' ? { found, household, since } : undefined
  }, [scope, connectionId])
  const at = (from: Look, budget: BudgetDocument, answers: SetupDraft) =>
    previewSetup(budget, setupDataFor(from.found, from.household, budget, scope.adultId, from.since), answers, localDate())

  const preview = useMemo(() => look && look !== 'failed' && saved && draft ? at(look, saved, draft) : undefined, [look, saved, draft, today]) // eslint-disable-line react-hooks/exhaustive-deps -- `at` changes only with the scope, which starts again

  // ——— Keeping the answers ———
  /** One save at a time, the newest answers last. What's waiting is sent again until it lands. */
  const saving = useRef<{ setupId?: string; waiting?: SetupDraft; busy?: Promise<void> }>({})
  const [unsaved, setUnsaved] = useState(false)
  const send = useCallback((): Promise<void> => {
    const queue = saving.current
    if (queue.busy) return queue.busy
    const run = async () => {
      while (queue.waiting && queue.setupId) {
        const sending = queue.waiting, answer = await saveSetupDraft(scope, queue.setupId, sending)
        // Refused: it was finished or undone on another device, so there's nothing left to keep.
        if (answer.kind === 'failed') { setUnsaved(true); return }
        if (queue.waiting === sending) queue.waiting = undefined
      }
      setUnsaved(false)
    }
    queue.busy = run().finally(() => { queue.busy = undefined })
    return queue.busy
  }, [scope])
  useEffect(() => {
    if (!unsaved) return
    const timer = window.setInterval(() => { void send() }, RETRY_MS)
    return () => window.clearInterval(timer)
  }, [unsaved, send])

  const open = useCallback(async () => {
    const next = await read()
    if (!next) { setLook(before => before && before !== 'failed' ? before : 'failed'); return }
    const queue = saving.current, isFirst = queue.setupId !== next.found.setup.id
    queue.setupId = next.found.setup.id
    // Answers given here and not yet sent are newer than the server's.
    if (isFirst || !queue.waiting && !queue.busy) {
      const answers = readDraft(next.found.setup.draft)
      setDraft(answers)
      if (isFirst) {
        const budget = now.current.shared?.capture()?.document ?? now.current.saved!
        setPlace(stepToOpen(at(next, budget, answers), answers))
        setStartedOn(answers.startedOn)
      }
    }
    setLook(next)
  }, [read]) // eslint-disable-line react-hooks/exhaustive-deps -- as above
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the setup arrives after the request
    void open()
    const onReturn = () => { if (window.document.visibilityState === 'visible' && !pressing.current) void open() }
    window.document.addEventListener('visibilitychange', onReturn)
    return () => window.document.removeEventListener('visibilitychange', onReturn)
  }, [open])

  const keep = (next: SetupDraft) => {
    const answers = { ...next, startedOn: next.startedOn ?? localDate() }
    setDraft(answers)
    saving.current.waiting = answers
    void send()
  }

  // ——— Finish ———
  const work = async (checked: Preview, answers: SetupDraft, setupId: string): Promise<FinishState> => {
    const isDone = async () => {
      const rows = await readAccountRows(scope)
      return rows.kind === 'loaded' && rows.connections.find(row => row.id === connectionId)?.finishedSetup?.id === setupId
    }
    const refreshed = await refreshConnection(scope, connectionId)
    if (refreshed === 'ended') { now.current.onEnded(); return { kind: 'idle' } }
    if (refreshed === 'lost') return { kind: 'lost' }
    // It may have been finished already, by a press whose answer never came or on another device. Reading setup now would start another.
    if (await isDone()) { now.current.onFinished(checked, setupId); return { kind: 'idle' } }
    // The other adult may have saved while this page stayed open. With something of this device's still to save there's no going past it.
    if (now.current.recovery?.save === 'saved') await now.current.recovery.refresh()
    const next = await read(), budget = now.current.shared?.capture()?.document
    if (!next) return { kind: 'lost' }
    if (!budget) return { kind: 'failed', problem: NOT_SAVED }
    // Undone, or finished and started again, somewhere else: these answers belong to a run that's over.
    if (next.found.setup.id !== setupId) { await open(); return { kind: 'idle' } }
    const latest = at(next, budget, answers), { changes, asks } = changesSince(checked, latest)
    setLook(next)
    if (asks.length || changes.length) { setNews(asks.length ? undefined : changes); return { kind: 'idle' } }
    // The one part of setup that is the budget's own. It has to be there before anything is linked to it.
    if (latest.document !== budget) {
      setDocument(current => withAddedPots(current, latest.matching.added))
      if (!await saveLanded()) return { kind: 'failed', problem: NOT_SAVED }
    }
    const answer = await finishSetup(scope, setupId, latest.answers)
    // The answer may be all that was lost.
    if (answer.kind !== 'done' && !await isDone()) return { kind: 'failed', problem: TRY_AGAIN }
    await bank?.reload()
    now.current.onFinished(latest, setupId)
    return { kind: 'idle' }
  }

  // Someone else's edit, or a newer look, can open a question on a step that's gone by, or settle every one on this. It then
  // stays there: answering it isn't going on.
  const shown = !preview || !place ? place : preview.blocks.match.length ? 'match' : place === 'finish' && preview.blocks.balances.length ? 'balances' : place === 'balances' && !preview.conflicts.length ? 'finish' : place
  if (shown !== place) setPlace(shown)

  if (look === 'failed') return { kind: 'failed', again: () => { setLook(undefined); void open() } }
  if (!look || !draft || !shown || !preview || !saved) return { kind: 'loading' }
  return { kind: 'ready', work: {
    place: shown, preview, draft, found: look.found, saved, finish, unsaved,
    ...startedOn ? { startedOn } : {}, ...news && shown === 'finish' ? { news } : {},
    change: next => keep({ ...next, reached: shown }),
    go: next => { setNews(undefined); setFinish({ kind: 'idle' }); setPlace(next); keep({ ...draft, reached: next }) },
    seeAll: () => setNews(undefined),
    press: () => {
      if (pressing.current) return
      pressing.current = true
      setFinish({ kind: 'checking' })
      void work(preview, draft, look.found.setup.id).then(setFinish, () => setFinish({ kind: 'failed', problem: TRY_AGAIN })).finally(() => { pressing.current = false })
    },
  } }
}
const NOT_SAVED = 'North couldn’t save your budget first, so nothing has changed. Try again.'
