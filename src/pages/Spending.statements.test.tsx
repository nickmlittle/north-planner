// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import type { BudgetDocument } from '../domain/budgetDocument'
import { checkPotBalance } from '../domain/potBalances'
import { SpendingScreen } from './SpendingScreen'
import { Harness, MonthHarness, household, monthHousehold, sortingHousehold, statementHousehold, tx } from './Spending.testkit'

afterEach(cleanup)

it('shows what’s left in each pot when sorting', () => {
  render(<Harness initial={monthHousehold()}/>)
  fireEvent.click(screen.getByRole('button', { name: /^UNSORTED/ }))
  const options = within(within(screen.getByRole('dialog')).getByRole('list', { name: 'Suggested pots and accounts' })).getAllByRole('button')
  expect(options.map(option => option.textContent)).toContain('Eating out · JointJoint£86.00 left')
  expect(options.map(option => option.textContent)).toContain('Treats · AdaSuggested · Ada’s card£12.50 over')
})

it('shows what’s spare in a carry-over pot once it’s checked against the bank', () => {
  const document = monthHousehold()
  document.budget.pots.push({ id: 'bills', name: 'Bills', accountId: 'joint' })
  document.budget.snapshots['2026-11']!.items.push({ id: 'ins', name: 'Car insurance', categoryId: 'c', entryAmountPence: 61200, amountPence: 5100, frequency: 'annually', destination: { kind: 'pot', potId: 'bills' }, funding: 'equal' })
  document.card!.pots = { bills: { carriesOver: true } }
  document.card!.transactions.push(
    tx('b1', '2026-10-10', 'STREAMFLIX', 8600, { statementKey: 'amex:2026-10-24', sort: { lines: [{ amountPence: 8600, destination: { kind: 'pot', potId: 'bills' } }], by: 'person', at: 'x' } }),
    tx('b2', '2026-11-05', 'STREAMFLIX', 1999, { sort: { lines: [{ amountPence: 1999, destination: { kind: 'pot', potId: 'bills' } }], by: 'person', at: 'x' } }),
  )
  render(<MonthHarness initial={checkPotBalance(document, 'bills', 124000, new Date('2026-11-12T09:00:00Z'))}/>)
  expect(screen.queryByRole('heading', { name: 'Bills and savings' })).toBeNull()
  expect(screen.getByRole('list', { name: 'Your pots' })).toBeInTheDocument()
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
  expect(waiting).toHaveTextContent('Upload the final export')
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

it('after Always put, the next row is one still to sort, not one the new rule just placed', () => {
  // TRAIN £9.00 then TRAIN £112.81: a rule from the first sorts the second too, so nothing is left to open.
  render(<Harness initial={sortingHousehold()}/>)
  fireEvent.click(within(screen.getByRole('list', { name: 'To sort' })).getByRole('button', { name: /^TRAIN TICKETS ONLINE, £9\.00/ }))
  const sheet = screen.getByRole('dialog', { name: 'Sort TRAIN TICKETS ONLINE' })
  fireEvent.click(within(sheet).getByLabelText(/^Always put TRAIN TICKETS ONLINE in/))
  fireEvent.click(within(within(sheet).getByRole('list', { name: 'Suggested pots and accounts' })).getByRole('button', { name: /^Treats · Ada/ }))
  const place = within(sheet).queryByRole('button', { name: 'Place in Treats · Ada' })
  if (place) fireEvent.click(place)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'To sort' })).toHaveTextContent('✓ Nothing left to sort')
})

