/* global document, location, URLSearchParams, navigator */
// The Do my transfers funnel: Ada's three moves one screen at a time, then what's left for Ben, then the joint pot moves.
const $ = (id) => document.getElementById(id)
const money = (n) => '£' + n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const icon = (path, size = 16) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const CIRCLE = icon('<circle cx="8" cy="8" r="5.25"/>')
const DONE = icon('<circle cx="8" cy="8" r="6.25"/><path d="M5.4 8.2l1.8 1.8 3.4-3.8"/>')
const WAIT = icon('<circle cx="8" cy="8" r="5.25" stroke-dasharray="2.5 2.5"/>')
const SEAL = '<svg class="funnel-seal" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29"/><path d="M20 33l8 8 16-17"/></svg>'

const mine = [
  { amount: 1400, to: 'Joint', from: 'your pay account', why: 'Your share of the household’s January' },
  { amount: 900, to: 'Tax savings', from: 'your pay account', why: 'Set aside for the tax bill' },
  { amount: 450, to: 'Holidays', from: 'your pay account', why: 'Your part of the summer trip' },
]
const joint = [
  { amount: 1450, to: 'Rent', from: 'Joint' }, { amount: 640, to: 'Groceries', from: 'Joint' }, { amount: 400, to: 'Spending', from: 'Joint' },
  { amount: 210, to: 'Subscriptions', from: 'Joint' }, { amount: 140, to: 'Bills', from: 'Joint' }, { amount: 100, to: 'Holidays', from: 'Joint' },
].map((m) => ({ ...m, done: false }))

const asked = new URLSearchParams(location.search).get('step') ?? '1'
let step = asked // '1' | '2' | '3' | 'done' | 'joint' | 'funded'
const sent = new Set()
if (['2', '3', 'done', 'joint', 'funded'].includes(step)) mine.forEach((_, i) => { if (step === 'done' || step === 'joint' || step === 'funded' || i < Number(step) - 1) sent.add(i) })

function progress() {
  const onJoint = step === 'joint' || step === 'funded'
  const units = onJoint ? joint.length : mine.length
  const doneN = onJoint ? joint.filter((m) => m.done).length + (step === 'funded' ? 0 : 0) : sent.size
  const now = onJoint ? joint.findIndex((m) => !m.done) : step === 'done' ? -1 : Number(step) - 1
  $('progress').innerHTML = Array.from({ length: units }, (_, i) => `<span class="${i < doneN ? 'is-done' : i === now ? 'is-now' : ''}"></span>`).join('')
  $('count').textContent = step === 'funded' ? 'January is funded' : onJoint ? `Joint pot moves · ${doneN} of ${units}` : step === 'done' ? 'Your moves' : `Your moves · ${Number(step)} of ${units}`
  $('close').textContent = 'Close'
  $('close').href = step === 'joint' ? 'home.html?state=ready' : step === 'funded' ? 'home.html?state=funded' : step === 'done' ? 'home.html?state=waiting' : 'home.html?state=confirmed'
}

function moveScreen(i) {
  const m = mine[i]
  const last = i === mine.length - 1
  $('body').innerHTML = `<div class="funnel-card card">
      <p class="supporting">Send</p>
      <p class="funnel-amount" id="amt">${money(m.amount)}</p>
      <p class="funnel-to">to ${m.to}</p>
      <dl class="funnel-route"><dt>From</dt><dd>${m.from[0].toUpperCase() + m.from.slice(1)}</dd><dt>What it’s for</dt><dd>${m.why}</dd></dl>
      <button type="button" class="button button--outline" id="copy">Copy ${money(m.amount)}</button>
      <p class="supporting" id="copied" aria-live="polite"></p>
    </div>
    <div class="funnel-actions">
      <button type="button" class="button button--primary" id="sent">Sent it</button>
      <span class="row">${i > 0 ? '<button type="button" class="button button--quiet" id="back">Back</button>' : '<span></span>'}<button type="button" class="button button--quiet" id="skip">${last ? 'Skip to the end' : 'Skip for now'}</button></span>
    </div>`
  $('copy').onclick = () => { navigator.clipboard?.writeText(String(m.amount)).catch(() => {}); $('copied').textContent = `${money(m.amount)} copied` }
  $('sent').onclick = () => { sent.add(i); go(last ? 'done' : String(i + 2)) }
  $('skip').onclick = () => go(last ? 'done' : String(i + 2))
  if ($('back')) $('back').onclick = () => go(String(i))
}

