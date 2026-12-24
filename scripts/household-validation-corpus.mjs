// Synthetic version 3 and 4 documents for checking the database validator against North's decoder.

/** The version 4 budget's items: one always there, one that changes in every way, a gap, an end, and a bill that stops. */
function datedItems() {
  const pot = potId => ({ kind: 'pot', potId })
  const account = accountId => ({ kind: 'account', accountId })
  const starts = extra => ({
    name: 'Item', categoryId: 'food', destination: pot('groceries'), price: { entryAmountPence: 1000, frequency: 'monthly' }, split: { funding: 'proportional' }, ...extra,
  })
  return [
    {
      id: 'single',
      spans: [{
        starts: starts({ split: { funding: 'single', singleFunderId: 'ada' }, bill: { paidBy: 'card', cardId: 'amex', day: 'last' } }),
        changes: {
          '2026-11': { name: 'Renamed' },
          '2027-02': {
            name: 'Everything', categoryId: 'home', destination: account('joint'), price: { entryAmountPence: 1206, frequency: 'annually' },
            split: { funding: 'custom', customShares: { ada: 60, ben: 40 } }, bill: { paidBy: 'direct-debit', day: 28, month: 12, remindWeeks: 0 },
          },
          '2027-03': { bill: null },
        },
      }],
    },
    {
      id: 'custom',
      spans: [
        { from: '2026-01', to: '2026-06', starts: starts({ split: { funding: 'custom', customShares: { ada: 60, ben: 40 } } }), changes: { '2026-06': { destination: account('joint') } } },
        { from: '2026-09', starts: starts({ destination: account('joint') }), changes: {} },
      ],
    },
    {
      id: 'fixed',
      spans: [{
        from: '2026-11', to: '2027-10',
        starts: starts({ split: { funding: 'fixed', contributions: [{ personId: 'ada', amountPence: 400 }, { personId: 'ben', amountPence: 600 }] } }),
        changes: { '2027-01': { price: { entryAmountPence: 1100, frequency: 'monthly' }, split: { funding: 'fixed', contributions: [{ personId: 'ada', amountPence: 500 }, { personId: 'ben', amountPence: 600 }] } } },
      }],
    },
    {
      id: 'yearly',
      spans: [{
        from: '2026-11',
        starts: starts({ price: { entryAmountPence: 1206, frequency: 'annually' }, split: { funding: 'equal' }, bill: { paidBy: 'direct-debit', day: 28, month: 12, remindWeeks: 0 } }),
        changes: {},
      }],
    },
  ]
}

/** One document using every optional field the decoder reads. Kept compact so every path can be mutated. */
export function richDocument(version = 3) {
  const document = copiedDocument()
  if (version === 3) return document
  const budget = { ...document.budget, items: datedItems() }
  delete budget.snapshots
  delete budget.importedBaseline
  return { ...document, version: 4, budget }
}

