import {registrationPayment, showNotice} from './registration-payment.js';
import {money, registrationQuote, showBill} from './registration-pricing.js';
import {eligible, fillSemesters, firstIncomplete, formatCnic, limitPhone, readParticipantFields, registrationSteps} from './registration-roster.js';

const find = selector => document.querySelector(selector);
const origin = find('[data-registration-api]').dataset.registrationApi;
const fields = find('#registration-fields');
const title = find('#registration-title');
const pageStatus = find('#registration-status');
const participantStatus = find('#participant-status');
const participantForm = find('#participant-form');
const cardFields = find('#participant-fields');
const nextParticipant = find('#participant-next');
const retryLookup = find('#participant-retry');
const participantHelp = find('#participant-help');
const idInput = find('#participant-id');
const phoneInput = find('[data-card-field="phone"]');
const inputs = [...cardFields.querySelectorAll('[data-card-field]')];
const semester = cardFields.querySelector('[data-card-field="semester"]');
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
// Keep fetched details out of session storage and scoped to this roster member.
const checkedCards = new WeakMap();
const storageKey = 'pucon-registration-v2';
const emptyDraft = () => ({module: '', count: 1, members: [], step: 'module'});
let draft = emptyDraft();
let step;
let memberIndex = 0;
let quote;
let settings;
let loading = false;
let submitting = false;
let lookupTimer;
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
  invalidateBill();
  clearPayment();
}

function syncStudentFields() {
  const student = semester.value !== 'nonstudent';
  for (const label of cardFields.querySelectorAll('[data-student]')) {
    label.hidden = !student;
    const input = label.querySelector('input');
    input.disabled = !student;
    input.required = student;
  }
}

function member() {
  return draft.members[memberIndex] ??= {};
}

function eligibilityNote(module) {
  const range = module.min_semester === null ? '' : ' Students must be in semesters ' + module.min_semester + '–' + module.max_semester + '.';
  return (module.allow_non_students ? 'Non-students welcome.' : 'Students only.') + range;
}

function showParticipant() {
  const module = selectedModule();
  for (const option of semester.options) {
    if (option.value) option.disabled = !eligible(module, option.value === 'nonstudent' ? null : Number(option.value));
  }
  idInput.value = formatCnic(member().id ?? '');
  updateGuide(idInput);
  checkParticipant();
}

function showTeam() {
  const module = selectedModule();
  const counts = Array.from({length: module.max_team_size - module.min_team_size + 1},
    (_, index) => String(module.min_team_size + index));
  teamCount.replaceChildren(teamCount.options[0], ...counts.map(count => new Option(count, count)));
  teamCount.value = String(draft.teamInput?.count ?? draft.count);
  if (!teamCount.value) teamCount.value = counts[0];
  teamCount.disabled = counts.length === 1;
  teamName.value = draft.teamInput?.name ?? draft.team ?? '';
  const guidance = counts.length === 1 ? 'This module requires exactly ' + counts[0] + ' participants.'
    : 'Choose ' + counts[0] + ' to ' + counts.at(-1) + ' participants.';
  find('#roster-rules').textContent = guidance + ' ' + eligibilityNote(module)
    + ' ' + (module.allow_repeat_entries
      ? 'Repeat entries are allowed. If the same participants enter again, use a different team name.' : 'Each participant can join only one team in this module.');
}

function writeLocation(key, replace) {
  if (location.hash === '#' + key) return;
  if (replace) history.replaceState(null, '', '#' + key);
  else history.pushState({previousStep: location.hash.slice(1)}, '', '#' + key);
}