function doneScreen() {
  const left = mine.filter((_, i) => !sent.has(i))
  $('body').innerHTML = `<div>${SEAL}</div>
    <div><h1 id="h">${left.length ? `${left.length} of your moves are still to send` : 'Your moves are done'}</h1>
    <p class="lede">${left.length ? 'Skipped ones stay on Home.' : 'Joint pot moves wait for Ben’s pay on Thursday 24 December. They’ll be on Home as soon as he confirms it.'}</p></div>
    <ul class="funnel-list card" style="padding:var(--space-2) var(--space-5)">${mine.map((m, i) => `<li class="${sent.has(i) ? 'is-done' : ''}"><span>${sent.has(i) ? DONE : CIRCLE}</span><span><strong>${money(m.amount)}</strong> to ${m.to}</span><span class="supporting">${sent.has(i) ? 'Sent' : 'To send'}</span></li>`).join('')}
      <li class="is-waiting"><span>${WAIT}</span><span><strong>Joint pot moves</strong></span><span class="supporting">Waiting for Ben’s pay</span></li></ul>
    <div class="funnel-actions"><a class="button button--primary" href="home.html?state=waiting">Back to Home</a></div>`
}

function jointScreen() {
  const left = joint.filter((m) => !m.done)
  if (!left.length) { go('funded'); return }
  $('body').innerHTML = `<div><h1>Joint pot moves</h1><p class="lede">Out of Joint, into each pot. Ben’s pay and yours are both in, so either of you can make these.</p></div>
    <ul class="funnel-list card" style="padding:var(--space-2) var(--space-5)">${joint.map((m, i) => `<li class="${m.done ? 'is-done' : ''}"><span>${m.done ? DONE : CIRCLE}</span><span><strong>${money(m.amount)}</strong> to ${m.to}</span>${m.done ? '<button type="button" class="button button--quiet" data-undo="' + i + '">Undo</button>' : '<button type="button" class="button button--outline button--small" data-send="' + i + '">Sent it</button>'}</li>`).join('')}</ul>
    <div class="funnel-actions"><button type="button" class="button button--primary" id="all">Sent the other ${left.length}</button></div>`
  $('body').onclick = (event) => {
    const t = event.target.closest('button')
    if (!t) return
    if (t.dataset.send) joint[Number(t.dataset.send)].done = true
    if (t.dataset.undo) joint[Number(t.dataset.undo)].done = false
    if (t.id === 'all') joint.forEach((m) => { m.done = true })
    render()
  }
}

function fundedScreen() {
  $('body').innerHTML = `<div>${SEAL}</div>
    <div><h1>January is funded</h1><p class="lede">Your £3,100 and Ben’s share are both in Joint, and the joint pot moves are made. Next payday is Thursday 28 January.</p></div>
    <div class="funnel-actions"><a class="button button--primary" href="home.html?state=funded">Back to Home</a></div>`
}

function go(next) { step = next; render(); $('announce').textContent = $('count').textContent; document.querySelector('#body h1, #amt')?.setAttribute('tabindex', '-1'); document.querySelector('#body h1, #amt')?.focus({ preventScroll: true }) }
function render() {
  progress()
  if (step === 'done') doneScreen()
  else if (step === 'joint') jointScreen()
  else if (step === 'funded') fundedScreen()
  else moveScreen(Number(step) - 1)
}
render()
