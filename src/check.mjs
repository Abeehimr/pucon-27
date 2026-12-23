import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { modules } from './modules.mjs';
import { eligible, firstIncomplete, formatCnic, limitPhone, registrationSteps } from './registration-roster.js';
import { showNotice } from './registration-payment.js';

assert.equal(formatCnic('35202'), '35202');
assert.equal(formatCnic('352021'), '35202-1');
assert.equal(formatCnic('3520212345671'), '35202-1234567-1');
assert.equal(formatCnic('35202-1234567-1'), '35202-1234567-1');
assert.equal(formatCnic('35202123456712'), '35202123456712');

assert.equal(limitPhone('0300123456789'), '03001234567');
assert.equal(limitPhone('+9230012345678'), '+923001234567');
assert.equal(limitPhone('0300'), '0300');

const notice = {
  dataset: {}, attributes: {role: 'status'}, hasAttribute(name) { return name in this.attributes; },
  setAttribute(name, value) { this.attributes[name] = value; },
};
showNotice(notice, 'This roster is already registered for the module.', 'error');
assert.equal(notice.attributes.role, 'alert');
assert.equal(notice.dataset.notice, 'error');

assert.deepEqual(registrationSteps({max_team_size: 1}, 1), ['module', 'participant-1', 'discount', 'payment']);
const restricted = {min_semester: 1, max_semester: 4, allow_non_students: true};
assert.ok(eligible(restricted, null) && eligible(restricted, 4) && !eligible(restricted, 5));
assert.ok(!eligible({allow_non_students: false}, null));
assert.ok(eligible({allow_non_students: false}, 8));
const quiz = {min_team_size: 1, max_team_size: 3};
for (const count of [1, 2, 3]) {
  const participants = ['participant-1', 'participant-2', 'participant-3'].slice(0, count);
  assert.deepEqual(registrationSteps(quiz, count), ['module', 'team', ...participants, 'discount', 'payment']);
  assert.equal(firstIncomplete({count, members: []}, quiz), 'team');
}
const draft = {count: 3, members: [{complete: true}, {complete: true}], discountReady: true};
assert.equal(firstIncomplete(draft, quiz), 'team');
draft.team = 'Team';
assert.equal(firstIncomplete(draft, quiz), 'participant-3');
draft.members.push({complete: true});
assert.equal(firstIncomplete(draft, quiz), 'payment');

const moduleSeed = (await Promise.all(['002_seed_module_settings', '019_seed_competitions'].map(name =>
  readFile(new URL('../backend/migrations/' + name + '.sql', import.meta.url), 'utf8')))).join('\n');
