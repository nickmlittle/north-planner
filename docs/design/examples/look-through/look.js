/* global document, location, URLSearchParams, setTimeout, clearTimeout */
// Checking what was moved by hand, before North offers to move anything.
// screen: amex (Moves), own (your pots on payday), pay (pay made up from a pot) or joint (the joint pot moves).
// state: two · eight · unsure, many (1 and 8 to answer) · first (the first use, with everything so far) · sheet, part (changing an answer) · changed
//   back (one that has come back) · north (one North made, whose move has changed) · unfinished (North's own, half made)
//   onway (taken out by hand and not arrived) · wrongpot · accounts (two joint accounts)
//   skipped (Skip for now, on payday) · arrives (one more is made before Confirm is pressed)
//   after, open (confirmed, and its list opened again) · ben (Ben opens it part-way) · benlate (Ada confirms while Ben has it open) · more (one more was made meanwhile)
// It works: answer the ones North isn't sure of on their rows, open any other row to change it, then confirm.
const asked = new URLSearchParams(location.search)
const pick = (name, or) => asked.get(name) ?? or
const screen = pick('screen', 'amex'), state = pick('state', 'two')
const app = document.getElementById('app'), isBen = state === 'ben' || state === 'benlate', AMEX = screen === 'amex'

const money = (pence) => '£' + (pence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const total = (list) => list.reduce((sum, each) => sum + each, 0)
const listed = (words) => words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
const icon = (path, cls = '') => `<svg class="${cls}" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const CIRCLE = icon('<circle cx="8" cy="8" r="5.25"/>'), DONE = icon('<circle cx="8" cy="8" r="6.25"/><path d="M5.4 8.2l1.8 1.8 3.4-3.8"/>'), CHECK = icon('<path d="M3 8.5l3.2 3L13 4.5"/>')
const ALERT = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75M8 11.25h.01"/>'), CHEVRON = icon('<path d="M6 3.5L10.5 8 6 12.5"/>', 'chevron'), CLOSE = icon('<path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/>')

// ——— The moves waiting ———
const wait = (id, pence, text, account, how = 'north') => ({ id, pence, text, account, how })
const WAITS = {
  amex: [wait('G', 8420, 'from Groceries', 'Monzo Joint'), wait('S', 6600, 'from Spending', 'Monzo Joint'), wait('B', 2199, 'from Subscriptions', 'Monzo Joint'),
    wait('A', 5820, isBen ? 'from Ada’s Spending' : 'from your Spending', 'Monzo Ada', 'copy'), wait('N', 3140, isBen ? 'from your Spending' : 'from Ben’s Spending', 'Nationwide Ben', 'send')],
  own: [wait('T', 90000, 'to Tax savings', 'Monzo Ada'), wait('H', 45000, 'to Holidays', 'Monzo Ada')],
  pay: [wait('C', 60000, state === 'north' ? 'from Course fees' : 'from Contractor savings', 'Monzo Ada')],
  joint: [['R', 1450, 'Rent'], ['G', 640, 'Groceries'], ['S', 400, 'Spending'], ['U', 210, 'Subscriptions'], ['B', 140, 'Bills'], ['H', 100, 'Holidays']].map(([id, n, pot]) => wait(id, n * 100, `to ${pot}`, state === 'accounts' && pot === 'Holidays' ? 'Monzo Joint Savings' : 'Monzo Joint')),
}[screen]
if (AMEX && state === 'back') WAITS.splice(2, 0, wait('H', 7500, 'from Holidays', 'Monzo Joint'))
const HOME = screen === 'own' || screen === 'pay' ? 'Monzo Ada' : 'Monzo Joint' // The account it's about, when an item doesn't say.
const waitOf = (id) => WAITS.find((each) => each.id === id), whole = total(WAITS.map((each) => each.pence))
const WHOLE = { amex: `the ${money(whole)} going into the Amex pot`, own: `the ${money(whole)} for your pots`, pay: `the ${money(whole)} to make up your pay`, joint: `the ${money(whole)} for the joint pots` }[screen]

// ——— What was moved by hand ———
// fits: the moves it could have been, because the money is where they'd put it. `to` is what it's down as. North fills that in only when it's sure: the money
// left the move's own pot, arrived, and is the exact amount. `likely` is the answer it offers first when it isn't, and then someone has to say.
const ALL = WAITS.map((each) => each.id)
const item = (what, pence, day, to = null, more = {}) => ({ what, pence, day, to, fits: to ? [to] : [], ...more })
// Taken out of a pot and not in the Amex pot: it could be on its way there.
const OUT = { fits: ['S'], likely: 'S', leaving: true, asks: 'spent' }
// Home's own answers to “What was it?”, for money that wasn't part of these moves. One is recorded only when someone picks it:
// Confirm says no more than that the money wasn't part of them, so it never changes a spending figure. `asks` is the one that fits.
const SAID = { spent: ['I spent it', 'Counts as spent outside the Amex', 'Spent outside the Amex'], bill: ['It paid Broadband', '£32.00 planned for 15 December', 'Paid Broadband'] }
const amexIn = (what, pence, day, to, more) => item(what, pence, day, to, { fits: ALL, ...more })
const ITEMS = {
  two: { amex: () => [amexIn('Groceries to the Amex pot', 8420, '14 December', 'G'), item('Out of Spending', 3000, '15 December', null, OUT)],
    own: () => [item('Into Holidays', 20000, '23 December', null, { fits: ['H'], likely: 'H' }), item('Out of Tax savings', 3500, '11 December')],
    joint: () => [item('Into Bills', 14000, '24 December', 'B'), item('Out of Groceries', 2500, '19 December')] },
  eight: { amex: () => [amexIn('Groceries to the Amex pot', 8420, '14 December', 'G'), amexIn('Spending to the Amex pot', 4000, '13 December', null, { likely: 'S' }), amexIn('Into the Amex pot from Ben', 3140, '12 December', null, { likely: 'N', say: true }),
    item('Out of Spending', 3000, '15 December', null, OUT), item('Holidays to Groceries', 5000, '11 December'), item('Into Bills', 12000, '10 December'), item('Into Holidays', 7500, '9 December'), item('Out of Holidays', 2000, '8 December')],
    joint: () => [item('Into Rent', 145000, '24 December', 'R'), item('Into Groceries', 50000, '24 December', null, { fits: ['G'], likely: 'G' }), item('Into Spending', 40000, '24 December', 'S'), item('Into Subscriptions', 21000, '24 December', 'U'), item('Into Bills', 14000, '24 December', 'B'),
      item('Out of Groceries', 2500, '19 December'), item('Holidays to Groceries', 5000, '11 December'), item('Out of Holidays', 2000, '8 December')] },
  first: { amex: firstUse, joint: () => [...ITEMS.eight.joint(), ...firstUse().slice(3).filter((each) => !each.what.includes('Amex')).map((each) => ({ ...each, fits: [], likely: undefined, asks: '' }))] },
  back: { amex: () => [amexIn('Holidays to the Amex pot', 7500, '4 December', null, { likely: 'H', why: 'On 10 December you said it wasn’t part of a move. £75.00 from Holidays has come up since.' }),
    item('Out of Spending', 1250, '3 December', null, { ...OUT, asks: '', by: 'before', note: 'You said so on 10 December' })],
    pay: () => [item('Out of Contractor savings', 100000, '21 December', null, { fits: ['C'], likely: 'C', asks: 'spent', why: 'You said it wasn’t part of a move, before your pay was in.' })] },
  north: { pay: () => [item('Out of Contractor savings', 60000, '23 December', null, { fits: ['C'], likely: 'C', say: true, why: 'North moved this for your pay, which now comes from Course fees.' })] },
  wrongpot: { joint: () => [item('Into Groceries', 14000, '24 December', null, { fits: ['G'], likely: 'G', alert: 'Bills needs £140.00. If this was for Bills, move it there in Monzo and North will count it.' })] },
  unsure: { amex: () => [amexIn('Into the Amex pot from Ben', 3000, '12 December', null, { likely: 'N' }), amexIn('Groceries to the Amex pot', 8420, '14 December', 'G'), item('Out of Bills', 3200, '15 December', null, { asks: 'bill' }), item('Into Bills', 12000, '10 December')] },
  many: { amex: () => [amexIn('Groceries to the Amex pot', 8420, '14 December', 'G'), item('Out of Spending', 3000, '15 December', null, OUT), amexIn('Spending to the Amex pot', 4000, '13 December', null, { likely: 'S' }), amexIn('Into the Amex pot from Ada', 2500, '13 December', null, { likely: 'A' }), amexIn('Into the Amex pot from Ben', 4260, '12 December', null, { likely: 'N' }),
    item('Out of Subscriptions', 1099, '11 December', null, { fits: ['B'], likely: 'B', leaving: true, asks: 'spent' }), item('Out of Spending', 1250, '10 December', null, OUT), amexIn('Into the Amex pot from Ada', 1000, '9 December', null, { likely: 'A' }), amexIn('Subscriptions to the Amex pot', 1500, '8 December', null, { likely: 'B' }),
    item('Holidays to Groceries', 5000, '11 December'), item('Into Bills', 12000, '10 December'), item('Out of Holidays', 2000, '8 December')] },
  accounts: { joint: () => [item('Into Rent', 145000, '24 December', 'R'), item('Out of Groceries', 2500, '19 December'), item('Into Holidays', 10000, '24 December', 'H', { account: 'Monzo Joint Savings' })] },
  unfinished: { amex: () => [amexIn('Groceries to the Amex pot', 8420, '14 December', 'G'), item('Out of Spending', 3000, '15 December', null, OUT)] },
  onway: { amex: () => [item('Out of Groceries', 8420, '16 December', null, { fits: ['G'], likely: 'G', leaving: true, asks: 'spent' }), item('Out of Spending', 3000, '15 December', null, OUT)] },
  more: { amex: () => [amexIn('Into the Amex pot from Ada', 5820, '17 December', null, { likely: 'A', say: true, why: 'Made while you were checking the others.' })] },
}
function firstUse() {
  const plain = [['Out of Spending', 3000], ['Into Bills', 12000], ['Out of Groceries', 1850], ['Holidays to Groceries', 5000], ['Into the Amex pot from Ben', 4260], ['Into Holidays', 7500], ['Out of Holidays', 2000], ['Into Spending', 2500], ['Groceries to the Amex pot', 6315], ['Into Subscriptions', 1099], ['Out of Bills', 4400]]
  const days = [15, 14, 13, 12, 11, 11, 10, 9, 8, 8, 7, 6, 5, 5, 4, 3, 2, 2, 1, 1].map((d) => `${d} December`).concat([30, 30, 29, 28, 28, 27, 27, 26, 26, 25, 25, 25, 24, 24, 24, 24, 24, 24, 24, 24, 24].map((d) => `${d} November`))
  return [...ITEMS.eight.amex().slice(0, 3), ...days.map((day, i) => { const [what, pence] = plain[(i * 7) % plain.length]; return item(what, pence + (i % 4) * 515, day, null, what === 'Out of Spending' ? OUT : what.includes('Amex') ? { fits: ALL, likely: what.includes('Ben') ? 'N' : 'G' } : {}) })]
}
const set = ITEMS[state] ?? { ...ITEMS.eight, ...state === 'arrives' || ['after', 'open', 'benlate', 'skipped'].includes(state) && !AMEX ? ITEMS.two : {}, ...state === 'part' && !AMEX ? ITEMS.back : {} }
let items = (set[screen] ?? Object.values(set)[0])()
items.forEach((each) => { each.root = each; each.was = each.pence })
let confirmed = ['after', 'open', 'benlate'].includes(state), showDone = state === 'open', showOld = false, moved = new Set()
const HALF = state === 'unfinished' ? waitOf('S') : null, OLD = state === 'back' ? 6 : 0
let late = state === 'arrives' ? amexIn('Into the Amex pot from Ada', 5820, '17 December', null, { likely: 'A', say: true, why: 'Made while you were checking the others.' }) : null, skipped = state === 'skipped'
if (state === 'more') { items.push(...ITEMS.two.amex().map((each) => ({ ...each, seen: true }))); items.forEach((each) => { each.root = each; each.was = each.pence }) }

// ——— What the answers come to ———
/** What each item counts for, in the order listed. One that's more than its move needs leaves the rest as a row of its own. */
const countedFor = (id) => total(items.filter((each) => each.to === id && !each.away).map((each) => each.pence))
const roomIn = (id, one) => waitOf(id).pence - total(items.filter((each) => each !== one && each.to === id).map((each) => each.pence))
const leftOf = (one) => Math.max(0, one.pence - countedFor(one.id))
function settle(list = [...items]) {
  for (const each of list) {
    if (!each.to) continue
    const room = waitOf(each.to).pence - total(items.filter((other) => other !== each && other.to === each.to).map((other) => other.pence)), counts = Math.min(each.pence, each.part ?? each.pence, Math.max(0, room))
    if (counts < each.pence && counts > 0) { items.splice(items.indexOf(each) + 1, 0, { ...each, pence: each.pence - counts, to: null, why: '', said: null, part: undefined, by: undefined, away: false, ask: true }); each.pence = counts }
  }
}
const roots = (list) => new Set(list.map((each) => each.root)).size
function answer(one, to, part, said = null) {
  // Its parts come back together first, then it's counted afresh.
  items = items.filter((each) => each === one || each.root !== one.root || each.to)
  one.pence = one.was - total(items.filter((each) => each !== one && each.root === one.root).map((each) => each.pence))
  Object.assign(one, { to, part, said, by: 'you', why: one.ask ? one.why : '', away: !!to && !!(one.leaving || one.away) })
  settle([one]) // A later answer never cuts an earlier one short.
}
settle()
// The ones to answer: they could have been for a move that's still short. What's left of a sum that was split is one too.
const mark = () => items.forEach((each) => { each.ask ??= !each.by && !each.to && !!each.likely && each.fits.some((id) => roomIn(id, each) > 0) })
mark()
const fill = (list) => list.filter((each) => each.ask && !each.by).forEach((each) => answer(each, each.leaving ? null : each.likely))
if (confirmed) fill([...items])
if (state === 'more') fill(items.filter((each) => each.seen))
if (state === 'changed') answer(items[1], null)
if (state === 'ben') { answer(items[1], 'S'); items[1].by = 'Ada' }

// ——— The list ———
const fresh = () => items.filter((each) => !each.seen)
const asking = (one) => !confirmed && !one.seen && !!one.ask
const toAnswer = () => fresh().filter((each) => each.ask && !each.by)
/** The likely answers, on the row itself. An answered row stays where it is until the list is confirmed, so nothing moves under a thumb. */
function answers(one) {
  const open = one.fits.filter((id) => roomIn(id, one) > 0), shown = open.filter((id) => id === one.likely || id === one.to)
  const chip = (words, to, said = '') => `<button type="button" class="button button--outline button--small" aria-pressed="${!!one.by && (one.to ?? '') === to && (one.said ?? '') === said}" data-for="${items.indexOf(one)}" data-to="${to}" data-said="${said}">${words}</button>`
  return `<div class="look__answers" role="group" aria-label="What ${one.what}, ${money(one.pence)}, was for">${shown.map((id) => chip(`${money(waitOf(id).pence)} ${waitOf(id).text}`, id)).join('')}${open.length > shown.length ? `<button type="button" class="button button--outline button--small" aria-haspopup="dialog" data-item="${items.indexOf(one)}">Another move</button>` : ''}${one.asks ? chip(SAID[one.asks][0], '', one.asks) : ''}${chip('None of these', '')}</div>`
}
function row(one, mayOpen = true) {
  const goes = one.to && waitOf(one.to), isPart = one.pence < one.was, rest = goes && countedFor(one.to) < goes.pence && !one.away
  const notes = [one.why, isPart ? `${one.to ? 'Part' : 'The rest'} of the ${money(one.was)}` : '', goes && !asking(one) && (one.say || rest) ? `${rest ? 'Part of the' : 'The'} ${money(goes.pence)} ${goes.text}` : '', one.away ? 'It isn’t in the Amex pot yet. North won’t move this one until it is.' : '', one.to ? '' : one.said ? SAID[one.said][2] : one.asks && !asking(one) ? 'North isn’t sure what it was for' : '', one.note && one.by === 'before' ? one.note : '', one.by === 'Ada' ? 'Ada’s answer' : ''].filter(Boolean)
  const [why, ...said] = one.why ? notes : ['', ...notes]
  const body = `<span class="look__line"><span class="look__what">${one.what}</span><span class="supporting">${one.day}</span></span><span class="look__amount">${money(one.pence)}</span>${mayOpen ? CHEVRON : '<span></span>'}
    ${why ? `<span class="note">${why}</span>` : ''}${said.length ? `<span class="note supporting">${said.join(' · ')}</span>` : ''}${one.alert ? `<span class="note look__alert">${ALERT}<span>${one.alert}</span></span>` : ''}`
  return `<li>${mayOpen ? `<button type="button" class="look__row" data-item="${items.indexOf(one)}" aria-haspopup="dialog">${body}</button>` : `<div class="look__row">${body}</div>`}${asking(one) ? answers(one) : ''}</li>`
}
const group = (tag, name, rows, cls = '') => rows.length ? `<${tag} class="look-group ${cls}"><h3>${name}</h3><ul class="look">${rows.join('')}</ul></${tag}>` : ''
const opens = (one) => one.fits.length > 0 || !!one.asks
/** What needs an answer first, then the two answers there are: what North will leave out of the moves, and the rest. */
function groups(list, tag = 'li') {
  const accounts = [...new Set(list.map((each) => each.account ?? HOME))]
  return accounts.map((account) => {
    const here = list.filter((each) => (each.account ?? HOME) === account), ask = here.filter(asking), sure = here.filter((each) => !asking(each)), counted = sure.filter((each) => each.to)
    return (accounts.length > 1 ? `<${tag} class="look-group look-group--account"><p class="supporting">${account}</p></${tag}>` : '')
      + group(tag, ask.length === 1 ? 'What was this for?' : 'What were these for?', ask.map((each) => row(each)))
      + group(tag, `Part of the ${money(whole)}`, counted.map((each) => row(each, opens(each)))) + group(tag, counted.length || ask.length ? 'Not part of it' : `Not part of the ${money(whole)}`, sure.filter((each) => !each.to).map((each) => row(each, opens(each))))
  }).join('')
}
const half = (tag = 'li') => HALF ? group(tag, 'Not finished', [`<li><div class="look__row"><span class="look__line"><span class="look__what">Spending to the Amex pot</span><span class="supporting">Today, by North</span></span><span class="look__amount">${money(HALF.pence)}</span><span></span><span class="note">It’s in Monzo Joint’s main balance. You can finish it once the rest is checked.</span></div></li>`]) : ''
const old = (tag = 'li') => OLD ? `<${tag} class="look-done"><button type="button" class="button button--quiet" aria-expanded="${showOld}" data-act="old">${OLD} checked before${CHEVRON}</button>${showOld ? group('div', 'Not part of it', ITEMS.eight.amex().slice(3).concat(item('Into Bills', 9000, '2 December')).map((each) => row(each, false))) : ''}</${tag}>` : ''
function leaves() {
  const left = WAITS.filter((one) => leftOf(one) && one !== HALF && !items.some((each) => each.away && each.to === one.id)), sum = money(total(left.map(leftOf)))
  return !left.length ? 'Leaves nothing to move.' : left.length > 3 ? `Leaves ${sum} to move, in ${left.length} moves.` : left.length === 1 ? `Leaves ${sum} ${left[0].text} to move.` : `Leaves ${sum} to move: ${listed(left.map((one) => `${money(leftOf(one))} ${one.text}`))}.`
}
const n = () => roots(fresh())
// One of the money on it was North's, so it isn't all by hand.
const title = () => state === 'north' ? 'Check 1 earlier move' : n() === 1 ? 'Check 1 move made by hand' : `Check ${n()} moves made by hand`
const unsure = () => fresh().filter((each) => each.ask && each.root === each).length
const why = () => `${n() === 1 ? 'It' : 'Some'} may be part of ${WHOLE}. ${!unsure() ? 'North has filled in what it thinks.' : unsure() === n() ? `North isn’t sure about ${n() === 1 ? 'it' : 'them'}.` : `North has filled in all but ${unsure()}, which it isn’t sure about.`}`
/** Confirm comes once every one North isn't sure of has an answer. Until then its place says how many are left, and goes to the next. */
const press = () => toAnswer().length ? `<button type="button" class="button button--outline" data-act="next">${toAnswer().length} left to answer</button>` : `<button type="button" class="button button--primary" data-act="confirm">${n() === 1 ? 'Confirm' : n() === 2 ? 'Confirm both' : `Confirm all ${n()}`}</button>`
const comes = () => toAnswer().length ? '' : `<p class="note">${leaves()}</p>`

// ——— Once it's confirmed: the moves, with what's left ———
function step(one) {
  const hand = items.filter((each) => each.to === one.id), left = leftOf(one), away = hand.find((each) => each.away), isDone = !left || moved.has(one), id = `move-${one.id}`
  const days = listed([...new Set(hand.map((each) => each.day))]), counted = countedFor(one.id)
  if (one === HALF && !moved.has(one)) return `<li class="step step--stuck"><span class="step__marker">${ALERT}</span><span class="step__line"><span class="step__text" id="${id}">${money(one.pence)} ${one.text}</span><span class="step__why">It left Spending but isn’t in the Amex pot yet. The ${money(one.pence)} is in Monzo Joint’s main balance.</span></span></li>`
  if (away) return `<li class="step step--stuck"><span class="step__marker">${ALERT}</span><span class="step__line"><span class="step__text" id="${id}">${money(one.pence)} ${one.text}</span><span class="step__why">${money(away.pence)} left ${one.text.replace('from ', '')} by hand on ${away.day} and isn’t in the Amex pot. Move it there in Monzo, from Monzo Joint’s main balance.</span></span></li>`
  if (isDone) return `<li class="step step--done"><span class="step__marker">${DONE}</span><span class="step__line"><span class="step__text" id="${id}">${money(one.pence)} ${one.text}</span><span class="supporting">${moved.has(one) ? 'Moved 09:42' : `Moved by hand ${days}`}</span></span></li>`
  const many = WAITS.filter((each) => each.how === 'north' && leftOf(each) && !moved.has(each)).length > 1 || HALF
  return `<li class="step step--todo"><span class="step__marker">${CIRCLE}</span><span class="step__line"><span class="step__text" id="${id}">${money(left)}${counted ? ' more' : ''} ${one.text}</span></span>
    ${one.how === 'north' ? '' : `<span class="step__actions"><button type="button" class="button button--quiet">Copy ${money(left)}</button></span>`}${counted ? `<span class="supporting">${money(counted)} moved by hand ${days}</span>` : ''}
    ${one.how === 'north' ? many ? `<button type="button" class="button button--outline button--small step__sent" aria-describedby="${id}" data-move="${one.id}">Move</button>` : '' : one.how === 'send' ? `<button type="button" class="button button--outline button--small step__sent" aria-describedby="${id}">Sent it</button>` : ''}</li>`
}
function moveAll() {
  const list = WAITS.filter((one) => one.how === 'north' && one !== HALF && leftOf(one) && !moved.has(one) && !items.some((each) => each.away && each.to === one.id)), sum = money(total(list.map(leftOf)))
  if (HALF && !moved.has(HALF)) return `<button type="button" class="button button--primary" data-act="finish">Finish moving ${money(HALF.pence)}</button>`
  const north = WAITS.filter((one) => one.how === 'north').length
  return !list.length ? '' : `<button type="button" class="button button--primary" data-act="all">${list.length === 1 ? `Move ${sum}` : `Move ${list.length === 2 && north > 2 || list.length > 2 && list.length < north ? `the other ${list.length}` : list.length === 2 ? 'both' : `all ${list.length}`} · ${sum}`}</button>`
}
const done = (tag) => `<${tag} class="look-done"><button type="button" class="button button--quiet" aria-expanded="${showDone}" data-act="done">${roots(items)} made by hand, checked ${state === 'benlate' ? 'by Ada ' : ''}09:41${CHEVRON}</button>${showDone ? groups(items, 'div') : ''}</${tag}>`

// ——— Moves ———
const nav24 = (path, size) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const NAV = [['Home', '<path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>'], ['Spending', '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>'], ['Plan', '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>']]
const tracker = (name, figure, meta, value) => `<li><button type="button" class="tracker figure-row${value === undefined ? ' tracker--status' : ''}"><span class="tracker__name">${name}</span><span class="tracker__figure">${figure}</span>${value === undefined ? '' : `<span class="tracker__bar" aria-hidden="true" style="--value:${value}%;--pace:45%"><span class="tracker__fill"></span><span class="tracker__pace"></span></span>`}<span class="tracker__meta supporting">${meta}</span></button></li>`
const lead = (amount, line, isDone) => `<li class="moves-lead"><p class="move-card__amount${isDone ? ' status status--item' : ''}">${amount}</p><p class="supporting">${line}</p></li>`
const part = (name, meta, list) => `<li><div class="pay-row figure-row" role="group" aria-label="${name}"><h3 class="pay-row__name">${name}</h3>${meta ? `<p class="pay-row__meta supporting">${meta}</p>` : ''}<div class="pay-row__body" style="margin:0"><ol class="steps">${list}</ol></div></div></li>`
const end = () => `<li class="look-end">${comes()}${press()}</li>`
const theList = () => `${lead(title(), why())}${half()}${groups(fresh())}${old()}${end()}`
const ROWS = 'What 8 Amex rows took from your pots', META = { 'Monzo Ada': isBen ? 'Ada’s to send, as it’s from Ada’s own account' : 'Yours to send, as it’s from your own account. North ticks this when Monzo shows it.', 'Nationwide Ben': isBen ? 'Yours to send, straight into the Amex pot' : 'Ben’s to send, straight into the Amex pot' }
const accounts = () => [...new Set(WAITS.map((one) => one.account))]
const waitingIn = (account) => WAITS.filter((one) => one.account === account)
function theMoves() {
  const isDone = WAITS.every((one) => !leftOf(one) || moved.has(one))
  return lead(isDone ? `${CHECK}${money(whole)} moved into the Amex pot` : `Move ${money(whole)} into the Amex pot`, ROWS, isDone)
    + accounts().map((account) => { const here = waitingIn(account), open = here.some((one) => leftOf(one) && !moved.has(one)); return part(account, !open ? '' : META[account] ?? (HALF && !moved.has(HALF) || items.some((each) => each.away && each.to) ? '' : 'North can move the rest for you'), here.map(step).join('')) + (account === 'Monzo Joint' && moveAll() ? `<li class="moves-all"><span class="moves-press">${moveAll()}</span></li>` : '') }).join('')
    + done('li')
}
function amexPage() {
  const current = (name) => name === 'Spending' ? ' aria-current="page"' : '', who = isBen ? 'Ben' : 'Ada'
  const pots = (label, rows) => `<h3 class="pot-group">${label}</h3><ul class="trackers card">${rows.join('')}</ul>`
  const body = confirmed ? theMoves() : theList()
  app.innerHTML = `<nav class="sidebar" aria-label="Main"><p class="wordmark">north.</p><ul>${NAV.map(([name, path]) => `<li><a href="#${name}"${current(name)}>${nav24(path, 20)}${name}</a></li>`).join('')}</ul><a class="sidebar-account" href="#account"><span class="avatar" aria-hidden="true">${who[0]}</span>${who}</a></nav>
    <main><div class="page"><div class="page-head"><div><h1 class="visually-hidden">Moves</h1><p class="date">Thursday 17 December</p><p class="supporting">Spending recorded to 16 December</p></div><a class="account" href="#account" aria-label="Account and settings, ${who}"><span class="avatar" aria-hidden="true">${who[0]}</span></a></div>
    <div class="home-grid moves-page"><section class="section"><div class="section-head"><h2 class="section-title">Moves</h2></div><ul class="moves-card card">${body}</ul></section>
    <aside class="tasks" aria-label="Pots and where they stand"><section><h2 class="quiet-heading">Pots</h2>
      ${pots('Joint', [tracker('Groceries', '£224.00 left', 'of £450.00 · 15 days left', 50), tracker('Spending', '£256.00 left', 'of £400.00 · 15 days left', 64), tracker('Subscriptions', '£0.00 spare', 'December')])}
      ${pots('Yours', [tracker('Spending', '£120.00 left', 'of £200.00 · 15 days left', 60)])}</section></aside></div></div></main>
    <nav class="tabbar" aria-label="Main">${NAV.map(([name, path]) => `<a href="#${name}"${current(name)}><span class="tab-icon">${nav24(path, 22)}</span>${name}</a>`).join('')}</nav>`
}

// ——— Payday, full screen: the list takes the place of the moves it's about ———
function funnel() {
  const segments = { own: [1, 1, 0, 0], pay: [0, 0, 0], joint: [0, 0, 0, 0, 0, 0] }[screen], count = { own: 'Your moves · 2 of 4 done', pay: 'Your moves · 0 of 3 done', joint: 'Joint pot moves · 0 of 6 done' }[screen], now = segments.indexOf(0)
  const heading = { own: `Move ${money(total(WAITS.map(leftOf)))} into your pots`, pay: 'Make up your pay', joint: 'Joint pot moves' }[screen]
  const lede = { own: 'From Monzo Ada. North can move the rest for you.', pay: `You live on £3,100.00 and £2,500.00 came in.`, joint: 'Out of Monzo Joint, into each pot. Ben’s pay and yours are both in, so North can move these when either of you says so.' }[screen]
  const skip = screen === 'joint' ? '' : '<button type="button" class="button button--quiet" data-act="skip">Skip for now</button>', left = moveAll()
  const body = skipped ? skippedEnd() : confirmed ? `<div><h1>${heading}</h1><p class="lede">${lede}</p></div><ul class="funnel-list card">${WAITS.map(step).join('')}</ul>${done('div')}<div class="funnel-actions">${left || '<button type="button" class="button button--primary">Next</button>'}${left ? skip : ''}</div>`
    : `<div><h1>${title()}</h1><p class="lede">${why()}</p></div><ul class="look-card moves-card card">${groups(fresh())}</ul>${old('div')}<div class="look-end look-end--page">${comes()}<div class="funnel-actions">${press()}${skip}</div></div>`
  app.innerHTML = `<div class="funnel-page"><header class="funnel-top"><a class="button button--quiet" href="#home">Close</a><p class="count">${count}</p></header><div class="funnel-progress" aria-hidden="true">${segments.map((isDone, i) => `<span class="${isDone ? 'is-done' : i === now ? 'is-now' : ''}"></span>`).join('')}</div><main class="funnel-body">${screen === 'joint' || skipped ? '' : '<div class="funnel-back"><button type="button" class="button button--quiet">Back</button></div>'}${body}</main></div>`
}

/** Skipped, the moves wait for the list to be confirmed: nothing here moves them, and Home opens the list again. */
function skippedEnd() {
  const line = (isDone, what, word) => `<li class="${isDone ? 'is-done' : ''}"><span>${isDone ? DONE : CIRCLE}</span><span>${what}</span><span class="supporting">${word}</span></li>`
  const open = confirmed ? WAITS.filter((one) => leftOf(one) && !moved.has(one)) : WAITS, sent = screen === 'own' ? line(true, '<strong>£1,400.00</strong> to Monzo Joint', 'Sent') + line(true, '<strong>£1,350.00</strong> to Monzo Ada', 'Sent') : ''
  return `<div><h1>${open.length} of your moves ${open.length === 1 ? 'is' : 'are'} still to make</h1><p class="lede">${confirmed ? 'Skipped ones stay on Home.' : `North can move ${open.length === 1 ? 'it' : 'them'} once you’ve checked what was made by hand. That’s on Home when you’re ready.`}</p></div>
    <ul class="funnel-list card">${sent}${open.map((one) => line(false, `<strong>${money(confirmed ? leftOf(one) : one.pence)}</strong> ${one.text}`, confirmed ? 'To move' : 'To check')).join('')}</ul><div class="funnel-actions"><button type="button" class="button button--primary">Back to Home</button></div>`
}

// ——— What was it for? ———
function sheet(one, isPart = false) {
  document.querySelector('dialog')?.remove()
  const full = one.was - total(items.filter((each) => each !== one && each.root === one.root && each.to).map((each) => each.pence)), goes = (id) => { const room = roomIn(id, one), counts = Math.min(full, room), left = room - counts, over = full - counts
    return { counts, note: one.leaving ? 'On its way to the Amex pot, so North waits for it' : over ? `Counts ${money(counts)} of the ${money(full)}` : left ? `Counts ${money(counts)} and leaves ${money(left)} to move` : `Counts ${money(counts)}` } }
  const fits = one.fits.filter((id) => goes(id).counts > 0).sort((a, b) => (b === one.to) - (a === one.to) || (b === one.likely) - (a === one.likely) || (goes(b).counts === full) - (goes(a).counts === full))
  const button = (to, label, note, said = null) => `<button type="button" class="button button--outline" aria-pressed="${one.to === to && ((one.said ?? null) === said || !!to) && (!!one.by || !one.ask)}" data-to="${to ?? ''}" data-said="${said ?? ''}"><span>${label}</span><small>${note}</small></button>`
  const target = one.to ?? fits[0]
  const body = isPart ? `<p>${one.what}, ${money(full)} on ${one.day}.</p><form class="look-part"><label for="part">How much was for the ${money(waitOf(target).pence)} ${waitOf(target).text}?</label><div class="look-part__field"><span class="amount-field"><span class="amount-field__prefix">£</span><input id="part" inputmode="decimal" autocomplete="off" value="${(goes(target).counts / 100).toFixed(2)}"></span><button type="submit" class="button button--primary">Save</button></div><p class="supporting">The rest stays on the list as its own row.</p></form>`
    : `<p>${one.what}, ${money(full)} on ${one.day}.</p><div class="answer-buttons" role="group" aria-label="What it was for">${fits.map((id) => button(id, `The ${money(waitOf(id).pence)} ${waitOf(id).text}`, goes(id).note)).join('')}${one.asks ? button(null, ...SAID[one.asks].slice(0, 2), one.asks) : ''}${button(null, 'None of these', one.alert ? 'North still asks for the full amount' : 'North may ask again for a later move')}</div>${one.to && !one.leaving ? '<button type="button" class="button button--quiet" data-part>Only some of it</button>' : ''}`
  document.body.insertAdjacentHTML('beforeend', `<dialog class="sheet sheet--sm" aria-labelledby="sheet-title"><span class="sheet__handle" aria-hidden="true"></span><div class="sheet__head"><h2 id="sheet-title" tabindex="-1" autofocus>What was it for?</h2><button type="button" class="button button--quiet button--icon" aria-label="Close" data-close>${CLOSE}</button></div><div class="sheet__body">${body}</div></dialog>`)
  const dialog = document.querySelector('dialog')
  dialog.showModal()
  const give = (to, part, said) => { dialog.close(); dialog.remove(); answer(one, to, part, said); render(); say(to ? `${one.what}: part of the ${money(whole)}` : `${one.what}: not part of it`); document.querySelector(`[data-item="${items.indexOf(one)}"]`)?.focus({ preventScroll: true }) }
  dialog.addEventListener('click', (event) => {
    const pressed = event.target.closest('button')
    if (event.target === dialog || pressed?.dataset.close !== undefined) { dialog.close(); dialog.remove(); return }
    if (pressed?.dataset.to !== undefined) give(pressed.dataset.to || null, undefined, pressed.dataset.said || null)
    if (pressed?.dataset.part !== undefined) sheet(one, true)
  })
  dialog.querySelector('form')?.addEventListener('submit', (event) => { event.preventDefault(); const typed = Math.round(Number(dialog.querySelector('#part').value.replace(/,/g, '')) * 100); if (typed > 0) give(target, typed) })
}

// ——— Working through it ———
const say = (words) => { document.getElementById('announce').textContent = words }
let clearing
function toast(words, undo) {
  document.querySelector('.toast-mock')?.remove()
  clearTimeout(clearing)
  document.body.insertAdjacentHTML('beforeend', `<div class="toast-mock"><span>${words}</span><button type="button">Undo</button></div>`)
  document.querySelector('.toast-mock button').addEventListener('click', () => { document.querySelector('.toast-mock').remove(); undo() })
  clearing = setTimeout(() => document.querySelector('.toast-mock')?.remove(), 8000)
}
app.addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  const { act, move } = button.dataset
  if (button.dataset.for) {
    const one = items[Number(button.dataset.for)]
    answer(one, button.dataset.to || null, undefined, button.dataset.said || null)
    render(); document.querySelector(`[data-for="${items.indexOf(one)}"][aria-pressed="true"]`)?.focus({ preventScroll: true })
    say(toAnswer().length ? `${toAnswer().length} left to answer` : leaves()); return
  }
  if (act === 'next') { const next = document.querySelector(`[data-for="${items.indexOf(toAnswer()[0])}"]`); next.closest('li').scrollIntoView({ block: 'center' }); next.focus({ preventScroll: true }); return }
  if (button.dataset.item) return sheet(items[Number(button.dataset.item)])
  if (act === 'confirm') {
    // Only what was on screen is confirmed. Anything made since is a list of its own, and nothing can be moved until that's confirmed too.
    const count = n()
    items.forEach((each) => { each.seen = true })
    if (late) { items.unshift(Object.assign(late, { root: late, was: late.pence })); late = null; settle(); mark() } else confirmed = true
    render(); document.documentElement.scrollTop = 0; say(`${count} checked`); if (confirmed) toast(`${count} checked`, () => { confirmed = false; items.forEach((each) => { each.seen = false }); render() }); return
  }
  if (act === 'skip') skipped = true
  if (act === 'done') showDone = !showDone
  if (act === 'old') showOld = !showOld
  if (act === 'finish') moved.add(HALF)
  if (act === 'all') WAITS.filter((one) => one.how === 'north' && leftOf(one) && !items.some((each) => each.away && each.to === one.id)).forEach((one) => moved.add(one))
  if (move) moved.add(waitOf(move))
  if (act || move) { render(); if (act === 'done' || act === 'old') document.querySelector(`[data-act="${act}"]`)?.focus() }
})
function render() { if (AMEX) amexPage(); else funnel() }
render()
if (state === 'sheet') sheet(items[1])
if (state === 'part') sheet(items[AMEX ? 1 : 0], true)
