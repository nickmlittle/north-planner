/* global document, location, ResizeObserver, URLSearchParams */
// Spending as a month trend: a running total for the month, where it's heading, and how you usually do.
// ?history=0|1|3 — how many earlier months are fully sorted.
// ?state=quiet|stale|shared|lone — on track, the Amex 12 days behind, a shared device, or nothing tracked for you.
const params = new URLSearchParams(location.search)
const HISTORY = ['0', '1', '3'].includes(params.get('history')) ? Number(params.get('history')) : 3
const STATES = { attention: 'Needs attention', quiet: 'On track', stale: 'Amex out of date', shared: 'Shared device', lone: 'Nothing of yours' }
const STATE = params.get('state') in STATES ? params.get('state') : 'attention'
const $ = id => document.getElementById(id)
const DAY = 19, LENGTH = 31, DAYS_LEFT = LENGTH - DAY
const MONTH_LENGTHS = [30, 31, 30, 31] // September, October, November, December
const TO_SORT = { count: 4, pence: 11169 }
// Recorded figures are exact; estimates are rounded and say "about".
const exact = n => '£' + n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const round = n => '£' + Math.round(n).toLocaleString('en-GB')

const icon = path => `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const ALERT = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75M8 11.25h.01"/>')
const CHECK = icon('<path d="M3 8.5l3.2 3L13 4.5"/>')
const CLOCK = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.5 1.5"/>')
const CHEVRON = `<svg class="chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5L10.5 8 6 12.5"/></svg>`
const DOWN = `<svg class="chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 6L8 10.5 12.5 6"/></svg>`
const DOTS = icon('<path d="M3.5 8h.01M8 8h.01M12.5 8h.01" stroke-width="2.5"/>')
// Home's statuses, with their icons.
const ON = { kind: '', text: 'On track', mark: CHECK }, ATTENTION = { kind: 'attention', text: 'Needs attention', mark: ALERT }, STALE = { kind: 'incomplete', text: 'Not up to date', mark: CLOCK }

// Synthetic spending: each pot's month totals, spread over a few purchases on seeded days.
const SECTIONS = [
  { id: 'household', name: 'Household', sortsHere: true, fixed: 'Fixed costs £1,470 of £1,640 paid · 2 to come',
    pots: [
      { id: 'groceries', name: 'Groceries', plan: 300, spent: [262, 291, 271, 166.80], buys: 9, shops: ['Waitrose', 'Tesco', 'Sainsbury’s', 'Ocado', 'Lidl', 'Co-op'] },
      { id: 'eating-out', name: 'Eating out', plan: 150, spent: [148, 132, 139, 118.30], buys: 5, shops: ['Dishoom', 'Gail’s', 'Franco Manca', 'Pizza Express'] },
      { id: 'house', name: 'Around the house', plan: 100, spent: [128, 148, 102, 41.60], buys: 4, shops: ['Robert Dyas', 'IKEA', 'Screwfix'] },
    ] },
  { id: 'yours', name: 'Yours', fixed: 'Fixed costs £59 paid · phone and gym',
    pots: [
      { id: 'treats', name: 'Treats', plan: 120, spent: [104, 131, 98, 41.00], buys: 5, shops: ['Waterstones', 'Uniqlo', 'Etsy'], mine: true },
      { id: 'eating-out-yours', name: 'Eating out', plan: 60, spent: [58, 74, 73, 22.40], buys: 4, shops: ['Pret', 'Leon', 'Itsu'], mine: true },
    ] },
]
// Each state changes the month's figures, not the rules that judge them.
if (STATE === 'quiet' || STATE === 'stale') {
  SECTIONS[0].pots[0].spent[3] = 148.20
  SECTIONS[0].pots[1].spent[3] = 64.80
  SECTIONS[0].pots[2].spent[3] = 26.40
}
if (STATE === 'stale') SECTIONS.forEach(s => { s.stale = true })
if (STATE === 'shared') {
  SECTIONS[1].seed = 'yours'; SECTIONS[1].id = 'ada'; SECTIONS[1].name = 'Ada'
  SECTIONS.push({ id: 'ben', name: 'Ben', fixed: 'Fixed costs £42 paid · phone',
    pots: [{ id: 'ben-spending', name: 'Spending', plan: 200, spent: [171, 188, 192, 96.40], buys: 6, shops: ['Pret', 'Waterstones', 'Decathlon'] }] })
}
if (STATE === 'lone') SECTIONS.splice(1, 1)
if (STATE === 'quiet' || STATE === 'stale') { TO_SORT.count = 1; TO_SORT.pence = 1240 }

function seeded(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
// Purchases in pence that add up to the month's total, and the running total by day (index d is the end of day d).
function month(total, buys, days, rand) {
  const picks = Array.from({ length: buys }, () => ({ day: 1 + Math.floor(rand() * days), w: .5 + rand() }))
  const sum = picks.reduce((a, p) => a + p.w, 0), pence = Math.round(total * 100)
  picks.forEach(p => { p.pence = Math.round(pence * p.w / sum) })
  picks.at(-1).pence += pence - picks.reduce((a, p) => a + p.pence, 0)
  const cum = Array(days + 1).fill(0)
  picks.forEach(p => { cum[p.day] += p.pence / 100 })
  for (let d = 1; d <= days; d++) cum[d] += cum[d - 1]
  return { cum, picks }
}
const at = (cum, d) => cum[Math.min(d, cum.length - 1)]
const add = (a, b) => a.map((v, i) => v + b[i])

for (const s of SECTIONS) {
  s.pots.forEach((p, n) => {
    const rand = seeded(17 + n * 31 + (s.seed ?? s.id).length * 7)
    const made = p.spent.map((total, m) => month(total, Math.round(p.buys * (m === 3 ? DAY / LENGTH : 1)) || 1, m === 3 ? DAY : MONTH_LENGTHS[m], rand))
    p.months = made.map(m => m.cum)
    p.rows = [...made[3].picks].sort((a, b) => b.day - a.day).map((pick, i) => ({ name: p.shops[i % p.shops.length], pence: pick.pence, date: `${pick.day} December`, who: p.mine || i % 2 ? 'Your card' : 'Ben’s card' }))
  })
  s.plan = s.pots.reduce((a, p) => a + p.plan, 0)
  s.months = [0, 1, 2, 3].map(m => s.pots.map(p => p.months[m]).reduce(add))
}

// What to compare with. Three sorted months: their average, day by day. One: that month. None: the plan's even pace.
const REF = HISTORY === 3 ? { name: 'usually', months: [0, 1, 2] } : HISTORY === 1 ? { name: 'November', months: [2] } : { name: 'even pace', months: [] }
function outlook(x) {
  const line = Array.from({ length: LENGTH + 1 }, (_, d) => REF.months.length ? REF.months.reduce((a, m) => a + at(x.months[m], d), 0) / REF.months.length : x.plan * d / LENGTH)
  const so = at(x.months[3], DAY)
  // Where it's heading: spent so far, plus what the comparison usually adds from here. No sorted month, no estimate.
  const end = HISTORY ? so + line[LENGTH] - line[DAY] : undefined
  const pace = x.plan * DAY / LENGTH, aheadOfPace = so - pace
  const over = end !== undefined ? end - x.plan : 0
  // One rule, as Home's: heavy when at least £10 and 10% of plan over it (the estimate), or past an even pace (no estimate).
  const limit = Math.max(10, x.plan * .1)
  const heavy = end !== undefined ? over >= limit : aheadOfPace >= limit
  const close = end !== undefined && !heavy && Math.round(end) > x.plan
  return { line, so, end, pace, aheadOfPace, over, heavy, close }
}

// A pot's line under its name: where it's heading, or against an even pace with no sorted month.
function potLine(p, o) {
  if (HISTORY) return o.heavy ? `Heading for about ${round(o.end)}, ${round(o.over)} over` : o.close ? `Heading for about ${round(o.end)}, close to plan` : `Heading for about ${round(o.end)}`
  const gap = Math.round(Math.abs(o.aheadOfPace))
  return gap < 1 ? 'On an even pace' : o.aheadOfPace > 0 ? `£${gap} faster than an even pace` : `£${gap} slower than an even pace`
}
// A section's status and its sentence, which names what lies behind the status.
function judge(s) {
  const o = outlook(s)
  const potOver = s.pots.map(p => ({ p, o: outlook(p) })).filter(r => r.o.heavy)
  // The card is the household's, so what's still to sort counts against Household.
  // Room left under the plan: at the estimate, or with no estimate, what's left of it now.
  const room = HISTORY ? s.plan - o.end : s.plan - o.so
  const sortCouldTip = s.sortsHere && !o.heavy && TO_SORT.pence / 100 > room
  if (s.stale) return { status: STALE, sentence: `${exact(o.so)} recorded so far. 12 days of Amex spending aren’t in yet, so it will probably end above about ${round(o.end)}.` }
  const status = o.heavy || potOver.length ? ATTENTION : sortCouldTip ? STALE : ON
  const parts = []
  if (HISTORY) parts.push(o.heavy ? `${exact(o.so)} so far, heading for about ${round(o.end)}: ${round(o.over)} over the ${round(s.plan)} plan.` : o.close ? `${exact(o.so)} so far, heading for about ${round(o.end)}, close to the ${round(s.plan)} plan.` : `${exact(o.so)} so far, heading for about ${round(o.end)} of the ${round(s.plan)} plan.`)
  else parts.push(`${exact(o.so)} so far, ${potLine(s, o).replace(/^On/, 'on')}.`)
  if (!o.heavy && potOver.length) parts.push(HISTORY ? `${potOver[0].p.name} could go over by about ${round(potOver[0].o.over)}.` : `${potOver[0].p.name} is ${potLine(potOver[0].p, potOver[0].o)}.`)
  if (sortCouldTip) parts.push(`The ${exact(TO_SORT.pence / 100)} still to sort could take ${s.name} over.`)
  if (HISTORY === 3) {
    const diff = Math.round(o.end) - Math.round(o.line[LENGTH])
    parts.push(Math.abs(diff) < 10 ? 'About what you usually spend, from September to November.' : `About ${round(Math.abs(diff))} ${diff < 0 ? 'less' : 'more'} than usual, from September to November.`)
  }
  return { status, sentence: parts.join(' ') }
}

// The chart's labels are measured, so the gutter fits the longest.
const measure = (() => { const c = document.createElement('canvas').getContext('2d'); return text => { c.font = '400 13px Onest, system-ui, sans-serif'; return c.measureText(text).width } })()

// The trend chart: plot on the left, end labels in a gutter on the right, the recorded day under its dot.
const endLabels = (x, o) => [
  ...o.end !== undefined ? [{ v: o.end, text: `about ${round(o.end)}`, cls: 'v' }] : [],
  ...HISTORY ? [{ v: o.line[LENGTH], text: `${REF.name} ${round(o.line[LENGTH])}`, cls: '' }] : [],
  { v: x.plan, text: `plan ${round(x.plan)}`, cls: '' },
]
// `alignWith` holds the labels of the charts beside this one: the gutter fits those too, so the plots end together.
function trendChart(x, o, { width, height, labels = true, id, alignWith = [] }) {
  const ends = labels ? endLabels(x, o) : []
  const gutter = labels ? Math.ceil(Math.max(...[...ends.map(e => e.text), ...alignWith].map(measure))) + 12 : 4
  const top = labels ? 14 : 3, bottom = labels ? 26 : 3, left = labels ? 1 : 2
  const plotW = width - gutter - left, plotH = height - top - bottom
  const max = Math.max(x.plan, o.end ?? 0, ...o.line) * 1.06
  const X = d => left + d / LENGTH * plotW, Y = v => top + plotH - v / max * plotH
  const path = (vals, from = 0) => vals.map((v, i) => `${i ? 'L' : 'M'}${X(from + i).toFixed(1)} ${Y(v).toFixed(1)}`).join('')
  let out = `<svg class="t-chart${labels ? '' : ' t-chart--mini'}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${labels ? `role="img" aria-label="${x.name}, December: ${exact(o.so)} so far${o.end !== undefined ? `, heading for about ${round(o.end)}` : ''}, plan ${round(x.plan)}"` : 'aria-hidden="true"'}${id ? ` data-chart="${id}"` : ''}>`
  out += `<line class="t-base" x1="${left}" x2="${left + plotW}" y1="${Y(0)}" y2="${Y(0)}"/>`
  out += `<line class="t-plan" x1="${left}" x2="${left + plotW}" y1="${Y(x.plan)}" y2="${Y(x.plan)}"/>`
  out += `<path class="t-ref" d="${path(o.line)}"/>`
  if (o.end !== undefined) out += `<path class="t-ahead" d="M${X(DAY).toFixed(1)} ${Y(o.so).toFixed(1)}L${X(LENGTH).toFixed(1)} ${Y(o.end).toFixed(1)}"/>`
  out += `<path class="t-now" d="${path(x.months[3].slice(0, DAY + 1))}"/>`
  out += `<circle class="t-dot" cx="${X(DAY)}" cy="${Y(o.so)}" r="${labels ? 4.5 : 3}"/>`
  if (labels) {
    // End labels, nudged apart so they never overlap.
    const placed = ends.map(e => ({ ...e, y: Y(e.v) })).sort((a, b) => a.y - b.y)
    for (let i = 1; i < placed.length; i++) placed[i].y = Math.max(placed[i].y, placed[i - 1].y + 17)
    const overflow = placed.at(-1).y - (top + plotH); if (overflow > 0) placed.forEach(e => { e.y -= overflow })
    placed.forEach(e => { out += `<text class="${e.cls}" x="${left + plotW + 8}" y="${(e.y + 4.5).toFixed(1)}">${e.text}</text>` })
    out += `<text class="v" x="${X(DAY)}" y="${height - 6}" text-anchor="middle">19 December</text>`
    out += `<line class="t-cross" x1="0" x2="0" y1="${top}" y2="${top + plotH}" visibility="hidden"/>`
    out += `<rect class="t-hit" x="${left}" y="0" width="${plotW}" height="${height}" data-left="${left}" data-plot="${plotW}"/>`
  }
  return out + '</svg>'
}

