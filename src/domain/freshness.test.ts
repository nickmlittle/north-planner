import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { at, household, iso, TODAY, upload } from '../test/oneUpdate'
import type { BudgetDocument } from './budgetDocument'
import { setUpToDate } from './cardTracker'
import {
  accountFreshness, accountGroups, approvals, approveTask, changesAt, checkedLine, freshnessLine, lastUploadText, latestText, metaText, restsOnStale, staleText, toBringIn, typedStaleText, updateEnd, updateNudge,
  type AccountFreshness, type FreshConnection, type LinkedPot,
} from './freshness'
import { reviewFlow } from './reviewFlow'

const NOW = at('09:20')

beforeEach(() => { vi.stubEnv('TZ', 'Europe/London') })
afterEach(() => { vi.unstubAllEnvs() })

const JOINT = ['bills', 'groceries', 'holidays', 'amex-pot'], ADAS = ['ada-spend']
const connection = (more: Partial<FreshConnection> = {}): FreshConnection => ({ id: 'of-ada', ownerId: 'ada', lastGoodAt: iso('09:12'), ...more })
const links = (more: Partial<FreshConnection> = {}, provider = 'monzo', pots = [...JOINT, ...ADAS]): LinkedPot[] => pots.map(potId => ({ potId, provider, connection: connection(more) }))
const rowsOf = (document = household(), linked = links(), now = NOW) => accountFreshness(document, linked, now)
const row = (rows: AccountFreshness[], name: string) => rows.find(item => item.name === name)!
const said = (rows: AccountFreshness[], viewer = 'ada', today = TODAY) => { const line = freshnessLine(rows, viewer, today)!; return [line.text, line.short, line.out, line.of] }
const metas = (rows: AccountFreshness[]) => rows.map(item => `${item.name}: ${metaText(item, TODAY)}`)

const FRESH = () => household({ uploaded: '08:50', chase: '02/12 20:15' })
const ENDED = links({ needsApproval: true, lastGoodAt: iso('16/12 21:40') })
const LOST = links({ failing: true, lastGoodAt: iso('16/12 21:40') })
const RENEW = links({ approvalEndsOn: '2026-12-29' })

describe('how each account is updated', () => {
  it('goes by whether the account is linked, never by its provider', () => {
    const rows = rowsOf(household(), links({}, 'made-up', JOINT))
    expect(Object.fromEntries(rows.map(item => [item.name, item.way]))).toEqual({ Amex: 'on-the-computer', 'Monzo Joint': 'automatic', 'Monzo Ada': 'typed', 'Nationwide Ben': 'typed', 'Chase Ada': 'typed' })
    expect(metaText(row(rows, 'Monzo Joint'), TODAY)).toBe('From Made-up bank · 09:12')
  })

  it('puts what’s spent from first, the card before any, and leaves out an account with no pots', () => {
    const document = household()
    document.budget.accounts.unshift({ id: 'empty', name: 'Current account', provider: 'Starling', ownerPersonIds: ['ada'] })
    document.budget.accounts.reverse()
    const names = rowsOf(document).map(item => item.name)
    expect(names[0]).toBe('Amex')
    expect(names.at(-1)).toBe('Chase Ada')
    expect(names).toHaveLength(5)
  })

  it('takes the newest check of a typed account’s pots, and one never typed is due', () => {
    const document = household({ chase: '09/11 18:40' })
    document.budget.pots.push({ id: 'car', name: 'Car', accountId: 'saving' })
    document.card!.pots.car = { checkedBalance: { pence: 100, at: iso('02/12 20:15') } }
    expect(row(rowsOf(document), 'Chase Ada')).toMatchObject({ updatedAt: iso('02/12 20:15'), due: false })
    delete document.card!.pots.car
    delete document.card!.pots.emergency!.checkedBalance
    const never = row(rowsOf(document), 'Chase Ada')
    expect(never).toMatchObject({ due: true })
    expect(never.updatedAt).toBeUndefined()
    expect(metaText(never, TODAY)).toBe('Not typed yet')
  })
})

