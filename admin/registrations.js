const currency = new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR' });
const amount = paisa => currency.format(paisa / 100);
const mailKinds = {submitted: 'Registration received', confirmed: 'Payment confirmed', rejected: 'Payment rejection'};
const mailStates = {queued: 'Queued', sending: 'Sending', accepted: 'Accepted by SMTP', failed: 'Failed', superseded: 'Superseded'};

async function request(path, method = 'GET', body) {
  const response = await fetch('/api/registrations' + path, {
    method,
    ...(body ? { headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body) } : {}),
  });
  if (response.status === 204) return;
  const payload = await response.json();
  if (response.ok) return payload;
  const errors = payload.detail;
  throw new Error(Array.isArray(errors) ? errors.map(error => error.msg).join(' ') : errors || 'Registration request failed.');
}

const participantFields = ['full_name', 'email', 'phone', 'semester', 'institution', 'degree'];

function fillCard(form, member) {
  for (const name of participantFields) form.elements[name].value = member[name] ?? '';
}

function cardInput(form) {
  const fields = Object.fromEntries(participantFields.map(name => [name, form.elements[name].value.trim() || null]));
  if (fields.semester !== null) fields.semester = Number(fields.semester);
  return fields;
}

function saveCard(id, form) {
  return request('/cards/' + id, 'PUT', cardInput(form));
}

function addSemesters(form) {
  for (let n = 1; n <= 8; n += 1) form.elements.semester.add(new Option(String(n), String(n)));
}

