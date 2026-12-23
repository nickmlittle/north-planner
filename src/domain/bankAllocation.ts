import { isoTime, type NamedMove } from './bankMoveNames'
import { linkOf, type AccountData } from './accountData'
import type { BudgetDocument } from './budgetDocument'
import { loopMoveRows } from './cardLoop'
import { cardTracker, destinationKey, type MovedAhead, type MovedLine, type SetAsideMove } from './cardTracker'
import { frontedRows, paidBackBy } from './fronts'
import { mainPotOf, potFirst, type BudgetDestination } from './monthlyBudget'
import { accountOf } from './setAside'

/**
 * The bank's moves into the Amex pot, shared out over the purchases sorted to where the money came from. Worked out afresh
 * each time from the saved budget, in a fixed order, so both adults get the same result.
 * - Money covers its own source's purchases, oldest first. A refund comes off what that source still has to move, and
 *   the rest of it goes back; money back out of the Amex pot settles that, or else undoes what was last moved ahead.
 * - A move someone recorded by hand uses the bank money it was for, so it isn't counted twice.
 * - What's left has been moved ahead of its purchases being sorted.
 */

/** A move made by hand uses money that reaches the pot up to this long after it. */
const TICKED_BEFORE_MS = 60 * 60_000

/** Money from one bank move, or agreed when a pot was linked, not accounted for yet. */
type Lot = { id: string; at: string; left: number }
/** A place money comes from: a pot or a main balance, or all of one adult's linked accounts when the bank doesn't say which pot. */
type Pool = { in: Lot[]; out: Lot[] }
type Pending = { transactionId: string; line: MovedLine; left: number }

const total = (rows: readonly { left: number }[]) => rows.reduce((sum, row) => sum + row.left, 0)
const byTime = (a: { at: string }, b: { at: string }) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0

/** Takes `pence` from the lots in the order given: what each gave. */
function take(lots: readonly Lot[], pence: number): Array<{ lot: Lot; pence: number }> {
  return lots.flatMap(lot => {
    const part = Math.min(lot.left, pence)
    if (part <= 0) return []
    lot.left -= part
    pence -= part
    return [{ lot, pence: part }]
  })
}

/** The adults whose own accounts have a linked pot, each with those accounts. */
function linkedAdults(document: BudgetDocument, data: AccountData): Map<string, string[]> {
  const adults = new Map<string, string[]>()
  for (const pot of document.budget.pots) {
    const owners = document.budget.accounts.find(account => account.id === pot.accountId)?.ownerPersonIds ?? []
    if (owners.length !== 1 || !linkOf(data, pot.id)) continue
    adults.set(owners[0]!, [...new Set([...adults.get(owners[0]!) ?? [], pot.accountId])])
  }
  return adults
}

/** Whether a move put money in the card's set-aside pot, or took it out, and whose or which pot's it was. */
function setAsideSource(document: BudgetDocument, data: AccountData, move: NamedMove, potId: string): { source: BudgetDestination } | { personId: string } | undefined {
  const { answer, name } = move, main = { source: { kind: 'account' as const, accountId: accountOf(document.budget, { kind: 'pot', potId })! } }
  if (answer?.kind === 'refund-back') return main
  if (answer?.kind === 'between-pots') return { source: { kind: 'pot', potId: move.potId === potId ? answer.otherPotId : move.potId! } }
  if (answer ? answer.kind !== 'outside' : name !== 'set-aside' && name !== 'covered-by-tick') return undefined
  const other = [move.potId, move.otherPotId].find(id => id && id !== potId)
  if (!answer && other) return { source: { kind: 'pot', potId: other } }
  const sentBy = move.moves.find(row => row.sentBy)?.sentBy
  if (!answer && name === 'set-aside') return sentBy && move.moves.some(row => row.fromOtherAccount) ? { personId: sentBy } : main
  // An account North can't see: whose it is, or the one adult with no account linked.
  const linked = linkedAdults(document, data), unlinked = document.household.adults.filter(adult => !linked.has(adult.id))
  const personId = sentBy ?? (unlinked.length === 1 ? unlinked[0]!.id : undefined)
  return personId ? { personId } : undefined
}

/**
 * What the bank's moves into the card's set-aside pot become: a move for each that completed something, with `idOf` giving
 * its ID, and the money held ahead. `document` is the saved budget with its payments of the card, never one these moves
 * have been added to. `usable` is the linked pots with a reading that counts on `today`.
 */