describe('when each is due', () => {
  const due = (name: string, document: BudgetDocument, linked: LinkedPot[], now: Date) => row(rowsOf(document, linked, now), name).due

  it('an automatic account once a day has gone, to the second', () => {
    const last = new Date('2026-12-16T09:12:00.000Z'), linked = links({ lastGoodAt: last.toISOString() }), after = (ms: number) => new Date(last.getTime() + 86_400_000 + ms)
    expect([-1000, 0, 1000].map(ms => due('Monzo Joint', household(), linked, after(ms)))).toEqual([false, true, true])
    expect(due('Monzo Joint', household(), links({ lastGoodAt: undefined }), NOW)).toBe(true)
  })

  it('a typed one once a month has gone, to the second, and by the end of a shorter month', () => {
    const typed = household({ chase: '17/11 09:20' })
    expect([at('09:19', 59), at('09:20'), at('09:20', 1)].map(now => due('Chase Ada', typed, links(), now))).toEqual([false, true, true])
    const long = household({ chase: '31/10 09:20' })
    expect([at('30/11 09:19', 59), at('30/11 09:20', 1)].map(now => due('Chase Ada', long, links(), now))).toEqual([false, true])
  })

  it('the Amex at the next local midnight, however long ago the upload was', () => {
    const late = household({ uploaded: '16/12 23:59' })
    expect([at('16/12 23:59', 59), at('00:00'), at('00:00', 1)].map(now => due('Amex', late, links(), now))).toEqual([false, true, true])
    expect(due('Amex', household({ uploaded: '00:00' }), links(), at('23:59', 59))).toBe(false)
  })

  it('at local midnight when the clocks change', () => {
    expect(new Date('2026-10-24T23:00:00.000Z').getHours()).toBe(0) // British Summer Time
    const uploaded = (time: string) => { const document = household(); document.card!.imports = [{ ...upload('09:00'), at: time }]; return document }
    const states = (time: string, midnight: string) => [-1000, 0].map(ms => due('Amex', uploaded(time), links(), new Date(Date.parse(midnight) + ms)))
    expect(states('2026-10-24T22:59:00.000Z', '2026-10-24T23:00:00.000Z')).toEqual([false, true])
    // A day of 25 hours, then one of 23.
    expect(states('2026-10-24T23:00:00.000Z', '2026-10-26T00:00:00.000Z')).toEqual([false, true])
    expect(states('2026-03-29T00:00:00.000Z', '2026-03-29T23:00:00.000Z')).toEqual([false, true])
  })
})

describe('an update that found nothing new', () => {
  it('counts for the day, and doesn’t move the latest transaction', () => {
    const before = household(), after = setUpToDate(before, 'amex', at('09:16'))
    expect(row(rowsOf(before), 'Amex').due).toBe(true)
    const amex = row(rowsOf(after), 'Amex')
    expect(amex).toMatchObject({ due: false, updatedAt: iso('09:16'), nothingNew: true })
    expect(metaText(amex, TODAY)).toBe('Nothing new · 09:16')
    expect([before, after].map(document => reviewFlow(document, TODAY)!.bringIn.through)).toEqual(['2026-11-08', '2026-11-08'])
    expect(row(rowsOf(after, links(), at('18/12 00:00')), 'Amex').due).toBe(true)
  })

  it('is the upload again once there’s a later one', () => {
    const amex = row(rowsOf(setUpToDate(household({ uploaded: '09:18' }), 'amex', at('09:16'))), 'Amex')
    expect(metaText(amex, TODAY)).toBe('Uploaded · 09:18')
  })

  it('leaves “may be behind” as it is: one missed day nudges and nothing more', () => {
    const document = household()
    expect(reviewFlow(document, TODAY)!.bringIn.fresh).toBe(true)
    expect(row(rowsOf(document), 'Amex').due).toBe(true)
    expect(reviewFlow(household({ uploaded: '14/12 20:05' }), TODAY)!.bringIn.fresh).toBe(false)
  })

  it('says so for a bank too, by when it was last read', () => {
    const rows = rowsOf(household(), links({ lastGoodAt: iso('09:14') }))
    expect(metaText(row(rows, 'Monzo Joint'), TODAY)).toBe('From Monzo · 09:14')
  })
})

