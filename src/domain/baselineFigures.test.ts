import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { decodeBudgetDocument } from './budgetDocument'
import { householdState } from './householdState'
import { potChecks } from './potChecks'

it('pins the baseline household figures on 9 December 2026', () => {
  const raw = JSON.parse(readFileSync(new URL('../../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8'))
  const document = decodeBudgetDocument(raw)
  if (!document) throw new Error('Invalid baseline household fixture')

  const today = '2026-12-09'
  const state = householdState(document, today, 'both')
  const { fits, spare, over, perPerson } = state.plan

  expect({
    pots: state.pots.map(({ potId, kind, answer, tone, weekly, monzo }) => ({
      potId, kind, answer, tone, weekly, monzo: monzo && { expected: monzo.expected },
    })),
    plan: { fits, spare, over, perPerson },
    payday: state.payday.people.map(({ person, steps }) => ({
      person,
      steps: steps.map(({ id, amount }) => ({ id, amount })),
    })),
    amex: state.amex && { status: state.amex.status, bills: state.amex.bills },
    potChecks: potChecks(document, state.pots, today).accounts.flatMap(({ rows }) =>
      rows.map(({ key, north }) => ({ key, north }))),
  }).toMatchSnapshot()
})
