// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { PlanAnswer } from './PlanAnswer'

afterEach(cleanup)

/** The baseline is £1,141.87 more than its pay; January's first pay lands Thu 24 Dec. */
const seed = (payScale = 1) => {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  for (const source of document.budget.incomeSources) source.baseAmountPence *= payScale
  return document
}
const show = (today: string, payScale?: number) => {
  const onAdd = vi.fn(), onFind = vi.fn()
  const view = render(<PlanAnswer document={seed(payScale)} month="2027-01" today={today} person="both" mobile onItems={vi.fn()} onAdd={onAdd} onFind={onFind}/>)
  return { ...view, onAdd, onFind, line: () => view.container.querySelector('.plan-answer-exception') }
}

it('asks to make an over month fit only in the 7 days before its first pay lands', () => {
  expect(show('2026-12-16').line()).toBeNull()
  const { line, onFind } = show('2026-12-17')
  expect(line()).toHaveTextContent('Make January fit before Thu 24 Dec · Find £1,141.87')
  fireEvent.click(screen.getByRole('button', { name: 'Find £1,141.87' }))
  expect(onFind).toHaveBeenCalledWith(114187)
})

it('asks about anything new in payday week when the month fits', () => {
  const { onAdd, line } = show('2026-12-17', 2)
  expect(line()).toHaveTextContent('Anything new or one-off for January?')
  fireEvent.click(screen.getByRole('button', { name: 'Add it' }))
  expect(onAdd).toHaveBeenCalled()
})

it('has no exception line outside payday week when the month fits', () => {
  expect(show('2026-12-08', 2).line()).toBeNull()
})
