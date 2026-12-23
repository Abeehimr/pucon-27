import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { modules } from './modules.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const localBuild = process.argv.includes('--local');
const dist = join(root, localBuild ? 'dist-local' : 'dist');
const configuredOrigin = process.env.PUCON_API_ORIGIN ?? (localBuild ? 'http://127.0.0.1:8000' : '');
let apiOrigin = '';
if (configuredOrigin) {
  const url = new URL(configuredOrigin);
  const localHttp = localBuild && url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (configuredOrigin !== url.origin || (url.protocol !== 'https:' && !localHttp)) {
    throw new Error('PUCON_API_ORIGIN must be an exact HTTPS origin, or a loopback HTTP origin for local builds');
  }
  apiOrigin = url.origin;
}
const kit = join(root, 'brand');
const stylesheet = await readFile(join(root, 'src/style.css'));
const styleName = 'style-' + createHash('sha256').update(stylesheet).digest('hex').slice(0, 10) + '.css';
const navigation = [
  ['/#modules', 'Modules'], ['/highlights/', 'Highlights'],
  ['/timeline/', 'Event timeline'], ['/registration/', 'Registration']
];

const siteOrigin = 'https://pucon.pucit.edu.pk';
const siteDescription = 'PUCON ’27 is the computing convention at PUCIT (FCIT), University of the Punjab, Lahore: programming, robotics, creative and esports competitions.';
const organization = { '@type': 'Organization', name: 'PUCON', url: siteOrigin + '/', logo: siteOrigin + '/assets/brand/logo-white.png', sameAs: ['https://instagram.com/pucon.fcit'] };
const structuredData = JSON.stringify({ '@context': 'https://schema.org', '@graph': [
  { '@type': 'WebSite', name: 'PUCON', alternateName: ['PUCON ’27', 'PUCON PUCIT'], url: siteOrigin + '/' },
  organization
] });

// A null path marks a page that search engines must not index.
function page(title, content, path, description = siteDescription) {
  const fullTitle = path === '/' ? title : `${title} | PUCON ’27`;
  const searchTags = path === null ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${siteOrigin}${path}">
<meta property="og:type" content="website"><meta property="og:site_name" content="PUCON"><meta property="og:title" content="${fullTitle}"><meta property="og:description" content="${description}"><meta property="og:url" content="${siteOrigin}${path}"><meta property="og:image" content="${siteOrigin}/assets/highlights/08.webp"><meta name="twitter:card" content="summary_large_image">${path === '/' ? `
<script type="application/ld+json">${structuredData}</script>` : ''}`;
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1${apiOrigin && path === '/registration/' ? ', interactive-widget=resizes-content' : ''}">
<title>${fullTitle}</title>
<meta name="description" content="${description}">
${searchTags}
<link rel="icon" href="/assets/brand/logo-white.png">
<link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/${styleName}">
${apiOrigin && path === '/registration/' ? '<link rel="stylesheet" href="/registration.css">' : ''}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=JetBrains+Mono:wght@400;700&family=Press+Start+2P&display=swap">
</head><body>
<a class="skip" href="#main">Skip to content</a>
<header class="header"><div class="wrap header-inner">
<a class="brand" href="/"><img src="/assets/brand/logo-white.png" alt="" width="30" height="35">PUCON <span>’27</span></a>
<button class="menu-toggle" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="primary-nav" hidden><span aria-hidden="true"></span></button>
<nav id="primary-nav" aria-label="Primary navigation">${navigation.map(([href, label]) => `<a href="${href}"${path === href ? ' aria-current="page"' : ''}>${label}</a>`).join('')}<button class="motion-control" type="button" hidden>Pause motion</button></nav>
</div></header>
<main id="main">${content}</main>
<script type="module" src="/hero.js"></script>
<footer class="footer" id="footer"><div class="wrap footer-inner"><div><a class="brand" href="/">PUCON ’27</a><p>FCIT · University of the Punjab<br>Lahore, Pakistan</p></div><div class="footer-links"><h2>Explore</h2>${navigation.map(([href,label]) => `<a href="${href}">${label}</a>`).join('')}</div><div class="footer-links"><h2>Community</h2><a href="https://instagram.com/pucon.fcit">Instagram ↗</a></div></div></footer>
</body></html>`;
}
async function emit(path, html) {
  const target = join(dist, path, 'index.html');
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, html);
}
const back = '<a class="back" href="/#modules">← All modules</a>';
const icon = (module, lazy = false) => `<img src="/assets/modules/${module.slug}.svg" alt="" width="96" height="96"${lazy ? ' loading="lazy" decoding="async"' : ''}>`;
const categories = ['All', ...new Set(modules.map(module => module.category))];
const filters = `<div class="filters" hidden aria-label="Filter competitions">${categories.map(category => `<button type="button" data-filter="${category}" aria-pressed="${category === 'All'}">${category}</button>`).join('')}<span class="filter-count" aria-live="polite">${modules.length} modules</span></div>`;
const gradients = ['wide', 'vertical', 'panoramic', 'square'];
const pixels = '<canvas class="pixel-field" aria-hidden="true"></canvas>';
function card({ href, slug, name, intro, category, linkLabel }) {
  const categoryLabel = category ? `<span class="category">${category}</span>` : '';
  return `<a class="lineup-card" href="${href}"><div class="module-visual"><img class="module-banner-art" src="/assets/banner-illustrations/${slug}.svg" alt="" loading="lazy" decoding="async">${categoryLabel}</div><div class="module-copy"><div class="module-profile">${icon({ slug }, true)}</div><h3>${name}</h3><p>${intro}</p><span class="module-link">${linkLabel}<span aria-hidden="true">↗</span></span></div></a>`;
}
const lineup = `<ul class="module-list">${modules.map(module => `<li data-category="${module.category}">${card({ ...module, href: '/modules/' + module.slug + '/', linkLabel: 'Explore module' })}</li>`).join('')}</ul>`;
const supportingCards = [
  { slug: 'highlights', name: 'Highlights', intro: 'Explore the PUCON visual identity and event highlights.', linkLabel: 'View highlights' },
  { slug: 'timeline', name: 'Event timeline', intro: 'The event date and schedule will be announced here.', linkLabel: 'View timeline' },
  { slug: 'registration', name: 'Registration', intro: 'Registration is not open yet.', linkLabel: 'View registration' }
].map(item => card({ ...item, href: '/' + item.slug + '/' })).join('');

