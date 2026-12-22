// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { importAmexExport, previewAmexExport, readAmexExport } from '../domain/amexImport'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { SurprisesContext, type Surprises } from '../state/surprises'
import type { SurpriseChange } from '../state/surprisesApi'
import { UploadSheet } from './UploadSheet'
import { fileFromDrop } from './uploadFiles'
import { Home } from './Home'

afterEach(() => { cleanup(); localStorage.clear() })

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const sample = () => new Uint8Array(readFileSync(resolve(process.cwd(), 'docs/fixtures/amex-export-sample.xlsx')))
const NOW = new Date('2026-11-12T09:00:00Z')

function Sheet({ initial, now = () => NOW, onSort = () => {} }: { initial: BudgetDocument; now?: () => Date; onSort?: () => void }) {
  const [document, setDocument] = useState(initial)
  return <UploadSheet document={document} setDocument={setDocument} onClose={() => {}} onSort={onSort} now={now}/>
}

it('is titled Upload and leads to Sort', async () => {
  render(<Sheet initial={seed()}/> )
  const sampleFile = new File([sample()], 'activity.xlsx')
  fireEvent.change(screen.getByLabelText('Choose the Excel file'), { target: { files: [sampleFile] } })
  const parsed = await readAmexExport(sample())
  const expected = importAmexExport(seed(), seed().card!.cards[0]!.id, parsed, 'activity.xlsx', NOW).result
  const dialog = screen.getByRole('dialog', { name: 'Upload' })
  await waitFor(() => expect(dialog.querySelector('.sheet-footer')).toBeInTheDocument())
  expect(within(dialog).getByText(`${expected.added} new transactions`)).toBeInTheDocument()
  expect(within(dialog).getByText(/November bill so far · up to .* · activity\.xlsx/)).toBeInTheDocument()
  expect(within(dialog).getByText(`${expected.sortedByRules} placed for you · ${expected.toSort} to sort`)).toBeInTheDocument()
  await waitFor(() => expect(within(dialog.querySelector('.sheet-footer')!).getByRole('button', { name: `Sort ${expected.toSort} ${expected.toSort === 1 ? 'transaction' : 'transactions'}` })).toBeInTheDocument())
})

it('gets an Amex file from a drop event', () => {
  const file = new File(['file'], 'activity.xlsx')
  const event = { dataTransfer: { files: [file] } } as unknown as DragEvent
  expect(fileFromDrop(event)).toBe(file)
  expect(fileFromDrop({ dataTransfer: { files: [] } } as unknown as DragEvent)).toBeNull()
})

it('keeps the Upload result focused on the bill-to-date, counts and Amex summary', async () => {
  render(<Sheet initial={seed()} now={() => new Date('2026-11-27T09:00:00Z')}/> )
  fireEvent.change(screen.getByLabelText('Choose the Excel file'), { target: { files: [new File([sample()], 'activity.xlsx')] } })
  const dialog = screen.getByRole('dialog', { name: 'Upload' })
  await waitFor(() => expect(dialog.querySelector('.bring-in-file-name')).toHaveTextContent('activity.xlsx'))
  expect(within(dialog).getByText('15 new transactions')).toBeInTheDocument()
  expect(within(dialog).getByText(/13 placed for you · 1 to sort/)).toBeInTheDocument()
  expect(dialog.querySelector('.bring-in-file-name')).toHaveTextContent(/November bill so far · up to .* · activity\.xlsx/)
  expect(within(dialog).getByText(/match Amex’s summary/)).toBeInTheDocument()
  expect(within(dialog).queryByText('Sorted to')).not.toBeInTheDocument()
  expect(within(dialog).queryByText('Earlier months')).not.toBeInTheDocument()
  expect(within(dialog).queryByText('Bills gone out')).not.toBeInTheDocument()
  expect(within(dialog).queryByText(/final export/)).not.toBeInTheDocument()
})

it('offers Check placed when the import has no rows left to sort', async () => {
  const start = seed()
  const parsed = await readAmexExport(sample())
  start.card!.rules = parsed.rows.map((row, index) => ({ id: `rule-${index}`, contains: row.rawDescription, destination: { kind: 'pot' as const, potId: 'groceries' }, createdAt: 'x' }))
  const onSort = vi.fn()
  render(<Sheet initial={start} onSort={onSort}/> )
  fireEvent.change(screen.getByLabelText('Choose the Excel file'), { target: { files: [new File([sample()], 'activity.xlsx')] } })
  const dialog = screen.getByRole('dialog', { name: 'Upload' })
  const action = await within(dialog).findByRole('button', { name: /^Check \d+ placed$/ })
  fireEvent.click(action)
  expect(onSort).toHaveBeenCalledOnce()
})

