/* global document, location, URLSearchParams, history, addEventListener, sectionTabs */
// Draws each screen that changes once a pot's balance and moves come from the bank. One set of pots serves every state, so a
// pot reads the same wherever it is, apart from the Spending pot in the three states about a pot holding too little.
const asked = new URLSearchParams(location.search)
const TODAY = asked.has('today') // the same screen with nothing linked
const state = asked.get('state') ?? 'payday'
const app = document.getElementById('app')
const BEN = state === 'explain-ben' // Ben's own Home; every other state is Ada's
const ME = BEN ? 'Ben' : 'Ada'

// ——— Words and marks ———
const money = (n) => (n < 0 ? '−£' : '£') + Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const short = (n) => money(n).replace(/\.00$/, '')
const icon = (path, size = 16, extra = '') => `<svg${extra} aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const CIRCLE = icon('<circle cx="8" cy="8" r="5.25"/>')
const WAIT = icon('<circle cx="8" cy="8" r="5.25" stroke-dasharray="2.5 2.5"/>')
const DONE = icon('<circle cx="8" cy="8" r="6.25"/><path d="M5.4 8.2l1.8 1.8 3.4-3.8"/>')
const CHECK = icon('<path d="M3 8.5l3.2 3L13 4.5"/>')
const ALERT = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75M8 11.25h.01"/>')
const CLOCK = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.5 1.5"/>')
const PENCIL = icon('<path d="M10.5 3.5l2 2L6 12l-2.8.8L4 10z"/>')
const CHEVRON = icon('<path d="M6 3.5L10.5 8 6 12.5"/>', 16, ' class="chevron"')
const DOWN = icon('<path d="M3.5 6L8 10.5 12.5 6"/>', 16, ' class="chevron"')
const CLOSE = icon('<path d="M4 4l8 8M12 4l-8 8"/>')
const COPY = icon('<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"/>', 20)
const DOTS = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><circle cx="3" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="13" cy="8" r="1.4"/></svg>'
const nav24 = (path, size) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const NAV = [['Home', '<path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>'], ['Spending', '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>'], ['Plan', '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>']]
// A time is "09:12" today and "16/12 21:40" on an earlier day. Payday's last check was the same morning; Home's and the pots' the evening before.
const LAST = state.startsWith('payday') ? 'last checked 09:12' : 'last checked 16/12 21:40'

// ——— The page around each screen ———
function shell(current, body) {
  app.innerHTML = `<nav class="sidebar" aria-label="Main"><p class="wordmark">north.</p>
      <ul>${NAV.map(([name, path]) => `<li><a href="#${name}"${name === current ? ' aria-current="page"' : ''}>${nav24(path, 20)}${name}</a></li>`).join('')}</ul>
      <a class="sidebar-account" href="#account"><span class="avatar" aria-hidden="true">${ME[0]}</span>${ME}</a></nav>
    <main>${body}</main>
    <nav class="tabbar" aria-label="Main">${NAV.map(([name, path]) => `<a href="#${name}"${name === current ? ' aria-current="page"' : ''}><span class="tab-icon">${nav24(path, 22)}</span>${name}</a>`).join('')}</nav>`
}
const account = `<a class="account" href="#account" aria-label="Account and settings, ${ME}"><span class="avatar" aria-hidden="true">${ME[0]}</span></a>`
const page = (title, date, basis, body, cls = '') => `<div class="page ${cls}"><div class="page-head"><div><h1 class="visually-hidden">${title}</h1><p class="date">${date}</p>${basis ? `<p class="supporting">${basis}</p>` : ''}</div>${account}</div>${body}</div>`
const MID = 'Thursday 17 December', PAYDAY = 'Thursday 24 December', OVERDUE = 'Monday 21 December', RECORDED = 'Spending recorded to 16 December'

// ——— One move ———
// by: 'tick' has Copy and Sent it, 'bank' waits for the bank, 'plan' is only the plan's amount while the bank can't be reached.
let ids = 0
function step({ text, pence, notes = [], done, undo, by = 'bank', rows, row, leave }) {
  const id = `step-${++ids}`
  if (TODAY && !done) by = 'tick'
  const line = `<span class="step__line"><span class="step__text" id="${id}">${text}</span>${notes.map((note) => `<span class="step__note supporting">${note}</span>`).join('')}${done ? `<span class="step__state supporting">${done}</span>` : ''}</span>`
  if (done) return `<li class="step step--done"><span class="step__marker">${DONE}</span>${line}${undo || TODAY ? `<button type="button" class="button button--quiet step__undo" aria-describedby="${id}">Undo</button>` : ''}</li>`
  const covers = rows ? `<button type="button" class="button button--quiet step__covers" aria-expanded="false" data-rows>${rows.length} rows${CHEVRON}</button>` : row ? `<span class="supporting">${row}</span>` : ''
  return `<li class="step step--todo${by === 'plan' ? ' step--early' : ''}"><span class="step__marker">${by === 'plan' ? WAIT : CIRCLE}</span>${line}
    ${by === 'plan' ? '' : `<span class="step__actions"><button type="button" class="button button--quiet">Copy ${money(pence)}</button>${covers}${leave ? `<button type="button" class="button button--quiet">${leave}</button>` : ''}</span>`}
    ${by === 'tick' ? `<button type="button" class="button button--outline button--small step__sent" aria-describedby="${id}">Sent it</button>` : ''}
    ${rows ? `<ul class="step__rows supporting" hidden>${rows.map(([name, p]) => `<li><span>${name}</span><span>${money(p)}</span></li>`).join('')}</ul>` : ''}</li>`
}
const steps = (list) => `<ol class="steps">${list.map(step).join('')}</ol>`
const TICKS = 'North ticks these when Monzo shows them.', TICKS_ONE = 'North ticks this when Monzo shows it.'

// ——— Payday ———
const payRow = (name, figure, meta, body = '', cls = '') => `<li><div class="pay-row figure-row ${cls}"><p class="pay-row__name">${name}</p>${figure ? `<p class="pay-row__figure">${figure}</p>` : ''}${meta ? `<p class="pay-row__meta supporting">${meta}</p>` : ''}${body ? `<div class="pay-row__body">${body}</div>` : ''}</div></li>`
const JOINT = [['Rent', 1450], ['Groceries', 640], ['Spending', 400], ['Subscriptions', 210], ['Bills', 140], ['Holidays', 100]]
const TIMES = ['09:38', '09:38', '09:39', '09:39', '09:40', '09:41']
const group = (name, line, list) => `<div><p class="pot-group">${name}${line ? `<span class="supporting" style="display:block;font-weight:400">${line}</span>` : ''}</p>${steps(list)}</div>`

function paydayPage() {
  const left = state === 'less-left', made = state === 'payday-done' || left, less = state === 'less', unlinked = state === 'payday-unlinked', lost = state === 'payday-unreachable' && !TODAY
  const allMine = made || less || unlinked
  const send = [
    { text: 'Send £1,400.00 to Monzo Joint', pence: 1400, by: 'tick', done: 'Sent 09:31', undo: true },
    { text: 'Send £1,350.00 to Monzo Ada', pence: 1350, by: 'tick', ...allMine ? { done: 'Sent 09:32', undo: true } : {} },
  ]
  const own = [['Tax savings', 900, '09:35'], ['Holidays', 450, '09:36']].map(([to, pence, at]) => lost ? { text: `${money(pence)} to ${to}`, by: 'plan' } : { text: `Move ${money(pence)} to ${to}`, pence, ...allMine ? { done: `Moved ${at}` } : {} })
  const joint = JOINT.map(([to, pence], i) => {
    const text = `Move ${money(pence)} to ${to}`, when = TODAY ? `Ada · ${TIMES[i]}` : `Moved ${TIMES[i]}`
    if (less && to === 'Groceries') return { text: 'Move £10.00 more to Groceries', pence: 10, notes: ['£630.00 moved, £10.00 less than planned'], leave: 'Leave it at £630.00' }
    if (left && to === 'Groceries') return { text: 'Move £630.00 to Groceries', pence: 630, done: 'Moved 09:38, £10.00 less than planned', undo: true }
    if (unlinked && to === 'Holidays') return { text, pence, by: 'tick' }
    if (made || less || unlinked) return { text, pence, done: when }
    if (lost) return i === 0 || to === 'Bills' ? { text, done: i === 0 ? 'Moved 23/12 16:20' : 'Moved 09:05' } : { text: `${money(pence)} to ${to}`, by: 'plan' }
    return { text, pence }
  })
  const count = (list) => `${list.filter((m) => m.done).length} of ${list.length} done`
  const lostLine = `Can’t reach Monzo, ${LAST}. These are the plan’s amounts.`
  const heading = `<div class="section-head"><h2 class="section-title month-heading">Payday for January${DOWN}</h2></div>`
  const fold = (label, body, open) => `<button type="button" class="button button--quiet steps-toggle" aria-expanded="${!!open}" data-fold>${label}${DOWN}</button><div class="payday-fold"${open ? '' : ' hidden'}>${body}</div>`
  const mine = (line) => group('From Starling Ada', '', send) + group('In Monzo Ada', line, own)
  const card = made ? `${payRow(`${CHECK}January is funded`, '', 'All 11 moves are made', TODAY ? '<button type="button" class="button button--primary">Check your pots</button>' : '', 'pay-row--outcome').replace('pay-row__name', 'pay-row__name status')}
      ${payRow('Your pay', '£3,100.00<span class="pay-row__date"> · Paid 23 December</span>', '', fold('Your 4 moves', mine(''), true))}
      ${payRow('Ben’s pay', '<span class="pay-row__date">Paid 24 December</span>', '', fold('Ben’s 1 move', steps([{ text: 'Send £1,540.00 to Monzo Joint', done: 'Sent 09:20', undo: true }])))}
      ${payRow('Joint pot moves', left ? '£2,930.00' : '£2,940.00', '', fold('6 moves', steps(joint), true))}`
    : `${payRow('Your pay', `<span class="status status--item">${CHECK}£3,100.00 in</span>`, '£2,750.00 to send · £350.00 stays in Starling Ada', `<p class="note step-count">${count([...send, ...own])}</p>${mine(TODAY || allMine ? '' : lost ? lostLine : TICKS)}`)}
      ${payRow('Ben’s pay', 'Paid 24 December', '1 of 1 move made', '', 'pay-row--other')}
      ${payRow('From Monzo Joint', '£2,940.00', TODAY ? '' : lost ? lostLine : unlinked ? 'Holidays isn’t linked, so tick it yourself.' : less ? TICKS_ONE : TICKS, `<p class="note step-count">${count(joint)}</p>${steps(joint)}`)}`
  shell('Home', page('Payday, January 2027', PAYDAY, '', `<div class="home-grid payday-page"><section class="section">${heading}<ul class="payday-card card">${card}</ul></section></div>`))
}

// ——— Do my transfers, full screen ———
function funnel() {
  const joint = state === 'joint'
  const bar = (n, now) => `<div class="funnel-progress" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<span class="${i < now ? 'is-done' : i === now ? 'is-now' : ''}"></span>`).join('')}</div>`
  const list = JOINT.map(([to, pence], i) => ({ text: `${money(pence)} to ${to}`, pence, ...i < 2 ? { done: TODAY ? `Sent ${TIMES[i]}` : `Moved ${TIMES[i]}` } : {} }))
  const body = joint ? `<div><h1>Joint pot moves</h1><p class="lede">Out of Monzo Joint, into each pot. Ben’s pay and yours are both in, so either of you can make these.${TODAY ? '' : ` ${TICKS}`}</p></div>
      <ul class="funnel-list card">${list.map(step).join('')}</ul>
      <div class="funnel-actions"><button type="button" class="button button--primary">${TODAY ? 'Sent the other 4' : 'Back to Home'}</button></div>`
    : `<div class="funnel-back"><button type="button" class="button button--quiet">Back</button></div><div class="funnel-card card">
        <p class="supporting">Move</p><p class="funnel-amount">£900.00</p><p class="funnel-to">to your Tax savings</p>
        <dl class="funnel-route"><dt>From</dt><dd>Monzo Ada</dd><dt>What it’s for</dt><dd>Set aside for the tax bill</dd>${TODAY ? '' : '<dt>Ticked</dt><dd>When Monzo shows it</dd>'}</dl>
        <button type="button" class="button button--outline">Copy £900.00</button><p class="supporting" aria-live="polite"></p></div>
      <div class="funnel-actions"><button type="button" class="button button--primary">${TODAY ? 'Sent it' : 'Next'}</button>${TODAY ? '<button type="button" class="button button--quiet">Skip for now</button>' : ''}</div>`
  app.innerHTML = `<div class="funnel-page"><header class="funnel-top"><a class="button button--quiet" href="#home">Close</a><p class="count">${joint ? 'Joint pot moves · 2 of 6' : 'Your moves · 3 of 4'}</p></header>${bar(joint ? 6 : 4, 2)}<main class="funnel-body">${body}</main></div>`
}

