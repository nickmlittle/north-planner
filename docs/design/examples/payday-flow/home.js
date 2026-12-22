/* global document, location, URLSearchParams, navigator, addEventListener, matchMedia, setTimeout, clearTimeout */
// Draws each state of payday on Home. The app builds each part, apart from the differences index.html names. The dark card is today's stop on the Coming up line.
// Nothing about moves shows before a person confirms their pay. Ticks last until the page is reloaded.
const STATES = {
  before: 'Before pay',
  sofar: 'Amex rows to sort',
  back: 'Money coming back',
  date: 'Change a date',
  expected: 'Pay expected',
  confirmed: 'Pay in',
  changed: 'Only a changed move left',
  waiting: 'My moves done',
  ready: 'Joint moves ready',
  made: 'Only Ben’s moves left',
  funded: 'Funded',
  ben: 'Ben’s view',
  cover: 'Cover a short pot',
}
const asked = new URLSearchParams(location.search).get('state')
const state = asked in STATES ? asked : 'expected'
const $ = (id) => document.getElementById(id)

const icon = (path) => `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const ALERT = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75M8 11.25h.01"/>')
const CHECK = icon('<path d="M3 8.5l3.2 3L13 4.5"/>')
const CLOCK = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.5 1.5"/>')
const PENCIL = icon('<path d="M10.5 3.5l2 2L6 12l-2.8.8L4 10z"/>')
const CHEVRON = `<svg class="chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5L10.5 8 6 12.5"/></svg>`
const SEAL = '<svg class="seal" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29"/><path d="M20 33l8 8 16-17"/></svg>'

const shared = false // each person signs in as themselves, so Home never shows two adults
const ben = state === 'ben'
const money = (n) => '£' + n.toLocaleString('en-GB', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })

// ——— What day it is, and how far each person's pay has got ———
// adaPay: 'due' (not yet), 'asked' (today, to confirm), 'in'. benPay: 'due', 'in'.
const DAY = {
  before: { date: 'Monday 21 December', recorded: 20, ada: 'due', ben: 'due' },
  sofar: { date: 'Monday 21 December', recorded: 20, ada: 'due', ben: 'due' },
  back: { date: 'Monday 21 December', recorded: 20, ada: 'due', ben: 'due' },
  date: { date: 'Monday 21 December', recorded: 20, ada: 'due', ben: 'due' },
  expected: { date: 'Wednesday 23 December', recorded: 22, ada: 'asked', ben: 'due' },
  confirmed: { date: 'Wednesday 23 December', recorded: 22, ada: 'in', ben: 'due' },
  changed: { date: 'Thursday 24 December', recorded: 23, ada: 'in', ben: 'in' },
  waiting: { date: 'Wednesday 23 December', recorded: 22, ada: 'in', ben: 'due' },
  ready: { date: 'Thursday 24 December', recorded: 23, ada: 'in', ben: 'in' },
  made: { date: 'Thursday 24 December', recorded: 23, ada: 'in', ben: 'in' },
  funded: { date: 'Thursday 24 December', recorded: 23, ada: 'in', ben: 'in' },
  ben: { date: 'Monday 21 December', recorded: 20, ada: 'due', ben: 'due' },
  cover: { date: 'Monday 21 December', recorded: 20, ada: 'due', ben: 'due' },
}[state]

// ——— Pots ———
const pot = (id, name, figure, meta, fill, extra = {}) => ({ id, name, figure, meta, fill, ...extra })
const covered = {} // the source each covered pot was topped up from
let cleared = false // the done card has cleared away, leaving the calm line
// No pot is short on a day that says nothing needs you.
const calm = ['before', 'sofar', 'back', 'date', 'ben'].includes(state)
function pots() {
  const subs = calm || covered.subs
    ? pot('subs', 'Subscriptions', 'Covered', '£0 spare · £12 still due', null)
    : pot('subs', 'Subscriptions', '£37.55 short', 'More has been spent than it holds', null, { short: true, amount: 37.55, name2: 'Subscriptions' })
  return {
    household: [
      subs,
      pot('groceries', 'Groceries', '£124 left', 'of £450 · about £11 a day', 28, { pace: 33 }),
      pot('spending', 'Spending', '£253 left', 'of £400 · about £23 a day', 63, { pace: 33 }),
    ],
    ada: [
      pot('ada-spending', 'Spending', '£163 left', 'of £200 · about £14 a day', 82, { pace: 33 }),
      // Nor in the cover state, so Subscriptions is the only thing to do there.
      calm || state === 'cover' ? pot('giving', 'Giving', '£30 left', 'of £50 · about £3 a day', 60, { pace: 33 })
        : covered.giving ? pot('giving', 'Giving', 'Covered', '£0 spare', null) : pot('giving', 'Giving', '£20 short', 'More has been spent than it holds', null, { short: true, amount: 20, name2: 'Giving' }),
      pot('tax', 'Tax savings', '£1,650 saved', 'of £2,400 · on pace for 1 February', 69, { pace: 68 }),
    ],
    ben: [
      pot('ben-spending', 'Spending', '£271 left', 'of £280 · about £24 a day', 97, { pace: 33 }),
      pot('ben-travel', 'Travel', '£120 left', 'of £120 · about £10 a day', 100, { pace: 33 }),
    ],
  }
}

// ——— Owed to the household: one line under a personal section's title ———
const OWED = { ada: 212.4, ben: 0 }
function owes(who, you) {
  const name = you ? 'you' : who === 'ada' ? 'Ada' : 'Ben'
  const text = (mark, words) => `<span class="owes__text">${mark}<span>${words}</span></span>`
  const link = (words) => `<a class="owes" href="#moves">${text(CLOCK, words)}${CHEVRON}</a>`
  if (state === 'sofar') return `<p class="owes">${text(CLOCK, '<strong>Nothing needed so far</strong><span class="supporting">4 Amex rows are still to be sorted</span>')}</p>`
  if (state === 'back') return link('<strong>£12.50 to come back</strong> to you from Joint')
  if (!OWED[who]) return `<p class="owes">${text(CHECK, `<strong>Nothing needed from ${name}</strong> for Amex spending`)}</p>`
  return link(`<strong>${money(OWED[who])} to send</strong> to Joint for ${you ? 'your' : 'Ada’s'} Amex spending`)
}

// ——— Today's stop on the line: the dark card ———
function today() {
  const next = (title, meta, actions) => `<div class="next"><div><h2>${title}</h2><p>${meta}</p></div>${actions ?? ''}</div>`
  const doneCard = (title, meta) => `<div class="next next--done">${SEAL}<div><h2 tabindex="-1">${title}</h2><p>${meta}</p></div></div>`
  if (state === 'expected') {
    return next('Is your pay in?', 'Ada · expected today · £3,100',
      `<div class="next__actions"><button type="button" class="button" data-confirm>Yes, it’s in</button><button type="button" class="button button--quiet" data-notyet>Not yet</button></div>`)
  }
  if (state === 'confirmed') {
    return next('Your pay is in', 'Three moves, £2,750 · joint pot moves wait for Ben’s pay',
      `<div class="next__actions"><a class="button" href="transfers.html">Do my transfers</a></div>`)
  }
  if (state === 'changed') { // Sent before the plan came down: nothing is left to send, only a Got it.
    return next('Your pay is in', '1 move has changed since you sent it',
      `<div class="next__actions"><a class="button" href="transfers.html?step=less">Do my transfers</a></div>`)
  }
  if (state === 'waiting') return doneCard('Your moves are done', 'Joint pot moves wait for Ben’s pay on Thursday 24 December')
  if (state === 'made') return doneCard('Your moves are done', 'Waiting for Ben’s moves.')
  if (state === 'ready') {
    return next('Joint pot moves are ready', 'Household · six moves, £2,940 · Ben’s pay is in',
      `<div class="next__actions"><a class="button" href="transfers.html?step=joint">Do the joint pot moves</a></div>`)
  }
  if (state === 'funded') return doneCard('January is funded', 'Your £3,100 and Ben’s share are both in Joint · next payday Thursday 28 January')
  if (state === 'cover' && !covered.subs) {
    return next('Subscriptions is £37.55 short', 'Household · More has been spent than it holds',
      `<div class="next__actions"><button type="button" class="button" data-find="subs">Find £37.55</button></div>`)
  }
  if (state === 'cover' && !cleared) return doneCard('Subscriptions is covered', `£37.55 moved from ${covered.subs}`)
  return `<div class="m-calm" tabindex="-1"><strong>Nothing needs you today</strong><span class="supporting">${state === 'cover' ? 'Subscriptions is covered' : ben ? 'Your pay is due on Thursday 24 December' : 'Your pay is due on Wednesday 23 December'}</span></div>`
}

// ——— Dated stops to payday. Your own pay date changes for this month only; Ben’s changes on his Home. ———
function events() {
  const adaDate = ['before', 'sofar', 'back', 'cover', 'date'].includes(state)
  const rows = []
  if (ben) {
    rows.push(`<li class="is-other"><span class="m-what"><strong>Ada’s pay</strong><span class="supporting">Wednesday 23 December</span></span></li>`)
    rows.push(`<li><span class="m-what"><strong>Your pay</strong><span class="supporting"><button type="button" class="button button--quiet date-edit" data-date aria-label="Change your pay date for December, now Thursday 24 December">Thursday 24 December${PENCIL}</button></span></span></li>`)
    rows.push(`<li><span class="m-what"><strong>Broadband £32</strong><span class="supporting">28 December · Household</span></span></li>`)
  } else if (adaDate) {
    rows.push(`<li><span class="m-what"><strong>Your pay</strong><span class="supporting"><button type="button" class="button button--quiet date-edit" data-date aria-label="Change your pay date for December, now Wednesday 23 December">Wednesday 23 December${PENCIL}</button></span></span></li>`)
    rows.push(`<li class="is-other"><span class="m-what"><strong>Ben’s pay</strong><span class="supporting">Thursday 24 December</span></span></li>`)
    rows.push(`<li><span class="m-what"><strong>Broadband £32</strong><span class="supporting">28 December · Household</span></span></li>`)
  } else if (DAY.ben === 'due') {
    rows.push(`<li class="is-other"><span class="m-what"><strong>Ben’s pay</strong><span class="supporting">Due Thursday 24 December</span></span></li>`)
    rows.push(`<li><span class="m-what"><strong>Broadband £32</strong><span class="supporting">28 December · Household</span></span></li>`)
  } else {
    rows.push(`<li><span class="m-what"><strong>Rent £1,450</strong><span class="supporting">1 January · Household</span></span></li>`)
    rows.push(`<li><span class="m-what"><strong>Payday</strong><span class="supporting">Thursday 28 January · in 35 days</span></span></li>`)
  }
  return `<ol class="m-events" aria-label="Coming up">${rows.join('')}</ol>`
}

// ——— Things to do and each section ———
const taskRow = (t) => t.waiting
  ? `<li class="task-waiting"><div class="task-link"><span class="task-text"><span class="task-title">${t.title}</span><span class="task-meta supporting">${t.meta}</span></span></div></li>`
  : `<li><a class="task-link" href="${t.href}"><span class="task-text"><span class="task-title">${t.title}</span><span class="task-meta supporting">${t.meta}</span></span>${CHEVRON}</a></li>`

function jointTask() {
  if (state === 'confirmed' || state === 'waiting') return { title: 'Joint pot moves', meta: 'Household · waiting for Ben’s pay', waiting: true }
  if (state === 'ready' || state === 'changed') return { title: 'Do the joint pot moves', meta: 'Household · six moves, £2,940', href: 'transfers.html?step=joint' }
}

function sections() {
  const p = pots()
  const subsShort = !calm && !covered.subs
  const jt = jointTask()
  const ours = { key: 'household', title: 'Household', pots: p.household, status: { kind: subsShort ? 'attention' : '', text: subsShort ? 'Needs attention' : 'On track' }, why: subsShort ? 'Subscriptions holds £37.55 less than has been spent.' : 'Bills before payday are covered and spending is on pace.', tasks: jt ? [jt] : [] }
  const givingShort = !calm && !covered.giving && state !== 'cover'
  const mine = { key: 'ada', title: 'Yours', pots: ben ? p.ben : p.ada, status: { kind: givingShort ? 'attention' : '', text: givingShort ? 'Needs attention' : 'On track' }, why: givingShort ? 'Giving holds £20 less than has been spent.' : 'Spending is on pace.', tasks: [], owes: owes(ben ? 'ben' : 'ada', true) }
  return [ours, mine]
}

function potRow(p) {
  const figure = p.short ? `<span class="tracker__figure status status--item">${ALERT}${p.figure}</span>` : `<span class="tracker__figure">${p.figure}</span>`
  const bar = p.fill == null ? '' : `<span class="tracker__bar" aria-hidden="true" style="--value:${p.fill}%;--pace:${p.pace}%"><span class="tracker__fill"></span>${p.pace ? '<span class="tracker__pace"></span>' : ''}</span>`
  const action = p.short ? `<button type="button" class="card-action pot-action" data-find="${p.id}">Find ${money(p.amount)} for ${p.name2}${CHEVRON}</button>` : ''
  return `<li><button type="button" class="tracker figure-row${bar ? '' : ' tracker--status'}" data-pot="${p.id}"><span class="tracker__name">${p.name}</span>${figure}${bar}<span class="tracker__meta supporting">${p.meta}</span></button>${action}</li>`
}

function section(s) {
  const mark = s.status.kind === 'attention' ? ALERT : CHECK
  return `<section class="section owner sec-${s.key}" aria-labelledby="h-${s.key}">
    <div class="section-head owner-head"><h2 class="section-title" id="h-${s.key}">${s.title}</h2>
      <button type="button" class="why-button status${s.status.kind ? ' status--' + s.status.kind : ''}" data-why="${s.key}" aria-expanded="false" aria-controls="why-${s.key}">${mark}${s.status.text}</button>
      <p class="why card" id="why-${s.key}" hidden>${s.why}</p></div>
    ${s.owes ?? ''}
    <ul class="trackers" aria-label="${s.title} pots">${s.pots.map(potRow).join('')}</ul>
    ${s.tasks.length ? `<ul class="m-tasks" aria-label="${s.title}: things to do">${s.tasks.map(taskRow).join('')}</ul>` : ''}
  </section>`
}

function allTasks(all) {
  const rows = all.flatMap(s => s.tasks.map(taskRow))
  return rows.length ? `<section class="section m-todo-all" aria-labelledby="h-todo"><div class="section-head"><h2 class="section-title" id="h-todo">To do</h2></div><ul class="m-tasks" style="display:block;margin:0">${rows.join('')}</ul></section>` : ''
}

function draw() {
  const all = sections()
  $('home').className = 'm-grid' + (shared ? ' m-grid--shared' : '')
  $('home').innerHTML = `<div class="m-col1">
      <div class="section-head m-head1"><h2 class="section-title">Coming up</h2></div>
      <div class="m-line"><div class="m-today">${today()}</div>${events()}</div>
    </div>${allTasks(all)}${all.map(section).join('')}`
}

// ——— Change your pay date, for this month only ———
function dateSheet() {
  $('sheet').dataset.back = '[data-date]'
  $('sheet').innerHTML = `<h2 id="sheet-title">When is your pay this month?</h2>
    <p class="supporting">It’s the 28th every month. 28 December is a bank holiday, so it would land on Thursday 24 December.</p>
    <label class="choice" style="margin-block-start:var(--space-3)"><span><strong>Pay date for December</strong><input type="date" value="2026-12-23" style="font:inherit;margin-block-start:var(--space-1);min-height:var(--target);padding-inline:var(--space-3);border:1px solid var(--control-border);border-radius:var(--radius-control);background:var(--surface);color:var(--text)"></span></label>
    <p class="supporting sheet-note">Only for December. January goes back to the 28th.</p>
    <button type="button" class="button button--primary" data-save-date>Save</button><button type="button" class="button" data-close>Cancel</button>`
  $('sheet').showModal()
}

// ——— Find: one source, the usual cover, or a select with nothing chosen; the form Plan's cover step takes too ———
// Each source: its name, what it holds, and what to say when that is less than the amount.
const SHORT = {
  subs: { name: 'Subscriptions', amount: 37.55, sources: [['Bills', '£214 now, £176 after'], ['Spending', '£253 now, £215 after'], ['Groceries', '£124 now, £86 after'], ['Holidays', '£12 now', 'North has only £12.00 there.']] },
  giving: { name: 'Giving', amount: 20, sources: [['Spending', '£163 now, £143 after'], ['Tax savings', '£1,650 now, £1,630 after']] },
}
const usual = { subs: 'Bills', giving: 'Spending' } // saved until the page is reloaded
let findFor = 'subs'
let chosen // the source picked in Find
let copied = false
let choosing = false // the select, in place of the usual cover
const tooLittle = () => SHORT[findFor].sources.find(([name]) => name === chosen)?.[2] ?? ''

function drawFind() {
  const { name, amount, sources } = SHORT[findFor]
  const first = usual[findFor], holds = (source) => `${sources.find(([title]) => title === source)[1].split(' now')[0]} there`
  const source = first && !choosing
    ? `<div class="card guess"><p class="guess__where">From ${first}</p><p class="supporting">${holds(first)} · your usual cover</p><button type="button" class="button button--quiet" data-other>Change</button></div>`
    : `<label class="sheet-field">Take it from<select name="from">${chosen ? '' : '<option value="" disabled selected>Choose a pot or account</option>'}${sources.map(([title]) => `<option value="${title}"${title === chosen ? ' selected' : ''}>${title} · ${holds(title)}</option>`).join('')}</select></label>`
  $('sheet').innerHTML = `<h2 id="sheet-title">Find ${money(amount)} for ${name}</h2><p class="supporting">Move it in your banking app, then record it here.</p>
    <div class="step__actions"><button type="button" class="button button--quiet" data-copy>Copy ${money(amount)}</button><span aria-live="polite"><span class="step__copy-state">${copied ? `${CHECK}Copied` : ''}</span></span></div>
    ${source}
    <p class="supporting sheet-note" id="too-little" aria-live="polite">${tooLittle()}</p>
    <button type="button" class="button button--primary" data-moved${chosen ? '' : ' disabled'}>I’ve moved ${money(amount)}</button>
    ${first ? '<button type="button" class="button button--quiet" data-change style="width:auto;margin-inline:auto;display:flex">Change the usual cover</button>' : ''}
    <button type="button" class="button" data-close>Cancel</button>`
}

function findSheet(id = 'subs') {
  findFor = id
  chosen = usual[id]
  choosing = !chosen
  copied = false
  $('sheet').dataset.back = `[data-find="${id}"]`
  drawFind()
  $('sheet').showModal()
}

function coverSheet() {
  const { name, sources } = SHORT[findFor]
  const option = (value, label) => `<option value="${value}"${value === (usual[findFor] ?? '') ? ' selected' : ''}>${label}</option>`
  $('sheet').innerHTML = `<h2 id="sheet-title">Usual cover for ${name}</h2>
    <label class="sheet-field">Take it from<select>${sources.map(([source]) => option(source, source)).join('')}${option('', 'No usual cover')}</select></label>
    <button type="button" class="button button--primary" data-save-cover>Save</button><button type="button" class="button" data-cancel-cover>Cancel</button>`
  $('sheet').querySelector('select').focus()
}

const backToFind = () => { drawFind(); ($('sheet').querySelector('[data-change]') ?? $('sheet').querySelector('select')).focus() }

$('sheet').onchange = (event) => {
  if (event.target.name !== 'from') return
  chosen = event.target.value
  $('too-little').textContent = tooLittle()
  $('sheet').querySelector('[data-moved]').disabled = false
}

$('sheet').onclick = (event) => {
  const target = event.target.closest('button')
  if (!target) return
  const { close, saveDate, copy, change, saveCover, cancelCover, moved } = target.dataset
  if (close !== undefined || saveDate !== undefined) $('sheet').close()
  if (copy !== undefined) {
    navigator.clipboard?.writeText(String(SHORT[findFor].amount)).catch(() => {})
    copied = true
    $('sheet').querySelector('.step__copy-state').innerHTML = `${CHECK}Copied`
  }
  if (target.dataset.other !== undefined) { choosing = true; drawFind(); $('sheet').querySelector('select').focus() }
  if (change !== undefined) coverSheet()
  if (saveCover !== undefined) { usual[findFor] = chosen = $('sheet').querySelector('select').value || undefined; choosing = !chosen; backToFind() }
  if (cancelCover !== undefined) backToFind()
  if (moved !== undefined) {
    covered[findFor] = chosen
    draw()
    const clears = state === 'cover' && findFor === 'subs'
    $('sheet').dataset.back = clears ? '.m-today h2' : `[data-pot="${findFor}"]`
    $('sheet').close()
    if (clears) { showToast(); clearDown() }
  }
}

// ——— The card that clears takes no Undo with it, so a toast holds it for 8 seconds ———
let toastTimer
function hideToast() {
  clearTimeout(toastTimer)
  if ($('toast').contains(document.activeElement)) document.querySelector('.m-today :is(h2, .m-calm)')?.focus()
  $('toast').hidden = true
}
function showToast() {
  clearTimeout(toastTimer)
  $('toast').hidden = false
  $('toast-text').textContent = '£37.55 moved to Subscriptions'
  toastTimer = setTimeout(hideToast, 8000)
}
$('toast-undo').onclick = () => {
  clearTimeout(clearTimer)
  delete covered.subs
  cleared = false
  draw()
  document.querySelector('.m-today [data-find]').focus()
  hideToast()
}

// ——— Done: the card ticks, holds for a breath, then clears away and leaves a calm line ———
// The seal draws itself (flow.css), the card waits so the tick is seen, then it folds up and fades. Reduced motion skips the fold.
let clearTimer
function clearDown() {
  const card = document.querySelector('.m-today .next--done')
  if (!card) return
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  clearTimer = setTimeout(() => {
    // Only the card changes, so focus elsewhere on the page stays put; focus on the card moves to the calm line.
    const finish = () => {
      if (!card.isConnected) return // already cleared, or undone
      const held = card.contains(document.activeElement)
      cleared = true
      card.parentElement.innerHTML = today()
      if (held) document.querySelector('.m-today .m-calm').focus()
    }
    if (reduce) return finish()
    card.style.maxHeight = card.offsetHeight + 'px'
    card.getBoundingClientRect()
    card.classList.add('is-clearing')
    card.addEventListener('transitionend', (e) => { if (e.propertyName === 'max-height') finish() }, { once: false })
  }, 2000)
}

$('sheet').addEventListener('close', () => document.querySelector($('sheet').dataset.back)?.focus())

const closeWhy = () => document.querySelectorAll('[data-why]').forEach(button => { button.setAttribute('aria-expanded', 'false'); $(button.getAttribute('aria-controls')).hidden = true })
addEventListener('keydown', (event) => { if (event.key === 'Escape') closeWhy() })
addEventListener('click', (event) => { if (!event.target.closest('.owner-head')) closeWhy() })

$('home').onclick = (event) => {
  const target = event.target.closest('button')
  if (!target) return
  const { why, find, date, confirm } = target.dataset
  if (why) { const was = target.getAttribute('aria-expanded') === 'true'; closeWhy(); target.setAttribute('aria-expanded', !was); $('why-' + why).hidden = was }
  if (find) findSheet(find)
  if (date !== undefined) dateSheet()
  if (confirm !== undefined) location.search = '?state=confirmed'
  if (target.dataset.notyet !== undefined) location.search = '?state=before'
}

$('switch').innerHTML = '<span>Example state:</span>' + Object.entries(STATES).map(([key, name]) => `<a href="?state=${key}"${key === state ? ' aria-current="page"' : ''}>${name}</a>`).join('')
if (ben) {
  document.querySelectorAll('.avatar').forEach((a) => { a.textContent = a.parentElement.matches('.sidebar-account') ? 'B' : 'B' })
  document.querySelector('.sidebar-account').lastChild.textContent = 'Ben'
}
$('month').textContent = 'December'
$('date').textContent = DAY.date
$('basis').textContent = `Spending recorded to ${DAY.recorded} December`
draw()
if (state === 'date') dateSheet()
