# Intro price reminder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. The owner asked for no subagents.

**Goal:** Home reminds the household before a rise they asked about, with the date to cancel by, and asks once.

**Architecture:** One pure domain file finds rises in the dated prices, decides which are in view and applies an answer. The item form saves the tick through `commitItemBatch`. Home shows a `price-rise` task and a sheet, both shaped like the renewal's.

**Tech Stack:** TypeScript, React 19, Vitest, Testing Library.

**Spec:** [2026-12-22-intro-price-reminder-design.md](../specs/2026-12-22-intro-price-reminder-design.md)

## Global Constraints

- `priceReminders` is optional and at the top level; version stays 4; no migration. A budget with nothing ticked is saved byte for byte as before.
- Money and date rules stay in `src/domain`. Yearly renewals don't change.
- In view from 14 days before cancel-by to 28 days after the rise. Monthly items only.
- Match the drawings. Synthetic data only (Ada and Ben).

## Review Focus

- A first payment on the 29th to 31st: the cancel-by date is never after the real payment. (Task 1, form in Task 2)
- A cancel-by date typed inside the month of a rise whose day North doesn't know: it isn't called "went up" before that date. (Task 1)
- The date field cleared or half typed: it says so, and doesn't snap back. (Task 2)
- An item changed by the other adult between the answer and Undo: Undo does nothing. (Task 1)
- An item removed, stopped or made yearly after it was ticked: no reminder, no crash. (Task 1)

### Task 1: The rules

**Files:** create `src/domain/priceReminders.ts` and its test; modify `src/domain/budgetDocument.ts`, `scripts/household-validation-corpus.mjs`.

**Produces:**
- `PriceReminder = { cancelBy?: { rise: string; date: string }; answered?: { rise: string; at: string } }`, `PriceReminders = Record<string, PriceReminder>`
- `readPriceReminders(value: unknown): PriceReminders | undefined`, which drops bad entries
- `dayBeforePayment(rise: string, day?: BillDay): string`
- `priceRisesInView(document, today): PriceRiseInView[]` with `{ item, rise, date, dayKnown, wasPence, pence, cancelBy, late }`
- `answerPriceRise(document, itemId, rise, answer: 'keep' | 'cancelled', today, now?)`, `cancelledFrom(document, itemId, rise, today)`, `undoPriceRiseAnswer(press, itemId)`, `setPriceReminder(document, itemId, reminder | undefined)`

- [ ] Failing tests for each rule in the spec and the Review Focus lines, then the code, then commit.

### Task 2: The tick on the item form

**Files:** modify `src/domain/budgetItemDrafts.ts` (`BudgetItemBatch.remind?: { cancelBy?: PriceReminder['cancelBy'] } | null`: absent leaves it, null removes it), `src/pages/BudgetItemEditor.tsx`, and their tests.

- [ ] Failing tests: hidden without a rise and for a yearly item; ticked for a new item, unticked for an existing one; 13/06/2027 for a payment on the 14th; a moved rise works it out again; a cleared date gives "Choose a date."; unticking removes it. Then the code, then commit.

### Task 3: Home

**Files:** create `src/pages/PriceRiseSheet.tsx`; modify `householdState.ts`, `ownership.ts`, `sectionsModel.ts`, `targets.ts`, `HomeTasks.tsx`, `HomeNext.tsx`, `Home.tsx`, `Home.css`, `draftChanges.ts`, and their tests.

- [ ] Failing tests: the task's words in all four forms; its side; Keep it in place with Undo; the sheet's two answers; Edit the item; a yearly bill gives one task. Then the code, then commit.

### Task 4: Drawings, rules and checks

- [ ] `design-system.md`, both READMEs, drawings as built. Browser checks at 375×812, 1440×900 and 2000 wide. Refresh test timings if slow tests were added. `npm run check`, and the database checks if they run here. Screens to the owner before a pull request.