const seedSlugs = [...moduleSeed.matchAll(/^\s*\('([a-z0-9-]+)',/gm)].map(match => match[1]);
assert.deepEqual(seedSlugs.sort(), modules.map(module => module.slug).sort(), 'Database seed must match website modules');

for (const [slug, category] of [['maze-solver', 'Robotics'], ['innovate-and-pitch', 'Creative']]) {
  assert.equal(modules.find(module => module.slug === slug)?.category, category);
}

const dist = new URL('../dist/', import.meta.url).pathname;
const routes = ['/', '/highlights/', '/timeline/', '/registration/', ...modules.map(module => '/modules/' + module.slug + '/')];
assert.equal(modules.length, 19);
assert.equal(new Set(routes).size, routes.length);
const home = await readFile(join(dist, 'index.html'), 'utf8');
assert.ok(home.includes(modules.length + ' modules across'));
assert.ok(home.includes('class="pixel-field"'));
assert.ok(home.includes('<div class="hero-logo"><img src="/assets/brand/logo-white.png"'));
const [, styleName] = home.match(/href="\/(style-[a-f0-9]{10}\.css)"/);
assert.ok((await readFile(join(dist, styleName), 'utf8')).includes('border: 4px solid var(--color-accent-lime);'));
assert.equal(home.split('class="pixel-field"').length - 1, 1, 'Only the hero may allocate a canvas');
for (const variant of ['wide', 'vertical', 'panoramic', 'square']) {
  assert.ok((await stat(join(dist, 'assets/dithered', 'aurora-gradient-' + variant + '-dithered.png'))).size > 0);
}
assert.ok((await stat(join(dist, 'assets/raw-gradients/aurora-gradient-panoramic-raw.webp'))).size > 0);
assert.ok((await stat(join(dist, 'assets/dithered/aurora-poster-dithered.webp'))).size > 0);
assert.equal(home.split('data-filter=').length - 1, 5);
assert.equal(home.split('class="orbit-item"').length - 1, 12);
const orbitLinks = [...home.matchAll(/<a class="orbit-item" href="(\/modules\/[^"]+)" aria-label="([^"]+)"/g)];
assert.equal(orbitLinks.length, 12);
assert.equal(new Set(orbitLinks.map(link => link[1])).size, 12);
for (const [, route, label] of orbitLinks) {
  assert.ok(modules.some(module => route === '/modules/' + module.slug + '/' && label === module.name));
}
const lineup = home.split('<ul class="module-list">')[1].split('</ul>')[0];
assert.equal(lineup.split('class="module-profile"').length - 1, modules.length);
assert.equal(lineup.split('class="module-banner-art"').length - 1, modules.length);
assert.ok(!lineup.includes('data-gradient='));
const highlights = await readFile(join(dist, 'highlights/index.html'), 'utf8');
const highlightImages = [...highlights.matchAll(/src="\/assets\/highlights\/([^"]+\.webp)"/g)].map(match => match[1]);
assert.equal(highlightImages.length, 17);
assert.equal(new Set(highlightImages).size, 17);
assert.equal(highlights.split('<figure class=').length - 1, 17);
assert.equal((await readdir(join(dist, 'assets/highlights'))).length, 17);
for (const [slug, status] of [['timeline', 'Schedule pending'], ['registration', 'Registration is not open yet.']]) {
  const html = await readFile(join(dist, slug, 'index.html'), 'utf8');
  assert.match(html, /class="page-heading(?: |")/);
  if (slug === 'registration' && html.includes('data-registration-api=')) {
    assert.doesNotMatch(html, /Test mode\. Use fictional participant details/);
    assert.ok(html.includes('id="registration-module"') && html.includes('src="/registration.js"'));
    assert.match(html, /id="registration-back"[^>]*>.*Back<\/button>[\s\S]*id="registration-title"/);
    const selection = html.split('<form id="registration-module"')[1].split('</form>')[0];
    assert.equal(selection.match(/<button /g).length, modules.length);
    assert.equal(selection.match(/<button type="submit" class="registration-module" [^>]*disabled>/g).length, modules.length);
    assert.deepEqual([...html.matchAll(/class="registration-module" data-module="([^"]+)"/g)].map(match => match[1]),
      modules.map(module => module.slug));
    assert.match(html, /id="registration-submit-status"[^>]*tabindex="-1"/);
  } else {
    assert.ok(html.includes(status));
    assert.ok(html.includes('/assets/banner-illustrations/' + slug + '.svg'));
  }
  assert.ok(!html.includes('/assets/modules/' + slug + '.svg'));
  assert.ok(!html.includes('data-gradient='));
}
const artwork = new Set();
const banners = new Set();
for (const module of modules) {
  const svg = await readFile(join(dist, 'assets/modules', module.slug + '.svg'), 'utf8');
  assert.ok(svg.includes('viewBox=') && svg.includes('<path'));
  artwork.add(svg);
  const banner = await readFile(join(dist, 'assets/banner-illustrations', module.slug + '.svg'), 'utf8');
  assert.ok(banner.includes('viewBox=') && banner.includes('<path'));
  assert.ok(lineup.includes('src="/assets/banner-illustrations/' + module.slug + '.svg"'));
  banners.add(banner);
  const route = '/modules/' + module.slug + '/';
  assert.equal(lineup.split('href="' + route + '"').length - 1, 1);
  assert.ok((await readFile(join(dist, route, 'index.html'), 'utf8')).includes('<h1>' + module.name + '</h1>'));
}
assert.equal(artwork.size, modules.length);
assert.equal(banners.size, modules.length);
for (const slug of ['highlights', 'timeline', 'registration']) {
  const svg = await readFile(join(dist, 'assets/modules', slug + '.svg'), 'utf8');
  assert.ok(svg.includes('viewBox=') && !artwork.has(svg));
  artwork.add(svg);
  const banner = await readFile(join(dist, 'assets/banner-illustrations', slug + '.svg'), 'utf8');
  assert.ok(banner.includes('viewBox=') && !banners.has(banner));
  banners.add(banner);
  assert.ok(home.includes('src="/assets/banner-illustrations/' + slug + '.svg"'));
}
assert.equal(artwork.size, modules.length + 3);
assert.equal(banners.size, modules.length + 3);
assert.equal(home.split('class="lineup-card"').length - 1, modules.length + 3);
const unpublished = ['data-analytics', 'capture-the-flag', 'reel-deal'];
for (const { slug } of modules) {
  const html = await readFile(join(dist, 'modules', slug, 'index.html'), 'utf8');
  const published = !unpublished.includes(slug);
  assert.equal(html.includes('Competition details will be announced here.'), !published, slug);
  assert.equal(html.includes('class="facts"'), published, slug);
  assert.ok(!html.includes('data-gradient=') && !html.includes('id="at-a-glance"'), slug);
  for (const id of ['overview', 'format', 'rules', 'module-head']) assert.equal(html.includes(`<h2 id="${id}">`), published, slug + ' ' + id);
  assert.ok(!html.includes('[TBA]') && !html.includes('robotics-common') && !/PUcon/.test(html), slug);
}
const aiml = await readFile(join(dist, 'modules/ai-ml-hackathon/index.html'), 'utf8');
assert.ok(aiml.includes('There is no submission limit.') && aiml.includes('advance as finalists'));