const find = id => SECTIONS.find(s => s.id === id) ?? SECTIONS.flatMap(s => s.pots).find(p => p.id === id)
// A section's one pot says what its sentence and chart already say, so its row keeps only its name and figure.
const potRow = (p, alone) => {
  const o = outlook(p)
  return `<li><button class="t-pot" type="button" data-pot="${p.id}">
    <span class="t-pot__name">${p.name}</span>
    <span class="t-pot__figure">${exact(o.so)} <span class="muted">of ${round(p.plan)}</span></span>
    ${alone ? '' : `<span class="t-pot__line">${potLine(p, o)}</span>
    <span class="t-pot__mini" data-mini="${p.id}"></span>`}
  </button></li>`
}
function section(s) {
  const { status, sentence } = judge(s)
  return `<section class="t-section" aria-labelledby="${s.id}">
    <div class="section-head"><h2 class="section-title" id="${s.id}">${s.name}</h2><p class="status${status.kind ? ' status--' + status.kind : ''}">${status.mark}${status.text}</p></div>
    <p class="t-sentence">${sentence}</p>
    <div class="t-chartbox" data-big="${s.id}"></div>
    <div class="t-detail"><ul class="t-pots card" aria-label="${s.name} pots">${s.pots.map(p => potRow(p, s.pots.length === 1)).join('')}</ul>
      <p class="t-other supporting">${s.fixed}</p></div>
  </section>`
}

