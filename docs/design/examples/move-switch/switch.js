/* global document, location, URLSearchParams, addEventListener */
// Settings: turning on North moving money, each adult for themselves, and stopping it.
// A row for each adult in Settings, and a sheet to turn it on.
// state:
//   off · ask (what it allows) · signin · failed (Google didn't start) · sent · sent-app (from the app on an iPhone's home screen) · back (from Google or the link) · late (over 10 minutes ago)
//   unread (North can't read who has it on) · on (just you) · other (just Ben) · both · ben (Ben's screen, only Ada's on) · stop (asking) · stuck (turning off didn't go through) · stuck-unread (nor can North say what it is now)
//   approve (Monzo needs approving again) · stop-all (asking to stop everything) · paused (bank updates stopped, which turned it off) · disconnect (asking) · solo, solo-ben (only Ada has connected Monzo) · none (no linked pots) · one (one adult)
// Not drawn: with no bank connected, or its setup unfinished, Moving money isn't on the page.
// The buttons work: a press plays it through.
const asked = new URLSearchParams(location.search)
const state = asked.get('state') ?? 'off'
const app = document.getElementById('app')
const viewsBen = state === 'ben' || state === 'solo-ben'
const ME = viewsBen ? 'Ben' : 'Ada', OTHER = viewsBen ? 'Ada' : 'Ben'
const ALONE = state === 'one', SOLO = state.startsWith('solo')

