/* case-split.js — fade in .case-split__visual elements as they scroll into
   view, using the Intersection Observer API only (no scroll listeners).

   Each visual starts at opacity 0 (set in CSS) and receives the
   .is-visible class the first time it enters the viewport, triggering a
   500ms ease-in opacity transition. Each visual is observed independently,
   so every copy/visual row animates on its own as the user reaches it. */
(function () {
  'use strict';

  var visuals = document.querySelectorAll('.case-split__visual');
  if (!visuals.length) return;

  // Graceful fallback: if IO isn't supported, reveal everything immediately.
  if (!('IntersectionObserver' in window)) {
    document.documentElement.classList.add('no-io');
    return;
  }

  var observer = new IntersectionObserver(function (entries, obs) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        obs.unobserve(entry.target);   // fade once, then stop watching
      }
    });
  }, {
    threshold: 0.15,                    // ~15% of the visual is on screen
    rootMargin: '0px 0px -10% 0px'      // trigger slightly before the bottom edge
  });

  visuals.forEach(function (v) { observer.observe(v); });
})();
