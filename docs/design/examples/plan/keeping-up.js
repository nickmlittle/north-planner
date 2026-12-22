/* global document, window, location, structuredClone, URLSearchParams, setTimeout, clearTimeout */
// Plan, keeping it up to date. Each item has dated prices, and a price runs until that item's own next one.
// The page is always the plan now. Dates belong to changes, and Look back shows an earlier month, read only.
// Links: ?open=add, ?find=elec and ?phone (this page at 375 wide). Nothing is kept after a reload.
(() => {
  const params = new URLSearchParams(location.search);
  if (params.has('phone')) {
    params.delete('phone');
    const frame = document.createElement('iframe'); frame.className = 'phone-frame'; frame.title = 'Plan on a phone'; frame.src = `${location.pathname}?${params}`;
    document.body.replaceChildren(frame); return;
  }
  const $ = (selector, root = document) => root.querySelector(selector), $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const make = (html) => { const box = document.createElement('template'); box.innerHTML = html.trim(); return box.content.firstElementChild; };
  const safe = (text) => String(text).replace(/[&<>"]/g, (mark) => `&#${mark.charCodeAt(0)};`);
  const money = (pence) => `£${(Math.abs(pence) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const plain = (pence) => (pence / 100).toFixed(2);
  const read = (text) => { const value = Number(String(text).replace(/[£,\s]/g, '')); return String(text).trim() && value >= 0 ? Math.round(value * 100) : undefined; };
  const spare = (pence) => `${money(pence)} ${pence < 0 ? 'over' : 'to spare'}`;
  const icon = (path, chevron = '') => `<svg class="${chevron}" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  const RIGHT = 'M6 3.5L10.5 8 6 12.5', CROSS = 'M4.5 4.5l7 7M11.5 4.5l-7 7', TICK = 'M3 8.5l3.25 3.25L13 5', ALERT = 'M8 2.25a5.75 5.75 0 1 0 0 11.5a5.75 5.75 0 0 0 0-11.5M8 5.25v3.25M8 10.75v.01';

  // Months are counted, so "after 6 months" is an addition.
  const NOW = 2026 * 12 + 11;
  const name = (value, year = Math.floor(value / 12) !== Math.floor(NOW / 12) && value - NOW > 11) => new Intl.DateTimeFormat('en-GB', { month: 'long', ...year ? { year: 'numeric' } : {} }).format(new Date(Math.floor(value / 12), value % 12, 1));
  const PAY = { Ada: 285000, Ben: 230000 }, CATEGORIES = ['Home', 'Subscriptions', 'Food and household', 'Travel', 'Personal', 'Savings'];
  const FUNDING = ['Income ratio', 'Equal split', 'Ada pays', 'Ben pays', 'Custom split'];
  let next = 0;
  const item = (title, category, pence, dest, funding = 'Income ratio', extra = {}) => ({ id: `i${next += 1}`, title, category, dest, funding, prices: [{ from: 0, pence }], ...extra });
  const BILLS = 'Bills · Monzo Joint', SUBS = 'Subscriptions · Monzo Joint', JAN = NOW + 1, JUN = NOW + 6;
  const items = [
    item('Mortgage', 'Home', 114034, BILLS), item('Council tax', 'Home', 18500, BILLS), item('Electricity and gas', 'Home', 14800, BILLS),
    item('Water', 'Home', 4150, BILLS), item('Broadband', 'Home', 3400, BILLS), item('Home insurance', 'Home', 2400, BILLS, 'Income ratio', { yearly: true }),
    item('Film club', 'Subscriptions', 299, SUBS, 'Income ratio', { prices: [{ from: NOW, pence: 299 }, { from: JUN, pence: 899 }], remind: true, day: 14 }),
    item('Groceries', 'Food and household', 28000, 'Groceries · Monzo Joint', 'Income ratio', { prices: [{ from: 0, pence: 26000 }, { from: NOW - 1, pence: 28000 }, { from: JAN, pence: 30000 }] }),
    item('Eating out', 'Food and household', 15000, 'Eating out · Monzo Joint', 'Equal split'), item('Household', 'Food and household', 10000, 'Household · Monzo Joint', 'Equal split'),
    item('Car insurance', 'Travel', 5100, BILLS, 'Income ratio', { yearly: true }), item('Fuel', 'Travel', 12000, 'Monzo Joint', 'Custom split'),
    item('Train season ticket to Birmingham New Street', 'Travel', 18640, 'Starling Ada', 'Ada pays'), item('Treats', 'Personal', 12000, 'Treats · Starling Ada', 'Ada pays'),
    item('Eating out', 'Personal', 6000, 'Eating out · Starling Ada', 'Ada pays'), item('Tax savings', 'Personal', 20000, 'Tax savings · Starling Ada', 'Ada pays'),
    item('Gym', 'Personal', 3800, 'Nationwide Ben', 'Ben pays'), item('Spending money', 'Personal', 26000, 'Spending · Nationwide Ben', 'Ben pays'),
    item('Summer holiday', 'Savings', 25000, 'Cornwall with the cousins · Monzo Joint', 'Income ratio', { prices: [{ from: JAN, pence: 25000 }] }),
    item('Emergency fund', 'Savings', 20000, 'Emergency · Monzo Joint Savings', 'Equal split'),
  ];
  const places = [...new Set(items.map((row) => row.dest))];

  // null: not in the plan that month. A stop is a price of null.
  const at = (row, when) => row.prices.filter((price) => price.from <= when).at(-1)?.pence ?? null;
  const later = (row, when) => row.prices.filter((price) => price.from > when);
  const setPrice = (row, from, pence) => { row.prices = [...row.prices.filter((price) => price.from !== from), { from, pence }].sort((a, b) => a.from - b.from).filter((price, index, all) => index === 0 || price.pence !== all[index - 1].pence); };
  const share = (row, pence) => { const ada = { 'Income ratio': Math.round(pence * PAY.Ada / (PAY.Ada + PAY.Ben)), 'Equal split': Math.round(pence / 2), 'Ada pays': pence, 'Ben pays': 0, 'Custom split': Math.round(pence * 0.6) }[row.funding]; return { Ada: ada, Ben: pence - ada }; };
  const planned = (when, list = items) => list.reduce((sum, row) => { const part = share(row, at(row, when) ?? 0); return { Ada: sum.Ada + part.Ada, Ben: sum.Ben + part.Ben }; }, { Ada: 0, Ben: 0 });
  const balance = (when, list = items) => { const part = planned(when, list); return PAY.Ada + PAY.Ben - part.Ada - part.Ben; };
  const trial = (row, change) => { const copy = structuredClone(row); change(copy); return items.some((old) => old.id === row.id) ? items.map((old) => old.id === row.id ? copy : old) : [...items, copy]; };

  let shown = NOW, group = 'category', open = null;
  const folded = new Set([...CATEGORIES, ...places]);
  const monthOptions = (from, chosen, words = when) => Array.from({ length: 24 }, (_, index) => from + index).map((value) => `<option value="${value}"${value === chosen ? ' selected' : ''}>${words(value)}</option>`).join('');
  const when = (value) => value === NOW ? 'Now' : name(value);
  let quiet;
  const say = (text) => { $('.said').textContent = text; clearTimeout(quiet); quiet = setTimeout(() => { $('.said').textContent = ''; }, 5000); };

  function drawAnswer() {
    const past = shown < NOW; $('[data-title]').textContent = past ? `Household plan in ${name(shown)}` : 'Household plan'; $('[data-back]').hidden = !past; $$('[data-add]').forEach((button) => { button.hidden = past; });
    const left = balance(shown), part = planned(shown), status = $('[data-status]');
    status.classList.toggle('status--attention', left < 0);
    status.innerHTML = `${icon(left < 0 ? ALERT : TICK)}${left < 0 ? `${money(left)} over` : spare(left)}${past ? '' : ' this month'}`;
    $('[data-answer]').innerHTML = `${icon(left < 0 ? ALERT : TICK)}${spare(left)}`; $('[data-answer]').className = `${status.className} phone-answer`;
    $('[data-people]').replaceChildren(...Object.keys(PAY).map((who) => { const own = PAY[who] - part[who]; return make(`<li><div class="pay-row figure-row"><p class="pay-row__name">${who}</p><p class="pay-row__figure${own < 0 ? ' status status--item' : ''}">${own < 0 ? icon(ALERT) : ''}${spare(own)}</p><p class="pay-row__meta pay-row__meta--action supporting"><span>${money(part[who])} planned of ${money(PAY[who])} pay</span><button class="button button--quiet" type="button" data-income aria-label="Change ${who}’s income">Change</button></p></div></li>`); }));
    $$('[data-income]').forEach((button) => button.addEventListener('click', () => say('Income opens here, as it does today')));
    $('[data-months]').replaceChildren(...Array.from({ length: 6 }, (_, index) => NOW - 6 + index).map((value) => { const button = make(`<button type="button"${value === shown ? ' aria-current="true"' : ''} aria-label="${name(value)}">${name(value).slice(0, 3)}</button>`); button.addEventListener('click', () => go(value)); return button; }));
    // What's coming, by month: each change opens its own item.
    const ahead = Array.from({ length: 24 }, (_, index) => NOW + 1 + index).map((value) => [value, items.filter((row) => row.prices.some((price) => price.from === value))]).filter(([, rows]) => rows.length);
    $('[data-ahead]').replaceChildren(...ahead.map(([value, rows]) => {
      const left2 = balance(value), block = make(`<section class="coming"><h3 class="ahead"><span>${name(value)}</span><span class="${left2 < 0 ? 'status status--attention' : 'supporting'}">${left2 < 0 ? icon(ALERT) : ''}${spare(left2)}</span></h3></section>`);
      block.append(...rows.map((row) => { const before = at(row, value - 1), now = at(row, value), button = make(`<button class="task-link" type="button"><span class="task-text"><span class="task-title">${safe(row.title)}</span><span class="task-meta supporting">${now === null ? `Stops, was ${money(before)}` : before === null ? `Starts at ${money(now)}` : `${money(before)} → ${money(now)}`}</span></span>${icon(RIGHT, 'chevron')}</button>`); button.addEventListener('click', () => { shown = NOW; edit(row); }); return button; }));
      return block;
    }));
    $('[data-ahead]').hidden = $('[data-ahead-title]').hidden = past || !ahead.length;
  }
  const go = (value) => { shown = value; open = null; closeMenus(); draw(); };

  function drawItems() {
    const words = $('[data-search]').value.trim().toLowerCase();
    const match = (row) => !words || `${row.title} ${row.category} ${row.dest}`.toLowerCase().includes(words);
    const live = items.filter((row) => match(row) && (at(row, shown) !== null || shown === NOW && later(row, shown).length));
    const keyOf = (row) => group === 'category' ? row.category : row.dest, keys = [...new Set([...(group === 'category' ? CATEGORIES : []), ...live.map(keyOf)])].filter((key) => live.some((row) => keyOf(row) === key));
    const current = live.filter((row) => at(row, shown) !== null);
    $('[data-count]').textContent = live.length ? `${current.length} ${current.length === 1 ? 'item' : 'items'}` : 'Not in your plan';
    $('[data-total]').textContent = !live.length ? '' : `${money(current.reduce((sum, row) => sum + at(row, shown), 0))} a month`;
    const list = $('[data-items]');
    list.replaceChildren(make(`<li class="line columns-head"><button class="button button--quiet" type="button" data-fold-all>${keys.every((key) => folded.has(key)) ? 'Expand all' : 'Collapse all'}</button><span>${shown === NOW ? 'Now' : name(shown)}</span><span>${shown === NOW ? 'Next change' : ''}</span></li>`));
    $('[data-fold-all]', list).addEventListener('click', () => { const all = keys.every((key) => folded.has(key)); keys.forEach((key) => all ? folded.delete(key) : folded.add(key)); drawItems(); });
    list.classList.toggle('kept--found', !!words); if (!live.length) list.replaceChildren();
    if (words) list.append(make('<li><ul></ul></li>')); if (words) $('ul', list.lastElementChild).append(...live.map(drawRow));
    (words ? [] : keys).forEach((key, index) => {
      const rows = live.filter((row) => keyOf(row) === key), closed = folded.has(key), changes = shown === NOW ? rows.filter((row) => later(row, NOW).length).length : 0, count = rows.filter((row) => at(row, shown) !== null).length;
      const block = make(`<li><div class="line group-head"><button class="group-toggle" type="button" aria-expanded="${!closed}" aria-controls="g${index}">${icon(RIGHT, 'chevron')}<span>${safe(key)} <span class="supporting">${count}<span class="visually-hidden"> items</span></span></span></button><span class="line__amount">${money(rows.reduce((sum, row) => sum + (at(row, shown) ?? 0), 0))}</span>${changes ? `<span class="group-changes supporting">${changes} ${changes === 1 ? 'change' : 'changes'}</span>` : ''}</div><ul id="g${index}"${closed ? ' hidden' : ''}></ul></li>`);
      $('.group-toggle', block).addEventListener('click', () => { if (folded.has(key)) folded.delete(key); else folded.add(key); drawItems(); $(`[aria-controls="g${index}"]`).focus(); });
      $('ul', block).append(...rows.map(drawRow));
      list.append(block);
    });
    const typed = $('[data-search]').value.trim(), exact = live.some((row) => row.title.toLowerCase() === words);
    if (words && !exact && shown === NOW) { const add = make(`<li><button class="add-found" type="button">${icon('M8 3.25v9.5M3.25 8h9.5')}<span>Add “${safe(typed)}”</span></button></li>`); $('button', add).addEventListener('click', () => edit(undefined, typed)); list.append(add); }
  }

  function drawRow(row) {
    const past = shown < NOW, now = at(row, shown), [change, ...more] = past ? [] : later(row, shown), isOpen = open?.id === row.id;
    const words = change && (change.pence === null ? 'Stops' : now === null ? `Starts, ${money(change.pence)}` : money(change.pence));
    const phone = change && (change.pence === null ? `Stops from ${name(change.from)}` : now === null ? `Starts ${name(change.from)} at ${money(change.pence)}` : `then ${money(change.pence)} from ${name(change.from)}`);
    const meta = `${row.yearly ? `${money((now ?? 0) * 12)} a year · ` : ''}${group === 'category' ? `${row.funding} · ${row.dest}` : `${row.funding} · ${row.category}`}`;
    const line = make(`<li class="line item${isOpen ? ' item--open' : ''}" data-id="${row.id}"><p class="item__name">${past ? safe(row.title) : `<button type="button">${safe(row.title)}</button>`}</p>
      ${past ? `<span class="line__amount">${money(now)}</span>` : now === null ? '<span class="line__amount supporting">Not yet</span>' : `<button class="line__amount" type="button" aria-label="Change ${safe(row.title)}, ${money(now)} now">${money(now)}</button>`}
      <p class="item__meta supporting">${safe(meta)}</p>
      <button type="button" class="next${change ? '' : ' next--none'}" aria-label="${change ? `${safe(row.title)}: ${phone}. Change` : `Plan a later change to ${safe(row.title)}`}"></button></li>`);
    if (past) { $('.next', line).remove(); return line; }
    const wide = document.documentElement.clientWidth >= 768;
    $('.next', line).innerHTML = change ? wide ? `${words}<span>from ${name(change.from)}${more.length ? `, +${more.length} later` : ''}</span>` : `${phone}${more.length ? `, +${more.length} later` : ''}` : 'Plan a change';
    $('.item__name button', line).addEventListener('click', () => edit(row));
    const start = (from) => { if (row.yearly) { edit(row); return; } open = { id: row.id, from }; drawItems(); const input = $('.adjust input'); input.focus(); input.select(); };
    $('button.line__amount', line)?.addEventListener('click', () => start(shown));
    $('.next', line).addEventListener('click', () => start(change?.from ?? shown + 1));
    if (isOpen) line.append(adjust(row, open.from));
    return line;
  }

  // One line for every kind of change: a new price, or a stop, from a month.
  function adjust(row, first) {
    const existing = first > shown && row.prices.some((price) => price.from === first), was = at(row, first);
    const form = make(`<form class="adjust"><div class="adjust__fields">
      <label class="field" data-price>New amount<span class="money-field"><span aria-hidden="true">£</span><input inputmode="decimal" value="${plain(was ?? at(row, shown) ?? 0)}"></span></label>
      <label class="field">From<select>${monthOptions(shown, first)}</select></label></div>
      <p class="note" role="status"></p>
      <div class="quick__actions"><button class="button button--primary" type="submit">Save</button><button class="button button--quiet" type="button" data-cancel>Cancel</button><button class="button button--quiet" type="button" data-stop aria-pressed="${was === null}">${was === null ? 'Set an amount instead' : 'It stops instead'}</button>${existing ? '<button class="button button--quiet" type="button" data-undo>Remove this change</button>' : ''}</div></form>`);
    let stops = was === null; $('[data-price]', form).hidden = stops;
    const from = () => Number($('select', form).value), pence = () => stops ? null : read($('input', form).value);
    const apply = (target) => { if (existing && from() !== first) target.prices = target.prices.filter((price) => price.from !== first); setPrice(target, from(), pence()); };
    const says = () => {
      const value = pence(), note = $('.note', form); if (value === undefined) { note.textContent = 'Enter an amount, like 12.50.'; return; }
      const before = balance(from()), now = balance(from(), trial(row, apply)), following = row.prices.find((price) => price.from > from() && price.from !== (existing ? first : -1));
      note.textContent = `${when(from())}: ${before === now ? `${spare(now)}, no change` : `${spare(before)} → ${spare(now)}`}. ${following ? `Runs until ${name(following.from)}, when it ${following.pence === null ? 'stops' : `goes to ${money(following.pence)}`}.` : stops ? 'Gone from then on.' : 'Stays at this until you change it.'}`;
    };
    const close = (id = row.id) => { open = null; draw(); $(`[data-id="${id}"] .item__name button`)?.focus(); };
    form.addEventListener('input', says);
    $('[data-stop]', form).addEventListener('click', (event) => { stops = !stops; $('[data-price]', form).hidden = stops; event.target.textContent = stops ? 'Set an amount instead' : 'It stops instead'; event.target.setAttribute('aria-pressed', String(stops)); if (stops && from() === shown) $('select', form).value = shown + 1; says(); });
    form.addEventListener('submit', (event) => { event.preventDefault(); if (pence() === undefined) { $('input', form).focus(); return; } const start = from(), value = pence(); apply(row); close(); say(`${row.title}: ${value === null ? 'stops' : money(value)} from ${name(start)}`); });
    $('[data-cancel]', form).addEventListener('click', () => close());
    form.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.stopPropagation(); close(); } });
    $('[data-undo]', form)?.addEventListener('click', () => { row.prices = row.prices.filter((price) => price.from !== first); close(); say(`${row.title}: change removed`); });
    says(); return form;
  }

  // Add and edit share one form. Adding asks for a name and a price; where it goes is North's guess, shown before saving.
  const sheet = $('#sheet-item'), body = $('[data-form]');
  // Adding after payday: the pot was filled before this item existed, so the last step finds its first payment. It's the
  // app's Find, with the pot's usual cover first and chosen.
  const SOURCES = [['Emergency · Monzo Joint Savings', 120000], ['Household · Monzo Joint', 6400], ['Eating out · Monzo Joint', 4250], ['Groceries · Monzo Joint', 11800]];
  const potName = (dest) => dest.split(' · ')[0];
  let finding = null;
  function find(row) {
    const pence = row.prices[0].pence * (row.yearly ? 12 : 1), pot = potName(row.dest), usual = SOURCES[0][0]; finding = { row, pence, pot, from: usual };
    $('#title-item').textContent = `Move ${money(pence)} to ${pot}`;
    const holds = (source) => `${money(SOURCES.find(([name]) => name === source)[1])} there`;
    body.innerHTML = `<p>${safe(row.title)} is in your plan. ${safe(pot)} needs ${money(pence)} more this month.</p>
      <div class="card guess"><p class="guess__where">From ${potName(usual)}</p><p class="supporting">${holds(usual)} · your usual cover</p><button class="button button--quiet" type="button" data-other-source>Change</button></div>
      <label class="field" data-sources hidden>Take it from<select name="source">${SOURCES.filter(([source]) => source !== row.dest).map(([source]) => `<option value="${source}">${potName(source)} · ${holds(source)}</option>`).join('')}</select></label>`;
    $('[data-effect]').textContent = ''; $('[data-save]').disabled = false; $('[data-save]').textContent = `I’ve moved ${money(pence)}`; $('[data-later]').textContent = 'Not now'; $('#title-item').focus({ preventScroll: true });
  }
  let draft, isNew, chosen;
  const guess = (title) => {
    const words = title.toLowerCase();
    if (/tv|flix|plus|\+|music|prime|cloud|app|club|audio|spot/.test(words)) return { dest: SUBS, category: 'Subscriptions', funding: 'Income ratio', why: 'Like Film club' };
    const like = items.find((row) => words.length > 2 && row.title.toLowerCase().split(' ').some((word) => word.length > 3 && words.includes(word)));
    return like ? { dest: like.dest, category: like.category, funding: like.funding, why: `Like ${like.title}` } : { dest: BILLS, category: 'Home', funding: 'Income ratio', why: 'Where most of your items go' };
  };
  const options = (list, value) => list.map((text) => `<option${text === value ? ' selected' : ''}>${safe(text)}</option>`).join('');
  function edit(row, title = '') {
    finding = null; $('[data-later]').textContent = 'Cancel'; open = null; isNew = !row; chosen = !!row;
    draft = row ? structuredClone(row) : { id: `i${next += 1}`, title, prices: [{ from: shown, pence: undefined }], remind: true, day: 8, ...guess(title) };
    $('#title-item').textContent = isNew ? 'Add item' : 'Edit item'; $('[data-save]').textContent = isNew ? 'Add item' : 'Save item';
    drawForm(); draw(); show(); $(isNew ? title ? '[name="price"]' : '[name="title"]' : '#title-item').focus({ preventScroll: true });
  }
  const base = () => draft.prices.filter((price) => price.from <= shown).at(-1) ?? draft.prices[0];
  const upcoming = () => draft.prices.filter((price) => price !== base() && price.from > base().from);
  function drawForm() {
    const start = base(), isRise = upcoming().find((price, index, all) => price.pence > (index ? all[index - 1].pence : start.pence)), times = draft.yearly ? 12 : 1;
    body.innerHTML = `
      <label class="field">Name<input name="title" autocomplete="off" value="${safe(draft.title)}" placeholder=""></label>
      <div class="dated"><label class="field">Price<span class="money-field"><span aria-hidden="true">£</span><input name="price" inputmode="decimal" value="${start.pence === undefined ? '' : plain(start.pence * times)}"></span></label>
      <label class="field">Every<select name="every">${options(['Month', 'Year'], draft.yearly ? 'Year' : 'Month')}</select></label></div>
      ${isNew ? `<label class="field">First payment<input type="date" name="starts" min="2026-12-01" value="${Math.floor(start.from / 12)}-${String(start.from % 12 + 1).padStart(2, '0')}-${String(draft.day).padStart(2, '0')}"></label>` : ''}
      ${upcoming().map((price) => `<div class="dated later" data-from="${price.from}">${price.pence === null ? '<div class="field">Then<span class="dated__now">It stops</span></div>' : `<label class="field">Then<span class="money-field"><span aria-hidden="true">£</span><input inputmode="decimal" value="${price.pence === undefined ? '' : plain(price.pence * times)}"></span></label>`}<label class="field">From<select>${monthOptions(Math.max(start.from, shown) + 1, price.from)}</select></label><button class="button button--quiet button--icon" type="button" aria-label="Remove this change">${icon(CROSS)}</button></div>`).join('')}
      <p class="note" data-schedule hidden></p>
      <div class="later-actions"><button class="button button--quiet" type="button" data-then>${upcoming().length ? 'Another change' : 'Price changes later'}</button>${upcoming().some((price) => price.pence === null) ? '' : '<button class="button button--quiet" type="button" data-ends>It stops</button>'}</div>
      ${isRise ? `<div class="divided"><label class="check"><input type="checkbox" name="remind"${draft.remind ? ' checked' : ''}><span>Tell me before it goes up<span class="supporting" data-reminder></span></span></label>${draft.remind && !isNew ? `<label class="field">Taken on<select name="day"><option value="">I’m not sure</option>${Array.from({ length: 28 }, (_, index) => `<option value="${index + 1}"${draft.day === index + 1 ? ' selected' : ''}>The ${index + 1}${[1, 21].includes(index + 1) ? 'st' : [2, 22].includes(index + 1) ? 'nd' : [3, 23].includes(index + 1) ? 'rd' : 'th'}</option>`).join('')}</select></label>` : ''}</div>` : ''}
      ${chosen ? `<div class="divided"><label class="field">Goes to<select name="dest">${options(places, draft.dest)}</select></label><div class="field-pair field-pair--words"><label class="field">Category<select name="category">${options(CATEGORIES, draft.category)}</select></label><label class="field">Paid for by<select name="funding">${options(FUNDING, draft.funding)}</select></label></div></div>`
        : `<div class="card guess"><p class="guess__where" data-where></p><p class="supporting" data-why></p><button class="button button--quiet" type="button" data-choose>Change</button></div>`}
      ${isNew ? '' : '<div class="divided"><div class="row-actions"><button class="button button--quiet" type="button" data-copy>Duplicate</button><button class="button button--quiet" type="button" data-remove>Remove item</button></div></div>'}`;
    drawWords();
  }
  function drawWords() {
    if (!chosen) { $('[data-where]').textContent = draft.dest; $('[data-why]').textContent = `${draft.title.trim() ? `${draft.why} · ` : ''}${draft.category} · ${draft.funding}`; }
    const rise = upcoming().find((price, index, all) => price.pence > (index ? all[index - 1].pence : base().pence)), words = $('[data-reminder]');
    if (words) words.textContent = `Home will say “${draft.title.trim() || 'It'} goes up to ${money(rise.pence)} ${draft.day ? `on ${draft.day} ${name(rise.from)}. Cancel before then` : `in ${name(rise.from)}. Cancel before it does`} if you don’t want it.”`;
    const first = upcoming()[0], line = $('[data-schedule]'), span = first && first.from - base().from, per = draft.yearly ? ' a year' : '', amount = (price) => money(price.pence * (draft.yearly ? 12 : 1)) + per;
    line.hidden = !(isNew && first && base().pence !== undefined && first.pence !== undefined);
    if (!line.hidden) line.textContent = `${amount(base())} for ${span} ${span === 1 ? 'month' : 'months'}, then ${first.pence === null ? 'it stops' : amount(first)}.`;
    const ready = base().pence !== undefined && draft.title.trim() && upcoming().every((price) => price.pence !== undefined), start = Math.max(shown, base().from);
    const before = balance(start), now = ready ? balance(start, trial(draft, () => {})) : before;
    const month = start === NOW ? 'this month' : `in ${name(start)}`;
    $('[data-effect]').textContent = !ready ? '' : before === now ? `${spare(now)} ${month}, no change` : `${now < 0 ? 'Doesn’t fit' : 'It fits'}: ${spare(before)} → ${spare(now)} ${month}`;
    $('[data-save]').disabled = !ready;
  }
  body.addEventListener('input', (event) => {
    if (finding) return;
    const field = event.target, times = draft.yearly ? 12 : 1, row = field.closest('.later');
    if (field.name === 'title') { draft.title = field.value; if (isNew && !chosen) Object.assign(draft, guess(field.value)); }
    if (field.name === 'price') { const value = read(field.value); base().pence = value === undefined ? undefined : Math.round(value / times); }
    if (row && field.matches('input')) { const value = read(field.value), price = draft.prices.find((entry) => entry.from === Number(row.dataset.from)), had = !!$('[name="remind"]'); price.pence = value === undefined ? undefined : Math.round(value / times); const has = upcoming().some((entry, index, all) => entry.pence > (index ? all[index - 1].pence : base().pence)); if (had !== has) { const place = field.selectionStart; const typed = field.value; drawForm(); const again = $(`.later[data-from="${row.dataset.from}"] input`); again.value = typed; again.focus(); again.setSelectionRange(place, place); return; } }
    if (['dest', 'category', 'funding'].includes(field.name)) draft[field.name] = field.value;
    drawWords();
  });
  body.addEventListener('change', (event) => {
    if (finding) { finding.from = event.target.value; return; }
    const field = event.target, row = field.closest('.later');
    if (row && field.matches('select')) { const price = draft.prices.find((entry) => entry.from === Number(row.dataset.from)), wanted = Number(field.value); if (!draft.prices.some((entry) => entry.from === wanted)) price.from = wanted; draft.prices.sort((a, b) => a.from - b.from); drawForm(); $(`.later[data-from="${price.from}"] select`).focus(); }
    if (field.name === 'remind') { draft.remind = field.checked; drawForm(); $('[name="remind"]').focus(); }
    if (field.name === 'day') { draft.day = Number(field.value) || ''; drawWords(); }
if (field.name === 'every') { const yearly = field.value === 'Year'; draft.prices.forEach((price) => { if (price.pence) price.pence = Math.round(yearly ? price.pence / 12 : price.pence * 12); }); draft.yearly = yearly; drawForm(); $('[name="every"]').focus(); }
    // The first payment's date says which month it starts in and the day it's taken.
    if (field.name === 'starts' && field.value) { const [year, number, day] = field.value.split('-').map(Number), by = Math.max(NOW, year * 12 + number - 1) - base().from; draft.day = day; draft.prices.forEach((price) => { price.from += by; }); if (by && upcoming().length) { drawForm(); $('[name="starts"]').focus(); } else drawWords(); }
  });
  body.addEventListener('click', (event) => {
    const button = event.target.closest('button'); if (!button) return;
    if (button.matches('[data-other-source]')) { button.closest('.guess').hidden = true; $('[data-sources]').hidden = false; $('[name="source"]').focus(); return; }
    const last = Math.max(shown, ...draft.prices.map((price) => price.from));
    if (button.matches('[data-then]')) { draft.prices.push({ from: last + 1, pence: undefined }); drawForm(); $$('.later input').at(-1).focus(); }
    if (button.matches('[data-ends]')) { draft.prices.push({ from: last + 1, pence: null }); drawForm(); $$('.later select').at(-1).focus(); }
    if (button.matches('.later button')) { draft.prices = draft.prices.filter((price) => price.from !== Number(button.closest('.later').dataset.from)); drawForm(); $('[data-then]').focus(); }
    if (button.matches('[data-choose]')) { chosen = true; drawForm(); $('[name="dest"]').focus(); }
    if (button.matches('[data-remove]')) { items.splice(items.findIndex((row) => row.id === draft.id), 1); sheet.close(); draw(); say(`${draft.title} removed`); }
    if (button.matches('[data-copy]')) { const copy = structuredClone(draft); edit(); Object.assign(draft, copy, { id: draft.id, title: `${copy.title} (copy)` }); chosen = true; drawForm(); }
  });
  $('[data-item-form]').addEventListener('submit', (event) => {
    event.preventDefault(); if ($('[data-save]').disabled) return;
    if (finding) { const { row, pence, pot, from } = finding; sheet.close(); $(`[data-id="${row.id}"] .item__name button`)?.focus(); say(`${pot} is covered: ${money(pence)} from ${potName(from)}`); return; }
    const place = items.findIndex((row) => row.id === draft.id), change = upcoming()[0];
    draft.title = draft.title.trim(); if (place < 0) items.push(draft); else items[place] = draft;
    folded.delete(group === 'category' ? draft.category : draft.dest); $('[data-search]').value = ''; const short = isNew && draft.prices[0].from === NOW && draft.dest.includes(' · '); if (!short) sheet.close(); draw();
    const line = $(`[data-id="${draft.id}"]`); line?.scrollIntoView({ block: 'center' }); if (short) { find(draft); return; } $('.item__name button', line ?? document)?.focus({ preventScroll: true });
    say(`${draft.title} ${isNew ? 'added' : 'saved'}${change ? `, ${change.pence === null ? 'stops' : `then ${money(change.pence)}`} from ${name(change.from)}` : ''}`);
  });

  const panel = $('.tasks');
  function show() {
    if (sheet.open) return;
    const beside = document.documentElement.clientWidth >= 1180;
    (beside ? panel : document.body).append(sheet); sheet.classList.toggle('sheet--panel', beside);
    if (beside) sheet.show(); else sheet.showModal();
  }
  sheet.addEventListener('click', (event) => { if (event.target === sheet || event.target.closest('[data-close]')) { sheet.close(); if (finding) say(`${finding.pot} is still ${money(finding.pence)} short. Home will ask again.`); } });
  const opens = $$('[data-opens]');
  const closeMenus = () => opens.forEach((button) => { button.setAttribute('aria-expanded', 'false'); $(`#${button.dataset.opens}`).hidden = true; });
  opens.forEach((button) => button.addEventListener('click', () => { const wasOpen = button.getAttribute('aria-expanded') === 'true'; closeMenus(); button.setAttribute('aria-expanded', String(!wasOpen)); $(`#${button.dataset.opens}`).hidden = wasOpen; }));
  document.addEventListener('click', (event) => { if (!event.target.closest('.menu')) closeMenus(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { closeMenus(); if (sheet.matches('.sheet--panel[open]')) sheet.close(); } });
  $('[data-search]').addEventListener('input', () => { open = null; drawItems(); });
  $('[data-search]').addEventListener('focus', (event) => event.target.select());
  // Return goes to the first match's price, or adds what was typed when nothing matches.
  $('[data-search]').addEventListener('keydown', (event) => { if (event.key !== 'Enter') return; event.preventDefault(); ($('.item button.line__amount') ?? $('.item .item__name button') ?? $('.add-found'))?.click(); });
  $('[data-back]').addEventListener('click', () => go(NOW));
  $$('[data-group-by]').forEach((button) => button.addEventListener('click', () => { group = button.dataset.groupBy; open = null; $$('[data-group-by]').forEach((other) => other.setAttribute('aria-pressed', String(other === button))); drawItems(); }));
  $$('[data-add]').forEach((button) => button.addEventListener('click', () => edit()));
  // The phone's sections take turns, as on Home and Spending: the shared script draws their names and any warning.
  let tabs; const warning = (text) => make(`<p class="status status--attention">${icon(ALERT)}${text}</p>`);
  function draw() { drawAnswer(); drawItems(); tabs?.refresh(); }
  draw();
  tabs = window.sectionTabs({ root: $('.home-grid'), label: 'Plan sections', panels: () => [
    { id: 'items', name: 'Items', el: $('.plan-list') },
    { id: 'coming', name: 'Coming up', el: $('.tasks'), status: () => $('[data-ahead] .status--attention') && warning('A month doesn’t fit') },
    { id: 'pay', name: 'Pay', el: $('.plan-pay'), status: () => $('[data-people] .status--item') && warning('Someone is over') },
  ] });
  if (params.get('open') === 'add') edit();
  if (params.get('find')) { $('[data-search]').value = params.get('find'); drawItems(); }
})();
