/* global document, location, URLSearchParams, setTimeout */
// North makes the moves: Move on a row moves just that one, and the button under the list moves the rest.
// screen: amex (Moves), own (your payday moves) or joint (the joint pot moves).
// state, by what a person would read, with #20's own states beside it:
//   before · hand (something moved by hand since, so it asks once) · ticked (answered, with one ticked) · waiting (own, joint) · moving (moving, confirming) · ben (Ben pressed) · done · alldone (amex)
//   half (half-made; on amex the rest wait) · lefthalf (amex: one left part-way, now listed as North's own) · unsure (unsure; on amex the rest wait) · refused (not-moved, too little money) · failed (failed)
//   left (left) · cant (never North's) · overmove, overday, changed (the whole list refused) · stopped (Stop after this one)
//   changedme (you moved one on another device) · approve (approve-again) · off, halfoff (turned-off, and with a move half made)
//   Settings, where moving money is turned on, isn't drawn here.
// The buttons work: a press plays the moves through.
const asked = new URLSearchParams(location.search)
const pick = (name, or) => asked.get(name) ?? or
const screen = pick('screen', 'amex')
let state = pick('state', 'before')
const app = document.getElementById('app')

const money = (n) => '£' + n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const sum = (list) => list.reduce((total, m) => total + m.pence, 0) / 100
const icon = (path, cls = '') => `<svg class="${cls}" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const CIRCLE = icon('<circle cx="8" cy="8" r="5.25"/>'), WAIT = icon('<circle cx="8" cy="8" r="5.25" stroke-dasharray="2.5 2.5"/>')
const DONE = icon('<circle cx="8" cy="8" r="6.25"/><path d="M5.4 8.2l1.8 1.8 3.4-3.8"/>'), CHECK = icon('<path d="M3 8.5l3.2 3L13 4.5"/>')
const ALERT = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75M8 11.25h.01"/>'), ARC = icon('<path d="M8 2.75A5.25 5.25 0 1 1 2.75 8"/>', 'turning')
const CHEVRON = icon('<path d="M6 3.5L10.5 8 6 12.5"/>', 'chevron')
const SEAL = '<svg class="funnel-seal" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29"/><path d="M20 33l8 8 16-17"/></svg>'

// ——— The moves ———
const MOVES = {
  amex: [
    { pence: 8420, pot: 'Groceries', rows: [['GREEN GROCER', 41.2], ['MARKET HALL DELI', 28.5], ['CORNER SHOP', 14.5]] },
    { pence: 6600, pot: 'Spending', rows: [['TOY BOX', 46], ['BOOK NOOK', 20]] },
    { pence: 2199, pot: 'Subscriptions', rows: [['STREAMFLIX', 21.99]] },
  ],
  own: [{ pence: 90000, pot: 'Tax savings' }, { pence: 45000, pot: 'Holidays' }],
  joint: [['Rent', 1450], ['Groceries', 640], ['Spending', 400], ['Subscriptions', 210], ['Bills', 140], ['Holidays', 100]].map(([pot, n]) => ({ pot, pence: n * 100 })),
}
// Over the £10,000 limit for one move, which takes a bigger move than these screens usually have.
if (state === 'overmove') MOVES[screen][0] = { amex: { pence: 1040000, pot: 'Holidays', rows: [['VILLA AZUL', 10400]] }, own: { pence: 1200000, pot: 'Tax savings' }, joint: { pence: 1200000, pot: 'House deposit' } }[screen]
// What the bank shows was moved by hand and North hasn't already counted, since the last Amex moves or since payday's own days began.
const HAND = state === 'lefthalf' ? [['Out of Spending, by North', '14 December, not seen to arrive', 6600]] : !['hand', 'ticked'].includes(state) ? [] : {
  amex: [['Into the Amex pot', '14 December', 8420], ['Out of Groceries', '14 December', 9000]],
  own: [['Into Holidays', '22 December', 50000]],
  joint: [['Into Bills', '22 December', 15000], ['Into Groceries', '22 December', 70000]],
}[screen]
if (state === 'lefthalf') state = 'hand'
const moves = MOVES[screen].map((m) => ({ ...m, is: 'todo' }))
const into = screen === 'amex'
const text = (m) => `${money(m.pence / 100)} ${into ? 'from' : 'to'} ${m.pot}`
const last = moves.length - 1
const mark = (...list) => list.forEach((is, i) => { moves[i].is = is })

if (state === 'moving' || state === 'ben') mark('moved', 'moving', ...Array(last - 1).fill('held'))
if (state === 'done' || state === 'alldone') moves.forEach((m) => { m.is = 'moved' })
if (state === 'half' || state === 'halfoff') mark('moved', 'half')
if (state === 'half' && into) mark('moved', 'half', 'held')
if (['changed', 'changedme', 'approve', 'off', 'stopped'].includes(state)) mark('moved')
if (state === 'unsure') mark(...(screen === 'own' ? ['unsure'] : ['moved', 'unsure', ...into ? ['held'] : []]))
if (state === 'refused' || state === 'failed') { moves.forEach((m) => { m.is = 'moved' }); moves[into ? 0 : last].is = state }
if (state === 'ticked') moves[{ amex: 0, own: 1, joint: 4 }[screen]].is = 'ticked'
if (state === 'waiting') moves.forEach((m) => { m.is = 'early' })
// Moves that stay with the person: the reason, and whether they tick it themselves because the pot isn't linked.
// What's left of the £50,000 a day, after what this adult has already moved today.
const LIMIT = 10000, TODAY_LEFT = { amex: 150, own: 1000, joint: 2000 }[screen]
const give = (m, note, tick) => Object.assign(m, { is: 'yours', note, tick })
if (state === 'left') { moves.forEach((m) => { m.is = 'moved' }); give(moves[into ? 0 : last], 'You left this one for yourself.') }
if (state === 'overmove') give(moves[0], `Over your ${money(LIMIT)} limit for one move.`)
if (state === 'cant' && screen === 'joint') give(moves[last], 'This pot isn’t linked, so North can’t move money into it.', true)
if (state === 'cant' && into) moves.length = 0

const WHY = {
  held: () => { const first = all('half')[0] ?? all('unsure')[0]; return first && `Waits for the ${text(first)}.` },
  half: (m) => `It left ${m.pot} but isn’t in the Amex pot yet. The ${money(m.pence / 100)} is in Monzo Joint’s main balance.`,
  failed: (m) => `Monzo said no, so nothing moved. If ${m.pot} is locked, move it in Monzo.`,
  unsure: () => 'Monzo hasn’t said if this went. North is checking, so don’t move it yourself yet.',
  refused: () => ({ amex: 'Groceries holds £60.10, £24.10 short, so nothing moved.', own: 'Monzo Ada holds £380.00, £70.00 short, so nothing moved.', joint: 'Monzo Joint holds £60.00, £40.00 short, so nothing moved.' })[screen],
}
const north = () => moves.filter((m) => m.is !== 'yours')
const all = (is) => moves.filter((m) => m.is === is)
// The main button is for this one, so the others keep their own.
const stuck = () => all('half')[0] ?? all('refused')[0] ?? all('failed')[0]
const settled = (m) => m.is === 'moved' || m.is === 'ticked'
const busy = () => all('moving').length > 0

// ——— One row ———
const open = new Set()
function row(m) {
  const i = moves.indexOf(m), id = `move-${i}`
  const kind = { todo: 'todo', early: 'todo step--early', moved: 'done', ticked: 'done', moving: 'moving', held: 'held', half: 'stuck', refused: 'stuck', failed: 'stuck', unsure: 'moving' }[m.is]
  const marker = { todo: CIRCLE, early: WAIT, moved: DONE, moving: ARC, held: WAIT, half: ALERT, refused: ALERT, failed: ALERT, unsure: ARC }[m.is]
  // A box is for the person to tick; a circle only says where a move stands.
  const box = (m.is === 'todo' || m.is === 'ticked') && !OFF() && !busy() && state !== 'approve'
  const word = { ticked: 'Already done', moved: state === 'changed' && !m.inRun ? 'Moved by Ben 09:41' : 'Moved 09:41', moving: 'Moving…' }[m.is]
  const why = WHY[m.is]?.(m)
  const line = `${box ? `<label class="step__marker step__tick"><input type="checkbox" data-tick="${i}" aria-label="Already done: ${text(m)}"${m.is === 'ticked' ? ' checked' : ''}></label>` : `<span class="step__marker">${marker ?? DONE}</span>`}<span class="step__line"><span class="step__text" id="${id}">${text(m)}</span>${word ? `<span class="supporting">${word}</span>` : ''}${why ? `<span class="step__why">${why}</span>` : ''}</span>`
  let rest = ''
  // Turned off, a move is the person's to make, so it has Copy. Without Monzo's approval North can't see the pots, so it offers nothing.
  if (m.is === 'todo' && OFF()) rest = `<span class="step__actions"><button type="button" class="button button--quiet">Copy ${money(m.pence / 100)}</button></span>`
  else if (m.is === 'todo' && state !== 'approve') {
    const covers = m.rows && (m.rows.length > 1 ? `${m.rows.length} rows` : m.rows[0][0])
    const isOpen = open.has(i), rows = m.rows?.length > 1 ? `<ul class="step__rows supporting">${m.rows.map(([name, n]) => `<li><span>${name}</span><span>${money(n)}</span></li>`).join('')}</ul>` : ''
    const opener = `<span class="step__actions"><button type="button" class="button button--quiet step__covers" aria-expanded="${isOpen}" aria-describedby="${id}" data-open="${i}">${covers}${CHEVRON}</button></span>`
    rest = (covers ? rows ? opener : `<span class="step__actions supporting">${covers}</span>` : '')
      + (state !== 'hand' && (all('todo').length > 1 || stuck()) ? `<button type="button" class="button button--outline button--small step__sent" aria-describedby="${id}" data-move="${i}">Move</button>` : '')
      + (isOpen ? `<div class="step__open">${rows}</div>` : '')
  }
  if (m.is === 'failed' || m.is === 'half' && into && !OFF()) rest = `<span class="step__actions"><button type="button" class="button button--quiet" data-leave="${i}">Leave it to me</button></span>`
  if (m.is === 'refused' && into) rest = '<span class="step__actions"><button type="button" class="button button--quiet">Find £24.10</button></span>'
  return `<li class="step step--${kind}">${line}${rest}</li>`
}
// A move that stays with the person: Copy, and Sent it only where no bank will tick it.
const yours = (name, why, pence, tick) => `<li class="step step--todo"><span class="step__marker">${CIRCLE}</span><span class="step__line"><span class="step__text" id="${name}-yours">${name}</span>${why ? `<span class="step__why">${why}</span>` : ''}</span>
  <span class="step__actions"><button type="button" class="button button--quiet">Copy ${money(pence)}</button></span>${tick ? `<button type="button" class="button button--outline button--small step__sent" aria-describedby="${name}-yours">Sent it</button>` : ''}</li>`

// ——— The button for the list ———
const NOTICE = {
  overday: () => `You can move ${money(TODAY_LEFT)} more today, and these come to ${money(sum(all('todo')))}. Move some of them now.`,
  changedme: () => 'You moved one on another device, so this press moved nothing. Here’s what’s left.',
  approve: () => 'Monzo needs approving again before North can move the rest.',
  off: () => 'Moving money has been turned off for both of you. Copy these, or turn it on again.',
  halfoff: () => `Moving money has been turned off for both of you. Turn it on again and North can finish the ${money(all('half')[0].pence / 100)}.`,
  changed: () => 'Ben moved one while this was open, so your press moved nothing. Here’s what’s left.',
}
const OFF = () => state === 'off' || state === 'halfoff'
const notice = () => busy() || !NOTICE[state] ? '' : `<p class="funnel-why is-stuck">${ALERT}<span>${NOTICE[state]()}</span></p>`
function buttons() {
  const todo = all('todo'), one = stuck()
  const main = (label, act) => `<button type="button" class="button button--primary" ${act ? `data-act="${act}"` : 'disabled'}>${label}</button>`
  if (busy()) {
    const run = moves.filter((m) => m.inRun ?? true).filter((m) => ['moved', 'moving', 'held'].includes(m.is))
    return main(state === 'ben' ? 'Ben is moving these' : run.length > 1 ? `Moving ${run.findIndex((m) => m.is === 'moving') + 1} of ${run.length}…` : 'Moving…')
      + (all('held').length ? `<button type="button" class="button button--quiet" data-act="stop"${stopping ? ' disabled' : ''}>Stop after this one</button>` : '')
  }
  if (state === 'approve') return '<button type="button" class="button button--primary">Approve again</button>'
  if (OFF()) return `<button type="button" class="button button--${one ? 'primary' : 'outline'}">Turn on again</button>`
  // Unticked means not done, so the button says so.
  if (state === 'hand') { const ticked = all('ticked').length; return main(!ticked ? 'None are done' : !todo.length ? `${ticked === 2 ? 'Both' : `All ${ticked}`} are done` : todo.length === 1 ? 'The other one isn’t done' : `The other ${todo.length} aren’t done`, 'asked') }
  if (one) return main(one.is === 'half' ? `Finish moving ${money(one.pence / 100)}` : `Try ${money(one.pence / 100)} again`, 'finish')
  if (!todo.length || state === 'overday') return ''
  if (todo.length === 1) return main(`Move ${money(sum(todo))}`, 'all') // The last one has only this button.
  const count = todo.length < north().length ? `the other ${todo.length}` : todo.length === 2 ? 'both' : `all ${todo.length}`
  return main(`Move ${count} · ${money(sum(todo))}`, 'all')
}

// ——— Playing the moves through ———
let stopping = false
const say = (words) => { document.getElementById('announce').textContent = words }
function run(list) {
  stopping = false
  state = 'going'
  moves.forEach((m) => { m.inRun = list.includes(m) })
  list.forEach((m) => { m.is = 'held' })
  const next = () => {
    const m = list.find((one) => one.is === 'held')
    if (!m || stopping) {
      all('held').forEach((one) => { one.is = 'todo' })
      stopping = false
      if (moves.every(settled) && !into) state = 'done'
      render()
      say(`${all('moved').length} of ${moves.length} moved`)
      return
    }
    m.is = 'moving'
    render()
    say(`Moving ${text(m)}`)
    setTimeout(() => { m.is = 'moved'; next() }, 1100)
  }
  next()
}
app.addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  const { move, act } = button.dataset
  if (button.dataset.open) { const i = Number(button.dataset.open); if (!open.delete(i)) open.add(i); render(); document.querySelector(`[data-open="${i}"]`)?.focus() }
  if (move) run([moves[Number(move)]])
  if (act === 'all') run(all('todo'))
  if (act === 'finish') run([stuck()])
  if (act === 'stop') {
    stopping = true
    render()
    // A drawing opened mid-run has nothing playing, so finish its move here.
    if (state === 'ben' || state === 'moving') setTimeout(() => { all('moving').forEach((m) => { m.is = 'moved' }); all('held').forEach((m) => { m.is = 'todo' }); stopping = false; state = 'stopped'; render() }, 1100)
  }
  if (button.dataset.leave) { give(moves[Number(button.dataset.leave)], 'You left this one for yourself.'); render() }
  if (act === 'asked') { state = moves.every(settled) && !into ? 'done' : 'ticked'; render() }
  if (act === 'skip') { state = 'skipped'; render() }
})

app.addEventListener('change', (event) => {
  const i = event.target.dataset.tick
  if (!i) return
  moves[i].is = event.target.checked ? 'ticked' : 'todo'
  // Nothing is left to ask about.
  if (into && state === 'hand' && moves.every(settled)) state = 'ticked'
  render()
  document.querySelector(`[data-tick="${i}"]`)?.focus()
})
const SINCE = { amex: '12 December', own: '20 December', joint: '20 December' }[screen]
const byHand = () => HAND.length ? `<h3 class="hand__name">Moved by hand since ${SINCE}</h3><ul class="hand">${HAND.map(([what, day, pence]) => `<li><span class="hand__what"><span>${what}</span><span class="supporting">${day}</span></span><span>${money(pence / 100)}</span></li>`).join('')}</ul>` : ''
const TICK = `Tick any that are already done.${into ? ' If only part of one is, move the rest yourself first.' : ''}`

// ——— Moves, for the Amex ———
const nav24 = (path, size) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const NAV = [['Home', '<path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>'], ['Spending', '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>'], ['Plan', '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>']]
const tracker = (name, figure, meta, value) => `<li><button type="button" class="tracker figure-row${value === undefined ? ' tracker--status' : ''}"><span class="tracker__name">${name}</span><span class="tracker__figure">${figure}</span>${value === undefined ? '' : `<span class="tracker__bar" aria-hidden="true" style="--value:${value}%;--pace:45%"><span class="tracker__fill"></span><span class="tracker__pace"></span></span>`}<span class="tracker__meta supporting">${meta}</span></button></li>`
function amexPage() {
  const current = (name) => name === 'Spending' ? ' aria-current="page"' : '', finished = state === 'alldone'
  const part = (name, meta, list) => `<li><div class="pay-row figure-row" role="group" aria-label="${name}"><h3 class="pay-row__name">${name}</h3>${meta ? `<p class="pay-row__meta supporting">${meta}</p>` : ''}<div class="pay-row__body" style="margin:0"><ol class="steps">${list}</ol></div></div></li>`
  const pots = (label, rows) => `<h3 class="pot-group">${label}</h3><ul class="trackers card">${rows.join('')}</ul>`
  const sent = (what, when) => `<li class="step step--done"><span class="step__marker">${DONE}</span><span class="step__line"><span class="step__text">${what}</span><span class="step__state supporting">${when}</span></span></li>`
  const locked = all('yours').map((m) => yours(text(m), m.note, m.pence / 100, m.tick)).join('')
  const press = notice() + (buttons() && `<span class="moves-press">${buttons()}</span>`), only = !moves.length, total = money(only ? 89.6 : sum(moves) + 89.6)
  app.innerHTML = `<nav class="sidebar" aria-label="Main"><p class="wordmark">north.</p><ul>${NAV.map(([name, path]) => `<li><a href="#${name}"${current(name)}>${nav24(path, 20)}${name}</a></li>`).join('')}</ul><a class="sidebar-account" href="#account"><span class="avatar" aria-hidden="true">A</span>Ada</a></nav>
    <main><div class="page"><div class="page-head"><div><h1 class="visually-hidden">Moves</h1><p class="date">Thursday 17 December</p><p class="supporting">Spending recorded to 16 December</p></div><a class="account" href="#account" aria-label="Account and settings, Ada"><span class="avatar" aria-hidden="true">A</span></a></div>
    <div class="home-grid moves-page"><section class="section"><div class="section-head"><h2 class="section-title">Moves</h2></div>
      <ul class="moves-card card"><li class="moves-lead"><p class="move-card__amount${finished ? ' status status--item' : ''}">${finished ? `${CHECK}£261.79 moved into the Amex pot` : `Move ${total} into the Amex pot`}</p><p class="supporting">What ${2 + moves.reduce((n, m) => n + m.rows.length, 0)} Amex rows took from your pots</p></li>
      ${HAND.length ? `<li class="moves-hand">${byHand()}</li>` : ''}
      ${north().length ? part('Monzo Joint', state === 'hand' ? TICK : north().every(settled) || OFF() || state === 'approve' ? '' : 'North can move these for you', north().map(row).join('')) : ''}
      ${press ? `<li class="moves-all">${press}</li>` : ''}
      ${locked ? part('Yours to move in Monzo', 'North ticks this when Monzo shows it.', locked) : ''}
      ${part('Monzo Ada', finished ? '' : 'Yours to send, as it’s from your own account. North ticks this when Monzo shows it.', finished ? sent('£58.20 from Spending', 'Moved 09:46') : yours('£58.20 from Spending', '', 58.2, false))}
      ${part('Nationwide Ben', finished ? '' : 'Ben’s to send, straight into the Amex pot', finished ? sent('£31.40 from Spending', 'Made by Ben') : yours('£31.40 from Spending ', '', 31.4, true))}
      ${finished ? '<li class="moves-all is-end"><span class="moves-press"><button type="button" class="button button--primary">Done</button></span></li>' : ''}</ul></section>
    <aside class="tasks" aria-label="Pots and where they stand"><section><h2 class="quiet-heading">Pots</h2>
      ${pots('Joint', [tracker('Groceries', '£224.00 left', 'of £450.00 · 15 days left', 50), tracker('Spending', '£256.00 left', 'of £400.00 · 15 days left', 64), tracker('Subscriptions', '£0.00 spare', 'December')])}
      ${pots('Yours', [tracker('Spending', '£120.00 left', 'of £200.00 · 15 days left', 60)])}</section></aside></div></div></main>
    <nav class="tabbar" aria-label="Main">${NAV.map(([name, path]) => `<a href="#${name}"${current(name)}><span class="tab-icon">${nav24(path, 22)}</span>${name}</a>`).join('')}</nav>`
}

// ——— Payday, full screen ———
const facts = (list) => `<dl class="funnel-route">${list.map(([term, value]) => `<dt>${term}</dt><dd>${value}</dd>`).join('')}</dl>`
const SKIP = '<button type="button" class="button button--quiet" data-act="skip">Skip for now</button>'
const BACK = '<div class="funnel-back"><button type="button" class="button button--quiet">Back</button></div>'
function funnel() {
  const own = screen === 'own', made = moves.map(settled)
  let units = own ? [true, true, ...made] : made, body, count
  const finished = state === 'done'
  if (own && state === 'cant') { units = [true, false, false, false]; count = 'Your moves · 2 of 4' }
  else count = finished && own ? 'Your moves' : finished ? 'January is funded' : own ? `Your moves · ${units.filter(Boolean).length} of 4 done` : `Joint pot moves · ${made.filter(Boolean).length} of 6 done`
  const now = units.indexOf(false)

  if (own && state === 'cant') body = sendScreen()
  else if (own && (finished || state === 'skipped')) body = ownEnd(finished)
  else if (finished) body = `<div>${SEAL}</div><div><h1>January is funded</h1><p class="lede">Your £1,400 and Ben’s £1,540 are both in Monzo Joint, and the joint pot moves are made. Next payday is Thursday 28 January.</p></div><div class="funnel-actions"><button type="button" class="button button--primary">Back to Home</button></div>`
  else body = listScreen(own)
  app.innerHTML = `<div class="funnel-page"><header class="funnel-top"><a class="button button--quiet" href="#home">Close</a><p class="count">${count}</p></header><div class="funnel-progress" aria-hidden="true">${units.map((isDone, i) => `<span class="${isDone ? 'is-done' : i === now ? 'is-now' : ''}"></span>`).join('')}</div><main class="funnel-body">${body}</main></div>`
}
function listScreen(own) {
  const early = state === 'waiting', left = all('yours')
  const lede = state === 'hand' ? TICK : own ? early ? 'Ready once your £1,350.00 reaches Monzo Ada.' : 'From Monzo Ada. North can move these for you.'
    : early ? 'Ready once Ben’s £1,540.00 reaches Monzo Joint.' : 'Out of Monzo Joint, into each pot. Ben’s pay and yours are both in, so North can move these when either of you says so.'
  const press = buttons()
  return `${own ? BACK : ''}<div><h1>${own ? `Move ${money(sum(north()))} into your pots` : 'Joint pot moves'}</h1><p class="lede">${lede}</p></div>
    ${HAND.length ? `<div class="card hand-card">${byHand()}</div>` : ''}
    <ul class="funnel-list card">${north().map(row).join('')}</ul>
    ${notice()}
    <div class="funnel-actions">${press || (early || own || state !== 'overday' ? `<button type="button" class="button button--primary">${!own ? 'Back to Home' : all('todo').length || early ? 'Skip for now' : 'Next'}</button>` : '')}${own && press && !busy() && !early ? SKIP : ''}</div>
    ${left.length ? `<div class="section"><p class="pot-group">Yours to move in Monzo</p><ul class="funnel-list card">${left.map((m) => yours(text(m), m.note, m.pence / 100, m.tick)).join('')}</ul></div>` : ''}`
}
// A send between banks is unchanged: it's the person's, so it keeps Copy and Sent it.
const sendScreen = () => `${BACK}<div class="funnel-card card"><p class="supporting">Send</p><p class="funnel-amount">£1,350.00</p><p class="funnel-to">to Monzo Ada</p>${facts([['From', 'Starling Ada'], ['What it’s for', 'Tax savings and Holidays']])}<button type="button" class="button button--outline">Copy £1,350.00</button><p class="supporting"></p></div>
  <div class="funnel-actions"><button type="button" class="button button--primary">Sent it</button>${SKIP}</div>`
function ownEnd(finished) {
  const left = moves.filter((m) => !settled(m)).length
  const line = (isDone, what, word) => `<li class="${isDone ? 'is-done' : ''}"><span>${isDone ? DONE : CIRCLE}</span><span>${what}</span><span class="supporting">${word}</span></li>`
  return `${finished ? `<div class="funnel-done-head">${SEAL}<h1>Your moves are done</h1></div>` : `<div><h1>${left} of your moves ${left === 1 ? 'is' : 'are'} still to make</h1><p class="lede">Skipped ones stay on Home.</p></div>`}
    <ul class="funnel-list card">${line(true, '<strong>£1,400.00</strong> to Monzo Joint', 'Sent')}${line(true, `<strong>${money(sum(moves))}</strong> to Monzo Ada`, 'Sent')}${moves.map((m) => line(settled(m), `<strong>${money(m.pence / 100)}</strong> to ${m.pot}`, m.is === 'moved' ? 'Moved' : m.is === 'ticked' ? 'Already done' : 'To move')).join('')}
    <li class="is-waiting"><span>${WAIT}</span><span><strong>Joint pot moves</strong></span><span class="supporting">Waiting for Ben’s pay</span></li></ul><div class="funnel-actions"><button type="button" class="button button--primary">Back to Home</button></div>`
}

function render() { if (into) amexPage(); else funnel() }
render()