describe('Home’s line', () => {
  it('says nothing with no account connected, so Home stays as it is', () => {
    const rows = rowsOf(household(), [])
    expect(freshnessLine(rows, 'ada', TODAY)).toBeUndefined()
    expect(updateNudge(rows, 'ada', TODAY)).toBeUndefined()
    expect(staleText(rows, 'emergency', household(), TODAY)).toBeUndefined()
    expect(rows.map(item => item.way)).not.toContain('automatic')
  })

  it.each([
    ['all up to date', FRESH(), links(), ['All up to date', 'All up to date', 0, 4]],
    ['two out of date', household(), links(), ['2 of 4 accounts out of date', '2 of 4 out of date', 2, 4]],
    ['the Amex alone', household({ chase: '02/12 20:15' }), links(), ['1 of 4 accounts out of date', '1 of 4 out of date', 1, 4]],
    ['access that ends soon', FRESH(), RENEW, ['Approve Monzo again by 29 December', 'Approve Monzo again by 29 December', 0, 4]],
    ['the same, with something due', household(), RENEW, ['Approve Monzo again by 29 December', 'Approve Monzo again by 29 December', 2, 4]],
    ['access that has ended', household({ chase: '02/12 20:15' }), ENDED, ['Approve Monzo again', 'Approve Monzo again', 3, 4]],
    ['a bank that can’t be reached', FRESH(), LOST, ['Can’t reach Monzo, last checked 16/12 21:40', 'Can’t reach Monzo', 2, 4]],
  ])('%s', (_, document, linked, expected) => {
    expect(said(rowsOf(document, linked))).toEqual(expected)
  })

  it('puts ended access before a bank that can’t be reached, and that before access that’s ending', () => {
    expect(said(rowsOf(FRESH(), links({ needsApproval: true, failing: true })))[0]).toBe('Approve Monzo again')
    expect(said(rowsOf(FRESH(), links({ failing: true, approvalEndsOn: '2026-12-29' })))[0]).toBe('Can’t reach Monzo, last checked 09:12')
  })

  it('counts the viewer’s own accounts and joint ones only', () => {
    expect(said(rowsOf(), 'ben')).toEqual(['1 of 3 accounts out of date', '1 of 3 out of date', 1, 3])
    // Ada's Chase is due whatever Ben has done.
    expect(said(rowsOf(household({ uploaded: '08:50' })), 'ben')[0]).toBe('All up to date')
    expect(said(rowsOf(household({ uploaded: '08:50' })), 'ada')[0]).toBe('1 of 4 accounts out of date')
  })

  it('never tells the other adult to approve, only what’s out of date', () => {
    expect(said(rowsOf(FRESH(), ENDED), 'ben')).toEqual(['1 of 3 accounts out of date', '1 of 3 out of date', 1, 3])
    expect(said(rowsOf(FRESH(), RENEW), 'ben')[0]).toBe('All up to date')
    // A bank that feeds only Ada's own account isn't Ben's news.
    expect(said(rowsOf(FRESH(), [...links({}, 'monzo', JOINT), ...links({ id: 'other', failing: true }, 'monzo', ADAS)]), 'ben')[0]).toBe('All up to date')
  })

  it('starts 14 days before access ends, that day included', () => {
    const line = (approvalEndsOn: string) => said(rowsOf(FRESH(), links({ approvalEndsOn })))[0]
    expect(['2027-01-01', '2026-12-31', '2026-12-17'].map(line)).toEqual(['All up to date', 'Approve Monzo again by 31 December', 'Approve Monzo again by 17 December'])
    const last = (now: Date) => said(rowsOf(FRESH(), links({ approvalEndsOn: '2026-12-31' }), now))[0]
    expect([at('16/12 23:59', 59), at('00:00')].map(last)).toEqual(['All up to date', 'Approve Monzo again by 31 December'])
    // The day has gone by, so it isn't given.
    expect(line('2026-12-16')).toBe('Approve Monzo again')
  })
})

describe('a bank that can’t be reached', () => {
  it('is one whose updates keep failing, however new the last good one is', () => {
    const joint = row(rowsOf(FRESH(), links({ failing: true })), 'Monzo Joint')
    expect(joint).toMatchObject({ problem: 'failing', due: true })
  })

  it('is one that just failed only when what North has is an hour old, as the pages about money say', () => {
    const joint = (minutesOld: number, refresh: FreshConnection['refresh']) => row(rowsOf(FRESH(), links({ refresh, lastGoodAt: new Date(NOW.getTime() - minutesOld * 60_000).toISOString() })), 'Monzo Joint').problem
    expect([joint(59, 'failed'), joint(60, 'failed'), joint(60, undefined), joint(60, 'running')]).toEqual([undefined, 'failing', undefined, undefined])
  })

  it('has no time to give when it never was', () => {
    expect(said(rowsOf(FRESH(), links({ failing: true, lastGoodAt: undefined })))[0]).toBe('Can’t reach Monzo')
  })

  it('is due when nothing reads the pots any more', () => {
    const rows = rowsOf(FRESH(), JOINT.map(potId => ({ potId, provider: 'monzo' })))
    expect(row(rows, 'Monzo Joint')).toMatchObject({ way: 'automatic', due: true })
    expect(metaText(row(rows, 'Monzo Joint'), TODAY)).toBe('Not checked yet')
  })
})