// ——— Pots, as trackers ———
const tracker = (name, figure, meta, bar, mark = '') => `<li><button type="button" class="tracker figure-row${bar ? '' : ' tracker--status'}"><span class="tracker__name">${name}</span><span class="tracker__figure${mark ? ' status status--item' : ''}">${mark}${figure}</span>${bar ? `<span class="tracker__bar" aria-hidden="true" style="--value:${bar[0]}%;--pace:${bar[1]}%"><span class="tracker__fill"></span><span class="tracker__pace"></span></span>` : ''}<span class="tracker__meta supporting">${meta}</span></button></li>`
const PACE = 45 // the share of December left at the end of the 17th

// ——— Moves into the Amex pot ———
function movesPage() {
  const falling = state === 'moves-falling'
  const joint = [
    { text: '£84.20 from Groceries', pence: 84.2, rows: [['GREEN GROCER', 41.2], ['MARKET HALL DELI', 28.5], ['CORNER SHOP', 14.5]] },
    falling ? { text: '£46.00 more from Spending', pence: 46, notes: ['£20.00 moved 09:41'], row: 'TOY BOX' } : { text: '£66.00 from Spending', pence: 66, rows: [['TOY BOX', 46], ['BOOK NOOK', 20]] },
    { text: '£21.99 from Subscriptions', pence: 21.99, row: 'STREAMFLIX', ...falling ? { done: 'Moved 09:41' } : {} },
    ...falling ? [{ text: '£30.00 from Holidays', done: 'Moved 09:42 · waiting for purchases to be sorted' }] : [],
  ]
  const part = (name, meta, list) => `<li><div class="pay-row figure-row"><h3 class="pay-row__name">${name}</h3><p class="pay-row__meta supporting">${meta}</p><div class="pay-row__body" style="margin:0">${steps(list)}</div></div></li>`
  const transfer = TODAY ? 'By bank transfer to Monzo Joint' : 'By bank transfer, straight into the Amex pot'
  const pots = (label, rows) => `<h3 class="pot-group">${label}</h3><ul class="trackers card">${rows.join('')}</ul>`
  shell('Spending', page('Moves', MID, RECORDED, `<div class="home-grid moves-page"><section class="section"><div class="section-head"><h2 class="section-title">Moves</h2></div>
    <ul class="moves-card card"><li class="moves-lead"><p class="move-card__amount">Move ${falling ? '£219.80' : '£261.79'} into the Amex pot</p><p class="supporting">What ${falling ? 6 : 8} Amex rows took from your pots</p></li>
      ${part('Monzo Joint', `Same account as the Amex pot${TODAY ? '' : `. ${TICKS}`}`, joint)}
      ${part('Monzo Ada', transfer + (TODAY ? '' : `. ${TICKS_ONE}`), [{ text: '£58.20 from Spending', pence: 58.2, row: 'FUEL STOP' }])}
      ${part('Nationwide Ben', transfer, [{ text: '£31.40 from Spending', pence: 31.4, row: 'BIKE SHED', by: 'tick' }])}
      ${TODAY ? '<li class="moves-all"><button type="button" class="button button--primary">Sent all 5</button></li>' : ''}</ul></section>
    <aside class="tasks" aria-label="Pots and where they stand"><section><h2 class="quiet-heading">Pots</h2>
      ${pots('Joint', [tracker('Groceries', '£224.00 left', 'of £450.00 · 15 days left', [50, PACE]), tracker('Spending', '£256.00 left', 'of £400.00 · 15 days left', [64, PACE]), tracker('Subscriptions', '£0.00 spare', 'December')])}
      ${pots('Yours', [tracker('Spending', '£120.00 left', 'of £200.00 · 15 days left', [60, PACE])])}
      ${pots('Ben’s', [tracker('Spending', '£215.00 left', 'of £280.00 · 15 days left', [77, PACE])])}</section></aside></div>`))
}

