# Archived pots

Status: proposed. Three questions are open (see the end).

## Problem

Pots that are no longer used stay in every pot list, so they keep appearing as options in Plan, Spending sorting, payday moves, Check pots and Home. A pot that is still in the list can be chosen by mistake, and a duplicate pot can cause money to be counted in two places. Deleting a pot is only possible when nothing refers to it, and most pots with history can never be deleted.

Monzo handles this by archiving pots rather than deleting them. Archiving keeps the record, and the pot disappears from day-to-day use. North should do the same, with one difference: archiving in North moves no money and changes no figures.

## Proposed behaviour

**Archiving a pot**

- The pot gets an `archived` flag. Nothing else in the pot changes.
- It is hidden from every place a pot can be chosen or listed: Plan destinations, Spending sorting and sort rules, payday moves, Check pots, Home, and the pot pickers.
- It is shown under an **Archived** heading in Settings → Accounts & pots, where it can be restored.
- Past months keep showing what happened, so closed-month totals, ticks and historic plan snapshots are unchanged.

**What blocks archiving**

- Any plan line, sort rule or saved scenario that refers to the pot in the current or a future month. The app lists what is blocking it, in the same way the delete check does now. Past months don't block archiving.
- A pot flagged as its account's main balance. The flag must be moved to another pot first.

**Deleting**

- Delete stays available only when the pot has no references and no history, which is the current check.
- A pot with history is archived instead, not deleted.

**Merging**

- Merging is a separate action for duplicates, such as an old Going out pot and its replacement. It moves references and history into another pot in the same account. It is not part of archiving.

## What changes in the code

- `BudgetPot` gets an optional `archived?: true`. Documents without the flag stay valid, so no version bump is needed.
- One domain helper returns the visible pots, and every picker and list uses it, rather than filtering in each screen. This keeps the rule in one place.
- Archive and restore are domain functions, with the blocking check reusing the reference list behind the delete check.
- Settings gets an Archived section and the archive and restore actions.
- Tests cover: hidden from each picker, still counted in past months, blocked by future references, blocked for a main-balance pot, restore, and documents without the flag.

## Open questions

1. Should future plan lines block archiving, or only the current month and later? The proposal blocks both current and later months.
2. Should an archived pot's history keep showing in past months' figures? The proposal says yes.
3. Should a main-balance pot be blocked from archiving? The proposal says yes, until another pot is flagged.
