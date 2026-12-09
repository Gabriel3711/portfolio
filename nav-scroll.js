/* nav-scroll.js — collapses vertical nav into horizontal row after 250px scroll */
(function () {
  'use strict';

  const nav  = document.querySelector('.site-nav');
  // The brand logo is sized and positioned against the vertical stack — top edge
  // on the first square, bottom edge on the last. Once the nav collapses into a
  // row those edges no longer exist, so rather than find it somewhere else to
  // belong, it goes away with the layout it was measured from.
  const logo = document.querySelector('.brand-logo');
  // Its resting opacity is held in the markup, not here, and read back rather
  // than hard-coded: this file hides and re-shows it, and re-showing has to
  // return it to whatever the design says it sits at — not to 1.
  const LOGO_OPACITY = logo ? (logo.style.opacity || '1') : '1';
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

  // Phones show the labels all the time (cursor.js), and in the folded row
  // they sit centred above the squares, which at the desktop spacing crowd
  // together and push "Contact" off the screen. So on touch screens the row
  // spreads across the screen instead: About's square dead centre, Work and
  // Contact evenly either side of it, as far out as Contact's label can go
  // while staying EDGE px clear of the right edge.
  const TOUCH = !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);
  const EDGE = 16;
  const PHONE_MAX = 767;
  const LABEL_GAP = 24;
  function spreadOffsets() {
    const W = document.documentElement.clientWidth;
    if (!TOUCH) return [-H_STEP * 2, -H_STEP, 0];
    const labHalf = i => {
      const l = items[i].querySelector('.site-nav__label');
      return l ? l.offsetWidth / 2 : 0;
    };
    // Touch screens wider than a phone (iPad): keep the compact row in the
    // corner, but open the spacing just enough that the always-on labels
    // don't run together: About and Contact's labels LABEL_GAP px apart,
    // and Work spaced the same so the squares stay even.
    if (W > PHONE_MAX) {
      const step = Math.max(H_STEP, labHalf(1) + labHalf(2) + LABEL_GAP);
      return [-step * 2, -step, 0];
    }
    const half = 21.034 / 2;
    // The squares' resting column: the nav's right edge, less half a square
    // (item transforms don't move the nav's own box).
    const x0 = nav.getBoundingClientRect().right - half;
    const d = Math.max(H_STEP, W / 2 - (labHalf(2) || half) - EDGE);
    return [W / 2 - d - x0, W / 2 - x0, W / 2 + d - x0];
  }

  function enableTransitions() {
    items.forEach(i => { i.style.transition = `transform ${DUR} ${EASE}`; });
    if (logo) logo.style.transition = `opacity ${DUR} ${EASE}`;
  }
  function disableTransitions() {
    items.forEach(i => { i.style.transition = 'none'; });
    if (logo) logo.style.transition = 'none';
  }

  function setHorizontal(animate) {
    // Add class first — makes labels absolute-positioned (below squares).
    // min-height: 20px in CSS keeps item layout height identical to vertical mode,
    // so V_STEP stays 27.33px and the class toggle causes no layout jump.
    nav.classList.add('site-nav--horizontal');
    nav.classList.remove('site-nav--bare');

    if (!animate) disableTransitions();
    else          enableTransitions();

    const dx = spreadOffsets();
    // Work  (0): slide LEFT by 2 horizontal slots; stays at same Y
    items[0].style.transform = `translateX(${dx[0]}px)`;
    // About (1): slide LEFT by 1 slot + UP by 1 vertical slot
    items[1].style.transform = `translateX(${dx[1]}px) translateY(${-V_STEP}px)`;
    // Contact (2): stay at right edge + slide UP by 2 vertical slots
    items[2].style.transform = `translateX(${dx[2]}px) translateY(${-V_STEP * 2}px)`;
    // pointer-events too, not just opacity: a fully transparent link is still a
    // link, and this one sits at z-index 300 over the top-left of every page.
    if (logo) { logo.style.opacity = '0'; logo.style.pointerEvents = 'none'; }

    horizontal = true;
  }

  function setVertical(animate) {
    // Remove class immediately — since item heights are identical in both modes
    // (thanks to min-height: 20px), this causes no visual jump.
    nav.classList.remove('site-nav--horizontal');
    if (ROW_ONLY) nav.classList.add('site-nav--bare');

    if (!animate) disableTransitions();
    else          enableTransitions();

    items.forEach(i => { i.style.transform = ''; });
    if (logo) { logo.style.opacity = LOGO_OPACITY; logo.style.pointerEvents = ''; }
    horizontal = false;
  }

  // Case studies on phones run the other way round. The always-on labels
  // beside the vertical menu would sit over the page title, so at the top
  // of the page the menu is the labelled row; as soon as the visitor starts
  // scrolling down (past ROW_TOP px) it folds back into the vertical squares,
  // with no labels (.site-nav--bare). Back at the top, the row returns.
  // (The homepage, iPads and desktop still fold into the row on scroll.)
  const ROW_ONLY = TOUCH && document.documentElement.clientWidth <= PHONE_MAX &&
                   !!document.querySelector('.case-hero');
  const ROW_TOP = 10;
  if (ROW_ONLY && !document.getElementById('nav-bare-css')) {
    const css = document.createElement('style');
    css.id = 'nav-bare-css';
    css.textContent = '.site-nav--bare .site-nav__label { opacity: 0 !important; }';
    document.head.appendChild(css);
  }
  const wantRow = () => ROW_ONLY ? window.scrollY <= ROW_TOP : window.scrollY > THRESHOLD;

  // ── Initialise without animation if page loads mid-scroll ──────
  if (ROW_ONLY && !wantRow()) nav.classList.add('site-nav--bare');
  if (wantRow()) {
    disableTransitions();
    setHorizontal(false);   // already hides the logo — no second assignment needed
    requestAnimationFrame(enableTransitions);
  } else {
    enableTransitions();
  }

  // A phone turning sideways changes the width: re-spread the folded row.
  // Width only: iOS also fires resize as Safari's toolbar shrinks on scroll.
  let lastW = document.documentElement.clientWidth;
  if (TOUCH) window.addEventListener('resize', () => {
    const w = document.documentElement.clientWidth;
    if (w === lastW) return;
    lastW = w;
    if (horizontal) { setHorizontal(false); requestAnimationFrame(enableTransitions); }
  });

  // ── Scroll listener ────────────────────────────────────────────
  window.addEventListener('scroll', () => {
    const past = wantRow();
    if      (past && !horizontal) setHorizontal(true);
    else if (!past && horizontal) setVertical(true);
  }, { passive: true });
})();
