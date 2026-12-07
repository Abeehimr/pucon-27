/**
 * PUCON '27 — Ordered Bayer 8x8 Per-Channel RGB Dithering Engine
 * Reproduces the exact macro-pixel quantized iridescent spectrum from
 * .data/coming-soon.png and .data/pucon.vectorcraft (imge7cf28161c1d5e2d.png),
 * using chromatic palette interpolation (zero white blowout so white vector
 * linework maintains razor legibility over every curve).
 */

const BAYER_8X8 = new Float32Array([
   0, 32,  8, 40,  2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44,  4, 36, 14, 46,  6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
   3, 35, 11, 43,  1, 33,  9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47,  7, 39, 13, 45,  5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
].map((v) => v / 64 - 0.5));

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function mix(a, b, t) {
  return a + (b - a) * clamp01(t);
}

/**
 * Evaluates PUCON '27's exact 5-stop chromatic aurora plasma at normalized (u, v) in [0, 1].
 * Faithfully mirrors coming-soon.png:
 * - Deep obsidian vertical darkness seams on far-left & right-of-center
 * - Rich saturated cobalt (#050582) and indigo (#4E4FD8) body behind the cyborg silhouette
 * - Electric cyan (#1CE4F2) plumes at upper-center crown & lower-left edge
 * - Ultraviolet magenta (#A933E6) fringes flanking the plumes
 * - Crisp solar gold (#F4D348) tightly concentrated on top-center & bottom-edge rims
 */
function sampleAuroraRGB(u, v, t, mx, my) {
  const driftA = Math.sin(t * 0.38) * 0.035;
  const driftB = Math.cos(t * 0.31) * 0.03;
  const px = (mx - 0.52) * 0.09;
  const py = (my - 0.38) * 0.06;

  // Vertical dark obsidian troughs (signature vertical drapery of aurora-poster-dithered.png)
  const troughLeft = Math.exp(-Math.pow((u - (0.17 + driftA * 0.6)) * 7.8, 2) - Math.pow((v - 0.25) * 1.15, 2));
  const troughRight = Math.exp(-Math.pow((u - (0.74 + driftB * 0.6)) * 9.5, 2));

  // Start from Deep Cobalt (#050582) -> Electric Indigo (#3C3CC8) undulating field
  const wave = 0.5 + 0.5 * Math.sin(u * 5.6 + t * 0.35 + Math.cos(v * 2.4 - t * 0.2) * 0.6);
  let r = mix(0.02, 0.24, wave);
  let g = mix(0.03, 0.22, wave);
  let b = mix(0.46, 0.84, wave);

  // Carve the deep obsidian vertical shadows (#06080E)
  const darkness = clamp01(troughLeft * 0.92 + troughRight * 0.94);
  r = mix(r, 0.024, darkness);
  g = mix(g, 0.031, darkness);
  b = mix(b, 0.055, darkness);

  // Ultraviolet Magenta interference bands (#B63CE8)
  const mag1 = Math.exp(-Math.pow((u - (0.35 + driftA + px * 0.5)) * 6.2, 2) - Math.pow((v - (0.28 + py)) * 2.4, 2));
  const mag2 = Math.exp(-Math.pow((u - (0.61 + driftB + px * 0.5)) * 6.4, 2) - Math.pow((v - (0.28 + py)) * 2.4, 2));
  const mag3 = Math.exp(-Math.pow((u - (0.22 + driftB * 0.5)) * 7.2, 2) - Math.pow((v - 0.90) * 3.2, 2));
  const mag4 = Math.exp(-Math.pow((u - (0.85 + driftA * 0.5)) * 7.0, 2) - Math.pow((v - 0.78) * 2.5, 2));
  const magW = clamp01(Math.max(mag1, mag2, mag3, mag4) * 0.92);
  r = mix(r, 0.72, magW);
  g = mix(g, 0.16, magW);
  b = mix(b, 0.88, magW);

  // Luminous Electric Cyan plumes (#1EE4F2) — crown plume + bottom-left + far-right corner
  const cyanTop = Math.exp(-Math.pow((u - (0.48 + driftA + px)) * 6.0, 2) - Math.pow((v - (0.24 + py)) * 3.1, 2));
  const cyanBL = Math.exp(-Math.pow((u - (0.09 + driftB * 0.6)) * 6.2, 2) - Math.pow((v - 0.88) * 3.0, 2));
  const cyanBR = Math.exp(-Math.pow((u - (0.96 + driftA * 0.4)) * 8.0, 2) - Math.pow((v - 0.82) * 3.2, 2));
  const cursorCyan = Math.exp(-(Math.pow((u - mx) * 5.2, 2) + Math.pow((v - my) * 4.2, 2))) * 0.35;
  const cyanW = clamp01(Math.max(cyanTop * 0.92, cyanBL * 0.94, cyanBR * 0.75, cursorCyan));
  r = mix(r, 0.08, cyanW);
  g = mix(g, 0.84, cyanW);
  b = mix(b, 0.92, cyanW);

  // Solar Yellow-Gold hot rims (#F4D348 / #F0A830) — strictly hugging top-center & bottom edges!
  const goldTop = Math.exp(-Math.pow((u - (0.48 + driftA + px * 0.7)) * 5.6, 2) - Math.pow(v * 7.8, 2));
  const goldBL = Math.exp(-Math.pow((u - 0.04) * 6.5, 2) - Math.pow((1.0 - v) * 8.5, 2));
  const goldBR = Math.exp(-Math.pow((u - 0.93) * 5.8, 2) - Math.pow((1.0 - v) * 7.2, 2));
  const goldW = clamp01(Math.max(goldTop, goldBL * 0.82, goldBR * 0.92));
  r = mix(r, 0.95, goldW);
  g = mix(g, 0.82, goldW);
  b = mix(b, 0.20, goldW);

  // Warm orange-coral rim kiss right next to the gold hotspots (exact poster spectral fringe)
  const amberTop = Math.exp(-Math.pow((u - (0.37 + driftA)) * 8.5, 2) - Math.pow(v * 6.8, 2)) * 0.65;
  const amberTopR = Math.exp(-Math.pow((u - (0.59 + driftA)) * 8.5, 2) - Math.pow(v * 6.8, 2)) * 0.65;
  const amberBR = Math.exp(-Math.pow((u - 0.82) * 8.0, 2) - Math.pow((1.0 - v) * 7.0, 2)) * 0.75;
  const amberW = clamp01(Math.max(amberTop, amberTopR, amberBR));
  r = mix(r, 0.88, amberW);
  g = mix(g, 0.36, amberW);
  b = mix(b, 0.22, amberW);

  return [clamp01(r), clamp01(g), clamp01(b)];
}