export function adminRegistrations() {
  const find = selector => document.querySelector(selector);
  const status = find('#registration-admin-status');
  const detailPanel = find('#registration-detail');
  const actions = find('#registration-actions');
  const payment = find('#payment-correction');
  const transition = find('#payment-status-form');
  const confirm = find('#confirm-payment');
  const rejection = find('#send-payment-rejection');
  const roster = find('#roster-correction');
  const cardSearch = find('#card-search');
  const results = find('#card-results');
  const correction = find('#card-correction');
  const receipt = find('#admin-receipt');
  const receiptStatus = find('#receipt-feedback');
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  let opened;
  let editingCard;
  let selection = 0;
  let busy = false;

  addSemesters(correction);

  function clear() {
    selection += 1;
    opened = undefined;
    editingCard = undefined;
    detailPanel.hidden = true;
    receipt.hidden = true;
    receipt.onload = null;
    receipt.onerror = null;
    receipt.removeAttribute('src');
    find('#registration-members').replaceChildren();
    results.replaceChildren();
    results.closest('.report-table-wrap').hidden = true;
    correction.reset();
    correction.hidden = true;
    for (const panel of actions.querySelectorAll('details')) panel.open = false;
  }

  function render(data) {
    const title = find('#registration-title');
    title.textContent = data.team_name || data.module_slug.split('-').join(' ');
    const statusChip = find('#entry-status');
    statusChip.textContent = data.status;
    statusChip.dataset.status = data.status;
    const bill = find('#registration-bill');
    bill.replaceChildren();
    for (const [label, value] of [
      ['Original fee', amount(data.fee_paisa)], ['Amount due', amount(data.payable_paisa)],
      ['Amount received', amount(data.amount_paisa)], ['Registration ID', data.id],
    ]) {
      const item = document.createElement('div');
      const title = document.createElement('dt');
      const metric = document.createElement('dd');
      title.textContent = label;
      metric.textContent = value;
      item.append(title, metric);
      bill.append(item);
    }
    const list = find('#registration-flags');
    list.replaceChildren();
    for (const flag of [
      data.amount_mismatch && 'The paid amount differs from the submitted bill.',
      data.reference_reused && 'This transfer reference is used by another active entry.',
      data.roster_ineligible && 'A roster member does not meet the module’s student or semester requirements.',
      data.review_bill && 'Captain or email-domain changes may affect discount eligibility. The submitted bill is preserved.',
    ].filter(Boolean)) {
      const item = document.createElement('li');
      item.textContent = flag;
      list.append(item);
    }
    list.hidden = !list.children.length;

    payment.elements.reference.value = data.transfer_reference;
    payment.elements.sender.value = data.sender_name;
    payment.elements.amount.value = (data.amount_paisa / 100).toFixed(2);
    roster.elements.team.value = data.team_name ?? '';
    roster.elements.members.value = data.members.map(member => member.id).join(', ');
    transition.elements.reason.value = '';
    confirm.hidden = data.status !== 'pending';
    confirm.disabled = data.amount_mismatch || data.reference_reused;
    transition.querySelector('[value="reverse"]').disabled = data.status !== 'confirmed';
    actions.hidden = data.status === 'cancelled';

    const emails = find('#registration-mail');
    emails.replaceChildren();
    find('#registration-mail-empty').hidden = data.mail.length > 0;
    emails.closest('.report-table-wrap').hidden = data.mail.length === 0;
    rejection.hidden = data.status !== 'pending' || data.mail.some(job => job.kind === 'rejected');
    for (const job of data.mail) {
      const row = emails.insertRow();
      row.insertCell().textContent = mailKinds[job.kind];
      row.insertCell().textContent = job.review_after_restore ? 'Review after restore' : mailStates[job.state];
      row.insertCell().textContent = job.attempts;
      const cell = row.insertCell();
      if (job.state === 'failed') {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'table-action';
        retry.textContent = 'Retry email';
        retry.setAttribute('aria-label', 'Retry ' + mailKinds[job.kind] + ' email');
        retry.addEventListener('click', () => mutate(
          path => request(path + '/mail/' + job.id + '/retry', 'POST'), 'Email queued for retry.',
        ));
        cell.append(retry);
      }
    }

    const members = find('#registration-members');
    members.replaceChildren();
    for (const member of data.members) {
      const row = members.insertRow();
      row.insertCell().textContent = member.full_name + (member.position === 0 ? ' · Captain' : '');
      row.insertCell().textContent = member.email;
      row.insertCell().textContent = member.phone;
      row.insertCell().textContent = member.semester ?? 'Nonstudent';
      const participantId = row.insertCell();
      participantId.className = 'participant-uuid';
      participantId.textContent = member.id;
      const actions = row.insertCell();
      if (data.status !== 'cancelled') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'table-action';
        button.textContent = 'Correct card';
        button.addEventListener('click', () => {
          editingCard = member.id;
          fillCard(correction, member);
          find('#card-correction-label').textContent = 'Correct card for ' + member.full_name;
          correction.hidden = false;
          correction.elements.full_name.focus();
        });
        actions.append(button);
      }
    }
    detailPanel.hidden = false;
    title.focus();
  }

  async function open(id, showReceipt = false) {
    if (!uuid.test(id)) { status.textContent = 'Enter a valid registration ID.'; return; }
    clear();
    const current = selection;
    status.textContent = 'Loading registration…';
    try {
      const data = await request('/' + id);
      if (current !== selection) return;
      opened = data;
      receiptStatus.textContent = '';
      render(data);
      status.textContent = '';
      if (showReceipt) viewReceipt();
    } catch (error) {
      if (current === selection) status.textContent = error.message;
    }
  }

  async function mutate(operation, message) {
    if (!opened || busy) return;
    const {id} = opened;
    busy = true;
    detailPanel.inert = true;
    status.textContent = 'Saving changes…';
    try {
      await operation('/' + id);
      if (opened?.id === id) {
        await open(id);
        if (opened?.id === id) status.textContent = message;
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      detailPanel.inert = false;
      busy = false;
    }
  }

  confirm.addEventListener('click', () => {
    mutate(path => confirmPayment(path.slice(1)), 'Payment confirmed.');
  });
  rejection.addEventListener('click', () => {
    if (window.confirm('Send the captain a payment rejection email asking them to contact PUCON support?')) {
      return mutate(path => request(path + '/mail/rejection', 'POST'), 'Payment rejection email queued.');
    }
  });
  function viewReceipt() {
    if (!opened) return;
    receiptStatus.textContent = 'Loading receipt…';
    receipt.onload = () => { receipt.hidden = false; receiptStatus.textContent = ''; };
    receipt.onerror = () => { receipt.hidden = true; receiptStatus.textContent = 'Receipt unavailable in this session.'; };
    receipt.src = '/api/registrations/' + opened.id + '/receipt';
  }
  find('#view-receipt').addEventListener('click', viewReceipt);

  payment.addEventListener('submit', event => {
    event.preventDefault();
    const input = payment.elements;
    const match = /^([0-9]+)(?:\.([0-9]{1,2}))?$/.exec(input.amount.value.trim());
    const paid = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : 0;
    if (paid < 1 || paid > 2147483647) { status.textContent = 'Enter a valid amount in PKR.'; return; }
    mutate(path => request(path + '/payment', 'PUT', {
      transfer_reference: input.reference.value, sender_name: input.sender.value, amount_paisa: paid,
    }), 'Payment details saved.');
  });

  transition.addEventListener('submit', event => {
    event.preventDefault();
    const operation = event.submitter?.value;
    if (!operation) return;
    const reason = transition.elements.reason.value.trim() || null;
    if (operation !== 'confirm' && !reason) {
      status.textContent = 'Enter a reason for this action.';
      transition.elements.reason.focus();
      return;
    }
    const question = operation === 'cancel' ? 'Cancel this registration?' : 'Reverse this payment confirmation?';
    if (window.confirm(question)) {
      mutate(path => request(path + '/status', 'POST', {operation, reason}), 'Entry status updated.');
    }
  });

  roster.addEventListener('submit', event => {
    event.preventDefault();
    const input = roster.elements;
    const members = input.members.value.split(',').map(value => value.trim());
    if (members.some(value => !uuid.test(value))) {
      status.textContent = 'Enter participant UUIDs separated by commas, with the captain first.';
      return;
    }
    mutate(path => request(path + '/roster', 'PUT', {
      team_name: input.team.value.trim() || null, members,
    }), 'Roster saved.');
  });

  cardSearch.addEventListener('submit', async event => {
    event.preventDefault();
    const current = selection;
    try {
      const matches = await request('/cards?q=' + encodeURIComponent(cardSearch.elements.query.value.trim()));
      if (current !== selection) return;
      results.replaceChildren();
      results.closest('.report-table-wrap').hidden = !matches.length;
      for (const card of matches) {
        const row = results.insertRow();
        row.insertCell().textContent = card.full_name;
        row.insertCell().textContent = card.email;
        const participantId = row.insertCell();
        participantId.className = 'participant-uuid';
        participantId.textContent = card.id;
      }
      status.textContent = matches.length ? '' : 'No matching cards.';
    } catch (error) {
      if (current === selection) status.textContent = error.message;
    }
  });

  correction.addEventListener('submit', event => {
    event.preventDefault();
    if (!editingCard) return;
    const id = editingCard;
    mutate(() => saveCard(id, correction), 'Participant card corrected.');
  });

  function confirmPayment(id) {
    return request('/' + id + '/status', 'POST', {operation: 'confirm', reason: null});
  }

  return {open, clear};
}


