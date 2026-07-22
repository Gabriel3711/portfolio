/* cursor.js — custom cursor */
(function () {
  'use strict';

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
  const HEAD_W    = 15.5699775;  // half-width — scaled 7.5% up from 14.4837
  const HEAD_H    = 12.8885835;  // base-to-apex distance — scaled 7.5% up from 11.98938
  const PAD       = 6;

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

  // ── State ───────────────────────────────────────────────────────
  let currentDeg   = 0;
  let baseAngle    = 0;
  let overLink     = false;
  let overNav      = false;
  let overLightbox = false;
  let overMinus    = false;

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

  window.addEventListener('scroll', () => {
    const curr = window.scrollY;
    let newBase = baseAngle;
    if      (curr > lastScrollY) newBase = 0;    // scrolling down → point down
    else if (curr < lastScrollY) newBase = 180;  // scrolling up   → point up
    lastScrollY = curr;

    if (newBase !== baseAngle) {
      baseAngle = newBase;
      applyFacing();
      if (!overLink && !overNav) {
        springActive = false;
        easeStart    = -1;
        startScrollFade(baseAngle);
      }
    }
  }, { passive: true });

  // ── Hover ───────────────────────────────────────────────────────
  let leaveTimer = null;

  document.addEventListener('mouseover', e => {
    const isNavItem  = !!e.target.closest('.site-nav__item');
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
      const dt = Math.min((now - springPrevT) / 1000, 0.05);
      springPrevT = now;
      const force = SPRING_K * (springTarget - springPos) - SPRING_D * springVel;
      springVel  += force * dt;
      springPos  += springVel * dt;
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

      // Triangle
      ctx.globalAlpha = (1 - navAlpha) * scrollFadeAlpha;
      ctx.fillStyle   = '#5D5E56';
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
      const sw   = 1.35 * r;
      const rad  = 4 * r;
      const x    = cx - sq / 2 + sw / 2;
      const y    = cy - sq / 2 + sw / 2;
      const size = sq - sw;

      ctx.strokeStyle = '#44443E';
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
  function loop(now) { draw(now); requestAnimationFrame(loop); }
  requestAnimationFrame(loop);
})();
