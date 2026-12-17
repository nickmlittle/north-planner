/* global document, location, navigator, sessionStorage, setTimeout */
// Shared behaviour for the payday examples. Markup opts in with data attributes; nothing here holds figures.
(() => {
  const announcer = document.querySelector('[data-announcer]');
  const announce = (text) => {
    if (!announcer) return;
    announcer.textContent = '';
    // Set after a tick so a repeated message is announced again.
    setTimeout(() => { announcer.textContent = text; }, 50);
  };

  // The open state lasts for the session, so switching to a banking app and back doesn't fold the list again.
  const remember = (key, value) => { try { sessionStorage.setItem(key, value); } catch { /* Private mode: forget. */ } };
  const recall = (key) => { try { return sessionStorage.getItem(key); } catch { return null; } };

  // Steps toggle: shows the folded done steps in place. A toggle named by what it holds keeps its label; one named by
  // its action swaps to data-open-label when open.
  document.querySelectorAll('.steps-toggle[aria-controls]').forEach((toggle) => {
    const list = document.getElementById(toggle.getAttribute('aria-controls'));
    const label = toggle.querySelector('.steps-toggle__label');
    if (!list) return;
    const closedLabel = label?.textContent;
    const key = `north:steps-open:${location.pathname}#${list.id}`;
    const set = (open) => {
      list.querySelectorAll('[data-fold]').forEach((step) => { step.hidden = !open; });
      toggle.setAttribute('aria-expanded', String(open));
      if (label && toggle.dataset.openLabel) label.textContent = open ? toggle.dataset.openLabel : closedLabel;
    };
    set(recall(key) === 'open');
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      set(open);
      remember(key, open ? 'open' : 'closed');
    });
  });

  // Copy: puts the bare figure on the clipboard. The button keeps its label, so its name never changes; the result
  // shows beside it until the next copy, so it's still there after a trip to the banking app, and is announced once.
  // If the browser refuses, it says so rather than claiming a copy, so an old figure is never pasted.
  const check = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3L13 4.5"/></svg>';
  const states = document.querySelectorAll('[data-copy-state]');
  document.querySelectorAll('[data-copy]').forEach((button) => {
    const state = button.parentElement.querySelector('[data-copy-state]');
    button.addEventListener('click', async () => {
      let copied = false;
      try {
        await navigator.clipboard.writeText(button.dataset.copy);
        copied = true;
      } catch { /* No clipboard access: report it below. */ }
      states.forEach((other) => { other.innerHTML = ''; });
      if (state) state.innerHTML = copied ? `${check}Copied` : 'Couldn’t copy';
      announce(copied ? button.dataset.copied : button.dataset.copyFailed);
    });
  });
})();