const featured = [
  'competitive-programming', 'web-hackathon', 'ai-ml-hackathon', 'line-following-robot',
  'rc-car', 'ui-ux', 'game-design', 'esports-fifa', 'data-analytics', 'capture-the-flag',
  'reel-deal', 'esports-pubg'
];
const orbit = featured.map(slug => {
  const module = modules.find(item => item.slug === slug);
  return `<a class="orbit-item" href="/modules/${module.slug}/" aria-label="${module.name}" data-category="${module.category}">${icon(module)}<span class="orbit-label" aria-hidden="true">${module.name}</span></a>`;
}).join('');

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await Promise.all([
  cp(join(kit, 'assets/brand/logo-white.png'), join(dist, 'assets/brand/logo-white.png')),
  ...gradients.map(variant => cp(join(kit, 'assets/dithered', 'aurora-gradient-' + variant + '-dithered.png'), join(dist, 'assets/dithered', 'aurora-gradient-' + variant + '-dithered.png'))),
  cp(join(kit, 'assets/dithered/aurora-poster-dithered.webp'), join(dist, 'assets/dithered/aurora-poster-dithered.webp')),
  cp(join(kit, 'assets/raw-gradients/aurora-gradient-panoramic-raw.webp'), join(dist, 'assets/raw-gradients/aurora-gradient-panoramic-raw.webp')),
  cp(join(kit, 'assets/modules'), join(dist, 'assets/modules'), { recursive: true }),
  cp(join(kit, 'assets/banner-illustrations'), join(dist, 'assets/banner-illustrations'), { recursive: true }),
  cp(join(kit, 'assets/highlights'), join(dist, 'assets/highlights'), { recursive: true }),
  cp(join(kit, 'styles/tokens.css'), join(dist, 'tokens.css')),
  writeFile(join(dist, styleName), stylesheet),
  cp(join(root, 'src/hero.js'), join(dist, 'hero.js')),
  cp(join(root, 'src/pixels.js'), join(dist, 'pixels.js'))
]);
await emit('', page('PUCON ’27 | Computing Convention at PUCIT, Lahore', `
<section class="hero" id="overview">
  <div class="hero-pixels" data-gradient="panoramic">${pixels}</div><div class="orbit-stage" role="group" aria-label="Featured module links"><div class="orbit-track">${orbit}</div></div>
  <div class="hero-copy"><div class="hero-logo"><img src="/assets/brand/logo-white.png" alt="PUCON official logo" width="1496" height="1728"></div><p class="eyebrow">FCIT / University of the Punjab</p><h1><span class="wordmark-text">PUCON</span><span class="wordmark-edition">’27</span></h1><p class="slogan">CODE THE CHAOS.</p><p class="intro">The computing convention of PUCIT (FCIT), University of the Punjab, Lahore, where code, creativity, robotics and competitive gaming come together.</p>
  <div class="hero-actions"><a class="button" href="#modules">Explore modules <span aria-hidden="true">↘</span></a><a class="button secondary" href="/registration/">Registration <span aria-hidden="true">↘</span></a></div><p class="pending">Event date to be announced.</p></div>
</section>
<aside class="section-index" aria-label="Homepage sections"><div class="rail-track"><div class="rail-fill" aria-hidden="true"></div><div class="rail-marker" aria-hidden="true"><span class="rail-caption">Overview</span><span class="rail-percent">00%</span></div><div class="rail-links"><a href="#overview" aria-label="Overview" aria-current="location">Overview</a><a href="#modules" aria-label="Modules">Modules</a><a href="#explore" aria-label="Explore">Explore</a><a href="#footer" aria-label="Community">Community</a></div></div></aside>
<section id="modules" class="wrap lineup"><div class="section-head"><h2>Find your challenge.</h2><p>${modules.length} modules across computing, robotics, creative challenges and gaming.</p></div>${filters}${lineup}</section>
<section class="wrap next" id="explore"><h2>Explore PUCON.</h2><div class="next-grid">${supportingCards}</div></section>`, '/'));

