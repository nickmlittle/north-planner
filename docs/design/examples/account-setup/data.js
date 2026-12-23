/* global money */
// What each version of the setup finds, and what each answer does. setup.js draws it.
// Figures: held (in the pot), out (to move to Amex), into (to move in) and left. Left is never more than a pot holds once
// its Amex money is set aside, so joint Spending goes from £253.00 to £300.60 − £66.00 = £234.60.
// main: the pot is its account's main balance, what cards spend from, not a pot at the bank.
// `after` takes the answers and returns only what differs from `now`, with the reason Check and finish gives.
const pounds = (n) => money(n)
const JOINT = 'Monzo Joint', ADA = 'Monzo Ada'

// ——— Pots that agree ———
const AGREE = {
  Bills: { pot: 'Bills', in: JOINT, now: { held: 214 } },
  Groceries: { pot: 'Groceries', in: JOINT, now: { held: 308.2, out: 84.2, left: 224 } },
  Holidays: { pot: 'Holidays', in: JOINT, now: { held: 612 } },
  Amex: { pot: 'Amex', in: JOINT, now: { held: 486.3 } },
  Rent: { pot: 'Rent', in: JOINT, now: { held: 0 } },
  Spending: { pot: 'Spending', in: JOINT, now: { held: 319, out: 66, left: 253 } },
  Subscriptions: { pot: 'Subscriptions', in: JOINT, now: { held: 33.99, out: 21.99 } },
  AdaHolidays: { pot: 'Holidays', in: ADA, now: { held: 240 } },
  AdaSpending: { pot: 'Spending', in: ADA, now: { held: 178.2, out: 58.2, left: 120 } },
  Tax: { pot: 'Tax savings', in: ADA, now: { held: 1650 } },
}
const pots = (own) => Object.entries(AGREE).map(([key, agreed]) => own[key] ? { ...agreed, ...own[key] } : agreed)
  .sort((a, b) => b.in.localeCompare(a.in) || a.pot.localeCompare(b.pot))

/** A payday move made at the bank on 27 November that nobody ticked. */
const paid = (now, amount, id) => ({
  now: { held: now, into: amount }, ask: id,
  after: (a) => a[id] === 'yes' ? { held: now + amount, into: 0, why: `December’s ${pounds(amount)} went in on 27 November` } : { held: now + amount, why: `${pounds(amount)} went in on 27 November, for something else` },
})
const paidAsk = (id, pot, where, now, amount) => ({
  id, pot, where, rows: [['In the pot', now, now + amount]], say: `${pounds(amount)} went in on 27 November, the same as December’s move.`,
  options: [['yes', `It was December’s ${pounds(amount)}`, 'Nothing more to move in', true], ['other', 'It was something else', `${pounds(amount)} still to move in`]],
})