function copiedDocument() {
  const at = '2026-11-03T10:00:00.000Z'
  const pot = potId => ({ kind: 'pot', potId })
  const account = accountId => ({ kind: 'account', accountId })
  const tick = { amountPence: 4250, at }
  const item = (id, extra) => ({
    id, name: `Item ${id}`, categoryId: 'food', entryAmountPence: 1000, frequency: 'monthly', amountPence: 1000,
    destination: pot('groceries'), funding: 'proportional', ...extra,
  })
  return {
    version: 3,
    pins: ['groceries', 'deleted-pot'],
    priceReminders: { single: { cancelBy: { rise: '2027-06', date: '2027-06-13' }, answered: { rise: '2027-06', at: '2027-06-08T09:00:00.000Z' } }, 'deleted-item': {} },
    household: { name: 'Synthetic household', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] },
    workflow: { setupComplete: true },
    budget: {
      accounts: [
        { id: 'joint', name: 'Joint', ownerPersonIds: ['ada', 'ben'], provider: 'Monzo', accountTypeId: 'current-account' },
        { id: 'old', name: 'Old account', ownerPersonIds: [], legacyOwner: 'Unassigned' },
      ],
      pots: [
        { id: 'main', name: 'Main balance', accountId: 'joint', main: true },
        { id: 'groceries', name: 'Groceries', accountId: 'joint', kind: 'spending', provider: 'Monzo' },
      ],
      categories: [{ id: 'food', name: 'Food' }, { id: 'home', name: 'Home' }],
      snapshots: {
        '2026-11': {
          imported: true,
          items: [
            item('single', { funding: 'single', singleFunderId: 'ada', bill: { paidBy: 'card', cardId: 'amex', day: 'last' } }),
            item('custom', { funding: 'custom', customShares: { ada: 60, ben: 40 }, destination: account('joint') }),
            item('fixed', { funding: 'fixed', contributions: [{ personId: 'ada', amountPence: 400 }, { personId: 'ben', amountPence: 600 }] }),
            item('yearly', {
              funding: 'equal', frequency: 'annually', entryAmountPence: 1206, amountPence: 101,
              bill: { paidBy: 'direct-debit', day: 28, month: 12, remindWeeks: 0 },
            }),
          ],
        },
      },
      importedBaseline: [item('single', {})],
      incomeSources: [{
        id: 'pay', personId: 'ada', name: 'Employment', type: 'employment', baseAmountPence: 300000, baseEffectiveFrom: '2026-01',
        changes: { '2026-12': 310000 }, liveOnPence: 0, surplusDestination: pot('groceries'),
        payday: { day: 31, ifNotWorkingDay: 'previous' }, landsInAccountId: 'deleted-account',
      }],
      incomePolicies: [{
        personId: 'ben', base: { mode: 'all-income', liveOnPence: 0, surplusDestination: account('joint') },
        changes: { '2026-12': { mode: 'live-on', liveOnPence: 50000 } },
      }],
    },
    ticks: { '2026-11': { 'ada:fund:joint': { amountPence: 4250, at, by: 'ada', confirmedLater: true } } },
    card: {
      cards: [{
        id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', bufferDestination: pot('main'),
        cardholders: [{ suffix: '41001', personId: 'ada' }], setAside: { potId: 'groceries', fromCloseDate: '2026-02-28' },
      }],
      transactions: [
        {
          id: 't1', cardId: 'amex', date: '2026-11-03', description: 'GREEN GROCER', merchant: 'GREEN GROCER', amountPence: 1000,
          kind: 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', amexCategory: 'Groceries',
          importedAt: at,
          sort: {
            lines: [
              { amountPence: 600, destination: pot('groceries'), item: 'Veg', note: 'n', expectingBack: true, notComingBackAt: at, originalPence: 700 },
              { amountPence: 400, destination: account('joint') },
            ],
            by: 'person', ruleId: 'r1', at, checkedAt: at, discount: { pence: 100, percent: 10 },
          },
        },
        {
          id: 't2', cardId: 'amex', date: '2026-11-04', description: 'BREAD', merchant: 'BAKERY', amountPence: -425, kind: 'refund',
          cardSuffix: '41001', statementKey: 'amex:2026-11-24', importedAt: at, refundOf: { transactionId: 't1', lineIndex: 0 },
          waiting: { on: { kind: 'person', personId: 'ben' }, note: 'Ask', at },
        },
        {
          id: 't3', cardId: 'amex', date: '2028-02-29', description: 'APPLE', merchant: 'FRUIT', amountPence: 1, kind: 'purchase',
          cardSuffix: '', statementKey: 'amex:2028-03-24', importedAt: at, waiting: { on: { kind: 'discuss' }, at },
        },
      ],
      rules: [
        { id: 'r1', contains: 'GROCER', cardSuffix: '41001', destination: pot('groceries'), createdAt: at },
        {
          id: 'r2', contains: 'SPLIT', createdAt: at,
          split: [{ destination: pot('groceries'), percent: 33.3 }, { destination: account('joint'), percent: 33.3 }, { destination: pot('main'), percent: 33.4 }],
        },
      ],
      statements: {
        'amex:2026-10-24': {
          cardId: 'amex', closeDate: '2026-10-24', finalImportAt: at, settleWithoutFinalAt: at, settledAt: at,
          amexSummary: { previousPence: 1, paymentsAndCreditsPence: -1, chargesPence: 2, totalPence: 2, at },
          ticks: { 'settle:pay': tick }, frontSource: pot('main'), closedBy: 'ada',
        },
      },
      months: {
        '2026-10': {
          closedAt: at, closedBy: 'ada', allInAt: at, summarySeenAt: at, coverTicks: { 'cover:groceries': tick },
          covers: [
            { potId: 'groceries', amountPence: 1, source: { kind: 'next-month' } },
            { potId: 'main', amountPence: 2, source: account('joint') },
          ],
          leftovers: { groceries: -5 }, closedSpent: { 'pot:deleted': 5 },
        },
      },
      pots: {
        groceries: {
          kind: 'saving', pace: 'steady', carriesOver: true, buildUpLimit: 3.5, keptBuildUpPence: -1,
          checkedBalance: { pence: -10, at, reason: 'other', note: 'why', by: 'ada' }, movedOut: [{ pence: 1, at }], usualCover: pot('main'),
        },
      },
      imports: [{
        at, cardId: 'deleted-card', fileName: 'export.xlsx', statementKey: 'anything', rows: 3, added: 3, skipped: 0,
        sortedByRules: 0, latestDate: '2026-11-04', matchesSummary: true,
      }],
      moves: [{ id: 'm1', cardId: 'amex', at, by: 'ada', ticked: 'pot:groceries', transactions: [{ transactionId: 't1', lines: [{ amountPence: 1, destination: pot('groceries') }] }] }],
      gapMoves: [{ id: 'g1', cardId: 'amex', at, pence: -5, destination: pot('main') }],
      potMoves: [{ id: 'p1', at, from: pot('groceries'), to: account('old'), pence: 5 }],
      billPayments: [{ itemId: 'deleted-item', month: '2026-11', date: '2026-11-30', pence: 5, source: account('joint'), inBalance: false, at }],
      accounts: { joint: { checkedBalance: { pence: 1, at } }, old: {} },
      fronts: [{ id: 'f1', cardId: 'amex', statementKey: 'amex:2026-11-24', at, source: pot('main'), transactions: [{ transactionId: 't2', pence: 1 }] }],
      upToDate: { amex: at },
    },
    bills: { renewals: { yearly: '2026-12-28', 'deleted-item': '2026-01-01' }, answers: { yearly: { at, same: false } } },
    scenarios: [
      {
        id: 's1', name: 'Holiday', savedAt: '2026-11-05', kind: 'want',
        goal: { amount: 300, potId: 'deleted-pot', newPot: { name: 'Trip', accountId: 'deleted-account' }, by: '2026-12', pots: ['deleted-pot'] },
      },
      {
        id: 's2', name: 'Less', savedAt: '2026-11-05', kind: 'cut', from: '2026-12', months: 3,
        cuts: [{ potId: 'deleted-pot', pence: 1 }, { potId: 'groceries', percent: 12.5 }], into: { potId: 'deleted-pot' },
      },
      { id: 's3', name: 'Always', savedAt: '2026-11-05', kind: 'cut', from: '2026-12', months: null, cuts: [], into: { newPot: { name: 'New', accountId: 'joint' } } },
    ],
    planChecks: { '2026-11': { checked: true } },
    bankMoveAnswers: { 'made-up:1': { kind: 'spent' }, 'made-up:2': { kind: 'between-pots', otherPotId: 'groceries' }, 'made-up:3': { kind: 'planned', month: '2026-11', stepKey: 'household:move:groceries' }, 'made-up:4': { kind: 'planned', statementKey: 'amex:2026-10-24' } },
    byHandSeen: { amex: '2026-11-05T09:00:00.000Z' },
    additive: { preserve: ['unknown', { nested: null }] },
  }
}

