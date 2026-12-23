// @vitest-environment jsdom
// Money found for a short pot, once both pots are linked: the bank records it, so North saves nothing by hand.
import { useEffect } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { bankPair } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, JOINT_POTS } from '../test/linkedHousehold'
import { renderLinked } from './linkedBank.testkit'
import { useCoverStep } from './useCoverStep'
import { usePotMoves } from './usePotMoves'

const TODAY = '2026-12-09', AT = '2026-12-09T09:45:00.000Z', pot = (potId: string) => ({ kind: 'pot' as const, potId })
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-09T09:50:00.000Z')) })
afterEach(() => { cleanup(); vi.useRealTimers() })
const read = (moves = [] as ReturnType<typeof bankPair>, pots = JOINT_POTS) => bankData(moves, { at: AT, pots })

it('saves no move between two linked pots, and one with any other as before', () => {
  let moves: ReturnType<typeof usePotMoves>
  const page = renderLinked(baselineDocument(), read(), TODAY, function Screen(_, setDocument) {
    moves = usePotMoves(setDocument, 'groceries', 'find')
    return <><button onClick={() => moves.move(pot('bills'), 500, new Date())}>Linked</button><button onClick={() => moves.move(pot('emergency'), 500, new Date())}>Other</button></>
  })
  const before = page.saved
  fireEvent.click(screen.getByText('Linked'))
  expect(page.saved).toBe(before)
  fireEvent.click(screen.getByText('Other'))
  expect(page.saved.card!.potMoves).toMatchObject([{ from: pot('emergency'), pence: 500 }])
})

function Cover({ document, setDocument, say, done }: { document: Parameters<typeof useCoverStep>[0]['document']; setDocument: Parameters<typeof useCoverStep>[0]['setDocument']; say: (text: string) => void; done: () => void }) {
  const cover = useCoverStep({ document, setDocument, today: TODAY, say, onDone: done })
  useEffect(() => { cover.start({ potId: 'groceries', pence: 799, known: true }, 'Snacks', () => say('Snacks added')) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return cover.step ? <>{cover.step.body}{cover.step.footer}</> : null
}

it('has only Copy for money from a linked pot, and closes once the bank shows it', () => {
  const say = vi.fn(), done = vi.fn()
  const page = renderLinked(baselineDocument(), read(), TODAY, (document, setDocument) => <Cover document={document} setDocument={setDocument} say={say} done={done}/>)
  fireEvent.change(screen.getByRole('combobox', { name: 'Take it from' }), { target: { value: 'pot:emergency' } })
  expect(screen.getByRole('button', { name: 'I’ve moved £7.99' })).toBeInTheDocument()
  fireEvent.change(screen.getByRole('combobox', { name: 'Take it from' }), { target: { value: 'pot:bills' } })
  expect(screen.queryByRole('button', { name: /^I’ve moved/ })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Copy £7.99' })).toBeInTheDocument()
  const before = page.saved
  page.set({ data: read(bankPair('cover', 'bills', 'groceries', 799, AT)) })
  expect(done).toHaveBeenCalledTimes(1)
  expect(say).toHaveBeenCalledWith('Snacks added. Groceries is already covered.')
  expect(page.saved).toBe(before)
})
