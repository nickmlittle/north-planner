// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { checkPotBalance } from '../domain/potBalances'
import { Harness, MonthHarness, closingHousehold, household, monthHousehold, sortingHousehold, statementHousehold, tx } from './Spending.testkit'

afterEach(cleanup)

it('shows what’s left in each pot when sorting', () => {
  render(<Harness initial={monthHousehold()}/>)
  fireEvent.click(screen.getByRole('button', { name: /^UNSORTED/ }))
  const options = within(within(screen.getByRole('dialog')).getByRole('list', { name: 'Suggested pots and accounts' })).getAllByRole('button')
  expect(options.map(option => option.textContent)).toContain('Eating out · JointJoint£86.00 left')
  expect(options.map(option => option.textContent)).toContain('Treats · AdaSuggested · Ada’s card£12.50 over')
})

it('shows what’s spare in a carry-over pot, how it’s worked out, and checks it against the bank', () => {
  const document = monthHousehold()
  document.budget.pots.push({ id: 'bills', name: 'Bills', accountId: 'joint' })
  document.budget.snapshots['2026-11']!.items.push({ id: 'ins', name: 'Car insurance', categoryId: 'c', entryAmountPence: 61200, amountPence: 5100, frequency: 'annually', destination: { kind: 'pot', potId: 'bills' }, funding: 'equal' })
  document.card!.pots = { bills: { carriesOver: true } }
  document.card!.transactions.push(
    tx('b1', '2026-10-10', 'STREAMFLIX', 8600, { statementKey: 'amex:2026-10-24', sort: { lines: [{ amountPence: 8600, destination: { kind: 'pot', potId: 'bills' } }], by: 'person', at: 'x' } }),
    tx('b2', '2026-11-05', 'STREAMFLIX', 1999, { sort: { lines: [{ amountPence: 1999, destination: { kind: 'pot', potId: 'bills' } }], by: 'person', at: 'x' } }),
  )
  render(<MonthHarness initial={document}/>)
  expect(within(screen.getByRole('list', { name: 'Bills and savings' })).getByRole('button', { name: /^Bills: .*not checked yet$/i })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /^Bills:/ }))
  expect(within(screen.getByRole('region', { name: 'Bills: the answer' })).getByText(/not checked yet$/i)).toBeInTheDocument()
  const sums = () => [...window.document.body.querySelectorAll('.carry-over-sums > div')].map(row => row.textContent)
  expect(sums()).toEqual(['Not checked yet—', 'Waiting to settle · October bill−£86.00', 'Waiting to settle · November bill−£19.99'])
  // The yearly item it saves for has no renewal date yet.
  expect(screen.getByRole('list', { name: 'Yearly bills set aside here' })).toHaveTextContent('Car insuranceNo renewal date£51.00 a month£612.00 a year')
  // Check › is Check pots, scoped to the pot (PR 11). Once Monzo's £1,240.00 is checked, spare follows.
  cleanup()
  render(<MonthHarness initial={checkPotBalance(document, 'bills', 124000, new Date('2026-11-12T09:00:00Z'))}/>)
  fireEvent.click(screen.getByRole('button', { name: /^Bills:/ }))
  expect(sums()[0]).toMatch(/^In Monzo · checked .+£1,240.00$/)
  expect(sums()).toContain('Spare£1,134.01')
  expect(within(screen.getByRole('region', { name: 'Bills: the answer' })).getByText(/^£1,134\.01 spare/)).toBeInTheDocument()
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('button', { name: 'Spending' }))
  expect(screen.getByRole('button', { name: /^Bills: £1,134\.01 spare/ })).toBeInTheDocument()
})

it('lists the bills in play on Spending › Amex, and only paid bills under Paid bills', () => {
  render(<Harness initial={statementHousehold()} startView="transactions" today="2026-11-30"/>)
  expect(within(screen.getByRole('list', { name: 'Bills in play' })).getAllByRole('button').map(row => row.textContent)).toEqual(['November bill · £737.91', 'October bill · £40.00'])
  fireEvent.click(screen.getByRole('button', { name: 'Paid bills' }))
  expect(screen.getByRole('heading', { name: /^Paid bills/ })).toBeInTheDocument()
  expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('button', { name: 'Amex' })).toBeInTheDocument()
  expect(screen.getByText('No paid bills yet')).toBeInTheDocument()
})

