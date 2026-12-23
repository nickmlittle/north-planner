// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { markWaiting, sortTransaction } from '../domain/cardSorting'
import { SETTLE_PAY_KEY, setSettleTick, settleWithoutFinal, tickPaidFromPayments } from '../domain/cardStatements'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import { someGoingBackLines } from '../domain/expectingBack'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { recordMove } from '../domain/setAside'
import { rememberTransferPerson } from '../state/transferPerson'
import { PayPage } from './PayPage'

// Pay is ticked at the real time: it's Fri 18 Dec.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-18T12:00:00Z'))
  window.localStorage.clear()
})
afterEach(() => { cleanup(); vi.useRealTimers() })

const NOV = 'amex:2026-11-24', DEC = 'amex:2026-12-24'
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const tx = (id: string, date: string, amountPence: number, destination: BudgetDestination | null, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description: id.toUpperCase(), merchant: id.toUpperCase(), amountPence, kind: 'purchase', cardSuffix: '41001', personId: 'ada', statementKey: NOV, importedAt: 'x',
  ...destination ? { sort: { lines: [{ amountPence, destination }], by: 'person' as const, at: 'x' } } : {}, ...overrides,
})

/**
 * November's bill is £1,250.00: Tesco £1,160.00 moved in, Ada's question £36.00 and a return of £54.00 on its way.
 * December so far: £412.30, moved in (Ada and Ben, example figures).
 */
function household(decemberPence = 41230): BudgetDocument {
  let document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.accounts = [{ id: 'joint', name: 'Monzo Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'going-out', name: 'Going out', accountId: 'joint' }]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }, { suffix: '41009', personId: 'ben' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    transactions: [
      tx('tesco', '2026-11-03', 116000, pot('groceries')), tx('question', '2026-11-12', 3600, null),
      tx('shoes', '2026-11-14', 5400, null, { sort: { lines: [{ amountPence: 5400, destination: pot('going-out'), expectingBack: true }], by: 'person', at: 'x' } }),
      tx('sainsburys', '2026-12-02', decemberPence, pot('groceries'), { statementKey: DEC }),
    ],
  }
  document = recordMove(document, 'amex', ['tesco', 'sainsburys'], new Date('2026-12-10T09:00:00Z'), 'm1')
  return markWaiting(document, 'question', { kind: 'person', personId: 'ada' }, 'Which jumper?', new Date('2026-11-21T09:00:00Z'))
}
/** The last upload came after the bill closed, so nothing is missing. */
const uploaded = (document: BudgetDocument): BudgetDocument => ({ ...document, card: { ...document.card!, upToDate: { amex: '2026-12-17T09:00:00Z' } } })

let latest: BudgetDocument
const onMove = vi.fn(), onAnswer = vi.fn(), onSort = vi.fn()
function open(document: BudgetDocument, statementKey: string | null = NOV, today = '2026-12-18') {
  latest = document
  const Harness = () => {
    const [current, setCurrent] = useState(document)
    return <PayPage document={current} setDocument={update => setCurrent(value => { latest = typeof update === 'function' ? update(value) : update; return latest })} statementKey={statementKey} today={today}
      onMove={onMove} onAnswer={onAnswer} onSort={onSort}/>
  }
  render(<Harness/>)
}

