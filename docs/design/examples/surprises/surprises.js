/* global document, location, URLSearchParams */
// Surprises: ?state= picks what the page shows and who is looking. Nothing here changes a figure.
(() => {
  const state = new URLSearchParams(location.search).get('state') ?? 'off';
  const ben = state.startsWith('ben');
  const entering = state.startsWith('upload') || state.startsWith('manual');
  const tags = new Set([state, ben ? 'ben' : 'ada', state === 'ben-waiting' ? 'sort' : 'record', entering ? 'before' : 'gift']);
  document.querySelectorAll('[data-when]').forEach((node) => { node.hidden = !node.dataset.when.split(' ').some((tag) => tags.has(tag)); });

  const sheet = document.querySelector(`dialog[data-open~="${state}"]`);
  if (!sheet) return;
  // Every sheet is over the page: a purchase's panel at the screen's edge, Upload and Add a transaction in the middle.
  sheet.showModal();
  sheet.querySelector('h2').focus();
})();
