// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { PlanAnswer } from './PlanAnswer'

afterEach(cleanup)

/** The baseline is £1,141.87 more than its pay. */
const show = (props: Partial<Parameters<typeof PlanAnswer>[0]> = {}, payScale = 1) => {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  for (const source of document.budget.incomeSources) source.baseAmountPence *= payScale
  const calls = { onItems: vi.fn(), onIncome: vi.fn(), onNow: vi.fn() }
  render(<PlanAnswer document={document} month="2027-01" today="2027-01-08" past={false} person="both" mobile={false} headed figures {...calls} {...props}/>)
  return calls
}

it('says what the plan leaves this month', () => {
  show()
  expect(screen.getByRole('heading', { name: 'Household plan' })).toBeVisible()
  expect(screen.getByText('£1,141.87 over this month')).toHaveClass('status--attention')
  cleanup()
  show({}, 2)
  expect(screen.getByText(/^£[\d,.]+ to spare this month$/)).toBeVisible()
})

it('an earlier month is named, with the way back and nothing to change', () => {
  const { onNow } = show({ today: '2027-03-08', past: true })
  expect(screen.getByRole('heading', { name: 'Household plan in January' })).toBeVisible()
  expect(screen.getByText('£1,141.87 over')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Change' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Back to now' }))
  expect(onNow).toHaveBeenCalled()
})
