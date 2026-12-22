// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import type { SurpriseMark } from '../domain/surprises'
import { SurprisesContext, type Surprises } from '../state/surprises'
import { UploadSheet } from './UploadSheet'
import { SpendingScreen } from './SpendingScreen'
import { Harness, SpendingOrSort, fixture, household, monthHousehold, openPanel, refundHousehold, sortingHousehold, splitHousehold, toMonth, toTransactions, tx } from './Spending.testkit'

afterEach(() => { cleanup(); window.localStorage.clear() })

it('asks for a card before anything else', () => {
  const document = household()
  delete document.card
  const onOpenCardSettings = vi.fn()
  render(<SpendingOrSort step="to-sort" document={document} setDocument={() => {}} view="sort" onOpenCardSettings={onOpenCardSettings} today="2026-11-12"/>)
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
  const list = screen.getByRole('list', { name: 'To sort' })
  // An unmatched refund sits in To sort with the purchases.
  expect(within(list).getAllByRole('listitem').map(item => item.textContent)).toEqual([
    'TRAIN TICKETS ONLINE£112.818 November · Ada’s cardChoose a pot',
    'HOMEWARE HUT LEEDS−£24.995 November · Ben’s cardChoose a purchase',
    'BOOK NOOK YORK£12.503 November · Ada’s cardChoose a pot',
  ])
  expect(screen.getByRole('heading', { name: 'To sort · 3' })).toBeInTheDocument()
  // The automatic placement is in Placed, after To sort; the header says how fresh the upload is.
  expect(screen.getByRole('button', { name: 'Placed · 1' })).toBeInTheDocument()
  expect(window.document.querySelector('.page-header')).toHaveTextContent('Spending recorded to 8 November')
})