function set(path, value) {
  return document => {
    const keys = [...path]
    const last = keys.pop()
    const parent = keys.reduce((node, key) => node[key], document)
    if (value === undefined) delete parent[last]
    else parent[last] = value
  }
}

const items = ['budget', 'snapshots', '2026-11', 'items']
const row = ['card', 'transactions', 0]

/** Hand-written boundaries, on version 3: [name, change to the rich document, whether the decoder accepts it]. */
export const namedCases = [
  ['every optional field', () => {}, true],
  ['no optional sections', d => { delete d.ticks; delete d.card; delete d.bills; delete d.scenarios; delete d.planChecks }, true],
  ['card tracker without later lists', d => { for (const key of ['moves', 'gapMoves', 'potMoves', 'billPayments', 'accounts', 'fronts', 'upToDate']) delete d.card[key] }, true],
  ['pins as text', set(['pins'], 'groceries'), true],
  ['pins with a number', set(['pins'], ['groceries', 1]), true],
  ['null pins', set(['pins'], null), true],
  ['price reminders as text', set(['priceReminders'], 'single'), true],
  ['a price reminder with a bad month', set(['priceReminders', 'single', 'cancelBy', 'rise'], 'June'), true],
  ['a live-on amount with a goal', set(['budget', 'incomePolicies', 0, 'changes', '2026-12', 'goal'], { potId: 'groceries', leftPence: 200000, eachPence: 80000, from: '2027-01' }), true],
  ['where a pay landed', set(['payConfirmations'], { '2026-12': { ada: { at: 'a', amountPence: 1, landsInAccountId: 'gone' } } }), true],
  ['a move whose earlier parts can’t be read', set(['ticks', '2026-12'], { 'ada:move:extra:rest:groceries': { amountPence: 1, at: 'a', earlier: [null] } }), true],
  ['a top-up the bank showed only part of', set(['ticks', '2026-12'], { 'ada:move:extra:back:groceries': { amountPence: 1, at: 'a', by: 'ada', partMade: true } }), true],
  ['a goal for a pot that has gone', set(['budget', 'incomePolicies', 0, 'changes', '2026-12', 'goal'], { potId: 'gone', leftPence: 1.5 }), true],
  ['empty setup document', () => ({ version: 3, household: { name: '', adults: [] }, workflow: { setupComplete: false }, budget: { accounts: [], pots: [], categories: [], snapshots: {}, incomeSources: [], incomePolicies: [] } }), true],
  ['version 3.0 is the number 3', d => { d.version = 3.0 }, true],
  ['legacy v2 document', d => { d.version = 2 }, false],
  ['version as text', d => { d.version = '3' }, false],
  ['array document', () => [], false],
  ['null ticks', set(['ticks'], null), false],
  ['null card', set(['card'], null), false],
  ['null bills', set(['bills'], null), false],
  ['null scenarios', set(['scenarios'], null), false],
  ['null imported baseline', set(['budget', 'importedBaseline'], null), false],
  ['missing pots', set(['budget', 'pots'], undefined), false],
  ['empty adult name', set(['household', 'adults', 0, 'name'], ''), true],
  ['duplicate adult', set(['household', 'adults', 1, 'id'], 'ada'), false],
  ['case-distinct adult IDs', d => { d.household.adults.push({ id: 'Ada', name: 'Ada' }, { id: 'ada ', name: 'Ada' }) }, true],
  ['blank category name', set(['budget', 'categories', 1, 'name'], ' \t\u00a0\u3000\ufeff'), false],
  ['next-line is not trimmed', set(['budget', 'categories', 1, 'name'], '\u0085'), true],
  ['category names differing by case and space', set(['budget', 'categories', 1, 'name'], '  fOOd '), false],
  ['accented category names differing by case', d => { d.budget.categories[0].name = 'ÉPICERIE'; d.budget.categories[1].name = 'épicerie' }, false],
  ['German sharp s is not SS', d => { d.budget.categories[0].name = 'Straße'; d.budget.categories[1].name = 'STRASSE' }, true],
  ['dotted capital I', d => { d.budget.categories[0].name = 'İ'; d.budget.categories[1].name = 'i\u0307' }, false],
  ['two main pots on one account', set(['budget', 'pots', 1, 'main'], true), false],
  ['main false', set(['budget', 'pots', 1, 'main'], false), false],
  ['pot on a missing account', set(['budget', 'pots', 1, 'accountId'], 'gone'), false],
  ['unknown account type', set(['budget', 'accounts', 0, 'accountTypeId'], 'piggy-bank'), false],
  ['unknown account owner', set(['budget', 'accounts', 0, 'ownerPersonIds'], ['nobody']), false],
  ['item with missing category', set([...items, 0, 'categoryId'], 'gone'), false],
  ['item with missing pot', set([...items, 0, 'destination', 'potId'], 'gone'), false],
  ['item with missing funder', set([...items, 0, 'singleFunderId'], 'gone'), false],
  ['item with unknown share', set([...items, 1, 'customShares', 'gone'], 1), false],
  ['negative share', set([...items, 1, 'customShares', 'ada'], -1), false],
  ['fractional share', set([...items, 1, 'customShares', 'ada'], 0.5), true],
  ['numeric custom shares', set([...items, 1, 'customShares'], 5), true],
  ['boolean custom shares', set([...items, 1, 'customShares'], true), true],
  ['empty text custom shares', set([...items, 1, 'customShares'], ''), true],
  ['text custom shares', set([...items, 1, 'customShares'], 'ab'), false],
  ['null custom shares', set([...items, 1, 'customShares'], null), false],
  ['fixed split short by a penny', set([...items, 2, 'contributions', 0, 'amountPence'], 399), false],
  ['duplicate contributor', set([...items, 2, 'contributions', 1, 'personId'], 'ada'), false],
  ['yearly rounding down', d => { Object.assign(d.budget.snapshots['2026-11'].items[3], { entryAmountPence: 5, amountPence: 0 }) }, true],
  ['yearly rounding half up', d => { Object.assign(d.budget.snapshots['2026-11'].items[3], { entryAmountPence: 6, amountPence: 1 }) }, true],
  ['yearly amount unrounded', set([...items, 3, 'amountPence'], 100), false],
  ['monthly amount differs from entry', set([...items, 0, 'amountPence'], 999), false],
  ['largest safe yearly amount', d => { Object.assign(d.budget.snapshots['2026-11'].items[3], { entryAmountPence: 9007199254740991, amountPence: 750599937895083 }) }, true],
  ['largest safe pence', set(['card', 'potMoves', 0, 'pence'], 9007199254740991), true],
  ['first unsafe pence', set(['card', 'potMoves', 0, 'pence'], 9007199254740992), false],
  ['huge pence', set(['card', 'potMoves', 0, 'pence'], 1e300), false],
  ['fractional pence', set(['budget', 'incomeSources', 0, 'baseAmountPence'], 1.5), false],
  ['negative pay', set(['budget', 'incomeSources', 0, 'baseAmountPence'], -1), false],
  ['tiny pay is not whole pence', set(['budget', 'incomeSources', 0, 'baseAmountPence'], 1e-310), false],
  ['subnormal pay is not whole pence', set(['budget', 'incomeSources', 0, 'baseAmountPence'], 5e-324), false],
  ['tiny item amount', d => { Object.assign(d.budget.snapshots['2026-11'].items[0], { entryAmountPence: 1e-310, amountPence: 1e-310 }) }, false],
  ['tiny negative sorted amount', set([...row, 'sort', 'discount', 'pence'], -1e-310), false],
  ['subnormal share', set([...items, 1, 'customShares', 'ada'], 5e-324), true],
  ['tiny negative share', set([...items, 1, 'customShares', 'ada'], -1e-310), false],
  ['subnormal negative share', set([...items, 1, 'customShares', 'ada'], -5e-324), false],
  ['tiny build-up limit', set(['card', 'pots', 'groceries', 'buildUpLimit'], 1e-310), true],
  ['subnormal discount percent', set([...row, 'sort', 'discount', 'percent'], 5e-324), true],
  ['bad snapshot month', d => { d.budget.snapshots['2026-13'] = { items: [] } }, false],
  ['bad income change month', d => { d.budget.incomeSources[0].changes['26-01'] = 1 }, false],
  ['payday out of range', set(['budget', 'incomeSources', 0, 'payday', 'day'], 32), false],
  ['card bill on a removed card', set([...items, 0, 'bill', 'cardId'], 'gone'), true],
  ['direct debit with a card', set([...items, 3, 'bill', 'cardId'], 'amex'), false],
  ['monthly bill with a month', set([...items, 0, 'bill', 'month'], 1), false],
  ['bill on day 29', set([...items, 3, 'bill', 'day'], 29), false],
  ['unknown reminder weeks', set([...items, 3, 'bill', 'remindWeeks'], 3), false],
  ['tick key without a step', d => { d.ticks['2026-11'] = { 'ada:paid:joint': { amountPence: 1, at: 'x' } } }, false],
  ['tick key with a line break in the target', d => { d.ticks['2026-11'] = { 'ada:fund:a\nb': { amountPence: 1, at: 'x' } } }, false],
  ['tick for a removed account', d => { d.ticks['2026-11'] = { 'gone:move:gone': { amountPence: 0, at: '' } } }, true],
  ['negative payday tick', set(['ticks', '2026-11', 'ada:fund:joint', 'amountPence'], -1), false],
  ['negative statement tick', set(['card', 'statements', 'amex:2026-10-24', 'ticks', 'settle:pay', 'amountPence'], -1), true],
  ['impossible transaction date', set([...row, 'date'], '2026-02-29'), false],
  ['century leap year', set([...row, 'date'], '2000-02-29'), true],
  ['century non-leap year', set([...row, 'date'], '2100-02-29'), false],
  ['year zero', set([...row, 'date'], '0000-02-29'), true],
  ['transaction on a missing card', set([...row, 'cardId'], 'gone'), false],
  ['statement key for another card', set([...row, 'statementKey'], 'gone:2026-11-24'), false],
  ['duplicate transaction', set(['card', 'transactions', 1, 'id'], 't1'), false],
  ['sort short by a penny', set([...row, 'sort', 'lines', 1, 'amountPence'], 399), false],
  ['sorted payment', set([...row, 'kind'], 'payment'), false],
  ['waiting on a sorted row', d => { d.card.transactions[0].waiting = { on: { kind: 'discuss' }, at: 'x' } }, false],
  ['140 character note', set(['card', 'transactions', 1, 'waiting', 'note'], 'x'.repeat(140)), true],
  ['141 character note', set(['card', 'transactions', 1, 'waiting', 'note'], 'x'.repeat(141)), false],
  ['70 emoji note', set(['card', 'transactions', 1, 'waiting', 'note'], '😀'.repeat(70)), true],
  ['71 emoji note', set(['card', 'transactions', 1, 'waiting', 'note'], '😀'.repeat(71)), false],
  ['split short of 100', set(['card', 'rules', 1, 'split', 0, 'percent'], 33.2), false],
  ['rule without a target', d => { delete d.card.rules[0].destination }, false],
  ['duplicate bill payment', d => { d.card.billPayments.push(d.card.billPayments[0]) }, false],
  ['two fronts on a statement', d => { d.card.fronts.push({ ...d.card.fronts[0], id: 'f2' }) }, false],
  ['move of a removed transaction', set(['card', 'moves', 0, 'transactions', 0, 'transactionId'], 'gone'), false],
  ['tracking for a removed pot', d => { d.card.pots.gone = {} }, false],
  ['unreadable up to date time', set(['card', 'upToDate', 'amex'], 'yesterday'), false],
  ['impossible up to date hour', set(['card', 'upToDate', 'amex'], '2026-11-03T25:00:00Z'), false],
  ['offset up to date time', set(['card', 'upToDate', 'amex'], '2026-11-03T10:00:00+01:00'), true],
  ['renewal date of the wrong shape', set(['bills', 'renewals', 'yearly'], '1 Dec'), false],
  ['empty renewal id', d => { d.bills.renewals[''] = '2026-01-01' }, false],
  ['card ID containing a colon', d => {
    const text = JSON.stringify(d.card).replaceAll('"amex"', '"am:ex"').replaceAll('"amex:', '"am:ex:')
    d.card = JSON.parse(text)
  }, true],
  ['unknown scenario kind', set(['scenarios', 0, 'kind'], 'dream'), false],
  ['zero month cut', set(['scenarios', 1, 'months'], 0), false],
  ['cut without months', set(['scenarios', 1, 'months'], undefined), false],
  ['usual cover for a deleted pot', set(['card', 'pots', 'groceries', 'usualCover'], { kind: 'pot', potId: 'deleted-pot' }), true],
  ['unreadable usual cover', set(['card', 'pots', 'groceries', 'usualCover'], 'x'), true],
  ['no answers about bank moves', set(['bankMoveAnswers'], undefined), true],
  ['answers about bank moves as text', set(['bankMoveAnswers'], 'x'), true],
  ['an unknown answer about a bank move', set(['bankMoveAnswers', 'made-up:1', 'kind'], 'dream'), true],
  ['an answer about a bank move with no month', set(['bankMoveAnswers', 'made-up:3', 'month'], undefined), true],
  ['no time something moved by hand was seen', set(['byHandSeen'], undefined), true],
  ['an answer about one of North’s own payday moves', set(['byHandSeen', 'payday:move-1'], '2026-11-30T09:00:00.000Z'), true],
  ['an unreadable time something moved by hand was seen', set(['byHandSeen', 'amex'], 'soon'), true],
  ['a payday tick someone made on a move North could make', set(['ticks', '2026-11', 'ada:fund:joint', 'onLinked'], true), true],
  ['a payday tick from the bank', set(['ticks', '2026-11', 'ada:fund:joint', 'by'], 'bank:made-up'), false],
  ['a tick from the bank for pay above a set amount', set(['ticks', '2026-12'], { 'ada:move:extra:rest:groceries': { amountPence: 2, at: 'b', by: 'bank:made-up', earlier: [{ amountPence: 1, at: 'a' }] } }), false],
  ['a Pay tick from the bank', set(['card', 'statements', 'amex:2026-10-24', 'ticks', 'settle:pay', 'by'], 'bank:made-up'), false],
  ['a Pay tick with a bank ID', set(['card', 'statements', 'amex:2026-10-24', 'ticks', 'settle:pay', 'id'], 'bank:made-up:1'), false],
  ['a cover tick from the bank', set(['card', 'months', '2026-10', 'coverTicks', 'cover:groceries', 'by'], 'bank:made-up'), false],
  ['a set-aside move from the bank', set(['card', 'moves', 0, 'id'], 'bank:made-up:1'), false],
  ['a set-aside move by the bank', set(['card', 'moves', 0, 'by'], 'bank:made-up'), false],
  ['a top-up from the bank', set(['card', 'gapMoves', 0, 'id'], 'bank:made-up:1'), false],
  ['a move between pots from the bank', set(['card', 'potMoves', 0, 'id'], 'bank:made-up:1'), false],
  ['a bill payment from the bank', set(['card', 'billPayments', 0, 'by'], 'bank:made-up'), false],
  ['a pot check from the bank', set(['card', 'pots', 'groceries', 'checkedBalance', 'by'], 'bank:made-up'), false],
  ['a main balance check from the bank', set(['card', 'accounts', 'joint', 'checkedBalance', 'by'], 'bank:made-up'), false],
  ['money out of a carry-over from the bank', set(['card', 'pots', 'groceries', 'movedOut', 0, 'id'], 'bank:made-up:1'), false],
  ['money held ahead', set(['card', 'movedAhead'], { cardId: 'amex', from: [], people: [] }), false],
  ['null money held ahead', set(['card', 'movedAhead'], null), false],
  ['money held ahead outside the card', set(['movedAhead'], {}), true],
  ['ticks taken off in memory', set(['uncountedTicks'], []), false],
  ['null ticks taken off in memory', set(['uncountedTicks'], null), false],
  ['a kept move from the bank', set(['card', 'moves', 0, 'id'], 'kept:made-up:1'), true],
  ['the bank mark in another case', set(['card', 'moves', 0, 'id'], 'Bank:made-up:1'), true],
  ['a bank mark that is only the start', set(['card', 'moves', 0, 'id'], 'bank'), true],
  ['the bank mark in a description and a file name', d => { d.card.transactions[0].description = 'bank:made-up'; d.card.imports[0].fileName = 'bank:made-up' }, true],
]

