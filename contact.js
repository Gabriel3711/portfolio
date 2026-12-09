/* Contact panel.
 *
 * Clicking Contact in the vertical nav grows a rectangle out of that square's
 * lower-left corner. The panel stays pinned there — its top-right corner is the
 * square's bottom-left corner — and it is an email form. On send it hands
 * itself over to the background grid: the dots fill in underneath it, the panel
 * fades off them, and a wave runs back out of the corner it grew from and takes
 * the dots with it. That last part lives in grid-bg.js, which exposes it as
 * window.gridBgDissolve.
 *
 * Vertical nav only. Once the page is scrolled the nav goes horizontal and the
 * squares sit in a row along the top, where "below and to the left" is not a
 * free corner of the screen — so in that state the link stays a plain mailto:,
 * which is what it was before this file existed.
 */
(function () {
  'use strict';

  // Where a submitted message goes.
  //
  // This site is static — there is no server here to receive a POST — so out of
  // the box this is empty and Send composes a mailto: instead, which is exactly
  // what the Contact link did before. That means the message leaves through the
  // visitor's own mail client and the panel can't know whether it was really
  // sent; the dissolve plays either way, because it is the acknowledgement of
  // the click, not of delivery.
  //
  // Point this at a form service (Formspree, Basin, a Worker, anything that
  // accepts a JSON or form POST) and Send will submit to it directly, the
  // visitor never leaving the page.
  var ENDPOINT = 'https://formspree.io/f/xwlbveqb';

  var TO = 'gabrielgglasser@gmail.com';

  // Long enough for the grid to have come up under the panel before the node is
  // pulled — the dissolve's own hold beat is 0.42s, and the panel's fade is
  // 400ms, so the teardown has to outlast both or the box would vanish while
  // still visible.
  var TEARDOWN_MS = 900;

  var link  = document.querySelector('.site-nav [data-contact]');
  var panel = document.getElementById('contact-panel');
  if (!link || !panel) return;

  var nav = link.closest('.site-nav');
  var square = link.querySelector('.site-nav__square');
  var open = false;

  function horizontal() {
    return nav.classList.contains('site-nav--horizontal');
  }

  // Pin the panel's top-right corner to the square's bottom-left corner.
  //
  // Anchored by `right` and `top` rather than `left` — the panel's width is
  // fixed and its left edge is free to fall where it falls, but the joined
  // corner has to be exact. `right` is measured from the viewport's right edge,
  // which is what the square's left edge is a fixed distance from (the nav is
  // itself pinned right), so the join survives a resize without re-measuring.
  function place() {
    var b = square.getBoundingClientRect();
    panel.style.right = (window.innerWidth - b.left) + 'px';
    panel.style.top = b.bottom + 'px';
    // On a narrow phone the 332px panel would run off the left edge; keep it
    // 16px clear of it instead (its width is otherwise unchanged).
    panel.style.maxWidth = Math.max(200, b.left - 16) + 'px';
  }

  function show() {
    panel.hidden = false;
    place();
    // Two frames: one for the browser to take the un-hidden element with its
    // collapsed clip, one to start the transition from it. Applying the class
    // in the same frame as `hidden = false` skips the animation entirely.
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        panel.classList.add('contact-panel--open');
      });
    });
    open = true;
  }

  function hide() {
    panel.classList.remove('contact-panel--open');
    open = false;
    // Wait out the clip transition before hiding, or the collapse is skipped.
    setTimeout(function () {
      if (!open) { panel.hidden = true; reset(); }
    }, 440);
  }

  function reset() {
    panel.classList.remove('contact-panel--sent');
    panel.style.opacity = '';
    panel.reset();
  }

  link.addEventListener('click', function (e) {
    if (horizontal()) return;      // let the mailto: through
    e.preventDefault();
    if (open) hide(); else show();
  });

  // Click-away and Escape. The panel is a small thing hanging off a nav item,
  // so it should behave like a menu: anything that isn't it dismisses it.
  document.addEventListener('mousedown', function (e) {
    if (!open) return;
    if (panel.contains(e.target) || link.contains(e.target)) return;
    hide();
  });

  document.addEventListener('keydown', function (e) {
    if (open && e.key === 'Escape') hide();
  });

  // The nav flips to horizontal on scroll, and the panel's anchor goes with it.
  // Rather than try to follow the square across that change, close.
  window.addEventListener('scroll', function () {
    if (open && horizontal()) hide();
  }, { passive: true });

  window.addEventListener('resize', function () {
    if (open) place();
  });

  panel.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!panel.checkValidity()) { panel.reportValidity(); return; }

    var data = new FormData(panel);
    data.append('_subject', 'Portfolio enquiry' +
      (data.get('name') ? ' — ' + data.get('name') : ''));

    function viaMail() {
      var body = data.get('message') + '\n\n' + data.get('email');
      window.location.href = 'mailto:' + TO +
        '?subject=' + encodeURIComponent(data.get('_subject')) +
        '&body=' + encodeURIComponent(body);
    }

    if (!ENDPOINT) { viaMail(); dissolve(); return; }

    // Wait for the form service to confirm before playing the dissolve, so the
    // "sent" animation only ever means the message really arrived. If it
    // fails (offline, service down), fall back to the visitor's mail app with
    // the message filled in, so nothing they typed is lost.
    var btn = panel.querySelector('.contact-panel__send');
    var label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Sending…';
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: data
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      dissolve();
    }).catch(function (err) {
      console.warn('Contact form POST failed, falling back to mailto:', err);
      viaMail();
      dissolve();
    }).then(function () {
      btn.disabled = false;
      btn.textContent = label;
    });
  });

  // Hand the panel to the grid.
  //
  // The rect is read before anything is touched, because the moment the fade
  // class lands the box is on its way out and the grid needs to know where the
  // panel *was*. The wave's origin is the top-right corner — the one it grew
  // from — so it retreats into the nav square rather than away from it.
  function dissolve() {
    var b = panel.getBoundingClientRect();

    if (window.gridBgDissolve) window.gridBgDissolve(b, b.right, b.top);

    panel.classList.add('contact-panel--sent');
    open = false;

    setTimeout(function () {
      panel.hidden = true;
      panel.classList.remove('contact-panel--open');
      reset();
    }, TEARDOWN_MS);
  }
}());
