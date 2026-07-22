/* nav-scroll.js — collapses vertical nav into horizontal row after 250px scroll */
(function () {
  'use strict';

  const nav      = document.querySelector('.site-nav');
  const logomark = document.querySelector('.logomark');
  const items = nav ? Array.from(nav.querySelectorAll('.site-nav__item')) : [];
  if (items.length < 3) return;

  // ── Measurements ────────────────────────────────────────────────
  // Vertical gap: 13.6505px (11.87px × 1.15). Top square stays fixed;
  // bottom two move up. Item height = 21.034px (square height), so:
  const V_STEP = 21.034 + 12.858771;  // 33.892771px — one vertical slot (item + gap)
  const H_GAP  = 83.2;               // Contact stays fixed, others move left
  const H_STEP = 21.034 + H_GAP;  // one horizontal slot

  const THRESHOLD = 250;
  const DUR  = '420ms';
  const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';

  let horizontal = false;

  function enableTransitions() {
    items.forEach(i => { i.style.transition = `transform ${DUR} ${EASE}`; });
    if (logomark) logomark.style.transition = `opacity ${DUR} ${EASE}`;
  }
  function disableTransitions() {
    items.forEach(i => { i.style.transition = 'none'; });
    if (logomark) logomark.style.transition = 'none';
  }

  function setHorizontal(animate) {
    // Add class first — makes labels absolute-positioned (below squares).
    // min-height: 20px in CSS keeps item layout height identical to vertical mode,
    // so V_STEP stays 27.33px and the class toggle causes no layout jump.
    nav.classList.add('site-nav--horizontal');

    if (!animate) disableTransitions();
    else          enableTransitions();

    // Work  (0): slide LEFT by 2 horizontal slots; stays at same Y
    items[0].style.transform = `translateX(${-H_STEP * 2}px)`;
    // About (1): slide LEFT by 1 slot + UP by 1 vertical slot
    items[1].style.transform = `translateX(${-H_STEP}px) translateY(${-V_STEP}px)`;
    // Contact (2): stay at right edge + slide UP by 2 vertical slots
    items[2].style.transform = `translateY(${-V_STEP * 2}px)`;
    if (logomark) logomark.style.opacity = '0';

    horizontal = true;
  }

  function setVertical(animate) {
    // Remove class immediately — since item heights are identical in both modes
    // (thanks to min-height: 20px), this causes no visual jump.
    nav.classList.remove('site-nav--horizontal');

    if (!animate) disableTransitions();
    else          enableTransitions();

    items.forEach(i => { i.style.transform = ''; });
    if (logomark) logomark.style.opacity = '1';
    horizontal = false;
  }

  // ── Initialise without animation if page loads mid-scroll ──────
  if (window.scrollY > THRESHOLD) {
    disableTransitions();
    setHorizontal(false);
    if (logomark) logomark.style.opacity = '0';
    requestAnimationFrame(enableTransitions);
  } else {
    enableTransitions();
  }

  // ── Scroll listener ────────────────────────────────────────────
  window.addEventListener('scroll', () => {
    const past = window.scrollY > THRESHOLD;
    if      (past && !horizontal) setHorizontal(true);
    else if (!past && horizontal) setVertical(true);
  }, { passive: true });
})();