const site = 'https://pucon.pucit.edu.pk';
const sitemap = await readFile(join(dist, 'sitemap.xml'), 'utf8');
assert.equal(sitemap.split('<loc>').length - 1, routes.length);
assert.ok((await readFile(join(dist, 'robots.txt'), 'utf8')).includes('Sitemap: ' + site + '/sitemap.xml'));
const descriptions = new Set();
for (const route of routes) {
  const html = await readFile(join(dist, route, 'index.html'), 'utf8');
  assert.ok(sitemap.includes('<loc>' + site + route + '</loc>'), route);
  assert.ok(html.includes('<link rel="canonical" href="' + site + route + '">'), route);
  descriptions.add(html.match(/<meta name="description" content="([^"]+)">/)[1]);
}
assert.equal(descriptions.size, routes.length);
const front = await readFile(join(dist, 'index.html'), 'utf8');
assert.match(front, /<title>PUCON ’27 \| Computing Convention at PUCIT, Lahore<\/title>/);
JSON.parse(front.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);
assert.match(await readFile(join(dist, '404.html'), 'utf8'), /<meta name="robots" content="noindex">/);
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
  if (route === '/registration/' && html.includes('data-registration-api=')) {
    const participant = html.split('<form id="participant-form"')[1].split('</form>')[0];
    assert.match(participant, /id="participant-id" placeholder="XXXXX-XXXXXXX-X"/);
    assert.equal(participant.match(/class="digit-guide" aria-hidden="true"/g).length, 2);
    assert.match(html, /interactive-widget=resizes-content/);
    const phone = new RegExp('^' + participant.match(/type="tel" pattern="([^"]+)"/)[1] + '$');
    assert.ok(phone.test('03000000000') && phone.test('+923000000000') && !phone.test('0300'));
    assert.match(participant, /<fieldset id="participant-fields"[^>]*disabled>/);
    const fields = participant.split('<fieldset')[1].split('</fieldset>')[0];
    assert.deepEqual([...fields.matchAll(/data-card-field="([^"]+)"/g)].map(match => match[1]),
      ['full_name', 'email', 'phone', 'semester', 'institution', 'degree']);
    assert.match(participant, /id="participant-next"[^>]*type="submit" disabled>/);
    assert.equal(participant.match(/type="submit"/g).length, 1);
    const panel = html.split('class="receipt-panel">')[1].split('</div>')[0];
    for (const id of ['transfer-receipt', 'receipt-status', 'receipt-preview', 'receipt-replace', 'receipt-remove']) {
      assert.ok(panel.includes('id="' + id + '"'), id + ' belongs inside the receipt panel');
    }
    assert.ok(!html.includes('id="confirmation-reference"'));
    for (const [input] of html.matchAll(/<input\b[^>]*>/g)) {
      if (!input.includes('type="file"')) assert.match(input, /placeholder="[^"]+"/);
    }
    assert.ok(!html.includes('id="payment-support"'));
    const confirmation = html.split('<section id="registration-confirmation"')[1].split('</section>')[0];
    assert.match(confirmation, /Payment pending review/);
    assert.match(confirmation, /id="confirmation-due"[\s\S]*id="confirmation-paid"/);
    assert.match(confirmation, /<a id="confirmation-support"/);
    assert.doesNotMatch(confirmation, /data-notice="info"/);
    assert.ok(html.includes('id="registration-roster"') && html.includes('id="registration-confirmation"'));
  } else {
    assert.ok(!html.includes('<form'));
  }
  if (route !== '/') assert.ok(!html.includes('<canvas'), 'Secondary pages must not allocate canvases');
  assert.ok(html.includes('aria-controls="primary-nav"') && html.includes('id="primary-nav"'));
}

