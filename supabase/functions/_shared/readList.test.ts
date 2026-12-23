import { expect, it } from 'vitest'
import { monzoAdapter } from './providers/monzo/adapter.ts'
import { DAY, NOW, PERSONAL, answer, daysAgo, fakeMonzo, pay } from './providers/monzo/fixtures.ts'
import { readList } from './readList.ts'

const read = (bank: ReturnType<typeof fakeMonzo>, since: string) => readList(monzoAdapter(answer(bank), () => new Date(bank.now)), PERSONAL, since, NOW, new Date(bank.now))

it('follows a long list to its end', async () => {
  const bank = fakeMonzo()
  for (let index = 0; index < 2_050; index += 1) pay(bank, PERSONAL, -1, daysAgo(80, index * 60_000))
  const result = await read(bank, daysAgo(89))
  expect(result.transactions).toHaveLength(2_050)
  expect(result.refused).toBeUndefined()
})

it('keeps the newer part when the older one needs a new approval, and says what is missing', async () => {
  const bank = fakeMonzo()
  pay(bank, PERSONAL, -100, daysAgo(110))
  pay(bank, PERSONAL, -200, daysAgo(50))
  const result = await read(bank, daysAgo(120))
  expect(result.transactions.map(row => row.pence)).toEqual([-200])
  expect(result.missing).toEqual({ from: daysAgo(120), to: daysAgo(89) })
  expect(result.refused).toBeUndefined()
})

it('reads all of it inside the five minutes after approving', async () => {
  const bank = fakeMonzo()
  bank.approvedAt = new Date(Date.parse(NOW) - DAY / 1_000).toISOString()
  pay(bank, PERSONAL, -100, daysAgo(110))
  const result = await read(bank, daysAgo(120))
  expect(result.transactions).toHaveLength(1)
  expect(result.missing).toBeUndefined()
})

it('passes on any other refusal', async () => {
  const bank = fakeMonzo()
  bank.interrupt.push({ path: '/transactions', status: 429 })
  expect(await read(bank, daysAgo(3))).toMatchObject({ refused: 'limited' })
})

it('doesn’t ask for ever when the bank can’t get past where it started, and says what it left', async () => {
  const bank = fakeMonzo()
  const stuck = { ...monzoAdapter(answer(bank), () => new Date(bank.now)), transactions: async (_list: string, since: string) => ({ transactions: [], moves: [], potLists: [], ...Date.parse(since) < Date.parse(daysAgo(89)) ? { next: since } : {} }) }
  await expect(readList(stuck, PERSONAL, daysAgo(120), NOW, new Date(bank.now))).resolves.toMatchObject({ missing: { from: daysAgo(120), to: daysAgo(89) } })
  const never = { ...stuck, transactions: async (_list: string, since: string) => ({ transactions: [], moves: [], potLists: [], next: since }) }
  await expect(readList(never, PERSONAL, daysAgo(5), NOW, new Date(bank.now))).resolves.toMatchObject({ refused: 'failed' })
})
