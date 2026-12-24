/* global document, location, URLSearchParams, navigator */
// How much came in, where it goes, then on to the ordinary moves. Moves skipped here stay on Home until they're made. Ada's pay lands in Barclays and both pots are in her
// Monzo, so it goes there in one send. That send's amount is the only place the pot moves are added up, and nothing names it.
const $ = (id) => document.getElementById(id)
const money = (n) => '£' + n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const icon = (path) => `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const CIRCLE = icon('<circle cx="8" cy="8" r="5.25"/>')
const DONE = icon('<circle cx="8" cy="8" r="6.25"/><path d="M5.4 8.2l1.8 1.8 3.4-3.8"/>')
const CHECK = icon('<path d="M3 8.5l3.2 3L13 4.5"/>')
const ALERT = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75M8 11.25h.01"/>')
const DOWN = '<svg class="chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 6L8 10.5 12.5 6"/></svg>'

const LIVE_ON = 3100, EACH = 800, HELD = 1900 // HELD: what Contractor savings holds
const asked = new URLSearchParams(location.search).get('state') ?? 'typed'
const s = {
  ask: { amount: '' }, typed: { amount: 5600 }, in: { amount: 5600, confirmed: true }, list: { amount: 5600, confirmed: true }, part: { amount: 5600, confirmed: true, done: 1 }, made: { amount: 5600, confirmed: true, done: 3 },
  last: { amount: 5600, left: 0 }, exact: { amount: LIVE_ON }, low: { amount: 2750 }, lowin: { amount: 2750, confirmed: true }, short: { amount: 1000 },
}[asked] ?? { amount: 5600 }
const left = s.left ?? 2400 // still to save for the goal
let confirmed = !!s.confirmed, amount = s.amount
const sent = new Set([0, 1, 2].slice(0, s.done ?? 0))
let open = false, changing = false
let at = -1 // the move on screen, the first still to make; -1 is the list after them

/** Where it goes, by pot: what the screen says before Confirm. */
function pots(came) {
  const above = came - LIVE_ON
  if (above < 0) return [{ amount: Math.min(-above, HELD), way: 'from Contractor savings', note: -above > HELD ? '' : `Makes your pay up to ${money(LIVE_ON)}` }]
  const goal = Math.min(above, EACH, left), after = left - goal
  return [
    ...goal ? [{ amount: goal, way: 'to Course fees', note: !after ? 'The last one' : after <= EACH ? '1 more payday after this' : `${Math.ceil(after / EACH)} more paydays after this` }] : [],
    ...above > goal ? [{ amount: above - goal, way: 'to Contractor savings', note: '' }] : [],
  ]
}
/** The moves to make: one send between the banks, then a move for each pot, or the other way round for a top-up. */
function moves(came) {
  const each = pots(came).map((m) => ({ ...m, verb: 'Move' })), amount = each.reduce((sum, m) => sum + m.amount, 0)
  if (!each.length) return []
  return came < LIVE_ON ? [...each, { verb: 'Send', amount, way: 'to Barclays Ada', note: '' }] : [{ verb: 'Send', amount, way: 'to Monzo Ada', note: '' }, ...each]
}

const step = (m, i) => {
  const done = sent.has(i)
  return `<li class="step step--${done ? 'done' : 'todo'}">
    <span class="step__marker">${done ? DONE : CIRCLE}</span>
    <span class="step__line"><span class="step__text" id="move-${i}">${m.verb} ${money(m.amount)} ${m.way}</span>${done ? `<span class="step__state supporting">${m.verb === 'Send' ? 'Sent' : 'Moved'} 09:41</span>` : m.note ? `<span class="supporting">${m.note}</span>` : ''}</span>
    ${done ? `<button type="button" class="button button--quiet step__undo" aria-describedby="move-${i}" data-undo="${i}">Undo</button>`
      : `<span class="step__actions"><button type="button" class="button button--quiet" data-copy="${i}">Copy ${money(m.amount)}</button><span class="step__copy-state"></span></span>
    <button type="button" class="button button--outline button--small step__sent" aria-describedby="move-${i}" data-send="${i}">Sent it</button>`}
  </li>`
}

function plan() {
  if (amount === '') return '<p class="supporting">Type what arrived to see where it goes.</p>'
  const list = pots(amount), short = LIVE_ON - amount - HELD
  return `<div class="pay-in__plan">${list.map((m) => `<p><strong>${money(m.amount)}</strong> ${m.way}${m.note ? `<span class="supporting" style="display:block">${m.note}</span>` : ''}</p>`).join('')}
    ${amount < LIVE_ON && left ? '<p class="supporting">Nothing to Course fees this payday</p>' : ''}
    ${short > 0 ? `<p class="pay-row__note pay-row__note--warning note">${ALERT}<span>Contractor savings holds ${money(HELD)}, so you’d still be <strong>${money(short)}</strong> short</span></p>` : ''}
    ${amount === LIVE_ON ? '<p>That’s what you live on, so there’s nothing to move.</p>' : ''}
    <p class="divided supporting">Then your 3 moves, ${money(2750)}</p></div>`
}

/** One move, as ../payday-flow/transfers.js shows the usual ones. Back from the first is the amount. */
function moveScreen(list) {
  const m = list[at], done = sent.has(at), next = list.findIndex((_, i) => i > at && !sent.has(i)), back = m.way.startsWith('from ')
  const [from, to] = m.verb === 'Send' ? amount < LIVE_ON ? ['Monzo Ada', 'Barclays Ada'] : ['Barclays Ada', 'Monzo Ada'] : back ? [m.way.slice(5), 'Monzo Ada'] : ['Monzo Ada', m.way.slice(3)]
  const facts = [['From', from], m.verb === 'Send' ? ['What it’s for', back || amount < LIVE_ON ? '' : pots(amount).map((pot) => pot.way.slice(3)).join(' and ')] : [back ? 'What it’s for' : 'Goal', back || !done ? m.note : '']]
  $('count').textContent = `Your pay · ${at + 1} of ${list.length}`
  $('progress').innerHTML = list.map((_, i) => `<span class="${sent.has(i) ? 'is-done' : i === at ? 'is-now' : ''}"></span>`).join('')
  $('progress').hidden = false
  $('body').innerHTML = `<div class="funnel-back"><button type="button" class="button button--quiet" data-to="${at - 1}">Back</button></div>
    <div class="funnel-card card"><p class="supporting">${done ? `${m.verb === 'Send' ? 'Sent' : 'Moved'} 09:41` : m.verb}</p><p class="funnel-amount">${money(m.amount)}</p><p class="funnel-to">to ${to}</p>
      <dl class="funnel-route">${facts.filter(([, value]) => value).map(([term, value]) => `<dt>${term}</dt><dd>${value}</dd>`).join('')}</dl>
      ${done ? '' : `<button type="button" class="button button--outline" data-copy="${at}">Copy ${money(m.amount)}</button><p class="supporting" aria-live="polite"></p>`}</div>
    <div class="funnel-actions">${done ? `<button type="button" class="button button--primary" data-to="${at + 1 < list.length ? at + 1 : 'end'}">Next</button><button type="button" class="button button--quiet" data-undo="${at}">Undo</button>`
      : `<button type="button" class="button button--primary" data-send="${at}" data-to="${next < 0 ? 'end' : next}">Sent it</button><button type="button" class="button button--quiet" data-to="${next < 0 ? 'end' : next}">${next < 0 ? 'Skip to the end' : 'Skip for now'}</button>`}</div>`
}

function draw() {
  $('body').classList.toggle('pay-in', !confirmed || at < 0) // A move is centred, as the usual ones are.
  if (confirmed && at >= 0) return moveScreen(moves(amount))
  $('count').textContent = 'Your pay'
  const list = confirmed ? moves(amount) : [], all = confirmed && list.every((_, i) => sent.has(i))
  $('progress').innerHTML = (list.map((_, i) => sent.has(i) ? 'is-done' : i === list.findIndex((_, at) => !sent.has(at)) ? 'is-now' : '')).map((name) => `<span class="${name}"></span>`).join('')
  $('progress').hidden = !confirmed
  $('body').innerHTML = confirmed
    ? `<div><h1>${all ? 'Now your usual moves' : 'Before your usual moves'}</h1><p class="pay-row__meta--action supporting"><span>${money(amount)} came in</span><button type="button" class="button button--quiet" data-change>Change</button></p></div>
      <div class="card pay-in__card">${all ? `<button type="button" class="button button--quiet steps-toggle" data-all-done data-fold aria-expanded="${open}"><span class="steps-toggle__check">${CHECK}</span>All ${list.length} moves made${DOWN}</button>` : ''}
        <ol class="steps">${list.map(step).join('')}</ol></div>
      <div class="funnel-actions"><a class="button ${all ? 'button--primary' : 'button--outline'}" href="../payday-flow/transfers.html?step=1">${all ? 'Do your 3 moves' : 'Skip to your 3 moves'}</a></div>`
    : `<div><h1>How much came in?</h1><p class="supporting">You live on ${money(LIVE_ON)}</p></div>
      <div class="card pay-in__card">
        <form class="amount-form" novalidate><label for="amount-in">Amount in<span class="visually-hidden">, in pounds</span></label>
          <span class="amount-field"><span class="amount-field__prefix" aria-hidden="true">£</span><input id="amount-in" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${amount === '' ? '' : amount.toLocaleString('en-GB')}" aria-describedby="where"></span>
          <button class="button button--primary" type="submit">Confirm</button>${changing ? '<button class="button button--quiet" type="button" data-cancel>Cancel</button>' : '<a class="button button--quiet" href="../payday-flow/home.html?state=before">Not yet</a>'}</form>
        <div class="divided"><h2 style="margin-block-end:var(--space-3)">Where it goes</h2><div id="where" aria-live="polite">${plan()}</div></div>
      </div>`
  if (!confirmed) {
    $('amount-in').oninput = (event) => { const typed = event.target.value.replace(/[£,\s]/g, ''); amount = typed === '' || Number.isNaN(Number(typed)) ? '' : Number(typed); $('where').innerHTML = plan() }
    document.querySelector('form').onsubmit = (event) => { event.preventDefault(); if (amount !== '') { // Exactly the set amount goes straight to the usual moves.
      if (amount === LIVE_ON) { location.href = '../payday-flow/transfers.html?step=1'; return }
      confirmed = true; changing = false; at = moves(amount).findIndex((_, i) => !sent.has(i)); draw() } }
  }
}

$('body').onclick = (event) => {
  const { copy, send, undo, change, cancel, fold, to } = event.target.closest('button')?.dataset ?? {}
  if (copy) {
    const { amount: pounds } = moves(amount)[copy]
    navigator.clipboard?.writeText(String(pounds)).catch(() => {})
    event.target.nextElementSibling.innerHTML = at < 0 ? `${CHECK}Copied` : `${money(pounds)} copied`
    $('announce').textContent = `${money(pounds)} copied`
    return
  }
  if (send) sent.add(Number(send))
  if (undo) sent.delete(Number(undo))
  if (to === '-1') { confirmed = false; changing = true } else if (to) at = to === 'end' ? -1 : Number(to)
  if (change !== undefined) { confirmed = false; changing = true }
  if (cancel !== undefined) { confirmed = true; changing = false }
  if (fold !== undefined) open = !open
  if (send || undo || to || change !== undefined || cancel !== undefined || fold !== undefined) draw()
}
if (confirmed && asked !== 'list') at = moves(amount).findIndex((_, i) => !sent.has(i))
draw()