const SWITCH = { 3: 'Three sorted months', 1: 'November only', 0: 'None sorted yet' }
const link = (key, value) => { const next = new URLSearchParams(location.search); next.set(key, value); return '?' + next }
$('switch').innerHTML = '<span>Sorted history:</span>' + Object.entries(SWITCH).reverse().map(([k, n]) => `<a href="${link('history', k)}"${Number(k) === HISTORY ? ' aria-current="page"' : ''}>${n}</a>`).join('')
  + '<span>Example state:</span>' + Object.entries(STATES).map(([k, n]) => `<a href="${link('state', k)}"${k === STATE ? ' aria-current="page"' : ''}>${n}</a>`).join('')

// The header: the month is the title and picks the month, as Home's title names it.
$('head').innerHTML = `<div class="t-head">
    <div class="menu"><h2 class="t-title"><button type="button" aria-expanded="false" data-opens="months">December${DOWN}</button></h2>
      <ul class="menu__list" id="months" hidden><li><a href="#2026-12" aria-current="true">December 2026</a></li><li><a href="#2026-11">November 2026</a></li><li><a href="#2026-10">October 2026</a></li><li><a href="#2026-09">September 2026</a></li></ul></div>
    <p class="date">Sunday 20 December</p><p class="supporting">Spending recorded to 19 December${STATE === 'stale' ? ' · Amex to 7 December' : ''}</p>
  </div>
  <div class="page-head__actions"><a class="button button--outline t-upload" href="#upload">Upload</a>
    <div class="menu"><button class="button button--outline button--icon" type="button" aria-label="More Spending options" aria-expanded="false" data-opens="options">${DOTS}</button>
      <ul class="menu__list menu__list--end" id="options" hidden><li class="t-phone-only"><a href="#upload">Upload</a></li><li><a href="#add">Add a transaction</a></li><li><a href="#rules">Sorting rules</a></li><li><a href="#card">Card settings</a></li></ul></div>
    <a class="account" href="#account" aria-label="Account and settings, Ada"><span class="avatar" aria-hidden="true">A</span></a></div>`

