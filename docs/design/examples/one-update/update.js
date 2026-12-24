/* global document, location, URLSearchParams, addEventListener, sectionTabs */
// How fresh each account is, on Home and in its list, and the one Update that goes through what's due. One set of accounts
// serves every state. Ada's Starling has no pots, so North holds no balance for it and it isn't listed.
const asked = new URLSearchParams(location.search)
const TODAY = asked.has('today') // Home as the app has it now
const state = asked.get('state') ?? 'due'
const app = document.getElementById('app')
const BEN = state.startsWith('ben') // Ben's own North; every other state is Ada's
const ME = BEN ? 'Ben' : 'Ada', OTHER = BEN ? 'Ada' : 'Ben'

// ——— Words and marks ———
const icon = (path, size = 16, extra = '') => `<svg${extra} aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const CIRCLE = icon('<circle cx="8" cy="8" r="5.25"/>')
const DONE = icon('<circle cx="8" cy="8" r="6.25"/><path d="M5.4 8.2l1.8 1.8 3.4-3.8"/>')
const CHECK = icon('<path d="M3 8.5l3.2 3L13 4.5"/>')
const CLOCK = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.5 1.5"/>')
const ALERT = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75M8 11.25h.01"/>')
const PENCIL = icon('<path d="M10.5 3.5l2 2L6 12l-2.8.8L4 10z"/>')
const CHEVRON = icon('<path d="M6 3.5L10.5 8 6 12.5"/>', 16, ' class="chevron"')
const CLOSE = icon('<path d="M4 4l8 8M12 4l-8 8"/>')
const FILE = icon('<path d="M9.5 2H4.75a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h6.5a1 1 0 0 0 1-1V4.5z"/><path d="M9.5 2v2.5h2.75M6 8.5h4M6 11h4"/>')
const SEAL = '<svg class="funnel-seal" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29"/><path d="M20 33l8 8 16-17"/></svg>'
const nav24 = (path, size) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const NAV = [['Home', '<path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>'], ['Spending', '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>'], ['Plan', '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>']]
const both = (computer, phone) => `<span class="on-computer">${computer}</span><span class="on-phone">${phone}</span>`

// ——— The accounts ———
// A time is "09:12" today and "16/12 21:05" on an earlier day. The Amex is due each new day, so last night's upload is due this morning.
const base = state.replace(/^(list|ben)-/, '').replace(/-(done|open)$/, '')
const ENDED = base === 'ended', LOST = base === 'lost', RENEW = base.startsWith('renew'), BEHIND = base === 'behind'
const FRESH = ['fresh', 'nothing-new', 'renew'].includes(base) || LOST
const AMEX_ONLY = ['amex', 'renew-due'].includes(base)
const CHECKING = state === 'checking'
const NOTHING_NEW = base === 'nothing-new'
const OLD = '16/12 21:40'
const APPROVE = '../account-setup/setup.html?state=again' // straight to approving; -early is before access ends
const SAVED = asked.get('saved') // the typed balance, once saved here
const CHASE_DUE = !(FRESH || AMEX_ONLY || BEHIND || ENDED || SAVED)
/** One account: its name, what it was last updated by and when, whether it's due, and what pressing it does. */
const accounts = (() => {
  const amex = BEHIND ? 'Uploaded · 11/12 20:05' : NOTHING_NEW ? 'Nothing new · 09:16' : FRESH ? 'Uploaded · 08:50' : 'Uploaded · 16/12 21:05'
  const monzo = LOST ? `Can’t reach Monzo, last checked ${OLD}` : ENDED ? `From Monzo · ${OLD}` : CHECKING ? 'Checking…' : 'From Monzo · 09:12'
  return [
    { name: 'Amex', meta: amex, due: !FRESH, opens: 'computer' },
    { name: 'Monzo Joint', meta: monzo, due: ENDED || LOST },
    { name: 'Monzo Ada', meta: monzo, due: ENDED || LOST, of: 'Ada' },
    { name: 'Chase Ada', meta: SAVED && !BEN ? 'Typed · 09:17' : CHASE_DUE ? 'Typed · 09/11 18:40' : 'Typed · 02/12 20:15', due: CHASE_DUE, opens: 'any', of: 'Ada' },
    { name: 'Nationwide Ben', meta: SAVED && BEN ? 'Typed · 09:17' : 'Typed · 28/11 10:05', opens: 'any', of: 'Ben' },
  ]
})()
const mine = accounts.filter((a) => a.of !== OTHER), due = mine.filter((a) => a.due)

/** The one line under the date. Access that has ended comes first, then a bank that can't be reached, then access that ends within 14 days, then what's out of date. */
const freshness = (() => {
  if (ENDED && !BEN) return ['Approve Monzo again']
  if (LOST) return [`Can’t reach Monzo, last checked ${OLD}`, 'Can’t reach Monzo']
  if (RENEW && !BEN) return ['Approve Monzo again by 29 December']
  if (due.length) return [`${due.length} of ${mine.length} accounts out of date`, `${due.length} of ${mine.length} out of date`]
  return ['All up to date']
})()

// ——— Home ———
const tracker = (name, figure, meta, bar, mark = '') => `<li><button type="button" class="tracker figure-row${bar ? '' : ' tracker--status'}"${name === 'Emergency' ? ' data-open="pot"' : ''}><span class="tracker__name">${name}</span><span class="tracker__figure${mark ? ' status status--item' : ''}">${mark}${figure}</span>${bar ? `<span class="tracker__bar" aria-hidden="true" style="--value:${bar[0]}%;${bar[1] ? `--pace:${bar[1]}%` : ''}"><span class="tracker__fill"></span>${bar[1] ? '<span class="tracker__pace"></span>' : ''}</span>` : ''}<span class="tracker__meta supporting">${meta}</span></button></li>`
const PACE = 45 // the share of December left at the end of the 17th
const EMERGENCY = accounts.find((a) => a.name === 'Chase Ada').due
function homePage() {
  const unread = ENDED || LOST
  const recorded = BEHIND ? '10 December' : FRESH && !NOTHING_NEW ? '16 December' : '15 December'
  const link = (text, where) => `<button type="button" class="button button--quiet basis-link ${where}" data-open="list">${text}${CHEVRON}</button>`
  const basis = TODAY ? `<p class="supporting">Spending recorded to ${recorded}</p>`
    : `<p class="supporting basis-linked${RENEW && !BEN ? ' basis-linked--long' : ''}"><span>${both(`Latest transaction ${recorded}`, `Latest ${recorded}`)}</span>${freshness[1] ? link(freshness[0], 'on-computer') + link(freshness[1], 'on-phone') : link(freshness[0], '')}</p>`
  const household = BEHIND ? [tracker('Groceries', 'Up to £224.00 left', 'of £450 · before 6 days of Amex', [50]), tracker('Spending', 'Up to £253.00 left', 'of £400 · before 6 days of Amex', [63])]
    : [tracker('Groceries', '£224.00 left', 'of £450 · about £14 a day', [50, PACE]), tracker('Spending', '£253.00 left', 'of £400 · about £16 a day', [63, PACE])]
  household.push(tracker('Bills', 'Covered', '£54.00 spare · £160.00 still due', null, CHECK), tracker('Subscriptions', 'Covered', '£0.00 spare · £12.00 still due', null, CHECK))
  // Less than North expects comes off what Ben has left, unless it was something else.
  const left = 215 - (SAVED && !asked.has('other') ? Math.max(0, 246.4 - Number(SAVED.replace(',', ''))) : 0)
  const yours = BEN ? [tracker('Spending', `£${left.toFixed(2)} left`, `of £280 · about £${Math.round(left / 15)} a day`, [Math.round(left / 2.8), PACE])]
    : [tracker('Spending', '£120.00 left', 'of £200 · about £8 a day', [60, PACE]), tracker('Emergency', `£${SAVED ?? '2,400.00'}`, EMERGENCY && !TODAY ? 'Typed 09/11 18:40, so it may have changed' : 'Chase Ada')]
  const task = (title, meta, href) => `<li><${href ? `a href="${href}"` : 'button type="button"'} class="task-link"><span class="task-text"><span class="task-title">${title}</span><span class="task-meta supporting">${meta}</span></span>${CHEVRON}</${href ? 'a' : 'button'}></li>`
  // The daily nudge: on the computer only, last, and only for what's due. Access that has ended is worth a row on any screen.
  const byHand = due.filter((a) => a.opens), only = byHand.length === 1
  const nudge = TODAY || BEHIND || !byHand.length ? '' : task(only ? 'Upload Amex transactions' : `Update ${byHand.length} accounts`, only ? 'Last uploaded 16 December, or say there’s nothing new' : byHand.map((a) => a.name).join(' and '), `update.html?state=${only ? 'update-amex' : 'update'}`)
  const approve = ENDED && !BEN ? task('Approve Monzo again', 'North can’t say what to move until you do', APPROVE) : ''
  const move = (side) => unread || BEHIND ? '' : task('Move £261.79 into the Amex pot', `${side ? 'Household · u' : 'U'}ntil then, your Monzo pots show more than you have`)
  const next = (title, meta, action) => `<div class="next"><div><h2>${title}</h2><p>${meta}</p></div><button type="button" class="button">${action}</button></div>`
  // Uploading needs a computer, so on the phone it doesn't lead and the bill keeps the card.
  const bill = next('Pay the November Amex bill', `Household · £486.30 from the Amex pot · due 19 December${unread ? '<br>Can’t check Monzo. Check the bill isn’t already paid.' : ''}`, 'Pay it')
  const card = BEHIND ? `<div class="on-computer">${next('Upload Amex transactions', 'Household · 6 days aren’t in yet', 'Upload')}</div><div class="on-phone">${bill}</div>` : bill
  const stop = (what, when, cls = '') => `<li class="${cls}"><span class="m-what"><strong>${what}</strong><span class="supporting">${when}</span></span></li>`
  const date = (text) => `<button type="button" class="button button--quiet date-edit">${text}${PENCIL}</button>`
  const events = (BEHIND ? stop('Amex bill £486.30', 'Due 19 December · Household', 'on-computer') : '') + stop('Water £128', '21 December · Household') + stop('Phone £32', '22 December · Household')
    + (BEN ? stop('Ada’s pay', 'Wednesday 23 December', 'is-other') + stop('Your pay', date('Thursday 24 December')) : stop('Your pay', date('Wednesday 23 December')) + stop('Ben’s pay', 'Thursday 24 December', 'is-other'))
  const status = (late) => late ? `<button type="button" class="why-button status status--incomplete">${CLOCK}Not up to date</button>` : `<button type="button" class="why-button status">${CHECK}On track</button>`
  const section = (key, title, pots, late, owes, tasks) => `<section class="section owner sec-${key}" aria-labelledby="h-${key}"><div class="section-head owner-head"><h2 class="section-title" id="h-${key}">${title}</h2>${status(late)}</div>${owes}<ul class="trackers" aria-label="${title} pots">${pots.join('')}</ul>${tasks ? `<ul class="m-tasks" aria-label="${title}: things to do">${tasks}</ul>` : ''}</section>`
  const owes = unread || BEHIND ? '' : `<a class="owes" href="#moves"><span class="owes__text">${CLOCK}<span><strong>${BEN ? '£31.40' : '£58.20'} to send</strong> to Monzo Joint for your Amex spending</span></span>${CHEVRON}</a>`
  app.innerHTML = `<nav class="sidebar" aria-label="Main"><p class="wordmark">north.</p>
      <ul>${NAV.map(([name, path], i) => `<li><a href="#${name}"${i ? '' : ' aria-current="page"'}>${nav24(path, 20)}${name}</a></li>`).join('')}</ul>
      <a class="sidebar-account" href="#account"><span class="avatar" aria-hidden="true">${ME[0]}</span>${ME}</a></nav>
    <main><div class="page m-page phone-layout"><h1 class="visually-hidden">Home</h1><div class="page-head"><div><p class="m-month">December</p><p class="date">Thursday 17 December</p>${basis}</div><a class="account" href="#account" aria-label="Account and settings, ${ME}"><span class="avatar" aria-hidden="true">${ME[0]}</span></a></div>
    <div class="m-grid" id="home"><div class="m-col1"><div class="section-head m-head1"><h2 class="section-title">Coming up</h2></div><div class="m-line"><div class="m-today on-computer">${card}</div><ol class="m-events" aria-label="Coming up">${events}</ol></div></div>
      <section class="section m-todo-all" aria-labelledby="h-todo"><div class="section-head"><h2 class="section-title" id="h-todo">To do</h2></div><div class="on-phone">${card}</div><ul class="m-tasks" style="display:block;margin:0">${approve}${move(true)}</ul></section>
      ${section('household', 'Household', household, BEHIND, '', approve + move(false) + nudge)}${section('ada', 'Yours', yours, false, owes, '')}</div></div></main>
    <nav class="tabbar" aria-label="Main">${NAV.map(([name, path], i) => `<a href="#${name}"${i ? '' : ' aria-current="page"'}><span class="tab-icon">${nav24(path, 22)}</span>${name}</a>`).join('')}</nav>`
  // sections.js moves the date out of the phone's pinned title row as it loads, so it loads once there is a page.
  document.body.append(Object.assign(document.createElement('script'), { src: '../sections.js', onload: homeTabs }))
}
function homeTabs() {
  const home = document.getElementById('home')
  sectionTabs({ root: home, label: 'Home sections', panels: () => [
    { id: 'todo', name: 'To do', el: home.querySelector('.m-todo-all') },
    ...[...home.querySelectorAll('.owner')].map((el) => ({ id: el.className.match(/sec-(\w+)/)[1], name: el.querySelector('.section-title').textContent, el, status: () => el.querySelector('.why-button') })),
    { id: 'coming', name: 'Coming up', el: home.querySelector('.m-events') },
  ] })
}

// ——— Sheets ———
function sheet(title, body, foot = '') {
  document.querySelector('dialog')?.remove()
  document.body.insertAdjacentHTML('beforeend', `<dialog class="sheet" aria-labelledby="sheet-title"><span class="sheet__handle" aria-hidden="true"></span><div class="sheet__head"><h2 id="sheet-title" tabindex="-1" autofocus>${title}</h2><button type="button" class="button button--quiet button--icon" aria-label="Close" data-close>${CLOSE}</button></div><div class="sheet__body">${body}</div>${foot ? `<div class="sheet__foot">${foot}</div>` : ''}</dialog>`)
  document.querySelector('dialog').showModal()
}

/** Every account with what it was last updated by and when: what's out of date first, then the rest, then the other adult's. */
function accountList() {
  const row = ({ name, meta, due: late, opens, of }) => {
    const text = (extra = '') => `<span class="task-text"><span class="task-title">${name}</span><span class="task-meta supporting">${meta}${extra}</span></span>`
    if (!opens || of === OTHER) return `<li><div class="task-link">${text()}</div></li>`
    const press = () => `<button type="button" class="task-link" data-open="${name}">${text()}${CHEVRON}</button>`
    return `<li>${opens === 'any' ? press() : `<div class="on-computer">${press()}</div><div class="on-phone"><div class="task-link">${text(late ? ' · needs a computer' : '')}</div></div>`}</li>`
  }
  const group = (title, list) => list.length ? `<section><h3 class="pot-group">${title}</h3><ul>${list.map(row).join('')}</ul></section>` : ''
  const fix = ENDED || RENEW && !BEN ? `<section class="account-fix"><span class="task-text"><span class="task-title">Ada’s Monzo</span><span class="task-meta supporting">${BEN ? 'Ada needs to approve Monzo again' : ENDED ? 'North can’t check Monzo until you approve it again' : 'Approve again by 29 December'}</span></span>${BEN ? '' : `<a class="button button--outline button--small" href="${ENDED ? APPROVE : `${APPROVE}-early`}">Approve again</a>`}</section>` : ''
  const fine = mine.filter((a) => !a.due), theirs = accounts.filter((a) => a.of === OTHER)
  const check = (cls, kind = 'outline') => `<button type="button" class="button button--${kind} ${cls}"${CHECKING ? ' disabled' : ' data-check'}>${CHECKING ? 'Checking…' : 'Check now'}</button>`
  // Update is for something a person has to bring in. When only the banks can be asked again, it's Check now, as on the phone.
  const walk = due.some((a) => a.opens)
  sheet('Accounts', `<div class="accounts">${fix}${group('Out of date', due)}${group('Up to date', fine)}${group(`${OTHER}’s`, theirs)}</div>`,
    walk ? `<a class="button button--primary on-computer" href="update.html?state=${due.filter((a) => a.opens).length === 1 ? 'update-amex' : 'update'}">Update</a>${check('on-phone')}` : check(''))
}

/** Emergency, whose balance was typed more than a month ago. */
const potPanel = () => sheet('Emergency', `<div class="pot-answer"><p class="status status--item">£2,400.00</p><p class="supporting">Typed 09/11 18:40, so it may have changed</p></div>
  <p><button type="button" class="button button--outline" data-open="Chase Ada">Check balance</button></p>`)

// ——— A typed balance, as Check pots has it ———
// Chase holds savings. Nationwide holds what Ben spends, so less in it counts as spent outside the Amex.
const TYPED = BEN ? { account: 'Nationwide Ben', bank: 'Nationwide', pot: 'Spending', pence: 24640, note: '£215.00 left + £31.40 to move', last: '28/11 10:05', spending: true }
  : { account: 'Chase Ada', bank: 'Chase', pot: 'Emergency', pence: 240000, last: '09/11 18:40' }
const pounds = (n) => (Math.abs(n) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const checkTable = (value = '') => `<section class="check-account card"><div><div class="check-head"><span>Pot</span><span>North has</span><span>${TYPED.bank} shows</span><span>Result</span></div>
  <div class="check-row"><span class="check-name">${TYPED.pot}</span><span class="check-north">£${pounds(TYPED.pence)}${TYPED.note ? `<small>${TYPED.note}</small>` : ''}</span><span class="check-input"><input aria-label="${TYPED.pot} in ${TYPED.bank}" inputmode="decimal" value="${value}"></span><span class="check-result" aria-live="polite"></span></div></div>
  <div class="check-foot"></div></section>`
function checkTyped() {
  const input = document.querySelector('.check-input input')
  if (!input) return
  const pence = input.value.trim() ? Math.round(Number(input.value.replace(/[£,]/g, '')) * 100) : TYPED.pence, gap = pence - TYPED.pence
  const wrong = Number.isNaN(gap) || pence < 0, foot = document.querySelector('.check-foot')
  document.querySelector('.check-result').innerHTML = wrong ? `<span class="status">${ALERT}Enter it like 1240.00</span>`
    : gap ? `£${pounds(gap)} ${gap > 0 ? 'more' : 'less'} in ${TYPED.bank}`
    : input.value.trim() ? `<span class="check-ok">${CHECK}Matches</span>` : `<span class="check-todo">Last checked ${TYPED.last}</span>`
  // Saving goes on, as Leave it does today; saying why is up to them. A pot that holds less can still be topped up.
  const to = state.startsWith('update') ? 'update-done' : BEN ? 'ben-due' : FRESH ? 'fresh' : 'amex'
  const outside = TYPED.spending && gap < 0, quiet = (text, data = '') => `<button type="button" class="button button--quiet"${data}>${text}</button>`
  foot.innerHTML = wrong ? '' : `<button type="button" class="button button--primary" data-go="${to}&saved=${pounds(pence)}">${gap ? 'Save' : 'Still'} £${pounds(pence)}</button>${outside ? `${quiet('It’s something else', ` data-go="${to}&saved=${pounds(pence)}&other"`)}<p class="supporting">The £${pounds(gap)} will be recorded as spent outside the Amex.</p>` : `${gap < 0 ? quiet('Top up') : ''}${gap ? quiet('Explain') : ''}`}`
  foot.hidden = wrong
}

// ——— Update, one step at a time ———
function flow() {
  const only = state === 'update-amex' // The Amex is all that's due, so there's one step.
  const typed = state.startsWith('update-typed'), nothing = state === 'update-nothing', end = ['update-done', 'update-part', 'update-lost'].includes(state)
  const step = typed || nothing ? 1 : 0, steps = only ? 1 : 2
  // The banks are asked as it opens, and nobody waits for them.
  const checked = state === 'update' || only ? `<span role="status">Checking Monzo…</span>` : `${CHECK}<span role="status">From Monzo · 09:14</span>`
  const top = `<header class="funnel-top"><a class="button button--quiet" href="update.html?state=due">Close</a>${end ? '' : `<p class="count">Update${only ? '' : ` · ${step + 1} of ${steps}`}</p>`}</header>
    ${end || only ? '' : `<div class="funnel-progress" aria-hidden="true">${Array.from({ length: steps }, (_, i) => `<span class="${i < step ? 'is-done' : i === step ? 'is-now' : ''}"></span>`).join('')}</div>`}${end ? '' : `<p class="flow-checked supporting">${checked}</p>`}`
  const actions = (main, quiet) => `<div class="funnel-actions">${main}${quiet ? `<span class="row">${quiet}</span>` : ''}</div>`
  const skip = (to) => `<button type="button" class="button button--quiet" data-go="${to}">Skip for now</button>`
  let body
  if (end) {
    const row = (name, meta, ok = true) => `<li class="step step--${ok ? 'done' : 'todo'}"><span class="step__marker">${ok ? DONE : CIRCLE}</span><span class="step__line"><span class="step__text">${name}</span><span class="supporting">${meta}</span></span></li>`
    // What was done on the way here, or the state's own: the Amex uploaded, skipped or nothing new, and Chase typed or skipped.
    const amex = asked.get('amex') ?? (state === 'update-part' ? 'skipped' : 'uploaded'), chase = asked.get('chase'), lost = state === 'update-lost'
    const left = (amex === 'skipped') + (chase === 'skipped')
    const monzo = lost ? 'Can’t reach Monzo, last checked 09:12' : 'From Monzo · 09:14'
    const title = lost ? 'Monzo couldn’t be checked' : left ? `${left === 1 ? '1 account is' : `${left} accounts are`} still out of date` : 'All up to date'
    const amexSaid = { skipped: 'Skipped · uploaded 16/12 21:05', nothing: 'Nothing new · 09:16', uploaded: '3 new transactions · 09:16' }[amex]
    const home = `update.html?state=${lost ? 'lost' : left ? amex === 'skipped' && !chase ? 'amex' : 'due' : amex === 'nothing' ? 'nothing-new' : 'fresh'}${SAVED ? `&saved=${SAVED}` : ''}`
    body = `<div${left || lost ? '' : ' class="funnel-done-head"'}>${left || lost ? '' : SEAL}<h1>${title}</h1>${lost ? '<p class="lede">North will keep trying. There’s nothing for you to do.</p>' : ''}</div>
      <ul class="funnel-list card" style="padding:var(--space-2) var(--space-5)">${row('Amex', amexSaid, amex !== 'skipped')}${row('Monzo Joint', monzo, !lost)}${row('Monzo Ada', monzo, !lost)}${row('Chase Ada', chase ? 'Skipped · typed 09/11 18:40' : 'Typed · 09:17', !chase)}</ul>
      ${amex === 'uploaded' ? actions('<button type="button" class="button button--primary">Sort 1 transaction</button>', `<a class="button button--quiet" href="${home}">Back to Home</a>`)
        : actions(`<a class="button button--primary" href="${home}">Back to Home</a>`)}`
  } else if (state === 'update-uploaded') {
    body = `<div><h1>Amex</h1></div><div class="upload-card card"><div class="upload-result"><p role="status"><strong>3 new transactions</strong><span class="supporting">December bill so far · latest transaction 16 December · activity.xlsx</span></p>
        <p class="count-line">2 placed for you · 1 to sort</p><p class="upload-check">${CHECK}<span>All 24 transactions match Amex’s summary</span></p></div></div>
      ${actions('<button type="button" class="button button--primary" data-go="update-typed">Next</button>', '<button type="button" class="button button--quiet" data-go="update">Upload another file</button>')}`
  } else if (typed || nothing) {
    body = `<div><h1>Chase Ada</h1><p class="lede">Type what Chase shows. North asks once a month.</p></div>${checkTable(state === 'update-typed-more' ? '2,550.00' : state === 'update-typed-less' ? '2,250.00' : '')}${actions('', skip('update-done&chase=skipped'))}`
  } else {
    body = `<div><h1>Amex</h1><p class="lede">Download the Excel version of your transactions from Amex online, then choose the file here.</p></div>
      <div class="upload-card card"><p class="supporting">Last uploaded 16/12 21:05</p>
        <label class="gift"><input type="checkbox"><span>I’ve bought a gift<span class="supporting">Let me hide it before this is saved.</span></span></label>
        <div class="upload-buttons"><button type="button" class="button button--primary" data-go="update-uploaded">${FILE}Choose the Excel file</button>
        <button type="button" class="button button--outline answer" data-go="${only ? 'nothing-new-done' : 'update-nothing&amex=nothing'}"><span>I’ve looked, nothing new</span><small>Counts as up to date for today</small></button></div></div>
      ${actions('', skip(only ? 'amex' : 'update-typed&amex=skipped'))}`
  }
  app.innerHTML = `<div class="funnel-page">${top}<main class="funnel-body">${body}</main></div>`
  if (nothing) toast()
}
const toast = () => app.insertAdjacentHTML('beforeend', '<div class="toast-mock" role="status">Nothing new. Amex is up to date.<button type="button">Undo</button></div>')

// ——— Which screen, then the few things that work ———
const typedSheet = (value) => { sheet(TYPED.account, `<p>Type what ${TYPED.bank} shows. North asks once a month.</p>${checkTable(value)}`); checkTyped() }
const open = (what) => what === 'list' ? accountList() : what === 'pot' ? potPanel() : what === 'Amex' ? go('update-amex') : typedSheet()
const go = (to) => { location.href = `update.html?state=${to}${asked.has('amex') && !to.includes('amex=') ? `&amex=${asked.get('amex')}` : ''}` }
if (state.startsWith('update')) { flow(); checkTyped() }
else {
  homePage()
  if (state.startsWith('list-') || state.endsWith('-open') || CHECKING) accountList()
  if (state === 'typing') typedSheet()
  if (state === 'typing-more') typedSheet('2,550.00')
  if (state === 'ben-spending') typedSheet('226.40')
  if (state === 'pot') potPanel()
  if (state === 'nothing-new-done') toast()
}
addEventListener('input', (event) => { if (event.target.closest('.check-input')) checkTyped() })
addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  if (button.matches('[data-close]')) button.closest('dialog').close()
  if (button.dataset.open) open(button.dataset.open)
  if (button.dataset.go) go(button.dataset.go)
  if (button.matches('[data-check]')) { button.textContent = 'Checking…'; button.disabled = true }
})