it('shows a statement’s checks, then its Settle up steps on the same page, with the breakdown folded', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={statementHousehold()} startView="transactions" today="2026-11-30" onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: /^November bill/ }))
  expect(screen.getByRole('heading', { name: 'November bill' })).toBeInTheDocument()
  // A bill in play goes back to Spending › Amex.
  expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('button', { name: 'Amex' })).toBeInTheDocument()
  expect(screen.getByText('To Amex by Sat 19 Dec').nextElementSibling).toHaveTextContent('£737.91')
  expect(screen.getByText('✓ All 10 sorted')).toBeInTheDocument()
  expect(screen.getByText('No summary from Amex yet')).toBeInTheDocument()
  // The breakdown is folded, with its figures inside.
  const months = screen.getByText('Which months it counts in').closest('details')!
  expect(months).not.toHaveAttribute('open')
  expect(months.querySelector('summary')).toHaveTextContent('October £10.00 · November £727.91')
  expect([...months.querySelectorAll('.statement-months > div')].map(row => row.textContent)).toEqual(['Counts in October£10.00', 'Counts in November£727.91'])
  const shares = screen.getByText('Shares by account').closest('details')!
  expect(within(within(shares).getByRole('region', { name: 'Ada' })).getByText('Treats · Ada').nextElementSibling).toHaveTextContent('£212.50')
  expect(within(within(shares).getByRole('region', { name: 'Joint' })).getByText('One-offs, already in Joint').nextElementSibling).toHaveTextContent('£112.81')
  // Not complete yet: what it's waiting for instead of steps.
  const waiting = screen.getByRole('list', { name: 'Before you can settle up' })
  expect(waiting).toHaveTextContent('Bring in the final export')
  expect(waiting).toHaveTextContent('Amex shows a payment of £40.00 on 8 Nov')
  expect(screen.queryByRole('region', { name: 'Settle-up steps' })).not.toBeInTheDocument()
  fireEvent.click(within(waiting).getByRole('button', { name: 'Settle without it' }))
  // Ready: the steps come inline, in account columns.
  expect(screen.getByRole('heading', { name: 'Settle up0 of 5 done' })).toBeInTheDocument()
  const ada = within(screen.getByRole('region', { name: 'Ada steps' }))
  expect(ada.getAllByRole('listitem').map(item => item.querySelector('.step-main')?.textContent)).toEqual(['Out of Treats£212.50', 'Send to Joint£212.50'])
  // Joint's pot moves and paying Amex from Joint are one group, with Pay last.
  const joint = within(screen.getByRole('region', { name: 'Joint steps' }))
  expect(joint.getAllByRole('listitem').map(item => item.querySelector('.step-main')?.textContent)).toEqual(['Out of Eating out£64.00', 'Out of Groceries£348.60', 'Pay Amex from Joint£737.91'])
  expect(joint.getByText('Includes £112.81 of one-offs already in Joint')).toBeInTheDocument()
  fireEvent.click(ada.getByRole('button', { name: 'Out of Treats done' }))
  expect(saved!.card!.statements['amex:2026-11-24']!.ticks!['settle:out:treats']).toMatchObject({ amountPence: 21250 })
  expect(screen.getByRole('heading', { name: 'Settle up1 of 5 done' })).toBeInTheDocument()
  for (const name of ['Send to Joint done', 'Out of Eating out done', 'Out of Groceries done', 'Pay Amex from Joint done']) fireEvent.click(screen.getByRole('button', { name }))
  expect(saved!.card!.statements['amex:2026-11-24']!.settledAt).toEqual(expect.any(String))
  // All ticked: the chip says Settled and the steps fold to one line; no banner.
  expect(screen.getAllByText(/^Settled /).length).toBeGreaterThan(0)
  expect(screen.getByRole('button', { name: /^Settle up5 of 5 done/ })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText(/is settled/)).not.toBeInTheDocument()
})