$('body').innerHTML = `<div class="t-sections">${SECTIONS.map(section).join('')}</div>
  <section class="t-record" aria-labelledby="record"><h2 class="quiet-heading" id="record">Transactions</h2>
    <a class="task-link" href="../sort/just-uploaded.html"><span class="task-text"><span class="task-title">Sort ${TO_SORT.count} Amex transaction${TO_SORT.count === 1 ? "" : "s"}</span><span class="task-meta supporting">${exact(TO_SORT.pence / 100)} isn’t in these figures yet</span></span>${CHEVRON}</a>
    <a class="t-link" href="#all">All 41 December transactions${CHEVRON}</a><a class="t-link" href="#back">Expecting back · 1${CHEVRON}</a><a class="t-link" href="#payments">Payments to Amex · 1${CHEVRON}</a></section>`

// Charts are drawn at their real width, so text stays the same size at every width.
// The sections' charts share one gutter, so plots side by side end together.
function draw() {
  const alignWith = SECTIONS.flatMap(s => endLabels(s, outlook(s)).map(e => e.text))
  document.querySelectorAll('[data-big]').forEach(box => {
    const s = find(box.dataset.big), w = box.clientWidth
    // A section out of view has no width; it's drawn when shown.
    if (!w) return
    box.innerHTML = trendChart(s, outlook(s), { width: w, height: Math.round(Math.min(260, Math.max(190, w * .42))), id: s.id, alignWith })
  })
  document.querySelectorAll('[data-mini]').forEach(box => {
    const p = find(box.dataset.mini)
    box.innerHTML = trendChart(p, outlook(p), { width: 88, height: 36, labels: false })
  })
}
draw()
document.fonts.ready.then(draw)
new ResizeObserver(draw).observe($('body'))