/** A shared household with Ada signed in. `setDocument` and `mark` share one log, to see the order they're called in. */
function shared(answers: SurpriseChange[] = []) {
  const calls: string[] = []
  const setDocument = vi.fn(() => { calls.push('save') })
  const mark = vi.fn(async (id: string) => { calls.push(`mark ${id}`); return answers.shift() ?? { kind: 'done' as const } })
  const surprises: Surprises = {
    hidden: new Set(), markOf: () => undefined, canMark: row => row.kind !== 'payment' && row.personId === 'ada',
    mark, setDay: vi.fn(async () => ({ kind: 'done' as const })), reveal: vi.fn(async () => ({ kind: 'done' as const })),
  }
  const sheet = (file: File | null = null) => <SurprisesContext.Provider value={surprises}><UploadSheet document={seed()} setDocument={setDocument} onClose={() => {}} onSort={() => {}} now={() => NOW} file={file}/></SurprisesContext.Provider>
  return { calls, setDocument, mark, sheet }
}
const choose = () => fireEvent.change(screen.getByLabelText('Choose the Excel file'), { target: { files: [new File([sample()], 'activity.xlsx')] } })
const preview = async () => previewAmexExport(seed(), 'amex', await readAmexExport(sample()), 'activity.xlsx', NOW)
const adas = async () => (await preview()).added.filter(row => row.kind === 'purchase' && row.personId === 'ada')

it('offers to hide a gift only in a shared household', () => {
  const { unmount } = render(<Sheet initial={seed()}/>)
  expect(screen.queryByLabelText(/^I’ve bought a gift/)).not.toBeInTheDocument()
  unmount()
  render(shared().sheet())
  expect(screen.getByLabelText(/^I’ve bought a gift/)).not.toBeChecked()
  expect(screen.getByText('Let me hide it before this is saved.')).toBeInTheDocument()
})

it('saves as soon as the file is read when the gift box is left unticked', async () => {
  const { setDocument, mark, sheet } = shared()
  render(sheet())
  choose()
  await screen.findByRole('button', { name: 'Upload another file' })
  expect(setDocument).toHaveBeenCalledOnce()
  expect(mark).not.toHaveBeenCalled()
})

it('saves a dropped file at once', async () => {
  const { setDocument, sheet } = shared()
  render(sheet(new File([sample()], 'activity.xlsx')))
  await screen.findByRole('button', { name: 'Upload another file' })
  expect(setDocument).toHaveBeenCalledOnce()
})

it('saves nothing after reading when the gift box is ticked, and lists only the uploader’s own purchases', async () => {
  const { setDocument, sheet } = shared()
  render(sheet())
  fireEvent.click(screen.getByLabelText(/^I’ve bought a gift/))
  choose()
  const list = await screen.findByRole('list', { name: 'Your new purchases' })
  const mine = await adas(), { result } = await preview()
  expect(mine.length).toBeGreaterThan(1)
  expect(mine.length).toBeLessThan(result.added)
  expect(setDocument).not.toHaveBeenCalled()
  expect(within(list).getAllByRole('checkbox')).toHaveLength(mine.length)
  for (const box of within(list).getAllByRole('checkbox')) expect(box).not.toBeChecked()
  expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent(mine[0]!.description)
  const dialog = screen.getByRole('dialog', { name: 'Upload' })
  expect(within(dialog).getByText(`${result.added} new transactions`)).toBeInTheDocument()
  expect(within(dialog).getByText(`${mine.length} are on your card. Tick any that are a surprise. Nothing is saved yet.`)).toBeInTheDocument()
  expect(within(dialog).getByLabelText('Show them to Ben on')).toHaveValue('')
  expect(within(dialog).getByText('Leave empty to choose later.')).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: `Add ${result.added} transactions` })).toBeInTheDocument()
})

