/* liquid-bg.js — the site background, as a reusable module.

   "Liquid Lens + Grain": full-width ink rules over a drifting tint and film
   grain. Under the pointer the rules bend around a lens that trails behind
   it, stretches when dragged and settles back to round; a ripple travels
   along every rule left to right; dark glints catch on the waves where their
   slope faces the "light" (the dark reflection).

   The drawing code below is lifted verbatim from the concept harness
   (bg-concept-test.html), where every value was tuned by eye with sliders.
   Only the wrapper is new: mount() runs one instance in any canvas, sized to
   its box, with pointer coordinates made local to it, layers that can be
   eased on and off, and nothing drawn while it is off screen.

     var bg = LiquidBG.mount(canvas, { params: {...}, track: element });
     bg.layer('lens' | 'ripple' | 'grain' | 'reflection', true | false);
*/
(function () {
  'use strict';

  // A touch-only device (phone, or a tablet with no mouse or trackpad).
  var TOUCH = !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);

    // Cheap deterministic value noise. Good enough for organic drift and
    // far faster than anything gradient-based at full-viewport scale.
    function hash2(x, y, seed) {
      var n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
      return n - Math.floor(n);
    }
    function smooth(t) { return t * t * (3 - 2 * t); }
    function valueNoise(x, y, seed) {
      var xi = Math.floor(x), yi = Math.floor(y);
      var xf = x - xi,       yf = y - yi;
      var u = smooth(xf),    v = smooth(yf);
      var a = hash2(xi,     yi,     seed);
      var b = hash2(xi + 1, yi,     seed);
      var c = hash2(xi,     yi + 1, seed);
      var d = hash2(xi + 1, yi + 1, seed);
      return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    }
    function fbm(x, y, seed, octaves) {
      var sum = 0, amp = 0.5, freq = 1, norm = 0;
      for (var i = 0; i < octaves; i++) {
        sum  += valueNoise(x * freq, y * freq, seed + i * 17) * amp;
        norm += amp;
        amp  *= 0.5;
        freq *= 2;
      }
      return sum / norm;
    }

    function lerp(a, b, t) { return a + (b - a) * t; }

    // Emit one edge vertex of a variable-width ribbon. `pts` is a flat
    // [x, y, thickness, ...] list; the offset direction is the perpendicular
    // of the local tangent, so bent sections keep their true weight.
    function edgePoint(ctx, pts, i, n, sign, moveTo) {
      var ix = i * 3;
      var x = pts[ix], y = pts[ix + 1], h = pts[ix + 2] / 2;
      var ax = i > 0     ? pts[ix - 3] : x, ay = i > 0     ? pts[ix - 2] : y;
      var bx = i < n - 1 ? pts[ix + 3] : x, by = i < n - 1 ? pts[ix + 4] : y;
      var tx = bx - ax, ty = by - ay;
      var len = Math.sqrt(tx * tx + ty * ty) || 1;
      var px = x + (-ty / len) * h * sign;
      var py = y + ( tx / len) * h * sign;
      if (moveTo) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }

    /* ---- Travelling ripple -------------------------------------------
       A wave that runs along each rule from left to right. Purely a vertical
       displacement — the rule keeps its thickness and its x extent, so it
       adds onto the lens's displacement without either one seeing the
       other's output.

       At chaos 0 every rule carries the identical waveform, so the crests
       line up into a single front sweeping across the field. Chaos breaks
       that lockstep three ways at once, because any one of them alone still
       reads as regular:
         1. a per-row phase offset   — rows stop sharing a crest
         2. an incommensurate second harmonic (×1.618, so it never closes)
         3. a per-row amplitude jitter
       All three are driven by a hash of the row index, not by Math.random,
       so a given rule keeps its own character frame to frame instead of
       reshuffling into noise. */
    var TAU = Math.PI * 2;

    // Deterministic 0..1 from a row index. Stable for the life of the page.
    function rowHash(i) {
      var x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    }

    // Everything a row's ripple needs that does NOT vary along x, worked out
    // once per row into `o`. The hashes cost a Math.sin each and the row has
    // hundreds of samples, so computing them per sample — which is the
    // obvious way to write this — spends four sin calls per sample where two
    // will do, and at the tightest wavelengths that alone doubled the frame.
    function rippleRow(o, rowIdx, amp, chaos) {
      var h1 = rowHash(rowIdx);
      o.off = chaos * h1 * TAU;                    // phase offset
      o.w   = 0.45 * chaos;                        // weight of the 2nd harmonic
      o.h2  = o.w > 0 ? rowHash(rowIdx + 7919) * TAU : 0;
      o.amp = amp * (1 + chaos * (h1 - 0.5) * 0.7);
      return o;
    }

    // `phase` is the time-and-position term: rk*x + rT. It is identical for
    // every row, which is what makes chaos 0 a single coherent front.
    function rippleAt(o, phase) {
      if (o.w === 0) return o.amp * Math.sin(phase + o.off);
      return o.amp * (Math.sin(phase + o.off) * (1 - o.w) +
                      Math.sin(phase * 1.618 + o.h2) * o.w);
    }

    // Site palette, as RGB triples so concepts can blend between them.
    var INK  = [93, 94, 86];    // #5D5E56
    var BG   = [255, 255, 253]; // #FFFFFD
    var LINE = INK; // #5D5E56 — lens line colour (tint still uses INK)

    /* ---- Gradient + grain base ---------------------------------------- */

    // Static grain plate. Regenerating per frame reads as TV static and
    // costs far more, so it's built once per resize and reused.
    //
    // It is built in two versions from the SAME random values: the grey plate
    // and, hung off it as `.color`, an old-TV colour plate. Same values means
    // the specks sit in the same places and only their hue changes as the
    // colour slider moves, rather than a second field of noise fading in.
    //
    // How a speck gets its colour: the plate is MULTIPLIED over a near-white
    // page, so it can only take light away. A grey speck takes the same
    // amount (d) from all three channels. A coloured speck takes it unevenly
    // — a red one leaves red alone and takes 1.5·d from green and blue. The
    // average taken stays d, so colour changes hue without darkening the
    // page. Each speck is a random one of R, G or B, the phosphors of a CRT
    // triad. Channels clamp at 0, which is where a speck is fully saturated.
    var CRT_PRIMARIES = [
      [0,   1.5, 1.5],   // red speck:   green and blue taken away
      [1.5, 0,   1.5],   // green speck
      [1.5, 1.5, 0  ]    // blue speck
    ];

    function buildGrainPlate(w, h) {
      var W = Math.max(1, Math.round(w)), H = Math.max(1, Math.round(h));

      var g = document.createElement('canvas');
      g.width = W; g.height = H;
      var gx = g.getContext('2d');
      var img = gx.createImageData(W, H);
      var d = img.data;

      var gc = document.createElement('canvas');
      gc.width = W; gc.height = H;
      var gcx = gc.getContext('2d');
      var cimg = gcx.createImageData(W, H);
      var cd = cimg.data;

      for (var i = 0; i < d.length; i += 4) {
        var v = (Math.random() * 255) | 0;
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;

        var dark = 1 - v / 255;
        var pick = (Math.random() * 3) | 0;
        var e = CRT_PRIMARIES[pick];
        // The two taken channels can only go to 0. In the darkest specks
        // (dark > 2/3) that clamp would lose some of the darkening and the
        // page would brighten as colour went up — measured at about +5%.
        // The remainder goes onto the speck's own channel instead: it stays
        // fully saturated (another channel is still at 0) and the speck
        // takes exactly 3·dark in total, the same as the grey one.
        var taken = Math.min(1, dark * 1.5);
        var rest  = Math.max(0, 3 * dark - 2 * taken);
        cd[i]     = 255 * (1 - (e[0] ? taken : rest));
        cd[i + 1] = 255 * (1 - (e[1] ? taken : rest));
        cd[i + 2] = 255 * (1 - (e[2] ? taken : rest));
        cd[i + 3] = 255;
      }
      gx.putImageData(img, 0, 0);
      gcx.putImageData(cimg, 0, 0);
      g.color = gc;
      // Raw pixels kept for mixedGrainPlate(), which blends the two.
      g._mono = d;
      g._col  = cd;
      return g;
    }

    // One plate, part-way between grey and colour, for colour mix c (0..1).
    // Blended per pixel and cached, so it costs one pass over the pixels
    // when the slider moves and nothing per frame. Drawing grey and colour
    // as two separate multiply layers instead is cheaper but not equivalent
    // — the layers compound, and the page measurably brightened mid-range.
    // c = 0 returns the grey plate itself, so 0% is exactly the old grain.
    function mixedGrainPlate(plate, c) {
      if (c <= 0 || !plate._col) return plate;
      if (c >= 1) return plate.color;
      if (plate._mix && plate._mixC === c) return plate._mix;

      var mc = plate._mix || document.createElement('canvas');
      mc.width = plate.width; mc.height = plate.height;
      var mx = mc.getContext('2d');
      var img = mx.createImageData(mc.width, mc.height);
      var o = img.data, a = plate._mono, b = plate._col, k = 1 - c;
      for (var i = 0; i < o.length; i += 4) {
        o[i]     = a[i]     * k + b[i]     * c;
        o[i + 1] = a[i + 1] * k + b[i + 1] * c;
        o[i + 2] = a[i + 2] * k + b[i + 2] * c;
        o[i + 3] = 255;
      }
      mx.putImageData(img, 0, 0);
      plate._mix = mc;
      plate._mixC = c;
      return mc;
    }

    function drawGradientGrain(ctx, env, p, plate) {
      var t = env.t * (p.speed / 10000);
      ctx.fillStyle = 'rgb(' + BG[0] + ',' + BG[1] + ',' + BG[2] + ')';
      ctx.fillRect(0, 0, env.w, env.h);

      var rad = (p.spread / 100) * Math.max(env.w, env.h);
      var a = p.depth / 100;
      var blobs = [
        { x: 0.5 + 0.34 * Math.cos(t),           y: 0.42 + 0.27 * Math.sin(t * 1.3) },
        { x: 0.5 + 0.30 * Math.cos(t * 0.7 + 2), y: 0.58 + 0.24 * Math.sin(t * 0.9 + 1) }
      ];
      for (var i = 0; i < blobs.length; i++) {
        var cx = blobs[i].x * env.w, cy = blobs[i].y * env.h - (env.scroll || 0);
        var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, 'rgba(' + INK[0] + ',' + INK[1] + ',' + INK[2] + ',' + a + ')');
        g.addColorStop(1, 'rgba(' + INK[0] + ',' + INK[1] + ',' + INK[2] + ',0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, env.w, env.h);
      }

      if (p.grain > 0 && plate) {
        // Colour mix 0..1 picks the plate; the grain amount is still one
        // multiply pass at the same alpha as ever.
        var c = Math.min(1, Math.max(0, (+p.color || 0) / 100));
        ctx.globalAlpha = p.grain / 100;
        ctx.globalCompositeOperation = 'multiply';
        var gp = mixedGrainPlate(plate, c);
        var go = ((env.scroll || 0) % env.h + env.h) % env.h;
        ctx.drawImage(gp, 0, -go, env.w, env.h);
        if (go > 0) ctx.drawImage(gp, 0, env.h - go, env.w, env.h);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
    }

    // How long the lens takes to dissolve / re-form at the barrier. An
    // instant cut reads as a glitch; this reads as the lens backing off.
    var LENS_FADE_MS = 140;

    function LensBody() {
      this.x = null; this.y = null; this.pt = null;
      this.ex = 0; this.ey = 0;           // lag error, drives the stretch
      // 0..1. Scales the lens's strength, so 0 is a dead-flat field. Eases
      // toward 0 inside the nav barrier or off-page, and back to 1 outside.
      this.presence = 0;
      this.want = 1;          // 0..1, the lens layer toggle
      this.barrier = null;    // optional (x, y) => bool, e.g. near the menu
    }
    LensBody.prototype.step = function (env, lagMs) {
      var m = env.mouse;
      if (this.x === null) { this.x = m.x; this.y = m.y; this.pt = env.t; }
      var dt = Math.min(64, Math.max(0, env.t - this.pt));
      this.pt = env.t;
      var k = lagMs <= 1 ? 1 : 1 - Math.exp(-dt / lagMs);
      this.x += (m.x - this.x) * k;
      this.y += (m.y - this.y) * k;
      this.ex = m.x - this.x;
      this.ey = m.y - this.y;

      var target = (m.inside && !(this.barrier && this.barrier(m.x, m.y))) ? this.want : 0;
      var kp = 1 - Math.exp(-dt / LENS_FADE_MS);
      this.presence += (target - this.presence) * kp;
      // Land exactly, so the flat-rect fast path can take over at 0.
      if (Math.abs(target - this.presence) < 0.002) this.presence = target;
    };

    /* ---- Lens lines ---------------------------------------------------
       Full-width horizontal rules. Inside the lens every point is pushed
       radially OUTWARD by

           push(u) = A · u · (1-u)² · R,    u = d / R(θ)

       which spreads the rules apart near the centre (gaps grow) and gently
       compresses them again toward the rim. push(0) = push(R) = 0 and the
       slope returns to 1 at the rim, so the distorted span welds onto the
       straight rules either side with no visible seam.

       Because the push is radial rather than vertical, a rule passing above
       the lens gets shoved straight up where it crosses the centre and
       sideways toward the rim — that's the bend around the curvature. The
       map stays monotonic along any ray (dr'/dr = 1 + A(1-u)(1-3u) ≥ 1 - A/3
       > 0 for A < 3), so rules never fold through each other.

       The "liquid" part: R is a function of angle, not a constant. Three
       incommensurate harmonics drift at different rates, so the rim is
       irregular and never repeats; and the lag error stretches the body
       toward the cursor, so it elongates when dragged and settles back to
       round when the cursor stops.
       ------------------------------------------------------------------ */

    function lensRadiusAt(ang, R, t, wob, morph, stretch, edir) {
      var w = 0.55 * Math.sin(ang * 2 + t * 0.0011 * morph)
            + 0.30 * Math.sin(ang * 3 - t * 0.0017 * morph + 1.3)
            + 0.15 * Math.sin(ang * 5 + t * 0.0009 * morph + 2.1);
      return R * (1 + wob * w) * (1 + stretch * Math.cos(ang - edir));
    }

    // Dark reflection: one path per alpha step, rebuilt every frame. Runs of
    // touching samples are joined into one polyline, which keeps the stroke
    // count (the expensive part) low.
    var DR_BUCKETS = 8;
    var drPaths = [], drEndX = [], drEndRow = [];
    var drNX = 0, drNY = 0;
    var DR_INK = '24,24,21';   // #181815, darker than the lines

    function drawLensLines(ctx, env, p, body, shade) {
      var W = env.w, H = env.h;
      ctx.fillStyle = 'rgba(' + LINE[0] + ',' + LINE[1] + ',' + LINE[2] + ',' + (p.opacity / 100) + ')';

      var T      = p.thickness;
      var period = T + p.gap;
      var R      = p.radius;
      // Presence scales the whole lens: push strength AND the thinning at its
      // centre, so at 0 the rules are exactly their resting selves and the
      // flat-rect fast path takes over. Bodies without presence (none today)
      // count as fully present.
      var pres   = body.presence === undefined ? 1 : body.presence;
      var A      = (p.spread / 100) * pres;
      var thin   = T + (p.thin - T) * pres;
      var wob    = p.wobble / 100;
      var morph  = p.morph;
      var lensOn = body.x !== null && pres > 0;
      var cx = body.x, cy = body.y;
      var STEP = 2;                        // px between ribbon samples

      // Elongation along the direction of travel, saturating so a fast flick
      // can't tear the body apart.
      var elen    = Math.sqrt(body.ex * body.ex + body.ey * body.ey);
      var stretch = Math.min(0.45, elen / (R * 2.2));
      var edir    = Math.atan2(body.ey, body.ex);

      // Worst-case reach of the lens, for the cheap-path test and its span.
      var Rmax = R * (1 + wob) * (1 + stretch) + 2;

      // Same lens push as the rules get below; result in drNX / drNY.
      function drLensPush(x, y0, rip, rowInLens) {
        drNX = x; drNY = y0 + rip;
        if (!rowInLens || Math.abs(x - cx) >= Rmax) return;
        var vx = x - cx, vy = y0 - cy;
        var d = Math.sqrt(vx * vx + vy * vy);
        if (d < 1e-6) return;
        var Re = lensRadiusAt(Math.atan2(vy, vx), R, env.t, wob, morph, stretch, edir);
        if (d >= Re) return;
        var u = d / Re;
        var k = A * u * (1 - u) * (1 - u) * Re / d;
        drNX += vx * k; drNY += vy * k;
      }

      // ---- Ripple ----------------------------------------------------
      // Absent from a concept's params (lensonly, say) means amplitude 0,
      // which takes the flat-rect fast path below exactly as before.
      var rAmp   = +p.r_amp || 0;
      var rOn    = rAmp > 0.001;
      var rChaos = (+p.r_chaos || 0) / 100;
      var rk     = TAU / Math.max(8, +p.r_wave || 1);
      // Position and time collapse into one term: phase(x) = rk*x + rT.
      // Negative so crests travel in +x — left to right.
      var rT     = -rk * (+p.r_speed || 0) * (env.t / 1000);
      // The ripple is smooth and long compared to the lens, so it does not
      // need the lens's 2px sampling; about a dozen samples per wavelength
      // is indistinguishable and keeps a full-width ribbon on every rule
      // affordable. The lens span still gets STEP.
      var RSTEP  = Math.max(6, Math.min(24, (1 / rk) * TAU / 12));

      // ---- Dark reflection ---------------------------------------------
      // The inverse of Moonlit Lake's glints. A stretch of rule turns dark
      // only where its slope lands in a narrow window ("facet angle"), so the
      // accents appear, slide and wink out as the ripple moves. They live in
      // a path that widens toward the bottom, like a reflection seen in
      // perspective, and break into dashes toward its sides.
      var drOn = !!shade && rOn && (+p.dr_amt || 0) > 0;
      if (drOn) {
        for (var bi = 0; bi < DR_BUCKETS; bi++) {
          drPaths[bi] = new Path2D(); drEndX[bi] = -1; drEndRow[bi] = -1;
        }
        var drAmt   = p.dr_amt / 100;
        var drX     = (p.dr_x / 100) * W;
        var drPersp = p.dr_persp / 100;
        var drTilt  = p.dr_tilt / 100;
        var drBand  = 0.03 + (1 - p.dr_sparkle / 100) * 0.25;
        var drKeep  = 0.25 + 0.75 * (p.dr_scatter / 100);
        var drW2    = 0.45 * rChaos;
        // Steepest slope the ripple alone can reach, so the facet angle is a
        // share of it and keeps meaning the same thing at any wave size.
        var drSMax  = Math.max(1e-4, rAmp * rk * ((1 - drW2) + 1.618 * drW2) * (1 + 0.35 * rChaos));
        var drT     = env.t / 1000;
      }

      var pts = [];
      // Page-anchored mode: rows are numbered from the top of the DOCUMENT
      // and drawn shifted by the scroll, so the field scrolls away like the
      // page itself and each rule keeps its own ripple character.
      var sOff = env.scroll || 0;
      var k0 = Math.floor(sOff / period);
      var rowIdx = k0 - 1;
      var rRow = { off: 0, w: 0, h2: 0, amp: 0 };

      for (var yc = T / 2 + k0 * period - sOff; yc < H + period; yc += period) {
        rowIdx++;
        if (rOn) rippleRow(rRow, rowIdx, rAmp, rChaos);
        // Is this rule touched by anything? Usually not — that's the
        // flat-rect fast path the overwhelming majority take.
        var hitLens = lensOn && Math.abs(yc - cy) < Rmax;

        if (!hitLens && !rOn) {
          ctx.fillRect(0, yc - T / 2, W, T);
          continue;
        }

        // The span to draw as a ribbon. With the ripple on it's the whole
        // rule — there's no straight section left to hand off to. Otherwise
        // it's the lens's reach, snapped to whole pixels: on a fractional
        // boundary the rect edge and the ribbon end each lay down their own
        // partial-coverage column, and the two don't sum to full — which
        // shows up as a vertical seam down the side of the lens.
        var x0 = rOn ? 0 : Math.floor(cx - Rmax);
        var x1 = rOn ? W : Math.ceil(cx + Rmax);
        if (x0 < 0) x0 = 0;
        if (x1 > W) x1 = W;
        if (x1 <= x0) { ctx.fillRect(0, yc - T / 2, W, T); continue; }
        if (x0 > 0) ctx.fillRect(0, yc - T / 2, x0, T);

        // Sample the distorted centreline, carrying per-sample thickness.
        // The final sample is forced onto x1 exactly, so a step that doesn't
        // divide the span can't leave a sliver at the handoff.
        pts.length = 0;
        for (var x = x0, st = 0; x <= x1; x = (x + st > x1 && x < x1) ? x1 : x + st) {
          // Coarse across the ripple, fine wherever the lens is actually
          // bending this rule. One ribbon, two sampling rates.
          st = STEP;
          if (rOn) {
            st = RSTEP;
            if (hitLens && x > cx - Rmax - RSTEP && x < cx + Rmax) st = STEP;
          }

          var nx = x, ny = yc, th = T;

          // Ripple and lens displacements compose additively, each evaluated
          // at the original point, so neither sees the other's output.
          if (rOn) ny += rippleAt(rRow, rk * x + rT);

          if (hitLens) {
            var vx = x - cx, vy = yc - cy;
            var d = Math.sqrt(vx * vx + vy * vy);
            if (d < 1e-6) {
              th = thin;
            } else {
              var Re = lensRadiusAt(Math.atan2(vy, vx), R, env.t, wob, morph, stretch, edir);
              if (d < Re) {
                var u = d / Re;
                var k = A * u * (1 - u) * (1 - u) * Re / d;
                nx += vx * k; ny += vy * k;
                var sm = u * u * (3 - 2 * u);   // smoothstep back to full weight
                th = thin + (T - thin) * sm;
              }
            }
          }

          pts.push(nx, ny, th);
        }

        // Draw as a filled ribbon rather than a polyline: lineWidth is
        // constant per stroke and thickness has to vary along the rule.
        // Offsets use the true perpendicular so steeply bent sections don't
        // read as heavier than flat ones.
        var n = pts.length / 3;
        ctx.beginPath();
        for (var i = 0; i < n; i++)      edgePoint(ctx, pts, i, n, -1, i === 0);
        for (var j = n - 1; j >= 0; j--) edgePoint(ctx, pts, j, n,  1, false);
        ctx.closePath();
        ctx.fill();

        if (drOn) {
          // Sampled finely (3px) along the rule from the ripple itself, so
          // accents are short dashes rather than whole ribbon segments.
          var v    = yc / H;                                  // 0 top .. 1 bottom
          var near = (1 - drPersp) + drPersp * v;
          var pw   = p.dr_path * ((1 - drPersp) + drPersp * (0.3 + 0.9 * v));
          var sx0  = Math.max(0, Math.floor(drX - 2.6 * pw));
          var sx1  = Math.min(W, Math.ceil(drX + 2.6 * pw));
          // Where the accents are is decided by the ripple alone, so the
          // pattern runs straight through the lens. Where they're DRAWN is
          // pushed by the lens exactly like the rule, so they bend with it.
          var rowInLens = lensOn && Math.abs(yc - cy) < Rmax;
          var pr  = rippleAt(rRow, rk * sx0 + rT);
          drLensPush(sx0, yc, pr, rowInLens);
          var pdx = drNX, pdy = drNY;
          for (var sx = sx0; sx < sx1; sx += 3) {
            var qx = sx + 3;
            var qr = rippleAt(rRow, rk * qx + rT);
            var slopeR = (qr - pr) / 3;
            pr = qr;
            var ax0 = pdx, ay0 = pdy;
            drLensPush(qx, yc, qr, rowInLens);
            pdx = drNX; pdy = drNY;

            var sd  = (slopeR / drSMax - drTilt) / drBand;
            var hit = Math.exp(-sd * sd);
            if (hit < 0.1) continue;
            var dxm   = sx + 1.5 - drX;
            var pathM = Math.exp(-(dxm * dxm) / (2 * pw * pw));
            if (pathM < 0.03) continue;
            // Scatter: only some facets catch it, more toward the centre of
            // the path, which breaks the ripple's columns into glints.
            var nz = valueNoise(sx * 0.035, rowIdx * 0.53 + drT * 0.9, 5);
            if (nz > drKeep * (0.35 + 0.65 * pathM)) continue;
            var da = drAmt * hit * pathM * (0.45 + 0.55 * near);
            if (da < 0.04) continue;
            var bk = Math.min(DR_BUCKETS - 1, Math.floor(da * DR_BUCKETS));
            if (drEndX[bk] !== sx || drEndRow[bk] !== rowIdx) drPaths[bk].moveTo(ax0, ay0);
            drPaths[bk].lineTo(pdx, pdy);
            drEndX[bk] = qx; drEndRow[bk] = rowIdx;
          }
        }

        if (x1 < W) ctx.fillRect(x1, yc - T / 2, W - x1, T);
      }

      if (drOn) {
        shade.lineCap = 'butt';
        shade.lineJoin = 'bevel';
        for (var b = 0; b < DR_BUCKETS; b++) {
          if (drEndX[b] < 0) continue;
          var f = (b + 0.5) / DR_BUCKETS;
          shade.strokeStyle = 'rgba(' + DR_INK + ',' + Math.min(1, f * 1.15).toFixed(3) + ')';
          shade.lineWidth = p.dr_weight * (0.6 + 0.6 * f);
          shade.stroke(drPaths[b]);
        }
      }
    }

    /* ---- Cursor smoke ------------------------------------------------
       Soft ink puffs shed from the pointer. Each puff is a pre-rendered
       radial sprite, so a few hundred of them cost one drawImage each.
       Motion: every puff eases toward a target velocity made of a steady
       rise, a sideways drift, and a swirl read from a slow noise field, so
       neighbouring puffs move together and the plume curls instead of
       jittering. While the pointer moves, puffs are laid along the path it
       travelled, so a fast flick leaves a continuous trail, not dots. */
    // Smoke colour comes from the Hue slider, at the saturation and lightness
    // of the pink it started as (#D0218D = hsl(323, 72%, 47%)).
    var SMOKE_SAT = 0.72, SMOKE_LIGHT = 0.47;
    function hueToRgb(h) {
      var c = (1 - Math.abs(2 * SMOKE_LIGHT - 1)) * SMOKE_SAT;
      var hp = ((h % 360) + 360) % 360 / 60, x = c * (1 - Math.abs(hp % 2 - 1));
      var r = 0, g = 0, b = 0;
      if (hp < 1) { r = c; g = x; } else if (hp < 2) { r = x; g = c; }
      else if (hp < 3) { g = c; b = x; } else if (hp < 4) { g = x; b = c; }
      else if (hp < 5) { r = x; b = c; } else { r = c; b = x; }
      var m = SMOKE_LIGHT - c / 2;
      return Math.round((r + m) * 255) + ',' + Math.round((g + m) * 255) + ',' + Math.round((b + m) * 255);
    }
    // Smoke colour: the Hue slider's colour blended toward the name's ink
    // (read live from the page, so it follows any change to the name colour).
    var INK_RGB = null;
    function inkRgb() {
      if (INK_RGB) return INK_RGB;
      var n = document.querySelector('.hero__name');
      var m = n && getComputedStyle(n).color.match(/[\d.]+/g);
      INK_RGB = m ? [+m[0], +m[1], +m[2]] : [93, 94, 86];
      return INK_RGB;
    }
    function smokeRgb(p) {
      var t = ('sm_ink' in p ? p.sm_ink : 100) / 100;
      var h = hueToRgb(p.sm_hue).split(',').map(Number), k = inkRgb();
      return [0, 1, 2].map(function (i) { return Math.round(h[i] + (k[i] - h[i]) * t); }).join(',');
    }
    var smokeSprites = {};
    function smokeSprite(soft, rgb) {
      var key = Math.round(soft) + '|' + rgb;
      if (smokeSprites[key]) return smokeSprites[key];
      var S = 128, c = document.createElement('canvas');
      c.width = c.height = S;
      var x = c.getContext('2d');
      var g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
      var core = Math.max(0.02, 0.6 * (1 - soft / 100));   // solid centre shrinks as softness rises
      var ink = rgb;
      g.addColorStop(0, 'rgba(' + ink + ',1)');
      g.addColorStop(core, 'rgba(' + ink + ',0.75)');
      g.addColorStop(Math.min(0.95, core + 0.35), 'rgba(' + ink + ',0.25)');
      g.addColorStop(1, 'rgba(' + ink + ',0)');
      x.fillStyle = g;
      x.fillRect(0, 0, S, S);
      smokeSprites[key] = c;
      return c;
    }

    function drawSmoke(ctx, env, p, st) {
      var sc0 = env.scroll || 0;
      if (st.scroll !== undefined && st.puffs && sc0 !== st.scroll) {
        var dy = sc0 - st.scroll;
        for (var pi = 0; pi < st.puffs.length; pi++) st.puffs[pi].y -= dy;
      }
      st.scroll = sc0;
      var dt = st.lt === undefined ? 16 : Math.min(64, Math.max(0, env.t - st.lt));
      st.lt = env.t;
      // sm_time scales the smoke's own clock: < 1 is slow motion, > 1 fast.
      var tScale = p.sm_time === undefined ? 1 : p.sm_time;
      var s = dt / 1000 * tScale;
      st.clock = (st.clock === undefined ? env.t : st.clock) + dt * tScale;
      var m = env.mouse;
      var puffs = st.puffs || (st.puffs = []);

      // Emit, spread along the path travelled since the last frame.
      if (p.sm_amt > 0 && m.inside && !(env.noSmoke && env.noSmoke(m.x, m.y))) {
        st.acc = (st.acc || 0) + p.sm_rate * s;
        var fx = st.mx === undefined ? m.x : st.mx;
        var fy = st.my === undefined ? m.y : st.my;
        var moved = Math.sqrt((m.x - fx) * (m.x - fx) + (m.y - fy) * (m.y - fy));
        st.acc += moved * (p.sm_trail / 100) * 0.25;
        var wE = (p.sm_wisp || 0) / 100;
        var jit = 1 - 0.85 * wE;                         // wisps emit cleanly so the strand stays continuous
        var nEm = 0, accStart = st.acc;
        while (st.acc >= 1 && puffs.length < 700) {
          st.acc -= 1;
          // Emit in path order so consecutive puffs can be joined into one strand.
          var f = accStart > 1 ? (++nEm) / Math.floor(accStart) : Math.random();
          if (f > 1) f = 1;
          var np = {
            x: fx + (m.x - fx) * f + (Math.random() - 0.5) * 4 * jit,
            y: fy + (m.y - fy) * f + (Math.random() - 0.5) * 4 * jit,
            vx: (Math.random() - 0.5) * 30 * jit, vy: -p.sm_speed * 0.5,
            age: 0, life: p.sm_life * (0.7 + 0.6 * Math.random()),
            size: p.sm_size * (0.6 + 0.8 * Math.random()),
            seed: Math.random() * 100,
            prev: st.last && !st.last.dead ? st.last : null
          };
          np.life = np.prev ? Math.max(np.life, np.prev.life * 0.98) : np.life; // keep strands from snapping early
          puffs.push(np);
          st.last = np;
        }
        if (st.acc > 1) st.acc = 1;
        st.mx = m.x; st.my = m.y;
      } else {
        st.mx = st.my = undefined;
        st.acc = 0;
        st.last = null;
      }
      if (!puffs.length) return;

      var sc   = 1 / Math.max(20, p.sm_scale);         // swirl size, px per noise cell
      var turb = (p.sm_turb / 100) * 140;               // px/s of swirl velocity
      var kv   = 1 - Math.exp(-s * 2.2);                // how fast puffs follow the field
      var tt   = st.clock * 0.00022;
      // sm_pull: + draws smoke toward the cursor, − pushes it away.
      var pull = (p.sm_pull || 0) * (m.inside ? 1 : 0);
      var sprite = smokeSprite(p.sm_soft, smokeRgb(p));
      var aMax = (p.sm_amt / 100) * 0.35;
      var wW   = (p.sm_wisp || 0) / 100;
      // Optional floor (canvas y). Sinking smoke (negative rise speed) lands
      // on it and spreads sideways like dry ice instead of falling through.
      var floorY = env.floor ? env.floor() : Infinity;
      var spreadV = Math.max(0, -p.sm_speed) * 0.7;

      for (var i = puffs.length - 1; i >= 0; i--) {
        var q = puffs[i];
        q.age += s;
        if (q.age >= q.life) { q.dead = true; puffs.splice(i, 1); continue; }
        var ang = valueNoise(q.x * sc, q.y * sc - tt * 3, 7) * TAU * 2
                + (q.seed % 1) * (p.sm_turb / 100) * 1.5 * (1 - wW);
        if (wW > 0) {
          // A finer, faster octave curls the strand into eddies; it grows
          // with age so smoke leaves the source straight and breaks up as it rises.
          var fine = valueNoise(q.x * sc * 3.1, q.y * sc * 3.1 - tt * 6, 13) * TAU * 2;
          var mixF = wW * Math.min(1, 0.25 + q.age / q.life);
          ang = ang * (1 - mixF * 0.6) + fine * mixF * 0.6;
        }
        var tx = p.sm_drift + Math.cos(ang) * turb;
        var ty = -p.sm_speed + Math.sin(ang) * turb;
        if (pull) {
          var pdx = m.x - q.x, pdy = m.y - q.y;
          var pd = Math.sqrt(pdx * pdx + pdy * pdy) + 1;
          var pf = pull * 340 * Math.exp(-pd / 280) * Math.min(1, pd / 18);
          tx += pdx / pd * pf;
          ty += pdy / pd * pf;
        }
        // Only puffs at the floor (not ones born below it, e.g. when the Work
        // section's top edge has scrolled above the cursor) count as grounded.
        var grounded = q.y >= floorY - 2 && q.y <= floorY + 2;
        if (grounded) {
          // Pooling: no more falling, and each puff slides off to its own side.
          ty = Math.min(0, ty);
          tx += ((q.seed * 7) % 2 < 1 ? -1 : 1) * spreadV * (0.5 + (q.seed % 1));
        }
        q.vx += (tx - q.vx) * kv;
        q.vy += (ty - q.vy) * kv;
        var qy0 = q.y;
        q.x += q.vx * s;
        q.y += q.vy * s;
        // Stop a puff that sinks onto the floor from above. A puff that is
        // already below it is left where it is: snapping it up to the floor
        // is what made smoke appear far above the cursor once the Work
        // section's top had scrolled up past it.
        if (qy0 <= floorY && q.y > floorY) { q.y = floorY; if (q.vy > 0) q.vy = 0; }
      }

      ctx.save();
      var puffA = 1 - 0.85 * wW;                         // soft puffs fade out as wisps take over
      if (puffA > 0.01) {
        for (var j = 0; j < puffs.length; j++) {
          var r = puffs[j];
          var u = r.age / r.life;
          var a = aMax * Math.min(1, u / 0.12) * Math.pow(1 - u, 1.4) * puffA;
          if (a <= 0.002) continue;
          var rad = r.size * (1 + (p.sm_grow / 100) * 3 * u) * (1 - 0.3 * wW);
          ctx.globalAlpha = a;
          ctx.drawImage(sprite, r.x - rad, r.y - rad, rad * 2, rad * 2);
        }
      }

      // Wisps: each puff is joined to the one emitted just before it, so the
      // stream becomes a continuous strand that the swirl field stretches,
      // folds and curls. Drawn as smooth curves through segment midpoints,
      // a faint wide halo under a thin core, widening and fading with age.
      if (wW > 0.01) {
        var rgb = smokeRgb(p);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        var maxGap = 60 + p.sm_size * 3;
        for (var pass = 0; pass < 2; pass++) {
          ctx.strokeStyle = 'rgb(' + rgb + ')';
          for (var k = 0; k < puffs.length; k++) {
            var b = puffs[k], a0 = b.prev;
            if (!a0 || a0.dead) continue;
            var dxl = b.x - a0.x, dyl = b.y - a0.y;
            if (dxl * dxl + dyl * dyl > maxGap * maxGap) continue;
            var ub = Math.min(1, (a0.age / a0.life + b.age / b.life) / 2);
            var env2 = Math.min(1, ub / 0.06) * Math.pow(1 - ub, 1.2);
            var al = aMax * 1.5 * wW * env2;
            if (al <= 0.003) continue;
            var lw = (0.6 + p.sm_size * 0.08) * (1 + (p.sm_grow / 100) * 5 * ub);
            var c0 = a0.prev && !a0.prev.dead ? a0.prev : a0;
            var sx = (c0.x + a0.x) / 2, sy = (c0.y + a0.y) / 2;
            var ex = (a0.x + b.x) / 2, ey = (a0.y + b.y) / 2;
            if (pass === 0) { ctx.globalAlpha = al * 0.22; ctx.lineWidth = lw * 4; }
            else            { ctx.globalAlpha = al;        ctx.lineWidth = lw; }
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.quadraticCurveTo(a0.x, a0.y, ex, ey);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }


  /* ==================================================================
     Nav barrier — the lens switches off near the menu. One rectangle
     around every part of the nav plus a margin (the same rule the harness
     uses), so the lens doesn't pop back on in the gaps between items.
     ================================================================== */
  var navBarrierEls = null;
  function navBarrier(x, y) {
    if (!navBarrierEls) navBarrierEls = document.querySelectorAll('.site-nav__item, .site-nav__label');
    var l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (var i = 0; i < navBarrierEls.length; i++) {
      var rc = navBarrierEls[i].getBoundingClientRect();
      if (rc.width === 0 && rc.height === 0) continue;
      if (rc.left < l) l = rc.left;
      if (rc.top < t) t = rc.top;
      if (rc.right > r) r = rc.right;
      if (rc.bottom > b) b = rc.bottom;
    }
    if (l === Infinity) return false;
    return x >= l - 12 && x <= r + 12 && y >= t - 12 && y <= b + 12;
  }

  /* ==================================================================
     Wrapper
     ================================================================== */

  // The shipped values, as tuned in the harness (Nov 2026).
  var DEFAULTS = {
    g_spread: 74, g_depth: 5.5, g_speed: 5, g_grain: 4, g_color: 0,
    thickness: 0.4, gap: 2.5, radius: 82, thin: 0.1, spread: 70,
    lag: 40, wobble: 20, morph: 4, opacity: 22,
    r_amp: 6.5, r_wave: 430, r_speed: 40, r_chaos: 95,
    dr_amt: 17, dr_x: 86, dr_path: 490, dr_tilt: 16, dr_sparkle: 12,
    dr_scatter: 37, dr_weight: 1.4, dr_glow: 0, dr_persp: 52,
    sm_hue: 332, sm_ink: 0, sm_amt: 26, sm_rate: 143, sm_trail: 37,
    sm_speed: 112, sm_turb: 60, sm_scale: 180, sm_drift: 100, sm_size: 21,
    sm_grow: 7, sm_life: 2.6, sm_soft: 51, sm_wisp: 54,
    sm_pull: 0, sm_time: 1
  };

  var LAYER_EASE_MS = 320;

  function mount(canvas, opts) {
    opts = opts || {};
    var base = {};
    for (var k in DEFAULTS) base[k] = DEFAULTS[k];
    if (opts.params) for (var k2 in opts.params) base[k2] = opts.params[k2];

    var ctx = canvas.getContext('2d');
    var shadeCv = document.createElement('canvas');
    var shade = shadeCv.getContext('2d');
    var body = new LensBody();
    if (opts.barrier) body.barrier = opts.barrier;

    var env = { w: 0, h: 0, t: 0, dpr: 1, mouse: { x: -9999, y: -9999, inside: false } };
    // Optional (x, y) => true where the cursor should NOT emit smoke. Puffs
    // already in the air finish their life; only new ones stop.
    if (opts.noSmoke) env.noSmoke = opts.noSmoke;
    // Optional () => canvas y of a floor the smoke can settle on.
    if (opts.floor) env.floor = opts.floor;
    var plate = null;
    var start = performance.now(), last = start;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Layer mix, eased so toggles fade rather than cut.
    var want = { lens: 1, ripple: 1, grain: 1, reflection: 1, smoke: 1 };
    var mix  = { lens: 1, ripple: 1, grain: 1, reflection: 1, smoke: 1 };
    var smokeState = {};
    // page: true = a fixed, full-viewport background for the whole page. The
    // pointer is read from the window, and the field is anchored to the
    // document so scrolling carries it away like the page itself.
    var page = !!opts.page;

    function resize() {
      var r = canvas.getBoundingClientRect();
      // Phones draw at 1.5× instead of 2×: a little over half the pixels per
      // frame, which is hard to see on a small screen but easier on the
      // battery and keeps scrolling smooth on older devices.
      env.dpr = Math.min(window.devicePixelRatio || 1, TOUCH ? 1.5 : 2);
      env.w = Math.max(1, r.width);
      env.h = Math.max(1, r.height);
      canvas.width  = Math.round(env.w * env.dpr);
      canvas.height = Math.round(env.h * env.dpr);
      ctx.setTransform(env.dpr, 0, 0, env.dpr, 0, 0);
      shadeCv.width  = canvas.width;
      shadeCv.height = canvas.height;
      shade.setTransform(env.dpr, 0, 0, env.dpr, 0, 0);
      plate = buildGrainPlate(env.w, env.h);
      if (reduce || !running) render(last);
    }

    function render(now) {
      var dt = Math.min(64, now - last);
      last = now;
      env.t = reduce ? 0 : now - start;
      var ke = 1 - Math.exp(-dt / (LAYER_EASE_MS / 3));
      for (var key in mix) {
        mix[key] += (want[key] - mix[key]) * ke;
        if (Math.abs(want[key] - mix[key]) < 0.002) mix[key] = want[key];
      }
      body.want = mix.lens;

      var p = {};
      for (var k3 in base) p[k3] = base[k3];
      p.r_amp  = base.r_amp * mix.ripple;
      p.dr_amt = base.dr_amt * mix.reflection * mix.ripple;
      p.sm_amt = base.sm_amt * mix.smoke;
      // opts.scrollMap(y) can remap the page scroll the field follows — e.g.
      // hold it still while a pinned section is being scrolled through.
      env.scroll = page ? (opts.scrollMap ? opts.scrollMap(window.scrollY || 0) : (window.scrollY || 0)) : 0;

      body.step(env, reduce ? 0 : p.lag);
      ctx.clearRect(0, 0, env.w, env.h);
      drawGradientGrain(ctx, env, {
        spread: p.g_spread, depth: p.g_depth * mix.grain, speed: p.g_speed,
        grain: p.g_grain * mix.grain, color: p.g_color
      }, plate);
      var sh = null;
      if (p.dr_amt > 0.5) { sh = shade; sh.clearRect(0, 0, env.w, env.h); }
      drawLensLines(ctx, env, p, body, sh);
      if (sh) {
        if (p.dr_glow > 0) {
          ctx.globalCompositeOperation = 'multiply';
          ctx.filter = 'blur(' + p.dr_glow + 'px)';
          ctx.globalAlpha = 0.9;
          ctx.drawImage(shadeCv, 0, 0, env.w, env.h);
          ctx.filter = 'none';
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.drawImage(shadeCv, 0, 0, env.w, env.h);
      }
      if (!reduce && (p.sm_amt > 0 || (smokeState.puffs && smokeState.puffs.length))) {
        drawSmoke(ctx, env, p, smokeState);
      }
    }

    // Only animate while on screen and the tab is visible.
    var running = false, visible = true, raf = 0;
    function loop(now) {
      if (!running) return;
      render(now);
      raf = requestAnimationFrame(loop);
    }
    function sync() {
      var should = visible && !document.hidden && !reduce;
      if (should && !running) { running = true; last = performance.now(); raf = requestAnimationFrame(loop); }
      if (!should && running) { running = false; cancelAnimationFrame(raf); }
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; sync(); },
                               { rootMargin: '100px' }).observe(canvas);
    }
    document.addEventListener('visibilitychange', sync);

    // Pointer, local to the canvas. `track` is the element whose hover turns
    // the lens on (the canvas itself unless told otherwise).
    var track = opts.track || canvas;
    function onMove(e) {
      var r = canvas.getBoundingClientRect();
      env.mouse.x = e.clientX - r.left;
      env.mouse.y = e.clientY - r.top;
      if (reduce) render(performance.now());
    }
    if (TOUCH) {
      // Touch screens get the ambient background only: no lens and no smoke
      // following the finger. (The finger-drawn smoke version is kept in
      // _backups/liquid-bg.with-touch-smoke.js.)
      if (page && reduce) window.addEventListener('scroll', function () { render(performance.now()); }, { passive: true });
    } else if (page) {
      window.addEventListener('pointermove', function (e) { onMove(e); env.mouse.inside = true; }, { passive: true });
      document.documentElement.addEventListener('pointerleave', function () { env.mouse.inside = false; });
      if (reduce) window.addEventListener('scroll', function () { render(performance.now()); }, { passive: true });
    } else {
      track.addEventListener('pointermove', onMove);
      track.addEventListener('pointerenter', function (e) { onMove(e); env.mouse.inside = true; });
      track.addEventListener('pointerleave', function () { env.mouse.inside = false; });
    }

    if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas);
    else window.addEventListener('resize', resize);
    resize();
    sync();

    return {
      layer: function (name, on) { if (name in want) want[name] = on ? 1 : 0; if (!running) render(performance.now()); },
      set: function (k, v) { base[k] = v; if (!running) render(performance.now()); },
      params: base
    };
  }

  window.LiquidBG = { mount: mount, defaults: DEFAULTS, navBarrier: navBarrier };
})();
