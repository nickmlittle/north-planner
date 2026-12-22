/* global document, Event, location, setTimeout, URLSearchParams, window */
// Plan: groups fold, the list is regrouped, searched and filtered in place, an amount changes under its row, and the sheets
// open. Saving only closes what was open, so no figure on the page changes. Links: ?group=destination, ?month=over|carried|empty
// and ?open=edit|add|other|yearly|income|pay|filter|changes|remove|months|quick.
(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const params = new URLSearchParams(location.search);
  const money = (pence) => `£${(Math.abs(pence) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 })}`;
  const spare = (pence) => `${money(pence)} ${pence < 0 ? 'over' : 'to spare'}`;
  const state = params.get('month');
  const page = $('.page');
  page.dataset.month = state ?? 'fits';
  $$('[data-when]').forEach((node) => { node.hidden = !node.dataset.when.split(' ').includes(page.dataset.month); });
  const balance = state === 'over' ? -9824 : 154176;

  // Groups. A phone opens with them folded; a wide screen with them open.
  const toggles = $$('.group-toggle');
  const fold = (toggle, open) => { toggle.setAttribute('aria-expanded', String(open)); $(`#${toggle.getAttribute('aria-controls')}`).hidden = !open; };
  const wide = document.documentElement.clientWidth >= 768;
  toggles.forEach((toggle) => { fold(toggle, wide); toggle.addEventListener('click', () => { fold(toggle, toggle.getAttribute('aria-expanded') !== 'true'); foldAllWords(); }); });
  const visible = () => toggles.filter((toggle) => toggle.closest('.items').hidden === false && !toggle.closest('[data-group]').hidden);
  const foldAllWords = () => $$('[data-fold-all]').forEach((button) => { button.textContent = visible().some((toggle) => toggle.getAttribute('aria-expanded') === 'true') ? 'Collapse all' : 'Expand all'; });
  $$('[data-fold-all]').forEach((button) => button.addEventListener('click', () => { const open = !visible().some((toggle) => toggle.getAttribute('aria-expanded') === 'true'); visible().forEach((toggle) => fold(toggle, open)); foldAllWords(); button.closest('dialog')?.close(); }));

  const regroup = (value) => {
    $$('[data-group-by]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.groupBy === value)));
    $$('.items').forEach((list) => { list.hidden = list.dataset.by !== value; });
    narrow();
  };
  $$('[data-group-by]').forEach((button) => button.addEventListener('click', () => regroup(button.dataset.groupBy)));

  // Search, owner and category narrow the list; the heading counts what's showing.
  const search = $('[data-search]'), owner = $('select[data-owner]'), category = $('select[data-category]');
  function narrow() {
    const list = $$('.items').find((row) => !row.hidden) ?? $('.items');
    const words = search.value.trim().toLowerCase();
    let count = 0, total = 0;
    $$('.item', list).forEach((row) => {
      const match = (!words || row.dataset.find.includes(words)) && (owner.value === 'All' || row.dataset.owner === owner.value) && (category.value === 'All' || row.dataset.category === category.value);
      row.hidden = !match;
      if (match) { count += 1; total += Number(row.dataset.pence); }
    });
    $$('.subgroup', list).forEach((row) => { let next = row.nextElementSibling; let any = false; while (next && !next.matches('.subgroup')) { any ||= !next.hidden; next = next.nextElementSibling; } row.hidden = !any; });
    $$('[data-group]', list).forEach((group) => { group.hidden = !$$('.item', group).some((row) => !row.hidden); if (words && !group.hidden) fold($('.group-toggle', group), true); });
    $('[data-count]').textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
    $('[data-total]').textContent = `${money(total)} a month`;
    $('.plan-list')?.classList.toggle('is-narrowed', !!words || owner.value !== 'All' || category.value !== 'All');
    list.classList.toggle('is-empty', !count);
    list.style.display = count ? '' : 'none';
    $('[data-none]').hidden = !!count;
    const on = [[owner, owner.value === 'Joint' ? 'Joint accounts' : `${owner.value}’s accounts`], [category, category.value]].filter(([field]) => field.value !== 'All');
    $('[data-chips]').hidden = !on.length;
    $('[data-chips]').replaceChildren(...on.map(([field, text]) => { const chip = $('#chip').content.firstElementChild.cloneNode(true); $('span', chip).textContent = text; chip.addEventListener('click', () => { field.value = 'All'; narrow(); }); return chip; }));
    $('[data-filter-words]').textContent = on.length ? `Filter · ${on.length}` : 'Filter';
    foldAllWords();
  }
  search.addEventListener('input', narrow);
  [owner, category].forEach((field) => field.addEventListener('change', narrow));
  $$('[data-clear]').forEach((button) => button.addEventListener('click', () => { search.value = ''; owner.value = 'All'; category.value = 'All'; narrow(); }));
  $$('[data-show-owner]').forEach((button) => button.addEventListener('click', () => { owner.value = button.dataset.showOwner; narrow(); window.planTabs?.select('items'); $('[data-count]').scrollIntoView({ block: 'center' }); }));

  // Menus and the month picker: one open at a time, closed by Escape or a click elsewhere.
  const opens = $$('[data-opens]');
  const closeMenus = (except) => opens.forEach((button) => { if (button === except) return; button.setAttribute('aria-expanded', 'false'); $(`#${button.dataset.opens}`).hidden = true; });
  opens.forEach((button) => button.addEventListener('click', () => { closeMenus(button); const open = button.getAttribute('aria-expanded') !== 'true'; button.setAttribute('aria-expanded', String(open)); $(`#${button.dataset.opens}`).hidden = !open; }));
  document.addEventListener('click', (event) => { if (!event.target.closest('.menu')) closeMenus(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { closeMenus(); $('.sheet--panel[open]')?.close(); } });

  // Sheets.
  // Beside the list, an editing sheet opens in the side panel and the page stays in use; anywhere else it's a modal.
  const panel = $('.tasks');
  const show = (name) => {
    closeMenus();
    const sheet = $(`#sheet-${name}`), beside = sheet.classList.contains('sheet--edge') && document.documentElement.clientWidth >= 1180 && !panel.hidden;
    if (sheet.open) return;
    if (beside) { $$('dialog[open]', panel).forEach((other) => other.close()); panel.append(sheet); }
    sheet.classList.toggle('sheet--panel', beside);
    if (beside) sheet.show(); else sheet.showModal();
    $('h2', sheet).focus({ preventScroll: true });
  };
  $$('dialog').forEach((sheet) => {
    sheet.addEventListener('click', (event) => { if (event.target === sheet || event.target.closest('[data-close]')) sheet.close(); });
    sheet.addEventListener('submit', (event) => { event.preventDefault(); sheet.close(); });
  });
  $$('[data-sheet]').forEach((button) => button.addEventListener('click', () => { const from = button.closest('dialog'); if (from) from.close(); show(button.dataset.sheet); }));

  // The item editor: one form, filled from the row it was opened from.
  const editor = $('#sheet-item'), field = (name) => $(`[name="${name}"]`, editor);
  const effect = () => {
    const pence = Math.round(Number(field('amount').value.replace(/[£,]/g, '')) * 100), yearly = field('every').value === 'Year';
    const monthly = yearly ? Math.round(pence / 12) : pence, was = Number(editor.dataset.was);
    $('[data-yearly]', editor).hidden = !yearly; $('[data-yearly]', editor).textContent = `${money(monthly)} a month`;
    $('[data-monthly-bill]', editor).hidden = yearly; $('[data-yearly-bill]', editor).hidden = !yearly;
    $('[data-effect]', editor).textContent = monthly === was || Number.isNaN(monthly) ? 'From January 2027 · no change to January' : `From January 2027 · ${spare(balance)} → ${spare(balance + was - monthly)}`;
  };
  editor.addEventListener('input', effect);
  $('[name="bill"]', editor).addEventListener('change', (event) => { $('[data-bill]', editor).hidden = !event.target.checked; });
  const other = (open) => { $('[data-other]', editor).hidden = !open; $('[data-other-toggle]', editor).setAttribute('aria-expanded', String(open)); };
  $('[data-other-toggle]', editor).addEventListener('click', (event) => other(event.currentTarget.getAttribute('aria-expanded') !== 'true'));
  $$('[data-keep]', editor).forEach((button) => button.addEventListener('click', () => other(false)));
  const edit = (row) => {
    const data = row?.dataset ?? { name: '', entry: '', freq: 'monthly', dest: '', category: 'Home', funding: 'Income ratio', split: '', pence: '0' };
    $('h2', editor).textContent = row ? 'Edit item' : 'Add item';
    $('.button--primary', editor).textContent = row ? 'Save item' : 'Add item';
    $$('[data-editing]', editor).forEach((node) => { node.hidden = !row; }); $$('[data-adding]', editor).forEach((node) => { node.hidden = !!row; });
    field('name').value = data.name; field('amount').value = data.entry ? (Number(data.entry) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 }) : '';
    field('every').value = data.freq === 'annually' ? 'Year' : 'Month'; field('category').value = data.category; field('funding').value = data.funding;
    $('[data-split]', editor).textContent = data.split || 'Ada — · Ben —';
    const options = $$('[name="dest"]', editor); options.forEach((option) => { option.checked = option.value === data.dest; });
    const extra = $('[data-extra]', editor), known = !data.dest || options.some((option) => option.checked);
    extra.hidden = known; if (!known) { $('span', extra).textContent = data.dest; $('input', extra).checked = true; }
    field('bill').checked = !!data.bill; $('[data-bill]', editor).hidden = !data.bill;
    editor.dataset.was = data.pence; other(false); effect(); show('item');
  };
  $$('.item__name button').forEach((button) => button.addEventListener('click', () => edit(button.closest('.item'))));
  $$('[data-add]').forEach((button) => button.addEventListener('click', () => edit()));

  // An amount, changed in place.
  const closeQuick = (focus) => { const row = $('.item--open'); if (!row) return; $('.quick', row).remove(); $('.money-field', row).remove(); const amount = $('.line__amount', row); amount.hidden = false; row.classList.remove('item--open'); if (focus) amount.focus(); };
  const quick = (button) => {
    closeQuick();
    const row = button.closest('.item'), parts = $('#quick').content.cloneNode(true), was = Number(row.dataset.pence);
    row.classList.add('item--open'); button.hidden = true; button.after($('.money-field', parts)); row.append($('.quick', parts));
    const input = $('input', row); input.value = (was / 100).toFixed(2); input.setAttribute('aria-label', `Monthly amount for ${row.dataset.name}`);
    const shares = row.dataset.people.split(':').map(Number), names = ['Ada', 'Ben'];
    const says = () => { const now = Math.round(Number(input.value) * 100) || 0, by = now - was; $('[data-effect]', row).textContent = !by ? 'From January' : `From January · ${spare(balance)} → ${spare(balance - by)} · ${shares.map((part, index) => was && part ? `${names[index]} ${by < 0 ? '−' : '+'}${money(Math.round(by * part / was))}` : '').filter(Boolean).join(' · ')}`; };
    says(); input.addEventListener('input', says); input.focus(); input.select();
    $('form', row).addEventListener('submit', (event) => { event.preventDefault(); closeQuick(true); });
    row.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeQuick(true); if (event.key === 'Enter' && event.target === input) closeQuick(true); });
    $('[data-cancel]', row).addEventListener('click', () => closeQuick(true));
    $('[data-editor]', row).addEventListener('click', () => { closeQuick(); edit(row); });
  };
  $$('button.line__amount').forEach((button) => button.addEventListener('click', () => quick(button)));

  // Where this link asks the page to start.
  regroup(params.get('group') === 'destination' ? 'destination' : 'category');
  const open = params.get('open'), row = (name) => $$('[data-by="category"] .item').find((item) => item.dataset.name === name);
  const openGroup = (item) => fold($('.group-toggle', item.closest('[data-group]')), true);
  if (open === 'edit') edit(row('Council tax'));
  if (open === 'yearly') edit(row('Home insurance'));
  if (open === 'add') edit();
  if (open === 'other') { edit(row('Council tax')); other(true); setTimeout(() => $('[data-other]', editor).scrollIntoView({ block: 'center' })); }
  if (open === 'quick') { const item = row('Household'); openGroup(item); quick($('button.line__amount', item)); const input = $('.item--open input'); input.value = '130'; input.dispatchEvent(new Event('input', { bubbles: true })); item.scrollIntoView({ block: 'center' }); }
  if (open === 'months') $('[data-opens="months"]').click();
  if (['income', 'pay', 'filter', 'changes', 'remove'].includes(open)) show(open);
})();
