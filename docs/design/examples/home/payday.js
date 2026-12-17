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

  // Steps: progress is also the toggle that shows done steps. Sent it ticks a step and Undo removes the tick; neither
  // moves money. A step ticked while the list is folded stays in view, with its Undo, until the list is folded again.
  document.querySelectorAll('.steps-toggle[aria-controls]').forEach((toggle) => {
    const list = document.getElementById(toggle.getAttribute('aria-controls'));
    const label = toggle.querySelector('.steps-toggle__label');
    if (!list || !label) return;
    const steps = [...list.querySelectorAll('[data-step]')];
    const key = `north:steps-open:${location.pathname}#${list.id}`;
    const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';
    // A receipt, once the month is funded, keeps its own label and no tick: the outcome above is the card's only check.
    const count = () => {
      if (toggle.hasAttribute('data-receipt')) return;
      const done = steps.filter((step) => step.classList.contains('step--done')).length;
      const all = done === steps.length;
      label.textContent = all ? `All ${steps.length} moves done` : `${done} of ${steps.length} done`;
      toggle.toggleAttribute('data-all-done', all);
    };
    // A step someone else made, such as the joint pot moves, folds with yours but isn't counted or undone here.
    const theirs = [...list.querySelectorAll('.step--done:not([data-step])')];
    const fold = (open) => {
      steps.forEach((step) => { step.hidden = !open && step.classList.contains('step--done'); });
      theirs.forEach((step) => { step.hidden = !open; });
      toggle.setAttribute('aria-expanded', String(open));
    };
    count();
    fold(recall(key) === 'open');
    toggle.addEventListener('click', () => {
      const open = !isOpen();
      fold(open);
      remember(key, open ? 'open' : 'closed');
    });
    const text = (step) => step.querySelector('.step__text').textContent;
    steps.forEach((step) => {
      step.querySelector('[data-sent]')?.addEventListener('click', () => {
        step.classList.replace('step--todo', 'step--done');
        count();
        step.querySelector('[data-undo]').focus();
        announce(`${text(step)}: done`);
      });
      step.querySelector('[data-undo]')?.addEventListener('click', () => {
        step.classList.replace('step--done', 'step--todo');
        count();
        step.querySelector('[data-sent]').focus();
        announce(`${text(step)}: back to do. No money was moved.`);
      });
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
  // Not yet: Home returns to its usual order and the prompt becomes the first task in Things to do.
  // The move is said once, where it lands: focus goes to that task and a polite status says where the prompt went.
  document.querySelectorAll('[data-not-yet]').forEach((button) => {
    button.addEventListener('click', () => { remember('north:not-yet', 'moved'); location.href = button.dataset.notYet; });
  });
  const moved = document.querySelector('[data-moved-task]');
  if (moved && recall('north:not-yet') === 'moved') {
    remember('north:not-yet', '');
    moved.focus();
    announce('Moved to Things to do');
  }
})();
