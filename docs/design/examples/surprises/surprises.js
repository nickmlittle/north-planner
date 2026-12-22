/* global document, location, matchMedia, URLSearchParams */
// Surprises: ?state= picks what the page shows and who is looking. Nothing here changes a figure.
(() => {
  const state = new URLSearchParams(location.search).get('state') ?? 'off';
  const ben = state.startsWith('ben');
  const entering = state.startsWith('upload') || state.startsWith('manual');
  const tags = new Set([state, ben ? 'ben' : 'ada', state === 'ben-waiting' ? 'sort' : 'record', entering ? 'before' : 'gift']);
  document.querySelectorAll('[data-when]').forEach((node) => { node.hidden = !node.dataset.when.split(' ').some((tag) => tags.has(tag)); });

  const sheet = document.querySelector(`dialog[data-open~="${state}"]`);
  if (!sheet) return;
  // A purchase's panel takes the side panel's place where the page has one; otherwise it is a sheet over the page.
  const side = document.querySelector('.page:not([hidden]) .tasks');
  if (sheet.matches('.sheet--edge') && side && matchMedia('(min-width: 1180px)').matches) { side.append(sheet); sheet.classList.add('sheet--panel'); sheet.show(); } else sheet.showModal();
  sheet.querySelector('h2').focus();
})();
