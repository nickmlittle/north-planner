import type { SectionTarget } from '../domain/sectionsModel'
import type { NavigationState, SettingsSection } from './navigation'

/** A target the app opens: Home handles a renewal and talking rows through itself. */
export type AppTarget = Exclude<SectionTarget, { view: 'renewal' } | { view: 'talk-through' }>

/** Where a target opens, and what rides in history state for the page to act on (the step, Bring in, a summary…). */
export type TargetLocation = { to: Partial<NavigationState>; state: Record<string, unknown> }

/**
 * Every Home target as a place in the app (sections plan §2.6, K12), so a task lands on the step it names. Each carries
 * `northFromHome` so the page shows "← Home".
 */
export function targetLocation(target: AppTarget): TargetLocation {
  const state: Record<string, unknown> = { northFromHome: true }
  if ('flow' in target) {
    if (target.flow === 'payday') return { to: { view: 'flow', flow: 'payday', month: target.month, person: target.person ?? null }, state }
    if (target.flow === 'close') return { to: { view: 'flow', flow: 'close', month: target.month, person: null }, state }
    return { to: { view: 'flow', flow: 'check', person: target.person ?? null }, state: { ...state, ...target.pot ? { northCheckPot: target.pot } : {} } }
  }
  switch (target.view) {
    case 'review': return { to: { view: 'flow', flow: 'sort', person: null }, state: { ...state, northStep: target.step, ...target.bringIn ? { northBringIn: true } : {} } }
    case 'move': return { to: { view: 'flow', flow: 'sort', person: null }, state: { ...state, northStep: 'move' } }
    case 'questions': return { to: { view: 'flow', flow: 'sort', person: target.person }, state: { ...state, northStep: 'questions' } }
    case 'bill': return { to: { view: 'spending', section: 'statements', statement: target.key }, state: { ...state, ...target.step ? { northStep: target.step } : {} } }
    case 'spending':
      if (target.section === 'amex') return { to: { view: 'spending', section: 'amex' }, state }
      return { to: { view: 'spending', section: null, pot: target.pot ?? null, ...target.month ? { month: target.month } : {} }, state: { ...state, ...target.summary ? { northMonthSummary: true } : {} } }
    case 'trends': return { to: { view: 'spending', section: 'trends', pot: target.pot ?? null }, state }
    case 'plan': return { to: { view: 'plan', section: target.tryIt ? 'try-it' : null, month: target.month, planDestination: null }, state: { ...state, ...target.tryIt?.want !== undefined ? { northTryItWant: target.tryIt.want } : {}, ...target.income ? { northEditIncome: true } : {}, ...target.editItemId ? { northEditItem: target.editItemId } : {}, ...target.reviewPersonId ? { northReviewPerson: target.reviewPersonId } : {} } }
    case 'settings': return { to: { view: 'settings', section: target.section as SettingsSection }, state }
  }
}