it('says what a statement is waiting for before it can be settled', () => {
  const document = statementHousehold()
  document.card!.transactions.push(tx('late', '2026-11-20', 'NEW SHOP', 500))
  render(<Harness initial={document} startView="transactions" today="2026-11-20"/>)
  fireEvent.click(screen.getByRole('button', { name: /^November bill/ }))
  const waiting = screen.getByRole('list', { name: 'Before you can settle up' })
  expect(within(waiting).getByText('Closes Tue 24 Nov')).toBeInTheDocument()
  expect(within(waiting).getByText('1 transaction to sort')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Settle up/ })).not.toBeInTheDocument()
  fireEvent.click(within(waiting).getByRole('button', { name: 'Sort them' }))
  expect(screen.getByRole('heading', { name: /^To sort/ })).toBeInTheDocument()
})

it('offers to tick Pay when Amex shows a matching payment', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={statementHousehold()} startView="transactions" today="2026-11-30" onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: /^October bill/ }))
  expect(screen.getByText('✓ Matches Amex’s summary')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Tick Pay Amex' })).not.toBeInTheDocument()
  cleanup()
  const document = statementHousehold()
  document.card!.transactions.find(row => row.id === 'pay')!.statementKey = 'amex:2026-10-24'
  render(<Harness initial={document} startView="transactions" today="2026-11-30" onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: /^October bill/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Tick Pay Amex' }))
  expect(saved!.card!.statements['amex:2026-10-24']!.ticks!['settle:pay']).toMatchObject({ amountPence: 4000 })
})

it('Close <Month> is one page in four parts: covers with their sources, money left stays, what waits, then Close (C7)', () => {
  let saved: BudgetDocument | undefined
  const document = closingHousehold()
  document.card!.transactions.push(tx('o4', '2026-10-20', 'JOHN LEWIS', 3800, { statementKey: 'amex:2026-10-24', waiting: { on: { kind: 'discuss' }, at: '2026-10-28T09:00:00Z' } }))
  window.localStorage.setItem('north.transferPerson', 'ada')
  render(<MonthHarness initial={document} today="2026-11-01" onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: 'October (previous month)' }))
  // Spending › October, not closed: its one exception line opens the Close flow. No covers or tables on the record.
  expect(screen.queryByRole('heading', { name: /Cover/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /^Close October/ }))
  expect(screen.getByRole('heading', { level: 1, name: 'Close October' })).toBeInTheDocument()
  // From the 1st: no late-posting gate, no "All October transactions are in", no tables and no payday.
  expect(screen.queryByText(/transactions are in|take a few days to post|You can close now/)).not.toBeInTheDocument()
  expect(window.document.querySelector('table')).toBeNull()
  expect(screen.queryByRole('heading', { name: /Payday|Carry-over/ })).not.toBeInTheDocument()
  const headings = screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent)
  expect(headings).toEqual(['Cover what went over1', 'Money left stays in its pot'])
  // 1. Cover what went over: the sources are as before, "moves no money" included.
  const coverFrom = screen.getByLabelText('Cover Eating out from')
  expect(coverFrom).toHaveDisplayValue('Joint')
  expect([...(coverFrom as HTMLSelectElement).options].map(option => option.text)).toEqual(['Joint', 'Treats · Ada · £200.00 left', 'Car · Joint · £45.00 left', 'Groceries · Joint · £8.20 left', 'November’s Eating out (moves no money)'])
  expect(coverFrom.closest('.step-row')).toHaveTextContent('Eating out · £35.00 over · cover from')
  expect(screen.getByRole('button', { name: 'Copy £35.00' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Move from Joint into Eating out done' }))
  expect(saved!.card!.months['2026-10']!.coverTicks!['cover:eating']).toMatchObject({ amountPence: 3500 })
  // 2. Money left stays in its pot, one sentence each, with Change; the build-up flag stays.
  expect([...screen.getByRole('list', { name: 'Money left' }).querySelectorAll(':scope > li > span')].map(row => row.textContent)).toEqual(['Car £45.00 stays in Car', 'Groceries £8.20 stays in Groceries', 'Treats £200.00 stays in Treats'])
  expect(screen.getByText(/Car has built up £180\.00, more than £160\.00/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Change: move money out of Car' }))
  fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Amount moved'), { target: { value: '100.00' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record the move' }))
  expect(saved!.card!.pots.car!.movedOut).toEqual([{ pence: 10000, at: expect.any(String) }])
  // 3. Still waiting, for information only.
  expect(screen.getByText('1 waiting · £38.00 · counts in October once it’s sorted')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Go through them' })).not.toBeInTheDocument()
  fireEvent.change(coverFrom, { target: { value: 'next-month' } })
  expect(screen.getByText(/Leaves Eating out £35\.00 short in November\./)).toBeInTheDocument()
  // 4. Close October: who closed it is recorded, and the page becomes its record.
  fireEvent.click(screen.getByRole('button', { name: 'Close October' }))
  expect(saved!.card!.months['2026-10']).toMatchObject({ closedAt: expect.any(String), closedBy: 'ada', covers: [{ potId: 'eating', amountPence: 3500, source: { kind: 'next-month' } }], leftovers: { car: 4500, groceries: 820, treats: 20000 } })
  expect(screen.queryByRole('button', { name: 'Close October' })).not.toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'How October went' })).toHaveTextContent('Eating out £35.00 over, covered from November’s Eating out. Car £45.00 left, stayed in Car. Groceries £8.20 left, stayed in Groceries. Treats £200.00 left, stayed in Treats.')
  expect(screen.getByRole('region', { name: 'How October went' })).toHaveTextContent(/Closed \w{3} \d+ \w{3} by Ada\.$/)
  expect(decodeBudgetDocument(JSON.parse(JSON.stringify(saved)))).toEqual(saved)
  window.localStorage.removeItem('north.transferPerson')
})

