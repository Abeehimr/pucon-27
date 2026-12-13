import { registrationPayment } from './registration-payment.js';
import { registrationPricing } from './registration-pricing.js';
import { fillSemesters, readParticipantFields, registrationRoster, showSavedDetails } from './registration-roster.js';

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
const payment = registrationPayment(origin);
const pricing = registrationPricing(origin, draft.querySelector('[data-card-field="email"]'), payment.setVisible);
const roster = registrationRoster(origin, draft);
const submit = document.querySelector('#registration-submit');
const submitStatus = document.querySelector('#registration-submit-status');
const paymentInstructions = document.querySelector('#payment-instructions');
const paymentSupport = document.querySelector('#payment-support');
const confirmation = document.querySelector('#registration-confirmation');
const moduleDetails = new Map();
const money = new Intl.NumberFormat('en-PK', {style: 'currency', currency: 'PKR'});
let sequence = 0;
let pending;
let captain;
let lastAttempt;
let paymentConfigured = false;

fillSemesters(draft);

function clearCard() {
  sequence += 1;
  pending?.abort();
  saved.replaceChildren();
  saved.hidden = true;
  draft.hidden = true;
  for (const input of draft.querySelectorAll('[data-card-field]')) input.value = '';
  card.hidden = true;
  status.textContent = '';
  captain = undefined;
  submitStatus.textContent = '';
  pricing.clear();
  payment.clear();
}

id.addEventListener('input', clearCard);
modules.addEventListener('change', () => {
  clearCard();
  roster.setModule(moduleDetails.get(modules.value));
});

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
      showSavedDetails(saved, result.card);
      status.textContent = 'Saved card found. Contact organizers to correct any details.';
    } else {
      draft.hidden = false;
      status.textContent = 'No saved card. Enter the participant’s details below.';
    }
    card.hidden = false;
    captain = { id_number: id.value.trim(), saved: Boolean(result.card) };
    pricing.show({ moduleSlug: modules.value, identifier: captain.id_number, saved: captain.saved });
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
    for (const module of await response.json()) {
      if (module.availability === 'open') moduleDetails.set(module.slug, module);
    }
    for (const option of [...modules.options]) {
      if (!moduleDetails.has(option.value)) option.remove();
    }
    if (!modules.options.length) {
      moduleStatus.textContent = 'Registration is not open yet.';
      return;
    }
    const requested = new URLSearchParams(location.search).get('module');
    if (moduleDetails.has(requested) && [...modules.options].some(option => option.value === requested)) {
      modules.value = requested;
    }
    roster.setModule(moduleDetails.get(modules.value));
    moduleStatus.hidden = true;
    links.hidden = true;
    fields.hidden = false;
  } catch {
    moduleStatus.textContent = 'Could not check registration availability. Try again shortly.';
  }
}

async function loadPaymentSettings() {
  try {
    const response = await fetch(origin + '/api/registration/payment-settings', {cache: 'no-store'});
    if (!response.ok) throw new Error('Settings unavailable');
    const settings = await response.json();
    paymentConfigured = settings.configured;
    paymentInstructions.textContent = settings.configured ? settings.instructions
      : 'Payment instructions are unavailable. Do not send a transfer yet.';
    paymentSupport.textContent = settings.support_contact ? `Organizer contact: ${settings.support_contact}` : '';
    submit.disabled = !paymentConfigured;
  } catch {
    paymentInstructions.textContent = 'Could not load payment instructions. Reload before sending a transfer.';
  }
}

function showConfirmation(registration) {
  const moduleName = modules.selectedOptions[0]?.text ?? registration.module_slug;
  document.querySelector('#confirmation-reference').textContent = `Registration ID: ${registration.registration_id}`;
  const team = registration.team_name ? ` · ${registration.team_name}` : '';
  document.querySelector('#confirmation-summary').textContent =
    `${moduleName}${team} · ${registration.participant_count} participant(s)`;
  const flags = [
    registration.amount_mismatch ? 'The amount paid differs from the quoted fee.' : '',
    registration.duplicate_reference ? 'This transfer reference was used on another entry.' : '',
  ].filter(Boolean).join(' ');
  document.querySelector('#confirmation-payment').textContent =
    `Payment pending review. Due: ${money.format(registration.payable_paisa / 100)}. Paid: ${money.format(registration.amount_paid_paisa / 100)}. ${flags}`.trim();
  document.querySelector('#confirmation-support').textContent = `Organizer contact: ${registration.support_contact}`;
  clearCard();
  id.value = '';
  roster.setModule(undefined);
  lastAttempt = undefined;
  fields.hidden = true;
  confirmation.hidden = false;
  confirmation.focus();
}

submit.addEventListener('click', async () => {
  if (submit.disabled || !paymentConfigured) return;
  let quote;
  let body;
  try {
    if (!captain) throw new Error('Look up the captain before submitting.');
    const team = roster.read();
    quote = pricing.read();
    const evidence = payment.read();
    const entry = JSON.stringify({
      module_slug: modules.value,
      team_name: team.team_name,
      members: [{ id_number: captain.id_number, details: captain.saved ? null : readParticipantFields(draft) },
        ...team.teammates],
      discount_code: quote.code,
      quoted_bill: quote.bill,
      ...evidence.fields,
    });
    if (lastAttempt?.entry !== entry || lastAttempt.receipt !== evidence.receipt) {
      lastAttempt = {entry, receipt: evidence.receipt, key: crypto.randomUUID()};
    }
    body = new FormData();
    body.set('entry', lastAttempt.entry);
    body.set('receipt', lastAttempt.receipt, 'receipt');
  } catch (error) {
    submitStatus.textContent = error.message;
    return;
  }
  submit.disabled = true;
  fields.inert = true;
  submitStatus.textContent = 'Submitting registration…';
  try {
    const response = await fetch(origin + '/api/registrations', {
      method: 'POST', headers: { 'Idempotency-Key': lastAttempt.key }, body, cache: 'no-store',
    });
    const result = await response.json();
    if (!response.ok) {
      if (result.code === 'quote_changed' && result.quote) pricing.update(result.quote, quote.code);
      submitStatus.textContent = result.detail || 'Registration could not be submitted.';
      return;
    }
    showConfirmation(result);
  } catch {
    submitStatus.textContent = 'Could not confirm registration. Retry with the same details.';
  } finally {
    fields.inert = false;
    submit.disabled = !paymentConfigured;
  }
});

loadModules();
loadPaymentSettings();
