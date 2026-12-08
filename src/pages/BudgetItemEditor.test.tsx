// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { commitItemBatch, type BudgetItemBatch } from '../domain/budgetItemDrafts'
import { resolveBudget } from '../domain/monthlyBudget'
import { formatEditScope } from '../formatting/month'
import { planExample } from '../test/planExample'
import { BudgetItemEditor } from './BudgetItemEditor'

afterEach(() => { cleanup(); window.localStorage.clear() })

it('ends a change after the chosen month (sections D1)', () => {
  const document = planExample()
  const item = resolveBudget(document.budget, '2027-02').items.find(row => row.id === 'groceries')!
  const onSave = vi.fn((batch: BudgetItemBatch) => { void batch; return undefined })
  render(<BudgetItemEditor document={document} month="2027-02" item={item} onSave={onSave} onClose={vi.fn()}/>)
  fireEvent.change(screen.getByLabelText('Until'), { target: { value: '2027-07' } })
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '3000.00' } })
  expect(screen.getByText(`Changes apply: ${formatEditScope({ fromMonth: '2027-02', throughMonth: '2027-07' })}. Then back as before.`)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Save item' }))

  const batch = onSave.mock.calls[0]![0]
  expect(batch.until).toBe('2027-07')
  const result = commitItemBatch(document, '2027-02', batch)
  if (!('document' in result)) throw new Error('not saved')
  const groceries = (month: string) => resolveBudget(result.document.budget, month).items.find(row => row.id === 'groceries')!.amountPence
  expect([groceries('2027-02'), groceries('2027-08')]).toEqual([300000, 311500])
  expect(commitItemBatch(document, '2027-02', { ...batch, until: '2027-01' })).toEqual({ error: { field: 'until', message: 'Choose a month from February on.' } })
})
