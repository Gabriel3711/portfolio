// ============================================================
// NAVIGATION
// ============================================================

const toggle = document.querySelector('.nav__toggle');
const mobileNav = document.querySelector('.nav__mobile');

if (toggle && mobileNav) {
  toggle.addEventListener('click', () => {
    const open = toggle.classList.toggle('open');
    mobileNav.classList.toggle('open', open);
    document.body.style.overflow = open ? 'hidden' : '';
  });

  // Close on link click
  mobileNav.querySelectorAll('a').forEach(a => {
    a.addEventListener('click', () => {
      toggle.classList.remove('open');
      mobileNav.classList.remove('open');
      document.body.style.overflow = '';
    });
  });
}

// Active nav link
const currentPath = window.location.pathname.replace(/\/$/, '') || '/';
document.querySelectorAll('.nav__links a').forEach(a => {
  const href = a.getAttribute('href').replace(/\/$/, '') || '/';
  if (href === currentPath || (href !== '/' && currentPath.startsWith(href))) {
    a.classList.add('active');
  }
});

// ============================================================
// SCROLL FADE-IN
// ============================================================

const observer = new IntersectionObserver(
  entries => {
    entries.forEach(e => {
      if (e.isIntersecting) {
        e.target.classList.add('visible');
        observer.unobserve(e.target);
      }
    });
  },
  { threshold: 0.12 }
);

document.querySelectorAll('.fade-in').forEach(el => observer.observe(el));

// ============================================================
// BUTTON RIPPLE EFFECT
// ============================================================

document.querySelectorAll('.btn').forEach(btn => {
  btn.addEventListener('click', function(e) {
    const ripple = document.createElement('span');
    ripple.style.cssText = `
      position: absolute;
      border-radius: 50%;
      background: rgba(255,255,255,0.25);
      width: 80px;
      height: 80px;
      margin-top: -40px;
      margin-left: -40px;
      left: ${e.offsetX}px;
      top: ${e.offsetY}px;
      animation: ripple 0.5s ease-out forwards;
      pointer-events: none;
    `;
    this.appendChild(ripple);
    setTimeout(() => ripple.remove(), 600);
  });
});

// ============================================================
// PROJECT TILE CURSOR EFFECT
// ============================================================

document.querySelectorAll('.project-tile').forEach(tile => {
  tile.addEventListener('mousemove', e => {
    const rect = tile.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width - 0.5) * 6;
    const y = ((e.clientY - rect.top) / rect.height - 0.5) * 4;
    tile.style.transform = `translateY(-3px) rotateX(${-y}deg) rotateY(${x}deg)`;
  });

  tile.addEventListener('mouseleave', () => {
    tile.style.transform = '';
    tile.style.transition = 'transform 0.4s ease, box-shadow 0.2s ease';
    setTimeout(() => { tile.style.transition = ''; }, 400);
  });
});