// Menus.
document.addEventListener('click', event => {
  const opener = event.target.closest('[data-opens]')
  document.querySelectorAll('[data-opens]').forEach(b => { if (b !== opener) { b.setAttribute('aria-expanded', 'false'); $(b.dataset.opens).hidden = true } })
  if (opener) { const open = opener.getAttribute('aria-expanded') !== 'true'; opener.setAttribute('aria-expanded', String(open)); $(opener.dataset.opens).hidden = !open }
})

// Hover: a crosshair and the figures for that day, kept clear of the end labels.
const tip = $('tip')
document.addEventListener('pointermove', event => {
  const hit = event.target.closest?.('.t-hit')
  document.querySelectorAll('.t-cross').forEach(c => { if (!hit || c.ownerSVGElement !== hit.ownerSVGElement) c.setAttribute('visibility', 'hidden') })
  if (!hit) { tip.hidden = true; return }
  const svg = hit.ownerSVGElement, x = find(svg.dataset.chart), o = outlook(x)
  const box = svg.getBoundingClientRect(), left = Number(hit.dataset.left), plot = Number(hit.dataset.plot)
  const d = Math.max(1, Math.min(LENGTH, Math.round((event.clientX - box.left - left) / plot * LENGTH)))
  const cross = svg.querySelector('.t-cross'), cx = left + d / LENGTH * plot
  cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible')
  const ref = `${REF.name} ${round(o.line[d])}`
  tip.innerHTML = d <= DAY ? `<b>${d} December</b><br>${exact(at(x.months[3], d))} spent · ${ref}`
    : o.end !== undefined ? `<b>${d} December</b><br>heading for about ${round(o.so + (o.end - o.so) * (d - DAY) / DAYS_LEFT)} · ${ref}` : `<b>${d} December</b><br>${ref}`
  tip.hidden = false
  const right = box.left + cx + 12
  tip.style.left = (right + tip.offsetWidth > box.left + left + plot ? Math.max(8, box.left + cx - 12 - tip.offsetWidth) : right) + 'px'
  tip.style.top = (box.top + 8) + 'px'
})

