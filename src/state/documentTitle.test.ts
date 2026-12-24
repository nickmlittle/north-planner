import { expect, it } from 'vitest'
import { newBudgetDocument } from '../domain/budgetDocument'
import { documentTitle } from './documentTitle'
import { parseNavigation } from './navigation'

const document = newBudgetDocument()
document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' } as never]
const title = (search: string) => documentTitle(parseNavigation(search), document, true, '2026-12')

it('names the screen, and the month where the screen follows it', () => {
  expect(title('?view=home&month=2026-11')).toBe('Home · North')
  expect(title('?view=spending&month=2026-11')).toBe('Spending · November 2026 · North')
  expect(title('?view=plan&month=2026-11')).toBe('Plan · November 2026 · North')
  expect(title('?view=plan&month=2027-03')).toBe('Plan · North')
  expect(title('?view=spending&month=2026-11&section=transactions')).toBe('Spending · November 2026 · North')
  expect(title('?view=flow&flow=pay')).toBe('Pay · North')
  expect(title('?view=flow&flow=sort')).toBe('Sort · North')
  expect(title('?view=flow&flow=payday&month=2027-01')).toBe('Payday · January · North')
  expect(title('?view=flow&flow=transfers&month=2027-01')).toBe('Do my transfers · North')
  expect(title('?view=flow&flow=update')).toBe('Update · North')
  expect(title('?view=flow&flow=setup')).toBe('Connect a bank · North')
  expect(title('?view=flow&flow=transfers&month=2027-01&person=household')).toBe('Joint pot moves · North')
  expect(title('?view=flow&flow=check')).toBe('Check pots · North')
  expect(title('?view=flow&flow=questions')).toBe('Your questions · North')
  expect(title('?view=flow&flow=explain')).toBe('Moves to explain · North')
  expect(title('?view=settings&section=cards')).toBe('Settings · North')
})

it('names a pot and a bill by themselves', () => {
  expect(title('?view=spending&month=2026-11&pot=groceries')).toBe('Groceries · November 2026 · North')
  expect(title('?view=flow&flow=pay&statement=amex%3A2026-10-24')).toBe('October bill · North')
  expect(documentTitle(parseNavigation('?view=plan'), document, false)).toBe('Set up · North')
})