// ——— Check pots ———
function checkPage() {
  const ahead = state === 'ahead', spent = state === 'question-spent'
  // [name, what it holds, under it, what its result adds once linked, typed by hand]
  const joint = ahead ? [
    ['Amex', 558.29, '', 'ahead'], ['Bills', 214], ['Groceries', 308.2, '£224.00 left + £84.20 to move'], ['Holidays', 582], ['Rent', 0], ['Spending', 302, '£256.00 left + £46.00 to move'], ['Subscriptions', 12],
  ] : [
    ['Amex', 486.3], ['Bills', 214], ['Groceries', 308.2, spent ? 'with £84.20 to move' : '£224.00 left + £84.20 to move', spent ? 'spent' : ''], ['Holidays', 612, '', '', true], ['Rent', 0], ['Spending', 322, '£256.00 left + £66.00 to move'], ['Subscriptions', 33.99, 'with £21.99 to move'],
  ]
  const own = [['Holidays', 240], ['Spending', 178.2, '£120.00 left + £58.20 to move'], ['Tax savings', 1650]]
  const row = ([name, holds, under, kind, typed]) => {
    const hand = TODAY || typed, from = `<span class="check-ok">${CHECK}From Monzo · 09:12</span>`
    const extra = TODAY && ahead && name === 'Amex'
    const result = extra ? '<span class="check-gap"><strong>£30.00 more in Monzo</strong><span class="check-actions"><button type="button" class="button button--quiet">Move £30.00 back to Monzo Joint</button><button type="button" class="button button--quiet">Explain</button><button type="button" class="button button--quiet">Leave it</button></span></span>'
      : hand ? '<span class="check-todo">Last checked 24 November</span>'
      : kind === 'spent' ? `<span class="check-gap">${from}<span class="supporting">£30.00 counted as spent outside the Amex</span><span class="check-actions"><button type="button" class="button button--quiet">It’s something else</button></span></span>`
      : kind === 'ahead' ? `<span class="check-gap">${from}<span class="supporting">£30.00 waiting for purchases to be sorted</span></span>` : from
    return `<div class="check-row${hand ? '' : ' check-row--bank'}"><span class="check-name">${name}</span><span class="check-north">${money(extra ? 528.29 : holds)}${under ? `<small>${under}</small>` : ''}</span>${hand ? `<span class="check-input"><input aria-label="${name} in Monzo" inputmode="decimal"${extra ? ' value="558.29"' : ''}></span>` : ''}<span class="check-result">${result}</span></div>`
  }
  const block = (name, rows, foot) => `<section class="check-account card"><h2 class="section-title">${name}</h2><div><div class="check-head"><span>Pot</span><span>${TODAY || foot ? 'North has' : 'In Monzo'}</span><span>${TODAY || foot ? 'Monzo shows' : ''}</span><span>Result</span></div>${rows.map(row).join('')}</div>${foot ? `<p class="check-foot"><button type="button" class="button button--primary">${foot}</button></p>` : ''}</section>`
  const move = ahead ? '£219.80' : '£261.79'
  const count = TODAY ? '0 of 10 checked' : ahead ? '10 of 10 checked' : '9 of 10 checked'
  shell('Spending', page('Check pots', MID, RECORDED, `<div class="check-body"><h2 class="section-title">Check pots</h2><p class="supporting" style="margin-block-start:calc(-1 * var(--space-2))">Since payday, 27 November · ${count}</p>
    ${TODAY ? `<p class="check-lead">${ALERT}<span>Make the ${move} moves first, so Monzo’s figures line up · <a class="inline-action" href="#moves">Move${CHEVRON}</a></span></p>` : ''}
    ${block('Monzo Joint', joint, TODAY ? ahead ? 'Everything else matches · 6' : 'Everything matches · 7' : ahead ? '' : 'Everything matches · 1')}
    ${block('Monzo Ada', own, TODAY ? 'Everything matches · 3' : '')}
    <p class="check-others card"><span>Ben’s pots · 1 to check</span><button type="button" class="button button--quiet">Check them here${CHEVRON}</button></p></div>`))
}

