import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Keeps on-screen copy to the four-word vocabulary from UX review §6.10:
// Available (income), Planned (items and the balance: "£X over / £X left"),
// Funding (what each person pays into an account) and Move (account to pot).
// It reads the prose in string literals and JSX text, not identifiers or class names.
const sourceFiles = (dir: string): string[] => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? sourceFiles(`${dir}${entry.name}/`)
    : /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [`${dir}${entry.name}`] : [])
const files = [...sourceFiles('./pages/'), ...sourceFiles('./components/'), './domain/budgetItemDrafts.ts']

/** Prose only: literals with a space in them and JSX text, with hyphenated class names removed. */
function prose(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const literals = [...code.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g)].map(match => match[1] ?? match[2] ?? match[3] ?? '')
  const jsxText = [...code.matchAll(/>([^<>{}]+)</g)].map(match => match[1]!).filter(text => !/[;=[\]]|\?\?|\breturn\b/.test(text))
  return [...literals.filter(text => /\s/.test(text.trim())), ...jsxText]
    // An interpolation's code is not prose (`${seek.shortfall}`): keep its shape, drop what's inside.
    .map(text => text.replace(/\$\{[^}]*\}/g, '${x}').replace(/[\w]+(?:-[\w]+)+/g, '').trim()).filter(Boolean)
}

/** Pay's cover still draws on the card's buffer until it is replaced: its setting and the lines that name it keep the word. */
const BUFFER_UNTIL_STEP_7 = ['./pages/CardSettings.tsx', './pages/ExpectingBack.tsx', './pages/cardLabels.ts']