it('Close waits only for rows to sort, and opens from the 1st', () => {
  const document = closingHousehold()
  document.card!.transactions.push(tx('o9', '2026-10-30', 'SHOP', 1200, { statementKey: 'amex:2026-10-24' }))
  render(<MonthHarness initial={document} today="2026-11-01" onChange={() => {}}/>)
  fireEvent.click(screen.getByRole('button', { name: 'October (previous month)' }))
  fireEvent.click(screen.getByRole('button', { name: /^Close October/ }))
  expect(screen.getByRole('button', { name: 'Close October' })).toBeDisabled()
  expect(screen.getByRole('button', { name: '1 transaction to sort first' })).toBeInTheDocument()
})

it('Spending › <Month>: a late row shows Changed since closed, and Close again settles it', () => {
  let document = closingHousehold()
  document.card!.months['2026-10'] = { closedAt: '2026-11-04T09:00:00Z', closedBy: 'ben', closedSpent: { 'pot:groceries': 49360, 'pot:eating': 18500, 'pot:car': 3500 }, leftovers: { groceries: 2640, car: 4500 }, covers: [] }
  let saved: BudgetDocument | undefined
  render(<MonthHarness initial={document} today="2026-11-06" onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: 'October (previous month)' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Spending · October' })).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'How October went' })).toHaveTextContent(/Closed Wed 4 Nov by Ben\.$/)
  // How each pot ended, from October's own figures.
  expect(screen.getByRole('button', { name: 'Groceries: £511.80 of £520.00 · £8.20 left' })).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'What happened' })).toHaveTextContent('October bill')
  expect(screen.getByRole('region', { name: 'October’s transactions' })).toHaveTextContent('GREEN GROCER')
  // No live Amex figures and no checks on an earlier month.
  expect(screen.queryByRole('region', { name: 'Amex' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Changed since closed · +£18.20 in Groceries · Close again' }))
  expect(screen.getByText('Changed since closed · +£18.20 in Groceries')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Close again' }))
  expect(saved!.card!.months['2026-10']!.closedSpent!['pot:groceries']).toBe(51180)
  document = saved!
  expect(document.card!.months['2026-10']!.leftovers).toEqual({ groceries: 820, car: 4500, treats: 20000 })
  expect(screen.queryByText(/Changed since closed/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Close again' })).not.toBeInTheDocument()
})

describe('on desktop', () => {
  const desktop = () => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  afterEach(() => vi.unstubAllGlobals())

  it('sorts from the keyboard: arrows move, Enter places the suggestion, A makes a rule, S splits, / chooses a pot', async () => {
    desktop()
    let saved: BudgetDocument | undefined
    render(<Harness initial={sortingHousehold()} onChange={next => { saved = next }}/>)
    const table = screen.getByRole('table', { name: 'To sort' })
    expect(table).toHaveAccessibleDescription('J K move · ↵ place · / choose a pot · A always · S split · W waiting')
    // No Place column: Enter places, and a quiet ✓ does for the mouse.
    expect(within(table).queryByRole('button', { name: 'Place' })).not.toBeInTheDocument()
    const rows = () => within(table).getAllByRole('row').slice(1)
    expect(rows().map(row => row.getAttribute('aria-label'))).toEqual(['TRAIN TICKETS ONLINE, £9.00, Mon 9 Nov', 'TRAIN TICKETS ONLINE, £112.81, Sun 8 Nov'])
    expect(within(rows()[0]!).getByLabelText('Pot for TRAIN TICKETS ONLINE')).toHaveDisplayValue('Treats · Ada · nothing planned')
    expect(within(rows()[0]!).getByText('Suggested')).toHaveClass('status-chip')
    expect(within(rows()[0]!).getByRole('button', { name: 'Place TRAIN TICKETS ONLINE in Treats · Ada' })).toBeInTheDocument()
    rows()[0]!.focus()
    fireEvent.keyDown(rows()[0]!, { key: 'j' })
    expect(rows()[1]).toHaveFocus()
    fireEvent.keyDown(rows()[1]!, { key: 'k' })
    expect(rows()[0]).toHaveFocus()
    fireEvent.keyDown(rows()[0]!, { key: 'ArrowDown' })
    expect(rows()[1]).toHaveFocus()
    fireEvent.keyDown(rows()[1]!, { key: '/' })
    expect(within(rows()[1]!).getByLabelText('Pot for TRAIN TICKETS ONLINE')).toHaveFocus()
    fireEvent.change(within(rows()[1]!).getByLabelText('Pot for TRAIN TICKETS ONLINE'), { target: { value: 'pot:eating' } })
    fireEvent.keyDown(within(rows()[1]!).getByLabelText('Pot for TRAIN TICKETS ONLINE'), { key: 'Enter' })
    expect(saved!.card!.transactions.find(row => row.id === 'new')!.sort?.lines[0]?.destination).toEqual({ kind: 'pot', potId: 'eating' })
    expect(screen.getByRole('status')).toHaveTextContent('Sorted TRAIN TICKETS ONLINE to Eating out · Joint.')
    await new Promise(resolve => requestAnimationFrame(resolve))
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toHaveFocus()
    fireEvent.keyDown(rows()[0]!, { key: 'a' })
    expect(within(rows()[0]!).getByRole('checkbox')).toBeChecked()
    fireEvent.keyDown(rows()[0]!, { key: 'Enter' })
    // The merchant went to Eating out a moment ago, so that's now the suggestion.
    expect(saved!.card!.rules.at(-1)).toMatchObject({ contains: 'TRAIN', destination: { kind: 'pot', potId: 'eating' } })
    expect(screen.queryByRole('table', { name: 'To sort' })).not.toBeInTheDocument()
  })

  it('opens the split editor with S', () => {
    desktop()
    render(<Harness initial={sortingHousehold()}/>)
    const row = within(screen.getByRole('table', { name: 'To sort' })).getAllByRole('row')[1]!
    fireEvent.keyDown(row, { key: 's' })
    expect(screen.getByRole('dialog', { name: 'Split TRAIN TICKETS ONLINE' })).toBeInTheDocument()
  })

  it('leads with the card and its bills in play, one Bring in, and no side rail', () => {
    desktop()
    render(<Harness initial={statementHousehold()} startView="transactions" today="2026-11-30"/>)
    expect(screen.getByRole('heading', { level: 1, name: 'Amex' })).toBeInTheDocument()
    // No statement wording in the header (sections PR 8): the bills in play are rows under it.
    expect(window.document.querySelector('.page-header')).not.toHaveTextContent(/statement/i)
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(window.document.querySelectorAll('.page-header .primary-button')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Bring in' })).toHaveClass('primary-button')
    expect(screen.queryByRole('tab')).toBeNull()
  })
})

describe('the Amex pot', () => {
  afterEach(() => vi.unstubAllGlobals())
  const sorted = (potId: string, amountPence: number) => ({ sort: { lines: [{ amountPence, destination: { kind: 'pot' as const, potId } }], by: 'person' as const, at: 'x' } })
  function withPot(): BudgetDocument {
    const document = household()
    document.budget.accounts.push({ id: 'ben-own', name: 'Current', provider: 'Nationwide', ownerPersonIds: ['ben'] })
    document.budget.pots.push({ id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'fuel', name: 'Fuel', accountId: 'ben-own' })
    document.card!.cards[0]!.setAside = { potId: 'amex-pot', fromCloseDate: '2026-11-24' }
    document.card!.transactions = [
      tx('old', '2026-10-20', 'OLD SHOP', 999, { statementKey: 'amex:2026-10-24', ...sorted('groceries', 999) }),
      tx('grocer', '2026-11-04', 'GREEN GROCER', 4460, sorted('groceries', 4460)),
      tx('fuel', '2026-11-06', 'FUEL STOP', 5820, { cardSuffix: '41009', personId: 'ben', ...sorted('fuel', 5820) }),
      tx('todo', '2026-11-07', 'CORNER CAFE', 1800),
    ]
    return document
  }

  it('To move is one line in Sort: the figure, whenever it suits, and Move it opens the move sheet', () => {
    let saved: BudgetDocument | undefined
    render(<Harness step="move" initial={withPot()} onChange={next => { saved = next }}/>)
    const section = screen.getByRole('region', { name: 'To move' })
    expect(section).toHaveTextContent('£102.80 is sorted and not in the Amex pot yet · whenever suits')
    // It never blocks: To sort is still there with its row.
    expect(screen.getByRole('heading', { name: 'To sort · 1' })).toBeInTheDocument()
    fireEvent.click(within(section).getByRole('button', { name: 'Move it' }))
    const dialog = screen.getByRole('dialog', { name: 'Move to the Amex pot' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Moved £102.80' }))
    expect(saved!.card!.moves![0]!.transactions.map(row => row.transactionId).sort()).toEqual(['fuel', 'grocer'])
    // Undo is a toast; no check follows a move (C4).
    expect(window.document.querySelector('.spending-message')).toHaveTextContent('Moved £102.80 to the Amex pot.')
    expect(screen.queryByRole('button', { name: 'Check balances' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'To move' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(saved!.card!.moves).toBeUndefined()
  })

  it('never locks the move behind Placed for you (C2): placements already count', () => {
    const document = withPot()
    document.card!.transactions[1]!.sort!.by = 'rule'
    render(<Harness initial={document}/>)
    expect(screen.getByRole('heading', { name: 'Placed for you · 1' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'To move' })).toHaveTextContent('£102.80 is sorted')
    expect(screen.queryByText(/comes after Sort/)).not.toBeInTheDocument()
  })

  it('a pot page names the Amex’s share still in it: the move is deferred (C4)', () => {
    const document = withPot()
    document.card!.pots = { groceries: { checkedBalance: { pence: 50000, at: '2026-11-01T00:00:00.000Z' } } }
    render(<MonthHarness initial={document}/>)
    fireEvent.click(screen.getByRole('button', { name: /^Groceries/ }))
    expect(window.document.querySelector('.pot-money')!.textContent).toBe('£500.00 in Monzo · £54.59 of it the Amex’s, to move')
    // £44.60 of November's GREEN GROCER, and £9.99 of October's, from before the Amex pot, still to settle.
  })

  it('tags moved transactions in All transactions, and a re-sort as changed since moved', () => {
    const document = withPot()
    document.card!.moves = [{ id: 'm1', cardId: 'amex', at: '2026-11-07T09:00:00Z', transactions: [{ transactionId: 'grocer', lines: [{ amountPence: 4460, destination: { kind: 'pot', potId: 'fuel' } }] }] }]
    render(<Harness initial={document} startView="transactions"/>)
    expect(screen.getByRole('button', { name: /^GREEN GROCER.*changed since moved/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^FUEL STOP/ })).not.toHaveAccessibleName(/moved/)
    // October is before the pot: no tag.
    expect(screen.getByRole('button', { name: /^OLD SHOP/ })).not.toHaveAccessibleName(/moved/)
  })

  it('shows the Amex pot from the Amex on Spending’s page', () => {
    const document = withPot()
    document.card!.pots = { groceries: { checkedBalance: { pence: 50000, at: '2026-11-01T00:00:00.000Z' } } }
    document.card!.moves = [{ id: 'm1', cardId: 'amex', at: '2026-11-05T09:00:00.000Z', transactions: [{ transactionId: 'grocer', lines: [{ amountPence: 4460, destination: { kind: 'pot', potId: 'groceries' } }] }] }]
    render(<MonthHarness initial={document}/>)
    expect(screen.getByRole('button', { name: /^(Open )?Groceries\b/ })).toBeInTheDocument()
    // The Amex pot: a link from the Amex on Spending's page.
    fireEvent.click(screen.getByRole('button', { name: /^The .* pot$/ }))
    expect(screen.getByRole('heading', { level: 1, name: 'Amex pot' })).toBeInTheDocument()
    expect(screen.getByText(/^Pays the Amex from the \w+ bill$/)).toBeInTheDocument()
    const bills = within(screen.getByRole('list', { name: 'Bills it pays' })).getAllByRole('listitem')
    expect(bills[0]).toHaveTextContent('November bill so far£44.60 in the Amex pot · £58.20 to move · £18.00 to sort£120.80')
  })

  it('a statement paid from the pot shows what’s in it, moves the rest, then pays from the pot', () => {
    const document = withPot()
    document.card!.transactions = document.card!.transactions.filter(row => row.id !== 'todo')
    document.card!.statements['amex:2026-11-24'] = { cardId: 'amex', closeDate: '2026-11-24', settleWithoutFinalAt: '2026-11-26T09:00:00Z' }
    render(<Harness initial={document} startView="transactions" today="2026-11-30"/>)
    // The bill row (C5) opens its page.
    fireEvent.click(within(screen.getByRole('list', { name: 'Bills in play' })).getByRole('button', { name: /^November · / }))
    // Ready: Pay with the float. Anything still to move comes first.
    expect(screen.getByText('£102.80 to move first')).toBeInTheDocument()
    fireEvent.click(within(window.document.querySelector<HTMLElement>('.pay-answer')!).getByRole('button', { name: 'Move it' }))
    const dialog = screen.getByRole('dialog', { name: 'Move to the Amex pot' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Moved £102.80' }))
    expect(screen.getByText(/^Covered · /)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Paid it' }))
    expect(screen.getByText(/^Paid .* from the Amex pot/)).toBeInTheDocument()
  })

  it('shows nothing to move without a set-aside pot', () => {
    const document = withPot()
    delete document.card!.cards[0]!.setAside
    render(<Harness initial={document}/>)
    expect(screen.queryByRole('button', { name: 'Move to the Amex pot' })).not.toBeInTheDocument()
  })
})