// ——— Pay ———
function payPage() {
  const other = state === 'paid-other', paid = state === 'paid' || other, late = state === 'pay-overdue' || other
  const amount = '<p class="pay-amount-line"><button type="button" class="pay-amount button button--quiet" aria-label="Copy £486.30">£486.30' + COPY + '</button><span class="supporting"> · ' + (late ? 'was due' : 'due') + ' 19 December</span></p>'
  const body = paid ? `<p class="pay-record">${other ? 'Paid another way · £486.30 · 21 December' : 'Paid 17 December · £486.30 from the Amex pot'}</p>${TODAY || other ? '<p><button type="button" class="button button--quiet">Untick Paid</button></p>' : ''}`
    : `<p class="status">✓ The Amex pot covers it</p><div class="pay-step card"><p class="pay-step__name">Pay Amex</p><p class="supporting">from the Amex pot · Monzo Joint</p>
      ${TODAY ? '<button type="button" class="button button--primary">Paid it</button><p class="supporting">The next Amex upload marks this Paid by itself.</p>' : late ? '<p>Monzo doesn’t show this payment.</p><button type="button" class="button button--outline">Paid another way</button>' : '<p class="supporting">North marks this Paid when Monzo shows it.</p>'}</div>`
  shell('Spending', page('Pay the November bill', late ? OVERDUE : MID, late ? 'Spending recorded to 20 December' : RECORDED, `<div class="pay-body"><div class="section" style="gap:var(--space-1)"><h2 class="section-title" style="white-space:normal">Pay the November bill</h2>${amount}</div>${body}</div>`))
}

