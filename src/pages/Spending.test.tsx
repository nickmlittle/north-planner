// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { BringInSheet } from './BringInSheet'
import { Spending } from './Spending'
import { Harness, MonthHarness, fixture, household, monthHousehold, refundHousehold, sortingHousehold, splitHousehold, toTransactions, tx } from './Spending.testkit'

afterEach(cleanup)

it('asks for a card before anything else', () => {
  const document = household()
  delete document.card
  const onOpenCardSettings = vi.fn()
  render(<Spending sortSection="to-sort" document={document} setDocument={() => {}} view="sort" onSelectView={() => {}} onOpenCardSettings={onOpenCardSettings} onOpenMonth={() => {}}/>)
  expect(screen.getByText('Add your card first')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Set up a card' }))
  expect(onOpenCardSettings).toHaveBeenCalled()
})

it('lists what is left to sort, newest first, with card and person, and leaves payments and sorted rows out', () => {
  const document = household()
  document.card!.transactions = [
    tx('a', '2026-11-03', 'BOOK NOOK YORK', 1250),
    tx('b', '2026-11-08', 'TRAIN TICKETS ONLINE', 11281),
    tx('c', '2026-11-05', 'HOMEWARE HUT LEEDS', -2499, { cardSuffix: '41009', personId: 'ben' }),
    tx('d', '2026-11-08', 'PAYMENT RECEIVED - THANK YOU', -35000, { kind: 'payment' }),
    tx('e', '2026-11-06', 'GREEN GROCER LONDON', 4460, { sort: { lines: [{ amountPence: 4460, destination: { kind: 'pot', potId: 'groceries' } }], by: 'rule', at: 'x' } }),
  ]
  document.card!.imports = [{ at: '2026-11-09T19:30:00.000Z', cardId: 'amex', fileName: 'a.xlsx', statementKey: 'amex:2026-11-24', rows: 5, added: 5, skipped: 0, sortedByRules: 1, latestDate: '2026-11-08', matchesSummary: true }]
  render(<Harness initial={document}/>)
  // Phones: rows are the tap target (no Choose pill), with who and any suggestion in the meta.
  const list = screen.getByRole('list', { name: 'To sort' })
  // An unmatched refund sits in To sort with the purchases (sections plan §1.3).
  expect(within(list).getAllByRole('listitem').map(item => item.textContent)).toEqual([
    'TRAIN TICKETS ONLINESun 8 Nov · Ada · Suggested: Groceries · Joint£112.81',
    'HOMEWARE HUT LEEDSThu 5 Nov · Ben · refund−£24.99',
    'BOOK NOOK YORKTue 3 Nov · Ada · Suggested: Groceries · Joint£12.50',
  ])
  expect(screen.queryByText('Choose')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'To sort · 3' })).toBeInTheDocument()
  // The automatic placement is in Placed for you, folded while To sort is open; the header is the task's sentence.
  expect(screen.getByRole('heading', { name: 'Placed for you · 1' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Placed for you · 1' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByText('Amex · 1 to check · 3 to sort')).toBeInTheDocument()
  // No rail, no "Step N of 6".
  expect(screen.queryByRole('list', { name: 'Review steps' })).not.toBeInTheDocument()
  expect(screen.queryByText(/^Step \d of/)).not.toBeInTheDocument()
})

it('shows the empty states', () => {
  render(<Harness initial={household()}/>)
  expect(screen.getByText('Nothing to sort')).toBeInTheDocument()
  expect(screen.getByText('Bring in the Excel export from Amex to start.')).toBeInTheDocument()
  cleanup()
  const document = household()
  document.card!.transactions = [tx('e', '2026-11-06', 'GREEN GROCER', 4460, { sort: { lines: [{ amountPence: 4460, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: 'x' } })]
  render(<Harness initial={document}/>)
  expect(window.document.querySelector('.sort-flow-done')).toHaveTextContent('All sorted')
  expect(window.document.querySelector('.page-header')).toHaveTextContent('All sorted')
})

it('brings in an Excel export, shows the counts and the summary check, then lists the new rows to sort', async () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={household()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Bring in transactions' }))
  const dialog = screen.getByRole('dialog', { name: 'Bring in transactions' })
  expect(within(dialog).getByText('Download the Excel version of your transactions from Amex online, then choose the file here.')).toBeInTheDocument()
  const input = within(dialog).getByLabelText('Choose the Excel file')
  expect(input).toHaveAttribute('accept', expect.stringContaining('.xlsx'))
  fireEvent.change(input, { target: { files: [new File([fixture('amex-export-sample.xlsx')], 'activity.xlsx')] } })
  await waitFor(() => expect(within(dialog).getByText('activity.xlsx')).toBeInTheDocument())
  expect(within(dialog).getByText('15 transactions · 25 Oct – 24 Nov statement')).toBeInTheDocument()
  const counts = Object.fromEntries([...dialog.querySelectorAll('.bring-in-counts > div')].map(row => [row.querySelector('dt')!.textContent, row.querySelector('dd')!.textContent]))
  expect(counts).toEqual({ 'Already here': '0', New: '15', 'Placed for you': '0', 'To sort': '14' })
  expect(within(dialog).getByText('All 15 transactions match Amex’s summary')).toBeInTheDocument()
  expect(saved?.card?.transactions).toHaveLength(15)
  expect(decodeBudgetDocument(JSON.parse(JSON.stringify(saved)))).toEqual(saved)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Sort 14 transactions' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  // 14 to sort, the refund among them. (The header's "Today's 15" is covered by the headline test: the file came in on
  // the real clock, not the test's today.)
  expect(within(screen.getByRole('list', { name: 'To sort' })).getAllByRole('listitem')).toHaveLength(14)
  expect(screen.getByText(/· 14 to sort$/)).toBeInTheDocument()
})

it('warns when the export doesn’t match Amex’s summary, and rejects a file that isn’t the Excel export', async () => {
  render(<BringInSheet document={household()} setDocument={() => {}} onClose={() => {}} onSort={() => {}}/>)
  const input = screen.getByLabelText('Choose the Excel file')
  fireEvent.change(input, { target: { files: [new File(['Date,Description,Amount\n'], 'activity.csv')] } })
  expect(await screen.findByRole('alert')).toHaveTextContent('This doesn’t look like an Amex Excel export. Download the Excel version of your transactions.')
  fireEvent.change(input, { target: { files: [new File([fixture('amex-export-mismatch.xlsx')], 'activity.xlsx')] } })
  expect(await screen.findByText(/£12.34 of charges in Amex’s summary aren’t in this file/)).toBeInTheDocument()
})

it('asks whose card an unknown ending is, and saves the answer', async () => {
  const document = household()
  document.card!.cards[0]!.cardholders = [{ suffix: '41001', personId: 'ada' }]
  let saved: BudgetDocument = document
  function Sheet() {
    const [current, setCurrent] = useState(document)
    return <BringInSheet document={current} setDocument={update => setCurrent(previous => { saved = typeof update === 'function' ? update(previous) : update; return saved })} onClose={() => {}} onSort={() => {}}/>
  }
  render(<Sheet/>)
  fireEvent.change(screen.getByLabelText('Choose the Excel file'), { target: { files: [new File([fixture('amex-export-sample.xlsx')], 'activity.xlsx')] } })
  const question = await screen.findByLabelText('Whose card ends 41009?')
  fireEvent.change(question, { target: { value: 'ben' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(saved.card!.cards[0]!.cardholders).toEqual([{ suffix: '41001', personId: 'ada' }, { suffix: '41009', personId: 'ben' }])
  expect(saved.card!.transactions.filter(row => row.cardSuffix === '41009').every(row => row.personId === 'ben')).toBe(true)
  expect(screen.queryByLabelText('Whose card ends 41009?')).not.toBeInTheDocument()
})

it('offers to update the closing day when the export’s period ends on another day', async () => {
  const document = household()
  document.card!.cards[0]!.closeDay = 2
  let saved: BudgetDocument = document
  function Sheet() {
    const [current, setCurrent] = useState(document)
    return <BringInSheet document={current} setDocument={update => setCurrent(previous => { saved = typeof update === 'function' ? update(previous) : update; return saved })} onClose={() => {}} onSort={() => {}}/>
  }
  render(<Sheet/>)
  fireEvent.change(screen.getByLabelText('Choose the Excel file'), { target: { files: [new File([fixture('amex-export-sample.xlsx')], 'activity.xlsx')] } })
  expect(await screen.findByText(/This export’s statement ends on the 24th, but Amex is set to close on the 2nd/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Change it to the 24th' }))
  expect(saved.card!.cards[0]!.closeDay).toBe(24)
})

it('adds a transaction by hand, on the statement its date falls in', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={household()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: 'More Spending options' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Add a transaction (N)' }))
  const dialog = screen.getByRole('dialog', { name: 'Add a transaction' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add transaction' }))
  expect(within(dialog).getByLabelText('Description')).toHaveAccessibleDescription('Enter what it was.')
  expect(within(dialog).getByLabelText('Amount')).toHaveAccessibleDescription('Enter an amount, like 12.50.')
  fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2026-11-25' } })
  fireEvent.change(within(dialog).getByLabelText('Description'), { target: { value: 'Village market' } })
  fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '£8.40' } })
  fireEvent.change(within(dialog).getByLabelText('Whose card'), { target: { value: '41009' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add transaction' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Added Village market.')
  expect(saved?.card?.transactions[0]).toMatchObject({ id: expect.stringMatching(/^manual:/), date: '2026-11-25', description: 'Village market', amountPence: 840, kind: 'purchase', cardSuffix: '41009', personId: 'ben', statementKey: 'amex:2026-12-24' })
  expect(screen.getByText('Village market')).toBeInTheDocument()
})

it('places a transaction with one tap on a suggestion', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={sortingHousehold()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getAllByRole('button', { name: /^TRAIN TICKETS ONLINE, £112.81/ })[0]!)
  const dialog = screen.getByRole('dialog', { name: 'Sort TRAIN TICKETS ONLINE' })
  const options = within(within(dialog).getByRole('list', { name: 'Suggested pots and accounts' })).getAllByRole('button')
  expect(options.map(option => option.textContent)).toEqual([
    // No plan this month in this household, so each pot says so (Spending ↔ Month link F5).
    'Treats · AdaSuggested · Used last timenothing planned',
    'Eating out · JointJointnothing planned',
    'Groceries · JointJointnothing planned',
    'JointOne-offs',
  ])
  // Choose, then Place (board M2): tapping an option chooses it and says what placing it would change.
  expect(options[0]).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(options[1]!)
  expect(options[1]).toHaveAttribute('aria-pressed', 'true')
  expect(saved).toBeUndefined()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Place in Eating out · Joint' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(saved!.card!.transactions.find(row => row.id === 'new')!.sort).toMatchObject({ lines: [{ amountPence: 11281, destination: { kind: 'pot', potId: 'eating' } }], by: 'person' })
  expect(screen.getByRole('status')).toHaveTextContent('Sorted to Eating out · Joint.')
  expect(saved!.card!.rules).toHaveLength(1)
})

it('makes a rule in place with Always, and it sorts the others from that merchant too', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={sortingHousehold()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getAllByRole('button', { name: /^TRAIN TICKETS ONLINE, £112.81/ })[0]!)
  const dialog = screen.getByRole('dialog')
  fireEvent.click(within(dialog).getByLabelText('Always put TRAIN TICKETS ONLINE in this pot'))
  expect(within(dialog).getByLabelText('Matching text')).toHaveValue('TRAIN')
  fireEvent.change(within(dialog).getByLabelText('Matching text'), { target: { value: 'train tickets' } })
  fireEvent.click(within(dialog).getByLabelText('Only on Ada’s card'))
  fireEvent.click(within(dialog).getByRole('button', { name: /^Treats · Ada/ }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Place in Treats · Ada' }))
  expect(saved!.card!.rules[1]).toMatchObject({ contains: 'TRAIN TICKETS', cardSuffix: '41001', destination: { kind: 'pot', potId: 'treats' } })
  expect(saved!.card!.transactions.find(row => row.id === 'again')!.sort).toMatchObject({ by: 'rule', ruleId: saved!.card!.rules[1]!.id })
  expect(screen.getByRole('status')).toHaveTextContent('Sorted to Treats · Ada. New rule for “TRAIN TICKETS”, which sorted 1 more.')
  // What the new rule sorted is in Placed for you, with the rule's placement that was already there.
  expect(screen.getByRole('heading', { name: 'Placed for you · 2' })).toBeInTheDocument()
})

it('checks rule sorts, and offers to change the rule when one is re-sorted', () => {
  let saved: BudgetDocument | undefined
  render(<Harness step="placed" initial={sortingHousehold()} onChange={next => { saved = next }}/>)
  const row = within(screen.getByRole('list', { name: 'Placed for you' })).getByRole('button', { name: /GREEN GROCER LONDON/ })
  expect(row).toHaveAccessibleName('GREEN GROCER LONDON, £44.60, Sat 7 Nov, Groceries · Joint, Rule GREEN GROCER')
  fireEvent.click(row)
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText('Sorted by your rule “GREEN GROCER”.')).toBeInTheDocument()
  fireEvent.click(within(dialog).getByLabelText('Change the rule too'))
  fireEvent.click(within(dialog).getByRole('button', { name: /^Eating out · Joint/ }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Place in Eating out · Joint' }))
  expect(saved!.card!.rules[0]!.destination).toEqual({ kind: 'pot', potId: 'eating' })
  expect(saved!.card!.transactions.find(row => row.id === 'grocer')!.sort?.by).toBe('person')
  cleanup()
  render(<Harness step="placed" initial={sortingHousehold()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Looks right · 1' }))
  expect(screen.queryByRole('heading', { name: /^Placed for you/ })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'To sort · 2' })).toHaveAttribute('aria-expanded', 'true')
  expect(saved!.card!.transactions.find(row => row.id === 'grocer')!.sort?.checkedAt).toEqual(expect.any(String))
})

it('lists every transaction in Spending › Amex’s ledger, where any can be sorted again or put back', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={sortingHousehold()} startView="transactions" onChange={next => { saved = next }}/>)
  expect(within(screen.getByRole('group', { name: 'Which spending' })).getAllByRole('button').map(button => [button.textContent, button.getAttribute('aria-pressed')])).toEqual([['All accounts', 'true'], ['Amex only', 'false']])
  // Phones: month headings, newest first, then day headings, then rows that name where each went.
  expect(screen.getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)).toEqual(['November 2026', 'October 2026'])
  expect(screen.getAllByRole('heading', { level: 4 }).map(heading => heading.textContent)).toEqual(['Mon 9 Nov', 'Sun 8 Nov', 'Sat 7 Nov', 'Fri 2 Oct'])
  const rows = screen.getAllByRole('button', { name: /TRAIN TICKETS ONLINE|GREEN GROCER/ })
  expect(rows.map(row => row.getAttribute('aria-label')!.split(', ').slice(3).join(', '))).toEqual(['To sort', 'To sort', 'Groceries · Joint, rule', 'Treats · Ada'])
  expect(screen.getByText('4 transactions · £186.41')).toBeInTheDocument()
  fireEvent.click(rows[3]!)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move back to To sort' }))
  expect(saved!.card!.transactions.find(row => row.id === 'old')!.sort).toBeUndefined()
  // Spending › Amex offers Sort while there's work: 3 to sort and 1 to check.
  fireEvent.click(screen.getByRole('button', { name: 'Sort · 4' }))
  expect(screen.getByRole('heading', { name: /^To sort/ })).toBeInTheDocument()
})

it('searches and filters transactions, with removable chips and Clear', () => {
  render(<Harness initial={sortingHousehold()} startView="transactions"/>)
  const search = screen.getByRole('searchbox', { name: 'Search transactions' })
  fireEvent.change(search, { target: { value: 'green' } })
  expect(screen.getAllByRole('button', { name: /TRAIN TICKETS ONLINE|GREEN GROCER/ })).toHaveLength(1)
  expect(screen.getByText('1 transaction · £44.60')).toBeInTheDocument()
  fireEvent.change(search, { target: { value: 'nothing like it' } })
  expect(screen.getByText('No transactions match “nothing like it”')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(search).toHaveValue('')

  fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
  const sheet = screen.getByRole('dialog', { name: 'Filter' })
  fireEvent.click(within(sheet).getByRole('checkbox', { name: 'To sort' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
  expect(screen.getAllByRole('button', { name: /TRAIN TICKETS ONLINE|GREEN GROCER/ }).map(row => row.getAttribute('aria-label')!.split(', ')[1])).toEqual(['£9.00', '£112.81'])
  expect(screen.getByRole('button', { name: 'Filter, 1 on' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: To sort' }))
  expect(screen.getAllByRole('button', { name: /TRAIN TICKETS ONLINE|GREEN GROCER/ })).toHaveLength(4)
})

describe('Transactions on desktop', () => {
afterEach(() => vi.unstubAllGlobals())
it('shows a full-width ledger banded by month and day, with an open button for each transaction', () => {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  render(<Harness initial={sortingHousehold()} startView="transactions"/>)
  const table = screen.getByRole('table', { name: 'Transactions' })
  expect(within(table).getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['Merchant', 'Pot · who', 'Amount', 'Amex pot'])
  expect(within(table).getAllByRole('rowheader').map(cell => cell.textContent)).toEqual(['November 2026 · 3 transactions · £166.41', 'October 2026 · 1 transaction · £20.00'])
  const rows = within(table).getAllByRole('row').filter(row => row.classList.contains('transactions-row'))
  // Day headings, then each row: the avatar's initial, the merchant, pot · who (and rule), the amount.
  expect([...table.querySelectorAll('.ledger-day-row')].map(row => row.textContent)).toEqual(['Mon 9 Nov', 'Sun 8 Nov', 'Sat 7 Nov', 'Fri 2 Oct'])
  expect(rows.map(row => row.textContent)).toEqual(['TTRAIN TICKETS ONLINETo sort£9.00', 'TTRAIN TICKETS ONLINETo sort£112.81', 'GGREEN GROCER LONDONGroceries · Joint · Ada · rule£44.60', 'TTRAIN TICKETS ONLINETreats · Ada£20.00'])
  const open = within(rows[1]!).getByRole('button', { name: /TRAIN TICKETS ONLINE/ })
  expect(open.tabIndex).toBe(0)
  fireEvent.click(open)
  expect(screen.getByRole('dialog', { name: /^Sort / })).toBeInTheDocument()
})
})

it('has no tabs: Paid bills is a link, Sort while there is work, and ⋯ with Add a transaction, Sorting rules and Card settings', () => {
  const onOpenRules = vi.fn(), onOpenCardSettings = vi.fn(), onSelectView = vi.fn()
  render(<Spending document={sortingHousehold()} setDocument={() => {}} view="transactions" onSelectView={onSelectView} onOpenCardSettings={onOpenCardSettings} onOpenRules={onOpenRules} today="2026-11-12"/>)
  expect(screen.queryAllByRole('tab')).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Paid bills' }))
  expect(onSelectView).toHaveBeenCalledWith('statements')
  fireEvent.click(screen.getByRole('button', { name: 'Sort · 3' }))
  expect(onSelectView).toHaveBeenCalledWith('sort')
  fireEvent.click(screen.getByRole('button', { name: 'More Spending options' }))
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Add a transaction (N)', 'Sorting rules', 'Card settings'])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Sorting rules' }))
  expect(onOpenRules).toHaveBeenCalled()
})

it('splits by amount, with Left to place, Half each and the funding share', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={splitHousehold()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getAllByRole('button', { name: /^TRAIN TICKETS ONLINE, £112.81/ })[0]!)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Split across pots' }))
  const dialog = screen.getByRole('dialog', { name: 'Split TRAIN TICKETS ONLINE' })
  expect(within(dialog).getByText('Left to place £0.00')).toBeInTheDocument()
  // Typing an exception leaves something to place, and Save waits for it.
  fireEvent.change(within(within(dialog).getByRole('listitem', { name: 'Line 1' })).getByLabelText('Amount'), { target: { value: '100' } })
  expect(within(dialog).getByText('Left to place £12.81')).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'Save split' })).toBeDisabled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add a line' }))
  const second = within(dialog).getByRole('listitem', { name: 'Line 2' })
  expect(within(second).getByLabelText('Amount')).toHaveValue('12.81')
  fireEvent.change(within(second).getByLabelText('Pot or account'), { target: { value: 'pot:groceries' } })
  fireEvent.change(within(second).getByLabelText('Note'), { target: { value: 'Snacks' } })
  expect(within(dialog).getByRole('region', { name: 'By pot' })).toHaveTextContent('Treats · Ada£100.00Groceries · Joint£12.81')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save split' }))
  expect(saved!.card!.transactions.find(row => row.id === 'new')!.sort?.lines).toEqual([
    { amountPence: 10000, destination: { kind: 'pot', potId: 'treats' } },
    { amountPence: 1281, destination: { kind: 'pot', potId: 'groceries' }, note: 'Snacks' },
  ])
  expect(screen.getByRole('status')).toHaveTextContent('TRAIN TICKETS ONLINE: split across 2 pots.')

  toTransactions()
  expect(screen.getByRole('button', { name: /^TRAIN TICKETS ONLINE, £112.81, .*Split · 2 pots/ })).toBeInTheDocument()
  expect(within(screen.getByRole('list', { name: 'TRAIN TICKETS ONLINE split' })).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Treats · Ada£100.00', 'Groceries · Joint · Snacks£12.81'])

  fireEvent.click(screen.getByRole('button', { name: /^TRAIN TICKETS ONLINE, £112.81, .*Split/ }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Change the split' }))
  const again = screen.getByRole('dialog', { name: 'Split TRAIN TICKETS ONLINE' })
  fireEvent.click(within(again).getByRole('button', { name: 'Half each' }))
  expect(within(again).getAllByLabelText('Amount').map(input => (input as HTMLInputElement).value)).toEqual(['56.41', '56.40'])
  fireEvent.click(within(again).getByRole('button', { name: 'Split by your 60/40 funding share' }))
  expect(within(again).getAllByLabelText('Amount').map(input => (input as HTMLInputElement).value)).toEqual(['67.69', '45.12'])
  fireEvent.click(within(again).getByRole('button', { name: 'Save split' }))
  expect(saved!.card!.transactions.find(row => row.id === 'new')!.sort?.lines).toEqual([
    { amountPence: 6769, destination: { kind: 'pot', potId: 'treats' } },
    { amountPence: 4512, destination: { kind: 'pot', potId: 'ben-treats' } },
  ])
})

it('splits by receipt items, with Everything else taking the rest', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={splitHousehold()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getAllByRole('button', { name: /^TRAIN TICKETS ONLINE, £112.81/ })[0]!)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Split across pots' }))
  const dialog = screen.getByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Receipt items' }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add an item' }))
  const item = within(dialog).getByRole('listitem', { name: 'Item 1' })
  fireEvent.change(within(item).getByLabelText('Item'), { target: { value: 'Seat reservation' } })
  fireEvent.change(within(item).getByLabelText('Amount'), { target: { value: '200' } })
  expect(within(dialog).getByText('The items come to £87.19 more than £112.81')).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'Save 1 item' })).toBeDisabled()
  fireEvent.change(within(item).getByLabelText('Amount'), { target: { value: '12.81' } })
  fireEvent.change(within(item).getByLabelText('Pot or account'), { target: { value: 'pot:ben-treats' } })
  expect(within(dialog).getByText('Everything else').parentElement).toHaveTextContent('Everything else£100.00')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save 1 item' }))
  expect(saved!.card!.transactions.find(row => row.id === 'new')!.sort?.lines).toEqual([
    { amountPence: 1281, destination: { kind: 'pot', potId: 'ben-treats' }, item: 'Seat reservation' },
    { amountPence: 10000, destination: { kind: 'pot', potId: 'treats' } },
  ])
})

it('sends a refund back to the purchase’s pot, in the month it arrived, and links the two rows', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={refundHousehold()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: /^BOOK NOOK, −£12.50/ }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText('Matches BOOK NOOK £30.00 on 20 Oct. It counts in November, the month it arrived.')).toBeInTheDocument()
  const first = within(within(dialog).getByRole('list', { name: 'Suggested pots and accounts' })).getAllByRole('button')[0]!
  expect(first).toHaveTextContent('Treats · AdaSuggested · Where the purchase went')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Place in Treats · Ada' }))
  expect(saved!.card!.transactions.find(row => row.id === 'shop-refund')).toMatchObject({ refundOf: { transactionId: 'shop' }, sort: { lines: [{ amountPence: -1250, destination: { kind: 'pot', potId: 'treats' } }] } })
  toTransactions()
  expect(screen.getByRole('button', { name: /^BOOK NOOK, −£12.50, .*Refund of BOOK NOOK £30.00 · 20 Oct/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^BOOK NOOK, £30.00, .*Refunded −£12.50 · 5 Nov/ })).toBeInTheDocument()
})

it('asks which part of a split purchase came back, or spreads it', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={refundHousehold()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: /^COSTCO, −£10.00/ }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText(/Matches the COSTCO purchase on 24 Oct, which was split. Which part came back\?/)).toBeInTheDocument()
  const parts = within(within(dialog).getByRole('list', { name: 'Parts of the purchase' })).getAllByRole('button')
  expect(parts.map(part => part.textContent)).toEqual(['Groceries · Joint£121.79', 'SkincareTreats · Ada£32.50', 'ScreenwashEating out · Joint£17.12', 'Running socksTreats · Ben£14.99', 'Spread across the splitIn proportion to each line'])
  fireEvent.click(parts[4]!)
  expect(saved!.card!.transactions.find(row => row.id === 'costco-refund')!.sort!.lines.map(line => line.amountPence)).toEqual([-653, -174, -92, -81])
  expect(screen.getByRole('status')).toHaveTextContent('Sorted to each part of the split.')
})

