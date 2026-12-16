import {adminReporting} from './reporting.js';
import {adminParticipants, adminRegistrations} from './registrations.js';
import {adminSettings} from './settings.js';

const find = selector => document.querySelector(selector);
const status = find('#status');
const dashboard = find('#dashboard');
const heading = find('#page-heading');
const connection = find('#connection');
const events = find('#events');
const lock = find('#lock');
const session = find('#session');
const nav = find('#admin-nav');
const menu = find('#menu-toggle');
const titles = {analytics: 'Analytics', registrations: 'Registrations', entry: 'Registration detail',
  participants: 'Participants', participant: 'Participant detail', modules: 'Modules', discounts: 'Discount codes', audit: 'Audit log'};
let active = false;
let current;
let auditRequest = 0;
let launchRequest = 0;

async function loadAudit(expiredLinkMessage) {
  const request = ++auditRequest;
  const response = await fetch('/api/dashboard');
  const data = await response.json();
  if (request !== auditRequest) return;
  if (!response.ok) {
    throw new Error((response.status === 401 && expiredLinkMessage) || data.detail || 'Could not open local admin.');
  }
  connection.textContent = 'Connected · ' + data.database;
  connection.title = data.actor;
  const labels = {
    session_opened: 'opened an admin session',
    module_settings_updated: 'updated a module',
    discount_code_created: 'created a discount code',
    discount_code_disabled: 'disabled a discount code',
    participant_corrected: 'corrected a participant card',
    roster_corrected: 'corrected a roster',
    payment_corrected: 'corrected payment details',
    payment_confirmed: 'confirmed payment',
    payment_reversed: 'reversed confirmation',
    registration_cancelled: 'cancelled a registration',
    registration_deleted: 'permanently deleted a registration',
  };
  events.replaceChildren();
  for (const event of data.events) {
    const row = events.insertRow();
    const time = document.createElement('time');
    time.dateTime = event.occurred_at;
    time.textContent = new Date(event.occurred_at).toLocaleString('en-PK', {timeZone: 'Asia/Karachi'});
    row.insertCell().append(time);
    row.insertCell().textContent = event.actor;
    row.insertCell().textContent = labels[event.action] ?? event.action;
    row.insertCell().textContent = event.resource_key ?? '—';
  }
  if (!events.rows.length) {
    const cell = events.insertRow().insertCell();
    cell.colSpan = 4;
    cell.textContent = 'No audit events yet.';
  }
}

const settings = adminSettings(() => {});
const registrations = adminRegistrations();
const participants = adminParticipants(navigate);
const reporting = adminReporting(navigate);

function closeMenu() {
  menu.setAttribute('aria-expanded', 'false');
  nav.classList.remove('open');
}

function showPage() {
  if (!active) return;
  const [, section, id] = location.pathname.split('/');
  const page = id ? {registrations: 'entry', participants: 'participant'}[section] : section || 'analytics';
  if (!Object.hasOwn(titles, page)) return;
  if (current === 'entry') registrations.clear();
  if (current === 'participant' || current === 'participants') participants.clear();
  current = page;
  closeMenu();
  status.textContent = '';
  heading.textContent = titles[page];
  document.title = titles[page] + ' | PUCON Admin';
  const navPage = {entry: 'registrations', participant: 'participants'}[page] ?? page;
  for (const link of nav.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === navPage) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const reportPage = page === 'analytics' || page === 'registrations';
  for (const panel of dashboard.querySelectorAll('[data-admin-page]')) {
    panel.hidden = panel.id !== (reportPage ? 'reports' : page);
  }
  heading.focus();
  window.scrollTo(0, 0);
  if (reportPage) reporting.show(page);
  else if (page === 'entry') registrations.open(id, new URLSearchParams(location.search).has('receipt'));
  else if (page === 'participants') participants.list();
  else if (page === 'participant') participants.open(id);
  else if (page === 'modules' || page === 'discounts') settings.load(page);
  else if (page === 'audit') loadAudit().catch(error => { status.textContent = error.message; });
}

function navigate(path) {
  if (location.pathname + location.search === path) return;
  history.pushState(null, '', path);
  showPage();
}

document.addEventListener('click', event => {
  const link = event.target.closest('a[data-admin-link]');
  if (!active || !link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(link.pathname + link.search);
});

window.addEventListener('popstate', showPage);
menu.addEventListener('click', () => {
  const open = menu.getAttribute('aria-expanded') !== 'true';
  menu.setAttribute('aria-expanded', String(open));
  nav.classList.toggle('open', open);
});
nav.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    closeMenu();
    menu.focus();
  }
});

function launchToken() {
  return new URLSearchParams(location.hash.slice(1)).get('token');
}

async function load() {
  const request = ++launchRequest;
  try {
    const token = launchToken();
    let expiredLinkMessage;
    if (token) {
      history.replaceState(null, '', location.pathname + location.search);
      const opened = await fetch('/api/session', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({token}),
      });
      if (request !== launchRequest) return;
      if (opened.status === 401) expiredLinkMessage = 'Launch link expired or already used. Open a fresh admin link.';
      else if (!opened.ok) throw new Error((await opened.json()).detail);
    }
    await loadAudit(expiredLinkMessage);
    if (request !== launchRequest) return;
    active = true;
    dashboard.hidden = false;
    session.hidden = false;
    nav.hidden = false;
    menu.hidden = false;
    showPage();
  } catch (error) {
    if (request === launchRequest) status.textContent = error.message || 'Could not open local admin.';
  }
}

window.addEventListener('hashchange', () => {
  if (launchToken()) return load();
});

lock.addEventListener('click', async () => {
  lock.disabled = true;
  try {
    const response = await fetch('/api/logout', {method: 'POST'});
    if (!response.ok) throw new Error();
    // Drop the page and its private in-memory data after locking.
    active = false;
    launchRequest += 1;
    auditRequest += 1;
    dashboard.replaceChildren();
    dashboard.hidden = true;
    session.hidden = true;
    nav.hidden = true;
    menu.hidden = true;
    location.replace('/?locked=1');
  } catch {
    lock.disabled = false;
    status.textContent = 'Could not lock the session. Stop the local app from the terminal.';
  }
});

if (!location.hash && new URLSearchParams(location.search).has('locked')) {
  status.textContent = 'Session locked. Request a fresh launch link to reopen it.';
} else load();