// ——— Home ———
// The Spending pot in the three states where it holds less than its budget has left: £400 planned, £150 spent, £80 still to move.
const POT = { lowered: { holds: 180 }, short: { holds: 50 }, empty: { holds: 80 } }[state.replace(/-(home|spending)$/, '')]
const LATE = state.startsWith('question-payday')
const UNPAID = state === 'home-overdue' // Monday 21 December, two days after the bill was due
function homePage() {
  const lost = state === 'home-unreachable' && !TODAY || state === 'pot-bills' && !TODAY || state === 'pot-groceries'
  const spending = !POT || TODAY ? POT ? tracker('Spending', '£250.00 left', 'of £400 · about £16 a day', [63, PACE]) : tracker('Spending', '£256.00 left', 'of £400 · about £16 a day', [64, PACE])
    : state.startsWith('lowered') ? tracker('Spending', '£100.00 left', 'of £400 · about £6 a day', [25, PACE])
    : state.startsWith('short') ? tracker('Spending', '£30.00 short', 'More has been spent than it holds', null, ALERT)
    : tracker('Spending', '£0.00 left', 'of £400 · nothing left to spend', [0, PACE])
  const attention = state.startsWith('short') && !TODAY
  const household = LATE ? [tracker('Groceries', '£81.00 left', 'of £450 · about £20 a day', [18, 10]), tracker('Spending', '£96.00 left', 'of £400 · about £24 a day', [24, 10]), tracker('Bills', 'Covered', '£12.00 spare · £342.00 still due', null, CHECK)]
    : UNPAID ? [tracker('Groceries', '£224.00 left', 'of £450 · about £20 a day', [50, 35]), tracker('Spending', '£256.00 left', 'of £400 · about £23 a day', [64, 35]), tracker('Bills', 'Covered', '£54.00 spare · £160.00 still due', null, CHECK), tracker('Subscriptions', 'Covered', '£0.00 spare · £12.00 still due', null, CHECK)]
    : [tracker('Groceries', '£224.00 left', 'of £450 · about £14 a day', [50, PACE]), spending, tracker('Bills', 'Covered', '£54.00 spare · £160.00 still due', null, CHECK), tracker('Subscriptions', 'Covered', '£0.00 spare · £12.00 still due', null, CHECK)]
  if (attention) household.unshift(...household.splice(1, 1))
  const yours = [BEN ? tracker('Spending', '£215.00 left', 'of £280 · about £14 a day', [77, PACE]) : UNPAID ? tracker('Spending', '£120.00 left', 'of £200 · about £10 a day', [60, 35]) : LATE ? tracker('Spending', '£34.00 left', 'of £200 · about £8 a day', [17, 10]) : tracker('Spending', '£120.00 left', 'of £200 · about £8 a day', [60, PACE])]
  const task = (title, meta, side) => `<li><button type="button" class="task-link"${title.includes('left Groceries') ? ' data-question' : ''}><span class="task-text"><span class="task-title">${title}</span><span class="task-meta supporting">${side && meta ? `Household · ${meta}` : meta.charAt(0).toUpperCase() + meta.slice(1)}</span></span>${CHEVRON}</button></li>`
  // Money to move rests on the bank's figures, so it goes while the bank can't be reached. A bill's date doesn't.
  // Once North moves money, checking what was made by hand takes the place of the question: on the moves' own row, or as a row when nothing is waiting.
  const list = (side) => [...lost || LATE || state === 'look-home-only' ? [] : [task(`Move ${POT ? '£275.79' : '£261.79'} into the Amex pot`, state === 'look-home' ? 'check 2 moves made by hand first' : 'until then, your Monzo pots show more than you have', side)], ...state === 'look-home-only' ? [task('Check 3 moves made by hand', 'North isn’t sure about 2', false)] : [], ...(state === 'question-home' || BEN) && !TODAY ? [task('£30.00 left Groceries on 15 December', 'say what it was', side)] : [],
    // Ada's row counts the household's moves and Ada's own together, so it doesn't say Household.
    ...state === 'explain-home' ? [task('2 moves to explain', 'from Groceries and your Spending', false)] : []].join('')
  const next = (title, meta, action) => `<div class="next"><div><h2>${title}</h2><p>${meta}</p></div><button type="button" class="button">${action}</button></div>`
  const card = LATE ? next('£630.00 went into Groceries', 'Household · from the joint account on 24 December', 'Say what it was')
    : UNPAID ? next('Pay the November Amex bill', 'Household · £486.30 from the Amex pot · was due 19 December<br>Monzo doesn’t show this payment.', 'Pay it')
    : next('Pay the November Amex bill', `Household · £486.30 from the Amex pot · due 19 December${lost ? '<br>Can’t check Monzo. Check the bill isn’t already paid.' : ''}`, 'Pay it')
  const stop = (what, when, cls = '') => `<li class="${cls}"><span class="m-what"><strong>${what}</strong><span class="supporting">${when}</span></span></li>`
  const events = LATE ? stop('Rent £1,450', '1 January · Household') + stop('Broadband £32', '5 January · Household') + stop('Payday', 'Thursday 28 January · in 31 days')
    : BEN ? stop('Water £128', '21 December · Household') + stop('Phone £32', '22 December · Household') + stop('Ada’s pay', 'Wednesday 23 December', 'is-other') + stop('Your pay', `<button type="button" class="button button--quiet date-edit">Thursday 24 December${PENCIL}</button>`)
    : stop('Water £128', UNPAID ? 'Today · Household' : '21 December · Household') + stop('Phone £32', '22 December · Household') + stop('Your pay', `<button type="button" class="button button--quiet date-edit">Wednesday 23 December${PENCIL}</button>`) + stop('Ben’s pay', 'Thursday 24 December', 'is-other')
  const section = (key, title, pots, status, owes, tasks) => `<section class="section owner sec-${key}" aria-labelledby="h-${key}"><div class="section-head owner-head"><h2 class="section-title" id="h-${key}">${title}</h2><button type="button" class="why-button status${status ? ' status--attention' : ''}">${status ? ALERT : CHECK}${status ? 'Needs attention' : 'On track'}</button></div>${owes}<ul class="trackers" aria-label="${title} pots">${pots.join('')}</ul>${tasks ? `<ul class="m-tasks" aria-label="${title}: things to do">${tasks}</ul>` : ''}</section>`
  const owes = lost || LATE ? '' : `<a class="owes" href="#moves"><span class="owes__text">${CLOCK}<span><strong>${BEN ? '£31.40' : '£58.20'} to send</strong> to Monzo Joint for your Amex spending</span></span>${CHEVRON}</a>`
  shell('Home', `<div class="page m-page phone-layout"><h1 class="visually-hidden">Home</h1><div class="page-head"><div><p class="m-month">December</p><p class="date">${LATE ? 'Monday 28 December' : UNPAID ? OVERDUE : MID}</p><p class="supporting">${LATE ? 'Spending recorded to 27 December' : UNPAID ? 'Spending recorded to 20 December' : RECORDED}</p>${lost ? `<p class="supporting">Can’t reach Monzo, ${LAST}</p>` : ''}</div>${account}</div>
    <div class="m-grid" id="home"><div class="m-col1"><div class="section-head m-head1"><h2 class="section-title">Coming up</h2></div><div class="m-line"><div class="m-today">${card}</div><ol class="m-events" aria-label="Coming up">${events}</ol></div></div>
      <section class="section m-todo-all" aria-labelledby="h-todo"><div class="section-head"><h2 class="section-title" id="h-todo">To do</h2></div><ul class="m-tasks" style="display:block;margin:0">${list(true)}</ul></section>
      ${section('household', 'Household', household, attention, '', list(false))}${section('ada', 'Yours', yours, false, owes, '')}</div></div>`)
  const home = document.getElementById('home')
  if (POT || state.startsWith('pot-') || state === 'explained') history.replaceState({ section: 'household' }, '')
  sectionTabs({ root: home, label: 'Home sections', panels: () => [
    { id: 'todo', name: 'To do', el: home.querySelector('.m-todo-all') },
    ...[...home.querySelectorAll('.owner')].map((el) => ({ id: el.className.match(/sec-(\w+)/)[1], name: el.querySelector('.section-title').textContent, el, status: () => el.querySelector('.why-button') })),
    { id: 'coming', name: 'Coming up', el: home.querySelector('.m-events') },
  ] })
}