describe('the list', () => {
  const groups = (rows: AccountFreshness[], viewer = 'ada') => accountGroups(rows, viewer, household()).map(group => [group.title, metas(group.rows)])

  it('gives what’s out of date, then the rest, then the other adult’s', () => {
    expect(groups(rowsOf())).toEqual([
      ['Out of date', ['Amex: Uploaded · 16/12 21:05', 'Chase Ada: Typed · 09/11 18:40']],
      ['Up to date', ['Monzo Joint: From Monzo · 09:12', 'Monzo Ada: From Monzo · 09:12']],
      ['Ben’s', ['Nationwide Ben: Typed · 28/11 10:05']],
    ])
    expect(groups(rowsOf(FRESH()), 'ben').map(([title]) => title)).toEqual(['Up to date', 'Ada’s'])
  })

  it('says what a phone can’t do', () => {
    const amex = row(rowsOf(), 'Amex')
    expect(metaText(amex, TODAY, { onPhone: true })).toBe('Uploaded · 16/12 21:05 · needs a computer')
    expect(metaText(row(rowsOf(FRESH()), 'Amex'), TODAY, { onPhone: true })).toBe('Uploaded · 08:50')
  })

  it('says a bank is being asked, and only the bank', () => {
    expect(metas(rowsOf(household(), links({ refresh: 'running' })))).toEqual(expect.arrayContaining(['Monzo Joint: Checking…', 'Monzo Ada: Checking…', 'Amex: Uploaded · 16/12 21:05']))
  })

  it('gives the last good time when a bank can’t be reached or approved', () => {
    expect(metas(rowsOf(FRESH(), LOST))).toContain('Monzo Joint: Can’t reach Monzo, last checked 16/12 21:40')
    expect(metas(rowsOf(FRESH(), ENDED))).toContain('Monzo Joint: From Monzo · 16/12 21:40')
  })
})

describe('approving again', () => {
  const asked = (linked: LinkedPot[], viewer = 'ada') => approvals(rowsOf(FRESH(), linked), viewer, household(), TODAY)

  it('is one row for the connection, with the way to do it for its owner only', () => {
    expect(asked(RENEW)).toEqual([{ connectionId: 'of-ada', title: 'Ada’s Monzo', text: 'Approve again by 29 December', canApprove: true }])
    expect(asked(ENDED)).toEqual([{ connectionId: 'of-ada', title: 'Ada’s Monzo', text: 'North can’t check Monzo until you approve it again', canApprove: true }])
    expect(asked(ENDED, 'ben')).toEqual([{ connectionId: 'of-ada', title: 'Ada’s Monzo', text: 'Ada needs to approve Monzo again', canApprove: false }])
    expect([asked(RENEW, 'ben'), asked(links())]).toEqual([[], []])
  })

  it('is a to-do for its owner once access has ended, and not before', () => {
    const task = (linked: LinkedPot[], viewer: string) => approveTask(rowsOf(FRESH(), linked), viewer)
    expect(task(ENDED, 'ada')).toEqual({ connectionId: 'of-ada', title: 'Approve Monzo again', meta: 'North can’t say what to move until you do' })
    expect([task(ENDED, 'ben'), task(RENEW, 'ada'), task(LOST, 'ada')]).toEqual([undefined, undefined, undefined])
  })
})

describe('the daily nudge and what Update goes through', () => {
  it('names what’s due that a person brings in', () => {
    expect(updateNudge(rowsOf(), 'ada', TODAY)).toEqual({ title: 'Update 2 accounts', meta: 'Amex and Chase Ada' })
    expect(updateNudge(rowsOf(), 'ben', TODAY)).toEqual({ title: 'Upload Amex transactions', meta: 'Last uploaded 16 December, or say there’s nothing new' })
    expect(updateNudge(rowsOf(household({ uploaded: '08:50' })), 'ada', TODAY)).toEqual({ title: 'Update Chase Ada', meta: 'Typed 09/11 18:40, so it may have changed' })
    expect(updateNudge(rowsOf(FRESH(), LOST), 'ada', TODAY)).toBeUndefined()
    expect(updateNudge(rowsOf(household({ chase: '02/12 20:15' }), RENEW), 'ada', TODAY)?.title).toBe('Upload Amex transactions')
  })

  it('gives the day of the last upload, not of the last look', () => {
    const looked = setUpToDate(household({ uploaded: '14/12 21:05', chase: '02/12 20:15' }), 'amex', at('16/12 08:00'))
    expect(updateNudge(rowsOf(looked), 'ada', TODAY)?.meta).toBe('Last uploaded 14 December, or say there’s nothing new')
  })

  it('leaves the Amex to Home’s own Upload once that asks', () => {
    expect(updateNudge(rowsOf(household({ chase: '02/12 20:15' })), 'ada', TODAY, { uploadAsked: true })).toBeUndefined()
    expect(updateNudge(rowsOf(), 'ada', TODAY, { uploadAsked: true })?.title).toBe('Update Chase Ada')
  })

  it('goes through the viewer’s due accounts, and a phone is never asked to upload', () => {
    const names = (viewer: string, onPhone = false) => toBringIn(rowsOf(), viewer, { onPhone }).map(item => item.name)
    expect([names('ada'), names('ada', true), names('ben'), names('ben', true)]).toEqual([['Amex', 'Chase Ada'], ['Chase Ada'], ['Amex'], []])
    expect(toBringIn(rowsOf(FRESH(), ENDED), 'ada')).toEqual([])
  })
})

