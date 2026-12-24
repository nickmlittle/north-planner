/**
 * The one thing North can do with money: move it between an account's main balance and its pots. It is apart from the
 * adapter, which only reads, so the code that reads can't reach it.
 */
export type PotCall = { direction: 'deposit' | 'withdraw'; potProviderId: string; accountProviderId: string; pence: number; /** The same on every try, so the bank makes it once. */ key: string }
/**
 * `refused`: the bank said no. `turned-away`: it wouldn't take the request, so it won't take the next one either.
 * `no-answer`: nothing, or something North can't read. It may have happened.
 */
export type PotAnswer = 'accepted' | 'refused' | 'turned-away' | 'no-answer'
export type Mover = (call: PotCall) => Promise<PotAnswer>
/** The mover for a provider, given the access to use. Nothing for one that can't move money. */
export type Movers = (provider: string) => ((access: string) => Mover) | undefined