// ——— Sheets ———
function sheet(title, body, foot = '', cls = '') {
  document.querySelector('dialog')?.remove()
  document.body.insertAdjacentHTML('beforeend', `<dialog class="sheet ${cls}" aria-labelledby="sheet-title"><span class="sheet__handle" aria-hidden="true"></span><div class="sheet__head"><h2 id="sheet-title" tabindex="-1" autofocus>${title}</h2><button type="button" class="button button--quiet button--icon" aria-label="Close" data-close>${CLOSE}</button></div><div class="sheet__body">${body}</div>${foot ? `<div class="sheet__foot">${foot}</div>` : ''}</dialog>`)
  document.querySelector('dialog').showModal()
}
const amountRow = (name, amount, under = '') => `<li class="pot-row"><span class="pot-row__name">${name}${under ? `<span class="supporting">${under}</span>` : ''}</span><span class="pot-row__amount">${amount}</span></li>`
const foldRow = (name, amount, tag = 'li') => `<${tag} class="pot-more"><button type="button" class="pot-fold"><span>${name}${CHEVRON}</span><span class="pot-row__amount">${amount}</span></button></${tag}>`
const potEnd = (extra = '') => `<div class="pot-end"><button type="button" class="button button--outline">Unpin from Home</button><p class="supporting">Pins on household pots show for both of you.</p></div><div class="pot-end">${extra ? `<p class="supporting">${extra}</p>` : ''}<button type="button" class="pot-link">See in Spending</button></div>`

/** The month so far, its likely end and the plan, as the app draws them. With no `end` it stops at the last recorded day. */
function chart(box, plan, now, end, height = 180) {
  const width = box.clientWidth, mini = height < 60, plot = mini ? width : width - 88, base = height - (mini ? 3 : 26), top = mini ? 3 : 29
  const y = (n) => base - n / Math.max(plan, end ?? 0) * (base - top), x = (day) => 1 + (plot - 1) * day / 31
  const run = [[0, 0], [2, .16], [5, .16], [6, .37], [9, .37], [10, .58], [13, .58], [14, .84], [16, 1]].map(([d, share]) => `${x(d)} ${y(now * share)}`)
  const last = y(end ?? 0), planY = end && Math.abs(y(plan) - last) < 18 ? last + (y(plan) > last ? 18 : -18) : y(plan), stroke = mini ? 2 : 2.5
  box.setAttribute('viewBox', `0 0 ${width} ${height}`)
  box.innerHTML = `<path d="M1 ${base}H${plot}M1 ${y(plan)}H${plot}" stroke="var(--lichen)" stroke-width="1.5"/>${end ? `<path d="M${x(16)} ${y(now)}L${plot} ${last}" fill="none" stroke="var(--oak)" stroke-width="${stroke}" stroke-dasharray="1 ${mini ? 4 : 5}" stroke-linecap="round"/>` : ''}
    <path d="M${run.join('L')}" fill="none" stroke="var(--oak)" stroke-width="${stroke}" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(16)}" cy="${y(now)}" r="${mini ? 3 : 4.5}" fill="var(--oak)" stroke="var(--paper)" stroke-width="2"/>
    ${mini ? '' : `${end ? `<text class="strong" x="${plot + 8}" y="${last + 4.5}">about ${short(end)}</text>` : ''}<text x="${plot + 8}" y="${planY + 4.5}">plan ${short(plan)}</text><text class="strong" x="${x(16)}" y="${height - 6}" text-anchor="middle">16 December</text>`}`
}
const trend = (words) => `<div class="pot-trend">${words ? `<p>${words}</p>` : ''}<svg class="trend-chart" aria-hidden="true"></svg></div>`

/** A pot holding less than its budget has left. With nothing left in it, where spending is heading says nothing useful, so that goes. The lowered figure, why, and the one line that makes the sum reach it. */
function lowPot() {
  const PLAN = 400, SPENT = 150, MOVE = 80, budget = PLAN - SPENT, left = POT.holds - MOVE, end = TODAY || left > 0 ? 290 : undefined
  const figure = TODAY ? `${money(budget)} left` : left < 0 ? `${ALERT}${money(-left)} short` : `${money(left)} left`
  sheet('Spending', `<div class="pot-answer"><p class="status status--item">${figure}</p>${TODAY ? '' : `<p>${money(budget)} of the budget is left, but the pot has ${money(POT.holds)}, with ${money(MOVE)} to move to the Amex pot.</p>`}</div>
    ${trend(end ? 'Heading for about £290, with 15 days left.' : '')}
    <ul class="pot-rows" aria-label="How this adds up">${amountRow('Planned this month', money(PLAN))}${foldRow('Spent', money(-SPENT))}${TODAY ? '' : amountRow('Not in the pot', money(left - budget))}</ul>
    ${foldRow('Not moved yet', money(MOVE), 'div')}${potEnd()}`)
  chart(document.querySelector('.trend-chart'), PLAN, SPENT, end)
}
function potGroceries() {
  const explained = state === 'explained'
  sheet('Groceries', `<div class="pot-answer"><p class="status status--item">£224.00 left</p></div>${trend('Heading for about £438, close to plan, with 15 days left.')}
    <ul class="pot-rows" aria-label="How this adds up">${amountRow('Planned this month', '£450.00')}${foldRow('Spent', '−£226.00')}</ul><div>${foldRow('Not moved yet', '£84.20', 'div')}${explained ? `<div class="pot-more"><button type="button" class="pot-fold" aria-expanded="true" data-fold><span>Moves explained${DOWN}</span><span class="pot-row__amount">£30.00</span></button><ul class="pot-rows">${amountRow('Spent outside the Amex', '−£30.00', '15 December · same as before · <button type="button" class="pot-link">Undo</button>')}</ul></div>` : ''}</div>${potEnd(explained ? '' : `Can’t reach Monzo, ${LAST}, so Groceries may have less.`)}`)
  chart(document.querySelector('.trend-chart'), 450, 226, 438)
}
function potBills() {
  const bill = (name, amount, date) => amountRow(name, amount, `${date} · <button type="button" class="pot-link">Mark paid</button>`)
  sheet('Bills', `<div class="pot-answer"><p class="status status--item">Covered, with £54.00 spare</p></div>
    <ul class="pot-rows" aria-label="How this adds up">${amountRow('In Bills', '£214.00', TODAY ? 'Checked 15 December' : `Can’t reach Monzo, ${LAST}`)}${bill('Water', '−£128.00', '21 December')}${bill('Phone', '−£32.00', '22 December')}</ul>${foldRow('Gone out', '£86.00', 'div')}${potEnd().replace(/<div class="pot-end"><button type="button" class="pot-link">.*$/, '')}`)
}