describe('the end of an update', () => {
  const NOW_DONE = at('09:18'), walked = ['amex', 'saving'], good = links({ lastGoodAt: iso('09:14') })
  const end = (document: BudgetDocument, linked = good, steps = walked) => {
    const { title, lede, rows } = updateEnd(rowsOf(document, linked, NOW_DONE), 'ada', steps, TODAY)
    return { title, lede, rows: rows.map(item => `${item.done ? '✓' : '○'} ${item.name}: ${item.meta}`) }
  }

  it('says what each account brought in', () => {
    expect(end(household({ uploaded: '09:16', chase: '09:17' }))).toEqual({ title: 'All up to date', lede: undefined,
      rows: ['✓ Amex: 3 new transactions · 09:16', '✓ Monzo Joint: From Monzo · 09:14', '✓ Monzo Ada: From Monzo · 09:14', '✓ Chase Ada: Typed · 09:17'] })
    expect(end(household({ uploaded: '09:16', chase: '09:17', added: 1 })).rows[0]).toBe('✓ Amex: 1 new transaction · 09:16')
    expect(end(household({ uploaded: '09:16', chase: '09:17', added: 0 })).rows[0]).toBe('✓ Amex: Nothing new · 09:16')
    expect(end(setUpToDate(household({ chase: '09:17' }), 'amex', at('09:16'))).rows[0]).toBe('✓ Amex: Nothing new · 09:16')
  })

  it('says what was skipped and is still out of date', () => {
    const one = end(household({ chase: '09:17' }))
    expect([one.title, one.rows[0]]).toEqual(['1 account is still out of date', '○ Amex: Skipped · uploaded 16/12 21:05'])
    const two = end(household())
    expect([two.title, two.rows.at(-1)]).toEqual(['2 accounts are still out of date', '○ Chase Ada: Skipped · typed 09/11 18:40'])
  })

  it('says a bank couldn’t be checked, however lately it had been', () => {
    const lost = end(household({ uploaded: '09:16', chase: '09:17' }), links({ refresh: 'failed' }))
    expect(lost).toMatchObject({ title: 'Monzo couldn’t be checked', lede: 'North will keep trying. There’s nothing for you to do.' })
    expect(lost.rows.slice(0, 2)).toEqual(['✓ Amex: 3 new transactions · 09:16', '○ Monzo Joint: Can’t reach Monzo, last checked 09:12'])
  })

  it('leaves out an account that wasn’t asked about', () => {
    expect(end(household({ uploaded: '09:16', chase: '02/12 20:15' }), good, ['amex']).rows).toHaveLength(3)
  })
})

describe('a figure that rests on a stale account', () => {
  const document = household()
  it('is one with a pot in an account that’s due', () => {
    const rows = rowsOf(document)
    expect(restsOnStale(rows, ['emergency'], document)).toBe(true)
    expect(restsOnStale(rows, ['bills', 'emergency'], document)).toBe(true)
    expect(restsOnStale(rows, ['bills', 'ada-spend'], document)).toBe(false)
    expect(restsOnStale(rows, [], document)).toBe(false)
    expect(restsOnStale(rows, ['gone'], document)).toBe(false)
    expect(restsOnStale(rowsOf(document, ENDED), ['bills'], document)).toBe(true)
  })

  it('says when it was typed', () => {
    expect(staleText(rowsOf(document), 'emergency', document, TODAY)).toBe('Typed 09/11 18:40, so it may have changed')
    expect(staleText(rowsOf(document), 'bills', document, TODAY)).toBeUndefined()
    expect(staleText(rowsOf(document, LOST), 'bills', document, TODAY)).toBe('Can’t reach Monzo, last checked 16/12 21:40')
    expect(staleText(rowsOf(document, ENDED), 'bills', document, TODAY)).toBe('From Monzo 16/12 21:40, so it may have changed')
  })
})