const film = { ...datedItems()[0].spans[0].starts, split: { funding: 'equal' }, bill: undefined }
/** Sets one item's spans, each from a plain one that starts in October and has a change in January and June. */
const spans = (...rows) => document => {
  document.budget.items = [{ id: 'a', spans: rows.map(row => ({ from: '2026-10', starts: film, changes: { '2027-01': { destination: { kind: 'account', accountId: 'joint' } }, '2027-06': { price: { entryAmountPence: 899, frequency: 'monthly' } } }, ...row })) }]
}
const starting = extra => ({ starts: { ...film, ...extra }, changes: {} })
const changed = change => spans({ changes: { '2027-01': change } })

/** The same, on version 4. The first group are the rules for dates, as datedItems.test.ts has them. */
export const datedCases = [
  ['every optional field', () => {}, true],
  ['no items', set(['budget', 'items'], []), true],
  ['a gap', spans({ to: '2027-06' }, { from: '2027-08', changes: {} }), true],
  ['spans that touch', spans({ to: '2027-06' }, { from: '2027-07', changes: {} }), true],
  ['one month', spans({ to: '2026-10', changes: {} }), true],
  ['undated with changes', spans({ from: undefined }), true],
  ['a change to the value already in force', changed({ price: film.price }), true],
  ['a change in the last month', spans({ to: '2027-06' }), true],
  ['items that are not a list', set(['budget', 'items'], {}), false],
  ['missing items', set(['budget', 'items'], undefined), false],
  ['an item that is not a record', set(['budget', 'items', 0], null), false],
  ['no spans', spans(), false],
  ['spans that are not a list', set(['budget', 'items', 0, 'spans'], {}), false],
  ['a repeated item id', set(['budget', 'items', 1, 'id'], 'single'), false],
  ['an empty item id', set(['budget', 'items', 0, 'id'], ''), false],
  ['overlapping spans', spans({ to: '2027-06' }, { from: '2027-06', changes: {} }), false],
  ['spans out of order', spans({ from: '2027-08', to: '2027-09', changes: {} }, { changes: {} }), false],
  ['a second span without a start', spans({ to: '2027-06' }, { from: undefined, changes: {} }), false],
  ['a first span without an end', spans({}, { from: '2028-01', changes: {} }), false],
  ['an end before the start', spans({ to: '2026-09', changes: {} }), false],
  ['a change in the first month', spans({ changes: { '2026-10': { name: 'x' } } }), false],
  ['a change before the start', spans({ changes: { '2026-09': { name: 'x' } } }), false],
  ['a change after the end', spans({ to: '2027-05' }), false],
  ['a month that does not exist', spans({ changes: { '2027-13': { name: 'x' } } }), false],
  ['a start that is not a month', spans({ from: '2026' }), false],
  ['a null start', spans({ from: null }), false],
  ['a null end', spans({ to: null }), false],
  ['an empty change', changed({}), false],
  ['a change to nothing North knows', changed({ colour: 'red' }), false],
  ['a known change beside something else', changed({ name: 'x', colour: 'red' }), true],
  ['a null price', changed({ price: null }), false],
  ['a null name', changed({ name: null }), false],
  ['a missing starting price', spans(starting({ price: undefined })), false],
  ['a missing starting split', spans(starting({ split: undefined })), false],
  ['a null starting bill', spans(starting({ bill: null })), false],
  ['a null bill where there was none', changed({ bill: null }), true],
  ['fixed amounts that no longer add up', changed({ split: { funding: 'fixed', contributions: [{ personId: 'ada', amountPence: 1 }] } }), false],
  ['a later price that a fixed split does not add up to', d => { delete d.budget.items[2].spans[0].changes['2027-01'].split }, false],
  ['a yearly price with a monthly bill', spans({ starts: { ...film, bill: { paidBy: 'direct-debit', day: 5 } }, changes: { '2027-01': { price: { entryAmountPence: 1200, frequency: 'annually' } } } }), false],
  ['a yearly price and its bill together', spans({ starts: { ...film, bill: { paidBy: 'direct-debit', day: 5 } }, changes: { '2027-01': { price: { entryAmountPence: 1200, frequency: 'annually' }, bill: { paidBy: 'direct-debit', day: 5, month: 1 } } } }), true],
  ['a change to a missing pot', changed({ destination: { kind: 'pot', potId: 'gone' } }), false],
  ['a change to a missing category', changed({ categoryId: 'gone' }), false],
  ['a change to a missing funder', changed({ split: { funding: 'single', singleFunderId: 'gone' } }), false],
  ['a funder set to null', changed({ split: { funding: 'equal', singleFunderId: null } }), false],
  ['a price without a frequency', changed({ price: { entryAmountPence: 1 } }), false],
  ['a fractional price', changed({ price: { entryAmountPence: 1.5, frequency: 'monthly' } }), false],
  ['a blank name', changed({ name: ' ' }), false],
  ['largest safe yearly price', changed({ price: { entryAmountPence: 9007199254740991, frequency: 'annually' } }), true],
  ['first unsafe price', changed({ price: { entryAmountPence: 9007199254740992, frequency: 'monthly' } }), false],
  ['monthly copies left behind', set(['budget', 'snapshots'], {}), false],
  ['null monthly copies left behind', set(['budget', 'snapshots'], null), false],
  ['an imported baseline left behind', set(['budget', 'importedBaseline'], []), false],
  ['a version 4 budget called version 3', set(['version'], 3), false],
  ['a version 3 budget called version 4', () => ({ ...richDocument(3), version: 4 }), false],
  ['version 5', set(['version'], 5), false],
  ['a bad income change month', d => { d.budget.incomeSources[0].changes['26-01'] = 1 }, false],
  ['a pot on a missing account', set(['budget', 'pots', 1, 'accountId'], 'gone'), false],
  ['a transaction on a missing card', set([...row, 'cardId'], 'gone'), false],
]