// Exercise the actual filter and pause handlers without requiring a browser.
const element = (dataset = {}) => ({
  dataset, hidden: false, attributes: {}, handlers: {},
  style: { setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } },
  classList: { toggle() {}, add() {}, remove() {} }, animate() {},
  addEventListener(type, handler) { this.handlers[type] = handler; },
  setAttribute(name, value) { this.attributes[name] = value; },
  getAttribute(name) { return this.attributes[name]; },
  focus() { this.focused = true; },
  removeAttribute(name) { delete this.attributes[name]; }
});
const buttons = ['All', 'Computing', 'Robotics', 'Creative', 'Gaming'].map(filter => element({ filter }));
const cards = modules.map(module => element({ category: module.category }));
const filters = element();
const count = element();
filters.querySelectorAll = () => buttons;
filters.querySelector = () => count;
const control = element();
const menuToggle = element(), navigation = element(), header = element();
menuToggle.parentElement = header;
menuToggle.attributes['aria-expanded'] = 'false';
header.contains = target => target === menuToggle;
const body = element();
const preference = element();
preference.matches = false;
const list = element();
let held = false;
const hero = element();
hero.clientWidth = 1200;
hero.clientHeight = 700;
const logo = element();
const heroCopy = element();
heroCopy.offsetLeft = 280;
heroCopy.offsetTop = 48;
logo.offsetLeft = 230;
logo.offsetTop = 0;
logo.offsetWidth = 180;
logo.offsetHeight = 208;
logo.getBoundingClientRect = () => ({ left: 500, top: 100, width: 180, height: 208 });
hero.getBoundingClientRect = () => ({ left: 0, top: 0, width: hero.clientWidth, height: hero.clientHeight });
const orbitTrack = element();
hero.querySelector = selector => selector === '.hero-logo' ? logo : selector === '.hero-copy' ? heroCopy : orbitTrack;
const orbitItems = Array.from({ length: 12 }, (_, index) => {
  const item = element();
  item.offsetWidth = 96;
  item.matches = selector => index === 0 && held && selector.includes(':hover');
  return item;
});
const [orbitItem, otherOrbitItem] = orbitItems;
const rail = element(), marker = element(), caption = element(), percent = element();
const sections = ['Overview', 'Modules', 'Explore', 'Community'].map((name, index) => {
  const section = element();
  section.getBoundingClientRect = () => ({ top: index * 700 - window.scrollY });
  const link = element();
  link.hash = '#' + name;
  link.textContent = name;
  return { section, link };
});
const selectors = { '.motion-control': control, '.menu-toggle': menuToggle, '#primary-nav': navigation, '.filters': filters, '.module-list': list, '.hero': hero,
  '.rail-fill': rail, '.rail-marker': marker, '.rail-caption': caption, '.rail-percent': percent,
  ...Object.fromEntries(sections.map(({ section, link }) => [link.hash, section]))
};
const document = {
  body, hidden: false, documentElement: { scrollHeight: 2800 }, querySelector: selector => selectors[selector] ?? null,
  querySelectorAll: selector => selector === '.module-list li' ? cards : selector === '.orbit-item' ? orbitItems : selector === '.section-index a' ? sections.map(item => item.link) : [],
  handlers: {}, addEventListener(type, handler) { this.handlers[type] = handler; }
};
const window = { scrollY: 0, innerHeight: 700, matchMedia: () => preference, handlers: {}, addEventListener(type, handler) { this.handlers[type] = handler; } };
const script = await readFile(new URL('./hero.js', import.meta.url), 'utf8');
const observers = [];
let nextFrame;
let requestedFrames = 0;
const context = {
  document, window, performance: { now: () => 0 }, IntersectionObserver: class {
    constructor(callback) { observers.push(callback); }
    observe() {}
  },
  ResizeObserver: class { observe() {} },
  requestAnimationFrame: callback => { requestedFrames++; nextFrame = callback; return 1; }, cancelAnimationFrame() {}
};
runInNewContext(script.replace("import { createPixels } from './pixels.js';", 'const createPixels = () => null;') + '\nglobalThis.orbitClock = () => orbitTime;', context);
menuToggle.handlers.click();
assert.equal(menuToggle.attributes['aria-expanded'], 'true');
navigation.handlers.click({ target: { closest: () => true } });
assert.equal(menuToggle.attributes['aria-expanded'], 'false');
menuToggle.handlers.click();
document.handlers.keydown({ key: 'Escape' });
assert.equal(menuToggle.attributes['aria-expanded'], 'false');
assert.equal(menuToggle.focused, true);
menuToggle.handlers.click();
document.handlers.pointerdown({ target: {} });
assert.equal(menuToggle.attributes['aria-expanded'], 'false');
hero.handlers.pointermove({ clientX: 900, clientY: 250 });
assert.equal(logo.style['--logo-x'], '3.5px');
logo.handlers.pointermove({ clientX: 650, clientY: 150 });
assert.ok(logo.style['--tilt-y']);
logo.handlers.pointerleave();
assert.equal(logo.style['--tilt-y'], undefined);
hero.handlers.pointerleave();
assert.equal(logo.style['--logo-x'], undefined);
assert.equal(sections[0].link.style.top, '0%');
assert.equal(sections[3].link.style.top, '100%');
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
// Sample complete orbital cycles across desktop and mobile sizes.
let now = 1600;
const slowStart = context.orbitClock();
window.handlers.wheel({ deltaY: 8, deltaMode: 0 });
nextFrame(now += 50);
const slowAdvance = context.orbitClock() - slowStart;
const beforeScroll = context.orbitClock();
window.handlers.wheel({ deltaY: 200, deltaMode: 0 });
window.scrollY = 700;
window.handlers.scroll();
nextFrame(now += 50);
assert.ok(context.orbitClock() - beforeScroll > .2, 'Fast scrolling must visibly accelerate the shared orbit clock');
assert.ok(context.orbitClock() - beforeScroll > slowAdvance * 2, 'Faster input must move the orbit more quickly');
assert.equal(caption.textContent, 'Modules');
assert.equal(percent.textContent, '33%');
assert.equal(sections[1].link.attributes['aria-current'], 'location');
while (now < 3300) nextFrame(now += 50);
assert.ok(orbitItems.some(item => Number(item.style.opacity) > 0), 'Inner emblems must ignite as the wave reaches them');
assert.ok(orbitItems.some(item => Number(item.style.opacity) === 0), 'Outer emblems must wait for the wave');
while (now < 4500) nextFrame(now += 50);
assert.ok(orbitItems.every(item => Number(item.style.opacity) > 0), 'All emblems must ignite by the end of the wave');

