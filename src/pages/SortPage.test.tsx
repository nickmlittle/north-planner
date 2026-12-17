// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { markWaiting, sortTransaction } from '../domain/cardSorting'
import type { SortSection } from '../domain/reviewFlow'
import { movesModel, tickAllMoves, tickMove } from '../domain/moves'
import { rememberTransferPerson } from '../state/transferPerson'
import { ben, byHand, byRule, pot, sortHousehold, TODAY, tx } from '../domain/sort.testkit'
import { waitingListText } from './spendingFormat'
import { SortPage } from './SortPage'

beforeEach(() => { rememberTransferPerson('ada') })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); window.history.replaceState(null, '') })
const NOW = new Date('2026-12-20T10:00:00')
const desktop = () => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))

let latest: BudgetDocument
function Harness({ initial = sortHousehold(), step, onMoves = () => {}, onOpenMonth, today = TODAY }: { initial?: BudgetDocument; step?: SortSection; onMoves?: (sorted: number) => void; onOpenMonth?: (potId: string | null, month: string) => void; today?: string }) {
  const [document, setDocument] = useState(initial)
  return <SortPage document={document} setDocument={update => setDocument(current => { latest = typeof update === 'function' ? update(current) : update; return latest })} onOpenCardSettings={() => {}} today={today} sortSection={step} onMoves={onMoves} onOpenMonth={onOpenMonth}/>
}
const row = (name: string, list = 'To sort') => screen.getAllByRole('list', { name: list }).flatMap(found => within(found).getAllByRole('listitem')).find(item => item.querySelector('.txn__name')?.textContent === name)!
const act = (name: string, action: string | RegExp, list?: string) => fireEvent.click(within(row(name, list)).getByRole('button', { name: action }))
const saved = (id: string) => latest.card!.transactions.find(item => item.id === id)!
const pots = () => screen.getByRole('complementary')
const tracker = (name: RegExp) => within(pots()).getByRole('button', { name })
/** Every row to sort placed in Groceries. */
const allPlaced = (document = sortHousehold()) => ['gardeners', 'pret', 'amazon', 'boots'].reduce((next, id) => sortTransaction(next, id, [{ amountPence: next.card!.transactions.find(item => item.id === id)!.amountPence, destination: pot('groceries') }], NOW), document)

describe('what came in', () => {
  it('says what the upload did, then lists the rows with their card, why and one action each', () => {
    render(<Harness/>)
    expect(screen.getByRole('heading', { level: 1, name: 'Sort' })).toBeInTheDocument()
    expect(screen.getByText('Sunday 20 December')).toBeInTheDocument()
    expect(screen.getByText('Spending recorded to 19 December')).toBeInTheDocument()
    expect(screen.getByText('Amex statement added')).toBeInTheDocument()
    expect(screen.getByText('31 new rows · 3 were already in')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent)).toEqual(['To sort · 4', 'Pots after placing', 'Moves', 'Placed · 3'])
    expect(within(screen.getByRole('list', { name: 'To sort' })).getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'The Gardener’s Arms£62.5019 December · Your card · Same as last timePlace in Eating out · Joint',
      'Pret A Manger£4.8019 December · Your cardChoose a pot',
      'Amazon£52.9918 December · Your cardChoose a pot',
      'Boots£18.0015 December · Ben’s card · Same as last timePlace in Household',
    ])
  })

  it('says nothing about an upload from another day', () => {
    render(<Harness today="2026-12-21"/>)
    expect(screen.queryByText('Amex statement added')).not.toBeInTheDocument()
  })

  it('offers Upload on desktop only: it needs a file from a computer', () => {
    render(<Harness/>)
    expect(screen.queryByRole('button', { name: 'Upload' })).not.toBeInTheDocument()
    cleanup(); desktop()
    render(<Harness/>)
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(screen.getByRole('dialog', { name: 'Upload' })).toBeInTheDocument()
  })

  it('asks for a card first, then for a file', () => {
    const none = sortHousehold(); none.card!.transactions = []; none.card!.imports = []
    render(<Harness initial={none}/>)
    expect(screen.getByText('Nothing uploaded yet')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Upload a file' }))
    expect(screen.getByRole('dialog', { name: 'Upload' })).toBeInTheDocument()
    cleanup()
    const cardless = sortHousehold(); cardless.card!.cards = []
    render(<Harness initial={cardless}/>)
    expect(screen.getByRole('button', { name: 'Set up a card' })).toBeInTheDocument()
  })
})