const answers = (list, main) => `<div class="answer-buttons" role="group" aria-label="Your answer">${list.map(([text, note, data = ''], i) => `<button type="button" class="button button--${main && !i ? 'primary' : 'outline'}"${data}><span>${text}</span>${note ? `<small>${note}</small>` : ''}</button>`).join('')}</div>`
const SKIP = '<button type="button" class="button button--quiet form-start" data-close>Skip for now</button>'
function question(own) {
  sheet('What was it?', `<p>${own ? '£25.00 left your Spending for Monzo Ada on 16 December.' : '£30.00 left Groceries for the joint account on 15 December.'}</p>${answers([
    ['I spent it', 'Counts as spent outside the Amex'],
    ...own ? [] : [['It went to another pot', 'Pick the pot', ' data-pots'], ['It came from what Groceries carried over', '£30.00 from earlier months']],
    ['It went to an account North can’t see', 'No record is needed here'],
    ['Something else', 'North follows Monzo’s balance'],
  ])}${SKIP}`, '', 'sheet--sm')
}
function questionPots() {
  sheet('What was it?', `<p>£30.00 left Groceries for the joint account on 15 December. Which pot did it go to?</p>${answers([
    ['Holidays', '£30.00 went in on 15 December'], ['Spending', '£30.00 went in on 15 December'],
  ])}<button type="button" class="button button--quiet form-start" data-back>Back</button>`, '', 'sheet--sm')
}
function questionIn() {
  sheet('What was it?', `<p>£30.00 went into Groceries from the joint account on 15 December.</p>${answers([
    ['It came from another pot', 'Pick the pot', ' data-pots-in'],
    ['It came from an account North can’t see', 'No record is needed here'],
    ['Something else', 'North follows Monzo’s balance'],
  ])}${SKIP}`, '', 'sheet--sm')
}
function questionPotsIn() {
  sheet('What was it?', `<p>£30.00 went into Groceries from the joint account on 15 December. Which pot did it come from?</p>${answers([
    ['Bills', '£30.00 came out on 15 December'], ['Spending', '£30.00 came out on 15 December'],
  ])}<button type="button" class="button button--quiet form-start" data-back-in>Back</button>`, '', 'sheet--sm')
}
function questionPayday() {
  sheet('What was it?', `<p>£630.00 went into Groceries from the joint account on 24 December.</p>${answers([
    ['January’s £640.00 for Groceries', 'The payday move, with £10.00 still to move'],
    ['It came from an account North can’t see', 'No record is needed here'],
    ['Something else', 'North follows Monzo’s balance'],
  ], true)}${SKIP}`, '', 'sheet--sm')
}

// ——— Moves to explain: every one waiting, each answered in the sheet above ———
function explainPage() {
  const answered = state === 'explain-answered'
  const row = (title, meta, data) => `<li><button type="button" class="task-link" ${data}><span class="task-text"><span class="task-title">${title}</span><span class="task-meta supporting">${meta}</span></span>${CHEVRON}</button></li>`
  shell('Home', page('Moves to explain', MID, RECORDED, `<section class="section explain"><h2 class="section-title">Moves to explain</h2>
    <ul class="card">${answered ? '' : row('£30.00 left Groceries', '15 December · to the joint account', 'data-question')}${row('£25.00 left your Spending', '16 December · to Monzo Ada', 'data-question-own')}</ul></section>`))
  if (answered) app.insertAdjacentHTML('beforeend', '<div class="toast-mock" role="status">£30.00 counted as spent outside the Amex.<button type="button">Undo</button></div>')
}