it('shows the empty states', () => {
  render(<Harness initial={household()}/>)
  expect(screen.getByText('Nothing uploaded yet')).toBeInTheDocument()
  expect(screen.getByText('Upload the Excel export from Amex to start.')).toBeInTheDocument()
  cleanup()
  const document = household()
  document.card!.transactions = [tx('e', '2026-11-06', 'GREEN GROCER', 4460, { sort: { lines: [{ amountPence: 4460, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: 'x' } })]
  render(<Harness initial={document}/>)
  expect(screen.getByText('All sorted')).toBeInTheDocument()
  expect(screen.queryByRole('list', { name: 'To sort' })).not.toBeInTheDocument()
})

it('brings in an Excel export, shows the counts and the summary check, then lists the new rows to sort', async () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={household()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Upload a file' }))
  const dialog = screen.getByRole('dialog', { name: 'Upload' })
  expect(within(dialog).getByText('Download the Excel version of your transactions from Amex online, then choose the file here.')).toBeInTheDocument()
  const input = within(dialog).getByLabelText('Choose the Excel file')
  expect(input).toHaveAttribute('accept', expect.stringContaining('.xlsx'))
  fireEvent.change(input, { target: { files: [new File([fixture('amex-export-sample.xlsx')], 'activity.xlsx')] } })
  await waitFor(() => expect(dialog.querySelector('.bring-in-file-name')).toHaveTextContent('activity.xlsx'))
  expect(within(dialog).getByText('15 new transactions')).toBeInTheDocument()
  expect(dialog.querySelector('.bring-in-file-name')).toHaveTextContent(/November bill so far · up to .* · activity\.xlsx/)
  expect(within(dialog).getByText('14 to sort')).toBeInTheDocument()
  expect(within(dialog).getByText('All 15 transactions match Amex’s summary')).toBeInTheDocument()
  expect(saved?.card?.transactions).toHaveLength(15)
  expect(decodeBudgetDocument(JSON.parse(JSON.stringify(saved)))).toEqual(saved)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Sort 14 transactions' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  // 14 to sort, the refund among them.
  expect(within(screen.getByRole('list', { name: 'To sort' })).getAllByRole('listitem')).toHaveLength(14)
  expect(screen.getByRole('heading', { name: 'To sort · 14' })).toBeInTheDocument()
})

it('opens Upload and reads a file dropped on Spending', async () => {
  render(<SpendingScreen document={monthHousehold()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today="2026-11-12"/>)
  const file = new File([fixture('amex-export-sample.xlsx')], 'activity.xlsx')
  fireEvent.drop(document.querySelector('.page-frame')!, { dataTransfer: { files: [file], types: ['Files'] } })
  const dialog = await screen.findByRole('dialog', { name: 'Upload' })
  await waitFor(() => expect(dialog.querySelector('.bring-in-file-name')).toHaveTextContent('activity.xlsx'))
})

it('warns when the export doesn’t match Amex’s summary, and rejects a file that isn’t the Excel export', async () => {
  render(<UploadSheet document={household()} setDocument={() => {}} onClose={() => {}} onSort={() => {}}/>)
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
    return <UploadSheet document={current} setDocument={update => setCurrent(previous => { saved = typeof update === 'function' ? update(previous) : update; return saved })} onClose={() => {}} onSort={() => {}}/>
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
    return <UploadSheet document={current} setDocument={update => setCurrent(previous => { saved = typeof update === 'function' ? update(previous) : update; return saved })} onClose={() => {}} onSort={() => {}}/>
  }
  render(<Sheet/>)
  fireEvent.change(screen.getByLabelText('Choose the Excel file'), { target: { files: [new File([fixture('amex-export-sample.xlsx')], 'activity.xlsx')] } })
  expect(await screen.findByText(/This export’s statement ends on the 24th, but Amex is set to close on the 2nd/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Change it to the 24th' }))
  expect(saved.card!.cards[0]!.closeDay).toBe(24)
})

it('adds a transaction by hand, on the statement its date falls in', () => {
  let saved: BudgetDocument | undefined
  render(<Harness startView="transactions" initial={household()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: 'More Spending options' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Add a transaction' }))
  const dialog = screen.getByRole('dialog', { name: 'Add a transaction' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add transaction' }))
  expect(within(dialog).getByLabelText('Description')).toHaveAccessibleDescription('Error: Enter what it was.')
  expect(within(dialog).getByLabelText('Amount')).toHaveAccessibleDescription('Error: Enter an amount, like 12.50.')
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
  render(<Harness startView="transactions" initial={sortingHousehold()} onChange={next => { saved = next }}/>)
  const dialog = openPanel(/^TRAIN TICKETS ONLINE, £112.81/)
  const options = within(within(dialog).getByRole('list', { name: 'Suggested pots and accounts' })).getAllByRole('button')
  expect(options.map(option => option.textContent)).toEqual([
    // No plan this month in this household, so each pot says so.
    'Treats · AdaSuggested · Used last timenothing planned',
    'Eating out · JointJointnothing planned',
    'Groceries · JointJointnothing planned',
    'JointOne-offs',
  ])
  // One tap places it.
  fireEvent.click(options[1]!)
  expect(saved!.card!.transactions.find(row => row.id === 'new')!.sort).toMatchObject({ lines: [{ amountPence: 11281, destination: { kind: 'pot', potId: 'eating' } }], by: 'person' })
  expect(screen.getByRole('status')).toHaveTextContent('Sorted to Eating out · Joint.')
  expect(saved!.card!.rules).toHaveLength(1)
})

it('makes a rule in place with Always, and it sorts the others from that merchant too', () => {
  let saved: BudgetDocument | undefined
  render(<Harness startView="transactions" initial={sortingHousehold()} onChange={next => { saved = next }}/>)
  const dialog = openPanel(/^TRAIN TICKETS ONLINE, £112.81/)
  fireEvent.click(within(dialog).getByLabelText('Always put TRAIN TICKETS ONLINE in the pot I pick'))
  expect(within(dialog).getByLabelText('Matching text')).toHaveValue('TRAIN')
  fireEvent.change(within(dialog).getByLabelText('Matching text'), { target: { value: 'train tickets' } })
  fireEvent.click(within(dialog).getByLabelText('Only on Ada’s card'))
  fireEvent.click(within(dialog).getByRole('button', { name: /^Treats · Ada/ }))
  expect(saved!.card!.rules[1]).toMatchObject({ contains: 'TRAIN TICKETS', cardSuffix: '41001', destination: { kind: 'pot', potId: 'treats' } })
  expect(saved!.card!.transactions.find(row => row.id === 'again')!.sort).toMatchObject({ by: 'rule', ruleId: saved!.card!.rules[1]!.id })
  expect(screen.getByRole('status')).toHaveTextContent('Sorted to Treats · Ada. New rule for “TRAIN TICKETS”, which sorted 1 more.')
})

it('says which rule sorted a row, and offers to change the rule when it’s re-sorted', () => {
  let saved: BudgetDocument | undefined
  render(<Harness startView="transactions" initial={sortingHousehold()} onChange={next => { saved = next }}/>)
  const dialog = openPanel(/^GREEN GROCER LONDON/)
  expect(within(dialog).getByText('Sorted by your rule “GREEN GROCER”.')).toBeInTheDocument()
  fireEvent.click(within(dialog).getByLabelText('Change the rule too'))
  fireEvent.click(within(dialog).getByRole('button', { name: /^Eating out · Joint/ }))
  expect(saved!.card!.rules[0]!.destination).toEqual({ kind: 'pot', potId: 'eating' })
  expect(saved!.card!.transactions.find(row => row.id === 'grocer')!.sort?.by).toBe('person')
})

const rowNames = () => [...document.querySelectorAll('.record .txn__name')].map(node => node.textContent)

it('lists one month’s transactions, newest first, each with its pot; the heading opens another month', () => {
  render(<SpendingOrSort view="transactions" document={sortingHousehold()} setDocument={() => {}} today="2026-11-12"/>)
  const list = screen.getByRole('list', { name: 'November' })
  expect(within(list).getAllByRole('button').map(row => row.getAttribute('aria-label'))).toEqual([
    'TRAIN TICKETS ONLINE, £9.00, 9 November, Ada’s card, To sort', 'TRAIN TICKETS ONLINE, £112.81, 8 November, Ada’s card, To sort', 'GREEN GROCER LONDON, £44.60, 7 November, Ada’s card, Groceries',
  ])
  expect(screen.getByText('£166.41 spent')).toBeInTheDocument()
  toMonth('October 2026')
  expect(screen.getByRole('list', { name: 'October' })).toHaveTextContent('TRAIN TICKETS ONLINE£20.002 October · Ada’s cardTreats')
  expect(screen.getByText('£20.00 spent')).toBeInTheDocument()
})

it('opens a purchase in place, says why it’s there, and moves it to another pot with Undo', () => {
  let saved: BudgetDocument | undefined
  render(<Harness startView="transactions" initial={sortingHousehold()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: /^GREEN GROCER LONDON/ }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('list', { name: 'November' })).toHaveTextContent('7 November · Ada’s card · Your rule')
  // It's in Groceries already, so there's nothing to place until another pot is picked.
  expect(screen.getByRole('button', { name: 'Place in Groceries' })).toBeDisabled()
  fireEvent.click(screen.getByRole('radio', { name: /^Eating out/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Place in Eating out' }))
  const sort = () => saved!.card!.transactions.find(row => row.id === 'grocer')!.sort
  expect(sort()).toMatchObject({ by: 'person', lines: [{ amountPence: 4460, destination: { kind: 'pot', potId: 'eating' } }] })
  expect(screen.getByRole('status')).toHaveTextContent('GREEN GROCER LONDON placed in Eating out.')
  expect(screen.getByRole('button', { name: /^GREEN GROCER LONDON, .*Eating out$/ })).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(sort()).toMatchObject({ by: 'rule', lines: [{ destination: { kind: 'pot', potId: 'groceries' } }] })
  expect(screen.getByRole('status')).toHaveTextContent('GREEN GROCER LONDON is back where it was.')
  expect(screen.getByRole('button', { name: /^GREEN GROCER LONDON, .*Groceries$/ })).toHaveFocus()
})

it('puts a transaction back in To sort from its full panel', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={sortingHousehold()} startView="transactions" onChange={next => { saved = next }}/>)
  toMonth('October 2026')
  fireEvent.click(within(openPanel(/^TRAIN TICKETS ONLINE/)).getByRole('button', { name: 'Move back to To sort' }))
  expect(saved!.card!.transactions.find(row => row.id === 'old')!.sort).toBeUndefined()
})

it('searches every month: this month’s matches first, then Other months, folded unless this month has none', () => {
  render(<Harness initial={sortingHousehold()} startView="transactions"/>)
  const search = screen.getByRole('searchbox', { name: 'Search transactions' })
  fireEvent.change(search, { target: { value: 'train' } })
  expect(screen.getByText('2 transactions · £121.81')).toBeInTheDocument()
  expect(rowNames()).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Other months · 1' }))
  expect(rowNames()).toHaveLength(3)
  fireEvent.click(screen.getByRole('button', { name: 'Other months · 1' }))
  fireEvent.change(search, { target: { value: '20.00' } })
  expect(screen.getByText('No transactions match in November.')).toBeInTheDocument()
  expect(rowNames()).toEqual(['TRAIN TICKETS ONLINE'])
  fireEvent.change(search, { target: { value: 'nothing like it' } })
  expect(screen.getByText('No transactions match. Try a shop, a pot or an amount.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Other months/ })).not.toBeInTheDocument()
})

it('filters from the sheet, with a chip to take each one off', () => {
  render(<Harness initial={sortingHousehold()} startView="transactions"/>)
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
  const sheet = screen.getByRole('dialog', { name: 'Filter' })
  fireEvent.click(within(sheet).getByRole('checkbox', { name: 'To sort' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
  expect(rowNames()).toEqual(['TRAIN TICKETS ONLINE', 'TRAIN TICKETS ONLINE'])
  expect(screen.getByRole('button', { name: 'Filter, 1 on' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: To sort' }))
  expect(rowNames()).toHaveLength(3)
})

it('counts only the filtered pot’s share of a split', () => {
  const initial = refundHousehold()
  render(<Harness initial={initial} startView="transactions" pot="groceries" today="2026-10-20"/>)
  expect(screen.getByText('1 transaction · £121.79')).toBeInTheDocument()
  expect(rowNames()).toEqual(['COSTCO'])
})

it('keeps Add a transaction, Sorting rules and Card settings behind ⋯, with Upload there on a phone', () => {
  const onOpenRules = vi.fn(), onOpenCardSettings = vi.fn()
  render(<SpendingOrSort view="transactions" document={sortingHousehold()} setDocument={() => {}} onOpenCardSettings={onOpenCardSettings} onOpenRules={onOpenRules} today="2026-11-12"/>)
  fireEvent.click(screen.getByRole('button', { name: 'More Spending options' }))
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Upload', 'Add a transaction', 'Sorting rules', 'Card settings'])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Sorting rules' }))
  expect(onOpenRules).toHaveBeenCalled()
})

it('splits by amount, with £X to place, Half each and the funding share', () => {
  let saved: BudgetDocument | undefined
  render(<Harness startView="transactions" initial={splitHousehold()} onChange={next => { saved = next }}/>)
  fireEvent.click(within(openPanel(/^TRAIN TICKETS ONLINE, £112.81/)).getByRole('button', { name: 'Split across pots' }))
  const dialog = screen.getByRole('dialog', { name: 'Split TRAIN TICKETS ONLINE' })
  expect(within(dialog).queryByText(/to place$/)).not.toBeInTheDocument()
  // Typing an exception leaves something to place, and Save waits for it.
  fireEvent.change(within(within(dialog).getByRole('listitem', { name: 'Line 1' })).getByLabelText('Amount'), { target: { value: '100' } })
  expect(within(dialog).getByText('£12.81 to place')).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'Save the split' })).toBeDisabled()
  fireEvent.click(within(dialog).getByRole('button', { name: '+ Add a line' }))
  const second = within(dialog).getByRole('listitem', { name: 'Line 2' })
  expect(within(second).getByLabelText('Amount')).toHaveValue('12.81')
  fireEvent.change(within(second).getByLabelText('Pot or account'), { target: { value: 'pot:groceries' } })
  fireEvent.change(within(second).getByLabelText('Note'), { target: { value: 'Snacks' } })
  expect(within(dialog).getByRole('region', { name: 'By pot' })).toHaveTextContent('Treats · Ada£100.00Groceries · Joint£12.81')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save the split' }))
  expect(saved!.card!.transactions.find(row => row.id === 'new')!.sort?.lines).toEqual([
    { amountPence: 10000, destination: { kind: 'pot', potId: 'treats' } },
    { amountPence: 1281, destination: { kind: 'pot', potId: 'groceries' }, note: 'Snacks' },
  ])
  expect(screen.getByRole('status')).toHaveTextContent('TRAIN TICKETS ONLINE: split across 2 pots.')

  toTransactions()
  expect(screen.getByRole('button', { name: /^TRAIN TICKETS ONLINE, £112.81, .*Split across 2/ })).toBeInTheDocument()
  expect([...document.querySelectorAll('.txn__split li')].map(item => item.textContent)).toEqual(['Treats · Ada’s£100.00', 'Groceries · Snacks£12.81'])

  fireEvent.click(screen.getByRole('button', { name: /^TRAIN TICKETS ONLINE, £112.81, .*Split/ }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Change the split' }))
  const again = screen.getByRole('dialog', { name: 'Split TRAIN TICKETS ONLINE' })
  fireEvent.click(within(again).getByRole('button', { name: 'Half each' }))
  expect(within(again).getAllByLabelText('Amount').map(input => (input as HTMLInputElement).value)).toEqual(['56.41', '56.40'])
  fireEvent.click(within(again).getByRole('button', { name: 'Split by your 60/40 share' }))
  expect(within(again).getAllByLabelText('Amount').map(input => (input as HTMLInputElement).value)).toEqual(['67.69', '45.12'])
  fireEvent.click(within(again).getByRole('button', { name: 'Save the split' }))
  expect(saved!.card!.transactions.find(row => row.id === 'new')!.sort?.lines).toEqual([
    { amountPence: 6769, destination: { kind: 'pot', potId: 'treats' } },
    { amountPence: 4512, destination: { kind: 'pot', potId: 'ben-treats' } },
  ])
})

it('puts a split back with Undo after placing it all in one pot', () => {
  const initial = refundHousehold()
  const costco = initial.card!.transactions.find(row => row.id === 'costco')!
  let saved: BudgetDocument | undefined
  render(<Harness startView="transactions" initial={initial} onChange={next => { saved = next }}/>)
  toMonth('October 2026')
  const sort = () => saved!.card!.transactions.find(row => row.id === 'costco')!.sort!
  fireEvent.click(within(within(openPanel(/^COSTCO, £186.40/)).getByRole('list', { name: 'Suggested pots and accounts' })).getAllByRole('button')[0]!)
  expect(sort().lines).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(sort()).toEqual(costco.sort)
})

it('splits by receipt items, with Everything else taking the rest', () => {
  let saved: BudgetDocument | undefined
  render(<Harness startView="transactions" initial={splitHousehold()} onChange={next => { saved = next }}/>)
  fireEvent.click(within(openPanel(/^TRAIN TICKETS ONLINE, £112.81/)).getByRole('button', { name: 'Split across pots' }))
  const dialog = screen.getByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'By item' }))
  fireEvent.click(within(dialog).getByRole('button', { name: '+ Add an item' }))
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
  render(<Harness startView="transactions" initial={refundHousehold()} onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: /^BOOK NOOK, −£12.50/ }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText('Matches BOOK NOOK £30.00 on 20 Oct. It counts in November, the month it arrived.')).toBeInTheDocument()
  const first = within(within(dialog).getByRole('list', { name: 'Suggested pots and accounts' })).getAllByRole('button')[0]!
  expect(first).toHaveTextContent('Treats · AdaSuggested · Where the purchase went')
  fireEvent.click(first)
  expect(saved!.card!.transactions.find(row => row.id === 'shop-refund')).toMatchObject({ refundOf: { transactionId: 'shop' }, sort: { lines: [{ amountPence: -1250, destination: { kind: 'pot', potId: 'treats' } }] } })
  toTransactions()
  expect(screen.getByRole('button', { name: /^BOOK NOOK, −£12.50, .*Refund, Treats/ })).toBeInTheDocument()
  // The purchase is in October, and says what came back once it's open.
  toMonth('October 2026')
  fireEvent.click(screen.getByRole('button', { name: /^BOOK NOOK, £30.00/ }))
  expect(screen.getByRole('list', { name: 'October' })).toHaveTextContent('Refunded −£12.50 · 5 Nov')
})

it('asks which part of a split purchase came back, or spreads it', () => {
  let saved: BudgetDocument | undefined
  render(<Harness startView="transactions" initial={refundHousehold()} onChange={next => { saved = next }}/>)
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
  fireEvent.click(screen.getByRole('button', { name: 'Payments to Amex · 1' }))
  const list = screen.getByRole('list', { name: 'Payments to Amex · 1' })
  expect(list).toHaveTextContent('PAYMENT RECEIVED - THANK YOU£350.008 November')
  expect(within(list).queryByRole('button')).not.toBeInTheDocument()
})

it('asks the route to clear the pot filter when its chip is removed', () => {
  const onOpenPot = vi.fn()
  render(<SpendingScreen document={monthHousehold()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} potId="groceries" onOpenPot={onOpenPot} onSort={() => {}} today="2026-11-12"/>)
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Groceries' }))
  expect(onOpenPot).toHaveBeenLastCalledWith(null, '2026-11')
})

it('Cancel on a split from Spending’s transactions goes back to that row’s sort sheet', () => {
  render(<Harness initial={splitHousehold()} startView="transactions"/>)
  fireEvent.click(within(openPanel(/^TRAIN TICKETS ONLINE, £112.81/)).getByRole('button', { name: 'Split across pots' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Split TRAIN TICKETS ONLINE' })).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('dialog', { name: /^Sort TRAIN TICKETS ONLINE/ })).toBeInTheDocument()
})

const shared = (marks: SurpriseMark[] = []): Surprises => ({
  hidden: new Set(), markOf: id => marks.find(mark => mark.transactionId === id), canMark: row => row.kind !== 'payment' && row.personId === 'ada',
  mark: vi.fn(async () => ({ kind: 'done' as const })), setDay: vi.fn(async () => ({ kind: 'done' as const })), reveal: vi.fn(async () => ({ kind: 'done' as const })),
})
const withBens = () => {
  const document = sortingHousehold()
  document.card!.transactions.push(
    tx('bens', '2026-11-06', 'HOMEWARE HUT LEEDS', 2499, { cardSuffix: '41009', personId: 'ben', sort: { lines: [{ amountPence: 2499, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: 'x' } }),
    tx('paid', '2026-11-08', 'PAYMENT RECEIVED - THANK YOU', -35000, { kind: 'payment' }),
  )
  return document
}

it('has Keep this a surprise on the open row of the purchaser’s own purchase, placed or not, above Place in', () => {
  render(<SurprisesContext.Provider value={shared()}><Harness startView="transactions" initial={withBens()}/></SurprisesContext.Provider>)
  fireEvent.click(screen.getByRole('button', { name: /^GREEN GROCER LONDON/ }))
  const placed = screen.getByRole('form', { name: 'Place GREEN GROCER LONDON' })
  const box = within(placed).getByLabelText(/^Keep this a surprise/)
  expect(box).not.toBeChecked()
  expect(within(placed).getByText('Ben sees “Surprise purchase”, the amount, the date and the pot.')).toBeInTheDocument()
  expect(placed.querySelector('.more-pots')!.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(box.compareDocumentPosition(within(placed).getByRole('button', { name: 'Place in Groceries' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(within(placed).getByRole('button', { name: /^Change the rule/, hidden: true })).toBeInTheDocument()
  // One that isn't placed yet, in the record and in Sort.
  fireEvent.click(screen.getByRole('button', { name: /^TRAIN TICKETS ONLINE, £112.81/ }))
  expect(within(screen.getByRole('form', { name: 'Place TRAIN TICKETS ONLINE' })).getByLabelText(/^Keep this a surprise/)).not.toBeChecked()
  cleanup()
  render(<SurprisesContext.Provider value={shared()}><Harness initial={withBens()}/></SurprisesContext.Provider>)
  fireEvent.click(screen.getAllByRole('button', { name: 'TRAIN TICKETS ONLINE' })[0]!)
  expect(within(screen.getByRole('form', { name: 'Place TRAIN TICKETS ONLINE' })).getByLabelText(/^Keep this a surprise/)).not.toBeChecked()
})

it('leaves Keep this a surprise off the open row off a shared household, and on the other adult’s purchase', () => {
  const { unmount } = render(<Harness startView="transactions" initial={withBens()}/>)
  fireEvent.click(screen.getByRole('button', { name: /^GREEN GROCER LONDON/ }))
  expect(screen.getByRole('form', { name: 'Place GREEN GROCER LONDON' })).toBeInTheDocument()
  expect(screen.queryByLabelText(/^Keep this a surprise/)).not.toBeInTheDocument()
  unmount()
  render(<SurprisesContext.Provider value={shared()}><Harness startView="transactions" initial={withBens()}/></SurprisesContext.Provider>)
  fireEvent.click(screen.getByRole('button', { name: /^HOMEWARE HUT LEEDS/ }))
  expect(screen.getByRole('form', { name: 'Place HOMEWARE HUT LEEDS' })).toBeInTheDocument()
  expect(screen.queryByLabelText(/^Keep this a surprise/)).not.toBeInTheDocument()
})

it('marks the purchase from its open row at once, without placing, moving or closing it', async () => {
  const onChange = vi.fn()
  const surprises = shared()
  const { rerender } = render(<SurprisesContext.Provider value={surprises}><Harness startView="transactions" initial={withBens()} onChange={onChange}/></SurprisesContext.Provider>)
  fireEvent.click(screen.getByRole('button', { name: /^GREEN GROCER LONDON/ }))
  fireEvent.click(screen.getByLabelText(/^Keep this a surprise/))
  await waitFor(() => expect(surprises.mark).toHaveBeenCalledWith('grocer'))
  expect(onChange).not.toHaveBeenCalled()
  expect(screen.getByRole('form', { name: 'Place GREEN GROCER LONDON' })).toBeInTheDocument()
  // Once the mark is read back the box is ticked for good, with the day and Show it now; the row is still open, in its pot.
  rerender(<SurprisesContext.Provider value={shared([{ transactionId: 'grocer', purchaserId: 'ada' }])}><Harness startView="transactions" initial={withBens()} onChange={onChange}/></SurprisesContext.Provider>)
  const form = screen.getByRole('form', { name: 'Place GREEN GROCER LONDON' })
  expect(within(form).getByLabelText(/^Keep this a surprise/)).toBeChecked()
  expect(within(form).getByLabelText(/^Keep this a surprise/)).toBeDisabled()
  expect(within(form).getByLabelText('Show it to Ben on')).toBeInTheDocument()
  expect(within(form).getByRole('button', { name: 'Show it now' })).toBeInTheDocument()
  expect(within(form).getByRole('button', { name: 'Place in Groceries' })).toBeDisabled()
  expect(within(form).getByRole('button', { name: /^Change the rule/, hidden: true })).toBeInTheDocument()
  expect(onChange).not.toHaveBeenCalled()
})