describe('the pots and the move beside the rows', () => {
  it('previews every suggestion, and says which rows could still change the watched pot', () => {
    const onOpenMonth = vi.fn()
    render(<Harness onOpenMonth={onOpenMonth}/>)
    expect(within(pots()).getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'Groceries£74.40 leftof £300.00 · 12 days left2 rows aren’t placed yet, so this may change.',
      'Eating out£9.00 overof £150.00 · The Gardener’s Arms takes £62.50',
      'Household£8.00 leftof £100.00 · 12 days left',
    ])
    // What the bar draws is in the name: Household's line doesn't name its row.
    expect(tracker(/^Open Household/)).toHaveAccessibleName('Open Household, £8.00 left, of £100.00 · 12 days left, Boots takes £18.00, 65% of the month gone')
    const bar = tracker(/^Open Household/).querySelector<HTMLElement>('.tracker__bar')!
    expect([bar.style.getPropertyValue('--value'), bar.style.getPropertyValue('--suggested'), bar.style.getPropertyValue('--pace')]).toEqual(['8%', '18%', '35.5%'])
    fireEvent.click(tracker(/^Open Household/))
    expect(onOpenMonth).toHaveBeenCalledWith('household', '2026-12')
  })

  it('is read-only until every row is placed: the move so far, and what it will be', () => {
    const onMoves = vi.fn()
    render(<Harness onMoves={onMoves}/>)
    const moves = screen.getByRole('region', { name: 'Moves' })
    expect(moves).toHaveTextContent('£460.50 to move into the Amex pot£598.79 once the 4 rows are placed')
    expect(within(moves).getAllByRole('button').map(button => button.textContent)).toEqual(['See the split by pot'])
    fireEvent.click(within(moves).getByRole('button'))
    expect(onMoves).toHaveBeenCalledWith(0)
  })

  it('says Up to and At least, with no pace, when the spending may be behind', () => {
    render(<Harness today="2026-12-26"/>)
    expect(tracker(/^Open Groceries/)).toHaveTextContent('Up to £74.40 left')
    expect(tracker(/^Open Eating out/)).toHaveTextContent('At least £9.00 over')
    expect(pots().querySelector('.tracker__pace')).toBeNull()
  })

  it('keeps held money out of the move: the part being sent back stays in its pot', () => {
    const document = sortHousehold()
    document.card!.transactions.push(tx('coat', '2026-12-18', 'Coat Shop', 4500, { sort: { lines: [{ amountPence: 4500, destination: pot('clothes'), item: 'Coat', expectingBack: true }], by: 'person', at: 'x' } }))
    render(<Harness initial={document}/>)
    expect(screen.getByRole('region', { name: 'Moves' })).toHaveTextContent('£460.50 to move into the Amex pot')
  })
})