// ——— The versions. Each question: its pot, North's figure and Monzo's, what happened, and the answers that fit ———
globalThis.VERSIONS = {
  same: { pots: pots({}), asks: () => [] },

  // Six kinds of difference: two pots with one name and a pot North doesn't have in step 3, then these four.
  main: {
    pots: pots({
      Amex: { now: { held: 426.3 }, after: () => ({ held: 486.3, why: '£60.00 came in from Groceries on 14 December' }) },
      Groceries: { now: { held: 368.2, out: 144.2, left: 224 }, ask: 'groceries', after: (a) => ({ held: 308.2, ...a.groceries === 'other' ? { left: 164 } : { out: 84.2 }, why: '£60.00 went to the Amex pot on 14 December' }) },
      Holidays: paid(512, 100, 'holidays'),
      Spending: { main: true, now: { held: 319, out: 66, left: 253 }, after: () => ({ held: 300.6, left: 234.6, why: 'Monzo shows £18.40 less. North can’t tell why.' }) },
      Tax: { now: { held: 2550, into: 0 }, ask: 'tax', after: (a) => ({ held: 1650, ...a.tax === 'make' ? { into: 900 } : {}, why: a.tax === 'make' ? 'December’s £900.00 was ticked but not moved' : 'You don’t need to move December’s £900.00' }) },
    }),
    asks: () => [
      { id: 'tax', must: true, pot: 'Tax savings', where: ADA, rows: [['In the pot', 2550, 1650]], say: 'December’s £900.00 is ticked, but Monzo doesn’t show it.',
        options: [['make', 'It still needs moving', 'North asks you to move £900.00 in'], ['other', 'I don’t need to move it', 'North won’t ask you to']] },
      { id: 'groceries', pot: 'Groceries and Amex', where: JOINT, rows: [['In Groceries', 368.2, 308.2], ['In Amex', 426.3, 486.3]], say: '£60.00 went from Groceries to the Amex pot on 14 December.',
        options: [['yes', 'It was for purchases still to move', '£84.20 to move, not £144.20', true], ['other', 'It was something else', '£144.20 still to move. The Amex pot keeps the £60.00 for later purchases']] },
      paidAsk('holidays', 'Holidays', JOINT, 512, 100),
      { id: 'spending', pot: 'Spending', where: JOINT, rows: [['Main balance', 319, 300.6]], say: 'Monzo shows £18.40 less. North can’t tell why.', note: 'North will use Monzo’s balance, so £234.60 is left to spend, not £253.00.' },
    ],
  },

  // A move for less than planned, Amex money no purchase explains, Ben's money, and three alike answered together.
  hard: {
    pots: pots({
      Amex: { now: { held: 486.3 }, after: () => ({ held: 552.7, why: '£31.40 came in from Ben, and £35.00 is waiting for purchases to be sorted' }) },
      Bills: { ask: 'bills', now: { held: 86, into: 140 }, after: (a) => ({ held: 214, ...a.bills === 'yes' ? { into: 12 } : {}, why: a.bills === 'yes' ? '£128.00 of December’s £140.00 went in on 28 November' : '£128.00 went in on 28 November, for something else' }) },
      Holidays: paid(512, 100, 'hj'), AdaHolidays: paid(90, 150, 'ha'), Tax: paid(750, 900, 'tx'),
    }),
    asks: (one) => [
      { id: 'bills', must: true, pot: 'Bills', where: JOINT, rows: [['In the pot', 86, 214]], say: '£128.00 went in on 28 November. December’s move is £140.00.',
        options: [['yes', 'It was part of December’s £140.00', '£12.00 still to move in'], ['other', 'It was something else', '£140.00 still to move in']] },
      { id: 'ahead', pot: 'Amex', where: JOINT, rows: [['In the pot', 486.3, 552.7]], say: 'Monzo shows £66.40 more. £31.40 came in from Ben on 15 December. North can’t match the other £35.00 to a purchase.',
        note: 'North will count the £35.00 as moved ahead, waiting for purchases to be sorted. Ben’s £31.40 stays as Ben’s.' },
      ...one ? [paidAsk('hj', 'Holidays', JOINT, 512, 100), paidAsk('ha', 'Holidays', ADA, 90, 150), paidAsk('tx', 'Tax savings', ADA, 750, 900)]
        : [{ id: 'three', covers: ['hj', 'ha', 'tx'], pot: '3 payday moves', where: '', rows: [['Holidays · Joint', 512, 612], ['Holidays · Ada', 90, 240], ['Tax savings', 750, 1650]], say: '£100.00, £150.00 and £900.00 went in on 27 November, the same as December’s moves.',
          options: [['yes', 'They were December’s moves', 'Nothing more to move in', true], ['other', 'They were something else', '£1,150.00 still to move in']], split: true }],
    ],
  },

  // The Amex pot holding less than North can explain. Only one answer fits, so nobody is asked.
  short: {
    pots: pots({ Amex: { now: { held: 486.3, into: 0 }, after: () => ({ held: 451.3, into: 35, why: 'Monzo shows £35.00 less than its purchases need' }) } }),
    asks: () => [{ id: 'short', pot: 'Amex', where: JOINT, rows: [['In the pot', 486.3, 451.3]], say: 'Monzo shows £35.00 less than this pot’s purchases need. North can’t tell why.', note: 'The pot is £35.00 short, so North will ask you to move that in.' }],
  },
}

// ——— Step 3: what has to be chosen before the balances can be compared ———
globalThis.MATCHES = {
  main: [
    { id: 'which', must: true, pot: 'Holidays', where: JOINT, matches: 'Holidays', say: 'Two Monzo pots have this name.', options: [['big', 'The one with £612.00', 'The other is left out'], ['small', 'The one with £4.50', 'The other is left out'], ['typed', 'Neither', 'You go on typing its balance']] },
    { id: 'cars', pot: 'Car repairs', where: ADA, say: 'This Monzo pot has £85.00 and isn’t in North.', options: [['leave', 'Leave it out', 'North doesn’t show it', true], ['add', 'Add it to North', 'It joins your own pots, with nothing planned']] },
  ],
  hard: [
    { id: 'rent', must: true, pot: 'Rent', where: JOINT, matches: 'Rent', say: 'No Monzo pot has this name.', options: [['council', 'It’s “Rent and council tax” in Monzo', '£0.00 in it'], ['typed', 'It isn’t in Monzo', 'You go on typing its balance']] },
  ],
}
