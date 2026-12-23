import type { AccountData } from '../domain/accountData'
import type { Bank } from '../state/bank'

/** The bank as the screens see it, with `data` just read, unless `more` says otherwise. */
export const bankWith = (data: AccountData, more: Partial<Bank> = {}): Bank => ({
  rows: null, data, refresh: 'idle', outcomes: {}, lastGoodAt: () => new Date().toISOString(), update: async () => 'good', keep: () => true, reload: async () => true, appliedBase: base => base.document, ...more,
})