describe('on desktop', () => {
  const desktop = () => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  afterEach(() => vi.unstubAllGlobals())

  it('places a row from its pot picker: last time’s pot fills it, Place, then focus moves on', async () => {
    desktop()
    let saved: BudgetDocument | undefined
    render(<Harness initial={sortingHousehold()} onChange={next => { saved = next }}/>)
    const table = screen.getByRole('table', { name: 'To sort' })
    const rows = () => within(table).getAllByRole('row').slice(1)
    expect(rows().map(row => row.querySelector('.sort-table-merchant')!.textContent)).toEqual(['TRAIN TICKETS ONLINE', 'TRAIN TICKETS ONLINE'])
    // Last time's pot fills the picker and says so; Place is ready.
    expect(within(rows()[0]!).getByLabelText('Pot for TRAIN TICKETS ONLINE')).toHaveDisplayValue('Treats · Ada · suggested · nothing planned')
    expect(within(rows()[0]!).getByRole('button', { name: 'Place TRAIN TICKETS ONLINE in Treats · Ada' })).toBeEnabled()
    fireEvent.change(within(rows()[1]!).getByLabelText('Pot for TRAIN TICKETS ONLINE'), { target: { value: 'pot:eating' } })
    fireEvent.click(within(rows()[1]!).getByRole('button', { name: /^Place TRAIN TICKETS ONLINE/ }))
    expect(saved!.card!.transactions.find(row => row.id === 'new')!.sort?.lines[0]?.destination).toEqual({ kind: 'pot', potId: 'eating' })
    expect(screen.getByRole('status')).toHaveTextContent('Sorted TRAIN TICKETS ONLINE to Eating out · Joint.')
    await new Promise(resolve => requestAnimationFrame(resolve))
    expect(rows()).toHaveLength(1)
    expect(within(rows()[0]!).getByRole('combobox')).toHaveFocus()
  })

  it('with no pot last time the picker reads Pot and Place waits; a refund asks which order', () => {
    desktop()
    const document = sortingHousehold()
    document.card!.transactions.push(tx('chemist', '2026-11-10', 'PHARMACY', 849), tx('asos-back', '2026-11-11', 'ASOS refund', -7298, { merchant: 'ASOS' }))
    render(<Harness initial={document}/>)
    const table = screen.getByRole('table', { name: 'To sort' })
    const row = (name: string) => within(table).getAllByRole('row').find(each => each.querySelector('.sort-table-merchant')?.textContent === name)!
    expect(within(row('PHARMACY')).getByLabelText('Pot for PHARMACY')).toHaveDisplayValue('Pot')
    expect(within(row('PHARMACY')).getByRole('button', { name: 'Place PHARMACY' })).toBeDisabled()
    expect(within(row('ASOS refund')).queryByRole('combobox')).not.toBeInTheDocument()
    expect(within(row('ASOS refund')).getByRole('button', { name: 'Which order? ›' })).toBeInTheDocument()
  })

  it('shows every row’s Place button at rest, and lets the merchant wrap (mouse-first, decided 5)', () => {
    const css = ['./Spending.css', './ReviewFlow.css'].map(file => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n')
    expect(css).not.toMatch(/\.sort-table-place\{[^}]*opacity:0/)
    expect(css).not.toMatch(/\.sort-table td:first-child[^{]*\{[^}]*nowrap/)
  })

  it('a merchant opens its sort panel, and its row says so', () => {
    desktop()
    render(<Harness initial={sortingHousehold()}/>)
    const row = within(screen.getByRole('table', { name: 'To sort' })).getAllByRole('row')[1]!
    fireEvent.click(within(row).getByRole('button', { name: 'TRAIN TICKETS ONLINE' }))
    expect(screen.getByRole('dialog', { name: 'Sort TRAIN TICKETS ONLINE' })).toBeInTheDocument()
    expect(row).toHaveTextContent('Open in the panel →')
    expect(within(row).queryByRole('combobox')).not.toBeInTheDocument()
  })

it('leads with the card and its bills in play, one Upload, and no side rail', () => {
    desktop()
    render(<Harness initial={statementHousehold()} startView="transactions" today="2026-11-30"/>)
    expect(screen.getByRole('heading', { level: 1, name: 'Amex' })).toBeInTheDocument()
    // No statement wording in the header (sections PR 8): the bills in play are rows under it.
    expect(window.document.querySelector('.page-header')).not.toHaveTextContent(/statement/i)
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(window.document.querySelectorAll('.page-header .primary-button')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Upload' })).toHaveClass('primary-button')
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

  it('the Moves step says what is to move so far, with no button until To sort is empty', () => {
    const onMoves = vi.fn()
    const { unmount } = render(<Harness step="move" initial={withPot()} onMoves={onMoves}/>)
    expect(screen.getByRole('region', { name: 'Moves' })).toHaveTextContent('£102.80 to move into the Amex pot so far. Sort the last 1, then move it once.')
    expect(within(screen.getByRole('region', { name: 'Moves' })).queryByRole('button')).not.toBeInTheDocument()
    unmount()
    const sortedAll = withPot()
    sortedAll.card!.transactions = sortedAll.card!.transactions.filter(row => row.id !== 'todo')
    render(<Harness step="move" initial={sortedAll} onMoves={onMoves}/>)
    fireEvent.click(within(screen.getByRole('region', { name: 'Moves' })).getByRole('button', { name: 'Make the moves' }))
    expect(onMoves).toHaveBeenCalled()
  })

  it('never locks the move behind Placed for you (C2): placements already count', () => {
    const document = withPot()
    document.card!.transactions[1]!.sort!.by = 'rule'
    render(<Harness initial={document}/>)
    expect(screen.getByRole('heading', { name: 'Placed for you · 1' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Moves' })).toHaveTextContent('£102.80 to move into the Amex pot so far')
    expect(screen.queryByText(/comes after Sort/)).not.toBeInTheDocument()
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
    const potId = document.card!.cards[0]!.setAside!.potId
    render(<SpendingScreen document={document} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} potId={potId} onOpenPot={() => {}} onSort={() => {}} today="2026-11-12"/>)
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