const retired: Array<[RegExp, string, string[]?]> = [
  [/funding total/i, 'Funding (or Total in a table footer)'],
  [/budget balance/i, '"£X over" / "£X unassigned" / "Balanced"'],
  [/planned budget/i, 'Planned'],
  [/available (this month|income)/i, 'Available'],
  [/\bcontribut/i, 'Funding, or Fixed amounts for the fixed rule'],
  [/\ballocat/i, 'Funding / funded / unassigned'],
  [/left to allocate|\bremaining\b|shortfall/i, '"£X unassigned" / "£X over"'],
  [/transfers by (destination|person)|monthly plan by person|people (&|&amp;|and) transfers/i, 'Funding by account / Funding'],
  [/later saved budgets/i, 'nothing: the scope line already says which months change'],
  [/edit budget item/i, 'Edit item'],
  // Figure first, no second-person headlines (audit 3 D11).
  [/you['’]re both (over|up to date)/i, 'the figure: "£1,141.87 over", "Payday · 18 of 18 done"'],
  // Home's status (audit 9) is the one first-person-plural headline: “We’re up to date”. Start <Month> and Also to do are retired.
  [/\balso to do\b/i, 'the status: “3 things to do”'],
  [/\bstart \$\{/i, 'the status and the Plan, Payday and Amex rows (Start <Month> is retired)'],
  [/needs care|need care/i, '"ahead of pace" / "over"'],
  [/who['’]s moving money/i, 'nothing: the person switch says whose steps'],
  [/all from salary/i, 'nothing: the basis shows only when it isn’t all salary'],
  // Recurring bills (recurring-bills-rules, glossary).
  [/scheduled payment|standing item|payment method/i, 'Recurring bill / Paid by'],
  [/\boutstanding\b|pending (bill|payment)/i, 'Due: “£172.00 of it due”, “Due 22 Nov”'],
  [/\bexpires\b/i, 'Renews: “Renews 3 Mar”'],
  // One sum per bill and per pot (month-health plan D1, D2, §2).
  [/\bfree\b/i, 'the pot sum (“In the pot”), or “Spare” for a carry-over pot'],
  [/\bthis statement\b/i, '“the November bill”, “November bill so far”'],
  [/(£[\d,.]+|\}) set aside\b|\bin (monzo|the bank|\$\{\w+\}) now\b/i, '“In the Amex pot” (“Set aside in the Amex pot” is the action)'],
  [/still to move/i, '“To move”'],
  [/should hold/i, '“Expected”, inside Check balances only'],
  // Sections plan §2.7 and K9: a reminder says what Home actually does, and payday says what each account "got".
  [/showing on home/i, '“Asked on Home” while the task is open, “Checked <day> · same price” after'],
  [/each pot starts|starts (with|\$\{\w+\} with) its amount/i, '“<Account> got £X”'],
  // Sort is a guided flow (sections plan §1.3): no rail, one Looks right, and nothing locks the move (C2).
  [/\bstep \$\{\w+\} of\b|looks right · confirm|comes after sort|north filled in/i, '“Placed for you · N” and “Looks right · N”'],
  // Payday is one person's sitting (sections plan §1.5, PR 14): no caveat under the steps, and no stage chip.
  [/planned amounts, not payments|money arrives/i, 'nothing: the steps are what you send, and Home’s row says when pay lands'],
  // The monthly plan check is retired (sections plan C12, PR 17): the plan answers itself, and only an unfit one is a task.
  // One word for what Amex sends: a bill (sections plan PR 20).
  [/\bstatements?\b/i, '“bill”'],
  // Either of you, not Both, for a task nobody in particular owns; “Both went” is a different thing (C10).
  [/^Both$|· Both\b/, '“Either of you”'],
  [/\bto fund\b(?! this item)/i, 'nothing: Home’s row says when pay lands'],
  [/what['’]s changed|changed since you checked|’s plan checked|check \$\{[^}]+\}’s plan/i, '“3 changes since December” and “Make January fit”'],
  // The MVP removals: no Try it, no Search North, no buffer, no Close <Month>, and pots are grouped, not kinds.
  [/\btry it\b/i, 'nothing: Plan answers what fits, and Spending shows what’s left'],
  [/search north/i, 'nothing: the nav and each screen’s own filters'],
  // There are no app-wide shortcuts: a label never carries a key hint.
  [/\((?:[A-Z]|[⌘⇧⌥]\S*|[↵/?[\]])\)$/, 'the action alone: “Add a transaction”, with no key in brackets'],
  [/\bbuffer\b/i, '“£15.60 over”, with no guidance line', BUFFER_UNTIL_STEP_7],
  [/\bclose \$\{/i, 'nothing: a month ends by itself'],
  [/funded only|carries over/i, '“Tracked” / “Bills and savings”'],
  [/account (&|and) sync/i, 'Sign-in and this device'],
  [/\bbring in\b|\bbrought in\b/i, 'Upload / uploaded'],
  // The sort sheet and split editor (MVP Sort): Talk it through, Not sure?, By item, Sending back, "£X to place".
  [/\bto discuss\b|not ready to sort|receipt items|left to place/i, '“Talk it through”, “Not sure?”, “By item”, “£X to place”'],
  [/sorted by rules?/i, '“Placed for you”'],
  // MVP Home: tasks and Pots only, and a task nobody in particular owns has no chip.
  [/coming up|how \$\{x\} went/i, 'nothing: Home is tasks and Pots, and “Next: payday, Mon 28 Dec ›”'],
  // MVP Check pots and Your questions: a page of questions, and no pot is topped up from a buffer.
  [/your amex questions/i, '“Your questions”'],
  [/mine · some is going back/i, '“Mine · sending some back”'],
  [/either of you/i, 'no chip (a task for either of you), or the account’s name'],
]

describe('on-screen vocabulary', () => {
  const texts = files.flatMap(file => prose(readFileSync(new URL(file, import.meta.url), 'utf8')).map(text => ({ file, text })))

  it('reads some prose from every screen', () => {
    expect(files.length).toBeGreaterThan(20)
    expect(texts.some(({ text }) => text.includes('Upload'))).toBe(true)
  })

  it.each(retired)('does not use %s', (pattern, instead, allowed = []) => {
    const hits = texts.filter(({ file, text }) => !allowed.includes(file) && pattern.test(text)).map(({ file, text }) => `${file}: “${text}” → use ${instead}`)
    expect(hits).toEqual([])
  })

  // Waiting: on its own it means the new state, and nothing else. Close's old "Waiting"
  // section went (sections plan PR 12: "1 waiting · £36.00 · counts in November once it's sorted"); the older uses keep a
  // longer phrase ("Waiting to move").
  it('keeps a bare “Waiting” title or label for the Waiting state', () => {
    const owners = ['./pages/WaitingList.tsx', './pages/SortSheet.tsx']
    const bare = /(title|aria-label)=("Waiting"|\{['"`]Waiting['"`]\})/
    const hits = files.filter(file => !owners.includes(file) && bare.test(readFileSync(new URL(file, import.meta.url), 'utf8')))
    expect(hits).toEqual([])
    expect(texts.some(({ text }) => text.includes('Before you close') || text.includes('transactions are in'))).toBe(false)
  })
})
