/* nav-contrast.js — keeps the fixed nav squares legible over any content.

   The squares are dark (#585851) by default, which reads well against the
   site's near-white background. But when the page scrolls so a square sits
   over dark content (a dark screenshot, a dark section), the dark-on-dark
   contrast collapses. This script samples whatever is rendered behind each
   square and, when the default dark square would fail a WCAG-ish contrast
   check, flips that square to the light site-background colour (which is then
   the higher-contrast choice). The swap is driven by the `--sq-bg` custom
   property, so the CSS :hover background still takes over on hover and the
   existing 200ms background transition animates the change. */
(function () {
  'use strict';

  var nav = document.querySelector('.site-nav');
  if (!nav) return;
  var squares = Array.prototype.slice.call(nav.querySelectorAll('.site-nav__square'));
  if (!squares.length) return;

  // Hoisted out of bgColorAt, which used to re-query it on every element of
  // every hit-test stack, on every scroll frame.
  var logo = document.querySelector('.brand-logo');

  // Default dark square colour and the light alternative (the site bg).
  var DEFAULT_RGB = [0x58, 0x58, 0x51];              // #585851
  // Hover state swaps to an even darker square (#44443E) — same failure mode,
  // needs the same contrast-aware treatment.
  var HOVER_RGB = [0x44, 0x44, 0x3E];                // #44443E
  var bgVar = getComputedStyle(document.documentElement)
                .getPropertyValue('--bg').trim();
  var ALT_HEX = bgVar || '#FFFFFD';
  var ALT_RGB = hexToRgb(ALT_HEX) || [255, 255, 253];

  // 4.5, not 3.0: #585851 is only mid-dark (relative luminance ~0.09), so even
  // against pure black it still scores 3.2 — a 3.0 gate would leave the square
  // dark on the darkest images. The `cAlt > cDefault` guard below stops the
  // higher gate from flipping the square light on pale backgrounds.
  var CONTRAST_MIN = 4.5;   // below this, the default square is "hard to see"

  var L_DEFAULT = luminance(DEFAULT_RGB);
  var L_HOVER = luminance(HOVER_RGB);
  var L_ALT = luminance(ALT_RGB);

  // ── Colour helpers ──────────────────────────────────────────────
  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex);
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function chan(c) {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function luminance(rgb) {
    return 0.2126 * chan(rgb[0]) + 0.7152 * chan(rgb[1]) + 0.0722 * chan(rgb[2]);
  }
  function contrast(l1, l2) {
    var hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }
  function parseRgb(str) {
    var m = /rgba?\(([^)]+)\)/.exec(str);
    if (!m) return null;
    var p = m[1].split(',').map(function (s) { return parseFloat(s); });
    if (p.length >= 4 && p[3] === 0) return null;   // fully transparent
    return [p[0], p[1], p[2]];
  }

  // ── Image pixel sampling (cached, downscaled, object-fit aware) ──
  var imgCache = new WeakMap();
  function imgData(img) {
    var cached = imgCache.get(img);
    if (cached) return cached;
    var nw = img.naturalWidth, nh = img.naturalHeight;
    if (!nw || !nh) return null;                     // not loaded yet
    var cap = 64, scale = Math.min(1, cap / Math.max(nw, nh));
    var cw = Math.max(1, Math.round(nw * scale));
    var ch = Math.max(1, Math.round(nh * scale));
    var canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    try {
      ctx.drawImage(img, 0, 0, cw, ch);
      // Touch the data once now so a security error surfaces here.
      ctx.getImageData(0, 0, 1, 1);
    } catch (e) {
      imgCache.set(img, false);                      // tainted / unreadable
      return false;
    }
    var rec = { ctx: ctx, cw: cw, ch: ch, nw: nw, nh: nh };
    imgCache.set(img, rec);
    return rec;
  }

  // Returns [r,g,b] of the image under viewport point (x,y), or null.
  function sampleImage(img, x, y) {
    var rec = imgData(img);
    if (!rec) return null;
    var r = img.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    var fit = getComputedStyle(img).objectFit || 'fill';
    var px = x - r.left, py = y - r.top;             // point within rendered box
    var u, v;                                        // normalized 0..1 in image
    if (fit === 'cover' || fit === 'contain') {
      var s = (fit === 'cover')
        ? Math.max(r.width / rec.nw, r.height / rec.nh)
        : Math.min(r.width / rec.nw, r.height / rec.nh);
      var dw = rec.nw * s, dh = rec.nh * s;
      var ox = (r.width - dw) / 2, oy = (r.height - dh) / 2;   // object-position 50%
      u = (px - ox) / dw; v = (py - oy) / dh;
    } else {                                         // fill / default
      u = px / r.width; v = py / r.height;
    }
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    var cx = Math.min(rec.cw - 1, Math.max(0, Math.round(u * (rec.cw - 1))));
    var cy = Math.min(rec.ch - 1, Math.max(0, Math.round(v * (rec.ch - 1))));
    try {
      var d = rec.ctx.getImageData(cx, cy, 1, 1).data;
      if (d[3] === 0) return null;                   // transparent pixel
      return [d[0], d[1], d[2]];
    } catch (e) { return null; }
  }

  // ── Determine the colour rendered behind a viewport point ───────
  function bgColorAt(x, y) {
    var stack = document.elementsFromPoint(x, y);
    for (var i = 0; i < stack.length; i++) {
      var el = stack[i];
      if (el === nav || nav.contains(el)) continue;  // ignore the nav itself
      // Same for the brand logo — it's chrome, not page background, and its
      // <img> would otherwise be sampled as though it were content.
      if (logo && (el === logo || logo.contains(el))) continue;
      if (el.tagName === 'IMG') {
        var s = sampleImage(el, x, y);
        if (s) return s;
        continue;                                    // unreadable → keep looking
      }
      var col = parseRgb(getComputedStyle(el).backgroundColor);
      if (col) return col;                           // first opaque background
    }
    return ALT_RGB;                                  // nothing found → site bg
  }

  // ── Per-square update ───────────────────────────────────────────
  // Custom properties are set on the .site-nav__item (the square's and
  // label's shared parent) rather than the square itself, so both the
  // default/hover square background AND the label text colour — which are
  // siblings, not descendants of each other — can read the same values via
  // CSS inheritance.
  function updateSquare(sq) {
    var r = sq.getBoundingClientRect();
    if (!r.width) return;
    var item = sq.closest('.site-nav__item') || sq.parentElement;
    var bg = bgColorAt(r.left + r.width / 2, r.top + r.height / 2);
    var Lbg = luminance(bg);

    // Default (idle) square + label colour.
    var cDefault = contrast(L_DEFAULT, Lbg);
    var cAlt = contrast(L_ALT, Lbg);
    if (cDefault < CONTRAST_MIN && cAlt > cDefault) {
      item.style.setProperty('--sq-bg', ALT_HEX);
      item.style.setProperty('--label-color', ALT_HEX);
    } else {
      item.style.removeProperty('--sq-bg');
      item.style.removeProperty('--label-color');
    }

    // Hover square colour — darker than the default, so it can fail
    // contrast on backgrounds the default still passes on; judged
    // independently against the same sampled background.
    var cHoverDefault = contrast(L_HOVER, Lbg);
    var cHoverAlt = contrast(L_ALT, Lbg);
    if (cHoverDefault < CONTRAST_MIN && cHoverAlt > cHoverDefault) {
      item.style.setProperty('--sq-bg-hover', ALT_HEX);
    } else {
      item.style.removeProperty('--sq-bg-hover');
    }
  }
  function updateAll() { squares.forEach(updateSquare); }

  // ── Scheduling (rAF-throttled) ──────────────────────────────────
  var ticking = false;
  function schedule() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () { ticking = false; updateAll(); });
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('load', function () { imgCache = new WeakMap(); updateAll(); });
  document.querySelectorAll('img').forEach(function (img) {
    if (!img.complete) img.addEventListener('load', schedule);
  });
  updateAll();
})();