function showStep(requested, replace = false) {
  if (loading || submitting || finished) return;
  cancelLookup();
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
    title.textContent = 'Participant ' + (memberIndex + 1) + ' of ' + draft.count + (memberIndex === 0 ? ' · Captain' : '');
    showParticipant();
  } else {
    title.textContent = titles[step];
  }
  find('#registration-context').textContent = step === 'module' || step === 'payment' ? '' : moduleLabel();
  if (step === 'module') {
    const current = draft.module || new URLSearchParams(location.search).get('module');
    for (const choice of moduleChoices) {
      if (choice.dataset.module === current && !choice.disabled) choice.setAttribute('aria-current', 'true');
      else choice.removeAttribute('aria-current');
    }
  }
  if (step === 'team') showTeam();
  if (step === 'discount') {
    discount.value = draft.discountInput ?? draft.code ?? '';
    quoteContinue.disabled = !quote || discount.value.trim() !== draft.code;
    quoteStatus.textContent = '';
    find('#quote-total').hidden = !quote;
    if (quote) showBill(find('#quote-total'), quote);
    else priceDiscount(draft.code ?? '', true);
  }
  if (step === 'payment') showPayment();
  save();
  const current = step === 'module' && moduleForm.querySelector('[aria-current]');
  const target = current || title;
  target.focus({preventScroll: true});
  target.scrollIntoView({block: current ? 'center' : 'start', behavior: 'instant'});
}

function goNext() {
  const steps = registrationSteps(selectedModule(), draft.count);
  showStep(steps[steps.indexOf(step) + 1]);
}

function goBack() {
  const steps = registrationSteps(selectedModule(), draft.count);
  const previous = steps[steps.indexOf(step) - 1];
  if (previous && history.state?.previousStep === previous) history.back();
  else if (previous) showStep(previous, true);
}

history.scrollRestoration = 'manual';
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

