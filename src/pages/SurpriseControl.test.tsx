// @vitest-environment jsdom
import { useState, type ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { SurpriseMark } from '../domain/surprises'
import { SurprisesContext, type Surprises } from '../state/surprises'
import type { SurpriseChange } from '../state/surprisesApi'
import { SurpriseControl, type SurpriseChoice } from './SurpriseControl'
import { household, tx } from './Spending.testkit'

afterEach(() => { cleanup(); window.localStorage.clear() })

const gift = tx('gift', '2026-12-14', 'FERNLEY & DAUGHTERS', 4000)
const done: SurpriseChange = { kind: 'done' }

/** Ada's surprises, kept as the shared household keeps them: a change answers once the marks are current. */
function Shared({ children, start = [], answers = {}, spy }: { children: ReactNode; start?: SurpriseMark[]; answers?: Partial<Record<'mark' | 'setDay' | 'reveal', SurpriseChange>>; spy?: Partial<Record<'mark' | 'setDay' | 'reveal', (...args: unknown[]) => void>> }) {
  const [marks, setMarks] = useState(start)
  const change = (name: 'mark' | 'setDay' | 'reveal', next: (id: string, day?: string | null) => (current: SurpriseMark[]) => SurpriseMark[]) => async (id: string, day?: string | null) => {
    spy?.[name]?.(...day === undefined ? [id] : [id, day])
    const answer = answers[name] ?? done
    if (answer.kind === 'done') setMarks(next(id, day))
    return answer
  }
  const value: Surprises = {
    hidden: new Set(),
    markOf: id => marks.find(mark => mark.transactionId === id),
    canMark: row => row.kind !== 'payment' && row.personId === 'ada',
    mark: change('mark', (id, day) => current => [...current.filter(mark => mark.transactionId !== id), { transactionId: id, purchaserId: 'ada', ...day ? { revealOn: day } : {} }]),
    setDay: change('setDay', (id, day) => current => current.map(mark => mark.transactionId === id ? { transactionId: id, purchaserId: 'ada', ...day ? { revealOn: day } : {} } : mark)),
    reveal: change('reveal', id => current => current.map(mark => mark.transactionId === id ? { ...mark, revealedAt: '2026-12-22T12:00:00Z' } : mark)),
  }
  return <SurprisesContext.Provider value={value}>{children}</SurprisesContext.Provider>
}

const control = (transaction = gift) => <SurpriseControl document={household()} transaction={transaction} today="2026-12-22"/>
const box = () => screen.getByRole('checkbox', { name: /^Keep this a surprise/ })

it('shows nothing off a shared household, and nothing on the other adult’s purchase', () => {
  const { unmount } = render(control())
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  unmount()
  render(<Shared>{control(tx('his', '2026-12-14', 'HOMEWARE HUT', 1200, { personId: 'ben', cardSuffix: '41009' }))}</Shared>)
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
})

it('says what the other adult sees, then turns on, takes a day and shows it now', async () => {
  const spy = { mark: vi.fn(), setDay: vi.fn(), reveal: vi.fn() }
  render(<Shared spy={spy}>{control()}</Shared>)
  expect(box()).not.toBeChecked()
  expect(screen.getByText('Ben sees “Surprise purchase”, the amount, the date and the pot.')).toBeInTheDocument()
  expect(screen.queryByLabelText('Show it to Ben on')).not.toBeInTheDocument()

  fireEvent.click(box())
  const day = await screen.findByLabelText('Show it to Ben on')
  expect(spy.mark).toHaveBeenCalledExactlyOnceWith('gift')
  expect(box()).toBeChecked()
  expect(day).toHaveAttribute('min', '2026-12-23')
  expect(screen.queryByText(/^Ben sees/)).not.toBeInTheDocument()

  fireEvent.change(day, { target: { value: '2026-12-25' } })
  await vi.waitFor(() => expect(spy.setDay).toHaveBeenCalledExactlyOnceWith('gift', '2026-12-25'))
  await vi.waitFor(() => expect(screen.getByLabelText('Show it to Ben on')).toHaveValue('2026-12-25'))

  fireEvent.click(screen.getByRole('button', { name: 'Show it now' }))
  expect(await screen.findByText('It was a surprise until 22 December. Ben can see it now.')).toBeInTheDocument()
  expect(spy.reveal).toHaveBeenCalledExactlyOnceWith('gift')
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it('clears the day when the field is emptied', async () => {
  const spy = { setDay: vi.fn() }
  render(<Shared spy={spy} start={[{ transactionId: 'gift', purchaserId: 'ada', revealOn: '2026-12-25' }]}>{control()}</Shared>)
  expect(screen.getByLabelText('Show it to Ben on')).toHaveValue('2026-12-25')
  fireEvent.change(screen.getByLabelText('Show it to Ben on'), { target: { value: '' } })
  await vi.waitFor(() => expect(spy.setDay).toHaveBeenCalledExactlyOnceWith('gift', null))
})

it('won’t take today as the day', () => {
  const spy = { setDay: vi.fn() }
  render(<Shared spy={spy} start={[{ transactionId: 'gift', purchaserId: 'ada' }]}>{control()}</Shared>)
  fireEvent.change(screen.getByLabelText('Show it to Ben on'), { target: { value: '2026-12-22' } })
  expect(spy.setDay).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Show it to Ben on')).toHaveAccessibleDescription('Error: Choose a day from tomorrow on.')
})

it('says so when it is refused or can’t be saved, and leaves the box unticked', async () => {
  const { unmount } = render(<Shared answers={{ mark: { kind: 'refused' } }}>{control()}</Shared>)
  fireEvent.click(box())
  expect(await screen.findByRole('alert')).toHaveTextContent('North can’t keep this one a surprise.')
  expect(box()).not.toBeChecked()
  expect(screen.queryByLabelText('Show it to Ben on')).not.toBeInTheDocument()
  unmount()
  render(<Shared answers={{ mark: { kind: 'failed' } }}>{control()}</Shared>)
  fireEvent.click(box())
  expect(await screen.findByRole('alert')).toHaveTextContent('North couldn’t save that. Check your connection, then try again.')
  expect(box()).not.toBeChecked()
})

it('keeps the day it had when a new day can’t be saved', async () => {
  render(<Shared answers={{ setDay: { kind: 'failed' } }} start={[{ transactionId: 'gift', purchaserId: 'ada', revealOn: '2026-12-25' }]}>{control()}</Shared>)
  fireEvent.change(screen.getByLabelText('Show it to Ben on'), { target: { value: '2026-12-31' } })
  expect(await screen.findByRole('alert')).toHaveTextContent('North couldn’t save that.')
  expect(screen.getByLabelText('Show it to Ben on')).toHaveValue('2026-12-25')
})

it('can’t be unticked once it’s a surprise: Show it now is the way back', () => {
  render(<Shared start={[{ transactionId: 'gift', purchaserId: 'ada' }]}>{control()}</Shared>)
  expect(box()).toBeChecked()
  expect(box()).toBeDisabled()
})

it('gives the note about the app’s data the first time it is turned on, on this device', async () => {
  const note = 'This stops Ben coming across it by accident. It can’t stop someone who inspects the app’s data.'
  const { unmount } = render(<Shared>{control()}</Shared>)
  expect(screen.queryByText(note)).not.toBeInTheDocument()
  fireEvent.click(box())
  expect(await screen.findByText(note)).toBeInTheDocument()
  unmount()
  render(<Shared>{control(tx('second', '2026-12-15', 'WATERSTONES', 1299))}</Shared>)
  fireEvent.click(box())
  await screen.findByLabelText('Show it to Ben on')
  expect(screen.queryByText(note)).not.toBeInTheDocument()
})

it('shows a revealed surprise as revealed, with nothing to change', () => {
  render(<Shared start={[{ transactionId: 'gift', purchaserId: 'ada', revealOn: '2026-12-20', revealAt: '2026-12-20T00:00:00Z' }]}>{control()}</Shared>)
  expect(screen.getByText('It was a surprise until 20 December. Ben can see it now.')).toBeInTheDocument()
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it('in a form that saves later it only reports the choice, with no Show it now', () => {
  const spy = { mark: vi.fn(), setDay: vi.fn() }
  const seen: SurpriseChoice[] = []
  function Form() {
    const [value, setValue] = useState<SurpriseChoice>({ surprise: false })
    return <SurpriseControl document={household()} transaction={{ kind: 'purchase', personId: 'ada' }} today="2026-12-22" value={value} onChange={next => { seen.push(next); setValue(next) }}/>
  }
  render(<Shared spy={spy}><Form/></Shared>)
  fireEvent.click(box())
  expect(box()).toBeChecked()
  expect(screen.getByText(/^This stops Ben coming across it by accident/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Show it to Ben on'), { target: { value: '2026-12-25' } })
  expect(screen.queryByRole('button', { name: 'Show it now' })).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Show it to Ben on'), { target: { value: '2026-12-22' } })
  expect(screen.getByLabelText('Show it to Ben on')).toHaveAccessibleDescription('Error: Choose a day from tomorrow on.')
  fireEvent.click(box())
  expect(seen).toEqual([{ surprise: true }, { surprise: true, revealOn: '2026-12-25' }, { surprise: true, revealOn: '2026-12-22' }, { surprise: false }])
  expect(spy.mark).not.toHaveBeenCalled()
  expect(spy.setDay).not.toHaveBeenCalled()
})