export class BayerAuroraCanvas {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    this.ditherEnabled = options.ditherEnabled ?? true;
    this.cellPitch = options.cellPitch ?? 3;
    this.levels = options.levels ?? 4;
    this.running = false;
    this.t = 0.6;
    this.mx = 0.52;
    this.my = 0.38;
    this.targetMx = 0.52;
    this.targetMy = 0.38;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.lastFrame = 0;

    this._onResize = this.resize.bind(this);
    this._tick = this.tick.bind(this);

    this.resize();
    window.addEventListener('resize', this._onResize, { passive: true });
  }

  setDitherEnabled(enabled) {
    this.ditherEnabled = Boolean(enabled);
    this.renderFrame();
  }

  setCellPitch(pitch) {
    this.cellPitch = Math.max(1, Math.min(8, Number(pitch) || 3));
    this.resize();
    this.renderFrame();
  }

  setPointer(normX, normY) {
    this.targetMx = clamp01(normX);
    this.targetMy = clamp01(normY);
    if (this.reducedMotion) {
      this.mx = this.targetMx;
      this.my = this.targetMy;
      this.renderFrame();
    }
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(120, Math.round(rect.width || 640));
    const cssH = Math.max(120, Math.round(rect.height || 420));
    const pitch = this.ditherEnabled ? this.cellPitch : Math.max(2, this.cellPitch);
    const w = Math.max(64, Math.floor(cssW / pitch));
    const h = Math.max(48, Math.floor(cssH / pitch));

    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.imageData = this.ctx.createImageData(w, h);
    }
  }

  renderFrame() {
    if (!this.imageData) this.resize();
    const { width: w, height: h, data } = this.imageData;
    const invW = 1 / Math.max(1, w - 1);
    const invH = 1 / Math.max(1, h - 1);
    const steps = this.levels - 1;
    const invSteps = 1 / steps;
    const dither = this.ditherEnabled;

    let ptr = 0;
    for (let y = 0; y < h; y++) {
      const v = y * invH;
      const rowOffset = (y & 7) << 3;
      for (let x = 0; x < w; x++) {
        const u = x * invW;
        const [r, g, b] = sampleAuroraRGB(u, v, this.t, this.mx, this.my);

        if (dither) {
          const threshold = BAYER_8X8[rowOffset + (x & 7)];
          const qr = Math.min(steps, Math.max(0, Math.floor(r * steps + threshold + 0.5))) * invSteps;
          const qg = Math.min(steps, Math.max(0, Math.floor(g * steps + threshold + 0.5))) * invSteps;
          const qb = Math.min(steps, Math.max(0, Math.floor(b * steps + threshold + 0.5))) * invSteps;
          data[ptr]     = (qr * 255) | 0;
          data[ptr + 1] = (qg * 255) | 0;
          data[ptr + 2] = (qb * 255) | 0;
          data[ptr + 3] = 255;
        } else {
          data[ptr]     = (r * 255) | 0;
          data[ptr + 1] = (g * 255) | 0;
          data[ptr + 2] = (b * 255) | 0;
          data[ptr + 3] = 255;
        }
        ptr += 4;
      }
    }

    this.ctx.putImageData(this.imageData, 0, 0);
  }

  tick(now) {
    if (!this.running) return;
    if (now - this.lastFrame >= 40) {
      const dt = Math.min(0.1, (now - (this.lastFrame || now)) / 1000);
      this.lastFrame = now;
      this.t += dt * 0.9;
      this.mx += (this.targetMx - this.mx) * 0.08;
      this.my += (this.targetMy - this.my) * 0.08;
      this.renderFrame();
    }
    this.rafId = requestAnimationFrame(this._tick);
  }

  start() {
    this.renderFrame();
    if (this.reducedMotion) return;
    if (this.running) return;
    this.running = true;
    this.rafId = requestAnimationFrame(this._tick);
  }

  stop() {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
  }
}
