import type { AccountData } from '../accountData'
import { isoTime, nameMoves } from '../bankMoveNames'
import type { BudgetDocument } from '../budgetDocument'
import { extraPot } from '../extraKeys'
import type { PotChange, Preview } from './preview'

/** What's new when Finish checks the bank once more, and what undoing a finished setup would do. */

/**
 * What changed between what someone checked and what a newer look at the bank gives: "One more change". `asks` is what has to
 * be answered before finishing now. Nothing new means it can finish.
 */
export function changesSince(checked: Preview, now: Preview): { changes: PotChange[]; asks: string[] } {
  const from = isoTime(checked.lookedBackAt), known = new Set(checked.claims.flatMap(row => row.moves))
  const changes = now.changes.flatMap((row): PotChange[] => {
    const before = checked.changes.find(other => other.potId === row.potId)
    if (before && JSON.stringify(before.after) === JSON.stringify(row.after)) return []
    const was = before?.after ?? row.now, why = [...new Set(now.claims.filter(claim => claim.potId === row.potId && isoTime(claim.at) >= from && !claim.moves.every(id => known.has(id))).map(claim => claim.why))]
    const keys = (['held', 'out', 'into', 'left'] as const).filter(key => was[key] !== row.after[key] || key === 'left' && row.after.left !== undefined)
    const labels = new Map([...before?.lines ?? [], ...row.lines].map(line => [line.key, line.label]))
    const names = { held: row.main ? 'Main balance' : 'In the pot', out: 'To move', into: 'To move in', left: 'Left' }
    const zero = (key: typeof keys[number], value: number | undefined) => value ?? (key === 'into' || key === 'out' ? 0 : undefined)
    return [{
      ...row, now: was, changes: true, moveIn: (row.after.into ?? 0) > (was.into ?? 0) ? row.after.into! : 0, why: why.join(', and ') || row.why,
      lines: keys.map(key => ({ key, label: labels.get(key) ?? names[key], ...zero(key, was[key]) === undefined ? {} : { now: zero(key, was[key])! }, ...zero(key, row.after[key]) === undefined ? {} : { after: zero(key, row.after[key])! } })),
    }]
  })
  return { changes, asks: [...now.blocks.match, ...now.blocks.balances] }
}

/**
 * What undoing would do. It can't be done once money has moved in or out of one of the setup's pots after Finish: `late` is
 * that move. Payday moves made since the bank was connected are open again, for someone to tick, setup's agreed ones too.
 * The server decides again when it's done, and knows of moves in pots that aren't linked.
 */
export function undoEffect(document: BudgetDocument, data: AccountData, finished: { finishedAt: string; countsFrom: string; connectedAt?: string }): { late?: { potId: string; at: string }; reopened: Array<{ potId: string; pence: number; at: string }> } {
  const from = isoTime(finished.countsFrom), end = Date.parse(finished.finishedAt), since = Date.parse(finished.connectedAt ?? from)
  const mine = new Map(data.links.filter(link => link.countsFrom === from).map(link => [link.sourceId, link.potId]))
  const late = data.moves.filter(move => mine.has(move.sourcePotId) && Date.parse(move.at) > end).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0]
  const reopened = nameMoves(document, data).flatMap(move => {
    // One agreed in setup has its step as an answer.
    const step = move.answer ?? (move.name === 'payday' ? move.planned : undefined)
    if (step?.kind !== 'planned' || !('stepKey' in step) || Date.parse(move.at) < since) return []
    // Someone's own tick stands, so it isn't open again.
    const { month, stepKey } = step, into = extraPot(stepKey)?.potId ?? stepKey.slice(stepKey.indexOf(':move:') + 6)
    return document.ticks?.[month]?.[stepKey] || ![...mine.values()].includes(into) ? [] : [{ potId: into, pence: Math.abs(move.pence), at: move.at }]
  })
  return { ...late ? { late: { potId: mine.get(late.sourcePotId)!, at: isoTime(late.at) } } : {}, reopened }
}