moduleForm.addEventListener('submit', event => {
  event.preventDefault();
  const slug = event.submitter?.dataset.module;
  if (step !== 'module' || !openModules.has(slug)) return;
  if (slug !== draft.module) {
    const hasDetails = draft.teamInput || draft.team || draft.members.some(person => person?.id)
      || draft.discountInput || draft.transfer;
    if (hasDetails && !window.confirm('Changing modules clears your team, participant and payment details. Continue?')) return;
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
    body: JSON.stringify({module_slug: draft.module, id_number: normalizeId(id)}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.detail || 'Could not look up this participant.');
  return result.card;
}

function cancelLookup() {
  clearTimeout(lookupTimer);
  lookupRequest?.abort();
  lookupRequest = undefined;
}

function isDuplicate(id) {
  return draft.members.some((person, index) => index !== memberIndex && normalizeId(person?.id ?? '') === normalizeId(id));
}

function updateGuide(input) {
  const mask = input === idInput ? input.placeholder
    : 'X'.repeat(input.value.startsWith('+') ? 13 : 11);
  const length = input.value.length;
  input.nextElementSibling.textContent = length && length < mask.length
    ? ' '.repeat(length) + mask.slice(length) : '';
}

// Keep maxlength at 13 so a pasted +92 number can replace a local number.
phoneInput.addEventListener('input', () => {
  const value = limitPhone(phoneInput.value);
  if (phoneInput.value !== value) phoneInput.value = value;
  updateGuide(phoneInput);
});

idInput.addEventListener('input', event => {
  const raw = idInput.value;
  const id = formatCnic(raw);
  if (id !== raw) {
    let caret = formatCnic(raw.slice(0, idInput.selectionStart)).length;
    if (event.inputType === 'deleteContentForward' && id[caret] === '-') caret++;
    idInput.value = id;
    idInput.setSelectionRange(caret, caret);
  }
  updateGuide(idInput);
  const previous = normalizeId(member().id ?? '');
  if (previous !== normalizeId(id)) {
    draft.members[memberIndex] = {id};
    invalidateBill();
    clearPayment();
  } else member().id = id;
  save();
  checkParticipant();
});

function checkParticipant() {
  cancelLookup();
  nextParticipant.disabled = true;
  nextParticipant.textContent = 'Continue';
  cardFields.disabled = true;
  participantHelp.hidden = true;
  retryLookup.hidden = true;
  for (const input of inputs) input.value = '';
  updateGuide(phoneInput);
  syncStudentFields();
  const id = normalizeId(idInput.value);
  if (!idInput.validity.valid) {
    member().complete = false;
    showNotice(participantStatus, 'Enter 13 digits to unlock the fields.');
    return;
  }
  if (isDuplicate(id)) {
    member().complete = false;
    showNotice(participantStatus, 'This participant is already on your roster.', 'error');
    return;
  }
  if (checkedCards.has(member())) {
    displayCard(checkedCards.get(member()));
    return;
  }
  showNotice(participantStatus, 'Checking for a saved card…');
  lookupTimer = setTimeout(() => checkCard(id), 300);
}

retryLookup.addEventListener('click', checkParticipant);

function rememberCard(person, card, signature) {
  if (person.saved !== Boolean(card) || person.signature !== signature) {
    person.complete = false;
    person.details = undefined;
    invalidateBill();
    clearPayment();
  }
  person.saved = Boolean(card);
  person.signature = signature;
  checkedCards.set(person, card);
}

async function checkCard(id) {
  const request = new AbortController();
  lookupRequest = request;
  try {
    const card = await lookup(id, request.signal);
    const signature = card && await fingerprint(JSON.stringify(card));
    if (lookupRequest !== request) return;
    rememberCard(member(), card, signature);
    displayCard(card);
    save();
  } catch (error) {
    if (lookupRequest !== request) return;
    showNotice(participantStatus, error.message || 'Could not check this participant.', 'error');
    retryLookup.hidden = false;
  } finally {
    if (lookupRequest === request) lookupRequest = undefined;
  }
}

function finishParticipant(semesterValue) {
  if (!eligible(selectedModule(), semesterValue)) {
    const module = selectedModule();
    showNotice(participantStatus, eligibilityNote(module)
      + ' Contact organizers if the saved details need correction.', 'error');
    return;
  }
  member().complete = true;
  goNext();
}

cardFields.addEventListener('input', () => {
  if (cardFields.disabled || member().saved) return;
  participantStatus.textContent = '';
  syncStudentFields();
  const person = member();
  person.fields = Object.fromEntries(inputs.map(input => [input.dataset.cardField, input.value]));
  person.complete = false;
  invalidateBill();
  clearPayment();
  save();
});
participantForm.addEventListener('submit', event => {
  event.preventDefault();
  const id = normalizeId(idInput.value);
  if (normalizeId(member().id ?? '') !== id || nextParticipant.disabled || !checkedCards.has(member()) || isDuplicate(id)) return;
  const card = checkedCards.get(member());
  if (card) {
    finishParticipant(card.semester);
    return;
  }
  try {
    const details = readParticipantFields(cardFields);
    if (details.semester === null) {
      details.institution = null;
      details.degree = null;
    }
    member().details = details;
    finishParticipant(details.semester);
  } catch (error) {
    showNotice(participantStatus, error.message, 'error');
  }
});

function displayCard(card) {
  const person = member();
  const saved = Boolean(card);
  const allowed = !saved || eligible(selectedModule(), card.semester);
  cardFields.disabled = false;
  for (const input of inputs) {
    const key = input.dataset.cardField;
    input.value = saved ? (card[key] ?? (key === 'semester' ? 'nonstudent' : '')) : person.fields?.[key] ?? '';
    if (input !== semester) input.readOnly = saved;
  }
  if (!saved) phoneInput.value = limitPhone(phoneInput.value);
  updateGuide(phoneInput);
  semester.disabled = saved;
  if (!saved && semester.selectedOptions[0]?.disabled) semester.value = '';
  syncStudentFields();
  nextParticipant.disabled = !allowed;
  nextParticipant.textContent = saved ? 'Confirm and continue' : 'Continue';
  if (!saved) {
    showNotice(participantStatus, '');
    return;
  }
  person.fields = undefined;
  showNotice(participantStatus, allowed ? 'Saved details found. Review them before continuing.'
    : 'This participant is ineligible. ' + eligibilityNote(selectedModule()), allowed ? 'info' : 'error');
  participantHelp.hidden = false;
  const guidance = 'Incorrect details? Contact the organizers to update this card.'
    + (allowed ? ' You can continue with the saved details.' : '');
  participantHelp.textContent = guidance;
  loadSettings().then(config => {
    if (draft.members[memberIndex] === person && !participantHelp.hidden && config?.support_contact) {
      participantHelp.textContent = guidance + ' Organizer contact: ' + config.support_contact;
    }
  });
}

discount.addEventListener('input', () => {
  draft.discountInput = discount.value;
  draft.discountReady = false;
  quoteContinue.disabled = true;
  quoteStatus.textContent = '';
  save();
  if (!discount.value.trim()) priceDiscount('');
});

async function loadQuote(code, status, restoring = false) {
  const request = ++quoteRequest;
  const editing = () => status === quoteStatus && discount.value.trim() !== code;
  showNotice(status, 'Checking the fee…');
  try {
    const result = await registrationQuote(origin, draft, code);
    if (request !== quoteRequest) return false;
    if (editing() && !restoring) return false;
    quote = result;
    draft.code = result.code_status === 'unavailable' ? '' : code;
    if (!editing()) draft.discountInput = draft.code;
    showNotice(status, result.code_status === 'unavailable' ? 'That code is unavailable. Try another code or continue with the total shown.'
      : result.code_status === 'no_extra_saving' ? 'Your current discount already gives the best price.' : '',
    result.code_status === 'unavailable' ? 'warning' : 'info');
    return true;
  } catch (error) {
    if (request === quoteRequest && (!editing() || restoring)) showNotice(status, error.message || 'Could not load the fee. Try again.', 'error');
    return false;
  }
}

async function priceDiscount(code, restoring = false) {
  quoteContinue.disabled = true;
  if (await loadQuote(code, quoteStatus, restoring)) {
    showBill(find('#quote-total'), quote);
    discount.value = draft.discountInput;
    quoteContinue.disabled = discount.value.trim() !== draft.code;
    save();
  }
}
find('#quote-form').addEventListener('submit', event => {
  event.preventDefault();
  priceDiscount(discount.value.trim());
});
quoteContinue.addEventListener('click', () => {
  if (!quote || discount.value.trim() !== draft.code) return;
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

function showPaymentBill() {
  showBill(find('#payment-bill'), quote);
  find('#transfer-amount').placeholder = 'e.g. ' + (quote.payable_paisa / 100).toFixed(2);
}

async function showPayment() {
  const visit = ++paymentVisit;
  const instructions = find('#payment-instructions');

  const note = find('#registration-submit-status');
  submit.disabled = true;
  find('#payment-bill').hidden = true;
  note.textContent = '';
  find('#payment-summary').textContent = [moduleLabel(), draft.team, draft.count + (draft.count === 1 ? ' participant' : ' participants')]
    .filter(Boolean).join(' · ');
  transferInputs.forEach((input, index) => { input.value = draft.transfer?.[index] ?? ''; });
  showNotice(instructions, 'Loading payment instructions…');
  if (!quote && !await loadQuote(draft.code ?? '', note)) {
    if (step === 'payment' && visit === paymentVisit) showNotice(instructions, 'Go back to the fee step to refresh your bill before paying.', 'warning');
    return;
  }
  if (step !== 'payment' || visit !== paymentVisit) return;
  showPaymentBill();
  if (quote.code_status === 'unavailable') {
    showNotice(note, 'Your discount code is no longer available. Review the updated total before paying.', 'warning');
    save();
  }
  const config = await loadSettings();
  if (step !== 'payment' || visit !== paymentVisit) return;
  if (!config?.configured) {
    showNotice(instructions, 'Payment instructions are unavailable. Wait before sending a transfer.', 'warning');
  } else {
    showNotice(instructions, config.instructions === 'Test transfer only. Do not send money.' ? '' : config.instructions);
  }
  submit.disabled = !config?.configured;
}

function showConfirmation(result) {
  finished = true;
  save();
  payment.clear();
  fields.hidden = true;
  find('#registration-navigation').hidden = true;
  find('#registration-progress').hidden = true;
  find('#registration-step-label').textContent = '';
  title.textContent = 'Registration received';
  find('#registration-context').textContent = '';
  find('#confirmation-summary').textContent = [moduleLabel(), result.team_name, result.participant_count + (result.participant_count === 1 ? ' participant' : ' participants')].filter(Boolean).join(' · ');
  find('#confirmation-due').textContent = money.format(result.payable_paisa / 100);
  find('#confirmation-paid').textContent = money.format(result.amount_paid_paisa / 100);
  find('#confirmation-warning').textContent = [
    result.amount_mismatch && 'The amount paid differs from the quoted fee.',
    result.duplicate_reference && 'This transfer reference was used on another entry.',
  ].filter(Boolean).join(' ');
  const support = find('#confirmation-support');
  support.textContent = result.support_contact;
  if (/^[^@\s?]+@[^@\s?]+$/.test(result.support_contact)) support.href = 'mailto:' + result.support_contact;
  draft = emptyDraft();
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
    if (!evidence) return;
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
    showNotice(note, 'Submitting registration…');
    const response = await fetch(origin + '/api/registrations', {
      method: 'POST', headers: {'Idempotency-Key': draft.attempt.key}, body, cache: 'no-store',
    });
    const result = await response.json();
    if (!response.ok) {
      if (result.code === 'quote_changed' && result.quote) {
        quote = result.quote;
        if (quote.code_status === 'unavailable') draft.discountInput = draft.code = '';
        showPaymentBill();
        save();
      }
      throw new Error(result.detail || 'Registration could not be submitted.');
    }
    showConfirmation(result);
  } catch (error) {
    fields.inert = false;
    showNotice(note, error instanceof TypeError ? 'Could not confirm registration. Retry with the same details and receipt.' : error.message, 'error');
    note.focus();
  } finally {
    submitting = false;
    fields.inert = false;
    find('#registration-navigation').inert = false;
    submit.disabled = finished || !settings?.configured;
  }
});

async function restoreParticipants() {
  let notice = '';
  for (const [index, person] of draft.members.entries()) {
    if (!person?.complete) continue;
    let details = person.details;
    if (person.saved) {
      details = undefined;
      try {
        const card = await lookup(person.id);
        rememberCard(person, card, card && await fingerprint(JSON.stringify(card)));
        if (person.complete) details = card;
      } catch {
        // Ask for a fresh lookup when the saved card cannot be verified.
      }
    }
    if (details && eligible(selectedModule(), details.semester)) continue;
    person.complete = false;
    if (!notice) {
      draft.step = 'participant-' + (index + 1);
      invalidateBill();
      notice = details ? eligibilityNote(selectedModule()) + ' Review this participant’s details.'
        : 'Review this participant’s saved details before continuing.';
    }
  }
  return notice;
}

async function start() {
  loading = true;
  fillSemesters(cardFields);
  try {
    const response = await fetch(origin + '/api/modules', {cache: 'no-store'});
    if (!response.ok) throw new Error();
    const modules = new Map((await response.json()).map(module => [module.slug, module]));
    for (const choice of moduleChoices) {
      const module = modules.get(choice.dataset.module);
      const availability = module?.availability ?? 'closed';
      const available = availability === 'open';
      choice.dataset.availability = availability;
      choice.disabled = !available;
      const status = choice.querySelector('small');
      if (available) {
        openModules.set(module.slug, module);
        const size = module.min_team_size === module.max_team_size
          ? (module.max_team_size === 1 ? (module.allow_repeat_entries ? 'Solo · Repeats allowed' : 'Solo entry') : module.max_team_size + ' participants')
          : module.min_team_size + '–' + module.max_team_size + ' participants';
        status.textContent = 'Open · ' + size + ' · ' + eligibilityNote(module);
      } else {
        status.textContent = {expired: 'Deadline passed', full: 'Full'}[availability] ?? 'Closed';
      }
    }
    find('#module-availability-notice').textContent = openModules.size ? '' : 'Registration is not open for any module right now.';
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
    const notice = module ? await restoreParticipants() : '';
    loading = false;
    showStep(draft.step, true);
    if (notice) showNotice(participantStatus, notice, 'warning');
    if (restoredPayment && step === 'payment') {
      showNotice(find('#receipt-status'), 'Choose your receipt again to submit after a refresh.', 'warning');
    }
  } catch {
    showNotice(pageStatus, 'Could not check registration availability.', 'error');
    find('#registration-reload').hidden = false;
  } finally {
    loading = false;
  }
}

find('#registration-reload').addEventListener('click', () => location.reload());
start();