describe('while Update is open', () => {
  const line = (linked: LinkedPot[], viewer = 'ada') => checkedLine(rowsOf(household(), linked), viewer, TODAY)

  it('says the banks are being asked, then what came of it', () => {
    expect(line(links({ refresh: 'running' }))).toEqual({ text: 'Checking Monzo…', good: false })
    expect(line(links({ lastGoodAt: iso('09:14') }))).toEqual({ text: 'From Monzo · 09:14', good: true })
    expect(line(links({ refresh: 'failed' }))).toEqual({ text: 'Can’t reach Monzo, last checked 09:12', good: false })
    expect(line(ENDED)).toEqual({ text: 'Can’t check Monzo, last checked 16/12 21:40', good: false })
    expect(checkedLine(rowsOf(household(), []), 'ada', TODAY)).toBeUndefined()
  })

  it('names every bank asked, and the one that didn’t answer', () => {
    const two = (more: Partial<FreshConnection>) => [...links({ lastGoodAt: iso('09:14') }), ...links({ id: 'other', ...more }, 'made-up', ['emergency'])]
    expect(line(two({ refresh: 'running' }))!.text).toBe('Checking Made-up bank…')
    expect(line(two({ lastGoodAt: iso('09:13') }))!.text).toBe('From Monzo and Made-up bank · 09:13')
    expect(line(two({ failing: true }))!.text).toBe('Can’t reach Made-up bank, last checked 09:12')
    // The other adult's own account isn't this one's to wait for.
    expect(line(two({ refresh: 'running' }), 'ben')!.text).toBe('From Monzo · 09:14')
  })

  it('says when the card was last uploaded, whatever was looked at since', () => {
    expect(lastUploadText(row(rowsOf(setUpToDate(household(), 'amex', at('09:16'))), 'Amex'), TODAY)).toBe('Last uploaded 16/12 21:05')
    const never = household()
    never.card!.imports = []
    expect(lastUploadText(row(rowsOf(never), 'Amex'), TODAY)).toBe('Nothing uploaded yet')
  })
})

describe('Home’s words', () => {
  it('name the newest transaction’s day', () => {
    expect(latestText('2026-12-15')).toEqual({ text: 'Latest transaction 15 December', short: 'Latest 15 December' })
    expect(latestText()).toEqual({ text: 'No transactions yet', short: 'No transactions yet' })
  })

  it('take a phone’s whole row only for a date to approve by', () => {
    expect(freshnessLine(rowsOf(FRESH(), RENEW), 'ada', TODAY)!.alone).toBe(true)
    expect(freshnessLine(rowsOf(FRESH(), links({ approvalEndsOn: '2026-12-16' })), 'ada', TODAY)!.alone).toBeUndefined()
    expect(freshnessLine(rowsOf(FRESH(), LOST), 'ada', TODAY)!.alone).toBeUndefined()
  })

  it('say a typed balance may be old on its tracker, and leave a linked one to the line', () => {
    const document = household()
    expect(typedStaleText(rowsOf(document, ENDED), 'emergency', document, TODAY)).toBe('Typed 09/11 18:40, so it may have changed')
    expect(typedStaleText(rowsOf(document, ENDED), 'bills', document, TODAY)).toBeUndefined()
    expect(typedStaleText(rowsOf(document, []), 'emergency', document, TODAY)).toBeUndefined()
  })
})

describe('when it changes with nothing saved', () => {
  it('is at midnight, or sooner as an account becomes due', () => {
    const next = (document: BudgetDocument, linked = links(), now = NOW) => new Date(changesAt(rowsOf(document, linked, now), now))
    expect(next(FRESH(), links({ lastGoodAt: at('16/12 21:40').toISOString() }))).toEqual(at('21:40'))
    expect(next(household({ chase: '17/11 15:00' }))).toEqual(at('15:00'))
    expect(next(FRESH())).toEqual(at('18/12 00:00'))
    // One that didn't answer starts to count as it passes the hour.
    expect(next(FRESH(), links({ refresh: 'failed' }))).toEqual(at('10:12'))
  })
})
