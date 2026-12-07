import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { modules } from './modules.mjs';

const dist = new URL('../dist/', import.meta.url).pathname;
const routes = ['/', '/highlights/', '/timeline/', '/registration/', ...modules.map(module => '/modules/' + module.slug + '/')];
assert.equal(routes.length, 21);
assert.equal(new Set(routes).size, 21);
const home = await readFile(join(dist, 'index.html'), 'utf8');
assert.ok(home.includes('class="pixel-field"'));
for (const variant of ['wide', 'vertical', 'panoramic', 'square']) {
  assert.ok(home.includes('data-gradient="' + variant + '"'));
  for (const [directory, suffix] of [['raw-gradients', 'raw'], ['dithered', 'dithered']]) {
    assert.ok((await stat(join(dist, 'assets', directory, 'aurora-gradient-' + variant + '-' + suffix + '.png'))).size > 0);
  }
}
assert.equal(home.split('data-filter=').length - 1, 5);
assert.equal(home.split('class="orbit-item"').length - 1, 12);
const orbitLinks = [...home.matchAll(/<a class="orbit-item" href="(\/modules\/[^"]+)" aria-label="([^"]+)"/g)];
assert.equal(orbitLinks.length, 12);
assert.equal(new Set(orbitLinks.map(link => link[1])).size, 12);
for (const [, route, label] of orbitLinks) {
  assert.ok(modules.some(module => route === '/modules/' + module.slug + '/' && label === module.name));
}
const lineup = home.split('<ul class="module-list">')[1].split('</ul>')[0];
const artwork = new Set();
for (const module of modules) {
  const svg = await readFile(join(dist, 'assets/modules', module.slug + '.svg'), 'utf8');
  assert.ok(svg.includes('viewBox=') && svg.includes('<path'));
  artwork.add(svg);
  const route = '/modules/' + module.slug + '/';
  assert.equal(lineup.split('href="' + route + '"').length - 1, 1);
  assert.ok((await readFile(join(dist, route, 'index.html'), 'utf8')).includes('<h1>' + module.name + '</h1>'));
}
assert.equal(artwork.size, 17);
for (const slug of ['highlights', 'timeline', 'registration']) {
  const svg = await readFile(join(dist, 'assets/modules', slug + '.svg'), 'utf8');
  assert.ok(svg.includes('viewBox=') && !artwork.has(svg));
  artwork.add(svg);
}
assert.equal(artwork.size, 20);
const files = await readdir(dist, { recursive: true });
assert.equal(files.filter(file => file.endsWith('index.html')).length, routes.length);
for (const route of routes) {
  const html = await readFile(join(dist, route, 'index.html'), 'utf8');
  for (const [, link] of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
    const [path, fragment] = link.split('#');
    const target = join(dist, path.endsWith('/') ? path + 'index.html' : path);
    assert.ok((await stat(target)).isFile(), link);
    if (fragment) assert.ok((await readFile(target, 'utf8')).includes('id="' + fragment + '"'), link);
  }
  assert.ok(!html.includes('<form'));
}

// Exercise the actual filter and pause handlers without requiring a browser.
const element = (dataset = {}) => ({
  dataset, hidden: false, attributes: {}, handlers: {}, style: {},
  classList: { toggle() {}, add() {} }, animate() {},
  addEventListener(type, handler) { this.handlers[type] = handler; },
  setAttribute(name, value) { this.attributes[name] = value; }
});
const buttons = ['All', 'Computing', 'Robotics', 'Creative', 'Gaming'].map(filter => element({ filter }));
const cards = modules.map(module => element({ category: module.category }));
const filters = element();
const count = element();
filters.querySelectorAll = () => buttons;
filters.querySelector = () => count;
const control = element();
const body = element();
const preference = element();
preference.matches = false;
const list = element();
let held = false;
const hero = element();
hero.clientWidth = 1200;
hero.clientHeight = 700;
hero.querySelector = () => element();
const orbitItem = element();
orbitItem.offsetWidth = 100;
orbitItem.matches = () => held;
const otherOrbitItem = element();
otherOrbitItem.offsetWidth = 100;
otherOrbitItem.matches = () => false;
const selectors = { '.motion-control': control, '.filters': filters, '.module-list': list, '.hero': hero };
const document = {
  body, hidden: false, querySelector: selector => selectors[selector] ?? null,
  querySelectorAll: selector => selector === '.module-list li' ? cards : selector === '.orbit-item' ? [orbitItem, otherOrbitItem] : [],
  addEventListener() {}
};
const window = { matchMedia: () => preference, addEventListener() {} };
const script = await readFile(new URL('./hero.js', import.meta.url), 'utf8');
const observers = [];
let nextFrame;
runInNewContext(script.replace("import { createPixels } from './pixels.js';", 'const createPixels = () => null;'), {
  document, window, IntersectionObserver: class {
    constructor(callback) { observers.push(callback); }
    observe() {}
  },
  requestAnimationFrame: callback => { nextFrame = callback; return 1; }, cancelAnimationFrame() {}
});
observers[0]([{ target: hero, isIntersecting: true }]);
nextFrame(100);
nextFrame(150);
const movingPosition = orbitItem.style.transform;
const otherPosition = otherOrbitItem.style.transform;
held = true;
nextFrame(200);
assert.notEqual(orbitItem.style.transform, movingPosition, 'Hover must not stop motion');
assert.notEqual(otherOrbitItem.style.transform, otherPosition, 'Other emblems must keep moving');
for (let t = 250; t <= 1500; t += 50) nextFrame(t);
const slowPosition = orbitItem.style.transform;
nextFrame(1550);
assert.notEqual(orbitItem.style.transform, slowPosition, 'Hovered emblem still drifts');
held = false;
nextFrame(1600);
assert.notEqual(orbitItem.style.transform, slowPosition);
for (const button of buttons) {
  filters.handlers.click({ target: { closest: () => button } });
  const expected = modules.filter(module => button.dataset.filter === 'All' || module.category === button.dataset.filter);
  assert.equal(cards.filter(card => !card.hidden).length, expected.length);
  assert.equal(count.textContent, expected.length + ' modules');
  assert.equal(button.attributes['aria-pressed'], 'true');
}
control.handlers.click();
assert.equal(control.textContent, 'Play motion');
assert.equal(control.attributes['aria-pressed'], 'true');
control.handlers.click();
assert.equal(control.textContent, 'Pause motion');
preference.matches = true;
preference.handlers.change();
assert.equal(control.hidden, true);
console.log('Verified 21 routes, 20 unique vectors, module filters, orbit navigation and motion controls.');

