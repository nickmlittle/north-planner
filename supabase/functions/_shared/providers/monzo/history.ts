import { addDaysTo } from '../types.ts'

/** A longer stretch is refused by the bank. Its documentation gives no limit: 300 days works. */
const LONGEST_PIECE_DAYS = 300

export type Piece = { since: string; before: string }

export function planPieces(from: string, to: string): Piece[] {
  const pieces: Piece[] = []
  const end = Date.parse(to)
  for (let since = from; Date.parse(since) < end;) {
    const reached = addDaysTo(since, LONGEST_PIECE_DAYS)
    const before = Date.parse(reached) < end ? reached : to
    pieces.push({ since, before })
    since = before
  }
  return pieces
}
