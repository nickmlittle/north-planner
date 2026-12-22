/* global document, location, URLSearchParams, navigator */
// The Do my transfers funnel: Ada's three moves one screen at a time, then what's left for Ben, then the joint pot moves.
// ?step=jointwait is that list before Ben's share is in, and ?step=jointaccounts is it with a second joint account.
// ?step=needs adds a fourth move, which includes money Ben sends. ?step=less is the first move, sent before its plan went down.
const $ = (id) => document.getElementById(id)
const money = (n) => '£' + n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const icon = (path, size = 16) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const CIRCLE = icon('<circle cx="8" cy="8" r="5.25"/>')
const DONE = icon('<circle cx="8" cy="8" r="6.25"/><path d="M5.4 8.2l1.8 1.8 3.4-3.8"/>')
const CHECK = icon('<path d="M3 8.5l3.2 3L13 4.5"/>')
const WAIT = icon('<circle cx="8" cy="8" r="5.25" stroke-dasharray="2.5 2.5"/>')
const SEAL = '<svg class="funnel-seal" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29"/><path d="M20 33l8 8 16-17"/></svg>'

const mine = [
  { amount: 1400, to: 'Joint', from: 'your pay account', why: 'Your share of the household’s January' },
  { amount: 900, to: 'Tax savings', from: 'your pay account', why: 'Set aside for the tax bill' },
  { amount: 450, to: 'Holidays', from: 'your pay account', why: 'Your part of the summer trip' },
]
// A move inside Ada’s own account, so it says Move, not Send. £250 of it comes from Ben, so it comes last.
const needsBen = { verb: 'Move', amount: 600, to: 'your Spending', from: 'your pay account', why: 'Charity, Road tax and 2 more', waitingFor: 'Ben’s £250.00' }
const joint = [
  { amount: 1450, to: 'Rent', from: 'Joint' }, { amount: 640, to: 'Groceries', from: 'Joint' }, { amount: 400, to: 'Spending', from: 'Joint' },
  { amount: 210, to: 'Subscriptions', from: 'Joint' }, { amount: 140, to: 'Bills', from: 'Joint' }, { amount: 100, to: 'Holidays', from: 'Joint' },
].map((m) => ({ ...m, done: false, by: '' }))

const asked = new URLSearchParams(location.search).get('step') ?? '1'
if (asked === 'needs') mine.push(needsBen)
// £1,410 went before the plan came down to £1,400: what went is the headline, and nothing asks for it again.
if (asked === 'less') Object.assign(mine[0], { went: 1410, changed: '£10.00 less is needed now' })
// 'sent' is Back onto the second move, already sent; 'needs' is the fourth move; 'less' is the first. All are ordinary move screens.
let step = { sent: '2', needs: '4', less: '1', jointwait: 'joint', jointaccounts: 'joint' }[asked] ?? asked // '1' to '4' | 'done' | 'doneready' | 'joint' | 'made' | 'funded'
const sent = new Set()
const sentBefore = asked === 'sent' ? 2 : /^\d$/.test(step) ? Number(step) - 1 : mine.length
mine.slice(0, sentBefore).forEach((_, i) => sent.add(i))
const early = asked === 'jointwait' // Ben has confirmed, but not sent the £1,540 that goes with Ada's £1,400.
if (asked === 'jointaccounts') joint[5].from = 'Joint Savings'
if (step === 'joint' && !early) Object.assign(joint[0], { done: true, by: 'Ben' })
if (step === 'made') joint.forEach((m) => { m.done = true })
const ownDone = () => step === 'done' || step === 'doneready'

function progress() {
  const onJoint = step === 'joint' || step === 'made' || step === 'funded'
  const units = onJoint ? joint.map((m) => m.done) : mine.map((_, i) => sent.has(i))
  const now = onJoint ? units.indexOf(false) : ownDone() ? -1 : Number(step) - 1
  $('progress').innerHTML = units.map((isDone, i) => `<span class="${isDone ? 'is-done' : i === now ? 'is-now' : ''}"></span>`).join('')
  $('count').textContent = step === 'funded' ? 'January is funded' : onJoint ? `Joint pot moves · ${units.filter(Boolean).length} of ${units.length}` : ownDone() ? 'Your moves' : `Your moves · ${Number(step)} of ${units.length}`
  $('close').textContent = 'Close'
  $('close').href = step === 'joint' || step === 'doneready' ? 'home.html?state=ready' : step === 'funded' ? 'home.html?state=funded' : step === 'made' ? 'home.html?state=made' : step === 'done' ? 'home.html?state=waiting' : 'home.html?state=confirmed'
}

