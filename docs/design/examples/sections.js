/* global document, history, matchMedia, MutationObserver, ResizeObserver, scrollTo, scrollY, addEventListener, window */
// Section tabs. Below 768px a page with two or more sections shows one at a time: a row of their names sits under the
// pinned title row, and choosing a name shows that section in place of the others. A name carries its section's status
// icon when it needs attention or isn't up to date, so a switch never hides a status. From 768px the page is unchanged.
// ARIA tabs: ← → move and select, Home and End jump to the ends, Tab goes into the section. The choice lives in history
// state, not the link, so Back returns to the same section and every existing link keeps its meaning.
{
  // The phone's page layout (.phone-layout): the date and what the figures rest on leave the pinned title row for the
  // page, and anything marked data-phone-in="selector" joins what it names. A wider screen puts them all back.
  const page = document.querySelector('.phone-layout'), phone = matchMedia('(max-width: 767px)')
  if (page) {
    const head = page.querySelector('.page-head'), date = document.createElement('div')
    date.className = 'phone-date'
    const moves = [...[...head.querySelectorAll('.date, .date ~ .supporting')].map(node => [node, date]),
      ...[...page.querySelectorAll('[data-phone-in]')].map(node => [node, page.querySelector(node.dataset.phoneIn)])]
      .map(([node, to]) => { const place = document.createComment(''); node.before(place); return { node, to, place } })
    const arrange = () => {
      if (phone.matches) head.after(date)
      for (const { node, to, place } of moves) { if (phone.matches) to.append(node); else place.after(node) }
      if (!phone.matches) date.remove()
    }
    arrange()
    phone.addEventListener('change', arrange)
    const pin = () => document.documentElement.style.setProperty('--pinned', (phone.matches ? head.offsetHeight : 0) + 'px')
    new ResizeObserver(pin).observe(head)
    pin()
  }
}

window.sectionTabs = function sectionTabs({ root, label, panels, onShow = () => {} }) {
  const phone = matchMedia('(max-width: 767px)')
  let current = history.state?.section ?? null
  let observer

  const pinned = () => document.querySelector('.page-head')?.offsetHeight ?? 0
  const setPinned = () => document.documentElement.style.setProperty('--pinned', (phone.matches ? pinned() : 0) + 'px')

  function statusOf(panel) {
    const mark = panel.status?.()
    if (!mark) return null
    const kind = mark.classList.contains('status--attention') ? 'attention' : mark.classList.contains('status--incomplete') ? 'incomplete' : ''
    return { kind, text: mark.textContent.trim(), icon: mark.querySelector('svg')?.outerHTML ?? '' }
  }

  function apply() {
    observer?.disconnect()
    const list = panels().filter(panel => panel.el)
    let bar = root.querySelector(':scope > .section-tabs')
    const tabbed = phone.matches && list.length > 1
    root.classList.toggle('has-section-tabs', tabbed)
    if (!tabbed) {
      bar?.remove()
      for (const panel of list) { panel.el.hidden = false; for (const name of ['role', 'aria-labelledby', 'tabindex']) panel.el.removeAttribute(name) }
      observe()
      return
    }
    if (!list.some(panel => panel.id === current)) current = list[0].id
    const focused = document.activeElement?.closest?.('.section-tab')?.dataset.section
    if (!bar) {
      bar = document.createElement('div')
      bar.className = 'section-tabs'
      bar.setAttribute('role', 'tablist')
      bar.setAttribute('aria-label', label)
      root.prepend(bar)
    }
    bar.innerHTML = list.map(panel => {
      const status = statusOf(panel), selected = panel.id === current
      const mark = status && status.kind ? `<span class="section-tab__status status--${status.kind}">${status.icon}</span>` : ''
      return `<button type="button" role="tab" class="section-tab" id="tab-${panel.id}" data-section="${panel.id}" aria-controls="panel-${panel.id}" aria-selected="${selected}" tabindex="${selected ? 0 : -1}"${status ? ` aria-label="${panel.name}, ${status.text}"` : ''}>${panel.name}${mark}</button>`
    }).join('')
    for (const panel of list) {
      panel.el.id ||= `panel-${panel.id}`
      if (panel.el.id !== `panel-${panel.id}`) bar.querySelector(`[data-section="${panel.id}"]`).setAttribute('aria-controls', panel.el.id)
      panel.el.setAttribute('role', 'tabpanel')
      panel.el.setAttribute('aria-labelledby', `tab-${panel.id}`)
      // Focusable, so Tab reaches a section that starts with words rather than a control.
      panel.el.tabIndex = 0
      panel.el.hidden = panel.id !== current
    }
    if (focused) bar.querySelector(`[data-section="${focused}"]`)?.focus()
    observe()
  }

  function select(id, { focus = false } = {}) {
    const bar = root.querySelector(':scope > .section-tabs')
    // A stuck row stays where it is, and the new section starts under it.
    const stuck = bar && bar.getBoundingClientRect().top <= pinned() + 1 && scrollY > 0
    let natural = 0
    if (stuck) { bar.style.position = 'static'; natural = bar.getBoundingClientRect().top + scrollY; bar.style.position = '' }
    current = id
    history.replaceState({ ...history.state, section: id }, '')
    apply()
    if (stuck) scrollTo(0, Math.min(scrollY, natural - pinned()))
    if (focus) root.querySelector(`.section-tab[data-section="${id}"]`)?.focus()
    onShow(id)
  }

  root.addEventListener('click', event => {
    const tab = event.target.closest('.section-tab')
    if (tab) select(tab.dataset.section)
  })
  root.addEventListener('keydown', event => {
    const tab = event.target.closest('.section-tab')
    if (!tab) return
    const ids = [...tab.parentElement.children].map(button => button.dataset.section), at = ids.indexOf(tab.dataset.section)
    const next = { ArrowRight: ids[(at + 1) % ids.length], ArrowLeft: ids[(at + ids.length - 1) % ids.length], Home: ids[0], End: ids.at(-1) }[event.key]
    if (!next) return
    event.preventDefault()
    select(next, { focus: true })
  })

  function observe() {
    observer ||= new MutationObserver(apply)
    observer.observe(root, { childList: true })
  }
  phone.addEventListener('change', () => { setPinned(); apply(); onShow(current) })
  addEventListener('resize', setPinned)
  setPinned()
  apply()
  onShow(current)
  return { select, refresh: apply }
}
