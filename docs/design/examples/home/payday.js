/* global clearTimeout, document, location, navigator, sessionStorage, setTimeout, URLSearchParams */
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
  // Amount field: the line under it always says what confirming will do, and its messages replace that line in place.
  // Until the figure is edited, “From last month” says where the pre-fill came from; it goes at the first keystroke.
  // Errors (empty, not a number) show only on Confirm, which they stop; once shown they update as the figure is fixed.
  // Less than half or more than double last month is a warning that still allows Confirm. Below what you live on isn't a
  // mistake: the effect becomes a top-up from the pot. Confirm never goes on past a line you haven't seen: if the line
  // would change, it changes and waits for a second Confirm.
  // The figures come from the form's data attributes; the app works them out in the domain layer.
  const alert = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75"/><path d="M8 11.25h.01"/></svg>';
  const pounds = (n) => `£${n.toLocaleString('en-GB', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
  const safe = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  document.querySelectorAll('[data-amount-form]').forEach((form) => {
    const input = form.querySelector('input');
    const field = input.closest('.amount-field');
    const effect = document.getElementById(input.getAttribute('aria-describedby'));
    const liveOn = Number(form.dataset.liveOn);
    const last = Number(form.dataset.last);
    const pot = form.dataset.pot;
    const prefill = input.value;
    let checked = false;
    let edited = false;
    let shown = null;
    const read = () => {
      const text = input.value.trim().replace(/^£\s*/, '').replace(/\s/g, '');
      if (text === '' || /^0*(\.0*)?$/.test(text)) return { error: 'Enter the amount that came in, or choose Not yet' };
      // Name the letter rather than repeat the figure: in Onest a letter O looks like a zero, so “5,6OO” would read as 5,600.
      const letters = [...new Set(text.match(/[a-z]/gi) ?? [])];
      if (letters.length && letters.every((letter) => /o/i.test(letter))) return { error: 'Use numbers only: there’s a letter O where a zero should be' };
      if (letters.length) return { error: `Use numbers only: “${safe(letters[0])}” is a letter` };
      // Commas only where thousands are grouped, so 5,4 or 5,40,0 isn't read as a figure nobody meant.
      if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(text)) return { error: `Enter the amount in pounds, such as ${last}` };
      return { amount: Number(text.replace(/,/g, '')) };
    };
    const says = ({ amount }) => {
      const gap = Math.abs(amount - liveOn);
      // The figure to carry to the bank is bold. Ada makes the move, and the pot is her own setting, so the line says so.
      if (amount > liveOn) return `<strong>${pounds(gap)}</strong> above what you live on: you’ll move it to ${pot}`;
      if (amount < liveOn) return `<strong>${pounds(gap)}</strong> below what you live on: you’ll move it from ${pot}`;
      return `That’s what you live on, so there’s nothing to move`;
    };
    // What the line should say for the figure now in the field.
    const line = (result) => {
      if (result.error && checked) return ['error', `${alert}<span><span class="visually-hidden">Error: </span>${result.error}</span>`];
      // Before Confirm the same words are a hint in Moss.
      if (result.error) return ['hint', result.error];
      if (result.amount > last * 2) return ['warning', `${alert}<span>More than double last month’s ${pounds(last)}. If it’s right, ${says(result)}</span>`];
      if (result.amount < last / 2) return ['warning', `${alert}<span>Less than half of last month’s ${pounds(last)}. If it’s right, ${says(result)}</span>`];
      if (!edited) return ['', `<span class="pay-row__source">From last month · </span>${says(result)}`];
      return ['', says(result)];
    };
    const show = () => {
      const result = read();
      const invalid = Boolean(result.error) && checked;
      if (invalid) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      form.toggleAttribute('data-invalid', invalid);
      const [state, html] = line(result);
      effect.className = state ? `pay-row__note note pay-row__note--${state}` : 'pay-row__note note';
      effect.innerHTML = html;
      shown = html;
      return result;
    };
    // The pre-fill is a guess to replace, so the first tap selects it all. The whole field is the target, £ included.
    field.addEventListener('click', (event) => { if (event.target !== input) input.focus(); });
    input.addEventListener('focus', () => { if (!edited) setTimeout(() => input.select(), 0); });
    // Typing updates the line after a pause, so a screen reader hears the result once, not every keystroke. The source
    // goes at once, so the line never credits last month for a figure Ada typed.
    let pause;
    input.addEventListener('input', () => {
      edited = input.value !== prefill;
      effect.querySelector('.pay-row__source')?.remove();
      shown = null;
      clearTimeout(pause);
      pause = setTimeout(show, 400);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      clearTimeout(pause);
      checked = true;
      const result = read();
      const [, html] = line(result);
      if (result.error || html !== shown) {
        show();
        if (result.error) input.focus();
        return;
      }
      location.href = form.action;
    });
    show();
    // Review links: ?amount=… opens the page with that figure, as if typed and confirmed when it can't be.
    const asked = new URLSearchParams(location.search).get('amount');
    if (asked !== null) {
      input.value = asked;
      edited = asked !== prefill;
      checked = Boolean(read().error);
      show();
    }
  });

  const moved = document.querySelector('[data-moved-task]');
  if (moved && recall('north:not-yet') === 'moved') {
    remember('north:not-yet', '');
    moved.focus();
    announce('Moved to Things to do');
  }
})();
