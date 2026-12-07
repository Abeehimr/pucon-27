import { createPixels } from './pixels.js';

const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const control = document.querySelector('.motion-control');
const hero = document.querySelector('.hero');
const orbit = [...document.querySelectorAll('.orbit-item')];
const orbitStage = document.querySelector('.orbit-stage');
const rail = document.querySelector('.rail-fill');
const marker = document.querySelector('.rail-marker');
const links = [...document.querySelectorAll('.section-index a')];
const sections = links.map(link => document.querySelector(link.hash));
const visible = new Set();
const canvases = [...document.querySelectorAll('.pixel-field')];
const renderPixels = createPixels();
if (!renderPixels) document.body.classList.add('pixel-fallback');
let paused = false;
let elapsed = 0;
let orbitTime = 0;
let lastTime = 0;
let frame = 0;
let heroVisible = false;
let lastPanelFrame = 0;
let pointerX = 0, pointerY = 0, x = 0, y = 0;

const observer = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.target === hero) {
      heroVisible = entry.isIntersecting;
      hero.classList.toggle('offscreen', !heroVisible);
    } else {
      entry.target.parentElement.classList.toggle('pixel-visible', entry.isIntersecting);
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    }
  }
  schedule();
});
canvases.forEach(canvas => observer.observe(canvas));
if (hero) {
  hero.querySelector(".orbit-track").classList.add("kinetic");
  observer.observe(hero);
  hero.addEventListener('pointermove', event => {
    const rect = hero.getBoundingClientRect();
    pointerX = (event.clientX - rect.left) / rect.width * 2 - 1;
    pointerY = (event.clientY - rect.top) / rect.height * 2 - 1;
  });
  hero.addEventListener('pointerleave', () => { pointerX = pointerY = 0; });
}

function updateSection() {
  if (!links.length) return;
  const index = sections.findLastIndex(section => section.getBoundingClientRect().top <= window.innerHeight * .5);
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const progress = max > 0 ? Math.min(1, scrollY / max) : 0;
  rail.style.transform = 'scaleY(' + progress + ')';
  marker.style.top = (progress * 100) + '%';
  links.forEach((link, i) => {
    if (i === (progress >= .99 ? links.length - 1 : Math.max(index, 0))) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
}
window.addEventListener('scroll', updateSection, { passive: true });
window.addEventListener('resize', () => { updateSection(); positionOrbit(orbitTime); });
updateSection();

function positionOrbit(time) {
  if (!hero) return;
  const width = hero.clientWidth;
  const height = hero.clientHeight;
  orbit.forEach((item, index) => {
    const ring = index % 2;
    const angle = index * Math.PI / 6 + time * (ring ? -.22 : .29);
    const depth = (Math.sin(angle * 2 + index) + 1) / 2;
    const drift = 1 + .065 * Math.sin(time * .75 + index * .8);
    const margin = item.offsetWidth * .6 + 8;
    const radiusX = Math.max(0, Math.min(width * (ring ? .39 : .44) * drift, width / 2 - margin, 710));
    const radiusY = Math.max(0, Math.min(height * (ring ? .36 : .42) * drift, height / 2 - margin));
    let px = Math.cos(angle) * radiusX + x * 12;
    let py = Math.sin(angle) * radiusY + y * 12;
    if (width <= 760) {
      px = (index % 6 - 2.5) * (width / 6) + Math.sin(time + index) * 3;
      py = (index < 6 ? -1 : 1) * (height / 2 - margin - 12) + Math.cos(time + index) * 5;
    }
    item.style.transform = 'translate(' + px + 'px,' + py + 'px) scale(' + (.68 + depth * .4) + ') rotate(' + (Math.sin(angle) * 9) + 'deg)';
    item.style.opacity = .67 + depth * .33;
  });
}

function tick(now) {
  frame = 0;
  if (paused || motion.matches || document.hidden) return;
  const dt = lastTime ? Math.min(.05, (now - lastTime) / 1000) : 0;
  lastTime = now;
  elapsed += dt;
  x += (pointerX - x) * .065;
  y += (pointerY - y) * .065;
  if (heroVisible && !orbitStage.matches(':hover, :focus-within')) {
    orbitTime += dt;
    positionOrbit(orbitTime);
  }
  if (renderPixels) {
    for (const canvas of visible) {
      if (canvas.closest('.hero') || now - lastPanelFrame >= 33) {
        renderPixels(canvas, elapsed + canvases.indexOf(canvas) * .23, x, y);
      }
    }
    if (now - lastPanelFrame >= 33) lastPanelFrame = now;
  }
  schedule();
}
function schedule() {
  if (!frame && !paused && !motion.matches && !document.hidden && (heroVisible || (renderPixels && visible.size))) frame = requestAnimationFrame(tick);
  else if (!heroVisible && !visible.size) lastTime = 0;
}
function updateMotion() {
  document.body.classList.toggle('motion-paused', paused || motion.matches);
  control.hidden = motion.matches;
  control.textContent = paused ? 'Play motion' : 'Pause motion';
  control.setAttribute('aria-pressed', String(paused));
  if (paused || motion.matches) {
    cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
  } else schedule();
}
control.addEventListener('click', () => { paused = !paused; updateMotion(); });
motion.addEventListener('change', updateMotion);
document.addEventListener('visibilitychange', () => { lastTime = 0; schedule(); });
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
      if (!card.hidden && !paused && !motion.matches) card.animate([{ opacity: .3, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 250 });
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
document.querySelectorAll('.section-head,.module-list li,.next-grid a,.detail-grid,.gallery figure').forEach(item => reveal.observe(item));
