import { RECENT_DAYS, addDaysTo, type ProviderAdapter, type Refusal, type TransactionBatch } from './providers/types.ts'

export type ListRead = Omit<TransactionBatch, 'next'> & {
  /** A stretch only a new approval would open. What came after it was still read. */
  missing?: { from: string; to: string }
  refused?: Refusal
}

/** One list from `since` to `before`, however many batches that takes. */
export async function readList(adapter: ProviderAdapter, listId: string, since: string, before: string, now: Date): Promise<ListRead> {
  const read: ListRead = { transactions: [], moves: [], potLists: [] }
  const seen = new Set<string>()
  const recent = addDaysTo(now.toISOString(), -RECENT_DAYS)
  for (let from: string | undefined = since; from !== undefined;) {
    const batch = await adapter.transactions(listId, from, before)
    if ('refused' in batch) {
      if (batch.refused !== 'approve-again' || Date.parse(from) >= Date.parse(recent)) return { ...read, refused: batch.refused }
      read.missing = { from, to: recent }
      from = recent
      continue
    }
    const fresh = new Set(batch.transactions.map(row => row.providerId).filter(id => !seen.has(id)))
    read.transactions.push(...batch.transactions.filter(row => fresh.has(row.providerId)))
    read.moves.push(...batch.moves.filter(row => fresh.has(row.providerId)))
    read.potLists.push(...batch.potLists.filter(row => !read.potLists.some(known => known.listId === row.listId)))
    for (const id of fresh) seen.add(id)
    // A bank that can't get past where it started would be asked the same thing for ever.
    if (batch.next && Date.parse(batch.next) <= Date.parse(from)) {
      if (Date.parse(from) >= Date.parse(recent)) return { ...read, refused: 'failed' }
      read.missing = { from, to: recent }
      from = recent
      continue
    }
    from = batch.next
  }
  return read
}
