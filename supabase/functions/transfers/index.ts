import { keptMover } from '../_shared/providers/made-up/mover.ts'
import type { Movers } from '../_shared/providers/mover.ts'
import { monzoMover } from '../_shared/providers/monzo/mover.ts'
import { runtime } from '../_shared/runtime.ts'
import { handleTransfers } from '../_shared/transferHandlers.ts'
import { databaseTransfers } from '../_shared/transferStore.ts'

/** The one function that can move money. The others are never given a mover. */
const { deps, database } = runtime()
const madeUpBank = Deno.env.get('MADE_UP_PROVIDER') === 'on' ? Deno.env.get('MADE_UP_BANK') : undefined
const mover: Movers = name => {
  if (name === 'monzo') return access => monzoMover({ fetch, access })
  // Only a bank kept somewhere remembers a move, so without one there is nothing to rehearse.
  return name === 'made-up' && madeUpBank ? () => keptMover(fetch, madeUpBank) : undefined
}
const transferDeps = { ...deps, transfers: databaseTransfers(database), mover }
Deno.serve(request => handleTransfers(request, transferDeps))
