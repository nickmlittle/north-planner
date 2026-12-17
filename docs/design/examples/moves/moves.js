/* global document */
// Moves: Sent it and Undo tick a step in place, and a step's rows open under it. Copy is payday.js's.
(() => {
  const all = document.querySelector('.moves-all .button');
  const steps = [...document.querySelectorAll('[data-step]')];
  const announcer = document.querySelector('[data-announcer]');
  const count = () => {
    const left = steps.filter((step) => step.classList.contains('step--todo')).length;
    all.textContent = !left ? 'Done' : left === 1 ? 'Sent the last one' : left === steps.length ? `Sent all ${left}` : `Sent the other ${left}`;
  };
  steps.forEach((step) => {
    const text = step.querySelector('.step__text').textContent;
    const turn = (from, to, focus, says) => { step.classList.replace(from, to); count(); step.querySelector(focus).focus(); announcer.textContent = `${text}: ${says}`; };
    step.querySelector('[data-sent]').addEventListener('click', () => turn('step--todo', 'step--done', '[data-undo]', 'done'));
    step.querySelector('[data-undo]').addEventListener('click', () => turn('step--done', 'step--todo', '[data-sent]', 'back to do. No money was moved.'));
    const covers = step.querySelector('.step__covers[aria-controls]');
    covers?.addEventListener('click', () => {
      const open = covers.getAttribute('aria-expanded') !== 'true';
      covers.setAttribute('aria-expanded', String(open));
      document.getElementById(covers.getAttribute('aria-controls')).hidden = !open;
    });
  });
})();
