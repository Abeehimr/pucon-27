import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { modules } from './modules.mjs';

const dist = new URL('../dist/', import.meta.url).pathname;
const routes = ['/', '/highlights/', '/timeline/', '/registration/', ...modules.map(module => '/modules/' + module.slug + '/')];
assert.equal(routes.length, 21);
assert.equal(new Set(routes).size, 21);
const home = await readFile(join(dist, 'index.html'), 'utf8');
assert.ok(home.includes('class="pixel-field"'));
assert.equal(home.split('data-filter=').length - 1, 5);
assert.equal(home.split('class="orbit-item"').length - 1, 12);
const artwork = new Set();
for (const module of modules) {
  const svg = await readFile(join(dist, 'assets/modules', module.slug + '.svg'), 'utf8');
  assert.ok(svg.includes('viewBox=') && svg.includes('<path'));
  artwork.add(svg);
  const route = '/modules/' + module.slug + '/';
  assert.equal(home.split('href="' + route + '"').length - 1, 1);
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
console.log('Verified 21 routes, unique module links, local assets and no forms.');