describe('Pay', () => {
  it('shows the bill’s amount as a copy button and whether the Amex pot covers it', () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    open(uploaded(household()))
    expect(screen.getByRole('heading', { name: 'Pay the November bill' })).toBeInTheDocument()
    expect(screen.getByText('✓ The Amex pot covers it')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Copy £1,250.00' }))
    expect(writeText).toHaveBeenCalledWith('1250.00')
  })

  it('offers £X to move first · Move and £X is waiting on your answers · Answer N', () => {
    rememberTransferPerson('ada')
    const document = uploaded(household())
    document.card!.transactions.push(tx('boots', '2026-11-20', 1250, pot('groceries')))
    open(document)
    const first = screen.getByText(/£12\.50 to move first/)
    expect(first).toHaveTextContent('£12.50 to move first · Move')
    fireEvent.click(within(first.closest('p')!).getByRole('button', { name: 'Move' }))
    expect(onMove).toHaveBeenCalled()
    const waiting = screen.getByText(/is waiting on your answers/)
    expect(waiting.closest('p')).toHaveTextContent('£36.00 is waiting on your answers · Answer 1')
    fireEvent.click(within(waiting.closest('p')!).getByRole('button', { name: 'Answer 1' }))
    expect(onAnswer).toHaveBeenCalledWith('ada')
  })

  it('on Ben’s device a wait on Ada reads £X is waiting on Ada · Ask Ada', () => {
    rememberTransferPerson('ben')
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    open(uploaded(household()))
    const line = screen.getByText(/is waiting on Ada/).closest('p')!
    expect(line).toHaveTextContent('£36.00 is waiting on Ada · Ask Ada')
    expect(screen.queryByText(/waiting on your answers/)).toBeNull()
    fireEvent.click(within(line).getByRole('button', { name: 'Ask Ada' }))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Which jumper?'))
  })

  it('when the last upload predates the close it asks Upload again to see the whole bill', () => {
    open(household())
    const line = screen.getByText(/Upload again to see the whole bill/).closest('p')!
    expect(line).toHaveTextContent('Upload again to see the whole bill · Upload')
    fireEvent.click(within(line).getByRole('button', { name: 'Upload' }))
    expect(screen.getByRole('dialog', { name: 'Upload' })).toBeInTheDocument()
    cleanup()
    open(uploaded(household()))
    expect(screen.queryByText(/Upload again/)).toBeNull()
  })

  it('a short Amex pot offers the top-up picker', () => {
    open(uploaded(household(3000)))
    const line = screen.getByText(/The Amex pot is £60\.00 short/).closest('p')!
    expect(line).toHaveTextContent('The Amex pot is £60.00 short · Top up')
    fireEvent.click(within(line).getByRole('button', { name: 'Top up' }))
    expect(screen.getByText('Where do you want to take £60.00 from?')).toBeInTheDocument()
  })

  it('Paid it ticks with Undo', () => {
    open(uploaded(household()))
    fireEvent.click(screen.getByRole('button', { name: 'Paid it' }))
    expect(latest.card!.statements[NOV]!.ticks![SETTLE_PAY_KEY]).toMatchObject({ amountPence: 125000 })
    expect(screen.getByText('Paid 18 December · £1,250.00 from the Amex pot · £90.00 floated')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(latest.card!.statements[NOV]?.ticks?.[SETTLE_PAY_KEY]).toBeUndefined()
    expect(screen.getByRole('button', { name: 'Paid it' })).toBeInTheDocument()
  })

  it('a payment row in a later upload ticks Paid', () => {
    const payment = tx('payment', '2026-12-17', -125000, null, { kind: 'payment', statementKey: DEC })
    const document = tickPaidFromPayments(uploaded(household()), [payment], new Date('2026-12-18T12:00:00Z'))
    open(document)
    expect(screen.getByText(/^Paid 17 December · £1,250\.00 from the Amex pot/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Paid it' })).toBeNull()
  })

  it('opens on the bill to pay when no bill is named', () => {
    open(uploaded(household()), null)
    expect(screen.getByRole('heading', { name: 'Pay the November bill' })).toBeInTheDocument()
  })

  it('keeps the Undo when the last bill is paid and none is named', () => {
    open(uploaded(household()), null)
    fireEvent.click(screen.getByRole('button', { name: 'Paid it' }))
    expect(screen.getByText('Nothing to pay')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('heading', { name: 'Pay the November bill' })).toBeInTheDocument()
  })

  it('a named bill that was paid outside North opens the empty state, not Pay', () => {
    const document = uploaded(household())
    document.card!.cards[0]!.setAside = { potId: 'amex-pot', fromCloseDate: '2026-12-24' }
    open(document, NOV)
    expect(screen.getByText('Nothing to pay')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Paid it' })).toBeNull()
  })

  it('on a shared device Answer N counts only the person Your questions will show, and asks that person', () => {
    const document = uploaded(household())
    document.card!.transactions.push(tx('ben-q', '2026-11-15', 1000, null, { personId: 'ben', cardSuffix: '41009' }))
    open(markWaiting(document, 'ben-q', { kind: 'person', personId: 'ben' }, 'Which one?', new Date('2026-11-21T09:00:00Z')))
    const line = screen.getByText(/is waiting on your answers/).closest('p')!
    expect(line).toHaveTextContent('£36.00 is waiting on your answers · Answer 1')
    expect(screen.getByText(/is waiting on Ben/).closest('p')).toHaveTextContent('£10.00 is waiting on Ben · Ask Ben')
    fireEvent.click(within(line).getByRole('button', { name: 'Answer 1' }))
    expect(onAnswer).toHaveBeenCalledWith('ada')
  })

  it('Ask Ada says it couldn’t copy where there is no clipboard', async () => {
    rememberTransferPerson('ben')
    Object.assign(navigator, { clipboard: undefined })
    open(uploaded(household()))
    fireEvent.click(screen.getByRole('button', { name: 'Ask Ada' }))
    expect(await screen.findByText('Couldn’t copy')).toBeInTheDocument()
  })

  it('a top-up works where crypto.randomUUID is missing', () => {
    vi.stubGlobal('crypto', {})
    open(uploaded(household(3000)))
    fireEvent.click(screen.getByRole('button', { name: 'Top up' }))
    chooseFirst(screen)
    fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
    expect(screen.getByText(/^Moved £60\.00 into the Amex pot/)).toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  describe('when an earlier bill was paid with something still open', () => {
    const day = '2027-01-12'
    /** November was paid with a £40.00 purchase still open, so £160.00 is left for December's £200.00. */
    function owed(answer: (document: BudgetDocument) => BudgetDocument = document => document, open_ = true): BudgetDocument {
      let document = household()
      document.card!.transactions = [tx('tesco', '2026-11-03', 10000, pot('groceries')), ...open_ ? [tx('hat', '2026-11-20', 4000, null)] : [], tx('sainsburys', '2026-12-02', 20000, pot('groceries'), { statementKey: DEC })]
      document.card!.moves = []
      document = answer(recordMove(document, 'amex', ['tesco', 'sainsburys'], new Date('2026-12-02T09:00:00Z'), 'm1'))
      document = { ...document, card: { ...document.card!, upToDate: { amex: '2027-01-11T09:00:00Z' } } }
      return setSettleTick(settleWithoutFinal(document, NOV, new Date('2026-11-30T09:00:00Z')), NOV, SETTLE_PAY_KEY, open_ ? 14000 : 10000, new Date('2026-12-03T09:00:00Z'))
    }
    const line = (text: RegExp) => screen.getByText(text).closest('p')!
    beforeEach(() => { vi.setSystemTime(new Date(`${day}T12:00:00Z`)); rememberTransferPerson('ada') })

    it('says how short the pot is, and lists what’s still to sort under The other answers', () => {
      open(owed(), DEC, day)
      expect(line(/The Amex pot is/)).toHaveTextContent('The Amex pot is £40.00 short · Top up')
      const answers = within(screen.getByRole('region', { name: 'The other answers' }))
      const row = answers.getByText(/from November’s bill/).closest('p')!
      expect(row).toHaveTextContent('£40.00 from November’s bill is still to sort · Sort')
      fireEvent.click(within(row).getByRole('button', { name: 'Sort' }))
      expect(onSort).toHaveBeenCalled()
    })

    it('asks the person it waits on, with that bill’s rows', () => {
      const writeText = vi.fn().mockResolvedValue(undefined)
      Object.assign(navigator, { clipboard: { writeText } })
      const waiting = owed(document => markWaiting(document, 'hat', { kind: 'person', personId: 'ben' }, 'Yours?', new Date('2026-11-21T09:00:00Z')))
      open(waiting, DEC, day)
      const row = line(/from November’s bill/)
      expect(row).toHaveTextContent('£40.00 from November’s bill is waiting on Ben · Ask Ben')
      fireEvent.click(within(row).getByRole('button', { name: 'Ask Ben' }))
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Yours?'))
      cleanup()
      rememberTransferPerson('ben')
      open(waiting, DEC, day)
      expect(line(/from November’s bill/)).toHaveTextContent('£40.00 from November’s bill is waiting on your answers · Answer 1')
    })

    it('says a refund is on its way, with nothing to press', () => {
      open(owed(document => sortTransaction(document, 'hat', someGoingBackLines({ amountPence: 4000 }, pot('going-out')), new Date('2026-11-21T09:00:00Z'))), DEC, day)
      const row = line(/from November’s bill/)
      expect(row).toHaveTextContent(/^£40\.00 from November’s bill is on its way back as a refund$/)
      expect(within(row).queryByRole('button')).toBeNull()
    })

    it('covers the bill once topped up', () => {
      open(owed(), DEC, day)
      fireEvent.click(screen.getByRole('button', { name: 'Top up' }))
      chooseFirst(screen)
      fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
      fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
      expect(screen.getByText('✓ The Amex pot covers it')).toBeInTheDocument()
      expect(latest.card!.gapMoves).toMatchObject([{ pence: -4000, id: expect.stringMatching(/^float:amex:2026-11-24:/) }])
    })

    it('leaves The other answers out when there are none', () => {
      open(owed(undefined, false), DEC, day)
      expect(screen.getByText('✓ The Amex pot covers it')).toBeInTheDocument()
      expect(screen.queryByText('The other answers')).toBeNull()
    })
  })
})

/** Nothing is chosen for you: take the first source unless one already is. */
function chooseFirst(within_: { queryAllByRole: (role: 'radio') => HTMLElement[] }) {
  const radios = within_.queryAllByRole('radio') as HTMLInputElement[]
  if (radios.length && !radios.some(radio => radio.checked)) fireEvent.click(radios[0]!)
}