const money = (n) => '£' + n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const icon = (path, cls = '') => `<svg class="${cls}" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const ALERT = icon('<circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75M8 11.25h.01"/>'), CHEVRON = icon('<path d="M6 3.5L10.5 8 6 12.5"/>', 'chevron'), CLOSE = icon('<path d="M4 4l8 8M12 4l-8 8"/>')
const to = (next, said) => `switch.html?state=${next}${said ? `&said=${encodeURIComponent(said)}` : ''}`
const go = (label, next, kind = 'primary', said = '') => `<a class="button button--${kind}" href="${to(next, said)}">${label}</a>`
const IS_ON = 'Moving money is on for you'

// ——— Who has it on ———
const ON = { on: ['Ada'], other: ['Ben'], both: ['Ada', 'Ben'], ben: ['Ada'], stop: ['Ada', 'Ben'], stuck: ['Ada', 'Ben'], approve: ['Ada'], 'stop-all': ['Ada', 'Ben'], disconnect: ['Ada'], solo: ['Ada'], 'solo-ben': ['Ada'] }[state] ?? []
const LIMITS = 'up to £10,000 a move and £50,000 a day'
const about = (name) => {
  if (SOLO && name === 'Ben') return 'Off · only Ada’s Monzo is connected'
  if (state === 'paused') return 'Off · start bank updates again first'
  if (!ON.includes(name)) return 'Off'
  if (state === 'approve') return 'On · nothing moves until Monzo is approved again'
  return `On · ${LIMITS}`
}
const mine = () => {
  if ((SOLO && ME === 'Ben') || state === 'paused') return ''
  return ON.includes(ME) ? go('Turn off', ON.length > 1 ? 'other' : 'off', 'outline button--small', 'Moving money is off for you') : go('Turn on', 'ask', 'outline button--small')
}
const adults = ALONE ? [ME] : ['Ada', 'Ben']
const rows = () => `<ul class="card" aria-label="Who can have North move money">${adults.map((name) => `<li><span><strong>${name}</strong><span class="supporting">${about(name)}</span></span>${name === ME ? mine() : ''}</li>`).join('')}</ul>`
const forBoth = () => ON.includes(OTHER) ? `<div class="connection__actions"><button type="button" class="button button--outline" data-stop>Turn off for both</button></div>` : ''
const stuck = () => state === 'stuck' ? `<p class="wrong" role="alert">${ALERT}<span>That didn’t go through, so moving money is still on. Try again, or remove North in the Monzo app.</span></p>` : ''
const LEAD = 'North can move money between your linked pots, each time you press Move. It can never pay anyone.'
const EACH = ALONE ? '' : '<p class="supporting">Each of you turns it on for yourself, and can turn it off for both.</p>'

// ——— What it allows ———
const TERMS = [
  ['What it allows', 'When you press Move, North asks Monzo to move that money between two pots in one account, or between a pot and its account’s main balance. Joint pots are included.'],
  ['What it never does', 'It never pays anyone, never moves money from one account to another, and never moves anything by itself.'],
  ['Your limits', '£10,000 for one move, and £50,000 a day.'],
  ['How to stop', ALONE ? 'Turn it off in Settings whenever you like.' : `Turn it off in Settings whenever you like. You or ${OTHER} can also turn it off for both of you.`],
]
const terms = (cls = '') => `<dl class="terms ${cls}">${TERMS.map(([name, text]) => `<div><dt>${name}</dt><dd>${text}</dd></div>`).join('')}</dl>`

// ——— Signing in again ———
const SIGN_IN = {
  signin: ['This checks it’s you. Then you can turn it on.', ''],
  failed: ['This checks it’s you. Then you can turn it on.', 'Google sign-in didn’t start. Try again, or choose another way.'],
  late: ['This checks it’s you. Then you can turn it on.', 'You signed in more than 10 minutes ago. Sign in again.'],
}
const wrong = (text) => text ? `<p class="wrong" role="alert">${ALERT}<span>${text}</span></p>` : ''
const ways = `<div class="sign-in">${go('Continue with Google', 'back')}${go('Use an email sign-in link', 'sent', 'outline')}</div>`
/** One step's words and controls. */
function signIn() {
  if (state === 'sent') return ['Check your email', '<p>North sent a sign-in link to ada@example.com. Open it in this browser, and you’ll come back here to turn it on.</p>', `<div class="sign-in">${go('Choose another way', 'signin', 'quiet')}</div>`]
  if (state === 'sent-app') return ['Check your email', '<p>North sent a sign-in link to ada@example.com. It opens in Safari, not in this app.</p><p>In Safari, go to Settings › Accounts &amp; pots › Moving money and turn it on there. Then come back here, and it will be on in the app too.</p>', `<div class="sign-in">${go('Choose another way', 'signin', 'quiet')}</div>`]
  const [text, why] = SIGN_IN[state]
  return ['Sign in again to turn it on', `${wrong(why)}<p>${text}</p>`, ways]
}
const SIGNING = ['signin', 'failed', 'late', 'sent', 'sent-app']
const NEXT = state === 'back' ? 'on' : 'signin'
const BACK = state === 'back' ? '<p role="status">You’ve signed in again, so you can turn it on now.</p>' : '', NOTE = BACK ? '' : '<p class="supporting">North may ask you to sign in again first.</p>'

// ——— Settings ———
const nav24 = (path, size) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const NAV = [['Home', '<path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>'], ['Spending', '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>'], ['Plan', '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>']]
function shell(body) {
  const items = (size, wrap) => NAV.map(([name, path]) => wrap(`<a href="#${name}">${size === 22 ? `<span class="tab-icon">${nav24(path, size)}</span>` : nav24(path, size)}${name}</a>`)).join('')
  const avatar = `<span class="avatar" aria-hidden="true">${ME[0]}</span>`
  app.className = 'shell'
  app.innerHTML = `<nav class="sidebar" aria-label="Main"><p class="wordmark">north.</p><ul>${items(20, (a) => `<li>${a}</li>`)}</ul><a class="sidebar-account" href="#account">${avatar}${ME}</a></nav>
    <main><div class="page"><div class="settings"><div class="page-head"><p class="date">Thursday 17 December</p><a class="account" href="#account" aria-label="Account and settings, ${ME}">${avatar}</a></div>
      <h1 class="section-title">Settings</h1><div class="settings__layout"><nav class="settings__nav" aria-label="Settings sections">${['Household', 'Accounts & pots', 'Cards', 'Sorting rules', 'Sign-in and this device'].map((name) => `<a href="#${name}"${name.startsWith('Acc') ? ' aria-current="page"' : ''}>${name.replace('&', '&amp;')}</a>`).join('')}</nav>
      <div class="settings__section"><p class="crumbs">Settings${CHEVRON}Accounts &amp; pots</p>${body}</div></div></div></div></main><nav class="tabbar" aria-label="Main">${items(22, (a) => a)}</nav>`
}
const POTS = { Ada: [['Joint account', 'Main', 412.8, [['Amex', 486.3], ['Bills', 214], ['Groceries', 224], ['Spending', 253]]], ['Own account', '', 0, [['Tax savings', 2550]]]], Ben: [['Own account', '', 0, [['Holidays', 320]]]] }
function connection(name) {
  const none = state === 'none', yours = name === ME
  const line = (title, note, held, isPot) => `<li${isPot ? ' class="is-pot"' : ''}><span>${isPot ? title : `<strong>${title}</strong>`}<span class="supporting">${note}</span></span>${held && !none ? `<span class="supporting">${money(held)}</span>` : ''}</li>`
  const list = POTS[name].flatMap(([account, main, held, pots]) => [line(account, main && !none ? `Main balance linked to ${main}` : 'Main balance not linked', held), ...pots.map(([pot, amount]) => line(pot, none ? 'Not linked' : `Linked to ${pot}`, amount, true))]).join('')
  const ended = state === 'approve' && name === 'Ada'
  const notice = ended ? `<div class="notice" role="status">${ALERT}<p>Monzo needs your approval again. Your links are kept.</p><button type="button" class="button button--outline">Approve again</button></div>` : ''
  const buttons = [!ended && state !== 'paused' && 'Check now', yours && 'Disconnect'].filter(Boolean).map((label) => `<button type="button" class="button button--outline"${label === 'Disconnect' ? ' data-disconnect' : ''}>${label}</button>`).join('')
  return `<div class="connection"><p class="supporting">${name}’s Monzo · Last checked 09:12${ended ? '' : ' · Approve again by 17 March'}</p>${notice}<ul class="card">${list}</ul>${buttons ? `<div class="connection__actions">${buttons}</div>` : ''}</div>`
}
const UNREAD = `<div class="notice" role="alert">${ALERT}<p>North can’t show your connections right now.</p>${go('Try again', 'on', 'outline')}</div>`
function settings() {
  const paused = state === 'paused', unread = state === 'unread' || state === 'stuck-unread'
  const connections = `<section class="connection"><h2 class="section-title">Connections</h2>
    ${unread ? UNREAD : ''}${paused ? `<div class="notice" role="status">${ALERT}<p>Ben stopped bank updates on 17 December.</p>${go('Start again', 'off', 'outline')}</div>` : ''}
    ${unread ? '' : connection('Ada')}${SOLO || ALONE || state === 'none' || unread ? '' : connection('Ben')}${paused || unread ? '' : '<div class="connection__actions"><button type="button" class="button button--quiet" data-stop-all>Stop everything</button></div>'}</section>`
  const body = state === 'none' ? '<p>Link a Monzo pot first. Then you can have North move money between your pots.</p>'
    : state === 'unread' ? '<p>North can’t tell whether moving money is on right now.</p>'
    : state === 'stuck-unread' ? `${wrong('North couldn’t be reached, so moving money may still be on. Try again, or remove North in the Monzo app.')}<div class="connection__actions">${go('Try again', 'off', 'outline')}</div>`
    : `<p>${LEAD}</p>${stuck()}${rows()}${forBoth()}${ON.length || paused ? '' : EACH}`
  shell(`${connections}<section class="moving" id="moving-money"><h2 class="section-title">Moving money</h2>${body}</section>`)
}

// ——— A sheet over Settings ———
function sheet(title, body, foot = '') {
  document.querySelector('dialog')?.remove()
  document.body.insertAdjacentHTML('beforeend', `<dialog class="sheet" aria-labelledby="sheet-title"><span class="sheet__handle" aria-hidden="true"></span><div class="sheet__head"><h2 id="sheet-title" tabindex="-1" autofocus>${title}</h2><button type="button" class="button button--quiet button--icon" aria-label="Close" data-close>${CLOSE}</button></div><div class="sheet__body">${body}</div>${foot ? `<div class="sheet__foot">${foot}</div>` : ''}</dialog>`)
  document.querySelector('dialog').showModal()
}
const cancel = (label = 'Cancel') => `<button type="button" class="button button--quiet" data-close>${label}</button>`
const askStop = () => sheet('Turn off moving money for both of you?', '<p>North stops straight away, even part-way through a list. If a move is half made, its money waits in the account’s main balance.</p><p>To use it again, you’d each turn it on for yourselves.</p>', `${cancel()}${go('Turn off for both', 'off', 'primary', 'Moving money is off for both of you')}`)

// The two questions Connections already asks, each with what it now does to moving money, said only when it's on.
const askStopAll = () => sheet('Stop all bank updates?', `<p>Stops all bank updates${ALONE ? '' : ' for both of you'}. Links and balances already read are kept.</p>${ON.length ? `<p>It also turns off moving money${ALONE ? '' : ' for both of you'}. Starting updates again doesn’t turn it back on.</p>` : ''}`, `${cancel()}${go('Stop everything', 'paused')}`)
const askDisconnect = () => sheet('Disconnect Monzo?', `<p>North’s access ends now, your pots go back to balances you type and moves you tick, and nothing already done is lost.</p>${ON.includes(ME) ? '<p>It also turns off moving money for you.</p>' : ''}<div class="keep"><label><input type="radio" name="fetched" checked>Keep what North has read</label><label><input type="radio" name="fetched">Delete it</label></div>`, `${cancel()}<button type="button" class="button button--primary" data-close>Disconnect</button>`)

// ——— Which screen ———
settings()
if (state === 'ask' || state === 'back') sheet('Turn on moving money?', `${BACK}${terms()}${NOTE}`, `${cancel()}${NEXT === 'on' ? go('Turn on', 'on', 'primary', IS_ON) : go('Turn on', NEXT)}`)
if (SIGNING.includes(state)) { const [title, text, controls] = signIn(); sheet(title, text, ''); document.querySelector('.sheet__body').insertAdjacentHTML('beforeend', controls) }
if (state === 'stop') askStop()
if (state === 'stop-all') askStopAll()
if (state === 'disconnect') askDisconnect()
document.getElementById('moving-money')?.scrollIntoView({ block: 'start' })
if (asked.get('said')) { document.body.insertAdjacentHTML('beforeend', `<div class="toast-mock">${asked.get('said')}</div>`); document.getElementById('announce').textContent = asked.get('said') }

addEventListener('click', (event) => {
  const pressed = event.target.closest('a, button')
  if (pressed?.matches('[data-close]')) pressed.closest('dialog').close()
  if (pressed?.matches('[data-stop]')) askStop()
  if (pressed?.matches('[data-stop-all]')) askStopAll()
  if (pressed?.matches('[data-disconnect]')) askDisconnect()
})
