import { createPixels } from './pixels.js';

const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const control = document.querySelector('.motion-control');
const menuToggle = document.querySelector('.menu-toggle');
const navigation = document.querySelector('#primary-nav');
if (menuToggle && navigation) {
  const header = menuToggle.parentElement;
  function setMenu(open) {
    header.classList.toggle('menu-open', open);
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
  header.classList.add('menu-ready');
  menuToggle.hidden = false;
  menuToggle.addEventListener('click', () => setMenu(menuToggle.getAttribute('aria-expanded') !== 'true'));
  navigation.addEventListener('click', event => {
    if (event.target.closest('a')) setMenu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menuToggle.getAttribute('aria-expanded') === 'true') {
      setMenu(false);
      menuToggle.focus();
    }
  });
  document.addEventListener('pointerdown', event => {
    if (!header.contains(event.target)) setMenu(false);
  });
}

const hero = document.querySelector('.hero');
const orbitTrack = hero?.querySelector('.orbit-track');
const heroCanvas = hero?.querySelector('.pixel-field');
const heroLogo = hero?.querySelector('.hero-logo');
const heroCopy = hero?.querySelector('.hero-copy');
const orbit = [...document.querySelectorAll('.orbit-item')];
// Keep six slots on each track; bounded individual drift prevents bunching.
const orbitMotion = orbit.map(() => ({ lag: 0, reveal: 0 }));
let orbitTime = 0;
const rail = document.querySelector('.rail-fill');
const marker = document.querySelector('.rail-marker');
const railCaption = document.querySelector('.rail-caption');
const railPercent = document.querySelector('.rail-percent');
const links = [...document.querySelectorAll('.section-index a')];
const sections = links.map(link => document.querySelector(link.hash));
const panels = [...document.querySelectorAll('.module-visual,.feature-art,.detail-art')];
let pixelAttempted = !motion.matches;
let renderPixels = pixelAttempted ? createPixels(heroCanvas) : null;
let paused = false;
let introStart = null;
let introProgress = 1;
let elapsed = 0;
let lastTime = 0;
let frame = 0;
let heroVisible = false;
let lastPixelFrame = -Infinity;
let panelsObserved = false;
let orbitWidth = 0, orbitHeight = 0, orbitSize = 0;
let logoClearX = 0, logoClearY = 0;
let lastTrailPower = -1;
let previousScroll = window.scrollY || 0;
let previousScrollTime = performance.now();
let scrollEnergy = 0;
let scrollBoost = 0;
let pointerX = 0, pointerY = 0, x = 0, y = 0;

const observer = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.target === hero) {
      heroVisible = entry.isIntersecting;
      hero.classList.toggle('offscreen', !heroVisible);
    } else {
      entry.target.classList.toggle('pixel-visible', entry.isIntersecting);
    }
  }
  schedule();
});
function observePanels() {
  const desktop = window.innerWidth > 760;
  if (desktop === panelsObserved) return;
  panelsObserved = desktop;
  panels.forEach(panel => {
    if (desktop) observer.observe(panel);
    else { observer.unobserve(panel); panel.classList.remove('pixel-visible'); }
  });
}
observePanels();
if (hero) {
  orbitTrack.classList.add('kinetic');
  if (!motion.matches) {
    introStart = performance.now();
    introProgress = 0;
    hero.classList.add('intro-ready');
  }
  hero.addEventListener('focusin', () => {
    finishIntro();
    positionOrbit(0);
  }, { once: true });
  const logo = heroLogo;
  hero.classList.add('logo-ready');
  [...orbit, logo].forEach(item => {
    item.addEventListener('pointermove', event => {
      const rect = item.getBoundingClientRect();
      const dx = (event.clientX - rect.left) / rect.width * 2 - 1;
      const dy = (event.clientY - rect.top) / rect.height * 2 - 1;
      item.style.setProperty('--tilt-x', (dy * -10) + 'deg');
      item.style.setProperty('--tilt-y', (dx * 10) + 'deg');
      item.style.setProperty('--hover-x', (dx * 4) + 'px');
      item.style.setProperty('--hover-y', (dy * 4 - 3) + 'px');
    });
    item.addEventListener('pointerleave', () => {
      for (const prop of ['--tilt-x', '--tilt-y', '--hover-x', '--hover-y']) item.style.removeProperty(prop);
    });
  });
  observer.observe(hero);
  new ResizeObserver(() => { measureOrbit(); positionOrbit(0); }).observe(hero);
  hero.addEventListener('pointermove', event => {
    const rect = hero.getBoundingClientRect();
    pointerX = (event.clientX - rect.left) / rect.width * 2 - 1;
    pointerY = (event.clientY - rect.top) / rect.height * 2 - 1;
    if (!paused && !motion.matches) {
      logo.style.setProperty('--logo-x', (pointerX * 7) + 'px');
      logo.style.setProperty('--logo-y', (pointerY * 7) + 'px');
    }
  });
  hero.addEventListener('pointerleave', () => {
    pointerX = pointerY = 0;
    logo.style.removeProperty('--logo-x');
    logo.style.removeProperty('--logo-y');
  });
}