it('lists payments to Amex apart, and never as something to sort', () => {
  render(<Harness initial={refundHousehold()}/>)
  expect(screen.queryByRole('button', { name: /PAYMENT RECEIVED/ })).not.toBeInTheDocument()
  toTransactions()
  const section = screen.getByRole('region', { name: 'Payments to Amex' })
  expect(within(section).getByText('PAYMENT RECEIVED - THANK YOU')).toBeInTheDocument()
  expect(within(section).queryByRole('button')).not.toBeInTheDocument()
})

it('leads Spending’s page with Home’s Tracked pots and puts the rest in their places (sections plan PR 9)', () => {
  render(<MonthHarness initial={monthHousehold()}/>)
  expect(screen.getByRole('heading', { level: 1, name: 'Spending · November' })).toBeInTheDocument()
  // No header sum, Needs a look, stage chip or "N more pots with nothing spent".
  expect(screen.queryByRole('heading', { name: /^Pots/ })).toBeNull()
  expect(screen.queryByRole('region', { name: 'Needs a look' })).toBeNull()
  expect(screen.queryByText(/^In progress/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Open Groceries' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Open Eating out' })).toBeInTheDocument()
})

it('opens a steady pot: Home’s line, the pace chart and its transactions, with no daily figure (K1, K6)', () => {
  render(<MonthHarness initial={monthHousehold()}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Open Groceries' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Groceries' })).toBeInTheDocument()
  expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('button', { name: 'Spending' })).toBeInTheDocument()
  expect(screen.getByText('Joint · Tracked · November 2026 · day 12 of 30')).toBeInTheDocument()
  const lead = screen.getByRole('region', { name: 'Groceries: the answer' })
  expect(within(lead).getByText('£181.39 left')).toBeInTheDocument()
  // Home's guidance word for word: the card was last brought in on 26 Nov, so it says how it looked then.
  expect(within(lead).getByText('Looked on track on Thu 26 Nov')).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'Groceries spending so far against the plan: £338.61 spent by day 12, against £208.00 at the planned pace, of £520.00 planned. Runs out around Thu 19 Nov.' })).toBeInTheDocument()
  expect(screen.queryByText(/a day|for 18 days|At this rate/)).not.toBeInTheDocument()
  const rows = within(screen.getByRole('list', { name: 'Transactions' })).getAllByRole('listitem')
  expect(rows[0]).toHaveTextContent('GREEN GROCERThu 26 Nov · Ada ··41001 · on December bill£0.01')
  expect(rows).toHaveLength(7)
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('button', { name: 'Spending' }))
  expect(screen.getByRole('heading', { level: 2, name: 'Tracked pots' })).toBeInTheDocument()
})
