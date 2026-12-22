# Dated items

**Status:** approved · 22 December 2026 · branch `dated-items` · step 1 of 4 towards [Plan, kept up to date](../../design/design-system.md#plan-kept-up-to-date)

Figures and names here are synthetic.

## Why

The budget saves a full copy of every item for each month that changes. An edit therefore stops at the next month that has a copy, whichever item that copy was made for. Film club has a price change saved for June; in January energy goes up to £165; in June energy is £148 again. The same thing makes an added item disappear in June and a removed one come back.

The owner wants quick edits and additions that hold, on one plan that is always current. The later steps (the new Plan, a reminder before an intro price goes up, and one day a view of how the plan's allocation changed over time) all need an item to know its own dates.

## Goals

- Each item is held once, with a start, an optional end and dated changes.
- A change to one detail runs until that same detail of that same item next changes.
- For every month, a converted budget gives the same items, amounts, split and totals as before.
- Old tabs and unsaved drafts can't write the old format over the new one, and nobody is locked out during the update.
- There is a way back that keeps later edits.
- Item ids, tick keys, payment records and deep links are unchanged.

## Not in this step

- The new Plan, Add, cover step, phone layout and price reminder.
- A view of past plans or of allocation over time. Past months stay readable, which is what it needs.
- Recording when a change was typed. North knows what applied in October, not what October's plan said about June at the time. Correcting October later changes how October looks.
- Pausing an item. The format can hold a gap, so it can be added without another conversion.
- Database tables for items. The budget stays one JSON document.

It fails if any past figure moves, or if someone has to know about formats to use North.

## Decided with the owner

1. **Each change holds only what changed.** June's price rise doesn't undo January's pot move.
2. **Removing an item ends it from that month on.** Its later changes, and any later return, go too. Earlier months keep it. The confirmation says so, and names later changes it removes.
3. **"Go back to the … budget" is taken out.** The owner won't revert a plan. What matters is seeing what it was.
4. **A new document format, converted by the app when it opens a budget.**

## Approaches considered

| | Trade-off |
| --- | --- |
| **New format, converted in the app (chosen)** | One tested conversion for browser, account and shared budgets. Needs a database update first and a careful release. |
| New format, converted once in the database | Everyone moves at a chosen moment, but the conversion is written twice, and browser-only budgets still need the app's. |
| Keep monthly copies, and carry each edit forward | The cheapest fix, with no conversion. Items are still stored many times, and "next change" has to be worked out by comparing copies, under every later step. |

## Data shape

The document becomes `version: 4`. In `budget`, `items` replaces `snapshots` and `importedBaseline`. Everything else in the document is unchanged.

```jsonc
"items": [
  {
    "id": "film-club",
    "spans": [
      {
        "from": "2026-10",          // absent: it has always applied (was importedBaseline)
        // "to": "2027-09",         // the last month it applies; absent: no end
        "starts": {
          "name": "Film club",
          "categoryId": "fun",
          "destination": { "kind": "pot", "potId": "subscriptions" },
          "price": { "entryAmountPence": 299, "frequency": "monthly" },
          "split": { "funding": "equal" }
        },
        "changes": {
          "2027-01": { "destination": { "kind": "pot", "potId": "days-out" } },
          "2027-06": { "price": { "entryAmountPence": 899, "frequency": "monthly" } }
        }
      }
    ]
  }
]
```

- **Six details,** each changed as a whole: `name`, `categoryId`, `destination`, `price` (amount and frequency), `split` (`funding`, `singleFunderId`, `customShares`, `contributions`) and `bill`. In a change, `bill: null` means it stops being a bill.
- **More than one span** only when an item was missing for a while and came back.
- **The monthly amount isn't stored.** `amountPence` is worked out from the price, as the validator already requires, so the two can't disagree.
- **Linked details.** Fixed amounts must add up to the price, and a yearly bill needs a renewal month. So a change to the price or split that leaves a fixed split stores both, and a change of frequency stores the bill too. When an earlier edit would leave a later change invalid, that later month keeps the split or bill it had before the edit.

**A valid v4 budget** has unique item ids and at least one span for each item. Spans are in order and don't overlap. Only the first can lack `from`, and only the last can lack `to`. Each change falls after its span starts and by its end, and has at least one detail. The item as it stands at the start and at every change passes today's item rules. A document with `snapshots` or `importedBaseline` in it isn't valid v4.

## Reading and editing

`resolveBudget(budget, month)` keeps its name and returns the same `BudgetItem` list, so Home, Spending, Payday and the money calculations don't change. `updateBudgetAtMonth` keeps its signature: it runs the change on that month's list, compares each item before and after, and records only the details that differ.

| Edit in month M | Result |
| --- | --- |
| Change a detail | Recorded at M; runs until that detail's next change |
| Set it back to what the month before had | M's change for that detail is removed |
| Set it to the same value as a later change | The later change is kept, so correcting a mistyped price can't lose a planned one |
| Add an item | Starts at M, no end |
| Remove an item | Its span ends the month before M; later changes and spans go. If it started at M, it goes entirely |
| Edit or add "Until" a month | The edited details apply through that month, over any changes to them in between, then return to what they were. Other details are untouched |

- **Edit wording.** "Changes apply: January–May" comes from the edited item's own next change, not from another item's. An addition or removal says "From January". It must be true for the edit being shown.
- **Month marks and "Plan carried over from …"** use months where something starts, ends or changes. A month saved with no differences loses its mark, because nothing changes there.
- **New price after a payment** (`updateBillPrice`) follows the same rule and stops at that bill's next price change. Today it overwrites later ones, because without that the price would have fallen back.
- **Undoing a renewal answer** puts back that item's dates as they were, unless the item has changed since; then it restores only the renewal month's values.
- **Settings** counts an item once when it says what still uses a pot, not once per monthly copy. An item that has ended still counts, as it does now.
- **A budget with only empty saved months** opens as not started. It has no items or figures to lose.

## Conversion

One pure function, v3 to v4:

1. List the v3 boundaries in order: the imported baseline if there is one, then each saved month.
2. For each item id, go through them. Present after absent starts a span; absent after present ends one; a detail that differs from the boundary before becomes a change. Months that repeat the one before add nothing.
3. Items keep their order. Where two months order the same items differently, the latest month's order wins. No figure depends on order, and a test holds that.
4. An item replaced by a new one with the same name stays two items with two ids, so ticks and payments still match.
5. **It checks itself.** It resolves every boundary, and a month before the first and after the last, in both formats, and compares them. If any item, amount or detail differs, the conversion is refused, the saved budget is left alone, and North shows its existing "could not be read, original preserved" message.

Unknown fields on an item, from versions older than the current contract, are not carried over. The `imported` flag goes too: it only ever changed a label. Before release I'll list the field names in the practice copy to confirm nothing real is dropped.

**The conversion can't undo past cases of the bug.** If energy went back to £148 in June because of it, that is what June shows today, and it looks the same as a deliberate change. It becomes energy's own June change. I can list changes that return to an earlier value, from the practice copy, for the owner to check in the app.

**When it happens.** Opening a v3 budget converts it in memory only. The first edit saves v4.

## Old tabs, drafts and the update

| Where the budget is | What protects it |
| --- | --- |
| Shared household | A save must match the current revision. An old tab can't read v4, so its next edit conflicts and is kept as a draft; after a reload the new app converts the draft and offers it for review. |
| Per-user account | The same revision check. The old app stops with "could not be read" and doesn't save. |
| Browser only | v4 saves under a new key, `north.budget.v4`. An old tab goes on writing `north.budget.v3`, which the new app stops reading once v4 exists. **Limit:** edits made in an old tab after that are not merged. |

- **A second lock in the database.** A trigger on `household_budgets` and `budgets` refuses v3 over v4, unless the way back below allows it. While a budget is still v3, old and new apps can both save it.
- **Drafts convert when read.** Per-user pending drafts get a v4 key, and a v3 one is still read. If both exist, v4 is used and the v3 one is copied to the recovery key before it is cleared.
- **An unresolved save is sent again exactly as it was,** still v3, because its receipt is matched on the original JSON. Everything else about that draft is converted, and comparisons are made after converting.
- **The retained previous version** may be v3 while the current one is v4. The app reads both.

### Database update

One new migration:

- `validate_household_budget_document` accepts v3 exactly as now, and v4 by the rules above. The per-item check is reused on each composed item.
- `confirm_household_adult_link` accepts version 4 as well as 3. It refuses anything but 3 today, which would have blocked linking an adult.
- The trigger keeps the original: when a row first goes from v3 to v4, its v3 document and revision are copied to a private table and never overwritten. The shared budget's own "previous version" isn't enough, because it is gone after two saves.
- An owner-only function for the way back.

Backfill, cutover and reopening use the same validator, so they work with either format.

### Order of release

1. Finish and test everything on the local stack, including an old client against the new database.
2. Check the conversion on the practice copy. **Ask first** if a new copy is needed.
3. **Ask, then** apply the migration to production. The published app carries on as before.
4. **Ask, then** merge, which publishes the app. Auto-merge stays off until step 3 is confirmed, because an app published first would have every save refused.
5. Each person checks for unsaved changes and reloads North. The next edit saves the new format.

Whether the live budget is already shared or still per-user doesn't change this order. I'll ask before looking.

## Way back

- **Nothing edited since:** the original v3 document is in the private table, or under `north.budget.v3` in a browser.
- **Edits since:** a tested v4 to v3 function writes a full copy for every month where something changes. It gives the same figures for every month and keeps later edits.

Steps, each needing approval: both people close North; run the export on the current document; the owner-only function checks it as v3, checks the revision, and saves it at a higher one; publish the previous app. The database update stays, because it still accepts v3. This is rehearsed on the local stack before release.

## Code this touches

- **Domain:** `monthlyBudget`, `budgetDocument`, `mainBalance`, `potRemoval`, `recurringBills` (cards in use, undo), `homeFocus`, `budgetItemDrafts`, `billPayments`, `budgetImpact`, `potSum`. A new module holds the conversion both ways.
- **State:** `useBudgetDocument`, `useCloudBudget`, `householdBudgetApi`, `householdBudgetDraft`, `useSharedHouseholdBudget`.
- **Screens:** the edit wording in `BudgetItemEditor`, `PlanTable`, `PlanPage` and `RenewalSheet`; the removed button in `PlanScreen`, `MonthHeading` and `useMonthBudget`; `draftChanges`.
- **Fixtures and docs:** test builders, the baseline fixture script, the validation corpus, and the README's Plan, storage and rollout sections. A v3 fixture stays, for the conversion tests.

## How it's proved

- **The bug:** energy and Film club, written first through `updateBudgetAtMonth` and `resolveBudget`. It fails before and passes after. Added and removed items get the same test, as does a pot move before a price change.
- **Conversion:** the fixtures and generated v3 budgets, compared month by month on items, details, allocations and totals. The generator covers an item missing then back, a replacement with the same name, an imported baseline with and without saved months, empty months, conflicting order, fixed splits, yearly bills, changes of frequency, and changes decades ahead. The seed is printed on failure.
- **Edits:** generated edits always leave a valid document, never change an earlier month, and never change another item.
- **Way back:** v3 to v4 to v3 gives the same months, and so does v4 with later edits.
- **Old clients:** the old save sequence against a v4 budget is refused in each store; old drafts and unresolved saves are recovered.
- **Database:** decoder and database agree on a v4 corpus as well as v3; the trigger, the kept original, adult linking, cutover and way back have pgTAP tests; the race suite covers two clients saving during the change of format.
- **Existing behaviour:** `npm run check` and the database suites pass. Baseline figures don't change. Plan, Home, Spending and Payday are compared before and after in the browser at 1440×900, 2000 wide and 375×812.

## Left to the builder

Function names, how the generator is written, the private table's name and columns, and the split into commits.
