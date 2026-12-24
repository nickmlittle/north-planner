import { HOUSEHOLD } from '../domain/personTransfers'
import type { SectionTarget } from '../domain/sectionsModel'
import type { NavigationState, SettingsSection } from './navigation'

/** A target the app opens: Home handles a renewal, a price going up and talking rows through itself. */
export type AppTarget = Exclude<SectionTarget, { view: 'renewal' } | { view: 'price-rise' } | { view: 'talk-through' }>

/** Where a target opens, and what rides in history state for the page to act on (the step, Upload…). */
export type TargetLocation = { to: Partial<NavigationState>; state: Record<string, unknown> }

/**
 * Every Home target as a place in the app, so a task lands on the step it names. Each carries
 * `northFromHome` so the page shows "← Home".
 */
export function targetLocation(target: AppTarget): TargetLocation {
  const state: Record<string, unknown> = { northFromHome: true }
  if ('flow' in target) {
    if (target.flow === 'payday') return { to: { view: 'flow', flow: 'payday', month: target.month, person: target.person ?? null }, state }
    // The joint pot moves are the household's, so they take the person's place in the link.
    if (target.flow === 'transfers') return { to: { view: 'flow', flow: 'transfers', month: target.month, person: target.joint ? HOUSEHOLD : target.person ?? null }, state }
    if (target.flow === 'update') return { to: { view: 'flow', flow: 'update', person: null }, state: { ...state, ...target.account ? { northUpdate: target.account } : {} } }
    if (target.flow === 'setup') return { to: { view: 'flow', flow: 'setup', person: null }, state: { ...state, ...target.approve ? { northSetup: { approve: target.approve } } : {} } }
    return { to: { view: 'flow', flow: 'check', person: target.person ?? null }, state: { ...state, ...target.pot ? { northCheckPot: target.pot } : {} } }
  }
  switch (target.view) {
    case 'review': return { to: { view: 'flow', flow: 'sort', person: null }, state: { ...state, northStep: target.step, ...target.bringIn ? { northBringIn: true } : {} } }
    case 'move': return { to: { view: 'flow', flow: 'moves', person: null }, state }
    case 'questions': return { to: { view: 'flow', flow: 'questions', person: target.person }, state: { ...state, northStep: 'questions' } }
    case 'explain': return { to: { view: 'flow', flow: 'explain', person: null }, state }
    case 'bill': return { to: { view: 'flow', flow: 'pay', statement: target.key || null }, state: { ...state, ...target.step ? { northStep: target.step } : {} } }
    case 'spending':
      return { to: { view: 'spending', section: null, pot: target.pot ?? null, ...target.month ? { month: target.month } : {} }, state }
    case 'plan': return { to: { view: 'plan', month: target.month, planDestination: null }, state: { ...state, ...target.income ? { northEditIncome: true } : {}, ...target.editItemId ? { northEditItem: target.editItemId } : {}, ...target.reviewPersonId ? { northReviewPerson: target.reviewPersonId } : {} } }
    case 'settings': return { to: { view: 'settings', section: target.section as SettingsSection }, state }
  }
}