describe('placing a row', () => {
  it('places a suggestion in one tap, says so with Undo, and goes on to the next row', () => {
    render(<Harness/>)
    act('The Gardener’s Arms', 'Place in Eating out · Joint')
    expect(saved('gardeners').sort).toMatchObject({ lines: [{ amountPence: 6250, destination: pot('eating-out') }], by: 'person' })
    expect(screen.getByRole('heading', { name: 'To sort · 3' })).toBeInTheDocument()
    expect(screen.getByText('The Gardener’s Arms placed in Eating out · Joint')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('The Gardener’s Arms placed in Eating out · Joint.')
    expect(screen.queryByText('Amex statement added')).not.toBeInTheDocument()
    expect(within(row('Pret A Manger')).getByRole('button', { name: 'Choose a pot' })).toHaveFocus()
    // The pot stays, with what it took now part of its own figure.
    expect(tracker(/^Open Eating out/)).toHaveTextContent('£9.00 overof £150.00 · 12 days left')
    expect(screen.getByRole('button', { name: 'Placed · 4' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(saved('gardeners').sort).toBeUndefined()
    expect(within(row('The Gardener’s Arms')).getByRole('button', { name: /^Place in/ })).toHaveFocus()
    expect(screen.getByText('The Gardener’s Arms is back in To sort')).toBeInTheDocument()
  })

  it('opens a row in place with nothing chosen, previews the choice, and records it only on Place', () => {
    render(<Harness/>)
    act('Amazon', 'Choose a pot')
    const open = row('Amazon')
    expect(within(open).getByRole('button', { name: 'Place in a pot' })).toBeDisabled()
    expect(within(open).queryByRole('radio', { checked: true })).not.toBeInTheDocument()
    // The four likely pots first, named by owner only where the name is shared.
    const likely = within(open).getByRole('group', { name: 'Place Amazon in' })
    expect(within(likely).getAllByRole('radio').map(radio => radio.closest('label')!.textContent)).toEqual(['Clothes', 'Eating out · Yours', 'Treats · Yours', 'Bills'])
    expect(within(likely).getAllByRole('radio')[0]).toHaveFocus()
    latest = undefined as never
    fireEvent.click(within(likely).getByRole('radio', { name: 'Treats · Yours' }))
    expect(latest).toBeUndefined()
    expect(within(open).getByText('Treats · Yours: £25.01 left of £120.00 after this')).toBeInTheDocument()
    expect(tracker(/^Open Treats · Yours/)).toHaveTextContent('£25.01 left')
    expect(within(pots()).getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)).toEqual(['Joint', 'Yours'])
    expect(tracker(/^Open Groceries/)).toHaveTextContent('Pret A Manger isn’t placed yet, so this may change.')
    fireEvent.click(within(open).getByRole('button', { name: 'Place in Treats · Yours' }))
    expect(saved('amazon').sort!.lines).toEqual([{ amountPence: 5299, destination: pot('ada-treats') }])
  })

  it('says what a choice over its plan does, in words', () => {
    render(<Harness/>)
    act('The Gardener’s Arms', 'The Gardener’s Arms')
    expect(within(row('The Gardener’s Arms')).getByText('Eating out · Joint: £9.00 over its £150.00 plan after this')).toBeInTheDocument()
  })

  it('opens a suggested row with its suggestion chosen, from its name', () => {
    render(<Harness/>)
    act('Boots', 'Boots')
    expect(within(row('Boots')).getByRole('radio', { name: 'Household' })).toBeChecked()
    expect(within(row('Boots')).getByRole('button', { name: 'Place in Household' })).toBeEnabled()
  })

  it('keeps the rest behind More pots, by owner, with the split and the questions last; the Amex pot is never offered', () => {
    render(<Harness/>)
    act('Amazon', 'Choose a pot')
    fireEvent.click(screen.getByText('More pots'))
    const groups = ['Joint', 'Yours', 'Ben’s'].map(name => within(screen.getByRole('group', { name })).getAllByRole('radio').map(radio => radio.closest('label')!.textContent))
    expect(groups).toEqual([['Eating out', 'Groceries', 'Household', 'Transport', 'Treats', 'Joint account'], ['Ada account'], ['Climbing', 'Ben account']])
    fireEvent.click(screen.getByRole('button', { name: 'Ask or make a rule' }))
    const sheet = screen.getByRole('dialog', { name: 'Sort Amazon' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Ask Ben' }))
    expect(saved('amazon').waiting).toMatchObject({ on: { kind: 'person', personId: 'ben' } })
    expect(screen.getByRole('button', { name: 'Waiting · 1' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(saved('amazon').waiting).toBeUndefined()
  })

  it('a rule made with the placement has no Undo: the rule would outlive it', () => {
    render(<Harness/>)
    act('Amazon', 'Choose a pot')
    fireEvent.click(screen.getByText('More pots'))
    fireEvent.click(screen.getByRole('button', { name: 'Ask or make a rule' }))
    const sheet = screen.getByRole('dialog', { name: 'Sort Amazon' })
    fireEvent.click(within(sheet).getByLabelText(/^Always put AMAZON/))
    fireEvent.click(within(sheet).getByRole('button', { name: /^Groceries/ }))
    expect(latest.card!.rules).toHaveLength(2)
    expect(screen.getByRole('status')).toHaveTextContent('New rule for “AMAZON”')
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
  })

  it('Escape and Cancel close the row and go back to its button', () => {
    render(<Harness/>)
    act('Amazon', 'Choose a pot')
    fireEvent.keyDown(within(row('Amazon')).getAllByRole('radio')[0]!, { key: 'Escape' })
    expect(within(row('Amazon')).getByRole('button', { name: 'Choose a pot' })).toHaveFocus()
    act('Amazon', 'Choose a pot')
    act('Amazon', 'Cancel')
    expect(within(row('Amazon')).getByRole('button', { name: 'Choose a pot' })).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'To sort · 4' })).toBeInTheDocument()
  })

  it('splits a row from More pots, and Cancel goes back to it', () => {
    render(<Harness/>)
    act('Amazon', 'Choose a pot')
    fireEvent.click(screen.getByText('More pots'))
    fireEvent.click(screen.getByRole('button', { name: 'Split across pots' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Split Amazon' })).getByRole('button', { name: 'Cancel' }))
    expect(within(row('Amazon')).getAllByRole('radio').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Split across pots' }))
    const split = screen.getByRole('dialog', { name: 'Split Amazon' })
    fireEvent.click(within(split).getByRole('button', { name: 'Half each' }))
    fireEvent.click(within(split).getByRole('button', { name: 'Save the split' }))
    expect(saved('amazon').sort!.lines).toHaveLength(2)
    expect(screen.getByRole('heading', { name: 'To sort · 3' })).toBeInTheDocument()
    expect(within(row('Boots')).getByRole('button', { name: 'Place in Household' })).toHaveFocus()
  })

  it('asks which purchase an unmatched refund is of, and sorts it back to the one picked', () => {
    const document = sortHousehold()
    document.card!.transactions.push(
      tx('order-a', '2026-12-10', 'ONLINE SHOP A', 12000, { merchant: 'ONLINE SHOP', ...byHand('household', 12000) }),
      tx('order-b', '2026-12-12', 'ONLINE SHOP B', 15000, { merchant: 'ONLINE SHOP', ...byHand('groceries', 15000) }),
      tx('part', '2026-12-18', 'ONLINE SHOP', -4500, { merchant: 'ONLINE SHOP' }),
    )
    render(<Harness initial={document}/>)
    expect(row('ONLINE SHOP')).toHaveTextContent('−£45.00')
    act('ONLINE SHOP', 'Choose a purchase')
    const sheet = screen.getByRole('dialog')
    expect(within(sheet).getByRole('heading', { name: 'Which purchase is it from?' })).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: /^ONLINE SHOP A/ }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Link to this purchase' }))
    expect(saved('part')).toMatchObject({ refundOf: { transactionId: 'order-a' }, sort: { lines: [{ amountPence: -4500, destination: pot('household') }] } })
    expect(screen.getByRole('status')).toHaveTextContent('Sorted back to Household · Joint.')
  })
})

describe('waiting', () => {
  it('folds under one line; opened, it has the rows by who, Copy the list and Go through them', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    render(<Harness initial={sortHousehold({ waiting: true })}/>)
    expect(screen.queryByRole('list', { name: 'Ask Ben' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Waiting · 2' }))
    expect(screen.getByRole('list', { name: 'Ask Ben' })).toHaveTextContent('Zara£68.0013 December · Ben’s card · “Keeping both?”')
    expect(screen.getByRole('list', { name: 'Talk it through' })).toHaveTextContent('John Lewis')
    fireEvent.click(screen.getByRole('button', { name: 'Copy the list for Ben' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Amex: can you tell me what these were for?\nSun 13 Dec · Zara · £68.00 · “Keeping both?”'))
    expect(await screen.findByText('Copied the list for Ben. Paste it into WhatsApp or Messages.', { selector: '.supporting' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'John Lewis' }))
    expect(screen.getByRole('dialog', { name: 'Sort John Lewis' })).toBeInTheDocument()
  })

  it('says so when the list can’t be copied', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('no')) } })
    render(<Harness initial={sortHousehold({ waiting: true })} step="questions"/>)
    fireEvent.click(screen.getByRole('button', { name: 'Copy the list for Ben' }))
    expect(await screen.findByText(/^Couldn’t copy the list/, { selector: '.supporting' })).toBeInTheDocument()
  })

  it('never holds up the move', () => {
    render(<Harness initial={allPlaced(sortHousehold({ waiting: true }))}/>)
    expect(screen.getByText('Nothing left to sort')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make the moves' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Waiting · 2' })).toBeInTheDocument()
  })

  it('writes the list for Messages: a lead line, then date, short merchant, amount and note', () => {
    expect(waitingListText([{ date: '2026-11-20', description: 'SP DEYA BREWING COMPANY CHELTENHAM', amountPence: 5199, waiting: { on: { kind: 'discuss' }, note: 'Split?', at: 'x' } }])).toBe('Amex: can you tell me what these were for?\nFri 20 Nov · SP DEYA BREWING COMPANY CHE… · £51.99 · “Split?”')
  })
})

describe('placed', () => {
  it('is folded; opened, each row says where it went and why', () => {
    const document = sortHousehold()
    document.card!.transactions.push(tx('tiles-back', '2026-12-18', 'Hudson Home', -3400, { refundOf: { transactionId: 'tiles' }, ...byRule('household', -3400) }))
    render(<Harness initial={document}/>)
    expect(screen.queryByRole('list', { name: 'Placed' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Placed · 4' }))
    expect([...screen.getByRole('list', { name: 'Placed' }).querySelectorAll('.txn__meta')].map(meta => meta.textContent)).toEqual([
      '18 December · Your card · Back to Household, matches £34.00 on 14 Dec', '17 December · Your card · In Groceries, your rule',
      '16 December · Your card · In Eating out · Joint, same as last time', '14 December · Your card · In Household, same as last time',
    ])
  })

  it('Change moves a row in place; the row and the count stay', () => {
    render(<Harness step="placed"/>)
    act('Corner Bakery', 'Change', 'Placed')
    const open = row('Corner Bakery', 'Placed')
    expect(within(open).getByRole('radio', { name: 'Eating out · Joint' })).toBeChecked()
    expect(within(open).getByRole('button', { name: 'Place in Eating out · Joint' })).toBeDisabled()
    fireEvent.click(within(open).getByRole('radio', { name: 'Groceries' }))
    fireEvent.click(within(open).getByRole('button', { name: 'Place in Groceries' }))
    expect(saved('bakery').sort).toMatchObject({ lines: [{ amountPence: 1200, destination: pot('groceries') }], by: 'person' })
    expect(row('Corner Bakery', 'Placed')).toHaveTextContent('In Groceries, placed by you')
    expect(screen.getByRole('button', { name: 'Placed · 3' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(saved('bakery').sort).toMatchObject({ lines: [{ destination: pot('eating-out') }], by: 'rule' })
  })

  it('Looks right checks them and folds the list, keeping its count', () => {
    render(<Harness step="placed"/>)
    fireEvent.click(screen.getByRole('button', { name: 'Looks right' }))
    expect(['grocer', 'bakery', 'tiles'].every(id => saved(id).sort!.checkedAt)).toBe(true)
    expect(screen.queryByRole('list', { name: 'Placed' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Placed · 3' })).toHaveFocus()
    expect(screen.getByRole('region', { name: 'Placed · 3' })).toHaveTextContent('Looks right')
    expect(screen.getByRole('status')).toHaveTextContent('3 placements confirmed.')
    fireEvent.click(screen.getByRole('button', { name: 'Placed · 3' }))
    expect(screen.queryByRole('button', { name: 'Looks right' })).not.toBeInTheDocument()
  })

  /** A refund that cancels its purchase out: no pot, and neither counts. */
  const pair = () => {
    const document = sortHousehold()
    document.card!.transactions.push(tx('order', '2026-12-10', 'ONLINE SHOP 1C8', 2549, { merchant: 'ONLINE SHOP', ...ben }), tx('order-back', '2026-12-16', 'ONLINE SHOP REFUND', -2549, { merchant: 'ONLINE SHOP', ...ben }))
    return markWaiting(document, 'order', { kind: 'person', personId: 'ben' }, undefined, new Date('2026-12-11T09:00:00Z'))
  }

  it('Looks right confirms a refund that cancels its waiting purchase out', () => {
    render(<Harness initial={pair()} step="placed"/>)
    expect(row('ONLINE SHOP REFUND', 'Placed')).toHaveTextContent('Cancels out ONLINE SHOP 1C8, no pot')
    fireEvent.click(screen.getByRole('button', { name: 'Looks right' }))
    expect(saved('order').waiting).toBeUndefined()
    expect(saved('order-back').refundOf?.transactionId).toBe('order')
    expect(screen.queryByRole('button', { name: /^Waiting/ })).not.toBeInTheDocument()
  })

  it('Change on that pair asks which purchase it’s from, and Not a return puts it in a pot', () => {
    render(<Harness initial={pair()} step="placed"/>)
    act('ONLINE SHOP REFUND', 'Change', 'Placed')
    const sheet = screen.getByRole('dialog')
    expect(within(sheet).getByRole('heading', { name: 'Which purchase is it from?' })).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Not a return: sort it like any other' }))
    fireEvent.click(within(sheet).getByRole('button', { name: /^Groceries/ }))
    expect(saved('order-back').refundOf).toBeUndefined()
    expect(saved('order-back').sort!.lines).toEqual([{ amountPence: -2549, destination: pot('groceries') }])
  })
})

describe('nothing left to sort', () => {
  it('is about the move: All sorted with the last Undo, the facts, and Make the moves', () => {
    const onMoves = vi.fn()
    render(<Harness onMoves={onMoves}/>)
    act('The Gardener’s Arms', /^Place in/)
    for (const name of ['Pret A Manger', 'Amazon']) { act(name, 'Choose a pot'); fireEvent.click(within(row(name)).getByRole('radio', { name: /^Treats · Yours/ })); act(name, 'Place in Treats · Yours') }
    act('Boots', 'Place in Household')
    expect(screen.queryByRole('heading', { name: /^To sort/ })).not.toBeInTheDocument()
    const status = screen.getByText('All sorted').closest('.upload-result')!
    expect(status).toHaveFocus()
    expect(status).toHaveTextContent('Groceries has £74.40 left. Eating out · Joint is £9.00 over.')
    expect(within(status as HTMLElement).getByRole('button', { name: 'Undo' })).toHaveAccessibleDescription('Boots placed in Household')
    expect(screen.getByRole('status')).toHaveTextContent('Boots placed in Household. All sorted.')
    const moves = screen.getByRole('region', { name: 'Moves' })
    expect(moves).toHaveTextContent('What 12 Amex rows took from your potsMove £598.79 into the Amex pot')
    // Make the moves is the page's only filled button.
    expect([...window.document.querySelectorAll('.button--primary')].map(button => button.textContent)).toEqual(['Make the moves'])
    expect(within(pots()).getByRole('heading', { name: 'Pots' })).toBeInTheDocument()
    fireEvent.click(within(moves).getByRole('button', { name: 'Make the moves' }))
    expect(onMoves).toHaveBeenCalledWith(4)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('heading', { name: 'To sort · 1' })).toBeInTheDocument()
  })

  it('after the move, says it and shows the step done; Undo makes it to move again', () => {
    render(<Harness initial={tickAllMoves(allPlaced(), 'ada', NOW, TODAY).document}/>)
    expect(screen.getByText('£598.79 moved into the Amex pot')).toBeInTheDocument()
    expect(screen.getByText('The Amex pot is up to date.')).toBeInTheDocument()
    const moves = screen.getByRole('region', { name: 'Moves' })
    expect(moves).toHaveTextContent('Move £598.79 into the Amex potDone')
    fireEvent.click(within(moves).getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('button', { name: 'Make the moves' })).toBeInTheDocument()
    expect(latest.card!.moves).toBeUndefined()
  })

  it('coming back from Moves keeps the rows placed today, each with its Change; the next day they’re gone', () => {
    const initial = tickAllMoves(allPlaced(), 'ada', NOW, TODAY).document
    render(<Harness initial={initial} step="placed"/>)
    expect(screen.getByRole('button', { name: 'Placed · 7' })).toBeInTheDocument()
    expect(row('Amazon', 'Placed')).toHaveTextContent('In Groceries, placed by you')
    expect(within(row('Amazon', 'Placed')).getByRole('button', { name: 'Change' })).toBeInTheDocument()
    cleanup()
    render(<Harness initial={initial} today="2026-12-21"/>)
    expect(screen.getByRole('button', { name: 'Placed · 3' })).toBeInTheDocument()
  })

  it('every pot ticked on Moves one at a time is the same', () => {
    let document = allPlaced()
    for (const each of movesModel(document, TODAY).accounts.flatMap(account => account.rows)) document = tickMove(document, each.key, 'ada', NOW, TODAY)
    render(<Harness initial={document}/>)
    expect(screen.getByText('£598.79 moved into the Amex pot')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Make the moves' })).not.toBeInTheDocument()
  })

  it('with nothing to move and nothing moved today, says only that', () => {
    render(<Harness initial={tickAllMoves(allPlaced(), 'ada', NOW, TODAY).document} today="2026-12-21"/>)
    expect(screen.getByText('All sorted')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Moves' })).not.toBeInTheDocument()
  })
})

it('a shared device names each person’s pots and cards', () => {
  rememberTransferPerson('both')
  render(<Harness/>)
  expect(row('Amazon')).toHaveTextContent('18 December · Ada’s card')
  act('Amazon', 'Choose a pot')
  expect(within(row('Amazon')).getByRole('radio', { name: 'Treats · Ada’s' })).toBeInTheDocument()
})
