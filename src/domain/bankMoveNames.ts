/** What someone said a bank move was. `planned` names the payday step or card statement it paid. */
export type MoveAnswer =
  | { kind: 'outside' } | { kind: 'ask' } | { kind: 'refund-back' } | { kind: 'extra-out' } | { kind: 'untracked-pot' } | { kind: 'spent' }
  | { kind: 'between-pots'; otherPotId: string } | { kind: 'from-carry-over' } | { kind: 'other' }
  | { kind: 'planned'; month: string; stepKey: string } | { kind: 'planned'; statementKey: string }
