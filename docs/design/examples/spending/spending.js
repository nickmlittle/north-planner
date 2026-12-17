/* global document */
// Spending: a pot or a search narrows the list in place, a row opens under itself, and headings open what they name.
// Opening a row only shows its form: placing it is Sort's, so nothing here changes a figure.
(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const rows = $$('.ledger .txn');
  const figure = $('[data-figure]'), all = figure.textContent, search = $('[data-search]'), on = $('[data-on]');
  const pots = $$('[data-filter]');
  const money = (pence) => `${pence < 0 ? '−' : ''}£${(Math.abs(pence) / 100).toFixed(2)}`;
  // A split row counts only the part that went to the chosen pot, so the total is what that pot spent.
  const shares = (row) => Object.fromEntries(row.dataset.pots.split(' ').map((part) => part.split(':')).map(([pot, pence]) => [pot, Number(pence)]));
  let pot = null;

  const show = () => {
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let count = 0, total = 0;
    rows.forEach((row) => {
      const parts = shares(row);
      const match = (!pot || pot in parts) && words.every((word) => row.textContent.toLowerCase().includes(word.replace(/^£/, '')));
      row.hidden = !match;
      if (match) { count += 1; total += pot ? parts[pot] : Object.values(parts).reduce((sum, pence) => sum + pence, 0); }
    });
    figure.textContent = pot || words.length ? `${count} ${count === 1 ? 'transaction' : 'transactions'} · ${money(total)}` : all;
    $('.ledger').hidden = !count;
    $('.nothing').hidden = !!count;
    pots.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.filter === pot)));
    on.hidden = !pot;
    if (pot) $('span', on).textContent = pots.find((button) => button.dataset.filter === pot).dataset.name;
  };
  const toggle = (button) => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    return open;
  };
  const fold = $('[data-pots-fold]');
  const body = $('.pots-body');
  fold.addEventListener('click', () => body.classList.toggle('is-open', toggle(fold)));
  pots.forEach((button) => button.addEventListener('click', () => {
    pot = pot === button.dataset.filter ? null : button.dataset.filter;
    show();
    // On the phone the list is under the pots, so choosing one folds them and leaves the list in view.
    if (pot && fold.offsetParent) { body.classList.remove('is-open'); fold.setAttribute('aria-expanded', 'false'); on.focus(); }
  }));
  on.addEventListener('click', () => { pot = null; show(); search.focus(); });
  search.addEventListener('input', show);

  $$('[data-opens]').forEach((button) => button.addEventListener('click', () => { $(`#${button.dataset.opens}`).hidden = !toggle(button); }));

  const close = (row) => { $('.sort-panel', row)?.remove(); row.classList.remove('txn--open'); };
  rows.forEach((row) => $('.txn__name button', row).addEventListener('click', () => {
    if (row.classList.contains('txn--open')) return;
    rows.forEach(close);
    const panel = $('#row-panel').content.cloneNode(true);
    const now = $('.txn__pot', row).textContent.trim();
    const options = $$('.pot-options--likely .pot-option', panel);
    const names = [...new Set([...now.startsWith('To sort') || now.startsWith('Split') ? [] : [now], 'Groceries', 'Household', 'Eating out · Joint', 'Treats · Yours'])].slice(0, 4);
    options.forEach((option, index) => { $('span', option).textContent = names[index]; $('input', option).checked = names[index] === now; });
    const place = $('.button--primary', panel);
    $('.sort-panel', panel).addEventListener('change', (event) => {
      const chosen = $('span', event.target.parentElement).textContent;
      place.disabled = chosen === now;
      place.textContent = `Place in ${chosen}`;
    });
    place.textContent = names.includes(now) ? `Place in ${now}` : 'Place in a pot';
    const done = (event) => { event.preventDefault(); close(row); $('.txn__name button', row).focus(); };
    $('.sort-panel', panel).addEventListener('submit', done);
    $('.sort-panel', panel).addEventListener('keydown', (event) => { if (event.key === 'Escape') done(event); });
    $('[data-cancel]', panel).addEventListener('click', done);
    row.classList.add('txn--open');
    row.append(panel);
    ($('input:checked', row) ?? $('input', row)).focus();
  }));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') $$('.menu [aria-expanded="true"]').forEach((button) => button.click()); });
})();
