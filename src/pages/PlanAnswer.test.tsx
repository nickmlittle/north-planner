// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { PlanAnswer } from './PlanAnswer'
import { PlanRest } from './PlanRest'

afterEach(cleanup)

/** The baseline is £1,141.87 more than its pay; January's first pay lands Thursday 24 December. */
const seed = (payScale = 1) => {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  for (const source of document.budget.incomeSources) source.baseAmountPence *= payScale
  return document
}
const show = (today: string, payScale?: number) => {
  const onAdd = vi.fn(), document = seed(payScale)
  render(<><PlanAnswer document={document} month="2027-01" today={today} person="both" mobile heading={<h2 id="plan-month">January</h2>} figures onItems={vi.fn()} onIncome={vi.fn()}/><PlanRest document={document} month="2027-01" today={today} onAdd={onAdd}/></>)
  return { onAdd }
}

it('asks to make an over month fit only in the 7 days before its first pay lands', () => {
  show('2026-12-16')
  expect(screen.queryByText(/^Make January fit/)).not.toBeInTheDocument()
  cleanup()
  show('2026-12-17')
  expect(screen.getByText('Make January fit before Thursday 24 December.')).toBeVisible()
})

it('asks about anything new in payday week when the month fits', () => {
  const { onAdd } = show('2026-12-17', 2)
  fireEvent.click(screen.getByRole('button', { name: /^Anything new or one-off\?/ }))
  expect(onAdd).toHaveBeenCalled()
})

it('says neither outside payday week when the month fits', () => {
  show('2026-12-08', 2)
  expect(screen.queryByText(/^Make January fit/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Anything new/ })).not.toBeInTheDocument()
})