export function adminParticipants(navigate) {
  const find = selector => document.querySelector(selector);
  const search = find('#participant-search');
  const listStatus = find('#participant-list-status');
  const table = find('#participant-list-rows');
  const previous = find('#participant-list-prev');
  const next = find('#participant-list-next');
  const detail = find('#participant-detail-content');
  const detailStatus = find('#participant-detail-status');
  const history = find('#participant-entry-rows');
  const edit = find('#participant-edit');
  let query = '';
  let page = 1;
  let opened;
  let requestNumber = 0;
  addSemesters(edit);

  async function fetchParticipants(path, options) {
    const response = await fetch('/api/participants' + path, options);
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Could not load participants.');
    return data;
  }

  function appendLink(cell, path, label) {
    const link = document.createElement('a');
    link.href = path;
    link.dataset.adminLink = '';
    link.textContent = label;
    cell.append(link);
  }

  async function list() {
    const number = ++requestNumber;
    listStatus.textContent = 'Loading participant cards…';
    previous.disabled = next.disabled = true;
    table.replaceChildren();
    try {
      const data = await fetchParticipants('/search', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({q: query, page}),
      });
      if (number !== requestNumber) return;
      const pages = Math.max(1, Math.ceil(data.total / data.page_size));
      if (page > pages) { page = pages; return list(); }
      listStatus.textContent = data.total ? data.total + ' participant cards' : 'No matching participant cards.';
      find('#participant-list-page').textContent = 'Page ' + page + ' of ' + pages;
      previous.disabled = page <= 1;
      next.disabled = page >= pages;
      for (const member of data.rows) {
        const row = table.insertRow();
        const path = '/participants/' + member.id;
        row.className = 'registration-row';
        row.addEventListener('click', event => {
          if (!event.target.closest('a, button, input') && !window.getSelection()?.toString()) navigate(path);
        });
        appendLink(row.insertCell(), path, member.full_name);
        row.insertCell().textContent = member.email;
        row.insertCell().textContent = member.phone;
        row.insertCell().textContent = member.semester ?? 'Nonstudent';
        const id = row.insertCell();
        id.className = 'participant-uuid';
        id.textContent = member.id;
        row.insertCell().textContent = member.registration_count;
      }
    } catch (error) {
      if (number === requestNumber) listStatus.textContent = error.message;
    }
  }

  async function open(id) {
    const number = ++requestNumber;
    opened = undefined;
    detail.hidden = true;
    detailStatus.textContent = 'Loading participant…';
    try {
      const {card, registrations} = await fetchParticipants('/' + id);
      if (number !== requestNumber) return;
      opened = card.id;
      find('#participant-detail-name').textContent = card.full_name;
      find('#participant-detail-uuid').textContent = card.id;
      fillCard(edit, card);
      find('#participant-entry-count').textContent = registrations.length + ' linked registrations';
      history.replaceChildren();
      for (const entry of registrations) {
        const row = history.insertRow();
        appendLink(row.insertCell(), '/registrations/' + entry.id, entry.team_name || entry.module_slug.replaceAll('-', ' '));
        row.insertCell().textContent = entry.position === 0 ? 'Captain' : 'Participant';
        row.insertCell().textContent = entry.status;
        row.insertCell().textContent = new Date(entry.created_at).toLocaleString('en-PK', {timeZone: 'Asia/Karachi'});
      }
      detail.hidden = false;
      detailStatus.textContent = '';
    } catch (error) {
      if (number === requestNumber) detailStatus.textContent = error.message;
    }
  }

  search.addEventListener('submit', event => {
    event.preventDefault();
    query = search.elements.q.value.trim();
    page = 1;
    list();
  });
  previous.addEventListener('click', () => { if (page > 1) { page -= 1; list(); } });
  next.addEventListener('click', () => { page += 1; list(); });
  edit.addEventListener('submit', async event => {
    event.preventDefault();
    if (!opened) return;
    const id = opened;
    const fields = edit.querySelector('fieldset');
    fields.disabled = true;
    detailStatus.textContent = 'Saving participant…';
    try {
      await saveCard(id, edit);
      if (opened === id) {
        await open(id);
        if (opened === id) detailStatus.textContent = 'Participant card corrected.';
      }
    } catch (error) {
      if (opened === id) detailStatus.textContent = error.message;
    } finally {
      fields.disabled = false;
    }
  });
  return {list, open, clear() { requestNumber += 1; opened = undefined; }};
}