const roboticsCommon = await readFile(join(root, 'src/module-details/robotics-common.html'), 'utf8');
// Modules without a rulebook file keep the pending notice.
async function moduleDetails(slug) {
  try {
    return (await readFile(join(root, 'src/module-details', slug + '.html'), 'utf8')).replace('<!-- robotics-common -->\n', () => roboticsCommon);
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

// The rulebook's "At a glance" table becomes the fact strip under the title.
function moduleBody(details) {
  let facts = '';
  const body = details.replace(/<h2 id="at-a-glance">.*?<\/h2>\n(<div class="table-scroll".*?<\/div>)\n/, (_, table) => {
    facts = `<dl class="facts">${[...table.matchAll(/<th scope="row">(.*?)<\/th><td>(.*?)<\/td>/g)].map(([, term, value]) => `<div><dt>${term}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
    return '';
  });
  const links = [];
  const sections = body.split(/(?=<h2 )/).map(part => {
    const heading = part.match(/^<h2 id="([^"]+)">(.*?)<\/h2>/);
    if (!heading) return part;
    const [, id, title] = heading;
    links.push(`<a href="#${id}">${title}</a>`);
    // Long rulebooks fold into one block per topic; the first stays open.
    if (id === 'rules') part = part.split(/(?=<h3>)/).map((block, i) => i ? block.replace(/^<h3>(.*?)<\/h3>([\s\S]*)$/, (_, topic, rest) => `<details${i === 1 ? ' open' : ''}><summary><h3>${topic}</h3></summary>${rest}</details>\n`) : block).join('');
    return `<section class="rule-${id}">${part}</section>`;
  }).join('');
  return { facts, rulebook: `<div class="rulebook-layout"><aside class="page-links" aria-label="On this page">${links.join('')}</aside><div class="rulebook">${sections}</div></div>` };
}

for (const module of modules) {
  const details = await moduleDetails(module.slug);
  const { facts, rulebook } = details ? moduleBody(details) : { facts: '', rulebook: '<div class="notice">Competition details will be announced here.</div>' };
  const rulesButton = details ? '<a class="button secondary" href="#rules">Read the rules <span aria-hidden="true">↓</span></a>' : '';
  await emit('modules/' + module.slug, page(module.name, `<article class="wrap detail module-page" data-category="${module.category}">${back}
<header class="module-hero"><div><p class="module-tag">${icon(module)}<span>${module.category}</span></p><h1>${module.name}</h1><p class="intro">${module.intro}</p><div class="module-actions"><a class="button" href="/registration/">Registration <span aria-hidden="true">↗</span></a>${rulesButton}</div></div><img class="module-hero-art" src="/assets/banner-illustrations/${module.slug}.svg" alt=""></header>
${facts}${rulebook}</article>`, '/modules/' + module.slug + '/', `${module.name} at PUCON ’27, PUCIT, University of the Punjab, Lahore. ${module.intro}`));
}

const highlightPhotos = [
  ['01', 'Opening session', 'Guests seated at a table beside a presentation screen', 'panel-7'],
  ['03', 'Computer lab', 'Students working at desktop computers in a university lab', 'panel-5'],
  ['04', 'Team collaboration', 'Three students discussing work at a computer', 'panel-6'],
  ['06', 'Campus conversations', 'Participants and guests having a conversation in a computer lab', 'panel-6'],
  ['07', 'Photo booth', 'Participants posing inside a PUCON photo frame', 'panel-tall'],
  ['08', 'Group photograph', 'Large group of participants gathered in a university hall', 'panel-8'],
  ['09', 'Project showcase', 'A participant demonstrating an interface on a laptop', 'panel-8'],
  ['10', 'Photo booth', 'Two participants posing inside a PUCON photo frame', ''],
  ['11', 'Participants', 'Two participants standing together in a university hall', ''],
  ['12', 'Team discussion', 'Students discussing notes and a laptop', ''],
  ['13', 'Campus interaction', 'Guests and participants talking in a university hallway', 'panel-square'],
  ['14', 'Campus memories', 'A group posing outdoors at the university', 'panel-tall'],
  ['16', 'Esports', 'Players and spectators in a blue-lit gaming room', ''],
  ['17', 'Working together', 'Students gathered around computer monitors', ''],
  ['18', 'Photo booth', 'Participants posing with a PUCON photo frame outdoors', ''],
  ['19', 'Guest speaker', 'A speaker at a lectern during an event', 'panel-square'],
  ['20', 'Awards', 'PUCON winner awards displayed on a table', 'panel-8']
];
const photoDimensions = { '07': [853, 1280], '14': [853, 1280], '13': [1280, 1176], '19': [1115, 1280] };
await emit('highlights', page('Highlights', `<section class="wrap detail highlights-page"><div class="page-heading"><h1>Highlights</h1><p class="intro">Moments from previous editions of PUCON.</p></div><div class="comic-grid">${highlightPhotos.map(([number, label, alt, layout], index) => {
  const [width, height] = photoDimensions[number] || [1280, 853];
  return `<figure class="${layout}"><img src="/assets/highlights/${number}.webp" alt="${alt}" width="${width}" height="${height}" ${index === 0 ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"><figcaption>${label}</figcaption></figure>`;
}).join('')}</div></section>`, '/highlights/', 'Photos from previous editions of PUCON, the computing convention at PUCIT, University of the Punjab, Lahore.'));

function supportingDetail({ slug, title, status, description, actions }) {
  return page(title, `<section class="wrap detail supporting-detail"><div><div class="page-heading"><h1>${title}</h1><p class="intro">${description}</p></div><p class="supporting-status">${status}</p><div class="supporting-actions">${actions}</div></div><img class="supporting-illustration" src="/assets/banner-illustrations/${slug}.svg" alt=""></section>`, '/' + slug + '/', `${title} for PUCON ’27 at PUCIT, University of the Punjab, Lahore. ${description}`);
}
const exploreButton = '<a class="button" href="/#modules">Explore modules <span aria-hidden="true">↘</span></a>';
await emit('timeline', supportingDetail({
  slug: 'timeline', title: 'Event timeline', status: 'Schedule pending',
  description: 'The event date and schedule will be announced here.',
  actions: exploreButton + '<a class="button secondary" href="/registration/">Registration <span aria-hidden="true">↘</span></a>'
}));
if (apiOrigin) {
  const markup = await readFile(join(root, 'src/registration.html'), 'utf8');
  const options = modules.map(({ slug, name }) => `<button type="submit" class="registration-module" data-module="${slug}" disabled><img src="/assets/modules/${slug}.svg" alt="" width="48" height="48"><span><strong>${name}</strong><small></small></span></button>`).join('');
  await emit('registration', page('Registration', markup
    .replace('__REGISTRATION_API__', apiOrigin)
    .replace('__REGISTRATION_MODULES__', options), '/registration/', 'Register for PUCON ’27 competitions at PUCIT, University of the Punjab, Lahore.'));
  await Promise.all(['registration.js', 'registration-pricing.js', 'registration-payment.js', 'registration-roster.js', 'registration.css'].map(asset =>
    cp(join(root, 'src', asset), join(dist, asset))
  ));
} else {
  await emit('registration', supportingDetail({
    slug: 'registration', title: 'Registration', status: 'Registration is not open yet.',
    description: 'Explore the modules while we prepare for PUCON ’27.',
    actions: exploreButton + '<a class="button secondary" href="/timeline/">Event timeline <span aria-hidden="true">↘</span></a>'
  }));
}

await writeFile(join(dist, '404.html'), page('Page not found', '<section class="wrap detail"><h1>Page not found</h1><a class="button" href="/">Back to home</a></section>', null));
const indexed = ['/', '/highlights/', '/timeline/', '/registration/', ...modules.map(module => `/modules/${module.slug}/`)];
await writeFile(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${indexed.map(path => `<url><loc>${siteOrigin}${path}</loc></url>`).join('\n')}
</urlset>
`);
await writeFile(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${siteOrigin}/sitemap.xml\n`);
console.log(`Built ${modules.length + 4} pages and 404 fallback.`);