// ——— Spending: the month's two sides, and the pots' rows ———
function spendingPage() {
  const left = POT.holds - 80, low = left <= 0
  // [name, spent, plan, where it's heading, its line]
  const household = [['Groceries', 226, 450, 438, 'Heading for about £438, close to plan'], ['Spending', 150, 400, low ? undefined : 290, left < 0 ? `${money(-left)} short` : low ? 'Nothing left to spend' : 'Heading for about £290']]
  const side = (id, title, status, so, sentence, pots, other) => `<section class="t-section" aria-labelledby="${id}"><div class="section-head"><h2 class="section-title" id="${id}">${title}</h2><p class="status${status ? ' status--attention' : ''}">${status ? ALERT : CHECK}${status ? 'Needs attention' : 'On track'}</p><p class="t-sofar">${so}<span class="muted"> so far</span></p></div>
    <p class="t-sentence">${sentence}</p><div class="t-chartbox"><svg class="trend-chart trend-chart--side" aria-hidden="true"></svg></div>
    <div>${`<ul class="t-pots card">${pots.map(([name, spent, plan, , line]) => `<li><button type="button" class="t-pot"><span class="t-pot__name">${name}</span><span class="t-pot__figure">${money(spent)}<span class="muted"> of ${money(plan)}</span></span>${line ? `<span class="t-pot__line">${line}</span><span class="t-pot__mini"><svg class="trend-chart trend-chart--mini" aria-hidden="true"></svg></span>` : ''}</button></li>`).join('')}</ul>`}${other ? `<p class="supporting t-other">${other}</p>` : ''}</div></section>`
  shell('Spending', `<div class="page t-page phone-layout"><h1 class="visually-hidden">Spending</h1><div class="page-head"><div><p class="m-month month-heading">December${DOWN}</p><p class="date">${MID}</p><p class="supporting">${RECORDED}</p></div><div class="page-head__actions"><button type="button" class="button button--outline t-upload">Upload</button><button type="button" class="button button--outline button--icon" aria-label="More Spending options">${DOTS}</button>${account}</div></div>
    <div id="body"><div class="t-sections">${side('household', 'Household', left < 0, '£376.00', `£376.00 so far, heading for about £728 of the £850 plan.${left < 0 ? ` Spending is ${money(-left)} short.` : ''}`, household, 'Fixed costs £1,557.99 of £1,729.99 paid · 3 to come')}
      ${side('yours', 'Yours', false, '£80.00', '£80.00 so far, heading for about £155 of the £200 plan.', [['Spending', 80, 200, 155]])}</div></div></div>`)
  const body = document.getElementById('body')
  const draw = () => {
    document.querySelectorAll('.t-section:not([hidden])').forEach((el) => {
      const own = el.querySelector('#yours')
      chart(el.querySelector('.trend-chart--side'), own ? 200 : 850, own ? 80 : 376, own ? 155 : 728, el.querySelector('.trend-chart--side').clientHeight)
      el.querySelectorAll('.trend-chart--mini').forEach((box, i) => { if (box.clientWidth) chart(box, household[i][2], household[i][1], household[i][3], 34) })
    })
  }
  sectionTabs({ root: body, label: 'Spending sections', panels: () => [...body.querySelectorAll('.t-section')].map((el) => { const title = el.querySelector('.section-title'); return { id: title.id, name: title.textContent, el, status: () => el.querySelector('.status') } }), onShow: draw })
  addEventListener('resize', draw)
  draw()
}

// ——— Settings, and ending the connection ———
function connections() {
  const row = (name, meta, amount, pot) => `<li${pot ? ' class="is-pot"' : ''}><span>${pot ? name : `<strong>${name}</strong>`}<span class="supporting">Linked to ${meta}</span></span><span class="supporting">${money(amount)}</span></li>`
  const pots = (list) => list.map(([name, amount]) => row(name, name, amount, true)).join('')
  shell('', page('Settings', MID, '', `<h2 class="section-title">Settings</h2><p class="crumbs">Settings${CHEVRON}Accounts &amp; pots</p><section class="connection"><h3 class="section-title">Connections</h3>
    <p class="supporting">Ada’s Monzo · Last checked 09:12 · Approve again by 14 March</p>
    <ul class="card">${row('Joint account', 'Monzo Joint', 1204.1)}${pots([['Amex', 486.3], ['Bills', 214], ['Groceries', 308.2], ['Holidays', 612], ['Rent', 0], ['Spending', 322], ['Subscriptions', 33.99]])}${row('Own account', 'Monzo Ada', 62.15)}${pots([['Holidays', 240], ['Spending', 178.2], ['Tax savings', 1650]])}</ul>
    <div class="connection__actions"><button type="button" class="button button--outline">Check now</button><button type="button" class="button button--outline">Disconnect</button></div></section>`))
  sheet('Disconnect Monzo?', `<p>${TODAY ? 'North’s access ends now and your pots go back to balances you type.' : 'North’s access ends now, your pots go back to balances you type and moves you tick, and nothing already done is lost.'}</p>
    <div role="radiogroup" aria-label="What North has read"><label class="radio"><input type="radio" name="read" checked>Keep what North has read</label><label class="radio"><input type="radio" name="read">Delete it</label></div>`,
  '<button type="button" class="button button--quiet" data-close>Cancel</button><button type="button" class="button button--primary">Disconnect</button>')
}

// ——— Which screen, then the few things that work ———
if (state.startsWith('less') || state.startsWith('payday')) paydayPage()
else if (state === 'funnel' || state === 'joint') funnel()
else if (state.startsWith('moves')) movesPage()
else if (state === 'check' || state === 'ahead' || state === 'question-spent') checkPage()
else if (state.startsWith('pay-') || state === 'pay' || state.startsWith('paid')) payPage()
else if (state === 'explain' || state === 'explain-answered') explainPage()
else if (state.endsWith('-spending')) {
  // The month's trend has its own styles, which would change the other screens.
  const styles = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '../spending/trends.css', onload: spendingPage })
  document.querySelector('link[href="bank.css"]').before(styles)
}
else if (state === 'disconnect') connections()
else {
  homePage()
  if (POT && !state.endsWith('-home')) lowPot()
  ;({ 'pot-bills': potBills, 'pot-groceries': potGroceries, explained: potGroceries, question, 'question-pots': questionPots, 'question-pots-in': questionPotsIn, 'question-payday': questionPayday })[state]?.()
}

const toggle = (button) => { const open = button.getAttribute('aria-expanded') !== 'true'; button.setAttribute('aria-expanded', open); return open }
addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  if (button.matches('[data-rows]')) button.closest('.step').querySelector('.step__rows').hidden = !toggle(button)
  if (button.matches('[data-fold]')) button.nextElementSibling.hidden = !toggle(button)
  if (button.matches('[data-close]')) button.closest('dialog').close()
  if (button.matches('[data-question], [data-back]')) question()
  if (button.matches('[data-question-own]')) question(true)
  if (button.matches('[data-pots]')) questionPots()
  if (button.matches('[data-back-in]')) questionIn()
  if (button.matches('[data-pots-in]')) questionPotsIn()
})
