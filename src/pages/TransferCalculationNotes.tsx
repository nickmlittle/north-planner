/** Payday ⋯ › How funding is worked out: the rules behind the payday amounts (docs/transfer-calculation-rules.md), briefly. */
export function TransferCalculationNotes() {
  return <div className="transfer-calculation-notes">
    <p>Each item’s monthly amount is split between you by its funding rule: in proportion to salary, equally, by custom shares, fixed amounts, or one person. Other income adds to Available but doesn’t change the split.</p>
    <p>Funding an account is your share of everything paid from it, including its pots. Each pot’s Move then takes that money on from the account, so it isn’t counted twice.</p>
    <p>Amounts are worked out to the penny for each item, then added up by account and person.</p>
    <p>Money already in an account may not need transferring, and automatic payments aren’t recorded. Ticks record what you say you did.</p>
  </div>
}
