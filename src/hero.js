import { BayerAuroraCanvas } from './dither-engine.js';

const canvas = document.querySelector('.hero-art canvas');
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
if (canvas && !motion.matches && canvas.getContext('2d')) {
  const aurora = new BayerAuroraCanvas(canvas, { cellPitch: 5 });
  aurora.start();
  canvas.classList.add('ready');
  const observer = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting && !motion.matches) aurora.start();
    else aurora.stop();
  });
  observer.observe(canvas);
  motion.addEventListener('change', () => {
    aurora.stop();
    canvas.classList.toggle('ready', !motion.matches);
    if (!motion.matches) aurora.start();
  });
}