/** Every hand-written case for both versions: [name, document, whether the decoder accepts it]. */
export function allNamedCases() {
  return [[3, namedCases], [4, datedCases]].flatMap(([version, cases]) => cases.map(([name, change, expected]) => {
    const document = richDocument(version)
    return [`version ${version}: ${name}`, change(document) ?? document, expected]
  }))
}

/** A few years of card history, and in version 4 of plan changes, to keep validation well inside the API's statement timeout. */
export function largeDocument(version = 3) {
  const document = richDocument(version)
  if (version === 4) {
    const month = index => `${2027 + Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`
    for (let item = 0; item < 300; item++) {
      document.budget.items.push({ id: `bulk-${item}`, spans: [{ from: '2026-12', starts: film, changes: Object.fromEntries(Array.from({ length: 24 }, (_, index) => [month(index), { price: { entryAmountPence: 1000 + index, frequency: 'monthly' } }])) }] })
    }
  }
  const template = document.card.transactions[0]
  for (let index = 0; index < 6000; index++) document.card.transactions.push({ ...template, id: `bulk-${index}` })
  document.card.moves[0].transactions = document.card.transactions.filter(row => row.kind === 'purchase').map(row => ({
    transactionId: row.id, lines: [{ amountPence: 1, destination: { kind: 'pot', potId: 'groceries' } }],
  }))
  return document
}

