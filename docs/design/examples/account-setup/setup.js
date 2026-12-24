/* global document, location, URLSearchParams, addEventListener, sectionTabs, JOINT, ADA, VERSIONS, MATCHES */
const asked = new URLSearchParams(location.search)
const state = asked.get('state') ?? 'about'
const app = document.getElementById('app')
const version = state.match(/-(hard|same|short)$/)?.[1] ?? 'main'
const { pots: POTS, asks } = VERSIONS[version]

// ——— Words and marks ———
const money = (n) => '£' + n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const icon = (path, extra = '') => `<svg${extra} aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const CHECK = icon('<path d="M3 8.5l3.2 3L13 4.5"/>')
const ALERT = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75M8 11.25h.01"/>')
const CLOCK = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.5 1.5"/>')
const PENCIL = icon('<path d="M10.5 3.5l2 2L6 12l-2.8.8L4 10z"/>')
const DOWN = icon('<path d="M3.5 6L8 10.5 12.5 6"/>', ' class="chevron"')
const CHEVRON = icon('<path d="M6 3.5L10.5 8 6 12.5"/>', ' class="chevron"')
const CLOSE = icon('<path d="M4 4l8 8M12 4l-8 8"/>')
const SEAL = '<svg class="funnel-seal" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29"/><path d="M20 33l8 8 16-17"/></svg>'
const OLD = '16/12 21:40'
// A date never breaks between its day and its month.
const whole = (html) => html.replace(/(\d{1,2}) (January|March|November|December)/g, '$1\u00a0$2')
const to = (next, extra = '') => `setup.html?state=${next}${extra}`
const link = (label, next, kind = 'primary') => `<a class="button button--${kind}" href="${to(next)}">${label}</a>`

// ——— The full-screen flow ———
/** `now` is the step, of five. Approving again is one thing, so it has no steps and no count. */
function flow(now, body, { close = now > 2 ? 'settings-half' : 'settings-start', centred = false } = {}) {
  app.className = 'funnel-page'
  app.innerHTML = whole(`<header class="funnel-top"><a class="button button--quiet" href="${to(close)}">Close</a>${now ? `<p class="count">Set up Monzo · ${now} of 5</p>` : ''}</header>
    ${now ? `<div class="funnel-progress" aria-hidden="true">${Array.from({ length: 5 }, (_, i) => `<span class="${i < now - 1 ? 'is-done' : i === now - 1 ? 'is-now' : ''}"></span>`).join('')}</div>` : ''}
    <main class="funnel-body setup-body${centred ? ' setup-body--centred' : ''}">${body}</main>`)
}
const actions = (main, back = '') => `<div class="funnel-actions">${main}${back ? `<span class="row">${back}</span>` : ''}</div>`
const ended = (title, text) => `<div class="funnel-done-head">${SEAL}<h1>${title}</h1><p class="lede">${text}</p></div>`
const lede = (title, text = '') => `<div><h1>${title}</h1>${text ? `<p class="lede">${text}</p>` : ''}</div>`
const notice = (text) => `<p class="setup-notice" role="status">${ALERT}<span>${text}</span></p>`

// ——— 1 · What this does ———
function about() {
  const terms = [
    ['What North reads', 'Your accounts and pots, their balances, and the last 89 days of transactions.'],
    ['Who can see it', 'You and Ben both see the joint account and its pots. Only you see your own account and pots, until you link one to North. Then you both see its balance, and a linked pot’s moves.'],
    ['What North can do', 'For now, North only reads. Monzo’s access would also let an app move money between your account and its pots, but never pay anyone else. Those moves are planned for later. They’ll be off until you turn them on, and nothing will move unless you press a button.'],
    ['How to stop', 'Disconnect in Settings whenever you like. Your pots go back to balances you type and moves you tick, and nothing already done is lost.'],
  ]
  flow(1, `${lede('Connect Monzo', 'Your balances and pot moves come from Monzo, so you don’t have to type or tick them.')}
    <dl class="terms card">${terms.map(([name, text]) => `<div><dt>${name}</dt><dd>${text}</dd></div>`).join('')}</dl>
    <p class="supporting">Your figures in North stay as they are until you press Finish at the end.</p>
    ${actions(link('Continue to Monzo', 'approve'), link('Not now', 'settings-start', 'quiet'))}`)
}

// ——— 2 · Connect, and approving again. The same waits and the same ways for it to fail ———
function connecting() {
  const again = state.startsWith('again'), kind = state.replace(/^again-?/, '') || (again ? 'start' : 'approve')
  const step = again ? 0 : 2, options = { centred: true, close: again ? kind === 'done' ? 'home-fresh' : 'home-ended' : kind === 'reading' ? 'settings-half' : 'settings-start' }
  const waiting = (words) => `<p class="setup-wait" role="status">${CLOCK}${words}</p>`
  const retry = (label, next = again ? 'again-approve' : 'approve') => actions(link(label, next), link(again ? 'Back to Home' : 'Back to Settings', options.close, 'quiet'))
  const kept = again ? 'Your pots stay linked, and their last balances are kept.' : 'Nothing was read, and nothing in North has changed.'
  const body = {
    start: () => `${lede('Approve Monzo again', `Monzo asks for this about every 90 days. North last checked it ${OLD}, and can’t say what to move until you approve.`)}
      <p>Your pots stay linked, so there’s nothing to set up.</p>${actions(link('Continue to Monzo', 'again-approve'), link('Not now', 'home-ended', 'quiet'))}`,
    early: () => `${lede('Approve Monzo again', 'Monzo asks for this about every 90 days. Everything works until 29 December, and approving now saves doing it then.')}
      <p>Your pots stay linked, so there’s nothing to set up.</p>${actions(link('Continue to Monzo', 'again-approve'), link('Not now', 'list-renew', 'quiet'))}`,
    approve: () => `${lede('Approve in your Monzo app', 'You’ve signed in. Now open Monzo on your phone and approve North there.')}${waiting('Waiting for Monzo. This page goes on by itself.')}`,
    reading: () => `${lede('Approved', again ? 'North is reading what it missed since 16 December.' : 'North is reading the last 89 days.')}${waiting(again ? 'This page goes on by itself.' : 'This can take a few minutes. You can close this and come back.')}`,
    late: () => `${lede('Not approved yet', 'North has stopped waiting. If you’ve approved it since, check again. If Monzo never asked you, start again.')}${actions(link('Check again', again ? 'again-reading' : 'reading'), link('Start again', again ? 'again' : 'about', 'quiet'))}`,
    refused: () => `${lede('Monzo wasn’t approved', kept)}${again ? '<p>North still can’t check Monzo, so it won’t say what to move.</p>' : ''}${retry('Try again')}`,
    other: () => `${lede('That was a different Monzo sign-in', 'Nothing was saved. Sign in to Monzo as the person who connected it, Ada.')}${retry('Try again')}`,
    done: () => `${ended('Monzo is up to date', 'North has caught up since 16 December. Approve again by 17 March.')}
      <ul class="card setup-rows">${[JOINT, ADA].map((name) => `<li><strong>${name}</strong><span class="supporting">From Monzo · 09:14</span></li>`).join('')}</ul>${actions(link('Back to Home', 'home-fresh'))}`,
  }[kind]
  flow(step, body(), options)
}

// ——— One question, in step 3 or step 4 ———
// Answers come from the address, then from the state, then from North's suggestion.
const answered = state.startsWith('finish') || state === 'resume' || state.startsWith('undo') || state.startsWith('done')
const GIVEN = answered ? { tax: 'make', bills: 'yes' } : {}
const suggestion = (ask) => ask.options?.find((option) => option[3])?.[0]
const answer = (ask) => asked.get(ask.id) || GIVEN[ask.id] || suggestion(ask)
const missed = state.includes('missed')

function question(ask, columns = true) {
  const chosen = answer(ask), wrong = missed && ask.must && !chosen
  const option = ([value, text, meaning, suggested]) => `<label class="answer"><input type="radio" name="${ask.id}" value="${value}"${chosen === value ? ' checked' : ''}><span>${text}<small>${suggested ? 'Suggested · ' : ''}${meaning}</small></span>${CHECK}</label>`
  return `<fieldset class="ask card${wrong ? ' is-wrong' : ''}" id="ask-${ask.id}"${ask.must ? ' data-must' : ''}><legend class="visually-hidden">${ask.pot}${ask.where ? `, ${ask.where}` : ''}</legend>
    <p class="ask__pot"><strong>${ask.pot}</strong><span class="supporting">${ask.where}</span></p><p class="ask__say">${ask.say}</p>
    ${columns && ask.rows ? `<table class="ask__rows"><thead><tr><td></td><th scope="col">North</th><th scope="col">Monzo</th></tr></thead><tbody>${ask.rows.map(([name, north, bank]) => `<tr><th scope="row">${name}</th><td>${money(north)}</td><td>${money(bank)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${ask.options ? `<div class="answers">${ask.options.map(option).join('')}</div>` : ''}
    <p class="ask__wrong" role="alert"${wrong ? '' : ' hidden'}>${ALERT}Choose an answer to go on</p>
    ${ask.note ? `<p class="note">${ask.note}</p>` : ''}${ask.split ? `<a class="button button--quiet ask__split" href="${to(state, '&one=1')}">Answer one at a time</a>` : ''}</fieldset>`
}
const group = (title, list, columns) => list.length ? `<section class="setup-section"><h2 class="section-title">${title}</h2>${list.map((ask) => question(ask, columns)).join('')}</section>` : ''
/** What only the person can say comes first, then what North suggests, then what has nothing to choose. */
const questions = (list, columns) => group('For you to answer', list.filter((a) => a.options && !suggestion(a)), columns) + group('North’s suggestions', list.filter(suggestion), columns) + group('Nothing to choose', list.filter((a) => !a.options), columns)
const goOn = (label, next, back) => actions(`<button type="button" class="button button--primary" data-next="${next}">${label}</button>`, link('Back', back, 'quiet'))
const suffix = version === 'main' ? '' : `-${version}`

// ——— 3 · Match accounts and pots ———
function match() {
  const open = MATCHES[version] ?? [], taken = open.map((ask) => `${ask.matches}|${ask.where}`)
  const main = POTS.find((item) => item.main), same = POTS.filter((item) => !item.main && !taken.includes(`${item.pot}|${item.in}`))
  const bank = (item) => { const { held } = { ...item.now, ...item.after?.({}) }; return money(held) }
  const lists = [JOINT, ADA].map((where) => [where, same.filter((item) => item.in === where)])
  flow(3, `${lede('Match your pots', open.length ? `${same.length} pots have the same name in North and Monzo${main ? `, and ${main.pot} is ${main.in}’s main balance` : ''}. ${open.length === 1 ? 'One needs' : `${open.length} need`} a look.` : `All ${same.length} pots have the same name in North and Monzo.`)}
    ${questions(open, false)}
    <section class="setup-section"><h2 class="section-title">Same name in both</h2>
      ${lists.map(([where, list]) => `<div class="change-group"><h3 class="pot-group">${where}</h3><ul class="card setup-rows">${list.map((item) => `<li><span><strong>${item.pot}</strong><span class="supporting">${bank(item)} in Monzo</span></span><button type="button" class="button button--quiet" aria-label="Change, ${item.pot}" data-match="${item.pot}|${where}">Change</button></li>`).join('')}</ul></div>`).join('')}</section>
    ${main ? `<section class="setup-section"><h2 class="section-title">Main balance</h2><div class="change-group"><h3 class="pot-group">${main.in}</h3><ul class="card setup-rows"><li><span><strong>${main.pot}</strong><span class="supporting">${bank(main)} in Monzo, outside its pots</span></span></li></ul></div>
      <p class="supporting">Cards spend from the main balance, so ${main.pot} follows the account itself, not a Monzo pot. No pot in North uses ${ADA}’s main balance, so only its pots are linked.</p></section>`
    : '<p class="supporting">Only pots are linked. No pot in North uses either account’s main balance.</p>'}
    ${goOn('Confirm matches', version === 'same' ? 'finish-same' : `balances${suffix}`, 'about')}`)
}
function changeMatch(which = `Bills|${JOINT}`) {
  const [pot, where] = which.split('|')
  sheet(`Match ${pot}`, `<p>Which Monzo pot is ${pot} in ${where}?</p><div class="answers">${question({ id: 'pick', pot, where, say: '', options: [['same', pot, 'Same name', true], where === ADA ? ['car', 'Car repairs', '£85.00 in it'] : ['old', 'The other Holidays', '£4.50 in it'], ['typed', 'It isn’t in Monzo', 'You go on typing its balance']] }).match(/<label[\s\S]*<\/label>/)[0]}</div>`, '<button type="button" class="button button--quiet" data-close>Cancel</button><button type="button" class="button button--primary" data-close>Save</button>')
}

// ——— 4 · Sort out balances ———
function balances() {
  const list = asks(asked.has('one')), differ = POTS.filter((item) => item.after).length, agree = POTS.length - differ
  const resumed = state === 'resume', choosing = list.some((ask) => ask.options)
  flow(4, `${lede('Sort out balances', `${differ === 1 ? '1 pot doesn’t' : `${differ} pots don’t`} match Monzo. ${resumed ? 'You started on 16 December, and your answers are still here.' : choosing ? 'Your answers show in the next step before anything changes.' : 'You’ll see what changes in the next step, before it does.'}`)}
    ${questions(list)}
    <p class="agree">${CHECK}${agree} pots match</p>
    ${goOn('Continue', `finish${suffix}`, `match${suffix}`)}`)
}

// ——— 5 · Check and finish ———
const LINES = [['held', 'In the pot'], ['out', 'To move to Amex'], ['into', 'To move in'], ['left', 'Left']]
function results() {
  const answers = {}
  asks(asked.has('one')).forEach((ask) => (ask.covers ?? [ask.id]).forEach((id) => { answers[id] = answer(ask) }))
  return POTS.map((item) => {
    const after = item.after ? { ...item.now, ...item.after(answers) } : item.now
    const differs = (key) => item.now[key] !== after[key]
    // Left always shows, because it's what can be spent. When it changes, what's to move shows too, so the sum adds up.
    const lines = LINES.filter(([key]) => item.now[key] !== undefined && (differs(key) || key === 'left' || key === 'out' && differs('left')))
    return { ...item, to: after, why: after.why, changes: !!item.after, moveIn: after.into > (item.now.into ?? 0) ? after.into : 0, lines: lines.map(([key, name]) => [key === 'held' && item.main ? 'Main balance' : name, item.now[key], after[key]]) }
  })
}
const askFor = (item) => asks(asked.has('one')).find((ask) => ask.id === item.ask || ask.covers?.includes(item.ask))
const change = (item) => `<tbody>
  <tr><th scope="rowgroup" colspan="3"><span class="change__pot">${item.pot}</span><span class="note">${item.why}</span></th></tr>
  ${item.lines.map(([name, now, after]) => `<tr class="${now === after ? 'is-same' : ''}"><th scope="row">${name}</th><td>${money(now)}</td><td>${money(after)}</td></tr>`).join('')}
  ${item.ask ? `<tr class="change__answer"><td colspan="3"><button type="button" class="button button--quiet" aria-label="Change answer, ${item.pot}" data-back="balances${suffix}#ask-${askFor(item).id}">Change answer</button></td></tr>` : ''}</tbody>`
const changeCard = ([account, list]) => `<div class="change-group"><h3 class="pot-group">${account}</h3><div class="card"><table class="before-after"><thead><tr><td></td><th scope="col">Now</th><th scope="col">After</th></tr></thead>${list.map(change).join('')}</table></div></div>`
const byAccount = (list) => [JOINT, ADA].map((where) => [where, list.filter((item) => item.in === where)]).filter(([, found]) => found.length)
const changeSection = (title, list) => list.length ? `<section class="change-section"><h2 class="section-title">${title}</h2>${byAccount(list).map(changeCard).join('')}</section>` : ''
const sameTable = ([account, list]) => `<table class="same__pots"><thead><tr><th scope="col">${account}</th><th scope="col">In the pot</th></tr></thead><tbody>${list.map((item) => `<tr><th scope="row">${item.pot}</th><td>${money(item.now.held)}</td></tr>`).join('')}</tbody></table>`

const UNDO = 'You can undo this until money next moves in or out of these pots, which could be today. After that, you can still disconnect without losing anything.'
function finish() {
  const all = results(), changed = all.filter((item) => item.changes), moving = changed.filter((item) => item.moveIn), rest = changed.filter((item) => !item.moveIn), same = all.filter((item) => !item.changes)
  const lost = state === 'finish-lost', checking = state === 'finish-checking'
  const intro = changed.length ? `${changed.length} of your ${all.length} pots will change when you press Finish. ${moving.map((item) => `${item.pot} will need ${money(item.moveIn)} moved in.`).join(' ')}` : `All ${all.length} pots match Monzo, so no figures change.`
  const button = checking ? '<button type="button" class="button button--primary" disabled>Checking Monzo…</button>' : `<button type="button" class="button button--primary" data-next="done${suffix}">${lost ? 'Try again' : 'Finish'}</button>`
  flow(5, `${lede('Check and finish', intro)}
    ${changeSection('Money to move in', moving)}${changeSection(moving.length ? 'Other changes' : 'What changes', rest)}
    <div class="same card"><button type="button" class="same__fold" aria-expanded="false" data-fold>${same.length} pots stay the same${DOWN}</button><div hidden>${byAccount(same).map(sameTable).join('')}</div></div>
    <section class="section"><h2 class="section-title">What North stops asking for</h2>
      <p>The balances of these ${all.length} pots, and a tick for each move between them.</p>
      <p class="supporting">You’ll still tick what you send from Starling, which North can’t see.</p></section>
    <p class="supporting">${UNDO}</p>
    ${lost ? notice('<strong>Can’t reach Monzo, last checked 09:12</strong>North checks once more before it finishes. Nothing has changed, and your answers are kept.') : ''}
    ${actions(button, `<button type="button" class="button button--quiet" data-back="${version === 'same' ? 'match-same' : `balances${suffix}`}">Back</button>`)}`)
}
/** Finish checks Monzo first. When that brings something new, only what it changed is shown. */
function finishNew() {
  const bills = { pot: 'Bills', in: JOINT, why: '£32.00 left at 09:31, for a bill Monzo paid', lines: [['In the pot', 214, 182]] }
  flow(5, `${lede('One more change', 'Money moved in Monzo since you started. Everything else is as you checked it.')}${changeSection('What’s new', [bills])}
    <p class="supporting">${UNDO}</p>${actions(link('Finish', 'done'), link('See everything again', 'finish', 'quiet'))}`)
}

// ——— After Finish ———
function done() {
  const moving = results().filter((item) => item.moveIn)
  flow(0, `${ended('Monzo is connected', 'Your 10 pots now follow Monzo.')}
    ${moving.length ? `<section class="setup-section"><h2 class="section-title">Next</h2><ul class="card setup-rows">${moving.map((item) => `<li><span><strong>Move ${money(item.moveIn)} to ${item.pot}</strong><span class="supporting">North ticks this when Monzo shows it</span></span></li>`).join('')}</ul></section>` : ''}
    <p class="supporting">${UNDO}</p>
    ${actions(link('Back to Home', 'home-fresh'), '<button type="button" class="button button--quiet" data-undo>Undo setup</button>')}`, { centred: true, close: 'settings-done' })
}
function undo() {
  if (state === 'undo-late') return sheet('Setup can’t be undone now', '<p>Money moved in Bills at 10:05, and North has counted it. You can still disconnect. Your pots go back to balances you type and moves you tick, and nothing already done is lost.</p>', `${link('Disconnect', 'settings-later', 'quiet')}<button type="button" class="button button--primary" data-close>Close</button>`)
  const moved = state === 'undo-moved' ? '<p>The £900.00 you moved to Tax savings at 09:31 will be open again, for you to tick.</p>' : ''
  return sheet('Undo setup?', `<p>All 10 pots go back to the figures they had before you pressed Finish, and to balances you type and moves you tick.</p>${moved}<p class="supporting">Monzo stays connected, so you can set it up again.</p>`, `<button type="button" class="button button--quiet" data-close>Keep it</button>${link('Undo setup', 'undone')}`)
}

// ——— The page around Home and Settings ———
const nav24 = (path, size) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const NAV = [['Home', '<path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>'], ['Spending', '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>'], ['Plan', '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>']]
const ACCOUNT = '<a class="account" href="#account" aria-label="Account and settings, Ada"><span class="avatar" aria-hidden="true">A</span></a>'
function shell(current, body) {
  const items = (size, wrap) => NAV.map(([name, path]) => wrap(`<a href="#${name}"${name === current ? ' aria-current="page"' : ''}>${size === 22 ? `<span class="tab-icon">${nav24(path, size)}</span>` : nav24(path, size)}${name}</a>`)).join('')
  app.className = 'shell'
  app.innerHTML = whole(`<nav class="sidebar" aria-label="Main"><p class="wordmark">north.</p><ul>${items(20, (a) => `<li>${a}</li>`)}</ul><a class="sidebar-account" href="#account"><span class="avatar" aria-hidden="true">A</span>Ada</a></nav>
    <main>${body}</main><nav class="tabbar" aria-label="Main">${items(22, (a) => a)}</nav>`)
}

// ——— Settings › Accounts & pots › Connections ———
function settings() {
  const kind = state.startsWith('undo') && state !== 'undone' ? state === 'undo-late' ? 'later' : 'done' : state === 'undone' ? 'half' : state.replace('settings-', '')
  // An account's row is its main balance: linked to the pot that uses it, or to nothing.
  const linked = (name, pot, held, cls = '') => `<li${cls}><span>${name}<span class="supporting">${pot}</span></span>${held === undefined ? '' : `<span class="supporting">${money(held)}</span>`}</li>`
  const rows = (where, name) => {
    const all = results().filter((item) => item.in === where), main = all.find((item) => item.main)
    return linked(`<strong>${name}</strong>`, main ? `Main balance linked to ${main.pot}` : 'Main balance not linked', main?.to.held)
      + all.filter((item) => !item.main).map((item) => linked(item.pot, `Linked to ${item.pot}`, kind === 'later' && item.pot === 'Bills' ? 182 : state === 'undo-moved' && item.pot === 'Tax savings' ? 2550 : item.to.held, ' class="is-pot"')).join('')
  }
  const body = {
    start: () => `<p>North can read balances and pot moves from your bank, so you don’t have to type them.</p><div class="connection__actions">${link('Connect Monzo', 'about', 'outline')}</div>`,
    half: () => `<p class="supporting">Ada’s Monzo · Connected ${state === 'undone' ? '09:12' : '16/12 20:50'}</p>
      <div class="card setup-half"><p><strong>${state === 'undone' ? 'Setup undone' : 'Setup isn’t finished'}</strong></p><p>${state === 'undone' ? 'Your figures are back as they were, and you type balances and tick moves again.' : 'Your figures haven’t changed. Your answers so far are kept.'}</p><p class="supporting">If you don’t finish, North disconnects Monzo by itself on ${state === 'undone' ? '16' : '15'} January.</p></div>
      <div class="connection__actions">${link(state === 'undone' ? 'Set up again' : 'Finish setting up', state === 'undone' ? 'match' : 'resume')}<button type="button" class="button button--outline">Disconnect</button></div>`,
    done: () => `<p class="supporting">Ada’s Monzo · Last checked 09:32 · Approve again by 17 March</p><ul class="card">${rows(JOINT, 'Joint account')}${rows(ADA, 'Own account')}</ul>
      <div class="connection__actions"><button type="button" class="button button--outline">Check now</button><button type="button" class="button button--outline">Disconnect</button>${kind === 'done' ? '<button type="button" class="button button--quiet" data-undo>Undo setup</button>' : ''}</div>
      ${kind === 'done' ? '<p class="supporting">You can undo setup until money next moves in or out of these pots.</p>' : ''}`,
  }
  body.later = () => body.done().replace('09:32', '10:05')
  shell('', `<div class="page"><div class="page-head"><div><h1 class="visually-hidden">Settings</h1><p class="date">Thursday 17 December</p></div>${ACCOUNT}</div>
    <section class="connection"><h2 class="section-title">Settings</h2><p class="crumbs">Settings${CHEVRON}Accounts &amp; pots</p><h3 class="section-title">Connections</h3>${body[kind]()}</section></div>`)
}

// ——— Home and its list of accounts, as ../one-update draws them, for the way in to approving again and to a half-finished setup ———
function home() {
  const ended = state.endsWith('ended'), half = state === 'home-half', renew = state === 'list-renew'
  const PACE = 45
  const tracker = (name, figure, meta, bar, mark = '') => `<li><button type="button" class="tracker figure-row${bar ? '' : ' tracker--status'}"><span class="tracker__name">${name}</span><span class="tracker__figure${mark ? ' status status--item' : ''}">${mark}${figure}</span>${bar ? `<span class="tracker__bar" aria-hidden="true" style="--value:${bar}%;--pace:${PACE}%"><span class="tracker__fill"></span><span class="tracker__pace"></span></span>` : ''}<span class="tracker__meta supporting">${meta}</span></button></li>`
  const task = (title, meta, href, cls = '') => `<li class="${cls}"><a class="task-link" href="${href}"><span class="task-text"><span class="task-title">${title}</span><span class="task-meta supporting">${meta}</span></span>${CHEVRON}</a></li>`
  // A half-finished setup comes after anything that asks for money to be moved.
  const first = ended ? task('Approve Monzo again', 'North can’t say what to move until you do', to('again')) : half ? task('Finish setting up Monzo', 'Your answers so far are kept', to('resume')) : ''
  const move = ended ? '' : task('Move £261.79 into the Amex pot', 'Until then, your Monzo pots show more than you have', '#moves')
  const amex = ended ? task('Upload Amex transactions', 'Last uploaded 16 December, or say there’s nothing new', '#upload', 'on-computer') : ''
  const day = ended ? '15 December' : '16 December', line = ended ? 'Approve Monzo again' : renew ? 'Approve Monzo again by 29 December' : 'All up to date'
  const stop = (what, when, cls = '') => `<li class="${cls}"><span class="m-what"><strong>${what}</strong><span class="supporting">${when}</span></span></li>`
  const section = (key, title, list, extra, tasks) => `<section class="section owner sec-${key}" aria-labelledby="h-${key}"><div class="section-head owner-head"><h2 class="section-title" id="h-${key}">${title}</h2><button type="button" class="why-button status">${CHECK}On track</button></div>${extra}<ul class="trackers">${list.join('')}</ul>${tasks ? `<ul class="m-tasks">${tasks}</ul>` : ''}</section>`
  const owes = ended ? '' : `<a class="owes" href="#moves"><span class="owes__text">${CLOCK}<span><strong>£58.20 to send</strong> to Monzo Joint for your Amex spending</span></span>${CHEVRON}</a>`
  // With nothing linked yet, Home says only how far spending is recorded.
  const basis = half ? `<p class="supporting">Spending recorded to ${day}</p>` : `<p class="supporting basis-linked${renew ? ' basis-linked--long' : ''}"><span><span class="on-computer">Latest transaction ${day}</span><span class="on-phone">Latest ${day}</span></span><button type="button" class="button button--quiet basis-link" data-list>${line}${CHEVRON}</button></p>`
  const card = `<div class="next"><div><h2>Pay the November Amex bill</h2><p>Household · £486.30 from the Amex pot · due 19 December${ended ? '<br>Can’t check Monzo. Check the bill isn’t already paid.' : ''}</p></div><button type="button" class="button">Pay it</button></div>`
  shell('Home', `<div class="page m-page phone-layout"><h1 class="visually-hidden">Home</h1><div class="page-head"><div><p class="m-month">December</p><p class="date">Thursday 17 December</p>
      ${basis}</div>${ACCOUNT}</div>
    <div class="m-grid" id="home"><div class="m-col1"><div class="section-head m-head1"><h2 class="section-title">Coming up</h2></div><div class="m-line"><div class="m-today on-computer">${card}</div>
      <ol class="m-events" aria-label="Coming up">${stop('Water £128', '21 December · Household')}${stop('Phone £32', '22 December · Household')}${stop('Your pay', `<button type="button" class="button button--quiet date-edit">Wednesday 23 December${PENCIL}</button>`)}${stop('Ben’s pay', 'Thursday 24 December', 'is-other')}</ol></div></div>
      <section class="section m-todo-all" aria-labelledby="h-todo"><div class="section-head"><h2 class="section-title" id="h-todo">To do</h2></div><div class="on-phone">${card}</div><ul class="m-tasks" style="display:block;margin:0">${ended ? first + move : move + first}</ul></section>
      ${section('household', 'Household', [tracker('Groceries', '£224.00 left', 'of £450 · about £14 a day', 50), tracker('Spending', '£253.00 left', 'of £400 · about £16 a day', 63), tracker('Bills', 'Covered', '£54.00 spare · £160.00 still due', 0, CHECK), tracker('Subscriptions', 'Covered', '£0.00 spare · £12.00 still due', 0, CHECK)], '', ended ? first + amex : move + first)}
      ${section('ada', 'Yours', [tracker('Spending', '£120.00 left', 'of £200 · about £8 a day', 60), tracker('Emergency', '£2,400.00', 'Chase Ada', 0)], owes, '')}</div></div>`)
  const tabs = () => { const root = document.getElementById('home'); sectionTabs({ root, label: 'Home sections', panels: () => [
    { id: 'todo', name: 'To do', el: root.querySelector('.m-todo-all') },
    ...[...root.querySelectorAll('.owner')].map((el) => ({ id: el.className.match(/sec-(\w+)/)[1], name: el.querySelector('.section-title').textContent, el, status: () => el.querySelector('.why-button') })),
    { id: 'coming', name: 'Coming up', el: root.querySelector('.m-events') }] }) }
  document.body.append(Object.assign(document.createElement('script'), { src: '../sections.js', onload: tabs }))
}
function accountList() {
  const ended = state.endsWith('ended'), renew = state === 'list-renew', monzo = ended ? `From Monzo · ${OLD}` : 'From Monzo · 09:12'
  const row = ([name, meta]) => `<li><div class="task-link"><span class="task-text"><span class="task-title">${name}</span><span class="task-meta supporting">${meta}</span></span></div></li>`
  const part = (title, list) => list.length ? `<section><h3 class="pot-group">${title}</h3><ul>${list.map(row).join('')}</ul></section>` : ''
  const amex = ['Amex', ended ? 'Uploaded · 16/12 21:05' : 'Uploaded · 08:50'], bank = [[JOINT, monzo], [ADA, monzo]], chase = ['Chase Ada', 'Typed · 02/12 20:15']
  const fix = ended || renew ? `<section class="account-fix"><span class="task-text"><span class="task-title">Ada’s Monzo</span><span class="task-meta supporting">${ended ? 'North can’t check Monzo until you approve it again' : 'Approve again by 29 December'}</span></span><a class="button button--outline button--small" href="${to(ended ? 'again' : 'again-early')}">Approve again</a></section>` : ''
  sheet('Accounts', `<div class="accounts">${fix}${part('Out of date', ended ? [amex, ...bank] : [])}${part('Up to date', ended ? [chase] : [amex, ...bank, chase])}${part('Ben’s', [['Nationwide Ben', 'Typed · 28/11 10:05']])}</div>`, ended ? '<button type="button" class="button button--primary on-computer">Update</button><button type="button" class="button button--outline on-phone">Check now</button>' : '<button type="button" class="button button--outline">Check now</button>')
}
function sheet(title, body, foot) {
  document.querySelector('dialog')?.remove()
  document.body.insertAdjacentHTML('beforeend', `<dialog class="sheet" aria-labelledby="sheet-title"><span class="sheet__handle" aria-hidden="true"></span><div class="sheet__head"><h2 id="sheet-title" tabindex="-1" autofocus>${title}</h2><button type="button" class="button button--quiet button--icon" aria-label="Close" data-close>${CLOSE}</button></div><div class="sheet__body">${body}</div><div class="sheet__foot">${foot}</div></dialog>`)
  document.querySelector('dialog').showModal()
}

// ——— Which screen ———
if (state === 'about') about()
else if (state.startsWith('again') || ['approve', 'reading', 'late', 'refused'].includes(state)) connecting()
else if (state.startsWith('match')) { match(); if (state === 'match-change') changeMatch() }
else if (state.startsWith('balances') || state === 'resume') balances()
else if (state === 'finish-new') finishNew()
else if (state.startsWith('finish')) finish()
else if (state.startsWith('done')) done()
else if (state.startsWith('settings') || state.startsWith('undo')) { settings(); if (state.startsWith('undo') && state !== 'undone') undo() }
else { home(); if (state.startsWith('list')) accountList() }
document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' })

// ——— The few things that work ———
/** The answers on this page and those already in the address, so the next step can show what they do. */
const answersNow = () => { const all = new URLSearchParams(asked); all.delete('state'); document.querySelectorAll('.ask').forEach((ask) => { const input = ask.querySelector('input'), picked = ask.querySelector(':checked'); if (input) all.set(input.name, picked?.value ?? '') }); return all.size ? `&${all}` : '' }
addEventListener('change', (event) => {
  const ask = event.target.closest('.ask')
  ask?.classList.remove('is-wrong')
  if (ask) ask.querySelector('.ask__wrong').hidden = true
})
addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  if (button.matches('[data-fold]')) { const open = button.getAttribute('aria-expanded') !== 'true'; button.setAttribute('aria-expanded', open); button.nextElementSibling.hidden = !open }
  if (button.matches('[data-close]')) button.closest('dialog').close()
  if (button.matches('[data-undo]')) undo()
  if (button.matches('[data-list]')) accountList()
  if (button.dataset.match) changeMatch(button.dataset.match)
  if (button.dataset.back) { const [page, hash] = button.dataset.back.split('#'); location.href = to(page, answersNow()) + (hash ? `#${hash}` : '') }
  if (button.dataset.next) {
    const open = [...document.querySelectorAll('.ask[data-must]')].filter((ask) => !ask.querySelector(':checked'))
    open.forEach((ask) => { ask.classList.add('is-wrong'); ask.querySelector('.ask__wrong').hidden = false })
    if (open.length) { open[0].scrollIntoView({ block: 'center' }); open[0].querySelector('input').focus({ preventScroll: true }) }
    else location.href = to(button.dataset.next, answersNow())
  }
})
