/* cursor.js — custom cursor */
(function () {
  'use strict';

  // Touch screens (phones, tablets without a mouse) have no cursor. Without
  // this, a tap's compatibility "mousemove" would park the arrow where the
  // finger touched and leave it frozen there, redrawn every frame. A tablet
  // with a trackpad or mouse attached reports hover/fine and keeps the cursor.
  if (window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches) {
    // Hover effects are mouse effects too. A phone treats a tap as a hover
    // and keeps it after the finger lifts, so a tapped menu square would stay
    // blurred and receded. Drop every :hover selector
    // from the page's own stylesheets (this script loads at the end of the
    // body, after all of them).
    var stripHover = function (list) {
      for (var i = list.length - 1; i >= 0; i--) {
        var r = list[i];
        if (r.cssRules && !r.selectorText) { stripHover(r.cssRules); continue; }
        if (!r.selectorText || r.selectorText.indexOf(':hover') < 0) continue;
        // Menu labels are the exception: with no hover to reveal them, they
        // show all the time, in exactly the place hover would have put them:
        // beside the squares in the vertical menu, above them once it folds
        // sideways.
        var keep = r.selectorText.split(',').map(function (s) {
          return (s.indexOf('site-nav__label') >= 0) ? s.replace(/:hover/g, '') : s;
        }).filter(function (s) { return s.indexOf(':hover') < 0; });
        if (keep.length) r.selectorText = keep.join(',');
        else (r.parentRule || r.parentStyleSheet).deleteRule(i);
      }
    };
    Array.prototype.forEach.call(document.styleSheets, function (sh) {
      try { stripHover(sh.cssRules); } catch (e) { /* other-origin sheet (fonts): no hover rules */ }
    });
    return;
  }

  // ── Hide native cursor ──────────────────────────────────────────
  const hideStyle = document.createElement('style');
  // Use a 1×1 transparent cursor image instead of `cursor: none`.
  // `none` occasionally lets the OS default cursor flicker through during
  // hover-state changes / repaints (e.g. entering the nav); a transparent
  // cursor asset gives the browser something valid+invisible to render, so
  // it never falls back to the system default.
  const BLANK = 'url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==") 0 0, none';
  hideStyle.textContent = '*, *::before, *::after { cursor: ' + BLANK + ' !important; }';
  document.head.appendChild(hideStyle);

  // ── Canvas ──────────────────────────────────────────────────────
  const el = document.createElement('canvas');
  el.style.cssText = 'position:fixed;top:0;left:0;pointer-events:none;z-index:2147483647;';
  document.body.appendChild(el);
  const ctx = el.getContext('2d');

  // ── Arrow dimensions ────────────────────────────────────────────
  const RETINA    = 4;
  const SHAFT_LEN = 0;
  const HEAD_W    = 17.159774;   // half-width — scaled 7.5% up from 14.4837, then 7% up from 15.5699775, then 3% up from 16.659975
  const HEAD_H    = 14.204508;   // base-to-apex distance — scaled 7.5% up from 11.98938, then 7% up from 12.8885835, then 3% up from 13.790784
  const PAD       = 6;

  // The arrow is drawn apex-at-origin, body running back along -y. Rotating that
  // about the origin swings the body from one side of the mouse point to the
  // other, so a scroll-direction flip moved the whole glyph HEAD_H down or up
  // the page even though the pointer hadn't moved. Shifting the draw origin half
  // the glyph's length puts the pivot at its mid-height instead: a flip now
  // turns the arrow inside its own vertical footprint, and the glyph as a whole
  // stays centred on the mouse point at every angle. That centring is also what
  // lets the backdrop disc in grid-bg.js sit equidistant around it.
  const PIVOT_Y   = HEAD_H / 2;

  // ── Nav square cursor dimensions ────────────────────────────────
  const NAV_CSS   = 34.034;         // cursor square on nav hover
  const NAV_REACH = NAV_CSS / 2;

  // ── Plus sign extent (for lightbox hover) ───────────────────────
  // Plus sits 5px below apex tip + HEAD_W (half arm) on the tip side
  const PLUS_REACH = 5 + HEAD_W * 2;

  const HALF   = Math.max(PLUS_REACH + PAD, NAV_REACH + PAD);
  const CSS_SZ = Math.ceil(HALF * 2);
  const PX_SZ  = CSS_SZ * RETINA;

  // ── Mouse ───────────────────────────────────────────────────────
  let mx = -300, my = -300;
  window.addEventListener('mousemove', e => { mx = e.clientX; my = e.clientY; });

  // ── Contrast-aware cursor colour ────────────────────────────────
  // Mirrors nav-contrast.js: the arrow is dark (#5D5E56) by default, which
  // reads well over the site's near-white background but disappears over
  // dark image content. Sample whatever is rendered under the cursor tip
  // and, when the dark arrow would fail a WCAG-ish contrast check, swap it
  // to the light site-background colour instead.
  const CURSOR_DEFAULT_RGB = [0x5D, 0x5E, 0x56];   // #5D5E56
  const cursorBgVar = getComputedStyle(document.documentElement)
                        .getPropertyValue('--bg').trim();
  const CURSOR_ALT_HEX = cursorBgVar || '#FFFFFD';
  // 4.5, not 3.0: #5D5E56 is only mid-dark (relative luminance ~0.09), so even
  // against pure black it still scores 3.17 — a 3.0 gate would leave the arrow
  // dark on the darkest photos, which is the exact case this exists to fix.
  // The `cAlt > cDefault` guard below stops the higher gate from flipping the
  // arrow light on pale backgrounds where dark is still the better choice.
  const CURSOR_CONTRAST_MIN = 4.5;

  function hexToRgbC(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex);
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const CURSOR_ALT_RGB = hexToRgbC(CURSOR_ALT_HEX) || [255, 255, 253];

  function chanC(c) {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function luminanceC(rgb) {
    return 0.2126 * chanC(rgb[0]) + 0.7152 * chanC(rgb[1]) + 0.0722 * chanC(rgb[2]);
  }
  function contrastC(l1, l2) {
    const hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }
  function parseRgbC(str) {
    const m = /rgba?\(([^)]+)\)/.exec(str || '');
    if (!m) return null;
    const p = m[1].split(',').map(s => parseFloat(s));
    if (p.length >= 4 && p[3] === 0) return null;    // fully transparent
    return [p[0], p[1], p[2]];
  }

  const L_CURSOR_DEFAULT = luminanceC(CURSOR_DEFAULT_RGB);
  const L_CURSOR_ALT     = luminanceC(CURSOR_ALT_RGB);

  // Image pixel sampling — same downscaled/cached/object-fit-aware approach
  // as nav-contrast.js.
  let cursorImgCache = new WeakMap();
  function cursorImgData(img) {
    const cached = cursorImgCache.get(img);
    if (cached) return cached;
    const nw = img.naturalWidth, nh = img.naturalHeight;
    if (!nw || !nh) return null;
    const cap = 64, scale = Math.min(1, cap / Math.max(nw, nh));
    const cw = Math.max(1, Math.round(nw * scale));
    const ch = Math.max(1, Math.round(nh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const cctx = canvas.getContext('2d', { willReadFrequently: true });
    try {
      cctx.drawImage(img, 0, 0, cw, ch);
      cctx.getImageData(0, 0, 1, 1);
    } catch (e) {
      cursorImgCache.set(img, false);
      return false;
    }
    const rec = { ctx: cctx, cw, ch, nw, nh };
    cursorImgCache.set(img, rec);
    return rec;
  }
  function sampleImageC(img, x, y) {
    const rec = cursorImgData(img);
    if (!rec) return null;
    const r = img.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const fit = getComputedStyle(img).objectFit || 'fill';
    const px = x - r.left, py = y - r.top;
    let u, v;
    if (fit === 'cover' || fit === 'contain') {
      const s = (fit === 'cover')
        ? Math.max(r.width / rec.nw, r.height / rec.nh)
        : Math.min(r.width / rec.nw, r.height / rec.nh);
      const dw = rec.nw * s, dh = rec.nh * s;
      const ox = (r.width - dw) / 2, oy = (r.height - dh) / 2;
      u = (px - ox) / dw; v = (py - oy) / dh;
    } else {
      u = px / r.width; v = py / r.height;
    }
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    const cx2 = Math.min(rec.cw - 1, Math.max(0, Math.round(u * (rec.cw - 1))));
    const cy2 = Math.min(rec.ch - 1, Math.max(0, Math.round(v * (rec.ch - 1))));
    try {
      const d = rec.ctx.getImageData(cx2, cy2, 1, 1).data;
      if (d[3] === 0) return null;
      return [d[0], d[1], d[2]];
    } catch (e) { return null; }
  }
  function cursorBgColorAt(x, y) {
    const stack = document.elementsFromPoint(x, y);
    for (let i = 0; i < stack.length; i++) {
      const target = stack[i];
      if (target === el) continue;               // ignore the cursor canvas itself
      // Work-tile logos are brand marks, often dark ink on a transparent PNG,
      // sitting on the tile's own near-white fill. Per-pixel sampling would
      // read the ink itself as "dark background" and flip the arrow light
      // right over the logo, then flip it back a pixel later — the tile as a
      // whole is light, so skip straight past its contents to that fill
      // rather than judging contrast against the logo art.
      if (target.closest && target.closest('.work-tile')) continue;
      if (target.tagName === 'IMG') {
        const s = sampleImageC(target, x, y);
        if (s) return s;
        continue;
      }
      // Images with pointer-events:none (carousel screens, which shouldn't be
      // draggable) never appear in elementsFromPoint, so the contrast check
      // used to look straight through them to the light page. Check this
      // element's own images (child or grandchild) under the point instead.
      // The components strip is skipped: its faded ends would read as dark,
      // and updateCursorContrast() handles it with its own rule.
      if (target.children && target.children.length && !target.closest('.ui-carousel')) {
        const imgs = target.querySelectorAll(':scope > img, :scope > * > img');
        let hit = null;
        for (let k = 0; k < imgs.length; k++) {
          const im = imgs[k];
          if (getComputedStyle(im).pointerEvents !== 'none') continue;
          const r = im.getBoundingClientRect();
          if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
            hit = sampleImageC(im, x, y);
            if (hit) break;
          }
        }
        if (hit) return hit;
      }
      const col = parseRgbC(getComputedStyle(target).backgroundColor);
      if (col) return col;
    }
    return CURSOR_ALT_RGB;
  }

  let arrowFillColor = '#5D5E56';

  // Nav-hover square cursor colour — matches the menu nav squares' own
  // colour (#585851) rather than their darker hover shade, so the cursor
  // reads as the same grey as the squares themselves. Still needs its own
  // contrast check against whatever's under the cursor.
  const NAV_SQUARE_DEFAULT_RGB = [0x58, 0x58, 0x51];  // #585851
  const L_NAV_SQUARE_DEFAULT = luminanceC(NAV_SQUARE_DEFAULT_RGB);
  let navSquareStrokeColor = '#585851';

  // The arrow's apex sits exactly on the mouse point and the body extends
  // down-and-right behind it, so sampling the tip alone misjudges what the
  // bulk of the glyph is actually sitting on. Sample the tip plus two points
  // inside the body and average their luminance.
  const SAMPLE_OFFSETS = [[0, 0], [3, 6], [5, 11]];

  function updateCursorContrast() {
    if (mx < 0 || my < 0) return;
    let Lsum = 0, n = 0;
    for (let i = 0; i < SAMPLE_OFFSETS.length; i++) {
      const bg = cursorBgColorAt(mx + SAMPLE_OFFSETS[i][0], my + SAMPLE_OFFSETS[i][1]);
      if (!bg) continue;
      Lsum += luminanceC(bg);
      n++;
    }
    if (!n) return;
    const Lbg = Lsum / n;
    const cDefault = contrastC(L_CURSOR_DEFAULT, Lbg);
    const cAlt = contrastC(L_CURSOR_ALT, Lbg);
    arrowFillColor = (cDefault < CURSOR_CONTRAST_MIN && cAlt > cDefault)
      ? CURSOR_ALT_HEX
      : '#5D5E56';
    // Case-study final design videos: always invert the arrow to the site
    // background colour while the mouse is over one, whatever frame is playing
    // underneath (the contrast check above can't see video pixels).
    // Same for the Reusable Components strip: its image is pointer-events:none
    // (so elementsFromPoint never reaches it for sampling) and it is almost
    // entirely dark. Its outer ~55px on each side fade into the page, so only
    // invert once the strip is at least half opaque.
    const stack = document.elementsFromPoint(mx, my);
    const overVideo = stack.some(n => {
      if (!n.classList) return false;
      // A video marked [data-cursor-default] keeps the normal grey arrow.
      if (n.classList.contains('final-design-video')) return !n.closest('[data-cursor-default]');
      if (n.classList.contains('ui-carousel')) {
        const r = n.getBoundingClientRect();
        return mx > r.left + 55 && mx < r.right - 55;
      }
      return false;
    });
    if (overVideo) {
      arrowFillColor = CURSOR_ALT_HEX;
    }
    // Optional per-page override, read live so a page can switch it at run
    // time: --cursor-arrow on :root sets a fixed arrow colour. Anything marked
    // [data-cursor-default] keeps the normal arrow. Unset = unchanged.
    const arrowOverride = getComputedStyle(document.documentElement)
                            .getPropertyValue('--cursor-arrow').trim();
    if (arrowOverride && !stack.some(n => n.closest && n.closest('[data-cursor-default]'))) {
      arrowFillColor = arrowOverride;
    }

    // While hovering a nav item, don't re-sample pixels under the mouse for
    // the square-cursor colour — the mouse may sit over the square, the
    // label, or the gap between them, and elementsFromPoint at each of those
    // points hits different nav chrome (the square's own fill, the label's
    // transparent box, the backdrop behind it), giving a different "colour
    // underneath" reading depending on exactly where inside the item the
    // cursor happens to be. That's the inconsistent flicker. Instead, reuse
    // the decision nav-contrast.js already made for THIS item's hover square
    // (--sq-bg-hover, set once per item based on the real page content behind
    // the nav) — one deterministic answer per item, regardless of where the
    // mouse sits inside it.
    //
    // --sq-bg-hover is only ever set when the PAGE CONTENT behind the nav is
    // dark (that's why the square itself had to swap to a light fill to stay
    // visible there) — it describes the page, not "what the cursor should
    // contrast against the square's own paint". The drawn cursor square is
    // much bigger than the real square and mostly sits over that same page
    // content, so it needs to move the SAME direction as the square did:
    // override set (dark page) → light cursor; unset (light page) → dark cursor.
    if (currentNavItem) {
      const hoverOverride = currentNavItem.style.getPropertyValue('--sq-bg-hover');
      navSquareStrokeColor = hoverOverride ? CURSOR_ALT_HEX : '#585851';
    } else {
      const cSquareDefault = contrastC(L_NAV_SQUARE_DEFAULT, Lbg);
      const cSquareAlt = contrastC(L_CURSOR_ALT, Lbg);
      navSquareStrokeColor = (cSquareDefault < CURSOR_CONTRAST_MIN && cSquareAlt > cSquareDefault)
        ? CURSOR_ALT_HEX
        : '#585851';
    }
  }

  // Driven from the main rAF render loop (see loop()) rather than its own
  // self-scheduling rAF, so it can never fall out of sync with what's drawn.
  let contrastFrame = 0;
  function tickCursorContrast() {
    if ((contrastFrame++ % 3) === 0) updateCursorContrast();
  }

  // ── State ───────────────────────────────────────────────────────
  // Every page load starts with the arrow pointing UP (180°). It only turns
  // once the visitor actually scrolls (see the scroll listener below).
  let currentDeg   = 180;
  let baseAngle    = 180;
  let pendingBase  = 180;   // heading a delayed flip is on its way to (see FLIP_DELAY_MS)
  let overLink     = false;
  let overNav      = false;
  let overLightbox = false;
  let overMinus    = false;
  let currentNavItem = null;   // most recently hovered .site-nav__item

  // ── Shortest-path helper ────────────────────────────────────────
  function shortAngle(from, to) {
    return from + ((to - from + 540) % 360 - 180);
  }

  // ── Ease ────────────────────────────────────────────────────────
  let easeFrom = 0, easeTo = 0, easeStart = -1, easeDur = 80;

  function startEase(to, ms) {
    easeFrom  = currentDeg;
    easeTo    = shortAngle(currentDeg, to);
    easeStart = performance.now();
    easeDur   = ms || 80;
  }

  function easeInOut(t) {
    return t < 0.5 ? 2*t*t : -1+(4-2*t)*t;
  }

  // ── Spring (hover enter → left only) ───────────────────────────
  const SPRING_K = 1100, SPRING_D = 56;
  let springPos = 0, springVel = 0, springTarget = 0;
  let springActive = false, springPrevT = 0;

  function startSpring(to) {
    springPos    = currentDeg;
    springVel    = 0;
    springTarget = shortAngle(currentDeg, to);
    springActive = true;
    springPrevT  = performance.now();
    easeStart    = -1;
  }

  // ── Nav square fade ─────────────────────────────────────────────
  const NAV_FADE_MS = 120;
  let navAlpha = 0, navFadeStart = -1, navFadeDir = 0;

  function startNavFade(dir) {
    navFadeDir   = dir;
    navFadeStart = performance.now();
  }

  // ── Plus sign fade ──────────────────────────────────────────────
  let plusAlpha = 0, plusFadeStart = -1, plusFadeDir = 0;

  function startPlusFade(dir) {
    plusFadeDir   = dir;
    plusFadeStart = performance.now();
  }

  // ── Minus sign fade ─────────────────────────────────────────────
  let minusAlpha = 0, minusFadeStart = -1, minusFadeDir = 0;

  function startMinusFade(dir) {
    minusFadeDir   = dir;
    minusFadeStart = performance.now();
  }

  // ── Scroll-direction fade (out → swap angle → in) ───────────────
  // On a scroll-direction reversal the arrow no longer spins to the new
  // heading; instead it fades away, flips its angle while invisible, then
  // fades back in.
  const SCROLL_FADE_MS = 146.91456; // duration of each half (out, then in) — 4% quicker than 153.036
  let scrollFadeAlpha  = 1;
  let scrollFadeStart  = -1;
  let scrollFadePhase  = 0;     // 0 idle · 1 fading out · 2 fading in
  let scrollFadePendingDeg = 0;

  function startScrollFade(toDeg) {
    scrollFadePendingDeg = toDeg;
    scrollFadeStart      = performance.now();
    scrollFadePhase      = 1;
  }

  // ── Facing class ────────────────────────────────────────────────
  // Expose the arrow's heading to CSS so the nav hover-catcher can extend on
  // the tip side. The arrow's body sits ~HEAD_H behind its tip, and the tip is
  // the real pointer that drives :hover — so when the arrow approaches a target
  // from the body side, the tip (and thus the hover trigger) lags the visible
  // leading edge. The direction-aware catcher compensates for that lag.
  function applyFacing() {
    const down = (baseAngle === 0);
    document.documentElement.classList.toggle('cursor-facing-down', down);
    document.documentElement.classList.toggle('cursor-facing-up', !down);
  }
  applyFacing();

  // ── Scroll ──────────────────────────────────────────────────────
  let lastScrollY = window.scrollY;

  // Scrolls the visitor didn't make — the browser restoring the previous
  // position on load or reload, or an anchor jump — must not flip the arrow
  // away from its starting "up". Only after a real scroll gesture (wheel,
  // touch, keyboard, or grabbing the scrollbar) do scroll events steer it.
  let userScrolled = false;
  function markUser() { userScrolled = true; }
  ['wheel', 'touchmove', 'keydown', 'pointerdown'].forEach(function (ev) {
    window.addEventListener(ev, markUser, { passive: true, capture: true });
  });

  // How long a direction reversal has to hold before the arrow acts on it.
  // Zero by default, so every page that doesn't say otherwise keeps the old
  // immediate flip; a page opts in by setting window.CURSOR_FLIP_DELAY_MS
  // before this script runs. The wait is deliberately NOT a longer fade — the
  // flip should still be as quick as it was, just later.
  const FLIP_DELAY_MS = (typeof window.CURSOR_FLIP_DELAY_MS === 'number' &&
                         window.CURSOR_FLIP_DELAY_MS > 0)
                      ? window.CURSOR_FLIP_DELAY_MS : 0;
  let flipTimer = null;

  window.addEventListener('scroll', () => {
    const curr = window.scrollY;
    if (!userScrolled) { lastScrollY = curr; return; }
    // Compare against the angle already committed OR the one waiting to be:
    // during the delay the arrow still points the old way, but a reversal back
    // to that old heading has to count as "nothing to do" and cancel the
    // pending flip, not queue a second one.
    const heading = (flipTimer !== null) ? pendingBase : baseAngle;
    let newBase = heading;
    if      (curr > lastScrollY) newBase = 0;    // scrolling down → point down
    else if (curr < lastScrollY) newBase = 180;  // scrolling up   → point up
    lastScrollY = curr;

    if (newBase === heading) return;

    if (flipTimer !== null) { clearTimeout(flipTimer); flipTimer = null; }

    // Reversed back to where the arrow already points during the wait — the
    // flip never became visible, so there is nothing to undo.
    if (newBase === baseAngle) return;

    function commitFlip() {
      flipTimer = null;
      baseAngle = newBase;
      applyFacing();
      if (!overLink && !overNav) {
        springActive = false;
        easeStart    = -1;
        startScrollFade(baseAngle);
      }
    }

    if (FLIP_DELAY_MS === 0) { commitFlip(); return; }
    pendingBase = newBase;
    flipTimer   = setTimeout(commitFlip, FLIP_DELAY_MS);
  }, { passive: true });

  // ── Hover ───────────────────────────────────────────────────────
  let leaveTimer = null;

  document.addEventListener('mouseover', e => {
    // The case studies' home logo (.home-logo, home-window.js) gets the same
    // square cursor as a menu square.
    const navItemEl  = e.target.closest('.site-nav__item, .home-logo');
    const isNavItem  = !!navItemEl;
    const isOverlay  = false;  // lightbox +/- cursor removed
    const isLightbox = false;  // lightbox +/- cursor removed
    const isLink     = !!e.target.closest('a, button, [role="button"], input, select, textarea');

    if (isOverlay) {
      if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
      if (!overMinus) { overMinus = true; startMinusFade(1); }
    } else if (overMinus) {
      leaveTimer = setTimeout(() => { overMinus = false; startMinusFade(-1); leaveTimer = null; }, 20);
    } else if (isNavItem) {
      if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
      if (overLightbox) { overLightbox = false; startPlusFade(-1); }
      currentNavItem = navItemEl;
      if (!overNav) {
        overNav      = true;
        overLink     = false;
        springActive = false;
        startEase(baseAngle, 70);
        startNavFade(1);
      }
    } else if (overNav) {
      leaveTimer = setTimeout(() => {
        overNav    = false;
        startNavFade(-1);
        leaveTimer = null;
      }, 20);
    } else if (isLightbox) {
      if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
      if (!overLightbox) {
        overLightbox = true;
        overLink     = false;
        springActive = false;
        startPlusFade(1);
      }
    } else if (overLightbox) {
      leaveTimer = setTimeout(() => {
        overLightbox = false;
        startPlusFade(-1);
        leaveTimer   = null;
      }, 20);
    } else if (isLink) {
      if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
      if (!overLink) {
        overLink = true;
        startSpring(90);
      }
    } else if (overLink) {
      leaveTimer = setTimeout(() => {
        overLink     = false;
        springActive = false;
        startEase(baseAngle, 70);
        leaveTimer   = null;
      }, 20);
    }
  });

  document.addEventListener('mouseout', e => {
    if (!e.relatedTarget) {
      if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
      if (overNav)      { overNav      = false; startNavFade(-1); }
      if (overMinus)    { overMinus    = false; startMinusFade(-1); }
      if (overLightbox) { overLightbox = false; startPlusFade(-1); }
      if (overLink)     { overLink     = false; springActive = false; startEase(baseAngle, 70); }
    }
  });

  // ── Rounded-rect helper ─────────────────────────────────────────
  function roundedRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y,     x + w, y + r,     r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x,     y + h, x,     y + h - r, r);
    ctx.lineTo(x,     y + r);
    ctx.arcTo(x,     y,     x + r, y,         r);
    ctx.closePath();
  }

  // ── Draw ────────────────────────────────────────────────────────
  function draw(now) {

    // Nav fade
    if (navFadeStart >= 0) {
      const t = Math.min((now - navFadeStart) / NAV_FADE_MS, 1);
      navAlpha = navFadeDir > 0 ? easeInOut(t) : 1 - easeInOut(t);
      if (t >= 1) navFadeStart = -1;
    }

    // Plus fade
    if (plusFadeStart >= 0) {
      const t = Math.min((now - plusFadeStart) / NAV_FADE_MS, 1);
      plusAlpha = plusFadeDir > 0 ? easeInOut(t) : 1 - easeInOut(t);
      if (t >= 1) plusFadeStart = -1;
    }

    // Minus fade
    if (minusFadeStart >= 0) {
      const t = Math.min((now - minusFadeStart) / NAV_FADE_MS, 1);
      minusAlpha = minusFadeDir > 0 ? easeInOut(t) : 1 - easeInOut(t);
      if (t >= 1) minusFadeStart = -1;
    }

    // Spring
    if (springActive) {
      let dt = Math.min((now - springPrevT) / 1000, 0.05);
      springPrevT = now;
      // Fixed small sub-steps: one big step per frame is unstable for this
      // stiff spring once frames slow down (e.g. ~33ms while the smoke runs),
      // and the arrow spun wildly. 4ms steps keep it stable at any frame rate.
      while (dt > 0) {
        const h = Math.min(dt, 0.004);
        const force = SPRING_K * (springTarget - springPos) - SPRING_D * springVel;
        springVel  += force * h;
        springPos  += springVel * h;
        dt -= h;
      }
      currentDeg  = springPos;
      if (Math.abs(springTarget - springPos) < 0.08 && Math.abs(springVel) < 0.8) {
        currentDeg = springTarget; springActive = false;
      }
    } else if (easeStart >= 0) {
      const t = Math.min((now - easeStart) / easeDur, 1);
      currentDeg = easeFrom + (easeTo - easeFrom) * easeInOut(t);
      if (t >= 1) { currentDeg = easeTo; easeStart = -1; }
    }

    // Scroll-direction fade (out → swap angle → in)
    if (scrollFadePhase === 1) {
      const t = Math.min((now - scrollFadeStart) / SCROLL_FADE_MS, 1);
      scrollFadeAlpha = 1 - easeInOut(t);
      if (t >= 1) { currentDeg = scrollFadePendingDeg; scrollFadePhase = 2; scrollFadeStart = now; }
    } else if (scrollFadePhase === 2) {
      const t = Math.min((now - scrollFadeStart) / SCROLL_FADE_MS, 1);
      scrollFadeAlpha = easeInOut(t);
      if (t >= 1) { scrollFadeAlpha = 1; scrollFadePhase = 0; }
    }

    // Canvas sizing
    if (el.width !== PX_SZ || el.height !== PX_SZ) {
      el.width = el.height = PX_SZ;
      el.style.width = el.style.height = CSS_SZ + 'px';
    }
    ctx.clearRect(0, 0, PX_SZ, PX_SZ);

    const r  = RETINA;
    const cx = PX_SZ / 2;
    const cy = PX_SZ / 2;

    // ── Arrow cursor + optional plus (fades out when entering nav) ──
    if (navAlpha < 1) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(currentDeg * Math.PI / 180);
      // Applied after the rotation, so the pivot is the glyph's mid-height
      // rather than its apex. Everything below — arrow, plus, minus — is still
      // authored apex-at-origin and rides this offset together.
      ctx.translate(0, PIVOT_Y * r);

      // Triangle
      ctx.globalAlpha = (1 - navAlpha) * scrollFadeAlpha;
      ctx.fillStyle   = arrowFillColor;
      ctx.lineJoin    = 'miter';
      const r1 = 2.1 * r;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arcTo(-HEAD_W * r, -HEAD_H * r, HEAD_W * r, -HEAD_H * r, r1);
      ctx.arcTo( HEAD_W * r, -HEAD_H * r, 0, 0, r1);
      ctx.closePath();
      ctx.fill();

      // Plus sign (appears on flat/base side, 2px gap)
      if (plusAlpha > 0) {
        const arm         = 8.5 * r;                             // half-arm: visual span = 2×8.5 + 3px cap = 20px
        const plusCenterY = 7 * r + arm;                       // 7px gap from apex tip, tip side
        ctx.globalAlpha   = (1 - navAlpha) * plusAlpha;
        ctx.strokeStyle   = '#3BA6FF';
        ctx.lineWidth     = 2 * r;
        ctx.lineCap       = 'round';
        // Horizontal arm
        ctx.beginPath();
        ctx.moveTo(-arm, plusCenterY);
        ctx.lineTo( arm, plusCenterY);
        ctx.stroke();
        // Vertical arm
        ctx.beginPath();
        ctx.moveTo(0, plusCenterY - arm);
        ctx.lineTo(0, plusCenterY + arm);
        ctx.stroke();
      }

      // Minus sign (lightbox-overlay hover — horizontal arm only)
      if (minusAlpha > 0) {
        const arm         = 8.5 * r;
        const minusCenterY = 7 * r + arm;
        ctx.globalAlpha   = (1 - navAlpha) * minusAlpha;
        ctx.strokeStyle   = '#3BA6FF';
        ctx.lineWidth     = 2 * r;
        ctx.lineCap       = 'round';
        ctx.beginPath();
        ctx.moveTo(-arm, minusCenterY);
        ctx.lineTo( arm, minusCenterY);
        ctx.stroke();
      }

      ctx.restore();
    }

    // ── Nav square cursor (fades in on nav hover) ───────────────────
    if (navAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = navAlpha;

      const sq   = NAV_CSS * r;
      const sw   = 1.75 * r;
      const rad  = 4 * r;
      const x    = cx - sq / 2 + sw / 2;
      const y    = cy - sq / 2 + sw / 2;
      const size = sq - sw;

      ctx.strokeStyle = navSquareStrokeColor;
      ctx.lineWidth   = sw;
      ctx.lineCap     = 'square';
      ctx.lineJoin    = 'miter';
      roundedRect(x, y, size, size, rad - sw / 2);
      ctx.stroke();

      ctx.restore();
    }

    el.style.left      = mx + 'px';
    el.style.top       = my + 'px';
    el.style.transform = 'translate(-50%, -50%)';
  }

  // ── Loop ────────────────────────────────────────────────────────
  function loop(now) { tickCursorContrast(); draw(now); requestAnimationFrame(loop); }
  requestAnimationFrame(loop);
})();
