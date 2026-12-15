import {registrationPayment} from './registration-payment.js';
import {money, registrationQuote, showBill} from './registration-pricing.js';
import {fillSemesters, firstIncomplete, readParticipantFields, registrationSteps, showSavedDetails} from './registration-roster.js';

const find = selector => document.querySelector(selector);
const origin = find('[data-registration-api]').dataset.registrationApi;
const fields = find('#registration-fields');
const title = find('#registration-title');
const pageStatus = find('#registration-status');
const participantStatus = find('#participant-status');
const lookupForm = find('#participant-lookup');
const idInput = find('#participant-id');
const newForm = find('#participant-new');
const inputs = [...newForm.querySelectorAll('[data-card-field]')];
const semester = newForm.querySelector('[data-card-field="semester"]');
const moduleForm = find('#registration-module');
const teamForm = find('#registration-roster');
const teamName = find('#registration-team-name');
const teamCount = find('#registration-team-count');
const discount = find('#discount-code');
const quoteStatus = find('#quote-status');
const quoteContinue = find('#quote-continue');
const submit = find('#registration-submit');
const payment = registrationPayment(origin);
const moduleChoices = [...moduleForm.querySelectorAll('[data-module]')];
const openModules = new Map();
const checkedCards = new Map();
const storageKey = 'pucon-registration-v2';
const emptyDraft = () => ({module: '', count: 1, members: [], step: 'module'});
let draft = emptyDraft();
let step;
let memberIndex = 0;
let quote;
let settings;
let loading = false;
let submitting = false;
let lookupRequest;
let quoteRequest = 0;
let paymentVisit = 0;
let finished = false;

try {
  const restored = JSON.parse(sessionStorage.getItem(storageKey));
  if (restored && Array.isArray(restored.members)) draft = restored;
} catch {
  // Registration can proceed without browser storage.
}

function save() {
  try {
    if (finished) sessionStorage.removeItem(storageKey);
    else sessionStorage.setItem(storageKey, JSON.stringify(draft));
  } catch {
    // Keep the current draft in memory when storage is unavailable.
  }
}

