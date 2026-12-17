/* global document, location, URLSearchParams */
// Payday: shows the state the link asks for, ticks a move in place and opens the folds. Copy is Home's payday.js's.
// The amount to send next is copied for you, on opening the page and after each Sent it, as it is today.
(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = new URLSearchParams(location.search).get('state') ?? 'mine';
  $$('[data-when]').forEach((node) => { node.hidden = !node.dataset.when.split(' ').includes(state); });
  const tick = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3L13 4.5"/></svg>';
  const mine = $$('[data-count]').map((count) => count.closest('.pay-row')).find((row) => !row.hidden);
  const copyNext = () => {
    const next = mine && $$('.step--todo', mine)[0];
    $$('[data-copy-state]').forEach((node) => { node.innerHTML = ''; });
    if (next) $('[data-copy-state]', next).innerHTML = `${tick}Copied`;
  };
  const count = () => { if (mine) { const all = $$('[data-step]', mine); $('[data-count]', mine).textContent = `${all.filter((step) => step.classList.contains('step--done')).length} of ${all.length} done`; } };
  $$('[data-step]').forEach((step) => {
    const turn = (from, to, focus) => { step.classList.replace(from, to); count(); $(focus, step).focus(); };
    $('[data-sent]', step).addEventListener('click', () => { turn('step--todo', 'step--done', '[data-undo]'); if (mine?.contains(step)) copyNext(); });
    $('[data-undo]', step).addEventListener('click', () => turn('step--done', 'step--todo', '[data-sent]'));
  });
  if (state !== 'waiting') copyNext();
  $$('[data-fold], [data-opens]').forEach((button) => button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    document.getElementById(button.getAttribute('aria-controls') ?? button.dataset.opens).hidden = !open;
  }));
  if (new URLSearchParams(location.search).get('open') === 'changes') $('[data-fold]').click();
})();
