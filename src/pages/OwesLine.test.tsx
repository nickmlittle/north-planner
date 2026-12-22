// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Owes } from '../domain/owes'
import { OwesLine } from './OwesLine'

afterEach(cleanup)
const nothing: Owes = { sendPence: 0, backPence: 0, accountId: 'joint', unsorted: 0, soFar: false, card: 'Amex' }
const show = (owes: Partial<Owes>, name?: string) => {
  const onMoves = vi.fn()
  const { container } = render(<OwesLine owes={{ ...nothing, ...owes }} name={name} account="Monzo Joint" onMoves={onMoves}/>)
  return { onMoves, line: container.querySelector('.home-owes')!, icons: [...container.querySelectorAll('svg')].map(icon => /lucide-(chevron-right|clock|check)/.exec(icon.getAttribute('class')!)?.[1]) }
}

it.each([
  ['you', undefined, { sendPence: 21240 }, '£212.40 to send to Monzo Joint for your Amex spending'],
  ['Ben', 'Ben', { sendPence: 21240 }, '£212.40 to send to Monzo Joint for Ben’s Amex spending'],
  ['whole pounds', undefined, { sendPence: 21200 }, '£212 to send to Monzo Joint for your Amex spending'],
  ['both ways', undefined, { sendPence: 21240, backPence: 1250, unsorted: 4, soFar: true }, '£212.40 to send to Monzo Joint for your Amex spending'],
  ['back to you', undefined, { backPence: 1250 }, '£12.50 to come back to you from Monzo Joint'],
  ['back to Ben', 'Ben', { backPence: 1250, unsorted: 4, soFar: true }, '£12.50 to come back to Ben from Monzo Joint'],
])('opens Moves from an amount: %s', (_, name, owes, text) => {
  const { onMoves, icons } = show(owes, name)
  fireEvent.click(screen.getByRole('button', { name: text }))
  expect(onMoves).toHaveBeenCalledOnce()
  expect(icons).toEqual(['clock', 'chevron-right'])
})

it.each([
  ['rows to sort', undefined, { unsorted: 4, soFar: true }, 'Nothing needed so far 4 Amex rows are still to be sorted', 'clock'],
  ['one row to sort', 'Ben', { unsorted: 1, soFar: true }, 'Nothing needed so far 1 Amex row is still to be sorted', 'clock'],
  ['spending missing', undefined, { soFar: true }, 'Nothing needed so far', 'clock'],
  ['nothing, you', undefined, {}, 'Nothing needed from you for Amex spending', 'check'],
  ['nothing, Ben', 'Ben', {}, 'Nothing needed from Ben for Amex spending', 'check'],
])('only says so with nothing to move: %s', (_, name, owes, text, icon) => {
  const { line, icons } = show(owes, name)
  expect(line.textContent).toBe(text)
  expect(screen.queryByRole('button')).toBeNull()
  expect(icons).toEqual([icon])
})

it('uses the card’s name', () => {
  expect(show({ card: 'Barclaycard' }).line).toHaveTextContent('Nothing needed from you for Barclaycard spending')
})