const replacements = [
  undefined, null, true, false, 0, -1, 1.5, 9007199254740992, 1e-310, 5e-324, -5e-324, '', ' ', 'x', 'ada', 'bank:x', '2026-02-30', [], {}, ['ada'], { ada: 1 },
]

function paths(node, prefix = []) {
  if (node === null || typeof node !== 'object') return []
  return Object.keys(node).flatMap(key => {
    const path = [...prefix, Array.isArray(node) ? Number(key) : key]
    return [path, ...paths(node[key], path)]
  })
}

const renames = ['', 'x', '2026-13', '2026-01', 'joint', 'groceries', 'amex', 'amex:2026-02-30', 'ada:move:a:b', 'movedAhead', 'id', 'by']

/** Every value in the rich document, removed or swapped for another type, plus renamed keys and repeated array rows. */
export function* mutations(version = 3) {
  const base = JSON.stringify(richDocument(version))
  for (const path of paths(JSON.parse(base))) {
    for (const value of replacements) {
      const document = JSON.parse(base)
      set(path, value)(document)
      yield [`${path.join('.')} = ${value === undefined ? 'removed' : JSON.stringify(value)}`, document]
    }
    if (typeof path.at(-1) === 'string') {
      for (const name of renames) {
        if (name === path.at(-1)) continue
        const document = JSON.parse(base)
        const parent = path.slice(0, -1).reduce((current, key) => current[key], document)
        parent[name] = parent[path.at(-1)]
        delete parent[path.at(-1)]
        yield [`${path.join('.')} renamed to ${JSON.stringify(name)}`, document]
      }
    }
    const document = JSON.parse(base)
    const node = path.reduce((current, key) => current[key], document)
    if (Array.isArray(node) && node.length) {
      node.push(node[0])
      yield [`${path.join('.')} repeats its first row`, document]
    }
  }
}
