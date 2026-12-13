import { registrationPayment } from './registration-payment.js';
import { registrationPricing } from './registration-pricing.js';

const page = document.querySelector('[data-registration-api]');
const origin = page.dataset.registrationApi;
const moduleStatus = document.querySelector('#registration-status');
const links = document.querySelector('#registration-links');
const fields = document.querySelector('#registration-fields');
const modules = document.querySelector('#registration-module');
const form = document.querySelector('#participant-lookup');
const id = document.querySelector('#participant-id');
const status = document.querySelector('#participant-status');
const card = document.querySelector('#participant-card');
const saved = document.querySelector('#participant-saved');
const draft = document.querySelector('#participant-new');
const semester = draft.querySelector('[data-card-field="semester"]');
const payment = registrationPayment(origin);
const pricing = registrationPricing(origin, draft.querySelector('[data-card-field="email"]'), payment.setVisible);
const labels = {
  full_name: 'Full name', email: 'Email', phone: 'Phone', semester: 'Semester',
  institution: 'Institution', degree: 'Degree',
};
let sequence = 0;
let pending;

for (let n = 1; n <= 8; n += 1) semester.add(new Option(String(n), String(n)));
semester.add(new Option('Nonstudent', 'nonstudent'));

function clearCard() {
  sequence += 1;
  pending?.abort();
  saved.replaceChildren();
  saved.hidden = true;
  draft.hidden = true;
  for (const input of draft.querySelectorAll('[data-card-field]')) input.value = '';
  card.hidden = true;
  status.textContent = '';
  pricing.clear();
  payment.clear();
}

function useSavedDetails(details) {
  for (const [key, label] of Object.entries(labels)) {
    const term = document.createElement('dt');
    const value = document.createElement('dd');
    term.textContent = label;
    value.textContent = details[key] ?? (key === 'semester' ? 'Nonstudent' : '—');
    saved.append(term, value);
  }
  saved.hidden = false;
}

id.addEventListener('input', clearCard);
modules.addEventListener('change', clearCard);

form.addEventListener('submit', async event => {
  event.preventDefault();
  clearCard();
  const current = sequence;
  const request = new AbortController();
  pending = request;
  status.textContent = 'Checking for a saved card…';
  try {
    const response = await fetch(origin + '/api/participants/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: request.signal,
      body: JSON.stringify({ module_slug: modules.value, id_number: id.value.trim() }),
    });
    if (current !== sequence) return;
    if (response.status === 429) {
      status.textContent = 'Too many lookups. Try again in a minute.';
      return;
    }
    if (response.status === 409) {
      status.textContent = 'Registration is closed for this module.';
      return;
    }
    if (response.status === 422) {
      status.textContent = 'Check the CNIC or B-form number and try again.';
      return;
    }
    if (!response.ok) throw new Error('Lookup unavailable');
    const result = await response.json();
    if (current !== sequence) return;
    if (result.card) {
      useSavedDetails(result.card);
      status.textContent = 'Saved card found. Contact organizers to correct any details.';
    } else {
      draft.hidden = false;
      status.textContent = 'No saved card. Enter the participant’s details below.';
    }
    card.hidden = false;
    pricing.show({ moduleSlug: modules.value, identifier: id.value.trim(), saved: Boolean(result.card) });
  } catch {
    if (current === sequence) status.textContent = 'Could not look up this participant. Try again shortly.';
  } finally {
    if (pending === request) pending = undefined;
  }
});

async function loadModules() {
  try {
    const response = await fetch(origin + '/api/modules', { cache: 'no-store' });
    if (!response.ok) throw new Error('Module availability unavailable');
    const open = new Set((await response.json())
      .filter(module => module.availability === 'open')
      .map(module => module.slug));
    for (const option of [...modules.options]) {
      if (!open.has(option.value)) option.remove();
    }
    if (!modules.options.length) {
      moduleStatus.textContent = 'Registration is not open yet.';
      return;
    }
    const requested = new URLSearchParams(location.search).get('module');
    if (open.has(requested) && [...modules.options].some(option => option.value === requested)) {
      modules.value = requested;
    }
    moduleStatus.hidden = true;
    links.hidden = true;
    fields.hidden = false;
  } catch {
    moduleStatus.textContent = 'Could not check registration availability. Try again shortly.';
  }
}

loadModules();
