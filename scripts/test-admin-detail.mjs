import assert from 'node:assert/strict';
import {adminParticipants, adminRegistrations} from '../admin/registrations.js';

function element() {
  const children = [];
  return {
    children,
    listeners: {},
    get rows() { return children; },
    classList: {remove() {}},
    setAttribute() {},
    dataset: {},
    append(...items) { children.push(...items); },
    replaceChildren() { children.length = 0; },
    insertRow() { const row = element(); children.push(row); return row; },
    insertCell() { const cell = element(); children.push(cell); return cell; },
    addEventListener(type, handler) { this.listeners[type] = handler; },
    focus() {},
    removeAttribute() {},
    reset() {},
    querySelectorAll() { return []; },
    querySelector() { return reverse; },
    closest() { return element(); },
    elements: new Proxy({}, {get(target, key) { return target[key] ??= {add() {}, addEventListener() {}}; }}),
  };
}

const reverse = element();
const elements = new Map();
function find(selector) {
  if (!elements.has(selector)) elements.set(selector, element());
  return elements.get(selector);
}

globalThis.document = {querySelector: find, createElement: element, addEventListener() {}};
globalThis.Option = class {};
const id = '00000000-0000-4000-8000-000000000001';
const member = {id: '00000000-0000-4000-8000-000000000002', position: 0, full_name: 'Fixture Captain'};
const entry = {
  id, module_slug: 'quiz-competition', status: 'pending', fee_paisa: 90000, payable_paisa: 90000,
  amount_paisa: 90000, transfer_reference: 'TEST-1', sender_name: 'Fixture Sender', members: [member],
  mail: [{id: member.id, kind: 'submitted', state: 'failed', attempts: 4}],
};
globalThis.fetch = async () => ({ok: true, status: 200, json: async () => entry});
const registration = adminRegistrations();

await registration.open(id);
assert.equal(find('#registration-admin-status').textContent, '');
assert.equal(find('#registration-detail').hidden, false);
assert.equal(find('#registration-flags').hidden, true);
assert.equal(find('#registration-members').children[0].children[4].textContent, member.id);
assert.equal(find('#payment-correction').elements.reference.value, 'TEST-1');
assert.equal(find('#roster-correction').elements.members.value, member.id);
const emailRow = find('#registration-mail').children[0];
assert.equal(emailRow.children[1].textContent, 'Failed');
assert.equal(emailRow.children[3].children[0].textContent, 'Retry email');
const rejection = find('#send-payment-rejection');
assert.equal(rejection.hidden, false);
globalThis.window = {confirm: () => false};
await rejection.listeners.click();
assert.equal(entry.mail.length, 1);
window.confirm = () => true;
globalThis.fetch = async (path, options) => {
  if (options.method === 'POST') {
    assert.equal(path, '/api/registrations/' + id + '/mail/rejection');
    entry.mail.push({kind: 'rejected', state: 'queued', attempts: 0});
    return {ok: true, status: 204};
  }
  return {ok: true, status: 200, json: async () => entry};
};
await rejection.listeners.click();
assert.equal(rejection.hidden, true);
assert.equal(find('#registration-mail').children[1].children[1].textContent, 'Queued');

entry.amount_mismatch = true;
await registration.open(id, true);
assert.equal(find('#registration-admin-status').textContent, '');
assert.equal(find('#registration-flags').children.length, 1);
assert.equal(find('#confirm-payment').disabled, true);
assert.equal(find('#registration-members').children.length, 1);
assert.equal(find('#admin-receipt').src, '/api/registrations/' + id + '/receipt');
console.log('Admin detail renders participant UUIDs and payment controls with and without flags.');

const windowListeners = new Map();
globalThis.window = {addEventListener(type, callback) { windowListeners.set(type, callback); }, scrollTo() {}};
globalThis.location = {pathname: '/audit', search: '', hash: '#token=old'};
globalThis.history = {replaceState() { location.hash = ''; }};
let hasSession = false;
const offeredTokens = [];
globalThis.fetch = async (path, options) => {
  if (path === '/api/session') {
    const {token} = JSON.parse(options.body);
    offeredTokens.push(token);
    if (token === 'fresh') {
      hasSession = true;
      return {ok: true, status: 204};
    }
    return {ok: false, status: 401};
  }
  assert.equal(path, '/api/dashboard');
  return hasSession
    ? {ok: true, status: 200, json: async () => ({actor: 'fixture', database: 'fixture', events: []})}
    : {ok: false, status: 401, json: async () => ({detail: 'Open the private launch link to connect.'})};
};

await import('../admin/admin.js');
await new Promise(resolve => setImmediate(resolve));
assert.match(find('#status').textContent, /Open a fresh admin link/);
location.hash = '#token=fresh';
await windowListeners.get('hashchange')();
assert.equal(find('#dashboard').hidden, false);
assert.equal(location.hash, '');
location.hash = '#token=old';
await windowListeners.get('hashchange')();
assert.equal(find('#status').textContent, '');
assert.deepEqual(offeredTokens, ['old', 'fresh', 'old']);
console.log('Admin accepts a fresh launch link in the same tab and preserves an active session when an old link is reused.');

const searched = [];
const visited = [];
window.getSelection = () => null;
globalThis.fetch = async (path, options) => {
  assert.equal(path, '/api/participants/search');
  assert.equal(options.method, 'POST');
  searched.push(JSON.parse(options.body));
  return {ok: true, json: async () => ({total: 1, page_size: 25, rows: [{...member, registration_count: 1}]})};
};
adminParticipants(path => visited.push(path));
const search = find('#participant-search');
search.elements.q.value = '00000-0000000-1';
search.listeners.submit({preventDefault() {}});
await new Promise(resolve => setImmediate(resolve));
assert.deepEqual(searched, [{q: '00000-0000000-1', page: 1}]);
const participantRow = find('#participant-list-rows').rows[0];
const participantPath = '/participants/' + member.id;
assert.equal(participantRow.children[0].children[0].href, participantPath);
participantRow.listeners.click({target: {closest() { return null; }}});
participantRow.listeners.click({target: {closest() { return {}; }}});
assert.deepEqual(visited, [participantPath]);
console.log('Participant CNIC search uses POST and row clicks open the participant detail.');