function updateSection() {
  if (!links.length || window.innerWidth <= 1200) return;
  const tops = sections.map(section => section.getBoundingClientRect().top);
  const index = tops.findLastIndex(top => top <= window.innerHeight * .5);
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const progress = max > 0 ? Math.max(0, Math.min(1, window.scrollY / max)) : 0;
  rail.style.transform = 'scaleY(' + progress + ')';
  marker.style.top = (progress * 100) + '%';
  const active = progress >= .99 ? links.length - 1 : Math.max(index, 0);
  const label = links[active].textContent;
  if (railCaption.textContent !== label) {
    railCaption.textContent = label;
    if (!paused && !motion.matches) railCaption.animate([{ opacity: .1, transform: 'translateX(8px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.22,1,.36,1)' });
  }
  railPercent.textContent = String(Math.round(progress * 100)).padStart(2, '0') + '%';
  links.forEach((link, i) => {
    const start = tops[i] + window.scrollY;
    link.style.top = (max > 0 ? Math.max(0, Math.min(1, start / max)) * 100 : 0) + '%';
    if (i === active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
}
window.addEventListener('wheel', event => {
  if (paused || motion.matches || !heroVisible) return;
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
  scrollEnergy = Math.max(scrollEnergy, Math.min(9, Math.abs(event.deltaY) * unit / 16));
}, { passive: true });
window.addEventListener('scroll', () => {
  const scroll = window.scrollY;
  const now = performance.now();
  const velocity = Math.abs(scroll - previousScroll) / Math.max(16, now - previousScrollTime) * 1000;
  if (heroVisible && !paused && !motion.matches) scrollEnergy = Math.max(scrollEnergy, Math.min(9, velocity / 170));
  previousScroll = scroll;
  previousScrollTime = now;
  updateSection();
}, { passive: true });
window.addEventListener('resize', () => { updateSection(); measureOrbit(); positionOrbit(0); observePanels(); });
updateSection();

function finishIntro() {
  introStart = null;
  introProgress = 1;
  hero?.classList.remove('intro-ready');
}

function measureOrbit() {
  if (!hero) return;
  orbitWidth = hero.clientWidth;
  orbitHeight = hero.clientHeight;
  orbitSize = orbit[0]?.offsetWidth || 0;
  if (orbitWidth <= 760) return;
  const padding = orbitSize * .7 + 26;
  const left = heroCopy.offsetLeft + heroLogo.offsetLeft - orbitWidth / 2;
  const top = heroCopy.offsetTop + heroLogo.offsetTop - orbitHeight / 2;
  logoClearX = Math.max(Math.abs(left), Math.abs(left + heroLogo.offsetWidth)) + padding;
  logoClearY = Math.max(Math.abs(top), Math.abs(top + heroLogo.offsetHeight)) + padding;
}
function positionOrbit(dt) {
  if (orbitWidth <= 760 || !orbitHeight) return;
  const width = orbitWidth;
  const height = orbitHeight;
  orbitTime += dt;
  const time = orbitTime;
  const trailPower = Math.max(0, Math.min(1, (introProgress - .35) / .6));
  if (trailPower !== lastTrailPower) {
    orbitTrack.style.setProperty('--trail-power', String(trailPower));
    lastTrailPower = trailPower;
  }
  const iconSize = orbitSize;
  const trackGap = Math.max(145, iconSize * 1.65);
  const innerX = Math.max(width * .35, iconSize * 2.4, logoClearX * 1.4);
  // Route the inner ellipse outside the padded logo rectangle; the outer ellipse is wider.
  const safeY = (logoClearY + 8) / Math.sqrt(1 - (logoClearX / innerX) ** 2);
  const innerY = Math.max(height * .45, iconSize * 2.4, safeY);
  orbit.forEach((item, index) => {
    const state = orbitMotion[index];
    const hovered = item.matches(':hover, :focus-visible');
    state.lag += ((hovered ? .035 : 0) - state.lag) * (1 - Math.exp(-dt * 1.5));
    const ring = index % 2;
    const direction = ring ? -1 : 1;
    const rate = ring ? .105 : .135;
    const angle = index * Math.PI / 6 + direction * (time * rate - state.lag) + Math.sin(time * .31 + index * 1.8) * .065;
    const depth = (Math.sin(time * .42 + index * 1.7) + 1) / 2;
    const radiusX = (ring ? Math.max(width * .56, innerX + trackGap) : innerX) * (1 + .016 * Math.sin(time * .47 + index * .8));
    const radiusY = (ring ? Math.max(height * .68, innerY + trackGap) : innerY) * (1 + .016 * Math.sin(time * .39 + index * .8));
    let px = Math.cos(angle) * radiusX + x * 12 + Math.sin(time * .65 + index * 2.3) * 4;
    let py = Math.sin(angle) * radiusY + y * 12 + Math.cos(time * .53 + index * 1.9) * 4;
    const scale = .76 + depth * .3;
    const margin = iconSize * .6 + 8;
    const focused = item.matches(':focus-visible');
    // Off-panel emblems remain in motion; keyboard focus stays visible.
    if (focused) {
      px = Math.max(-width / 2 + margin, Math.min(width / 2 - margin, px));
      py = Math.max(-height / 2 + margin, Math.min(height / 2 - margin, py));
      if (Math.abs(px) < logoClearX && Math.abs(py) < logoClearY) px = (px < 0 ? -1 : 1) * logoClearX;
    }
    // Match the shader's radial ignition front at the moving emblem's center.
    if (state.reveal < 1) {
      const ignition = Math.min(.94, Math.hypot(px * 2 / width, py * 2 / height) * Math.SQRT1_2 * .94 + .03);
      state.reveal = introProgress >= 1 ? 1 : Math.max(state.reveal, Math.max(0, Math.min(1, (introProgress - ignition) / .06)));
    }
    const visibility = state.reveal > 0 ? 'visible' : 'hidden';
    if (item.style.visibility !== visibility) item.style.visibility = visibility;
    const tabIndex = state.reveal > .2 && (focused || (Math.abs(px) < width / 2 - margin && Math.abs(py) < height / 2 - margin)) ? 0 : -1;
    if (item.tabIndex !== tabIndex) item.tabIndex = tabIndex;
    item.style.transform = 'translate(' + px + 'px,' + py + 'px) scale(' + scale + ') rotate(' + (Math.sin(time * .34 + index) * 5) + 'deg)';
    item.style.opacity = (hovered ? 1 : .67 + depth * .33) * state.reveal;
  });
}

function tick(now) {
  frame = 0;
  if (paused || motion.matches || document.hidden) return;
  const dt = lastTime ? Math.min(.05, (now - lastTime) / 1000) : 0;
  lastTime = now;
  if (introStart !== null) {
    introProgress = Math.max(0, Math.min(1, (now - introStart - 1800) / 2200));
    if (introProgress >= 1) finishIntro();
  }
  scrollEnergy *= Math.exp(-dt * 1.6);
  scrollBoost += (scrollEnergy - scrollBoost) * (1 - Math.exp(-dt * 14));
  elapsed += dt * (1 + scrollBoost * .2);
  x += (pointerX - x) * .065;
  y += (pointerY - y) * .065;
  if (heroVisible) positionOrbit(dt * (1 + scrollBoost));
  // Pixel art does not need display-rate updates, while emblem transforms remain fluid.
  const pixelInterval = orbitWidth <= 760 ? 1000 / 24 : 1000 / 30;
  if (heroVisible && renderPixels && now - lastPixelFrame >= pixelInterval - 1) {
    renderPixels(elapsed, x, y, introProgress);
    lastPixelFrame = now;
  }
  schedule();
}
function schedule() {
  if (!frame && !paused && !motion.matches && !document.hidden && heroVisible) frame = requestAnimationFrame(tick);
  else if (!heroVisible) lastTime = 0;
}
function updateMotion() {
  document.body.classList.toggle('motion-paused', paused || motion.matches);
  control.hidden = motion.matches;
  control.textContent = paused ? 'Play motion' : 'Pause motion';
  control.setAttribute('aria-pressed', String(paused));
  if (paused || motion.matches) {
    finishIntro();
    positionOrbit(0);
    if (heroVisible && !motion.matches) renderPixels?.(elapsed, x, y, 1);
    if (motion.matches) heroCanvas?.classList.remove('ready');
    cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
    scrollBoost = scrollEnergy = 0;
  } else {
    if (hero && !pixelAttempted) {
      pixelAttempted = true;
      renderPixels = createPixels(heroCanvas);
    }
    schedule();
  }
}
control.addEventListener('click', () => { paused = !paused; updateMotion(); });
motion.addEventListener('change', updateMotion);
document.addEventListener('visibilitychange', () => { lastTime = 0; schedule(); });
measureOrbit();
positionOrbit(0);
updateMotion();

const filters = document.querySelector('.filters');
if (filters) {
  filters.hidden = false;
  const cards = [...document.querySelectorAll('.module-list li')];
  filters.addEventListener('click', event => {
    const button = event.target.closest('[data-filter]');
    if (!button) return;
    const category = button.dataset.filter;
    document.querySelector('.module-list').classList.toggle('filtered', category !== 'All');
    filters.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    cards.forEach(card => {
      card.hidden = category !== 'All' && card.dataset.category !== category;
      if (!card.hidden && !paused && !motion.matches && window.innerWidth > 760) card.animate([{ opacity: .3, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 250 });
    });
    filters.querySelector('.filter-count').textContent = cards.filter(card => !card.hidden).length + ' modules';
  });
}
const reveal = new IntersectionObserver(entries => {
  for (const entry of entries) if (entry.isIntersecting) {
    reveal.unobserve(entry.target);
    if (!paused && !motion.matches) entry.target.animate([{ opacity: .55, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 500, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}, { threshold: .12 });
if (window.innerWidth > 760) document.querySelectorAll('.section-head,.module-list li,.next-grid a,.detail-grid,.gallery figure').forEach(item => reveal.observe(item));
