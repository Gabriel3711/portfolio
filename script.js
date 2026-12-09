// ============================================================
// NAVIGATION — mobile toggle
// ============================================================

const toggle = document.querySelector('.nav__toggle');
const mobileNav = document.querySelector('.nav__mobile');

if (toggle && mobileNav) {
  toggle.addEventListener('click', () => {
    const isOpen = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!isOpen));
    toggle.classList.toggle('open', !isOpen);
    mobileNav.classList.toggle('open', !isOpen);
    mobileNav.setAttribute('aria-hidden', String(isOpen));
    document.body.style.overflow = isOpen ? '' : 'hidden';
  });

  mobileNav.querySelectorAll('a').forEach(a => {
    a.addEventListener('click', () => {
      toggle.setAttribute('aria-expanded', 'false');
      toggle.classList.remove('open');
      mobileNav.classList.remove('open');
      mobileNav.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    });
  });
}

// Active nav link highlight
const path = window.location.pathname;
document.querySelectorAll('.nav__links a').forEach(a => {
  const href = a.getAttribute('href');
  const isHome = (path === '/' || path.endsWith('index.html')) && (href === 'index.html' || href === '/');
  const isMatch = !isHome && href && path.includes(href.replace('.html', ''));
  if (isHome || isMatch) a.classList.add('active');
});

// ============================================================
// SCROLL FADE-IN
// ============================================================

const fadeObserver = new IntersectionObserver(
  entries => {
    entries.forEach(e => {
      if (e.isIntersecting) {
        e.target.classList.add('visible');
        fadeObserver.unobserve(e.target);
      }
    });
  },
  // threshold: 0 (not 0.1) — a 0.1 threshold requires 10% of the element's
  // OWN total area to be inside the viewport before it counts as
  // intersecting. That's fine for normal-sized blocks, but very tall
  // sections (e.g. stacked full-height mobile screenshots) can have a total
  // height several times the viewport height, so even filling the entire
  // viewport with the element never reaches 10% of its area — it would
  // never intersect and would stay invisible forever. threshold: 0 fires as
  // soon as any part of the element enters, which still respects the
  // rootMargin's "trigger slightly before it reaches the bottom" easing.
  { threshold: 0, rootMargin: '0px 0px -40px 0px' }
);

document.querySelectorAll('.fade-in').forEach(el => {
  // Stagger project items
  const item = el.closest('.project-item');
  if (item) {
    const siblings = [...item.parentElement.children];
    const idx = siblings.indexOf(item);
    el.style.transitionDelay = `${idx * 70}ms`;
  }
  fadeObserver.observe(el);
});

// ============================================================
// BUTTON RIPPLE MICRO-INTERACTION
// ============================================================

document.querySelectorAll('.btn').forEach(btn => {
  btn.addEventListener('pointerdown', function(e) {
    const rect = this.getBoundingClientRect();
    const ripple = document.createElement('span');
    const size = Math.max(rect.width, rect.height) * 2;
    ripple.style.cssText = `
      position: absolute;
      border-radius: 50%;
      background: rgba(255,255,255,0.2);
      width: ${size}px;
      height: ${size}px;
      left: ${e.clientX - rect.left - size / 2}px;
      top: ${e.clientY - rect.top - size / 2}px;
      animation: ripple 0.55s ease-out forwards;
      pointer-events: none;
    `;
    this.appendChild(ripple);
    setTimeout(() => ripple.remove(), 600);
  });
});

// ============================================================
// PROJECT LOGO HOVER — subtle glow pulse on dark bg
// ============================================================

document.querySelectorAll('.project-item__link').forEach(link => {
  const img = link.querySelector('img');
  if (!img) return;

  link.addEventListener('mouseenter', () => {
    img.style.filter = 'brightness(1.08)';
  });

  link.addEventListener('mouseleave', () => {
    img.style.filter = '';
  });
});
