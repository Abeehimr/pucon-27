import assert from 'node:assert/strict';
import {adminRegistrations} from '../admin/registrations.js';

function element() {
  const children = [];
  return {
    children,
    dataset: {},
    append(...items) { children.push(...items); },
    replaceChildren() { children.length = 0; },
    insertRow() { const row = element(); children.push(row); return row; },
    insertCell() { const cell = element(); children.push(cell); return cell; },
    addEventListener() {},
    focus() {},
    removeAttribute() {},
    reset() {},
    querySelectorAll() { return []; },
    querySelector() { return reverse; },
    closest() { return element(); },
    elements: new Proxy({}, {get(target, key) { return target[key] ??= {add() {}}; }}),
  };
}

const reverse = element();
const elements = new Map();
function find(selector) {
  if (!elements.has(selector)) elements.set(selector, element());
  return elements.get(selector);
}

globalThis.document = {querySelector: find, createElement: element};
globalThis.Option = class {};
const id = '00000000-0000-4000-8000-000000000001';
const member = {id: '00000000-0000-4000-8000-000000000002', position: 0, full_name: 'Fixture Captain'};
const entry = {
  id, module_slug: 'quiz-competition', status: 'pending', fee_paisa: 90000, payable_paisa: 90000,
  amount_paisa: 90000, transfer_reference: 'TEST-1', sender_name: 'Fixture Sender', members: [member],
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

entry.amount_mismatch = true;
await registration.open(id, true);
assert.equal(find('#registration-admin-status').textContent, '');
assert.equal(find('#registration-flags').children.length, 1);
assert.equal(find('#confirm-payment').disabled, true);
assert.equal(find('#registration-members').children.length, 1);
assert.equal(find('#admin-receipt').src, '/api/registrations/' + id + '/receipt');
console.log('Admin detail renders participant UUIDs and payment controls with and without flags.');