export function allocateSetAside(document: BudgetDocument, data: AccountData, named: readonly NamedMove[], today: string, usable: ReadonlySet<string>, idOf: (provider: string, key: string) => string): { moves: SetAsideMove[]; movedAhead?: MovedAhead } {
  const tracker = cardTracker(document), { budget } = document
  const card = tracker.cards.find(row => row.setAside), potId = card?.setAside?.potId
  const hub = potId && usable.has(potId) ? linkOf(data, potId) : undefined
  if (!card || !potId || !hub) return { moves: [] }
  const linked = linkedAdults(document, data)
  const canonical = (destination: BudgetDestination) => potFirst(budget, destination)
  const keyOf = (destination: BudgetDestination) => destinationKey(canonical(destination))
  const ownerOf = (destination: BudgetDestination) => {
    const owners = budget.accounts.find(account => account.id === accountOf(budget, destination))?.ownerPersonIds ?? []
    return owners.length === 1 ? owners[0] : undefined
  }
  const isHub = (destination: BudgetDestination) => destination.kind === 'pot' && destination.potId === potId

  const sources = new Map<string, Pool & { source: BudgetDestination }>(), adults = new Map<string, Pool>(), sent = new Map<string, { in: number; out: number }>()
  const sourcePool = (destination: BudgetDestination) => {
    const source = canonical(destination), key = destinationKey(source), pool = sources.get(key) ?? { source, in: [], out: [] }
    sources.set(key, pool)
    return pool
  }
  const adultPool = (personId: string) => {
    const pool = adults.get(personId) ?? { in: [], out: [] }
    adults.set(personId, pool)
    return pool
  }
  const send = (personId: string, pence: number) => {
    const row = sent.get(personId) ?? { in: 0, out: 0 }
    if (pence > 0) row.in += pence
    else row.out -= pence
    sent.set(personId, row)
  }
  const put = (pool: Pool, id: string, at: string, pence: number) => {
    if (pence) (pence > 0 ? pool.in : pool.out).push({ id, at, left: Math.abs(pence) })
  }

  // ——— What the bank shows ———
  for (const link of data.links) if (usable.has(link.potId) && link.potId !== potId) put(sourcePool({ kind: 'pot', potId: link.potId }), idOf(link.provider, `before:${link.potId}`), isoTime(link.countsFrom), Math.max(0, link.movedBeforePence))
  put(sourcePool({ kind: 'account', accountId: accountOf(budget, { kind: 'pot', potId })! }), idOf(hub.provider, `held:${potId}`), isoTime(hub.countsFrom), Math.max(0, hub.heldAtStartPence))
  for (const move of named) {
    if (move.potId !== potId && move.otherPotId !== potId && !(move.answer?.kind === 'between-pots' && move.answer.otherPotId === potId)) continue
    const from = setAsideSource(document, data, move, potId)
    if (!from) continue
    const pence = move.potId === potId ? move.pence : -move.pence, id = idOf(move.provider, move.key)
    if ('source' in from) put(sourcePool(from.source), id, move.at, pence)
    else if (linked.has(from.personId)) put(adultPool(from.personId), id, move.at, pence)
    else send(from.personId, pence)
  }
  for (const pool of [...sources.values(), ...adults.values()]) { pool.in.sort(byTime); pool.out.sort(byTime) }

  // ——— What's recorded by hand ———
  const fronted = frontedRows(tracker)
  const byHand = [
    ...(tracker.moves ?? []).filter(move => move.cardId === card.id).map(move => ({ at: isoTime(move.at), lines: move.transactions.filter(row => !paidBackBy(fronted, row.transactionId, move.at)).flatMap(row => row.lines).filter(line => !isHub(line.destination)) })),
    ...(tracker.gapMoves ?? []).filter(gap => gap.cardId === card.id).map(gap => ({ at: isoTime(gap.at), lines: [{ destination: gap.destination, amountPence: -gap.pence }] })),
  ].sort(byTime)
  const ticked = new Map<string, { in: number; out: number }>()
  for (const { at, lines } of byHand) {
    const until = new Date(Date.parse(at) + TICKED_BEFORE_MS).toISOString()
    const nets = new Map<string, { destination: BudgetDestination; pence: number }>(), people = new Map<string, number>()
    for (const line of lines) {
      const key = keyOf(line.destination), owner = ownerOf(line.destination)
      nets.set(key, { destination: canonical(line.destination), pence: (nets.get(key)?.pence ?? 0) + line.amountPence })
      if (owner && !linked.has(owner)) people.set(owner, (people.get(owner) ?? 0) + line.amountPence)
    }
    for (const [key, { destination, pence }] of nets) {
      const pot = destination.kind === 'pot' ? linkOf(data, destination.potId) : undefined
      if (at < isoTime((pot ?? hub).countsFrom)) continue
      const side = pence > 0 ? 'in' : 'out', owner = ownerOf(destination)
      const lots = [...sources.get(key)?.[side] ?? [], ...owner ? adults.get(owner)?.[side] ?? [] : []]
      take(lots.filter(lot => lot.at <= until), Math.abs(pence))
    }
    if (at >= isoTime(hub.countsFrom)) for (const [personId, pence] of people) {
      const row = ticked.get(personId) ?? { in: 0, out: 0 }
      if (pence > 0) row.in += pence
      else row.out -= pence
      ticked.set(personId, row)
    }
  }

  // ——— Sharing it out ———
  const order = new Map(tracker.transactions.map((row, index) => [row.id, index]))
  const rows = loopMoveRows(document, card.id, today).sort((a, b) => a.transaction.date.localeCompare(b.transaction.date) || order.get(a.transaction.id)! - order.get(b.transaction.id)!)
  const pending: Pending[] = rows.flatMap(row => row.lines.filter(line => !isHub(line.destination)).map(line => ({ transactionId: row.transaction.id, line, left: Math.abs(line.amountPence) })))
  const done = new Map<string, { at: string; transactions: Map<string, MovedLine[]> }>()
  const record = (id: string, at: string, { transactionId, line }: Pending, pence: number) => {
    const move = done.get(id) ?? { at, transactions: new Map<string, MovedLine[]>() }
    move.transactions.set(transactionId, [...move.transactions.get(transactionId) ?? [], { destination: line.destination, amountPence: Math.sign(line.amountPence) * pence }])
    done.set(id, move)
  }
  /** Settles these lines from a pool. Each part is recorded with the money that completed it. */
  const settle = (pool: Pool, lines: readonly Pending[]) => {
    let last: Lot | undefined
    const cover = (lots: Lot[], sign: number) => {
      for (const row of lines) if (row.left && Math.sign(row.line.amountPence) === sign) {
        const used = take(lots, row.left), lot = used.at(-1)?.lot
        if (!lot) return
        const pence = used.reduce((sum, part) => sum + part.pence, 0)
        row.left -= pence
        record(lot.id, lot.at, row, pence)
        if (!last || lot.at > last.at) last = lot
      }
    }
    cover(pool.out, -1)
    // Money back with no refund for it undoes what was moved before it, latest first.
    for (const lot of pool.out) lot.left -= take(pool.in.filter(row => row.at <= lot.at).reverse(), lot.left).reduce((sum, part) => sum + part.pence, 0)
    cover(pool.in, 1)
    // Refunds that make up the rest of the purchases: nothing more moves for either.
    const rest = lines.filter(row => row.left), net = rest.reduce((sum, row) => sum + Math.sign(row.line.amountPence) * row.left, 0)
    if (last && net === 0) for (const row of rest) { record(last.id, last.at, row, row.left); row.left = 0 }
  }
  for (const [key, pool] of sources) settle(pool, pending.filter(row => keyOf(row.line.destination) === key))
  for (const [personId, pool] of adults) settle(pool, pending.filter(row => ownerOf(row.line.destination) === personId))

  const moves: SetAsideMove[] = [...done].map(([id, move]) => ({ id, cardId: card.id, at: move.at, transactions: [...move.transactions].map(([transactionId, lines]) => ({ transactionId, lines })) }))
  // Sorted to the Amex pot itself: its money is there already.
  for (const { transaction, lines } of rows) {
    const own = lines.filter(line => isHub(line.destination))
    if (own.length) moves.push({ id: idOf(hub.provider, `own:${transaction.id}`), cardId: card.id, at: isoTime(transaction.sort!.at), transactions: [{ transactionId: transaction.id, lines: own }] })
  }

  const from = new Map<string, { source: BudgetDestination; pence: number }>()
  const hold = (source: BudgetDestination, pence: number) => {
    const key = destinationKey(source)
    if (pence) from.set(key, { source, pence: (from.get(key)?.pence ?? 0) + pence })
  }
  for (const pool of sources.values()) hold(pool.source, total(pool.in))
  for (const [personId, pool] of adults) {
    const accounts = linked.get(personId)!, accountId = accounts.find(id => mainPotOf(budget, id)) ?? accounts[0]!
    hold(canonical({ kind: 'account', accountId }), total(pool.in))
  }
  const people = [...sent].flatMap(([personId, bank]) => {
    const hand = ticked.get(personId) ?? { in: 0, out: 0 }
    const pence = Math.max(0, bank.in - hand.in) - Math.max(0, bank.out - hand.out)
    return pence ? [{ personId, pence }] : []
  })
  return { moves: moves.sort(byTime), ...from.size || people.length ? { movedAhead: { cardId: card.id, from: [...from.values()], people } } : {} }
}