async function fingerprint(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : await value.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

const selectedModule = () => openModules.get(draft.module);
const moduleLabel = () => moduleChoices.find(choice => choice.dataset.module === draft.module)?.querySelector('strong').textContent;
const normalizeId = value => value.trim().replaceAll('-', '');
const isParticipant = key => key?.startsWith('participant-');

function invalidateBill() {
  draft.discountReady = false;
  quote = undefined;
  quoteRequest += 1;
}

function clearPayment() {
  draft.transfer = undefined;
  payment.clear();
}

function resetDraft(module = '') {
  draft = {...emptyDraft(), module};
  checkedCards.clear();
  invalidateBill();
  clearPayment();
}

function syncStudentFields() {
  const student = Boolean(semester.value && semester.value !== 'nonstudent');
  for (const label of newForm.querySelectorAll('[data-student]')) {
    label.hidden = !student;
    const input = label.querySelector('input');
    input.disabled = !student;
    input.required = student;
  }
}

function member() {
  return draft.members[memberIndex] ??= {};
}

function eligible(semesterValue) {
  const module = selectedModule();
  return module.min_semester === null || (semesterValue !== null
    && semesterValue >= module.min_semester && semesterValue <= module.max_semester);
}

function showParticipant() {
  const person = member();
  const card = checkedCards.get(normalizeId(person.id ?? ''));
  const showSaved = person.saved && card;
  const showNew = person.saved === false;
  idInput.value = person.id ?? '';
  find('#participant-card').hidden = !showSaved && !showNew;
  find('#participant-saved').hidden = !showSaved;
  find('#participant-details').replaceChildren();
  find('#participant-help').hidden = true;
  newForm.hidden = !showNew;
  for (const input of inputs) input.value = person.fields?.[input.dataset.cardField] ?? '';
  syncStudentFields();
  if (showSaved) showSavedDetails(find('#participant-details'), card);
  else if (person.saved) participantStatus.textContent = 'Look up this participant to review the saved details.';
}

function showTeam() {
  const module = selectedModule();
  const counts = Array.from({length: module.max_team_size - module.min_team_size + 1},
    (_, index) => String(module.min_team_size + index));
  teamCount.replaceChildren(...counts.map(count => new Option(count, count)));
  teamCount.value = String(draft.teamInput?.count ?? draft.count);
  if (!teamCount.value) teamCount.value = counts[0];
  teamCount.disabled = counts.length === 1;
  teamName.value = draft.teamInput?.name ?? draft.team ?? '';
  const guidance = module.slug === 'quiz-competition' ? 'Quiz Competition requires exactly 3 participants.'
    : counts.length === 1 ? 'This module requires exactly ' + counts[0] + ' participants.'
      : 'Choose ' + counts[0] + ' to ' + counts.at(-1) + ' participants.';
  find('#roster-rules').textContent = guidance + (module.min_semester === null ? ''
    : ' Each participant must be in semesters ' + module.min_semester + '–' + module.max_semester + '.');
}

function writeLocation(key, replace) {
  if (location.hash === '#' + key) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', '#' + key);
}

function showStep(requested, replace = false) {
  if (loading || submitting || finished) return;
  lookupRequest?.abort();
  lookupRequest = undefined;
  quoteRequest += 1;
  const module = selectedModule();
  const steps = registrationSteps(module, draft.count);
  const limit = steps.indexOf(firstIncomplete(draft, module));
  const index = steps.indexOf(requested);
  step = index < 0 ? steps[limit] : steps[Math.min(index, limit)];
  draft.step = step;
  writeLocation(step, replace || requested !== step);
  const position = steps.indexOf(step);
  find('#registration-progress').hidden = false;
  find('#registration-progress-bar').max = steps.length;
  find('#registration-progress-bar').value = position + 1;
  find('#registration-step-label').textContent = 'Step ' + (position + 1) + ' of ' + steps.length;
  find('#registration-navigation').hidden = step === 'module' && !draft.module;
  find('#registration-back').hidden = position === 0;
  pageStatus.hidden = true;
  find('#registration-links').hidden = true;
  fields.hidden = false;
  for (const screen of fields.querySelectorAll('[data-step]')) {
    screen.hidden = screen.dataset.step !== (isParticipant(step) ? 'participant' : step);
  }
  participantStatus.textContent = '';
  const titles = {module: 'Choose a module', team: 'Set up your team', discount: 'Review your fee', payment: 'Pay and submit'};
  if (isParticipant(step)) {
    memberIndex = Number(step.split('-')[1]) - 1;
    title.textContent = memberIndex === 0 ? 'Captain details' : 'Participant ' + (memberIndex + 1) + ' of ' + draft.count;
    showParticipant();
  } else {
    title.textContent = titles[step];
  }
  find('#registration-context').textContent = step === 'module' ? '' : moduleLabel();
  if (step === 'module') {
    const selected = moduleForm.elements.module;
    selected.value = draft.moduleInput || draft.module || new URLSearchParams(location.search).get('module') || '';
    if (!openModules.has(selected.value)) selected.value = '';
  }
  if (step === 'team') showTeam();
  if (step === 'discount') {
    discount.value = draft.discountInput ?? draft.code ?? '';
    quoteContinue.disabled = !quote;
    quoteStatus.textContent = '';
    find('#quote-total').hidden = !quote;
    if (quote) showBill(find('#quote-total'), quote);
    else if (discount.value === (draft.code ?? '')) priceDiscount(discount.value);
  }
  if (step === 'payment') showPayment();
  save();
  title.focus();
  title.scrollIntoView({block: 'start'});
}

function goNext() {
  const steps = registrationSteps(selectedModule(), draft.count);
  showStep(steps[steps.indexOf(step) + 1]);
}

function goBack() {
  const steps = registrationSteps(selectedModule(), draft.count);
  showStep(steps[steps.indexOf(step) - 1]);
}

window.addEventListener('popstate', () => {
  if (finished || submitting) writeLocation(finished ? 'done' : step, true);
  else showStep(location.hash.slice(1) || 'module', true);
});
find('#registration-back').addEventListener('click', goBack);
find('#registration-restart').addEventListener('click', () => {
  if (!window.confirm('Start over and clear your registration details?')) return;
  resetDraft();
  showStep('module', true);
});

moduleForm.addEventListener('change', () => {
  draft.moduleInput = moduleForm.elements.module.value;
  save();
});
moduleForm.addEventListener('submit', event => {
  event.preventDefault();
  const slug = moduleForm.elements.module.value;
  if (!openModules.has(slug)) return;
  if (slug !== draft.module) {
    if ((draft.teamInput?.name || draft.members.some(person => person?.id)) && !window.confirm('Changing modules clears the entered participants and payment details. Continue?')) return;
    resetDraft(slug);
    draft.count = selectedModule().min_team_size;
  }
  goNext();
});

teamForm.addEventListener('input', () => {
  draft.teamInput = {name: teamName.value, count: Number(teamCount.value)};
  save();
});
teamForm.addEventListener('submit', event => {
  event.preventDefault();
  const name = teamName.value.trim();
  if (!name) {
    teamName.setCustomValidity('Enter a team name.');
    teamName.reportValidity();
    teamName.setCustomValidity('');
    return;
  }
  const count = Number(teamCount.value);
  if (draft.members.slice(count).some(person => person?.id)
      && !window.confirm('Reducing the team removes the extra participants. Continue?')) return;
  if (draft.team !== name || draft.count !== count) {
    invalidateBill();
    clearPayment();
  }
  draft.team = name;
  draft.count = count;
  draft.members.length = Math.min(draft.members.length, count);
  goNext();
});

async function lookup(id, signal) {
  const response = await fetch(origin + '/api/participants/lookup', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, cache: 'no-store', signal,
    body: JSON.stringify({module_slug: draft.module, id_number: id}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.detail || 'Could not look up this participant.');
  return result.card;
}

idInput.addEventListener('input', () => {
  lookupRequest?.abort();
  lookupRequest = undefined;
  const person = member();
  if (normalizeId(person.id ?? '') !== normalizeId(idInput.value)) {
    draft.members[memberIndex] = {id: idInput.value};
    invalidateBill();
    clearPayment();
  } else person.id = idInput.value;
  find('#participant-card').hidden = true;
  participantStatus.textContent = '';
  save();
});

function isDuplicate(id) {
  return draft.members.some((person, index) => index !== memberIndex && normalizeId(person?.id ?? '') === normalizeId(id));
}

lookupForm.addEventListener('submit', async event => {
  event.preventDefault();
  const id = idInput.value.trim();
  if (isDuplicate(id)) {
    participantStatus.textContent = 'This participant is already on your roster.';
    return;
  }
  lookupRequest?.abort();
  const request = new AbortController();
  lookupRequest = request;
  participantStatus.textContent = 'Checking for a saved card…';
  find('#participant-card').hidden = true;
  try {
    const card = await lookup(id, request.signal);
    const signature = card && await fingerprint(JSON.stringify(card));
    if (lookupRequest !== request) return;
    const person = member();
    if (person.saved !== Boolean(card) || person.signature !== signature) {
      person.complete = false;
      person.details = undefined;
      invalidateBill();
      clearPayment();
    }
    person.id = id;
    person.saved = Boolean(card);
    person.signature = signature;
    if (card) checkedCards.set(normalizeId(id), card);
    else checkedCards.delete(normalizeId(id));
    participantStatus.textContent = card ? '' : 'Enter details to create a participant card.';
    showParticipant();
    if (!card) inputs[0].focus();
    else find('#participant-confirm').focus();
    save();
  } catch (error) {
    if (lookupRequest === request) participantStatus.textContent = error.message || 'Could not look up this participant.';
  } finally {
    if (lookupRequest === request) lookupRequest = undefined;
  }
});

function finishParticipant(semesterValue) {
  if (!eligible(semesterValue)) {
    const module = selectedModule();
    participantStatus.textContent = 'This module requires semesters ' + module.min_semester + '–' + module.max_semester
      + '. Contact organizers if the saved semester needs correction.';
    return;
  }
  member().complete = true;
  goNext();
}

newForm.addEventListener('input', () => {
  syncStudentFields();
  const person = member();
  person.fields = Object.fromEntries(inputs.map(input => [input.dataset.cardField, input.value]));
  person.complete = false;
  invalidateBill();
  clearPayment();
  save();
});
newForm.addEventListener('submit', event => {
  event.preventDefault();
  try {
    const details = readParticipantFields(newForm);
    if (details.semester === null) {
      details.institution = null;
      details.degree = null;
    }
    member().details = details;
    finishParticipant(details.semester);
  } catch (error) {
    participantStatus.textContent = error.message;
  }
});

function continueSaved() {
  const card = checkedCards.get(normalizeId(member().id));
  if (card) finishParticipant(card.semester);
}
find('#participant-confirm').addEventListener('click', continueSaved);
find('#participant-continue-saved').addEventListener('click', continueSaved);
find('#participant-correction').addEventListener('click', async () => {
  const help = find('#participant-help');
  help.hidden = false;
  const contact = find('#participant-support');
  const guidance = 'You can continue with these details. Contact the organizers to update the card against your CNIC.';
  contact.textContent = guidance;
  const config = await loadSettings();
  if (!help.hidden && config?.support_contact) contact.textContent = guidance + ' Organizer contact: ' + config.support_contact;
});

discount.addEventListener('input', () => {
  draft.discountInput = discount.value;
  invalidateBill();
  find('#quote-total').hidden = true;
  quoteContinue.disabled = true;
  quoteStatus.textContent = '';
  save();
});

async function loadQuote(code, status) {
  const request = ++quoteRequest;
  status.textContent = 'Checking the fee…';
  try {
    const result = await registrationQuote(origin, draft.module, draft.members[0], code);
    if (request !== quoteRequest) return false;
    quote = result;
    draft.code = result.code_status === 'unavailable' ? '' : code;
    draft.discountInput = code;
    status.textContent = result.code_status === 'unavailable' ? 'That code is unavailable. Apply another code or skip.'
      : result.code_status === 'no_extra_saving' ? 'Your current discount already gives the best price.' : '';
    return true;
  } catch (error) {
    if (request === quoteRequest) status.textContent = error.message || 'Could not load the fee. Try again.';
    return false;
  }
}

async function priceDiscount(code) {
  quote = undefined;
  quoteContinue.disabled = true;
  find('#quote-total').hidden = true;
  if (await loadQuote(code, quoteStatus)) {
    showBill(find('#quote-total'), quote);
    quoteContinue.disabled = quote.code_status === 'unavailable';
    if (!code) discount.value = '';
    save();
  }
}
find('#quote-form').addEventListener('submit', event => {
  event.preventDefault();
  priceDiscount(discount.value.trim());
});
find('#quote-skip').addEventListener('click', () => priceDiscount(''));
quoteContinue.addEventListener('click', () => {
  if (!quote || quote.code_status === 'unavailable') return;
  draft.discountReady = true;
  goNext();
});

async function loadSettings() {
  if (settings) return settings;
  try {
    const response = await fetch(origin + '/api/registration/payment-settings', {cache: 'no-store'});
    if (response.ok) settings = await response.json();
  } catch {
    return undefined;
  }
  return settings;
}

const transferInputs = ['transfer-reference', 'transfer-sender', 'transfer-amount'].map(id => document.getElementById(id));
for (const input of transferInputs) input.addEventListener('input', () => {
  draft.transfer = transferInputs.map(field => field.value);
  save();
});

async function showPayment() {
  const visit = ++paymentVisit;
  const instructions = find('#payment-instructions');
  const bill = find('#payment-bill');
  const note = find('#registration-submit-status');
  submit.disabled = true;
  bill.hidden = true;
  note.textContent = '';
  find('#payment-summary').textContent = [moduleLabel(), draft.team, draft.count + (draft.count === 1 ? ' participant' : ' participants')]
    .filter(Boolean).join(' · ');
  transferInputs.forEach((input, index) => { input.value = draft.transfer?.[index] ?? ''; });
  instructions.textContent = 'Loading payment instructions…';
  if (!quote && !await loadQuote(draft.code ?? '', note)) {
    if (step === 'payment' && visit === paymentVisit) instructions.textContent = 'Go back to the fee step to refresh your bill before paying.';
    return;
  }
  if (step !== 'payment' || visit !== paymentVisit) return;
  showBill(bill, quote);
  if (quote.code_status === 'unavailable') {
    note.textContent = 'Your discount code is no longer available. Review the updated total before paying.';
    save();
  }
  const config = await loadSettings();
  if (step !== 'payment' || visit !== paymentVisit) return;
  instructions.textContent = config?.configured ? config.instructions : 'Payment instructions are unavailable. Wait before sending a transfer.';
  find('#payment-support').textContent = config?.support_contact ? 'Organizer contact: ' + config.support_contact : '';
  submit.disabled = !config?.configured;
}

function showConfirmation(result) {
  finished = true;
  save();
  payment.clear();
  fields.hidden = true;
  find('#registration-navigation').hidden = true;
  find('#registration-progress').hidden = true;
  title.textContent = 'Registration received';
  find('#confirmation-reference').textContent = 'Registration ID: ' + result.registration_id;
  find('#confirmation-summary').textContent = [moduleLabel(), result.team_name, result.participant_count + ' participant(s)'].filter(Boolean).join(' · ');
  find('#confirmation-payment').textContent = 'Payment pending review. Due ' + money.format(result.payable_paisa / 100)
    + ' · Paid ' + money.format(result.amount_paid_paisa / 100) + '.'
    + (result.amount_mismatch ? ' The amount paid differs from the quoted fee.' : '')
    + (result.duplicate_reference ? ' This transfer reference was used on another entry.' : '');
  find('#confirmation-support').textContent = 'Organizer contact: ' + result.support_contact;
  draft = emptyDraft();
  checkedCards.clear();
  find('#registration-confirmation').hidden = false;
  writeLocation('done', true);
  title.focus();
  title.scrollIntoView({block: 'start'});
}

submit.addEventListener('click', async () => {
  if (submitting || !quote || !settings?.configured) return;
  const note = find('#registration-submit-status');
  submitting = true;
  submit.disabled = true;
  try {
    const evidence = payment.read();
    fields.inert = true;
    find('#registration-navigation').inert = true;
    const entry = JSON.stringify({
      module_slug: draft.module, team_name: draft.team ?? null,
      members: draft.members.map(person => ({id_number: normalizeId(person.id), details: person.saved ? null : person.details})),
      discount_code: draft.code || null,
      quoted_bill: {fee_paisa: quote.fee_paisa, saving_paisa: quote.saving_paisa, payable_paisa: quote.payable_paisa},
      ...evidence.fields,
    });
    const signature = await fingerprint(entry + ':' + await fingerprint(evidence.receipt));
    if (draft.attempt?.signature !== signature) draft.attempt = {signature, key: crypto.randomUUID()};
    save();
    const body = new FormData();
    body.set('entry', entry);
    body.set('receipt', evidence.receipt, 'receipt');
    note.textContent = 'Submitting registration…';
    const response = await fetch(origin + '/api/registrations', {
      method: 'POST', headers: {'Idempotency-Key': draft.attempt.key}, body, cache: 'no-store',
    });
    const result = await response.json();
    if (!response.ok) {
      if (result.code === 'quote_changed' && result.quote) {
        quote = result.quote;
        if (quote.code_status === 'unavailable') draft.code = '';
        showBill(find('#payment-bill'), quote);
        save();
      }
      throw new Error(result.detail || 'Registration could not be submitted.');
    }
    showConfirmation(result);
  } catch (error) {
    note.textContent = error instanceof TypeError ? 'Could not confirm registration. Retry with the same details and receipt.' : error.message;
  } finally {
    submitting = false;
    fields.inert = false;
    find('#registration-navigation').inert = false;
    submit.disabled = finished || !settings?.configured;
  }
});

async function restoreSavedCards() {
  for (const [index, person] of draft.members.entries()) {
    if (!person?.complete || !person.saved) continue;
    try {
      const card = await lookup(person.id);
      if (card) checkedCards.set(normalizeId(person.id), card);
      if (card && eligible(card.semester) && person.signature === await fingerprint(JSON.stringify(card))) continue;
    } catch {
      // Return to that participant so the user can retry the lookup.
    }
    for (const remaining of draft.members.slice(index)) {
      if (remaining?.saved) {
        remaining.complete = false;
        remaining.saved = undefined;
      }
    }
    draft.step = 'participant-' + (index + 1);
    invalidateBill();
    return 'Review this participant’s saved details before continuing.';
  }
  return '';
}

async function start() {
  loading = true;
  fillSemesters(newForm);
  try {
    const response = await fetch(origin + '/api/modules', {cache: 'no-store'});
    if (!response.ok) throw new Error();
    const modules = new Map((await response.json()).map(module => [module.slug, module]));
    const unavailable = find('#unavailable-modules');
    for (const choice of moduleChoices) {
      const module = modules.get(choice.dataset.module);
      const available = module?.availability === 'open';
      choice.hidden = !available;
      choice.querySelector('input').disabled = !available;
      if (available) {
        openModules.set(module.slug, module);
        choice.querySelector('small').textContent = module.min_team_size === module.max_team_size
          ? (module.max_team_size === 1 ? 'Solo entry' : module.max_team_size + ' participants')
          : module.min_team_size + '–' + module.max_team_size + ' participants';
      } else {
        const row = document.createElement('li');
        row.textContent = choice.querySelector('strong').textContent + ' · ' + ({expired: 'Deadline passed', full: 'Full'}[module?.availability] ?? 'Closed');
        unavailable.querySelector('ul').append(row);
      }
    }
    unavailable.hidden = !unavailable.querySelector('li');
    if (!openModules.size) {
      pageStatus.textContent = 'Registration is not open yet.';
      return;
    }
    const module = selectedModule();
    if (draft.module && !module) {
      draft.step = 'module';
    } else if (module && (draft.count < module.min_team_size || draft.count > module.max_team_size)) {
      draft.count = module.min_team_size;
      draft.team = undefined;
      draft.teamInput = undefined;
      draft.members.length = Math.min(draft.members.length, draft.count);
      invalidateBill();
    }
    const restoredPayment = draft.step === 'payment';
    const notice = module ? await restoreSavedCards() : '';
    loading = false;
    showStep(draft.step, true);
    if (notice) participantStatus.textContent = notice;
    if (restoredPayment && step === 'payment') {
      find('#receipt-status').textContent = 'Choose your receipt again to submit after a refresh.';
    }
  } catch {
    pageStatus.textContent = 'Could not check registration availability.';
    find('#registration-reload').hidden = false;
  } finally {
    loading = false;
  }
}

find('#registration-reload').addEventListener('click', () => location.reload());
start();