function moveScreen(i) {
  const m = mine[i]
  const last = i === mine.length - 1
  const isSent = sent.has(i)
  const already = !isSent && m.went // Sent, and the plan has come down since.
  $('body').innerHTML = `<div class="funnel-card card">
      <p class="supporting">${isSent ? 'Sent 09:41' : already ? 'Already sent' : m.verb ?? 'Send'}</p>
      <p class="funnel-amount" id="amt">${money(already || m.amount)}</p>
      <p class="funnel-to">to ${m.to}</p>
      <dl class="funnel-route"><dt>From</dt><dd>${m.from[0].toUpperCase() + m.from.slice(1)}</dd><dt>What it’s for</dt><dd>${m.why}</dd>${m.waitingFor ? `<dt>Waiting for</dt><dd>${m.waitingFor}</dd>` : ''}${already ? `<dt>Changed</dt><dd>${m.changed}</dd>` : ''}</dl>
      ${isSent || already ? '' : `<button type="button" class="button button--outline" id="copy">Copy ${money(m.amount)}</button>
      <p class="supporting" id="copied" aria-live="polite"></p>`}
    </div>
    <div class="funnel-actions">
      ${isSent ? '<button type="button" class="button button--primary" id="next">Next</button>' : `<button type="button" class="button button--primary" id="sent">${already ? 'Got it' : 'Sent it'}</button>`}
      ${already && !i ? '' : `<span class="row">${i > 0 ? '<button type="button" class="button button--quiet" id="back">Back</button>' : '<span></span>'}${already ? '' : isSent ? '<button type="button" class="button button--quiet" id="undo">Undo</button>' : `<button type="button" class="button button--quiet" id="skip">${last ? 'Skip to the end' : 'Skip for now'}</button>`}</span>`}
    </div>`
  const onward = () => go(last ? 'done' : String(i + 2))
  if (isSent) {
    $('next').onclick = onward
    $('undo').onclick = () => { sent.delete(i); go(step) }
  } else {
    if ($('copy')) $('copy').onclick = () => { navigator.clipboard?.writeText(String(m.amount)).catch(() => {}); $('copied').textContent = `${money(m.amount)} copied` }
    $('sent').onclick = () => { sent.add(i); onward() }
    if ($('skip')) $('skip').onclick = onward
  }
  if ($('back')) $('back').onclick = () => go(String(i))
}

function doneScreen() {
  const left = mine.filter((_, i) => !sent.has(i))
  const ready = step === 'doneready' // Ben’s pay is in too, so the joint pot moves are open.
  // No seal while any is left: a big tick would read as success.
  $('body').innerHTML = `${left.length ? '' : `<div>${SEAL}</div>`}
    <div><h1 id="h">${left.length ? `${left.length} of your moves ${left.length === 1 ? 'is' : 'are'} still to send` : 'Your moves are done'}</h1>
    <p class="lede">${left.length ? 'Skipped ones stay on Home.' : ready ? 'The joint pot moves are ready.' : 'Joint pot moves wait for Ben’s pay on Thursday 24 December. They’ll be on Home as soon as it’s confirmed.'}</p></div>
    <ul class="funnel-list card" style="padding:var(--space-2) var(--space-5)">${mine.map((m, i) => `<li class="${sent.has(i) ? 'is-done' : ''}"><span>${sent.has(i) ? DONE : CIRCLE}</span><span><strong>${money(m.amount)}</strong> to ${m.to}</span><span class="supporting">${sent.has(i) ? 'Sent' : 'To send'}</span></li>`).join('')}
      <li class="${ready ? '' : 'is-waiting'}"><span>${ready ? CIRCLE : WAIT}</span><span><strong>Joint pot moves</strong></span><span class="supporting">${ready ? 'Ready' : 'Waiting for Ben’s pay'}</span></li></ul>
    <div class="funnel-actions">${ready
      ? '<a class="button button--primary" href="transfers.html?step=joint">Do the joint pot moves</a><span class="row"><a class="button button--quiet" href="home.html?state=ready">Back to Home</a></span>'
      : '<a class="button button--primary" href="home.html?state=waiting">Back to Home</a>'}</div>`
}

