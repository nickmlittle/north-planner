// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { PlanScreen } from './PlanScreen'
import { desktop, expandAll, phone } from './PlanScreen.testkit'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear() })

it.each([['a phone', phone], ['a wide screen', desktop]])('an opened budget is unchanged: looking round Plan on %s writes nothing', (_, layout) => {
  layout()
  const text = readFileSync('docs/fixtures/plan-dated-items.json', 'utf8'), start = decodeBudgetDocument(JSON.parse(text))!, before = JSON.stringify(start)
  let latest: BudgetDocument = start
  const Live = () => {
    const [document, setDocument] = useState(start)
    return <PlanScreen document={document} setDocument={next => setDocument(current => latest = typeof next === 'function' ? next(current) : next)} today="2027-01-08" onMonthChange={() => {}}/>
  }
  render(<Live/>)
  expandAll()
  fireEvent.click(document.querySelector<HTMLElement>('.plan-item-name, .item__name button, [data-item-name]') ?? screen.getAllByRole('button', { name: /^Rent$/ })[0]!)
  fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: /^(Cancel|Close)$/ })[0]!)
  fireEvent.change(screen.getByLabelText('Find or add an item'), { target: { value: 'rent' } })
  fireEvent.change(screen.getByLabelText('Find or add an item'), { target: { value: '' } })
  expect(JSON.stringify(latest)).toBe(before)
  expect(JSON.stringify(start)).toBe(before)
  expect(before).toBe(JSON.stringify(JSON.parse(text)))
})