let exitsHero = false;
for (const [width, height] of [[1920, 770], [1366, 650], [820, 500]]) {
  hero.clientWidth = width;
  hero.clientHeight = height;
  for (const item of orbitItems) item.offsetWidth = width <= 760 ? Math.min(width * .11, 62) : Math.min(122, Math.max(65, width * .08));
  logo.offsetWidth = Math.min(184, Math.max(116, width * .105));
  logo.offsetHeight = logo.offsetWidth * 1728 / 1496;
  heroCopy.offsetLeft = (width - 640) / 2;
  logo.offsetLeft = (640 - logo.offsetWidth) / 2;
  window.handlers.resize();
  for (let i = 0; i < 1400; i++) {
    held = i % 90 < 30;
    nextFrame(now += 50);
    const boxes = orbitItems.map(item => {
      const [, x, y, scale, rotation] = item.style.transform.match(/translate\(([^p]+)px,([^p]+)px\) scale\(([^)]+)\) rotate\(([^d]+)deg\)/).map(Number);
      const radians = rotation * Math.PI / 180;
      const hoverScale = item === orbitItem && held ? 1.12 : 1;
      const radius = item.offsetWidth * scale * hoverScale * (Math.abs(Math.cos(radians)) + Math.abs(Math.sin(radians))) / 2;
      if (Math.abs(x) > width / 2 || Math.abs(y) > height / 2) exitsHero = true;
      const logoTop = heroCopy.offsetTop - height / 2;
      const logoBottom = logoTop + logo.offsetHeight;
      assert.ok(Math.abs(x) >= logo.offsetWidth / 2 + radius || y + radius <= logoTop || y - radius >= logoBottom, 'Emblem must clear the official logo');
      return { x, y, radius };
    });
    boxes.forEach((a, index) => {
      for (const b of boxes.slice(index + 1)) {
        assert.ok(Math.abs(a.x - b.x) >= a.radius + b.radius || Math.abs(a.y - b.y) >= a.radius + b.radius, 'Orbit emblems overlap');
      }
    });
  }
}
assert.ok(exitsHero, 'Orbit must extend beyond the hero boundary');
hero.clientWidth = 390;
hero.clientHeight = 620;
window.handlers.resize();
const mobileOrbitTime = context.orbitClock();
nextFrame(now += 50);
assert.equal(context.orbitClock(), mobileOrbitTime, 'Mobile must skip orbit calculations');
observers[0]([{ target: hero, isIntersecting: false }]);
const framesBeforeExit = requestedFrames;
nextFrame(now += 50);
assert.equal(requestedFrames, framesBeforeExit, 'No animation frames should be requested after leaving the hero');

held = false;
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
console.log(`Verified ${routes.length} routes, ${artwork.size} unique icons and banners, filters, menu, orbit and motion controls.`);