// A joint row is a payday step, dashed until the money it needs is in, though it can still be ticked: Copy under the text while it's to make, then when it was sent or who made it, and Undo either way.
const jointRow = (m, i) => `<li class="step step--${m.done ? 'done' : early ? 'todo step--early' : 'todo'}">
      <span class="step__marker">${m.done ? DONE : early ? WAIT : CIRCLE}</span>
      <span class="step__line"><span class="step__text" id="move-${i}">${money(m.amount)} to ${m.to}</span>${m.done ? `<span class="step__state supporting">${m.by ? `Made by ${m.by}` : 'Sent 09:41'}</span>` : ''}</span>
      ${m.done
        ? `<button type="button" class="button button--quiet step__undo" aria-describedby="move-${i}" data-undo="${i}">Undo</button>`
        : `<span class="step__actions"><button type="button" class="button button--quiet" data-copy="${i}">Copy ${money(m.amount)}</button><span class="step__copy-state"></span></span>
      <button type="button" class="button button--outline button--small step__sent" aria-describedby="move-${i}" data-send="${i}">Sent it</button>`}
    </li>`

function jointScreen() {
  const left = joint.filter((m) => !m.done).length
  if (!left) { go('funded'); return }
  const accounts = [...new Set(joint.map((m) => m.from))] // Named above their moves only when there's more than one.
  const rows = joint.map((m, i) => ({ from: m.from, html: jointRow(m, i) }))
  const style = 'style="padding:var(--space-2) var(--space-5)"'
  const list = accounts.length < 2 ? `<ul class="funnel-list card" ${style}>${rows.map((row) => row.html).join('')}</ul>`
    : `<div class="funnel-list card" ${style}>${accounts.map((from) => `<h2 class="pot-group">${from}</h2><ul>${rows.filter((row) => row.from === from).map((row) => row.html).join('')}</ul>`).join('')}</div>`
  const line = early ? 'Ready once Ben’s £1,540.00 is sent' : `Out of ${accounts.length < 2 ? 'Joint' : 'your joint accounts'}, into each pot. Ben’s pay and yours are both in, so either of you can make these.`
  $('body').innerHTML = `<div><h1>Joint pot moves</h1><p class="lede">${line}</p></div>
    ${list}
    <div class="funnel-actions"><button type="button" class="button button--primary" id="all">${left === 1 ? 'Sent the last one' : left === joint.length ? `Sent all ${left}` : `Sent the other ${left}`}</button></div>`
  $('body').onclick = (event) => {
    const t = event.target.closest('button')
    if (!t) return
    const { copy, send, undo } = t.dataset
    if (copy) {
      const m = joint[Number(copy)]
      navigator.clipboard?.writeText(String(m.amount)).catch(() => {})
      document.querySelectorAll('.step__copy-state').forEach((state) => { state.textContent = '' })
      t.nextElementSibling.innerHTML = `${CHECK}Copied`
      $('announce').textContent = `${money(m.amount)} copied`
      return
    }
    if (send) Object.assign(joint[Number(send)], { done: true, by: '' })
    if (undo) Object.assign(joint[Number(undo)], { done: false, by: '' })
    if (t.id === 'all') joint.forEach((m) => { m.done = true })
    render()
    if (step !== 'joint') return
    document.querySelector(send ? `[data-undo="${send}"]` : `[data-send="${undo}"]`)?.focus()
    $('announce').textContent = $('count').textContent
  }
}

// The joint pot moves are made, but Ben's own aren't all sent. No seal: here a fern tick would read as January funded.
function madeScreen() {
  $('body').innerHTML = `<div><h1>Joint pot moves are made</h1><p class="lede">January is funded once Ben’s moves are sent.</p></div>
    <div class="funnel-actions"><a class="button button--primary" href="home.html?state=made">Back to Home</a></div>`
}

function fundedScreen() {
  $('body').innerHTML = `<div>${SEAL}</div>
    <div><h1>January is funded</h1><p class="lede">Your £3,100 and Ben’s share are both in Joint, and the joint pot moves are made. Next payday is Thursday 28 January.</p></div>
    <div class="funnel-actions"><a class="button button--primary" href="home.html?state=funded">Back to Home</a></div>`
}

function go(next) { step = next; render(); $('announce').textContent = $('count').textContent; document.querySelector('#body h1, #amt')?.setAttribute('tabindex', '-1'); document.querySelector('#body h1, #amt')?.focus({ preventScroll: true }) }
function render() {
  $('body').onclick = null
  progress()
  if (ownDone()) doneScreen()
  else if (step === 'joint') jointScreen()
  else if (step === 'made') madeScreen()
  else if (step === 'funded') fundedScreen()
  else moveScreen(Number(step) - 1)
}
render()