it('marks each ticked purchase with the chosen day, then saves the import once', async () => {
  const { calls, setDocument, mark, sheet } = shared()
  render(sheet())
  fireEvent.click(screen.getByLabelText(/^I’ve bought a gift/))
  choose()
  const boxes = within(await screen.findByRole('list', { name: 'Your new purchases' })).getAllByRole('checkbox')
  const mine = await adas()
  expect(screen.queryByText(/coming across it by accident/)).not.toBeInTheDocument()
  fireEvent.click(boxes[0]!)
  expect(screen.getByText('This stops Ben coming across it by accident. It can’t stop someone who inspects the app’s data.')).toBeInTheDocument()
  fireEvent.click(boxes[1]!)
  fireEvent.change(screen.getByLabelText('Show them to Ben on'), { target: { value: '2026-12-25' } })
  fireEvent.click(screen.getByRole('button', { name: /^Add \d+ transactions$/ }))
  await screen.findByRole('button', { name: 'Upload another file' })
  expect(mark.mock.calls).toEqual([[mine[0]!.id, '2026-12-25'], [mine[1]!.id, '2026-12-25']])
  expect(calls).toEqual([`mark ${mine[0]!.id}`, `mark ${mine[1]!.id}`, 'save'])
  // What is saved adds the rows that were listed, under the IDs that were marked.
  const update = (setDocument.mock.calls as unknown as [[(current: BudgetDocument) => BudgetDocument]])[0][0]
  expect(update(seed()).card!.transactions.slice(seed().card!.transactions.length)).toEqual((await preview()).added)
  expect(screen.getByText(`${(await preview()).result.added} new transactions`)).toBeInTheDocument()
})

it('saves with no marks when nothing is ticked', async () => {
  const { calls, sheet } = shared()
  render(sheet())
  fireEvent.click(screen.getByLabelText(/^I’ve bought a gift/))
  choose()
  fireEvent.click(await screen.findByRole('button', { name: /^Add \d+ transactions$/ }))
  await screen.findByRole('button', { name: 'Upload another file' })
  expect(calls).toEqual(['save'])
})

it('saves nothing, says so and keeps the ticks when a surprise can’t be kept', async () => {
  const { calls, setDocument, sheet } = shared([{ kind: 'done' }, { kind: 'failed' }])
  render(sheet())
  fireEvent.click(screen.getByLabelText(/^I’ve bought a gift/))
  choose()
  const boxes = () => within(screen.getByRole('list', { name: 'Your new purchases' })).getAllByRole('checkbox')
  await screen.findByRole('list', { name: 'Your new purchases' })
  const mine = await adas()
  fireEvent.click(boxes()[0]!)
  fireEvent.click(boxes()[1]!)
  fireEvent.click(screen.getByRole('button', { name: /^Add \d+ transactions$/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('North couldn’t keep them a surprise, so nothing has been added. Check your connection, then try again.')
  expect(setDocument).not.toHaveBeenCalled()
  expect(boxes().map(box => (box as HTMLInputElement).checked).slice(0, 3)).toEqual([true, true, false])
  // Trying again marks every ticked row again, then saves.
  fireEvent.click(screen.getByRole('button', { name: /^Add \d+ transactions$/ }))
  await screen.findByRole('button', { name: 'Upload another file' })
  expect(calls).toEqual([`mark ${mine[0]!.id}`, `mark ${mine[1]!.id}`, `mark ${mine[0]!.id}`, `mark ${mine[1]!.id}`, 'save'])
})

it('won’t add with a day that isn’t after today', async () => {
  const { calls, sheet } = shared()
  render(sheet())
  fireEvent.click(screen.getByLabelText(/^I’ve bought a gift/))
  choose()
  fireEvent.click(within(await screen.findByRole('list', { name: 'Your new purchases' })).getAllByRole('checkbox')[0]!)
  fireEvent.change(screen.getByLabelText('Show them to Ben on'), { target: { value: '2026-11-12' } })
  fireEvent.click(screen.getByRole('button', { name: /^Add \d+ transactions$/ }))
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a day from tomorrow on.')
  expect(calls).toEqual([])
})

it('Home asks to sort what an upload brought, as the card loop', async () => {
  const parsed = await readAmexExport(sample())
  const document = importAmexExport(seed(), seed().card!.cards[0]!.id, parsed, 'activity.xlsx', NOW).document
  const onOpen = vi.fn()
  render(<Home document={document} setDocument={vi.fn()} month="2026-11" today="2026-11-12" onOpen={onOpen}/>)
  expect(screen.queryByRole('region', { name: 'Just brought in' })).not.toBeInTheDocument()
  // The card loop is one task: sort what came in, then move it.
  const row = within(screen.getByRole('region', { name: 'To do' })).getByText(/^Sort \d+ new transactions$/).closest<HTMLElement>('li, .home-next')!
  fireEvent.click(within(row).getByRole('button'))
  expect(onOpen).toHaveBeenCalledWith({ view: 'review', step: 'sort' })
})
