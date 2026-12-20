/* global document, location, URLSearchParams, addEventListener */
// Draws each state of the household-and-yours Home proposal: the dark card is today's stop on the Coming up line.
// Pins, ticks and moves last until the page is reloaded.
const STATES = { attention: 'Needs attention', quiet: 'All on track', stale: 'Amex out of date', over: 'Plan over pay', payday: 'Payday', shared: 'Shared computer', unpinned: 'Nothing pinned' }
const asked = new URLSearchParams(location.search).get('state')
const state = asked in STATES ? asked : 'attention'
const $ = (id) => document.getElementById(id)

const icon = (path) => `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const ALERT = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75M8 11.25h.01"/>')
const CHECK = icon('<path d="M3 8.5l3.2 3L13 4.5"/>')
const CLOCK = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.5 1.5"/>')
const CHEVRON = `<svg class="chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5L10.5 8 6 12.5"/></svg>`
const SEAL = '<svg class="seal" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29"/><path d="M20 33l8 8 16-17"/></svg>'

const needsMoney = state === 'attention' || state === 'unpinned'
const stale = state === 'stale'
const paid = state === 'payday'
const shared = state === 'shared'
/** Money moved to a short pot, by the pot it went to: where it came from and how much. */
const movedTo = {}
const short = () => needsMoney && !movedTo.bills
const givingShort = () => needsMoney && !movedTo.giving
const pins = {}
const open = {}

const money = (pounds) => '£' + pounds.toLocaleString('en-GB')
const pot = (id, name, figure, meta, fill, extra = {}) => ({ id, name, figure, meta, fill, pinned: false, ...extra })
/** A spending pot's figures, less anything moved out of it. */
function spare(id, name, left, plan, pace, note, extra) {
  const now = left - Object.values(movedTo).filter(m => m.from === id).reduce((all, m) => all + m.pounds, 0)
  return pot(id, name, `${money(now)} left`, `of ${money(plan)}${note ? ' · ' + note : ''}`, Math.round(now / plan * 100), { pace, plan, spare: now, ...extra })
}
function pots() {
  const daily = (left) => `about £${Math.floor(left / 24)} a day`
  const groceries = stale ? pot('groceries', 'Groceries', 'Up to £202 left', 'of £300 · before 12 days of Amex', 67)
    : needsMoney ? spare('groceries', 'Groceries', 180, 300, 77, '£51 faster than an even pace') : spare('groceries', 'Groceries', 236, 300, 77, daily(236))
  const spending = stale ? pot('spending', 'Spending', 'Up to £640 left', 'of £900 · before 12 days of Amex', 71) : spare('spending', 'Spending', 680, 900, 74, daily(680))
  const household = [
    short() ? pot('bills', 'Bills', '£45 short', '£140 in the pot', null, { short: true })
      : pot('bills', 'Bills', 'Covered', needsMoney ? 'Council tax is in the pot' : 'Everything due before payday is in the pot', null),
    { ...groceries, pinned: true },
    spare('eating', 'Eating out', 158, 200, 77, daily(158)),
    spare('house', 'House', 79, 100, 77, daily(79)),
    pot('holidays', 'Holidays', '£1,586 saved', 'of £2,400', 66),
  ]
  const ada = [
    { ...spending, pinned: true },
    givingShort() ? pot('giving', 'Giving', '£12 short', '£18 of £30 in the pot', null, { short: true }) : pot('giving', 'Giving', 'Covered', 'This month’s donation is in the pot', null),
    pot('tax', 'Tax savings', '£1,650 saved', 'of £2,400 · on pace for 1 February', 69, { pace: 68 }),
  ]
  const ben = [pot('ben-spending', 'Spending', '£610 left', 'of £800 · about £25 a day', 76, { pace: 74, pinned: true })]
  for (const p of [...household, ...ada, ...ben]) p.pinned = pins[p.id] ?? (state === 'unpinned' ? false : p.pinned)
  return { household, ada, ben }
}

const task = (title, meta, waiting) => ({ title, meta, waiting })
const questions = task('Answer 2 Amex questions', '£38.40 · waiting since 6 December')
const status = (kind, text) => ({ kind, text })
const ON = status('', 'On track'), ATTENTION = status('attention', 'Needs attention'), STALE = status('incomplete', 'Not up to date')

function sections() {
  const p = pots()
  const ours = { key: 'household', title: 'Household', pots: p.household, status: ON, why: 'Bills before payday are covered and spending is on pace.', note: '', tasks: [] }
  const mine = { key: 'ada', title: shared ? 'Ada' : 'Yours', pots: p.ada, status: ON, why: 'Bills before payday are covered and spending is on pace.', note: '', tasks: [] }
  const sort = task('Sort 4 Amex transactions', 'Then move them into the Amex pot')
  if (needsMoney) {
    // Groceries running fast keeps Household at Needs attention after Bills is covered.
    ours.status = ATTENTION
    ours.why = `${short() ? 'Bills is £45 short for council tax on Friday. ' : ''}Groceries is £51 faster than an even pace.`
    ours.tasks = [sort]
    if (givingShort()) {
      mine.status = ATTENTION
      mine.why = 'Giving is £12 short for the donation on 15 December.'
      // On desktop this sits on the Giving pot; the phone's one list keeps it.
      mine.tasks = [{ ...task('Find £12 for Giving', 'Before the donation on 15 December'), find: 'giving', phone: true }]
    }
    mine.tasks.push(questions)
  } else if (stale) {
    const why = '12 days of Amex spending aren’t in yet.'
    Object.assign(ours, { status: STALE, why, note: 'Groceries probably has less left.' })
    Object.assign(mine, { status: STALE, why, note: 'Spending may have less left too.', tasks: [questions] })
  } else if (state === 'over') {
    Object.assign(ours, { status: ATTENTION, why: 'December’s plan is £141.87 more than the household’s pay.', tasks: [sort] })
  } else if (paid) {
    ours.tasks = [task('Joint pot moves', 'After Ben’s pay', true)]
  } else if (shared) {
    mine.tasks = [questions] // Sorting is on the card
  }
  return shared ? [ours, mine, { key: 'ben', title: 'Ben', pots: p.ben, status: ON, why: 'Spending is on pace.', note: '', tasks: [] }] : [ours, mine]
}

const moves = [[1400, 'to Joint Monzo'], [900, 'to your Tax savings'], [450, 'to your Holidays']].map(([pounds, to]) => ({ pounds, to, done: false }))

/** Today's stop on the line: the dark card, or a line of words when nothing needs doing. */
function today() {
  const next = (title, meta, action, id = '') => `<div class="next"><div><h2>${title}</h2><p>${meta}</p></div>${action ? `<button type="button" class="button"${id}>${action}</button>` : ''}</div>`
  if (needsMoney) return !short()
    ? `<div class="next next--done">${SEAL}<div><h2 tabindex="-1" id="done">Bills is covered</h2><p>£45 moved from ${movedTo.bills.name}</p></div><button type="button" class="button button--small" data-unmove="bills">Undo</button></div>`
    : next('Bills is £45 short', 'Household · before council tax on Friday', 'Find £45', ' data-find="bills"')
  if (state === 'over') return next('Make December fit', 'Household · £141.87 more than pay', 'Change the plan')
  if (shared) return next('Sort 4 Amex transactions', 'Household · then move them into the Amex pot', 'Sort 4')
  if (stale) return next('Upload Amex transactions', 'Household · 12 days aren’t in yet', 'Upload')
  if (paid) {
    const left = moves.filter(m => !m.done)
    if (!left.length) return `<div class="next next--done">${SEAL}<div><h2>All sent</h2><p>Yours · ${money(2750)} in 3 moves</p></div><button type="button" class="button" data-move="2">Undo last</button></div>`
    return `<div class="next"><div><h2>January moves</h2><p>Yours · ${money(left.reduce((a, m) => a + m.pounds, 0))} to go · ${3 - left.length} of 3 sent</p></div><ol class="moves">${moves.map((m, i) =>
      `<li><span><strong>${money(m.pounds)}</strong><small>${m.to}</small></span><button type="button" class="button button--small" data-move="${i}">${m.done ? 'Undo' : 'Sent it'}</button></li>`).join('')}</ol></div>`
  }
  return `<div class="m-calm"><strong>Nothing needs you today</strong><span class="supporting">Council tax on Friday is already in the pot</span></div>`
}

/** Dated bills North already holds, to payday. A short one says so in a word; its amount lives on the pot. */
function events() {
  const rows = paid
    ? [['Monday 28 December', 'Ben’s pay', 'Household'], ['1 January', 'Rent £1,450', 'Household'], ['15 January', 'Donation £30', 'Yours']]
    : [['Friday 11 December', 'Council tax £185', 'Household', short()], ['15 December', 'Donation £30', shared ? 'Ada' : 'Yours', givingShort()], ['18 December', 'Broadband £32', 'Household'], ['Thursday 24 December', 'Payday', 'in 16 days']]
  return `<ol class="m-events" aria-label="Coming up">${rows.map(([date, what, whose, gap]) => `<li class="${gap ? 'is-short' : ''}">
    <span class="m-what"><strong>${what}</strong><span class="supporting">${date} · ${whose}</span></span>
    ${gap ? `<span class="status status--item">Short</span>` : ''}</li>`).join('')}</ol>`
}

const taskRow = (t, whose) => {
  if (t.find) return `<li><button type="button" class="task-link" data-find="${t.find}"><span class="task-text"><span class="task-title">${t.title}</span><span class="task-meta supporting">${whose ? whose + ' · ' : ''}${t.meta}</span></span>${CHEVRON}</button></li>`
  const text = `<span class="task-text"><span class="task-title">${t.title}</span><span class="task-meta supporting">${whose ? whose + ' · ' : ''}${t.meta}</span></span>`
  return t.waiting ? `<li class="task-waiting"><div class="task-link">${text}</div></li>` : `<li><a class="task-link" href="#task">${text}${CHEVRON}</a></li>`
}

function allTasks(all) {
  const rows = all.flatMap(s => s.tasks.map(t => taskRow(t, s.title)))
  return rows.length ? `<section class="section m-todo-all" aria-labelledby="h-todo"><div class="section-head"><h2 class="section-title" id="h-todo">To do</h2></div><ul class="m-tasks" style="display:block;margin:0">${rows.join('')}</ul></section>` : ''
}

function potRow(p) {
  const figure = p.short ? `<span class="tracker__figure status status--item">${ALERT}${p.figure}</span>` : `<span class="tracker__figure">${p.figure}</span>`
  const bar = p.fill == null ? '' : `<span class="tracker__bar" aria-hidden="true" style="--value:${p.fill}%;--pace:${p.pace}%"><span class="tracker__fill"></span>${p.pace ? '<span class="tracker__pace"></span>' : ''}</span>`
  // A short pot the card isn't about carries its own next step.
  const action = p.id === 'giving' && p.short ? `<button type="button" class="card-action pot-action" data-find="giving">Find £12 for Giving${CHEVRON}</button>` : ''
  return `<li><button type="button" class="tracker figure-row${bar ? '' : ' tracker--status'}" data-pot="${p.id}"><span class="tracker__name">${p.name}</span>${figure}${bar}<span class="tracker__meta supporting">${p.meta}</span></button>${action}</li>`
}

function section(s) {
  // A section with nothing pinned shows all its pots. A short pot always shows.
  const shown = s.pots.some(p => p.pinned) ? s.pots.filter(p => p.pinned || p.short) : s.pots
  const hidden = s.pots.length - shown.length
  const list = open[s.key] ? [...shown, ...s.pots.filter(p => !shown.includes(p))] : shown
  const mark = s.status.kind === 'attention' ? ALERT : s.status.kind === 'incomplete' ? CLOCK : CHECK
  const whose = { household: 'household pots', ada: shared ? 'Ada’s pots' : 'your pots', ben: 'Ben’s pots' }[s.key]
  return `<section class="section owner sec-${s.key}" aria-labelledby="h-${s.key}">
    <div class="section-head owner-head"><h2 class="section-title" id="h-${s.key}">${s.title}</h2>
      <button type="button" class="why-button status${s.status.kind ? ' status--' + s.status.kind : ''}" data-why="${s.key}" aria-expanded="false" aria-controls="why-${s.key}">${mark}${s.status.text}</button>
      <p class="why card" id="why-${s.key}" hidden>${s.why}</p></div>
    <ul class="trackers" aria-label="${s.title} pots">${list.map(potRow).join('')}${hidden ? `<li><button type="button" class="m-more" data-more="${s.key}" aria-expanded="${!!open[s.key]}">${open[s.key] ? 'Show pinned only' : `All ${whose} · ${hidden} more`}${CHEVRON}</button></li>` : ''}</ul>
    ${s.note ? `<p class="section-note note">${s.note}</p>` : ''}
    ${s.tasks.some(t => !t.phone) ? `<ul class="m-tasks" aria-label="${s.title}: things to do">${s.tasks.filter(t => !t.phone).map(t => taskRow(t)).join('')}</ul>` : ''}
  </section>`
}

function draw() {
  const all = sections()
  $('home').className = 'm-grid' + (shared ? ' m-grid--shared' : '')
  $('home').innerHTML = `<div class="m-col1">
      <div class="section-head m-head1"><h2 class="section-title">Coming up</h2></div>
      <div class="m-line"><div class="m-today">${today()}</div>${events()}</div>
    </div>${allTasks(all)}${all.map(section).join('')}`
}

// ——— Undo ———
let undo
function toast(text, pot, back) {
  undo = { pot, back }
  $('toast-text').textContent = text
  $('toast').hidden = false
}
$('toast-undo').onclick = () => { undo.back(); $('toast').hidden = true; draw(); focusPot(undo.pot) }
function focusPot(id) {
  const owner = Object.entries(pots()).find(([, list]) => list.some(p => p.id === id))[0]
  ;(document.querySelector(`[data-pot="${id}"]`) ?? document.querySelector(`[data-more="${owner}"]`))?.focus()
}

// ——— Pot: pin or unpin ———
const everyPot = () => Object.values(pots()).flat()
function potDialog(id) {
  const p = everyPot().find(row => row.id === id)
  const joint = pots().household.some(row => row.id === id)
  $('sheet').dataset.back = `[data-pot="${id}"]`
  const section = Object.values(pots()).find(list => list.some(row => row.id === id))
  const lastPin = p.pinned && section.filter(row => row.pinned).length === 1
  $('sheet').innerHTML = `<h2 id="sheet-title">${p.name}</h2><p class="figure">${p.figure}</p><p class="supporting">${p.meta}</p>
    <button type="button" class="button button--outline" id="pin">${p.pinned ? 'Unpin from Home' : 'Pin to Home'}</button>
    <p class="supporting">${joint ? 'Pins on household pots show for both of you.' : 'Only its owner’s Home shows this pin.'}${lastPin ? ` It’s the only pin here, so unpinning shows all ${section.length} pots.` : ''}</p><button type="button" class="button" data-close>Close</button>`
  $('pin').onclick = () => {
    const before = pins[id]
    pins[id] = !p.pinned
    draw(); $('sheet').close()
    focusPot(id)
    toast(`${p.name} ${p.pinned ? 'unpinned' : 'pinned'}`, id, () => { if (before === undefined) delete pins[id]; else pins[id] = before })
  }
  $('sheet').showModal()
}

// ——— Where the money comes from ———
function findDialog(to) {
  const pounds = to === 'bills' ? 45 : 12
  const name = to === 'bills' ? 'Bills' : 'Giving'
  const household = (id) => pots().household.some(row => row.id === id)
  const sources = everyPot().filter(p => p.spare >= pounds && p.id !== 'ben-spending')
    .sort((a, b) => Number(household(b.id) === household(to)) - Number(household(a.id) === household(to)))
  const knock = (p) => {
    const behind = Math.round(p.plan * p.pace / 100) - (p.spare - pounds)
    return [behind > 0 ? `${money(behind)} faster than an even pace after` : '', household(p.id) === household(to) ? '' : household(p.id) ? 'household money' : 'your own money'].filter(Boolean).join(' · ')
  }
  const whose = (id) => pots().household.some(row => row.id === id) ? 'Household' : shared ? 'Ada' : 'Yours'
  $('sheet').dataset.back = `[data-find="${to}"]`
  $('sheet').innerHTML = `<h2 id="sheet-title">Find ${money(pounds)} for ${name}</h2><p class="supporting">Move it in your banking app, then record it here.</p>
    <fieldset><legend class="visually-hidden">Take it from</legend>${sources.map(p => `<label class="choice"><input type="radio" name="from" value="${p.id}"><span><strong>${p.name}</strong><span class="supporting">${whose(p.id)} · ${money(p.spare)} now, ${money(p.spare - pounds)} after</span>${knock(p) ? `<span class="supporting">${knock(p)}</span>` : ''}</span></label>`).join('')}</fieldset>
    <button type="button" class="button button--primary" id="moved" disabled>I’ve moved ${money(pounds)}</button><button type="button" class="button" data-close>Cancel</button>`
  $('sheet').querySelector('fieldset').onchange = () => { $('moved').disabled = false }
  $('moved').onclick = () => {
    const source = sources.find(p => p.id === $('sheet').querySelector('[name=from]:checked').value)
    movedTo[to] = { from: source.id, name: source.name, pounds }
    draw(); $('sheet').close()
    if (to === 'bills') $('done')?.focus()
    else { focusPot(to); toast(`${money(pounds)} moved from ${source.name} to ${name}`, to, () => { delete movedTo[to] }) }
  }
  $('sheet').showModal()
}

$('sheet').onclick = (event) => { if (event.target.closest('[data-close]')) $('sheet').close() }
// The row behind the sheet may have been redrawn: put focus back on what now stands for it.
$('sheet').addEventListener('close', () => document.querySelector($('sheet').dataset.back)?.focus())

const closeWhy = () => document.querySelectorAll('[data-why]').forEach(button => { button.setAttribute('aria-expanded', 'false'); $(button.getAttribute('aria-controls')).hidden = true })
addEventListener('keydown', (event) => { if (event.key === 'Escape') closeWhy() })
addEventListener('click', (event) => { if (!event.target.closest('.owner-head')) closeWhy() })

$('home').onclick = (event) => {
  const target = event.target.closest('button')
  if (!target) return
  const { why, pot: potId, find, more, move, unmove } = target.dataset
  if (why) { const was = target.getAttribute('aria-expanded') === 'true'; closeWhy(); target.setAttribute('aria-expanded', !was); $('why-' + why).hidden = was }
  if (potId) potDialog(potId)
  if (find) findDialog(find)
  if (more) { open[more] = !open[more]; draw(); document.querySelector(`[data-more="${more}"]`)?.focus() }
  if (move) { const i = +move; moves[i].done = !moves[i].done; draw(); document.querySelector(`[data-move="${i}"]`)?.focus() }
  if (unmove) { delete movedTo[unmove]; draw(); document.querySelector(`[data-find="${unmove}"]`)?.focus() }
}

$('switch').innerHTML = '<span>Example state:</span>' + Object.entries(STATES).map(([key, name]) => `<a href="?state=${key}"${key === state ? ' aria-current="page"' : ''}>${name}</a>`).join('')
$('month').textContent = 'December'
$('date').textContent = `${paid ? 'Thursday 24' : 'Tuesday 8'} December · ${stale ? 'Amex recorded to 26 November' : `spending recorded to ${paid ? 23 : 7} December`}`
draw()
