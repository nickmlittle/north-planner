/* global document, location, URLSearchParams, addEventListener */
// The income form for pay that varies: what each box shows, and how many paydays the goal takes.
const at = (id) => document.getElementById(id)
const read = (id) => Number(at(id).value.replace(/[£,\s]/g, ''))
const state = new URLSearchParams(location.search).get('state')
at('varies').checked = state !== 'fixed'
if (state === 'new') at('goal-pot').value = 'new'

let saved = state === 'saved'
at('another').onclick = () => { saved = false; at('left').value = at('each').value = ''; draw() }

function draw() {
  at('saved').hidden = !saved
  at('goal-check').hidden = saved
  at('varying').hidden = !at('varies').checked
  at('amount-label').textContent = at('varies').checked ? 'Live on' : 'Amount'
  at('goal-fields').hidden = saved || !at('goal').checked
  at('new-pot').hidden = at('goal-pot').value !== 'new'
  const count = Math.ceil(read('left') / read('each')), last = read('left') - read('each') * (count - 1)
  const pounds = last.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  at('ends').textContent = Number.isFinite(count) && count > 0 ? `${count === 1 ? 'One payday' : `${count} paydays`}, then it stops.${last === read('each') ? '' : ` The last is £${pounds}.`}` : ''
}
addEventListener('input', draw)
draw()
at('sheet').showModal()
at('title').focus()
