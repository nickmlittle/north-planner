import type { AccountData, BankMove, PotLink } from './accountData'
import type { BudgetDocument } from './budgetDocument'

/** What someone said a bank move was. `planned` names the payday step or card statement it paid. */
export type MoveAnswer =
  | { kind: 'outside' } | { kind: 'ask' } | { kind: 'refund-back' } | { kind: 'extra-out' } | { kind: 'untracked-pot' } | { kind: 'spent' }
  | { kind: 'between-pots'; otherPotId: string } | { kind: 'from-carry-over' } | { kind: 'other' }
  | { kind: 'planned'; month: string; stepKey: string } | { kind: 'planned'; statementKey: string }

export type MoveName = 'payday' | 'set-aside' | 'pay-card' | 'between-pots' | 'round-up' | 'bill' | 'covered-by-tick' | 'answered'

/**
 * One per bank move, or one for both halves of a pot-to-pot transfer. `key` is the pair's ID when there is one, else the
 * move's. `pence` is the change to `potId`; for a pair that's the pot the money left, and `otherPotId` the one it went to.
 */
export type NamedMove = {
  key: string
  provider: string
  moves: BankMove[]
  potId?: string
  otherPotId?: string
  pence: number
  /** ISO, in the form North's own records use. */
  at: string
  name?: MoveName
  /** The step or statement a 'payday' or 'pay-card' move is for. */
  planned?: Extract<MoveAnswer, { kind: 'planned' }>
  /** What someone said it was. It decides over `name`. */
  answer?: MoveAnswer
}

/** The bank's times, in the form North's own records use, so they compare as text. */
export const isoTime = (at: string): string => new Date(at).toISOString()

/**
 * The bank's moves that count, oldest first: those on a linked pot since it was linked, and earlier ones agreed then. Each
 * is counted once, however often it was read. One nobody has named has no `name`, and makes no record.
 */
export function nameMoves(document: Pick<BudgetDocument, 'budget'>, data: AccountData): NamedMove[] {
  const pots = new Set(document.budget.pots.map(pot => pot.id))
  const links = new Map<string, PotLink>(data.links.filter(link => pots.has(link.potId)).map(link => [link.sourceId, link]))
  const seen = new Set<string>(), groups = new Map<string, { link: PotLink; move: BankMove }[]>()
  for (const move of data.moves) {
    const link = links.get(move.sourcePotId), id = JSON.stringify([move.sourceAccountId, move.providerId])
    if (!link || seen.has(id) || !move.accepted && isoTime(move.at) < isoTime(link.countsFrom)) continue
    seen.add(id)
    const key = move.pairId ?? move.providerId, group = JSON.stringify([link.provider, key])
    groups.set(group, [...groups.get(group) ?? [], { link, move }])
  }
  return [...groups.values()].map((rows): NamedMove => {
    // Money out first, so a pair reads from one pot to the other.
    const [first, second] = [...rows].sort((a, b) => a.move.pence - b.move.pence) as [typeof rows[number], typeof rows[number] | undefined]
    const answer = rows.map(row => row.move.accepted).find(accepted => typeof accepted === 'object')
    return {
      key: first.move.pairId ?? first.move.providerId, provider: first.link.provider, moves: second ? [first.move, second.move] : [first.move],
      potId: first.link.potId, ...second ? { otherPotId: second.link.potId } : {}, pence: first.move.pence,
      at: rows.map(row => isoTime(row.move.at)).reduce((latest, at) => at > latest ? at : latest),
      ...answer ? { name: 'answered', answer } : {},
    }
  }).sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key))
}