// A pot opens its panel: the row's figure, its sentence, its chart, and what has gone, folded.
const sheet = $('sheet')
let back
document.addEventListener('click', event => {
  if (event.target.closest('[data-close]')) { sheet.close(); return }
  const btn = event.target.closest('[data-pot]')
  if (!btn) return
  back = btn.dataset.pot
  const p = find(btn.dataset.pot), o = outlook(p)
  const sentence = `${potLine(p, o)}${HISTORY === 3 ? `. Usually about ${round(o.line[LENGTH])}, from September to November.` : `, with ${DAYS_LEFT} days left.`}`
  sheet.innerHTML = `<h2 id="sheet-title">${p.name}</h2>
    <p class="figure">${exact(o.so)} <span class="muted">of ${round(p.plan)}</span></p>
    <p class="t-sentence">${sentence}</p>
    <div class="t-chartbox" data-panel></div>
    <details class="t-gone"><summary>Transactions · ${p.rows.length}${CHEVRON}</summary>
      <ul class="txns">${p.rows.map(t => `<li class="txn"><p class="txn__name"><a href="#txn">${t.name}</a></p><p class="txn__amount">${exact(t.pence / 100)}</p><p class="txn__meta supporting">${t.date} · ${t.who}</p></li>`).join('')}</ul></details>
    <button type="button" class="button" data-close>Close</button>`
  sheet.showModal()
  const box = sheet.querySelector('[data-panel]')
  box.innerHTML = trendChart(p, o, { width: box.clientWidth, height: 180, id: p.id })
})
sheet.addEventListener('close', () => document.querySelector(`[data-pot="${back}"]`)?.focus())
